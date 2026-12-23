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
import {
  GscApiError,
  GscNotConnectedError,
  GscTokenError,
} from "@/server/lib/gscErrors";
import type * as RouterModule from "./router";
import type * as ScopeModule from "@/server/platform/governance/ApiKeyScopeService";

const mocks = vi.hoisted(() => ({
  verifyApiKey: vi.fn(),
  getHostedUser: vi.fn(),
  getMembership: vi.fn(),
  getProjectForOrganization: vi.fn(),
  gscGetPerformance: vi.fn(),
  gscInspectUrls: vi.fn(),
  importBing: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({
  env: {
    DATABASE_PROVIDER: "d1",
    AUTH_MODE: "password",
    STORAGE_SECRET_KEY: "customer-oauth-test-secret-32ch!",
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
vi.mock("@/server/features/projects/repositories/ProjectRepository", () => ({
  ProjectRepository: {
    getProjectForOrganization: mocks.getProjectForOrganization,
  },
}));
vi.mock("@/server/features/gsc/services/GscService", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    GscService: {
      getPerformance: mocks.gscGetPerformance,
      inspectUrls: mocks.gscInspectUrls,
    },
  };
});
vi.mock("@/server/features/backlinks/services/bingWebmasterBacklinks", () => ({
  importBingWebmasterBacklinks: mocks.importBing,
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
    "keywords:read",
    "on-page:read",
    "backlinks:write",
  ]);
  await ApiKeyScopeService.setScopesForKey("k-b", ["keywords:read"]);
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
  mocks.getProjectForOrganization.mockImplementation(
    async (projectId: string, orgId: string) =>
      projectId === "proj-a" && orgId === "org-a" ? { id: "proj-a" } : null,
  );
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

describe("Free customer-authorized GSC & Bing /v1 endpoints", () => {
  it("returns GSC performance rows, enforces project isolation, and maps GSC errors", async () => {
    mocks.gscGetPerformance.mockResolvedValueOnce({
      siteUrl: "sc-domain:example.org",
      connectedBy: "u-a@example.com",
      request: {
        startDate: "2026-11-22",
        endDate: "2026-12-19",
        dimensions: ["query"],
        rowLimit: 250,
        startRow: 0,
        type: "web",
      },
      rows: [
        {
          keys: ["free seo tool"],
          clicks: 42,
          impressions: 500,
          ctr: 0.084,
          position: 3.2,
        },
      ],
    });
    const ok = await authPost("/v1/keywords/gsc/performance", {
      project_id: "proj-a",
      dimensions: ["query"],
      date_range: "last_28_days",
    });
    expect(ok?.status).toBe(200);
    const json = await ok?.json<{
      data: {
        site_url: string;
        row_count: number;
        rows: Array<{ clicks: number }>;
      };
      meta: { source: { license_class: string; source_id: string } };
    }>();
    expect(json?.data.site_url).toBe("sc-domain:example.org");
    expect(json?.data.row_count).toBe(1);
    expect(json?.data.rows[0]?.clicks).toBe(42);
    expect(json?.meta.source.license_class).toBe("customer_authorized");
    expect(json?.meta.source.source_id).toBe("official/google-search-console");

    // Org B cannot query Org A's project.
    expect(
      (
        await authPost(
          "/v1/keywords/gsc/performance",
          { project_id: "proj-a" },
          "oseo_b",
        )
      )?.status,
    ).toBe(403);

    mocks.gscGetPerformance.mockRejectedValueOnce(
      new GscNotConnectedError("proj-a"),
    );
    expect(
      (await authPost("/v1/keywords/gsc/performance", { project_id: "proj-a" }))
        ?.status,
    ).toBe(404);

    mocks.gscGetPerformance.mockRejectedValueOnce(new GscTokenError("expired"));
    expect(
      (await authPost("/v1/keywords/gsc/performance", { project_id: "proj-a" }))
        ?.status,
    ).toBe(401);

    mocks.gscGetPerformance.mockRejectedValueOnce(new GscApiError(503, "down"));
    expect(
      (await authPost("/v1/keywords/gsc/performance", { project_id: "proj-a" }))
        ?.status,
    ).toBe(503);
  });

  it("inspects URLs via connected GSC and enforces max 10 URLs", async () => {
    mocks.gscInspectUrls.mockResolvedValueOnce({
      siteUrl: "https://example.org/",
      connectedBy: "u-a@example.com",
      results: [
        { url: "https://example.org/blog", result: { verdict: "PASS" } },
      ],
    });
    const res = await authPost("/v1/on-page/gsc-inspect", {
      project_id: "proj-a",
      urls: ["https://example.org/blog"],
    });
    expect(res?.status).toBe(200);
    expect(
      (
        await authPost("/v1/on-page/gsc-inspect", {
          project_id: "proj-a",
          urls: Array.from(
            { length: 11 },
            (_, i) => `https://example.org/${i}`,
          ),
        })
      )?.status,
    ).toBe(400);
  });

  it("imports Bing Webmaster backlinks safely without storing or logging the API key", async () => {
    mocks.importBing.mockResolvedValueOnce({
      status: "ok",
      importedCount: 7,
      totalStored: 12,
    });
    const res = await authPost("/v1/backlinks/import/bing", {
      target: "https://www.acme.com/",
      api_key: "bing-secret-key-99999",
    });
    expect(res?.status).toBe(200);
    const json = await res?.json<{
      data: { target: string; imported_count: number; total_stored: number };
      meta: { source: { source_id: string } };
    }>();
    expect(json?.data).toEqual({
      target: "acme.com",
      imported_count: 7,
      total_stored: 12,
    });
    expect(json?.meta.source.source_id).toBe("official/bing-webmaster");

    const audits = await client.execute(
      "SELECT metadata_json FROM audit_logs WHERE action = 'backlinks.import_bing'",
    );
    expect(audits.rows).toHaveLength(1);
    expect(JSON.stringify(audits.rows[0]?.metadata_json ?? "")).not.toContain(
      "bing-secret-key-99999",
    );

    mocks.importBing.mockResolvedValueOnce({ status: "no_key" });
    expect(
      (await authPost("/v1/backlinks/import/bing", { target: "acme.com" }))
        ?.status,
    ).toBe(400);

    mocks.importBing.mockResolvedValueOnce({ status: "rejected" });
    expect(
      (
        await authPost("/v1/backlinks/import/bing", {
          target: "acme.com",
          api_key: "bad-key-12345",
        })
      )?.status,
    ).toBe(401);

    expect(
      (
        await authPost(
          "/v1/backlinks/import/bing",
          { target: "acme.com", api_key: "bad-key-12345" },
          "oseo_b",
        )
      )?.status,
    ).toBe(403);
  });

  it("exposes all three free endpoints in OpenAPI 3.1.0", async () => {
    const res = await handlePublicApiV1Request(
      new Request("https://api.example.com/v1/openapi.json"),
    );
    const doc = await res?.json<{ paths: Record<string, unknown> }>();
    expect(doc?.paths["/keywords/gsc/performance"]).toBeDefined();
    expect(doc?.paths["/on-page/gsc-inspect"]).toBeDefined();
    expect(doc?.paths["/backlinks/import/bing"]).toBeDefined();
  });
});
