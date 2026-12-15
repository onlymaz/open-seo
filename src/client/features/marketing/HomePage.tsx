import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Bot,
  Check,
  FileText,
  Globe,
  HeartPulse,
  Search,
  Swords,
  TrendingUp,
} from "lucide-react";
import { cn } from "cn";
import { NAV_TONE_CLASSES, type NavTone } from "@/client/navigation/items";
import {
  TEAM_PLAN_SEAT_PRICE_EUR,
  TEAM_PLAN_TRIAL_MONTHS,
} from "@/shared/billing";
import { MarketingLayout, outlinePill, primaryPill } from "./MarketingLayout";
import { PhoneWelcome } from "./PhoneWelcome";

const FEATURES: {
  icon: typeof Bot;
  tone: NavTone;
  title: string;
  text: string;
}[] = [
  {
    icon: HeartPulse,
    tone: "rose",
    title: "Website check-up",
    text: "We check your pages and list what stops Google from showing them, most important first.",
  },
  {
    icon: Bot,
    tone: "blue",
    title: "AI assistant",
    text: "Suggests better page titles and descriptions. Nothing changes on your site until you approve it.",
  },
  {
    icon: Search,
    tone: "green",
    title: "Google keywords",
    text: "Connect Google Search Console to see the searches that already bring people to you.",
  },
  {
    icon: Swords,
    tone: "orange",
    title: "Competitor analysis",
    text: "See which searches your competitors show up for, and where you could catch up.",
  },
  {
    icon: TrendingUp,
    tone: "emerald",
    title: "Rank tracking",
    text: "Follow your position on Google for the searches that matter to your business.",
  },
  {
    icon: FileText,
    tone: "teal",
    title: "Reports",
    text: "Share a clear report with your team or clients in one link.",
  },
];

const STEPS = [
  {
    title: "Add your website",
    text: "Type your address. No code to install.",
  },
  {
    title: "Get your check-up",
    text: "See what to fix first, in plain words.",
  },
  {
    title: "Fix it with AI",
    text: "Approve the suggestions you like. You stay in control.",
  },
];

const trialText = `${String(TEAM_PLAN_TRIAL_MONTHS)}-month free trial, then €${String(TEAM_PLAN_SEAT_PRICE_EUR)} per user per month`;

export function HomePage() {
  return (
    <>
      <PhoneWelcome trialText={trialText} />
      <MarketingLayout className="max-md:hidden">
        {/* Hero */}
        <section className="relative overflow-hidden bg-gradient-to-b from-blue-50 via-sky-50/60 to-card dark:from-blue-500/10 dark:via-sky-500/5">
          <div
            aria-hidden
            className="absolute -right-32 -top-32 size-96 rounded-full bg-primary/10 blur-3xl"
          />
          <div
            aria-hidden
            className="absolute -left-24 top-40 size-72 rounded-full bg-emerald-300/20 blur-3xl"
          />
          <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:py-24">
            <div className="space-y-6">
              <span className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1 text-xs font-semibold text-primary shadow-sm dark:bg-white/10">
                <Globe className="size-3.5" />
                SEO for people who aren&apos;t SEO experts
              </span>
              <h1 className="text-4xl font-bold leading-[1.1] tracking-tight text-balance sm:text-5xl">
                Get more visitors from{" "}
                <span className="text-primary">Google</span>
              </h1>
              <p className="max-w-lg text-lg text-muted-foreground">
                Check your website, fix what matters with an AI assistant, and
                see your real Google data in plain words.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <Link to="/sign-up" className={cn(primaryPill, "h-12 px-6")}>
                  Start free trial
                  <ArrowRight className="ml-1.5 size-4" />
                </Link>
                <Link to="/pricing" className={cn(outlinePill, "h-12 px-6")}>
                  See pricing
                </Link>
              </div>
              <p className="text-sm text-muted-foreground">{trialText}</p>
            </div>
            <ProductPreview />
          </div>
        </section>

        {/* Features */}
        <section
          id="features"
          className="mx-auto max-w-6xl scroll-mt-16 px-4 py-20 sm:px-6"
        >
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold tracking-tight">
              Everything you need to grow on Google
            </h2>
            <p className="mt-3 text-muted-foreground">
              One place for your check-up, your keywords and your fixes.
            </p>
          </div>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, tone, title, text }) => (
              <div
                key={title}
                className="rounded-2xl border border-border bg-card p-6 shadow-sm transition-shadow hover:shadow-md"
              >
                <span
                  className={cn(
                    "flex size-11 items-center justify-center rounded-xl",
                    NAV_TONE_CLASSES[tone],
                  )}
                >
                  <Icon className="size-5" />
                </span>
                <h3 className="mt-4 font-semibold">{title}</h3>
                <p className="mt-1.5 text-sm text-muted-foreground">{text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section className="bg-background">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <h2 className="text-center text-3xl font-bold tracking-tight">
              How it works
            </h2>
            <ol className="mt-12 grid gap-5 md:grid-cols-3">
              {STEPS.map((step, index) => (
                <li
                  key={step.title}
                  className="rounded-2xl border border-border bg-card p-6 shadow-sm"
                >
                  <span className="flex size-9 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                    {index + 1}
                  </span>
                  <h3 className="mt-4 font-semibold">{step.title}</h3>
                  <p className="mt-1.5 text-sm text-muted-foreground">
                    {step.text}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Call to action */}
        <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="rounded-3xl bg-gradient-to-r from-blue-50 via-sky-50 to-emerald-50 px-6 py-12 text-center dark:from-blue-500/10 dark:via-sky-500/5 dark:to-emerald-500/10">
            <h2 className="text-3xl font-bold tracking-tight">
              Start your free month
            </h2>
            <p className="mt-3 text-muted-foreground">{trialText}.</p>
            <Link to="/sign-up" className={cn(primaryPill, "mt-6 h-12 px-6")}>
              Start free trial
              <ArrowRight className="ml-1.5 size-4" />
            </Link>
          </div>
        </section>
      </MarketingLayout>
    </>
  );
}

/** A drawing of the check-up screen, labelled as an example: no real data. */
function ProductPreview() {
  return (
    <div className="relative" aria-label="Example of a website check-up">
      <div className="rounded-3xl border border-white/70 bg-white/90 p-5 shadow-xl shadow-primary/10 backdrop-blur dark:border-white/10 dark:bg-white/5">
        <div className="flex items-center justify-between">
          <div className="flex gap-1.5" aria-hidden>
            <span className="size-2.5 rounded-full bg-rose-300" />
            <span className="size-2.5 rounded-full bg-amber-300" />
            <span className="size-2.5 rounded-full bg-emerald-300" />
          </div>
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
            Example
          </span>
        </div>
        <div className="mt-5 flex items-center gap-4">
          <div className="flex size-20 shrink-0 items-center justify-center rounded-full border-[6px] border-emerald-400 text-2xl font-bold text-emerald-600">
            86
          </div>
          <div>
            <p className="font-semibold">3 things to fix</p>
            <p className="text-sm text-muted-foreground">
              The most important fixes come first.
            </p>
          </div>
        </div>
        <ul className="mt-5 space-y-2.5">
          {(
            [
              ["Fix first", "Some pages have no description", "rose"],
              ["Worth fixing", "Page titles are too long", "amber"],
              ["Nice to have", "Images are missing alt text", "sky"],
            ] as const
          ).map(([level, text, tone]) => (
            <li
              key={text}
              className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5 text-sm"
            >
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                  NAV_TONE_CLASSES[tone],
                )}
              >
                {level}
              </span>
              <span className="min-w-0 flex-1 truncate">{text}</span>
              <Check className="size-4 text-muted-foreground/40" />
            </li>
          ))}
        </ul>
      </div>
      <div className="absolute -bottom-5 -left-4 hidden items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3 text-sm shadow-lg sm:flex">
        <Bot className="size-4 text-primary" />
        <span className="font-medium">AI suggestion ready to review</span>
      </div>
    </div>
  );
}
