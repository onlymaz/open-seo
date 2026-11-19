import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Download,
  LineChart,
  Loader2,
  RefreshCw,
  Search,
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
    <section className="rounded-3xl border border-primary/20 bg-primary/5 px-6 py-10 text-center">
      <h2 className="text-2xl font-semibold">Is your website easy to find on Google?</h2>
      <p className="mx-auto mt-2 max-w-xl text-muted-foreground">
        A free check of up to {CHECK_PAGES} pages. It takes about 2 minutes, and nothing on
        your website is changed.
      </p>
      <form
        className="mx-auto mt-6 flex max-w-xl flex-col gap-2 sm:flex-row"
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
          // The check-up follows the project's own site; another site belongs
          // in its own project (project switcher, top left).
          readOnly={Boolean(defaultSite)}
          className="h-12 rounded-full bg-background px-5 text-base"
        />
        <Button type="submit" size="lg" className="rounded-full" disabled={pending}>
          <Search />
          {pending ? "Starting…" : "Check my site"}
        </Button>
      </form>
    </section>
  );
}

function RunningCard({ running }: { running: NonNullable<CheckupView["running"]> }) {
  const total = Math.max(running.pagesTotal, 1);
  const percent = Math.min(100, Math.round((running.pagesCrawled / total) * 100));
  return (
    <section className="rounded-3xl border border-primary/20 bg-primary/5 p-6">
      <div className="flex items-center gap-3">
        <Loader2 className="size-5 animate-spin text-primary" />
        <h2 className="text-lg font-semibold">Checking your website…</h2>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        {running.pagesCrawled} of about {running.pagesTotal} pages checked. You can leave
        this page; the results will be here.
      </p>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-primary/15">
        <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${percent}%` }} />
      </div>
    </section>
  );
}

const RING_TONE = {
  success: "bg-success/15 text-success",
  info: "bg-info/15 text-info",
  warning: "bg-warning/20 text-warning-foreground dark:text-warning",
  danger: "bg-destructive/15 text-destructive",
} as const;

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
  const checkedOn = new Date(latest.completedAt ?? latest.startedAt).toLocaleDateString();

  return (
    <>
      <section className="flex flex-wrap items-center gap-5 rounded-3xl border bg-card p-6">
        <div
          className={`flex size-24 shrink-0 items-center justify-center rounded-full text-3xl font-semibold ${RING_TONE[verdict.tone]}`}
          aria-label={`Score ${score} out of 100`}
        >
          {score}
        </div>
        <div className="min-w-56 flex-1">
          <h2 className="text-xl font-semibold">{verdict.label}</h2>
          <p className="text-sm text-muted-foreground">
            {problems.length === 0
              ? "We found nothing to fix."
              : `${problems.length} thing${problems.length === 1 ? "" : "s"} to fix, most important first.`}{" "}
            We checked {latest.pagesCrawled} pages on {checkedOn}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="rounded-full" onClick={onCheckAgain} disabled={checking}>
            <RefreshCw className={checking ? "animate-spin" : undefined} />
            {checking ? "Checking…" : "Check again"}
          </Button>
          <Button
            variant="outline"
            className="rounded-full"
            onClick={() => downloadCheckupReport(checkup)}
          >
            <Download />
            Download report
          </Button>
        </div>
      </section>

      <ProgressSinceLastCheck checkup={checkup} />

      {problems.length > 0 ? (
        <ul className="space-y-3">
          {problems.map((issue) => (
            <CheckupIssueCard key={issue.issueType} issue={issue} />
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
          {notes.map((note) => plainHeadline(note.issueType, note.count)).join(". ")}.
        </p>
      ) : null}

      <AutopilotCard projectId={projectId} />

      <NextSteps projectId={projectId} />
    </>
  );
}

function ProgressSinceLastCheck({ checkup }: { checkup: CheckupView }) {
  if (!checkup.previous) return null;
  const progress = compareChecks(checkup.previous.groups, checkup.issues);
  const lines = [
    progress.fixed.length > 0 && `${progress.fixed.length} problem${progress.fixed.length === 1 ? "" : "s"} fixed`,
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
    <section className="grid gap-3 sm:grid-cols-2">
      <Link
        to="/p/$projectId/settings/integrations"
        params={{ projectId }}
        className="group rounded-2xl border bg-card p-5 transition-colors hover:border-primary/40"
      >
        <LineChart className="mb-2 size-5 text-primary" />
        <p className="font-medium">See how many people find you on Google</p>
        <p className="text-sm text-muted-foreground">
          Connect Google Search Console (free) to see your clicks and what people search.
        </p>
      </Link>
      <Link
        to="/p/$projectId/agency"
        params={{ projectId }}
        className="group rounded-2xl border bg-card p-5 transition-colors hover:border-primary/40"
      >
        <Bot className="mb-2 size-5 text-primary" />
        <p className="font-medium">Let the AI agency review it</p>
        <p className="text-sm text-muted-foreground">
          It double-checks every finding against your pages and asks for your approval.
        </p>
      </Link>
      <Link
        to="/p/$projectId"
        params={{ projectId }}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground sm:col-span-2"
      >
        Advanced tools for SEO experts <ArrowRight className="size-3.5" />
      </Link>
    </section>
  );
}
