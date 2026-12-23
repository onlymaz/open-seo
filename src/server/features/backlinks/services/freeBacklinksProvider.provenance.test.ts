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

import {
  getFreeFallbackRowsPage,
  importFreeBacklinksFromCsv,
} from "./freeBacklinksProvider";

const billingCustomer = {
  organizationId: "org_prov",
  userId: "u1",
  userEmail: "u@example.com",
};

beforeEach(() => {
  r2Store.clear();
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
                { title: "Example Article", url: "https://example.org/wiki-ref" },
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
});
