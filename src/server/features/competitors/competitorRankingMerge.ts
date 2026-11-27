/* eslint-disable max-lines -- the merge of every ranking source into one comparison row model */
import { asAppError } from "@/server/lib/errors";

import { sort } from "remeda";
type RankingDataSource =
  | "serp"
  | "domain_keywords"
  | "rank_tracking"
  | "gsc"
  | "saved";

type DomainKeywordRankEntry = {
  position: number | null;
  url: string | null;
  title?: string | null;
  traffic?: number | null;
  clicks?: number | null;
  impressions?: number | null;
  source: RankingDataSource;
};

type KeywordComparisonStatus =
  | "winning"
  | "tied"
  | "losing"
  | "gap"
  | "tracked_only";

type TopSerpEntry = {
  rank: number;
  domain: string;
  url: string;
  title: string;
};

export type CompetitorKeywordComparisonRow = {
  keyword: string;
  searchVolume: number | null;
  keywordDifficulty: number | null;
  yourRank: DomainKeywordRankEntry | null;
  competitorRanks: Record<string, DomainKeywordRankEntry>;
  bestCompetitor: {
    domain: string;
    position: number;
    url: string | null;
    source: RankingDataSource;
  } | null;
  /** Positive means your site ranks higher (lower SERP position number) than the best competitor. */
  positionDelta: number | null;
  status: KeywordComparisonStatus;
  topSerpDomains: TopSerpEntry[];
  sources: RankingDataSource[];
};

export type CompetitorRankingSummary = {
  totalKeywords: number;
  winningCount: number;
  tiedCount: number;
  losingCount: number;
  gapCount: number;
  trackedOnlyCount: number;
  gscConnected: boolean;
  rankTrackingKeywordCount: number;
  savedKeywordCount: number;
  liveDataAvailable: boolean;
  providerNotice: string | null;
};

export type CompetitorRankingComparisonResult = {
  yourDomain: string | null;
  competitors: string[];
  rows: CompetitorKeywordComparisonRow[];
  summary: CompetitorRankingSummary;
};

export function normalizeHostname(raw: string): string {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return "";
  try {
    const withProto = /^[a-z]+:\/\//.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    return new URL(withProto).hostname.replace(/^www\./, "");
  } catch {
    return trimmed.replace(/^www\./, "").split("/")[0] ?? "";
  }
}

export function domainMatchesHostname(
  candidateDomain: string,
  targetHostname: string,
): boolean {
  const candidate = normalizeHostname(candidateDomain);
  const target = normalizeHostname(targetHostname);
  if (!candidate || !target) return false;
  return candidate === target || candidate.endsWith(`.${target}`);
}

export function isProviderBillingOrUnavailableError(error: unknown): {
  billingIssue: boolean;
  unavailable: boolean;
} {
  const appCode = asAppError(error)?.code;
  if (
    appCode === "PAYMENT_REQUIRED" ||
    appCode === "PAYMENT_METHOD_REQUIRED" ||
    appCode === "PAYMENT_ACTION_REQUIRED" ||
    appCode === "INSUFFICIENT_CREDITS" ||
    appCode === "BACKLINKS_BILLING_ISSUE"
  ) {
    return { billingIssue: true, unavailable: true };
  }
  if (
    appCode === "DATAFORSEO_AUTH_FAILED" ||
    appCode === "RATE_LIMITED" ||
    appCode === "UPSTREAM_UNAVAILABLE"
  ) {
    return { billingIssue: false, unavailable: true };
  }

  const msg = error instanceof Error ? error.message.toLowerCase() : "";
  if (
    msg.includes("402") ||
    msg.includes("payment required") ||
    msg.includes("insufficient credits") ||
    msg.includes("insufficient balance") ||
    msg.includes("backlinks_billing_issue")
  ) {
    return { billingIssue: true, unavailable: true };
  }
  if (
    msg.includes("auth") ||
    msg.includes("rate limit") ||
    msg.includes("upstream")
  ) {
    return { billingIssue: false, unavailable: true };
  }

  return { billingIssue: false, unavailable: false };
}

type MutableKeywordBucket = {
  keyword: string;
  searchVolume: number | null;
  keywordDifficulty: number | null;
  yourRank: DomainKeywordRankEntry | null;
  competitorRanks: Record<string, DomainKeywordRankEntry>;
  topSerpDomains: TopSerpEntry[];
  sources: Set<RankingDataSource>;
};

const SOURCE_PRIORITY: Record<RankingDataSource, number> = {
  serp: 5,
  rank_tracking: 4,
  domain_keywords: 3,
  gsc: 2,
  saved: 1,
};

function preferRankEntry(
  existing: DomainKeywordRankEntry | null | undefined,
  incoming: DomainKeywordRankEntry,
): DomainKeywordRankEntry {
  if (!existing) return incoming;
  if (existing.position == null && incoming.position != null) return incoming;
  if (existing.position != null && incoming.position == null) return existing;
  if (SOURCE_PRIORITY[incoming.source] > SOURCE_PRIORITY[existing.source]) {
    return {
      ...incoming,
      url: incoming.url ?? existing.url,
      clicks: incoming.clicks ?? existing.clicks,
      impressions: incoming.impressions ?? existing.impressions,
    };
  }
  return {
    ...existing,
    url: existing.url ?? incoming.url,
    clicks: existing.clicks ?? incoming.clicks,
    impressions: existing.impressions ?? existing.impressions,
  };
}

export type KeywordComparisonInputSources = {
  yourDomain: string | null;
  competitors: string[];
  extraKeywords?: string[];
  rankTrackingRows?: Array<{
    keyword: string;
    searchVolume: number | null;
    keywordDifficulty: number | null;
    position: number | null;
    url: string | null;
  }>;
  gscRows?: Array<{
    keyword: string;
    position: number;
    clicks: number;
    impressions: number;
  }>;
  savedRows?: Array<{
    keyword: string;
    searchVolume: number | null;
    keywordDifficulty: number | null;
  }>;
  domainKeywordsByHost?: Array<{
    host: string;
    items: Array<{
      keyword: string;
      position: number | null;
      searchVolume: number | null;
      traffic: number | null;
      url: string | null;
      keywordDifficulty: number | null;
    }>;
  }>;
  serpResults?: Array<{
    keyword: string;
    items: Array<{
      rank: number;
      domain: string;
      url: string;
      title: string;
    }>;
  }>;
};

export function mergeCompetitorKeywordRankings(
  input: KeywordComparisonInputSources,
): CompetitorKeywordComparisonRow[] {
  const yourDomain = input.yourDomain
    ? normalizeHostname(input.yourDomain)
    : null;
  const competitors = input.competitors
    .map(normalizeHostname)
    .filter((d) => Boolean(d) && d !== yourDomain);

  const buckets = new Map<string, MutableKeywordBucket>();
  const ensureBucket = (rawKeyword: string): MutableKeywordBucket | null => {
    const keyword = rawKeyword.trim().toLowerCase();
    if (!keyword) return null;
    let bucket = buckets.get(keyword);
    if (!bucket) {
      bucket = {
        keyword,
        searchVolume: null,
        keywordDifficulty: null,
        yourRank: null,
        competitorRanks: {},
        topSerpDomains: [],
        sources: new Set(),
      };
      buckets.set(keyword, bucket);
    }
    return bucket;
  };

  for (const kw of input.extraKeywords ?? []) {
    ensureBucket(kw);
  }

  for (const row of input.rankTrackingRows ?? []) {
    const bucket = ensureBucket(row.keyword);
    if (!bucket) continue;
    bucket.sources.add("rank_tracking");
    if (row.searchVolume != null) bucket.searchVolume ??= row.searchVolume;
    if (row.keywordDifficulty != null) {
      bucket.keywordDifficulty ??= row.keywordDifficulty;
    }
    bucket.yourRank = preferRankEntry(bucket.yourRank, {
      position: row.position,
      url: row.url,
      source: "rank_tracking",
    });
  }

  for (const row of input.savedRows ?? []) {
    const bucket = ensureBucket(row.keyword);
    if (!bucket) continue;
    bucket.sources.add("saved");
    if (row.searchVolume != null) bucket.searchVolume ??= row.searchVolume;
    if (row.keywordDifficulty != null) {
      bucket.keywordDifficulty ??= row.keywordDifficulty;
    }
  }

  for (const row of input.gscRows ?? []) {
    const bucket = ensureBucket(row.keyword);
    if (!bucket) continue;
    bucket.sources.add("gsc");
    bucket.yourRank = preferRankEntry(bucket.yourRank, {
      position: Math.max(1, Math.round(row.position)),
      url: null,
      clicks: row.clicks,
      impressions: row.impressions,
      source: "gsc",
    });
  }

  for (const domainSet of input.domainKeywordsByHost ?? []) {
    const host = normalizeHostname(domainSet.host);
    const isSelf = yourDomain != null && host === yourDomain;
    const isTrackedComp = competitors.includes(host);
    if (!isSelf && !isTrackedComp) continue;

    for (const item of domainSet.items) {
      const bucket = ensureBucket(item.keyword);
      if (!bucket) continue;
      bucket.sources.add("domain_keywords");
      if (item.searchVolume != null) bucket.searchVolume ??= item.searchVolume;
      if (item.keywordDifficulty != null) {
        bucket.keywordDifficulty ??= item.keywordDifficulty;
      }

      const entry: DomainKeywordRankEntry = {
        position: item.position,
        url: item.url,
        traffic: item.traffic,
        source: "domain_keywords",
      };

      if (isSelf) {
        bucket.yourRank = preferRankEntry(bucket.yourRank, entry);
      } else {
        bucket.competitorRanks[host] = preferRankEntry(
          bucket.competitorRanks[host],
          entry,
        );
      }
    }
  }

  for (const serp of input.serpResults ?? []) {
    const bucket = ensureBucket(serp.keyword);
    if (!bucket) continue;
    bucket.sources.add("serp");
    bucket.topSerpDomains = serp.items.slice(0, 3).map((item) => ({
      rank: item.rank,
      domain: normalizeHostname(item.domain),
      url: item.url,
      title: item.title,
    }));

    if (yourDomain) {
      const match = serp.items.find((item) =>
        domainMatchesHostname(item.domain, yourDomain),
      );
      bucket.yourRank = preferRankEntry(bucket.yourRank, {
        position: match ? match.rank : null,
        url: match?.url ?? null,
        title: match?.title ?? null,
        source: "serp",
      });
    }

    for (const comp of competitors) {
      const match = serp.items.find((item) =>
        domainMatchesHostname(item.domain, comp),
      );
      bucket.competitorRanks[comp] = preferRankEntry(
        bucket.competitorRanks[comp],
        {
          position: match ? match.rank : null,
          url: match?.url ?? null,
          title: match?.title ?? null,
          source: "serp",
        },
      );
    }
  }

  const rows: CompetitorKeywordComparisonRow[] = [];

  for (const bucket of buckets.values()) {
    const rankedCompetitors = sort(
      Object.entries(bucket.competitorRanks).filter(
        (
          pair,
        ): pair is [string, DomainKeywordRankEntry & { position: number }] =>
          pair[1].position != null,
      ),
      (a, b) => a[1].position - b[1].position,
    );

    const topComp = rankedCompetitors[0];
    const bestCompetitor = topComp
      ? {
          domain: topComp[0],
          position: topComp[1].position,
          url: topComp[1].url,
          source: topComp[1].source,
        }
      : null;

    const yourPos = bucket.yourRank?.position ?? null;
    const positionDelta =
      yourPos != null && bestCompetitor != null
        ? bestCompetitor.position - yourPos
        : null;

    let status: KeywordComparisonStatus;
    if (yourPos != null && bestCompetitor == null) {
      status = "winning";
    } else if (yourPos != null && bestCompetitor != null) {
      if (yourPos < bestCompetitor.position) status = "winning";
      else if (yourPos === bestCompetitor.position) status = "tied";
      else status = "losing";
    } else if (bestCompetitor != null) {
      status = "gap";
    } else {
      status = "tracked_only";
    }

    rows.push({
      keyword: bucket.keyword,
      searchVolume: bucket.searchVolume,
      keywordDifficulty: bucket.keywordDifficulty,
      yourRank: bucket.yourRank,
      competitorRanks: bucket.competitorRanks,
      bestCompetitor,
      positionDelta,
      status,
      topSerpDomains: bucket.topSerpDomains,
      sources: Array.from(bucket.sources),
    });
  }

  const statusOrder: Record<KeywordComparisonStatus, number> = {
    losing: 0,
    gap: 1,
    tied: 2,
    winning: 3,
    tracked_only: 4,
  };

  rows.sort((a, b) => {
    const aHasBoth = a.yourRank?.position != null && a.bestCompetitor != null;
    const bHasBoth = b.yourRank?.position != null && b.bestCompetitor != null;
    if (aHasBoth !== bHasBoth) return aHasBoth ? -1 : 1;

    const statusDiff = statusOrder[a.status] - statusOrder[b.status];
    if (statusDiff !== 0) return statusDiff;

    const volDiff = (b.searchVolume ?? -1) - (a.searchVolume ?? -1);
    if (volDiff !== 0) return volDiff;

    return a.keyword.localeCompare(b.keyword);
  });

  return rows;
}
