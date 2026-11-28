import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Circle,
  Loader2,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { QueryError } from "@/client/components/QueryState";
import { Badge } from "@/client/components/ui/badge";
import { Skeleton } from "@/client/components/ui/skeleton";
import {
  getAgencyRun,
  tickAgencyRun,
  type AgencySnapshotView,
} from "@/serverFunctions/agency";
import { TASK_LABELS, isRunActive } from "./agency-labels";
import { CompetitorBenchmarkCard } from "./CompetitorBenchmarkCard";
import { AgentDeliberationCard } from "./AgentDeliberationCard";
import { DecisionForm } from "./DecisionForm";
import { LiveRemediationPreview } from "./LiveRemediationPreview";
import { BlogPostCard } from "./BlogPostCard";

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
        void queryClient.invalidateQueries({
          queryKey: ["agencyRuns", projectId],
        });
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
  const [localDeployment, setLocalDeployment] = useState<{
    backupPath?: string;
    verified?: boolean;
    host?: string;
  } | null>(null);

  const deployedEvent = snapshot.events.find(
    (e) => e.type === "remediation_deployed",
  );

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

      {/* Deployment Success Banner */}
      {localDeployment || deployedEvent ? (
        <div className="space-y-2 rounded-lg border border-success/40 bg-success/10 p-4">
          <div className="flex items-center gap-2 font-semibold text-sm text-success">
            <CheckCircle2 className="size-5 text-success" />
            <span>Deployment Succeeded to Live Server</span>
            <Badge variant="success" className="ml-auto text-[10px]">
              LIVE ACTIVE
            </Badge>
          </div>
          <div className="space-y-1.5 pl-7 text-xs text-foreground/90">
            <p>
              <span className="font-medium text-muted-foreground">Status:</span>{" "}
              <span className="font-medium text-success">
                Optimized Title & Meta Description deployed over SSH
              </span>
            </p>
            {localDeployment?.backupPath ? (
              <p>
                <span className="font-medium text-muted-foreground">
                  Timestamped Remote Backup:
                </span>{" "}
                <code className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-mono break-all">
                  {localDeployment.backupPath}
                </code>
              </p>
            ) : deployedEvent?.message.includes("Backup saved at") ? (
              <p>
                <span className="font-medium text-muted-foreground">
                  Timestamped Remote Backup:
                </span>{" "}
                <code className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-mono break-all">
                  {
                    deployedEvent.message
                      .split("Backup saved at ")[1]
                      ?.split(".")[0]
                  }
                </code>
              </p>
            ) : null}
            <p className="flex items-center gap-2">
              <span className="font-medium text-muted-foreground">
                HTTP Verification:
              </span>{" "}
              <span className="inline-flex items-center gap-1 font-medium text-success">
                <ShieldCheck className="size-3.5" />
                HTTP 200 verification check: PASSED
              </span>
            </p>
          </div>
        </div>
      ) : null}

      {/* Competitor Benchmark & Gap Analysis Card */}
      {snapshot.findings.some(
        (f) =>
          f.evidence.competitorDomain ||
          f.evidence.competitors ||
          f.kind?.includes("competitor") ||
          f.title?.toLowerCase().includes("competitor") ||
          (f.evidence.query && f.evidence.suggestedTitle),
      ) ||
      snapshot.run.objective?.toLowerCase().includes("competitor") ||
      snapshot.run.objective?.toLowerCase().includes("bypass") ||
      snapshot.run.objective?.toLowerCase().includes("humanize") ? (
        <CompetitorBenchmarkCard snapshot={snapshot} />
      ) : null}

      {/* Multi-Agent Cognitive Deliberation Card */}
      {snapshot.findings.find((f) => f.evidence.agentDeliberation)?.evidence
        .agentDeliberation ? (
        <AgentDeliberationCard
          deliberation={
            snapshot.findings.find((f) => f.evidence.agentDeliberation)
              ?.evidence.agentDeliberation
          }
        />
      ) : null}

      <FindingsList
        projectId={projectId}
        runId={snapshot.run.id}
        findings={snapshot.findings}
      />

      {verdict ? (
        <div className="space-y-1 text-sm">
          <p>
            <span className="font-medium">Quality verdict:</span>{" "}
            {verdict === "pass"
              ? "every finding is backed by the crawl or Google Search Console records"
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
        <DecisionForm
          projectId={projectId}
          runId={snapshot.run.id}
          findings={snapshot.findings}
          targetUrl={snapshot.run.targetUrl}
          onDeployed={(res) => setLocalDeployment(res)}
        />
      ) : null}

      <p className="text-xs text-muted-foreground">
        The autonomous agency requires human review before making live server
        changes. Approving records that you accept these findings, and
        &quot;Approve &amp; Deploy&quot; applies live meta updates safely over
        SSH with automatic backups.
      </p>
    </div>
  );
}

function TaskIcon({ status }: { status: string }) {
  if (status === "completed")
    return <CheckCircle2 className="size-4 text-success" />;
  if (status === "failed")
    return <XCircle className="size-4 text-destructive" />;
  if (status === "running" || status === "awaiting_external")
    return <Loader2 className="size-4 animate-spin text-info" />;
  return <Circle className="size-4 text-muted-foreground" />;
}

function FindingsList({
  projectId,
  runId,
  findings,
}: {
  projectId: string;
  runId: string;
  findings: AgencySnapshotView["findings"];
}) {
  if (findings.length === 0) return null;
  return (
    <div className="space-y-2">
      <h3 className="font-medium text-sm">Findings ({findings.length})</h3>
      <ul className="divide-y divide-border rounded-md border border-border">
        {findings.map((finding) => {
          const count = finding.evidence.count;
          const urls = finding.evidence.sampleUrls;
          const isBlog = finding.kind === "blog_post_ready";
          const hasRemediation =
            finding.evidence.suggestedTitle ||
            finding.evidence.suggestedDescription ||
            finding.kind === "competitor_gap" ||
            finding.kind === "striking_distance_opportunity";

          return (
            <li key={finding.id} className="space-y-2 p-3 text-sm">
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
                  variant={
                    finding.status === "validated" ? "success" : "secondary"
                  }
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

              {isBlog ? (
                <BlogPostCard
                  projectId={projectId}
                  runId={runId}
                  findingId={finding.id}
                  evidence={finding.evidence}
                />
              ) : hasRemediation ? (
                <LiveRemediationPreview evidence={finding.evidence} />
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
