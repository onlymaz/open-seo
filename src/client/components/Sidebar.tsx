import { Link, useLocation, useMatchRoute } from "@tanstack/react-router";
import type { LinkOptions } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { type ComponentType } from "react";
import { cn } from "cn";
import {
  ChartNoAxesColumnIncreasing,
  ChevronLeft,
  CircleHelp,
  CreditCard,
  KeyRound,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { usePortalBrand } from "@/client/features/portal/usePortalBrand";
import { workspaceProviderSummaryQueryOptions } from "@/client/features/portal/WorkspaceProvidersSettings";
import {
  connectNavGroup,
  getProjectNavGroups,
  NAV_TONE_CLASSES,
  type NavTone,
} from "@/client/navigation/items";
import {
  AdvancedToolsToggle,
  useAdvancedTools,
} from "@/client/navigation/advanced-tools";
import { ProjectSwitcher } from "@/client/features/projects/ProjectSwitcher";
import {
  SamChatListSkeleton,
  SamSidebarPanel,
} from "@/client/features/sam/SamSidebarPanel";
import { SidebarAccountMenu } from "@/client/components/SidebarAccountMenu";
import { useSession } from "@/lib/auth-client";
import {
  isEveryAppClientAuthMode,
  isHostedClientAuthMode,
} from "@/lib/auth-mode";
import { everyAppAccountQueryOptions } from "@/client/features/every-app/everyAppAccountQueries";
import { BILLING_ROUTE } from "@/shared/billing";
import {
  Sidebar as UiSidebar,
  SidebarContent,
  SidebarFooter as UiSidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  useSidebar,
} from "@/client/components/ui/sidebar";

const navButtonClass =
  "relative h-8 font-normal text-[13px] text-sidebar-foreground/75 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground transition-colors duration-150 data-active:bg-sidebar-accent data-active:text-sidebar-accent-foreground data-active:font-medium dark:data-active:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]";

function SidebarNavLink({
  icon: Icon,
  tone,
  label,
  linkProps,
  placeholder = false,
}: {
  icon: ComponentType<{ className?: string }>;
  /** Colour chip behind the icon; footer rows leave it out and stay quiet. */
  tone?: NavTone;
  label: string;
  linkProps: LinkOptions & { badge?: string };
  /** Show the row without its link, while its project is still unknown. */
  placeholder?: boolean;
}) {
  const { setOpenMobile } = useSidebar();
  const matchRoute = useMatchRoute();
  const isPromptHistory =
    linkProps.to === "/p/$projectId/ai-visibility" &&
    Boolean(
      matchRoute({
        to: "/p/$projectId/ai-visibility/prompts/$promptId",
        fuzzy: true,
      }),
    );
  const badge =
    "badge" in linkProps && typeof linkProps.badge === "string"
      ? linkProps.badge
      : null;

  const row = (isActive: boolean) => (
    <SidebarMenuButton
      render={<span />}
      isActive={isActive}
      aria-disabled={placeholder || undefined}
      className={navButtonClass}
    >
      {tone ? (
        <span
          className={cn(
            "-ml-0.5 flex size-6 shrink-0 items-center justify-center rounded-md",
            NAV_TONE_CLASSES[tone],
          )}
        >
          <Icon className="size-3.5" />
        </span>
      ) : (
        <Icon className="size-4 shrink-0 text-muted-foreground" />
      )}
      <span className="flex-1 truncate">{label}</span>
      {badge ? (
        <span className="ml-auto rounded border border-sidebar-border bg-sidebar-accent/80 px-1.5 py-0.5 font-mono text-[11px] font-normal text-muted-foreground">
          {badge}
        </span>
      ) : null}
    </SidebarMenuButton>
  );
  return (
    <SidebarMenuItem>
      {placeholder ? (
        row(false)
      ) : (
        <Link
          {...linkProps}
          activeOptions={{
            exact: false,
            includeSearch: false,
            ...linkProps.activeOptions,
          }}
          onClick={() => setOpenMobile(false)}
          inactiveProps={
            isPromptHistory ? { "aria-current": "page" } : undefined
          }
        >
          {({ isActive }) => row(isActive || isPromptHistory)}
        </Link>
      )}
    </SidebarMenuItem>
  );
}

export function Sidebar({
  projectId,
  projectPending,
  ready,
}: {
  projectId: string | null;
  /** No project is known yet, but the projects list may still name one. */
  projectPending: boolean;
  /** The session is confirmed, so the sidebar's own data can load. */
  ready: boolean;
}) {
  // Until a project is known, show the project nav as rows without links, so
  // the sidebar has its full shape from the first paint instead of growing
  // once projects load. The placeholder rows never render these links.
  const navPlaceholder = projectId === null && projectPending;
  const navGroups =
    projectId !== null || navPlaceholder
      ? getProjectNavGroups(projectId ?? "")
      : [connectNavGroup];
  const { pathname } = useLocation();
  const { setOpenMobile } = useSidebar();
  // SAM is hidden from navigation: the chat route is only reachable by URL,
  // and while it is open its chat list takes the nav's place.
  const onSamRoute = pathname.includes("/sam");
  const simpleGroups = navGroups.filter(
    (group) => !("advanced" in group && group.advanced),
  );
  const onAdvancedPage =
    simpleGroups.length < navGroups.length &&
    /^\/p\/[^/]+(\/|$)/.test(pathname) &&
    !/^\/p\/[^/]+\/(checkup|agency|competitors|reports)(\/|$)/.test(pathname);
  const advanced = useAdvancedTools(onAdvancedPage);
  const brand = usePortalBrand();
  const portalSummaryQuery = useQuery({
    ...workspaceProviderSummaryQueryOptions(),
    enabled: ready,
  });
  const portalSummary = portalSummaryQuery.data;
  const visibleGroups = advanced.show ? navGroups : simpleGroups;

  return (
    <UiSidebar variant="inset" collapsible="offcanvas" className="md:!p-0">
      <SidebarHeader
        className={cn("gap-0 px-3 pb-2", everyApp ? "pt-2" : "pt-3")}
      >
        {everyApp ? <EveryAppLink /> : null}
        <Link
          to="/"
          aria-label={`${brand.brandName} home`}
          onClick={() => setOpenMobile(false)}
          className="flex items-center gap-3 px-1 pb-3 pt-1"
        >
          {brand.logoUrl ? (
            <img
              src={brand.logoUrl}
              alt={brand.brandName}
              className="size-8 shrink-0 rounded-xl object-cover"
            />
          ) : (
            // Default mark until the workspace uploads its own logo.
            <span
              aria-hidden
              className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm shadow-primary/30"
            >
              <ChartNoAxesColumnIncreasing
                className="size-4"
                strokeWidth={2.5}
              />
            </span>
          )}
          <div className="flex flex-col gap-0.5">
            <span className="flex items-center gap-2 text-base font-semibold leading-none tracking-tight text-sidebar-foreground">
              {brand.brandName}
              {brand.badgeText ? (
                <span className="rounded border border-sidebar-border bg-sidebar-accent px-1.5 py-0.5 font-mono text-[11px] font-normal text-muted-foreground">
                  {brand.badgeText}
                </span>
              ) : null}
            </span>
            <span className="text-xs font-normal text-muted-foreground">
              {brand.tagline}
            </span>
          </div>
        </Link>
        <ProjectSwitcher
          activeProjectId={projectId}
          ready={ready}
          onCloseDrawer={() => setOpenMobile(false)}
        />
      </SidebarHeader>

      <SidebarContent>
        {onSamRoute && projectId ? (
          ready ? (
            <SamSidebarPanel
              projectId={projectId}
              onNavigate={() => setOpenMobile(false)}
            />
          ) : (
            <div className="px-2 py-1">
              <SamChatListSkeleton />
            </div>
          )
        ) : (
          <nav
            aria-label="Main navigation"
            aria-busy={navPlaceholder || undefined}
          >
            {visibleGroups.map((group) => (
              <SidebarGroup key={group.label} className="px-2 pt-3 pb-1">
                <SidebarGroupLabel className="h-6 px-2 text-xs font-medium text-muted-foreground">
                  {group.label}
                </SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {group.items.map((item) => {
                      const { icon, tone, label, ...linkProps } = item;
                      return (
                        <SidebarNavLink
                          key={linkProps.to}
                          icon={icon}
                          tone={tone}
                          label={label}
                          linkProps={linkProps}
                          placeholder={navPlaceholder}
                        />
                      );
                    })}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            ))}
            {simpleGroups.length < navGroups.length ? (
              <AdvancedToolsToggle
                show={advanced.show}
                forced={advanced.forced}
                onToggle={advanced.toggle}
              />
            ) : null}
            <SidebarGroup className="px-2 pt-3 pb-1">
              <SidebarGroupLabel className="h-6 px-2 text-xs font-medium text-muted-foreground">
                Account &amp; Workspace
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {/* Hosted: Autumn billing is the only plan; the portal's
                      plans and per-workspace keys are self-hosted features. */}
                  {isHostedClientAuthMode() ? (
                    <SidebarNavLink
                      icon={CreditCard}
                      tone="green"
                      label="Plans & Billing"
                      linkProps={{ to: BILLING_ROUTE }}
                    />
                  ) : (
                    <>
                      <SidebarNavLink
                        icon={CreditCard}
                        tone="green"
                        label="Plans & Billing"
                        linkProps={{
                          to: "/plans",
                          ...(portalSummary?.planName
                            ? { badge: portalSummary.planName }
                            : {}),
                        }}
                      />
                      <SidebarNavLink
                        icon={KeyRound}
                        tone="amber"
                        label="Data & Keys"
                        linkProps={{ to: "/settings/providers" }}
                      />
                    </>
                  )}
                  {portalSummary?.isSuperAdmin ? (
                    <SidebarNavLink
                      icon={ShieldCheck}
                      tone="rose"
                      label="Admin"
                      linkProps={{ to: "/admin" }}
                    />
                  ) : null}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </nav>
        )}
      </SidebarContent>
      <AccountFooter ready={ready} />
    </UiSidebar>
  );
}

// Behind an Every App gateway, which owns sign-in, organizations, teams and
// billing: the sidebar's first row links back to the gateway, and the footer
// holds help and OpenSEO settings.
const everyApp = isEveryAppClientAuthMode();

/**
 * The way back up, first in the sidebar as in every Every App app. The row
 * keeps its height while the gateway's URL loads so the header doesn't jump.
 */
function EveryAppLink() {
  const accountQuery = useQuery(everyAppAccountQueryOptions());
  const gatewayUrl = accountQuery.data?.gatewayUrl;
  if (!accountQuery.isPending && !gatewayUrl) return null;
  return (
    <a
      href={gatewayUrl ?? undefined}
      aria-label="Back to Every App"
      className={cn(
        "mb-1 inline-flex h-7 w-fit items-center gap-0.5 rounded-md pl-0.5 pr-2 text-sm text-sidebar-foreground/60 transition-colors hover:text-sidebar-foreground",
        accountQuery.isPending && "invisible",
      )}
    >
      <ChevronLeft className="size-4" aria-hidden />
      <span>Every App</span>
    </a>
  );
}

function AccountFooter({ ready }: { ready: boolean }) {
  const { data: session } = useSession();
  const everyAppAccountQuery = useQuery({
    ...everyAppAccountQueryOptions(),
    enabled: everyApp,
  });
  const email = everyApp
    ? everyAppAccountQuery.data?.email
    : session?.user?.email;

  return (
    <UiSidebarFooter className="gap-0 border-t border-sidebar-border pb-safe">
      <SidebarMenu>
        <SidebarNavLink
          icon={CircleHelp}
          label="Help & Community"
          linkProps={{ to: "/support" }}
        />
        {everyApp ? (
          <SidebarNavLink
            icon={Settings}
            label="Settings"
            linkProps={{ to: "/settings" }}
          />
        ) : email ? (
          <SidebarAccountMenu email={email} buttonClassName={navButtonClass} />
        ) : ready ? (
          <SidebarNavLink
            icon={Settings}
            label="Settings"
            linkProps={{ to: "/settings" }}
          />
        ) : (
          // The account row's slot while the session loads.
          <SidebarMenuItem>
            <SidebarMenuSkeleton showIcon />
          </SidebarMenuItem>
        )}
      </SidebarMenu>
    </UiSidebarFooter>
  );
}
