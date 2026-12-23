import { Link } from "@tanstack/react-router";
import type { LinkProps } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { ArrowRight, HeartPulse, Link2, Search, Sparkles } from "lucide-react";
import { Button } from "@/client/components/ui/button";
import { SUPPORT_EMAIL } from "@/client/lib/support";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { TEAM_PLAN_SEAT_PRICE_EUR } from "@/shared/billing";

/**
 * Stands in for a page whose data comes from an external search data provider
 * when no key is set: it says what the page needs in plain words and points to
 * the features that work right now, instead of an empty page or a red error.
 */
export function PaidDataPage({
  title,
  projectId,
  needsPlan,
}: {
  title: string;
  projectId: string;
  needsPlan: boolean;
}) {
  // Hosted customers can't add keys (the operator's key serves everyone), so
  // they get the support address; self-hosted admins add their own key.
  const hosted = isHostedClientAuthMode();
  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 md:px-6 md:py-12">
      <div className="rounded-2xl border border-border bg-card p-6 shadow-sm md:p-10">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-foreground">
          <Sparkles className="size-3.5" />
          Live search data
        </span>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">
          {needsPlan
            ? `${title} is part of the Team plan`
            : `${title} isn't switched on yet`}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          {needsPlan
            ? `Try every feature free for a month, then €${String(TEAM_PLAN_SEAT_PRICE_EUR)} per user per month. A card is needed to start. These work right now, for free:`
            : "This page uses live Google search data, which hasn't been connected to this workspace. These work right now, for free:"}
        </p>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <FreeFeatureCard
            icon={HeartPulse}
            tone="bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300"
            title="Website check-up"
            description="A health score and a fix list for your site."
            link={{ to: "/p/$projectId/checkup", params: { projectId } }}
          />
          <FreeFeatureCard
            icon={Search}
            tone="bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
            title="Your Google keywords"
            description="Clicks and positions from Google Search Console."
            link={{
              to: "/p/$projectId/search-performance",
              params: { projectId },
            }}
          />
          <FreeFeatureCard
            icon={Link2}
            tone="bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
            title="Backlinks"
            description="Import the links Bing and your own lists know about."
            link={{ to: "/p/$projectId/backlinks", params: { projectId } }}
          />
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-2">
          {needsPlan ? (
            <Button nativeButton={false} render={<Link to="/plans" />}>
              Start free month
            </Button>
          ) : null}
          <Button
            variant={needsPlan ? "outline" : "default"}
            nativeButton={false}
            render={<Link to="/p/$projectId/checkup" params={{ projectId }} />}
          >
            Run a free check-up
            <ArrowRight className="size-4" />
          </Button>
          {needsPlan ? null : hosted ? (
            <Button
              variant="outline"
              nativeButton={false}
              render={<a href={`mailto:${SUPPORT_EMAIL}`} />}
            >
              Ask us to switch it on
            </Button>
          ) : (
            <Button
              variant="outline"
              nativeButton={false}
              render={<Link to="/settings/providers" />}
            >
              Add a data key
            </Button>
          )}
        </div>
        {hosted || needsPlan ? null : (
          <p className="mt-3 text-xs text-muted-foreground">
            An admin adds an optional search data provider key once in Settings
            → Data &amp; Keys, and it works for everyone in the workspace.
          </p>
        )}
      </div>
    </div>
  );
}

function FreeFeatureCard({
  icon: Icon,
  tone,
  title,
  description,
  link,
}: {
  icon: LucideIcon;
  tone: string;
  title: string;
  description: string;
  link: LinkProps;
}) {
  return (
    <Link
      {...link}
      className={`group flex flex-col gap-2 rounded-xl p-4 transition-transform hover:-translate-y-0.5 ${tone}`}
    >
      <Icon className="size-5" />
      <span className="text-sm font-semibold">{title}</span>
      <span className="text-xs leading-relaxed opacity-80">{description}</span>
    </Link>
  );
}
