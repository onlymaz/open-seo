import {
  resolveTargetApexDomain,
  verifyAndSaveFreeBacklink,
} from "@/server/features/backlinks/services/freeBacklinksProvider";
import { readTextUpTo } from "@/server/lib/audit/html-response";
import { analyzeHtml } from "@/server/lib/audit/page-analyzer";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { BacklinkGraphRepository } from "@/server/platform/datasets/BacklinkGraphRepository";
import {
  AuditLogService,
  extractClientIp,
} from "@/server/platform/governance/AuditLogService";
import {
  normalizeGoogleAdsHistoricalMetrics,
  normalizeGoogleAdsKeywordIdeas,
} from "@/server/platform/providers/google-ads-direct";
import { AUDIT_RULE_SET_VERSION } from "@/shared/audit-issues";
import { parseJsonBody } from "./accountHandlers";
import type { PublicApiCaller } from "./auth";
import { apiError, apiOk } from "./envelope";
import {
  detectSinglePageIssues,
  fetchPublicHtmlWithRedirects,
} from "./onPageFetch";
import {
  backlinkGraphQuerySchema,
  googleAdsDirectRequestSchema,
  onPageAnalyzeRequestSchema,
  verifyBacklinkRequestSchema,
} from "./seoSchemas";

// Google retires each version after about a year; v26 ends in November 2027:
// https://developers.google.com/google-ads/api/docs/sunset-dates
const GOOGLE_ADS_API_VERSION = "v26";
const MAX_GOOGLE_ADS_BYTES = 1_000_000;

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

async function safeAudit(
  args: {
    request: Request;
    caller: PublicApiCaller;
    requestId: string;
  },
  action: string,
  resourceType: string,
  metadata: Record<string, unknown>,
) {
  await AuditLogService.record({
    organizationId: args.caller.organizationId,
    actorUserId: args.caller.userId,
    actorApiKeyId: args.caller.apiKeyId,
    action,
    resourceType,
    metadata,
    requestId: args.requestId,
    ip: extractClientIp(args.request),
  }).catch((error) => {
    console.warn(
      "[api-v1] audit log write failed:",
      error instanceof Error ? error.message : String(error),
    );
  });
}

export async function handleOnPageAnalyze(
  request: Request,
  _caller: PublicApiCaller,
  requestId: string,
) {
  const parsed = onPageAnalyzeRequestSchema.safeParse(
    await parseJsonBody(request),
  );
  if (!parsed.success) {
    return invalidBody(request, requestId, parsed.error.issues);
  }
  const fetched = await fetchPublicHtmlWithRedirects(parsed.data.url);
  const analysis = analyzeHtml(
    fetched.html,
    fetched.finalUrl,
    fetched.statusCode,
    fetched.responseTimeMs,
    fetched.redirectUrl,
  );
  const internalLinks = analysis.links.filter((l) => l.isInternal).length;
  const externalLinks = analysis.links.length - internalLinks;
  const missingAltCount = analysis.images.filter(
    (img) => img.alt === null || img.alt === "",
  ).length;

  return apiOk(
    {
      url: analysis.url,
      status_code: analysis.statusCode,
      redirect_url: analysis.redirectUrl,
      response_time_ms: analysis.responseTimeMs,
      title: analysis.title,
      title_length: analysis.title.length,
      meta_description: analysis.metaDescription,
      meta_description_length: analysis.metaDescription.length,
      canonical: analysis.canonical,
      robots_meta: analysis.robotsMeta,
      og_title: analysis.ogTitle,
      og_description: analysis.ogDescription,
      og_image: analysis.ogImage,
      h1s: analysis.h1s,
      heading_order: analysis.headingOrder,
      word_count: analysis.wordCount,
      javascript_shell: analysis.javascriptShell,
      has_structured_data: analysis.hasStructuredData,
      hreflang_tags: analysis.hreflangTags,
      links_summary: {
        total: analysis.links.length,
        internal: internalLinks,
        external: externalLinks,
      },
      images_summary: {
        total: analysis.images.length,
        missing_alt: missingAltCount,
      },
      issues: detectSinglePageIssues(analysis),
    },
    {
      requestId,
      request,
      source: {
        collection_method: "first_party_http_fetch",
        observed_at: new Date().toISOString(),
        license_class: "first_party",
        transformation_version: AUDIT_RULE_SET_VERSION,
        source_id: "first-party/on-page-analyzer",
      },
    },
  );
}

export async function handleBacklinkVerify(
  request: Request,
  caller: PublicApiCaller,
  requestId: string,
) {
  const parsed = verifyBacklinkRequestSchema.safeParse(
    await parseJsonBody(request),
  );
  if (!parsed.success) {
    return invalidBody(request, requestId, parsed.error.issues);
  }
  const verified = await verifyAndSaveFreeBacklink({
    organizationId: caller.organizationId,
    target: parsed.data.target,
    sourceUrl: parsed.data.source_url,
  });
  await safeAudit(
    { request, caller, requestId },
    "backlinks.verify",
    "backlink",
    {
      target: resolveTargetApexDomain(parsed.data.target),
      sourceHost: new URL(parsed.data.source_url).hostname,
      verifiedLive: verified.verifiedLive,
      httpStatus: verified.httpStatus,
    },
  );
  return apiOk(
    {
      verified_live: verified.verifiedLive,
      http_status: verified.httpStatus,
      backlink: {
        domain_from: verified.row.domainFrom,
        url_from: verified.row.urlFrom,
        url_to: verified.row.urlTo,
        anchor: verified.row.anchor,
        is_dofollow: verified.row.isDofollow,
        rel_attributes: verified.row.relAttributes,
        is_lost: verified.row.isLost,
        is_broken: verified.row.isBroken,
        domain_from_rank: verified.row.domainFromRank,
        spam_score: verified.row.spamScore,
        first_seen: verified.row.firstSeen,
        last_seen: verified.row.lastSeen,
      },
    },
    {
      requestId,
      request,
      source: {
        collection_method: "first_party_http_verify",
        observed_at: new Date().toISOString(),
        license_class: "first_party",
        transformation_version: "backlink-verifier/1.0",
        source_id: "first-party/http-link-verifier",
      },
    },
  );
}

export async function handleBacklinkGraphGet(
  request: Request,
  url: URL,
  caller: PublicApiCaller,
  requestId: string,
) {
  const parsed = backlinkGraphQuerySchema.safeParse({
    target_domain: url.searchParams.get("target_domain") ?? "",
    limit: url.searchParams.get("limit") ?? 100,
  });
  if (!parsed.success) {
    return invalidBody(request, requestId, parsed.error.issues);
  }
  const normalizedTarget = resolveTargetApexDomain(parsed.data.target_domain);
  const edges = await BacklinkGraphRepository.listEdgesForTarget(
    caller.organizationId,
    normalizedTarget,
    parsed.data.limit,
  );
  return apiOk(
    {
      target_domain: normalizedTarget,
      edges: edges.map((e) => ({
        id: e.id,
        source_domain: e.sourceDomain,
        source_url: e.sourceUrl,
        target_url: e.targetUrl,
        anchor: e.anchor,
        is_dofollow: e.isDofollow,
        is_lost: e.isLost,
        is_broken: e.isBroken,
        spam_score: e.spamScore,
        source_id: e.sourceId,
        confidence: e.confidence,
        first_seen_at: e.firstSeenAt,
        last_seen_at: e.lastSeenAt,
      })),
    },
    {
      requestId,
      request,
      source: {
        collection_method: "first_party_relational_graph",
        observed_at: new Date().toISOString(),
        license_class: "first_party",
        transformation_version: "backlink-graph/1.0",
        source_id: "first-party/backlink-graph",
      },
    },
  );
}

export async function handleGoogleAdsDirect(
  request: Request,
  caller: PublicApiCaller,
  requestId: string,
) {
  const parsed = googleAdsDirectRequestSchema.safeParse(
    await parseJsonBody(request),
  );
  if (!parsed.success) {
    return invalidBody(request, requestId, parsed.error.issues);
  }
  const usedOperatorDevToken = !parsed.data.developer_token;
  const developerToken =
    parsed.data.developer_token ||
    (await getOptionalEnvValue("GOOGLE_ADS_DEVELOPER_TOKEN"));
  if (!developerToken) {
    return apiError({
      code: "INVALID_REQUEST",
      message: "Missing developer_token. Provide it in the request.",
      requestId,
      request,
    });
  }

  const endpoint =
    parsed.data.mode === "keyword_ideas"
      ? `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${parsed.data.customer_id}:generateKeywordIdeas`
      : `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}/customers/${parsed.data.customer_id}:generateKeywordHistoricalMetrics`;

  const body =
    parsed.data.mode === "keyword_ideas"
      ? {
          keywordSeed: { keywords: parsed.data.keywords },
          geoTargetConstants: parsed.data.geo_target_constants,
          language: parsed.data.language_constant,
        }
      : {
          keywords: parsed.data.keywords,
          geoTargetConstants: parsed.data.geo_target_constants,
          language: parsed.data.language_constant,
        };

  const headers: Record<string, string> = {
    "content-type": "application/json",
    authorization: `Bearer ${parsed.data.access_token}`,
    "developer-token": developerToken,
  };
  if (parsed.data.login_customer_id) {
    headers["login-customer-id"] = parsed.data.login_customer_id;
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      redirect: "manual",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return apiError({
      code: "PROVIDER_UNAVAILABLE",
      message: "Google Ads API request failed or timed out.",
      requestId,
      retryable: true,
      request,
    });
  }
  await safeAudit(
    { request, caller, requestId },
    "keywords.google_ads_direct",
    "google_ads",
    {
      mode: parsed.data.mode,
      keywordCount: parsed.data.keywords.length,
      usedOperatorDevToken,
      upstreamStatus: response.status,
    },
  );
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    return apiError({
      code: "PROVIDER_UNAVAILABLE",
      message: "Google Ads API returned an unexpected redirect.",
      requestId,
      retryable: false,
      request,
    });
  }
  if (!response.ok) {
    await response.body?.cancel();
    const isAuth = response.status === 401 || response.status === 403;
    const isClientErr =
      response.status === 400 ||
      response.status === 404 ||
      response.status === 422;
    return apiError({
      code: isAuth
        ? "AUTHENTICATION_FAILED"
        : isClientErr
          ? "INVALID_REQUEST"
          : "PROVIDER_UNAVAILABLE",
      message: `Google Ads API returned HTTP ${response.status}.`,
      requestId,
      retryable: response.status >= 500 || response.status === 429,
      request,
    });
  }

  let metrics;
  try {
    const rawText = await readTextUpTo(response, MAX_GOOGLE_ADS_BYTES);
    const rawJson: unknown = JSON.parse(rawText);
    metrics =
      parsed.data.mode === "keyword_ideas"
        ? normalizeGoogleAdsKeywordIdeas(rawJson)
        : normalizeGoogleAdsHistoricalMetrics(rawJson);
  } catch {
    return apiError({
      code: "PROVIDER_UNAVAILABLE",
      message: "Google Ads API returned an unreadable or malformed response.",
      requestId,
      retryable: false,
      request,
    });
  }

  return apiOk(
    { mode: parsed.data.mode, results: metrics },
    {
      requestId,
      request,
      source: {
        collection_method: "customer_oauth_api",
        observed_at: new Date().toISOString(),
        license_class: "customer_authorized",
        transformation_version: "google-ads-direct/1.0",
        source_id: "official/google-ads-direct",
      },
    },
  );
}
