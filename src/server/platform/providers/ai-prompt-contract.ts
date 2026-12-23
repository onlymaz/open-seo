// Reproducible, versioned evaluation contract for AI visibility prompt runs.
// Separates raw observed answer text & citations from deterministic scoring.
export const AI_SCORING_VERSION = "ai-visibility-eval/1.0";

interface AiPromptEvaluation {
  scoringVersion: typeof AI_SCORING_VERSION;
  modelId: string;
  observedAt: string;
  brandMentioned: boolean;
  domainCited: boolean;
  matchedBrands: string[];
  citedUrls: string[];
  // Ratio of target brands mentioned (0..1); null if no brands were supplied.
  brandShareScore: number | null;
  dataKind: "observed";
}

function normalizeHost(raw: string): string {
  const trimmed = raw.trim().toLowerCase().replace(/^www\./, "");
  try {
    return new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`)
      .hostname.replace(/^www\./, "");
  } catch {
    return trimmed;
  }
}

export function evaluateAiVisibilityResponse(input: {
  modelId: string;
  answerText: string;
  citedUrls: string[];
  targetBrands: string[];
  targetDomain: string;
  observedAt?: string;
}): AiPromptEvaluation {
  const lowerText = input.answerText.toLowerCase();
  const normalizedBrands = [
    ...new Set(input.targetBrands.map((b) => b.trim()).filter(Boolean)),
  ];
  const matchedBrands = normalizedBrands.filter((brand) =>
    lowerText.includes(brand.toLowerCase()),
  );
  const targetHost = normalizeHost(input.targetDomain);
  const cleanCitations = [
    ...new Set(input.citedUrls.map((u) => u.trim()).filter(Boolean)),
  ];
  const domainCited =
    Boolean(targetHost) &&
    cleanCitations.some((url) => {
      const host = normalizeHost(url);
      return host === targetHost || host.endsWith(`.${targetHost}`);
    });

  return {
    scoringVersion: AI_SCORING_VERSION,
    modelId: input.modelId,
    observedAt: input.observedAt ?? new Date().toISOString(),
    brandMentioned: matchedBrands.length > 0,
    domainCited,
    matchedBrands,
    citedUrls: cleanCitations,
    brandShareScore:
      normalizedBrands.length > 0
        ? Math.round((matchedBrands.length / normalizedBrands.length) * 1000) /
          1000
        : null,
    dataKind: "observed",
  };
}
