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
import { AppError } from "@/server/lib/errors";
import { V1_TEST_SCHEMA_SQL, V1_TEST_SEED_SQL } from "./v1-test-schema";
import type * as RouterModule from "./router";
import type * as ScopeModule from "@/server/platform/governance/ApiKeyScopeService";
import type * as TaskModule from "@/server/platform/tasks/TaskService";

const mocks = vi.hoisted(() => ({
  verifyApiKey: vi.fn(),
  createApiKey: vi.fn(),
  getHostedUser: vi.fn(),
  getMembership: vi.fn(),
  getProjectForOrganization: vi.fn(),
  listProjects: vi.fn(),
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
    listProjects: mocks.listProjects,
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

  await client.executeMultiple(V1_TEST_SCHEMA_SQL);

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
  await client.executeMultiple(V1_TEST_SEED_SQL);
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

  it("fails a running task whose audit was deleted, and keeps it running on other errors", async () => {
    const created = await handlePublicApiV1Request(makeSiteAuditRequest());
    const { data } = await created!.json<{ data: { task: { id: string } } }>();
    const readTask = async () => {
      const res = await handlePublicApiV1Request(
        new Request(`https://api.example.com/v1/site-audits/${data.task.id}`, {
          headers: { Authorization: "Bearer oseo_a" },
        }),
      );
      return (await res!.json<{ data: { task: { status: string } } }>()).data
        .task;
    };

    mocks.getAuditStatus.mockRejectedValueOnce(new Error("database is busy"));
    expect((await readTask()).status).toBe("running");

    mocks.getAuditStatus.mockRejectedValueOnce(new AppError("NOT_FOUND"));
    expect((await readTask()).status).toBe("failed");
  });

  it("lists the caller's projects so an audit can be started without the app", async () => {
    mocks.listProjects.mockResolvedValue([
      {
        id: "proj-a",
        name: "Main site",
        domain: "example.com",
        organizationId: "org-a",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ]);
    const res = await handlePublicApiV1Request(
      new Request("https://api.example.com/v1/projects", {
        headers: { Authorization: "Bearer oseo_a" },
      }),
    );
    expect(mocks.listProjects).toHaveBeenCalledWith("org-a");
    expect(await res?.json()).toMatchObject({
      data: {
        projects: [
          {
            id: "proj-a",
            name: "Main site",
            domain: "example.com",
            created_at: "2026-01-01T00:00:00.000Z",
          },
        ],
      },
    });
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
