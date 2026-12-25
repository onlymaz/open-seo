import { beforeEach, expect, it, vi } from "vitest";

const cache = vi.hoisted(() => ({ getCached: vi.fn(), setCached: vi.fn() }));
vi.mock("cloudflare:workers", () => ({ env: {} }));
vi.mock("@/server/lib/r2-cache", () => ({
  ...cache,
  buildCacheKey: async (prefix: string) => prefix,
  CACHE_TTL: { researchResult: 86400 },
}));

import { getWebsiteProfile } from "./websiteProfile";

const PAGE = `<html><head>
  <link href="/wp-content/themes/x/style.css" rel="stylesheet">
  <script src="https://www.googletagmanager.com/gtag/js?id=G-ABC"></script>
  </head><body><p>We compared js.stripe.com with cdn.shopify.com.</p></body></html>`;

const RDAP = {
  status: ["client transfer prohibited"],
  events: [
    { eventAction: "registration", eventDate: "2007-10-09T18:20:50Z" },
    { eventAction: "expiration", eventDate: "2028-10-09T18:20:50Z" },
  ],
  nameservers: [{ ldhName: "NS1.EXAMPLE.COM" }],
  secureDNS: { delegationSigned: true },
  entities: [
    {
      roles: ["registrar"],
      vcardArray: ["vcard", [["fn", {}, "text", "Example Registrar"]]],
    },
  ],
};

/** Answers for IANA's list, the registry, DNS checks and the home page. */
function stubNetwork(rdap: () => Response) {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const { hostname, pathname } = new URL(
      input instanceof Request ? input.url : input,
    );
    if (hostname === "data.iana.org") {
      return Response.json({
        services: [[["com"], ["https://rdap.registry.test/com/v1/"]]],
      });
    }
    if (hostname === "rdap.registry.test") {
      expect(pathname).toBe("/com/v1/domain/example.com");
      return rdap();
    }
    if (hostname === "blog.example.com" || hostname === "example.de") {
      return new Response(PAGE, {
        headers: { "content-type": "text/html", server: "nginx/1.25" },
      });
    }
    return Response.json({
      Status: 0,
      Answer: [{ type: 1, data: "93.184.216.34" }],
    });
  });
  vi.stubGlobal("fetch", fetchMock);
}

beforeEach(() => {
  cache.getCached.mockResolvedValue(null);
});

it("reads the main domain's registration and what the page itself loads", async () => {
  stubNetwork(() => Response.json(RDAP));
  const profile = await getWebsiteProfile("blog.example.com");
  expect(profile.registration).toEqual({
    status: "found",
    domain: "example.com",
    registrar: "Example Registrar",
    registeredAt: "2007-10-09T18:20:50Z",
    updatedAt: null,
    expiresAt: "2028-10-09T18:20:50Z",
    nameservers: ["ns1.example.com"],
    transferLocked: true,
    dnssec: true,
  });
  // Shopify and Stripe are only mentioned in the text.
  expect(profile.technologies?.map((tech) => tech.name)).toEqual([
    "WordPress",
    "Google Analytics",
    "nginx",
  ]);
});

it("says when a registry publishes nothing or a domain is free", async () => {
  stubNetwork(() => new Response(null, { status: 404 }));
  expect((await getWebsiteProfile("example.de")).registration.status).toBe(
    "not_published",
  );
  expect(
    (await getWebsiteProfile("blog.example.com")).registration.status,
  ).toBe("not_registered");
});

it("doesn't remember a failed lookup", async () => {
  stubNetwork(() => new Response(null, { status: 503 }));
  const profile = await getWebsiteProfile("blog.example.com");
  expect(profile.registration.status).toBe("unavailable");
  expect(cache.setCached).not.toHaveBeenCalledWith(
    "website-profile",
    expect.anything(),
    expect.anything(),
  );
});
