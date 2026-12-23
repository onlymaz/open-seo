import type { ApiScope } from "@/shared/api-scopes";
import { withWorkspaceProviderContext } from "@/server/lib/dataforseo/workspaceContext";
import { extractClientIp } from "@/server/platform/governance/AuditLogService";
import { RateLimitService } from "@/server/platform/governance/RateLimitService";
import {
  handleAccountCredits,
  handleAccountGet,
  handleAccountUsage,
  handleApiKeyCreate,
  handleApiKeyDelete,
  handleApiKeysList,
  mapAppErrorToApiResponse,
} from "./accountHandlers";
import { authenticatePublicApiRequest, type PublicApiCaller } from "./auth";
import { apiError, createRequestId } from "./envelope";
import {
  handleSiteAuditCancel,
  handleSiteAuditCreate,
  handleSiteAuditGet,
  handleSiteAuditSubresource,
  handleTaskGet,
} from "./handlers";
import { buildOpenApiDocument } from "./openapi";
import { FIRST_PARTY_SEO_ROUTES, VENDOR_SEO_ROUTES } from "./seoRoutes";
import { isVendorV1ApiEnabled } from "./vendorHandlers";
import {
  handleWebhookCreate,
  handleWebhookDelete,
  handleWebhookEvents,
  handleWebhookRotate,
  handleWebhooksList,
} from "./webhookHandlers";

const RESTRICTED_BASE_PATHS = [
  "/v1/keywords",
  "/v1/serp",
  "/v1/rank-tracking",
  "/v1/backlinks",
  "/v1/domain",
  "/v1/local-seo",
  "/v1/ai-visibility",
] as const;

type RouteEntry = {
  method: string;
  pattern: RegExp;
  scope: ApiScope;
  rateLimit?: { bucket: string; limit: number; windowMs: number };
  handle: (ctx: {
    request: Request;
    url: URL;
    caller: PublicApiCaller;
    params: string[];
    requestId: string;
  }) => Promise<Response>;
};

const hasControlChar = (value: string) => {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return true;
  }
  return false;
};

const safeDecode = (segment: string) => {
  try {
    const decoded = decodeURIComponent(segment);
    if (decoded.includes("/") || hasControlChar(decoded)) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
};

const ROUTES: readonly RouteEntry[] = [
  {
    method: "GET",
    pattern: /^\/v1\/account$/,
    scope: "account:read",
    handle: ({ caller, requestId }) => handleAccountGet(caller, requestId),
  },
  {
    method: "GET",
    pattern: /^\/v1\/account\/usage$/,
    scope: "account:read",
    handle: ({ caller, requestId }) => handleAccountUsage(caller, requestId),
  },
  {
    method: "GET",
    pattern: /^\/v1\/account\/credits$/,
    scope: "account:read",
    handle: ({ caller, requestId }) => handleAccountCredits(caller, requestId),
  },
  {
    method: "GET",
    pattern: /^\/v1\/auth\/api-keys$/,
    scope: "account:keys:manage",
    handle: ({ caller, requestId }) => handleApiKeysList(caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/auth\/api-keys$/,
    scope: "account:keys:manage",
    handle: ({ request, caller, requestId }) =>
      handleApiKeyCreate(request, caller, requestId),
  },
  {
    method: "DELETE",
    pattern: /^\/v1\/auth\/api-keys\/([^/]+)$/,
    scope: "account:keys:manage",
    handle: ({ request, caller, params, requestId }) =>
      handleApiKeyDelete(request, caller, params[0], requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/site-audits$/,
    scope: "site-audits:write",
    handle: ({ request, caller, requestId }) =>
      handleSiteAuditCreate(request, caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/site-audits\/([^/]+)\/cancel$/,
    scope: "site-audits:write",
    handle: ({ caller, params, requestId }) =>
      handleSiteAuditCancel(caller, params[0], requestId),
  },
  {
    method: "GET",
    pattern: /^\/v1\/site-audits\/([^/]+)\/(pages|issues)$/,
    scope: "site-audits:read",
    handle: ({ url, caller, params, requestId }) =>
      handleSiteAuditSubresource(
        url,
        caller,
        params[0],
        params[1] === "pages" ? "pages" : "issues",
        requestId,
      ),
  },
  {
    method: "GET",
    pattern: /^\/v1\/site-audits\/([^/]+)$/,
    scope: "site-audits:read",
    handle: ({ caller, params, requestId }) =>
      handleSiteAuditGet(caller, params[0], requestId),
  },
  {
    method: "GET",
    pattern: /^\/v1\/tasks\/([^/]+)$/,
    scope: "tasks:read",
    handle: ({ caller, params, requestId }) =>
      handleTaskGet(caller, params[0], requestId),
  },
  {
    method: "GET",
    pattern: /^\/v1\/webhooks$/,
    scope: "webhooks:read",
    handle: ({ caller, requestId }) => handleWebhooksList(caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/webhooks$/,
    scope: "webhooks:write",
    handle: ({ request, caller, requestId }) =>
      handleWebhookCreate(request, caller, requestId),
  },
  {
    method: "GET",
    pattern: /^\/v1\/webhooks\/events$/,
    scope: "webhooks:read",
    handle: ({ caller, requestId }) => handleWebhookEvents(caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/webhooks\/([^/]+)\/rotate$/,
    scope: "webhooks:write",
    handle: ({ request, caller, params, requestId }) =>
      handleWebhookRotate(request, caller, params[0], requestId),
  },
  {
    method: "DELETE",
    pattern: /^\/v1\/webhooks\/([^/]+)$/,
    scope: "webhooks:write",
    handle: ({ request, caller, params, requestId }) =>
      handleWebhookDelete(request, caller, params[0], requestId),
  },
  ...FIRST_PARTY_SEO_ROUTES,
];

export async function handlePublicApiV1Request(
  request: Request,
): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path !== "/v1" && !path.startsWith("/v1/")) return null;

  const requestId = createRequestId();
  const method = request.method.toUpperCase();

  if (method === "GET" && path === "/v1/openapi.json") {
    return new Response(JSON.stringify(buildOpenApiDocument(url.origin)), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "x-request-id": requestId,
      },
    });
  }

  try {
    const vendorEnabled = await isVendorV1ApiEnabled();
    const candidateRoutes = vendorEnabled
      ? [...ROUTES, ...VENDOR_SEO_ROUTES]
      : ROUTES;
    for (const route of candidateRoutes) {
      if (route.method !== method) continue;
      const match = route.pattern.exec(path);
      if (!match) continue;
      const decoded = match.slice(1).map(safeDecode);
      if (decoded.some((item) => item === null)) {
        return apiError({
          code: "INVALID_REQUEST",
          message: "Malformed URL path encoding.",
          requestId,
          request,
        });
      }
      const params = decoded.filter((item): item is string => item !== null);
      const caller = await authenticatePublicApiRequest(
        request,
        route.scope,
        requestId,
      );
      if (caller instanceof Response) return caller;
      if (route.rateLimit) {
        const routeLimit = await RateLimitService.check({
          bucketKey: `api:v1:route:${route.rateLimit.bucket}:${caller.organizationId}`,
          limit: route.rateLimit.limit,
          windowMs: route.rateLimit.windowMs,
        });
        if (!routeLimit.allowed) {
          return apiError({
            code: "RATE_LIMITED",
            message: "Route rate limit exceeded. Retry later.",
            requestId,
            retryable: true,
            request,
          });
        }
      }
      return await withWorkspaceProviderContext(caller.organizationId, () =>
        route.handle({ request, url, caller, params, requestId }),
      );
    }

    const allowedMethods = candidateRoutes
      .filter((route) => route.pattern.test(path))
      .map((route) => route.method);
    if (allowedMethods.length > 0) {
      const response = apiError({
        code: "INVALID_REQUEST",
        message: `Method ${method} not allowed for ${path}.`,
        requestId,
        status: 405,
        request,
      });
      response.headers.set("allow", Array.from(new Set(allowedMethods)).join(", "));
      return response;
    }

    const isRestricted = RESTRICTED_BASE_PATHS.some(
      (base) => path === base || path.startsWith(`${base}/`),
    );
    if (isRestricted) {
      const clientIp = extractClientIp(request);
      if (clientIp) {
        const limit = await RateLimitService.check({
          bucketKey: `api:v1:preauth:${clientIp}`,
          limit: 120,
          windowMs: 60_000,
        });
        if (!limit.allowed) {
          return apiError({
            code: "RATE_LIMITED",
            message: "Too many requests from this IP address.",
            requestId,
            retryable: true,
            request,
          });
        }
      }
      return apiError({
        code: "PERMISSION_DENIED",
        message: "This endpoint is not enabled on this deployment.",
        requestId,
        request,
      });
    }

    return apiError({
      code: "TASK_NOT_FOUND",
      message: `Unknown API route: ${method} ${path}`,
      requestId,
      status: 404,
      request,
    });
  } catch (error) {
    return mapAppErrorToApiResponse(error, requestId, request);
  }
}
