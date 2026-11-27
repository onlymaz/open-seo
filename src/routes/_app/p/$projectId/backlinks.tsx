import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { BacklinksPage } from "@/client/features/backlinks/BacklinksPage";
import {
  DEFAULT_BACKLINKS_PAGE_SIZE,
  backlinksSearchSchema,
} from "@/types/schemas/backlinks";
import { defaultScopeForInput } from "@/shared/researchScope";
import { pageHead } from "@/client/lib/pageHead";
import { useProject } from "@/client/features/projects/useProjectMarket";

export const Route = createFileRoute("/_app/p/$projectId/backlinks")({
  head: () => pageHead("Backlinks"),
  validateSearch: backlinksSearchSchema,
  component: BacklinksRoute,
});

function BacklinksRoute() {
  const { projectId } = Route.useParams();
  const navigate = useNavigate({ from: Route.fullPath });
  const search = Route.useSearch();
  const project = useProject(projectId);
  const projectDomain = project?.domain ?? "";

  const {
    target: rawTarget = "",
    scope: rawScope,
    tab = "backlinks",
    page = 1,
    size = DEFAULT_BACKLINKS_PAGE_SIZE,
    sort,
    order,
    view,
    includeSpam,
    recent,
  } = search;

  // Auto-fill project domain if target is not set and user hasn't explicitly clicked recent searches
  const target = rawTarget || (!recent && projectDomain ? projectDomain : "");

  useEffect(() => {
    if (!rawTarget && !recent && projectDomain) {
      void navigate({
        search: (prev) => ({
          ...prev,
          target: projectDomain,
        }),
        replace: true,
      });
    }
  }, [rawTarget, recent, projectDomain, navigate]);

  const scope = rawScope ?? defaultScopeForInput(target);

  return (
    <BacklinksPage
      projectId={projectId}
      navigate={navigate}
      searchState={{
        target,
        scope,
        // Referring domains can't be filtered to a subfolder.
        tab: scope === "subfolder" && tab === "domains" ? "backlinks" : tab,
        page,
        pageSize: size,
        sort,
        order,
        view,
        includeSpam,
      }}
    />
  );
}
