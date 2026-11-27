import { beforeEach, describe, expect, it, vi } from "vitest";

const r2Store = new Map<string, { value: unknown; expiresAt?: string }>();
const kvStore = new Map<string, string>();

vi.mock("node:fs/promises", () => ({
  readFile: vi.fn(async () => {
    throw new Error("ENOENT");
  }),
}));

vi.mock("cloudflare:workers", () => ({
  env: {
    KV: {
      get: vi.fn(async (key: string) => kvStore.get(key) ?? null),
      put: vi.fn(async (key: string, value: string) => {
        kvStore.set(key, value);
      }),
    },
    R2: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => undefined),
    },
  },
}));

vi.mock("@/server/lib/r2-cache", () => ({
  buildCacheKey: vi.fn(
    async (prefix: string, params: Record<string, unknown>) =>
      `${prefix}:${JSON.stringify(params)}`,
  ),
  getCached: vi.fn(async (key: string) => {
    const entry = r2Store.get(key);
    if (!entry) return null;
    if (entry.expiresAt && Date.parse(entry.expiresAt) < Date.now())
      return null;
    return entry.value;
  }),
  getStaleCached: vi.fn(async (key: string) => {
    const entry = r2Store.get(key);
    return entry ? entry.value : null;
  }),
  setCached: vi.fn(async (key: string, data: unknown, ttlSeconds: number) => {
    r2Store.set(key, {
      value: data,
      expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
    });
  }),
}));

const publicFetchMock = vi.fn<(url: string) => Promise<Response>>();
vi.mock("@/server/lib/public-fetch", () => ({
  publicFetch: (url: string) => publicFetchMock(url),
}));

vi.mock("@/server/lib/ahrefsDr", () => ({
  resolveAhrefsDomainRating: vi.fn(async () => 42),
}));

import { AppError } from "@/server/lib/errors";
import * as fsPromises from "node:fs/promises";
import {
  computeFreeBacklinkSpamScore,
  getFreeFallbackOverview,
  getFreeFallbackRowsPage,
  importFreeBacklinksFromCsv,
  isBacklinksFallbackError,
  verifyAndSaveFreeBacklink,
} from "./freeBacklinksProvider";
import {
  getOverviewCacheKey,
  getReferringDomainsCacheKey,
  getRowsPageCacheKey,
} from "./BacklinksService";

const billingCustomer = {
  organizationId: "org_test",
  userId: "user_test",
  userEmail: "test@example.com",
};

beforeEach(() => {
  r2Store.clear();
  kvStore.clear();
  publicFetchMock.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })),
  );
});

describe("freeBacklinksProvider", () => {
  it("detects billing and upstream errors eligible for free fallback", () => {
    expect(
      isBacklinksFallbackError(
        new AppError("BACKLINKS_BILLING_ISSUE", "billing"),
      ),
    ).toBe(true);
    expect(
      isBacklinksFallbackError(new AppError("VALIDATION_ERROR", "bad input")),
    ).toBe(false);
  });

  it("verifies a live HTML backlink and detects dofollow and anchor text", async () => {
    publicFetchMock.mockResolvedValueOnce(
      new Response(
        '<html><body><a href="https://text-humanize.com/blog/test">Best AI Humanizer</a></body></html>',
        { status: 200, headers: { "content-type": "text/html" } },
      ),
    );

    const res = await verifyAndSaveFreeBacklink({
      organizationId: "org_test",
      target: "text-humanize.com",
      sourceUrl: "https://example.org/review",
    });

    expect(res.verifiedLive).toBe(true);
    expect(res.row.isDofollow).toBe(true);
    expect(res.row.anchor).toBe("Best AI Humanizer");
    expect(res.row.urlTo).toBe("https://text-humanize.com/blog/test");
    expect(res.row.domainFromRank).toBe(42);
  });

  it("detects nofollow links and missing links on live verification", async () => {
    publicFetchMock.mockResolvedValueOnce(
      new Response(
        '<html><body><a href="https://text-humanize.com/" rel="noopener nofollow">Uneed Listing</a></body></html>',
        { status: 200 },
      ),
    );

    const nofollowRes = await verifyAndSaveFreeBacklink({
      organizationId: "org_test",
      target: "text-humanize.com",
      sourceUrl: "https://www.uneed.best/tool/text-humanize",
    });

    expect(nofollowRes.verifiedLive).toBe(true);
    expect(nofollowRes.row.isDofollow).toBe(false);
    expect(nofollowRes.row.relAttributes).toContain("nofollow");
  });

  it("imports Ahrefs/GSC CSV rows and serves them through overview and rows endpoints", async () => {
    const csv = [
      "Referring page URL,Domain rating,Target URL,Anchor,Type,First seen",
      "https://blog.example.com/post-1,65,https://text-humanize.com/,Text Humanize,Dofollow,2026-11-20",
      "https://directory.example.net/ai,51,https://text-humanize.com/ai-detector,Free AI Detector,Nofollow,2026-11-22",
      '"https://www.producthunt.com/products/humanizeai-2?utm_source=App:',
      'WhatYouMaking",30,https://text-humanize.com/,ProductHunt,Nofollow,2026-06-02',
    ].join("\n");

    const imported = await importFreeBacklinksFromCsv({
      organizationId: "org_test",
      target: "text-humanize.com",
      csvContent: csv,
    });

    expect(imported.importedCount).toBe(3);

    const overview = await getFreeFallbackOverview(
      { target: "text-humanize.com", scope: "domain" },
      billingCustomer,
    );
    expect(overview.sourceMode).toBe("free");
    expect(overview.summary.backlinks).toBe(3);
    expect(overview.summary.referringDomains).toBe(3);

    const rowsPage = await getFreeFallbackRowsPage(
      {
        target: "text-humanize.com",
        scope: "domain",
        page: 1,
        pageSize: 50,
        sortField: "firstSeen",
        sortOrder: "desc",
        filters: {},
        mode: "one_per_domain",
      },
      billingCustomer,
      true,
    );
    expect(rowsPage.rows).toHaveLength(3);
    expect(rowsPage.rows[0].domainFromRank).toBeDefined();
  });

  it("rescues expired R2 overview snapshots when DataForSEO fails", async () => {
    const overviewKey = await getOverviewCacheKey(
      { target: "text-humanize.com", scope: "subdomains" },
      billingCustomer,
    );
    r2Store.set(overviewKey, {
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
      value: {
        overview: {
          target: "text-humanize.com",
          displayTarget: "text-humanize.com",
          scope: "subdomains",
          summary: {
            rank: 15,
            backlinks: 53,
            referringPages: 49,
            referringDomains: 19,
            brokenBacklinks: 0,
            brokenPages: 0,
            backlinksSpamScore: 0,
            targetSpamScore: 0,
            newBacklinks: 3,
            lostBacklinks: 0,
            newReferringDomains: 2,
            lostReferringDomains: 0,
          },
          trends: [],
          newLostTrends: [],
          fetchedAt: "2026-11-24T12:00:00.000Z",
        },
      },
    });

    const rescued = await getFreeFallbackOverview(
      { target: "text-humanize.com", scope: "subdomains" },
      billingCustomer,
    );
    expect(rescued.sourceMode).toBe("stale_cache");
    expect(rescued.summary.backlinks).toBe(53);
    expect(rescued.summary.referringDomains).toBe(19);
  });

  it("auto-syncs live links from backlink-queue.json when domain matches", async () => {
    const prevQueuePath = process.env.BACKLINK_QUEUE_PATH;
    process.env.BACKLINK_QUEUE_PATH = "/tmp/backlink-queue.json";
    try {
      vi.mocked(fsPromises.readFile).mockResolvedValueOnce(
        JSON.stringify({
          site: { url: "https://text-humanize.com/" },
          history: [
            {
              backlink_url: "https://telegra.ph/test-article-01",
            },
          ],
          directories: [
            {
              name: "Uneed",
              status: "live",
              live_url: "https://www.uneed.best/tool/text-humanize",
            },
          ],
        }),
      );
      publicFetchMock.mockImplementation(async (url: string) => {
        if (url.includes("telegra.ph")) {
          return new Response(
            '<a href="https://text-humanize.com/">Text Humanize</a>',
            { status: 200 },
          );
        }
        return new Response(
          '<a href="https://text-humanize.com/" rel="nofollow">Visit</a>',
          { status: 200 },
        );
      });

      const overview = await getFreeFallbackOverview(
        { target: "text-humanize.com", scope: "subdomains" },
        billingCustomer,
      );

      expect(overview.sourceMode).toBe("free");
      expect(overview.summary.backlinks).toBe(2);
      expect(overview.summary.referringDomains).toBe(2);
    } finally {
      if (prevQueuePath === undefined) {
        delete process.env.BACKLINK_QUEUE_PATH;
      } else {
        process.env.BACKLINK_QUEUE_PATH = prevQueuePath;
      }
    }
  });

  it("computes heuristic spam scores and rescues all cached backlinks and domain spam scores", async () => {
    expect(
      computeFreeBacklinkSpamScore({
        domainFrom: "rank-seo-now.shop",
        isBroken: true,
      }),
    ).toBeGreaterThanOrEqual(60);
    expect(
      computeFreeBacklinkSpamScore({
        domainFrom: "github.com",
        domainFromRank: 96,
      }),
    ).toBeLessThanOrEqual(10);

    const cachedRowsKey = await getRowsPageCacheKey(
      {
        target: "text-humanize.com",
        scope: "subdomains",
        page: 1,
        pageSize: 50,
        sortField: "firstSeen",
        sortOrder: "desc",
        filters: {},
        mode: "as_is",
      },
      billingCustomer,
      { hideSpam: true },
    );
    r2Store.set(cachedRowsKey, {
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
      value: {
        rows: [
          {
            domainFrom: "meetnewai.com",
            urlFrom: "https://meetnewai.com/p/1",
            urlTo: "https://text-humanize.com/",
            anchor: "Home",
            itemType: "anchor",
            isDofollow: false,
            relAttributes: ["nofollow"],
            rank: 0,
            domainFromRank: 50,
            pageFromRank: 0,
            spamScore: 0,
            firstSeen: "2026-11-19",
            lastSeen: "2026-11-19",
            isLost: false,
            isBroken: false,
            linksCount: 1,
          },
          {
            domainFrom: "meetnewai.com",
            urlFrom: "https://meetnewai.com/p/1",
            urlTo: "https://text-humanize.com/ai-detector",
            anchor: "Detector",
            itemType: "anchor",
            isDofollow: false,
            relAttributes: ["nofollow"],
            rank: 0,
            domainFromRank: 50,
            pageFromRank: 0,
            spamScore: 0,
            firstSeen: "2026-11-19",
            lastSeen: "2026-11-19",
            isLost: false,
            isBroken: false,
            linksCount: 1,
          },
        ],
        totalCount: 2,
        hasMore: false,
        page: 1,
        pageSize: 50,
        fetchedAt: "2026-11-24T12:00:00.000Z",
      },
    });

    const cachedDomainsKey = await getReferringDomainsCacheKey(
      {
        target: "text-humanize.com",
        scope: "subdomains",
        page: 1,
        pageSize: 50,
        sortField: "backlinks",
        sortOrder: "desc",
        filters: {},
      },
      billingCustomer,
      { hideSpam: false },
    );
    r2Store.set(cachedDomainsKey, {
      expiresAt: new Date(Date.now() - 60_000).toISOString(),
      value: {
        rows: [
          {
            domain: "seonix.agency",
            backlinks: 2,
            referringPages: 1,
            rank: 0,
            spamScore: 70,
            firstSeen: "2026-10-12",
            brokenBacklinks: 1,
            brokenPages: 1,
          },
        ],
        totalCount: 1,
        hasMore: false,
        page: 1,
        pageSize: 50,
        fetchedAt: "2026-11-24T12:00:00.000Z",
      },
    });

    const allLinksPage = await getFreeFallbackRowsPage(
      {
        target: "text-humanize.com",
        scope: "subdomains",
        page: 1,
        pageSize: 50,
        sortField: "firstSeen",
        sortOrder: "desc",
        filters: {},
        mode: "as_is",
      },
      billingCustomer,
      false,
    );
    expect(allLinksPage.rows).toHaveLength(3);
    expect(
      allLinksPage.rows.find((r) => r.domainFrom === "seonix.agency")
        ?.spamScore,
    ).toBe(70);

    const bestOnlyPage = await getFreeFallbackRowsPage(
      {
        target: "text-humanize.com",
        scope: "subdomains",
        page: 1,
        pageSize: 50,
        sortField: "firstSeen",
        sortOrder: "desc",
        filters: {},
        mode: "as_is",
      },
      billingCustomer,
      true,
    );
    expect(bestOnlyPage.rows).toHaveLength(2);
  });
});
