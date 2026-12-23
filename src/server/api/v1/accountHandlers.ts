import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { apikey as apikeyTable } from "@/db/schema";
import { getAuth } from "@/lib/auth";
import { hasOrgPermission } from "@/lib/org-permissions";
import { asAppError } from "@/server/lib/errors";
import { ApiKeyScopeService } from "@/server/platform/governance/ApiKeyScopeService";
import {
  AuditLogService,
  extractClientIp,
} from "@/server/platform/governance/AuditLogService";
import {
  TenantPolicyRepository,
  billingMonthKey,
} from "@/server/platform/governance/TenantPolicyRepository";
import { CreditLedgerService } from "@/server/platform/billing/CreditLedgerService";
import { TaskService } from "@/server/platform/tasks/TaskService";
import { apiError, apiOk } from "./envelope";
import type { PublicApiCaller } from "./auth";
import { createApiKeyRequestSchema } from "./schemas";

const MAX_JSON_BODY_BYTES = 128 * 1024;

export async function parseJsonBody(request: Request): Promise<unknown> {
  const lenHeader = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(lenHeader) && lenHeader > MAX_JSON_BODY_BYTES) {
    return undefined;
  }
  try {
    const raw = await request.text();
    if (raw.length > MAX_JSON_BODY_BYTES) return undefined;
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export function isOrgAdminOrOwner(role: string): boolean {
  return hasOrgPermission(role, { invitation: ["create"] });
}

export function mapAppErrorToApiResponse(
  error: unknown,
  requestId: string,
  request?: Request,
) {
  const appErr = asAppError(error);
  if (!appErr) {
    console.error(`[api-v1] ${requestId} unhandled:`, error);
    return apiError({
      code: "INTERNAL_ERROR",
      message: "An unexpected internal error occurred.",
      requestId,
      request,
    });
  }
  switch (appErr.code) {
    case "VALIDATION_ERROR":
    case "UNKNOWN_LOCATION":
    case "CRAWL_TARGET_BLOCKED":
    case "AUDIT_PAGE_LIMIT_EXCEEDED":
    case "AUDIT_RENDERING_UNAVAILABLE":
      return apiError({
        code: "INVALID_REQUEST",
        message: "Request validation failed or target is not permitted.",
        requestId,
        request,
      });
    case "NOT_FOUND":
      return apiError({
        code: "TASK_NOT_FOUND",
        message: "Requested resource was not found.",
        requestId,
        request,
      });
    case "FORBIDDEN":
      return apiError({
        code: "PERMISSION_DENIED",
        message: "You do not have permission for this action.",
        requestId,
        request,
      });
    case "INSUFFICIENT_CREDITS":
    case "PAYMENT_REQUIRED":
      return apiError({
        code: "QUOTA_EXCEEDED",
        message: "Organization quota or billing status blocked this request.",
        requestId,
        request,
      });
    case "RATE_LIMITED":
    case "AUDIT_CAPACITY_REACHED":
    case "AUDIT_ALREADY_RUNNING":
      return apiError({
        code: "RATE_LIMITED",
        message: "Concurrency or rate limit reached. Retry later.",
        requestId,
        retryable: true,
        request,
      });
    case "CONFLICT":
      return apiError({
        code: "INVALID_REQUEST",
        message: "Request conflicts with the current resource state.",
        requestId,
        status: 409,
        request,
      });
    case "UPSTREAM_UNAVAILABLE":
      return apiError({
        code: "PROVIDER_UNAVAILABLE",
        message: "Upstream service is temporarily unavailable.",
        requestId,
        retryable: true,
        request,
      });
    default:
      return apiError({
        code: "INTERNAL_ERROR",
        message: "Request could not be completed.",
        requestId,
        request,
      });
  }
}

function keyBelongsToOrg(
  row: { referenceId: string; metadata: string | null },
  userId: string,
  organizationId: string,
): boolean {
  if (row.referenceId !== userId || !row.metadata) return false;
  try {
    const parsed: unknown = JSON.parse(row.metadata);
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

export async function handleAccountGet(
  caller: PublicApiCaller,
  requestId: string,
) {
  const scopes = await ApiKeyScopeService.getScopesForKey(caller.apiKeyId);
  return apiOk(
    {
      organization_id: caller.organizationId,
      user_id: caller.userId,
      role: caller.role,
      api_key_id: caller.apiKeyId,
      scopes,
    },
    { requestId },
  );
}

export async function handleAccountUsage(
  caller: PublicApiCaller,
  requestId: string,
) {
  const month = billingMonthKey();
  const [usage, recentTasks] = await Promise.all([
    TenantPolicyRepository.getMonthlyUsage(caller.organizationId, month),
    TaskService.listTasksForOrg(caller.organizationId, { limit: 100 }),
  ]);
  return apiOk(
    {
      month,
      used_calls: usage.usedCalls,
      last_call_at: usage.lastCallAt,
      recent_task_count: recentTasks.length,
    },
    { requestId },
  );
}

export async function handleAccountCredits(
  caller: PublicApiCaller,
  requestId: string,
) {
  const [policy, balance] = await Promise.all([
    TenantPolicyRepository.getPolicy(caller.organizationId),
    CreditLedgerService.getBalance(caller.organizationId),
  ]);
  return apiOk(
    {
      organization_id: caller.organizationId,
      plan_status: policy?.status ?? "active",
      monthly_quota: policy?.monthlyQuota ?? null,
      billing_source: "autumn_primary_with_shadow_ledger",
      ledger_status: balance.reconciled ? "reconciled" : "drift_detected",
      available_credits: balance.availableCredits,
      reserved_credits: balance.reservedCredits,
      lifetime_purchased: balance.lifetimePurchased,
      lifetime_granted: balance.lifetimeGranted,
      lifetime_consumed: balance.lifetimeConsumed,
    },
    { requestId },
  );
}

export async function handleApiKeysList(
  caller: PublicApiCaller,
  requestId: string,
) {
  const rows = await db
    .select({
      id: apikeyTable.id,
      name: apikeyTable.name,
      start: apikeyTable.start,
      referenceId: apikeyTable.referenceId,
      metadata: apikeyTable.metadata,
      enabled: apikeyTable.enabled,
      expiresAt: apikeyTable.expiresAt,
      createdAt: apikeyTable.createdAt,
      lastRequest: apikeyTable.lastRequest,
    })
    .from(apikeyTable)
    .where(eq(apikeyTable.referenceId, caller.userId));

  const orgRows = rows.filter((row) =>
    keyBelongsToOrg(row, caller.userId, caller.organizationId),
  );
  const scopesMap = await ApiKeyScopeService.listScopesForKeys(
    orgRows.map((row) => row.id),
  );
  return apiOk(
    orgRows.map((row) => ({
      id: row.id,
      name: row.name,
      prefix: row.start,
      enabled: row.enabled ?? true,
      scopes: scopesMap.get(row.id) ?? [],
      expires_at: row.expiresAt?.toISOString() ?? null,
      last_used_at: row.lastRequest?.toISOString() ?? null,
      created_at: row.createdAt.toISOString(),
    })),
    { requestId },
  );
}

export async function handleApiKeyCreate(
  request: Request,
  caller: PublicApiCaller,
  requestId: string,
) {
  if (!isOrgAdminOrOwner(caller.role)) {
    return apiError({
      code: "PERMISSION_DENIED",
      message:
        "Only organization owners or admins can create API keys via API.",
      requestId,
      request,
    });
  }
  const parsed = createApiKeyRequestSchema.safeParse(
    await parseJsonBody(request),
  );
  if (!parsed.success) {
    return apiError({
      code: "INVALID_REQUEST",
      message: "Invalid API key request payload.",
      requestId,
      details: parsed.error.issues.map((i) => ({
        field: i.path.join("."),
        issue: i.message,
      })),
      request,
    });
  }

  // Subset attenuation: an API key cannot mint scopes it does not itself hold.
  const callerScopes = new Set(
    await ApiKeyScopeService.getScopesForKey(caller.apiKeyId),
  );
  const escalated = parsed.data.scopes.filter(
    (scope) => !callerScopes.has(scope),
  );
  if (escalated.length > 0) {
    return apiError({
      code: "PERMISSION_DENIED",
      message: `Cannot grant scopes not held by caller key: ${escalated.join(", ")}.`,
      requestId,
      request,
    });
  }

  const created = await getAuth().api.createApiKey({
    body: {
      name: parsed.data.name,
      userId: caller.userId,
      expiresIn: parsed.data.expires_in_seconds,
      metadata: { organizationId: caller.organizationId },
    },
  });
  let assignedScopes;
  try {
    assignedScopes = await ApiKeyScopeService.setScopesForKey(
      created.id,
      parsed.data.scopes,
    );
  } catch (error) {
    await db
      .delete(apikeyTable)
      .where(eq(apikeyTable.id, created.id))
      .catch(() => undefined);
    throw error;
  }

  await AuditLogService.record({
    organizationId: caller.organizationId,
    actorUserId: caller.userId,
    actorApiKeyId: caller.apiKeyId,
    action: "api_key.created",
    resourceType: "api_key",
    resourceId: created.id,
    requestId,
    ip: extractClientIp(request),
    metadata: { name: parsed.data.name, scopes: assignedScopes },
  }).catch((error: unknown) => {
    console.error("[audit-log] api_key.created failed:", error);
  });

  return apiOk(
    {
      id: created.id,
      name: created.name,
      key: created.key,
      prefix: created.start,
      scopes: assignedScopes,
      expires_at: created.expiresAt
        ? new Date(created.expiresAt).toISOString()
        : null,
      created_at: new Date(created.createdAt).toISOString(),
    },
    { requestId, status: 201, request },
  );
}

export async function handleApiKeyDelete(
  request: Request,
  caller: PublicApiCaller,
  keyId: string,
  requestId: string,
) {
  if (!isOrgAdminOrOwner(caller.role)) {
    return apiError({
      code: "PERMISSION_DENIED",
      message:
        "Only organization owners or admins can revoke API keys via API.",
      requestId,
      request,
    });
  }
  const [target] = await db
    .select({
      id: apikeyTable.id,
      referenceId: apikeyTable.referenceId,
      metadata: apikeyTable.metadata,
    })
    .from(apikeyTable)
    .where(eq(apikeyTable.id, keyId))
    .limit(1);

  if (
    !target ||
    !keyBelongsToOrg(target, caller.userId, caller.organizationId)
  ) {
    return apiError({
      code: "TASK_NOT_FOUND",
      message: "API key not found.",
      requestId,
      request,
    });
  }
  await db
    .delete(apikeyTable)
    .where(
      and(
        eq(apikeyTable.id, keyId),
        eq(apikeyTable.referenceId, caller.userId),
      ),
    );
  await AuditLogService.record({
    organizationId: caller.organizationId,
    actorUserId: caller.userId,
    actorApiKeyId: caller.apiKeyId,
    action: "api_key.revoked",
    resourceType: "api_key",
    resourceId: keyId,
    requestId,
    ip: extractClientIp(request),
  }).catch((error: unknown) => {
    console.error("[audit-log] api_key.revoked failed:", error);
  });
  return apiOk({ id: keyId, revoked: true }, { requestId, request });
}
