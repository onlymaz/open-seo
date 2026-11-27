import { createFileRoute } from "@tanstack/react-router";
import { WorkspaceProvidersSettings } from "@/client/features/portal/WorkspaceProvidersSettings";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/settings/providers")({
  head: () => pageHead("Data & Keys"),
  component: WorkspaceProvidersRoute,
});

function WorkspaceProvidersRoute() {
  return <WorkspaceProvidersSettings />;
}
