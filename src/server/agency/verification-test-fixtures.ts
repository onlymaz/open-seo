/**
 * In-memory fixtures for the Step 7 verification suite. MOCKED: no network,
 * no database, no provider. Imported only by verification.test.ts.
 */
import { sort } from "remeda";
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

export const BILLING_A: AgencyBillingContext = {
  organizationId: "org_alpha",
  userId: "user_alice",
  userEmail: "alice@alpha.test",
  projectId: "proj_alpha",
};

export const BILLING_B: AgencyBillingContext = {
  organizationId: "org_beta",
  userId: "user_bob",
  userEmail: "bob@beta.test",
  projectId: "proj_beta",
};

export const TARGET_URL = "https://example.com/";

export function clone<T>(value: T): T {
  return structuredClone(value);
}

export class VerificationMemoryStore implements AgencyStore {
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

  async updateRunIfStatus(
    runId: string,
    expected: AgencyRun["status"],
    patch: Partial<AgencyRun>,
  ) {
    const existing = this.runs.get(runId);
    if (!existing || existing.status !== expected) return false;
    this.runs.set(runId, { ...existing, ...patch });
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
      sort(
        [...this.runs.values()].filter((run) => run.projectId === projectId),
        (a, b) => b.createdAt.localeCompare(a.createdAt),
      ).slice(0, limit),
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

export class VerificationAuditGateway implements AuditGateway {
  auditId = "audit_verify_123";
  started: Array<{ projectId: string; startUrl: string; maxPages: number }> = [];
  failStart: Error | null = null;
  state: AuditStatusView = {
    id: this.auditId,
    startUrl: TARGET_URL,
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

export function createHarness() {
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
