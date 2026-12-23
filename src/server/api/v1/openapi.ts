import { buildSeoComponentSchemas, buildSeoPaths } from "./openapiSeoPaths";
import {
  createApiKeyRequestSchema,
  createSiteAuditRequestSchema,
  createWebhookRequestSchema,
  toJsonSchema,
} from "./schemas";

const errorSchema = {
  type: "object",
  required: ["error"],
  properties: {
    error: {
      type: "object",
      required: ["code", "message", "retryable", "request_id"],
      properties: {
        code: {
          type: "string",
          enum: [
            "INVALID_REQUEST",
            "AUTHENTICATION_FAILED",
            "PERMISSION_DENIED",
            "QUOTA_EXCEEDED",
            "PROVIDER_UNAVAILABLE",
            "RATE_LIMITED",
            "TASK_NOT_FOUND",
            "TASK_FAILED",
            "INTERNAL_ERROR",
          ],
        },
        message: { type: "string" },
        retryable: { type: "boolean" },
        request_id: { type: "string" },
        details: { type: "array", items: { type: "object" } },
      },
    },
  },
};

function jsonRes(description: string, schema: Record<string, unknown>) {
  return { description, content: { "application/json": { schema } } };
}

function envelopeOf(dataSchema: Record<string, unknown>) {
  return {
    type: "object",
    required: ["data", "meta"],
    properties: {
      data: dataSchema,
      meta: {
        type: "object",
        required: ["request_id"],
        properties: {
          request_id: { type: "string" },
          source: { type: "object" },
        },
      },
    },
  };
}

function op(
  summary: string,
  tag: string,
  okStatus: string,
  okDesc: string,
  extra: Record<string, unknown> = {},
) {
  return {
    summary,
    tags: [tag],
    ...extra,
    responses: {
      [okStatus]: jsonRes(okDesc, envelopeOf({ type: "object" })),
      "400": jsonRes("Invalid request", errorSchema),
      "401": jsonRes("Authentication failed", errorSchema),
      "403": jsonRes(
        "Permission denied or endpoint disabled on this deployment",
        errorSchema,
      ),
      "429": jsonRes("Rate limited", errorSchema),
    },
  };
}

const pathParam = (name: string) => ({
  parameters: [
    { name, in: "path", required: true, schema: { type: "string" } },
  ],
});

const jsonBody = (ref: string) => ({
  requestBody: {
    required: true,
    content: { "application/json": { schema: { $ref: ref } } },
  },
});

const pagingParams = (pathName: string) => ({
  parameters: [
    { name: pathName, in: "path", required: true, schema: { type: "string" } },
    { name: "page", in: "query", schema: { type: "integer", minimum: 1 } },
    {
      name: "page_size",
      in: "query",
      schema: { type: "integer", minimum: 1, maximum: 100 },
    },
  ],
});

function buildPaths(): Record<string, unknown> {
  return {
    "/openapi.json": {
      get: {
        summary: "OpenAPI 3.1 specification",
        security: [],
        responses: { "200": jsonRes("OpenAPI JSON", { type: "object" }) },
      },
    },
    "/account": {
      get: op(
        "Current org and API key context",
        "Account",
        "200",
        "Account summary",
      ),
    },
    "/account/usage": {
      get: op(
        "Monthly request usage and task counts",
        "Account",
        "200",
        "Usage metrics",
      ),
    },
    "/account/credits": {
      get: op(
        "Credit balance and ledger status",
        "Account",
        "200",
        "Credit summary",
      ),
    },
    "/auth/api-keys": {
      get: op("List API keys for the organization", "Auth", "200", "API keys"),
      post: op(
        "Create a scoped API key (shown once)",
        "Auth",
        "201",
        "Created key",
        jsonBody("#/components/schemas/CreateApiKeyRequest"),
      ),
    },
    "/auth/api-keys/{id}": {
      delete: op(
        "Revoke an API key",
        "Auth",
        "200",
        "Revoked",
        pathParam("id"),
      ),
    },
    "/site-audits": {
      post: op(
        "Start a first-party site audit (idempotent)",
        "Site Audits",
        "202",
        "Audit task accepted",
        {
          parameters: [
            {
              name: "Idempotency-Key",
              in: "header",
              required: false,
              schema: { type: "string" },
            },
          ],
          ...jsonBody("#/components/schemas/CreateSiteAuditRequest"),
        },
      ),
    },
    "/site-audits/{task_id}": {
      get: op(
        "Get site audit status and summary",
        "Site Audits",
        "200",
        "Audit status",
        pathParam("task_id"),
      ),
    },
    "/site-audits/{task_id}/pages": {
      get: op(
        "Paginated crawled pages",
        "Site Audits",
        "200",
        "Pages",
        pagingParams("task_id"),
      ),
    },
    "/site-audits/{task_id}/issues": {
      get: op(
        "Paginated SEO issues",
        "Site Audits",
        "200",
        "Issues",
        pagingParams("task_id"),
      ),
    },
    "/site-audits/{task_id}/cancel": {
      post: op(
        "Cancel a running site audit",
        "Site Audits",
        "200",
        "Cancelled",
        pathParam("task_id"),
      ),
    },
    "/tasks/{task_id}": {
      get: op(
        "Get task status and event log",
        "Tasks",
        "200",
        "Task details",
        pathParam("task_id"),
      ),
    },
    "/webhooks": {
      get: op(
        "List outbound webhook endpoints",
        "Webhooks",
        "200",
        "Endpoints",
      ),
      post: op(
        "Register a webhook endpoint (secret shown once)",
        "Webhooks",
        "201",
        "Created",
        jsonBody("#/components/schemas/CreateWebhookRequest"),
      ),
    },
    "/webhooks/events": {
      get: op(
        "Supported events and recent deliveries",
        "Webhooks",
        "200",
        "Webhook events",
      ),
    },
    "/webhooks/{id}": {
      delete: op(
        "Delete a webhook endpoint",
        "Webhooks",
        "200",
        "Deleted",
        pathParam("id"),
      ),
    },
    "/webhooks/{id}/rotate": {
      post: op(
        "Rotate signing secret (24h overlap)",
        "Webhooks",
        "200",
        "Rotated",
        pathParam("id"),
      ),
    },
    ...buildSeoPaths(op, jsonBody),
  };
}

export function buildOpenApiDocument(origin: string): Record<string, unknown> {
  return {
    openapi: "3.1.0",
    info: {
      title: "OpenSEO Platform API",
      version: "1.0.0",
      description:
        "SEO data platform REST API. First-party endpoints (/v1/site-audits*, /v1/on-page/analyze, /v1/backlinks/verify, /v1/backlinks/graph) and customer-authorized Google Ads (/v1/keywords/google-ads/direct) are always active. Vendor-backed endpoints (/v1/keywords/overview|suggestions, /v1/serp/*, /v1/rank-tracking/*, /v1/backlinks/summary|rows|referring-domains, /v1/domain/*, /v1/local-seo/*, /v1/ai-visibility/*) are enabled via ENABLE_VENDOR_V1_API=true for internal tools, BYO keys, or licensed deployments.",
    },
    servers: [{ url: `${origin.replace(/\/+$/, "")}/v1` }],
    security: [{ BearerAuth: [] }, { ApiKeyHeader: [] }],
    components: {
      securitySchemes: {
        BearerAuth: { type: "http", scheme: "bearer", bearerFormat: "oseo_*" },
        ApiKeyHeader: { type: "apiKey", in: "header", name: "x-api-key" },
      },
      schemas: {
        CreateApiKeyRequest: toJsonSchema(createApiKeyRequestSchema),
        CreateSiteAuditRequest: toJsonSchema(createSiteAuditRequestSchema),
        CreateWebhookRequest: toJsonSchema(createWebhookRequestSchema),
        ErrorEnvelope: errorSchema,
        ...buildSeoComponentSchemas(),
      },
    },
    paths: buildPaths(),
  };
}
