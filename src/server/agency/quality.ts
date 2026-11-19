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
import { auditFindingEvidenceSchema, parseJsonWithSchema } from "./json";

export type QualityCheck = {
  id: string;
  ok: boolean;
  detail: string;
};

export type FindingDecision = {
  findingId: string;
  status: "validated" | "rejected";
  note: string;
};

export type QualityResult = {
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

  const checks: QualityCheck[] = [
    {
      id: "audit_reference_present",
      ok: Boolean(input.auditId),
      detail: input.auditId
        ? `Findings reference audit ${input.auditId}.`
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
      ok: input.auditStatus === "completed",
      detail:
        input.auditStatus === "completed"
          ? "The crawl reported completion."
          : input.auditStatus === "failed"
            ? "The crawl stopped early; findings cover part of the site."
            : "The crawl's terminal state was not recorded.",
    },
  ];

  for (const finding of input.findings) {
    const reject = (note: string) =>
      decisions.push({ findingId: finding.id, status: "rejected", note });

    if (!severityOf(finding.severity)) {
      reject(`Unknown severity "${finding.severity}".`);
      continue;
    }
    const evidence = parseEvidence(finding.evidenceJson);
    if (!evidence) {
      reject("Evidence is missing or malformed.");
      continue;
    }
    if (!input.auditId || evidence.auditId !== input.auditId) {
      reject(
        `Evidence points at audit ${evidence.auditId}, not this run's audit.`,
      );
      continue;
    }
    if (evidence.count < 1) {
      reject("Evidence reports zero affected pages.");
      continue;
    }
    if (evidence.sampleUrls.length === 0) {
      reject("Evidence names no affected URL.");
      continue;
    }
    const offSite = evidence.sampleUrls.filter(
      (url) => siteHost(url) !== targetHost,
    );
    if (!targetHost || offSite.length > 0) {
      reject(
        `Evidence includes a URL outside ${targetHost ?? "the target host"}: ${offSite[0] ?? "unknown"}.`,
      );
      continue;
    }

    decisions.push({
      findingId: finding.id,
      status: "validated",
      note: `Matches ${evidence.count} affected page(s) in audit ${evidence.auditId}.`,
    });
  }

  const validated = decisions.filter((d) => d.status === "validated").length;
  const rejected = decisions.length - validated;

  // A clean audit is a real outcome, not a failure: zero findings and a
  // completed crawl passes. Zero *validated* findings out of a non-empty set
  // means the collection itself is untrustworthy.
  const verdict: QualityResult["verdict"] =
    decisions.length > 0 && validated === 0
      ? "fail"
      : rejected > 0 || input.auditStatus !== "completed"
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

  return { verdict, checks, decisions, counts: { validated, rejected, total: decisions.length } };
}
