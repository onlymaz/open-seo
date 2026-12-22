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
vi.mock("@/server/auth/repositories/AuthRepository", () => ({
  AuthRepository: { countOrganizationMembers: vi.fn(async () => 2) },
}));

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
  getWorkspaceMonthlyUsage,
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
    workerEnv.AUTH_MODE = "password";
    workerEnv.DATAFORSEO_API_KEY = "";
    workerEnv.PLATFORM_ADMIN_EMAILS = "";
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("encrypts secrets with AES-256-GCM and masks hints", async () => {
    const raw = btoa("client@example.com:super-secret-pass");
    const cipher = await encryptPortalSecret(raw);

    expect(cipher.startsWith("v1:")).toBe(true);
    expect(cipher).not.toContain(raw);
    expect(await decryptPortalSecret(cipher)).toBe(raw);
    expect(await decryptPortalSecret("v1:invalid:payload")).toBeNull();
    expect(await decryptPortalSecret("plaintext")).toBeNull();
    expect(maskSecretHint(raw)).toBe(raw.slice(-4));
    expect(maskSecretHint("ab")).toBe("••••");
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
      await fetch1("https://api.dataforseo.com/v3/test");
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const authHeader = new Headers(fetchSpy.mock.calls[0]?.[1]?.headers).get(
        "Authorization",
      );
      expect(authHeader).toBe(`Basic ${agencyKey}`);

      const fetch2 = await getDataforseoFetch();
      await fetch2("https://api.dataforseo.com/v3/test");
      expect((await getWorkspaceMonthlyUsage("org-quota")).usedCalls).toBe(2);

      await expect(getDataforseoFetch()).rejects.toMatchObject({
        code: "INSUFFICIENT_CREDITS",
      });
    });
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

      // BYO credentials keep working even after the first call exceeds shared quota:
      const fetcher2 = await getDataforseoFetch();
      await fetcher2("https://api.dataforseo.com/v3/test");
      expect(fetchSpy).toHaveBeenCalledTimes(2);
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
