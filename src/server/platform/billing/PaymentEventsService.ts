import { and, desc, eq, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { creditAccounts, paymentEvents, providerUsage } from "@/db/schema";
import { AppError } from "@/server/lib/errors";
import {
  assertNonNegativeInt,
  isUniqueConstraintError,
  normalizeEpochMs,
  sha256Hex,
  truncateError,
} from "./ledgerTypes";

type PaymentEventRow = typeof paymentEvents.$inferSelect;

const WATERMARK_EVENT_GROUPS: ReadonlyMap<string, readonly string[]> = new Map([
  [
    "billing.auto_topup_succeeded",
    ["billing.auto_topup_succeeded", "billing.auto_topup_failed"],
  ],
  [
    "billing.auto_topup_failed",
    ["billing.auto_topup_succeeded", "billing.auto_topup_failed"],
  ],
]);

const PENDING_STALE_MS = 5 * 60 * 1000;

interface UnitEconomicsSnapshot {
  totalRevenueUsdMicros: number;
  totalProviderCostUsdMicros: number;
  totalComputeCostUsdMicros: number;
  grossProfitUsdMicros: number;
  grossMarginPct: number | null;
  totalBilledCredits: number;
  totalUnspentCreditLiability: number;
  byProvider: Array<{
    providerId: string;
    units: number;
    providerCostUsdMicros: number;
    computeCostUsdMicros: number;
    billedRevenueUsdMicros: number;
    billedCredits: number;
  }>;
}

async function isSupersededByWatermark(args: {
  provider: string;
  eventType: string;
  organizationId: string | null | undefined;
  occurredAtMs: number;
}): Promise<boolean> {
  const peerTypes = WATERMARK_EVENT_GROUPS.get(args.eventType);
  if (!peerTypes || !args.organizationId) return false;

  const [latest] = await db
    .select({
      occurredAtMs: paymentEvents.occurredAtMs,
      eventType: paymentEvents.eventType,
    })
    .from(paymentEvents)
    .where(
      and(
        eq(paymentEvents.provider, args.provider),
        eq(paymentEvents.organizationId, args.organizationId),
        eq(paymentEvents.status, "processed"),
        inArray(paymentEvents.eventType, [...peerTypes]),
      ),
    )
    .orderBy(desc(paymentEvents.occurredAtMs))
    .limit(1);

  if (!latest) return false;
  if (args.occurredAtMs < latest.occurredAtMs) return true;
  // Tie-break: same-timestamp failure cannot regress a processed success.
  return (
    args.occurredAtMs === latest.occurredAtMs &&
    args.eventType === "billing.auto_topup_failed" &&
    latest.eventType === "billing.auto_topup_succeeded"
  );
}

async function findPaymentEvent(provider: string, externalEventId: string) {
  const [row] = await db
    .select()
    .from(paymentEvents)
    .where(
      and(
        eq(paymentEvents.provider, provider),
        eq(paymentEvents.externalEventId, externalEventId),
      ),
    )
    .limit(1);
  return row ?? null;
}

export const PaymentEventsService = {
  async ingestPaymentEvent(input: {
    provider: string;
    externalEventId: string;
    eventType: string;
    organizationId?: string | null;
    occurredAtRaw?: number;
    rawPayload: string;
    payloadR2Key?: string | null;
  }): Promise<{
    action: "process" | "retry" | "duplicate" | "ignored";
    event: PaymentEventRow;
  }> {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    // Missing occurred_at gets epoch 0 so delayed undated events never advance
    // the causal watermark past real timestamped events.
    const occurredAtMs =
      input.occurredAtRaw === undefined
        ? 0
        : normalizeEpochMs(input.occurredAtRaw, 0);
    const occurredAt =
      occurredAtMs > 0 ? new Date(occurredAtMs).toISOString() : nowIso;
    const payloadHash = await sha256Hex(input.rawPayload);

    const existing = await findPaymentEvent(
      input.provider,
      input.externalEventId,
    );
    if (existing) {
      if (existing.payloadHash !== payloadHash) {
        throw new AppError(
          "CONFLICT",
          "Webhook event ID replayed with a different payload.",
        );
      }
      if (existing.status === "failed") {
        const superseded = await isSupersededByWatermark({
          provider: existing.provider,
          eventType: existing.eventType,
          organizationId: existing.organizationId,
          occurredAtMs: existing.occurredAtMs,
        });
        const [claimed] = await db
          .update(paymentEvents)
          .set({
            status: superseded ? "ignored" : "pending",
            errorMessage: superseded ? "Superseded by newer event" : null,
            processedAt: superseded ? nowIso : null,
            createdAt: nowIso,
          })
          .where(
            and(
              eq(paymentEvents.id, existing.id),
              eq(paymentEvents.status, "failed"),
            ),
          )
          .returning();
        if (!claimed) {
          const latest = await findPaymentEvent(
            input.provider,
            input.externalEventId,
          );
          return { action: "duplicate", event: latest ?? existing };
        }
        return { action: superseded ? "ignored" : "retry", event: claimed };
      }
      if (
        existing.status === "pending" &&
        nowMs - Date.parse(existing.createdAt) > PENDING_STALE_MS
      ) {
        const [reclaimed] = await db
          .update(paymentEvents)
          .set({ createdAt: nowIso })
          .where(
            and(
              eq(paymentEvents.id, existing.id),
              eq(paymentEvents.status, "pending"),
              lte(paymentEvents.createdAt, existing.createdAt),
            ),
          )
          .returning();
        if (!reclaimed) return { action: "duplicate", event: existing };
        const superseded = await isSupersededByWatermark({
          provider: reclaimed.provider,
          eventType: reclaimed.eventType,
          organizationId: reclaimed.organizationId,
          occurredAtMs: reclaimed.occurredAtMs,
        });
        if (superseded) {
          await this.markIgnored(reclaimed.id, "Superseded by newer event");
          return {
            action: "ignored",
            event: { ...reclaimed, status: "ignored" },
          };
        }
        return { action: "retry", event: reclaimed };
      }
      return { action: "duplicate", event: existing };
    }

    const shouldIgnore = await isSupersededByWatermark({
      provider: input.provider,
      eventType: input.eventType,
      organizationId: input.organizationId,
      occurredAtMs,
    });

    try {
      const [inserted] = await db
        .insert(paymentEvents)
        .values({
          id: `pev_${crypto.randomUUID()}`,
          provider: input.provider,
          externalEventId: input.externalEventId,
          eventType: input.eventType,
          organizationId: input.organizationId ?? null,
          occurredAt,
          occurredAtMs,
          payloadHash,
          payloadR2Key: input.payloadR2Key ?? null,
          status: shouldIgnore ? "ignored" : "pending",
          errorMessage: shouldIgnore ? "Superseded by newer event" : null,
          processedAt: shouldIgnore ? nowIso : null,
          createdAt: nowIso,
        })
        .returning();
      return { action: shouldIgnore ? "ignored" : "process", event: inserted };
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const winner = await findPaymentEvent(
          input.provider,
          input.externalEventId,
        );
        if (winner) {
          if (winner.payloadHash !== payloadHash) {
            throw new AppError(
              "CONFLICT",
              "Webhook event ID replayed with a different payload.",
            );
          }
          return { action: "duplicate", event: winner };
        }
      }
      throw error;
    }
  },

  async markProcessed(eventId: string): Promise<void> {
    await db
      .update(paymentEvents)
      .set({
        status: "processed",
        errorMessage: null,
        processedAt: new Date().toISOString(),
      })
      .where(
        and(eq(paymentEvents.id, eventId), eq(paymentEvents.status, "pending")),
      );
  },

  async markIgnored(eventId: string, reason: string): Promise<void> {
    await db
      .update(paymentEvents)
      .set({
        status: "ignored",
        errorMessage: reason.slice(0, 500),
        processedAt: new Date().toISOString(),
      })
      .where(
        and(eq(paymentEvents.id, eventId), eq(paymentEvents.status, "pending")),
      );
  },

  async markFailed(eventId: string, error: unknown): Promise<void> {
    await db
      .update(paymentEvents)
      .set({
        status: "failed",
        errorMessage: truncateError(error),
      })
      .where(
        and(eq(paymentEvents.id, eventId), eq(paymentEvents.status, "pending")),
      );
  },

  async recordProviderUsage(input: {
    organizationId: string;
    taskId?: string | null;
    endpoint: string;
    providerId: string;
    units?: number;
    providerCostUsdMicros: number;
    computeCostUsdMicros?: number;
    billedCredits: number;
    billedRevenueUsdMicros: number;
    idempotencyKey?: string | null;
  }): Promise<void> {
    await db
      .insert(providerUsage)
      .values({
        id: `pu_${crypto.randomUUID()}`,
        organizationId: input.organizationId,
        taskId: input.taskId ?? null,
        endpoint: input.endpoint,
        providerId: input.providerId,
        units: assertNonNegativeInt(input.units ?? 1, "units"),
        providerCostUsdMicros: assertNonNegativeInt(
          input.providerCostUsdMicros,
          "providerCostUsdMicros",
        ),
        computeCostUsdMicros: assertNonNegativeInt(
          input.computeCostUsdMicros ?? 0,
          "computeCostUsdMicros",
        ),
        billedCredits: assertNonNegativeInt(
          input.billedCredits,
          "billedCredits",
        ),
        billedRevenueUsdMicros: assertNonNegativeInt(
          input.billedRevenueUsdMicros,
          "billedRevenueUsdMicros",
        ),
        idempotencyKey: input.idempotencyKey?.trim() || null,
        createdAt: new Date().toISOString(),
      })
      .onConflictDoNothing();
  },

  async computeUnitEconomics(
    organizationId?: string,
  ): Promise<UnitEconomicsSnapshot> {
    if (organizationId !== undefined && organizationId.trim().length === 0) {
      throw new AppError("VALIDATION_ERROR", "organizationId cannot be empty.");
    }
    const usageQuery = db
      .select({
        providerId: providerUsage.providerId,
        units: sql<number>`coalesce(sum(${providerUsage.units}), 0)`,
        providerCostUsdMicros: sql<number>`coalesce(sum(${providerUsage.providerCostUsdMicros}), 0)`,
        computeCostUsdMicros: sql<number>`coalesce(sum(${providerUsage.computeCostUsdMicros}), 0)`,
        billedRevenueUsdMicros: sql<number>`coalesce(sum(${providerUsage.billedRevenueUsdMicros}), 0)`,
        billedCredits: sql<number>`coalesce(sum(${providerUsage.billedCredits}), 0)`,
      })
      .from(providerUsage);
    const byProviderRaw = organizationId
      ? await usageQuery
          .where(eq(providerUsage.organizationId, organizationId))
          .groupBy(providerUsage.providerId)
      : await usageQuery.groupBy(providerUsage.providerId);

    const liabilityQuery = db
      .select({
        liability: sql<number>`coalesce(sum(${creditAccounts.availableCredits} + ${creditAccounts.reservedCredits}), 0)`,
      })
      .from(creditAccounts);
    const [liabilityRow] = organizationId
      ? await liabilityQuery.where(
          eq(creditAccounts.organizationId, organizationId),
        )
      : await liabilityQuery;

    const byProvider = byProviderRaw.map((row) => ({
      providerId: row.providerId,
      units: Number(row.units),
      providerCostUsdMicros: Number(row.providerCostUsdMicros),
      computeCostUsdMicros: Number(row.computeCostUsdMicros),
      billedRevenueUsdMicros: Number(row.billedRevenueUsdMicros),
      billedCredits: Number(row.billedCredits),
    }));

    const totalRevenueUsdMicros = byProvider.reduce(
      (sum, row) => sum + row.billedRevenueUsdMicros,
      0,
    );
    const totalProviderCostUsdMicros = byProvider.reduce(
      (sum, row) => sum + row.providerCostUsdMicros,
      0,
    );
    const totalComputeCostUsdMicros = byProvider.reduce(
      (sum, row) => sum + row.computeCostUsdMicros,
      0,
    );
    const totalBilledCredits = byProvider.reduce(
      (sum, row) => sum + row.billedCredits,
      0,
    );
    const grossProfitUsdMicros =
      totalRevenueUsdMicros -
      totalProviderCostUsdMicros -
      totalComputeCostUsdMicros;

    return {
      totalRevenueUsdMicros,
      totalProviderCostUsdMicros,
      totalComputeCostUsdMicros,
      grossProfitUsdMicros,
      grossMarginPct:
        totalRevenueUsdMicros > 0
          ? Math.round((grossProfitUsdMicros / totalRevenueUsdMicros) * 1000) /
            10
          : null,
      totalBilledCredits,
      totalUnspentCreditLiability: Number(liabilityRow?.liability ?? 0),
      byProvider,
    };
  },
};
