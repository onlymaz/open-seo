/**
 * Data access for the agency tables. Provider-aware (D1 or Postgres) through
 * the shared `@/db` handle, so the orchestrator is written once for both.
 *
 * This is the only file in the slice that touches the database. The
 * orchestrator depends on the `AgencyStore` type, which is what lets the tests
 * run against an in-memory store with no bindings.
 */
import { and, asc, desc, eq, inArray, lte } from "drizzle-orm";
import { reverse } from "remeda";
import { db } from "@/db";
import {
  agencyEvents,
  agencyFindings,
  agencyRuns,
  agencyTasks,
  projects,
} from "@/db/schema";
import { runBatch } from "@/db/runBatch";
import type {
  AgencyEvent,
  AgencyFinding,
  AgencyRun,
  AgencyRunStatus,
  AgencyStore,
  AgencyTask,
} from "./types";

/** Statuses that mean "this run has not finished yet". */
const OPEN_RUN_STATUSES: AgencyRunStatus[] = [
  "planning",
  "awaiting_external",
  "running",
  "awaiting_approval",
];

async function createRunWithPlan(input: {
  run: AgencyRun;
  tasks: AgencyTask[];
  event: AgencyEvent;
}) {
  const { run, tasks, event } = input;
  // One atomic write: a run without its planned tasks would be un-tickable.
  await runBatch((tx) => [
    tx.insert(agencyRuns).values({
      id: run.id,
      projectId: run.projectId,
      objective: run.objective,
      targetUrl: run.targetUrl,
      status: run.status,
      stage: run.stage,
      nextActionKind: run.nextActionKind,
      nextActionAt: run.nextActionAt,
      createdByUserId: run.createdByUserId,
      createdAt: run.createdAt,
      updatedAt: run.updatedAt,
    }),
    ...tasks.map((task) =>
      tx.insert(agencyTasks).values({
        id: task.id,
        runId: task.runId,
        seq: task.seq,
        kind: task.kind,
        status: task.status,
        inputJson: task.inputJson,
        createdAt: task.createdAt,
      }),
    ),
    tx.insert(agencyEvents).values({
      id: event.id,
      runId: event.runId,
      taskId: event.taskId,
      type: event.type,
      message: event.message,
      dataJson: event.dataJson,
      createdAt: event.createdAt,
    }),
  ]);
}

async function getRun(runId: string): Promise<AgencyRun | null> {
  const [row] = await db
    .select()
    .from(agencyRuns)
    .where(eq(agencyRuns.id, runId))
    .limit(1);
  return row ?? null;
}

async function findOpenRun(
  projectId: string,
  targetUrl: string,
): Promise<AgencyRun | null> {
  const [row] = await db
    .select()
    .from(agencyRuns)
    .where(
      and(
        eq(agencyRuns.projectId, projectId),
        eq(agencyRuns.targetUrl, targetUrl),
        inArray(agencyRuns.status, OPEN_RUN_STATUSES),
      ),
    )
    .orderBy(desc(agencyRuns.createdAt))
    .limit(1);
  return row ?? null;
}

async function getProjectOrganizationId(projectId: string) {
  const [row] = await db
    .select({ organizationId: projects.organizationId })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  return row?.organizationId ?? null;
}

/** Runs whose next action is due, oldest action first, for a cron sweep. */
async function listDueRuns(beforeIso: string, limit: number) {
  return db
    .select()
    .from(agencyRuns)
    .where(
      and(
        // "awaiting_approval" is deliberately excluded: it is waiting on a
        // person, and no amount of polling turns that into work.
        inArray(agencyRuns.status, [
          "planning",
          "awaiting_external",
          "running",
        ] as AgencyRunStatus[]),
        lte(agencyRuns.nextActionAt, beforeIso),
      ),
    )
    .orderBy(asc(agencyRuns.nextActionAt))
    .limit(limit);
}

async function listRuns(projectId: string, limit: number) {
  return db
    .select()
    .from(agencyRuns)
    .where(eq(agencyRuns.projectId, projectId))
    .orderBy(desc(agencyRuns.createdAt))
    .limit(limit);
}

type RunPatch = Parameters<AgencyStore["updateRun"]>[1];

function runPatchValues(patch: RunPatch) {
  const values: Record<string, string | null> = { updatedAt: patch.updatedAt! };
  for (const key of [
    "status",
    "stage",
    "nextActionKind",
    "nextActionAt",
    "summaryJson",
    "lastErrorCode",
    "lastErrorDetail",
    "completedAt",
  ] as const) {
    if (patch[key] !== undefined) values[key] = patch[key];
  }
  return values;
}

async function updateRun(runId: string, patch: RunPatch) {
  await db
    .update(agencyRuns)
    .set(runPatchValues(patch))
    .where(eq(agencyRuns.id, runId));
}

async function updateRunIfStatus(
  runId: string,
  expected: AgencyRunStatus,
  patch: RunPatch,
) {
  const updated = await db
    .update(agencyRuns)
    .set(runPatchValues(patch))
    .where(and(eq(agencyRuns.id, runId), eq(agencyRuns.status, expected)))
    .returning({ id: agencyRuns.id });
  return updated.length === 1;
}

async function getTasks(runId: string) {
  return db
    .select()
    .from(agencyTasks)
    .where(eq(agencyTasks.runId, runId))
    .orderBy(asc(agencyTasks.seq));
}

async function updateTask(
  taskId: string,
  patch: Parameters<AgencyStore["updateTask"]>[1],
) {
  const values: Record<string, string | number | null> = {};
  for (const key of [
    "status",
    "outputJson",
    "providerRef",
    "attempt",
    "errorCode",
    "startedAt",
    "finishedAt",
  ] as const) {
    if (patch[key] !== undefined) values[key] = patch[key];
  }
  if (Object.keys(values).length === 0) return;
  await db.update(agencyTasks).set(values).where(eq(agencyTasks.id, taskId));
}

async function getFindings(runId: string) {
  return db
    .select()
    .from(agencyFindings)
    .where(eq(agencyFindings.runId, runId))
    .orderBy(asc(agencyFindings.createdAt), asc(agencyFindings.id));
}

async function insertFindings(findings: AgencyFinding[]) {
  // Small bounded batches (one per issue type, at most ~40 rows).
  for (let i = 0; i < findings.length; i += 20) {
    const chunk = findings.slice(i, i + 20);
    await db.insert(agencyFindings).values(
      chunk.map((finding) => ({
        id: finding.id,
        runId: finding.runId,
        taskId: finding.taskId,
        kind: finding.kind,
        severity: finding.severity,
        title: finding.title,
        detail: finding.detail,
        evidenceJson: finding.evidenceJson,
        status: finding.status,
        createdAt: finding.createdAt,
      })),
    );
  }
}

async function updateFinding(
  findingId: string,
  patch: Parameters<AgencyStore["updateFinding"]>[1],
) {
  const values: Record<string, string | null> = {};
  if (patch.status !== undefined) values.status = patch.status;
  if (patch.qcNote !== undefined) values.qcNote = patch.qcNote;
  if (Object.keys(values).length === 0) return;
  await db
    .update(agencyFindings)
    .set(values)
    .where(eq(agencyFindings.id, findingId));
}

async function appendEvent(event: AgencyEvent) {
  await db.insert(agencyEvents).values({
    id: event.id,
    runId: event.runId,
    taskId: event.taskId,
    type: event.type,
    message: event.message,
    dataJson: event.dataJson,
    createdAt: event.createdAt,
  });
}

async function getEvents(runId: string, limit: number) {
  const rows = await db
    .select()
    .from(agencyEvents)
    .where(eq(agencyEvents.runId, runId))
    .orderBy(desc(agencyEvents.createdAt), desc(agencyEvents.id))
    .limit(limit);
  // Newest-first from the query so the LIMIT keeps the latest events; hand them
  // back oldest-first because that is the order a reader follows.
  return reverse(rows);
}

export const agencyStore: AgencyStore = {
  createRunWithPlan,
  getRun,
  getProjectOrganizationId,
  findOpenRun,
  listDueRuns,
  listRuns,
  updateRun,
  updateRunIfStatus,
  getTasks,
  updateTask,
  getFindings,
  insertFindings,
  updateFinding,
  appendEvent,
  getEvents,
};
