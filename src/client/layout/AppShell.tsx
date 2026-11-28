import * as React from "react";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { Link, useLocation } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Activity, Bot, ExternalLink } from "lucide-react";
import {
  LegacyDockerBanner,
  MissingSeoSetupModal,
  SeoApiStatusBanners,
} from "@/client/layout/AppShellParts";
import { GscReEngagementModal } from "@/client/features/gsc/GscReEngagementModal";
import { Sidebar } from "@/client/components/Sidebar";
import { usePortalBrand } from "@/client/features/portal/usePortalBrand";
import { BILLING_ROUTE } from "@/shared/billing";
import { getSeoApiKeyStatus } from "@/serverFunctions/config";
import { getLastProjectId } from "@/client/lib/active-project";
import { dataforseoHelpLinkOptions } from "@/client/navigation/items";
import {
  isDataforseoModalDismissed,
  pageNeedsDataforseo,
  rememberDataforseoModalDismissed,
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
  const [showMissingSeoApiKeyModal, setShowMissingSeoApiKeyModal] =
    React.useState(false);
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
  // The setup guide is where the modal and banners send the user, so it shows
  // neither: a banner there would link to the page the user is already on.
  // Only pages that use DataForSEO prompt for its key: the free features
  // (Site Audit, Reports, Context, dashboard, agency) must not look broken.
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

  React.useEffect(() => {
    if (!shouldCheckSeoApiKeyStatus) {
      setShowMissingSeoApiKeyModal(false);
      return;
    }

    if (seoApiKeyStatusQuery.isError) {
      setShowMissingSeoApiKeyModal(false);
      return;
    }

    if (!seoApiKeyStatusQuery.isSuccess) return;
    setShowMissingSeoApiKeyModal(
      !seoApiKeyStatusQuery.data.configured && !isDataforseoModalDismissed(),
    );
  }, [
    location.pathname,
    seoApiKeyStatusQuery.data,
    seoApiKeyStatusQuery.isError,
    seoApiKeyStatusQuery.isSuccess,
    shouldCheckSeoApiKeyStatus,
  ]);

  const shouldShowSeoApiWarning =
    !seoApiKeyStatusError &&
    isSeoApiKeyConfigured === false &&
    !showMissingSeoApiKeyModal;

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
        />
        <SeoApiStatusBanners
          shouldShowSeoApiWarning={shouldShowSeoApiWarning}
          seoApiKeyStatusError={seoApiKeyStatusError}
        />
        <LegacyDockerBanner />
        {banner}
        <div className="min-h-0 flex-1 overflow-auto">{children}</div>
      </SidebarInset>

      {showMissingSeoApiKeyModal ? (
        <MissingSeoSetupModal
          onClose={() => {
            rememberDataforseoModalDismissed();
            setShowMissingSeoApiKeyModal(false);
          }}
        />
      ) : null}

      {ready ? (
        <GscReEngagementModal
          projectId={sidebarProjectId}
          suppressed={showMissingSeoApiKeyModal}
        />
      ) : null}
    </SidebarProvider>
  );
}

function ExecutiveTopBar({
  projectId,
  domain,
}: {
  projectId: string | null;
  domain?: string | null;
}) {
  const brand = usePortalBrand();

  return (
    <header className="z-10 flex h-14 shrink-0 items-center justify-between border-b border-border bg-background px-4">
      <div className="flex min-w-0 items-center gap-3">
        <SidebarTrigger
          aria-label="Toggle sidebar"
          className="size-8 rounded-lg hover:bg-accent"
        />

        {domain ? (
          <div className="flex min-w-0 items-center gap-2">
            <span className="hidden text-sm text-muted-foreground/40 sm:inline">
              /
            </span>
            <div className="flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1 font-mono text-xs text-foreground">
              <span
                className="size-1.5 shrink-0 rounded-full bg-success"
                aria-hidden
              />
              <span className="max-w-[140px] truncate sm:max-w-[220px]">
                {domain}
              </span>
            </div>
          </div>
        ) : (
          <Link to="/" className="text-sm font-medium text-foreground">
            {brand.brandName}
          </Link>
        )}
      </div>

      <div className="flex items-center gap-2">
        {projectId ? (
          <>
            <Link
              to="/p/$projectId/checkup"
              params={{ projectId }}
              className="hidden h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-[13px] font-medium text-muted-foreground transition-colors duration-150 hover:bg-secondary/70 hover:text-foreground md:inline-flex"
            >
              <Activity className="size-3.5" />
              <span>Check-up</span>
            </Link>
            <Link
              to="/p/$projectId/agency"
              params={{ projectId }}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-[13px] font-medium text-foreground transition-colors duration-150 hover:bg-secondary/70"
            >
              <Bot className="size-3.5 text-muted-foreground" />
              <span>Agent runs</span>
            </Link>
            {domain ? (
              <a
                href={`https://${domain}`}
                target="_blank"
                rel="noopener noreferrer"
                title={`Open https://${domain}`}
                className="hidden h-8 items-center gap-1 rounded-lg px-2.5 text-[13px] text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground lg:inline-flex"
              >
                <span>Live site</span>
                <ExternalLink className="size-3.5 text-muted-foreground" />
              </a>
            ) : null}
          </>
        ) : null}
      </div>
    </header>
  );
}
