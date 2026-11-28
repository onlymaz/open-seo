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
                Pipeline status
              </span>
            </div>
            <h1 className="text-xl font-medium tracking-tight text-foreground">
              Autonomous agent runs
            </h1>
            <p className="max-w-2xl text-sm text-muted-foreground leading-relaxed">
              Perceives technical health and search queries, drafts ranking
              optimizations, validates against Google guidelines, and deploys
              approved fixes over SSH.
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
          fallback="Could not load agency runs"
          onRetry={() => void runsQuery.refetch()}
          isRetrying={runsQuery.isFetching}
        />
      ) : runs.length === 0 ? (
        <EmptyState
          icon={Bot}
          title="No agency runs yet"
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
    ? `Optimize ${domain} for core organic keywords and technical SEO`
    : "Audit core pages, meta tags, and high-intent keywords";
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
            Autonomous SEO Command Center
          </h3>
          <p className="text-xs text-muted-foreground">
            Configure mission parameters and dispatch autonomous AI SEO
            specialists.
          </p>
        </div>
        <Badge variant="outline" className="border-primary/30 text-primary">
          Mission Control
        </Badge>
      </div>

      {/* Goal Input Field */}
      <div className="flex flex-col gap-1.5">
        <label
          className="font-medium text-xs text-foreground"
          htmlFor="agency-goal"
        >
          Primary SEO Objective / Target Keyword Goal
        </label>
        <Input
          id="agency-goal"
          value={goal}
          onChange={(event) => setGoal(event.target.value)}
          placeholder="e.g. Rank #1 on Google for text humanizer"
          className="bg-background/80 text-sm"
        />
        <span className="text-[11px] text-muted-foreground">
          Autonomous agents will optimize on-page signals, compare SERP
          competitors, and align Title/Meta to this goal.
        </span>
      </div>

      {/* Mission Mode Selector */}
      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          Mission mode
        </span>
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
                <span>Full Autonomous Mission</span>
                <Badge variant="outline" size="sm">
                  All-in-one
                </Badge>
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Competitors + On-Page Crawl + Search Console Striking Distance
                optimization.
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
                <span>Keyword-to-Blog Publisher</span>
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Searches competitor search gaps, drafts 1,200+ word SEO blog
                with Schema &amp; CTAs, and publishes live.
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
                Competitor Ranking Gap Analysis
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Reverse-engineers top-ranking SERP competitors to uncover
                content & keyword gaps.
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
                Search Console Striking Distance
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Mines GSC queries in positions 4–20 and writes high-converting
                CTR title & meta tags.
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
                Technical Health Crawl
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Comprehensive site crawl for technical defects, canonicals,
                status codes, and structural health.
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* Target URL and Controls */}
      <div className="flex flex-wrap items-end gap-3 pt-1">
        <label className="flex min-w-64 flex-1 flex-col gap-1 text-sm">
          <span className="font-medium text-xs">Target Website URL</span>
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
          {start.isPending ? "Launching Mission…" : "Launch Autonomous Mission"}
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
