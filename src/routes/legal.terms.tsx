import { createFileRoute } from "@tanstack/react-router";
import { TermsOfService } from "@/client/features/legal/TermsOfService";
import { pageHead } from "@/client/lib/pageHead";

export const Route = createFileRoute("/legal/terms")({
  head: () => pageHead("Terms of Service"),
  component: TermsOfService,
});
