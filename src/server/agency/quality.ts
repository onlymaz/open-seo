/**
 * The Quality Controller: the step that decides whether collected findings can
 * be acted on.
 *
 * It is deliberately narrow. It does not judge writing quality or SEO merit; it
 * checks that each claim is *supported by the record it came from* and that the
 * collection itself was complete. Anything that fails is marked rejected with
 * the reason attached — rejected findings stay in the table, because deleting
 * the evidence of a bad collection is how a system learns nothing.
 */
import type { AgencyFinding, AgencySeverity } from "./types";
import {
  auditFindingEvidenceSchema,
  blogPostEvidenceSchema,
  competitorAnalysisEvidenceSchema,
  parseJsonWithSchema,
  strikingDistanceEvidenceSchema,
} from "./json";

type QualityCheck = {
  id: string;
  ok: boolean;
  detail: string;
};

type FindingDecision = {
  findingId: string;
  status: "validated" | "rejected";
  note: string;
};

type QualityResult = {
  verdict: "pass" | "warn" | "fail";
  checks: QualityCheck[];
  decisions: FindingDecision[];
  counts: { validated: number; rejected: number; total: number };
};

const SEVERITIES: AgencySeverity[] = ["critical", "warning", "info"];

function severityOf(value: unknown): AgencySeverity | null {
  if (typeof value !== "string") return null;
  const match = SEVERITIES.find((candidate) => candidate === value);
  return match ?? null;
}

/** `www.` is not a different site for evidence purposes. */
function siteHost(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function parseEvidence(raw: string) {
  return parseJsonWithSchema(raw, auditFindingEvidenceSchema);
}

function validateGscFinding(
  finding: AgencyFinding,
  targetHost: string | null,
): FindingDecision {
  const gscEvidence = parseJsonWithSchema(
    finding.evidenceJson,
    strikingDistanceEvidenceSchema,
  );
  if (!gscEvidence) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: "Striking-distance evidence is missing or malformed.",
    };
  }
  if (gscEvidence.suggestedTitle.length > 65) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: `Suggested title length (${gscEvidence.suggestedTitle.length}) exceeds 65 characters.`,
    };
  }
  if (gscEvidence.suggestedTitle.length < 5) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: "Suggested title is too short.",
    };
  }
  if (gscEvidence.suggestedDescription.length > 165) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: `Suggested description length (${gscEvidence.suggestedDescription.length}) exceeds 165 characters.`,
    };
  }
  if (gscEvidence.suggestedDescription.length < 20) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: "Suggested description is too short.",
    };
  }
  const pageHost = siteHost(gscEvidence.page);
  if (targetHost && pageHost && pageHost !== targetHost) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: `Evidence page "${gscEvidence.page}" does not belong to target host "${targetHost}".`,
    };
  }
  return {
    findingId: finding.id,
    status: "validated",
    note: `Validated CTR recommendation for "${gscEvidence.query}" (+${gscEvidence.estimatedMonthlyGain} est. monthly clicks).`,
  };
}

function validateCompetitorFinding(
  finding: AgencyFinding,
  targetHost: string | null,
): FindingDecision {
  const evidence = parseJsonWithSchema(
    finding.evidenceJson,
    competitorAnalysisEvidenceSchema,
  );
  if (!evidence) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: "Competitor analysis evidence is missing or malformed.",
    };
  }
  if (evidence.proposedTitle.length > 65) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: `Proposed title length (${evidence.proposedTitle.length}) exceeds 65 characters.`,
    };
  }
  if (evidence.proposedTitle.length < 5) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: "Proposed title is too short.",
    };
  }
  if (evidence.proposedDescription.length > 165) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: `Proposed description length (${evidence.proposedDescription.length}) exceeds 165 characters.`,
    };
  }
  if (evidence.proposedDescription.length < 20) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: "Proposed description is too short.",
    };
  }
  const pageHost = siteHost(evidence.targetUrl);
  if (targetHost && pageHost && pageHost !== targetHost) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: `Evidence page "${evidence.targetUrl}" does not belong to target host "${targetHost}".`,
    };
  }
  return {
    findingId: finding.id,
    status: "validated",
    note: `Validated competitor gap recommendation for "${evidence.focusKeyword}" (${evidence.identifiedGaps.length} gap(s) identified).`,
  };
}

function validateBlogPostFinding(
  finding: AgencyFinding,
  _targetHost: string | null,
): FindingDecision {
  const evidence = parseJsonWithSchema(
    finding.evidenceJson,
    blogPostEvidenceSchema,
  );
  if (!evidence) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: "Blog post evidence is missing or malformed.",
    };
  }
  if (evidence.provider === "heuristic") {
    return {
      findingId: finding.id,
      status: "rejected",
      note: "This is only an outline: no AI model was available to write the post. Fill in each section yourself before publishing.",
    };
  }
  if (evidence.title.length > 65) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: `Blog title length (${evidence.title.length}) exceeds 65 characters.`,
    };
  }
  if (evidence.metaDescription.length > 165) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: `Blog meta description length (${evidence.metaDescription.length}) exceeds 165 characters.`,
    };
  }
  if (evidence.wordCount < 100) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: `Blog article word count (${evidence.wordCount}) is too short.`,
    };
  }
  return {
    findingId: finding.id,
    status: "validated",
    note: `Validated blog post for "${evidence.targetKeyword}" (${evidence.wordCount} words, schema markup verified).`,
  };
}

function validateAuditFinding(
  finding: AgencyFinding,
  auditId: string | null,
  targetHost: string | null,
): FindingDecision {
  const evidence = parseEvidence(finding.evidenceJson);
  if (!evidence) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: "Evidence is missing or malformed.",
    };
  }
  if (!auditId || evidence.auditId !== auditId) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: `Evidence points at audit ${evidence.auditId}, not this run's audit.`,
    };
  }
  if (evidence.count < 1) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: "Evidence reports zero affected pages.",
    };
  }
  if (evidence.sampleUrls.length === 0) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: "Evidence names no affected URL.",
    };
  }
  const offSite = evidence.sampleUrls.filter(
    (url) => siteHost(url) !== targetHost,
  );
  if (!targetHost || offSite.length > 0) {
    return {
      findingId: finding.id,
      status: "rejected",
      note: `Evidence includes a URL outside ${targetHost ?? "the target host"}: ${offSite[0] ?? "unknown"}.`,
    };
  }
  return {
    findingId: finding.id,
    status: "validated",
    note: `Matches ${evidence.count} affected page(s) in audit ${evidence.auditId}.`,
  };
}

/**
 * Review one run's findings.
 *
 * `auditStatus` is the crawl's terminal state. A failed crawl is not a reason to
 * reject its partial evidence, only to label the run's verdict `warn` — the
 * difference between "incomplete" and "unreliable".
 */
export function reviewFindings(input: {
  findings: AgencyFinding[];
  targetUrl: string;
  auditId: string | null;
  auditStatus: "completed" | "failed" | "unknown";
}): QualityResult {
  const targetHost = siteHost(input.targetUrl);
  const decisions: FindingDecision[] = [];

  const hasAuditFindings = input.findings.some(
    (f) =>
      f.kind !== "striking_distance_opportunity" &&
      f.kind !== "competitor_gap" &&
      f.kind !== "blog_post_ready",
  );

  const checks: QualityCheck[] = [
    {
      id: "source_reference_present",
      ok: Boolean(input.auditId || !hasAuditFindings),
      detail: input.auditId
        ? `Findings reference audit ${input.auditId}.`
        : !hasAuditFindings
          ? "Findings reference Google Search Console query performance or competitor benchmarks."
          : "No audit id was recorded for this collection.",
    },
    {
      id: "target_host_identified",
      ok: Boolean(targetHost),
      detail: targetHost
        ? `Evidence must stay on ${targetHost}.`
        : `The target URL "${input.targetUrl}" has no host to check against.`,
    },
    {
      id: "audit_crawl_finished",
      ok: !hasAuditFindings || input.auditStatus === "completed",
      detail: !hasAuditFindings
        ? "Performance query or competitor collection completed."
        : input.auditStatus === "completed"
          ? "The crawl reported completion."
          : input.auditStatus === "failed"
            ? "The crawl stopped early; findings cover part of the site."
            : "The crawl's terminal state was not recorded.",
    },
  ];

  for (const finding of input.findings) {
    if (!severityOf(finding.severity)) {
      decisions.push({
        findingId: finding.id,
        status: "rejected",
        note: `Unknown severity "${finding.severity}".`,
      });
      continue;
    }

    if (finding.kind === "striking_distance_opportunity") {
      decisions.push(validateGscFinding(finding, targetHost));
      continue;
    }

    if (finding.kind === "competitor_gap") {
      decisions.push(validateCompetitorFinding(finding, targetHost));
      continue;
    }

    if (finding.kind === "blog_post_ready") {
      decisions.push(validateBlogPostFinding(finding, targetHost));
      continue;
    }

    decisions.push(validateAuditFinding(finding, input.auditId, targetHost));
  }

  const validated = decisions.filter((d) => d.status === "validated").length;
  const rejected = decisions.length - validated;

  // A clean audit is a real outcome, not a failure: zero findings and a
  // completed crawl passes. Zero *validated* findings out of a non-empty set
  // means the collection itself is untrustworthy.
  const verdict: QualityResult["verdict"] =
    decisions.length > 0 && validated === 0
      ? "fail"
      : rejected > 0 || (hasAuditFindings && input.auditStatus !== "completed")
        ? "warn"
        : "pass";

  checks.push({
    id: "findings_have_evidence",
    ok: decisions.length === 0 || validated > 0,
    detail:
      decisions.length === 0
        ? "The collection produced no findings to review."
        : `${validated} of ${decisions.length} findings are backed by the audit record.`,
  });

  return {
    verdict,
    checks,
    decisions,
    counts: { validated, rejected, total: decisions.length },
  };
}
