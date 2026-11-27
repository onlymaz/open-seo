import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeftRight,
  Check,
  CreditCard,
  LogOut,
  Settings,
  User,
} from "lucide-react";
import { organizationContextQueryOptions } from "@/client/features/team/organizationQueries";
import { switchOrganization } from "@/serverFunctions/organization";
import { clearLastProjectId } from "@/client/lib/active-project";
import { ThemePreferenceRadio } from "@/client/components/ThemePreferenceMenuItems";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { signOutAndRedirect } from "@/lib/auth-client";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { BILLING_ROUTE } from "@/shared/billing";
import {
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/client/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/client/components/ui/dropdown-menu";

/** The signed-in account's menu in the sidebar footer: workspace switcher,
 *  settings, billing (hosted), theme and sign-out. */
export function SidebarAccountMenu({
  email,
  buttonClassName,
}: {
  email: string;
  buttonClassName: string;
}) {
  const { setOpenMobile } = useSidebar();
  const [isSwitching, setIsSwitching] = useState(false);
  const orgContextQuery = useQuery(organizationContextQueryOptions());
  const organizations = orgContextQuery.data?.organizations ?? [];
  const activeOrganizationId = orgContextQuery.data?.organizationId;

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
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <SidebarMenuButton
              className={buttonClassName}
              aria-label="Open account menu"
            />
          }
        >
          <User className="size-4" />
          <span className="truncate" data-ph-mask>
            {email}
          </span>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" className="w-56">
          {organizations.length > 1 ? (
            <>
              <DropdownMenuGroup>
                <DropdownMenuLabel className="flex items-center gap-1.5">
                  <ArrowLeftRight className="size-3" />
                  Organization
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
          <DropdownMenuItem
            render={
              <Link to="/settings" onClick={() => setOpenMobile(false)} />
            }
          >
            <Settings className="size-4" />
            Settings
          </DropdownMenuItem>
          {isHostedClientAuthMode() ? (
            <DropdownMenuItem
              render={
                <Link to={BILLING_ROUTE} onClick={() => setOpenMobile(false)} />
              }
            >
              <CreditCard className="size-4" />
              Billing
            </DropdownMenuItem>
          ) : null}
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
    </SidebarMenuItem>
  );
}
