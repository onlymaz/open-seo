import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { runBatch } from "@/db/runBatch";
import { creditAccounts, creditLedger, refunds } from "@/db/schema";
import { AppError } from "@/server/lib/errors";
import {
  assertNonNegativeInt,
  assertNonZeroInt,
  assertPositiveInt,
  isCheckConstraintError,
  isUniqueConstraintError,
  normalizeIdempotencyKey,
} from "./ledgerTypes";

type CreditLedgerRow = typeof creditLedger.$inferSelect;
type RefundRow = typeof refunds.$inferSelect;

interface CreditBalanceSnapshot {
  organizationId: string;
  availableCredits: number;
  reservedCredits: number;
  lifetimePurchased: number;
  lifetimeGranted: number;
  lifetimeConsumed: number;
  ledgerAvailableCredits: number;
  ledgerReservedCredits: number;
  reconciled: boolean;
}

const MAX_CLAWBACK_RETRIES = 3;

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

async function getLedgerByKey(
  organizationId: string,
  namespacedKey: string,
): Promise<CreditLedgerRow | null> {
  const [row] = await db
    .select()
    .from(creditLedger)
    .where(
      and(
        eq(creditLedger.organizationId, organizationId),
        eq(creditLedger.idempotencyKey, namespacedKey),
      ),
    )
    .limit(1);
  return row ?? null;
}

async function getRefundByKey(
  organizationId: string,
  key: string,
): Promise<RefundRow | null> {
  const [row] = await db
    .select()
    .from(refunds)
    .where(
      and(
        eq(refunds.organizationId, organizationId),
        eq(refunds.idempotencyKey, key),
      ),
    )
    .limit(1);
  return row ?? null;
}

function assertLedgerReplayMatches(
  existing: CreditLedgerRow,
  organizationId: string,
  eventType: string,
  availableDelta: number,
) {
  if (
    existing.organizationId !== organizationId ||
    existing.eventType !== eventType ||
    existing.availableDelta !== availableDelta
  ) {
    throw new AppError(
      "CONFLICT",
      "Idempotency key was already used for a different ledger operation.",
    );
  }
}

function assertRefundReplayMatches(
  existing: RefundRow,
  input: {
    organizationId: string;
    direction: "credit_return" | "payment_clawback";
    amountCredits: number;
    amountCents: number;
    currency: string;
  },
) {
  if (
    existing.organizationId !== input.organizationId ||
    existing.direction !== input.direction ||
    existing.amountCredits !== input.amountCredits ||
    existing.amountCents !== input.amountCents ||
    existing.currency !== input.currency
  ) {
    throw new AppError(
      "CONFLICT",
      "Refund idempotency key was already used with different parameters.",
    );
  }
}

export const CreditLedgerService = {
  async getBalance(organizationId: string): Promise<CreditBalanceSnapshot> {
    const [account] = await db
      .select()
      .from(creditAccounts)
      .where(eq(creditAccounts.organizationId, organizationId))
      .limit(1);

    const [sums] = await db
      .select({
        available: sql<number>`coalesce(sum(${creditLedger.availableDelta}), 0)`,
        reserved: sql<number>`coalesce(sum(${creditLedger.reservedDelta}), 0)`,
      })
      .from(creditLedger)
      .where(eq(creditLedger.organizationId, organizationId));

    const ledgerAvailableCredits = Number(sums?.available ?? 0);
    const ledgerReservedCredits = Number(sums?.reserved ?? 0);
    const availableCredits = account?.availableCredits ?? 0;
    const reservedCredits = account?.reservedCredits ?? 0;

    return {
      organizationId,
      availableCredits,
      reservedCredits,
      lifetimePurchased: account?.lifetimePurchased ?? 0,
      lifetimeGranted: account?.lifetimeGranted ?? 0,
      lifetimeConsumed: account?.lifetimeConsumed ?? 0,
      ledgerAvailableCredits,
      ledgerReservedCredits,
      reconciled:
        availableCredits === ledgerAvailableCredits &&
        reservedCredits === ledgerReservedCredits,
    };
  },

  async recordCredits(input: {
    organizationId: string;
    eventType:
      | "CREDIT_PURCHASED"
      | "CREDIT_GRANTED"
      | "CREDIT_EXPIRED"
      | "MANUAL_ADJUSTMENT";
    amountCredits: number;
    idempotencyKey: string;
    referenceType?: string | null;
    referenceId?: string | null;
    actor?: string;
    reason?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<{ entry: CreditLedgerRow; replayed: boolean }> {
    const namespacedKey = `entry:${normalizeIdempotencyKey(input.idempotencyKey)}`;
    const rawAmount =
      input.eventType === "MANUAL_ADJUSTMENT"
        ? assertNonZeroInt(input.amountCredits, "amountCredits")
        : assertPositiveInt(input.amountCredits, "amountCredits");
    const availableDelta =
      input.eventType === "CREDIT_EXPIRED" ? -rawAmount : rawAmount;

    const existing = await getLedgerByKey(input.organizationId, namespacedKey);
    if (existing) {
      assertLedgerReplayMatches(
        existing,
        input.organizationId,
        input.eventType,
        availableDelta,
      );
      return { entry: existing, replayed: true };
    }

    const now = new Date().toISOString();
    await ensureCreditAccount(input.organizationId, now);
    const purchasedAdd =
      input.eventType === "CREDIT_PURCHASED" ? availableDelta : 0;
    const grantedAdd =
      input.eventType === "CREDIT_GRANTED" ? availableDelta : 0;

    try {
      await runBatch((tx) => [
        tx.insert(creditLedger).values({
          id: `led_${crypto.randomUUID()}`,
          organizationId: input.organizationId,
          eventType: input.eventType,
          amountCredits: availableDelta,
          availableDelta,
          reservedDelta: 0,
          referenceType: input.referenceType ?? null,
          referenceId: input.referenceId ?? null,
          idempotencyKey: namespacedKey,
          actor: input.actor ?? "system",
          reason: input.reason ?? null,
          metadataJson: JSON.stringify(input.metadata ?? {}),
          createdAt: now,
        }),
        tx
          .update(creditAccounts)
          .set({
            availableCredits: sql`${creditAccounts.availableCredits} + ${availableDelta}`,
            lifetimePurchased: sql`${creditAccounts.lifetimePurchased} + ${purchasedAdd}`,
            lifetimeGranted: sql`${creditAccounts.lifetimeGranted} + ${grantedAdd}`,
            updatedAt: now,
          })
          .where(eq(creditAccounts.organizationId, input.organizationId)),
      ]);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const winner = await getLedgerByKey(
          input.organizationId,
          namespacedKey,
        );
        if (winner) {
          assertLedgerReplayMatches(
            winner,
            input.organizationId,
            input.eventType,
            availableDelta,
          );
          return { entry: winner, replayed: true };
        }
      }
      if (isCheckConstraintError(error)) {
        throw new AppError(
          "INSUFFICIENT_CREDITS",
          "Insufficient available credits for this debit.",
        );
      }
      throw error;
    }

    const created = await getLedgerByKey(input.organizationId, namespacedKey);
    if (!created) {
      throw new AppError("INTERNAL_ERROR", "Ledger entry failed to persist.");
    }
    return { entry: created, replayed: false };
  },

  async recordRefund(input: {
    organizationId: string;
    paymentEventId?: string | null;
    amountCredits: number;
    amountCents?: number;
    currency?: string;
    direction: "credit_return" | "payment_clawback";
    reason: string;
    actor: string;
    idempotencyKey: string;
  }): Promise<{ refund: RefundRow; replayed: boolean; requiresReview: boolean }> {
    const idempotencyKey = normalizeIdempotencyKey(input.idempotencyKey);
    const requested = assertPositiveInt(input.amountCredits, "amountCredits");
    const amountCents = assertNonNegativeInt(
      input.amountCents ?? 0,
      "amountCents",
    );
    const currency = input.currency ?? "EUR";
    const expected = {
      organizationId: input.organizationId,
      direction: input.direction,
      amountCredits: requested,
      amountCents,
      currency,
    };

    const existing = await getRefundByKey(input.organizationId, idempotencyKey);
    if (existing) {
      assertRefundReplayMatches(existing, expected);
      return {
        refund: existing,
        replayed: true,
        requiresReview: existing.unrecoveredCredits > 0,
      };
    }

    await ensureCreditAccount(input.organizationId, new Date().toISOString());

    for (let attempt = 0; attempt < MAX_CLAWBACK_RETRIES; attempt += 1) {
      const now = new Date().toISOString();
      const [acct] = await db
        .select({ availableCredits: creditAccounts.availableCredits })
        .from(creditAccounts)
        .where(eq(creditAccounts.organizationId, input.organizationId))
        .limit(1);

      const applied =
        input.direction === "credit_return"
          ? requested
          : Math.min(requested, acct?.availableCredits ?? 0);
      const unrecovered =
        input.direction === "payment_clawback" ? requested - applied : 0;
      const delta = input.direction === "credit_return" ? applied : -applied;
      const refundId = `ref_${crypto.randomUUID()}`;

      try {
        await runBatch((tx) => {
          const statements: Promise<unknown>[] = [
            tx.insert(refunds).values({
              id: refundId,
              organizationId: input.organizationId,
              paymentEventId: input.paymentEventId ?? null,
              amountCredits: requested,
              appliedCredits: applied,
              unrecoveredCredits: unrecovered,
              amountCents,
              currency,
              direction: input.direction,
              reason: input.reason,
              actor: input.actor,
              idempotencyKey,
              createdAt: now,
            }),
          ];
          if (applied > 0) {
            statements.push(
              tx.insert(creditLedger).values({
                id: `led_${crypto.randomUUID()}`,
                organizationId: input.organizationId,
                eventType: "CREDIT_REFUNDED",
                amountCredits: delta,
                availableDelta: delta,
                reservedDelta: 0,
                referenceType: "refund",
                referenceId: refundId,
                idempotencyKey: `refund:${idempotencyKey}`,
                actor: input.actor,
                reason: input.reason,
                metadataJson: JSON.stringify({
                  direction: input.direction,
                  unrecoveredCredits: unrecovered,
                }),
                createdAt: now,
              }),
              tx
                .update(creditAccounts)
                .set({
                  availableCredits: sql`${creditAccounts.availableCredits} + ${delta}`,
                  updatedAt: now,
                })
                .where(eq(creditAccounts.organizationId, input.organizationId)),
            );
          }
          return statements;
        });

        const created = await getRefundByKey(
          input.organizationId,
          idempotencyKey,
        );
        if (!created) {
          throw new AppError("INTERNAL_ERROR", "Refund failed to persist.");
        }
        return {
          refund: created,
          replayed: false,
          requiresReview: unrecovered > 0,
        };
      } catch (error) {
        if (isUniqueConstraintError(error)) {
          const winner = await getRefundByKey(
            input.organizationId,
            idempotencyKey,
          );
          if (winner) {
            assertRefundReplayMatches(winner, expected);
            return {
              refund: winner,
              replayed: true,
              requiresReview: winner.unrecoveredCredits > 0,
            };
          }
        }
        if (
          input.direction === "payment_clawback" &&
          isCheckConstraintError(error)
        ) {
          if (attempt < MAX_CLAWBACK_RETRIES - 1) continue;
          throw new AppError(
            "CONFLICT",
            "Concurrent balance updates prevented refund clawback.",
          );
        }
        throw error;
      }
    }

    throw new AppError(
      "CONFLICT",
      "Concurrent balance updates prevented refund clawback.",
    );
  },
};
