import { beforeEach, describe, expect, it, vi } from "vitest";

const buckets = vi.hoisted(() => new Map<string, number>());

vi.mock("@/lib/auth", () => ({
  getAuth: () => ({
    api: {
      verifyApiKey: async ({ body }: { body: { key: string } }) =>
        body.key === "oseo_good"
          ? {
              valid: true,
              key: {
                id: "key-a",
                referenceId: "u-a",
                metadata: { organizationId: "org-a" },
              },
            }
          : { valid: false, key: null },
    },
  }),
}));
vi.mock("@/server/auth/repositories/AuthRepository", () => ({
  AuthRepository: {
    getHostedUser: async () => ({ email: "a@example.com" }),
    getMembership: async () => ({ role: "owner" }),
  },
}));
vi.mock("@/server/platform/governance/ApiKeyScopeService", () => ({
  ApiKeyScopeService: { hasScope: async () => true },
}));
vi.mock("@/server/platform/governance/TenantPolicyRepository", () => ({
  TenantPolicyRepository: {},
}));
vi.mock("@/server/platform/governance/AuditLogService", () => ({
  extractClientIp: () => "203.0.113.7",
}));
vi.mock("@/server/platform/governance/RateLimitService", () => ({
  RateLimitService: {
    check: async (args: { bucketKey: string; limit: number }) => {
      const count = (buckets.get(args.bucketKey) ?? 0) + 1;
      buckets.set(args.bucketKey, count);
      return { allowed: count <= args.limit, retryAfterSeconds: 60 };
    },
  },
}));

import { authenticatePublicApiRequest } from "./auth";

/** The status of each refusal, or 200 for each caller let through. */
async function call(key: string, times: number) {
  const statuses: number[] = [];
  for (let i = 0; i < times; i += 1) {
    const result = await authenticatePublicApiRequest(
      new Request("https://api.example.com/v1/account", {
        headers: { Authorization: `Bearer ${key}` },
      }),
      "account:read",
      "req-1",
    );
    statuses.push(result instanceof Response ? result.status : 200);
  }
  return statuses;
}

describe("/v1 rate limits from one IP address", () => {
  beforeEach(() => buckets.clear());

  it("gives a valid key the full organization limit", async () => {
    const statuses = await call("oseo_good", 601);
    expect(statuses.lastIndexOf(200)).toBe(599);
    expect(statuses[600]).toBe(429);
  });

  it("blocks an address that keeps sending bad keys", async () => {
    const statuses = await call("oseo_wrong", 121);
    expect(statuses.lastIndexOf(401)).toBe(119);
    expect(statuses[120]).toBe(429);
  });
});
