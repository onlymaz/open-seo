import { readTextUpTo } from "@/server/lib/audit/html-response";
import { type analyzeHtml } from "@/server/lib/audit/page-analyzer";
import { normalizeAndValidateStartUrl } from "@/server/lib/audit/url-policy";
import { AppError, asAppError } from "@/server/lib/errors";
import type { AuditIssueType } from "@/shared/audit-issues";
import { publicFetch } from "@/server/lib/public-fetch";

const MAX_ON_PAGE_BYTES = 500_000;
const MAX_ON_PAGE_REDIRECTS = 5;
const ON_PAGE_TIMEOUT_MS = 10_000;

function isHtmlContentType(value: string | null): boolean {
  if (!value) return true;
  const mediaType = value.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  return (
    mediaType === "" ||
    mediaType === "text/html" ||
    mediaType === "application/xhtml+xml"
  );
}

export async function fetchPublicTextWithRedirects(
  startUrl: string,
  options: {
    userAgent: string;
    accept: string;
    maxBytes?: number;
    timeoutMs?: number;
    requireHtml?: boolean;
  },
): Promise<{
  finalUrl: string;
  statusCode: number;
  redirectUrl: string | null;
  responseTimeMs: number;
  contentType: string | null;
  headers: Headers;
  body: string;
}> {
  const startedAt = Date.now();
  const deadline = startedAt + (options.timeoutMs ?? ON_PAGE_TIMEOUT_MS);
  const maxBytes = options.maxBytes ?? MAX_ON_PAGE_BYTES;
  let current = await normalizeAndValidateStartUrl(startUrl);
  let firstRedirect: string | null = null;

  for (let hop = 0; hop <= MAX_ON_PAGE_REDIRECTS; hop += 1) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new AppError("UPSTREAM_UNAVAILABLE", "Target page timed out.");
    }
    let response: Response;
    try {
      response = await publicFetch(current, {
        redirect: "manual",
        headers: {
          "User-Agent": options.userAgent,
          Accept: options.accept,
        },
        signal: AbortSignal.timeout(remaining),
      });
    } catch (error) {
      const appErr = asAppError(error);
      if (appErr) throw appErr;
      throw new AppError("UPSTREAM_UNAVAILABLE", "Target page fetch failed.");
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (location) {
        await response.body?.cancel();
        if (hop === MAX_ON_PAGE_REDIRECTS) {
          throw new AppError("VALIDATION_ERROR", "Too many redirects.");
        }
        let nextHref: string;
        try {
          nextHref = new URL(location, current).href;
        } catch {
          throw new AppError(
            "CRAWL_TARGET_BLOCKED",
            "Invalid redirect target.",
          );
        }
        firstRedirect ??= nextHref;
        current = await normalizeAndValidateStartUrl(nextHref);
        continue;
      }
    }
    const contentType = response.headers.get("content-type");
    if (options.requireHtml && !isHtmlContentType(contentType)) {
      await response.body?.cancel();
      throw new AppError(
        "VALIDATION_ERROR",
        "Target URL did not return an HTML document.",
      );
    }
    let body: string;
    try {
      body = await readTextUpTo(response, maxBytes);
    } catch (error) {
      const appErr = asAppError(error);
      if (appErr) throw appErr;
      throw new AppError(
        "UPSTREAM_UNAVAILABLE",
        "Target page body could not be read.",
      );
    }
    return {
      finalUrl: current,
      statusCode: response.status,
      redirectUrl: firstRedirect,
      responseTimeMs: Date.now() - startedAt,
      contentType,
      headers: response.headers,
      body,
    };
  }
  throw new AppError("VALIDATION_ERROR", "Too many redirects.");
}

export async function fetchPublicHtmlWithRedirects(startUrl: string): Promise<{
  finalUrl: string;
  statusCode: number;
  redirectUrl: string | null;
  responseTimeMs: number;
  headers: Headers;
  html: string;
}> {
  const fetched = await fetchPublicTextWithRedirects(startUrl, {
    userAgent: "OpenSEO-OnPageAnalyzer/1.0",
    accept: "text/html,application/xhtml+xml",
    maxBytes: MAX_ON_PAGE_BYTES,
    timeoutMs: ON_PAGE_TIMEOUT_MS,
    requireHtml: true,
  });
  return {
    finalUrl: fetched.finalUrl,
    statusCode: fetched.statusCode,
    redirectUrl: fetched.redirectUrl,
    responseTimeMs: fetched.responseTimeMs,
    headers: fetched.headers,
    html: fetched.body,
  };
}

export function detectSinglePageIssues(
  analysis: ReturnType<typeof analyzeHtml>,
): Array<{ code: AuditIssueType; severity: "critical" | "warning" | "info" }> {
  const issues: Array<{
    code: AuditIssueType;
    severity: "critical" | "warning" | "info";
  }> = [];
  if (analysis.statusCode >= 500) {
    issues.push({ code: "server-error", severity: "critical" });
  } else if (analysis.statusCode >= 400) {
    issues.push({ code: "broken-page", severity: "warning" });
  }
  if (!analysis.title) {
    issues.push({ code: "missing-title", severity: "critical" });
  } else if (analysis.title.length > 60) {
    issues.push({ code: "title-too-long", severity: "warning" });
  } else if (analysis.title.length < 20) {
    issues.push({ code: "title-too-short", severity: "info" });
  }
  if (!analysis.metaDescription) {
    issues.push({ code: "missing-meta-description", severity: "warning" });
  }
  if (analysis.h1s.length === 0) {
    issues.push({ code: "missing-h1", severity: "warning" });
  } else if (analysis.h1s.length > 1) {
    issues.push({ code: "multiple-h1", severity: "info" });
  }
  if (analysis.images.some((img) => img.alt === null)) {
    issues.push({ code: "images-missing-alt", severity: "warning" });
  }
  if (analysis.robotsMeta?.toLowerCase().includes("noindex")) {
    issues.push({ code: "noindex-page", severity: "info" });
  }
  if (analysis.canonical && analysis.canonical !== analysis.url) {
    issues.push({ code: "canonicalized-page", severity: "info" });
  }
  for (let i = 1; i < analysis.headingOrder.length; i += 1) {
    if (analysis.headingOrder[i] - analysis.headingOrder[i - 1] > 1) {
      issues.push({ code: "heading-order-skip", severity: "info" });
      break;
    }
  }
  if (analysis.responseTimeMs > 1500) {
    issues.push({ code: "slow-response", severity: "info" });
  }
  return issues;
}
