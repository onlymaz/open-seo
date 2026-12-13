import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/client/features/marketing/HomePage";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/home")({
  head: () => pageHead("Get more visitors from Google"),
  component: HomePage,
});
