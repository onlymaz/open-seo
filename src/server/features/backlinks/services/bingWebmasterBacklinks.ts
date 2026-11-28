import { z } from "zod";
import { normalizeDomainInput } from "@/server/lib/domainUtils";
import {
  getOptionalEnvValue,
  isHostedServerAuthMode,
} from "@/server/lib/runtime-env";
import {
  computeFreeBacklinkSpamScore,
  resolveTargetApexDomain,
  saveImportedFreeBacklinks,
  type FreeBacklinkRow,
} from "@/server/features/backlinks/services/freeBacklinksProvider";

// Bing Webmaster Tools is free and reports the inbound links Bing knows for a
// site the key's account has verified. GetLinkCounts lists the site's pages
// that have inbound links; GetUrlLinks lists the linking pages for one of them.
const BING_API_BASE = "https://ssl.bing.com/webmaster/api.svc/json";
const MAX_COUNT_PAGES = 2;
const MAX_TARGET_PAGES = 25;
const FETCH_TIMEOUT_MS = 10_000;

const linkCountsSchema = z.object({
  d: z.object({
    Links: z
      .array(z.object({ Url: z.string(), Count: z.number().optional() }))
      .nullish(),
    TotalPages: z.number().nullish(),
  }),
});

const linkDetailsSchema = z.object({
  d: z.object({
    Details: z
      .array(z.object({ Url: z.string(), AnchorText: z.string().nullish() }))
      .nullish(),
  }),
});

type BingImportResult =
  | { status: "no_key" }
  | { status: "rejected" }
  | { status: "ok"; importedCount: number; totalStored: number };

class BingRejectedError extends Error {}

async function callBing<S extends z.ZodType>(
  method: string,
  params: Record<string, string>,
  apiKey: string,
  schema: S,
): Promise<z.infer<S>> {
  const query = new URLSearchParams({ ...params, apikey: apiKey });
  const response = await fetch(`${BING_API_BASE}/${method}?${query}`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  // Bing answers a wrong key or an unverified site with a 400 or 401.
  if (!response.ok) throw new BingRejectedError(`${method} ${response.status}`);
  return schema.parse(await response.json());
}

async function listLinkedPages(siteUrl: string, apiKey: string) {
  const pages: string[] = [];
  for (let page = 0; page < MAX_COUNT_PAGES; page += 1) {
    const { d } = await callBing(
      "GetLinkCounts",
      { siteUrl, page: String(page) },
      apiKey,
      linkCountsSchema,
    );
    pages.push(...(d.Links ?? []).map((link) => link.Url));
    if (page + 1 >= (d.TotalPages ?? 1)) break;
  }
  return pages.slice(0, MAX_TARGET_PAGES);
}

async function fetchBingRows(
  siteUrl: string,
  apiKey: string,
): Promise<FreeBacklinkRow[]> {
  const nowIso = new Date().toISOString();
  const rows: FreeBacklinkRow[] = [];
  for (const targetPage of await listLinkedPages(siteUrl, apiKey)) {
    const { d } = await callBing(
      "GetUrlLinks",
      { siteUrl, link: targetPage, page: "0" },
      apiKey,
      linkDetailsSchema,
    );
    for (const detail of d.Details ?? []) {
      let domainFrom: string;
      try {
        domainFrom = normalizeDomainInput(new URL(detail.Url).hostname, true);
      } catch {
        continue;
      }
      rows.push({
        domainFrom,
        urlFrom: detail.Url,
        urlTo: targetPage,
        anchor: detail.AnchorText?.trim() || null,
        itemType: "anchor",
        // Bing does not report rel attributes; Re-Verify checks them live.
        isDofollow: null,
        relAttributes: [],
        rank: null,
        domainFromRank: null,
        pageFromRank: null,
        spamScore: computeFreeBacklinkSpamScore({
          domainFrom,
          urlFrom: detail.Url,
          urlTo: targetPage,
        }),
        firstSeen: nowIso,
        lastSeen: nowIso,
        isLost: false,
        isBroken: false,
        linksCount: 1,
      });
    }
  }
  return rows;
}

/**
 * Imports the inbound links Bing Webmaster Tools reports for `target` into the
 * workspace's free backlink store. The key is used for this call only and is
 * never stored. Self-hosted installs may set BING_WEBMASTER_API_KEY instead;
 * hosted mode ignores it, since an operator key would expose the operator's
 * Bing sites to every workspace.
 */
export async function importBingWebmasterBacklinks(args: {
  organizationId: string;
  target: string;
  apiKey?: string;
}): Promise<BingImportResult> {
  const apiKey =
    args.apiKey?.trim() ||
    ((await isHostedServerAuthMode())
      ? undefined
      : (await getOptionalEnvValue("BING_WEBMASTER_API_KEY"))?.trim());
  if (!apiKey) return { status: "no_key" };

  const targetApex = resolveTargetApexDomain(args.target);
  // A site is registered in Bing under one exact URL; try the common two.
  for (const siteUrl of [
    `https://${targetApex}/`,
    `https://www.${targetApex}/`,
  ]) {
    try {
      const rows = await fetchBingRows(siteUrl, apiKey);
      const saved = await saveImportedFreeBacklinks(
        args.organizationId,
        targetApex,
        rows,
      );
      return { status: "ok", ...saved };
    } catch (error) {
      if (!(error instanceof BingRejectedError)) throw error;
    }
  }
  return { status: "rejected" };
}
