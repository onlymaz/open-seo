import { createFileRoute, redirect } from "@tanstack/react-router";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { BILLING_ROUTE } from "@/shared/billing";
import { CustomerPlansPage } from "@/client/features/portal/CustomerPlansPage";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/plans")({
  head: () => pageHead("Plans & Billing"),
  // Hosted deployments bill through Autumn; the portal plans are self-hosted.
  beforeLoad: () => {
    if (isHostedClientAuthMode()) throw redirect({ to: BILLING_ROUTE });
  },
  component: PlansRoute,
});

function PlansRoute() {
  return <CustomerPlansPage />;
}
