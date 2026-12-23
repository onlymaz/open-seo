import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Check,
  Clock,
  CreditCard,
  ExternalLink,
  KeyRound,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader, SectionHeader } from "@/client/components/PageHeader";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/client/components/ui/alert";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/client/components/ui/card";
import { Skeleton } from "@/client/components/ui/skeleton";
import { workspaceProviderSummaryQueryOptions } from "@/client/features/portal/WorkspaceProvidersSettings";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  getCustomerPlans,
  requestWorkspacePlanUpgrade,
} from "@/serverFunctions/portal";
import {
  hasNoPlan,
  hasSearchData,
  lookupUsageText,
} from "@/client/features/portal/planSummary";
import { cn } from "cn";

export function CustomerPlansPage() {
  const queryClient = useQueryClient();
  const summaryQuery = useQuery(workspaceProviderSummaryQueryOptions());
  const plansQuery = useQuery({
    queryKey: ["portal", "customer-plans"] as const,
    queryFn: () => getCustomerPlans(),
  });

  const upgradeMutation = useMutation({
    mutationFn: (planId: string) =>
      requestWorkspacePlanUpgrade({ data: { planId } }),
    onSuccess: async (res) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["portal", "workspace-summary"],
        }),
        queryClient.invalidateQueries({
          queryKey: ["portal", "agency-overview"],
        }),
      ]);
      toast.success(
        res.paymentLinkUrl
          ? "Almost done: add your card to start the free month."
          : "Request sent. We'll send you a link to add your card.",
      );
    },
    onError: (err) => {
      toast.error(getStandardErrorMessage(err, "Could not update plan."));
    },
  });

  if (summaryQuery.isLoading || plansQuery.isLoading || !summaryQuery.data) {
    return (
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-6">
        <Skeleton className="h-12 w-64" />
        <Skeleton className="h-36 w-full rounded-xl" />
        <div className="grid max-w-3xl gap-4 md:grid-cols-2">
          <Skeleton className="h-80 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
      </div>
    );
  }

  const summary = summaryQuery.data;
  const plans = (plansQuery.data?.plans ?? []).filter(
    (plan) => plan.pricePerUserEur > 0,
  );
  const quotaPct =
    summary.monthlyQuota && summary.monthlyQuota > 0
      ? Math.min(
          100,
          Math.round((summary.usedCalls / summary.monthlyQuota) * 100),
        )
      : 0;

  return (
    <div className="h-full overflow-auto px-4 py-4 pb-24 md:px-6 md:py-6 md:pb-8">
      <div className="mx-auto max-w-6xl space-y-8">
        <PageHeader
          title="Plans & Billing"
          description="See your plan and how much you've used this month."
          actions={
            <Button
              nativeButton={false}
              variant="outline"
              render={<Link to="/settings/providers" />}
            >
              <KeyRound className="mr-1.5 size-4" />
              Use my own data key
            </Button>
          }
        />

        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CreditCard className="size-4 text-muted-foreground" />
                  Current Plan: {summary.planName}
                </CardTitle>
                <CardDescription className="mt-1">
                  {summary.pricePerUserEur > 0
                    ? `€${summary.pricePerUserEur} per user / month`
                    : "No monthly charge"}
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {hasNoPlan(summary) ? null : (
                  <Badge
                    variant={
                      summary.status === "paused" ? "destructive" : "secondary"
                    }
                    className="capitalize"
                  >
                    {summary.status}
                  </Badge>
                )}
                {summary.hasByoDataforseoKey ? (
                  <Badge variant="outline">BYO Search Data Key Active</Badge>
                ) : null}
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {summary.status === "paused" ? (
              <Alert variant="destructive">
                <ShieldAlert className="size-4" />
                <AlertTitle>Subscription Paused</AlertTitle>
                <AlertDescription>
                  Paid lookups are currently paused. Choose an upgrade plan
                  below or connect your own search data provider key to restore
                  full lookup volume.
                </AlertDescription>
              </Alert>
            ) : null}

            {summary.pendingUpgradePlanName ? (
              <Alert>
                <Clock className="size-4" />
                <AlertTitle>
                  {summary.pendingUpgradePlanName} plan requested
                </AlertTitle>
                <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                  <span>
                    {summary.paymentLinkUrl
                      ? "Add your card to start the free month. We switch the plan on once that's done."
                      : "We'll send you a link to add your card. Your free month starts after that."}
                  </span>
                  {summary.paymentLinkUrl ? (
                    <a
                      href={summary.paymentLinkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                    >
                      Add your card
                      <ExternalLink className="size-3.5" />
                    </a>
                  ) : null}
                </AlertDescription>
              </Alert>
            ) : null}

            {hasSearchData(summary) ? (
              <div className="space-y-2 rounded-lg border border-border/70 bg-muted/20 p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-muted-foreground">
                    SEO data lookups this month
                    {summary.lookupsPerUser !== null
                      ? ` (${summary.lookupsPerUser.toLocaleString()} per user × ${summary.memberCount})`
                      : null}
                  </span>
                  <span className="font-mono font-semibold">
                    {lookupUsageText(summary)}
                  </span>
                </div>
                {summary.monthlyQuota !== null ? (
                  <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn(
                        "h-full transition-all",
                        quotaPct >= 100
                          ? "bg-destructive"
                          : quotaPct >= 80
                            ? "bg-amber-500"
                            : "bg-primary",
                      )}
                      style={{ width: `${quotaPct}%` }}
                    />
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                The website check-up and your Google Search Console numbers are
                free. Keyword research, rank tracking and other live search data
                need the Team plan.
              </p>
            )}
          </CardContent>
        </Card>

        <section className="space-y-4">
          <SectionHeader
            title="Plans"
            hint="Your first month is free. A card is needed to start, and if you cancel before the month ends you pay nothing."
          />
          <div className="grid max-w-3xl gap-4 md:grid-cols-2">
            {plans.map((plan) => {
              const isCurrent =
                summary.planId === plan.id ||
                (!summary.planId &&
                  summary.planName.toLowerCase() === plan.name.toLowerCase());
              const isPending = summary.pendingUpgradePlanId === plan.id;

              return (
                <Card
                  key={plan.id}
                  className={cn(
                    "flex flex-col justify-between",
                    plan.highlighted && "border-primary/60 shadow-sm",
                  )}
                >
                  <div>
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between gap-2">
                        <CardTitle className="text-lg">{plan.name}</CardTitle>
                        {plan.highlighted ? (
                          <Badge className="gap-1">
                            <Sparkles className="size-3" />
                            First month free
                          </Badge>
                        ) : null}
                      </div>
                      <CardDescription>{plan.description}</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      <div className="flex items-baseline gap-1">
                        <span className="text-3xl font-bold tracking-tight">
                          €{plan.pricePerUserEur}
                        </span>
                        <span className="text-sm text-muted-foreground">
                          per user / month, plus VAT where it applies
                        </span>
                      </div>
                      <p className="text-xs font-medium text-muted-foreground">
                        {plan.monthlyQuota !== null
                          ? `${plan.monthlyQuota.toLocaleString()} SEO data lookups per user a month`
                          : "Unlimited SEO data lookups"}
                      </p>
                      <ul className="space-y-2 text-sm">
                        {plan.features.map((feat, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <Check className="mt-0.5 size-4 shrink-0 text-primary" />
                            <span className="text-muted-foreground">
                              {feat}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  </div>
                  <CardFooter className="flex flex-col gap-2 pt-2">
                    {isCurrent ? (
                      <Button className="w-full" variant="secondary" disabled>
                        Current Plan
                      </Button>
                    ) : isPending ? (
                      <div className="w-full space-y-2">
                        <Button className="w-full" variant="outline" disabled>
                          Requested
                        </Button>
                        {plan.paymentLinkUrl ? (
                          <a
                            href={plan.paymentLinkUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                          >
                            Add your card
                            <ExternalLink className="size-3.5" />
                          </a>
                        ) : null}
                      </div>
                    ) : (
                      <Button
                        className="w-full"
                        variant={plan.highlighted ? "default" : "outline"}
                        disabled={upgradeMutation.isPending}
                        onClick={() => upgradeMutation.mutate(plan.id)}
                      >
                        Start free month
                      </Button>
                    )}
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
