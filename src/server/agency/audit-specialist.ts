/**
 * The specialist end of the slice: it invokes an existing OpenSEO capability.
 *
 * A site audit is asynchronous — `startAudit` only creates the audit and starts
 * the crawl workflow. The specialist therefore has two halves: `startAuditTask`
 * launches the crawl and parks the task on its audit id, and `collectAuditTask`
 * harvests the stored results once the crawl reports a terminal state. Both
 * write to the run, so a process restart loses nothing.
 */
import { getIssueDescriptor } from "@/shared/audit-issues";
import type {
  AgencyBillingContext,
  AgencyDeps,
  AgencyFinding,
  AgencyRun,
  AgencySeverity,
  AgencyTask,
  AuditIssueGroup,
} from "./types";
import { appendEvent, newId } from "./events";
import {
  parseJsonObject,
  parseJsonWithSchema,
  siteAuditInputSchema,
} from "./json";

/** How long to wait before looking at a running audit again. */
const AUDIT_POLL_INTERVAL_MS = 60_000;
/** Bounded: a sprawling audit must not turn into an unbounded findings table. */
const MAX_FINDINGS_PER_RUN = 50;
const SAMPLE_URLS_PER_FINDING = 5;

const SEVERITIES: AgencySeverity[] = ["critical", "warning", "info"];

function isSeverity(value: unknown): value is AgencySeverity {
  if (typeof value !== "string") return false;
  return SEVERITIES.some((candidate) => candidate === value);
}

function parseInput(task: AgencyTask): {
  url: string;
  maxPages: number;
} {
  const parsed = parseJsonWithSchema(task.inputJson, siteAuditInputSchema);
  if (!parsed) {
    throw new Error("site_audit task is missing its url or page budget");
  }
  return { url: parsed.url, maxPages: parsed.maxPages };
}

function parseOutput(task: AgencyTask): Record<string, unknown> {
  return parseJsonObject(task.outputJson);
}

/**
 * Launch the crawl. The audit id is the task's provider reference — the only
 * handle needed to resume, which is why it is stored before any waiting.
 */
export async function startAuditTask(
  deps: AgencyDeps,
  input: {
    run: AgencyRun;
    task: AgencyTask;
    billing: AgencyBillingContext;
  },
): Promise<void> {
  const { run, task, billing } = input;
  const { url, maxPages } = parseInput(task);
  const now = deps.now();

  await deps.store.updateTask(task.id, {
    status: "running",
    attempt: task.attempt + 1,
    startedAt: now.toISOString(),
    errorCode: null,
  });

  try {
    const limitTier = await deps.audit.resolveLimitTier(billing);
    const { auditId } = await deps.audit.start({
      actorUserId: run.createdByUserId,
      billingCustomer: billing,
      projectId: run.projectId,
      startUrl: url,
      maxPages,
      // Lighthouse multiplies a 1-2 minute crawl into a many-minute wait and
      // this slice only needs issues. A later step can request it explicitly.
      lighthouseStrategy: "none",
      limitTier,
      renderJavaScript: false,
    });

    await deps.store.updateTask(task.id, {
      status: "awaiting_external",
      providerRef: auditId,
      outputJson: JSON.stringify({ auditId, limitTier, maxPages }),
    });
    await deps.store.updateRun(run.id, {
      status: "awaiting_external",
      stage: "site_audit",
      nextActionKind: "site_audit",
      nextActionAt: new Date(
        now.getTime() + AUDIT_POLL_INTERVAL_MS,
      ).toISOString(),
      updatedAt: now.toISOString(),
    });
    await appendEvent(deps, {
      runId: run.id,
      taskId: task.id,
      type: "audit_started",
      message: `Started site audit ${auditId} for ${url} (${maxPages} pages, tier ${limitTier}).`,
      data: { auditId, limitTier, maxPages },
    });
  } catch (error) {
    await failTask(deps, {
      run,
      task,
      errorCode: "audit_start_failed",
      detail: errorMessage(error),
    });
  }
}

/**
 * Harvest the crawl. While it runs, the task stays parked and the run only
 * records progress it has not already recorded — a poll every minute must not
 * add an event every minute.
 */
export async function collectAuditTask(
  deps: AgencyDeps,
  input: { run: AgencyRun; task: AgencyTask },
): Promise<void> {
  const { run, task } = input;
  const auditId = task.providerRef;
  if (!auditId) {
    await failTask(deps, {
      run,
      task,
      errorCode: "audit_reference_missing",
      detail: "The task has no audit id to resume from.",
    });
    return;
  }

  const now = deps.now();
  let status;
  try {
    status = await deps.audit.status(auditId, run.projectId);
  } catch (error) {
    // A status read can fail transiently. Park and retry rather than failing
    // the run on one bad poll; the crawl itself is unaffected.
    await deps.store.updateRun(run.id, {
      status: "awaiting_external",
      nextActionAt: new Date(
        now.getTime() + AUDIT_POLL_INTERVAL_MS,
      ).toISOString(),
      updatedAt: now.toISOString(),
    });
    await appendEvent(deps, {
      runId: run.id,
      taskId: task.id,
      type: "audit_poll_failed",
      message: `Could not read audit status: ${errorMessage(error)}. Will retry.`,
    });
    return;
  }

  if (status.status === "running") {
    const previous = parseOutput(task).lastPagesCrawled;
    const changed = previous !== status.pagesCrawled;
    await deps.store.updateTask(task.id, {
      outputJson: JSON.stringify({
        ...parseOutput(task),
        auditId,
        lastPagesCrawled: status.pagesCrawled,
        pagesTotal: status.pagesTotal,
        phase: status.currentPhase,
      }),
    });
    await deps.store.updateRun(run.id, {
      status: "awaiting_external",
      stage: "site_audit",
      nextActionKind: "site_audit",
      nextActionAt: new Date(
        now.getTime() + AUDIT_POLL_INTERVAL_MS,
      ).toISOString(),
      updatedAt: now.toISOString(),
    });
    if (changed) {
      await appendEvent(deps, {
        runId: run.id,
        taskId: task.id,
        type: "audit_progress",
        message: `Crawl progress: ${status.pagesCrawled}/${status.pagesTotal} pages (${status.currentPhase}).`,
        data: { auditId, pagesCrawled: status.pagesCrawled },
      });
    }
    return;
  }

  // Terminal. A failed crawl keeps whatever it collected, and that partial
  // evidence is still reviewed — the run records the failure so the report can
  // say the audit was incomplete.
  const groups = await deps.audit.issueGroups(auditId);
  const findings = await buildFindings(deps, {
    run,
    task,
    auditId,
    groups,
    now,
  });

  await deps.store.updateTask(task.id, {
    status:
      status.status === "failed" && groups.length === 0
        ? "failed"
        : "completed",
    outputJson: JSON.stringify({
      auditId,
      auditStatus: status.status,
      pagesCrawled: status.pagesCrawled,
      pagesTotal: status.pagesTotal,
      issueTypes: groups.length,
      findings: findings.length,
      errorCode: status.errorCode,
    }),
    finishedAt: now.toISOString(),
    errorCode:
      status.status === "failed" ? (status.errorCode ?? "audit_failed") : null,
  });

  await deps.store.updateRun(run.id, {
    status:
      status.status === "failed" && groups.length === 0 ? "failed" : "running",
    stage: "quality_review",
    nextActionKind:
      status.status === "failed" && groups.length === 0
        ? null
        : "quality_review",
    nextActionAt:
      status.status === "failed" && groups.length === 0
        ? null
        : now.toISOString(),
    completedAt:
      status.status === "failed" && groups.length === 0
        ? now.toISOString()
        : null,
    lastErrorCode:
      status.status === "failed" ? (status.errorCode ?? "audit_failed") : null,
    lastErrorDetail:
      status.status === "failed"
        ? "The crawl stopped early. Findings cover only the pages it reached."
        : null,
    updatedAt: now.toISOString(),
  });

  await appendEvent(deps, {
    runId: run.id,
    taskId: task.id,
    type: "audit_collected",
    message:
      status.status === "completed"
        ? `Audit ${auditId} finished: ${status.pagesCrawled} pages, ${findings.length} findings across ${groups.length} issue types.`
        : `Audit ${auditId} stopped early (${status.errorCode ?? "failed"}) after ${status.pagesCrawled} pages; collected ${findings.length} partial findings.`,
    data: {
      auditId,
      auditStatus: status.status,
      pagesCrawled: status.pagesCrawled,
      findings: findings.length,
    },
  });
}

async function buildFindings(
  deps: AgencyDeps,
  input: {
    run: AgencyRun;
    task: AgencyTask;
    auditId: string;
    groups: AuditIssueGroup[];
    now: Date;
  },
): Promise<AgencyFinding[]> {
  const findings: AgencyFinding[] = [];
  for (const group of input.groups.slice(0, MAX_FINDINGS_PER_RUN)) {
    const descriptor = getIssueDescriptor(group.issueType);
    const severity = isSeverity(group.severity)
      ? group.severity
      : (descriptor?.severity ?? "info");
    const samples = await deps.audit.issues(input.auditId, {
      issueType: group.issueType,
      page: 1,
      pageSize: SAMPLE_URLS_PER_FINDING,
    });

    findings.push({
      id: newId("find"),
      runId: input.run.id,
      taskId: input.task.id,
      kind: "audit_issue",
      severity,
      title: descriptor?.title ?? group.issueType,
      detail: descriptor?.howToFix ?? null,
      evidenceJson: JSON.stringify({
        source: "site_audit",
        auditId: input.auditId,
        issueType: group.issueType,
        severity,
        count: group.count,
        sampleUrls: samples.map((row) => row.pageUrl),
        collectedAt: input.now.toISOString(),
      }),
      status: "proposed",
      qcNote: null,
      createdAt: input.now.toISOString(),
    });
  }

  if (findings.length > 0) {
    await deps.store.insertFindings(findings);
  }
  return findings;
}

async function failTask(
  deps: AgencyDeps,
  input: {
    run: AgencyRun;
    task: AgencyTask;
    errorCode: string;
    detail: string;
  },
): Promise<void> {
  const now = deps.now().toISOString();
  await deps.store.updateTask(input.task.id, {
    status: "failed",
    errorCode: input.errorCode,
    finishedAt: now,
  });
  await deps.store.updateRun(input.run.id, {
    status: "failed",
    nextActionKind: null,
    nextActionAt: null,
    completedAt: now,
    lastErrorCode: input.errorCode,
    lastErrorDetail: input.detail,
    updatedAt: now,
  });
  await appendEvent(deps, {
    runId: input.run.id,
    taskId: input.task.id,
    type: "step_failed",
    message: `${input.task.kind} failed: ${input.detail}`,
    data: { errorCode: input.errorCode },
  });
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/** Exported so the Quality Controller can reuse the same truncation rule. */
function boundDetail(value: string | null, max = 600): string | null {
  if (!value) return null;
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}
