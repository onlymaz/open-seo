import { createServerFn } from "@tanstack/react-start";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { apikey as apikeyTable, webhookDeliveries } from "@/db/schema";
import { hasOrgPermission } from "@/lib/org-permissions";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { AppError } from "@/server/lib/errors";
import { ApiKeyScopeService } from "@/server/platform/governance/ApiKeyScopeService";
import { AuditLogService } from "@/server/platform/governance/AuditLogService";
import { PaymentEventsService } from "@/server/platform/billing/PaymentEventsService";
import { SettlementRetryService } from "@/server/platform/billing/SettlementRetryService";
import { BacklinkGraphRepository } from "@/server/platform/datasets/BacklinkGraphRepository";
import { SerpObservationRepository } from "@/server/platform/datasets/SerpObservationRepository";
import {
  TenantPolicyRepository,
  billingMonthKey,
} from "@/server/platform/governance/TenantPolicyRepository";
import { listRegisteredProviders } from "@/server/platform/providers/registry";
import { TaskService, toPublicTask } from "@/server/platform/tasks/TaskService";
import {
  WEBHOOK_EVENT_TYPES,
  WebhookService,
} from "@/server/platform/webhooks/WebhookService";
import { isPlatformSuperAdmin } from "@/server/portal/workspaceVault";
import { apiScopeSchema } from "@/shared/api-scopes";
import { requireAuthenticatedContext } from "@/serverFunctions/middleware";

function requireOrgAdmin(role: string) {
  if (!hasOrgPermission(role, { invitation: ["create"] })) {
    throw new AppError(
      "FORBIDDEN",
      "Only organization owners or admins can modify API keys or webhooks.",
    );
  }
}

async function requireSuperAdmin(userId: string, userEmail: string) {
  const allowed = await isPlatformSuperAdmin({
    userId,
    userEmail,
    getFounderUserId: AuthRepository.getFounderUserId,
  });
  if (!allowed) {
    throw new AppError("FORBIDDEN", "Platform Super Admin access required.");
  }
}

function keyBelongsToOrg(
  rawMetadata: string | null,
  organizationId: string,
): boolean {
  if (!rawMetadata) return false;
  try {
    const parsed: unknown = JSON.parse(rawMetadata);
    return (
      typeof parsed === "object" &&
      parsed !== null &&
      "organizationId" in parsed &&
      parsed.organizationId === organizationId
    );
  } catch {
    return false;
  }
}

export const getDeveloperApiOverview = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedContext)
  .handler(async ({ context }) => {
    const month = billingMonthKey();
    const [keyRows, recentTasks, endpoints, deliveries, usage] =
      await Promise.all([
        db
          .select({
            id: apikeyTable.id,
            name: apikeyTable.name,
            start: apikeyTable.start,
            metadata: apikeyTable.metadata,
            enabled: apikeyTable.enabled,
            createdAt: apikeyTable.createdAt,
            lastRequest: apikeyTable.lastRequest,
          })
          .from(apikeyTable)
          .where(eq(apikeyTable.referenceId, context.userId))
          .orderBy(desc(apikeyTable.createdAt)),
        TaskService.listTasksForOrg(context.organizationId, { limit: 50 }),
        WebhookService.listEndpoints(context.organizationId),
        WebhookService.listDeliveriesForOrg(context.organizationId, 50),
        TenantPolicyRepository.getMonthlyUsage(context.organizationId, month),
      ]);

    const orgKeys = keyRows.filter((row) =>
      keyBelongsToOrg(row.metadata, context.organizationId),
    );
    const scopesMap = await ApiKeyScopeService.listScopesForKeys(
      orgKeys.map((row) => row.id),
    );

    return {
      organizationId: context.organizationId,
      canManage: hasOrgPermission(context.role, { invitation: ["create"] }),
      month,
      usage,
      keys: orgKeys.map((row) => ({
        id: row.id,
        name: row.name ?? "Unnamed key",
        prefix: row.start ?? "oseo_",
        enabled: row.enabled ?? true,
        scopes: scopesMap.get(row.id) ?? [],
        createdAt: row.createdAt.toISOString(),
        lastUsedAt: row.lastRequest?.toISOString() ?? null,
      })),
      tasks: recentTasks.map(toPublicTask),
      endpoints,
      deliveries: deliveries.map((d) => ({
        id: d.id,
        endpointId: d.endpointId,
        eventType: d.eventType,
        status: d.status,
        attemptCount: d.attemptCount,
        maxAttempts: d.maxAttempts,
        lastHttpStatus: d.lastHttpStatus,
        lastError: d.lastError,
        deliveredAt: d.deliveredAt,
        createdAt: d.createdAt,
      })),
    };
  });

export const updateApiKeyScopes = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .inputValidator(
    z.object({
      keyId: z.string().min(1),
      scopes: z.array(apiScopeSchema).max(20),
    }),
  )
  .handler(async ({ context, data }) => {
    requireOrgAdmin(context.role);
    const [target] = await db
      .select({
        id: apikeyTable.id,
        referenceId: apikeyTable.referenceId,
        metadata: apikeyTable.metadata,
      })
      .from(apikeyTable)
      .where(
        and(
          eq(apikeyTable.id, data.keyId),
          eq(apikeyTable.referenceId, context.userId),
        ),
      )
      .limit(1);
    if (!target || !keyBelongsToOrg(target.metadata, context.organizationId)) {
      throw new AppError(
        "NOT_FOUND",
        "API key not found in this organization.",
      );
    }
    const scopes = await ApiKeyScopeService.setScopesForKey(
      target.id,
      data.scopes,
    );
    await AuditLogService.record({
      organizationId: context.organizationId,
      actorUserId: context.userId,
      action: "api_key.scopes_updated",
      resourceType: "api_key",
      resourceId: target.id,
      metadata: { scopes },
    }).catch((err: unknown) =>
      console.error("[audit-log] scopes_updated failed:", err),
    );
    return { keyId: target.id, scopes };
  });

export const createPlatformWebhook = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .inputValidator(
    z.object({
      url: z
        .string()
        .trim()
        .url()
        .max(2048)
        .refine((v) => /^https?:\/\//i.test(v), "Must use http(s)"),
      description: z.string().trim().max(200).optional(),
      events: z.array(z.enum(WEBHOOK_EVENT_TYPES)).min(1).max(20),
    }),
  )
  .handler(async ({ context, data }) => {
    requireOrgAdmin(context.role);
    const created = await WebhookService.createEndpoint({
      organizationId: context.organizationId,
      url: data.url,
      description: data.description,
      events: data.events,
    });
    await AuditLogService.record({
      organizationId: context.organizationId,
      actorUserId: context.userId,
      action: "webhook.created",
      resourceType: "webhook_endpoint",
      resourceId: created.endpoint.id,
      metadata: { events: created.endpoint.events },
    }).catch((err: unknown) =>
      console.error("[audit-log] webhook.created failed:", err),
    );
    return created;
  });

export const deletePlatformWebhook = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .inputValidator(z.object({ endpointId: z.string().min(1) }))
  .handler(async ({ context, data }) => {
    requireOrgAdmin(context.role);
    const deleted = await WebhookService.deleteEndpoint(
      data.endpointId,
      context.organizationId,
    );
    if (!deleted) throw new AppError("NOT_FOUND", "Webhook not found.");
    await AuditLogService.record({
      organizationId: context.organizationId,
      actorUserId: context.userId,
      action: "webhook.deleted",
      resourceType: "webhook_endpoint",
      resourceId: data.endpointId,
    }).catch((err: unknown) =>
      console.error("[audit-log] webhook.deleted failed:", err),
    );
    return { deleted: true };
  });

export const rotatePlatformWebhookSecret = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .inputValidator(z.object({ endpointId: z.string().min(1) }))
  .handler(async ({ context, data }) => {
    requireOrgAdmin(context.role);
    const rotated = await WebhookService.rotateSecret(
      data.endpointId,
      context.organizationId,
      24,
    );
    await AuditLogService.record({
      organizationId: context.organizationId,
      actorUserId: context.userId,
      action: "webhook.secret_rotated",
      resourceType: "webhook_endpoint",
      resourceId: data.endpointId,
    }).catch((err: unknown) =>
      console.error("[audit-log] webhook.secret_rotated failed:", err),
    );
    return rotated;
  });

export const getAdminOpsSnapshot = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedContext)
  .handler(async ({ context }) => {
    await requireSuperAdmin(context.userId, context.userEmail);
    const [
      allTasks,
      dlq,
      logs,
      unitEconomics,
      settlementDlq,
      settlementDlqCount,
      backlinkGraphCounts,
      observationCounts,
    ] = await Promise.all([
      TaskService.listAllTasks(100),
      WebhookService.listDlq(100),
      AuditLogService.listAll({ limit: 100 }),
      PaymentEventsService.computeUnitEconomics(),
      SettlementRetryService.listDlq(50),
      SettlementRetryService.countDlq(),
      BacklinkGraphRepository.getGraphCounts(),
      SerpObservationRepository.getObservationCounts(),
    ]);
    const failedCount = allTasks.filter((t) => t.status === "failed").length;
    const runningCount = allTasks.filter((t) => t.status === "running").length;
    return {
      providers: listRegisteredProviders(),
      searchDataCostUsdMicros: unitEconomics.totalProviderCostUsdMicros,
      datasetCounts: {
        ...backlinkGraphCounts,
        ...observationCounts,
      },
      settlementDlq: settlementDlq.map((s) => ({
        id: s.id,
        organizationId: s.organizationId,
        source: s.source,
        attemptCount: s.attemptCount,
        lastError: s.lastError,
        updatedAt: s.updatedAt,
      })),
      metrics: {
        totalTasks: allTasks.length,
        runningTasks: runningCount,
        failedTasks: failedCount,
        errorRatePct:
          allTasks.length > 0
            ? Math.round((failedCount / allTasks.length) * 1000) / 10
            : 0,
        dlqCount: dlq.length,
        settlementDlqCount,
      },
      tasks: allTasks.map((t) => ({
        ...toPublicTask(t),
        organization_id: t.organizationId,
      })),
      webhookDlq: dlq.map((d) => ({
        id: d.id,
        organizationId: d.organizationId,
        eventType: d.eventType,
        attemptCount: d.attemptCount,
        lastHttpStatus: d.lastHttpStatus,
        lastError: d.lastError,
        updatedAt: d.updatedAt,
      })),
      auditLogs: logs.map((l) => ({
        id: l.id,
        organizationId: l.organizationId,
        actorUserId: l.actorUserId,
        actorApiKeyId: l.actorApiKeyId,
        action: l.action,
        resourceType: l.resourceType,
        resourceId: l.resourceId,
        ipHash: l.ipHash,
        metadataJson: l.metadataJson,
        createdAt: l.createdAt,
      })),
    };
  });

export const retryDlqDelivery = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .inputValidator(z.object({ deliveryId: z.string().min(1) }))
  .handler(async ({ context, data }) => {
    await requireSuperAdmin(context.userId, context.userEmail);
    const now = new Date().toISOString();
    const updated = await db
      .update(webhookDeliveries)
      .set({
        status: "pending",
        attemptCount: 0,
        nextAttemptAt: now,
        lastError: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(webhookDeliveries.id, data.deliveryId),
          eq(webhookDeliveries.status, "dlq"),
        ),
      )
      .returning({ id: webhookDeliveries.id });
    if (updated.length === 0) {
      throw new AppError("NOT_FOUND", "DLQ delivery not found.");
    }
    await AuditLogService.record({
      actorUserId: context.userId,
      action: "admin.webhook_dlq_retried",
      resourceType: "webhook_delivery",
      resourceId: data.deliveryId,
    }).catch((err: unknown) =>
      console.error("[audit-log] dlq_retried failed:", err),
    );
    return { retried: true };
  });

export const retrySettlementDlq = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .inputValidator(z.object({ retryId: z.string().min(1) }))
  .handler(async ({ context, data }) => {
    await requireSuperAdmin(context.userId, context.userEmail);
    const ok = await SettlementRetryService.requeueDlq(data.retryId);
    if (!ok) {
      throw new AppError("NOT_FOUND", "Settlement DLQ entry not found.");
    }
    await AuditLogService.record({
      actorUserId: context.userId,
      action: "admin.settlement_dlq_retried",
      resourceType: "settlement_retry",
      resourceId: data.retryId,
    }).catch((err: unknown) =>
      console.error("[audit-log] settlement_dlq_retried failed:", err),
    );
    return { retried: true };
  });
