/* eslint-disable max-lines, max-lines-per-function -- the portal settings page and its forms */
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Paintbrush,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { CopyButton } from "@/client/components/CopyButton";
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
import { Switch } from "@/client/components/ui/switch";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  createClientWorkspace,
  getAgencyPortalOverview,
  reissueClientInvite,
  saveAgencySharedDataforseoKey,
  testWorkspaceDataforseoConnection,
  updateClientWorkspacePolicy,
  updatePortalBrand,
} from "@/serverFunctions/portal";
import { TEAM_PLAN_SEAT_PRICE_EUR } from "@/shared/billing";
import type { WorkspaceStatus } from "@/shared/portal";

import { workspaceLookupLimit, workspaceStatusSchema } from "@/shared/portal";
type PortalOverview = Awaited<ReturnType<typeof getAgencyPortalOverview>>;
type WorkspaceRow = PortalOverview["workspaces"][number];

function WorkspacePolicyRow({
  workspace,
  billingMonth,
  onUpdated,
}: {
  workspace: WorkspaceRow;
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
      toast.success(`Created invite link for ${res.clientEmail}.`);
    },
    onError: (err) => {
      toast.error(
        getStandardErrorMessage(err, "Could not create invite link."),
      );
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
                <Badge variant="secondary">Current Session</Badge>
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
          <div className="flex items-center gap-2">
            <label
              htmlFor={`status-${workspace.id}`}
              className="text-xs font-medium text-muted-foreground"
            >
              Status
            </label>
            <select
              id={`status-${workspace.id}`}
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
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1">
            <Label htmlFor={`plan-${workspace.id}`} className="text-xs">
              Plan Name
            </Label>
            <Input
              id={`plan-${workspace.id}`}
              value={planName}
              onChange={(e) => setPlanName(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`price-${workspace.id}`} className="text-xs">
              € per user / month
            </Label>
            <Input
              id={`price-${workspace.id}`}
              type="number"
              min="0"
              value={pricePerUserEur}
              onChange={(e) => setPricePerUserEur(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`quota-${workspace.id}`} className="text-xs">
              Lookups per user / month (blank = ∞)
            </Label>
            <Input
              id={`quota-${workspace.id}`}
              type="number"
              min="1"
              placeholder="Unlimited"
              value={monthlyQuota}
              onChange={(e) => setMonthlyQuota(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`email-${workspace.id}`} className="text-xs">
              Primary Client Email
            </Label>
            <Input
              id={`email-${workspace.id}`}
              type="email"
              placeholder="client@company.com"
              value={clientEmail}
              onChange={(e) => setClientEmail(e.target.value)}
            />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor={`pay-${workspace.id}`} className="text-xs">
              Payment / Stripe Link URL
            </Label>
            <Input
              id={`pay-${workspace.id}`}
              type="url"
              placeholder="https://buy.stripe.com/..."
              value={paymentLinkUrl}
              onChange={(e) => setPaymentLinkUrl(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`notes-${workspace.id}`} className="text-xs">
              Internal Agency Notes
            </Label>
            <Input
              id={`notes-${workspace.id}`}
              placeholder="Retainer details, renewal date..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-border/60 pt-3">
          <div className="flex items-center gap-2.5">
            <Switch
              id={`shared-${workspace.id}`}
              checked={allowSharedAgencyKey}
              onCheckedChange={setAllowSharedAgencyKey}
            />
            <Label
              htmlFor={`shared-${workspace.id}`}
              className="text-xs font-medium"
            >
              Allow Shared Agency Search Data Pool
            </Label>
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
              Client Invite Link
            </span>
            {freshInviteUrl ? (
              <div className="flex items-center gap-2">
                <CopyButton
                  value={freshInviteUrl}
                  successMessage="Invite URL copied to clipboard."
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
            <p className="truncate rounded bg-background px-2.5 py-1.5 font-mono text-xs text-foreground border border-border/60">
              {freshInviteUrl}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="email"
              placeholder="client@company.com"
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
              {freshInviteUrl
                ? "Generate New Invite Link"
                : "Create Invite Link"}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function AgencyPortalSettings() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ["portal", "agency-overview"] as const,
    queryFn: () => getAgencyPortalOverview(),
    retry: false,
  });

  const [brandName, setBrandName] = useState("");
  const [tagline, setTagline] = useState("");
  const [badgeText, setBadgeText] = useState("");
  const [supportEmail, setSupportEmail] = useState("");
  const [portalUrl, setPortalUrl] = useState("");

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
  const [newNotes, setNewNotes] = useState("");
  const [newAllowShared, setNewAllowShared] = useState(true);
  const [latestCreatedInvite, setLatestCreatedInvite] = useState<{
    name: string;
    email: string;
    inviteUrl: string;
  } | null>(null);

  useEffect(() => {
    if (!data?.brand) return;
    setBrandName(data.brand.brandName);
    setTagline(data.brand.tagline);
    setBadgeText(data.brand.badgeText);
    setSupportEmail(data.brand.supportEmail ?? "");
    setPortalUrl(data.brand.portalUrl ?? "");
  }, [data?.brand]);

  const invalidatePortal = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["portal", "brand"] }),
      queryClient.invalidateQueries({
        queryKey: ["portal", "agency-overview"],
      }),
      queryClient.invalidateQueries({
        queryKey: ["portal", "workspace-summary"],
      }),
    ]);
  };

  const brandMutation = useMutation({
    mutationFn: () =>
      updatePortalBrand({
        data: {
          brandName: brandName.trim() || "SEO Tracker",
          tagline: tagline.trim() || "SEO made simple",
          badgeText: badgeText.trim(),
          supportEmail: supportEmail.trim(),
          portalUrl: portalUrl.trim(),
        },
      }),
    onSuccess: async () => {
      await invalidatePortal();
      toast.success("White-label branding updated.");
    },
    onError: (err) => {
      toast.error(getStandardErrorMessage(err, "Could not update branding."));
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
    onSuccess: async (_res, action) => {
      setAgencyLogin("");
      setAgencyPassword("");
      setAgencyCheck(null);
      await invalidatePortal();
      toast.success(
        action === "clear"
          ? "Cleared shared agency search data key override."
          : "Shared agency search data key encrypted and saved.",
      );
    },
    onError: (err) => {
      toast.error(getStandardErrorMessage(err, "Could not update agency key."));
    },
  });

  const testAgencyMutation = useMutation({
    mutationFn: () =>
      testWorkspaceDataforseoConnection({
        data: { target: "agency_shared" },
      }),
    onSuccess: (res) => {
      setAgencyCheck({ valid: res.valid, message: res.message });
      if (res.valid) toast.success(res.message);
      else toast.error(res.message);
    },
    onError: (err) => {
      toast.error(
        getStandardErrorMessage(err, "Could not test agency connection."),
      );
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
          planName: newPlanName.trim() || "Agency Client",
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
          notes: newNotes.trim(),
        },
      });
    },
    onSuccess: async (res) => {
      setLatestCreatedInvite({
        name: res.organizationName,
        email: res.clientEmail,
        inviteUrl: res.inviteUrl,
      });
      setNewName("");
      setNewEmail("");
      setNewNotes("");
      setNewPaymentLink("");
      await invalidatePortal();
      toast.success(`Created isolated workspace for ${res.organizationName}.`);
    },
    onError: (err) => {
      toast.error(
        getStandardErrorMessage(err, "Could not create client workspace."),
      );
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-44 w-full rounded-xl" />
        <Skeleton className="h-56 w-full rounded-xl" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <Alert variant="destructive">
        <ShieldAlert className="size-4" />
        <AlertTitle>Platform Administrator Access Required</AlertTitle>
        <AlertDescription>
          Only the platform owner can access Agency Portal branding, shared API
          keys, and client workspaces.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-10">
      {data.authMode === "local_noauth" ? (
        <Alert>
          <ShieldAlert className="size-4" />
          <AlertTitle>Local Single-User Preview Mode</AlertTitle>
          <AlertDescription>
            Running under <code>AUTH_MODE=local_noauth</code>. You can configure
            white-label branding and create isolated client workspaces + invite
            links now; when hosting publicly for clients, set{" "}
            <code>AUTH_MODE=password</code> (with{" "}
            <code>BETTER_AUTH_SECRET</code>, <code>BETTER_AUTH_URL</code>, and
            optional <code>PLATFORM_ADMIN_EMAILS</code>) so uninvited signups
            stay closed and each client only sees their own workspace.
          </AlertDescription>
        </Alert>
      ) : null}

      <section className="space-y-3">
        <SectionHeader
          title="White-Label Brand"
          hint="Customize the portal name, sidebar tagline, badge, and public base URL used in invite links."
        />
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Paintbrush className="size-4 text-muted-foreground" />
              Brand Identity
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
                <Label htmlFor="portal-brand-name">Portal Brand Name</Label>
                <Input
                  id="portal-brand-name"
                  value={brandName}
                  onChange={(e) => setBrandName(e.target.value)}
                  placeholder="Acme SEO"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="portal-badge">Sidebar Badge (optional)</Label>
                <Input
                  id="portal-badge"
                  value={badgeText}
                  onChange={(e) => setBadgeText(e.target.value)}
                  placeholder="CLIENT PORTAL"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="portal-tagline">Tagline</Label>
                <Input
                  id="portal-tagline"
                  value={tagline}
                  onChange={(e) => setTagline(e.target.value)}
                  placeholder="SEO made simple"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="portal-support-email">
                  Support Email (optional)
                </Label>
                <Input
                  id="portal-support-email"
                  type="email"
                  value={supportEmail}
                  onChange={(e) => setSupportEmail(e.target.value)}
                  placeholder="support@yourdomain.com"
                />
              </div>
              <div className="sm:col-span-2 space-y-1.5">
                <Label htmlFor="portal-url">
                  Public Portal URL (optional — used for invite links)
                </Label>
                <Input
                  id="portal-url"
                  type="url"
                  value={portalUrl}
                  onChange={(e) => setPortalUrl(e.target.value)}
                  placeholder={data.baseUrl || "https://portal.yourdomain.com"}
                />
              </div>
              <div className="sm:col-span-2">
                <Button type="submit" disabled={brandMutation.isPending}>
                  {brandMutation.isPending
                    ? "Saving Brand..."
                    : "Save White-Label Branding"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-3">
        <SectionHeader
          title="Shared Agency Search Data Key"
          hint="Shared credential used by active paying workspaces without a BYO key (within their monthly quota)."
        />
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <KeyRound className="size-4 text-muted-foreground" />
                Agency Search Data Pool
              </CardTitle>
              {data.hasAgencyKey ? (
                <Badge
                  variant="outline"
                  className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                >
                  {data.agencyKeySource === "kv" ? "Portal KV" : "Env Var"}{" "}
                  (••••
                  {data.agencyKeyHint ?? "****"})
                </Badge>
              ) : (
                <Badge variant="outline">
                  {data.hasTregFallback
                    ? "Using TREG_API_TOKEN"
                    : "Unconfigured (Free Mode Only)"}
                </Badge>
              )}
            </div>
            <CardDescription>
              Never sent to client browsers. Client workspaces with Status =
              Paused are blocked from using this shared pool automatically.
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
                <Label htmlFor="agency-dfseo-login">Provider API Login</Label>
                <Input
                  id="agency-dfseo-login"
                  type="email"
                  autoComplete="off"
                  value={agencyLogin}
                  onChange={(e) => setAgencyLogin(e.target.value)}
                  placeholder="agency@yourdomain.com"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="agency-dfseo-pass">API Password</Label>
                <Input
                  id="agency-dfseo-pass"
                  type="password"
                  autoComplete="new-password"
                  value={agencyPassword}
                  onChange={(e) => setAgencyPassword(e.target.value)}
                  placeholder="Enter provider API password"
                  required
                />
              </div>
              <div className="sm:col-span-2 flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  disabled={
                    agencyKeyMutation.isPending ||
                    !agencyLogin.trim() ||
                    !agencyPassword.trim()
                  }
                >
                  {agencyKeyMutation.isPending
                    ? "Saving Key..."
                    : "Save Agency Key"}
                </Button>
                {data.hasAgencyKey ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => testAgencyMutation.mutate()}
                    disabled={testAgencyMutation.isPending}
                  >
                    {testAgencyMutation.isPending
                      ? "Checking Balance..."
                      : "Test Agency Balance ($)"}
                  </Button>
                ) : null}
                {data.agencyKeySource === "kv" ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    onClick={() => agencyKeyMutation.mutate("clear")}
                    disabled={agencyKeyMutation.isPending}
                  >
                    <Trash2 className="mr-1.5 size-3.5" />
                    Clear Saved KV Key
                  </Button>
                ) : null}
              </div>
            </form>

            {agencyCheck ? (
              <Alert variant={agencyCheck.valid ? "default" : "destructive"}>
                {agencyCheck.valid ? (
                  <CheckCircle2 className="size-4" />
                ) : (
                  <ShieldAlert className="size-4" />
                )}
                <AlertDescription>{agencyCheck.message}</AlertDescription>
              </Alert>
            ) : null}
          </CardContent>
        </Card>
      </section>

      <section className="space-y-3">
        <SectionHeader
          title="Invite New Client Workspace"
          hint="Provisions a strictly isolated organization for a client and generates a single-use invite link."
        />
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Plus className="size-4 text-muted-foreground" />
              Create Client Workspace
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
              onSubmit={(e) => {
                e.preventDefault();
                createWorkspaceMutation.mutate();
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="new-client-name">Client / Business Name</Label>
                <Input
                  id="new-client-name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Acme Dental Group"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-client-email">Client Email</Label>
                <Input
                  id="new-client-email"
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="founder@acmedental.com"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-client-plan">Plan Name</Label>
                <Input
                  id="new-client-plan"
                  value={newPlanName}
                  onChange={(e) => setNewPlanName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-client-price">€ per user / month</Label>
                <Input
                  id="new-client-price"
                  type="number"
                  min="0"
                  value={newPriceEur}
                  onChange={(e) => setNewPriceEur(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-client-quota">
                  Lookups per user / month (blank = ∞)
                </Label>
                <Input
                  id="new-client-quota"
                  type="number"
                  min="1"
                  value={newQuota}
                  onChange={(e) => setNewQuota(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-client-pay">
                  Payment Link URL (optional)
                </Label>
                <Input
                  id="new-client-pay"
                  type="url"
                  value={newPaymentLink}
                  onChange={(e) => setNewPaymentLink(e.target.value)}
                  placeholder="https://buy.stripe.com/..."
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3 space-y-1.5">
                <Label htmlFor="new-client-notes">Notes (optional)</Label>
                <Input
                  id="new-client-notes"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Monthly retainer scope or invoice schedule"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2.5">
                  <Switch
                    id="new-client-shared"
                    checked={newAllowShared}
                    onCheckedChange={setNewAllowShared}
                  />
                  <Label htmlFor="new-client-shared" className="text-sm">
                    Allow Shared Agency Search Data Pool
                  </Label>
                </div>
                <Button
                  type="submit"
                  disabled={
                    createWorkspaceMutation.isPending ||
                    !newName.trim() ||
                    !newEmail.trim()
                  }
                >
                  {createWorkspaceMutation.isPending
                    ? "Provisioning..."
                    : "Create Workspace & Invite"}
                </Button>
              </div>
            </form>

            {latestCreatedInvite ? (
              <Alert>
                <CheckCircle2 className="size-4" />
                <AlertTitle>
                  Invite Ready for {latestCreatedInvite.name} (
                  {latestCreatedInvite.email})
                </AlertTitle>
                <AlertDescription className="mt-2 space-y-2">
                  <p className="truncate rounded bg-muted px-2.5 py-1.5 font-mono text-xs text-foreground">
                    {latestCreatedInvite.inviteUrl}
                  </p>
                  <CopyButton
                    value={latestCreatedInvite.inviteUrl}
                    successMessage="Invite URL copied to clipboard."
                    label="Copy Client Invite Link"
                  />
                </AlertDescription>
              </Alert>
            ) : null}
          </CardContent>
        </Card>
      </section>

      <section className="space-y-3">
        <SectionHeader
          title={`Client Workspaces (${data.workspaces.length})`}
          hint="Control subscription status (Active / Trial / Paused), monthly request quotas, payment links, and invite URLs."
        />
        <div className="space-y-4">
          {data.workspaces.map((workspace) => (
            <WorkspacePolicyRow
              key={workspace.id}
              workspace={workspace}
              billingMonth={data.currentBillingMonth}
              onUpdated={invalidatePortal}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
