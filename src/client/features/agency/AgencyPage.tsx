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
      <p className="max-w-3xl text-sm text-muted-foreground">
        Give the agency a website. It crawls the site, checks every finding
        against the crawl, rejects anything it can&apos;t back up, and then
        waits for you to approve. It never publishes, edits your site, or sends
        messages. This uses no paid services.
      </p>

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
              onToggle={() =>
                setOpenRunId(run.id === expandedId ? "" : run.id)
              }
            />
          ))}
        </ul>
      )}
    </div>
  );
}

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
  const value = url ?? (domain ? `https://${domain}` : "");

  const start = useMutation({
    mutationFn: () =>
      startAgencyRun({ data: { projectId, url: value, maxPages } }),
    onSuccess: (result) => {
      toast.success(result.note);
      onStarted(result.snapshot.run.id);
      void queryClient.invalidateQueries({ queryKey: ["agencyRuns", projectId] });
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });

  return (
    <form
      className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim()) start.mutate();
      }}
    >
      <label className="flex min-w-64 flex-1 flex-col gap-1 text-sm">
        <span className="font-medium">Website</span>
        <Input
          value={value}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://example.com"
        />
      </label>
      <label className="flex w-32 flex-col gap-1 text-sm">
        <span className="font-medium">Max pages</span>
        <Input
          type="number"
          min={10}
          max={200}
          value={maxPages}
          onChange={(event) =>
            setMaxPages(Math.min(200, Math.max(10, Number(event.target.value) || 10)))
          }
        />
      </label>
      <Button type="submit" disabled={start.isPending || !value.trim()}>
        {start.isPending ? "Starting…" : "Start agency run"}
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
