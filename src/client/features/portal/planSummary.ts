import type { getWorkspaceProviderSummary } from "@/serverFunctions/portal";

type PlanSummary = Pick<
  Awaited<ReturnType<typeof getWorkspaceProviderSummary>>,
  | "status"
  | "pricePerUserEur"
  | "allowSharedAgencyKey"
  | "hasByoDataforseoKey"
  | "usedCalls"
  | "monthlyQuota"
>;

/** A new customer who hasn't started the free month. */
export function hasNoPlan(summary: PlanSummary) {
  return summary.status === "trial" && summary.pricePerUserEur === 0;
}

export function hasSearchData(summary: PlanSummary) {
  return summary.allowSharedAgencyKey || summary.hasByoDataforseoKey;
}

export function lookupUsageText(summary: PlanSummary) {
  if (!hasSearchData(summary)) return "Not included yet";
  const used = summary.usedCalls.toLocaleString();
  return summary.monthlyQuota === null
    ? `${used} / Unlimited`
    : `${used} of ${summary.monthlyQuota.toLocaleString()}`;
}
