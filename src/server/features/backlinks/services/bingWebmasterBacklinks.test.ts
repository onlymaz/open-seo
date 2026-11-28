import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/lib/ahrefsDr", () => ({
  resolveAhrefsDomainRating: vi.fn(async () => null),
}));

const store = new Map<string, unknown>();
vi.mock("@/server/lib/r2-cache", () => ({
  buildCacheKey: vi.fn(async (prefix: string) => prefix),
  getCached: vi.fn(async (key: string) => store.get(key) ?? null),
  getStaleCached: vi.fn(async (key: string) => store.get(key) ?? null),
  setCached: vi.fn(async (key: string, value: unknown) => {
    store.set(key, value);
  }),
}));

const env = { hosted: false, key: "server-key" as string | undefined };
vi.mock("@/server/lib/runtime-env", () => ({
  isHostedServerAuthMode: vi.fn(async () => env.hosted),
  getOptionalEnvValue: vi.fn(async () => env.key),
}));

import { importBingWebmasterBacklinks } from "@/server/features/backlinks/services/bingWebmasterBacklinks";
import { getFreeFallbackRowsPage } from "@/server/features/backlinks/services/freeBacklinksProvider";

const fetchMock = vi.fn<(url: string) => Promise<Response>>();

function bingReply(url: URL): Response {
  // The site is registered in Bing under its www URL only.
  if (url.searchParams.get("siteUrl") !== "https://www.example.com/") {
    return new Response("{}", { status: 400 });
  }
  if (url.pathname.endsWith("/GetLinkCounts")) {
    return Response.json({
      d: { Links: [{ Url: "https://www.example.com/pricing", Count: 1 }] },
    });
  }
  return Response.json({
    d: {
      Details: [
        { Url: "https://blog.example.org/review", AnchorText: "Example" },
      ],
    },
  });
}

beforeEach(() => {
  store.clear();
  env.hosted = false;
  env.key = "server-key";
  fetchMock.mockImplementation(async (url) => bingReply(new URL(url)));
  vi.stubGlobal("fetch", fetchMock);
});

describe("importBingWebmasterBacklinks", () => {
  it("stores Bing's inbound links so the Backlinks table shows them", async () => {
    const result = await importBingWebmasterBacklinks({
      organizationId: "org-1",
      target: "example.com",
    });
    expect(result).toEqual({ status: "ok", importedCount: 1, totalStored: 1 });

    const page = await getFreeFallbackRowsPage(
      {
        target: "example.com",
        scope: "domain",
        mode: "as_is",
        page: 1,
        pageSize: 50,
        sortField: "firstSeen",
        sortOrder: "desc",
        filters: {},
      },
      { organizationId: "org-1", userId: "user-1", userEmail: "a@example.com" },
      false,
    );
    expect(page.rows).toContainEqual(
      expect.objectContaining({
        urlFrom: "https://blog.example.org/review",
        urlTo: "https://www.example.com/pricing",
        anchor: "Example",
      }),
    );
  });

  it("ignores the server's key in hosted mode", async () => {
    env.hosted = true;
    const result = await importBingWebmasterBacklinks({
      organizationId: "org-1",
      target: "example.com",
    });
    expect(result).toEqual({ status: "no_key" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reports a key Bing refuses", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 401 }));
    const result = await importBingWebmasterBacklinks({
      organizationId: "org-1",
      target: "example.com",
      apiKey: "wrong",
    });
    expect(result).toEqual({ status: "rejected" });
  });
});
