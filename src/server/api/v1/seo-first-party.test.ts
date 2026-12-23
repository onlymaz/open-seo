import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type * as RouterModule from "./router";
import type * as ScopeModule from "@/server/platform/governance/ApiKeyScopeService";

const mocks = vi.hoisted(() => ({
  verifyApiKey: vi.fn(),
  getHostedUser: vi.fn(),
  getMembership: vi.fn(),
  publicFetch: vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(),
}));

vi.mock("cloudflare:workers", () => ({
  env: {
    DATABASE_PROVIDER: "d1",
    AUTH_MODE: "password",
    STORAGE_SECRET_KEY: "seo-first-party-test-secret-32-ch",
    ENABLE_VENDOR_V1_API: "false",
    KV: { get: vi.fn(async () => null), put: vi.fn(async () => undefined) },
    R2: { get: vi.fn(async () => null), put: vi.fn(async () => undefined) },
  },
}));
vi.mock("@/lib/auth", () => ({
  getAuth: () => ({ api: { verifyApiKey: mocks.verifyApiKey } }),
}));
vi.mock("@/server/auth/repositories/AuthRepository", () => ({
  AuthRepository: {
    getHostedUser: mocks.getHostedUser,
    getMembership: mocks.getMembership,
  },
}));
vi.mock("@/server/lib/dataforseo", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    createDataforseoClient: () => ({ aiSearch: { llmResponse: vi.fn() } }),
    normalizeBacklinksTarget: (t: string) => ({
      apiTarget:
        t
          .replace(/^https?:\/\//, "")
          .replace(/^www\./, "")
          .split("/")[0] ?? t,
      scope: "domain",
    }),
  };
});
vi.mock("@/server/lib/public-fetch", () => ({
  publicFetch: (url: string, init?: RequestInit) =>
    mocks.publicFetch(url, init),
}));
vi.mock("@/server/lib/r2-cache", () => ({
  getCached: vi.fn(async () => null),
  getStaleCached: vi.fn(async () => null),
  setCached: vi.fn(async () => undefined),
}));
vi.mock("@/server/lib/ahrefsDr", () => ({
  resolveAhrefsDomainRating: vi.fn(async () => null),
}));

let client: Client;
let handlePublicApiV1Request: typeof RouterModule.handlePublicApiV1Request;
let ApiKeyScopeService: typeof ScopeModule.ApiKeyScopeService;

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  const testDb = drizzle(client);
  vi.doMock("@/db", () => ({ db: testDb }));
  vi.doMock("@/db/d1/client", () => ({ d1Db: testDb }));
  vi.doMock("@/db/pg/client", () => ({ pgDb: null }));

  await client.executeMultiple(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE organization (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE apikey (id TEXT PRIMARY KEY, key TEXT NOT NULL, reference_id TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE api_key_scopes (api_key_id TEXT NOT NULL REFERENCES apikey(id) ON DELETE CASCADE, scope TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (api_key_id, scope));
    CREATE TABLE tenant_policies (organization_id TEXT PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE, client_name TEXT, client_email TEXT, plan_id TEXT, plan_name TEXT NOT NULL DEFAULT 'Agency Plan', price_per_user_eur INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', monthly_quota INTEGER, allow_shared_agency_key INTEGER NOT NULL DEFAULT 1, payment_link_url TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', pending_upgrade_plan_id TEXT, pending_upgrade_plan_name TEXT, pending_upgrade_requested_at TEXT, encrypted_dataforseo_key TEXT, dataforseo_key_id TEXT, dataforseo_key_hint TEXT, updated_at TEXT NOT NULL);
    CREATE TABLE rate_limit_buckets (bucket_key TEXT NOT NULL, window_start_ms INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 0, expires_at_ms INTEGER NOT NULL, PRIMARY KEY (bucket_key, window_start_ms));
    CREATE TABLE audit_logs (id TEXT PRIMARY KEY, organization_id TEXT, actor_user_id TEXT, actor_api_key_id TEXT, action TEXT NOT NULL, resource_type TEXT NOT NULL, resource_id TEXT, metadata_json TEXT NOT NULL DEFAULT '{}', request_id TEXT, ip_hash TEXT, created_at TEXT NOT NULL);
    CREATE TABLE backlink_domains (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE, domain TEXT NOT NULL, source_id TEXT NOT NULL, domain_rating INTEGER, confidence TEXT NOT NULL DEFAULT 'low', first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE UNIQUE INDEX backlink_domains_org_domain_uidx ON backlink_domains(organization_id, domain);
    CREATE TABLE backlink_edges (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE, target_domain TEXT NOT NULL, source_domain TEXT NOT NULL, source_url TEXT NOT NULL, target_url TEXT NOT NULL, anchor TEXT, rel_attributes_json TEXT NOT NULL DEFAULT '[]', is_dofollow INTEGER, is_lost INTEGER NOT NULL DEFAULT 0, is_broken INTEGER NOT NULL DEFAULT 0, spam_score INTEGER, source_id TEXT NOT NULL, confidence TEXT NOT NULL DEFAULT 'low', first_seen_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE UNIQUE INDEX backlink_edges_org_edge_uidx ON backlink_edges(organization_id, target_domain, source_url, target_url);
    CREATE TABLE backlink_observations (id TEXT PRIMARY KEY, edge_id TEXT NOT NULL REFERENCES backlink_edges(id) ON DELETE CASCADE, organization_id TEXT NOT NULL, http_status INTEGER, verified_live INTEGER NOT NULL, source_id TEXT NOT NULL, observed_at TEXT NOT NULL, raw_r2_key TEXT);
  `);

  ({ handlePublicApiV1Request } = await import("./router"));
  ({ ApiKeyScopeService } =
    await import("@/server/platform/governance/ApiKeyScopeService"));
});

afterAll(() => client.close());

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const target = String(input instanceof Request ? input.url : input);
      if (target.includes("dns-query")) {
        return Response.json({
          Status: 0,
          Answer: [{ type: 1, data: "93.184.216.34" }],
        });
      }
      if (target.includes("googleads.googleapis.com")) {
        return Response.json({
          results: [
            {
              text: "zero term",
              keywordMetrics: {
                avgMonthlySearches: "0",
                competition: "LOW",
                competitionIndex: "0",
                monthlySearchVolumes: [
                  { year: "2026", month: "JANUARY", monthlySearches: "   " },
                ],
              },
            },
            {
              text: "unknown term",
              keywordMetrics: { competition: "UNSPECIFIED" },
            },
          ],
        });
      }
      return Response.json({});
    }),
  );
  await client.executeMultiple(`
    DELETE FROM audit_logs;
    DELETE FROM backlink_observations;
    DELETE FROM backlink_edges;
    DELETE FROM backlink_domains;
    DELETE FROM rate_limit_buckets;
    DELETE FROM api_key_scopes;
    DELETE FROM apikey;
    DELETE FROM tenant_policies;
    DELETE FROM organization;
    INSERT INTO organization (id, name, slug, created_at) VALUES ('org-a', 'Org A', 'org-a', 1);
    INSERT INTO organization (id, name, slug, created_at) VALUES ('org-b', 'Org B', 'org-b', 1);
    INSERT INTO apikey (id, key, reference_id, created_at, updated_at) VALUES ('k-a', 'h1', 'u-a', 1, 1);
    INSERT INTO apikey (id, key, reference_id, created_at, updated_at) VALUES ('k-b', 'h2', 'u-b', 1, 1);
  `);
  await ApiKeyScopeService.setScopesForKey("k-a", [
    "on-page:read",
    "backlinks:read",
    "backlinks:write",
    "keywords:read",
  ]);
  await ApiKeyScopeService.setScopesForKey("k-b", ["backlinks:read"]);
  mocks.verifyApiKey.mockImplementation(
    async ({ body }: { body: { key: string } }) =>
      body.key === "oseo_a"
        ? {
            valid: true,
            key: {
              id: "k-a",
              referenceId: "u-a",
              metadata: { organizationId: "org-a" },
            },
          }
        : {
            valid: true,
            key: {
              id: "k-b",
              referenceId: "u-b",
              metadata: { organizationId: "org-b" },
            },
          },
  );
  mocks.getHostedUser.mockImplementation(async (uid: string) => ({
    id: uid,
    email: `${uid}@example.com`,
  }));
  mocks.getMembership.mockResolvedValue({ role: "owner" });
});

const authPost = (path: string, body: unknown, key = "oseo_a") =>
  handlePublicApiV1Request(
    new Request(`https://api.example.com${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(body),
    }),
  );

describe("First-party /v1 SEO endpoints", () => {
  it("analyzes HTML, blocks literal/redirect SSRF, rejects non-HTML, and maps timeouts to 503", async () => {
    mocks.publicFetch.mockResolvedValueOnce(
      new Response(
        "<html><head><title>Short</title></head><body><a href='https://acme.com/guide'>Guide</a></body></html>",
        { status: 200, headers: { "content-type": "text/html" } },
      ),
    );
    const onPage = await authPost("/v1/on-page/analyze", {
      url: "https://example.org/landing",
    });
    expect(onPage?.status).toBe(200);
    const onPageJson = await onPage?.json<{
      data: { title: string; issues: Array<{ code: string }> };
      meta: { source: { license_class: string } };
    }>();
    expect(onPageJson?.data.title).toBe("Short");
    expect(onPageJson?.data.issues.map((i) => i.code)).toContain("missing-h1");
    expect(onPageJson?.meta.source.license_class).toBe("first_party");

    expect(
      (
        await authPost("/v1/on-page/analyze", {
          url: "http://169.254.169.254/latest/meta-data/",
        })
      )?.status,
    ).toBe(400);

    mocks.publicFetch.mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: "http://127.0.0.1/internal" },
      }),
    );
    expect(
      (
        await authPost("/v1/on-page/analyze", {
          url: "https://example.org/redir",
        })
      )?.status,
    ).toBe(400);

    mocks.publicFetch.mockResolvedValueOnce(
      new Response("%PDF-1.7", {
        status: 200,
        headers: { "content-type": "application/pdf" },
      }),
    );
    expect(
      (
        await authPost("/v1/on-page/analyze", {
          url: "https://example.org/file.pdf",
        })
      )?.status,
    ).toBe(400);

    mocks.publicFetch.mockRejectedValueOnce(new Error("timeout"));
    expect(
      (
        await authPost("/v1/on-page/analyze", {
          url: "https://example.org/slow",
        })
      )?.status,
    ).toBe(503);
  });

  it("verifies backlinks, normalizes apex target lookup, isolates tenants, and writes audit logs", async () => {
    mocks.publicFetch.mockResolvedValueOnce(
      new Response(
        '<html><body><a href="https://acme.com/p">Read Acme</a></body></html>',
        { status: 200 },
      ),
    );
    const verified = await authPost("/v1/backlinks/verify", {
      target: "acme.com",
      source_url: "https://blog.example.org/post",
    });
    expect(verified?.status).toBe(200);

    const graphA = await handlePublicApiV1Request(
      new Request(
        "https://api.example.com/v1/backlinks/graph?target_domain=www.acme.com",
        { headers: { authorization: "Bearer oseo_a" } },
      ),
    );
    const graphAJson = await graphA?.json<{
      data: {
        target_domain: string;
        edges: Array<{ is_dofollow: boolean | null; spam_score: null }>;
      };
    }>();
    expect(graphAJson?.data.target_domain).toBe("acme.com");
    expect(graphAJson?.data.edges).toHaveLength(1);
    expect(graphAJson?.data.edges[0]?.is_dofollow).toBe(true);
    expect(graphAJson?.data.edges[0]?.spam_score).toBeNull();

    const graphB = await handlePublicApiV1Request(
      new Request(
        "https://api.example.com/v1/backlinks/graph?target_domain=acme.com",
        { headers: { authorization: "Bearer oseo_b" } },
      ),
    );
    const graphBJson = await graphB?.json<{ data: { edges: unknown[] } }>();
    expect(graphBJson?.data.edges).toHaveLength(0);

    const audits = await client.execute(
      "SELECT action FROM audit_logs WHERE action = 'backlinks.verify'",
    );
    expect(audits.rows).toHaveLength(1);
  });

  it("queries Google Ads direct safely without leaking tokens or coercing blanks to 0", async () => {
    expect(
      (
        await authPost("/v1/keywords/google-ads/direct", {
          customer_id: "123-456-7890",
          access_token: "ya29.fake-access-token",
          keywords: ["seo tool"],
        })
      )?.status,
    ).toBe(400);

    expect(
      (
        await authPost("/v1/keywords/google-ads/direct", {
          customer_id: "123-456-7890",
          access_token: "ya29.bad\r\ntoken",
          developer_token: "dev-tok-12345",
          keywords: ["seo tool"],
        })
      )?.status,
    ).toBe(400);

    const res = await authPost("/v1/keywords/google-ads/direct", {
      customer_id: "123-456-7890",
      access_token: "ya29.secret-access-token",
      developer_token: "dev-tok-secret-99",
      keywords: ["zero term", "unknown term"],
    });
    expect(res?.status).toBe(200);
    const body = await res?.json<{
      data: {
        results: Array<{
          searchVolume: number | null;
          monthlySearches: Array<{ volume: number | null }>;
        }>;
      };
    }>();
    expect(body?.data.results[0]?.searchVolume).toBe(0);
    expect(body?.data.results[0]?.monthlySearches[0]?.volume).toBeNull();
    expect(body?.data.results[1]?.searchVolume).toBeNull();

    const audits = await client.execute(
      "SELECT metadata_json FROM audit_logs WHERE action = 'keywords.google_ads_direct'",
    );
    expect(audits.rows).toHaveLength(1);
    const metaJson = JSON.stringify(audits.rows[0]?.metadata_json ?? "");
    expect(metaJson).not.toContain("secret-access-token");
    expect(metaJson).not.toContain("dev-tok-secret-99");

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("bad request", { status: 400 })),
    );
    expect(
      (
        await authPost("/v1/keywords/google-ads/direct", {
          customer_id: "123-456-7890",
          access_token: "ya29.fake-access-token",
          developer_token: "dev-tok-12345",
          keywords: ["seo tool"],
        })
      )?.status,
    ).toBe(400);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{not-json", { status: 200 })),
    );
    expect(
      (
        await authPost("/v1/keywords/google-ads/direct", {
          customer_id: "123-456-7890",
          access_token: "ya29.fake-access-token",
          developer_token: "dev-tok-12345",
          keywords: ["seo tool"],
        })
      )?.status,
    ).toBe(503);
  });
});
