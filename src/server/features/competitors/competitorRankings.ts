import type { BillingCustomerContext } from "@/server/billing/subscription";
import { DomainService } from "@/server/features/domain/services/DomainService";
import { GscService } from "@/server/features/gsc/services/GscService";
import { KeywordResearchService } from "@/server/features/keywords/services/KeywordResearchService";
import { RankTrackingRepository } from "@/server/features/rank-tracking/repositories/RankTrackingRepository";
import { getLatestResults } from "@/server/features/rank-tracking/services/rankTrackingResults";
import { buildCacheKey, getStaleCached } from "@/server/lib/r2-cache";
import {
  isProviderBillingOrUnavailableError,
  mergeCompetitorKeywordRankings,
  normalizeHostname,
  type CompetitorRankingComparisonResult,
  type CompetitorRankingSummary,
  type KeywordComparisonInputSources,
} from "./competitorRankingMerge";

import { z } from "zod";

// Expired cache entries are read back as untrusted JSON.
const staleDomainKeywordsSchema = z.object({
  keywords: z
    .array(
      z.object({
        keyword: z.string(),
        position: z.number().nullable(),
        searchVolume: z.number().nullable(),
        traffic: z.number().nullable(),
        url: z.string().nullable(),
        keywordDifficulty: z.number().nullable(),
      }),
    )
    .optional(),
});
const staleSerpSchema = z.object({
  items: z
    .array(
      z.object({
        rank: z.number(),
        domain: z.string(),
        url: z.string(),
        title: z.string(),
      }),
    )
    .optional(),
});
export * from "./competitorRankingMerge";

const MAX_DOMAIN_KEYWORDS_COMPETITORS = 4;
const DOMAIN_KEYWORDS_PAGE_SIZE = 50;
const MAX_SERP_CHECKS_PER_CALL = 3;

export async function getCompetitorKeywordComparison(
  input: {
    projectId: string;
    yourDomain: string | null;
    competitors: string[];
    locationCode: number;
    languageCode: string;
    locationName?: string;
    extraKeywords?: string[];
    liveSerpKeywords?: string[];
  },
  context: BillingCustomerContext,
): Promise<CompetitorRankingComparisonResult> {
  const yourDomain = input.yourDomain
    ? normalizeHostname(input.yourDomain)
    : null;
  const competitors = Array.from(
    new Set(
      input.competitors
        .map(normalizeHostname)
        .filter((d) => Boolean(d) && d !== yourDomain),
    ),
  );

  // 1. Read free / local sources in parallel (Rank Tracking, Saved Keywords, GSC)
  const [configs, savedKeywordsRes, gscConn] = await Promise.all([
    RankTrackingRepository.getConfigsForProject(input.projectId),
    KeywordResearchService.getSavedKeywords({
      projectId: input.projectId,
      page: 1,
      pageSize: 100,
      sort: "searchVolume",
      order: "desc",
    }).catch(() => ({ rows: [], totalCount: 0, tags: [] })),
    GscService.getConnection(input.projectId).catch(() => null),
  ]);

  const rankTrackingResults = await Promise.all(
    configs.map((cfg) =>
      getLatestResults(cfg.id, input.projectId, "7d").catch(() => ({
        rows: [],
        run: null,
      })),
    ),
  );

  const rankTrackingRows: NonNullable<
    KeywordComparisonInputSources["rankTrackingRows"]
  > = [];
  for (const res of rankTrackingResults) {
    for (const row of res.rows) {
      const desktopPos = row.desktop.position;
      const mobilePos = row.mobile.position;
      let bestPos: number | null = null;
      let bestUrl: string | null = null;
      if (desktopPos != null && mobilePos != null) {
        if (desktopPos <= mobilePos) {
          bestPos = desktopPos;
          bestUrl = row.desktop.rankingUrl;
        } else {
          bestPos = mobilePos;
          bestUrl = row.mobile.rankingUrl;
        }
      } else if (desktopPos != null) {
        bestPos = desktopPos;
        bestUrl = row.desktop.rankingUrl;
      } else if (mobilePos != null) {
        bestPos = mobilePos;
        bestUrl = row.mobile.rankingUrl;
      }

      rankTrackingRows.push({
        keyword: row.keyword,
        searchVolume: row.searchVolume,
        keywordDifficulty: row.keywordDifficulty,
        position: bestPos,
        url: bestUrl,
      });
    }
  }

  let gscRows: NonNullable<KeywordComparisonInputSources["gscRows"]> = [];
  const gscConnected = Boolean(gscConn);
  if (gscConn) {
    try {
      const perf = await GscService.getPerformance({
        projectId: input.projectId,
        dimensions: ["query"],
        dateRange: "last_28_days",
        rowLimit: 100,
      });
      gscRows = perf.rows.flatMap((row) => {
        const keyword = row.keys?.[0];
        if (!keyword) return [];
        return [
          {
            keyword,
            position: row.position ?? 0,
            clicks: row.clicks ?? 0,
            impressions: row.impressions ?? 0,
          },
        ];
      });
    } catch {
      // Keep page working smoothly if GSC quota or reconnect is needed
    }
  }

  const savedRows = savedKeywordsRes.rows.map((row) => ({
    keyword: row.keyword,
    searchVolume: row.searchVolume,
    keywordDifficulty: row.keywordDifficulty,
  }));

  // 2. Domain ranked keywords (your domain + top competitors)
  const hostsToQuery = [
    ...(yourDomain ? [yourDomain] : []),
    ...competitors.slice(0, MAX_DOMAIN_KEYWORDS_COMPETITORS),
  ];

  let billingUnavailable = false;
  let upstreamUnavailable = false;
  let liveDataAvailable = false;

  const domainKeywordsByHost: NonNullable<
    KeywordComparisonInputSources["domainKeywordsByHost"]
  > = [];

  await Promise.all(
    hostsToQuery.map(async (host) => {
      try {
        const page = await DomainService.getKeywordsPage(
          {
            projectId: input.projectId,
            domain: host,
            scope: "domain",
            locationCode: input.locationCode,
            languageCode: input.languageCode,
            page: 1,
            pageSize: DOMAIN_KEYWORDS_PAGE_SIZE,
            sortMode: "traffic",
            sortOrder: "desc",
            filters: {},
          },
          context,
        );
        liveDataAvailable = true;
        domainKeywordsByHost.push({
          host,
          items: page.keywords.map((kw) => ({
            keyword: kw.keyword,
            position: kw.position,
            searchVolume: kw.searchVolume,
            traffic: kw.traffic,
            url: kw.url,
            keywordDifficulty: kw.keywordDifficulty,
          })),
        });
      } catch (error) {
        const classified = isProviderBillingOrUnavailableError(error);
        if (classified.billingIssue) billingUnavailable = true;
        if (classified.unavailable) upstreamUnavailable = true;

        const staleKey = await buildCacheKey("domain:keywords-page", {
          organizationId: context.organizationId,
          projectId: input.projectId,
          domain: host,
          scope: "domain",
          path: "",
          locationCode: input.locationCode,
          languageCode: input.languageCode,
          page: 1,
          pageSize: DOMAIN_KEYWORDS_PAGE_SIZE,
          sortMode: "traffic",
          sortOrder: "desc",
          filters: {},
          search: undefined,
        });
        const stale = staleDomainKeywordsSchema.safeParse(
          await getStaleCached(staleKey),
        );
        if (stale.success && stale.data.keywords?.length) {
          domainKeywordsByHost.push({ host, items: stale.data.keywords });
        }
      }
    }),
  );

  // 3. Cached SERP snapshots + optional live SERP checks for requested keywords
  const requestedSerpKeywords = new Set(
    (input.liveSerpKeywords ?? [])
      .map((kw) => kw.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, MAX_SERP_CHECKS_PER_CALL),
  );

  const candidateKeywords = new Set<string>([
    ...(input.extraKeywords ?? []).map((kw) => kw.trim().toLowerCase()),
    ...requestedSerpKeywords,
    ...rankTrackingRows.map((r) => r.keyword.trim().toLowerCase()),
    ...savedRows.map((r) => r.keyword.trim().toLowerCase()),
    ...gscRows.map((r) => r.keyword.trim().toLowerCase()),
  ]);

  const serpResults: NonNullable<KeywordComparisonInputSources["serpResults"]> =
    [];

  await Promise.all(
    Array.from(requestedSerpKeywords).map(async (keyword) => {
      try {
        const serp = await KeywordResearchService.getSerpAnalysis(
          {
            projectId: input.projectId,
            keyword,
            locationCode: input.locationCode,
            languageCode: input.languageCode,
            locationName: input.locationName,
            depth: 30,
          },
          context,
        );
        liveDataAvailable = true;
        serpResults.push({
          keyword,
          items: serp.items.map((item) => ({
            rank: item.rank,
            domain: item.domain,
            url: item.url,
            title: item.title,
          })),
        });
        candidateKeywords.delete(keyword);
      } catch (error) {
        const classified = isProviderBillingOrUnavailableError(error);
        if (classified.billingIssue) billingUnavailable = true;
        if (classified.unavailable) upstreamUnavailable = true;
      }
    }),
  );

  await Promise.all(
    Array.from(candidateKeywords)
      .slice(0, 40)
      .map(async (keyword) => {
        if (!keyword) return;
        const cacheKey = await buildCacheKey("serp:analysis", {
          organizationId: context.organizationId,
          projectId: input.projectId,
          keyword,
          locationCode: input.locationCode,
          languageCode: input.languageCode,
          locationName: input.locationName,
        });
        const stale = staleSerpSchema.safeParse(await getStaleCached(cacheKey));
        if (stale.success && stale.data.items?.length) {
          serpResults.push({ keyword, items: stale.data.items });
        }
      }),
  );

  const rows = mergeCompetitorKeywordRankings({
    yourDomain,
    competitors,
    extraKeywords: input.extraKeywords,
    rankTrackingRows,
    gscRows,
    savedRows,
    domainKeywordsByHost,
    serpResults,
  });

  let providerNotice: string | null = null;
  if (billingUnavailable) {
    providerNotice =
      "Live DataForSEO keyword & SERP ranking lookups need active DataForSEO balance or workspace credits. Showing your local Rank Tracking, Search Console, and cached SERP positions.";
  } else if (upstreamUnavailable && !liveDataAvailable) {
    providerNotice =
      "Live SERP & competitor keyword rankings are temporarily unavailable. Showing local Rank Tracking, Search Console, and cached snapshots.";
  }

  const summary: CompetitorRankingSummary = {
    totalKeywords: rows.length,
    winningCount: rows.filter((r) => r.status === "winning").length,
    tiedCount: rows.filter((r) => r.status === "tied").length,
    losingCount: rows.filter((r) => r.status === "losing").length,
    gapCount: rows.filter((r) => r.status === "gap").length,
    trackedOnlyCount: rows.filter((r) => r.status === "tracked_only").length,
    gscConnected,
    rankTrackingKeywordCount: rankTrackingRows.length,
    savedKeywordCount: savedRows.length,
    liveDataAvailable,
    providerNotice,
  };

  return {
    yourDomain,
    competitors,
    rows,
    summary,
  };
}
