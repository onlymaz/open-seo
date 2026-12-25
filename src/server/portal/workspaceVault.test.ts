import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const kvStore = new Map<string, string>();
const workerEnv: Record<string, unknown> = {
  AUTH_MODE: "password",
  BETTER_AUTH_SECRET: "test-vault-secret-key-minimum-32-chars!!",
  STORAGE_SECRET_KEY: "test-storage-secret-key-for-portal-vault",
  DATAFORSEO_API_KEY: "",
  PLATFORM_ADMIN_EMAILS: "",
  KV: {
    get: vi.fn(async (key: string) => kvStore.get(key) ?? null),
    put: vi.fn(async (key: string, value: string) => {
      kvStore.set(key, value);
    }),
    delete: vi.fn(async (key: string) => {
      kvStore.delete(key);
    }),
  },
};

vi.mock("cloudflare:workers", () => ({
  env: workerEnv,
}));
const quotaUsage = new Map<string, number>();
const LOOKUP = { method: "POST", body: "[{}]" };

vi.mock("@/server/auth/repositories/AuthRepository", () => ({
  AuthRepository: { countOrganizationMembers: vi.fn(async () => 2) },
}));
vi.mock("@/server/platform/governance/TenantPolicyRepository", () => ({
  billingMonthKey: () => "2026-12",
  TenantPolicyRepository: {
    consumeMonthlyQuotaAtomically: vi.fn(
      async ({
        organizationId,
        limit,
        units,
      }: {
        organizationId: string;
        limit: number | null;
        units: number;
      }) => {
        const used = quotaUsage.get(organizationId) ?? 0;
        if (limit !== null && used + units > limit) {
          return { allowed: false, usedCalls: used };
        }
        const next = used + units;
        quotaUsage.set(organizationId, next);
        return { allowed: true, usedCalls: next };
      },
    ),
    releaseMonthlyQuotaAtomically: vi.fn(
      async ({
        organizationId,
        units,
      }: {
        organizationId: string;
        units: number;
      }) => {
        const next = Math.max(0, (quotaUsage.get(organizationId) ?? 0) - units);
        quotaUsage.set(organizationId, next);
        return next;
      },
    ),
  },
}));

import { withRecordedCost } from "@/server/billing/providerCost";
import { AppError } from "@/server/lib/errors";
import { withWorkspaceProviderContext } from "@/server/lib/dataforseo/workspaceContext";
import {
  getDataforseoFetch,
  hasDataforseoAccess,
} from "@/server/lib/provider-access";
import {
  DEFAULT_PORTAL_BRAND,
  DEFAULT_SAAS_PLANS,
  decryptPortalSecret,
  defaultWorkspacePolicy,
  encryptPortalSecret,
  ensureNewCustomerPolicy,
  getPortalBrandConfig,
  getSaasPlansConfig,
  getWorkspacePlanPolicy,
  isPlatformSuperAdmin,
  maskSecretHint,
  savePortalBrandConfig,
  saveSaasPlansConfig,
  saveWorkspacePlanPolicy,
  setAgencySharedDataforseoKey,
  setWorkspaceByoDataforseoKey,
} from "./workspaceVault";

describe("portal workspaceVault & provider isolation", () => {
  beforeEach(() => {
    kvStore.clear();
    quotaUsage.clear();
    workerEnv.AUTH_MODE = "password";
    workerEnv.DATAFORSEO_API_KEY = "";
    workerEnv.PLATFORM_ADMIN_EMAILS = "";
    delete workerEnv.STORAGE_SECRET_KEY_ID;
    delete workerEnv.STORAGE_SECRET_PREVIOUS_KEY;
    delete workerEnv.STORAGE_SECRET_PREVIOUS_KEY_ID;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("encrypts secrets with versioned HKDF AES-256-GCM, supports key rotation and legacy v1 decrypt", async () => {
    const raw = btoa("client@example.com:super-secret-pass");
    const cipher = await encryptPortalSecret(raw);

    expect(cipher.startsWith("v2:k1:")).toBe(true);
    expect(cipher).not.toContain(raw);
    expect(await decryptPortalSecret(cipher)).toBe(raw);
    expect(await decryptPortalSecret("v2:k1:invalid:payload")).toBeNull();
    expect(await decryptPortalSecret("v1:invalid:payload")).toBeNull();
    expect(await decryptPortalSecret("plaintext")).toBeNull();
    expect(maskSecretHint(raw)).toBe(raw.slice(-4));
    expect(maskSecretHint("ab")).toBe("••••");

    // Rotate active secret while keeping previous secret readable.
    const oldSecret = String(workerEnv.STORAGE_SECRET_KEY);
    workerEnv.STORAGE_SECRET_PREVIOUS_KEY = oldSecret;
    workerEnv.STORAGE_SECRET_PREVIOUS_KEY_ID = "k1";
    workerEnv.STORAGE_SECRET_KEY =
      "rotated-storage-secret-key-minimum-32-chars!";
    workerEnv.STORAGE_SECRET_KEY_ID = "k2";
    const rotatedCipher = await encryptPortalSecret("new-secret");
    expect(rotatedCipher.startsWith("v2:k2:")).toBe(true);
    expect(await decryptPortalSecret(rotatedCipher)).toBe("new-secret");
    expect(await decryptPortalSecret(cipher)).toBe(raw);

    // Restore for subsequent tests.
    workerEnv.STORAGE_SECRET_KEY = oldSecret;
    delete workerEnv.STORAGE_SECRET_PREVIOUS_KEY;
    delete workerEnv.STORAGE_SECRET_PREVIOUS_KEY_ID;
    delete workerEnv.STORAGE_SECRET_KEY_ID;
  });

  it("persists and returns white-label branding config", async () => {
    expect(await getPortalBrandConfig()).toEqual(DEFAULT_PORTAL_BRAND);

    const saved = await savePortalBrandConfig({
      brandName: "Acme SEO",
      tagline: "Client Intelligence Portal",
      badgeText: "AGENCY",
      logoUrl: "",
      supportEmail: "help@acmeseo.io",
      portalUrl: "https://portal.acmeseo.io",
      allowSelfServeSignup: false,
    });
    expect(saved.brandName).toBe("Acme SEO");
    expect(await getPortalBrandConfig()).toEqual(saved);
  });

  it("blocks paused client workspaces even when agency or BYO keys exist", async () => {
    await setAgencySharedDataforseoKey(btoa("agency@seo.io:agency-pass"));
    await setWorkspaceByoDataforseoKey("org-paused", btoa("byo@client.io:pw"));
    await saveWorkspacePlanPolicy({
      ...defaultWorkspacePolicy("org-paused"),
      status: "paused",
    });

    await withWorkspaceProviderContext("org-paused", async () => {
      expect(await hasDataforseoAccess()).toBe(false);
      await expect(getDataforseoFetch()).rejects.toMatchObject({
        code: "PAYMENT_REQUIRED",
      });
    });
  });

  it("enforces the per-user monthly quota across the workspace and counts usage", async () => {
    const agencyKey = btoa("agency@seo.io:agency-secret");
    await setAgencySharedDataforseoKey(agencyKey);
    await saveWorkspacePlanPolicy({
      ...defaultWorkspacePolicy("org-quota"),
      status: "active",
      // One lookup per user, two members: two lookups for the workspace.
      monthlyQuota: 1,
      allowSharedAgencyKey: true,
    });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response("{}", { status: 200 }));

    await withWorkspaceProviderContext("org-quota", async () => {
      const fetch1 = await getDataforseoFetch();
      await fetch1("https://api.dataforseo.com/v3/test", LOOKUP);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const authHeader = new Headers(fetchSpy.mock.calls[0]?.[1]?.headers).get(
        "Authorization",
      );
      expect(authHeader).toBe(`Basic ${agencyKey}`);

      const fetch2 = await getDataforseoFetch();
      await fetch2("https://api.dataforseo.com/v3/test", LOOKUP);
      expect(quotaUsage.get("org-quota")).toBe(2);

      const fetch3 = await getDataforseoFetch();
      await expect(
        fetch3("https://api.dataforseo.com/v3/test", LOOKUP),
      ).rejects.toMatchObject({
        code: "INSUFFICIENT_CREDITS",
      });
    });
  });

  it("counts every search in a batch, and nothing for free calls", async () => {
    await setAgencySharedDataforseoKey(btoa("agency@seo.io:agency-secret"));
    await saveWorkspacePlanPolicy({
      ...defaultWorkspacePolicy("org-batch"),
      monthlyQuota: 3,
    });
    const base = "https://api.dataforseo.com/v3";
    vi.spyOn(globalThis, "fetch").mockImplementation(
      async () => new Response("{}"),
    );

    // Names no workspace, as background jobs and AI connections once did.
    await withRecordedCost("org-batch", async () => {
      const lookup = await getDataforseoFetch();
      await lookup(`${base}/serp/task_post`, {
        method: "POST",
        body: "[{},{},{},{}]",
      });
      await lookup(`${base}/serp/task_get/1`, { method: "GET" });
      await lookup(`${base}/appendix/goto_url_converter`, LOOKUP);
      expect(quotaUsage.get("org-batch")).toBe(4);

      // Two of the workspace's six lookups are left.
      await expect(
        lookup(`${base}/serp/task_post`, {
          method: "POST",
          body: "[{},{},{}]",
        }),
      ).rejects.toMatchObject({ code: "INSUFFICIENT_CREDITS" });
      return { data: null, billing: { costUsd: 0, path: [] } };
    });
  });

  it("releases shared quota only for 402, idempotent 5xx or TypeError, never timeouts or non-idempotent 5xx", async () => {
    const url = "https://api.dataforseo.com/v3/test";
    const agencyKey = btoa("agency@seo.io:agency-secret");
    await setAgencySharedDataforseoKey(agencyKey);
    await saveWorkspacePlanPolicy({
      ...defaultWorkspacePolicy("org-release"),
      status: "active",
      monthlyQuota: 1,
      allowSharedAgencyKey: true,
    });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("upstream error", { status: 503 }));
    await withWorkspaceProviderContext("org-release", async () => {
      // Idempotent 5xx releases its own 1 unit.
      const idemp = await getDataforseoFetch({ refundQuotaOn5xx: true });
      expect((await idemp(url, LOOKUP)).status).toBe(503);
      expect(quotaUsage.get("org-release")).toBe(0);

      // A refusal for the operator's empty balance is never the customer's use.
      const billed = await getDataforseoFetch({ refundQuotaOn5xx: false });
      fetchSpy.mockResolvedValueOnce(new Response("", { status: 402 }));
      await billed(url, LOOKUP);
      expect(quotaUsage.get("org-release")).toBe(0);

      // Non-idempotent 5xx keeps the charge.
      expect((await billed(url, LOOKUP)).status).toBe(503);
      expect(quotaUsage.get("org-release")).toBe(1);

      // Pre-flight abort never consumes quota.
      const aborted = idemp(url, {
        ...LOOKUP,
        signal: AbortSignal.abort(),
      });
      await expect(aborted).rejects.toThrow();
      expect(quotaUsage.get("org-release")).toBe(1);
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("fails closed when a stored BYO key cannot be decrypted instead of using shared quota", async () => {
    await setAgencySharedDataforseoKey(btoa("agency@seo.io:agency-secret"));
    await saveWorkspacePlanPolicy({
      ...defaultWorkspacePolicy("org-corrupt-byo"),
      status: "active",
      allowSharedAgencyKey: true,
      encryptedDataforseoKey: "v2:unknown:bad:bad:bad",
    });
    await withWorkspaceProviderContext("org-corrupt-byo", async () => {
      await expect(getDataforseoFetch()).rejects.toMatchObject({
        code: "DATAFORSEO_AUTH_FAILED",
      });
    });
    expect(quotaUsage.get("org-corrupt-byo") ?? 0).toBe(0);
  });

  it("rejects invalid vault key IDs, collisions, and short previous keys", async () => {
    workerEnv.STORAGE_SECRET_KEY_ID = "bad:id";
    await expect(encryptPortalSecret("x")).rejects.toThrow(
      /STORAGE_SECRET_KEY_ID/,
    );
    workerEnv.STORAGE_SECRET_KEY_ID = "k1";
    workerEnv.STORAGE_SECRET_PREVIOUS_KEY = "short";
    await expect(encryptPortalSecret("x")).rejects.toThrow(
      /STORAGE_SECRET_PREVIOUS_KEY/,
    );
    workerEnv.STORAGE_SECRET_PREVIOUS_KEY =
      "another-valid-secret-minimum-32-chars!!";
    workerEnv.STORAGE_SECRET_PREVIOUS_KEY_ID = "k1";
    await expect(encryptPortalSecret("x")).rejects.toThrow(/must differ/);
    delete workerEnv.STORAGE_SECRET_PREVIOUS_KEY;
    delete workerEnv.STORAGE_SECRET_PREVIOUS_KEY_ID;
    delete workerEnv.STORAGE_SECRET_KEY_ID;
  });

  it("prioritizes workspace BYO DataForSEO key over agency shared key & quota", async () => {
    const agencyKey = btoa("agency@seo.io:agency-secret");
    const byoKey = btoa("client@acme.com:byo-secret");
    await setAgencySharedDataforseoKey(agencyKey);
    await saveWorkspacePlanPolicy({
      ...defaultWorkspacePolicy("org-byo"),
      status: "active",
      monthlyQuota: 1,
      allowSharedAgencyKey: false,
    });
    await setWorkspaceByoDataforseoKey("org-byo", byoKey);

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response("{}", { status: 200 }));

    await withWorkspaceProviderContext("org-byo", async () => {
      expect(await hasDataforseoAccess()).toBe(true);
      const fetcher = await getDataforseoFetch();
      await fetcher("https://api.dataforseo.com/v3/test");
      const authHeader = new Headers(fetchSpy.mock.calls[0]?.[1]?.headers).get(
        "Authorization",
      );
      expect(authHeader).toBe(`Basic ${byoKey}`);

      // BYO credentials keep working even after exceeding shared quota, without incrementing shared quota:
      const fetcher2 = await getDataforseoFetch();
      await fetcher2("https://api.dataforseo.com/v3/test");
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(quotaUsage.get("org-byo") ?? 0).toBe(0);
    });
  });

  it("throws DATAFORSEO_AUTH_FAILED when shared key is disallowed and no BYO key exists", async () => {
    await setAgencySharedDataforseoKey(btoa("agency@seo.io:agency-secret"));
    await saveWorkspacePlanPolicy({
      ...defaultWorkspacePolicy("org-free-only"),
      status: "active",
      allowSharedAgencyKey: false,
    });

    await withWorkspaceProviderContext("org-free-only", async () => {
      expect(await hasDataforseoAccess()).toBe(false);
      await expect(getDataforseoFetch()).rejects.toBeInstanceOf(AppError);
      await expect(getDataforseoFetch()).rejects.toMatchObject({
        code: "DATAFORSEO_AUTH_FAILED",
      });
    });
  });

  it("isolates platform Super Admin permissions to founder or allowlisted emails", async () => {
    const getFounderUserId = vi.fn(async () => "user-founder-1");

    expect(
      await isPlatformSuperAdmin({
        userId: "user-founder-1",
        userEmail: "founder@agency.com",
        getFounderUserId,
      }),
    ).toBe(true);

    expect(
      await isPlatformSuperAdmin({
        userId: "user-client-2",
        userEmail: "client@tenant.com",
        getFounderUserId,
      }),
    ).toBe(false);

    workerEnv.PLATFORM_ADMIN_EMAILS = "boss@agency.com, ops@agency.com";
    expect(
      await isPlatformSuperAdmin({
        userId: "user-founder-1",
        userEmail: "founder@agency.com",
        getFounderUserId,
      }),
    ).toBe(false);
    expect(
      await isPlatformSuperAdmin({
        userId: "user-any",
        userEmail: "OPS@Agency.com",
        getFounderUserId,
      }),
    ).toBe(true);
  });

  it("gives the first account no admin rights on a public hosted deployment", async () => {
    workerEnv.AUTH_MODE = "hosted";

    expect(
      await isPlatformSuperAdmin({
        userId: "user-founder-1",
        userEmail: "first-signup@example.com",
        getFounderUserId: async () => "user-founder-1",
      }),
    ).toBe(false);
  });

  it.each(["hosted", "password", "cloudflare_access", "everyapp"] as const)(
    "refuses to encrypt with the built-in key or short secret on a %s deployment",
    async (mode) => {
      workerEnv.AUTH_MODE = mode;
      const savedEnv = {
        auth: workerEnv.BETTER_AUTH_SECRET,
        storage: workerEnv.STORAGE_SECRET_KEY,
        procAuth: process.env.BETTER_AUTH_SECRET,
        procStorage: process.env.STORAGE_SECRET_KEY,
      };
      workerEnv.BETTER_AUTH_SECRET = "too-short";
      workerEnv.STORAGE_SECRET_KEY = "";
      delete process.env.BETTER_AUTH_SECRET;
      delete process.env.STORAGE_SECRET_KEY;
      try {
        await expect(encryptPortalSecret("dfs-key")).rejects.toThrow(
          /STORAGE_SECRET_KEY/,
        );
      } finally {
        workerEnv.BETTER_AUTH_SECRET = savedEnv.auth;
        workerEnv.STORAGE_SECRET_KEY = savedEnv.storage;
        if (savedEnv.procAuth !== undefined) {
          process.env.BETTER_AUTH_SECRET = savedEnv.procAuth;
        }
        if (savedEnv.procStorage !== undefined) {
          process.env.STORAGE_SECRET_KEY = savedEnv.procStorage;
        }
      }
    },
  );

  it("stores editable SaaS plan tiers and starts new customers without paid data", async () => {
    expect(await getSaasPlansConfig()).toEqual(DEFAULT_SAAS_PLANS);

    const customPlans = DEFAULT_SAAS_PLANS.map((plan, index) =>
      index === 0
        ? { ...plan, monthlyQuota: 75 }
        : index === 1
          ? { ...plan, pricePerUserEur: 79 }
          : plan,
    );
    await saveSaasPlansConfig(customPlans);
    expect((await getSaasPlansConfig())[0]?.monthlyQuota).toBe(75);
    expect((await getSaasPlansConfig())[1]?.pricePerUserEur).toBe(79);

    const provisioned = await ensureNewCustomerPolicy({
      organizationId: "org-new-signup",
      clientEmail: "signup@customer.io",
      clientName: "Signup Co",
    });
    expect(provisioned?.status).toBe("trial");
    expect(provisioned?.monthlyQuota).toBe(75);
    expect(provisioned?.planId).toBe("free-trial");
    expect(provisioned?.allowSharedAgencyKey).toBe(false);

    // Calling again does not overwrite an upgraded workspace policy.
    await saveWorkspacePlanPolicy({
      ...(await getWorkspacePlanPolicy("org-new-signup")),
      planName: "Starter",
      pricePerUserEur: 79,
      status: "active",
      monthlyQuota: 1000,
    });
    expect(
      await ensureNewCustomerPolicy({
        organizationId: "org-new-signup",
        clientEmail: "signup@customer.io",
      }),
    ).toBeNull();
    expect((await getWorkspacePlanPolicy("org-new-signup")).status).toBe(
      "active",
    );
  });
});
