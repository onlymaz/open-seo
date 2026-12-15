import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Check, ChevronDown } from "lucide-react";
import { cn } from "cn";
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
          description="Pick what you need above and tap Start."
        />
      ) : (
        <section>
          <h2 className="mb-2 text-lg font-semibold">Your tasks</h2>
          <ul className="space-y-3">
            {runs.map((run) => (
              <RunRow
                key={run.id}
                projectId={projectId}
                run={run}
                open={run.id === expandedId}
                onToggle={() =>
                  setOpenRunId(run.id === expandedId ? "" : run.id)
                }
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

const TASKS = [
  {
    mode: "autonomous_full",
    label: "Improve my title and description",
    text: "Checks your page and writes a better title and description for Google.",
  },
  {
    mode: "ctr_striking_distance",
    label: "Help me reach page one",
    text: "Finds searches where you're close to the top and writes better titles for them. Needs Google connected.",
  },
  {
    mode: "blog_generation",
    label: "Write a blog post",
    text: "Drafts a post for you to finish before you use it.",
  },
  {
    mode: "audit",
    label: "Check my whole website",
    text: "Looks for broken links, errors and other problems on every page.",
  },
] as const;

type MissionMode = (typeof TASKS)[number]["mode"];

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
  const [keyword, setKeyword] = useState("");
  const value = url ?? (domain ? `https://${domain}` : "");

  const start = useMutation({
    mutationFn: () =>
      startAgencyRun({
        data: {
          projectId,
          url: value,
          maxPages,
          missionType,
          focusKeyword: keyword.trim() || undefined,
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
      className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-5 max-md:border-0"
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim()) start.mutate();
      }}
    >
      <div>
        <h2 className="text-lg font-semibold">What should it do?</h2>
        <p className="text-sm text-muted-foreground">
          Nothing changes on your website until you say yes.
        </p>
      </div>

      <div
        role="radiogroup"
        aria-label="Task"
        className="divide-y divide-border overflow-hidden rounded-2xl border border-border"
      >
        {TASKS.map((task) => {
          const selected = missionType === task.mode;
          return (
            <button
              key={task.mode}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setMissionType(task.mode)}
              className={cn(
                "flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors active:bg-foreground/5",
                selected && "bg-primary/6",
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-base font-medium">
                  {task.label}
                </span>
                <span className="mt-0.5 block text-sm text-muted-foreground">
                  {task.text}
                </span>
              </span>
              <Check
                aria-hidden
                className={cn(
                  "size-6 shrink-0 text-primary",
                  !selected && "invisible",
                )}
                strokeWidth={2.5}
              />
            </button>
          );
        })}
      </div>

      {missionType === "audit" ? null : (
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium" htmlFor="agency-goal">
            What do people type into Google to find you?{" "}
            <span className="font-normal text-muted-foreground">
              (optional)
            </span>
          </label>
          <Input
            id="agency-goal"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="e.g. wedding photographer in Dublin"
          />
        </div>
      )}

      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Your website</span>
        <Input
          value={value}
          inputMode="url"
          autoCapitalize="none"
          onChange={(event) => setUrl(event.target.value)}
          placeholder="yourwebsite.com"
        />
      </label>
      {missionType === "audit" ? (
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">How many pages at most?</span>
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
        className="sm:self-start"
        disabled={start.isPending || !value.trim()}
      >
        {start.isPending ? "Starting…" : "Start"}
      </Button>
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
  return (
    <li className="rounded-2xl border border-border bg-card max-md:border-0">
      <button
        type="button"
        className="flex w-full items-center gap-3 p-4 text-left"
        onClick={onToggle}
        aria-expanded={open}
      >
        <span className="min-w-0 flex-1 space-y-1">
          <span className="block truncate font-medium">
            {run.targetUrl.replace(/^https?:\/\/|\/$/g, "")}
          </span>
          <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Badge variant={status.variant}>{status.label}</Badge>
            {formatRelativeTime(run.createdAt)}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "size-5 shrink-0 text-muted-foreground transition-transform",
            open && "rotate-180",
          )}
          aria-hidden
        />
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
