import type { ReactNode } from "react";
import { OnboardingCard } from "./OnboardingCard";
import { ONBOARDING_STEP_LABELS, onboardingSteps } from "./onboardingModel";
import { WebsiteOnboardingStep } from "./WebsiteOnboardingStep";
import { SearchConsoleOnboardingStep } from "./SearchConsoleOnboardingStep";
import { AnalyticsOnboardingStep } from "./AnalyticsOnboardingStep";

type PostSignupOnboardingProps = {
  step: number;
  onNext: () => void;
  onBack: () => void;
  onStepChange: (step: number) => void;
  onSkip: () => void;
  onFinish: () => void;
  isSaving: boolean;
  accountMenu: ReactNode;
  /** Prefill for the website step, from the marketing site's free check. */
  suggestedDomain?: string;
};

export function PostSignupOnboarding({
  step,
  onNext,
  onBack,
  onStepChange,
  onSkip,
  onFinish,
  isSaving,
  accountMenu,
  suggestedDomain,
}: PostSignupOnboardingProps) {
  const steps = onboardingSteps();
  // The last step finishes instead of moving on, whether it continues or skips.
  const isLast = step === steps.length - 1;
  return (
    <>
      {accountMenu}
      <OnboardingCard
        step={step + 1}
        steps={steps.map((name) => ONBOARDING_STEP_LABELS[name])}
        onStepChange={onStepChange}
        disabled={isSaving}
      >
        <fieldset disabled={isSaving} className="min-w-0">
          {steps[step] === "website" ? (
            <WebsiteOnboardingStep
              onNext={onNext}
              onSkip={onSkip}
              suggestedDomain={suggestedDomain}
            />
          ) : steps[step] === "search_console" ? (
            <SearchConsoleOnboardingStep
              onNext={isLast ? onFinish : onNext}
              onBack={onBack}
              onSkip={isLast ? onFinish : onSkip}
            />
          ) : (
            <AnalyticsOnboardingStep onBack={onBack} onNext={onFinish} />
          )}
        </fieldset>
      </OnboardingCard>
    </>
  );
}
