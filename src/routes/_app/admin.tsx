import { createFileRoute } from "@tanstack/react-router";
import { SaasAdminDashboard } from "@/client/features/portal/SaasAdminDashboard";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/admin")({
  head: () => pageHead("SaaS Admin"),
  component: SaasAdminRoute,
});

function SaasAdminRoute() {
  return <SaasAdminDashboard />;
}
