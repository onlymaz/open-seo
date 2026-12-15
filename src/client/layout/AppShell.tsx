import * as React from "react";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { Link, useLocation, useMatchRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Bot, ChevronRight, ExternalLink, Globe } from "lucide-react";
import { AccountMenu } from "@/client/layout/AccountMenu";
import { PlanBadge } from "@/client/layout/PlanBadge";
import { MobileNavBar } from "@/client/layout/mobile/MobileNavBar";
import { MobileTabBar } from "@/client/layout/mobile/MobileTabBar";
import { useSession } from "@/lib/auth-client";
import { isEveryAppClientAuthMode } from "@/lib/auth-mode";
import {
  LegacyDockerBanner,
  SeoApiStatusBanners,
} from "@/client/layout/AppShellParts";
import { PaidDataPage } from "@/client/layout/PaidDataPage";
import { GscReEngagementModal } from "@/client/features/gsc/GscReEngagementModal";
import { Sidebar } from "@/client/components/Sidebar";
import { usePortalBrand } from "@/client/features/portal/usePortalBrand";
import { BILLING_ROUTE } from "@/shared/billing";
import { getSeoApiKeyStatus } from "@/serverFunctions/config";
import { getLastProjectId } from "@/client/lib/active-project";
import {
  dataforseoHelpLinkOptions,
  getProjectNavGroups,
} from "@/client/navigation/items";
import {
  dataOnlyPageTitle,
  pageNeedsDataforseo,
} from "@/client/layout/dataforseo-pages";
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/client/components/ui/sidebar";

export function AuthenticatedAppLayout({
  children,
  projectId,
  ready,
  banner,
}: {
  children: React.ReactNode;
  projectId?: string;
  /** The session is confirmed. Until then the shell renders but loads nothing. */
  ready: boolean;
  banner?: React.ReactNode;
}) {
  const location = useLocation();
  // On non-project pages (e.g. /settings) there's no projectId in the URL, so
  // derive one for the nav/switcher: prefer the last-visited project, else the
  // most recent. The whole app tree is client-only (see root ClientOnly), so we
  // can read localStorage synchronously during render — this lets the sidebar
  // show the full project nav on the very first paint instead of briefly
  // flashing only the always-visible Connect group while projects load. It is
  // read on every render, not once: the shell stays mounted across project
  // pages, which update the remembered project as the user moves between them.
  const projectsQuery = useQuery({
    ...projectsQueryOptions(),
    enabled: ready,
  });
  const rememberedProjectId = getLastProjectId();
  const fallbackProjects = projectsQuery.data ?? [];
  const fallbackProjectId =
    fallbackProjects.find((project) => project.id === rememberedProjectId)
      ?.id ??
    fallbackProjects[0]?.id ??
    null;
  // Once the projects list loads, fallbackProjectId is the validated choice
  // (remembered-if-valid, else most recent). Before it loads, fall back to the
  // remembered id so the project nav renders immediately; a stale id here only
  // builds links that self-correct via the route guard once data arrives.
  const sidebarProjectId =
    projectId ?? fallbackProjectId ?? rememberedProjectId;
  const activeProject = fallbackProjects.find(
    (project) => project.id === sidebarProjectId,
  );
  // No project to show yet, but the list that may name one is still loading
  // (a first visit to a page without a project in the URL).
  const sidebarProjectPending =
    sidebarProjectId === null && projectsQuery.isPending;
  // The setup guide is where the banner sends the user, so it shows none: a
  // banner there would link to the page the user is already on. Only pages
  // that use DataForSEO mention it: the free features (Site Audit, Reports,
  // Context, dashboard, agency) must not look broken.
  const shouldCheckSeoApiKeyStatus =
    location.pathname !== BILLING_ROUTE &&
    location.pathname !== dataforseoHelpLinkOptions.to &&
    pageNeedsDataforseo(location.pathname);
  const seoApiKeyStatusQuery = useQuery({
    queryKey: ["seoApiKeyStatus"],
    queryFn: () => getSeoApiKeyStatus(),
    enabled: ready && shouldCheckSeoApiKeyStatus,
  });
  const isSeoApiKeyConfigured = shouldCheckSeoApiKeyStatus
    ? (seoApiKeyStatusQuery.data?.configured ?? null)
    : null;
  const seoApiKeyStatusError =
    shouldCheckSeoApiKeyStatus && seoApiKeyStatusQuery.isError;

  const seoApiKeyMissing =
    !seoApiKeyStatusError && isSeoApiKeyConfigured === false;
  const needsPlan = seoApiKeyStatusQuery.data?.needsPlan === true;
  // Pages that are all DataForSEO data show a plain card instead of an empty
  // page; the partly free ones keep the page under a banner.
  const paidDataTitle = dataOnlyPageTitle(location.pathname);
  const showPaidDataPage =
    seoApiKeyMissing && paidDataTitle !== null && sidebarProjectId !== null;

  return (
    <SidebarProvider className="h-[100dvh] min-h-0 overflow-hidden">
      <Sidebar
        projectId={sidebarProjectId}
        projectPending={sidebarProjectPending}
        ready={ready}
      />
      <SidebarInset className="min-h-0 overflow-hidden md:!m-0 md:!mt-0 md:!rounded-none md:border-l md:border-sidebar-border md:!shadow-none bg-background">
        <ExecutiveTopBar
          projectId={sidebarProjectId}
          domain={activeProject?.domain}
          ready={ready}
        />
        <MobileNavBar
          projectId={sidebarProjectId}
          site={activeProject?.domain ?? activeProject?.name ?? "Your website"}
          showDrawer={everyApp || location.pathname.includes("/sam")}
        >
          <SignedInAccountMenu />
        </MobileNavBar>
        <SeoApiStatusBanners
          shouldShowSeoApiWarning={seoApiKeyMissing && !showPaidDataPage}
          needsPlan={needsPlan}
          seoApiKeyStatusError={seoApiKeyStatusError}
        />
        <LegacyDockerBanner />
        {banner}
        <div className="min-h-0 flex-1 overflow-auto">
          {showPaidDataPage ? (
            <PaidDataPage
              title={paidDataTitle}
              projectId={sidebarProjectId}
              needsPlan={needsPlan}
            />
          ) : (
            children
          )}
        </div>
        {sidebarProjectId ? (
          <MobileTabBar projectId={sidebarProjectId} />
        ) : null}
      </SidebarInset>

      {ready ? <GscReEngagementModal projectId={sidebarProjectId} /> : null}
    </SidebarProvider>
  );
}

/** The current page's name, from the sidebar's own list of pages. */
function useCurrentPageLabel(projectId: string | null) {
  const matchRoute = useMatchRoute();
  if (!projectId) return null;
  const items = getProjectNavGroups(projectId).flatMap((group) => group.items);
  const matches = items.filter((item) =>
    matchRoute({
      to: item.to,
      params: "params" in item ? item.params : undefined,
      fuzzy: !("activeOptions" in item && item.activeOptions?.exact),
    }),
  );
  // The longest path wins, so /ai-visibility/research beats /ai-visibility.
  let best = matches[0];
  for (const item of matches) {
    if (item.to.length > best.to.length) best = item;
  }
  return best?.label ?? null;
}

function ExecutiveTopBar({
  projectId,
  domain,
  ready,
}: {
  projectId: string | null;
  domain?: string | null;
  ready: boolean;
}) {
  const brand = usePortalBrand();
  const pageLabel = useCurrentPageLabel(projectId);

  return (
    <header className="z-10 hidden h-16 shrink-0 items-center justify-between gap-3 border-b border-border bg-background/90 px-6 backdrop-blur md:flex">
      <div className="flex min-w-0 items-center gap-3">
        <SidebarTrigger
          aria-label="Toggle sidebar"
          className="size-9 rounded-full hover:bg-accent"
        />
        <nav
          aria-label="Breadcrumb"
          className="flex min-w-0 items-center gap-1.5 text-sm"
        >
          {projectId ? (
            <Link
              to="/p/$projectId/checkup"
              params={{ projectId }}
              className="flex min-w-0 items-center gap-2 rounded-full px-2 py-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300">
                <Globe className="size-3.5" />
              </span>
              <span className="hidden max-w-[220px] truncate md:inline">
                {domain ?? "Your website"}
              </span>
            </Link>
          ) : (
            <Link to="/" className="font-semibold text-foreground">
              {brand.brandName}
            </Link>
          )}
          {pageLabel ? (
            <>
              <ChevronRight
                className="size-4 shrink-0 text-muted-foreground/60"
                aria-hidden
              />
              <span
                aria-current="page"
                className="truncate font-semibold text-foreground"
              >
                {pageLabel}
              </span>
            </>
          ) : null}
        </nav>
      </div>

      <div className="flex shrink-0 items-center gap-2">
        {ready && !everyApp ? <PlanBadge ready={ready} /> : null}
        {projectId ? (
          <Link
            to="/p/$projectId/agency"
            params={{ projectId }}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground shadow-sm shadow-primary/25 transition-colors hover:bg-primary/90"
          >
            <Bot className="size-4" />
            <span className="hidden lg:inline">AI assistant</span>
          </Link>
        ) : null}
        {domain ? (
          <a
            href={`https://${domain}`}
            target="_blank"
            rel="noopener noreferrer"
            title={`Open https://${domain}`}
            aria-label="Open your live site"
            className="hidden size-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground lg:inline-flex"
          >
            <ExternalLink className="size-4" />
          </a>
        ) : null}
        <SignedInAccountMenu />
      </div>
    </header>
  );
}

function SignedInAccountMenu() {
  const { data: session } = useSession();
  const email = session?.user?.email;
  if (!email || everyApp) return null;
  return <AccountMenu email={email} name={session?.user?.name} />;
}

// Behind an Every App gateway, which owns sign-in and billing, the gateway
// shows the account and plan.
const everyApp = isEveryAppClientAuthMode();
