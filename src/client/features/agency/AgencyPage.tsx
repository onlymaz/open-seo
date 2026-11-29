import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, ChevronDown, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { EmptyState } from "@/client/components/EmptyState";
import { QueryError } from "@/client/components/QueryState";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { Skeleton } from "@/client/components/ui/skeleton";
import { projectsQueryOptions } from "@/client/features/projects/projectQueries";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { formatRelativeTime } from "@/client/lib/relative-time";
import {
  listAgencyRuns,
  startAgencyRun,
  type AgencyRunView,
} from "@/serverFunctions/agency";
import { AgencyRunDetail } from "./AgencyRunDetail";
import { isRunActive, runStatusLabel } from "./agency-labels";

export function AgencyPage({ projectId }: { projectId: string }) {
  const runsQuery = useQuery({
    queryKey: ["agencyRuns", projectId],
    queryFn: () => listAgencyRuns({ data: { projectId } }),
  });
  const [openRunId, setOpenRunId] = useState<string | null>(null);
  const runs = runsQuery.data?.runs ?? [];
  // The newest run is open by default until the user picks another.
  const expandedId = openRunId ?? runs[0]?.id ?? null;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border bg-card p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="flex size-1.5 rounded-full bg-success" />
              <span className="font-mono text-xs text-muted-foreground">
                Status
              </span>
            </div>
            <h1 className="text-xl font-medium tracking-tight text-foreground">
              Your AI assistant
            </h1>
            <p className="max-w-2xl text-sm text-muted-foreground leading-relaxed">
              It reads your check-up and Google data, writes better titles and
              descriptions, checks them against Google&apos;s guidelines, and
              applies only the fixes you approve.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <div className="flex items-center gap-2.5 rounded-lg border border-border bg-secondary/50 px-3 py-2 text-xs">
              <Bot className="size-4 text-muted-foreground" />
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">Status</span>
                <span className="font-mono font-medium text-foreground">
                  Ready
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <StartRunForm projectId={projectId} onStarted={setOpenRunId} />

      {runsQuery.isPending ? (
        <Skeleton className="h-32" />
      ) : runsQuery.isError ? (
        <QueryError
          error={runsQuery.error}
          fallback="Couldn't load your tasks"
          onRetry={() => void runsQuery.refetch()}
          isRetrying={runsQuery.isFetching}
        />
      ) : runs.length === 0 ? (
        <EmptyState
          icon={Bot}
          title="No tasks yet"
          description="Start one above with your website's address."
        />
      ) : (
        <ul className="space-y-3">
          {runs.map((run) => (
            <RunRow
              key={run.id}
              projectId={projectId}
              run={run}
              open={run.id === expandedId}
              onToggle={() => setOpenRunId(run.id === expandedId ? "" : run.id)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

type MissionMode =
  | "autonomous_full"
  | "blog_generation"
  | "competitor_gap"
  | "ctr_striking_distance"
  | "audit";

function StartRunForm({
  projectId,
  onStarted,
}: {
  projectId: string;
  onStarted: (runId: string) => void;
}) {
  const queryClient = useQueryClient();
  const projectsQuery = useQuery(projectsQueryOptions());
  const domain = projectsQuery.data?.find((p) => p.id === projectId)?.domain;
  const [url, setUrl] = useState<string | null>(null);
  const [maxPages, setMaxPages] = useState(50);
  const [missionType, setMissionType] =
    useState<MissionMode>("autonomous_full");
  const defaultGoal = domain
    ? `Get more visitors to ${domain} from Google`
    : "Get more visitors from Google";
  const [goal, setGoal] = useState<string>(defaultGoal);
  const value = url ?? (domain ? `https://${domain}` : "");

  const start = useMutation({
    mutationFn: () =>
      startAgencyRun({
        data: {
          projectId,
          url: value,
          maxPages,
          missionType,
          goal: goal.trim() || undefined,
          objective: goal.trim() || undefined,
        },
      }),
    onSuccess: (result) => {
      toast.success(result.note);
      onStarted(result.snapshot.run.id);
      void queryClient.invalidateQueries({
        queryKey: ["agencyRuns", projectId],
      });
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });

  return (
    <form
      className="flex flex-col gap-5 rounded-xl border border-primary/20 bg-card p-5 shadow-sm"
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim()) start.mutate();
      }}
    >
      <div className="flex items-center justify-between border-b border-border/60 pb-3">
        <div>
          <h3 className="font-semibold text-base text-foreground">
            Give your assistant a task
          </h3>
          <p className="text-xs text-muted-foreground">
            Tell it what you want and pick a task. You approve every change
            before it goes live.
          </p>
        </div>
        <Badge variant="outline" className="border-primary/30 text-primary">
          AI
        </Badge>
      </div>

      {/* Goal Input Field */}
      <div className="flex flex-col gap-1.5">
        <label
          className="font-medium text-xs text-foreground"
          htmlFor="agency-goal"
        >
          What do you want to rank for?
        </label>
        <Input
          id="agency-goal"
          value={goal}
          onChange={(event) => setGoal(event.target.value)}
          placeholder="e.g. wedding photographer in Dublin"
          className="bg-background/80 text-sm"
        />
        <span className="text-[11px] text-muted-foreground">
          The assistant compares you with the sites that rank for it and
          suggests page titles and descriptions to match.
        </span>
      </div>

      {/* Mission Mode Selector */}
      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-muted-foreground">Task</span>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {/* 1. autonomous_full */}
          <button
            type="button"
            onClick={() => setMissionType("autonomous_full")}
            className={`flex items-start gap-3 rounded-lg border p-4 text-left transition-colors duration-150 ${
              missionType === "autonomous_full"
                ? "border-foreground/30 bg-secondary text-foreground"
                : "border-border text-muted-foreground hover:bg-secondary/50"
            }`}
          >
            <div className="mt-0.5 flex size-4 items-center justify-center rounded-full border border-primary">
              {missionType === "autonomous_full" && (
                <div className="size-2 rounded-full bg-primary" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-1.5 font-medium text-sm text-foreground">
                <span>Do everything</span>
                <Badge variant="outline" size="sm">
                  All-in-one
                </Badge>
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Checks your competitors, your pages and your Google keywords in
                one go.
              </div>
            </div>
          </button>

          {/* 2. blog_generation */}
          <button
            type="button"
            onClick={() => setMissionType("blog_generation")}
            className={`flex items-start gap-3 rounded-lg border p-4 text-left transition-colors duration-150 ${
              missionType === "blog_generation"
                ? "border-foreground/30 bg-secondary text-foreground"
                : "border-border text-muted-foreground hover:bg-secondary/50"
            }`}
          >
            <div className="mt-0.5 flex size-4 items-center justify-center rounded-full border border-primary">
              {missionType === "blog_generation" && (
                <div className="size-2 rounded-full bg-primary" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-1.5 font-medium text-sm text-foreground">
                <span>Write a blog post</span>
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Finds a topic your competitors rank for and drafts a 1,200+ word
                post for you to review.
              </div>
            </div>
          </button>

          {/* 2. competitor_gap */}
          <button
            type="button"
            onClick={() => setMissionType("competitor_gap")}
            className={`flex items-start gap-3 rounded-lg border p-4 text-left transition-colors duration-150 ${
              missionType === "competitor_gap"
                ? "border-foreground/30 bg-secondary text-foreground"
                : "border-border text-muted-foreground hover:bg-secondary/50"
            }`}
          >
            <div className="mt-0.5 flex size-4 items-center justify-center rounded-full border border-primary">
              {missionType === "competitor_gap" && (
                <div className="size-2 rounded-full bg-primary" />
              )}
            </div>
            <div>
              <div className="font-medium text-sm text-foreground">
                Compare with competitors
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Looks at the sites above you on Google and shows what they cover
                that you don&apos;t.
              </div>
            </div>
          </button>

          {/* 3. ctr_striking_distance */}
          <button
            type="button"
            onClick={() => setMissionType("ctr_striking_distance")}
            className={`flex items-start gap-3 rounded-lg border p-4 text-left transition-colors duration-150 ${
              missionType === "ctr_striking_distance"
                ? "border-foreground/30 bg-secondary text-foreground"
                : "border-border text-muted-foreground hover:bg-secondary/50"
            }`}
          >
            <div className="mt-0.5 flex size-4 items-center justify-center rounded-full border border-primary">
              {missionType === "ctr_striking_distance" && (
                <div className="size-2 rounded-full bg-primary" />
              )}
            </div>
            <div>
              <div className="font-medium text-sm text-foreground">
                Almost on page one
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Finds searches where you&apos;re just off the top spots and
                rewrites titles and descriptions to win more clicks.
              </div>
            </div>
          </button>

          {/* 4. audit */}
          <button
            type="button"
            onClick={() => setMissionType("audit")}
            className={`flex items-start gap-3 rounded-lg border p-4 text-left transition-colors duration-150 ${
              missionType === "audit"
                ? "border-foreground/30 bg-secondary text-foreground"
                : "border-border text-muted-foreground hover:bg-secondary/50"
            }`}
          >
            <div className="mt-0.5 flex size-4 items-center justify-center rounded-full border border-primary">
              {missionType === "audit" && (
                <div className="size-2 rounded-full bg-primary" />
              )}
            </div>
            <div>
              <div className="font-medium text-sm text-foreground">
                Site health check
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Checks every page for broken links, errors and other problems
                that hold it back on Google.
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* Target URL and Controls */}
      <div className="flex flex-wrap items-end gap-3 pt-1">
        <label className="flex min-w-64 flex-1 flex-col gap-1 text-sm">
          <span className="font-medium text-xs">Your website</span>
          <Input
            value={value}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://example.com"
          />
        </label>
        {missionType === "audit" || missionType === "autonomous_full" ? (
          <label className="flex w-32 flex-col gap-1 text-sm">
            <span className="font-medium text-xs">Max pages</span>
            <Input
              type="number"
              min={10}
              max={200}
              value={maxPages}
              onChange={(event) =>
                setMaxPages(
                  Math.min(200, Math.max(10, Number(event.target.value) || 10)),
                )
              }
            />
          </label>
        ) : null}
        <Button
          type="submit"
          size="lg"
          className="h-10 px-5 font-semibold shadow-xs"
          disabled={start.isPending || !value.trim()}
        >
          {start.isPending ? "Starting…" : "Start task"}
        </Button>
      </div>
    </form>
  );
}

function RunRow({
  projectId,
  run,
  open,
  onToggle,
}: {
  projectId: string;
  run: AgencyRunView;
  open: boolean;
  onToggle: () => void;
}) {
  const status = runStatusLabel(run);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <li className="rounded-lg border border-border bg-card">
      <button
        type="button"
        className="flex w-full flex-wrap items-center gap-3 p-4 text-left"
        onClick={onToggle}
        aria-expanded={open}
      >
        <Chevron className="size-4 text-muted-foreground" />
        <span className="font-medium">{run.targetUrl}</span>
        <Badge variant={status.variant}>{status.label}</Badge>
        <span className="ml-auto text-xs text-muted-foreground">
          {formatRelativeTime(run.createdAt)}
        </span>
      </button>
      {open ? (
        <div className="border-t border-border p-4">
          <AgencyRunDetail
            projectId={projectId}
            runId={run.id}
            initiallyActive={isRunActive(run.status)}
          />
        </div>
      ) : null}
    </li>
  );
}
