/**
 * Shared in-memory fixtures for the agency tests. MOCKED: no network, no
 * database, no provider. Imported only by *.test.ts files.
 */
import { sort } from "remeda";
import { expect } from "vitest";
import { z } from "zod";
import { startRun, tickRun } from "./orchestrator";
import { parseJsonWithSchema } from "./json";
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

export const BILLING: AgencyBillingContext = {
  organizationId: "org_fixture",
  userId: "user_fixture",
  userEmail: "fixture@example.com",
  projectId: "proj_fixture",
};

export const TARGET = "https://example.com/";

export function clone<T>(value: T): T {
  return structuredClone(value);
}

export const evidenceSchema = z.object({
  auditId: z.string(),
  sampleUrls: z.array(z.string()),
});

export const summarySchema = z.object({
  verdict: z.string(),
  counts: z.record(z.string(), z.number()),
  recommendedNextActions: z.array(z.string()),
});

/** Read a JSON column the way production code does, failing loudly in tests. */
export function readJson<S extends z.ZodType>(raw: string | null, schema: S): z.output<S> {
  const parsed = parseJsonWithSchema(raw, schema);
  if (!parsed) throw new Error(`unexpected JSON in test: ${raw ?? "null"}`);
  return parsed;
}

export class MemoryStore implements AgencyStore {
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

  async getProjectOrganizationId() {
    return BILLING.organizationId;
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

  async listRuns(projectId: string, limit: number) {
    return clone(
      [...this.runs.values()]
        .filter((run) => run.projectId === projectId)
        .slice(0, limit),
    );
  }

  async updateRun(runId: string, patch: Partial<AgencyRun>) {
    const run = this.runs.get(runId);
    if (!run) throw new Error(`missing run ${runId}`);
    Object.assign(run, patch);
  }

  async updateRunIfStatus(
    runId: string,
    expected: AgencyRun["status"],
    patch: Partial<AgencyRun>,
  ) {
    const run = this.runs.get(runId);
    if (!run || run.status !== expected) return false;
    Object.assign(run, patch);
    return true;
  }

  async getTasks(runId: string) {
    return clone(
      sort(
        [...this.tasks.values()].filter((task) => task.runId === runId),
        (a, b) => a.seq - b.seq,
      ),
    );
  }

  async updateTask(taskId: string, patch: Partial<AgencyTask>) {
    const task = this.tasks.get(taskId);
    if (!task) throw new Error(`missing task ${taskId}`);
    Object.assign(task, patch);
  }

  async getFindings(runId: string) {
    return clone(
      [...this.findings.values()].filter((f) => f.runId === runId),
    );
  }

  async insertFindings(findings: AgencyFinding[]) {
    for (const finding of findings) this.findings.set(finding.id, clone(finding));
  }

  async updateFinding(findingId: string, patch: Partial<AgencyFinding>) {
    const finding = this.findings.get(findingId);
    if (!finding) throw new Error(`missing finding ${findingId}`);
    Object.assign(finding, patch);
  }

  async appendEvent(event: AgencyEvent) {
    this.events.push(clone(event));
  }

  async getEvents(runId: string, limit: number) {
    return clone(
      this.events.filter((event) => event.runId === runId).slice(-limit),
    );
  }
}

export class FakeAudit implements AuditGateway {
  started: Array<{ projectId: string; startUrl: string; maxPages: number }> = [];
  auditId = "audit_fixture_1";
  failStart: Error | null = null;
  state: AuditStatusView = {
    id: this.auditId,
    startUrl: TARGET,
    status: "running",
    pagesCrawled: 0,
    pagesTotal: 10,
    currentPhase: "crawl",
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

  async issues(
    _auditId: string,
    params: { issueType?: string; pageSize: number },
  ) {
    if (!params.issueType) return [];
    return (this.rows.get(params.issueType) ?? []).slice(0, params.pageSize);
  }
}

export class Clock {
  private value: Date;
  constructor(initial: Date = new Date("2026-11-19T09:00:00.000Z")) {
    this.value = initial;
  }
  now = () => this.value;
  advance(ms: number) {
    this.value = new Date(this.value.getTime() + ms);
  }
}

export function harness() {
  const store = new MemoryStore();
  const audit = new FakeAudit();
  const clock = new Clock();
  const deps: AgencyDeps = { store, audit, now: clock.now };
  return { store, audit, clock, deps };
}

export function issueRow(issueType: string, pageUrl: string): AuditIssueRow {
  return {
    id: `row_${issueType}_${pageUrl}`,
    pageUrl,
    issueType,
    severity: "critical",
    detailsJson: null,
  };
}

export async function startPlanned(deps: AgencyDeps) {
  const started = await startRun(deps, {
    projectId: BILLING.projectId!,
    objective: "Audit the homepage and report what blocks indexing.",
    targetUrl: TARGET,
    actorUserId: BILLING.userId,
  });
  return started;
}

export async function runToApproval(h: ReturnType<typeof harness>) {
  const started = await startPlanned(h.deps);
  await tickRun(h.deps, started.run.id, { billing: BILLING });
  h.clock.advance(61_000);
  h.audit.state = { ...h.audit.state, status: "completed", pagesCrawled: 10 };
  h.audit.groups = [];
  await tickRun(h.deps, started.run.id, { billing: BILLING });
  await tickRun(h.deps, started.run.id, { billing: BILLING });
  const final = await tickRun(h.deps, started.run.id, { billing: BILLING });
  expect(final.snapshot.run.status).toBe("awaiting_approval");
  return started.run.id;
}
