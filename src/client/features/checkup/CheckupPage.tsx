/* eslint-disable max-lines -- the check-up page: form, progress and the findings it explains */
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Download,
  Globe,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { QueryError } from "@/client/components/QueryState";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { Skeleton } from "@/client/components/ui/skeleton";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { startAudit } from "@/serverFunctions/audit";
import { getCheckup, type CheckupView } from "@/serverFunctions/checkup";
import {
  checkupScore,
  compareChecks,
  isCheckNote,
  plainHeadline,
  scoreVerdict,
  sortForAction,
} from "@/shared/checkup";
import { AutopilotCard } from "./AutopilotCard";
import { CheckupIssueCard } from "./CheckupIssueCard";
import { GoogleResultsCard } from "./GoogleResultsCard";
import { downloadCheckupReport } from "./checkup-report";

const CHECK_PAGES = 50;

function toUrl(value: string): string {
  const trimmed = value.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function useStartCheck(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (site: string) =>
      startAudit({
        data: {
          projectId,
          startUrl: toUrl(site),
          maxPages: CHECK_PAGES,
          lighthouseStrategy: "none",
          renderJavaScript: false,
        },
      }),
    onSuccess: () => {
      toast.success("Checking your website. This takes about 2 minutes.");
      void queryClient.invalidateQueries({ queryKey: ["checkup", projectId] });
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });
}

export function CheckupPage({ projectId }: { projectId: string }) {
  const query = useQuery({
    queryKey: ["checkup", projectId],
    queryFn: () => getCheckup({ data: { projectId } }),
    refetchInterval: (q) => (q.state.data?.running ? 4000 : false),
  });
  const start = useStartCheck(projectId);

  if (query.isPending) return <Skeleton className="h-72 rounded-2xl" />;
  if (query.isError) {
    return (
      <QueryError
        error={query.error}
        fallback="Couldn't load your check-up"
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  }

  const checkup = query.data;
  const site = checkup.domain ?? checkup.latest?.startUrl ?? "";

  return (
    <div className="space-y-6">
      {checkup.running ? (
        <RunningCard running={checkup.running} />
      ) : !checkup.latest ? (
        <StartCard
          defaultSite={site}
          pending={start.isPending}
          onStart={(value) => start.mutate(value)}
        />
      ) : null}

      {checkup.latest ? (
        <Results
          projectId={projectId}
          checkup={checkup}
          checking={Boolean(checkup.running) || start.isPending}
          onCheckAgain={() => start.mutate(site || checkup.latest!.startUrl)}
        />
      ) : null}
    </div>
  );
}

/** Green for a healthy site, blue for good, amber and red as it slips. */
function scoreTone(score: number) {
  if (score >= 90)
    return {
      stroke: "#16a34a",
      text: "text-green-700 dark:text-green-300",
      tint: "bg-green-50 dark:bg-green-500/10",
    };
  if (score >= 70)
    return {
      stroke: "#1463ff",
      text: "text-blue-700 dark:text-blue-300",
      tint: "bg-blue-50 dark:bg-blue-500/10",
    };
  if (score >= 50)
    return {
      stroke: "#e5a93b",
      text: "text-amber-700 dark:text-amber-300",
      tint: "bg-amber-50 dark:bg-amber-500/10",
    };
  return {
    stroke: "#e5484d",
    text: "text-red-700 dark:text-red-300",
    tint: "bg-red-50 dark:bg-red-500/10",
  };
}

function ScoreRadialGauge({ score }: { score: number }) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (score / 100) * circumference;
  const colorScheme = scoreTone(score);

  return (
    <div
      className={`relative flex size-28 shrink-0 items-center justify-center rounded-2xl p-2 ${colorScheme.tint}`}
    >
      <svg className="size-full -rotate-90" viewBox="0 0 100 100">
        <circle
          cx="50"
          cy="50"
          r={radius}
          stroke="currentColor"
          strokeWidth="8"
          fill="transparent"
          className="text-white/80 dark:text-white/10"
        />
        <circle
          cx="50"
          cy="50"
          r={radius}
          stroke={colorScheme.stroke}
          strokeWidth="8"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          strokeLinecap="round"
          fill="transparent"
          className="transition-[stroke-dashoffset] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span
          className={`text-3xl font-semibold tracking-tight tabular-nums ${colorScheme.text}`}
        >
          {score}
        </span>
        <span className="text-xs text-muted-foreground">/ 100</span>
      </div>
    </div>
  );
}

function StartCard({
  defaultSite,
  pending,
  onStart,
}: {
  defaultSite: string;
  pending: boolean;
  onStart: (site: string) => void;
}) {
  const [site, setSite] = useState(defaultSite);
  return (
    <section className="rounded-xl border border-border bg-card px-6 py-10 text-center">
      <div className="mx-auto max-w-xl">
        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground">
          <Search className="size-5" />
        </div>
        <h2 className="text-2xl font-medium tracking-tight text-foreground">
          Is your website easy to find on Google?
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          A free crawl of up to {CHECK_PAGES} pages. Takes about 2 minutes and
          changes nothing on your site.
        </p>
        <form
          className="mt-6 flex flex-col gap-3 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault();
            if (site.trim()) onStart(site);
          }}
        >
          <Input
            value={site}
            onChange={(event) => setSite(event.target.value)}
            placeholder="yourwebsite.com"
            aria-label="Your website address"
            readOnly={Boolean(defaultSite)}
            className="h-11 rounded-lg bg-background px-4 text-sm"
          />
          <Button type="submit" size="lg" disabled={pending}>
            <Search />
            {pending ? "Auditing site…" : "Start SEO audit"}
          </Button>
        </form>
      </div>
    </section>
  );
}

function RunningCard({
  running,
}: {
  running: NonNullable<CheckupView["running"]>;
}) {
  const total = Math.max(running.pagesTotal, 1);
  const percent = Math.min(
    100,
    Math.round((running.pagesCrawled / total) * 100),
  );
  return (
    <section className="rounded-xl border border-border bg-card p-6">
      <div className="flex items-center gap-3">
        <div className="flex size-9 items-center justify-center rounded-xl bg-accent text-accent-foreground">
          <Loader2 className="size-5 animate-spin" />
        </div>
        <div>
          <h2 className="text-base font-medium text-foreground">
            Site check-up running…
          </h2>
          <p className="text-xs text-muted-foreground">
            {running.pagesCrawled} of about {running.pagesTotal} pages checked.
            Results persist if you navigate away.
          </p>
        </div>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <div className="h-2 flex-1 overflow-hidden rounded-full bg-accent">
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-300"
            style={{ width: `${percent}%` }}
          />
        </div>
        <span className="text-xs font-medium text-foreground tabular-nums">
          {percent}%
        </span>
      </div>
    </section>
  );
}

function Results({
  projectId,
  checkup,
  checking,
  onCheckAgain,
}: {
  projectId: string;
  checkup: CheckupView;
  checking: boolean;
  onCheckAgain: () => void;
}) {
  const latest = checkup.latest!;
  const problems = sortForAction(
    checkup.issues.filter((issue) => !isCheckNote(issue.issueType)),
  );
  const notes = checkup.issues.filter((issue) => isCheckNote(issue.issueType));
  const score = checkupScore(problems, latest.pagesCrawled);
  const verdict = scoreVerdict(score);
  const tone = scoreTone(score);
  const checkedOn = new Date(
    latest.completedAt ?? latest.startedAt,
  ).toLocaleDateString();

  return (
    <>
      <section className="rounded-2xl border border-border bg-card p-6 shadow-sm">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
            <ScoreRadialGauge score={score} />
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${tone.tint} ${tone.text}`}
                >
                  {verdict.label}
                </span>
                <span className="text-xs text-muted-foreground">
                  Checked {checkedOn}
                </span>
              </div>
              <h2 className="text-2xl font-medium tracking-tight text-foreground">
                {problems.length === 0
                  ? "No technical issues found"
                  : `${problems.length} issue${problems.length === 1 ? "" : "s"} requiring action`}
              </h2>
              <p className="max-w-xl text-sm text-muted-foreground">
                {problems.length === 0
                  ? `Full audit of ${latest.pagesCrawled} pages completed with no search blockers detected.`
                  : `Analyzed ${latest.pagesCrawled} live pages, ranked by search impact.`}
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <div className="flex items-center gap-1.5 rounded-full px-3 py-1 text-xs bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                  <Globe className="size-3.5" />
                  <span className="opacity-80">Scanned:</span>
                  <span className="font-semibold tabular-nums">
                    {latest.pagesCrawled} pages
                  </span>
                </div>
                <div className="flex items-center gap-1.5 rounded-full px-3 py-1 text-xs bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-300">
                  <ShieldCheck className="size-3.5" />
                  <span className="opacity-80">Passed:</span>
                  <span className="font-semibold tabular-nums">
                    {Math.max(0, latest.pagesCrawled - problems.length)} checks
                  </span>
                </div>
                <div
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs ${problems.length > 0 ? "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300" : "bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-300"}`}
                >
                  <AlertTriangle className="size-3.5" />
                  <span className="opacity-80">Action items:</span>
                  <span className="font-semibold tabular-nums">
                    {problems.length}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap lg:flex-col lg:items-end">
            {problems.length > 0 ? (
              <Link
                to="/p/$projectId/agency"
                params={{ projectId }}
                className="w-full sm:w-auto"
              >
                <Button className="w-full sm:w-auto">
                  <Bot />
                  Fix with agent
                </Button>
              </Link>
            ) : null}
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <Button
                variant="outline"
                size="sm"
                onClick={onCheckAgain}
                disabled={checking}
              >
                <RefreshCw
                  className={`size-3.5 mr-1.5 ${checking ? "animate-spin" : ""}`}
                />
                {checking ? "Checking…" : "Run New Audit"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => downloadCheckupReport(checkup)}
              >
                <Download className="size-3.5 mr-1.5" />
                Export Report
              </Button>
            </div>
          </div>
        </div>
      </section>

      <ProgressSinceLastCheck checkup={checkup} />

      {problems.length > 0 ? (
        <ul className="space-y-3">
          {problems.map((issue) => (
            <CheckupIssueCard
              key={issue.issueType}
              issue={issue}
              projectId={projectId}
            />
          ))}
        </ul>
      ) : (
        <div className="flex items-center gap-3 rounded-2xl bg-success/10 p-5 text-success">
          <CheckCircle2 className="size-5" />
          Every page we checked passed. Check again after you change your site.
        </div>
      )}

      {notes.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          About this check:{" "}
          {notes
            .map((note) => plainHeadline(note.issueType, note.count))
            .join(". ")}
          .
        </p>
      ) : null}

      <GoogleResultsCard projectId={projectId} />

      <AutopilotCard projectId={projectId} />

      <NextSteps projectId={projectId} />
    </>
  );
}

function ProgressSinceLastCheck({ checkup }: { checkup: CheckupView }) {
  if (!checkup.previous) return null;
  const progress = compareChecks(checkup.previous.groups, checkup.issues);
  const lines = [
    progress.fixed.length > 0 &&
      `${progress.fixed.length} problem${progress.fixed.length === 1 ? "" : "s"} fixed`,
    progress.improved.length > 0 && `${progress.improved.length} improved`,
    progress.added.length > 0 && `${progress.added.length} new`,
    progress.worse.length > 0 && `${progress.worse.length} got worse`,
  ].filter(Boolean);
  return (
    <div className="rounded-2xl border border-success/20 bg-success/10 px-5 py-3 text-sm">
      <span className="font-medium">Since your last check: </span>
      {lines.length > 0 ? lines.join(", ") : "no change"}.
    </div>
  );
}

function NextSteps({ projectId }: { projectId: string }) {
  return (
    <section className="grid gap-3">
      <Link
        to="/p/$projectId/agency"
        params={{ projectId }}
        className="group rounded-2xl border bg-card p-5 transition-colors hover:border-primary/40"
      >
        <Bot className="mb-2 size-5 text-primary" />
        <p className="font-medium">Let the AI agency review it</p>
        <p className="text-sm text-muted-foreground">
          It double-checks every finding against your pages and asks for your
          approval.
        </p>
      </Link>
      <Link
        to="/p/$projectId"
        params={{ projectId }}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        Advanced tools for SEO experts <ArrowRight className="size-3.5" />
      </Link>
    </section>
  );
}
