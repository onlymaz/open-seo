import { createFileRoute } from "@tanstack/react-router";
import { CompetitorAnalysisPage } from "@/client/features/competitors/CompetitorAnalysisPage";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/p/$projectId/competitors")({
  head: () => pageHead("Competitor Analysis"),
  component: CompetitorsRoute,
});

function CompetitorsRoute() {
  const { projectId } = Route.useParams();
  return <CompetitorAnalysisPage projectId={projectId} />;
}
