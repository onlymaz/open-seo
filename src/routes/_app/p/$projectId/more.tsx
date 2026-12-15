import { createFileRoute } from "@tanstack/react-router";
import { MorePage } from "@/client/layout/mobile/MorePage";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/p/$projectId/more")({
  head: () => pageHead("More"),
  component: MoreRoute,
});

function MoreRoute() {
  const { projectId } = Route.useParams();
  return <MorePage projectId={projectId} />;
}
