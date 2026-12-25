import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { runBatch } from "@/db/runBatch";
import { datasets, taskAttempts, taskEvents, tasks } from "@/db/schema";
import { AppError } from "@/server/lib/errors";
import type { LicenseClass } from "@/server/platform/providers/registry";

export type TaskStatus =
  | "queued"
  | "validating"
  | "running"
  | "succeeded"
  | "partially_succeeded"
  | "failed"
  | "cancelled";

export type TaskRow = typeof tasks.$inferSelect;
export type TaskEventRow = typeof taskEvents.$inferSelect;

const ALLOWED_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  queued: ["validating", "running", "failed", "cancelled"],
  validating: ["running", "failed", "cancelled"],
  running: ["succeeded", "partially_succeeded", "failed", "cancelled"],
  succeeded: [],
  partially_succeeded: [],
  failed: [],
  cancelled: [],
};

function isUniqueConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const text = `${error.message} ${error.cause instanceof Error ? error.cause.message : ""}`;
  return /unique constraint|duplicate key|sqlite_constraint_unique|23505/i.test(
    text,
  );
}

function assertIdempotencyMatches(
  existing: TaskRow,
  product: string,
  inputJson: string,
) {
  if (existing.product !== product || existing.inputJson !== inputJson) {
    throw new AppError(
      "CONFLICT",
      "Idempotency-Key was already used with a different request payload.",
    );
  }
}

export function toPublicTask(row: TaskRow) {
  return {
    id: row.id,
    project_id: row.projectId,
    product: row.product,
    status: row.status,
    cost_estimate_credits: row.costEstimateCredits,
    actual_cost_credits: row.actualCostCredits,
    dataset_id: row.datasetId,
    error_code: row.errorCode,
    error_message: row.errorMessage,
    created_at: row.createdAt,
    started_at: row.startedAt,
    completed_at: row.completedAt,
    updated_at: row.updatedAt,
  };
}

export function toPublicTaskEvent(row: TaskEventRow) {
  return {
    id: row.id,
    from_status: row.fromStatus,
    to_status: row.toStatus,
    reason: row.reason,
    created_at: row.createdAt,
  };
}

export const TaskService = {
  async recordDatasetProvenance(input: {
    organizationId?: string | null;
    sourceId: string;
    collectionMethod: string;
    observedAt?: string;
    geography?: string | null;
    language?: string | null;
    freshnessTtlSeconds?: number;
    confidence?: "high" | "medium" | "low";
    licenseClass: LicenseClass;
    retentionPolicy?: string;
    transformationVersion: string;
    rawR2Key?: string | null;
  }) {
    const id = `ds_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const [row] = await db
      .insert(datasets)
      .values({
        id,
        organizationId: input.organizationId ?? null,
        sourceId: input.sourceId,
        collectionMethod: input.collectionMethod,
        observedAt: input.observedAt ?? now,
        retrievedAt: now,
        geography: input.geography ?? null,
        language: input.language ?? null,
        freshnessTtlSeconds: input.freshnessTtlSeconds ?? 86400,
        confidence: input.confidence ?? "high",
        licenseClass: input.licenseClass,
        retentionPolicy: input.retentionPolicy ?? "standard_90d",
        transformationVersion: input.transformationVersion,
        rawR2Key: input.rawR2Key ?? null,
        createdAt: now,
      })
      .returning();
    return row;
  },

  async createOrReuseTask(input: {
    organizationId: string;
    projectId?: string | null;
    product: string;
    inputSchemaVersion?: string;
    idempotencyKey?: string | null;
    inputJson: string;
    costEstimateCredits?: number;
    providerId?: string | null;
    datasetId?: string | null;
    actor?: string;
  }): Promise<{ task: TaskRow; reused: boolean }> {
    const idempotencyKey = input.idempotencyKey?.trim() || null;
    if (idempotencyKey && idempotencyKey.length > 255) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Idempotency-Key must be 255 characters or fewer.",
      );
    }
    if (idempotencyKey) {
      const [existing] = await db
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.organizationId, input.organizationId),
            eq(tasks.idempotencyKey, idempotencyKey),
          ),
        )
        .limit(1);
      if (existing) {
        assertIdempotencyMatches(existing, input.product, input.inputJson);
        return { task: existing, reused: true };
      }
    }

    const id = `tsk_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    try {
      await runBatch((tx) => [
        tx.insert(tasks).values({
          id,
          organizationId: input.organizationId,
          projectId: input.projectId ?? null,
          product: input.product,
          inputSchemaVersion: input.inputSchemaVersion ?? "1.0",
          status: "queued",
          idempotencyKey,
          inputJson: input.inputJson,
          costEstimateCredits: input.costEstimateCredits ?? 0,
          actualCostCredits: 0,
          providerId: input.providerId ?? null,
          datasetId: input.datasetId ?? null,
          createdAt: now,
          updatedAt: now,
        }),
        tx.insert(taskEvents).values({
          id: `evt_${crypto.randomUUID()}`,
          taskId: id,
          fromStatus: null,
          toStatus: "queued",
          reason: "Task accepted",
          actor: input.actor ?? "api",
          metadataJson: "{}",
          createdAt: now,
        }),
      ]);
    } catch (error) {
      if (idempotencyKey && isUniqueConstraintError(error)) {
        const [winner] = await db
          .select()
          .from(tasks)
          .where(
            and(
              eq(tasks.organizationId, input.organizationId),
              eq(tasks.idempotencyKey, idempotencyKey),
            ),
          )
          .limit(1);
        if (winner) {
          assertIdempotencyMatches(winner, input.product, input.inputJson);
          return { task: winner, reused: true };
        }
      }
      throw error;
    }

    const [created] = await db
      .select()
      .from(tasks)
      .where(eq(tasks.id, id))
      .limit(1);
    return { task: created, reused: false };
  },

  async transitionTask(input: {
    taskId: string;
    organizationId: string;
    toStatus: TaskStatus;
    reason?: string;
    actor?: string;
    resultReference?: string | null;
    datasetId?: string | null;
    actualCostCredits?: number;
    providerCostUsdMicros?: number;
    errorCode?: string | null;
    errorMessage?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<{ task: TaskRow; transitioned: boolean }> {
    const current = await this.getTaskForOrg(
      input.taskId,
      input.organizationId,
    );
    if (!current) throw new AppError("NOT_FOUND", "Task not found.");
    if (current.status === input.toStatus) {
      return { task: current, transitioned: false };
    }
    const allowed = ALLOWED_TRANSITIONS[current.status];
    if (!allowed.includes(input.toStatus)) {
      throw new AppError(
        "CONFLICT",
        `Invalid task transition from ${current.status} to ${input.toStatus}.`,
      );
    }

    const now = new Date().toISOString();
    const isTerminal =
      input.toStatus === "succeeded" ||
      input.toStatus === "partially_succeeded" ||
      input.toStatus === "failed" ||
      input.toStatus === "cancelled";

    const [updated] = await db
      .update(tasks)
      .set({
        status: input.toStatus,
        ...(input.toStatus === "running" && !current.startedAt
          ? { startedAt: now }
          : {}),
        ...(isTerminal ? { completedAt: now } : {}),
        ...(input.resultReference !== undefined
          ? { resultReference: input.resultReference }
          : {}),
        ...(input.datasetId !== undefined
          ? { datasetId: input.datasetId }
          : {}),
        ...(input.actualCostCredits !== undefined
          ? { actualCostCredits: input.actualCostCredits }
          : {}),
        ...(input.providerCostUsdMicros !== undefined
          ? { providerCostUsdMicros: input.providerCostUsdMicros }
          : {}),
        ...(input.errorCode !== undefined
          ? { errorCode: input.errorCode }
          : {}),
        ...(input.errorMessage !== undefined
          ? { errorMessage: input.errorMessage }
          : {}),
        updatedAt: now,
      })
      .where(
        and(
          eq(tasks.id, input.taskId),
          eq(tasks.organizationId, input.organizationId),
          eq(tasks.status, current.status),
        ),
      )
      .returning();

    if (!updated) {
      const latest = await this.getTaskForOrg(
        input.taskId,
        input.organizationId,
      );
      return { task: latest ?? current, transitioned: false };
    }

    await db.insert(taskEvents).values({
      id: `evt_${crypto.randomUUID()}`,
      taskId: input.taskId,
      fromStatus: current.status,
      toStatus: input.toStatus,
      reason: input.reason ?? null,
      actor: input.actor ?? "system",
      metadataJson: JSON.stringify(input.metadata ?? {}),
      createdAt: now,
    });

    return { task: updated, transitioned: true };
  },

  async recordAttempt(input: {
    taskId: string;
    attemptNo: number;
    providerId: string;
    httpStatus?: number | null;
    errorCode?: string | null;
    latencyMs?: number | null;
    providerCostUsdMicros?: number;
    startedAt: string;
    endedAt?: string | null;
  }): Promise<void> {
    await db
      .insert(taskAttempts)
      .values({
        id: `att_${crypto.randomUUID()}`,
        taskId: input.taskId,
        attemptNo: input.attemptNo,
        providerId: input.providerId,
        httpStatus: input.httpStatus ?? null,
        errorCode: input.errorCode ?? null,
        latencyMs: input.latencyMs ?? null,
        providerCostUsdMicros: input.providerCostUsdMicros ?? 0,
        startedAt: input.startedAt,
        endedAt: input.endedAt ?? null,
      })
      .onConflictDoNothing();
  },

  async getTaskForOrg(
    taskId: string,
    organizationId: string,
  ): Promise<TaskRow | null> {
    const [row] = await db
      .select()
      .from(tasks)
      .where(
        and(eq(tasks.id, taskId), eq(tasks.organizationId, organizationId)),
      )
      .limit(1);
    return row ?? null;
  },

  async listTasksForOrg(
    organizationId: string,
    options: { limit?: number; product?: string } = {},
  ): Promise<TaskRow[]> {
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
    const conditions = [eq(tasks.organizationId, organizationId)];
    if (options.product) conditions.push(eq(tasks.product, options.product));
    return db
      .select()
      .from(tasks)
      .where(and(...conditions))
      .orderBy(desc(tasks.createdAt), desc(tasks.id))
      .limit(limit);
  },

  async listTaskEvents(
    taskId: string,
    organizationId: string,
  ): Promise<TaskEventRow[]> {
    const task = await this.getTaskForOrg(taskId, organizationId);
    if (!task) return [];
    return db
      .select()
      .from(taskEvents)
      .where(eq(taskEvents.taskId, taskId))
      .orderBy(desc(taskEvents.createdAt), desc(taskEvents.id));
  },

  async listAllTasks(limit = 100): Promise<TaskRow[]> {
    return db
      .select()
      .from(tasks)
      .orderBy(desc(tasks.createdAt), desc(tasks.id))
      .limit(Math.min(Math.max(limit, 1), 250));
  },

  async listRunningTasksByProduct(
    product: string,
    limit = 25,
  ): Promise<TaskRow[]> {
    return (
      db
        .select()
        .from(tasks)
        .where(and(eq(tasks.product, product), eq(tasks.status, "running")))
        // Oldest first, so tasks past the limit get their turn.
        .orderBy(asc(tasks.updatedAt))
        .limit(Math.min(Math.max(limit, 1), 100))
    );
  },
};
