import {
  AuditLogService,
  extractClientIp,
} from "@/server/platform/governance/AuditLogService";
import {
  WEBHOOK_EVENT_TYPES,
  WebhookService,
} from "@/server/platform/webhooks/WebhookService";
import { isOrgAdminOrOwner, parseJsonBody } from "./accountHandlers";
import type { PublicApiCaller } from "./auth";
import { apiError, apiOk } from "./envelope";
import { createWebhookRequestSchema } from "./schemas";

export async function handleWebhookCreate(
  request: Request,
  caller: PublicApiCaller,
  requestId: string,
) {
  if (!isOrgAdminOrOwner(caller.role)) {
    return apiError({
      code: "PERMISSION_DENIED",
      message: "Only organization owners or admins can manage webhooks.",
      requestId,
      request,
    });
  }
  const parsed = createWebhookRequestSchema.safeParse(
    await parseJsonBody(request),
  );
  if (!parsed.success) {
    return apiError({
      code: "INVALID_REQUEST",
      message: "Invalid webhook payload.",
      requestId,
      details: parsed.error.issues.map((i) => ({
        field: i.path.join("."),
        issue: i.message,
      })),
      request,
    });
  }
  const created = await WebhookService.createEndpoint({
    organizationId: caller.organizationId,
    url: parsed.data.url,
    description: parsed.data.description,
    events: parsed.data.events,
  });
  await AuditLogService.record({
    organizationId: caller.organizationId,
    actorUserId: caller.userId,
    actorApiKeyId: caller.apiKeyId,
    action: "webhook.created",
    resourceType: "webhook_endpoint",
    resourceId: created.endpoint.id,
    requestId,
    ip: extractClientIp(request),
    metadata: { events: created.endpoint.events },
  }).catch((error: unknown) => {
    console.error("[audit-log] webhook.created failed:", error);
  });
  return apiOk(
    { endpoint: created.endpoint, signing_secret: created.signingSecret },
    { requestId, status: 201, request },
  );
}

export async function handleWebhooksList(
  caller: PublicApiCaller,
  requestId: string,
) {
  return apiOk(await WebhookService.listEndpoints(caller.organizationId), {
    requestId,
  });
}

export async function handleWebhookEvents(
  caller: PublicApiCaller,
  requestId: string,
) {
  const deliveries = await WebhookService.listDeliveriesForOrg(
    caller.organizationId,
    50,
  );
  return apiOk(
    {
      supported_events: WEBHOOK_EVENT_TYPES,
      deliveries: deliveries.map((d) => ({
        id: d.id,
        endpoint_id: d.endpointId,
        event_type: d.eventType,
        status: d.status,
        attempt_count: d.attemptCount,
        max_attempts: d.maxAttempts,
        last_http_status: d.lastHttpStatus,
        last_error: d.lastError,
        delivered_at: d.deliveredAt,
        created_at: d.createdAt,
      })),
    },
    { requestId },
  );
}

export async function handleWebhookDelete(
  request: Request,
  caller: PublicApiCaller,
  webhookId: string,
  requestId: string,
) {
  if (!isOrgAdminOrOwner(caller.role)) {
    return apiError({
      code: "PERMISSION_DENIED",
      message: "Only organization owners or admins can manage webhooks.",
      requestId,
      request,
    });
  }
  const deleted = await WebhookService.deleteEndpoint(
    webhookId,
    caller.organizationId,
  );
  if (!deleted) {
    return apiError({
      code: "TASK_NOT_FOUND",
      message: "Webhook endpoint not found.",
      requestId,
      request,
    });
  }
  await AuditLogService.record({
    organizationId: caller.organizationId,
    actorUserId: caller.userId,
    actorApiKeyId: caller.apiKeyId,
    action: "webhook.deleted",
    resourceType: "webhook_endpoint",
    resourceId: webhookId,
    requestId,
    ip: extractClientIp(request),
  }).catch((error: unknown) => {
    console.error("[audit-log] webhook.deleted failed:", error);
  });
  return apiOk({ id: webhookId, deleted: true }, { requestId, request });
}

export async function handleWebhookRotate(
  request: Request,
  caller: PublicApiCaller,
  webhookId: string,
  requestId: string,
) {
  if (!isOrgAdminOrOwner(caller.role)) {
    return apiError({
      code: "PERMISSION_DENIED",
      message: "Only organization owners or admins can manage webhooks.",
      requestId,
      request,
    });
  }
  const rotated = await WebhookService.rotateSecret(
    webhookId,
    caller.organizationId,
    24,
  );
  await AuditLogService.record({
    organizationId: caller.organizationId,
    actorUserId: caller.userId,
    actorApiKeyId: caller.apiKeyId,
    action: "webhook.secret_rotated",
    resourceType: "webhook_endpoint",
    resourceId: webhookId,
    requestId,
    ip: extractClientIp(request),
  }).catch((error: unknown) => {
    console.error("[audit-log] webhook.secret_rotated failed:", error);
  });
  return apiOk(
    {
      endpoint_id: rotated.endpointId,
      signing_secret: rotated.signingSecret,
      previous_secret_expires_at: rotated.previousSecretExpiresAt,
    },
    { requestId, request },
  );
}
