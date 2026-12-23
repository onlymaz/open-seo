import { parseRobotsTxt } from "@/server/lib/audit/discovery";
import { normalizeAndValidateStartUrl } from "@/server/lib/audit/url-policy";
import {
  AI_SCORING_VERSION,
  evaluateAiVisibilityResponse,
} from "@/server/platform/providers/ai-prompt-contract";
import { AUDIT_RULE_SET_VERSION } from "@/shared/audit-issues";
import { parseJsonBody } from "./accountHandlers";
import type { PublicApiCaller } from "./auth";
import { apiError, apiOk } from "./envelope";
import { fetchPublicTextWithRedirects } from "./onPageFetch";
import {
  aiEvaluateRequestSchema,
  onPageAnalyzeRequestSchema,
} from "./seoSchemas";

const MAX_ROBOTS_BYTES = 200_000;
const MAX_SITEMAP_BYTES = 500_000;
const TECH_CHECK_TIMEOUT_MS = 7_000;
const LOC_TAG_RE = /<loc>\s*([^<\s]{1,2048})\s*<\/loc>/gi;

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

function summarizeSitemapBody(
  contentType: string | null,
  body: string,
): {
  isXmlLike: boolean;
  sitemapType: "urlset" | "sitemapindex" | "unknown";
  locCount: number;
  sampleUrls: string[];
} {
  const trimmed = body.trimStart().toLowerCase();
  const isXmlLike =
    Boolean(contentType?.toLowerCase().includes("xml")) ||
    trimmed.startsWith("<?xml") ||
    trimmed.startsWith("<urlset") ||
    trimmed.startsWith("<sitemapindex");
  const sitemapType = trimmed.includes("<sitemapindex")
    ? "sitemapindex"
    : trimmed.includes("<urlset")
      ? "urlset"
      : "unknown";
  const sampleUrls: string[] = [];
  let locCount = 0;
  if (isXmlLike) {
    for (const match of body.matchAll(LOC_TAG_RE)) {
      const value = match[1]?.trim();
      if (!value) continue;
      locCount += 1;
      if (sampleUrls.length < 20) sampleUrls.push(value);
    }
  }
  return { isXmlLike, sitemapType, locCount, sampleUrls };
}

export async function handleOnPageTechnicalChecks(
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
  const validatedUrl = await normalizeAndValidateStartUrl(parsed.data.url);
  const origin = new URL(validatedUrl).origin;
  const robotsUrl = `${origin}/robots.txt`;

  let robotsStatusCode: number | null = null;
  let robotsPresent = false;
  let robotsText: string | null = null;
  let robotsError: string | null = null;
  let robotsResponseTimeMs: number | null = null;

  try {
    const fetched = await fetchPublicTextWithRedirects(robotsUrl, {
      userAgent: "OpenSEO-Audit/1.0",
      accept: "text/plain,*/*;q=0.5",
      maxBytes: MAX_ROBOTS_BYTES,
      timeoutMs: TECH_CHECK_TIMEOUT_MS,
    });
    robotsStatusCode = fetched.statusCode;
    robotsResponseTimeMs = fetched.responseTimeMs;
    if (fetched.statusCode >= 200 && fetched.statusCode < 300) {
      robotsPresent = true;
      robotsText = fetched.body;
    }
  } catch {
    robotsError = "robots.txt could not be fetched.";
  }

  const robots = parseRobotsTxt(origin, robotsText);
  const declaredSitemaps = robots.sitemapUrls.filter((u) =>
    /^https?:\/\//i.test(u),
  );
  const sitemapUrl = declaredSitemaps[0] ?? `${origin}/sitemap.xml`;
  const sitemapSource =
    declaredSitemaps.length > 0 ? "robots_txt" : "default_path";

  let sitemapResult: {
    url: string;
    discovered_from: "robots_txt" | "default_path";
    present: boolean;
    status_code: number | null;
    response_time_ms: number | null;
    is_xml_like: boolean;
    sitemap_type: "urlset" | "sitemapindex" | "unknown" | null;
    loc_count: number;
    sample_urls: string[];
    error: string | null;
  } = {
    url: sitemapUrl,
    discovered_from: sitemapSource,
    present: false,
    status_code: null,
    response_time_ms: null,
    is_xml_like: false,
    sitemap_type: null,
    loc_count: 0,
    sample_urls: [],
    error: null,
  };

  try {
    const fetched = await fetchPublicTextWithRedirects(sitemapUrl, {
      userAgent: "OpenSEO-Audit/1.0",
      accept: "application/xml,text/xml;q=0.9,*/*;q=0.5",
      maxBytes: MAX_SITEMAP_BYTES,
      timeoutMs: TECH_CHECK_TIMEOUT_MS,
    });
    const ok = fetched.statusCode >= 200 && fetched.statusCode < 300;
    const summary = ok
      ? summarizeSitemapBody(fetched.contentType, fetched.body)
      : null;
    sitemapResult = {
      url: fetched.finalUrl,
      discovered_from: sitemapSource,
      present: ok && Boolean(summary?.isXmlLike),
      status_code: fetched.statusCode,
      response_time_ms: fetched.responseTimeMs,
      is_xml_like: summary?.isXmlLike ?? false,
      sitemap_type: summary?.sitemapType ?? null,
      loc_count: summary?.locCount ?? 0,
      sample_urls: summary?.sampleUrls ?? [],
      error: null,
    };
  } catch {
    sitemapResult.error = "Sitemap URL was blocked or could not be fetched.";
  }

  return apiOk(
    {
      url: validatedUrl,
      origin,
      robots_txt: {
        url: robotsUrl,
        present: robotsPresent,
        status_code: robotsStatusCode,
        response_time_ms: robotsResponseTimeMs,
        target_allowed: robots.isAllowed(validatedUrl),
        sitemap_urls: declaredSitemaps,
        error: robotsError,
      },
      sitemap: sitemapResult,
    },
    {
      requestId,
      request,
      source: {
        collection_method: "first_party_http_fetch",
        observed_at: new Date().toISOString(),
        license_class: "first_party",
        transformation_version: AUDIT_RULE_SET_VERSION,
        source_id: "first-party/technical-checks",
      },
    },
  );
}

export async function handleAiVisibilityEvaluate(
  request: Request,
  _caller: PublicApiCaller,
  requestId: string,
) {
  const parsed = aiEvaluateRequestSchema.safeParse(
    await parseJsonBody(request),
  );
  if (!parsed.success) {
    return invalidBody(request, requestId, parsed.error.issues);
  }
  const evaluation = evaluateAiVisibilityResponse({
    modelId: parsed.data.model_id,
    answerText: parsed.data.answer_text,
    citedUrls: parsed.data.cited_urls,
    targetBrands: parsed.data.target_brands,
    targetDomain: parsed.data.target_domain,
    observedAt: parsed.data.observed_at,
  });

  return apiOk(
    {
      scoring_version: evaluation.scoringVersion,
      model_id: evaluation.modelId,
      observed_at: evaluation.observedAt,
      brand_mentioned: evaluation.brandMentioned,
      domain_cited: evaluation.domainCited,
      matched_brands: evaluation.matchedBrands,
      cited_urls: evaluation.citedUrls,
      brand_share_score: evaluation.brandShareScore,
      data_kind: evaluation.dataKind,
    },
    {
      requestId,
      request,
      source: {
        collection_method: "first_party_evaluation",
        observed_at: evaluation.observedAt,
        license_class: "first_party",
        transformation_version: AI_SCORING_VERSION,
        source_id: "first-party/ai-visibility-evaluator",
      },
    },
  );
}
