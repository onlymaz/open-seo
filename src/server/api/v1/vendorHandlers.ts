import { KeywordResearchService } from "@/server/features/keywords/services/KeywordResearchService";
import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { RankTrackingService } from "@/server/features/rank-tracking/services/RankTrackingService";
import { fetchSerpLocationsForCountry } from "@/server/lib/dataforseo/serp-locations";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { SerpObservationRepository } from "@/server/platform/datasets/SerpObservationRepository";
import {
  AuditLogService,
  extractClientIp,
} from "@/server/platform/governance/AuditLogService";
import { parseJsonBody } from "./accountHandlers";
import type { PublicApiCaller } from "./auth";
import { apiError, apiOk } from "./envelope";
import {
  keywordsResearchRequestSchema,
  serpLiveRequestSchema,
} from "./seoSchemas";

export async function isVendorV1ApiEnabled(): Promise<boolean> {
  const value = await getOptionalEnvValue("ENABLE_VENDOR_V1_API");
  return value === "true" || value === "1";
}

export function billingOf(caller: PublicApiCaller, projectId?: string) {
  return {
    organizationId: caller.organizationId,
    userId: caller.userId,
    userEmail: caller.userEmail,
    ...(projectId ? { projectId } : {}),
  };
}

export function vendorSource(capability: string) {
  return {
    collection_method: "licensed_upstream_api",
    observed_at: new Date().toISOString(),
    license_class: "licensed" as const,
    transformation_version: `${capability}/1.0`,
    source_id: "vendor/dataforseo",
  };
}

export function invalidBody(
  request: Request,
  requestId: string,
  issues: Array<{ path: PropertyKey[]; message: string }>,
) {
  return apiError({
    code: "INVALID_REQUEST",
    message: "Invalid request payload.",
    requestId,
    details: issues.map((i) => ({ field: i.path.join("."), issue: i.message })),
    request,
  });
}

export function requireProjectIdParam(
  url: URL,
  request: Request,
  requestId: string,
): string | Response {
  const projectId = (url.searchParams.get("project_id") ?? "").trim();
  if (!projectId) {
    return apiError({
      code: "INVALID_REQUEST",
      message: "project_id query parameter is required.",
      requestId,
      request,
    });
  }
  return projectId;
}

export async function requireOrgProject(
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

export async function recordVendorAudit(
  ctx: {
    request: Request;
    caller: PublicApiCaller;
    requestId: string;
  },
  action: string,
  resourceType: string,
  metadata: Record<string, unknown>,
) {
  await AuditLogService.record({
    organizationId: ctx.caller.organizationId,
    actorUserId: ctx.caller.userId,
    actorApiKeyId: ctx.caller.apiKeyId,
    action,
    resourceType,
    metadata,
    requestId: ctx.requestId,
    ip: extractClientIp(ctx.request),
  }).catch((error) => {
    console.warn(
      "[api-v1] vendor audit log write failed:",
      error instanceof Error ? error.message : String(error),
    );
  });
}

export async function handleKeywordsResearch(
  request: Request,
  caller: PublicApiCaller,
  requestId: string,
  forcedMode?: "suggestions",
) {
  const parsed = keywordsResearchRequestSchema.safeParse(
    await parseJsonBody(request),
  );
  if (!parsed.success) {
    return invalidBody(request, requestId, parsed.error.issues);
  }
  const project = await requireOrgProject(
    parsed.data.project_id,
    caller,
    requestId,
    request,
  );
  if (project instanceof Response) return project;
  const result = await KeywordResearchService.research(
    {
      projectId: project.id,
      keywords: parsed.data.keywords,
      locationCode: parsed.data.location_code,
      languageCode: parsed.data.language_code,
      resultLimit: parsed.data.result_limit,
      mode: forcedMode ?? parsed.data.mode,
      locationName: parsed.data.location_name,
      clickstream: parsed.data.clickstream,
      groupKeywords: parsed.data.group_keywords,
    },
    billingOf(caller, project.id),
  );
  await recordVendorAudit(
    { request, caller, requestId },
    forcedMode ? "vendor.keywords.suggestions" : "vendor.keywords.overview",
    "keywords",
    {
      projectId: project.id,
      keywordCount: parsed.data.keywords.length,
      locationCode: parsed.data.location_code,
    },
  );
  return apiOk(result, {
    requestId,
    request,
    source: vendorSource("keywords"),
  });
}

export async function handleSerpLive(
  request: Request,
  caller: PublicApiCaller,
  requestId: string,
) {
  const parsed = serpLiveRequestSchema.safeParse(await parseJsonBody(request));
  if (!parsed.success) {
    return invalidBody(request, requestId, parsed.error.issues);
  }
  const project = await requireOrgProject(
    parsed.data.project_id,
    caller,
    requestId,
    request,
  );
  if (project instanceof Response) return project;
  const result = await KeywordResearchService.getSerpAnalysis(
    {
      projectId: project.id,
      keyword: parsed.data.keyword,
      locationCode: parsed.data.location_code,
      languageCode: parsed.data.language_code,
      depth: parsed.data.depth,
      locationName: parsed.data.location_name,
    },
    billingOf(caller, project.id),
  );
  await SerpObservationRepository.recordSerpObservation({
    organizationId: caller.organizationId,
    query: parsed.data.keyword,
    market: String(parsed.data.location_code),
    language: parsed.data.language_code,
    location: parsed.data.location_name ?? String(parsed.data.location_code),
    device: "desktop",
    resultDepth: result.depth,
    sourceId: "vendor/dataforseo",
    dataKind: "observed",
    results: result.items,
  }).catch((error) => {
    console.warn(
      "[api-v1] serp observation persist failed:",
      error instanceof Error ? error.message : String(error),
    );
  });
  await recordVendorAudit(
    { request, caller, requestId },
    "vendor.serp.live",
    "serp",
    {
      projectId: project.id,
      locationCode: parsed.data.location_code,
      depth: parsed.data.depth,
    },
  );
  return apiOk(result, { requestId, request, source: vendorSource("serp") });
}

export async function handleSerpLocations(
  request: Request,
  url: URL,
  requestId: string,
) {
  const country = (url.searchParams.get("country") ?? "us").trim().toLowerCase();
  if (!/^[a-z]{2}$/.test(country)) {
    return apiError({
      code: "INVALID_REQUEST",
      message: "country must be a 2-letter ISO code.",
      requestId,
      request,
    });
  }
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 120).toLowerCase();
  const locations = await fetchSerpLocationsForCountry(country);
  const filtered = q
    ? locations.filter((l) => l.displayLabel.toLowerCase().includes(q))
    : locations;
  return apiOk(
    { country, total: filtered.length, locations: filtered.slice(0, 100) },
    { requestId, request, source: vendorSource("serp-locations") },
  );
}

export async function handleRankTrackingConfigs(
  request: Request,
  url: URL,
  caller: PublicApiCaller,
  requestId: string,
) {
  const projectId = requireProjectIdParam(url, request, requestId);
  if (projectId instanceof Response) return projectId;
  const project = await requireOrgProject(projectId, caller, requestId, request);
  if (project instanceof Response) return project;
  const configs = await RankTrackingService.getConfigs(project.id);
  return apiOk(
    { configs },
    { requestId, request, source: vendorSource("rank-tracking") },
  );
}

export async function handleRankTrackingResults(
  request: Request,
  url: URL,
  caller: PublicApiCaller,
  configId: string,
  requestId: string,
) {
  const projectId = requireProjectIdParam(url, request, requestId);
  if (projectId instanceof Response) return projectId;
  const project = await requireOrgProject(projectId, caller, requestId, request);
  if (project instanceof Response) return project;
  const tracker = await RankTrackingService.getTracker(configId, project.id);
  return apiOk(tracker, {
    requestId,
    request,
    source: vendorSource("rank-tracking"),
  });
}
