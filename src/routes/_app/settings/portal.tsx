import { createFileRoute } from "@tanstack/react-router";
import { AgencyPortalSettings } from "@/client/features/portal/AgencyPortalSettings";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/settings/portal")({
  head: () => pageHead("Agency Portal"),
  component: AgencyPortalRoute,
});

function AgencyPortalRoute() {
  return <AgencyPortalSettings />;
}
