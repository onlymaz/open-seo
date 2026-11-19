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
