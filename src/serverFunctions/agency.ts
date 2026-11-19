import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  decideRun,
  getSnapshot,
  jsonObjectSchema,
  parseJsonWithSchema,
  runObjective,
  tickRun,
  type AgencyRun,
  type AgencyRunSnapshot,
} from "@/server/agency";
import { createAgencyRuntime } from "@/server/agency/runtime";
import { AppError } from "@/server/lib/errors";
import { requireProjectContext } from "@/serverFunctions/middleware";

// The agency's read and decide path for the app. The same functions back the
// agency_* MCP tools; here the caller is the signed-in user on a project page.
// Nothing reachable from this file publishes content or sends a message.

const DEFAULT_OBJECTIVE =
  "Audit the site and report what hurts indexing or search appearance.";

const runRefSchema = z.object({
  projectId: z.string().min(1),
  runId: z.string().min(1),
});

function parseJson(raw: string | null) {
  return raw ? parseJsonWithSchema(raw, jsonObjectSchema) : null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/** Fixed, serializable fields: the page never handles free-form JSON. */
function readSummary(raw: string | null) {
  const summary = parseJson(raw);
  return {
    verdict: typeof summary?.verdict === "string" ? summary.verdict : null,
    nextActions: stringList(summary?.recommendedNextActions),
  };
}

function readEvidence(raw: string) {
  const evidence = parseJson(raw);
  return {
    count: typeof evidence?.count === "number" ? evidence.count : null,
    sampleUrls: stringList(evidence?.sampleUrls),
  };
}

function viewRun(run: AgencyRun) {
  return {
    id: run.id,
    targetUrl: run.targetUrl,
    status: run.status,
    stage: run.stage,
    createdAt: run.createdAt,
    completedAt: run.completedAt,
    lastErrorCode: run.lastErrorCode,
    lastErrorDetail: run.lastErrorDetail,
    summary: readSummary(run.summaryJson),
  };
}

function viewSnapshot(snapshot: AgencyRunSnapshot) {
  return {
    run: viewRun(snapshot.run),
    tasks: snapshot.tasks.map((task) => ({
      id: task.id,
      seq: task.seq,
      kind: task.kind,
      status: task.status,
      errorCode: task.errorCode,
    })),
    findings: snapshot.findings.map((finding) => ({
      id: finding.id,
      severity: finding.severity,
      title: finding.title,
      status: finding.status,
      qcNote: finding.qcNote,
      evidence: readEvidence(finding.evidenceJson),
    })),
    events: snapshot.events.map((event) => ({
      id: event.id,
      type: event.type,
      message: event.message,
      createdAt: event.createdAt,
    })),
  };
}

export type AgencyRunView = ReturnType<typeof viewRun>;
export type AgencySnapshotView = ReturnType<typeof viewSnapshot>;

async function loadOwnedSnapshot(projectId: string, runId: string) {
  const snapshot = await getSnapshot(createAgencyRuntime(), runId);
  if (snapshot.run.projectId !== projectId) {
    throw new AppError("NOT_FOUND", "Agency run not found in this project.");
  }
  return snapshot;
}

export const listAgencyRuns = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId: z.string().min(1) }))
  .handler(async ({ context }) => {
    const runs = await createAgencyRuntime().store.listRuns(
      context.projectId,
      20,
    );
    return { runs: runs.map(viewRun) };
  });

export const getAgencyRun = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(runRefSchema)
  .handler(async ({ data, context }) =>
    viewSnapshot(await loadOwnedSnapshot(context.projectId, data.runId)),
  );

export const startAgencyRun = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    z.object({
      projectId: z.string().min(1),
      url: z.string().trim().min(1).max(2048),
      maxPages: z.number().int().min(10).max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const outcome = await runObjective(createAgencyRuntime(), {
      projectId: context.projectId,
      objective: DEFAULT_OBJECTIVE,
      targetUrl: data.url,
      actorUserId: context.userId,
      maxPages: data.maxPages,
      billing: {
        organizationId: context.organizationId,
        userId: context.userId,
        userEmail: context.userEmail,
        projectId: context.projectId,
      },
      // Plan and start the crawl; the page advances the rest with tick calls.
      maxSteps: 2,
    });
    return { note: outcome.note, snapshot: viewSnapshot(outcome.snapshot) };
  });

/** Advance one step. Safe to repeat: a waiting or finished run is unchanged. */
export const tickAgencyRun = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(runRefSchema)
  .handler(async ({ data, context }) => {
    await loadOwnedSnapshot(context.projectId, data.runId);
    const outcome = await tickRun(createAgencyRuntime(), data.runId, {
      dueOnly: true,
      billing: {
        organizationId: context.organizationId,
        userId: context.userId,
        userEmail: context.userEmail,
        projectId: context.projectId,
      },
    });
    return { note: outcome.note, snapshot: viewSnapshot(outcome.snapshot) };
  });

export const decideAgencyRun = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    runRefSchema.extend({
      decision: z.enum(["approve", "reject"]),
      note: z.string().max(1000).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const outcome = await decideRun(createAgencyRuntime(), {
      projectId: context.projectId,
      runId: data.runId,
      decision: data.decision,
      note: data.note,
      actorUserId: context.userId,
    });
    return { note: outcome.note, snapshot: viewSnapshot(outcome.snapshot) };
  });
