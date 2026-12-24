import { createClient, type Client } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type * as RouterModule from "./router";
import type * as ScopeModule from "@/server/platform/governance/ApiKeyScopeService";
import type * as TaskModule from "@/server/platform/tasks/TaskService";

const mocks = vi.hoisted(() => ({
  verifyApiKey: vi.fn(),
  createApiKey: vi.fn(),
  getHostedUser: vi.fn(),
  getMembership: vi.fn(),
  getProjectForOrganization: vi.fn(),
  startAudit: vi.fn(),
  resolveAuditLimitTier: vi.fn(),
  getAuditStatus: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({
  env: {
    DATABASE_PROVIDER: "d1",
    AUTH_MODE: "password",
    STORAGE_SECRET_KEY: "phase-two-test-secret-minimum-32-chars!!",
  },
}));
vi.mock("@/lib/auth", () => ({
  getAuth: () => ({
    api: {
      verifyApiKey: mocks.verifyApiKey,
      createApiKey: mocks.createApiKey,
    },
  }),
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
vi.mock("@/server/features/audit/services/AuditService", () => ({
  AuditService: {
    startAudit: mocks.startAudit,
    resolveAuditLimitTier: mocks.resolveAuditLimitTier,
    getStatus: mocks.getAuditStatus,
    remove: vi.fn(),
  },
}));
vi.mock("@/server/features/audit/services/AuditResultsService", () => ({
  AuditResultsService: {
    getSummary: vi.fn(async () => ({ issueCount: 0 })),
    getPages: vi.fn(async () => ({ rows: [], totalCount: 0 })),
    getIssues: vi.fn(async () => []),
  },
}));

let client: Client;
let handlePublicApiV1Request: typeof RouterModule.handlePublicApiV1Request;
let ApiKeyScopeService: typeof ScopeModule.ApiKeyScopeService;
let TaskService: typeof TaskModule.TaskService;

beforeAll(async () => {
  client = createClient({ url: "file::memory:" });
  const testDb = drizzle(client);
  vi.doMock("@/db", () => ({ db: testDb }));
  vi.doMock("@/db/d1/client", () => ({ d1Db: testDb }));
  vi.doMock("@/db/pg/client", () => ({ pgDb: null }));

  await client.executeMultiple(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE organization (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT UNIQUE NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE apikey (id TEXT PRIMARY KEY, name TEXT, start TEXT, key TEXT NOT NULL, reference_id TEXT NOT NULL, enabled INTEGER DEFAULT 1, expires_at INTEGER, last_request INTEGER, metadata TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE audit_logs (id TEXT PRIMARY KEY, organization_id TEXT, actor_user_id TEXT, actor_api_key_id TEXT, action TEXT NOT NULL, resource_type TEXT NOT NULL, resource_id TEXT, metadata_json TEXT NOT NULL DEFAULT '{}', request_id TEXT, ip_hash TEXT, created_at TEXT NOT NULL);
    CREATE TABLE api_key_scopes (api_key_id TEXT NOT NULL REFERENCES apikey(id) ON DELETE CASCADE, scope TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (api_key_id, scope));
    CREATE TABLE tenant_policies (organization_id TEXT PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE, client_name TEXT, client_email TEXT, plan_id TEXT, plan_name TEXT NOT NULL DEFAULT 'Agency Plan', price_per_user_eur INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', monthly_quota INTEGER, allow_shared_agency_key INTEGER NOT NULL DEFAULT 1, payment_link_url TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', pending_upgrade_plan_id TEXT, pending_upgrade_plan_name TEXT, pending_upgrade_requested_at TEXT, encrypted_dataforseo_key TEXT, dataforseo_key_id TEXT, dataforseo_key_hint TEXT, updated_at TEXT NOT NULL);
    CREATE TABLE tenant_monthly_usage (organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE, month TEXT NOT NULL, used_calls INTEGER NOT NULL DEFAULT 0, last_call_at TEXT, updated_at TEXT NOT NULL, PRIMARY KEY (organization_id, month));
    CREATE TABLE rate_limit_buckets (bucket_key TEXT NOT NULL, window_start_ms INTEGER NOT NULL, count INTEGER NOT NULL DEFAULT 0, expires_at_ms INTEGER NOT NULL, PRIMARY KEY (bucket_key, window_start_ms));
    CREATE TABLE tasks (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE, project_id TEXT, product TEXT NOT NULL, input_schema_version TEXT NOT NULL DEFAULT '1.0', status TEXT NOT NULL DEFAULT 'queued', idempotency_key TEXT, input_json TEXT NOT NULL DEFAULT '{}', retry_count INTEGER NOT NULL DEFAULT 0, max_retries INTEGER NOT NULL DEFAULT 3, cost_estimate_credits INTEGER NOT NULL DEFAULT 0, actual_cost_credits INTEGER NOT NULL DEFAULT 0, provider_id TEXT, provider_cost_usd_micros INTEGER NOT NULL DEFAULT 0, result_reference TEXT, dataset_id TEXT, error_code TEXT, error_message TEXT, created_at TEXT NOT NULL, started_at TEXT, completed_at TEXT, updated_at TEXT NOT NULL);
    CREATE UNIQUE INDEX tasks_org_idempotency_uidx ON tasks(organization_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
    CREATE TABLE task_events (id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, from_status TEXT, to_status TEXT NOT NULL, reason TEXT, actor TEXT NOT NULL DEFAULT 'system', metadata_json TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
    CREATE TABLE task_attempts (id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, attempt_no INTEGER NOT NULL, provider_id TEXT NOT NULL, http_status INTEGER, error_code TEXT, latency_ms INTEGER, provider_cost_usd_micros INTEGER NOT NULL DEFAULT 0, started_at TEXT NOT NULL, ended_at TEXT);
    CREATE UNIQUE INDEX task_attempts_task_no_uidx ON task_attempts(task_id, attempt_no);
    CREATE TABLE datasets (id TEXT PRIMARY KEY, organization_id TEXT, source_id TEXT NOT NULL, collection_method TEXT NOT NULL, observed_at TEXT NOT NULL, retrieved_at TEXT NOT NULL, geography TEXT, language TEXT, freshness_ttl_seconds INTEGER NOT NULL DEFAULT 86400, confidence TEXT NOT NULL DEFAULT 'high', license_class TEXT NOT NULL, retention_policy TEXT NOT NULL DEFAULT 'standard_90d', transformation_version TEXT NOT NULL, raw_r2_key TEXT, created_at TEXT NOT NULL);
    CREATE TABLE webhook_endpoints (id TEXT PRIMARY KEY, organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE, url TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', events_json TEXT NOT NULL DEFAULT '[]', secret_ciphertext TEXT NOT NULL, previous_secret_ciphertext TEXT, previous_secret_expires_at TEXT, enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE webhook_deliveries (id TEXT PRIMARY KEY, endpoint_id TEXT NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE, organization_id TEXT NOT NULL, event_type TEXT NOT NULL, payload_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', attempt_count INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 5, next_attempt_at TEXT NOT NULL, last_http_status INTEGER, last_error TEXT, delivered_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
  `);

  ({ handlePublicApiV1Request } = await import("./router"));
  ({ ApiKeyScopeService } =
    await import("@/server/platform/governance/ApiKeyScopeService"));
  ({ TaskService } = await import("@/server/platform/tasks/TaskService"));
});

afterAll(() => {
  client.close();
});

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", async () =>
    Response.json({ Status: 0, Answer: [{ type: 1, data: "93.184.216.34" }] }),
  );
  await client.executeMultiple(`
    DELETE FROM webhook_deliveries;
    DELETE FROM webhook_endpoints;
    DELETE FROM task_attempts;
    DELETE FROM task_events;
    DELETE FROM tasks;
    DELETE FROM datasets;
    DELETE FROM rate_limit_buckets;
    DELETE FROM api_key_scopes;
    DELETE FROM audit_logs;
    DELETE FROM apikey;
    DELETE FROM organization;
    INSERT INTO organization (id, name, slug, created_at) VALUES ('org-a', 'Org A', 'org-a', 1);
    INSERT INTO organization (id, name, slug, created_at) VALUES ('org-b', 'Org B', 'org-b', 1);
    INSERT INTO apikey (id, key, reference_id, metadata, created_at, updated_at) VALUES ('key-a', 'h1', 'u-a', '{"organizationId":"org-a"}', 1, 1);
    INSERT INTO apikey (id, key, reference_id, metadata, created_at, updated_at) VALUES ('key-b', 'h2', 'u-b', '{"organizationId":"org-b"}', 1, 1);
    INSERT INTO apikey (id, key, reference_id, metadata, created_at, updated_at) VALUES ('key-legacy', 'h3', 'u-a', '{"organizationId":"org-a"}', 1, 1);
  `);
  await ApiKeyScopeService.setScopesForKey("key-a", [
    "account:read",
    "site-audits:read",
    "site-audits:write",
    "tasks:read",
    "webhooks:read",
    "webhooks:write",
  ]);
  await ApiKeyScopeService.setScopesForKey("key-b", ["tasks:read"]);
  mocks.getHostedUser.mockResolvedValue({ id: "u-a", email: "a@example.com" });
  mocks.getMembership.mockResolvedValue({ role: "owner" });
  mocks.getProjectForOrganization.mockImplementation(
    async (projectId: string, orgId: string) =>
      projectId === "proj-a" && orgId === "org-a" ? { id: "proj-a" } : null,
  );
  mocks.resolveAuditLimitTier.mockResolvedValue("self_hosted");
  mocks.startAudit.mockResolvedValue({ auditId: "audit-123" });
  mocks.getAuditStatus.mockResolvedValue({
    status: "running",
    pagesCrawled: 1,
    pagesTotal: 10,
    currentPhase: "crawling",
    startedAt: "2026-12-23T09:00:00Z",
    completedAt: null,
  });
  mocks.verifyApiKey.mockImplementation(
    async ({ body }: { body: { key: string } }) => {
      if (body.key === "oseo_a") {
        return {
          valid: true,
          key: {
            id: "key-a",
            referenceId: "u-a",
            metadata: { organizationId: "org-a" },
          },
        };
      }
      if (body.key === "oseo_b") {
        return {
          valid: true,
          key: {
            id: "key-b",
            referenceId: "u-b",
            metadata: { organizationId: "org-b" },
          },
        };
      }
      if (body.key === "oseo_legacy") {
        return {
          valid: true,
          key: {
            id: "key-legacy",
            referenceId: "u-a",
            metadata: { organizationId: "org-a" },
          },
        };
      }
      return { valid: false, key: null };
    },
  );
});

describe("/v1 rate limits", () => {
  // Fixed one-minute windows: keep every call of a test inside one.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 0, 1) });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const callAccount = async (key: string) => {
    const response = await handlePublicApiV1Request(
      new Request("https://api.example.com/v1/account", {
        headers: {
          Authorization: `Bearer ${key}`,
          "cf-connecting-ip": "203.0.113.7",
        },
      }),
    );
    return response?.status;
  };

  it("lets one server with a valid key go past the failed-sign-in limit", async () => {
    const statuses = new Set<number | undefined>();
    for (let i = 0; i < 125; i += 1) statuses.add(await callAccount("oseo_a"));
    expect([...statuses]).toEqual([200]);
  });

  it("stops an IP address that keeps sending bad keys", async () => {
    for (let i = 0; i < 120; i += 1) {
      expect(await callAccount("oseo_wrong")).toBe(401);
    }
    expect(await callAccount("oseo_wrong")).toBe(429);
  });
});

function makeSiteAuditRequest() {
  return new Request("https://api.example.com/v1/site-audits", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Authorization: "Bearer oseo_a",
      "Idempotency-Key": "idem-audit-1",
    },
    body: JSON.stringify({
      project_id: "proj-a",
      start_url: "https://example.org",
      max_pages: 10,
    }),
  });
}

describe("Public /v1 REST API, tasks, Gate F, and webhooks", () => {
  it("serves OpenAPI 3.1.0 without authentication", async () => {
    const res = await handlePublicApiV1Request(
      new Request("https://api.example.com/v1/openapi.json"),
    );
    expect(res?.status).toBe(200);
    const doc = await res?.json<{
      openapi: string;
      paths: Record<string, unknown>;
      components: { schemas: Record<string, unknown> };
    }>();
    expect(doc?.openapi).toBe("3.1.0");
    expect(doc?.paths["/site-audits"]).toBeDefined();
    expect(doc?.paths["/webhooks"]).toBeDefined();
    expect(doc?.paths["/on-page/technical-checks"]).toBeDefined();
    expect(doc?.paths["/ai-visibility/evaluate"]).toBeDefined();
    expect(doc?.components.schemas["SiteAuditPagesResponse"]).toBeDefined();
    expect(doc?.components.schemas["SiteAuditIssuesResponse"]).toBeDefined();
  });

  it("rejects unauthenticated, malformed Authorization, legacy unscoped, and insufficient-scope callers", async () => {
    const unauth = await handlePublicApiV1Request(
      new Request("https://api.example.com/v1/account"),
    );
    expect(unauth?.status).toBe(401);

    const noBearer = await handlePublicApiV1Request(
      new Request("https://api.example.com/v1/account", {
        headers: { Authorization: "oseo_a" },
      }),
    );
    expect(noBearer?.status).toBe(401);

    const legacy = await handlePublicApiV1Request(
      new Request("https://api.example.com/v1/account", {
        headers: { Authorization: "Bearer oseo_legacy" },
      }),
    );
    expect(legacy?.status).toBe(403);

    const wrongScope = await handlePublicApiV1Request(
      new Request("https://api.example.com/v1/auth/api-keys", {
        headers: { "x-api-key": "oseo_a" },
      }),
    );
    expect(wrongScope?.status).toBe(403);
  });

  it("blocks API key scope escalation beyond caller's own scopes", async () => {
    await ApiKeyScopeService.setScopesForKey("key-a", [
      "account:keys:manage",
      "account:read",
    ]);
    const res = await handlePublicApiV1Request(
      new Request("https://api.example.com/v1/auth/api-keys", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: "Bearer oseo_a",
        },
        body: JSON.stringify({
          name: "escalated",
          scopes: ["site-audits:write"],
        }),
      }),
    );
    expect(res?.status).toBe(403);
    expect(mocks.createApiKey).not.toHaveBeenCalled();
  });

  it("creates idempotent site-audit tasks once and isolates across tenants", async () => {
    const first = await handlePublicApiV1Request(makeSiteAuditRequest());
    const second = await handlePublicApiV1Request(makeSiteAuditRequest());
    expect(first?.status).toBe(202);
    expect(second?.status).toBe(202);
    expect(mocks.startAudit).toHaveBeenCalledTimes(1);

    const firstJson = await first?.json<{
      data: {
        task: Record<string, unknown> & { id: string; status: string };
        reused: boolean;
      };
    }>();
    const secondJson = await second?.json<{
      data: { task: { id: string }; reused: boolean };
    }>();
    expect(firstJson?.data.reused).toBe(false);
    expect(firstJson?.data.task.status).toBe("running");
    expect(firstJson?.data.task.providerCostUsdMicros).toBeUndefined();
    expect(firstJson?.data.task.resultReference).toBeUndefined();
    expect(secondJson?.data.reused).toBe(true);
    expect(secondJson?.data.task.id).toBe(firstJson?.data.task.id);

    // Replaying same Idempotency-Key with a different payload returns 409.
    const mismatch = await handlePublicApiV1Request(
      new Request("https://api.example.com/v1/site-audits", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          Authorization: "Bearer oseo_a",
          "Idempotency-Key": "idem-audit-1",
        },
        body: JSON.stringify({
          project_id: "proj-a",
          start_url: "https://other.example.org",
          max_pages: 10,
        }),
      }),
    );
    expect(mismatch?.status).toBe(409);

    // Org B cannot read Org A's task.
    mocks.getHostedUser.mockResolvedValueOnce({
      id: "u-b",
      email: "b@example.com",
    });
    const crossTenant = await handlePublicApiV1Request(
      new Request(
        `https://api.example.com/v1/tasks/${firstJson?.data.task.id}`,
        {
          headers: { Authorization: "Bearer oseo_b" },
        },
      ),
    );
    expect(crossTenant?.status).toBe(404);
    const pagesRes = await handlePublicApiV1Request(
      new Request(
        `https://api.example.com/v1/site-audits/${firstJson?.data.task.id}/pages`,
        {
          headers: { Authorization: "Bearer oseo_a" },
        },
      ),
    );
    expect(pagesRes?.status).toBe(200);
    expect(await pagesRes?.json()).toMatchObject({
      data: { rows: [], total_count: 0, page: 1, page_size: 50 },
    });
    const issuesRes = await handlePublicApiV1Request(
      new Request(
        `https://api.example.com/v1/site-audits/${firstJson?.data.task.id}/issues`,
        {
          headers: { Authorization: "Bearer oseo_a" },
        },
      ),
    );
    expect(issuesRes?.status).toBe(200);
    expect(await issuesRes?.json()).toMatchObject({
      data: { rows: [], page: 1, page_size: 50 },
    });
  });

  it("blocks Gate F restricted vendor endpoints (including exact base paths)", async () => {
    for (const path of [
      "/v1/keywords",
      "/v1/keywords/overview",
      "/v1/serp",
      "/v1/serp/live",
      "/v1/backlinks/summary",
      "/v1/domain/overview",
    ]) {
      const res = await handlePublicApiV1Request(
        new Request(`https://api.example.com${path}`, { method: "POST" }),
      );
      expect(res?.status).toBe(403);
      const body = await res?.json<{ error: { code: string } }>();
      expect(body?.error.code).toBe("PERMISSION_DENIED");
    }
  });

  it("rejects invalid terminal task transitions", async () => {
    const { task } = await TaskService.createOrReuseTask({
      organizationId: "org-a",
      product: "site_audit",
      inputJson: "{}",
    });
    await TaskService.transitionTask({
      taskId: task.id,
      organizationId: "org-a",
      toStatus: "running",
    });
    await TaskService.transitionTask({
      taskId: task.id,
      organizationId: "org-a",
      toStatus: "succeeded",
    });
    await expect(
      TaskService.transitionTask({
        taskId: task.id,
        organizationId: "org-a",
        toStatus: "running",
      }),
    ).rejects.toThrow(/Invalid task transition/);
  });
});
