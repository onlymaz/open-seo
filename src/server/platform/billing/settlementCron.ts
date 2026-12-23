import { z } from "zod";
import { type getAuthMode, isHostedAuthMode } from "@/lib/auth-mode";
import type { UsageCreditHold } from "@/server/billing/subscription";
import { captureServerError } from "@/server/lib/posthog";
import {
  AUTUMN_SEO_DATA_BALANCE_FEATURE_ID,
  AUTUMN_SEO_DATA_TOPUP_BALANCE_FEATURE_ID,
  applyBillingMarkupUsd,
  creditsForProviderUsd,
} from "@/shared/billing";
import { CreditReservationService } from "./CreditReservationService";
import {
  PermanentSettlementError,
  SettlementRetryService,
} from "./SettlementRetryService";

const holdSchema = z.object({
  lockId: z.string().min(1),
  featureId: z.enum([
    AUTUMN_SEO_DATA_BALANCE_FEATURE_ID,
    AUTUMN_SEO_DATA_TOPUP_BALANCE_FEATURE_ID,
  ]),
  estimatedCredits: z.number().nonnegative(),
  callIndexes: z.array(z.number().int().nonnegative()),
});

const finalizeHoldPayloadSchema = z.object({
  hold: holdSchema,
  actualCredits: z.number().int().nonnegative(),
  properties: z.record(z.string(), z.unknown()),
});

const settleBatchPayloadSchema = z.object({
  creditFeature: z.string().optional(),
  holds: z.array(
    z.object({
      hold: holdSchema,
      costs: z.array(
        z.object({
          costUsd: z.number().nonnegative(),
          path: z.array(z.string()),
        }),
      ),
    }),
  ),
});

function parseJsonOrPermanent(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new PermanentSettlementError("Malformed settlement retry JSON");
  }
}

export async function runScheduledBillingMaintenance(
  authMode: ReturnType<typeof getAuthMode>,
) {
  const expired = await CreditReservationService.expireDueReservations();
  if (expired > 0) {
    console.log(`[billing] expired ${expired} stale reservation(s)`);
  }

  if (!isHostedAuthMode(authMode)) return;

  const { finalizeHold } = await import("@/server/billing/subscription");
  const stats = await SettlementRetryService.processDue({
    limit: 25,
    handler: async (row) => {
      const json = parseJsonOrPermanent(row.payloadJson);
      if (row.source === "autumn_finalize_hold") {
        const parsed = finalizeHoldPayloadSchema.safeParse(json);
        if (!parsed.success) {
          throw new PermanentSettlementError("Invalid finalize_hold payload");
        }
        const result = await finalizeHold(
          parsed.data.hold,
          parsed.data.actualCredits,
          parsed.data.properties,
        );
        if (!result.landed) {
          throw result.error ?? new Error("Autumn finalize retry unsuccessful");
        }
        return;
      }

      if (row.source === "dataforseo_settle_batch") {
        const parsed = settleBatchPayloadSchema.safeParse(json);
        if (!parsed.success) {
          throw new PermanentSettlementError("Invalid settle_batch payload");
        }
        const orgId = row.organizationId ?? "";
        if (!orgId) {
          throw new PermanentSettlementError("Missing organizationId on batch");
        }
        // Finalize directly per hold without spawning nested retry rows.
        for (const item of parsed.data.holds) {
          let actualCredits = 0;
          let totalCostUsd = 0;
          for (const cost of item.costs) {
            actualCredits += creditsForProviderUsd(cost.costUsd);
            totalCostUsd += applyBillingMarkupUsd(cost.costUsd);
          }
          const paths = [...new Set(item.costs.map((c) => c.path.join("/")))];
          const result = await finalizeHold(item.hold, actualCredits, {
            creditFeature: parsed.data.creditFeature,
            provider: "dataforseo",
            paths,
            totalCostUsd,
            estimatedCredits: item.hold.estimatedCredits,
          });
          if (!result.landed) {
            throw (
              result.error ?? new Error("Autumn batch finalize retry failed")
            );
          }
        }
        return;
      }

      throw new PermanentSettlementError(
        `Unsupported settlement source: ${row.source}`,
      );
    },
  });

  if (stats.resolved > 0 || stats.retried > 0 || stats.dlq > 0) {
    console.log("[billing] settlement retry tick", stats);
  }
  if (stats.dlq > 0) {
    await captureServerError(new Error("Settlement retries entered DLQ"), {
      source: "settlement_retry_cron",
      dlq_count: String(stats.dlq),
    });
  }
}

export async function recordFailedSettleBatch(
  organizationId: string,
  creditFeature: string,
  holds: UsageCreditHold[],
  billed: Array<{ costUsd: number; path: string[] } | null>,
  results: PromiseSettledResult<unknown>[],
): Promise<void> {
  const failed = holds.filter((_, i) => results[i]?.status === "rejected");
  if (failed.length === 0) return;
  await SettlementRetryService.enqueue({
    organizationId,
    source: "dataforseo_settle_batch",
    payload: {
      creditFeature,
      holds: failed.map((hold) => ({
        hold,
        costs: hold.callIndexes.map((i) => billed[i]).filter((c) => c !== null),
      })),
    },
    error: results.find((r) => r.status === "rejected")?.reason,
  });
}
