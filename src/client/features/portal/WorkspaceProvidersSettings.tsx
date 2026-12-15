import { useState } from "react";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Activity,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  KeyRound,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { SectionHeader } from "@/client/components/PageHeader";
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
  CardHeader,
  CardTitle,
} from "@/client/components/ui/card";
import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { Skeleton } from "@/client/components/ui/skeleton";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  getWorkspaceProviderSummary,
  saveWorkspaceDataforseoKey,
  testWorkspaceDataforseoConnection,
} from "@/serverFunctions/portal";

export const workspaceProviderSummaryQueryOptions = () =>
  queryOptions({
    queryKey: ["portal", "workspace-summary"] as const,
    queryFn: () => getWorkspaceProviderSummary(),
    staleTime: 30_000,
  });

const STATUS_BADGE: Record<
  "active" | "trial" | "paused",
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
  paused: {
    label: "Paused",
    className: "border-destructive/40 bg-destructive/10 text-destructive",
  },
};

const MODE_LABEL: Record<
  "paused" | "byo" | "agency_shared" | "quota_exceeded" | "free_mode",
  string
> = {
  paused: "Paused (Free Mode Only)",
  byo: "Own DataForSEO Key",
  agency_shared: "Agency Shared Pool",
  quota_exceeded: "Monthly Quota Reached",
  free_mode: "Free Mode Active",
};

export function WorkspaceProvidersSettings() {
  const queryClient = useQueryClient();
  const { data: summary, isLoading } = useQuery(
    workspaceProviderSummaryQueryOptions(),
  );

  const [login, setLogin] = useState("");
  const [apiPassword, setApiPassword] = useState("");
  const [connectionCheck, setConnectionCheck] = useState<{
    valid: boolean;
    message: string;
  } | null>(null);

  const invalidateSummary = async () => {
    await queryClient.invalidateQueries({
      queryKey: ["portal", "workspace-summary"],
    });
  };

  const saveKeyMutation = useMutation({
    mutationFn: () =>
      saveWorkspaceDataforseoKey({
        data: {
          action: "save",
          login,
          apiPassword,
        },
      }),
    onSuccess: async () => {
      setLogin("");
      setApiPassword("");
      setConnectionCheck(null);
      await invalidateSummary();
      toast.success("Workspace DataForSEO key encrypted and saved.");
    },
    onError: (err) => {
      toast.error(
        getStandardErrorMessage(err, "Could not save DataForSEO key."),
      );
    },
  });

  const clearKeyMutation = useMutation({
    mutationFn: () =>
      saveWorkspaceDataforseoKey({
        data: { action: "clear" },
      }),
    onSuccess: async () => {
      setConnectionCheck(null);
      await invalidateSummary();
      toast.success("Workspace DataForSEO key removed.");
    },
    onError: (err) => {
      toast.error(getStandardErrorMessage(err, "Could not remove key."));
    },
  });

  const testConnectionMutation = useMutation({
    mutationFn: () =>
      testWorkspaceDataforseoConnection({
        data: { target: "workspace_byo" },
      }),
    onSuccess: (result) => {
      setConnectionCheck({ valid: result.valid, message: result.message });
      if (result.valid) {
        toast.success(result.message);
      } else {
        toast.error(result.message);
      }
    },
    onError: (err) => {
      toast.error(
        getStandardErrorMessage(err, "Could not verify DataForSEO connection."),
      );
    },
  });

  if (isLoading || !summary) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    );
  }

  const quotaPct =
    summary.monthlyQuota && summary.monthlyQuota > 0
      ? Math.min(
          100,
          Math.round((summary.usedCalls / summary.monthlyQuota) * 100),
        )
      : 0;
  const statusStyle = STATUS_BADGE[summary.status];

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <SectionHeader
          title="Plan & Monthly Usage"
          hint="Current workspace subscription status, billing portal link, and live API usage."
        />
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CreditCard className="size-4 text-muted-foreground" />
                  {summary.planName}
                </CardTitle>
                <CardDescription className="mt-1">
                  {summary.pricePerUserEur > 0
                    ? `€${summary.pricePerUserEur} per user / month`
                    : "Included in portal"}{" "}
                  · Billing cycle {summary.currentBillingMonth}
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="outline" className={statusStyle.className}>
                  {statusStyle.label}
                </Badge>
                <Badge variant="secondary">
                  {MODE_LABEL[summary.effectiveMode]}
                </Badge>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {summary.status === "paused" ? (
              <Alert variant="destructive">
                <ShieldAlert className="size-4" />
                <AlertTitle>Workspace Subscription Paused</AlertTitle>
                <AlertDescription>
                  Paid DataForSEO lookups are paused for this workspace. Free
                  Mode backlink checks, crawl diagnostics, and Search Console
                  data remain accessible.
                </AlertDescription>
              </Alert>
            ) : summary.effectiveMode === "quota_exceeded" ? (
              <Alert>
                <ShieldAlert className="size-4" />
                <AlertTitle>Monthly Shared Quota Reached</AlertTitle>
                <AlertDescription>
                  This workspace used all {summary.monthlyQuota} included
                  monthly API requests. Add your own DataForSEO key below or
                  upgrade your plan to resume full paid lookups immediately.
                </AlertDescription>
              </Alert>
            ) : null}

            <div className="space-y-2 rounded-lg border border-border/70 bg-muted/20 p-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-muted-foreground flex items-center gap-1.5">
                  <Activity className="size-3.5" />
                  DataForSEO Requests ({summary.currentBillingMonth})
                </span>
                <span className="font-mono font-semibold text-foreground">
                  {summary.monthlyQuota !== null
                    ? `${summary.usedCalls.toLocaleString()} / ${summary.monthlyQuota.toLocaleString()}`
                    : `${summary.usedCalls.toLocaleString()} / Unlimited`}
                </span>
              </div>
              {summary.monthlyQuota !== null ? (
                <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className={
                      quotaPct >= 100
                        ? "h-full bg-destructive transition-all"
                        : quotaPct >= 80
                          ? "h-full bg-amber-500 transition-all"
                          : "h-full bg-primary transition-all"
                    }
                    style={{ width: `${quotaPct}%` }}
                  />
                </div>
              ) : null}
            </div>

            {summary.paymentLinkUrl ? (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs text-muted-foreground">
                  Manage billing or renew your workspace subscription:
                </span>
                <a
                  href={summary.paymentLinkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground shadow-xs hover:bg-primary/90"
                >
                  Open Billing Link
                  <ExternalLink className="size-3.5" />
                </a>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </section>

      <section className="space-y-3">
        <SectionHeader
          title="Bring Your Own DataForSEO Key"
          hint="Optional per-workspace credentials. Encrypted with AES-256-GCM at rest and never exposed in client responses."
        />
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <KeyRound className="size-4 text-muted-foreground" />
                Workspace DataForSEO Credentials
              </CardTitle>
              {summary.hasByoDataforseoKey ? (
                <Badge
                  variant="outline"
                  className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                >
                  Configured (••••{summary.byoKeyHint ?? "****"})
                </Badge>
              ) : (
                <Badge variant="outline">
                  {summary.hasAgencySharedKey && summary.allowSharedAgencyKey
                    ? "Using Agency Shared Pool"
                    : "Not Configured (Free Mode)"}
                </Badge>
              )}
            </div>
            <CardDescription>
              Use your own DataForSEO login and API password from{" "}
              <a
                href="https://app.dataforseo.com/api-access"
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2 hover:text-foreground"
              >
                app.dataforseo.com/api-access
              </a>{" "}
              to bypass shared workspace quotas.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              className="grid gap-4 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                saveKeyMutation.mutate();
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="byo-dfseo-login">
                  DataForSEO Login (Email)
                </Label>
                <Input
                  id="byo-dfseo-login"
                  type="email"
                  autoComplete="off"
                  placeholder="api@yourdomain.com"
                  value={login}
                  onChange={(e) => setLogin(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="byo-dfseo-password">API Password</Label>
                <Input
                  id="byo-dfseo-password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Enter DataForSEO API password"
                  value={apiPassword}
                  onChange={(e) => setApiPassword(e.target.value)}
                  required
                />
              </div>
              <div className="sm:col-span-2 flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  disabled={
                    saveKeyMutation.isPending ||
                    !login.trim() ||
                    !apiPassword.trim()
                  }
                >
                  {saveKeyMutation.isPending
                    ? "Encrypting & Saving..."
                    : summary.hasByoDataforseoKey
                      ? "Replace Workspace Key"
                      : "Save Workspace Key"}
                </Button>
                {summary.hasByoDataforseoKey ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => testConnectionMutation.mutate()}
                      disabled={testConnectionMutation.isPending}
                    >
                      {testConnectionMutation.isPending
                        ? "Checking Balance..."
                        : "Test Balance ($)"}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="text-destructive hover:text-destructive"
                      onClick={() => clearKeyMutation.mutate()}
                      disabled={clearKeyMutation.isPending}
                    >
                      <Trash2 className="mr-1.5 size-3.5" />
                      Remove Key
                    </Button>
                  </>
                ) : null}
              </div>
            </form>

            {connectionCheck ? (
              <Alert
                variant={connectionCheck.valid ? "default" : "destructive"}
              >
                {connectionCheck.valid ? (
                  <CheckCircle2 className="size-4" />
                ) : (
                  <ShieldAlert className="size-4" />
                )}
                <AlertDescription>{connectionCheck.message}</AlertDescription>
              </Alert>
            ) : null}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
