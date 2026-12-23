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

export const STATUS_BADGE: Record<
  "active" | "trial" | "past_due" | "paused",
  { label: string; className: string }
> = {
  active: {
    label: "Active",
    className:
      "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  },
  trial: {
    label: "Trial",
    className: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-400",
  },
  past_due: {
    label: "Past Due",
    className:
      "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  },
  paused: {
    label: "Paused",
    className: "border-destructive/40 bg-destructive/10 text-destructive",
  },
};

export const MODE_LABEL: Record<
  "paused" | "byo" | "agency_shared" | "quota_exceeded" | "free_mode",
  string
> = {
  paused: "Paused (Free Mode Only)",
  byo: "Own Search Data Key",
  agency_shared: "Agency Shared Pool",
  quota_exceeded: "Monthly Quota Reached",
  free_mode: "Free Mode Active",
};
