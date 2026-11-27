import {
  type AdsKeywordIdeaItem,
  type LabsKeywordDataItem,
} from "@/server/lib/dataforseo";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import type { CreditFeature } from "@/shared/billing-credit-features";
import { createDataforseoClient } from "@/server/lib/dataforseo";
import { AppError } from "@/server/lib/errors";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { isEveryAppAuthMode } from "@/lib/auth-mode";
import type { KeywordIntent } from "@/types/keywords";
import {
  normalizeIntent,
  normalizeKeyword,
  type EnrichedKeyword,
} from "./helpers";
import type { KeywordSource } from "./selection";

type FetchResearchRowsParams = {
  seedKeyword: string;
  locationCode: number;
  languageCode: string;
  resultLimit: number;
  source: KeywordSource;
  includeClickstreamData?: boolean;
  ignoreSynonyms?: boolean;
  /** DataForSEO filters; only the suggestions source sends them. */
  filters?: unknown[];
  // Attribute the DataForSEO spend to a specific feature (e.g. "agent");
  // defaults to the path-derived feature when omitted.
  creditFeature?: CreditFeature;
};

function mapKeywordDataItems(items: LabsKeywordDataItem[]): EnrichedKeyword[] {
  const rows: EnrichedKeyword[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const keyword = item.keyword;
    if (!keyword) continue;

    const normalized = normalizeKeyword(keyword);
    if (seen.has(normalized)) continue;
    seen.add(normalized);

    // The clickstream-normalized block only exists when the caller opted into
    // clickstream data (it doubles the request cost); prefer it when present.
    const keywordInfo = item.keyword_info_normalized_with_clickstream
      ?.search_volume
      ? item.keyword_info_normalized_with_clickstream
      : item.keyword_info;

    rows.push({
      keyword: normalized,
      searchVolume: keywordInfo?.search_volume ?? null,
      trend: (keywordInfo?.monthly_searches ?? []).map((entry) => ({
        year: entry.year ?? 0,
        month: entry.month ?? 0,
        searchVolume: entry.search_volume ?? 0,
      })),
      cpc: item.keyword_info?.cpc ?? null,
      competition: item.keyword_info?.competition ?? null,
      keywordDifficulty: item.keyword_properties?.keyword_difficulty ?? null,
      intent: normalizeIntent(item.search_intent_info?.main_intent),
    });
  }

  return rows;
}

/**
 * Google Ads items carry volume / CPC / paid competition but no keyword
 * difficulty or search intent (those are Labs-only).
 */
export function mapAdsKeywordItems(
  items: AdsKeywordIdeaItem[],
): EnrichedKeyword[] {
  const rows: EnrichedKeyword[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    const keyword = item.keyword;
    if (!keyword) continue;

    const normalized = normalizeKeyword(keyword);
    if (seen.has(normalized)) continue;
    seen.add(normalized);

    rows.push({
      keyword: normalized,
      searchVolume: item.search_volume ?? null,
      trend: (item.monthly_searches ?? []).map((entry) => ({
        year: entry.year ?? 0,
        month: entry.month ?? 0,
        searchVolume: entry.search_volume ?? 0,
      })),
      cpc: item.cpc ?? null,
      competition:
        item.competition_index != null ? item.competition_index / 100 : null,
      keywordDifficulty: null,
      intent: "unknown",
    });
  }

  return rows;
}

/**
 * Detects search intent based on common keyword modifier patterns.
 */
export function detectAutocompleteIntent(keyword: string): KeywordIntent {
  const lower = keyword.toLowerCase();

  const isTransactional = [
    "free",
    "tool",
    "app",
    "download",
    "online",
    "generator",
    "converter",
  ].some((term) => lower.includes(term));
  if (isTransactional) return "transactional";

  const isInformational = [
    "how to",
    "what is",
    "guide",
    "tutorial",
    "why",
  ].some((term) => lower.includes(term));
  if (isInformational) return "informational";

  const isCommercial = ["best", "review", "vs", "compare", "alternative"].some(
    (term) => lower.includes(term),
  );
  if (isCommercial) return "commercial";

  return "unknown";
}

/**
 * Autonomous fallback that queries Google Autocomplete suggestions across
 * multiple modifier angles (free, online, best, vs, ai) to harvest up to 30 ideas.
 */
export async function fetchGoogleAutocompleteKeywords(
  seedKeyword: string,
  limit: number,
): Promise<EnrichedKeyword[]> {
  const cleanSeed = seedKeyword.trim();
  if (!cleanSeed) return [];

  const targetLimit = limit > 0 ? Math.min(limit, 30) : 30;
  const queries = [
    cleanSeed,
    `${cleanSeed} free`,
    `${cleanSeed} online`,
    `${cleanSeed} best`,
    `${cleanSeed} vs`,
    `${cleanSeed} ai`,
  ];

  const seen = new Set<string>();
  const rows: EnrichedKeyword[] = [];

  const results = await Promise.allSettled(
    queries.map(async (query) => {
      const url = `https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(query)}`;
      const res = await fetch(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
      });
      if (!res.ok) return [];
      const data: unknown = await res.json();
      const suggestions: unknown = Array.isArray(data) ? data[1] : undefined;
      if (Array.isArray(suggestions)) {
        return suggestions.filter(
          (item): item is string => typeof item === "string",
        );
      }
      return [];
    }),
  );

  for (const result of results) {
    if (result.status !== "fulfilled") continue;
    for (const rawKw of result.value) {
      const kw = normalizeKeyword(rawKw);
      if (!kw || seen.has(kw)) continue;
      seen.add(kw);

      rows.push({
        keyword: kw,
        searchVolume: null,
        trend: [],
        keywordDifficulty: null,
        cpc: null,
        competition: null,
        intent: detectAutocompleteIntent(kw),
      });

      if (rows.length >= targetLimit) {
        return rows;
      }
    }
  }

  if (rows.length === 0) {
    const kw = normalizeKeyword(cleanSeed);
    rows.push({
      keyword: kw,
      searchVolume: null,
      trend: [],
      keywordDifficulty: null,
      cpc: null,
      competition: null,
      intent: detectAutocompleteIntent(kw),
    });
  }

  return rows;
}

/**
 * Checks whether credentials required for live DataForSEO requests are configured.
 */
async function hasDataforseoCredentials(): Promise<boolean> {
  const authMode = await getOptionalEnvValue("AUTH_MODE");
  if (authMode && isEveryAppAuthMode(authMode)) {
    return true;
  }
  const apiKey = await getOptionalEnvValue("DATAFORSEO_API_KEY");
  const tregToken = await getOptionalEnvValue("TREG_API_TOKEN");
  return Boolean(apiKey || tregToken);
}

/**
 * Identifies if an error is due to missing or invalid DataForSEO / Treg credentials.
 */
export function isDataforseoCredentialsError(error: unknown): boolean {
  if (error instanceof AppError) {
    if (
      error.code === "DATAFORSEO_AUTH_FAILED" ||
      error.code === "AUTH_CONFIG_MISSING" ||
      error.code === "UNAUTHENTICATED"
    ) {
      return true;
    }
  }
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    if (
      msg.includes("dataforseo_api_key") ||
      msg.includes("treg_api_token") ||
      msg.includes("dataforseo_auth_failed") ||
      msg.includes("integration_not_configured") ||
      msg.includes("integration not configured") ||
      msg.includes("not configured") ||
      msg.includes("not set up") ||
      msg.includes("auth failed") ||
      msg.includes("unauthorized") ||
      msg.includes("credentials") ||
      msg.includes("401") ||
      msg.includes("403")
    ) {
      return true;
    }
  }
  return false;
}

/** Research rows for countries DataForSEO Labs doesn't support. */
export async function fetchGoogleAdsResearchRows(
  params: Omit<FetchResearchRowsParams, "source">,
  billingCustomer: BillingCustomerContext,
): Promise<EnrichedKeyword[]> {
  if (!(await hasDataforseoCredentials())) {
    return fetchGoogleAutocompleteKeywords(
      params.seedKeyword,
      params.resultLimit,
    );
  }

  try {
    const dataforseo = createDataforseoClient(billingCustomer);
    return mapAdsKeywordItems(
      await dataforseo.keywords.adsIdeas({
        keyword: params.seedKeyword,
        locationCode: params.locationCode,
        languageCode: params.languageCode,
        limit: params.resultLimit,
        creditFeature: params.creditFeature,
      }),
    );
  } catch (error) {
    if (isDataforseoCredentialsError(error)) {
      console.warn(
        "DataForSEO credentials missing or auth failed; falling back to Google Autocomplete keywords.",
        error instanceof Error ? error.message : String(error),
      );
      return fetchGoogleAutocompleteKeywords(
        params.seedKeyword,
        params.resultLimit,
      );
    }
    throw error;
  }
}

async function fetchRelatedRows(
  params: Omit<FetchResearchRowsParams, "source">,
  dataforseo: ReturnType<typeof createDataforseoClient>,
) {
  const items = await dataforseo.keywords.related({
    keyword: params.seedKeyword,
    locationCode: params.locationCode,
    languageCode: params.languageCode,
    limit: params.resultLimit,
    depth: 3,
    includeClickstreamData: params.includeClickstreamData,
    ignoreSynonyms: params.ignoreSynonyms,
    creditFeature: params.creditFeature,
  });

  // Related items wrap the keyword payload one level deeper; unwrap and reuse
  // the same mapper as suggestions/ideas.
  return mapKeywordDataItems(
    items
      .map((item) => item.keyword_data)
      .filter((data): data is NonNullable<typeof data> => data != null),
  );
}

export async function fetchResearchRowsBySource(
  params: FetchResearchRowsParams,
  billingCustomer: BillingCustomerContext,
): Promise<EnrichedKeyword[]> {
  if (!(await hasDataforseoCredentials())) {
    return fetchGoogleAutocompleteKeywords(
      params.seedKeyword,
      params.resultLimit,
    );
  }

  try {
    const dataforseo = createDataforseoClient(billingCustomer);

    if (params.source === "related") {
      return await fetchRelatedRows(params, dataforseo);
    }

    if (params.source === "suggestions") {
      return mapKeywordDataItems(
        await dataforseo.keywords.suggestions({
          keyword: params.seedKeyword,
          locationCode: params.locationCode,
          languageCode: params.languageCode,
          limit: params.resultLimit,
          includeClickstreamData: params.includeClickstreamData,
          ignoreSynonyms: params.ignoreSynonyms,
          filters: params.filters,
          creditFeature: params.creditFeature,
        }),
      );
    }

    return mapKeywordDataItems(
      await dataforseo.keywords.ideas({
        keyword: params.seedKeyword,
        locationCode: params.locationCode,
        languageCode: params.languageCode,
        limit: params.resultLimit,
        includeClickstreamData: params.includeClickstreamData,
        ignoreSynonyms: params.ignoreSynonyms,
        creditFeature: params.creditFeature,
      }),
    );
  } catch (error) {
    if (isDataforseoCredentialsError(error)) {
      console.warn(
        "DataForSEO credentials missing or auth failed; falling back to Google Autocomplete keywords.",
        error instanceof Error ? error.message : String(error),
      );
      return fetchGoogleAutocompleteKeywords(
        params.seedKeyword,
        params.resultLimit,
      );
    }
    throw error;
  }
}
