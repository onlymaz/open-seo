/**
 * MOCKED — pure unit tests for the Quality Controller. No I/O of any kind.
 */
import { describe, expect, it } from "vitest";
import { reviewFindings } from "./quality";
import {
  auditFindingEvidenceSchema,
  parseJsonWithSchema,
  type AuditFindingEvidence,
} from "./json";
import type { AgencyFinding } from "./types";

const AUDIT_ID = "audit_fixture_1";
const TARGET = "https://example.com/";

function evidenceFor(target: AgencyFinding): AuditFindingEvidence {
  const parsed = parseJsonWithSchema(
    target.evidenceJson,
    auditFindingEvidenceSchema,
  );
  if (!parsed) throw new Error("test fixture has no valid evidence");
  return parsed;
}

function finding(overrides: Partial<AgencyFinding> = {}): AgencyFinding {
  const evidence = {
    source: "site_audit",
    auditId: AUDIT_ID,
    issueType: "broken-link",
    severity: "critical",
    count: 2,
    sampleUrls: [`${TARGET}broken`],
    collectedAt: "2026-11-19T09:00:00.000Z",
  };
  return {
    id: "finding_1",
    runId: "run_1",
    taskId: "task_1",
    kind: "audit_issue",
    severity: "critical",
    title: "Broken link",
    detail: "Fix it.",
    evidenceJson: JSON.stringify(evidence),
    status: "proposed",
    qcNote: null,
    createdAt: "2026-11-19T09:00:00.000Z",
    ...overrides,
  };
}

describe("reviewFindings", () => {
  it("validates a finding whose evidence matches the audit", () => {
    const result = reviewFindings({
      findings: [finding()],
      targetUrl: TARGET,
      auditId: AUDIT_ID,
      auditStatus: "completed",
    });
    expect(result.verdict).toBe("pass");
    expect(result.decisions).toHaveLength(1);
    expect(result.decisions[0].findingId).toBe("finding_1");
    expect(result.decisions[0].status).toBe("validated");
    // The note must name the audit the evidence came from.
    expect(result.decisions[0].note).toContain(AUDIT_ID);
  });

  it("rejects evidence from a different audit", () => {
    const evidence = { ...evidenceFor(finding()), auditId: "some_other_audit" };
    const result = reviewFindings({
      findings: [finding({ evidenceJson: JSON.stringify(evidence) })],
      targetUrl: TARGET,
      auditId: AUDIT_ID,
      auditStatus: "completed",
    });
    expect(result.verdict).toBe("fail");
    expect(result.decisions[0].status).toBe("rejected");
    expect(result.decisions[0].note).toContain("not this run's audit");
  });

  it("rejects a sample URL outside the target host", () => {
    const evidence = {
      ...evidenceFor(finding()),
      sampleUrls: ["https://someone-else.example/page"],
    };
    const result = reviewFindings({
      findings: [finding({ evidenceJson: JSON.stringify(evidence) })],
      targetUrl: TARGET,
      auditId: AUDIT_ID,
      auditStatus: "completed",
    });
    expect(result.verdict).toBe("fail");
    expect(result.decisions[0].note).toContain("outside");
  });

  it("treats a www prefix as the same site", () => {
    const evidence = {
      ...evidenceFor(finding()),
      sampleUrls: ["https://www.example.com/page"],
    };
    const result = reviewFindings({
      findings: [finding({ evidenceJson: JSON.stringify(evidence) })],
      targetUrl: TARGET,
      auditId: AUDIT_ID,
      auditStatus: "completed",
    });
    expect(result.verdict).toBe("pass");
  });

  it("rejects a finding with no affected URL", () => {
    const evidence = { ...evidenceFor(finding()), sampleUrls: [] };
    const result = reviewFindings({
      findings: [finding({ evidenceJson: JSON.stringify(evidence) })],
      targetUrl: TARGET,
      auditId: AUDIT_ID,
      auditStatus: "completed",
    });
    expect(result.decisions[0].note).toContain("no affected URL");
  });

  it("rejects malformed evidence", () => {
    const result = reviewFindings({
      findings: [finding({ evidenceJson: "{not json" })],
      targetUrl: TARGET,
      auditId: AUDIT_ID,
      auditStatus: "completed",
    });
    expect(result.decisions[0].note).toContain("malformed");
  });

  it("warns, but still validates, when the crawl stopped early", () => {
    const result = reviewFindings({
      findings: [finding()],
      targetUrl: TARGET,
      auditId: AUDIT_ID,
      auditStatus: "failed",
    });
    expect(result.verdict).toBe("warn");
    expect(result.counts.validated).toBe(1);
    expect(result.checks.find((c) => c.id === "audit_crawl_finished")?.ok).toBe(
      false,
    );
  });

  it("passes a clean audit with no findings", () => {
    const result = reviewFindings({
      findings: [],
      targetUrl: TARGET,
      auditId: AUDIT_ID,
      auditStatus: "completed",
    });
    expect(result.verdict).toBe("pass");
    expect(result.counts.total).toBe(0);
    expect(result.checks.find((c) => c.id === "findings_have_evidence")?.ok).toBe(
      true,
    );
  });
});
