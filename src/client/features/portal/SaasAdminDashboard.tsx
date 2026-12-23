/* eslint-disable max-lines, max-lines-per-function -- the platform admin dashboard and its panels */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Building2,
  CheckCircle2,
  CreditCard,
  Euro,
  ExternalLink,
  KeyRound,
  Paintbrush,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { CopyButton } from "@/client/components/CopyButton";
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
  CardHeader,
  CardTitle,
} from "@/client/components/ui/card";
import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { Skeleton } from "@/client/components/ui/skeleton";
import { Switch } from "@/client/components/ui/switch";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/client/components/ui/tabs";
import { Textarea } from "@/client/components/ui/textarea";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  approveWorkspaceUpgrade,
  createClientWorkspace,
  getAgencyPortalOverview,
  reissueClientInvite,
  saveAgencySharedDataforseoKey,
  testWorkspaceDataforseoConnection,
  updateClientWorkspacePolicy,
  updatePortalBrand,
  updateSaasPlans,
} from "@/serverFunctions/portal";
import { TEAM_PLAN_SEAT_PRICE_EUR } from "@/shared/billing";
import type { SaasPlanTier, WorkspaceStatus } from "@/shared/portal";

import { AdminOpsPanel } from "@/client/features/portal/AdminOpsPanel";
import { workspaceLookupLimit, workspaceStatusSchema } from "@/shared/portal";
type PortalOverview = Awaited<ReturnType<typeof getAgencyPortalOverview>>;
type WorkspaceRow = PortalOverview["workspaces"][number];

function TenantWorkspaceCard({
  workspace,
  plans,
  billingMonth,
  onUpdated,
}: {
  workspace: WorkspaceRow;
  plans: SaasPlanTier[];
  billingMonth: string;
  onUpdated: () => Promise<void>;
}) {
  const [planName, setPlanName] = useState(workspace.planName);
  const [pricePerUserEur, setPricePerUserEur] = useState(
    String(workspace.pricePerUserEur),
  );
  const [monthlyQuota, setMonthlyQuota] = useState(
    workspace.monthlyQuota !== null ? String(workspace.monthlyQuota) : "",
  );
  const [status, setStatus] = useState<WorkspaceStatus>(workspace.status);
  const [allowSharedAgencyKey, setAllowSharedAgencyKey] = useState(
    workspace.allowSharedAgencyKey,
  );
  const [paymentLinkUrl, setPaymentLinkUrl] = useState(
    workspace.paymentLinkUrl ?? "",
  );
  const [clientEmail, setClientEmail] = useState(workspace.clientEmail ?? "");
  const [notes, setNotes] = useState(workspace.notes ?? "");
  const [inviteEmailInput, setInviteEmailInput] = useState(
    workspace.pendingInvitationEmail || workspace.clientEmail || "",
  );
  const [freshInviteUrl, setFreshInviteUrl] = useState<string | null>(
    workspace.pendingInviteUrl,
  );

  useEffect(() => {
    setPlanName(workspace.planName);
    setPricePerUserEur(String(workspace.pricePerUserEur));
    setMonthlyQuota(
      workspace.monthlyQuota !== null ? String(workspace.monthlyQuota) : "",
    );
    setStatus(workspace.status);
    setAllowSharedAgencyKey(workspace.allowSharedAgencyKey);
    setPaymentLinkUrl(workspace.paymentLinkUrl ?? "");
    setClientEmail(workspace.clientEmail ?? "");
    setNotes(workspace.notes ?? "");
    setFreshInviteUrl(workspace.pendingInviteUrl);
    if (workspace.pendingInvitationEmail || workspace.clientEmail) {
      setInviteEmailInput(
        workspace.pendingInvitationEmail || workspace.clientEmail || "",
      );
    }
  }, [workspace]);

  const applyTierPreset = (tierId: string) => {
    const tier = plans.find((p) => p.id === tierId);
    if (!tier) return;
    setPlanName(tier.name);
    setPricePerUserEur(String(tier.pricePerUserEur));
    setMonthlyQuota(
      tier.monthlyQuota !== null ? String(tier.monthlyQuota) : "",
    );
    setAllowSharedAgencyKey(tier.allowSharedAgencyKey);
    if (tier.paymentLinkUrl) setPaymentLinkUrl(tier.paymentLinkUrl);
    setStatus(tier.pricePerUserEur === 0 ? "trial" : "active");
  };

  const updatePolicyMutation = useMutation({
    mutationFn: () => {
      const parsedPrice = Number(pricePerUserEur);
      const trimmedQuota = monthlyQuota.trim();
      const parsedQuota = trimmedQuota ? Number(trimmedQuota) : null;
      return updateClientWorkspacePolicy({
        data: {
          organizationId: workspace.id,
          planName: planName.trim() || "Agency Client",
          pricePerUserEur:
            Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0,
          status,
          monthlyQuota:
            parsedQuota !== null &&
            Number.isInteger(parsedQuota) &&
            parsedQuota > 0
              ? parsedQuota
              : null,
          allowSharedAgencyKey,
          paymentLinkUrl: paymentLinkUrl.trim(),
          notes: notes.trim(),
          clientEmail: clientEmail.trim(),
        },
      });
    },
    onSuccess: async () => {
      await onUpdated();
      toast.success(`Saved policy for ${workspace.name}.`);
    },
    onError: (err) => {
      toast.error(getStandardErrorMessage(err, "Could not update workspace."));
    },
  });

  const approveUpgradeMutation = useMutation({
    mutationFn: (planId: string) =>
      approveWorkspaceUpgrade({
        data: { organizationId: workspace.id, planId },
      }),
    onSuccess: async () => {
      await onUpdated();
      toast.success(`Approved upgrade for ${workspace.name}.`);
    },
    onError: (err) => {
      toast.error(getStandardErrorMessage(err, "Could not approve upgrade."));
    },
  });

  const reissueInviteMutation = useMutation({
    mutationFn: () =>
      reissueClientInvite({
        data: {
          organizationId: workspace.id,
          clientEmail: inviteEmailInput.trim(),
        },
      }),
    onSuccess: async (res) => {
      setFreshInviteUrl(res.inviteUrl);
      await onUpdated();
      toast.success(`Generated invite link for ${res.clientEmail}.`);
    },
    onError: (err) => {
      toast.error(getStandardErrorMessage(err, "Could not generate invite."));
    },
  });

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              <Building2 className="size-4 text-muted-foreground" />
              {workspace.name}
              {workspace.isCurrentWorkspace ? (
                <Badge variant="secondary">Your Session</Badge>
              ) : null}
              {workspace.pendingUpgradePlanName ? (
                <Badge className="bg-amber-500 text-white hover:bg-amber-600">
                  Requested: {workspace.pendingUpgradePlanName}
                </Badge>
              ) : null}
              {workspace.hasByoDataforseoKey ? (
                <Badge
                  variant="outline"
                  className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                >
                  BYO Key (••••{workspace.byoKeyHint ?? "****"})
                </Badge>
              ) : null}
            </CardTitle>
            <CardDescription className="mt-1">
              {workspace.memberCount} member
              {workspace.memberCount === 1 ? "" : "s"} ·{" "}
              {workspace.projectCount} project
              {workspace.projectCount === 1 ? "" : "s"} ·{" "}
              <span className="font-mono">
                {workspace.usedCalls.toLocaleString()} /{" "}
                {workspace.monthlyQuota !== null
                  ? workspaceLookupLimit(
                      workspace.monthlyQuota,
                      workspace.memberCount,
                    )?.toLocaleString()
                  : "∞"}
              </span>{" "}
              lookups ({billingMonth})
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {workspace.pendingUpgradePlanId ? (
              <Button
                size="sm"
                onClick={() =>
                  approveUpgradeMutation.mutate(workspace.pendingUpgradePlanId!)
                }
                disabled={approveUpgradeMutation.isPending}
              >
                <Sparkles className="mr-1.5 size-3.5" />
                {approveUpgradeMutation.isPending
                  ? "Approving..."
                  : `Approve ${workspace.pendingUpgradePlanName}`}
              </Button>
            ) : null}
            <select
              aria-label="Workspace status"
              value={status}
              onChange={(e) => {
                const next = workspaceStatusSchema.safeParse(e.target.value);
                if (next.success) setStatus(next.data);
              }}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="active">Active</option>
              <option value="trial">Trial</option>
              <option value="paused">Paused</option>
            </select>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            Quick Assign Tier:
          </span>
          {plans.map((tier) => (
            <Button
              key={tier.id}
              type="button"
              size="xs"
              variant="outline"
              onClick={() => applyTierPreset(tier.id)}
            >
              {tier.name} (€{tier.pricePerUserEur})
            </Button>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <Label className="text-xs">Plan Name</Label>
            <Input
              value={planName}
              onChange={(e) => setPlanName(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">€ per user / month</Label>
            <Input
              type="number"
              min="0"
              value={pricePerUserEur}
              onChange={(e) => setPricePerUserEur(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">
              Lookups per user / month (blank = ∞)
            </Label>
            <Input
              type="number"
              min="1"
              placeholder="Unlimited"
              value={monthlyQuota}
              onChange={(e) => setMonthlyQuota(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Customer Email</Label>
            <Input
              type="email"
              value={clientEmail}
              onChange={(e) => setClientEmail(e.target.value)}
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label className="text-xs">Payment Link URL (optional)</Label>
            <Input
              type="url"
              placeholder="https://buy.stripe.com/..."
              value={paymentLinkUrl}
              onChange={(e) => setPaymentLinkUrl(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Admin Notes</Label>
            <Input
              placeholder="Subscription notes..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border/60 pt-3">
          <div className="flex items-center gap-2.5">
            <Switch
              checked={allowSharedAgencyKey}
              onCheckedChange={setAllowSharedAgencyKey}
            />
            <span className="text-xs font-medium">
              Allow Shared SaaS Search Data Pool
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            onClick={() => updatePolicyMutation.mutate()}
            disabled={updatePolicyMutation.isPending}
          >
            {updatePolicyMutation.isPending ? "Saving..." : "Save Policy"}
          </Button>
        </div>

        <div className="rounded-lg border border-border/70 bg-muted/20 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Team / Client Invite Link
            </span>
            {freshInviteUrl ? (
              <div className="flex items-center gap-2">
                <CopyButton
                  value={freshInviteUrl}
                  successMessage="Invite URL copied."
                  label="Copy Invite URL"
                />
                <a
                  href={freshInviteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                >
                  Open
                  <ExternalLink className="size-3" />
                </a>
              </div>
            ) : null}
          </div>
          {freshInviteUrl ? (
            <p className="truncate rounded border border-border/60 bg-background px-2.5 py-1.5 font-mono text-xs">
              {freshInviteUrl}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="email"
              placeholder="teammate@company.com"
              value={inviteEmailInput}
              onChange={(e) => setInviteEmailInput(e.target.value)}
              className="h-8 max-w-xs text-xs"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => reissueInviteMutation.mutate()}
              disabled={
                reissueInviteMutation.isPending || !inviteEmailInput.trim()
              }
            >
              <RefreshCw className="mr-1.5 size-3.5" />
              {freshInviteUrl ? "Rotate Invite Link" : "Create Invite Link"}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function SaasAdminDashboard() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ["portal", "agency-overview"] as const,
    queryFn: () => getAgencyPortalOverview(),
    retry: false,
  });

  const [brandName, setBrandName] = useState("");
  const [tagline, setTagline] = useState("");
  const [badgeText, setBadgeText] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [supportEmail, setSupportEmail] = useState("");
  const [portalUrl, setPortalUrl] = useState("");
  const [allowSelfServeSignup, setAllowSelfServeSignup] = useState(true);

  const [planDrafts, setPlanDrafts] = useState<SaasPlanTier[]>([]);

  const [agencyLogin, setAgencyLogin] = useState("");
  const [agencyPassword, setAgencyPassword] = useState("");
  const [agencyCheck, setAgencyCheck] = useState<{
    valid: boolean;
    message: string;
  } | null>(null);

  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPlanName, setNewPlanName] = useState("Team");
  const [newPriceEur, setNewPriceEur] = useState(
    String(TEAM_PLAN_SEAT_PRICE_EUR),
  );
  const [newQuota, setNewQuota] = useState("300");
  const [newPaymentLink, setNewPaymentLink] = useState("");
  const [newAllowShared, setNewAllowShared] = useState(true);
  const [latestCreatedInvite, setLatestCreatedInvite] = useState<string | null>(
    null,
  );

  useEffect(() => {
    if (!data) return;
    setBrandName(data.brand.brandName);
    setTagline(data.brand.tagline);
    setBadgeText(data.brand.badgeText);
    setLogoUrl(data.brand.logoUrl ?? "");
    setSupportEmail(data.brand.supportEmail ?? "");
    setPortalUrl(data.brand.portalUrl ?? "");
    setAllowSelfServeSignup(data.brand.allowSelfServeSignup);
    setPlanDrafts(data.plans);
  }, [data]);

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["portal", "brand"] }),
      queryClient.invalidateQueries({
        queryKey: ["portal", "agency-overview"],
      }),
      queryClient.invalidateQueries({
        queryKey: ["portal", "workspace-summary"],
      }),
      queryClient.invalidateQueries({ queryKey: ["portal", "customer-plans"] }),
    ]);
  };

  const brandMutation = useMutation({
    mutationFn: () =>
      updatePortalBrand({
        data: {
          brandName: brandName.trim() || "SEO Tracker",
          tagline: tagline.trim() || "SEO made simple",
          badgeText: badgeText.trim(),
          logoUrl: logoUrl.trim(),
          supportEmail: supportEmail.trim(),
          portalUrl: portalUrl.trim(),
          allowSelfServeSignup,
        },
      }),
    onSuccess: async () => {
      await invalidateAll();
      toast.success("SaaS branding & signup mode updated.");
    },
    onError: (err) => {
      toast.error(getStandardErrorMessage(err, "Could not update branding."));
    },
  });

  const plansMutation = useMutation({
    mutationFn: () => updateSaasPlans({ data: { plans: planDrafts } }),
    onSuccess: async () => {
      await invalidateAll();
      toast.success("Pricing tiers saved and published to /plans.");
    },
    onError: (err) => {
      toast.error(getStandardErrorMessage(err, "Could not save plan tiers."));
    },
  });

  const agencyKeyMutation = useMutation({
    mutationFn: (action: "save" | "clear") =>
      saveAgencySharedDataforseoKey({
        data:
          action === "clear"
            ? { action: "clear" }
            : {
                action: "save",
                login: agencyLogin,
                apiPassword: agencyPassword,
              },
      }),
    onSuccess: async () => {
      setAgencyLogin("");
      setAgencyPassword("");
      setAgencyCheck(null);
      await invalidateAll();
      toast.success("Updated shared search data key.");
    },
    onError: (err) => {
      toast.error(getStandardErrorMessage(err, "Could not update key."));
    },
  });

  const testAgencyMutation = useMutation({
    mutationFn: () =>
      testWorkspaceDataforseoConnection({ data: { target: "agency_shared" } }),
    onSuccess: (res) => {
      setAgencyCheck({ valid: res.valid, message: res.message });
      if (res.valid) toast.success(res.message);
      else toast.error(res.message);
    },
  });

  const createWorkspaceMutation = useMutation({
    mutationFn: () => {
      const parsedPrice = Number(newPriceEur);
      const trimmedQuota = newQuota.trim();
      const parsedQuota = trimmedQuota ? Number(trimmedQuota) : null;
      return createClientWorkspace({
        data: {
          name: newName.trim(),
          clientEmail: newEmail.trim(),
          planName: newPlanName.trim() || "Team",
          pricePerUserEur:
            Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0,
          monthlyQuota:
            parsedQuota !== null &&
            Number.isInteger(parsedQuota) &&
            parsedQuota > 0
              ? parsedQuota
              : null,
          allowSharedAgencyKey: newAllowShared,
          paymentLinkUrl: newPaymentLink.trim(),
          notes: "",
        },
      });
    },
    onSuccess: async (res) => {
      setLatestCreatedInvite(res.inviteUrl);
      setNewName("");
      setNewEmail("");
      setNewPaymentLink("");
      await invalidateAll();
      toast.success(`Created tenant workspace for ${res.organizationName}.`);
    },
    onError: (err) => {
      toast.error(getStandardErrorMessage(err, "Could not create workspace."));
    },
  });

  if (isLoading) {
    return (
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-6">
        <Skeleton className="h-12 w-64" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
        </div>
        <Skeleton className="h-72 rounded-xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12">
        <Alert variant="destructive">
          <ShieldAlert className="size-4" />
          <AlertTitle>SaaS Admin Access Required</AlertTitle>
          <AlertDescription>
            Only the platform administrator can manage SaaS tenants, pricing
            plans, branding, and shared provider credentials.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const updatePlanField = (idx: number, patch: Partial<SaasPlanTier>) => {
    setPlanDrafts((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
    );
  };

  return (
    <div className="h-full overflow-auto px-4 py-4 pb-24 md:px-6 md:py-6 md:pb-8">
      <div className="mx-auto max-w-6xl space-y-8">
        <PageHeader
          title="SaaS Admin"
          description="Monitor MRR, manage customer subscriptions and upgrade requests, configure pricing tiers, and white-label your SaaS."
          actions={
            <Badge variant="outline">
              {data.brand.allowSelfServeSignup
                ? "Open Self-Serve Sign-Up"
                : "Invite-Only Mode"}
            </Badge>
          }
        />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs">
                Monthly Recurring Revenue
                <Euro className="size-4 text-muted-foreground" />
              </CardDescription>
              <CardTitle className="text-2xl">
                €{data.metrics.totalMrrEur.toLocaleString()}
                <span className="text-xs font-normal text-muted-foreground">
                  /mo
                </span>
              </CardTitle>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs">
                Paying Workspaces
                <CreditCard className="size-4 text-muted-foreground" />
              </CardDescription>
              <CardTitle className="flex items-center gap-2 text-2xl">
                {data.metrics.activePaidCount}
                {data.metrics.pendingUpgradeCount > 0 ? (
                  <Badge className="bg-amber-500 text-xs text-white">
                    {data.metrics.pendingUpgradeCount} pending
                  </Badge>
                ) : null}
              </CardTitle>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs">
                Trial / Paused Tenants
                <Users className="size-4 text-muted-foreground" />
              </CardDescription>
              <CardTitle className="text-2xl">
                {data.metrics.trialCount}{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  trial · {data.metrics.pausedCount} paused
                </span>
              </CardTitle>
            </CardHeader>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center justify-between text-xs">
                Monthly API Requests ({data.currentBillingMonth})
                <Activity className="size-4 text-muted-foreground" />
              </CardDescription>
              <CardTitle className="text-2xl">
                {data.metrics.totalMonthlyCalls.toLocaleString()}
              </CardTitle>
            </CardHeader>
          </Card>
        </div>

        <Tabs defaultValue="customers" className="space-y-6">
          <TabsList className="flex-wrap">
            <TabsTrigger value="customers">
              Customers ({data.workspaces.length})
            </TabsTrigger>
            <TabsTrigger value="plans">Pricing Plans</TabsTrigger>
            <TabsTrigger value="brand">Branding &amp; Sign-Up</TabsTrigger>
            <TabsTrigger value="api">Agency API Pool</TabsTrigger>
            <TabsTrigger value="ops">Platform Ops</TabsTrigger>
          </TabsList>

          <TabsContent value="customers" className="space-y-6">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Plus className="size-4 text-muted-foreground" />
                  Create &amp; Invite Tenant Workspace (Optional)
                </CardTitle>
                <CardDescription>
                  Self-serve signups create workspaces automatically at
                  /sign-up. Use this form whenever you want to manually
                  provision a client and send an invite link.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form
                  className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    createWorkspaceMutation.mutate();
                  }}
                >
                  <div className="space-y-1">
                    <Label className="text-xs">Customer Name</Label>
                    <Input
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="Acme Corp"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Customer Email</Label>
                    <Input
                      type="email"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      placeholder="owner@acme.com"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Plan Name</Label>
                    <Input
                      value={newPlanName}
                      onChange={(e) => setNewPlanName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">€ per user / month</Label>
                    <Input
                      type="number"
                      min="0"
                      value={newPriceEur}
                      onChange={(e) => setNewPriceEur(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Lookups per user / month</Label>
                    <Input
                      type="number"
                      min="1"
                      value={newQuota}
                      onChange={(e) => setNewQuota(e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={newAllowShared}
                        onCheckedChange={setNewAllowShared}
                      />
                      <span className="text-xs">Allow Shared API Pool</span>
                    </div>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={
                        createWorkspaceMutation.isPending ||
                        !newName.trim() ||
                        !newEmail.trim()
                      }
                    >
                      {createWorkspaceMutation.isPending
                        ? "Creating..."
                        : "Create Tenant & Invite Link"}
                    </Button>
                  </div>
                </form>

                {latestCreatedInvite ? (
                  <Alert>
                    <CheckCircle2 className="size-4" />
                    <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                      <span className="truncate font-mono text-xs">
                        {latestCreatedInvite}
                      </span>
                      <CopyButton
                        value={latestCreatedInvite}
                        successMessage="Invite URL copied."
                        label="Copy Link"
                      />
                    </AlertDescription>
                  </Alert>
                ) : null}
              </CardContent>
            </Card>

            <div className="space-y-4">
              {data.workspaces.map((ws) => (
                <TenantWorkspaceCard
                  key={ws.id}
                  workspace={ws}
                  plans={data.plans}
                  billingMonth={data.currentBillingMonth}
                  onUpdated={invalidateAll}
                />
              ))}
            </div>
          </TabsContent>

          <TabsContent value="plans" className="space-y-4">
            <SectionHeader
              title="Self-Serve Pricing Tiers"
              hint="Customers see these plans on the Plans & Billing page (/plans). Create each payment link in Stripe with a 1-month free trial, so the card is taken up front. Leave it blank until you connect Stripe."
            />
            <div className="grid gap-4 md:grid-cols-3">
              {planDrafts.map((plan, idx) => (
                <Card key={plan.id}>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-semibold">
                      Tier {idx + 1} ({plan.id})
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="space-y-1">
                      <Label className="text-xs">Plan Name</Label>
                      <Input
                        value={plan.name}
                        onChange={(e) =>
                          updatePlanField(idx, { name: e.target.value })
                        }
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <Label className="text-xs">€ per user / month</Label>
                        <Input
                          type="number"
                          min="0"
                          value={plan.pricePerUserEur}
                          onChange={(e) =>
                            updatePlanField(idx, {
                              pricePerUserEur: Number(e.target.value) || 0,
                            })
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">
                          Per user / month (blank = ∞)
                        </Label>
                        <Input
                          type="number"
                          min="1"
                          placeholder="Unlimited"
                          value={plan.monthlyQuota ?? ""}
                          onChange={(e) => {
                            const val = e.target.value.trim();
                            updatePlanField(idx, {
                              monthlyQuota: val ? Number(val) || 1 : null,
                            });
                          }}
                        />
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Tagline</Label>
                      <Input
                        value={plan.description ?? ""}
                        onChange={(e) =>
                          updatePlanField(idx, { description: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">
                        Stripe Payment Link (optional)
                      </Label>
                      <Input
                        type="url"
                        placeholder="https://buy.stripe.com/..."
                        value={plan.paymentLinkUrl ?? ""}
                        onChange={(e) =>
                          updatePlanField(idx, {
                            paymentLinkUrl: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Features (one per line)</Label>
                      <Textarea
                        rows={4}
                        value={plan.features.join("\n")}
                        onChange={(e) =>
                          updatePlanField(idx, {
                            features: e.target.value
                              .split("\n")
                              .map((s) => s.trim())
                              .filter(Boolean),
                          })
                        }
                      />
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs">Highlight Popular</span>
                      <Switch
                        checked={Boolean(plan.highlighted)}
                        onCheckedChange={(v) =>
                          updatePlanField(idx, { highlighted: v })
                        }
                      />
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
            <Button
              type="button"
              onClick={() => plansMutation.mutate()}
              disabled={plansMutation.isPending}
            >
              {plansMutation.isPending ? "Publishing..." : "Save Pricing Tiers"}
            </Button>
          </TabsContent>

          <TabsContent value="brand" className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Paintbrush className="size-4 text-muted-foreground" />
                  White-Label Identity &amp; Public Registration
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  className="grid gap-4 sm:grid-cols-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    brandMutation.mutate();
                  }}
                >
                  <div className="space-y-1.5">
                    <Label>SaaS Brand Name</Label>
                    <Input
                      value={brandName}
                      onChange={(e) => setBrandName(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Sidebar Badge</Label>
                    <Input
                      value={badgeText}
                      onChange={(e) => setBadgeText(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Tagline</Label>
                    <Input
                      value={tagline}
                      onChange={(e) => setTagline(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Support Email</Label>
                    <Input
                      type="email"
                      value={supportEmail}
                      onChange={(e) => setSupportEmail(e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-2 space-y-2">
                    <Label>
                      Logo Icon (Optional — leave blank for clean text header)
                    </Label>
                    <div className="flex flex-wrap items-center gap-3">
                      {logoUrl.trim() ? (
                        <img
                          src={logoUrl.trim()}
                          alt={brandName || "SEO Tracker"}
                          className="size-10 shrink-0 rounded-lg border border-border/70 object-cover"
                        />
                      ) : null}
                      <Input
                        type="text"
                        className="flex-1 min-w-[200px]"
                        placeholder="Leave blank for no logo icon, or paste https://... URL"
                        value={logoUrl}
                        onChange={(e) => setLogoUrl(e.target.value)}
                      />
                      <label className="inline-flex h-9 cursor-pointer items-center rounded-md border border-input bg-background px-3 text-xs font-medium hover:bg-accent">
                        Upload Image
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          className="sr-only"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            if (file.size > 160_000) {
                              toast.error(
                                "Logo file must be under 160 KB (PNG, JPG, WebP, or SVG).",
                              );
                              return;
                            }
                            const reader = new FileReader();
                            reader.addEventListener("load", () => {
                              if (typeof reader.result === "string") {
                                setLogoUrl(reader.result);
                              }
                            });
                            reader.readAsDataURL(file);
                          }}
                        />
                      </label>
                      {logoUrl ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setLogoUrl("")}
                        >
                          Reset Default
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <div className="sm:col-span-2 space-y-1.5">
                    <Label>Public Portal URL</Label>
                    <Input
                      type="url"
                      value={portalUrl}
                      onChange={(e) => setPortalUrl(e.target.value)}
                      placeholder={data.baseUrl}
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-center justify-between rounded-lg border border-border/70 p-3.5">
                    <div>
                      <p className="text-sm font-medium">
                        Allow Open Self-Serve Sign-Up (/sign-up)
                      </p>
                      <p className="text-xs text-muted-foreground">
                        When enabled, anyone can create an account. They get the
                        free tools until they start a plan. Turn off for
                        invite-only.
                      </p>
                    </div>
                    <Switch
                      checked={allowSelfServeSignup}
                      onCheckedChange={setAllowSelfServeSignup}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <Button type="submit" disabled={brandMutation.isPending}>
                      {brandMutation.isPending
                        ? "Saving..."
                        : "Save Brand & Registration Settings"}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="api" className="space-y-4">
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <KeyRound className="size-4 text-muted-foreground" />
                    Shared Agency Search Data Pool
                  </CardTitle>
                  <Badge variant="outline">
                    {data.hasAgencyKey
                      ? `${data.agencyKeySource.toUpperCase()} (••••${data.agencyKeyHint ?? "****"})`
                      : "Free Mode Only"}
                  </Badge>
                </div>
                <CardDescription>
                  Powers live lookups for active &amp; trial SaaS workspaces up
                  to their monthly quota.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form
                  className="grid gap-4 sm:grid-cols-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    agencyKeyMutation.mutate("save");
                  }}
                >
                  <div className="space-y-1.5">
                    <Label>Provider API Login</Label>
                    <Input
                      type="email"
                      value={agencyLogin}
                      onChange={(e) => setAgencyLogin(e.target.value)}
                      required
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>API Password</Label>
                    <Input
                      type="password"
                      value={agencyPassword}
                      onChange={(e) => setAgencyPassword(e.target.value)}
                      required
                    />
                  </div>
                  <div className="sm:col-span-2 flex flex-wrap gap-2">
                    <Button
                      type="submit"
                      disabled={
                        agencyKeyMutation.isPending ||
                        !agencyLogin.trim() ||
                        !agencyPassword.trim()
                      }
                    >
                      Save Shared Key
                    </Button>
                    {data.hasAgencyKey ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => testAgencyMutation.mutate()}
                        disabled={testAgencyMutation.isPending}
                      >
                        Test Agency Balance ($)
                      </Button>
                    ) : null}
                    {data.agencyKeySource === "kv" ? (
                      <Button
                        type="button"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => agencyKeyMutation.mutate("clear")}
                      >
                        <Trash2 className="mr-1.5 size-3.5" />
                        Clear KV Key
                      </Button>
                    ) : null}
                  </div>
                </form>

                {agencyCheck ? (
                  <Alert
                    variant={agencyCheck.valid ? "default" : "destructive"}
                  >
                    <AlertDescription>{agencyCheck.message}</AlertDescription>
                  </Alert>
                ) : null}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="ops">
            <AdminOpsPanel />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
