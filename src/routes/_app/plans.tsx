import { createFileRoute } from "@tanstack/react-router";
import { CustomerPlansPage } from "@/client/features/portal/CustomerPlansPage";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/plans")({
  head: () => pageHead("Plans & Billing"),
  component: PlansRoute,
});

function PlansRoute() {
  return <CustomerPlansPage />;
}
