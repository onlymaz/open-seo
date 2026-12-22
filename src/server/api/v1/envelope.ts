type PublicApiErrorCode =
  | "INVALID_REQUEST"
  | "AUTHENTICATION_FAILED"
  | "PERMISSION_DENIED"
  | "QUOTA_EXCEEDED"
  | "PROVIDER_UNAVAILABLE"
  | "RATE_LIMITED"
  | "TASK_NOT_FOUND"
  | "TASK_FAILED"
  | "INTERNAL_ERROR";

interface ProvenanceMeta {
  collection_method: string;
  observed_at: string;
  license_class: string;
  transformation_version: string;
  source_id?: string;
}

const STATUS_BY_CODE: Record<PublicApiErrorCode, number> = {
  INVALID_REQUEST: 400,
  AUTHENTICATION_FAILED: 401,
  PERMISSION_DENIED: 403,
  QUOTA_EXCEEDED: 402,
  PROVIDER_UNAVAILABLE: 503,
  RATE_LIMITED: 429,
  TASK_NOT_FOUND: 404,
  TASK_FAILED: 422,
  INTERNAL_ERROR: 500,
};

export function createRequestId(): string {
  return `req_${crypto.randomUUID()}`;
}

function applySecurityHeaders(
  headers: Headers,
  requestId: string,
  request?: Request,
) {
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  headers.set("x-request-id", requestId);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  if (request && new URL(request.url).protocol === "https:") {
    headers.set("strict-transport-security", "max-age=31536000");
  }
}

export function apiOk(
  data: unknown,
  options: {
    requestId: string;
    status?: number;
    source?: ProvenanceMeta;
    headers?: HeadersInit;
    request?: Request;
  },
): Response {
  const headers = new Headers(options.headers);
  applySecurityHeaders(headers, options.requestId, options.request);
  return new Response(
    JSON.stringify({
      data,
      meta: {
        request_id: options.requestId,
        ...(options.source ? { source: options.source } : {}),
      },
    }),
    { status: options.status ?? 200, headers },
  );
}

export function apiError(options: {
  code: PublicApiErrorCode;
  message: string;
  requestId: string;
  retryable?: boolean;
  status?: number;
  details?: Array<{ field?: string; issue: string }>;
  headers?: HeadersInit;
  request?: Request;
}): Response {
  const headers = new Headers(options.headers);
  applySecurityHeaders(headers, options.requestId, options.request);
  return new Response(
    JSON.stringify({
      error: {
        code: options.code,
        message: options.message,
        retryable:
          options.retryable ??
          (options.code === "RATE_LIMITED" ||
            options.code === "PROVIDER_UNAVAILABLE"),
        request_id: options.requestId,
        ...(options.details ? { details: options.details } : {}),
      },
    }),
    { status: options.status ?? STATUS_BY_CODE[options.code], headers },
  );
}
