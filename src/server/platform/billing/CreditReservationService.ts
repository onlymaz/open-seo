import { and, asc, eq, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { runBatch } from "@/db/runBatch";
import { creditAccounts, creditLedger, creditReservations } from "@/db/schema";
import { AppError } from "@/server/lib/errors";
import {
  assertNonNegativeInt,
  assertPositiveInt,
  isCheckConstraintError,
  isUniqueConstraintError,
  normalizeIdempotencyKey,
} from "./ledgerTypes";

type CreditReservationRow = typeof creditReservations.$inferSelect;

const DEFAULT_RESERVATION_TTL_MS = 60 * 60 * 1000;
const MAX_RESERVATION_TTL_MS = 365 * 24 * 60 * 60 * 1000;

async function ensureCreditAccount(organizationId: string, nowIso: string) {
  await db
    .insert(creditAccounts)
    .values({
      organizationId,
      availableCredits: 0,
      reservedCredits: 0,
      lifetimePurchased: 0,
      lifetimeGranted: 0,
      lifetimeConsumed: 0,
      updatedAt: nowIso,
    })
    .onConflictDoNothing();
}

async function getReservationByKey(
  organizationId: string,
  key: string,
): Promise<CreditReservationRow | null> {
  const [row] = await db
    .select()
    .from(creditReservations)
    .where(
      and(
        eq(creditReservations.organizationId, organizationId),
        eq(creditReservations.idempotencyKey, key),
      ),
    )
    .limit(1);
  return row ?? null;
}

function assertReservationReplayMatches(
  existing: CreditReservationRow,
  organizationId: string,
  amount: number,
  taskId: string | null,
) {
  if (
    existing.organizationId !== organizationId ||
    existing.reservedCredits !== amount ||
    existing.taskId !== taskId
  ) {
    throw new AppError(
      "CONFLICT",
      "Reservation idempotency key reused with different parameters.",
    );
  }
}

export const CreditReservationService = {
  async reserveCredits(input: {
    organizationId: string;
    amountCredits: number;
    idempotencyKey: string;
    taskId?: string | null;
    ttlMs?: number;
    actor?: string;
    reason?: string | null;
  }): Promise<{ reservation: CreditReservationRow; replayed: boolean }> {
    const idempotencyKey = normalizeIdempotencyKey(input.idempotencyKey);
    const amount = assertPositiveInt(input.amountCredits, "amountCredits");
    const taskId = input.taskId ?? null;
    const ttlMs = input.ttlMs ?? DEFAULT_RESERVATION_TTL_MS;
    if (
      !Number.isFinite(ttlMs) ||
      ttlMs <= 0 ||
      ttlMs > MAX_RESERVATION_TTL_MS
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "ttlMs must be between 1ms and 365 days.",
      );
    }

    const existing = await getReservationByKey(
      input.organizationId,
      idempotencyKey,
    );
    if (existing) {
      assertReservationReplayMatches(
        existing,
        input.organizationId,
        amount,
        taskId,
      );
      return { reservation: existing, replayed: true };
    }

    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + ttlMs).toISOString();
    const reservationId = `res_${crypto.randomUUID()}`;
    await ensureCreditAccount(input.organizationId, now);

    try {
      await runBatch((tx) => [
        tx.insert(creditLedger).values({
          id: `led_${crypto.randomUUID()}`,
          organizationId: input.organizationId,
          eventType: "CREDIT_RESERVED",
          amountCredits: -amount,
          availableDelta: -amount,
          reservedDelta: amount,
          referenceType: "reservation",
          referenceId: reservationId,
          idempotencyKey: `res_create:${idempotencyKey}`,
          actor: input.actor ?? "system",
          reason: input.reason ?? "Pre-authorization hold",
          metadataJson: JSON.stringify({ taskId }),
          createdAt: now,
        }),
        tx.insert(creditReservations).values({
          id: reservationId,
          organizationId: input.organizationId,
          taskId,
          reservedCredits: amount,
          capturedCredits: 0,
          releasedCredits: 0,
          status: "open",
          idempotencyKey,
          expiresAt,
          createdAt: now,
          updatedAt: now,
        }),
        tx
          .update(creditAccounts)
          .set({
            availableCredits: sql`${creditAccounts.availableCredits} - ${amount}`,
            reservedCredits: sql`${creditAccounts.reservedCredits} + ${amount}`,
            updatedAt: now,
          })
          .where(eq(creditAccounts.organizationId, input.organizationId)),
      ]);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const winner = await getReservationByKey(
          input.organizationId,
          idempotencyKey,
        );
        if (winner) {
          assertReservationReplayMatches(
            winner,
            input.organizationId,
            amount,
            taskId,
          );
          return { reservation: winner, replayed: true };
        }
      }
      if (isCheckConstraintError(error)) {
        throw new AppError(
          "INSUFFICIENT_CREDITS",
          "Insufficient available credits to reserve.",
        );
      }
      throw error;
    }

    const created = await getReservationByKey(
      input.organizationId,
      idempotencyKey,
    );
    if (!created) {
      throw new AppError("INTERNAL_ERROR", "Reservation failed to persist.");
    }
    return { reservation: created, replayed: false };
  },

  async settleReservation(input: {
    reservationId: string;
    organizationId: string;
    actualCredits: number;
    finalStatus?: "settled" | "released" | "expired";
    actor?: string;
    reason?: string | null;
  }): Promise<{ reservation: CreditReservationRow; replayed: boolean }> {
    const actual = assertNonNegativeInt(input.actualCredits, "actualCredits");
    const [res] = await db
      .select()
      .from(creditReservations)
      .where(
        and(
          eq(creditReservations.id, input.reservationId),
          eq(creditReservations.organizationId, input.organizationId),
        ),
      )
      .limit(1);

    if (!res) {
      throw new AppError("NOT_FOUND", "Credit reservation not found.");
    }
    if (res.status !== "open") {
      if (res.capturedCredits !== actual) {
        throw new AppError(
          "CONFLICT",
          `Reservation already ${res.status} with capturedCredits=${res.capturedCredits} (requested ${actual}).`,
        );
      }
      return { reservation: res, replayed: true };
    }
    if (actual > res.reservedCredits) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Cannot capture ${actual} credits from a ${res.reservedCredits}-credit reservation.`,
      );
    }

    const released = res.reservedCredits - actual;
    const status = actual > 0 ? "settled" : (input.finalStatus ?? "released");
    const now = new Date().toISOString();
    const actor = input.actor ?? "system";

    try {
      await runBatch((tx) => {
        const statements: Promise<unknown>[] = [];
        if (actual > 0) {
          statements.push(
            tx.insert(creditLedger).values({
              id: `led_${crypto.randomUUID()}`,
              organizationId: res.organizationId,
              eventType: "CREDIT_CAPTURED",
              amountCredits: -actual,
              availableDelta: 0,
              reservedDelta: -actual,
              referenceType: "reservation",
              referenceId: res.id,
              idempotencyKey: `res_settle:${res.id}`,
              actor,
              reason: input.reason ?? "Task usage captured",
              metadataJson: JSON.stringify({ taskId: res.taskId }),
              createdAt: now,
            }),
          );
          if (released > 0) {
            statements.push(
              tx.insert(creditLedger).values({
                id: `led_${crypto.randomUUID()}`,
                organizationId: res.organizationId,
                eventType: "CREDIT_RELEASED",
                amountCredits: released,
                availableDelta: released,
                reservedDelta: -released,
                referenceType: "reservation",
                referenceId: res.id,
                idempotencyKey: `res_settle_release:${res.id}`,
                actor,
                reason: "Unused reservation credits released",
                metadataJson: JSON.stringify({ taskId: res.taskId }),
                createdAt: now,
              }),
            );
          }
        } else {
          statements.push(
            tx.insert(creditLedger).values({
              id: `led_${crypto.randomUUID()}`,
              organizationId: res.organizationId,
              eventType: "CREDIT_RELEASED",
              amountCredits: released,
              availableDelta: released,
              reservedDelta: -released,
              referenceType: "reservation",
              referenceId: res.id,
              idempotencyKey: `res_settle:${res.id}`,
              actor,
              reason: input.reason ?? "Reservation released",
              metadataJson: JSON.stringify({ taskId: res.taskId, status }),
              createdAt: now,
            }),
          );
        }

        statements.push(
          tx
            .update(creditReservations)
            .set({
              status,
              capturedCredits: actual,
              releasedCredits: released,
              updatedAt: now,
            })
            .where(
              and(
                eq(creditReservations.id, res.id),
                eq(creditReservations.organizationId, res.organizationId),
                eq(creditReservations.status, "open"),
              ),
            ),
          tx
            .update(creditAccounts)
            .set({
              availableCredits: sql`${creditAccounts.availableCredits} + ${released}`,
              reservedCredits: sql`${creditAccounts.reservedCredits} - ${res.reservedCredits}`,
              lifetimeConsumed: sql`${creditAccounts.lifetimeConsumed} + ${actual}`,
              updatedAt: now,
            })
            .where(eq(creditAccounts.organizationId, res.organizationId)),
        );
        return statements;
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const [winner] = await db
          .select()
          .from(creditReservations)
          .where(eq(creditReservations.id, res.id))
          .limit(1);
        if (winner) {
          if (winner.capturedCredits !== actual) {
            throw new AppError(
              "CONFLICT",
              `Reservation already ${winner.status} with capturedCredits=${winner.capturedCredits} (requested ${actual}).`,
            );
          }
          return { reservation: winner, replayed: true };
        }
      }
      throw error;
    }

    const [updated] = await db
      .select()
      .from(creditReservations)
      .where(eq(creditReservations.id, res.id))
      .limit(1);
    return { reservation: updated ?? res, replayed: false };
  },

  releaseReservation(input: {
    reservationId: string;
    organizationId: string;
    finalStatus?: "released" | "expired";
    actor?: string;
    reason?: string | null;
  }) {
    return this.settleReservation({
      ...input,
      actualCredits: 0,
      finalStatus: input.finalStatus ?? "released",
    });
  },

  async expireDueReservations(
    nowIso = new Date().toISOString(),
    limit = 50,
  ): Promise<number> {
    const due = await db
      .select({
        id: creditReservations.id,
        organizationId: creditReservations.organizationId,
      })
      .from(creditReservations)
      .where(
        and(
          eq(creditReservations.status, "open"),
          lte(creditReservations.expiresAt, nowIso),
        ),
      )
      .orderBy(asc(creditReservations.expiresAt))
      .limit(Math.min(Math.max(limit, 1), 200));

    let expired = 0;
    for (const row of due) {
      try {
        const outcome = await this.releaseReservation({
          reservationId: row.id,
          organizationId: row.organizationId,
          finalStatus: "expired",
          actor: "system:expiry",
          reason: "Reservation TTL expired",
        });
        if (!outcome.replayed) expired += 1;
      } catch (error) {
        if (error instanceof AppError && error.code === "CONFLICT") continue;
        console.error("[billing] reservation expiry failed:", row.id, error);
      }
    }
    return expired;
  },
};
