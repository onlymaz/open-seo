import { and, asc, desc, eq, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { settlementRetries } from "@/db/schema";
import { truncateError } from "./ledgerTypes";

type SettlementRetryRow = typeof settlementRetries.$inferSelect;

export class PermanentSettlementError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentSettlementError";
  }
}

const BASE_BACKOFF_SECONDS = 30;
const MAX_BACKOFF_SECONDS = 3600;
const LEASE_DURATION_MS = 2 * 60 * 1000;

export const SettlementRetryService = {
  async enqueue(input: {
    organizationId?: string | null;
    source: string;
    payload: Record<string, unknown>;
    error: unknown;
    maxAttempts?: number;
  }): Promise<string> {
    const id = `sr_${crypto.randomUUID()}`;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const nextAttemptAt = new Date(
      nowMs + BASE_BACKOFF_SECONDS * 1000,
    ).toISOString();
    await db.insert(settlementRetries).values({
      id,
      organizationId: input.organizationId ?? null,
      source: input.source,
      payloadJson: JSON.stringify(input.payload),
      status: "pending",
      attemptCount: 0,
      maxAttempts: input.maxAttempts ?? 5,
      nextAttemptAt,
      lastError: truncateError(input.error),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    return id;
  },

  async processDue(args: {
    handler: (row: SettlementRetryRow) => Promise<void>;
    limit?: number;
    nowIso?: string;
  }): Promise<{ resolved: number; retried: number; dlq: number }> {
    const nowIso = args.nowIso ?? new Date().toISOString();
    const nowMs = Date.parse(nowIso);
    const due = await db
      .select()
      .from(settlementRetries)
      .where(
        and(
          eq(settlementRetries.status, "pending"),
          lte(settlementRetries.nextAttemptAt, nowIso),
        ),
      )
      .orderBy(asc(settlementRetries.nextAttemptAt))
      .limit(Math.min(Math.max(args.limit ?? 25, 1), 100));

    let resolved = 0;
    let retried = 0;
    let dlq = 0;

    for (const row of due) {
      const claimUntil = new Date(nowMs + LEASE_DURATION_MS).toISOString();
      // Increment attemptCount on claim so isolate OOM/kills still reach DLQ.
      const [claimed] = await db
        .update(settlementRetries)
        .set({
          attemptCount: sql`${settlementRetries.attemptCount} + 1`,
          nextAttemptAt: claimUntil,
          updatedAt: nowIso,
        })
        .where(
          and(
            eq(settlementRetries.id, row.id),
            eq(settlementRetries.status, "pending"),
            eq(settlementRetries.nextAttemptAt, row.nextAttemptAt),
          ),
        )
        .returning();
      if (!claimed) continue;

      try {
        await args.handler(claimed);
        const doneAt = new Date().toISOString();
        const updated = await db
          .update(settlementRetries)
          .set({
            status: "resolved",
            resolvedAt: doneAt,
            lastError: null,
            updatedAt: doneAt,
          })
          .where(
            and(
              eq(settlementRetries.id, row.id),
              eq(settlementRetries.status, "pending"),
              eq(settlementRetries.nextAttemptAt, claimUntil),
            ),
          )
          .returning({ id: settlementRetries.id });
        if (updated.length > 0) resolved += 1;
      } catch (error) {
        const currentAttempt = claimed.attemptCount;
        const permanent = error instanceof PermanentSettlementError;
        const exhausted = permanent || currentAttempt >= claimed.maxAttempts;
        const backoffSeconds = Math.min(
          BASE_BACKOFF_SECONDS * 2 ** currentAttempt,
          MAX_BACKOFF_SECONDS,
        );
        const updatedAt = new Date().toISOString();
        const updated = await db
          .update(settlementRetries)
          .set({
            status: exhausted ? "dlq" : "pending",
            nextAttemptAt: new Date(
              Date.now() + backoffSeconds * 1000,
            ).toISOString(),
            lastError: truncateError(error),
            updatedAt,
          })
          .where(
            and(
              eq(settlementRetries.id, row.id),
              eq(settlementRetries.status, "pending"),
              eq(settlementRetries.nextAttemptAt, claimUntil),
            ),
          )
          .returning({ id: settlementRetries.id });
        if (updated.length > 0) {
          if (exhausted) dlq += 1;
          else retried += 1;
        }
      }
    }
    return { resolved, retried, dlq };
  },

  async listDlq(limit = 50): Promise<SettlementRetryRow[]> {
    return db
      .select()
      .from(settlementRetries)
      .where(eq(settlementRetries.status, "dlq"))
      .orderBy(desc(settlementRetries.updatedAt))
      .limit(Math.min(Math.max(limit, 1), 100));
  },

  async countDlq(): Promise<number> {
    const [row] = await db
      .select({ count: sql<number>`count(*)` })
      .from(settlementRetries)
      .where(eq(settlementRetries.status, "dlq"));
    return Number(row?.count ?? 0);
  },

  async requeueDlq(id: string): Promise<boolean> {
    const now = new Date().toISOString();
    const updated = await db
      .update(settlementRetries)
      .set({
        status: "pending",
        attemptCount: 0,
        nextAttemptAt: now,
        lastError: null,
        updatedAt: now,
      })
      .where(
        and(eq(settlementRetries.id, id), eq(settlementRetries.status, "dlq")),
      )
      .returning({ id: settlementRetries.id });
    return updated.length > 0;
  },
};
