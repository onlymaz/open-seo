/**
 * The orchestrator: one deterministic step per call.
 *
 * `tickRun` reads the stored run, picks the first task that can move, executes
 * exactly that task through the specialist or the Quality Controller, writes the
 * outcome, and sets the next action. It never loops over many tasks in one call,
 * because a step that does two things cannot be resumed after the first one.
 *
 * There is no agent-to-agent messaging here. The run row is the only channel:
 * each step writes what it learned, and the next step reads it.
 */
import { AppError } from "@/server/lib/errors";
import {
  buildDirectorSummary,
  getSnapshot,
  startRun,
  type PlanInput,
} from "./director";
import { collectAuditTask, startAuditTask } from "./audit-specialist";
import { runStrikingDistanceTask } from "./ctr-specialist";
import { runCompetitorAnalysisTask } from "./competitor-specialist";
import { runBlogPostTask } from "./blog-specialist";
import { reviewFindings } from "./quality";
import { appendEvent } from "./events";
import {
  auditTaskOutputSchema,
  parseJsonWithSchema,
  qualityOutputSchema,
} from "./json";
import type {
  AgencyBillingContext,
  AgencyDeps,
  AgencyRun,
  AgencyRunSnapshot,
  AgencyTask,
  AgencyTickResult,
} from "./types";

/** How long a finished run waits for a human before it is only a record. */
export const APPROVAL_WINDOW_MS = 24 * 60 * 60_000;

const TERMINAL_STATUSES = new Set<AgencyRun["status"]>([
  "completed",
  "failed",
  "awaiting_approval",
]);

function isRunnable(task: AgencyTask) {
  return task.status === "pending" || task.status === "awaiting_external";
}

function result(
  advanced: boolean,
  note: string,
  snapshot: AgencyRunSnapshot,
): AgencyTickResult {
  return { advanced, note, snapshot };
}

/**
 * Advance one run by one step.
 *
 * `dueOnly` is what a cron sweep passes: a run whose `nextActionAt` is in the
 * future is skipped entirely, so polling frequency never changes behaviour.
 */
export async function tickRun(
  deps: AgencyDeps,
  runId: string,
  options: { dueOnly?: boolean; billing?: AgencyBillingContext } = {},
): Promise<AgencyTickResult> {
  const run = await deps.store.getRun(runId);
  if (!run) throw new AppError("NOT_FOUND", "Agency run not found.");

  if (TERMINAL_STATUSES.has(run.status)) {
    return result(
      false,
      `Run is ${run.status}; nothing to advance.`,
      await getSnapshot(deps, runId),
    );
  }

  const now = deps.now();
  if (options.dueOnly && run.nextActionAt && run.nextActionAt > now.toISOString()) {
    return result(
      false,
      `Not due until ${run.nextActionAt}.`,
      await getSnapshot(deps, runId),
    );
  }

  const tasks = await deps.store.getTasks(runId);
  const task = tasks.find(isRunnable);

  if (!task) {
    await deps.store.updateRun(run.id, {
      status: "completed",
      stage: "done",
      summaryJson: run.summaryJson,
      nextActionKind: null,
      nextActionAt: null,
      completedAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
    await appendEvent(deps, {
      runId: run.id,
      type: "run_completed",
      message: "Every planned task finished.",
    });
    return result(
      true,
      "Run completed: every planned task finished.",
      await getSnapshot(deps, runId),
    );
  }

  switch (task.kind) {
    case "site_audit": {
      if (task.status === "pending") {
        await startAuditTask(deps, {
          run,
          task,
          billing: options.billing ?? (await resolveBilling(deps, run)),
        });
        return result(
          true,
          "Site audit started; the run now waits on the crawl.",
          await getSnapshot(deps, runId),
        );
      }
      await collectAuditTask(deps, { run, task });
      return result(
        true,
        "Checked the site audit and recorded what it returned.",
        await getSnapshot(deps, runId),
      );
    }
    case "striking_distance": {
      await runStrikingDistanceTask(deps, {
        run,
        task,
        billing: options.billing ?? (await resolveBilling(deps, run)),
      });
      return result(
        true,
        "Striking-distance analysis finished; CTR opportunities recorded.",
        await getSnapshot(deps, runId),
      );
    }
    case "competitor_analysis": {
      await runCompetitorAnalysisTask(deps, {
        run,
        task,
        billing: options.billing ?? (await resolveBilling(deps, run)),
      });
      return result(
        true,
        "Competitor gap analysis finished; intelligence findings recorded.",
        await getSnapshot(deps, runId),
      );
    }
    case "blog_generation": {
      await runBlogPostTask(
        deps,
        run,
        task,
        options.billing ?? (await resolveBilling(deps, run)),
      );
      return result(
        true,
        "Blog generation finished; long-form SEO article drafted and ready.",
        await getSnapshot(deps, runId),
      );
    }
    case "quality_review": {
      await runQualityReview(deps, { run, task, tasks });
      return result(
        true,
        "Quality review finished; findings were validated or rejected.",
        await getSnapshot(deps, runId),
      );
    }
    case "director_review": {
      await runDirectorReview(deps, { run, task, tasks });
      return result(
        true,
        "Director summarised the outcome and is waiting for approval.",
        await getSnapshot(deps, runId),
      );
    }
    default: {
      const nowIso = deps.now().toISOString();
      await deps.store.updateTask(task.id, {
        status: "failed",
        errorCode: "unsupported_task_kind",
        finishedAt: nowIso,
      });
      await deps.store.updateRun(run.id, {
        status: "failed",
        nextActionKind: null,
        nextActionAt: null,
        completedAt: nowIso,
        lastErrorCode: "unsupported_task_kind",
        lastErrorDetail: `No executor for task kind "${task.kind}".`,
        updatedAt: nowIso,
      });
      await appendEvent(deps, {
        runId: run.id,
        taskId: task.id,
        type: "step_failed",
        message: `No executor for task kind "${task.kind}".`,
      });
      return result(
        true,
        `Run failed: no executor for "${task.kind}".`,
        await getSnapshot(deps, runId),
      );
    }
  }
}

async function runQualityReview(
  deps: AgencyDeps,
  input: { run: AgencyRun; task: AgencyTask; tasks: AgencyTask[] },
): Promise<void> {
  const { run, task, tasks } = input;
  const auditTask = tasks.find((candidate) => candidate.seq === 1);
  const auditId = auditTask?.providerRef ?? null;
  const auditOutput = parseJsonWithSchema(
    auditTask?.outputJson ?? null,
    auditTaskOutputSchema,
  );
  const auditStatus =
    auditOutput?.auditStatus === "completed" || auditOutput?.auditStatus === "failed"
      ? auditOutput.auditStatus
      : "unknown";

  await deps.store.updateTask(task.id, {
    status: "running",
    attempt: task.attempt + 1,
    startedAt: deps.now().toISOString(),
  });

  const findings = await deps.store.getFindings(run.id);
  const review = reviewFindings({
    findings,
    targetUrl: run.targetUrl,
    auditId,
    auditStatus,
  });

  for (const decision of review.decisions) {
    await deps.store.updateFinding(decision.findingId, {
      status: decision.status,
      qcNote: decision.note,
    });
  }

  const now = deps.now();
  await deps.store.updateTask(task.id, {
    status: "completed",
    outputJson: JSON.stringify(review),
    finishedAt: now.toISOString(),
  });

  if (review.verdict === "fail") {
    await deps.store.updateRun(run.id, {
      status: "failed",
      stage: "quality_review",
      nextActionKind: null,
      nextActionAt: null,
      completedAt: now.toISOString(),
      lastErrorCode: "quality_review_failed",
      lastErrorDetail:
        "No finding was supported by the audit record, so nothing can be reported.",
      updatedAt: now.toISOString(),
    });
    await appendEvent(deps, {
      runId: run.id,
      taskId: task.id,
      type: "quality_review_failed",
      message:
        "Quality review rejected every finding; the run stops rather than reporting unsupported claims.",
      data: { counts: review.counts },
    });
    return;
  }

  await deps.store.updateRun(run.id, {
    status: "running",
    stage: "director_review",
    nextActionKind: "director_review",
    nextActionAt: now.toISOString(),
    updatedAt: now.toISOString(),
  });
  await appendEvent(deps, {
    runId: run.id,
    taskId: task.id,
    type: "quality_review_completed",
    message: `Quality verdict: ${review.verdict} (${review.counts.validated} validated, ${review.counts.rejected} rejected).`,
    data: { verdict: review.verdict, counts: review.counts },
  });
}

async function runDirectorReview(
  deps: AgencyDeps,
  input: { run: AgencyRun; task: AgencyTask; tasks: AgencyTask[] },
): Promise<void> {
  const { run, task, tasks } = input;
  const qualityTask = tasks.find((candidate) => candidate.seq === 2);
  const qualityOutput = parseJsonWithSchema(
    qualityTask?.outputJson ?? null,
    qualityOutputSchema,
  );
  // A missing quality verdict means the review did not record one; "warn" is
  // the honest default, because "pass" would overstate what is known.
  const qualityVerdict = qualityOutput?.verdict ?? "warn";

  const auditTask = tasks.find((candidate) => candidate.seq === 1);
  const auditOutput = parseJsonWithSchema(
    auditTask?.outputJson ?? null,
    auditTaskOutputSchema,
  );
  const findings = await deps.store.getFindings(run.id);

  const now = deps.now();
  const summary = buildDirectorSummary({
    findings,
    auditId: auditTask?.providerRef ?? null,
    pagesCrawled: auditOutput?.pagesCrawled ?? null,
    qualityVerdict,
    now: now.toISOString(),
  });

  await deps.store.updateTask(task.id, {
    status: "completed",
    attempt: task.attempt + 1,
    startedAt: now.toISOString(),
    outputJson: JSON.stringify(summary),
    finishedAt: now.toISOString(),
  });

  await deps.store.updateRun(run.id, {
    status: "awaiting_approval",
    stage: "human_approval",
    nextActionKind: "await_approval",
    nextActionAt: new Date(now.getTime() + APPROVAL_WINDOW_MS).toISOString(),
    summaryJson: JSON.stringify(summary),
    updatedAt: now.toISOString(),
  });

  await appendEvent(deps, {
    runId: run.id,
    taskId: task.id,
    type: "director_review_completed",
    message:
      `Director verdict: ${summary.verdict}. ${summary.counts.validated} validated finding(s), ` +
      `${summary.counts.critical} critical / ${summary.counts.warning} warning.`,
    data: { verdict: summary.verdict, counts: summary.counts },
  });
  await appendEvent(deps, {
    runId: run.id,
    type: "awaiting_approval",
    message:
      "Waiting for a human to approve the next step. Nothing was published and no external message was sent.",
    data: { nextActions: summary.recommendedNextActions },
  });
}

/**
 * Advance every run whose next action is due. This is what a cron entry calls;
 * it is safe to call more often than needed because each run is gated on its own
 * `nextActionAt`.
 */
export async function sweepDueRuns(
  deps: AgencyDeps,
  options: { limit?: number } = {},
): Promise<AgencyTickResult[]> {
  const due = await deps.store.listDueRuns(
    deps.now().toISOString(),
    options.limit ?? 5,
  );
  const results: AgencyTickResult[] = [];
  for (const run of due) {
    try {
      results.push(await tickRun(deps, run.id, { dueOnly: true }));
    } catch (error) {
      // One broken run must not stop the sweep; its own error row is the record.
      await appendEvent(deps, {
        runId: run.id,
        type: "tick_failed",
        message: error instanceof Error ? error.message : String(error),
      });
      results.push({
        advanced: false,
        note: "Tick failed; see the run's events.",
        snapshot: await getSnapshot(deps, run.id),
      });
    }
  }
  return results;
}

/**
 * The whole slice in one call, for a caller that wants an answer rather than a
 * state machine: plan, then tick until the run stops moving. Bounded, because a
 * crawl that never finishes must not hold the request open.
 */
export async function runObjective(
  deps: AgencyDeps,
  input: PlanInput & {
    billing: AgencyBillingContext;
    maxSteps?: number;
  },
): Promise<AgencyTickResult> {
  const started = await startRun(deps, input);
  let last: AgencyTickResult = {
    advanced: false,
    note: started.created ? "Run planned." : "An open run already covered this.",
    snapshot: started.snapshot,
  };
  const maxSteps = input.maxSteps ?? 4;
  for (let step = 0; step < maxSteps; step += 1) {
    if (TERMINAL_STATUSES.has(last.snapshot.run.status)) break;
    last = await tickRun(deps, started.run.id, { billing: input.billing });
    if (!last.advanced) break;
    // The audit is asynchronous: once the run is parked on it, stop driving and
    // let the scheduler pick it up when the crawl is due.
    if (last.snapshot.run.status === "awaiting_external") break;
  }
  return last;
}

/**
 * Rebuild the identity tuple for a tick that arrived without one (a cron
 * sweep). The organization comes from the project, so hosted capacity and
 * credit accounting still see the right account.
 */
async function resolveBilling(
  deps: AgencyDeps,
  run: AgencyRun,
): Promise<AgencyBillingContext> {
  const organizationId =
    (await deps.store.getProjectOrganizationId(run.projectId)) ?? run.projectId;
  return {
    organizationId,
    userId: run.createdByUserId,
    userEmail: "",
    projectId: run.projectId,
  };
}

export { startRun, getSnapshot };
export type { PlanInput };
