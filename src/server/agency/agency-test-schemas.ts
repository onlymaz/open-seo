import { z } from "zod";

// Shapes the agency tests read back from JSON columns. Parsed, not cast, so a
// field the code stops writing fails the test with a clear message.

export const strikingDistanceEvidenceShape = z.object({
  source: z.string(),
  query: z.string(),
  page: z.string(),
  position: z.number(),
  impressions: z.number(),
  estimatedMonthlyGain: z.number(),
  suggestedTitle: z.string(),
  suggestedDescription: z.string(),
});

export const competitorGapEvidenceShape = z.object({
  source: z.string(),
  proposedTitle: z.string(),
  proposedDescription: z.string(),
});

export const runSummaryShape = z.object({
  verdict: z.string(),
  counts: z.object({ validated: z.number() }),
  topFindings: z.array(z.unknown()),
});

export function parseJsonAs<S extends z.ZodType>(
  schema: S,
  text: string,
): z.infer<S> {
  return schema.parse(JSON.parse(text));
}
