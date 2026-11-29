import { createFileRoute } from "@tanstack/react-router";
import { AgencyPage } from "@/client/features/agency/AgencyPage";
import { ProjectPageHeader } from "@/client/features/projects/ProjectPageHeader";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/p/$projectId/agency")({
  head: () => pageHead("AI assistant"),
  component: AgencyRoute,
});

function AgencyRoute() {
  const { projectId } = Route.useParams();
  return (
    <div className="h-full overflow-auto px-4 py-4 pb-24 md:px-6 md:py-6 md:pb-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <ProjectPageHeader projectId={projectId} title="AI assistant" />
        <AgencyPage projectId={projectId} />
      </div>
    </div>
  );
}
