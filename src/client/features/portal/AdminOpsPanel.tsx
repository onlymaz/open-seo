import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/client/components/ui/card";
import { Skeleton } from "@/client/components/ui/skeleton";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  getAdminOpsSnapshot,
  retryDlqDelivery,
  retrySettlementDlq,
} from "@/serverFunctions/platform";

export function AdminOpsPanel() {
  const queryClient = useQueryClient();
  const opsQuery = useQuery({
    queryKey: ["platform", "admin-ops"],
    queryFn: () => getAdminOpsSnapshot(),
  });

  const retryMutation = useMutation({
    mutationFn: (deliveryId: string) =>
      retryDlqDelivery({ data: { deliveryId } }),
    onSuccess: async () => {
      toast.success("DLQ delivery re-queued");
      await queryClient.invalidateQueries({
        queryKey: ["platform", "admin-ops"],
      });
    },
    onError: (err) => toast.error(getStandardErrorMessage(err)),
  });

  const retrySettlementMutation = useMutation({
    mutationFn: (retryId: string) => retrySettlementDlq({ data: { retryId } }),
    onSuccess: async () => {
      toast.success("Settlement retry re-queued");
      await queryClient.invalidateQueries({
        queryKey: ["platform", "admin-ops"],
      });
    },
    onError: (err) => toast.error(getStandardErrorMessage(err)),
  });

  if (opsQuery.isLoading) return <Skeleton className="h-48 w-full" />;
  const data = opsQuery.data;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Total Tasks</CardDescription>
            <CardTitle className="text-2xl">
              {data.metrics.totalTasks}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Running Tasks</CardDescription>
            <CardTitle className="text-2xl">
              {data.metrics.runningTasks}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Error Rate</CardDescription>
            <CardTitle className="text-2xl">
              {data.metrics.errorRatePct}%
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Webhook DLQ</CardDescription>
            <CardTitle className="text-2xl">{data.metrics.dlqCount}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">
              Billed Revenue
            </CardDescription>
            <CardTitle className="text-2xl">
              ${(data.unitEconomics.totalRevenueUsdMicros / 1_000_000).toFixed(2)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">Gross Margin</CardDescription>
            <CardTitle className="text-2xl">
              {data.unitEconomics.grossMarginPct === null
                ? "N/A"
                : `${data.unitEconomics.grossMarginPct}%`}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">
              Credit Liability
            </CardDescription>
            <CardTitle className="text-2xl">
              {data.unitEconomics.totalUnspentCreditLiability.toLocaleString()}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">
              Settlement DLQ
            </CardDescription>
            <CardTitle className="text-2xl">
              {data.metrics.settlementDlqCount}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">
              Backlink Domains
            </CardDescription>
            <CardTitle className="text-2xl">
              {data.datasetCounts.domains.toLocaleString()}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">
              Backlink Edges
            </CardDescription>
            <CardTitle className="text-2xl">
              {data.datasetCounts.edges.toLocaleString()}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">
              SERP Observations
            </CardDescription>
            <CardTitle className="text-2xl">
              {data.datasetCounts.serpObservations.toLocaleString()}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="text-xs">
              Rank Observations
            </CardDescription>
            <CardTitle className="text-2xl">
              {data.datasetCounts.rankObservations.toLocaleString()}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            Provider Registry &amp; Gate F Policy
          </CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-border text-xs">
          {data.providers.map((p) => (
            <div
              key={p.providerId}
              className="flex flex-wrap items-center justify-between gap-2 py-2.5"
            >
              <div className="space-y-0.5">
                <code className="font-medium">{p.providerId}</code>
                <span className="block text-muted-foreground">
                  {p.capability} · {p.costModel}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Badge variant="outline">{p.licenseClass}</Badge>
                <Badge
                  variant={
                    p.legalUsePolicy === "commercial_api_allowed"
                      ? "secondary"
                      : "destructive"
                  }
                >
                  {p.legalUsePolicy}
                </Badge>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            Settlement Retry DLQ ({data.metrics.settlementDlqCount})
          </CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-border text-xs">
          {data.settlementDlq.length === 0 ? (
            <p className="py-3 text-muted-foreground">
              Settlement DLQ is empty.
            </p>
          ) : (
            data.settlementDlq.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div className="space-y-0.5">
                  <code className="font-medium">{item.source}</code>
                  <span className="block text-muted-foreground">
                    org: {item.organizationId ?? "n/a"} · attempts:{" "}
                    {item.attemptCount}
                    {item.lastError ? ` · ${item.lastError}` : ""}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => retrySettlementMutation.mutate(item.id)}
                  disabled={retrySettlementMutation.isPending}
                >
                  <RefreshCw className="mr-1.5 size-3.5" />
                  Retry
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            Webhook Dead-Letter Queue ({data.webhookDlq.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-border text-xs">
          {data.webhookDlq.length === 0 ? (
            <p className="py-3 text-muted-foreground">DLQ is empty.</p>
          ) : (
            data.webhookDlq.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <div className="space-y-0.5">
                  <code className="font-medium">{item.eventType}</code>
                  <span className="block text-muted-foreground">
                    org: {item.organizationId} · attempts: {item.attemptCount}
                    {item.lastHttpStatus
                      ? ` · HTTP ${item.lastHttpStatus}`
                      : ""}
                    {item.lastError ? ` · ${item.lastError}` : ""}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => retryMutation.mutate(item.id)}
                  disabled={retryMutation.isPending}
                >
                  <RefreshCw className="mr-1.5 size-3.5" />
                  Retry
                </Button>
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            Governance Audit Logs ({data.auditLogs.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-border text-xs">
          {data.auditLogs.length === 0 ? (
            <p className="py-3 text-muted-foreground">No audit entries yet.</p>
          ) : (
            data.auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{log.action}</Badge>
                  <code>
                    {log.resourceType}
                    {log.resourceId ? `:${log.resourceId}` : ""}
                  </code>
                </div>
                <span className="text-muted-foreground">
                  {log.organizationId ? `org:${log.organizationId} · ` : ""}
                  {log.ipHash ? `ip:${log.ipHash} · ` : ""}
                  {log.createdAt}
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
