import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Lightbulb,
  MousePointerClick,
  Eye,
  Trophy,
} from "lucide-react";
import type { ReactNode } from "react";
import { Skeleton } from "@/client/components/ui/skeleton";
import { GoogleSearchConsoleLogo } from "@/client/features/integrations/GoogleProductLogos";
import { GoogleConnectionCard } from "@/client/features/integrations/GoogleConnectionCard";
import { getSearchPerformanceReport } from "@/serverFunctions/searchPerformance";
import {
  countChange,
  googleHeadline,
  plainPosition,
  positionChange,
  quickWins,
  shortPage,
  type PlainChange,
} from "@/shared/google-results";

const CHANGE_TONE = {
  up: "text-success",
  down: "text-destructive",
  same: "text-muted-foreground",
} as const;

/** "How do people find you on Google?" for the Website check-up page. */
export function GoogleResultsCard({ projectId }: { projectId: string }) {
  const query = useQuery({
    queryKey: ["checkupGoogle", projectId],
    queryFn: () =>
      getSearchPerformanceReport({
        data: { projectId, dateRange: "last_28_days" },
      }),
    staleTime: 10 * 60_000,
    retry: false,
  });

  if (query.isPending) return <Skeleton className="h-56 rounded-3xl" />;
  if (query.isError) {
    return (
      <p className="rounded-2xl border bg-card p-5 text-sm text-muted-foreground">
        We couldn't load your Google results right now. Try again later.
      </p>
    );
  }

  const report = query.data;
  if (!report.connected) {
    return (
      <section className="space-y-2">
        <h2 className="text-lg font-semibold">
          How do people find you on Google?
        </h2>
        <p className="text-sm text-muted-foreground">
          Connect Google Search Console (free) to see how often Google shows
          your site and which searches are close to bringing you visitors.
        </p>
        <GoogleConnectionCard provider="gsc" projectId={projectId} />
      </section>
    );
  }

  const { totals, prevTotals } = report;
  const wins = quickWins(report.strikingDistance);

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-6">
      <div className="flex items-start gap-3">
        <GoogleSearchConsoleLogo className="mt-0.5 size-6 shrink-0" />
        <div>
          <h2 className="text-base font-medium text-foreground">
            Your Google Search performance
          </h2>
          <p className="text-xs text-muted-foreground">
            Last 28 days, compared with the 28 days before.{" "}
            {googleHeadline(totals, prevTotals)}
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat
          className="bg-primary/5"
          icon={<MousePointerClick className="size-4 text-primary" />}
          label="Visitors from Google"
          value={totals.clicks.toLocaleString()}
          change={countChange(totals.clicks, prevTotals.clicks)}
        />
        <Stat
          className="bg-info/5"
          icon={<Eye className="size-4 text-info" />}
          label="Google Impressions"
          value={totals.impressions.toLocaleString()}
          change={countChange(totals.impressions, prevTotals.impressions)}
        />
        <Stat
          className="bg-warning/10"
          icon={
            <Trophy className="size-4 text-warning-foreground dark:text-warning" />
          }
          label="Average Google position"
          value={plainPosition(totals.position)}
          change={positionChange(totals.position, prevTotals.position)}
        />
      </div>

      <QuickWins wins={wins} />

      <Link
        to="/p/$projectId/search-performance"
        params={{ projectId }}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
      >
        <span>Explore all Google search queries</span>{" "}
        <ArrowRight className="size-3.5" />
      </Link>
    </section>
  );
}

function Stat({
  className,
  icon,
  label,
  value,
  change,
}: {
  className: string;
  icon: ReactNode;
  label: string;
  value: string;
  change: PlainChange;
}) {
  return (
    <div
      className={`rounded-xl border border-border p-4 transition-colors duration-150 hover:border-foreground/20 ${className}`}
    >
      <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {icon}
        {label}
      </p>
      <p className="mt-1 text-2xl font-medium tracking-tight text-foreground tabular-nums">
        {value}
      </p>
      <p className={`mt-0.5 text-xs font-medium ${CHANGE_TONE[change.tone]}`}>
        {change.text}
      </p>
    </div>
  );
}

function QuickWins({ wins }: { wins: ReturnType<typeof quickWins> }) {
  if (wins.length === 0) {
    return (
      <p className="rounded-2xl bg-muted/50 p-4 text-sm text-muted-foreground">
        No quick wins yet: none of your pages are close to Google's first page.
        Fixing the problems above and adding helpful pages is the way to get
        there.
      </p>
    );
  }
  return (
    <div className="rounded-2xl border border-success/20 bg-success/5 p-4">
      <h3 className="flex items-center gap-2 font-medium">
        <Lightbulb className="size-4 text-success" />
        Quick wins: searches you almost win
      </h3>
      <p className="mt-0.5 text-sm text-muted-foreground">
        People search for these and Google already shows your page, just not
        high enough to get clicks. Use the exact phrase in the page title and
        first paragraph, and answer it clearly near the top.
      </p>
      <ol className="mt-3 space-y-2">
        {wins.map((win) => {
          const label = shortPage(win.page);
          const isHome = label === "your home page";
          return (
            <li
              key={win.query}
              className="rounded-xl bg-background p-3 text-sm"
            >
              <p className="font-medium">“{win.query}”</p>
              <p className="text-muted-foreground">
                {isHome ? "Your " : "Your page "}
                <a
                  href={win.page}
                  target="_blank"
                  rel="noreferrer"
                  className="text-primary hover:underline"
                >
                  {isHome ? "home page" : label}
                </a>{" "}
                is {win.where} (spot {win.position}), seen {win.impressions}{" "}
                time
                {win.impressions === 1 ? "" : "s"}.
              </p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
