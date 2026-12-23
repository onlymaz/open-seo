import { toJsonSchema } from "./schemas";
import {
  aiEvaluateRequestSchema,
  aiResponseRequestSchema,
  backlinksOverviewRequestSchema,
  backlinksRowsRequestSchema,
  bingBacklinksImportRequestSchema,
  domainOverviewRequestSchema,
  domainPagedRequestSchema,
  googleAdsDirectRequestSchema,
  gscInspectRequestSchema,
  gscPerformanceRequestSchema,
  keywordsResearchRequestSchema,
  localSeoSearchRequestSchema,
  onPageAnalyzeRequestSchema,
  referringDomainsRequestSchema,
  serpLiveRequestSchema,
  verifyBacklinkRequestSchema,
} from "./seoSchemas";

export function buildSeoComponentSchemas(): Record<string, unknown> {
  return {
    OnPageAnalyzeRequest: toJsonSchema(onPageAnalyzeRequestSchema),
    GscPerformanceRequest: toJsonSchema(gscPerformanceRequestSchema),
    GscInspectRequest: toJsonSchema(gscInspectRequestSchema),
    BingBacklinksImportRequest: toJsonSchema(bingBacklinksImportRequestSchema),
    AiEvaluateRequest: toJsonSchema(aiEvaluateRequestSchema),
    VerifyBacklinkRequest: toJsonSchema(verifyBacklinkRequestSchema),
    GoogleAdsDirectRequest: toJsonSchema(googleAdsDirectRequestSchema),
    KeywordsResearchRequest: toJsonSchema(keywordsResearchRequestSchema),
    SerpLiveRequest: toJsonSchema(serpLiveRequestSchema),
    BacklinksOverviewRequest: toJsonSchema(backlinksOverviewRequestSchema),
    BacklinksRowsRequest: toJsonSchema(backlinksRowsRequestSchema),
    ReferringDomainsRequest: toJsonSchema(referringDomainsRequestSchema),
    DomainOverviewRequest: toJsonSchema(domainOverviewRequestSchema),
    DomainPagedRequest: toJsonSchema(domainPagedRequestSchema),
    LocalSeoSearchRequest: toJsonSchema(localSeoSearchRequestSchema),
    AiResponseRequest: toJsonSchema(aiResponseRequestSchema),
  };
}

export function buildSeoPaths(
  op: (
    summary: string,
    tag: string,
    okStatus: string,
    okDesc: string,
    extra?: Record<string, unknown>,
  ) => Record<string, unknown>,
  jsonBody: (ref: string) => Record<string, unknown>,
): Record<string, unknown> {
  return {
    "/on-page/analyze": {
      post: op(
        "Analyze one live public URL (first-party HTML parser)",
        "On-Page",
        "200",
        "On-page SEO analysis",
        jsonBody("#/components/schemas/OnPageAnalyzeRequest"),
      ),
    },
    "/on-page/technical-checks": {
      post: op(
        "Check robots.txt and sitemap.xml for a live public URL (first-party)",
        "On-Page",
        "200",
        "Technical robots & sitemap diagnostics",
        jsonBody("#/components/schemas/OnPageAnalyzeRequest"),
      ),
    },
    "/on-page/gsc-inspect": {
      post: op(
        "Inspect up to 10 URLs via connected Google Search Console",
        "On-Page",
        "200",
        "Google URL inspection results",
        jsonBody("#/components/schemas/GscInspectRequest"),
      ),
    },
    "/backlinks/verify": {
      post: op(
        "Verify a live HTTP backlink and save to relational graph (first-party)",
        "Backlinks",
        "200",
        "Verification result",
        jsonBody("#/components/schemas/VerifyBacklinkRequest"),
      ),
    },
    "/backlinks/import/bing": {
      post: op(
        "Import verified inbound backlinks from Bing Webmaster Tools (free API)",
        "Backlinks",
        "200",
        "Imported backlink counts",
        jsonBody("#/components/schemas/BingBacklinksImportRequest"),
      ),
    },
    "/backlinks/graph": {
      get: op(
        "Query tenant relational backlink graph (first-party)",
        "Backlinks",
        "200",
        "Backlink edges",
        {
          parameters: [
            {
              name: "target_domain",
              in: "query",
              required: true,
              schema: { type: "string" },
            },
            { name: "limit", in: "query", schema: { type: "integer" } },
          ],
        },
      ),
    },
    "/keywords/google-ads/direct": {
      post: op(
        "Direct customer-authorized Google Ads Keyword Plan API query",
        "Keywords",
        "200",
        "Normalized metrics (preserves null vs 0)",
        jsonBody("#/components/schemas/GoogleAdsDirectRequest"),
      ),
    },
    "/keywords/gsc/performance": {
      post: op(
        "Query real clicks, impressions, CTR, and position from connected Google Search Console",
        "Keywords",
        "200",
        "Search Console performance rows",
        jsonBody("#/components/schemas/GscPerformanceRequest"),
      ),
    },
    "/keywords/overview": {
      post: op(
        "Keyword research metrics & volume (ENABLE_VENDOR_V1_API)",
        "Keywords",
        "200",
        "Keyword research rows",
        jsonBody("#/components/schemas/KeywordsResearchRequest"),
      ),
    },
    "/keywords/suggestions": {
      post: op(
        "Keyword suggestions (ENABLE_VENDOR_V1_API)",
        "Keywords",
        "200",
        "Keyword suggestion rows",
        jsonBody("#/components/schemas/KeywordsResearchRequest"),
      ),
    },
    "/serp/live": {
      post: op(
        "Live Google organic SERP snapshot (ENABLE_VENDOR_V1_API)",
        "SERP",
        "200",
        "SERP items",
        jsonBody("#/components/schemas/SerpLiveRequest"),
      ),
    },
    "/serp/locations": {
      get: op(
        "Search geotarget locations by ISO country (ENABLE_VENDOR_V1_API)",
        "SERP",
        "200",
        "Locations",
        {
          parameters: [
            { name: "country", in: "query", schema: { type: "string" } },
            { name: "q", in: "query", schema: { type: "string" } },
          ],
        },
      ),
    },
    "/rank-tracking/configs": {
      get: op(
        "List rank tracking configs for a project (ENABLE_VENDOR_V1_API)",
        "Rank Tracking",
        "200",
        "Configs",
        {
          parameters: [
            {
              name: "project_id",
              in: "query",
              required: true,
              schema: { type: "string" },
            },
          ],
        },
      ),
    },
    "/rank-tracking/configs/{config_id}/results": {
      get: op(
        "Latest rank tracking results (ENABLE_VENDOR_V1_API)",
        "Rank Tracking",
        "200",
        "Tracker results",
        {
          parameters: [
            {
              name: "config_id",
              in: "path",
              required: true,
              schema: { type: "string" },
            },
            {
              name: "project_id",
              in: "query",
              required: true,
              schema: { type: "string" },
            },
          ],
        },
      ),
    },
    "/backlinks/summary": {
      post: op(
        "Backlinks profile summary (ENABLE_VENDOR_V1_API)",
        "Backlinks",
        "200",
        "Backlinks overview",
        jsonBody("#/components/schemas/BacklinksOverviewRequest"),
      ),
    },
    "/backlinks/rows": {
      post: op(
        "Paginated backlinks rows (ENABLE_VENDOR_V1_API)",
        "Backlinks",
        "200",
        "Backlink rows",
        jsonBody("#/components/schemas/BacklinksRowsRequest"),
      ),
    },
    "/backlinks/referring-domains": {
      post: op(
        "Paginated referring domains (ENABLE_VENDOR_V1_API)",
        "Backlinks",
        "200",
        "Referring domains",
        jsonBody("#/components/schemas/ReferringDomainsRequest"),
      ),
    },
    "/domain/overview": {
      post: op(
        "Domain organic traffic & keyword count (ENABLE_VENDOR_V1_API)",
        "Domain",
        "200",
        "Domain overview",
        jsonBody("#/components/schemas/DomainOverviewRequest"),
      ),
    },
    "/domain/ranked-keywords": {
      post: op(
        "Domain ranked keywords (ENABLE_VENDOR_V1_API)",
        "Domain",
        "200",
        "Ranked keywords",
        jsonBody("#/components/schemas/DomainPagedRequest"),
      ),
    },
    "/domain/top-pages": {
      post: op(
        "Domain top organic pages (ENABLE_VENDOR_V1_API)",
        "Domain",
        "200",
        "Top pages",
        jsonBody("#/components/schemas/DomainPagedRequest"),
      ),
    },
    "/local-seo/search": {
      post: op(
        "Google Maps local business lookup (ENABLE_VENDOR_V1_API)",
        "Local SEO",
        "200",
        "Local businesses",
        jsonBody("#/components/schemas/LocalSeoSearchRequest"),
      ),
    },
    "/ai-visibility/evaluate": {
      post: op(
        "Evaluate an AI model response for brand mentions and domain citations (first-party)",
        "AI Visibility",
        "200",
        "Deterministic AI visibility evaluation",
        jsonBody("#/components/schemas/AiEvaluateRequest"),
      ),
    },
    "/ai-visibility/trackers": {
      get: op(
        "AI visibility tracker state (ENABLE_VENDOR_V1_API)",
        "AI Visibility",
        "200",
        "Tracker state",
        {
          parameters: [
            {
              name: "project_id",
              in: "query",
              required: true,
              schema: { type: "string" },
            },
          ],
        },
      ),
    },
    "/ai-visibility/responses": {
      post: op(
        "Live LLM response & evaluation (ENABLE_VENDOR_V1_API)",
        "AI Visibility",
        "200",
        "LLM response",
        jsonBody("#/components/schemas/AiResponseRequest"),
      ),
    },
  };
}
