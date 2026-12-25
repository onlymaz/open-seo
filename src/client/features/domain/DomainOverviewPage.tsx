/* eslint-disable max-lines, max-lines-per-function -- Domain Overview keeps page-only orchestration colocated to avoid fake indirection. */
import { useCallback, useEffect, useMemo, useRef, type FormEvent } from "react";
import { useForm, useStore } from "@tanstack/react-form";
import { Globe, Info, Search, TrendingUp } from "lucide-react";
import { BackButton, PageHeader } from "@/client/components/PageHeader";
import { Alert, AlertDescription } from "@/client/components/ui/alert";
import { Badge } from "@/client/components/ui/badge";
import { Card } from "@/client/components/ui/card";
import { DataTableTabs } from "@/client/components/table/DataTableToolbar";
import { TabsTrigger } from "@/client/components/ui/tabs";
import {
  DEFAULT_DOMAIN_KEYWORDS_PAGE_SIZE,
  type DomainSearchParams,
} from "@/types/schemas/domain";
import {
  LOCATIONS,
  isLabsLocationCode,
} from "@/client/features/keywords/locations";
import { useDomainSearchHistory } from "@/client/hooks/useDomainSearchHistory";
import type { DomainSearchHistoryItem } from "@/client/hooks/useDomainSearchHistory";
import {
  getDomainSearchChangeValidationErrors,
  getDomainSearchValidationErrors,
} from "@/client/features/domain/domainSearchValidation";
import { useDomainOverviewQuery } from "@/client/features/domain/hooks/useDomainOverviewQuery";
import { DomainOverviewLoadingState } from "@/client/features/domain/components/DomainOverviewLoadingState";
import { DomainProfileIllustration } from "@/client/components/EmptyIllustrations";
import { RecentSearches } from "@/client/components/RecentSearches";
import { SuggestedSites } from "@/client/features/projects/SuggestedSites";
import { QueryError } from "@/client/components/QueryState";
import { AboutWebsiteCard } from "@/client/features/domain/components/AboutWebsiteCard";
import { DomainSearchCard } from "@/client/features/domain/components/DomainSearchCard";
import { FirstPartyDomainReportPanel } from "@/client/features/domain/components/FirstPartyDomainReportPanel";
import { KeywordsTab } from "@/client/features/domain/components/KeywordsTab";
import { PagesTab } from "@/client/features/domain/components/PagesTab";
import { HelpLabel } from "@/client/components/HelpLabel";
import { SearchTabStrip } from "@/client/features/search-tabs/SearchTabStrip";
import type { SearchTabInput } from "@/client/features/search-tabs/types";
import { useSearchTabNavigation } from "@/client/features/search-tabs/useSearchTabNavigation";
import {
  formatMetric,
  getDefaultSortOrder,
  getResearchInputPath,
  toSortOrderSearchParam,
  toSortSearchParam,
} from "@/client/features/domain/utils";
import {
  RESEARCH_SCOPE_LABELS,
  defaultScopeForPath,
  parseResearchTarget,
  toScopeSearchParam,
  type ResearchScope,
} from "@/shared/researchScope";
import { shouldValidateFieldOnChange } from "@/client/lib/forms";
import { buildDomainFiltersClearSearchUpdate } from "@/client/features/domain/domainFilterUtils";
import { captureClientEvent } from "@/client/lib/posthog";
import type { DomainOverviewRouteState } from "@/client/features/domain/domainRouteState";
import type {
  DomainActiveTab,
  DomainSortMode,
  SortOrder,
} from "@/client/features/domain/types";

type Props = {
  projectId: string;
  routeState: DomainOverviewRouteState;
  navigate: (args: {
    search: (prev: Record<string, unknown>) => Record<string, unknown>;
    replace: boolean;
  }) => void;
  onShowRecentSearches: () => void;
};

type DomainNavigate = Props["navigate"];
type DomainSearchUpdate = Partial<DomainSearchParams>;

const KEYWORDS_ONLY_SORTS: ReadonlySet<DomainSortMode> = new Set([
  "rank",
  "score",
  "cpc",
]);

function getSortSearchUpdate(
  nextSort: DomainSortMode,
  nextOrder: SortOrder,
): DomainSearchUpdate {
  return {
    sort: toSortSearchParam(nextSort),
    order: toSortOrderSearchParam(nextSort, nextOrder),
    page: undefined,
  };
}

function getLocationSearchUpdate(
  nextLocationCode: number,
  defaultLocationCode: number,
): DomainSearchUpdate {
  return {
    loc:
      nextLocationCode === defaultLocationCode ? undefined : nextLocationCode,
    page: undefined,
  };
}

function getPageSearchUpdate(nextPage: number): DomainSearchUpdate {
  const safe = Math.max(1, Math.floor(nextPage));
  return { page: safe === 1 ? undefined : safe };
}

function getPageSizeSearchUpdate(nextSize: number): DomainSearchUpdate {
  return {
    size: nextSize === DEFAULT_DOMAIN_KEYWORDS_PAGE_SIZE ? undefined : nextSize,
    page: undefined,
  };
}

function getTabSearchUpdate(
  nextTab: DomainActiveTab,
  currentSort: DomainSortMode,
): DomainSearchUpdate {
  if (nextTab === "keywords") {
    return { tab: undefined, page: undefined };
  }

  const fallbackSortNeeded = KEYWORDS_ONLY_SORTS.has(currentSort);
  const update: DomainSearchUpdate = {
    tab: "pages",
    page: undefined,
  };
  if (fallbackSortNeeded) {
    update.sort = "traffic";
    update.order = getDefaultSortOrder("traffic");
  }
  return update;
}

function getHistorySearchUpdate(
  item: DomainSearchHistoryItem,
  defaultLocationCode: number,
): DomainSearchUpdate {
  const historyLocation =
    item.locationCode != null && isLabsLocationCode(item.locationCode)
      ? item.locationCode
      : defaultLocationCode;

  return {
    ...buildDomainFiltersClearSearchUpdate(),
    domain: item.domain,
    recent: undefined,
    scope: toScopeSearchParam(item.domain, item.scope),
    subdomains: undefined,
    sort: toSortSearchParam(item.sort),
    order: undefined,
    tab: item.tab === "keywords" ? undefined : item.tab,
    loc: historyLocation === defaultLocationCode ? undefined : historyLocation,
    size: undefined,
  };
}

function getSearchSubmitUpdate({
  domain,
  scope,
  sort,
  locationCode,
  currentOrder,
  activeTab,
  defaultLocationCode,
}: {
  domain: string;
  scope: ResearchScope;
  sort: DomainSortMode;
  locationCode: number;
  currentOrder: SortOrder;
  activeTab: DomainActiveTab;
  defaultLocationCode: number;
}): DomainSearchUpdate {
  return {
    ...buildDomainFiltersClearSearchUpdate(),
    domain,
    recent: undefined,
    scope: toScopeSearchParam(domain, scope),
    subdomains: undefined,
    sort: toSortSearchParam(sort),
    order: toSortOrderSearchParam(sort, currentOrder),
    tab: activeTab === "keywords" ? undefined : activeTab,
    loc: locationCode === defaultLocationCode ? undefined : locationCode,
    size: undefined,
  };
}

function useDomainOverviewState({
  navigate,
  routeState,
  projectId,
}: {
  navigate: DomainNavigate;
  routeState: DomainOverviewRouteState;
  projectId: string;
}) {
  const lastTrackedKey = useRef<string>("");
  // While editing the domain input, the scope tracks the input's default until
  // the user picks one; a pick survives further edits unless it turns invalid.
  const userPickedScope = useRef(false);

  const {
    history,
    isLoaded: historyLoaded,
    addSearch,
    removeHistoryItem,
  } = useDomainSearchHistory(projectId);

  const setSearchParams = useCallback(
    (updates: DomainSearchUpdate) => {
      navigate({
        search: (prev) => ({ ...prev, ...updates }),
        replace: true,
      });
    },
    [navigate],
  );

  const applySort = useCallback(
    (nextSort: DomainSortMode, nextOrder: SortOrder) => {
      setSearchParams(getSortSearchUpdate(nextSort, nextOrder));
    },
    [setSearchParams],
  );

  const applyLocationChange = useCallback(
    (nextLocationCode: number) => {
      setSearchParams(
        getLocationSearchUpdate(
          nextLocationCode,
          routeState.defaultLocationCode,
        ),
      );
    },
    [routeState.defaultLocationCode, setSearchParams],
  );

  const handleSortColumnClick = useCallback(
    (nextSort: DomainSortMode) => {
      const nextOrder =
        nextSort === routeState.sort
          ? routeState.order === "asc"
            ? "desc"
            : "asc"
          : getDefaultSortOrder(nextSort);
      applySort(nextSort, nextOrder);
    },
    [applySort, routeState.order, routeState.sort],
  );

  const goToPage = useCallback(
    (nextPage: number) => {
      setSearchParams(getPageSearchUpdate(nextPage));
    },
    [setSearchParams],
  );

  const setPageSize = useCallback(
    (nextSize: number) => {
      setSearchParams(getPageSizeSearchUpdate(nextSize));
    },
    [setSearchParams],
  );

  const handleTabChange = useCallback(
    (nextTab: DomainActiveTab) => {
      setSearchParams(getTabSearchUpdate(nextTab, routeState.sort));
    },
    [routeState.sort, setSearchParams],
  );

  const handleHistorySelect = useCallback(
    (item: DomainSearchHistoryItem) => {
      setSearchParams(
        getHistorySearchUpdate(item, routeState.defaultLocationCode),
      );
    },
    [routeState.defaultLocationCode, setSearchParams],
  );

  const overviewQuery = useDomainOverviewQuery({
    projectId,
    domain: routeState.domain,
    scope: routeState.scope,
    locationCode: routeState.sentLocationCode,
  });
  const overview = overviewQuery.data ?? null;
  const isLoading = routeState.domain.trim() !== "" && overviewQuery.isLoading;

  const controlsForm = useForm({
    defaultValues: {
      domain: routeState.domain,
      scope: routeState.scope,
      sort: routeState.sort,
      locationCode: routeState.locationCode,
    },
    validators: {
      onChange: ({ formApi, value }) =>
        getDomainSearchChangeValidationErrors(
          value,
          shouldValidateFieldOnChange(formApi, "domain"),
          formApi.state.submissionAttempts > 0,
        ),
      onSubmit: ({ value }) => getDomainSearchValidationErrors(value),
    },
    onSubmit: ({ formApi, value }) => {
      const parsed = parseResearchTarget(value.domain, value.scope);
      if (!parsed.ok) return;
      const target = parsed.target;
      formApi.setFieldValue("domain", target.display);
      formApi.setFieldValue("scope", target.scope);
      setSearchParams(
        getSearchSubmitUpdate({
          domain: target.display,
          scope: target.scope,
          sort: value.sort,
          locationCode: value.locationCode,
          currentOrder: routeState.order,
          activeTab: routeState.tab,
          defaultLocationCode: routeState.defaultLocationCode,
        }),
      );
    },
  });

  useEffect(() => {
    userPickedScope.current = false;
    controlsForm.reset({
      domain: routeState.domain,
      scope: routeState.scope,
      sort: routeState.sort,
      locationCode: routeState.locationCode,
    });
  }, [
    controlsForm,
    routeState.domain,
    routeState.locationCode,
    routeState.scope,
    routeState.sort,
  ]);

  const handleDomainChange = useCallback(
    (nextDomain: string) => {
      // An explicit pick sticks even when it stops fitting the input (e.g.
      // Subfolder after the path is deleted) — submit validation explains
      // instead of the select silently changing under the user.
      if (userPickedScope.current) return;
      const path = getResearchInputPath(nextDomain);
      const nextScope = defaultScopeForPath(path);
      if (nextScope !== controlsForm.getFieldValue("scope")) {
        controlsForm.setFieldValue("scope", nextScope);
      }
    },
    [controlsForm],
  );

  const handleScopeChange = useCallback(() => {
    userPickedScope.current = true;
  }, []);

  useEffect(() => {
    if (!overviewQuery.isSuccess || !overview) return;
    const key = `${routeState.domain}|${routeState.scope}|${routeState.locationCode}`;
    if (lastTrackedKey.current === key) return;
    lastTrackedKey.current = key;

    captureClientEvent("domain_overview:search_complete", {
      sort_mode: routeState.sort,
      scope: routeState.scope,
      result_count: overview.organicKeywords ?? 0,
      location_code: routeState.locationCode,
    });
    addSearch({
      domain: routeState.domain,
      scope: routeState.scope,
      sort: routeState.sort,
      tab: routeState.tab,
      locationCode: routeState.locationCode,
    });
  }, [
    addSearch,
    overview,
    overviewQuery.isSuccess,
    routeState.domain,
    routeState.locationCode,
    routeState.scope,
    routeState.sort,
    routeState.tab,
  ]);

  useEffect(() => {
    if (routeState.domain.trim() !== "") return;
    lastTrackedKey.current = "";
  }, [routeState.domain]);

  // Changing location updates the form before the route navigation commits,
  // so block saves until the rendered results match the selected market.
  const controlsLocationCode = useStore(
    controlsForm.store,
    (s) => s.values.locationCode,
  );
  const canSaveKeywords =
    controlsLocationCode === routeState.locationCode &&
    overview?.hasData === true;

  const handleSearchSubmit = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      void controlsForm.handleSubmit();
    },
    [controlsForm],
  );

  return {
    controlsForm,
    isLoading,
    overviewQuery,
    overview,
    canSaveKeywords,
    history,
    historyLoaded,
    removeHistoryItem,
    setSearchParams,
    applySort,
    applyLocationChange,
    handleDomainChange,
    handleScopeChange,
    handleTabChange,
    handleSortColumnClick,
    handleHistorySelect,
    handleSearchSubmit,
    goToPage,
    setPageSize,
  };
}

export type DomainOverviewControlsForm = ReturnType<
  typeof useDomainOverviewState
>["controlsForm"];

export function DomainOverviewPage({
  projectId,
  routeState,
  navigate,
  onShowRecentSearches,
}: Props) {
  const state = useDomainOverviewState({
    navigate,
    routeState,
    projectId,
  });
  const urlTabInput = useMemo<SearchTabInput | null>(() => {
    if (routeState.domain.trim() === "") return null;
    return {
      type: "domain",
      domain: routeState.domain,
      scope: routeState.scope,
      locationCode: routeState.sentLocationCode,
    };
  }, [routeState.domain, routeState.scope, routeState.sentLocationCode]);

  const navigateToSearchTab = useCallback(
    (input: SearchTabInput | null) => {
      if (input?.type !== "domain") {
        navigate({
          search: () => ({}),
          replace: true,
        });
        return;
      }

      navigate({
        search: (prev) => ({
          ...prev,
          ...buildDomainFiltersClearSearchUpdate(),
          domain: input.domain,
          scope: toScopeSearchParam(input.domain, input.scope),
          subdomains: undefined,
          sort: undefined,
          order: undefined,
          tab: undefined,
          page: undefined,
          loc: input.locationCode,
          size: undefined,
        }),
        replace: true,
      });
    },
    [navigate],
  );

  const searchTabs = useSearchTabNavigation({
    storageKey: `domain:${projectId}`,
    urlInput: urlTabInput,
    getLabel: useCallback(
      (input) => {
        if (input.type !== "domain") return "";
        const locationSuffix =
          input.locationCode == null ||
          input.locationCode === routeState.defaultLocationCode
            ? ""
            : ` ${LOCATIONS[input.locationCode] ?? input.locationCode}`;
        return `${input.domain}${locationSuffix}`;
      },
      [routeState.defaultLocationCode],
    ),
    navigateToInput: navigateToSearchTab,
  });

  // domain_rank_overview can't be narrowed: its metrics always cover the
  // hostname plus subdomains, so anything narrower needs a label.
  const overviewMetricsHint =
    state.overview && state.overview.scope !== "subdomains"
      ? "Whole domain incl. subdomains"
      : undefined;

  const tabs = (
    <DataTableTabs
      value={routeState.tab}
      onValueChange={(value) =>
        state.handleTabChange(value === "pages" ? "pages" : "keywords")
      }
    >
      <TabsTrigger value="keywords">Top Keywords</TabsTrigger>
      <TabsTrigger value="pages">Top Pages</TabsTrigger>
    </DataTableTabs>
  );

  // The error stays until the query for this search succeeds; editing the
  // form doesn't clear it.
  const overviewError = state.overviewQuery.isError ? (
    <QueryError
      error={state.overviewQuery.error}
      fallback="Lookup failed."
      onRetry={() => void state.overviewQuery.refetch()}
      isRetrying={state.overviewQuery.isFetching}
    />
  ) : null;

  const tabControls = routeState.domain ? (
    <SearchTabStrip
      projectId={projectId}
      activeTabId={searchTabs.activeTabId}
      tabs={searchTabs.tabs}
      onSelect={searchTabs.selectTab}
      onClose={searchTabs.closeTab}
      onViewed={searchTabs.markTabViewed}
    />
  ) : null;

  return (
    <div className="px-4 py-4 md:px-6 md:py-6 pb-24 md:pb-8 overflow-auto">
      <div className="mx-auto max-w-7xl space-y-4">
        <PageHeader
          title="Domain Overview"
          description="See what brings a site its search traffic."
          backLink={
            routeState.domain ? (
              <BackButton
                onClick={() => {
                  searchTabs.setActiveTab(null);
                  onShowRecentSearches();
                }}
              >
                Recent searches
              </BackButton>
            ) : undefined
          }
        />

        <DomainSearchCard
          controlsForm={state.controlsForm}
          isLoading={state.isLoading}
          onSubmit={state.handleSearchSubmit}
          onDomainChange={state.handleDomainChange}
          onScopeChange={state.handleScopeChange}
          onSortChange={(sort) =>
            state.applySort(sort, getDefaultSortOrder(sort))
          }
          onLocationChange={(locationCode) =>
            state.applyLocationChange(locationCode)
          }
        />

        {state.isLoading ? (
          <>
            {tabControls}
            <DomainOverviewLoadingState />
          </>
        ) : state.overview === null && overviewError ? (
          <>
            {tabControls}
            {overviewError}
          </>
        ) : state.overview === null ? (
          <div className="pt-1">
            <RecentSearches
              items={state.history}
              loaded={state.historyLoaded}
              onRemove={state.removeHistoryItem}
              emptyIllustration={<DomainProfileIllustration />}
              emptyTitle="Look up your site or a competitor's"
              emptyDescription="See how much search traffic they get, the keywords they rank for and their top pages."
              emptyAction={
                <SuggestedSites
                  projectId={projectId}
                  renderLink={(domain, props) => (
                    <button
                      type="button"
                      onClick={() =>
                        navigate({
                          search: (prev) => ({ ...prev, domain }),
                          replace: true,
                        })
                      }
                      {...props}
                    />
                  )}
                />
              }
              getTitle={(item) => item.domain}
              getSubtitle={(item) => RESEARCH_SCOPE_LABELS[item.scope]}
              renderLink={(item, props) => (
                <button
                  type="button"
                  onClick={() => state.handleHistorySelect(item)}
                  {...props}
                />
              )}
            />
          </div>
        ) : "sourceMode" in state.overview &&
          state.overview.sourceMode === "first_party_free" &&
          state.overview.firstPartyReport ? (
          <>
            {tabControls}
            {overviewError}
            <FirstPartyDomainReportPanel
              projectId={projectId}
              displayTarget={state.overview.displayTarget}
              scope={state.overview.scope}
              report={state.overview.firstPartyReport}
            />
            <AboutWebsiteCard
              projectId={projectId}
              domain={state.overview.domain}
            />
          </>
        ) : (
          <>
            {tabControls}
            {overviewError}
            {!state.overview.hasData ? (
              <Alert variant="info">
                <Info />
                <AlertDescription className="text-foreground">
                  Not enough data for this scope yet. Try another domain or a
                  broader scope.
                </AlertDescription>
              </Alert>
            ) : null}

            <Card className="gap-0 overflow-hidden border border-border bg-card py-0 shadow-xs dark:shadow-none">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
                <div className="flex items-center gap-3">
                  <div className="flex size-8 items-center justify-center rounded-lg bg-secondary text-foreground">
                    <Globe className="size-4" />
                  </div>
                  <h2 className="font-mono text-lg font-medium tracking-tight text-foreground break-all">
                    {state.overview.displayTarget}
                  </h2>
                  <Badge variant="outline">
                    {RESEARCH_SCOPE_LABELS[state.overview.scope]}
                  </Badge>
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span className="size-1.5 rounded-full bg-muted-foreground" />
                  <span>Estimates from search data</span>
                </div>
              </div>

              <div className="p-5">
                <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
                  <div className="rounded-xl border border-border bg-card p-4 transition-colors duration-150 hover:border-foreground/20">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">
                        {overviewMetricsHint ? (
                          <HelpLabel
                            label="Estimated organic traffic"
                            helpText={overviewMetricsHint}
                          />
                        ) : (
                          "Estimated organic traffic"
                        )}
                      </span>
                      <div className="flex size-7 items-center justify-center rounded-md bg-success/12 text-success">
                        <TrendingUp className="size-4" />
                      </div>
                    </div>
                    <p className="mt-2 text-[28px] leading-none font-medium tracking-tight text-foreground tabular-nums">
                      {formatMetric(
                        state.overview.organicTraffic,
                        state.overview.hasData,
                      )}
                    </p>
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      Monthly search visitors
                    </p>
                  </div>

                  <div className="rounded-xl border border-border bg-card p-4 transition-colors duration-150 hover:border-foreground/20">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">
                        {overviewMetricsHint ? (
                          <HelpLabel
                            label="Organic keywords"
                            helpText={overviewMetricsHint}
                          />
                        ) : (
                          "Organic keywords"
                        )}
                      </span>
                      <div className="flex size-7 items-center justify-center rounded-md bg-secondary text-foreground">
                        <Search className="size-4" />
                      </div>
                    </div>
                    <p className="mt-2 text-2xl font-extrabold tracking-tight text-foreground">
                      {formatMetric(
                        state.overview.organicKeywords,
                        state.overview.hasData,
                      )}
                    </p>
                    <p className="mt-0.5 text-[11px] font-medium text-primary">
                      Ranking in Google top 100
                    </p>
                  </div>
                </div>
              </div>

              <div className="px-4 pb-4">
                {routeState.tab === "pages" ? (
                  <PagesTab
                    projectId={projectId}
                    target={state.overview.displayTarget}
                    hostname={state.overview.domain}
                    scope={state.overview.scope}
                    routeState={routeState}
                    tabs={tabs}
                    setSearchParams={state.setSearchParams}
                    onSortClick={state.handleSortColumnClick}
                    onPageChange={state.goToPage}
                    onPageSizeChange={state.setPageSize}
                  />
                ) : (
                  <KeywordsTab
                    projectId={projectId}
                    target={state.overview.displayTarget}
                    hostname={state.overview.domain}
                    scope={state.overview.scope}
                    routeState={routeState}
                    tabs={tabs}
                    canSaveKeywords={state.canSaveKeywords}
                    setSearchParams={state.setSearchParams}
                    onSortClick={state.handleSortColumnClick}
                    onPageChange={state.goToPage}
                    onPageSizeChange={state.setPageSize}
                  />
                )}
              </div>
            </Card>

            <AboutWebsiteCard
              projectId={projectId}
              domain={state.overview.domain}
            />
          </>
        )}
      </div>
    </div>
  );
}
