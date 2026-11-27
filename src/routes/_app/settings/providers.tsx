import { createFileRoute, redirect } from "@tanstack/react-router";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { WorkspaceProvidersSettings } from "@/client/features/portal/WorkspaceProvidersSettings";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/settings/providers")({
  head: () => pageHead("Data & Keys"),
  // Per-workspace provider keys are a self-hosted portal feature.
  beforeLoad: () => {
    if (isHostedClientAuthMode()) throw redirect({ to: "/" });
  },
  component: WorkspaceProvidersRoute,
});

function WorkspaceProvidersRoute() {
  return <WorkspaceProvidersSettings />;
}
