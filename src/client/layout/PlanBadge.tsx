import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Crown, Sparkles } from "lucide-react";
import { cn } from "cn";
import { billingAccountQueryOptions } from "@/client/features/billing/billingAccountQuery";
import { workspaceProviderSummaryQueryOptions } from "@/client/features/portal/WorkspaceProvidersSettings";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { BILLING_ROUTE } from "@/shared/billing";

const DAY_MS = 24 * 60 * 60 * 1000;

const pillClass =
  "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors";

type Badge = {
  tone: "trial" | "paid" | "free" | "problem";
  label: string;
  action: string | null;
};

const TONES: Record<Badge["tone"], string> = {
  trial:
    "bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-500/15 dark:text-amber-200",
  paid: "bg-green-50 text-green-700 hover:bg-green-100 dark:bg-green-500/15 dark:text-green-300",
  free: "bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-500/15 dark:text-blue-200",
  problem:
    "bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-500/15 dark:text-red-300",
};

/** The workspace's plan in the top bar, from billing data only: hidden
 *  while it loads or when there is nothing true to say. */
export function PlanBadge({ ready }: { ready: boolean }) {
  const hosted = isHostedClientAuthMode();
  const accountQuery = useQuery({
    ...billingAccountQueryOptions(),
    enabled: ready && hosted,
  });
  const summaryQuery = useQuery({
    ...workspaceProviderSummaryQueryOptions(),
    enabled: ready && !hosted,
  });

  let badge: Badge | null = null;
  if (hosted) {
    const account = accountQuery.data;
    if (account?.isPastDue) {
      badge = { tone: "problem", label: "Payment failed", action: "Fix" };
    } else if (account?.planStatus === "paid") {
      const daysLeft =
        account.trialEndsAt !== null
          ? Math.ceil((account.trialEndsAt - Date.now()) / DAY_MS)
          : null;
      badge =
        daysLeft !== null && daysLeft > 0
          ? {
              tone: "trial",
              label: `Free trial · ${daysLeft} day${daysLeft === 1 ? "" : "s"} left`,
              action: null,
            }
          : {
              tone: "paid",
              label: account.paidPlanName ?? "Pro",
              action: null,
            };
    } else if (account?.planStatus === "free") {
      badge = { tone: "free", label: "Free plan", action: "Start free trial" };
    }
  } else {
    const summary = summaryQuery.data;
    if (summary?.status === "paused") {
      badge = { tone: "problem", label: "Workspace paused", action: "Fix" };
    } else if (summary?.status === "trial" && summary.pricePerUserEur === 0) {
      badge = {
        tone: "free",
        label: summary.planName,
        action: "Start free month",
      };
    } else if (summary?.status === "trial") {
      badge = {
        tone: "trial",
        label: /trial/i.test(summary.planName)
          ? summary.planName
          : `${summary.planName} · trial`,
        action: "Upgrade",
      };
    } else if (summary?.status === "active") {
      badge = { tone: "paid", label: summary.planName, action: null };
    }
  }
  if (!badge) return null;

  const Icon =
    badge.tone === "problem"
      ? AlertTriangle
      : badge.tone === "paid"
        ? Crown
        : Sparkles;

  return (
    <Link
      to={hosted ? BILLING_ROUTE : "/plans"}
      className={cn(pillClass, TONES[badge.tone])}
    >
      <Icon className="size-3.5" />
      <span className="hidden lg:inline">{badge.label}</span>
      {badge.action ? (
        <span className="rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
          {badge.action}
        </span>
      ) : null}
    </Link>
  );
}
