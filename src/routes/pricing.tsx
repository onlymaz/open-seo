import { createFileRoute } from "@tanstack/react-router";
import { PricingPage } from "@/client/features/marketing/PricingPage";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/pricing")({
  head: () => pageHead("Pricing"),
  component: PricingPage,
});
