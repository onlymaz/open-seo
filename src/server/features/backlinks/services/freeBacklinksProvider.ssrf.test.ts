import { beforeEach, describe, expect, it, vi } from "vitest";

const publicFetchMock =
  vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();

vi.mock("cloudflare:workers", () => ({
  env: {
    KV: { get: vi.fn(async () => null), put: vi.fn(async () => undefined) },
    R2: { get: vi.fn(async () => null), put: vi.fn(async () => undefined) },
  },
}));
vi.mock("@/server/lib/r2-cache", () => ({
  buildCacheKey: vi.fn(async (prefix: string) => prefix),
  getCached: vi.fn(async () => null),
  getStaleCached: vi.fn(async (key: string) => r2Store.get(key) ?? null),
  setCached: vi.fn(async (key: string, data: unknown) => {
    r2Store.set(key, data);
  }),
}));
vi.mock("@/server/lib/public-fetch", () => ({
  publicFetch: (url: string, init?: RequestInit) => publicFetchMock(url, init),
}));
vi.mock("@/server/lib/ahrefsDr", () => ({
  resolveAhrefsDomainRating: vi.fn(async () => 42),
}));

import {
  reverifyStoredFreeBacklinks,
  saveImportedFreeBacklinks,
  verifyAndSaveFreeBacklink,
} from "./freeBacklinksProvider";

const r2Store = new Map<string, unknown>();

beforeEach(() => {
  r2Store.clear();
  publicFetchMock.mockReset();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("dns-query")) {
        return Response.json({
          Status: 0,
          Answer: [{ type: 1, data: "93.184.216.34" }],
        });
      }
      return Response.json({});
    }),
  );
});

describe("verifyAndSaveFreeBacklink SSRF protections", () => {
  it("blocks cloud metadata and private IP targets before fetching", async () => {
    for (const sourceUrl of [
      "http://169.254.169.254/latest/meta-data/",
      "http://172.16.0.1/",
      "http://[::ffff:169.254.169.254]/",
    ]) {
      await expect(
        verifyAndSaveFreeBacklink({
          organizationId: "org_test",
          target: "example.com",
          sourceUrl,
        }),
      ).rejects.toMatchObject({ code: "CRAWL_TARGET_BLOCKED" });
    }
    expect(publicFetchMock).not.toHaveBeenCalled();
  });

  it("revalidates redirects manually and blocks hops to internal addresses", async () => {
    publicFetchMock.mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: "http://127.0.0.1/admin" },
      }),
    );

    await expect(
      verifyAndSaveFreeBacklink({
        organizationId: "org_test",
        target: "example.com",
        sourceUrl: "https://example.org/redirect",
      }),
    ).rejects.toMatchObject({ code: "CRAWL_TARGET_BLOCKED" });

    expect(publicFetchMock).toHaveBeenCalledTimes(1);
    expect(publicFetchMock).toHaveBeenCalledWith(
      "https://example.org/redirect",
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it("continues reverifying remaining stored links when one target is blocked", async () => {
    await saveImportedFreeBacklinks("org_test", "example.com", [
      {
        domainFrom: "169.254.169.254",
        urlFrom: "http://169.254.169.254/latest/meta-data/",
        urlTo: "https://example.com/",
        anchor: null,
        itemType: "anchor",
        isDofollow: null,
        relAttributes: [],
        rank: null,
        domainFromRank: null,
        pageFromRank: null,
        spamScore: null,
        firstSeen: null,
        lastSeen: null,
        isLost: false,
        isBroken: false,
        linksCount: 1,
      },
      {
        domainFrom: "example.org",
        urlFrom: "https://example.org/post",
        urlTo: "https://example.com/",
        anchor: null,
        itemType: "anchor",
        isDofollow: null,
        relAttributes: [],
        rank: null,
        domainFromRank: null,
        pageFromRank: null,
        spamScore: null,
        firstSeen: null,
        lastSeen: null,
        isLost: false,
        isBroken: false,
        linksCount: 1,
      },
    ]);
    publicFetchMock.mockResolvedValueOnce(
      new Response('<a href="https://example.com/">Live</a>', { status: 200 }),
    );

    const summary = await reverifyStoredFreeBacklinks({
      organizationId: "org_test",
      target: "example.com",
    });

    expect(summary).toEqual({
      checkedCount: 2,
      liveCount: 1,
      brokenOrLostCount: 1,
    });
  });
});
