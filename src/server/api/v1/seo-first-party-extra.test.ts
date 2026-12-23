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
import { toPublicAuditIssue, toPublicAuditPage } from "./auditDto";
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
    STORAGE_SECRET_KEY: "seo-extra-test-secret-32-chars!!",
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
vi.mock("@/server/lib/public-fetch", () => ({
  publicFetch: (url: string, init?: RequestInit) =>
    mocks.publicFetch(url, init),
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
    vi.fn(async () =>
      Response.json({
        Status: 0,
        Answer: [{ type: 1, data: "93.184.216.34" }],
      }),
    ),
  );
  await client.executeMultiple(`
    DELETE FROM audit_logs;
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
    "ai-visibility:read",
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

describe("First-party technical checks, AI evaluator, and audit DTOs", () => {
  it("runs first-party robots.txt and sitemap.xml checks with SSRF guards", async () => {
    mocks.publicFetch.mockResolvedValueOnce(
      new Response(
        "User-agent: *\nDisallow: /admin/\nSitemap: https://example.org/custom-sitemap.xml\n",
        { status: 200, headers: { "content-type": "text/plain" } },
      ),
    );
    mocks.publicFetch.mockResolvedValueOnce(
      new Response(
        '<?xml version="1.0"?><urlset><url><loc>https://example.org/</loc></url><url><loc>https://example.org/about</loc></url></urlset>',
        { status: 200, headers: { "content-type": "application/xml" } },
      ),
    );
    const res = await authPost("/v1/on-page/technical-checks", {
      url: "https://example.org/admin/panel",
    });
    expect(res?.status).toBe(200);
    const json = await res?.json<{
      data: {
        robots_txt: {
          present: boolean;
          target_allowed: boolean;
          sitemap_urls: string[];
        };
        sitemap: {
          discovered_from: string;
          present: boolean;
          sitemap_type: string;
          loc_count: number;
        };
      };
      meta: { source: { license_class: string; source_id: string } };
    }>();
    expect(json?.data.robots_txt.present).toBe(true);
    expect(json?.data.robots_txt.target_allowed).toBe(false);
    expect(json?.data.robots_txt.sitemap_urls).toEqual([
      "https://example.org/custom-sitemap.xml",
    ]);
    expect(json?.data.sitemap.discovered_from).toBe("robots_txt");
    expect(json?.data.sitemap.present).toBe(true);
    expect(json?.data.sitemap.sitemap_type).toBe("urlset");
    expect(json?.data.sitemap.loc_count).toBe(2);
    expect(json?.meta.source.license_class).toBe("first_party");
    expect(json?.meta.source.source_id).toBe("first-party/technical-checks");

    expect(
      (
        await authPost("/v1/on-page/technical-checks", {
          url: "http://127.0.0.1/secret",
        })
      )?.status,
    ).toBe(400);

    mocks.publicFetch.mockResolvedValueOnce(
      new Response(
        "User-agent: *\nSitemap: http://169.254.169.254/latest/meta-data/\n",
        { status: 200, headers: { "content-type": "text/plain" } },
      ),
    );
    const blocked = await authPost("/v1/on-page/technical-checks", {
      url: "https://example.org/",
    });
    expect(blocked?.status).toBe(200);
    const blockedJson = await blocked?.json<{
      data: { sitemap: { present: boolean; error: string | null } };
    }>();
    expect(blockedJson?.data.sitemap.present).toBe(false);
    expect(blockedJson?.data.sitemap.error).toBeTruthy();

    mocks.publicFetch.mockResolvedValueOnce(
      new Response("Not Found", { status: 404 }),
    );
    mocks.publicFetch.mockResolvedValueOnce(
      new Response(
        '<?xml version="1.0"?><sitemapindex><sitemap><loc>https://example.org/s1.xml</loc></sitemap></sitemapindex>',
        { status: 200, headers: { "content-type": "application/xml" } },
      ),
    );
    const fallback = await authPost("/v1/on-page/technical-checks", {
      url: "https://example.org/",
    });
    expect(fallback?.status).toBe(200);
    const fallbackJson = await fallback?.json<{
      data: {
        robots_txt: {
          present: boolean;
          target_allowed: boolean;
          status_code: number;
        };
        sitemap: {
          discovered_from: string;
          sitemap_type: string;
          loc_count: number;
        };
      };
    }>();
    expect(fallbackJson?.data.robots_txt.present).toBe(false);
    expect(fallbackJson?.data.robots_txt.target_allowed).toBe(true);
    expect(fallbackJson?.data.robots_txt.status_code).toBe(404);
    expect(fallbackJson?.data.sitemap.discovered_from).toBe("default_path");
    expect(fallbackJson?.data.sitemap.sitemap_type).toBe("sitemapindex");
    expect(fallbackJson?.data.sitemap.loc_count).toBe(1);
  });

  it("evaluates AI visibility responses deterministically without paid vendor APIs", async () => {
    const res = await authPost("/v1/ai-visibility/evaluate", {
      model_id: "ollama/llama3",
      answer_text: "Acme is a strong free SEO tool compared to Beta.",
      cited_urls: ["https://www.acme.com/guide", "https://example.com/post"],
      target_brands: ["Acme", "Gamma"],
      target_domain: "acme.com",
    });
    expect(res?.status).toBe(200);
    const json = await res?.json<{
      data: {
        scoring_version: string;
        brand_mentioned: boolean;
        domain_cited: boolean;
        matched_brands: string[];
        brand_share_score: number | null;
      };
      meta: { source: { license_class: string; source_id: string } };
    }>();
    expect(json?.data.scoring_version).toBe("ai-visibility-eval/1.0");
    expect(json?.data.brand_mentioned).toBe(true);
    expect(json?.data.domain_cited).toBe(true);
    expect(json?.data.matched_brands).toEqual(["Acme"]);
    expect(json?.data.brand_share_score).toBe(0.5);
    expect(json?.meta.source.license_class).toBe("first_party");
    expect(json?.meta.source.source_id).toBe(
      "first-party/ai-visibility-evaluator",
    );

    const noBrands = await authPost("/v1/ai-visibility/evaluate", {
      model_id: "local-llm",
      answer_text: "No brands mentioned here.",
      target_domain: "acme.com",
    });
    expect(noBrands?.status).toBe(200);
    const noBrandsJson = await noBrands?.json<{
      data: { brand_share_score: number | null; brand_mentioned: boolean };
    }>();
    expect(noBrandsJson?.data.brand_mentioned).toBe(false);
    expect(noBrandsJson?.data.brand_share_score).toBeNull();

    expect(
      (
        await authPost(
          "/v1/ai-visibility/evaluate",
          { model_id: "m", answer_text: "hi" },
          "oseo_b",
        )
      )?.status,
    ).toBe(403);
  });

  it("maps site audit pages and issues to snake_case DTOs safely", () => {
    expect(
      toPublicAuditPage({
        id: "p-1",
        url: "https://example.org/",
        statusCode: 200,
        redirectUrl: null,
        title: "Home",
        metaDescription: "Desc",
        h1Count: 1,
        wordCount: 420,
        imagesTotal: 2,
        imagesMissingAlt: 0,
        fetchClass: "ok",
        responseTimeMs: 120,
        isIndexable: true,
        crawlDepth: 0,
        inSitemap: true,
        internalLinkCount: 5,
        missingTitle: false,
      }),
    ).toMatchObject({
      status_code: 200,
      missing_title: false,
      in_sitemap: true,
    });
    expect(
      toPublicAuditIssue({
        id: "i-1",
        pageUrl: "https://example.org/",
        issueType: "missing-meta-description",
        severity: "warning",
        detailsJson: '{"length":0}',
      }),
    ).toEqual({
      id: "i-1",
      page_url: "https://example.org/",
      issue_type: "missing-meta-description",
      severity: "warning",
      details: { length: 0 },
    });
    expect(
      toPublicAuditIssue({
        id: "i-2",
        pageUrl: "https://example.org/x",
        issueType: "broken-link",
        severity: "critical",
        detailsJson: "{bad-json",
      }).details,
    ).toBeNull();
  });
});
