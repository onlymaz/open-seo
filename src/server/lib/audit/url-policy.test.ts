import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppError } from "@/server/lib/errors";
import {
  normalizeAndValidateStartUrl,
  resolveStartUrlRedirects,
} from "@/server/lib/audit/url-policy";

describe("normalizeAndValidateStartUrl", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("adds https when protocol is missing and strips hash", async () => {
    vi.mocked(fetch).mockImplementation(() => Promise.resolve(dnsOk()));

    await expect(
      normalizeAndValidateStartUrl("example.com/path#section"),
    ).resolves.toBe("https://example.com/path");
  });

  it.each([
    "http://localhost:3000",
    "http://192.168.0.10",
    "http://169.254.169.254/latest/meta-data/",
    "http://172.16.0.1/",
    "http://100.64.0.1/",
    "http://0.0.0.0/",
    "http://192.0.2.1/",
    "http://[::ffff:169.254.169.254]/",
    "http://[0:0:0:0:0:ffff:7f00:1]/",
    "http://[64:ff9b::127.0.0.1]/",
    "http://[2002:7f00:1::]/",
    "http://[::ffff:0:127.0.0.1]/",
    "http://[ff02::1]/",
    "http://localhost../",
    "http://127.0.0.1../",
    "http://example.com:6379/",
    "https://user:pass@example.com/",
  ])("blocks %s", async (url) => {
    await expect(normalizeAndValidateStartUrl(url)).rejects.toMatchObject({
      code: "CRAWL_TARGET_BLOCKED",
    } satisfies Partial<AppError>);
  });

  it("fails closed when DoH lookup errors, returns non-zero status, NODATA, or internal CNAME", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error("dns down"));
    await expect(
      normalizeAndValidateStartUrl("https://example.com/"),
    ).rejects.toMatchObject({ code: "CRAWL_TARGET_BLOCKED" });

    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ Status: 2 }), { status: 200 }),
    );
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ Status: 0, Answer: [] }), { status: 200 }),
    );
    await expect(
      normalizeAndValidateStartUrl("https://example.com/"),
    ).rejects.toMatchObject({ code: "CRAWL_TARGET_BLOCKED" });

    vi.mocked(fetch).mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ Status: 0, Answer: [] }), {
          status: 200,
        }),
      ),
    );
    await expect(
      normalizeAndValidateStartUrl("https://nodata.example/"),
    ).rejects.toMatchObject({ code: "CRAWL_TARGET_BLOCKED" });

    vi.mocked(fetch).mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            Status: 0,
            Answer: [{ type: 5, data: "metadata.google.internal." }],
          }),
          { status: 200 },
        ),
      ),
    );
    await expect(
      normalizeAndValidateStartUrl("https://alias.example/"),
    ).rejects.toMatchObject({ code: "CRAWL_TARGET_BLOCKED" });

    vi.mocked(fetch).mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            Status: 0,
            Answer: [{ type: 28, data: "0:0:0:0:0:ffff:7f00:1" }],
          }),
          { status: 200 },
        ),
      ),
    );
    await expect(
      normalizeAndValidateStartUrl("https://example.com/"),
    ).rejects.toMatchObject({ code: "CRAWL_TARGET_BLOCKED" });
  });
});

const dnsOk = () =>
  new Response(
    JSON.stringify({
      Status: 0,
      Answer: [{ type: 1, data: "93.184.216.34" }],
    }),
    {
      status: 200,
      headers: { "content-type": "application/dns-json" },
    },
  );
const redirect = (location: string) =>
  new Response(null, { status: 301, headers: { location } });

describe("resolveStartUrlRedirects", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** Route probe fetches by URL; DoH lookups always resolve clean. */
  function stubFetch(routes: Record<string, () => Response>) {
    vi.mocked(fetch).mockImplementation((input) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("dns-query")) return Promise.resolve(dnsOk());
      const route = routes[url];
      return route
        ? Promise.resolve(route())
        : Promise.resolve(new Response(null, { status: 200 }));
    });
  }

  it("follows a cross-domain redirect to the real origin", async () => {
    stubFetch({
      "https://example.net/": () => redirect("https://example.com/"),
    });
    await expect(
      resolveStartUrlRedirects("https://example.net/"),
    ).resolves.toMatchObject({ url: "https://example.com/" });
  });

  it("returns the last URL when the probe fails", async () => {
    vi.mocked(fetch).mockRejectedValue(new Error("network down"));
    await expect(
      resolveStartUrlRedirects("https://example.com/"),
    ).resolves.toMatchObject({ url: "https://example.com/" });
  });

  it("stops after the hop limit on a redirect loop", async () => {
    stubFetch({
      "https://a.example/": () => redirect("https://b.example/"),
      "https://b.example/": () => redirect("https://a.example/"),
    });
    const resolved = await resolveStartUrlRedirects("https://a.example/");
    expect(resolved.url).toMatch(/^https:\/\/(a|b)\.example\/$/);
  });

  it("rejects redirects into blocked targets", async () => {
    stubFetch({
      "https://example.com/": () => redirect("http://192.168.0.10/"),
    });
    await expect(
      resolveStartUrlRedirects("https://example.com/"),
    ).rejects.toMatchObject({
      code: "CRAWL_TARGET_BLOCKED",
    } satisfies Partial<AppError>);
  });
});
