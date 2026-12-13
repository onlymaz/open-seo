import { useMutation } from "@tanstack/react-query";
import { CircleCheck, CircleX, ExternalLink, ShieldCheck } from "lucide-react";
import type { z } from "zod";
import { cn } from "cn";
import { Button } from "@/client/components/ui/button";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { checkSearchPerformanceAccuracy } from "@/serverFunctions/searchPerformance";
import type { searchPerformanceInputSchema } from "@/types/schemas/search-performance";

type CheckInput = z.infer<typeof searchPerformanceInputSchema>;

const LABELS = {
  clicks: "Clicks",
  impressions: "Times shown (impressions)",
  position: "Average position",
} as const;

function format(metric: keyof typeof LABELS, value: number) {
  return metric === "position"
    ? value.toFixed(1)
    : value.toLocaleString("en-US");
}

/** Search Console's own Performance report for the same property and dates. */
function searchConsoleUrl(siteUrl: string, startDate: string, endDate: string) {
  const params = new URLSearchParams({
    resource_id: siteUrl,
    start_date: startDate.replaceAll("-", ""),
    end_date: endDate.replaceAll("-", ""),
  });
  return `https://search.google.com/search-console/performance/search-analytics?${params.toString()}`;
}

/**
 * Puts the totals this page shows next to Google's own aggregate for the same
 * property, dates and filters, so anyone can see the numbers are Google's.
 * Runs on click: it is a second request to Google, not part of the page load.
 */
export function AccuracyCheckCard({ input }: { input: CheckInput }) {
  const check = useMutation({
    mutationFn: () => checkSearchPerformanceAccuracy({ data: input }),
  });
  const result = check.data;

  return (
    <section className="rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300">
            <ShieldCheck className="size-5" />
          </span>
          <div>
            <h2 className="font-semibold">
              Check these numbers against Google
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Asks Google Search Console for its own totals for the same dates
              and filters, and compares them with what this page shows.
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={check.isPending}
          onClick={() => check.mutate()}
        >
          {check.isPending ? "Checking…" : result ? "Check again" : "Run check"}
        </Button>
      </div>

      {check.isError ? (
        <p className="mt-4 text-sm text-destructive">
          {getStandardErrorMessage(check.error)}
        </p>
      ) : null}

      {result && !result.connected ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Connect Google Search Console first.
        </p>
      ) : null}

      {result?.connected ? (
        <div className="mt-4 space-y-3">
          <p
            className={cn(
              "flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium",
              result.allMatch
                ? "bg-green-50 text-green-800 dark:bg-green-500/15 dark:text-green-200"
                : "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200",
            )}
          >
            {result.allMatch ? (
              <CircleCheck className="size-4" />
            ) : (
              <CircleX className="size-4" />
            )}
            {result.allMatch
              ? "Every number matches Google Search Console."
              : "Some numbers differ from Google Search Console."}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Number</th>
                  <th className="py-2 pr-3 text-right font-medium">
                    This page
                  </th>
                  <th className="py-2 pr-3 text-right font-medium">Google</th>
                  <th className="py-2 font-medium" />
                </tr>
              </thead>
              <tbody>
                {result.metrics.map((row) => (
                  <tr key={row.metric} className="border-b border-border/60">
                    <td className="py-2 pr-3">{LABELS[row.metric]}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {format(row.metric, row.app)}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {format(row.metric, row.google)}
                    </td>
                    <td className="py-2 text-right">
                      {row.matches ? (
                        <span className="text-xs font-medium text-green-700 dark:text-green-300">
                          Matches
                        </span>
                      ) : (
                        <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
                          Differs
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.allMatch ? null : (
            <p className="text-xs text-muted-foreground">
              Google is still finalising the last 2–3 days, so small gaps can
              appear there. Check again tomorrow, or compare in Search Console.
            </p>
          )}
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span>
              {result.siteUrl} · {result.range.startDate} to{" "}
              {result.range.endDate} · {result.searchType} search
            </span>
            <a
              href={searchConsoleUrl(
                result.siteUrl,
                result.range.startDate,
                result.range.endDate,
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
            >
              Open the same report in Search Console
              <ExternalLink className="size-3" />
            </a>
          </p>
        </div>
      ) : null}
    </section>
  );
}
