import { beforeEach, describe, expect, it, vi } from "vitest";

const r2Store = new Map<string, unknown>();

vi.mock("node:fs/promises", () => ({
  readFile: vi.fn(async () => {
    throw new Error("ENOENT");
  }),
}));

vi.mock("cloudflare:workers", () => ({
  env: {
    KV: { get: vi.fn(async () => null), put: vi.fn(async () => undefined) },
    R2: { get: vi.fn(async () => null), put: vi.fn(async () => undefined) },
  },
}));

vi.mock("@/server/lib/r2-cache", () => ({
  buildCacheKey: vi.fn(
    async (prefix: string, params: Record<string, unknown>) =>
      `${prefix}:${JSON.stringify(params)}`,
  ),
  getCached: vi.fn(async (key: string) => r2Store.get(key) ?? null),
  getStaleCached: vi.fn(async (key: string) => r2Store.get(key) ?? null),
  setCached: vi.fn(async (key: string, data: unknown) => {
    r2Store.set(key, data);
  }),
}));

vi.mock("@/server/lib/public-fetch", () => ({
  publicFetch: vi.fn(async () => new Response("", { status: 404 })),
}));

vi.mock("@/server/lib/ahrefsDr", () => ({
  resolveAhrefsDomainRating: vi.fn(async () => null),
}));

const graphRowsMock = vi.fn<
  (
    organizationId: string,
    targetDomain: string,
    limit?: number,
  ) => Promise<
    Array<{
      edge: {
        id: string;
        organizationId: string;
        targetDomain: string;
        sourceDomain: string;
        sourceUrl: string;
        targetUrl: string;
        anchor: string | null;
        relAttributesJson: string;
        isDofollow: boolean | null;
        isLost: boolean;
        isBroken: boolean;
        spamScore: number | null;
        sourceId: string;
        confidence: "high" | "medium" | "low";
        firstSeenAt: string;
        lastSeenAt: string;
        updatedAt: string;
      };
      domainRating: number | null;
    }>
  >
>(async () => []);

vi.mock("@/server/platform/datasets/BacklinkGraphRepository", () => ({
  BacklinkGraphRepository: {
    listEdgesWithDomainsForTarget: (
      orgId: string,
      target: string,
      limit?: number,
    ) => graphRowsMock(orgId, target, limit),
    upsertEdgeAndObservation: vi.fn(async () => undefined),
  },
}));

import {
  getFreeFallbackOverview,
  getFreeFallbackReferringDomainsPage,
  getFreeFallbackRowsPage,
  importFreeBacklinksFromCsv,
  verifyAndSaveFreeBacklink,
} from "./freeBacklinksProvider";

const billingCustomer = {
  organizationId: "org_prov",
  userId: "u1",
  userEmail: "u@example.com",
};

beforeEach(() => {
  r2Store.clear();
  graphRowsMock.mockReset();
  graphRowsMock.mockResolvedValue([]);
});

describe("freeBacklinksProvider provenance truthfulness", () => {
  it("never fabricates domain rank, spam score, or dofollow on public index mentions or CSV rows missing type", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input instanceof Request ? input.url : input);
        if (u.includes("wikipedia.org")) {
          return Response.json({
            query: {
              exturlusage: [
                {
                  title: "Example Article",
                  url: "https://example.org/wiki-ref",
                },
              ],
            },
          });
        }
        if (u.includes("hn.algolia.com")) {
          return Response.json({
            hits: [
              {
                objectID: "42",
                title: "Show HN",
                url: "https://example.org/hn-ref",
              },
            ],
          });
        }
        if (u.includes("api.github.com")) {
          return Response.json({
            items: [
              {
                html_url: "https://github.com/acme/repo",
                full_name: "acme/repo",
                homepage: "https://example.org/",
              },
            ],
          });
        }
        return Response.json({});
      }),
    );

    const page = await getFreeFallbackRowsPage(
      {
        target: "example.org",
        scope: "domain",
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
    expect(page.rows).toHaveLength(3);
    for (const row of page.rows) {
      expect(row.rank).toBeNull();
      expect(row.domainFromRank).toBeNull();
      expect(row.spamScore).toBeNull();
      expect(row.isDofollow).toBeNull();
      expect(row.relAttributes).toEqual([]);
    }

    await importFreeBacklinksFromCsv({
      organizationId: "org_prov",
      target: "csv-null.org",
      csvContent: "Referring page URL\nhttps://site.example/page",
    });
    const csvPage = await getFreeFallbackRowsPage(
      {
        target: "csv-null.org",
        scope: "domain",
        page: 1,
        pageSize: 10,
        sortField: "firstSeen",
        sortOrder: "desc",
        filters: {},
        mode: "as_is",
      },
      billingCustomer,
      false,
    );
    expect(csvPage.rows[0]?.isDofollow).toBeNull();
    expect(csvPage.rows[0]?.spamScore).toBeNull();
  });

  it("merges common-crawl/webgraph edges alongside live-verified rows without fabricating fields or double-counting", async () => {
    const publicFetch = await import("@/server/lib/public-fetch");
    vi.mocked(publicFetch.publicFetch).mockResolvedValueOnce(
      new Response('<a href="https://demo.org/guide">Live Anchor</a>', {
        status: 200,
      }),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input instanceof Request ? input.url : input).includes(
          "dns-query",
        )
          ? Response.json({
              Status: 0,
              Answer: [{ type: 1, data: "93.184.216.34" }],
            })
          : Response.json({}),
      ),
    );

    await verifyAndSaveFreeBacklink({
      organizationId: "org_prov",
      target: "demo.org",
      sourceUrl: "https://verified.com/post",
    });

    graphRowsMock.mockResolvedValue([
      {
        edge: {
          id: "ble_cc_1",
          organizationId: "org_prov",
          targetDomain: "demo.org",
          sourceDomain: "graph-only.org",
          sourceUrl: "https://graph-only.org/",
          targetUrl: "https://demo.org/",
          anchor: null,
          relAttributesJson: "[]",
          isDofollow: null,
          isLost: false,
          isBroken: false,
          spamScore: null,
          sourceId: "common-crawl/webgraph",
          confidence: "medium",
          firstSeenAt: "2026-12-01T00:00:00.000Z",
          lastSeenAt: "2026-12-10T00:00:00.000Z",
          updatedAt: "2026-12-10T00:00:00.000Z",
        },
        domainRating: 64,
      },
      {
        edge: {
          id: "ble_cc_overlap",
          organizationId: "org_prov",
          targetDomain: "demo.org",
          sourceDomain: "verified.com",
          sourceUrl: "https://verified.com/post",
          targetUrl: "https://demo.org/guide",
          anchor: null,
          relAttributesJson: "[]",
          isDofollow: null,
          isLost: false,
          isBroken: false,
          spamScore: null,
          sourceId: "common-crawl/webgraph",
          confidence: "medium",
          firstSeenAt: "2026-11-01T00:00:00.000Z",
          lastSeenAt: "2026-11-10T00:00:00.000Z",
          updatedAt: "2026-11-10T00:00:00.000Z",
        },
        domainRating: 78,
      },
    ]);

    const overview = await getFreeFallbackOverview(
      { target: "demo.org", scope: "domain" },
      billingCustomer,
    );
    expect(overview.summary.backlinks).toBe(2);
    expect(overview.summary.referringDomains).toBe(2);
    expect(overview.dataSourceNote).toContain("1 Common Crawl WebGraph edge");

    const rowsPage = await getFreeFallbackRowsPage(
      {
        target: "demo.org",
        scope: "domain",
        page: 1,
        pageSize: 50,
        sortField: "domainRank",
        sortOrder: "desc",
        filters: {},
        mode: "as_is",
      },
      billingCustomer,
      false,
    );
    expect(rowsPage.rows).toHaveLength(2);
    const liveRow = rowsPage.rows.find((r) => r.domainFrom === "verified.com");
    const graphRow = rowsPage.rows.find(
      (r) => r.domainFrom === "graph-only.org",
    );
    expect(liveRow?.sourceId).toBe("first-party/http-link-verifier");
    expect(liveRow?.anchor).toBe("Live Anchor");
    expect(liveRow?.isDofollow).toBe(true);
    expect(liveRow?.domainFromRank).toBe(78);

    expect(graphRow?.sourceId).toBe("common-crawl/webgraph");
    expect(graphRow?.itemType).toBe("webgraph");
    expect(graphRow?.domainFromRank).toBe(64);
    expect(graphRow?.isDofollow).toBeNull();
    expect(graphRow?.spamScore).toBeNull();

    const domainsPage = await getFreeFallbackReferringDomainsPage(
      {
        target: "demo.org",
        scope: "domain",
        page: 1,
        pageSize: 50,
        sortField: "rank",
        sortOrder: "desc",
        filters: {},
      },
      billingCustomer,
      false,
    );
    expect(domainsPage.rows).toHaveLength(2);
    const liveDom = domainsPage.rows.find((d) => d.domain === "verified.com");
    const graphDom = domainsPage.rows.find(
      (d) => d.domain === "graph-only.org",
    );
    expect(liveDom?.backlinks).toBe(1);
    expect(liveDom?.sourceId).toBe("first-party/http-link-verifier");
    expect(graphDom?.backlinks).toBe(1);
    expect(graphDom?.rank).toBe(64);
    expect(graphDom?.sourceId).toBe("common-crawl/webgraph");
  });

  it("reports no totals, instead of zero, when no source has a link", async () => {
    const overview = await getFreeFallbackOverview(
      { target: "text-humanize.com", scope: "domain" },
      billingCustomer,
    );
    expect(overview.sourceMode).toBe("free");
    expect(overview.summary).toMatchObject({
      backlinks: null,
      referringPages: null,
      referringDomains: null,
      brokenBacklinks: null,
      brokenPages: null,
      newBacklinks: null,
      lostBacklinks: null,
    });
    expect(overview.dataSourceNote).toContain("not measured");
  });
});
