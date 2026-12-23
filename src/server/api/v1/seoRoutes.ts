import type { ApiScope } from "@/shared/api-scopes";
import type { PublicApiCaller } from "./auth";
import {
  handleBacklinkGraphGet,
  handleBacklinkVerify,
  handleGoogleAdsDirect,
  handleOnPageAnalyze,
} from "./firstPartySeoHandlers";
import {
  handleAiVisibilityEvaluate,
  handleOnPageTechnicalChecks,
} from "./firstPartyExtraHandlers";
import {
  handleBingBacklinksImport,
  handleGscInspect,
  handleGscPerformance,
} from "./customerOAuthHandlers";
import {
  handleAiResponseLive,
  handleAiTrackersGet,
  handleBacklinksOverview,
  handleBacklinksRows,
  handleDomainOverview,
  handleDomainPaged,
  handleLocalSeoSearch,
  handleReferringDomains,
} from "./vendorDomainHandlers";
import {
  handleKeywordsResearch,
  handleRankTrackingConfigs,
  handleRankTrackingResults,
  handleSerpLive,
  handleSerpLocations,
} from "./vendorHandlers";

type RouteRateLimit = {
  bucket: string;
  limit: number;
  windowMs: number;
};

type SeoRouteEntry = {
  method: string;
  pattern: RegExp;
  scope: ApiScope;
  rateLimit?: RouteRateLimit;
  handle: (ctx: {
    request: Request;
    url: URL;
    caller: PublicApiCaller;
    params: string[];
    requestId: string;
  }) => Promise<Response>;
};

// Always enabled: first-party or customer-authorized OAuth (no vendor resale).
export const FIRST_PARTY_SEO_ROUTES: readonly SeoRouteEntry[] = [
  {
    method: "POST",
    pattern: /^\/v1\/on-page\/analyze$/,
    scope: "on-page:read",
    rateLimit: { bucket: "on-page-analyze", limit: 60, windowMs: 60_000 },
    handle: ({ request, caller, requestId }) =>
      handleOnPageAnalyze(request, caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/on-page\/technical-checks$/,
    scope: "on-page:read",
    rateLimit: { bucket: "on-page-tech", limit: 60, windowMs: 60_000 },
    handle: ({ request, caller, requestId }) =>
      handleOnPageTechnicalChecks(request, caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/on-page\/gsc-inspect$/,
    scope: "on-page:read",
    rateLimit: { bucket: "gsc-inspect", limit: 20, windowMs: 60_000 },
    handle: ({ request, caller, requestId }) =>
      handleGscInspect(request, caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/backlinks\/verify$/,
    scope: "backlinks:write",
    rateLimit: { bucket: "backlinks-verify", limit: 60, windowMs: 60_000 },
    handle: ({ request, caller, requestId }) =>
      handleBacklinkVerify(request, caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/backlinks\/import\/bing$/,
    scope: "backlinks:write",
    rateLimit: { bucket: "bing-import", limit: 10, windowMs: 60_000 },
    handle: ({ request, caller, requestId }) =>
      handleBingBacklinksImport(request, caller, requestId),
  },
  {
    method: "GET",
    pattern: /^\/v1\/backlinks\/graph$/,
    scope: "backlinks:read",
    handle: ({ request, url, caller, requestId }) =>
      handleBacklinkGraphGet(request, url, caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/keywords\/google-ads\/direct$/,
    scope: "keywords:read",
    rateLimit: { bucket: "google-ads-direct", limit: 60, windowMs: 60_000 },
    handle: ({ request, caller, requestId }) =>
      handleGoogleAdsDirect(request, caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/keywords\/gsc\/performance$/,
    scope: "keywords:read",
    rateLimit: { bucket: "gsc-performance", limit: 60, windowMs: 60_000 },
    handle: ({ request, caller, requestId }) =>
      handleGscPerformance(request, caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/ai-visibility\/evaluate$/,
    scope: "ai-visibility:read",
    rateLimit: { bucket: "ai-evaluate", limit: 120, windowMs: 60_000 },
    handle: ({ request, caller, requestId }) =>
      handleAiVisibilityEvaluate(request, caller, requestId),
  },
];

// Enabled only when ENABLE_VENDOR_V1_API=true (for internal tools, BYO keys,
// or licensed deployments with written provider redistribution terms).
export const VENDOR_SEO_ROUTES: readonly SeoRouteEntry[] = [
  {
    method: "POST",
    pattern: /^\/v1\/keywords\/overview$/,
    scope: "keywords:read",
    handle: ({ request, caller, requestId }) =>
      handleKeywordsResearch(request, caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/keywords\/suggestions$/,
    scope: "keywords:read",
    handle: ({ request, caller, requestId }) =>
      handleKeywordsResearch(request, caller, requestId, "suggestions"),
  },
  {
    method: "POST",
    pattern: /^\/v1\/serp\/live$/,
    scope: "serp:read",
    rateLimit: { bucket: "serp-live", limit: 60, windowMs: 60_000 },
    handle: ({ request, caller, requestId }) =>
      handleSerpLive(request, caller, requestId),
  },
  {
    method: "GET",
    pattern: /^\/v1\/serp\/locations$/,
    scope: "serp:read",
    handle: ({ request, url, requestId }) =>
      handleSerpLocations(request, url, requestId),
  },
  {
    method: "GET",
    pattern: /^\/v1\/rank-tracking\/configs$/,
    scope: "rank-tracking:read",
    handle: ({ request, url, caller, requestId }) =>
      handleRankTrackingConfigs(request, url, caller, requestId),
  },
  {
    method: "GET",
    pattern: /^\/v1\/rank-tracking\/configs\/([^/]+)\/results$/,
    scope: "rank-tracking:read",
    handle: ({ request, url, caller, params, requestId }) =>
      handleRankTrackingResults(request, url, caller, params[0], requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/backlinks\/summary$/,
    scope: "backlinks:read",
    handle: ({ request, caller, requestId }) =>
      handleBacklinksOverview(request, caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/backlinks\/rows$/,
    scope: "backlinks:read",
    handle: ({ request, caller, requestId }) =>
      handleBacklinksRows(request, caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/backlinks\/referring-domains$/,
    scope: "backlinks:read",
    handle: ({ request, caller, requestId }) =>
      handleReferringDomains(request, caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/domain\/overview$/,
    scope: "domain:read",
    handle: ({ request, caller, requestId }) =>
      handleDomainOverview(request, caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/domain\/ranked-keywords$/,
    scope: "domain:read",
    handle: ({ request, caller, requestId }) =>
      handleDomainPaged(request, caller, "keywords", requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/domain\/top-pages$/,
    scope: "domain:read",
    handle: ({ request, caller, requestId }) =>
      handleDomainPaged(request, caller, "pages", requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/local-seo\/search$/,
    scope: "local-seo:read",
    handle: ({ request, caller, requestId }) =>
      handleLocalSeoSearch(request, caller, requestId),
  },
  {
    method: "GET",
    pattern: /^\/v1\/ai-visibility\/trackers$/,
    scope: "ai-visibility:read",
    handle: ({ request, url, caller, requestId }) =>
      handleAiTrackersGet(request, url, caller, requestId),
  },
  {
    method: "POST",
    pattern: /^\/v1\/ai-visibility\/responses$/,
    scope: "ai-visibility:read",
    rateLimit: { bucket: "ai-responses", limit: 30, windowMs: 60_000 },
    handle: ({ request, caller, requestId }) =>
      handleAiResponseLive(request, caller, requestId),
  },
];
