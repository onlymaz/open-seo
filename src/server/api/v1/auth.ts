import { z } from "zod";
import { getAuth } from "@/lib/auth";
import { API_KEY_PREFIX } from "@/lib/auth-api-key";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { ApiKeyScopeService } from "@/server/platform/governance/ApiKeyScopeService";
import { extractClientIp } from "@/server/platform/governance/AuditLogService";
import { RateLimitService } from "@/server/platform/governance/RateLimitService";
import { TenantPolicyRepository } from "@/server/platform/governance/TenantPolicyRepository";
import type { ApiScope } from "@/shared/api-scopes";
import { apiError } from "./envelope";

const apiKeyMetadataSchema = z.looseObject({
  organizationId: z.string().min(1),
});

export interface PublicApiCaller {
  userId: string;
  userEmail: string;
  organizationId: string;
  role: string;
  apiKeyId: string;
}

const REFUSED_REQUESTS_PER_MINUTE = 120;
const DEFAULT_API_RATE_LIMIT_PER_MINUTE = 600;

function extractApiKey(request: Request): string | null {
  const headerKey = request.headers.get("x-api-key")?.trim();
  if (headerKey?.startsWith(API_KEY_PREFIX)) return headerKey;
  const authHeader = request.headers.get("authorization")?.trim();
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (token.startsWith(API_KEY_PREFIX)) return token;
  }
  return null;
}

/** Counts a refused request against its IP address; a 429 once over the limit. */
export async function limitRefusedRequests(
  request: Request,
  requestId: string,
): Promise<Response | null> {
  const clientIp = extractClientIp(request);
  if (!clientIp) return null;
  const limit = await RateLimitService.check({
    bucketKey: `api:v1:preauth:${clientIp}`,
    limit: REFUSED_REQUESTS_PER_MINUTE,
    windowMs: 60_000,
  });
  if (limit.allowed) return null;
  return apiError({
    code: "RATE_LIMITED",
    message: "Too many requests from this IP address.",
    requestId,
    retryable: true,
    headers: { "Retry-After": String(limit.retryAfterSeconds) },
    request,
  });
}

/**
 * Authenticates a public `/v1/*` caller with strict fail-closed checks:
 * IP rate limit on refused requests, valid `oseo_` key, non-null key id, live org
 * membership, explicit scope (legacy zero-row MCP keys rejected), tenant
 * policy status check on mutating routes, and persistent org rate limiting.
 */
export async function authenticatePublicApiRequest(
  request: Request,
  requiredScope: ApiScope,
  requestId: string,
): Promise<PublicApiCaller | Response> {
  // Only refused requests count against the IP address, so one server with a
  // valid key gets the full per-organization limit below.
  const refuse = async (
    code: "AUTHENTICATION_FAILED" | "PERMISSION_DENIED",
    message: string,
  ) =>
    (await limitRefusedRequests(request, requestId)) ??
    apiError({ code, message, requestId, request });

  const rawKey = extractApiKey(request);
  if (!rawKey) {
    return refuse(
      "AUTHENTICATION_FAILED",
      "Provide a valid oseo_ API key via Bearer or x-api-key header.",
    );
  }

  const verified = await getAuth().api.verifyApiKey({ body: { key: rawKey } });
  if (!verified.valid || !verified.key) {
    return refuse(
      "AUTHENTICATION_FAILED",
      "The provided API key is invalid, expired, or revoked.",
    );
  }

  const keyId = verified.key.id;
  const userId = verified.key.referenceId;
  const organizationId = apiKeyMetadataSchema.safeParse(verified.key.metadata)
    .data?.organizationId;
  if (!keyId || !organizationId) {
    return refuse(
      "PERMISSION_DENIED",
      "This API key is not bound to an active organization.",
    );
  }

  const [user, membership] = await Promise.all([
    AuthRepository.getHostedUser(userId),
    AuthRepository.getMembership(userId, organizationId),
  ]);
  if (!user?.email || !membership) {
    return refuse(
      "PERMISSION_DENIED",
      "Organization access for this API key has been revoked.",
    );
  }

  const allowed = await ApiKeyScopeService.hasScope(keyId, requiredScope, {
    allowLegacyMcpAccess: false,
  });
  if (!allowed) {
    return refuse(
      "PERMISSION_DENIED",
      `This API key is missing required scope: ${requiredScope}.`,
    );
  }

  if (request.method.toUpperCase() !== "GET") {
    const policy = await TenantPolicyRepository.getPolicy(organizationId);
    if (
      policy &&
      (policy.status === "paused" || policy.status === "past_due")
    ) {
      return apiError({
        code: "QUOTA_EXCEEDED",
        message: "Organization subscription is paused or past due.",
        requestId,
        request,
      });
    }
  }

  const rateLimit = await RateLimitService.check({
    bucketKey: `api:v1:org:${organizationId}`,
    limit: DEFAULT_API_RATE_LIMIT_PER_MINUTE,
    windowMs: 60_000,
  });
  if (!rateLimit.allowed) {
    return apiError({
      code: "RATE_LIMITED",
      message: `Rate limit exceeded (${DEFAULT_API_RATE_LIMIT_PER_MINUTE} requests per minute).`,
      requestId,
      retryable: true,
      headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
      request,
    });
  }

  return {
    userId,
    userEmail: user.email,
    organizationId,
    role: membership.role,
    apiKeyId: keyId,
  };
}
