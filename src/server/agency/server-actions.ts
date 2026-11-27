/**
 * Server Actions and API layer for the Autonomous Agency.
 *
 * Provides type-safe server functions for starting agency runs, checking status,
 * querying the human approval queue, and submitting approval decisions.
 */
import { AppError } from "@/server/lib/errors";
import { decideRun } from "./approval";
import { startRun } from "./director";
import { tickRun } from "./orchestrator";
import type {
  AgencyDeps,
  AgencyFinding,
  AgencyRun,
  AgencyTask,
} from "./types";

/**
 * Resolves agency dependencies: returns injected deps or lazily imports
 * production runtime to keep test runners free of worker bindings.
 */
async function resolveDeps(deps?: AgencyDeps): Promise<AgencyDeps> {
  if (deps) return deps;
  const { createAgencyRuntime } = await import("./runtime");
  return createAgencyRuntime();
}

export type TriggerAgencyMissionParams = {
  projectId: string;
  objective: string;
  targetUrl: string;
  auditId?: string;
  actorUserId?: string;
  maxPages?: number;
};

export type TriggerAgencyMissionResult = {
  runId: string;
  status: string;
  stage: string;
};

export type ApprovalQueueItem = {
  run: AgencyRun;
  tasks: AgencyTask[];
  findings: AgencyFinding[];
  summary: unknown;
};

export type SubmitRunDecisionParams = {
  runId: string;
  decision: "approve" | "reject";
  reviewer: string;
  feedback?: string;
};

export type SubmitRunDecisionResult = {
  success: boolean;
  newStatus: string;
};

/**
 * Triggers an autonomous agency mission.
 *
 * Starts a run via `startRun`, attaches an optional existing audit if provided,
 * and executes initial ticks until the run reaches `awaiting_approval`, `completed`,
 * or needs external / human intervention (such as an asynchronous crawl).
 */
export async function triggerAgencyMission(
  params: TriggerAgencyMissionParams,
  deps?: AgencyDeps,
): Promise<TriggerAgencyMissionResult> {
  const d = await resolveDeps(deps);

  const started = await startRun(d, {
    projectId: params.projectId,
    objective: params.objective,
    targetUrl: params.targetUrl,
    actorUserId: params.actorUserId ?? "agency_system",
    maxPages: params.maxPages,
  });

  // If a pre-existing audit ID was supplied and this run was just planned with a site_audit task,
  // link the audit directly so tick execution can collect findings rather than launching a new crawl.
  if (params.auditId && started.created) {
    const tasks = await d.store.getTasks(started.run.id);
    const auditTask = tasks.find((t) => t.seq === 1 && t.kind === "site_audit");
    if (auditTask && auditTask.status === "pending") {
      const nowIso = d.now().toISOString();
      await d.store.updateTask(auditTask.id, {
        status: "awaiting_external",
        providerRef: params.auditId,
        outputJson: JSON.stringify({ auditId: params.auditId }),
        startedAt: nowIso,
      });
      await d.store.updateRun(started.run.id, {
        status: "awaiting_external",
        stage: "site_audit",
        nextActionKind: "site_audit",
        nextActionAt: nowIso,
        updatedAt: nowIso,
      });
    }
  }

  let currentRun = (await d.store.getRun(started.run.id)) ?? started.run;

  // Execute ticks until awaiting approval, terminal state, or waiting on external systems
  const MAX_INITIAL_TICKS = 10;
  for (let step = 0; step < MAX_INITIAL_TICKS; step++) {
    if (
      currentRun.status === "awaiting_approval" ||
      currentRun.status === "completed" ||
      currentRun.status === "failed"
    ) {
      break;
    }

    // Awaiting external (e.g. crawl in progress) requires waiting for external completion
    if (step > 0 && currentRun.status === "awaiting_external") {
      break;
    }

    const tickResult = await tickRun(d, currentRun.id);
    currentRun = tickResult.snapshot.run;

    if (!tickResult.advanced) {
      break;
    }
  }

  return {
    runId: currentRun.id,
    status: currentRun.status,
    stage: currentRun.stage,
  };
}

/**
 * Returns the current status and state of an agency run.
 */
export async function getAgencyRunStatus(
  runId: string,
  deps?: AgencyDeps,
): Promise<AgencyRun | null> {
  const d = await resolveDeps(deps);
  return d.store.getRun(runId);
}

/**
 * Fetches all runs awaiting human review and approval for a specific project.
 */
export async function getAgencyApprovalQueue(
  projectId: string,
  deps?: AgencyDeps,
): Promise<ApprovalQueueItem[]> {
  const d = await resolveDeps(deps);
  const runs = await d.store.listRuns(projectId, 100);
  const pendingRuns = runs.filter((run) => run.status === "awaiting_approval");

  const queue = await Promise.all(
    pendingRuns.map(async (run) => {
      const [tasks, findings] = await Promise.all([
        d.store.getTasks(run.id),
        d.store.getFindings(run.id),
      ]);

      let summary: unknown = null;
      if (run.summaryJson) {
        try {
          summary = JSON.parse(run.summaryJson);
        } catch {
          summary = run.summaryJson;
        }
      }

      return {
        run,
        tasks,
        findings,
        summary,
      };
    }),
  );

  return queue;
}

/**
 * Submits a human decision (approve or reject) for an agency run awaiting approval.
 */
export async function submitRunDecision(
  params: SubmitRunDecisionParams,
  deps?: AgencyDeps,
): Promise<SubmitRunDecisionResult> {
  const d = await resolveDeps(deps);
  const run = await d.store.getRun(params.runId);
  if (!run) {
    throw new AppError("NOT_FOUND", `Agency run ${params.runId} not found.`);
  }

  const result = await decideRun(d, {
    projectId: run.projectId,
    runId: params.runId,
    decision: params.decision,
    actorUserId: params.reviewer,
    note:
      params.feedback?.trim() ||
      (params.decision === "reject" ? "Rejected by reviewer" : undefined),
  });

  return {
    success: true,
    newStatus: result.snapshot.run.status,
  };
}
