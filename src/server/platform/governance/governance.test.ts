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
import type * as AuditLogModule from "./AuditLogService";
import type * as ScopeModule from "./ApiKeyScopeService";
import type * as TenantPolicyModule from "./TenantPolicyRepository";
import type * as RateLimitModule from "./RateLimitService";

vi.mock("cloudflare:workers", () => ({
  env: {
    DATABASE_PROVIDER: "d1",
    STORAGE_SECRET_KEY: "governance-test-secret-minimum-32-chars!",
  },
}));

let client: Client;
let AuditLogService: typeof AuditLogModule.AuditLogService;
let ApiKeyScopeService: typeof ScopeModule.ApiKeyScopeService;
let TenantPolicyRepository: typeof TenantPolicyModule.TenantPolicyRepository;
let RateLimitService: typeof RateLimitModule.RateLimitService;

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
    CREATE TABLE audit_logs (
      id TEXT PRIMARY KEY,
      organization_id TEXT,
      actor_user_id TEXT,
      actor_api_key_id TEXT,
      action TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      request_id TEXT,
      ip_hash TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE api_key_scopes (
      api_key_id TEXT NOT NULL REFERENCES apikey(id) ON DELETE CASCADE,
      scope TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (api_key_id, scope)
    );
    CREATE TABLE tenant_policies (
      organization_id TEXT PRIMARY KEY REFERENCES organization(id) ON DELETE CASCADE,
      client_name TEXT,
      client_email TEXT,
      plan_id TEXT,
      plan_name TEXT NOT NULL DEFAULT 'Agency Plan',
      price_per_user_eur INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      monthly_quota INTEGER,
      allow_shared_agency_key INTEGER NOT NULL DEFAULT 1,
      payment_link_url TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      pending_upgrade_plan_id TEXT,
      pending_upgrade_plan_name TEXT,
      pending_upgrade_requested_at TEXT,
      encrypted_dataforseo_key TEXT,
      dataforseo_key_id TEXT,
      dataforseo_key_hint TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE tenant_monthly_usage (
      organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
      month TEXT NOT NULL,
      used_calls INTEGER NOT NULL DEFAULT 0,
      last_call_at TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (organization_id, month)
    );
    CREATE TABLE rate_limit_buckets (
      bucket_key TEXT NOT NULL,
      window_start_ms INTEGER NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      expires_at_ms INTEGER NOT NULL,
      PRIMARY KEY (bucket_key, window_start_ms)
    );
  `);

  ({ AuditLogService } = await import("./AuditLogService"));
  ({ ApiKeyScopeService } = await import("./ApiKeyScopeService"));
  ({ TenantPolicyRepository } = await import("./TenantPolicyRepository"));
  ({ RateLimitService } = await import("./RateLimitService"));
});

afterAll(() => {
  client.close();
});

beforeEach(async () => {
  await client.executeMultiple(`
    DELETE FROM audit_logs;
    DELETE FROM api_key_scopes;
    DELETE FROM tenant_monthly_usage;
    DELETE FROM tenant_policies;
    DELETE FROM rate_limit_buckets;
    DELETE FROM apikey;
    DELETE FROM organization;
    INSERT INTO organization (id, name, slug, created_at) VALUES ('org-a', 'Org A', 'org-a', 1);
    INSERT INTO organization (id, name, slug, created_at) VALUES ('org-b', 'Org B', 'org-b', 1);
    INSERT INTO apikey (id, key, reference_id, created_at, updated_at) VALUES ('key-legacy', 'h1', 'u1', 1, 1);
    INSERT INTO apikey (id, key, reference_id, created_at, updated_at) VALUES ('key-scoped', 'h2', 'u1', 1, 1);
  `);
});

describe("Phase 1 governance controls", () => {
  it("isolates audit logs by tenant, hashes IPs, and redacts secret metadata", async () => {
    await AuditLogService.record({
      organizationId: "org-a",
      actorUserId: "u1",
      action: "api_key.created",
      resourceType: "api_key",
      resourceId: "key-scoped",
      ip: "203.0.113.42",
      metadata: {
        label: "CI key",
        apiKey: "oseo_super_secret",
        nested: { authorization: "Bearer secret" },
      },
    });
    await AuditLogService.record({
      organizationId: "org-b",
      actorUserId: "u2",
      action: "api_key.revoked",
      resourceType: "api_key",
      resourceId: "key-b",
    });

    const orgARows = await AuditLogService.listForOrganization("org-a");
    expect(orgARows).toHaveLength(1);
    expect(orgARows[0]?.ipHash).toBeTruthy();
    expect(orgARows[0]?.ipHash).not.toContain("203.0.113.42");
    expect(orgARows[0]?.metadataJson).not.toContain("oseo_super_secret");
    expect(orgARows[0]?.metadataJson).not.toContain("Bearer secret");
    expect(orgARows[0]?.metadataJson).toContain("[redacted]");

    await AuditLogService.record({
      organizationId: "org-a",
      action: "secret.test",
      resourceType: "system",
      metadata: {
        apiPassword: "pw",
        note: "leaked oseo_1234567890 and eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signature123",
        when: new Date("2026-12-22T00:00:00.000Z"),
        err: new Error("boom Bearer abcdefghij"),
      },
    });
    const [latest] = await AuditLogService.listForOrganization("org-a");
    expect(latest?.metadataJson).not.toContain("oseo_1234567890");
    expect(latest?.metadataJson).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(latest?.metadataJson).not.toContain("abcdefghij");
    expect(latest?.metadataJson).toContain("2026-12-22T00:00:00.000Z");

    const orgBRows = await AuditLogService.listForOrganization("org-b");
    expect(orgBRows).toHaveLength(1);
    expect(orgBRows[0]?.action).toBe("api_key.revoked");
  });

  it("enforces fine-grained API key scopes and denies legacy unscoped keys on REST scopes", async () => {
    // Legacy key with zero rows: allowed only on explicit legacy mcp:access.
    expect(
      await ApiKeyScopeService.hasScope("key-legacy", "mcp:access", {
        allowLegacyMcpAccess: true,
      }),
    ).toBe(true);
    expect(await ApiKeyScopeService.hasScope("key-legacy", "mcp:access")).toBe(
      false,
    );
    expect(
      await ApiKeyScopeService.hasScope("key-legacy", "site-audits:write"),
    ).toBe(false);

    await ApiKeyScopeService.setScopesForKey("key-scoped", [
      "site-audits:read",
      "account:read",
    ]);
    expect(
      await ApiKeyScopeService.hasScope("key-scoped", "site-audits:read"),
    ).toBe(true);
    expect(
      await ApiKeyScopeService.hasScope("key-scoped", "site-audits:write"),
    ).toBe(false);
    expect(
      await ApiKeyScopeService.hasScope("key-scoped", "mcp:access", {
        allowLegacyMcpAccess: true,
      }),
    ).toBe(false);

    // Replacing scopes drops removed permissions immediately.
    await ApiKeyScopeService.setScopesForKey("key-scoped", ["tasks:read"]);
    expect(await ApiKeyScopeService.getScopesForKey("key-scoped")).toEqual([
      "tasks:read",
    ]);

    // Explicitly clearing scopes to [] must NOT revert to legacy mcp:access.
    await ApiKeyScopeService.setScopesForKey("key-scoped", []);
    expect(await ApiKeyScopeService.getScopesForKey("key-scoped")).toEqual([]);
    expect(
      await ApiKeyScopeService.hasScope("key-scoped", "mcp:access", {
        allowLegacyMcpAccess: true,
      }),
    ).toBe(false);
  });

  it("consumes monthly quotas atomically under parallel load and releases without going negative", async () => {
    const outcomes = await Promise.all(
      Array.from({ length: 10 }, () =>
        TenantPolicyRepository.consumeMonthlyQuotaAtomically({
          organizationId: "org-a",
          limit: 3,
          month: "2026-12",
        }),
      ),
    );
    expect(outcomes.filter((o) => o.allowed)).toHaveLength(3);
    expect(outcomes.filter((o) => !o.allowed)).toHaveLength(7);
    expect(
      (await TenantPolicyRepository.getMonthlyUsage("org-a", "2026-12"))
        .usedCalls,
    ).toBe(3);

    // Cross-tenant usage remains isolated.
    expect(
      (await TenantPolicyRepository.getMonthlyUsage("org-b", "2026-12"))
        .usedCalls,
    ).toBe(0);

    // Releasing past 0 clamps at 0.
    for (let i = 0; i < 5; i += 1) {
      await TenantPolicyRepository.releaseMonthlyQuotaAtomically({
        organizationId: "org-a",
        month: "2026-12",
      });
    }
    expect(
      (await TenantPolicyRepository.getMonthlyUsage("org-a", "2026-12"))
        .usedCalls,
    ).toBe(0);
  });

  it("enforces persistent fixed-window rate limits and purges expired buckets", async () => {
    const baseMs = 1_798_000_000_000;
    const r1 = await RateLimitService.check({
      bucketKey: "api:key-1",
      limit: 2,
      windowMs: 60_000,
      nowMs: baseMs,
    });
    const r2 = await RateLimitService.check({
      bucketKey: "api:key-1",
      limit: 2,
      windowMs: 60_000,
      nowMs: baseMs + 100,
    });
    const r3 = await RateLimitService.check({
      bucketKey: "api:key-1",
      limit: 2,
      windowMs: 60_000,
      nowMs: baseMs + 200,
    });
    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    // Next window resets cleanly.
    const r4 = await RateLimitService.check({
      bucketKey: "api:key-1",
      limit: 2,
      windowMs: 60_000,
      nowMs: baseMs + 60_000,
    });
    expect(r4.allowed).toBe(true);

    // Expired bucket cleanup deletes old windows only.
    await RateLimitService.purgeExpiredBuckets(baseMs + 120_001);
    const remaining = await client.execute("SELECT * FROM rate_limit_buckets");
    expect(remaining.rows).toHaveLength(1);

    await expect(
      RateLimitService.check({
        bucketKey: "bad",
        limit: 1,
        windowMs: 0,
        nowMs: baseMs,
      }),
    ).rejects.toThrow(/windowMs/);
  });
});
