import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, Loader2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { QueryError } from "@/client/components/QueryState";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import { Skeleton } from "@/client/components/ui/skeleton";
import { Textarea } from "@/client/components/ui/textarea";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  decideAgencyRun,
  getAgencyRun,
  tickAgencyRun,
  type AgencySnapshotView,
} from "@/serverFunctions/agency";
import { TASK_LABELS, isRunActive } from "./agency-labels";

const POLL_MS = 10_000;

/**
 * One run in full. While the run is active, each refresh advances it by one
 * step (the same safe tick the scheduler uses), so the page moves the run
 * forward on its own while it is open.
 */
export function AgencyRunDetail({
  projectId,
  runId,
  initiallyActive,
}: {
  projectId: string;
  runId: string;
  initiallyActive: boolean;
}) {
  const queryClient = useQueryClient();
  const [active, setActive] = useState(initiallyActive);
  // The list row shows the run's status badge; refresh it whenever this
  // detail sees the status move, not only when the run stops.
  const lastStatus = useRef<string | null>(null);
  const query = useQuery({
    queryKey: ["agencyRun", projectId, runId],
    queryFn: async () => {
      const ref = { data: { projectId, runId } };
      const snapshot = active
        ? (await tickAgencyRun(ref)).snapshot
        : await getAgencyRun(ref);
      const status = snapshot.run.status;
      if (lastStatus.current !== null && lastStatus.current !== status) {
        void queryClient.invalidateQueries({ queryKey: ["agencyRuns", projectId] });
      }
      lastStatus.current = status;
      const stillActive = isRunActive(status);
      if (stillActive !== active) setActive(stillActive);
      return snapshot;
    },
    refetchInterval: active ? POLL_MS : false,
  });

  if (query.isPending) return <Skeleton className="h-40" />;
  if (query.isError) {
    return (
      <QueryError
        error={query.error}
        fallback="Could not load this run"
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  }
  return <RunBody projectId={projectId} snapshot={query.data} />;
}

function RunBody({
  projectId,
  snapshot,
}: {
  projectId: string;
  snapshot: AgencySnapshotView;
}) {
  const { verdict, nextActions } = snapshot.run.summary;
  return (
    <div className="space-y-5">
      <ol className="space-y-1.5">
        {snapshot.tasks.map((task) => (
          <li key={task.id} className="flex items-center gap-2 text-sm">
            <TaskIcon status={task.status} />
            <span>{TASK_LABELS[task.kind] ?? task.kind}</span>
          </li>
        ))}
      </ol>

      {snapshot.run.lastErrorCode ? (
        <p className="text-sm text-destructive">
          {snapshot.run.lastErrorDetail ?? snapshot.run.lastErrorCode}
        </p>
      ) : null}

      <FindingsList findings={snapshot.findings} />

      {verdict ? (
        <div className="space-y-1 text-sm">
          <p>
            <span className="font-medium">Quality verdict:</span>{" "}
            {verdict === "pass"
              ? "every finding is backed by the crawl"
              : verdict === "warn"
                ? "partly backed; some findings were rejected or the crawl stopped early"
                : "no finding survived the quality check"}
          </p>
          {nextActions.map((action) => (
            <p key={action} className="text-muted-foreground">
              {action}
            </p>
          ))}
        </div>
      ) : null}

      {snapshot.run.status === "awaiting_approval" ? (
        <DecisionForm projectId={projectId} runId={snapshot.run.id} />
      ) : null}

      <p className="text-xs text-muted-foreground">
        The agency never publishes content, changes your site, or sends
        messages. Approving records that you accept these findings.
      </p>
    </div>
  );
}

function TaskIcon({ status }: { status: string }) {
  if (status === "completed")
    return <CheckCircle2 className="size-4 text-success" />;
  if (status === "failed") return <XCircle className="size-4 text-destructive" />;
  if (status === "running" || status === "awaiting_external")
    return <Loader2 className="size-4 animate-spin text-info" />;
  return <Circle className="size-4 text-muted-foreground" />;
}

function FindingsList({
  findings,
}: {
  findings: AgencySnapshotView["findings"];
}) {
  if (findings.length === 0) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">Findings ({findings.length})</h3>
      <ul className="divide-y divide-border rounded-md border border-border">
        {findings.map((finding) => {
          const count = finding.evidence.count;
          const urls = finding.evidence.sampleUrls;
          return (
            <li key={finding.id} className="space-y-1 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={
                    finding.severity === "critical"
                      ? "destructive"
                      : finding.severity === "warning"
                        ? "warning"
                        : "info"
                  }
                >
                  {finding.severity}
                </Badge>
                <span className="font-medium">{finding.title}</span>
                {count !== null ? (
                  <span className="text-muted-foreground">
                    {count} page{count === 1 ? "" : "s"}
                  </span>
                ) : null}
                <Badge
                  variant={finding.status === "validated" ? "success" : "secondary"}
                >
                  {finding.status === "validated" ? "checked" : finding.status}
                </Badge>
              </div>
              {urls.length > 0 ? (
                <ul className="space-y-0.5 text-xs text-muted-foreground">
                  {urls.slice(0, 3).map((url) => (
                    <li key={url} className="truncate">
                      {url}
                    </li>
                  ))}
                </ul>
              ) : null}
              {finding.status === "rejected" && finding.qcNote ? (
                <p className="text-xs text-destructive">{finding.qcNote}</p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function DecisionForm({
  projectId,
  runId,
}: {
  projectId: string;
  runId: string;
}) {
  const queryClient = useQueryClient();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const decide = useMutation({
    mutationFn: (decision: "approve" | "reject") =>
      decideAgencyRun({
        data: {
          projectId,
          runId,
          decision,
          note: decision === "reject" ? note : undefined,
        },
      }),
    onSuccess: (result) => {
      toast.success(result.note);
      queryClient.setQueryData(["agencyRun", projectId, runId], result.snapshot);
      void queryClient.invalidateQueries({ queryKey: ["agencyRuns", projectId] });
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });

  if (rejecting) {
    return (
      <div className="space-y-2 rounded-md border border-border p-3">
        <label className="text-sm font-medium" htmlFor={`reject-${runId}`}>
          Why are you rejecting these findings?
        </label>
        <Textarea
          id={`reject-${runId}`}
          value={note}
          maxLength={1000}
          onChange={(event) => setNote(event.target.value)}
          placeholder="For example: this is a staging site."
        />
        <div className="flex gap-2">
          <Button
            variant="destructive"
            disabled={note.trim().length === 0 || decide.isPending}
            onClick={() => decide.mutate("reject")}
          >
            Reject run
          </Button>
          <Button variant="ghost" onClick={() => setRejecting(false)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button disabled={decide.isPending} onClick={() => decide.mutate("approve")}>
        Approve findings
      </Button>
      <Button
        variant="outline"
        disabled={decide.isPending}
        onClick={() => setRejecting(true)}
      >
        Reject
      </Button>
    </div>
  );
}
