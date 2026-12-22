import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { CopyButton } from "@/client/components/CopyButton";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/client/components/ui/alert";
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
import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  createPlatformWebhook,
  deletePlatformWebhook,
  rotatePlatformWebhookSecret,
  type getDeveloperApiOverview,
} from "@/serverFunctions/platform";
import { WEBHOOK_EVENT_TYPES, type WebhookEventType } from "@/shared/webhooks";

type Overview = Awaited<ReturnType<typeof getDeveloperApiOverview>>;

export function WebhooksPanel({
  endpoints,
  deliveries,
  canManage,
  onChanged,
}: {
  endpoints: Overview["endpoints"];
  deliveries: Overview["deliveries"];
  canManage: boolean;
  onChanged: () => Promise<void>;
}) {
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [events, setEvents] = useState<WebhookEventType[]>([
    "site_audit.completed",
    "site_audit.failed",
  ]);
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);

  const createMutation = useMutation({
    mutationFn: () =>
      createPlatformWebhook({
        data: { url: url.trim(), description: description.trim(), events },
      }),
    onSuccess: async (res) => {
      setRevealedSecret(res.signingSecret);
      setUrl("");
      setDescription("");
      toast.success("Webhook endpoint registered");
      await onChanged();
    },
    onError: (err) => toast.error(getStandardErrorMessage(err)),
  });

  const rotateMutation = useMutation({
    mutationFn: (endpointId: string) =>
      rotatePlatformWebhookSecret({ data: { endpointId } }),
    onSuccess: async (res) => {
      setRevealedSecret(res.signingSecret);
      toast.success("Signing secret rotated (24h overlap)");
      await onChanged();
    },
    onError: (err) => toast.error(getStandardErrorMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (endpointId: string) =>
      deletePlatformWebhook({ data: { endpointId } }),
    onSuccess: async () => {
      toast.success("Webhook deleted");
      await onChanged();
    },
    onError: (err) => toast.error(getStandardErrorMessage(err)),
  });

  const toggleEvent = (eventType: WebhookEventType, checked: boolean) => {
    setEvents((prev) =>
      checked
        ? Array.from(new Set([...prev, eventType]))
        : prev.filter((item) => item !== eventType),
    );
  };

  return (
    <div className="space-y-6">
      {revealedSecret ? (
        <Alert>
          <AlertTitle>Save your webhook signing secret</AlertTitle>
          <AlertDescription className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <code className="break-all text-xs">{revealedSecret}</code>
            <CopyButton
              value={revealedSecret}
              successMessage="Webhook signing secret copied"
              label="Copy secret"
            />
          </AlertDescription>
        </Alert>
      ) : null}

      {canManage ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              Register Webhook Endpoint
            </CardTitle>
            <CardDescription className="text-xs">
              Deliveries are signed with HMAC-SHA256 (`X-Signature`,
              `X-Timestamp`, `X-Webhook-Id`). HTTPS is required in production.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                createMutation.mutate();
              }}
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label className="text-xs">Endpoint URL</Label>
                  <Input
                    type="url"
                    required
                    placeholder="https://example.org/webhooks/openseo"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Description</Label>
                  <Input
                    placeholder="Production task notifications"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {WEBHOOK_EVENT_TYPES.map((evt) => (
                  <label
                    key={evt}
                    className="flex cursor-pointer items-center gap-2 text-xs"
                  >
                    <Checkbox
                      checked={events.includes(evt)}
                      onCheckedChange={(checked) => toggleEvent(evt, checked)}
                    />
                    <code className="text-[11px]">{evt}</code>
                  </label>
                ))}
              </div>
              <Button
                type="submit"
                disabled={createMutation.isPending || events.length === 0}
              >
                Create Webhook
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            Active Endpoints ({endpoints.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-border text-sm">
          {endpoints.length === 0 ? (
            <p className="py-3 text-xs text-muted-foreground">
              No webhook endpoints configured yet.
            </p>
          ) : (
            endpoints.map((ep) => (
              <div
                key={ep.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="space-y-1">
                  <code className="text-xs font-medium">{ep.url}</code>
                  <div className="flex flex-wrap gap-1">
                    {ep.events.map((evt) => (
                      <Badge
                        key={evt}
                        variant="outline"
                        className="text-[10px]"
                      >
                        {evt}
                      </Badge>
                    ))}
                    {ep.hasRotationOverlap ? (
                      <Badge variant="secondary" className="text-[10px]">
                        Secret overlap active
                      </Badge>
                    ) : null}
                  </div>
                </div>
                {canManage ? (
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => rotateMutation.mutate(ep.id)}
                      disabled={rotateMutation.isPending}
                    >
                      <RefreshCw className="mr-1.5 size-3.5" />
                      Rotate Secret
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      onClick={() => deleteMutation.mutate(ep.id)}
                      disabled={deleteMutation.isPending}
                    >
                      <Trash2 className="mr-1.5 size-3.5" />
                      Delete
                    </Button>
                  </div>
                ) : null}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Recent Deliveries</CardTitle>
        </CardHeader>
        <CardContent className="divide-y divide-border text-xs">
          {deliveries.length === 0 ? (
            <p className="py-3 text-muted-foreground">No deliveries yet.</p>
          ) : (
            deliveries.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2"
              >
                <div className="flex items-center gap-2">
                  <Badge variant="outline">{d.status}</Badge>
                  <code>{d.eventType}</code>
                </div>
                <span className="text-muted-foreground">
                  Attempt {d.attemptCount}/{d.maxAttempts}
                  {d.lastHttpStatus ? ` · HTTP ${d.lastHttpStatus}` : ""}
                  {d.lastError ? ` · ${d.lastError}` : ""}
                </span>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
