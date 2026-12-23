import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { PageHeader } from "@/client/components/PageHeader";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/client/components/ui/card";
import { Checkbox } from "@/client/components/ui/checkbox";
import { Skeleton } from "@/client/components/ui/skeleton";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/client/components/ui/tabs";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  getDeveloperApiOverview,
  updateApiKeyScopes,
} from "@/serverFunctions/platform";
import {
  API_SCOPES,
  API_SCOPE_DESCRIPTIONS,
  type ApiScope,
} from "@/shared/api-scopes";
import { OpenApiReference } from "./OpenApiReference";
import { WebhooksPanel } from "./WebhooksPanel";

export function DeveloperPortal() {
  const queryClient = useQueryClient();
  const [editingKeyId, setEditingKeyId] = useState<string | null>(null);
  const [draftScopes, setDraftScopes] = useState<ApiScope[]>([]);

  const overviewQuery = useQuery({
    queryKey: ["platform", "developer-overview"],
    queryFn: () => getDeveloperApiOverview(),
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({
      queryKey: ["platform", "developer-overview"],
    });
  };

  const saveScopesMutation = useMutation({
    mutationFn: () =>
      updateApiKeyScopes({
        data: { keyId: editingKeyId ?? "", scopes: draftScopes },
      }),
    onSuccess: async () => {
      toast.success("API key scopes updated");
      setEditingKeyId(null);
      await refresh();
    },
    onError: (err) => toast.error(getStandardErrorMessage(err)),
  });

  const data = overviewQuery.data;

  return (
    <div className="h-full overflow-auto px-4 py-4 pb-24 md:px-6 md:py-6 md:pb-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <PageHeader
          title="Developer Portal"
          description="Public REST /v1 API reference, scoped API keys, async tasks, and outbound webhooks."
        />

        {overviewQuery.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : !data ? null : (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs">
                    Monthly Usage ({data.month})
                  </CardDescription>
                  <CardTitle className="text-2xl">
                    {data.usage.usedCalls.toLocaleString()}
                  </CardTitle>
                </CardHeader>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs">
                    Recent API Tasks
                  </CardDescription>
                  <CardTitle className="text-2xl">
                    {data.tasks.length}
                  </CardTitle>
                </CardHeader>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardDescription className="text-xs">
                    Active Webhooks
                  </CardDescription>
                  <CardTitle className="text-2xl">
                    {data.endpoints.length}
                  </CardTitle>
                </CardHeader>
              </Card>
            </div>

            <Tabs defaultValue="reference" className="space-y-6">
              <TabsList className="flex-wrap">
                <TabsTrigger value="reference">API Reference</TabsTrigger>
                <TabsTrigger value="keys">
                  API Key Scopes ({data.keys.length})
                </TabsTrigger>
                <TabsTrigger value="webhooks">
                  Webhooks ({data.endpoints.length})
                </TabsTrigger>
                <TabsTrigger value="tasks">
                  Tasks ({data.tasks.length})
                </TabsTrigger>
              </TabsList>

              <TabsContent value="reference">
                <OpenApiReference />
              </TabsContent>

              <TabsContent value="keys" className="space-y-4">
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Scoped API Keys</CardTitle>
                    <CardDescription className="text-xs">
                      Create keys in{" "}
                      <a href="/settings" className="underline">
                        Settings → Personal
                      </a>
                      , then restrict their REST <code>/v1/*</code> scopes here.
                      Clearing all scopes revokes access permanently (no
                      fallback to legacy MCP).
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="divide-y divide-border text-sm">
                    {data.keys.length === 0 ? (
                      <p className="py-3 text-xs text-muted-foreground">
                        No API keys created yet for this organization.
                      </p>
                    ) : (
                      data.keys.map((key) => {
                        const isEditing = editingKeyId === key.id;
                        return (
                          <div key={key.id} className="space-y-3 py-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <div className="font-medium">{key.name}</div>
                                <code className="text-xs text-muted-foreground">
                                  {key.prefix}...
                                </code>
                              </div>
                              {data.canManage ? (
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => {
                                    if (isEditing) {
                                      setEditingKeyId(null);
                                    } else {
                                      setEditingKeyId(key.id);
                                      setDraftScopes([...key.scopes]);
                                    }
                                  }}
                                >
                                  {isEditing ? "Cancel" : "Edit scopes"}
                                </Button>
                              ) : null}
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {key.scopes.length === 0 ? (
                                <Badge
                                  variant="outline"
                                  className="text-[10px]"
                                >
                                  No scopes assigned
                                </Badge>
                              ) : (
                                key.scopes.map((scope) => (
                                  <Badge
                                    key={scope}
                                    variant="secondary"
                                    className="font-mono text-[10px]"
                                  >
                                    {scope}
                                  </Badge>
                                ))
                              )}
                            </div>
                            {isEditing ? (
                              <div className="space-y-3 rounded-md border border-border p-3">
                                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                  {API_SCOPES.map((scope) => (
                                    <label
                                      key={scope}
                                      className="flex cursor-pointer items-start gap-2 text-xs"
                                    >
                                      <Checkbox
                                        checked={draftScopes.includes(scope)}
                                        onCheckedChange={(checked) =>
                                          setDraftScopes((prev) =>
                                            checked
                                              ? Array.from(
                                                  new Set([...prev, scope]),
                                                )
                                              : prev.filter((s) => s !== scope),
                                          )
                                        }
                                      />
                                      <span>
                                        <code className="font-medium">
                                          {scope}
                                        </code>
                                        <span className="block text-[11px] text-muted-foreground">
                                          {API_SCOPE_DESCRIPTIONS[scope]}
                                        </span>
                                      </span>
                                    </label>
                                  ))}
                                </div>
                                <Button
                                  size="sm"
                                  onClick={() => saveScopesMutation.mutate()}
                                  disabled={saveScopesMutation.isPending}
                                >
                                  Save Scopes
                                </Button>
                              </div>
                            ) : null}
                          </div>
                        );
                      })
                    )}
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="webhooks">
                <WebhooksPanel
                  endpoints={data.endpoints}
                  deliveries={data.deliveries}
                  canManage={data.canManage}
                  onChanged={refresh}
                />
              </TabsContent>

              <TabsContent value="tasks">
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">
                      Recent Async Tasks
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="divide-y divide-border text-xs">
                    {data.tasks.length === 0 ? (
                      <p className="py-3 text-muted-foreground">
                        No /v1 API tasks recorded yet.
                      </p>
                    ) : (
                      data.tasks.map((task) => (
                        <div
                          key={task.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                        >
                          <div className="flex items-center gap-2">
                            <Badge variant="outline">{task.status}</Badge>
                            <code className="font-medium">{task.id}</code>
                            <span className="text-muted-foreground">
                              {task.product}
                            </span>
                          </div>
                          <span className="text-muted-foreground">
                            {task.dataset_id ? `${task.dataset_id} · ` : ""}
                            {task.created_at}
                            {task.error_code ? ` · ${task.error_code}` : ""}
                          </span>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </>
        )}
      </div>
    </div>
  );
}
