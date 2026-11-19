import { createFileRoute } from "@tanstack/react-router";
import { CheckupPage } from "@/client/features/checkup/CheckupPage";
import { ProjectPageHeader } from "@/client/features/projects/ProjectPageHeader";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/p/$projectId/checkup")({
  head: () => pageHead("Website check-up"),
  component: CheckupRoute,
});

function CheckupRoute() {
  const { projectId } = Route.useParams();
  return (
    <div className="h-full overflow-auto px-4 py-4 pb-24 md:px-6 md:py-8 md:pb-10">
      <div className="mx-auto max-w-4xl space-y-6">
        <ProjectPageHeader projectId={projectId} title="Website check-up" />
        <CheckupPage projectId={projectId} />
      </div>
    </div>
  );
}
