/* eslint-disable max-lines -- the free backlink source: discovery, verification, CSV import and its table queries share one row model */
import { getDomain } from "tldts";
import { z } from "zod";
import { normalizeBacklinksTarget } from "@/server/lib/dataforseo";
import { resolveAhrefsDomainRating } from "@/server/lib/ahrefsDr";
import { normalizeDomainInput } from "@/server/lib/domainUtils";
import { AppError } from "@/server/lib/errors";
import { readTextUpTo } from "@/server/lib/audit/html-response";
import { normalizeAndValidateStartUrl } from "@/server/lib/audit/url-policy";
import { publicFetch } from "@/server/lib/public-fetch";
import { getCached, getStaleCached, setCached } from "@/server/lib/r2-cache";
import {
  backlinksOverviewSchema,
  backlinksRowsPageResultSchema,
  referringDomainsPageResultSchema,
  topPagesPageResultSchema,
  type BacklinksOverviewResult,
  type BacklinksRowsPageResult,
  type ReferringDomainsPageResult,
  type TopPagesPageResult,
} from "@/server/features/backlinks/services/backlinksOverviewSchema";
import type {
  BacklinksLookupInput,
  BacklinksRowsFilters,
  BacklinksRowsSortField,
  BacklinksSortOrder,
  ReferringDomainsFilters,
  ReferringDomainsSortField,
  TopPagesFilters,
  TopPagesSortField,
} from "@/types/schemas/backlinks";
import { DEFAULT_BACKLINKS_SPAM_THRESHOLD } from "@/types/schemas/backlinks";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import {
  getOverviewCacheKey,
  getReferringDomainsCacheKey,
  getRowsPageCacheKey,
  getTopPagesCacheKey,
} from "@/server/features/backlinks/services/BacklinksService";
import type {
  BacklinksRowsPageServiceInput,
  ReferringDomainsPageServiceInput,
  TopPagesPageServiceInput,
} from "@/server/features/backlinks/services/backlinksServiceData";

import { backlinkQueueFileSchema } from "@/shared/backlink-queue";
import { CC_WEBGRAPH_SOURCE_ID } from "@/server/platform/datasets/commonCrawlGraph";
import { readBacklinkGraphRows } from "./backlinkGraphRows";
import { sort } from "remeda";
const DISCOVERY_TTL_SECONDS = 60 * 60; // 1 hour
const FREE_STORE_TTL_SECONDS = 10 * 365 * 24 * 60 * 60; // persistent
const FETCH_TIMEOUT_MS = 7_000;
const MAX_VERIFY_REDIRECT_HOPS = 5;
const MAX_VERIFY_BODY_BYTES = 500_000;
const REVERIFY_BATCH_LIMIT = 10;

const REPUTABLE_SOURCE_HOSTS = new Set([
  "github.com",
  "en.wikipedia.org",
  "news.ycombinator.com",
  "producthunt.com",
  "futuretools.io",
  "uneed.best",
  "telegra.ph",
  "medium.com",
  "reddit.com",
  "linkedin.com",
  "x.com",
  "youtube.com",
]);

const HIGH_RISK_SPAM_TLDS = [
  ".shop",
  ".xyz",
  ".top",
  ".click",
  ".loan",
  ".win",
  ".gq",
  ".tk",
  ".ml",
  ".cf",
  ".buzz",
];

/**
 * Computes a deterministic 0-100 Backlink Spam Score heuristic when an upstream
 * DataForSEO or CSV spam score is unavailable (e.g. Free Mode link checks).
 */
export function computeFreeBacklinkSpamScore(input: {
  domainFrom?: string | null;
  urlFrom?: string | null;
  urlTo?: string | null;
  isDofollow?: boolean | null;
  isBroken?: boolean;
  isLost?: boolean;
  domainFromRank?: number | null;
}): number {
  let score = 15;
  const domain = (input.domainFrom ?? "").toLowerCase().replace(/^www\./, "");
  const urlTo = (input.urlTo ?? "").toLowerCase();

  if (domain && REPUTABLE_SOURCE_HOSTS.has(domain)) {
    score -= 10;
  }
  if (HIGH_RISK_SPAM_TLDS.some((tld) => domain.endsWith(tld))) {
    score += 35;
  }
  if (
    /rank-seo|boost-lab|seopxl|seo-now|casino|porn|viagra|payday/.test(
      domain,
    ) ||
    (domain.match(/-/g)?.length ?? 0) >= 3
  ) {
    score += 30;
  }
  if (input.isBroken || input.isLost) {
    score += 15;
  }
  if (/\/(robots\.txt|ads\.txt|sitemap\.xml)$/.test(urlTo)) {
    score += 10;
  }
  if (typeof input.domainFromRank === "number") {
    if (input.domainFromRank >= 60) score -= 10;
    else if (input.domainFromRank >= 40) score -= 5;
  } else if (input.isDofollow === true && !REPUTABLE_SOURCE_HOSTS.has(domain)) {
    score += 5;
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

export type FreeBacklinkRow = BacklinksRowsPageResult["rows"][number];
type BacklinkRow = FreeBacklinkRow;
type ReferringDomainRow = ReferringDomainsPageResult["rows"][number];
type TopPageRow = TopPagesPageResult["rows"][number];

const storedBacklinkRowSchema = z.object({
  domainFrom: z.string().nullable(),
  urlFrom: z.string().nullable(),
  urlTo: z.string().nullable(),
  anchor: z.string().nullable(),
  itemType: z.string().nullable(),
  isDofollow: z.boolean().nullable(),
  relAttributes: z.array(z.string()),
  rank: z.number().nullable(),
  domainFromRank: z.number().nullable(),
  pageFromRank: z.number().nullable(),
  spamScore: z.number().nullable(),
  firstSeen: z.string().nullable(),
  lastSeen: z.string().nullable(),
  isLost: z.boolean(),
  isBroken: z.boolean(),
  linksCount: z.number().nullable(),
  sourceId: z.string().optional(),
  confidence: z.enum(["high", "medium", "low"]).optional(),
});

const storedRowsListSchema = z.array(storedBacklinkRowSchema);

/**
 * Returns true if the error indicates the paid upstream DataForSEO API is
 * unavailable due to balance/billing/auth limits so callers can degrade to
 * stale cache + free live backlink checks.
 */
export function isBacklinksFallbackError(error: unknown): boolean {
  if (error instanceof AppError) {
    return (
      error.code === "BACKLINKS_BILLING_ISSUE" ||
      error.code === "DATAFORSEO_BILLING_ISSUE" ||
      error.code === "DATAFORSEO_AUTH_FAILED" ||
      error.code === "PAYMENT_REQUIRED" ||
      error.code === "INSUFFICIENT_CREDITS" ||
      error.code === "UPSTREAM_UNAVAILABLE"
    );
  }
  return false;
}

function freeStoreKey(organizationId: string, domain: string): string {
  return `free-backlinks:store:v1:${organizationId}:${domain}`;
}

function discoveryCacheKey(domain: string): string {
  return `free-backlinks:discovery:v1:${domain}`;
}

export function resolveTargetApexDomain(rawTarget: string): string {
  const normalized = normalizeBacklinksTarget(rawTarget, {});
  return (
    getDomain(normalized.apiTarget) ??
    normalizeDomainInput(normalized.apiTarget, true)
  );
}

async function readStoredRows(
  organizationId: string,
  domain: string,
): Promise<BacklinkRow[]> {
  const raw = await getStaleCached(freeStoreKey(organizationId, domain));
  const parsed = storedRowsListSchema.safeParse(raw);
  return parsed.success ? parsed.data : [];
}

const syncLocks = new Map<string, Promise<BacklinkRow[]>>();
const rejectedQueueUrls = new Set<string>();
const MAX_REJECTED_QUEUE_URLS = 500;

/**
 * In local dev/standalone environments, syncs any newly built live URLs from
 * `backlink-queue.json` (only if its `site.url` matches `domain`) and verifies
 * them over HTTP so the daily cronjob updates OpenSEO automatically.
 */
async function readAndSyncStoredRows(
  organizationId: string,
  domain: string,
): Promise<BacklinkRow[]> {
  const lockKey = `${organizationId}:${domain}`;
  const inFlight = syncLocks.get(lockKey);
  if (inFlight) return inFlight;

  const task = (async () => {
    let rows = await readStoredRows(organizationId, domain);
    const existingUrls = new Set(rows.map((r) => r.urlFrom).filter(Boolean));
    try {
      const queuePath =
        typeof process !== "undefined"
          ? process.env?.BACKLINK_QUEUE_PATH?.trim()
          : undefined;
      if (!queuePath) return rows;
      const fs = await import("node:fs/promises");
      const text = await fs.readFile(queuePath, "utf-8");
      const parsed = backlinkQueueFileSchema.parse(JSON.parse(text));
      const siteApex = parsed.site?.url
        ? resolveTargetApexDomain(parsed.site.url)
        : "";
      if (!siteApex || siteApex !== domain) return rows;

      const candidates: string[] = [];
      for (const h of parsed.history ?? []) {
        if (
          h.backlink_url &&
          !existingUrls.has(h.backlink_url) &&
          !rejectedQueueUrls.has(h.backlink_url)
        ) {
          candidates.push(h.backlink_url);
        }
      }
      for (const d of parsed.directories ?? []) {
        if (
          d.status === "live" &&
          d.live_url &&
          !existingUrls.has(d.live_url) &&
          !rejectedQueueUrls.has(d.live_url)
        ) {
          candidates.push(d.live_url);
        }
      }

      for (const url of candidates.slice(0, 4)) {
        try {
          await verifyAndSaveFreeBacklink({
            organizationId,
            target: domain,
            sourceUrl: url,
          });
        } catch (error) {
          console.warn("free-backlinks.queue-sync.skipped", {
            url,
            error: error instanceof Error ? error.message : String(error),
          });
          if (rejectedQueueUrls.size >= MAX_REJECTED_QUEUE_URLS) {
            rejectedQueueUrls.clear();
          }
          rejectedQueueUrls.add(url);
        }
      }
      if (candidates.length > 0) {
        rows = await readStoredRows(organizationId, domain);
      }
    } catch {
      // Queue file unavailable (e.g. Workers edge runtime or unit test without disk file)
    }
    return rows;
  })();

  syncLocks.set(lockKey, task);
  try {
    return await task;
  } finally {
    syncLocks.delete(lockKey);
  }
}

async function writeStoredRows(
  organizationId: string,
  domain: string,
  rows: BacklinkRow[],
): Promise<void> {
  await setCached(
    freeStoreKey(organizationId, domain),
    rows,
    FREE_STORE_TTL_SECONDS,
  );
}

async function assertSafeHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError("VALIDATION_ERROR", "Enter a valid http(s) URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Only http:// and https:// URLs are supported.",
    );
  }
  const validated = await normalizeAndValidateStartUrl(parsed.href);
  return new URL(validated);
}

async function fetchVerifiedSourcePage(startUrl: URL): Promise<{
  response: Response;
  finalUrl: string;
}> {
  const deadline = Date.now() + FETCH_TIMEOUT_MS;
  let current = startUrl.href;
  for (let hop = 0; hop <= MAX_VERIFY_REDIRECT_HOPS; hop += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new AppError("UPSTREAM_UNAVAILABLE", "Request timed out.");
    }
    const response = await publicFetch(current, {
      redirect: "manual",
      headers: {
        "User-Agent": "SEOTracker-FreeBacklinkChecker/1.0",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(remainingMs),
    });
    if (response.status < 300 || response.status >= 400) {
      return { response, finalUrl: current };
    }
    const location = response.headers.get("location");
    if (!location) {
      return { response, finalUrl: current };
    }
    await response.body?.cancel();
    let nextHref: string;
    try {
      nextHref = new URL(location, current).href;
    } catch {
      throw new AppError("CRAWL_TARGET_BLOCKED", "Invalid redirect target.");
    }
    if (deadline - Date.now() <= 0) {
      throw new AppError("UPSTREAM_UNAVAILABLE", "Request timed out.");
    }
    const validatedNext = await assertSafeHttpUrl(nextHref);
    current = validatedNext.href;
  }
  throw new AppError("VALIDATION_ERROR", "Too many redirects.");
}

function matchesTargetDomain(hrefUrl: URL, targetApex: string): boolean {
  const host = hrefUrl.hostname.toLowerCase();
  return host === targetApex || host.endsWith(`.${targetApex}`);
}

function decodeBasicEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, " ");
}

function cleanAnchorText(innerHtml: string): string {
  const stripped = decodeBasicEntities(innerHtml.replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
  if (stripped) return stripped.slice(0, 140);
  if (/<img\b/i.test(innerHtml)) {
    const altMatch = /\balt\s*=\s*["']([^"']+)["']/i.exec(innerHtml);
    return altMatch ? `[img: ${altMatch[1].trim().slice(0, 80)}]` : "[image]";
  }
  return "(no anchor text)";
}

function readAttribute(attrs: string, name: string): string {
  const match = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
    "i",
  ).exec(attrs);
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? "";
}

/** Every `<a>` in `html` that points at `targetApex`: the first one's href,
 *  anchor text and rel values, and how many there are. */
function findTargetLinks(html: string, baseHref: string, targetApex: string) {
  const found = {
    matchedHref: null as string | null,
    anchor: null as string | null,
    relAttributes: [] as string[],
    matchesCount: 0,
  };
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const attrs = match[1] ?? "";
    const rawHref = readAttribute(attrs, "href");
    if (!rawHref) continue;
    let resolvedHref: URL;
    try {
      resolvedHref = new URL(decodeBasicEntities(rawHref), baseHref);
    } catch {
      continue;
    }
    if (!matchesTargetDomain(resolvedHref, targetApex)) continue;
    found.matchesCount += 1;
    if (found.matchedHref) continue;
    found.matchedHref = resolvedHref.href;
    found.anchor = cleanAnchorText(match[2] ?? "");
    found.relAttributes = readAttribute(attrs, "rel")
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
  }
  return found;
}

/**
 * Fetches `sourceUrl` over HTTP and inspects all `<a>` tags to determine if it
 * currently links to `targetDomain`, whether the link is dofollow/nofollow, and
 * what anchor text it uses.
 */
export async function verifyAndSaveFreeBacklink(args: {
  organizationId: string;
  target: string;
  sourceUrl: string;
}): Promise<{ row: BacklinkRow; verifiedLive: boolean; httpStatus: number }> {
  const parsedSource = await assertSafeHttpUrl(args.sourceUrl);
  const targetApex = resolveTargetApexDomain(args.target);
  const sourceDomain = normalizeDomainInput(parsedSource.hostname, true);
  const nowIso = new Date().toISOString();

  let httpStatus = 0;
  let html = "";
  let baseHref = parsedSource.href;
  try {
    const fetched = await fetchVerifiedSourcePage(parsedSource);
    httpStatus = fetched.response.status;
    baseHref = fetched.finalUrl;
    if (fetched.response.ok) {
      html = await readTextUpTo(fetched.response, MAX_VERIFY_BODY_BYTES);
    } else {
      await fetched.response.body?.cancel();
    }
  } catch (error) {
    if (
      error instanceof AppError &&
      (error.code === "CRAWL_TARGET_BLOCKED" ||
        error.code === "VALIDATION_ERROR")
    ) {
      throw error;
    }
    httpStatus = 0;
  }

  const { matchedHref, anchor, relAttributes, matchesCount } = findTargetLinks(
    html,
    baseHref,
    targetApex,
  );

  const isBroken = httpStatus === 0 || httpStatus >= 400;
  const verifiedLive = !isBroken && matchesCount > 0;
  const isLost = !isBroken && matchesCount === 0;
  const isDofollow = verifiedLive
    ? !relAttributes.some(
        (r) => r === "nofollow" || r === "ugc" || r === "sponsored",
      )
    : null;

  let domainDr: number | null = null;
  try {
    domainDr = await resolveAhrefsDomainRating(sourceDomain);
  } catch {
    domainDr = null;
  }

  const existingRows = await readStoredRows(args.organizationId, targetApex);
  const previous = existingRows.find((r) => r.urlFrom === parsedSource.href);

  const row: BacklinkRow = {
    domainFrom: sourceDomain,
    urlFrom: parsedSource.href,
    urlTo: matchedHref ?? previous?.urlTo ?? `https://${targetApex}/`,
    anchor:
      anchor ??
      previous?.anchor ??
      (isLost ? "(link not found on page)" : null),
    itemType: "anchor",
    isDofollow,
    relAttributes,
    rank: domainDr,
    domainFromRank: domainDr,
    pageFromRank: null,
    spamScore: computeFreeBacklinkSpamScore({
      domainFrom: sourceDomain,
      urlFrom: parsedSource.href,
      urlTo: matchedHref ?? previous?.urlTo ?? `https://${targetApex}/`,
      isDofollow,
      isBroken,
      isLost,
      domainFromRank: domainDr,
    }),
    firstSeen: previous?.firstSeen ?? nowIso,
    lastSeen: nowIso,
    isLost,
    isBroken,
    linksCount: matchesCount || previous?.linksCount || 1,
    sourceId: "first-party/http-link-verifier",
    confidence: verifiedLive ? "high" : "medium",
  };

  const merged = [
    row,
    ...existingRows.filter((r) => r.urlFrom !== parsedSource.href),
  ];
  await writeStoredRows(args.organizationId, targetApex, merged);

  // Best-effort relational dual-write into Phase 5 backlink graph tables.
  try {
    const { BacklinkGraphRepository } =
      await import("@/server/platform/datasets/BacklinkGraphRepository");
    await BacklinkGraphRepository.upsertEdgeAndObservation({
      organizationId: args.organizationId,
      targetDomain: targetApex,
      sourceDomain,
      sourceUrl: parsedSource.href,
      targetUrl: row.urlTo ?? `https://${targetApex}/`,
      anchor: row.anchor,
      relAttributes: row.relAttributes,
      isDofollow: row.isDofollow,
      isLost: row.isLost,
      isBroken: row.isBroken,
      // Do not persist heuristic spam scores into observed backlink_edges.
      spamScore: null,
      domainRating: domainDr,
      sourceId: "first-party/http-link-verifier",
      confidence: verifiedLive ? "high" : "medium",
      observedAt: nowIso,
      httpStatus,
      verifiedLive,
    });
  } catch (error) {
    // Unit tests without DB bindings keep R2 primary intact.
    if (process.env.NODE_ENV !== "test") {
      console.warn("free-backlinks.graph-dual-write.skipped", error);
    }
  }

  return { row, verifiedLive, httpStatus };
}

/**
 * Re-verifies up to `REVERIFY_BATCH_LIMIT` stored free backlinks for a domain.
 */
export async function reverifyStoredFreeBacklinks(args: {
  organizationId: string;
  target: string;
}): Promise<{
  checkedCount: number;
  liveCount: number;
  brokenOrLostCount: number;
}> {
  const targetApex = resolveTargetApexDomain(args.target);
  const rows = await readStoredRows(args.organizationId, targetApex);
  const targets = rows
    .filter((r): r is BacklinkRow & { urlFrom: string } => Boolean(r.urlFrom))
    .slice(0, REVERIFY_BATCH_LIMIT);

  let liveCount = 0;
  let brokenOrLostCount = 0;
  for (const item of targets) {
    try {
      const res = await verifyAndSaveFreeBacklink({
        organizationId: args.organizationId,
        target: args.target,
        sourceUrl: item.urlFrom,
      });
      if (res.verifiedLive) liveCount += 1;
      else brokenOrLostCount += 1;
    } catch (error) {
      if (
        error instanceof AppError &&
        (error.code === "CRAWL_TARGET_BLOCKED" ||
          error.code === "VALIDATION_ERROR")
      ) {
        console.warn("free-backlinks.reverify.skipped", {
          url: item.urlFrom,
          code: error.code,
        });
        brokenOrLostCount += 1;
        continue;
      }
      throw error;
    }
  }

  return { checkedCount: targets.length, liveCount, brokenOrLostCount };
}

/**
 * Parses Ahrefs Webmaster Tools CSV/TSV exports, Google Search Console External
 * Links CSV exports, or plain URL lists and persists them into R2.
 */
export async function importFreeBacklinksFromCsv(args: {
  organizationId: string;
  target: string;
  csvContent: string;
}): Promise<{ importedCount: number; totalStored: number }> {
  const targetApex = resolveTargetApexDomain(args.target);
  const nowIso = new Date().toISOString();
  const cleanText = args.csvContent.replace(/^\uFEFF/, "").trim();
  if (!cleanText) {
    throw new AppError("VALIDATION_ERROR", "Uploaded file is empty.");
  }

  const records = splitDelimitedRecords(cleanText);
  if (records.length === 0) {
    throw new AppError("VALIDATION_ERROR", "No rows found in CSV.");
  }

  const delimiter = records[0].includes("\t") ? "\t" : ",";
  const firstCols = parseDelimitedLine(records[0], delimiter).map((c) =>
    c.toLowerCase(),
  );
  const looksLikeHeader = firstCols.some((c) =>
    [
      "referring page url",
      "source url",
      "target url",
      "domain",
      "domain rating",
      "anchor",
      "url",
      "page",
    ].some((h) => c.includes(h)),
  );

  const importedRows = looksLikeHeader
    ? parseHeaderedBacklinkCsv(
        records,
        delimiter,
        firstCols,
        targetApex,
        nowIso,
      )
    : parsePlainUrlList(records, targetApex, nowIso);

  if (importedRows.length === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Could not detect backlink URLs or domains in that CSV/text.",
    );
  }

  return saveImportedFreeBacklinks(
    args.organizationId,
    targetApex,
    importedRows,
  );
}

/** Rows of an Ahrefs Webmaster Tools / Search Console export, matched by
 *  header names. */
function parseHeaderedBacklinkCsv(
  records: string[],
  delimiter: string,
  firstCols: string[],
  targetApex: string,
  nowIso: string,
): BacklinkRow[] {
  const importedRows: BacklinkRow[] = [];
  const colIndex = (candidates: string[]) =>
    firstCols.findIndex((c) =>
      candidates.some((cand) => c === cand || c.includes(cand)),
    );

  const idxUrlFrom = colIndex([
    "referring page url",
    "source url",
    "linking page",
    "from",
  ]);
  const idxDomain = colIndex(["domain", "linking site", "site"]);
  const idxUrlTo = colIndex(["target url", "target page", "to"]);
  const idxAnchor = colIndex(["anchor"]);
  const idxDr = colIndex(["domain rating", "dr", "rank", "authority"]);
  const idxSpam = colIndex([
    "backlink spam score",
    "backlinks spam score",
    "spam score",
    "spam",
  ]);
  const idxType = colIndex(["type", "link type", "nofollow"]);
  const idxFirstSeen = colIndex(["first seen", "discovered"]);
  const idxLastSeen = colIndex(["last seen", "last crawled", "updated"]);

  for (const line of records.slice(1)) {
    const cols = parseDelimitedLine(line, delimiter);
    const rawUrlFrom =
      idxUrlFrom >= 0 ? cols[idxUrlFrom]?.replace(/[\r\n]+/g, "").trim() : "";
    const rawDomain = idxDomain >= 0 ? cols[idxDomain]?.trim() : "";
    const urlFrom = rawUrlFrom?.startsWith("http")
      ? rawUrlFrom
      : rawDomain
        ? `https://${normalizeDomainInput(rawDomain, true)}/`
        : null;
    if (!urlFrom) continue;

    let domainFrom: string | null = null;
    try {
      domainFrom = normalizeDomainInput(new URL(urlFrom).hostname, true);
    } catch {
      domainFrom = rawDomain ? normalizeDomainInput(rawDomain, true) : null;
    }

    const rawUrlTo = idxUrlTo >= 0 ? cols[idxUrlTo]?.trim() : "";
    const urlTo = rawUrlTo
      ? rawUrlTo.startsWith("http")
        ? rawUrlTo
        : `https://${targetApex}${rawUrlTo.startsWith("/") ? "" : "/"}${rawUrlTo}`
      : `https://${targetApex}/`;

    const drVal = idxDr >= 0 ? Number(cols[idxDr]) : NaN;
    const rank = Number.isFinite(drVal) && drVal >= 0 ? drVal : null;
    const spamVal = idxSpam >= 0 ? Number(cols[idxSpam]) : NaN;
    const csvSpam =
      Number.isFinite(spamVal) && spamVal >= 0 && spamVal <= 100
        ? Math.round(spamVal)
        : null;
    const typeVal = (idxType >= 0 ? cols[idxType] : "").toLowerCase();
    const isNofollow = typeVal.includes("nofollow") || typeVal === "true";

    importedRows.push({
      domainFrom,
      urlFrom,
      urlTo,
      anchor: idxAnchor >= 0 ? cols[idxAnchor]?.trim() || null : null,
      itemType: "anchor",
      isDofollow: typeVal ? !isNofollow : null,
      relAttributes: isNofollow ? ["nofollow"] : [],
      rank,
      domainFromRank: rank,
      pageFromRank: null,
      spamScore: csvSpam,
      firstSeen:
        (idxFirstSeen >= 0 ? cols[idxFirstSeen]?.trim() : "") || nowIso,
      lastSeen: (idxLastSeen >= 0 ? cols[idxLastSeen]?.trim() : "") || nowIso,
      isLost: false,
      isBroken: false,
      linksCount: 1,
      sourceId: "import/csv",
      confidence: "medium",
    });
  }
  return importedRows;
}

/** A plain list of referring page URLs, one per line. */
function parsePlainUrlList(
  records: string[],
  targetApex: string,
  nowIso: string,
): BacklinkRow[] {
  const importedRows: BacklinkRow[] = [];
  for (const line of records) {
    const candidate = line.split(/[,\t\s]/)[0]?.trim();
    if (!candidate?.startsWith("http")) continue;
    let domainFrom: string | null = null;
    try {
      domainFrom = normalizeDomainInput(new URL(candidate).hostname, true);
    } catch {
      continue;
    }
    importedRows.push({
      domainFrom,
      urlFrom: candidate,
      urlTo: `https://${targetApex}/`,
      anchor: null,
      itemType: "anchor",
      isDofollow: null,
      relAttributes: [],
      rank: null,
      domainFromRank: null,
      pageFromRank: null,
      spamScore: null,
      firstSeen: nowIso,
      lastSeen: nowIso,
      isLost: false,
      isBroken: false,
      linksCount: 1,
      sourceId: "import/csv",
      confidence: "medium",
    });
  }
  return importedRows;
}

/** Adds imported rows to the workspace's stored free backlinks; a row for a
 *  source URL already stored replaces the old one. */
export async function saveImportedFreeBacklinks(
  organizationId: string,
  targetApex: string,
  importedRows: BacklinkRow[],
): Promise<{ importedCount: number; totalStored: number }> {
  const existing = await readStoredRows(organizationId, targetApex);
  const byUrl = new Map<string, BacklinkRow>();
  for (const row of [...existing, ...importedRows]) {
    if (row.urlFrom) byUrl.set(row.urlFrom, row);
  }
  const merged = [...byUrl.values()];
  await writeStoredRows(organizationId, targetApex, merged);
  return { importedCount: importedRows.length, totalStored: merged.length };
}

function splitDelimitedRecords(text: string): string[] {
  const records: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        current += '""';
        i += 1;
      } else {
        inQuotes = !inQuotes;
        current += ch;
      }
      continue;
    }
    if ((ch === "\n" || ch === "\r") && !inQuotes) {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      const trimmed = current.trim();
      if (trimmed) records.push(trimmed);
      current = "";
      continue;
    }
    current += ch;
  }
  const tail = current.trim();
  if (tail) records.push(tail);
  return records;
}

function parseDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

/**
 * Discovers live public web mentions/links for a domain from free open indexes
 * (Wikipedia External Links, Hacker News Algolia, GitHub quoted search).
 */
async function discoverPublicBacklinks(
  targetApex: string,
): Promise<BacklinkRow[]> {
  const cached = storedRowsListSchema.safeParse(
    await getCached(discoveryCacheKey(targetApex)),
  );
  if (cached.success) return cached.data;

  const nowIso = new Date().toISOString();
  const discovered: BacklinkRow[] = [];

  const [wikiRes, hnRes, ghRes] = await Promise.allSettled([
    fetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=exturlusage&euquery=${encodeURIComponent(targetApex)}&eulimit=10&format=json`,
      {
        signal: AbortSignal.timeout(4_500),
        headers: { "User-Agent": "OpenSEO/1.0" },
      },
    ).then((r) => (r.ok ? r.json() : null)),
    fetch(
      `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(`"${targetApex}"`)}&tags=story&hitsPerPage=10`,
      { signal: AbortSignal.timeout(4_500) },
    ).then((r) => (r.ok ? r.json() : null)),
    fetch(
      `https://api.github.com/search/repositories?q=${encodeURIComponent(`"${targetApex}"`)}&per_page=10`,
      {
        signal: AbortSignal.timeout(4_500),
        headers: { "User-Agent": "OpenSEO/1.0" },
      },
    ).then((r) => (r.ok ? r.json() : null)),
  ]);

  if (wikiRes.status === "fulfilled" && wikiRes.value) {
    const list =
      (
        wikiRes.value as {
          query?: { exturlusage?: Array<{ title?: string; url?: string }> };
        }
      )?.query?.exturlusage ?? [];
    for (const item of list) {
      if (!item.title) continue;
      const pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, "_"))}`;
      discovered.push({
        domainFrom: "en.wikipedia.org",
        urlFrom: pageUrl,
        urlTo: item.url ?? `https://${targetApex}/`,
        anchor: item.title,
        itemType: "anchor",
        isDofollow: null,
        relAttributes: [],
        rank: null,
        domainFromRank: null,
        pageFromRank: null,
        spamScore: null,
        firstSeen: nowIso,
        lastSeen: nowIso,
        isLost: false,
        isBroken: false,
        linksCount: 1,
        sourceId: "public-index/wikipedia",
        confidence: "low",
      });
    }
  }

  if (hnRes.status === "fulfilled" && hnRes.value) {
    const hits =
      (
        hnRes.value as {
          hits?: Array<{
            objectID?: string;
            title?: string;
            url?: string;
            created_at?: string;
          }>;
        }
      )?.hits ?? [];
    for (const hit of hits) {
      if (!hit.objectID || !hit.url?.toLowerCase().includes(targetApex))
        continue;
      discovered.push({
        domainFrom: "news.ycombinator.com",
        urlFrom: `https://news.ycombinator.com/item?id=${hit.objectID}`,
        urlTo: hit.url,
        anchor: hit.title ?? "Hacker News submission",
        itemType: "anchor",
        isDofollow: null,
        relAttributes: [],
        rank: null,
        domainFromRank: null,
        pageFromRank: null,
        spamScore: null,
        firstSeen: hit.created_at ?? nowIso,
        lastSeen: nowIso,
        isLost: false,
        isBroken: false,
        linksCount: 1,
        sourceId: "public-index/hacker-news",
        confidence: "low",
      });
    }
  }

  if (ghRes.status === "fulfilled" && ghRes.value) {
    const items =
      (
        ghRes.value as {
          items?: Array<{
            html_url?: string;
            full_name?: string;
            homepage?: string;
            created_at?: string;
          }>;
        }
      )?.items ?? [];
    for (const item of items) {
      if (!item.html_url) continue;
      discovered.push({
        domainFrom: "github.com",
        urlFrom: item.html_url,
        urlTo:
          item.homepage && item.homepage.toLowerCase().includes(targetApex)
            ? item.homepage
            : `https://${targetApex}/`,
        anchor: item.full_name ?? "GitHub repository",
        itemType: "anchor",
        isDofollow: null,
        relAttributes: [],
        rank: null,
        domainFromRank: null,
        pageFromRank: null,
        spamScore: null,
        firstSeen: item.created_at ?? nowIso,
        lastSeen: nowIso,
        isLost: false,
        isBroken: false,
        linksCount: 1,
        sourceId: "public-index/github",
        confidence: "low",
      });
    }
  }

  await setCached(
    discoveryCacheKey(targetApex),
    discovered,
    DISCOVERY_TTL_SECONDS,
  ).catch(() => undefined);
  return discovered;
}

function buildBacklinkRowDedupeKey(row: BacklinkRow): string | null {
  if (!row.urlFrom && !row.domainFrom) return null;
  return `${row.urlFrom ?? row.domainFrom ?? ""}::${row.urlTo ?? ""}::${row.anchor ?? ""}`;
}

function buildBacklinkUrlPairKey(row: BacklinkRow): string | null {
  if (!row.urlFrom || !row.urlTo) return null;
  return `${row.urlFrom}::${row.urlTo}`;
}

function sourcePriority(sourceId: string | undefined): number {
  if (!sourceId) return 0;
  if (sourceId === "first-party/http-link-verifier") return 50;
  if (sourceId.startsWith("bing")) return 40;
  if (sourceId === "import/csv") return 35;
  if (sourceId === CC_WEBGRAPH_SOURCE_ID) return 30;
  if (sourceId.startsWith("public-index/")) return 20;
  if (sourceId === "cache/snapshot") return 10;
  return 25;
}

function enrichFromGraph(
  row: BacklinkRow,
  graphByPair: Map<string, BacklinkRow>,
): BacklinkRow {
  const pairKey = buildBacklinkUrlPairKey(row);
  if (!pairKey) return row;
  const graphMatch = graphByPair.get(pairKey);
  if (!graphMatch) return row;
  const domainFromRank = row.domainFromRank ?? graphMatch.domainFromRank;
  const rank = row.rank ?? graphMatch.rank;
  const sourceId = row.sourceId ?? graphMatch.sourceId;
  const confidence = row.confidence ?? graphMatch.confidence;
  return { ...row, domainFromRank, rank, sourceId, confidence };
}

function mergeRowsDeduplicated(
  stored: BacklinkRow[],
  graphRows: BacklinkRow[],
  discovered: BacklinkRow[],
  stale: BacklinkRow[],
): BacklinkRow[] {
  const graphByPair = new Map<string, BacklinkRow>();
  for (const r of graphRows) {
    const pairKey = buildBacklinkUrlPairKey(r);
    if (!pairKey) continue;
    const prev = graphByPair.get(pairKey);
    if (!prev || sourcePriority(r.sourceId) > sourcePriority(prev.sourceId)) {
      graphByPair.set(pairKey, r);
    }
  }

  const byKey = new Map<string, BacklinkRow>();
  for (const r of stale) {
    const key = buildBacklinkRowDedupeKey(r);
    if (key) byKey.set(key, r);
  }
  for (const r of discovered) {
    const key = buildBacklinkRowDedupeKey(r);
    if (key && !byKey.has(key)) {
      byKey.set(key, r);
    }
  }

  // Track exact URL pairs populated by stored/live rows so webgraph edges
  // enrich them instead of duplicating the same URL pair with anchor=null.
  const storedPairs = new Set(
    stored.map(buildBacklinkUrlPairKey).filter((k): k is string => Boolean(k)),
  );
  const storedByKey = new Map<string, BacklinkRow>();
  for (const r of stored) {
    const key = buildBacklinkRowDedupeKey(r);
    if (key) storedByKey.set(key, enrichFromGraph(r, graphByPair));
  }

  for (const r of graphRows) {
    const key = buildBacklinkRowDedupeKey(r);
    if (!key) continue;
    const pairKey = buildBacklinkUrlPairKey(r);
    if (pairKey && storedPairs.has(pairKey)) continue;
    const existing = byKey.get(key);
    if (
      !existing ||
      sourcePriority(r.sourceId) >= sourcePriority(existing.sourceId)
    ) {
      byKey.set(key, r);
    }
  }

  // Stored/user-verified rows win so live checks override stale or graph state.
  for (const [key, r] of storedByKey.entries()) {
    byKey.set(key, r);
  }
  return [...byKey.values()];
}

function applyBacklinksFilters(
  rows: BacklinkRow[],
  filters: BacklinksRowsFilters,
): BacklinkRow[] {
  const inc = filters.include?.trim().toLowerCase();
  const exc = filters.exclude?.trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.domainFrom && row.domainFrom !== filters.domainFrom)
      return false;
    if (filters.linkType === "dofollow" && row.isDofollow !== true)
      return false;
    if (filters.linkType === "nofollow" && row.isDofollow !== false)
      return false;
    if (filters.hideLost && row.isLost) return false;
    if (filters.hideBroken && row.isBroken) return false;
    const dr = row.domainFromRank ?? row.rank ?? null;
    if (
      filters.minDomainRank !== undefined &&
      (dr === null || dr < filters.minDomainRank)
    )
      return false;
    if (
      filters.maxDomainRank !== undefined &&
      (dr === null || dr > filters.maxDomainRank)
    )
      return false;
    if (
      filters.minLinkAuthority !== undefined &&
      (row.pageFromRank === null || row.pageFromRank < filters.minLinkAuthority)
    )
      return false;
    if (
      filters.maxLinkAuthority !== undefined &&
      (row.pageFromRank === null || row.pageFromRank > filters.maxLinkAuthority)
    )
      return false;
    if (
      filters.minSpamScore !== undefined &&
      (row.spamScore === null || row.spamScore < filters.minSpamScore)
    )
      return false;
    if (
      filters.maxSpamScore !== undefined &&
      (row.spamScore === null || row.spamScore > filters.maxSpamScore)
    )
      return false;

    const searchable =
      `${row.urlFrom ?? ""} ${row.urlTo ?? ""} ${row.anchor ?? ""}`.toLowerCase();
    if (inc && !searchable.includes(inc)) return false;
    if (exc && searchable.includes(exc)) return false;
    return true;
  });
}

function sortBacklinkRows(
  rows: BacklinkRow[],
  sortField: BacklinksRowsSortField,
  sortOrder: BacklinksSortOrder,
): BacklinkRow[] {
  const dir = sortOrder === "asc" ? 1 : -1;
  return sort(rows, (a, b) => {
    if (sortField === "firstSeen") {
      return (a.firstSeen ?? "").localeCompare(b.firstSeen ?? "") * dir;
    }
    const val = (r: BacklinkRow) => {
      if (sortField === "domainRank") return r.domainFromRank ?? -1;
      if (sortField === "spamScore") return r.spamScore ?? -1;
      return r.rank ?? -1;
    };
    return (val(a) - val(b)) * dir;
  });
}

export async function getFreeFallbackOverview(
  input: BacklinksLookupInput,
  billingCustomer: BillingCustomerContext,
): Promise<BacklinksOverviewResult> {
  const normalizedTarget = normalizeBacklinksTarget(input.target, {
    scope: input.scope,
  });
  const targetApex = resolveTargetApexDomain(input.target);
  const overviewKey = await getOverviewCacheKey(input, billingCustomer);

  const [staleRaw, storedRows, graphRows, discoveredRows, targetAhrefsDr] =
    await Promise.all([
      getStaleCached(overviewKey),
      readAndSyncStoredRows(billingCustomer.organizationId, targetApex),
      readBacklinkGraphRows(billingCustomer.organizationId, targetApex),
      discoverPublicBacklinks(targetApex),
      resolveAhrefsDomainRating(normalizedTarget.apiTarget).catch(() => null),
    ]);

  const combined = mergeRowsDeduplicated(
    storedRows,
    graphRows,
    discoveredRows,
    [],
  );
  const webgraphCount = combined.filter(
    (r) => r.sourceId === CC_WEBGRAPH_SOURCE_ID,
  ).length;

  const staleParsed = backlinksOverviewSchema.safeParse(
    staleRaw && typeof staleRaw === "object" && "overview" in staleRaw
      ? (staleRaw as { overview: unknown }).overview
      : staleRaw,
  );

  if (staleParsed.success) {
    const stale = staleParsed.data;
    const extraDomainsCount = new Set(
      combined.map((r) => r.domainFrom).filter(Boolean),
    ).size;
    const extraCount = combined.length;
    return {
      ...stale,
      summary: {
        ...stale.summary,
        rank: stale.summary.rank ?? targetAhrefsDr,
        backlinks: (stale.summary.backlinks ?? 0) + extraCount,
        referringDomains:
          stale.summary.referringDomains !== null
            ? stale.summary.referringDomains + extraDomainsCount
            : extraDomainsCount,
      },
      fetchedAt: extraCount > 0 ? new Date().toISOString() : stale.fetchedAt,
      sourceMode: "stale_cache",
      dataSourceNote:
        extraCount > 0
          ? `Showing saved index snapshot + ${extraCount} live/graph links${webgraphCount > 0 ? ` (${webgraphCount} WebGraph)` : ""}.`
          : "Showing saved index snapshot.",
    };
  }

  // With no link from any source, nothing was measured: that is not a zero.
  const measured = (count: number) => (combined.length > 0 ? count : null);
  const uniqueDomains = new Set(
    combined.map((r) => r.domainFrom).filter(Boolean),
  );
  const uniquePages = new Set(combined.map((r) => r.urlFrom).filter(Boolean));
  const brokenBacklinks = combined.filter((r) => r.isBroken).length;
  const lostBacklinks = combined.filter((r) => r.isLost).length;
  const spamScores = combined
    .map((r) => r.spamScore)
    .filter((s): s is number => typeof s === "number");
  const avgSpamScore =
    spamScores.length > 0
      ? Math.round(
          (spamScores.reduce((sum, s) => sum + s, 0) / spamScores.length) * 10,
        ) / 10
      : null;

  return {
    target: normalizedTarget.apiTarget,
    displayTarget: normalizedTarget.displayTarget,
    scope: normalizedTarget.scope,
    summary: {
      rank: targetAhrefsDr,
      backlinks: measured(combined.length),
      referringPages: measured(uniquePages.size),
      referringDomains: measured(uniqueDomains.size),
      brokenBacklinks: measured(brokenBacklinks),
      brokenPages: null,
      backlinksSpamScore: avgSpamScore,
      targetSpamScore: null,
      newBacklinks: null,
      lostBacklinks: measured(lostBacklinks),
      newReferringDomains: null,
      lostReferringDomains: null,
    },
    trends: [],
    newLostTrends: [],
    fetchedAt: new Date().toISOString(),
    sourceMode: "free",
    dataSourceNote:
      combined.length === 0
        ? "Links not measured: none of the free sources has a link to this site yet. Paste a page that links to it or import a CSV to start."
        : webgraphCount > 0
          ? `First-party live mode: ${webgraphCount} Common Crawl WebGraph edge${webgraphCount === 1 ? "" : "s"} alongside live HTTP link checks, public indexes, and CSV/URL imports.`
          : "First-party live mode: using live HTTP link checks, Common Crawl WebGraph rows, public indexes (GitHub, Wikipedia, HN), and your imported CSV/URLs.",
  };
}

async function rescueCachedBacklinksData(
  input: BacklinksRowsPageServiceInput,
  billingCustomer: BillingCustomerContext,
  targetApex: string,
): Promise<{
  staleBase: BacklinksRowsPageResult | null;
  rescuedRows: BacklinkRow[];
}> {
  const rowCacheKeys = new Set<string>();
  const sortCandidates: BacklinksRowsSortField[] = Array.from(
    new Set([input.sortField, "firstSeen", "rank", "domainRank"]),
  );
  const sizeCandidates = Array.from(new Set([input.pageSize, 50, 100]));
  const modeCandidates = Array.from(
    new Set([input.mode, "as_is", "one_per_domain"] as const),
  );

  for (const mode of modeCandidates) {
    for (const spamFlag of [false, true]) {
      rowCacheKeys.add(
        await getRowsPageCacheKey(
          { ...input, mode, page: 1, filters: {} },
          billingCustomer,
          { hideSpam: spamFlag },
        ),
      );
      for (const pageSize of sizeCandidates) {
        for (const sortField of sortCandidates) {
          rowCacheKeys.add(
            await getRowsPageCacheKey(
              {
                ...input,
                mode,
                page: 1,
                pageSize,
                sortField,
                sortOrder: "desc",
                filters: {},
              },
              billingCustomer,
              { hideSpam: spamFlag },
            ),
          );
        }
      }
    }
  }
  rowCacheKeys.add(
    await getRowsPageCacheKey(input, billingCustomer, { hideSpam: false }),
  );
  rowCacheKeys.add(
    await getRowsPageCacheKey(input, billingCustomer, { hideSpam: true }),
  );

  const domainCacheKeys = new Set<string>();
  for (const pageSize of sizeCandidates) {
    for (const sortField of [
      "backlinks",
      "rank",
      "spamScore",
      "firstSeen",
    ] as const) {
      domainCacheKeys.add(
        await getReferringDomainsCacheKey(
          {
            target: input.target,
            scope: input.scope,
            page: 1,
            pageSize,
            sortField,
            sortOrder: "desc",
            filters: {},
          },
          billingCustomer,
          { hideSpam: false },
        ),
      );
    }
  }

  const [rowCacheEntries, domainCacheEntries] = await Promise.all([
    Promise.all([...rowCacheKeys].map((k) => getStaleCached(k))),
    Promise.all([...domainCacheKeys].map((k) => getStaleCached(k))),
  ]);

  let staleBase: BacklinksRowsPageResult | null = null;
  const rescuedByKey = new Map<string, BacklinkRow>();
  const coveredDomains = new Set<string>();

  for (const raw of rowCacheEntries) {
    const parsed = backlinksRowsPageResultSchema.safeParse(raw);
    if (!parsed.success) continue;
    if (!staleBase || parsed.data.rows.length > staleBase.rows.length) {
      staleBase = parsed.data;
    }
    for (const row of parsed.data.rows) {
      const key = buildBacklinkRowDedupeKey(row);
      if (key && !rescuedByKey.has(key)) {
        rescuedByKey.set(key, {
          ...row,
          sourceId: row.sourceId ?? "cache/snapshot",
        });
      }
      if (row.domainFrom) {
        coveredDomains.add(row.domainFrom.toLowerCase());
      }
    }
  }

  for (const raw of domainCacheEntries) {
    const parsed = referringDomainsPageResultSchema.safeParse(raw);
    if (!parsed.success) continue;
    for (const dom of parsed.data.rows) {
      if (!dom.domain) continue;
      const normalizedDom = dom.domain.toLowerCase();
      if (coveredDomains.has(normalizedDom)) continue;
      coveredDomains.add(normalizedDom);

      const synthetic: BacklinkRow = {
        domainFrom: dom.domain,
        urlFrom: `https://${dom.domain}/`,
        urlTo: `https://${targetApex}/`,
        anchor:
          dom.backlinks && dom.backlinks > 1
            ? `${dom.backlinks} referring links (cached snapshot)`
            : "Referring domain link (cached snapshot)",
        itemType: "anchor",
        isDofollow: null,
        relAttributes: [],
        rank: dom.rank,
        domainFromRank: dom.rank,
        pageFromRank: null,
        spamScore: dom.spamScore,
        firstSeen: dom.firstSeen,
        lastSeen: dom.firstSeen,
        isLost: false,
        isBroken: (dom.brokenBacklinks ?? 0) > 0,
        linksCount: dom.backlinks ?? 1,
        sourceId: "cache/snapshot",
      };
      const key = buildBacklinkRowDedupeKey(synthetic);
      if (key && !rescuedByKey.has(key)) {
        rescuedByKey.set(key, synthetic);
      }
    }
  }

  return {
    staleBase,
    rescuedRows: [...rescuedByKey.values()],
  };
}

export async function getFreeFallbackRowsPage(
  input: BacklinksRowsPageServiceInput,
  billingCustomer: BillingCustomerContext,
  hideSpam: boolean,
): Promise<BacklinksRowsPageResult> {
  const targetApex = resolveTargetApexDomain(input.target);

  const [rescued, storedRows, graphRows, discoveredRows] = await Promise.all([
    rescueCachedBacklinksData(input, billingCustomer, targetApex),
    readAndSyncStoredRows(billingCustomer.organizationId, targetApex),
    readBacklinkGraphRows(billingCustomer.organizationId, targetApex),
    discoverPublicBacklinks(targetApex),
  ]);

  const baseForMerge: BacklinksRowsPageResult | null =
    rescued.rescuedRows.length > 0
      ? {
          rows: rescued.rescuedRows,
          totalCount: rescued.rescuedRows.length,
          hasMore: false,
          page: 1,
          pageSize: rescued.rescuedRows.length,
          fetchedAt: rescued.staleBase?.fetchedAt ?? new Date().toISOString(),
        }
      : rescued.staleBase;

  return mergeBacklinksRowsPage(
    input,
    baseForMerge,
    { storedRows, graphRows, discoveredRows },
    hideSpam,
  );
}

export async function mergeStoredRowsIfAny(
  input: BacklinksRowsPageServiceInput,
  billingCustomer: BillingCustomerContext,
  base: BacklinksRowsPageResult,
): Promise<BacklinksRowsPageResult> {
  const targetApex = resolveTargetApexDomain(input.target);
  const [storedRows, graphRows, discoveredRows] = await Promise.all([
    readAndSyncStoredRows(billingCustomer.organizationId, targetApex),
    readBacklinkGraphRows(billingCustomer.organizationId, targetApex),
    discoverPublicBacklinks(targetApex),
  ]);
  if (
    storedRows.length === 0 &&
    graphRows.length === 0 &&
    discoveredRows.length === 0
  )
    return base;
  return mergeBacklinksRowsPage(
    input,
    base,
    { storedRows, graphRows, discoveredRows },
    false,
  );
}

function mergeBacklinksRowsPage(
  input: BacklinksRowsPageServiceInput,
  base: BacklinksRowsPageResult | null,
  sources: {
    storedRows: BacklinkRow[];
    graphRows: BacklinkRow[];
    discoveredRows: BacklinkRow[];
  },
  hideSpam = false,
): BacklinksRowsPageResult {
  const { storedRows, graphRows, discoveredRows } = sources;
  const baseRows = base?.rows ?? [];
  const baseKeySet = new Set(
    baseRows
      .map(buildBacklinkRowDedupeKey)
      .filter((k): k is string => Boolean(k)),
  );
  const extraNewCount = [...storedRows, ...graphRows, ...discoveredRows].filter(
    (r) => {
      const k = buildBacklinkRowDedupeKey(r);
      return Boolean(k && !baseKeySet.has(k));
    },
  ).length;
  let combined = mergeRowsDeduplicated(
    storedRows,
    graphRows,
    discoveredRows,
    baseRows,
  );

  if (hideSpam) {
    combined = combined.filter(
      (row) =>
        row.spamScore == null ||
        row.spamScore < DEFAULT_BACKLINKS_SPAM_THRESHOLD,
    );
  }

  if (input.mode === "one_per_domain") {
    const seenDomains = new Set<string>();
    combined = combined.filter((row) => {
      if (!row.domainFrom) return true;
      if (seenDomains.has(row.domainFrom)) return false;
      seenDomains.add(row.domainFrom);
      return true;
    });
  }

  const filtered = sortBacklinkRows(
    applyBacklinksFilters(combined, input.filters),
    input.sortField,
    input.sortOrder,
  );
  const offset = (input.page - 1) * input.pageSize;
  const pageRows =
    base &&
    storedRows.length === 0 &&
    discoveredRows.length === 0 &&
    !hideSpam &&
    input.mode !== "one_per_domain"
      ? filtered.slice(offset, offset + input.pageSize)
      : filtered.slice(offset, offset + input.pageSize);
  const totalCount =
    base &&
    base.totalCount !== null &&
    !hideSpam &&
    input.mode !== "one_per_domain" &&
    base.totalCount > filtered.length
      ? Math.max(base.totalCount + extraNewCount, filtered.length)
      : filtered.length;

  return {
    rows: pageRows,
    totalCount,
    hasMore: offset + pageRows.length < totalCount,
    page: input.page,
    pageSize: input.pageSize,
    fetchedAt: new Date().toISOString(),
  };
}

export async function getFreeFallbackReferringDomainsPage(
  input: ReferringDomainsPageServiceInput,
  billingCustomer: BillingCustomerContext,
  hideSpam: boolean,
): Promise<ReferringDomainsPageResult> {
  const targetApex = resolveTargetApexDomain(input.target);
  const domainsCacheKey = await getReferringDomainsCacheKey(
    input,
    billingCustomer,
    {
      hideSpam,
    },
  );
  // Also rescue stale rows page 1 to enrich domains if referringDomains wasn't cached yet
  const [staleRaw, storedRows, graphRows, discoveredRows] = await Promise.all([
    getStaleCached(domainsCacheKey),
    readAndSyncStoredRows(billingCustomer.organizationId, targetApex),
    readBacklinkGraphRows(billingCustomer.organizationId, targetApex),
    discoverPublicBacklinks(targetApex),
  ]);

  const staleParsed = referringDomainsPageResultSchema.safeParse(staleRaw);
  return mergeReferringDomainsResult(
    input,
    staleParsed.success ? staleParsed.data : null,
    mergeRowsDeduplicated(storedRows, graphRows, discoveredRows, []),
  );
}

export async function mergeStoredDomainsIfAny(
  input: ReferringDomainsPageServiceInput,
  billingCustomer: BillingCustomerContext,
  base: ReferringDomainsPageResult,
): Promise<ReferringDomainsPageResult> {
  const targetApex = resolveTargetApexDomain(input.target);
  const [storedRows, graphRows, discoveredRows] = await Promise.all([
    readAndSyncStoredRows(billingCustomer.organizationId, targetApex),
    readBacklinkGraphRows(billingCustomer.organizationId, targetApex),
    discoverPublicBacklinks(targetApex),
  ]);
  if (
    storedRows.length === 0 &&
    graphRows.length === 0 &&
    discoveredRows.length === 0
  )
    return base;
  return mergeReferringDomainsResult(
    input,
    base,
    mergeRowsDeduplicated(storedRows, graphRows, discoveredRows, []),
  );
}

function mergeReferringDomainsResult(
  input: ReferringDomainsPageServiceInput,
  base: ReferringDomainsPageResult | null,
  extraRows: BacklinkRow[],
): ReferringDomainsPageResult {
  if (base && extraRows.length === 0) {
    return base;
  }

  const domainMap = new Map<string, ReferringDomainRow>();
  if (base) {
    for (const d of base.rows) {
      if (d.domain) domainMap.set(d.domain, { ...d });
    }
  }

  let newDomainsAdded = 0;
  for (const row of extraRows) {
    if (!row.domainFrom) continue;
    const cur = domainMap.get(row.domainFrom);
    if (cur) {
      cur.backlinks = (cur.backlinks ?? 0) + 1;
      cur.referringPages = (cur.referringPages ?? 0) + 1;
      if (row.isBroken) cur.brokenBacklinks = (cur.brokenBacklinks ?? 0) + 1;
      if (cur.rank === null && row.domainFromRank !== null)
        cur.rank = row.domainFromRank;
      if (sourcePriority(row.sourceId) > sourcePriority(cur.sourceId)) {
        cur.sourceId = row.sourceId;
        cur.confidence = row.confidence;
      }
    } else {
      newDomainsAdded += 1;
      domainMap.set(row.domainFrom, {
        domain: row.domainFrom,
        backlinks: 1,
        referringPages: 1,
        rank: row.domainFromRank ?? row.rank ?? null,
        spamScore: row.spamScore ?? null,
        firstSeen: row.firstSeen,
        brokenBacklinks: row.isBroken ? 1 : 0,
        brokenPages: row.isBroken ? 1 : 0,
        sourceId: row.sourceId,
        confidence: row.confidence,
      });
    }
  }

  const rows = filterAndSortDomains(
    [...domainMap.values()],
    input.filters,
    input.sortField,
    input.sortOrder,
  );
  const offset = (input.page - 1) * input.pageSize;
  const pageRows = rows.slice(offset, offset + input.pageSize);
  const totalCount =
    base && base.totalCount !== null
      ? Math.max(base.totalCount + newDomainsAdded, rows.length)
      : rows.length;

  return {
    rows: pageRows,
    totalCount,
    hasMore: offset + pageRows.length < totalCount,
    page: input.page,
    pageSize: input.pageSize,
    fetchedAt: new Date().toISOString(),
  };
}

function filterAndSortDomains(
  rows: ReferringDomainRow[],
  filters: ReferringDomainsFilters,
  sortField: ReferringDomainsSortField,
  sortOrder: BacklinksSortOrder,
): ReferringDomainRow[] {
  const inc = filters.include?.trim().toLowerCase();
  const exc = filters.exclude?.trim().toLowerCase();
  const filtered = rows.filter((d) => {
    const dom = (d.domain ?? "").toLowerCase();
    if (inc && !dom.includes(inc)) return false;
    if (exc && dom.includes(exc)) return false;
    if (
      filters.minBacklinks !== undefined &&
      (d.backlinks ?? 0) < filters.minBacklinks
    )
      return false;
    if (
      filters.maxBacklinks !== undefined &&
      (d.backlinks ?? 0) > filters.maxBacklinks
    )
      return false;
    if (
      filters.minRank !== undefined &&
      (d.rank === null || d.rank < filters.minRank)
    )
      return false;
    if (
      filters.maxRank !== undefined &&
      (d.rank === null || d.rank > filters.maxRank)
    )
      return false;
    return true;
  });
  const dir = sortOrder === "asc" ? 1 : -1;
  return sort(filtered, (a, b) => {
    if (sortField === "domain")
      return (a.domain ?? "").localeCompare(b.domain ?? "") * dir;
    if (sortField === "firstSeen")
      return (a.firstSeen ?? "").localeCompare(b.firstSeen ?? "") * dir;
    const pick = (r: ReferringDomainRow) => {
      if (sortField === "referringPages") return r.referringPages ?? -1;
      if (sortField === "rank") return r.rank ?? -1;
      if (sortField === "spamScore") return r.spamScore ?? -1;
      if (sortField === "brokenBacklinks") return r.brokenBacklinks ?? -1;
      return r.backlinks ?? -1;
    };
    return (pick(a) - pick(b)) * dir;
  });
}

export async function getFreeFallbackTopPagesPage(
  input: TopPagesPageServiceInput,
  billingCustomer: BillingCustomerContext,
): Promise<TopPagesPageResult> {
  const targetApex = resolveTargetApexDomain(input.target);
  const topPagesCacheKey = await getTopPagesCacheKey(input, billingCustomer);
  const [staleRaw, storedRows, graphRows, discoveredRows] = await Promise.all([
    getStaleCached(topPagesCacheKey),
    readAndSyncStoredRows(billingCustomer.organizationId, targetApex),
    readBacklinkGraphRows(billingCustomer.organizationId, targetApex),
    discoverPublicBacklinks(targetApex),
  ]);

  const staleParsed = topPagesPageResultSchema.safeParse(staleRaw);
  return mergeTopPagesResult(
    input,
    targetApex,
    staleParsed.success ? staleParsed.data : null,
    mergeRowsDeduplicated(storedRows, graphRows, discoveredRows, []),
  );
}

export async function mergeStoredTopPagesIfAny(
  input: TopPagesPageServiceInput,
  billingCustomer: BillingCustomerContext,
  base: TopPagesPageResult,
): Promise<TopPagesPageResult> {
  const targetApex = resolveTargetApexDomain(input.target);
  const [storedRows, graphRows, discoveredRows] = await Promise.all([
    readAndSyncStoredRows(billingCustomer.organizationId, targetApex),
    readBacklinkGraphRows(billingCustomer.organizationId, targetApex),
    discoverPublicBacklinks(targetApex),
  ]);
  if (
    storedRows.length === 0 &&
    graphRows.length === 0 &&
    discoveredRows.length === 0
  )
    return base;
  return mergeTopPagesResult(
    input,
    targetApex,
    base,
    mergeRowsDeduplicated(storedRows, graphRows, discoveredRows, []),
  );
}

function mergeTopPagesResult(
  input: TopPagesPageServiceInput,
  targetApex: string,
  base: TopPagesPageResult | null,
  extraRows: BacklinkRow[],
): TopPagesPageResult {
  if (base && extraRows.length === 0) {
    return base;
  }

  const pageMap = new Map<string, { row: TopPageRow; domains: Set<string> }>();
  if (base) {
    for (const p of base.rows) {
      if (p.page) {
        pageMap.set(p.page, { row: { ...p }, domains: new Set() });
      }
    }
  }

  let newPagesAdded = 0;
  for (const link of extraRows) {
    const pageUrl = link.urlTo ?? `https://${targetApex}/`;
    const entry = pageMap.get(pageUrl);
    if (entry) {
      entry.row.backlinks = (entry.row.backlinks ?? 0) + 1;
      if (link.domainFrom) entry.domains.add(link.domainFrom);
      entry.row.referringDomains = Math.max(
        entry.row.referringDomains ?? 0,
        entry.domains.size,
      );
      if (link.isBroken)
        entry.row.brokenBacklinks = (entry.row.brokenBacklinks ?? 0) + 1;
    } else {
      newPagesAdded += 1;
      const domains = new Set<string>();
      if (link.domainFrom) domains.add(link.domainFrom);
      pageMap.set(pageUrl, {
        domains,
        row: {
          page: pageUrl,
          backlinks: 1,
          referringDomains: domains.size,
          rank: link.domainFromRank ?? link.rank ?? null,
          brokenBacklinks: link.isBroken ? 1 : 0,
        },
      });
    }
  }

  const rows = filterAndSortTopPages(
    [...pageMap.values()].map((e) => e.row),
    input.filters,
    input.sortField,
    input.sortOrder,
  );
  const offset = (input.page - 1) * input.pageSize;
  const pageRows = rows.slice(offset, offset + input.pageSize);
  const totalCount =
    base && base.totalCount !== null
      ? Math.max(base.totalCount + newPagesAdded, rows.length)
      : rows.length;

  return {
    rows: pageRows,
    totalCount,
    hasMore: offset + pageRows.length < totalCount,
    page: input.page,
    pageSize: input.pageSize,
    fetchedAt: new Date().toISOString(),
  };
}

function filterAndSortTopPages(
  rows: TopPageRow[],
  filters: TopPagesFilters,
  sortField: TopPagesSortField,
  sortOrder: BacklinksSortOrder,
): TopPageRow[] {
  const inc = filters.include?.trim().toLowerCase();
  const exc = filters.exclude?.trim().toLowerCase();
  const filtered = rows.filter((p) => {
    const u = (p.page ?? "").toLowerCase();
    if (inc && !u.includes(inc)) return false;
    if (exc && u.includes(exc)) return false;
    if (
      filters.minBacklinks !== undefined &&
      (p.backlinks ?? 0) < filters.minBacklinks
    )
      return false;
    if (
      filters.maxBacklinks !== undefined &&
      (p.backlinks ?? 0) > filters.maxBacklinks
    )
      return false;
    return true;
  });
  const dir = sortOrder === "asc" ? 1 : -1;
  return sort(filtered, (a, b) => {
    const pick = (r: TopPageRow) => {
      if (sortField === "referringDomains") return r.referringDomains ?? -1;
      if (sortField === "rank") return r.rank ?? -1;
      if (sortField === "brokenBacklinks") return r.brokenBacklinks ?? -1;
      return r.backlinks ?? -1;
    };
    return (pick(a) - pick(b)) * dir;
  });
}
