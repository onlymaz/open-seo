import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeftRight,
  Check,
  CircleHelp,
  CreditCard,
  KeyRound,
  LogOut,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { organizationContextQueryOptions } from "@/client/features/team/organizationQueries";
import { workspaceProviderSummaryQueryOptions } from "@/client/features/portal/WorkspaceProvidersSettings";
import { switchOrganization } from "@/serverFunctions/organization";
import { clearLastProjectId } from "@/client/lib/active-project";
import { ThemePreferenceRadio } from "@/client/components/ThemePreferenceMenuItems";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { signOutAndRedirect } from "@/lib/auth-client";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { BILLING_ROUTE } from "@/shared/billing";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";

function initials(nameOrEmail: string) {
  const words = nameOrEmail
    .split("@")[0]
    .split(/[\s._-]+/)
    .filter(Boolean);
  const letters =
    words.length > 1
      ? words[0][0] + words[1][0]
      : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

/** The signed-in account's menu in the top bar: workspace switcher, settings,
 *  billing, keys, admin, help, theme and sign-out. */
export function AccountMenu({
  email,
  name,
}: {
  email: string;
  name?: string | null;
}) {
  const [isSwitching, setIsSwitching] = useState(false);
  const orgContextQuery = useQuery(organizationContextQueryOptions());
  const organizations = orgContextQuery.data?.organizations ?? [];
  const activeOrganizationId = orgContextQuery.data?.organizationId;
  const hosted = isHostedClientAuthMode();
  const summaryQuery = useQuery(workspaceProviderSummaryQueryOptions());
  const isSuperAdmin = summaryQuery.data?.isSuperAdmin === true;

  async function handleSwitchOrganization(organizationId: string) {
    if (isSwitching || organizationId === activeOrganizationId) return;
    setIsSwitching(true);
    try {
      await switchOrganization({ data: { organizationId } });
      // The remembered project belongs to the old workspace; without this,
      // "/" would open it before the access check bounces back.
      clearLastProjectId();
      window.location.assign("/");
    } catch (error) {
      toast.error(getStandardErrorMessage(error));
      setIsSwitching(false);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Open account menu"
        className="flex size-9 items-center justify-center rounded-full bg-gradient-to-br from-primary to-sky-500 text-xs font-semibold text-primary-foreground shadow-sm ring-2 ring-background outline-none transition-transform hover:scale-105 focus-visible:ring-primary/40"
      >
        <span data-ph-mask>{initials(name || email)}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <div className="px-2 py-2">
          {name ? (
            <p className="truncate text-sm font-semibold" data-ph-mask>
              {name}
            </p>
          ) : null}
          <p className="truncate text-xs text-muted-foreground" data-ph-mask>
            {email}
          </p>
        </div>
        <DropdownMenuSeparator />
        {organizations.length > 1 ? (
          <>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="flex items-center gap-1.5">
                <ArrowLeftRight className="size-3" />
                Workspace
              </DropdownMenuLabel>
              {organizations.map((organization) => (
                <DropdownMenuItem
                  key={organization.organizationId}
                  disabled={isSwitching}
                  onClick={() =>
                    void handleSwitchOrganization(organization.organizationId)
                  }
                >
                  <span className="truncate">
                    {organization.organizationName}
                  </span>
                  {organization.organizationId === activeOrganizationId ? (
                    <Check className="ml-auto size-4" />
                  ) : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuItem render={<Link to="/settings" />}>
          <Settings className="size-4" />
          Settings
        </DropdownMenuItem>
        {/* Hosted: Autumn billing is the only plan; the portal's plans and
            per-workspace keys are self-hosted features. */}
        <DropdownMenuItem
          render={<Link to={hosted ? BILLING_ROUTE : "/plans"} />}
        >
          <CreditCard className="size-4" />
          Plans &amp; billing
        </DropdownMenuItem>
        {hosted ? null : (
          <DropdownMenuItem render={<Link to="/settings/providers" />}>
            <KeyRound className="size-4" />
            Data &amp; keys
          </DropdownMenuItem>
        )}
        {isSuperAdmin ? (
          <DropdownMenuItem render={<Link to="/admin" />}>
            <ShieldCheck className="size-4" />
            Admin
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem render={<Link to="/support" />}>
          <CircleHelp className="size-4" />
          Help &amp; community
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Theme</DropdownMenuLabel>
          <div className="px-1 pb-1">
            <ThemePreferenceRadio />
          </div>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => signOutAndRedirect()}
        >
          <LogOut className="size-4" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
