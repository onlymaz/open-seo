import {
  createFileRoute,
  stripSearchParams,
  useNavigate,
} from "@tanstack/react-router";
import { useEffect, useMemo } from "react";
import { DomainOverviewPage } from "@/client/features/domain/DomainOverviewPage";
import {
  DEFAULT_DOMAIN_KEYWORDS_PAGE_SIZE,
  domainSearchSchema,
} from "@/types/schemas/domain";
import { getDomainRouteState } from "@/client/features/domain/domainRouteState";
import { useProject } from "@/client/features/projects/useProjectMarket";
import { pageHead } from "@/client/lib/pageHead";

const DEFAULT_DOMAIN_SEARCH = {
  domain: "",
  recent: undefined,
  sort: "traffic",
  order: undefined,
  tab: "keywords",
  page: 1,
  size: DEFAULT_DOMAIN_KEYWORDS_PAGE_SIZE,
  include: "",
  exclude: "",
  minTraffic: undefined,
  maxTraffic: undefined,
  minVol: undefined,
  maxVol: undefined,
  minCpc: undefined,
  maxCpc: undefined,
  minKd: undefined,
  maxKd: undefined,
  minRank: undefined,
  maxRank: undefined,
  pInclude: "",
  pExclude: "",
  pMinTraffic: undefined,
  pMaxTraffic: undefined,
  pMinVol: undefined,
  pMaxVol: undefined,
} as const;

export const Route = createFileRoute("/_app/p/$projectId/domain")({
  head: () => pageHead("Domain Overview"),
  validateSearch: domainSearchSchema,
  search: {
    middlewares: [stripSearchParams(DEFAULT_DOMAIN_SEARCH)],
  },
  component: DomainOverviewRoute,
});

function DomainOverviewRoute() {
  const { projectId } = Route.useParams();
  const navigate = useNavigate({ from: Route.fullPath });
  const search = Route.useSearch();
  const project = useProject(projectId);
  const projectDomain = project?.domain ?? "";

  // Auto-load project domain if no domain was provided and user hasn't explicitly clicked recent searches
  const effectiveDomain =
    search.domain ?? (!search.recent && projectDomain ? projectDomain : "");

  useEffect(() => {
    if (!search.domain && !search.recent && projectDomain) {
      void navigate({
        search: (prev) => ({
          ...prev,
          domain: projectDomain,
        }),
        replace: true,
      });
    }
  }, [search.domain, search.recent, projectDomain, navigate]);

  const effectiveSearch = useMemo(
    () => ({
      ...search,
      domain: effectiveDomain,
    }),
    [search, effectiveDomain],
  );

  const routeState = getDomainRouteState(effectiveSearch, project);

  return (
    <DomainOverviewPage
      projectId={projectId}
      onShowRecentSearches={() => {
        void navigate({
          search: () => ({ recent: true }),
          replace: true,
        });
      }}
      navigate={navigate}
      routeState={routeState}
    />
  );
}
