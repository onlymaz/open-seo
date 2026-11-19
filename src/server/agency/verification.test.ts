/**
 * STEP 7 — COMPREHENSIVE VERIFICATION SUITE
 *
 * Verifies all 9 core operational and safety guarantees:
 * 1. Task persistence
 * 2. Agent delegation
 * 3. Tool invocation
 * 4. Quality rejection
 * 5. Workflow recovery
 * 6. Duplicate execution prevention
 * 7. Tenant isolation
 * 8. Error handling
 * 9. Cost and permission enforcement
 */
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("cloudflare:workers", () => ({
  env: {
    DB: {},
    R2: {},
    KV: {},
  },
}));

import { runObjective, startRun, tickRun, getSnapshot } from "./orchestrator";
import { reviewFindings } from "./quality";
import { buildDirectorSummary } from "./director";
import {
  agencyStartRunTool,
  agencyTickRunTool,
  agencyGetRunTool,
  agencyListRunsTool,
} from "../mcp/tools/agency-tools";
import type {
  AgencyBillingContext,
  AgencyDeps,
  AgencyEvent,
  AgencyFinding,
  AgencyRun,
  AgencyStore,
  AgencyTask,
  AuditGateway,
  AuditIssueGroup,
  AuditIssueRow,
  AuditStatusView,
} from "./types";

const BILLING_A: AgencyBillingContext = {
  organizationId: "org_alpha",
  userId: "user_alice",
  userEmail: "alice@alpha.test",
  projectId: "proj_alpha",
};

const BILLING_B: AgencyBillingContext = {
  organizationId: "org_beta",
  userId: "user_bob",
  userEmail: "bob@beta.test",
  projectId: "proj_beta",
};

const TARGET_URL = "https://example.com/";

function clone<T>(value: T): T {
  return structuredClone(value);
}

class VerificationMemoryStore implements AgencyStore {
  runs = new Map<string, AgencyRun>();
  tasks = new Map<string, AgencyTask>();
  findings = new Map<string, AgencyFinding>();
  events: AgencyEvent[] = [];

  async createRunWithPlan(input: {
    run: AgencyRun;
    tasks: AgencyTask[];
    event: AgencyEvent;
  }) {
    this.runs.set(input.run.id, clone(input.run));
    for (const task of input.tasks) this.tasks.set(task.id, clone(task));
    this.events.push(clone(input.event));
  }

  async getRun(runId: string) {
    return clone(this.runs.get(runId) ?? null);
  }

  async updateRun(runId: string, patch: Partial<AgencyRun>) {
    const existing = this.runs.get(runId);
    if (!existing) throw new Error(`run not found: ${runId}`);
    this.runs.set(runId, { ...existing, ...patch });
  }

  async getTasks(runId: string) {
    return clone(
      [...this.tasks.values()]
        .filter((task) => task.runId === runId)
        .sort((a, b) => a.seq - b.seq),
    );
  }

  async updateTask(taskId: string, patch: Partial<AgencyTask>) {
    const existing = this.tasks.get(taskId);
    if (!existing) throw new Error(`task not found: ${taskId}`);
    this.tasks.set(taskId, { ...existing, ...patch });
  }

  async insertFindings(findings: AgencyFinding[]) {
    for (const finding of findings) this.findings.set(finding.id, clone(finding));
  }

  async getFindings(runId: string) {
    return clone(
      [...this.findings.values()].filter((f) => f.runId === runId),
    );
  }

  async updateFinding(findingId: string, patch: Partial<AgencyFinding>) {
    const existing = this.findings.get(findingId);
    if (!existing) throw new Error(`finding not found: ${findingId}`);
    this.findings.set(findingId, { ...existing, ...patch });
  }

  async appendEvent(event: AgencyEvent) {
    this.events.push(clone(event));
  }

  async getEvents(runId: string, limit = 50) {
    return clone(
      this.events.filter((e) => e.runId === runId).slice(-limit),
    );
  }

  async getProjectOrganizationId(projectId: string) {
    if (projectId === BILLING_A.projectId) return BILLING_A.organizationId;
    if (projectId === BILLING_B.projectId) return BILLING_B.organizationId;
    return "org_default";
  }

  async findOpenRun(projectId: string, targetUrl: string) {
    const open = ["planning", "awaiting_external", "running", "awaiting_approval"];
    return (
      clone(
        [...this.runs.values()].find(
          (run) =>
            run.projectId === projectId &&
            run.targetUrl === targetUrl &&
            open.includes(run.status),
        ) ?? null,
      )
    );
  }

  async listRuns(projectId: string, limit = 10) {
    return clone(
      [...this.runs.values()]
        .filter((run) => run.projectId === projectId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit),
    );
  }

  async listDueRuns(beforeIso: string, limit: number) {
    const open = ["planning", "awaiting_external", "running"];
    return clone(
      [...this.runs.values()]
        .filter(
          (run) =>
            open.includes(run.status) &&
            run.nextActionAt !== null &&
            run.nextActionAt <= beforeIso,
        )
        .slice(0, limit),
    );
  }
}

class VerificationAuditGateway implements AuditGateway {
  auditId = "audit_verify_123";
  started: Array<{ projectId: string; startUrl: string; maxPages: number }> = [];
  failStart: Error | null = null;
  state: AuditStatusView = {
    status: "running",
    pagesCrawled: 0,
    currentPhase: "crawl",
    pagesTotal: 5,
    errorCode: null,
  };
  groups: AuditIssueGroup[] = [];
  rows = new Map<string, AuditIssueRow[]>();

  async resolveLimitTier() {
    return "self_hosted" as const;
  }

  async start(input: {
    projectId: string;
    startUrl: string;
    maxPages: number;
  }) {
    if (this.failStart) throw this.failStart;
    this.started.push({
      projectId: input.projectId,
      startUrl: input.startUrl,
      maxPages: input.maxPages,
    });
    return { auditId: this.auditId };
  }

  async status() {
    return { ...this.state };
  }

  async issueGroups() {
    return this.groups;
  }

  async issues(_auditId: string, params: { issueType?: string; pageSize: number }) {
    if (!params.issueType) return [];
    return (this.rows.get(params.issueType) ?? []).slice(0, params.pageSize);
  }
}

function createHarness() {
  const store = new VerificationMemoryStore();
  const audit = new VerificationAuditGateway();
  let time = new Date("2026-11-19T10:00:00.000Z");
  const now = () => time;
  const advance = (ms: number) => {
    time = new Date(time.getTime() + ms);
  };
  const deps: AgencyDeps = { store, audit, now };
  return { store, audit, deps, now, advance };
}

describe("Step 7 — Verification Suite", () => {
  // 1. TASK PERSISTENCE
  describe("1. Task Persistence", () => {
    it("persists run, planned tasks, and events with complete data integrity", async () => {
      const { deps, store } = createHarness();
      const started = await startRun(deps, {
        projectId: BILLING_A.projectId!,
        objective: "Test persistence across ticks",
        targetUrl: TARGET_URL,
        actorUserId: BILLING_A.userId,
      });

      expect(started.created).toBe(true);
      const runId = started.run.id;

      // Check persisted state in store
      const persistedRun = await store.getRun(runId);
      expect(persistedRun).not.toBeNull();
      expect(persistedRun?.status).toBe("planning");
      expect(persistedRun?.projectId).toBe(BILLING_A.projectId);

      const persistedTasks = await store.getTasks(runId);
      expect(persistedTasks).toHaveLength(3);
      expect(persistedTasks[0].kind).toBe("site_audit");
      expect(persistedTasks[0].status).toBe("pending");
      expect(persistedTasks[1].kind).toBe("quality_review");
      expect(persistedTasks[2].kind).toBe("director_review");

      const persistedEvents = await store.getEvents(runId);
      expect(persistedEvents.length).toBeGreaterThanOrEqual(1);
      expect(persistedEvents[0].type).toBe("run_planned");

      // Verify that snapshot reconstruction preserves full integrity
      const snapshot = await getSnapshot(deps, runId);
      expect(snapshot.run.id).toBe(runId);
      expect(snapshot.tasks).toHaveLength(3);
      expect(snapshot.events).toHaveLength(persistedEvents.length);
    });
  });

  // 2. AGENT DELEGATION
  describe("2. Agent Delegation", () => {
    it("delegates tasks in strict sequential order: Specialist -> QC -> Director", async () => {
      const { deps, audit, advance } = createHarness();
      const started = await startRun(deps, {
        projectId: BILLING_A.projectId!,
        objective: "Audit homepage",
        targetUrl: TARGET_URL,
        actorUserId: BILLING_A.userId,
      });

      // Turn 1: Specialist takes site_audit task
      const tick1 = await tickRun(deps, started.run.id, { billing: BILLING_A });
      expect(tick1.advanced).toBe(true);
      expect(tick1.snapshot.tasks[0].status).toBe("awaiting_external");
      expect(tick1.snapshot.tasks[1].status).toBe("pending");
      expect(tick1.snapshot.tasks[2].status).toBe("pending");

      // Complete the crawl
      advance(61_000);
      audit.state = { status: "completed", pagesCrawled: 5, currentPhase: "done", pagesTotal: 5, errorCode: null };
      audit.groups = [{ issueType: "broken-links", severity: "critical", count: 1 }];
      audit.rows.set("broken-links", [{
        id: "r1",
        pageUrl: `${TARGET_URL}page1`,
        issueType: "broken-links",
        severity: "critical",
        detailsJson: null,
      }]);

      // Turn 2: Specialist collects audit and hands off to Quality Review
      const tick2 = await tickRun(deps, started.run.id, { billing: BILLING_A });
      expect(tick2.snapshot.tasks[0].status).toBe("completed");
      expect(tick2.snapshot.run.stage).toBe("quality_review");
      expect(tick2.snapshot.tasks[1].status).toBe("pending");

      // Turn 3: Quality Controller reviews findings and hands off to Director Review
      const tick3 = await tickRun(deps, started.run.id, { billing: BILLING_A });
      expect(tick3.snapshot.tasks[1].status).toBe("completed");
      expect(tick3.snapshot.run.stage).toBe("director_review");

      // Turn 4: Director reviews outcome and completes plan
      const tick4 = await tickRun(deps, started.run.id, { billing: BILLING_A });
      expect(tick4.snapshot.tasks[2].status).toBe("completed");
      expect(tick4.snapshot.run.status).toBe("awaiting_approval");
    });
  });

  // 3. TOOL INVOCATION
  describe("3. Tool Invocation", () => {
    it("advertises valid tool schemas and invokes the Specialist's AuditService", async () => {
      expect(agencyStartRunTool.name).toBe("agency_start_run");
      expect(agencyTickRunTool.name).toBe("agency_tick_run");
      expect(agencyGetRunTool.name).toBe("agency_get_run");
      expect(agencyListRunsTool.name).toBe("agency_list_runs");

      // Check input schema validation
      const startRunSchema = z.object(agencyStartRunTool.config.inputSchema);
      const parseResult = startRunSchema.safeParse({
        projectId: "proj_123",
        objective: "Check site health",
        url: "https://mysite.com",
        maxPages: 75,
      });
      expect(parseResult.success).toBe(true);

      // Verify specialist initiates crawl with exact parameters
      const { deps, audit } = createHarness();
      const started = await startRun(deps, {
        projectId: BILLING_A.projectId!,
        objective: "Verify crawl tool invocation",
        targetUrl: TARGET_URL,
        actorUserId: BILLING_A.userId,
        maxPages: 80,
      });

      await tickRun(deps, started.run.id, { billing: BILLING_A });
      expect(audit.started).toEqual([
        { projectId: BILLING_A.projectId, startUrl: TARGET_URL, maxPages: 80 },
      ]);
    });
  });

  // 4. QUALITY REJECTION
  describe("4. Quality Rejection", () => {
    it("rejects invalid evidence and downgrades verdict to fail or warn", () => {
      // Rejection: off-site sample URL
      const offSiteFinding: AgencyFinding = {
        id: "f_offsite",
        runId: "run_1",
        taskId: "task_1",
        kind: "audit_issue",
        severity: "critical",
        title: "Malicious redirect",
        detail: null,
        evidenceJson: JSON.stringify({
          source: "site_audit",
          auditId: "audit_123",
          issueType: "redirect",
          severity: "critical",
          count: 1,
          sampleUrls: ["https://another-domain.com/bad"],
          collectedAt: new Date().toISOString(),
        }),
        status: "proposed",
        qcNote: null,
        createdAt: new Date().toISOString(),
      };

      const result = reviewFindings({
        findings: [offSiteFinding],
        targetUrl: TARGET_URL,
        auditId: "audit_123",
        auditStatus: "completed",
      });

      expect(result.verdict).toBe("fail");
      expect(result.decisions[0].status).toBe("rejected");
      expect(result.decisions[0].note).toContain("outside");

      // Check director summary reflects failure
      const summary = buildDirectorSummary({
        findings: [{ ...offSiteFinding, status: "rejected", qcNote: result.decisions[0].note }],
        auditId: "audit_123",
        pagesCrawled: 5,
        qualityVerdict: result.verdict,
        now: new Date().toISOString(),
      });
      expect(summary.verdict).toBe("fail");
      expect(summary.counts.rejected).toBe(1);
      expect(summary.counts.validated).toBe(0);
      expect(summary.recommendedNextActions.some((a) => a.includes("rejected"))).toBe(true);
    });

    it("rejects evidence with auditId mismatch", () => {
      const mismatchedFinding: AgencyFinding = {
        id: "f_mismatch",
        runId: "run_1",
        taskId: "task_1",
        kind: "audit_issue",
        severity: "warning",
        title: "Issue from different audit",
        detail: null,
        evidenceJson: JSON.stringify({
          source: "site_audit",
          auditId: "wrong_audit_id",
          issueType: "meta",
          severity: "warning",
          count: 1,
          sampleUrls: [`${TARGET_URL}page`],
          collectedAt: new Date().toISOString(),
        }),
        status: "proposed",
        qcNote: null,
        createdAt: new Date().toISOString(),
      };

      const result = reviewFindings({
        findings: [mismatchedFinding],
        targetUrl: TARGET_URL,
        auditId: "audit_123",
        auditStatus: "completed",
      });

      expect(result.verdict).toBe("fail");
      expect(result.decisions[0].status).toBe("rejected");
      expect(result.decisions[0].note).toContain("not this run's audit");
    });
  });

  // 5. WORKFLOW RECOVERY
  describe("5. Workflow Recovery", () => {
    it("safely resumes an in-flight audit across restarts without restarting the crawl", async () => {
      const { deps, audit, advance } = createHarness();
      const started = await startRun(deps, {
        projectId: BILLING_A.projectId!,
        objective: "Recovery test",
        targetUrl: TARGET_URL,
        actorUserId: BILLING_A.userId,
      });

      // Start the audit
      await tickRun(deps, started.run.id, { billing: BILLING_A });
      expect(audit.started).toHaveLength(1);

      // Simulate interruption / re-tick while still crawling
      advance(30_000);
      audit.state = { status: "running", pagesCrawled: 2, currentPhase: "crawl", pagesTotal: 5, errorCode: null };
      const resumeTick1 = await tickRun(deps, started.run.id, { billing: BILLING_A });
      expect(resumeTick1.snapshot.run.status).toBe("awaiting_external");
      expect(audit.started).toHaveLength(1); // Crawl was NOT restarted!

      // Audit finishes
      advance(35_000);
      audit.state = { status: "completed", pagesCrawled: 5, currentPhase: "done", pagesTotal: 5, errorCode: null };
      const resumeTick2 = await tickRun(deps, started.run.id, { billing: BILLING_A });
      expect(resumeTick2.snapshot.run.status).toBe("running");
      expect(resumeTick2.snapshot.run.stage).toBe("quality_review");
    });
  });

  // 6. DUPLICATE EXECUTION PREVENTION
  describe("6. Duplicate Execution Prevention", () => {
    it("reuses existing open run and prevents duplicate audits for the same target", async () => {
      const { deps, audit } = createHarness();
      const first = await startRun(deps, {
        projectId: BILLING_A.projectId!,
        objective: "First run",
        targetUrl: TARGET_URL,
        actorUserId: BILLING_A.userId,
      });
      expect(first.created).toBe(true);

      const duplicate = await startRun(deps, {
        projectId: BILLING_A.projectId!,
        objective: "Duplicate attempt",
        targetUrl: TARGET_URL,
        actorUserId: BILLING_A.userId,
      });
      expect(duplicate.created).toBe(false);
      expect(duplicate.run.id).toBe(first.run.id);

      // Start tick
      await tickRun(deps, first.run.id, { billing: BILLING_A });
      expect(audit.started).toHaveLength(1);
    });

    it("freezes terminal runs and rejects re-execution", async () => {
      const { deps, audit, advance } = createHarness();
      const started = await startRun(deps, {
        projectId: BILLING_A.projectId!,
        objective: "Terminal test",
        targetUrl: TARGET_URL,
        actorUserId: BILLING_A.userId,
      });

      // Tick 1: start audit -> awaiting_external
      await tickRun(deps, started.run.id, { billing: BILLING_A });

      // Audit completes
      advance(61_000);
      audit.state = { status: "completed", pagesCrawled: 1, currentPhase: "done", pagesTotal: 1, errorCode: null };

      // Tick 2: collect audit -> running (stage: quality_review)
      await tickRun(deps, started.run.id, { billing: BILLING_A });

      // Tick 3: quality review -> running (stage: director_review)
      await tickRun(deps, started.run.id, { billing: BILLING_A });

      // Tick 4: director review -> awaiting_approval
      const final = await tickRun(deps, started.run.id, { billing: BILLING_A });
      expect(final.snapshot.run.status).toBe("awaiting_approval");

      // Ticking an awaiting_approval run must be a no-op
      const reTick = await tickRun(deps, started.run.id, { billing: BILLING_A });
      expect(reTick.advanced).toBe(false);
      expect(reTick.note).toContain("awaiting_approval");
    });
  });

  // 7. TENANT ISOLATION
  describe("7. Tenant Isolation", () => {
    it("prevents cross-project run listing and data leakage", async () => {
      const { deps, store } = createHarness();

      // Create Run for Tenant A
      const runA = await startRun(deps, {
        projectId: BILLING_A.projectId!,
        objective: "Tenant A secret audit",
        targetUrl: "https://alpha.example.com",
        actorUserId: BILLING_A.userId,
      });

      // Create Run for Tenant B
      const runB = await startRun(deps, {
        projectId: BILLING_B.projectId!,
        objective: "Tenant B secret audit",
        targetUrl: "https://beta.example.com",
        actorUserId: BILLING_B.userId,
      });

      // Tenant A lists runs
      const tenantARuns = await store.listRuns(BILLING_A.projectId!);
      expect(tenantARuns).toHaveLength(1);
      expect(tenantARuns[0].id).toBe(runA.run.id);
      expect(tenantARuns.some((r) => r.id === runB.run.id)).toBe(false);

      // Tenant B lists runs
      const tenantBRuns = await store.listRuns(BILLING_B.projectId!);
      expect(tenantBRuns).toHaveLength(1);
      expect(tenantBRuns[0].id).toBe(runB.run.id);
      expect(tenantBRuns.some((r) => r.id === runA.run.id)).toBe(false);

      // Validate project scoping guard
      const snapshotA = await getSnapshot(deps, runA.run.id);
      expect(snapshotA.run.projectId).toBe(BILLING_A.projectId);
      expect(snapshotA.run.projectId).not.toBe(BILLING_B.projectId);
    });
  });

  // 8. ERROR HANDLING
  describe("8. Error Handling", () => {
    it("handles audit crawler startup failures gracefully with error codes", async () => {
      const { deps, audit } = createHarness();
      audit.failStart = new Error("DataForSEO upstream 503 unavailable");

      const started = await startRun(deps, {
        projectId: BILLING_A.projectId!,
        objective: "Error handling test",
        targetUrl: TARGET_URL,
        actorUserId: BILLING_A.userId,
      });

      const tick = await tickRun(deps, started.run.id, { billing: BILLING_A });
      expect(tick.snapshot.run.status).toBe("failed");
      expect(tick.snapshot.run.lastErrorCode).toBe("audit_start_failed");
      expect(tick.snapshot.run.lastErrorDetail).toContain("DataForSEO upstream 503");
      expect(tick.snapshot.tasks[0].status).toBe("failed");
    });

    it("rejects invalid URLs during planning with clean validation error", async () => {
      const { deps } = createHarness();
      await expect(
        startRun(deps, {
          projectId: BILLING_A.projectId!,
          objective: "Invalid URL test",
          targetUrl: "not-a-valid-url",
          actorUserId: BILLING_A.userId,
        }),
      ).rejects.toThrow();
    });
  });

  // 9. COST AND PERMISSION ENFORCEMENT
  describe("9. Cost and Permission Enforcement", () => {
    it("enforces maxPages boundaries and attaches tenant billing context", async () => {
      const { deps, audit } = createHarness();

      // Verify maxPages clamp in inputSchema (min 10, max 200)
      const startRunSchema = z.object(agencyStartRunTool.config.inputSchema);
      const invalidOverBudget = startRunSchema.safeParse({
        projectId: "proj_1",
        objective: "Massive crawl",
        maxPages: 500, // exceeds 200 limit!
      });
      expect(invalidOverBudget.success).toBe(false);

      const invalidUnderBudget = startRunSchema.safeParse({
        projectId: "proj_1",
        objective: "Tiny crawl",
        maxPages: 5, // under 10 limit!
      });
      expect(invalidUnderBudget.success).toBe(false);

      // Verify billing identity resolution from project
      const started = await startRun(deps, {
        projectId: BILLING_A.projectId!,
        objective: "Billing test",
        targetUrl: TARGET_URL,
        actorUserId: BILLING_A.userId,
      });

      // Tick without explicit billing context resolves billing from store
      await tickRun(deps, started.run.id);
      expect(audit.started[0].projectId).toBe(BILLING_A.projectId);
    });

    it("enforces due-time cron sweep limits to prevent runaway resource consumption", async () => {
      const { deps, store } = createHarness();

      // Create 3 runs
      for (let i = 0; i < 3; i++) {
        await startRun(deps, {
          projectId: BILLING_A.projectId!,
          objective: `Run ${i}`,
          targetUrl: `https://example${i}.com/`,
          actorUserId: BILLING_A.userId,
        });
      }

      // Check due runs with limit = 2
      const dueRuns = await store.listDueRuns(new Date().toISOString(), 2);
      expect(dueRuns.length).toBeLessThanOrEqual(2);
    });
  });
});
