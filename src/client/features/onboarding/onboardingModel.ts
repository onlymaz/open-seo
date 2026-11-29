import { queryOptions } from "@tanstack/react-query";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { getOnboardingAnswers } from "@/serverFunctions/onboarding";

// Keep website and search_console first: Google's OAuth return lands on the
// Search Console step by its index in the URL. Three short steps, then the
// check-up: connecting an AI agent is offered on the dashboard instead.
const ALL_STEPS = ["website", "search_console", "analytics"] as const;

export const ONBOARDING_STEP_LABELS = {
  website: "Website",
  search_console: "Google Search Console",
  analytics: "Preferences",
} as const;

/** Usage analytics and product emails exist only in hosted mode, so the
 *  other modes finish after the Google step. */
export function onboardingSteps(): readonly (typeof ALL_STEPS)[number][] {
  return isHostedClientAuthMode() ? ALL_STEPS : ALL_STEPS.slice(0, 2);
}

export const onboardingAnswersQueryOptions = () =>
  queryOptions({
    queryKey: ["onboardingAnswers"],
    queryFn: () => getOnboardingAnswers(),
  });
