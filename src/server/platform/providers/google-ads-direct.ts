import { z } from "zod";

// Customer-authorized direct Google Ads Keyword Plan Idea Service normalizer.
// Preserves NULL strictly whenever Google omits a metric; NEVER coerces
// unavailable search volume, CPC, or competition to 0.
const monthlySearchVolumeSchema = z.object({
  year: z.union([
    z.number().int().min(2000).max(2100),
    z
      .string()
      .regex(/^\d{4}$/)
      .transform(Number),
  ]),
  month: z.string(),
  monthlySearches: z.union([z.string(), z.number()]).nullish(),
});

const googleAdsMetricSchema = z.object({
  avgMonthlySearches: z.union([z.string(), z.number()]).nullish(),
  competition: z
    .enum(["UNSPECIFIED", "UNKNOWN", "LOW", "MEDIUM", "HIGH"])
    .nullish(),
  competitionIndex: z.union([z.string(), z.number()]).nullish(),
  lowTopOfPageBidMicros: z.union([z.string(), z.number()]).nullish(),
  highTopOfPageBidMicros: z.union([z.string(), z.number()]).nullish(),
  monthlySearchVolumes: z.array(monthlySearchVolumeSchema).nullish(),
});

const historicalResultSchema = z.object({
  text: z.string().min(1),
  closeVariants: z.array(z.string()).optional(),
  keywordMetrics: googleAdsMetricSchema.nullish(),
});

const keywordIdeaResultSchema = z.object({
  text: z.string().min(1),
  keywordIdeaMetrics: googleAdsMetricSchema.nullish(),
});

const responseEnvelopeSchema = z.object({
  results: z.array(z.unknown()).default([]),
});

interface NormalizedKeywordMetric {
  keyword: string;
  searchVolume: number | null;
  competitionLevel: "LOW" | "MEDIUM" | "HIGH" | null;
  competitionRatio: number | null;
  /** Bids are in the Google Ads account's own currency, which Google omits. */
  lowBid: number | null;
  highBid: number | null;
  monthlySearches: Array<{
    year: number;
    month: string;
    volume: number | null;
  }>;
  sourceId: "official/google-ads-direct";
  licenseClass: "customer_authorized";
  dataKind: "observed";
}

function parseNullableNumber(
  raw: string | number | null | undefined,
): number | null {
  if (
    raw === null ||
    raw === undefined ||
    (typeof raw === "string" && raw.trim() === "")
  ) {
    return null;
  }
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
}

function microsToCurrencyUnits(
  raw: string | number | null | undefined,
): number | null {
  const micros = parseNullableNumber(raw);
  if (micros === null) return null;
  return Math.round((micros / 1_000_000) * 100) / 100;
}

function normalizeCompetition(
  raw: "UNSPECIFIED" | "UNKNOWN" | "LOW" | "MEDIUM" | "HIGH" | null | undefined,
): "LOW" | "MEDIUM" | "HIGH" | null {
  if (raw === "LOW" || raw === "MEDIUM" || raw === "HIGH") return raw;
  return null;
}

function normalizeMetricsObject(
  keyword: string,
  metrics: z.infer<typeof googleAdsMetricSchema> | null | undefined,
): NormalizedKeywordMetric {
  const compIndex = parseNullableNumber(metrics?.competitionIndex);
  return {
    keyword,
    searchVolume: parseNullableNumber(metrics?.avgMonthlySearches),
    competitionLevel: normalizeCompetition(metrics?.competition),
    competitionRatio:
      compIndex === null ? null : Math.round((compIndex / 100) * 1000) / 1000,
    lowBid: microsToCurrencyUnits(metrics?.lowTopOfPageBidMicros),
    highBid: microsToCurrencyUnits(metrics?.highTopOfPageBidMicros),
    monthlySearches: (metrics?.monthlySearchVolumes ?? []).map((m) => ({
      year: m.year,
      month: m.month,
      volume: parseNullableNumber(m.monthlySearches),
    })),
    sourceId: "official/google-ads-direct",
    licenseClass: "customer_authorized",
    dataKind: "observed",
  };
}

export function normalizeGoogleAdsHistoricalMetrics(
  rawResponse: unknown,
): NormalizedKeywordMetric[] {
  const envelope = responseEnvelopeSchema.parse(rawResponse);
  const out: NormalizedKeywordMetric[] = [];
  for (const item of envelope.results) {
    const parsed = historicalResultSchema.safeParse(item);
    if (!parsed.success) continue;
    out.push(
      normalizeMetricsObject(parsed.data.text, parsed.data.keywordMetrics),
    );
  }
  return out;
}

export function normalizeGoogleAdsKeywordIdeas(
  rawResponse: unknown,
): NormalizedKeywordMetric[] {
  const envelope = responseEnvelopeSchema.parse(rawResponse);
  const out: NormalizedKeywordMetric[] = [];
  for (const item of envelope.results) {
    const parsed = keywordIdeaResultSchema.safeParse(item);
    if (!parsed.success) continue;
    out.push(
      normalizeMetricsObject(parsed.data.text, parsed.data.keywordIdeaMetrics),
    );
  }
  return out;
}
