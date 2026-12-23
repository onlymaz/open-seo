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
import { getActiveProviderOrganizationId } from "@/server/lib/dataforseo/workspaceContext";
import { AppError } from "@/server/lib/errors";
import type * as RouterModule from "./router";
import type * as ScopeModule from "@/server/platform/governance/ApiKeyScopeService";

const mocks = vi.hoisted(() => ({
  verifyApiKey: vi.fn(),
  getHostedUser: vi.fn(),
  getMembership: vi.fn(),
  getProjectForOrganization: vi.fn(),
  keywordResearch: vi.fn(),
  serpAnalysis: vi.fn(),
  backlinksOverview: vi.fn(),
  backlinksPage: vi.fn(),
  referringDomainsPage: vi.fn(),
  domainOverview: vi.fn(),
  domainKeywordsPage: vi.fn(),
  domainPagesPage: vi.fn(),
  localLookup: vi.fn(),
  aiGetTracker: vi.fn(),
  rankGetConfigs: vi.fn(),
  rankGetTracker: vi.fn(),
  llmResponse: vi.fn(),
  envFlag: "false",
}));

vi.mock("cloudflare:workers", () => ({
  env: {
    DATABASE_PROVIDER: "d1",
    AUTH_MODE: "password",
    STORAGE_SECRET_KEY: "seo-vendor-test-secret-32-chars!!",
    get ENABLE_VENDOR_V1_API() {
      return mocks.envFlag;
    },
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
vi.mock("@/server/features/keywords/services/KeywordResearchService", () => ({
  KeywordResearchService: {
    research: mocks.keywordResearch,
    getSerpAnalysis: mocks.serpAnalysis,
  },
}));
vi.mock("@/server/features/backlinks/services/BacklinksService", () => ({
  BacklinksService: {
    profileOverview: mocks.backlinksOverview,
    profileBacklinksPage: mocks.backlinksPage,
    profileReferringDomainsPage: mocks.referringDomainsPage,
  },
  getOverviewCacheKey: vi.fn(async () => "k"),
  getReferringDomainsCacheKey: vi.fn(async () => "k"),
  getRowsPageCacheKey: vi.fn(async () => "k"),
  getTopPagesCacheKey: vi.fn(async () => "k"),
}));
vi.mock("@/server/features/domain/services/DomainService", () => ({
  DomainService: {
    getOverview: mocks.domainOverview,
    getKeywordsPage: mocks.domainKeywordsPage,
    getPagesPage: mocks.domainPagesPage,
  },
}));
vi.mock("@/server/features/local-seo/services/LocalSeoService", () => ({
  LocalSeoService: { lookupBusiness: mocks.localLookup },
}));
vi.mock("@/server/features/ai-visibility/services/AiVisibilityService", () => ({
  AiVisibilityService: { getTracker: mocks.aiGetTracker },
}));
vi.mock("@/server/features/rank-tracking/services/RankTrackingService", () => ({
  RankTrackingService: {
    getConfigs: mocks.rankGetConfigs,
    getTracker: mocks.rankGetTracker,
  },
}));
vi.mock("@/server/lib/dataforseo", () => ({
  createDataforseoClient: () => ({
    aiSearch: { llmResponse: mocks.llmResponse },
  }),
  normalizeBacklinksTarget: (t: string) => ({ apiTarget: t, scope: "domain" }),
}));
vi.mock("@/server/lib/dataforseo/serp-locations", () => ({
  fetchSerpLocationsForCountry: vi.fn(async () => [
    { locationCode: 2840, displayLabel: "United States" },
  ]),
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
    CREATE TABLE serp_observations (id TEXT PRIMARY KEY, organization_id TEXT, query TEXT NOT NULL, search_engine TEXT NOT NULL DEFAULT 'google', market TEXT NOT NULL, language TEXT NOT NULL, location TEXT NOT NULL, device TEXT NOT NULL, result_depth INTEGER NOT NULL DEFAULT 10, source_id TEXT NOT NULL, data_kind TEXT NOT NULL DEFAULT 'observed', observed_at TEXT NOT NULL, results_json TEXT NOT NULL DEFAULT '[]', dataset_id TEXT);
  `);

  ({ handlePublicApiV1Request } = await import("./router"));
  ({ ApiKeyScopeService } =
    await import("@/server/platform/governance/ApiKeyScopeService"));
});

afterAll(() => client.close());

beforeEach(async () => {
  vi.clearAllMocks();
  mocks.envFlag = "false";
  await client.executeMultiple(`
    DELETE FROM serp_observations;
    DELETE FROM audit_logs;
    DELETE FROM rate_limit_buckets;
    DELETE FROM api_key_scopes;
    DELETE FROM apikey;
    DELETE FROM tenant_policies;
    DELETE FROM organization;
    INSERT INTO organization (id, name, slug, created_at) VALUES ('org-a', 'Org A', 'org-a', 1);
    INSERT INTO apikey (id, key, reference_id, created_at, updated_at) VALUES ('k-a', 'h1', 'u-a', 1, 1);
  `);
  await ApiKeyScopeService.setScopesForKey("k-a", [
    "keywords:read",
    "serp:read",
    "rank-tracking:read",
    "backlinks:read",
    "domain:read",
    "local-seo:read",
    "ai-visibility:read",
  ]);
  mocks.verifyApiKey.mockResolvedValue({
    valid: true,
    key: { id: "k-a", referenceId: "u-a", metadata: { organizationId: "org-a" } },
  });
  mocks.getHostedUser.mockResolvedValue({ id: "u-a", email: "u-a@example.com" });
  mocks.getMembership.mockResolvedValue({ role: "owner" });
  mocks.getProjectForOrganization.mockImplementation(
    async (projectId: string, orgId: string) =>
      projectId === "proj-a" && orgId === "org-a"
        ? { id: "proj-a", organizationId: "org-a" }
        : null,
  );
});

const authPost = (path: string, body: unknown) =>
  handlePublicApiV1Request(
    new Request(`https://api.example.com${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer oseo_a",
      },
      body: JSON.stringify(body),
    }),
  );

const authGet = (path: string) =>
  handlePublicApiV1Request(
    new Request(`https://api.example.com${path}`, {
      headers: { authorization: "Bearer oseo_a" },
    }),
  );

describe("Vendor /v1 SEO endpoints & gate behavior", () => {
  it("blocks vendor routes without leaking env flag name and returns 405 on wrong methods", async () => {
    const blocked = await authPost("/v1/keywords/overview", {
      project_id: "proj-a",
      keywords: ["seo"],
    });
    expect(blocked?.status).toBe(403);
    const blockedText = await blocked?.text();
    expect(blockedText).not.toContain("ENABLE_VENDOR_V1_API");

    const wrongFirstPartyMethod = await authGet("/v1/backlinks/verify");
    expect(wrongFirstPartyMethod?.status).toBe(405);
    expect(wrongFirstPartyMethod?.headers.get("allow")).toContain("POST");
  });

  it("binds workspace context, validates project_id, serves all vendor routes, and audits safely", async () => {
    mocks.envFlag = "true";
    let observedOrgId: string | undefined;
    mocks.keywordResearch.mockImplementationOnce(async () => {
      observedOrgId = getActiveProviderOrganizationId();
      return { rows: [{ keyword: "seo" }], source: "suggestions", usedFallback: false };
    });
    mocks.keywordResearch.mockResolvedValueOnce({ rows: [], source: "suggestions" });
    mocks.serpAnalysis.mockResolvedValueOnce({
      requestedKeyword: "seo",
      depth: 10,
      items: [{ rank: 1, url: "https://example.org", title: "SEO" }],
    });
    mocks.rankGetConfigs.mockResolvedValueOnce([]);
    mocks.rankGetTracker.mockResolvedValueOnce({ id: "cfg-1" });
    mocks.backlinksOverview.mockResolvedValueOnce({ overview: {} });
    mocks.backlinksPage.mockResolvedValueOnce({ rows: [] });
    mocks.referringDomainsPage.mockResolvedValueOnce({ rows: [] });
    mocks.domainOverview.mockResolvedValueOnce({ domain: "acme.com" });
    mocks.domainKeywordsPage.mockResolvedValueOnce({ rows: [] });
    mocks.domainPagesPage.mockResolvedValueOnce({ rows: [] });
    mocks.localLookup.mockResolvedValueOnce([]);
    mocks.aiGetTracker.mockResolvedValueOnce({ prompts: [] });
    mocks.llmResponse.mockResolvedValueOnce({
      model_name: "gpt-4o",
      items: [
        {
          sections: [
            {
              text: "Check Acme for SEO.",
              annotations: [{ url: "https://www.acme.com/guide" }],
            },
          ],
        },
      ],
    });

    expect((await authGet("/v1/keywords/overview"))?.status).toBe(405);
    expect((await authGet("/v1/rank-tracking/configs"))?.status).toBe(400);
    expect((await authGet("/v1/rank-tracking/configs/c1/results"))?.status).toBe(400);
    expect((await authGet("/v1/ai-visibility/trackers"))?.status).toBe(400);

    expect(
      (
        await authPost("/v1/keywords/overview", {
          project_id: "proj-a",
          keywords: ["seo"],
          result_limit: 150,
        })
      )?.status,
    ).toBe(200);
    expect(observedOrgId).toBe("org-a");
    expect(
      (
        await authPost("/v1/keywords/overview", {
          project_id: "proj-other",
          keywords: ["seo"],
        })
      )?.status,
    ).toBe(403);
    expect(
      (
        await authPost("/v1/keywords/suggestions", {
          project_id: "proj-a",
          keywords: ["seo"],
        })
      )?.status,
    ).toBe(200);
    expect(
      (await authPost("/v1/serp/live", { project_id: "proj-a", keyword: "seo" }))
        ?.status,
    ).toBe(200);
    expect((await authGet("/v1/serp/locations?country=us&q=united"))?.status).toBe(200);
    expect((await authGet("/v1/rank-tracking/configs?project_id=proj-a"))?.status).toBe(200);
    expect(
      (await authGet("/v1/rank-tracking/configs/c1/results?project_id=proj-a"))?.status,
    ).toBe(200);
    expect((await authPost("/v1/backlinks/summary", { target: "acme.com" }))?.status).toBe(200);
    expect((await authPost("/v1/backlinks/rows", { target: "acme.com" }))?.status).toBe(200);
    expect(
      (await authPost("/v1/backlinks/referring-domains", { target: "acme.com" }))?.status,
    ).toBe(200);
    expect(
      (await authPost("/v1/domain/overview", { project_id: "proj-a", domain: "acme.com" }))
        ?.status,
    ).toBe(200);
    expect(
      (
        await authPost("/v1/domain/ranked-keywords", {
          project_id: "proj-a",
          domain: "acme.com",
        })
      )?.status,
    ).toBe(200);
    expect(
      (await authPost("/v1/domain/top-pages", { project_id: "proj-a", domain: "acme.com" }))
        ?.status,
    ).toBe(200);
    expect(
      (
        await authPost("/v1/local-seo/search", {
          project_id: "proj-a",
          query: "plumber",
          location_name: "Austin,Texas,United States",
        })
      )?.status,
    ).toBe(200);
    expect((await authGet("/v1/ai-visibility/trackers?project_id=proj-a"))?.status).toBe(200);

    const aiRes = await authPost("/v1/ai-visibility/responses", {
      model_slug: "chat_gpt",
      model_name: "gpt-4o",
      prompt: "PRIVATE PROMPT SHOULD NOT BE AUDITED",
      web_search_country_code: "us",
      target_brands: ["Acme"],
      target_domain: "acme.com",
    });
    expect(aiRes?.status).toBe(200);
    const aiJson = await aiRes?.json<{
      data: { evaluation: { brandMentioned: boolean; domainCited: boolean } | null };
    }>();
    expect(aiJson?.data.evaluation?.brandMentioned).toBe(true);
    expect(aiJson?.data.evaluation?.domainCited).toBe(true);

    const aiAudit = await client.execute(
      "SELECT metadata_json FROM audit_logs WHERE action = 'vendor.ai_visibility.response'",
    );
    expect(aiAudit.rows).toHaveLength(1);
    expect(JSON.stringify(aiAudit.rows[0]?.metadata_json ?? "")).not.toContain(
      "PRIVATE PROMPT",
    );

    mocks.keywordResearch.mockRejectedValueOnce(
      new AppError("UNKNOWN_LOCATION", "Unknown location"),
    );
    expect(
      (
        await authPost("/v1/keywords/overview", {
          project_id: "proj-a",
          keywords: ["seo"],
        })
      )?.status,
    ).toBe(400);
  });
});
