/**
 * The JSON shapes stored in agency columns, as zod schemas.
 *
 * Everything in `inputJson`, `outputJson`, `evidenceJson`, and `summaryJson` is
 * untrusted on read: a row can be older than the code, hand-edited, or written
 * by a run that died mid-write. Parsing through a schema instead of casting
 * means a malformed row degrades to `null`, never to a crashed step.
 */
import { z } from "zod";

export const severitySchema = z.enum(["critical", "warning", "info"]);

/** `inputJson` on a striking_distance task. */
export const strikingDistanceInputSchema = z.object({
  targetUrl: z.string().min(1),
  minImpressions: z.number().int().nonnegative().optional(),
  minPosition: z.number().optional(),
  maxPosition: z.number().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});

export type StrikingDistanceInput = z.infer<typeof strikingDistanceInputSchema>;

/** `evidenceJson` on a striking_distance finding. */
export const strikingDistanceEvidenceSchema = z.object({
  source: z.literal("gsc"),
  query: z.string().min(1),
  page: z.string().min(1),
  position: z.number(),
  impressions: z.number(),
  clicks: z.number(),
  currentCtr: z.number(),
  targetCtr: z.number(),
  estimatedMonthlyGain: z.number(),
  currentTitle: z.string().optional(),
  suggestedTitle: z.string().min(1),
  currentDescription: z.string().optional(),
  suggestedDescription: z.string().min(1),
  collectedAt: z.string(),
});

export type StrikingDistanceEvidence = z.infer<typeof strikingDistanceEvidenceSchema>;

/** `inputJson` on a competitor_analysis task. */
export const competitorAnalysisInputSchema = z.object({
  targetUrl: z.string().min(1),
  focusKeyword: z.string().optional(),
});

export type CompetitorAnalysisInput = z.infer<typeof competitorAnalysisInputSchema>;

/** `evidenceJson` on a competitor_gap finding. */
export const competitorAnalysisEvidenceSchema = z.object({
  source: z.literal("competitor_analysis"),
  targetUrl: z.string().min(1),
  focusKeyword: z.string().min(1),
  currentTitle: z.string(),
  currentTitleLength: z.number(),
  currentDescription: z.string(),
  currentDescriptionLength: z.number(),
  h1Tags: z.array(z.string()),
  h2Tags: z.array(z.string()),
  hasJsonLdSchema: z.boolean(),
  competitorComparisons: z.array(
    z.object({
      domain: z.string(),
      url: z.string(),
      title: z.string(),
      description: z.string(),
      strengths: z.array(z.string()),
    }),
  ),
  identifiedGaps: z.array(
    z.object({
      type: z.string(),
      issue: z.string(),
      recommendation: z.string(),
    }),
  ),
  proposedTitle: z.string().min(1),
  proposedDescription: z.string().min(1),
  collectedAt: z.string(),
}).passthrough();

export type CompetitorAnalysisEvidence = z.infer<
  typeof competitorAnalysisEvidenceSchema
>;

/** `inputJson` on a blog_generation task. */
export const blogPostInputSchema = z.object({
  targetUrl: z.string().min(1),
  keyword: z.string().optional(),
  topic: z.string().optional(),
});

export type BlogPostInput = z.infer<typeof blogPostInputSchema>;

/** `evidenceJson` on a blog_post_ready finding. */
export const blogPostEvidenceSchema = z.object({
  source: z.literal("blog_generation"),
  targetKeyword: z.string().min(1),
  slug: z.string().min(1),
  title: z.string().min(1),
  titleLength: z.number(),
  metaDescription: z.string().min(1),
  metaDescriptionLength: z.number(),
  h1: z.string().min(1),
  lede: z.string().min(1),
  contentHtml: z.string().min(1),
  wordCount: z.number(),
  estimatedReadTimeMinutes: z.number(),
  schemaJson: z.string(),
  publishedUrl: z.string(),
  targetFile: z.string(),
  fullHtml: z.string(),
  collectedAt: z.string(),
});

export type BlogPostEvidence = z.infer<typeof blogPostEvidenceSchema>;

/** `evidenceJson` on an audit finding. */
export const auditFindingEvidenceSchema = z.object({
  source: z.literal("site_audit"),
  auditId: z.string().min(1),
  issueType: z.string().min(1),
  severity: severitySchema,
  count: z.number(),
  sampleUrls: z.array(z.string()),
  collectedAt: z.string(),
});

export type AuditFindingEvidence = z.infer<typeof auditFindingEvidenceSchema>;

/** `inputJson` on a site_audit task. */
export const siteAuditInputSchema = z.object({
  url: z.string().min(1),
  maxPages: z.number().int().positive(),
});

/** A free-form JSON object read back from a text column. */
export const jsonObjectSchema = z.record(z.string(), z.unknown());

/** `outputJson` on a quality_review task. */
export const qualityOutputSchema = z.object({
  verdict: z.enum(["pass", "warn", "fail"]),
  counts: z.object({
    validated: z.number(),
    rejected: z.number(),
    total: z.number(),
  }),
});

export type QualityOutput = z.infer<typeof qualityOutputSchema>;

/** `summaryJson` on a run, and `outputJson` on a director_review task. */
export const directorSummarySchema = z.object({
  verdict: z.enum(["pass", "warn", "fail"]),
  auditId: z.string().nullable(),
  pagesCrawled: z.number().nullable(),
  counts: z.record(z.string(), z.number()),
  topFindings: z.array(
    z.object({
      title: z.string(),
      severity: severitySchema,
      issueType: z.string(),
      affectedPages: z.number(),
    }),
  ),
  recommendedNextActions: z.array(z.string()),
  generatedAt: z.string(),
});

export type DirectorSummary = z.infer<typeof directorSummarySchema>;

/** The terminal audit state recorded on a site_audit task's `outputJson`. */
export const auditTaskOutputSchema = z.object({
  auditId: z.string().optional(),
  auditStatus: z.enum(["running", "completed", "failed"]).optional(),
  pagesCrawled: z.number().optional(),
  pagesTotal: z.number().optional(),
  lastPagesCrawled: z.number().optional(),
  phase: z.string().nullable().optional(),
  limitTier: z.string().optional(),
  maxPages: z.number().optional(),
});

export type AuditTaskOutput = z.infer<typeof auditTaskOutputSchema>;

/**
 * Parse a text column through a schema. A parse failure is data, not an
 * exception: callers get `null` and decide what an unreadable row means.
 */
export function parseJsonWithSchema<S extends z.ZodType>(
  raw: string | null,
  schema: S,
): z.output<S> | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = schema.safeParse(parsed);
  return result.success ? result.data : null;
}

/** A JSON object column, defaulting to `{}` so callers can read keys directly. */
export function parseJsonObject(raw: string | null): Record<string, unknown> {
  return parseJsonWithSchema(raw, jsonObjectSchema) ?? {};
}
