import { importBingWebmasterBacklinks } from "@/server/features/backlinks/services/bingWebmasterBacklinks";
import { resolveTargetApexDomain } from "@/server/features/backlinks/services/freeBacklinksProvider";
import {
  GscNotConnectedError,
  GscService,
} from "@/server/features/gsc/services/GscService";
import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { GscApiError, GscTokenError } from "@/server/lib/gscErrors";
import {
  AuditLogService,
  extractClientIp,
} from "@/server/platform/governance/AuditLogService";
import { mapAppErrorToApiResponse, parseJsonBody } from "./accountHandlers";
import type { PublicApiCaller } from "./auth";
import { apiError, apiOk } from "./envelope";
import {
  bingBacklinksImportRequestSchema,
  gscInspectRequestSchema,
  gscPerformanceRequestSchema,
} from "./seoSchemas";

function invalidBody(
  request: Request,
  requestId: string,
  issues: Array<{ path: PropertyKey[]; message: string }>,
) {
  return apiError({
    code: "INVALID_REQUEST",
    message: "Invalid request payload.",
    requestId,
    details: issues.map((i) => ({
      field: i.path.join("."),
      issue: i.message,
    })),
    request,
  });
}

function mapGscError(error: unknown, requestId: string, request: Request) {
  if (error instanceof GscNotConnectedError) {
    return apiError({
      code: "TASK_NOT_FOUND",
      message:
        "No Google Search Console property is connected to this project.",
      requestId,
      status: 404,
      request,
    });
  }
  if (error instanceof GscTokenError) {
    return apiError({
      code: "AUTHENTICATION_FAILED",
      message:
        "Google Search Console authorization expired. Reconnect it in the app.",
      requestId,
      request,
    });
  }
  if (error instanceof GscApiError) {
    const isAuth = error.status === 401 || error.status === 403;
    return apiError({
      code: isAuth
        ? "AUTHENTICATION_FAILED"
        : error.status === 400
          ? "INVALID_REQUEST"
          : "PROVIDER_UNAVAILABLE",
      message: `Google Search Console returned HTTP ${error.status}.`,
      requestId,
      retryable: error.status >= 500 || error.status === 429,
      request,
    });
  }
  return mapAppErrorToApiResponse(error, requestId, request);
}

async function requireAccessibleProject(
  projectId: string,
  caller: PublicApiCaller,
  requestId: string,
  request: Request,
) {
  const project = await ProjectRepository.getProjectForOrganization(
    projectId,
    caller.organizationId,
  );
  if (!project) {
    return apiError({
      code: "PERMISSION_DENIED",
      message: "Project not accessible in this organization.",
      requestId,
      request,
    });
  }
  return project;
}

export async function handleGscPerformance(
  request: Request,
  caller: PublicApiCaller,
  requestId: string,
) {
  const parsed = gscPerformanceRequestSchema.safeParse(
    await parseJsonBody(request),
  );
  if (!parsed.success) {
    return invalidBody(request, requestId, parsed.error.issues);
  }
  const project = await requireAccessibleProject(
    parsed.data.project_id,
    caller,
    requestId,
    request,
  );
  if (project instanceof Response) return project;

  try {
    const result = await GscService.getPerformance({
      projectId: project.id,
      dimensions: parsed.data.dimensions,
      dateRange: parsed.data.date_range,
      startDate: parsed.data.start_date,
      endDate: parsed.data.end_date,
      filters: parsed.data.filters,
      rowLimit: parsed.data.row_limit,
      startRow: parsed.data.start_row,
      type: parsed.data.type,
      dataState: parsed.data.data_state,
    });
    return apiOk(
      {
        site_url: result.siteUrl,
        row_count: result.rows.length,
        request: {
          start_date: result.request.startDate,
          end_date: result.request.endDate,
          dimensions: result.request.dimensions ?? [],
          row_limit: result.request.rowLimit ?? null,
          start_row: result.request.startRow ?? 0,
          type: result.request.type ?? "web",
        },
        rows: result.rows,
      },
      {
        requestId,
        request,
        source: {
          collection_method: "customer_oauth_api",
          observed_at: new Date().toISOString(),
          license_class: "customer_authorized",
          transformation_version: "gsc-analytics/1.0",
          source_id: "official/google-search-console",
        },
      },
    );
  } catch (error) {
    return mapGscError(error, requestId, request);
  }
}

export async function handleGscInspect(
  request: Request,
  caller: PublicApiCaller,
  requestId: string,
) {
  const parsed = gscInspectRequestSchema.safeParse(
    await parseJsonBody(request),
  );
  if (!parsed.success) {
    return invalidBody(request, requestId, parsed.error.issues);
  }
  const project = await requireAccessibleProject(
    parsed.data.project_id,
    caller,
    requestId,
    request,
  );
  if (project instanceof Response) return project;

  try {
    const result = await GscService.inspectUrls({
      projectId: project.id,
      urls: parsed.data.urls,
      languageCode: parsed.data.language_code,
    });
    return apiOk(
      {
        site_url: result.siteUrl,
        results: result.results,
      },
      {
        requestId,
        request,
        source: {
          collection_method: "customer_oauth_api",
          observed_at: new Date().toISOString(),
          license_class: "customer_authorized",
          transformation_version: "gsc-url-inspection/1.0",
          source_id: "official/google-search-console",
        },
      },
    );
  } catch (error) {
    return mapGscError(error, requestId, request);
  }
}

export async function handleBingBacklinksImport(
  request: Request,
  caller: PublicApiCaller,
  requestId: string,
) {
  const parsed = bingBacklinksImportRequestSchema.safeParse(
    await parseJsonBody(request),
  );
  if (!parsed.success) {
    return invalidBody(request, requestId, parsed.error.issues);
  }
  const usedServerKey = !parsed.data.api_key;
  const result = await importBingWebmasterBacklinks({
    organizationId: caller.organizationId,
    target: parsed.data.target,
    apiKey: parsed.data.api_key,
  });
  await AuditLogService.record({
    organizationId: caller.organizationId,
    actorUserId: caller.userId,
    actorApiKeyId: caller.apiKeyId,
    action: "backlinks.import_bing",
    resourceType: "backlink",
    metadata: {
      target: resolveTargetApexDomain(parsed.data.target),
      usedServerKey,
      status: result.status,
      importedCount: result.status === "ok" ? result.importedCount : 0,
    },
    requestId,
    ip: extractClientIp(request),
  }).catch((error) => {
    console.warn(
      "[api-v1] audit log write failed:",
      error instanceof Error ? error.message : String(error),
    );
  });

  if (result.status === "no_key") {
    return apiError({
      code: "INVALID_REQUEST",
      message:
        "Missing Bing Webmaster API key (provide api_key or configure BING_WEBMASTER_API_KEY on self-hosted installs).",
      requestId,
      request,
    });
  }
  if (result.status === "rejected") {
    return apiError({
      code: "AUTHENTICATION_FAILED",
      message:
        "Bing Webmaster Tools rejected the API key or target site is unverified.",
      requestId,
      request,
    });
  }

  return apiOk(
    {
      target: resolveTargetApexDomain(parsed.data.target),
      imported_count: result.importedCount,
      total_stored: result.totalStored,
    },
    {
      requestId,
      request,
      source: {
        collection_method: "customer_oauth_api",
        observed_at: new Date().toISOString(),
        license_class: "customer_authorized",
        transformation_version: "bing-backlinks/1.0",
        source_id: "official/bing-webmaster",
      },
    },
  );
}
