import { createFileRoute } from "@tanstack/react-router";
import { PrivacyPolicy } from "@/client/features/legal/PrivacyPolicy";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/legal/privacy")({
  head: () => pageHead("Privacy Policy"),
  component: PrivacyPolicy,
});
