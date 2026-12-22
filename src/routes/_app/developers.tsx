import { createFileRoute } from "@tanstack/react-router";
import { DeveloperPortal } from "@/client/features/developers/DeveloperPortal";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/_app/developers")({
  head: () => pageHead("Developer Portal"),
  component: DevelopersRoute,
});

function DevelopersRoute() {
  return <DeveloperPortal />;
}
