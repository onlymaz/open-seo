import {
  DataforseoChargedTaskError,
  type DataforseoApiCallCost,
  type DataforseoApiResponse,
} from "@/server/lib/dataforseo/envelope";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";

/**
 * Stores what one DataForSEO call cost the platform, for the admin's cost
 * figure. A customer using their own provider key pays the provider directly,
 * so those calls are left out. Never throws: the lookup has already run.
 */
export async function recordDataforseoCost(
  organizationId: string,
  billing: DataforseoApiCallCost,
): Promise<void> {
  try {
    if (billing.costUsd <= 0) return;
    // Loaded lazily, as in provider-access.ts: not every worker has a database.
    if (!(await isHostedServerAuthMode())) {
      const { getWorkspacePlanPolicy } =
        await import("@/server/portal/workspaceVault");
      const policy = await getWorkspacePlanPolicy(organizationId);
      if (policy.encryptedDataforseoKey) return;
    }
    const { PaymentEventsService } =
      await import("@/server/platform/billing/PaymentEventsService");
    await PaymentEventsService.recordProviderUsage({
      organizationId,
      endpoint: `/${billing.path.join("/")}`,
      providerId: "dataforseo",
      providerCostUsdMicros: Math.round(billing.costUsd * 1_000_000),
      billedCredits: 0,
      billedRevenueUsdMicros: 0,
    });
  } catch (error) {
    console.error("[billing] failed to record provider cost", {
      organizationId,
      costUsd: billing.costUsd,
      error,
    });
  }
}

/** Runs a call and stores its cost, also when a billed task then failed. */
export async function withRecordedCost<T>(
  organizationId: string,
  execute: () => Promise<DataforseoApiResponse<T>>,
): Promise<DataforseoApiResponse<T>> {
  try {
    const result = await execute();
    await recordDataforseoCost(organizationId, result.billing);
    return result;
  } catch (error) {
    if (error instanceof DataforseoChargedTaskError) {
      await recordDataforseoCost(organizationId, error.billing);
    }
    throw error;
  }
}
