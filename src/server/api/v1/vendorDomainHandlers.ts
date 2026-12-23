import { AiVisibilityService } from "@/server/features/ai-visibility/services/AiVisibilityService";
import { BacklinksService } from "@/server/features/backlinks/services/BacklinksService";
import { DomainService } from "@/server/features/domain/services/DomainService";
import { LocalSeoService } from "@/server/features/local-seo/services/LocalSeoService";
import { createDataforseoClient } from "@/server/lib/dataforseo";
import {
  AI_SCORING_VERSION,
  evaluateAiVisibilityResponse,
} from "@/server/platform/providers/ai-prompt-contract";
import { parseJsonBody } from "./accountHandlers";
import type { PublicApiCaller } from "./auth";
import { apiOk } from "./envelope";
import {
  aiResponseRequestSchema,
  backlinksOverviewRequestSchema,
  backlinksRowsRequestSchema,
  domainOverviewRequestSchema,
  domainPagedRequestSchema,
  localSeoSearchRequestSchema,
  referringDomainsRequestSchema,
} from "./seoSchemas";
import {
  billingOf,
  invalidBody,
  recordVendorAudit,
  requireOrgProject,
  requireProjectIdParam,
  vendorSource,
} from "./vendorHandlers";

export async function handleBacklinksOverview(
  request: Request,
  caller: PublicApiCaller,
  requestId: string,
) {
  const parsed = backlinksOverviewRequestSchema.safeParse(
    await parseJsonBody(request),
  );
  if (!parsed.success) {
    return invalidBody(request, requestId, parsed.error.issues);
  }
  const data = await BacklinksService.profileOverview(
    { target: parsed.data.target, scope: parsed.data.scope },
    billingOf(caller),
  );
  await recordVendorAudit(
    { request, caller, requestId },
    "vendor.backlinks.summary",
    "backlinks",
    { scope: parsed.data.scope },
  );
  return apiOk(data, {
    requestId,
    request,
    source: vendorSource("backlinks"),
  });
}

export async function handleBacklinksRows(
  request: Request,
  caller: PublicApiCaller,
  requestId: string,
) {
  const parsed = backlinksRowsRequestSchema.safeParse(
    await parseJsonBody(request),
  );
  if (!parsed.success) {
    return invalidBody(request, requestId, parsed.error.issues);
  }
  const data = await BacklinksService.profileBacklinksPage(
    {
      target: parsed.data.target,
      scope: parsed.data.scope,
      page: parsed.data.page,
      pageSize: parsed.data.page_size,
      sortField: parsed.data.sort_field,
      sortOrder: parsed.data.sort_order,
      filters: {},
      mode: parsed.data.mode,
    },
    billingOf(caller),
    { hideSpam: parsed.data.hide_spam },
  );
  await recordVendorAudit(
    { request, caller, requestId },
    "vendor.backlinks.rows",
    "backlinks",
    { scope: parsed.data.scope, page: parsed.data.page },
  );
  return apiOk(data, {
    requestId,
    request,
    source: vendorSource("backlinks"),
  });
}

export async function handleReferringDomains(
  request: Request,
  caller: PublicApiCaller,
  requestId: string,
) {
  const parsed = referringDomainsRequestSchema.safeParse(
    await parseJsonBody(request),
  );
  if (!parsed.success) {
    return invalidBody(request, requestId, parsed.error.issues);
  }
  const data = await BacklinksService.profileReferringDomainsPage(
    {
      target: parsed.data.target,
      scope: parsed.data.scope,
      page: parsed.data.page,
      pageSize: parsed.data.page_size,
      sortField: parsed.data.sort_field,
      sortOrder: parsed.data.sort_order,
      filters: {},
    },
    billingOf(caller),
    { hideSpam: parsed.data.hide_spam },
  );
  await recordVendorAudit(
    { request, caller, requestId },
    "vendor.backlinks.referring_domains",
    "backlinks",
    { scope: parsed.data.scope, page: parsed.data.page },
  );
  return apiOk(data, {
    requestId,
    request,
    source: vendorSource("backlinks"),
  });
}

export async function handleDomainOverview(
  request: Request,
  caller: PublicApiCaller,
  requestId: string,
) {
  const parsed = domainOverviewRequestSchema.safeParse(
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
  const data = await DomainService.getOverview(
    {
      projectId: project.id,
      domain: parsed.data.domain,
      scope: parsed.data.scope,
      locationCode: parsed.data.location_code,
      languageCode: parsed.data.language_code,
    },
    billingOf(caller, project.id),
  );
  await recordVendorAudit(
    { request, caller, requestId },
    "vendor.domain.overview",
    "domain",
    { projectId: project.id, locationCode: parsed.data.location_code },
  );
  return apiOk(data, { requestId, request, source: vendorSource("domain") });
}

export async function handleDomainPaged(
  request: Request,
  caller: PublicApiCaller,
  mode: "keywords" | "pages",
  requestId: string,
) {
  const parsed = domainPagedRequestSchema.safeParse(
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
  const base = {
    projectId: project.id,
    domain: parsed.data.domain,
    scope: parsed.data.scope,
    locationCode: parsed.data.location_code,
    languageCode: parsed.data.language_code,
    page: parsed.data.page,
    pageSize: parsed.data.page_size,
    sortOrder: parsed.data.sort_order,
    filters: {},
    search: parsed.data.search,
  };
  const data =
    mode === "keywords"
      ? await DomainService.getKeywordsPage(
          { ...base, sortMode: "traffic" },
          billingOf(caller, project.id),
        )
      : await DomainService.getPagesPage(
          { ...base, sortMode: "traffic" },
          billingOf(caller, project.id),
        );
  await recordVendorAudit(
    { request, caller, requestId },
    mode === "keywords" ? "vendor.domain.ranked_keywords" : "vendor.domain.top_pages",
    "domain",
    { projectId: project.id, page: parsed.data.page },
  );
  return apiOk(data, { requestId, request, source: vendorSource("domain") });
}

export async function handleLocalSeoSearch(
  request: Request,
  caller: PublicApiCaller,
  requestId: string,
) {
  const parsed = localSeoSearchRequestSchema.safeParse(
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
  const businesses = await LocalSeoService.lookupBusiness(
    project.id,
    parsed.data.query,
    parsed.data.location_name,
    parsed.data.language_code,
    billingOf(caller, project.id),
  );
  await recordVendorAudit(
    { request, caller, requestId },
    "vendor.local_seo.search",
    "local_seo",
    { projectId: project.id },
  );
  return apiOk(
    { businesses },
    { requestId, request, source: vendorSource("local-seo") },
  );
}

export async function handleAiTrackersGet(
  request: Request,
  url: URL,
  caller: PublicApiCaller,
  requestId: string,
) {
  const projectId = requireProjectIdParam(url, request, requestId);
  if (projectId instanceof Response) return projectId;
  const project = await requireOrgProject(projectId, caller, requestId, request);
  if (project instanceof Response) return project;
  const tracker = await AiVisibilityService.getTracker({ projectId: project.id });
  return apiOk(tracker, {
    requestId,
    request,
    source: vendorSource("ai-visibility"),
  });
}

export async function handleAiResponseLive(
  request: Request,
  caller: PublicApiCaller,
  requestId: string,
) {
  const parsed = aiResponseRequestSchema.safeParse(await parseJsonBody(request));
  if (!parsed.success) {
    return invalidBody(request, requestId, parsed.error.issues);
  }
  const client = createDataforseoClient(billingOf(caller));
  const result = await client.aiSearch.llmResponse({
    modelSlug: parsed.data.model_slug,
    modelName: parsed.data.model_name,
    userPrompt: parsed.data.prompt,
    webSearch: parsed.data.web_search,
    maxOutputTokens: parsed.data.max_output_tokens,
    webSearchCountryCode: parsed.data.web_search_country_code,
  });
  const answerParts: string[] = [];
  const citedUrls: string[] = [];
  for (const item of result.items ?? []) {
    for (const section of item.sections ?? []) {
      if (section.text) answerParts.push(section.text);
      for (const annotation of section.annotations ?? []) {
        if (annotation.url) citedUrls.push(annotation.url);
      }
    }
  }
  const evaluation =
    parsed.data.target_domain || (parsed.data.target_brands?.length ?? 0) > 0
      ? evaluateAiVisibilityResponse({
          modelId: result.model_name ?? parsed.data.model_name,
          answerText: answerParts.join("\n"),
          citedUrls,
          targetBrands: parsed.data.target_brands ?? [],
          targetDomain: parsed.data.target_domain ?? "",
        })
      : null;
  await recordVendorAudit(
    { request, caller, requestId },
    "vendor.ai_visibility.response",
    "ai_visibility",
    {
      modelSlug: parsed.data.model_slug,
      webSearch: parsed.data.web_search,
      maxOutputTokens: parsed.data.max_output_tokens,
    },
  );
  return apiOk(
    { response: result, evaluation, scoring_version: AI_SCORING_VERSION },
    { requestId, request, source: vendorSource("ai-visibility") },
  );
}
