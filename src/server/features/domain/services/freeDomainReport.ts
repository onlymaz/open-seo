import {
  detectSinglePageIssues,
  fetchPublicHtmlWithRedirects,
  fetchPublicTextWithRedirects,
} from "@/server/api/v1/onPageFetch";
import { parseRobotsTxt } from "@/server/lib/audit/discovery";
import { analyzeHtml } from "@/server/lib/audit/page-analyzer";
import { normalizeAndValidateStartUrl } from "@/server/lib/audit/url-policy";

const MAX_ROBOTS_BYTES = 200_000;
const MAX_SITEMAP_BYTES = 500_000;
const TECH_CHECK_TIMEOUT_MS = 7_000;
const MAX_SAMPLE_URLS = 50;
const LOC_TAG_RE = /<loc>\s*([^<\s]{1,2048})\s*<\/loc>/gi;

export type FirstPartyDomainReport = {
  url: string;
  origin: string;
  fetchedAt: string;
  statusCode: number | null;
  responseTimeMs: number | null;
  redirectUrl: string | null;
  pageError: string | null;
  title: string | null;
  titleLength: number;
  metaDescription: string | null;
  metaDescriptionLength: number;
  canonical: string | null;
  robotsMeta: string | null;
  h1s: string[];
  wordCount: number;
  hasStructuredData: boolean;
  internalLinks: number;
  externalLinks: number;
  imagesTotal: number;
  imagesMissingAlt: number;
  issues: Array<{ code: string; severity: "critical" | "warning" | "info" }>;
  robotsTxt: {
    url: string;
    present: boolean;
    statusCode: number | null;
    targetAllowed: boolean;
    sitemapUrls: string[];
    error: string | null;
  };
  sitemap: {
    url: string;
    discoveredFrom: "robots_txt" | "default_path";
    present: boolean;
    statusCode: number | null;
    sitemapType: "urlset" | "sitemapindex" | "unknown" | null;
    locCount: number;
    sampleUrls: string[];
    error: string | null;
  };
};

function summarizeSitemap(contentType: string | null, body: string) {
  const trimmed = body.trimStart().toLowerCase();
  const isXmlLike =
    Boolean(contentType?.toLowerCase().includes("xml")) ||
    trimmed.startsWith("<?xml") ||
    trimmed.startsWith("<urlset") ||
    trimmed.startsWith("<sitemapindex");
  const sitemapType: "urlset" | "sitemapindex" | "unknown" = trimmed.includes(
    "<sitemapindex",
  )
    ? "sitemapindex"
    : trimmed.includes("<urlset")
      ? "urlset"
      : "unknown";
  const sampleUrls: string[] = [];
  let locCount = 0;
  if (isXmlLike) {
    for (const match of body.matchAll(LOC_TAG_RE)) {
      const loc = match[1]?.trim();
      if (!loc) continue;
      locCount += 1;
      if (sampleUrls.length < MAX_SAMPLE_URLS) sampleUrls.push(loc);
    }
  }
  return { isXmlLike, sitemapType, locCount, sampleUrls };
}

export async function buildFirstPartyDomainReport(
  hostname: string,
): Promise<FirstPartyDomainReport> {
  const targetUrl = await normalizeAndValidateStartUrl(`https://${hostname}/`);
  const origin = new URL(targetUrl).origin;
  const robotsUrl = `${origin}/robots.txt`;
  const fetchedAt = new Date().toISOString();

  const [pageSettled, robotsSettled] = await Promise.allSettled([
    fetchPublicHtmlWithRedirects(targetUrl),
    fetchPublicTextWithRedirects(robotsUrl, {
      userAgent: "OpenSEO-Audit/1.0",
      accept: "text/plain,*/*;q=0.5",
      maxBytes: MAX_ROBOTS_BYTES,
      timeoutMs: TECH_CHECK_TIMEOUT_MS,
    }),
  ]);

  let robotsPresent = false;
  let robotsStatusCode: number | null = null;
  let robotsText: string | null = null;
  let robotsError: string | null = null;
  if (robotsSettled.status === "fulfilled") {
    robotsStatusCode = robotsSettled.value.statusCode;
    if (robotsStatusCode >= 200 && robotsStatusCode < 300) {
      robotsPresent = true;
      robotsText = robotsSettled.value.body;
    }
  } else {
    robotsError = "robots.txt could not be fetched.";
  }

  const robots = parseRobotsTxt(origin, robotsText);
  const sitemapUrls = robots.sitemapUrls.filter((u) => /^https?:\/\//i.test(u));
  const sitemapCandidate = sitemapUrls[0] ?? `${origin}/sitemap.xml`;
  const discoveredFrom: "robots_txt" | "default_path" =
    sitemapUrls.length > 0 ? "robots_txt" : "default_path";

  let sitemap: FirstPartyDomainReport["sitemap"] = {
    url: sitemapCandidate,
    discoveredFrom,
    present: false,
    statusCode: null,
    sitemapType: null,
    locCount: 0,
    sampleUrls: [],
    error: null,
  };
  try {
    const fetched = await fetchPublicTextWithRedirects(sitemapCandidate, {
      userAgent: "OpenSEO-Audit/1.0",
      accept: "application/xml,text/xml;q=0.9,*/*;q=0.5",
      maxBytes: MAX_SITEMAP_BYTES,
      timeoutMs: TECH_CHECK_TIMEOUT_MS,
    });
    const ok = fetched.statusCode >= 200 && fetched.statusCode < 300;
    const summary = ok
      ? summarizeSitemap(fetched.contentType, fetched.body)
      : null;
    sitemap = {
      url: fetched.finalUrl,
      discoveredFrom,
      present: ok && Boolean(summary?.isXmlLike),
      statusCode: fetched.statusCode,
      sitemapType: summary?.sitemapType ?? null,
      locCount: summary?.locCount ?? 0,
      sampleUrls: summary?.sampleUrls ?? [],
      error: null,
    };
  } catch {
    sitemap.error = "Sitemap URL was blocked or could not be fetched.";
  }

  const base = {
    url: targetUrl,
    origin,
    fetchedAt,
    robotsTxt: {
      url: robotsUrl,
      present: robotsPresent,
      statusCode: robotsStatusCode,
      targetAllowed: robots.isAllowed(targetUrl),
      sitemapUrls,
      error: robotsError,
    },
    sitemap,
  };

  if (pageSettled.status !== "fulfilled") {
    return {
      ...base,
      statusCode: null,
      responseTimeMs: null,
      redirectUrl: null,
      pageError: "Homepage could not be fetched.",
      title: null,
      titleLength: 0,
      metaDescription: null,
      metaDescriptionLength: 0,
      canonical: null,
      robotsMeta: null,
      h1s: [],
      wordCount: 0,
      hasStructuredData: false,
      internalLinks: 0,
      externalLinks: 0,
      imagesTotal: 0,
      imagesMissingAlt: 0,
      issues: [],
    };
  }

  const fetchedPage = pageSettled.value;
  const analysis = analyzeHtml(
    fetchedPage.html,
    fetchedPage.finalUrl,
    fetchedPage.statusCode,
    fetchedPage.responseTimeMs,
    fetchedPage.redirectUrl,
  );
  const internalLinks = analysis.links.filter((l) => l.isInternal).length;
  const imagesMissingAlt = analysis.images.filter(
    (img) => img.alt === null || img.alt === "",
  ).length;

  return {
    ...base,
    url: analysis.url,
    statusCode: analysis.statusCode,
    responseTimeMs: analysis.responseTimeMs,
    redirectUrl: analysis.redirectUrl,
    pageError: null,
    title: analysis.title || null,
    titleLength: analysis.title.length,
    metaDescription: analysis.metaDescription || null,
    metaDescriptionLength: analysis.metaDescription.length,
    canonical: analysis.canonical,
    robotsMeta: analysis.robotsMeta,
    h1s: analysis.h1s,
    wordCount: analysis.wordCount,
    hasStructuredData: analysis.hasStructuredData,
    internalLinks,
    externalLinks: analysis.links.length - internalLinks,
    imagesTotal: analysis.images.length,
    imagesMissingAlt,
    issues: detectSinglePageIssues(analysis),
  };
}
