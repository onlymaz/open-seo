import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, Sparkles } from "lucide-react";
import { cn } from "cn";
import {
  TEAM_PLAN_SEAT_PRICE_EUR,
  TEAM_PLAN_TRIAL_MONTHS,
} from "@/shared/billing";
import { MarketingLayout, primaryPill } from "./MarketingLayout";

// The same plan, price and rules as the Terms of Service (section 4 and 5),
// read from the same constants so the two never disagree.
const trialLength =
  TEAM_PLAN_TRIAL_MONTHS === 1
    ? "one month"
    : `${String(TEAM_PLAN_TRIAL_MONTHS)} months`;

const INCLUDED = [
  "Website check-up of your pages",
  "AI assistant for titles and descriptions, live only after you approve",
  "Google Search Console keywords in plain words",
  "Keyword research, competitor analysis, rank tracking and backlinks",
  "Monthly SEO data credits included for each user",
  "Shareable reports",
];

const FAQ = [
  {
    q: "Do I need a card for the free trial?",
    a: `Yes. A payment card is needed to start the ${trialLength} trial. We remind you before it ends, and if you cancel before then you pay nothing. One trial is allowed per person and per workspace.`,
  },
  {
    q: "What counts as a user?",
    a: "Every member of your workspace. Adding members increases the next charge; removing them reduces it.",
  },
  {
    q: "Can I cancel?",
    a: "Yes, at any time from the Billing page. Access continues until the end of the month already paid for, and no further charges are made.",
  },
  {
    q: "Is VAT included?",
    a: `The price is €${String(TEAM_PLAN_SEAT_PRICE_EUR)} per user per month, billed monthly in advance through Stripe, plus VAT where it applies.`,
  },
];

export function PricingPage() {
  return (
    <MarketingLayout>
      <section className="md:bg-gradient-to-b from-blue-50 via-sky-50/60 to-card dark:from-blue-500/10 dark:via-sky-500/5">
        <div className="mx-auto max-w-6xl px-4 pb-6 pt-2 sm:px-6 md:pb-10 md:pt-16 md:text-center">
          <h1 className="text-[32px] leading-tight font-bold tracking-tight md:text-5xl">
            Simple pricing
          </h1>
          <p className="mx-auto mt-1 max-w-xl text-[17px] text-muted-foreground md:mt-4 md:text-lg">
            One plan with every feature. Try it free for {trialLength}.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
        <div className="mx-auto max-w-md rounded-3xl border-2 border-primary/30 bg-card p-8 max-md:p-5 shadow-xl shadow-primary/10">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-semibold">Team</h2>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
              <Sparkles className="size-3.5" />
              {String(TEAM_PLAN_TRIAL_MONTHS)}-month free trial
            </span>
          </div>
          <p className="mt-6 flex items-baseline gap-1.5">
            <span className="text-5xl font-bold tracking-tight">
              €{TEAM_PLAN_SEAT_PRICE_EUR}
            </span>
            <span className="text-muted-foreground">per user / month</span>
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Billed monthly, plus VAT where it applies.
          </p>
          <Link
            to="/sign-up"
            className={cn(
              primaryPill,
              "mt-6 h-12 w-full text-base max-md:h-[50px] max-md:text-[17px]",
            )}
          >
            Start free trial
            <ArrowRight className="ml-1.5 size-4" />
          </Link>
          <ul className="mt-8 space-y-3">
            {INCLUDED.map((item) => (
              <li key={item} className="flex items-start gap-3 text-sm">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300">
                  <Check className="size-3.5" />
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>

        <div className="mx-auto mt-12 max-w-3xl md:mt-20">
          <h2 className="text-center text-3xl font-bold tracking-tight">
            Questions
          </h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {FAQ.map(({ q, a }) => (
              <div
                key={q}
                className="rounded-2xl border border-border bg-background p-5"
              >
                <h3 className="font-semibold">{q}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{a}</p>
              </div>
            ))}
          </div>
          <p className="mt-8 text-center text-sm text-muted-foreground">
            Full details are in our{" "}
            <Link
              to="/legal/terms"
              className="font-medium text-primary underline-offset-2 hover:underline"
            >
              Terms of Service
            </Link>
            .
          </p>
        </div>
      </section>
    </MarketingLayout>
  );
}
