import { z } from "zod";
import { getOptionalEnvValue, getWorkersEnv } from "@/server/lib/runtime-env";
import { getAuthMode } from "@/lib/auth-mode";
import {
  DEFAULT_PORTAL_BRAND,
  DEFAULT_SAAS_PLANS,
  portalBrandSchema,
  saasPlansListSchema,
  workspaceStatusSchema,
  type PortalBrandConfig,
  type SaasPlanTier,
  type WorkspaceStatus,
} from "@/shared/portal";

export {
  DEFAULT_PORTAL_BRAND,
  DEFAULT_SAAS_PLANS,
  portalBrandSchema,
  saasPlansListSchema,
  workspaceStatusSchema,
  type PortalBrandConfig,
  type SaasPlanTier,
  type WorkspaceStatus,
};

const KV_BRAND_KEY = "portal:brand:v1";
const KV_PLANS_KEY = "portal:saas-plans:v1";
const KV_AGENCY_DFSEO_KEY = "portal:agency-dataforseo-key:v1";
const KV_FOUNDER_USER_KEY = "portal:founder-user-id:v1";
const kvWorkspaceKey = (orgId: string) => `portal:workspace:${orgId}:v1`;
const kvUsageKey = (orgId: string, month: string) =>
  `portal:usage:${orgId}:${month}`;

const DEV_FALLBACK_KEY_MATERIAL = "openseo-local-dev-vault-key-change-in-prod";

export const workspacePlanPolicySchema = z.object({
  organizationId: z.string().min(1),
  clientName: z.string().trim().max(120).optional(),
  clientEmail: z.string().trim().max(200).optional(),
  planId: z.string().trim().max(40).optional(),
  planName: z.string().trim().min(1).max(60).default("Agency Client"),
  monthlyPriceUsd: z.number().min(0).max(100_000).default(99),
  status: workspaceStatusSchema.default("active"),
  monthlyQuota: z.number().int().positive().nullable().default(1000),
  allowSharedAgencyKey: z.boolean().default(true),
  paymentLinkUrl: z.string().trim().max(500).optional().default(""),
  notes: z.string().trim().max(500).optional().default(""),
  pendingUpgradePlanId: z.string().trim().max(40).optional(),
  pendingUpgradePlanName: z.string().trim().max(60).optional(),
  pendingUpgradeRequestedAt: z.string().optional(),
  updatedAt: z.string(),
  encryptedDataforseoKey: z.string().optional(),
  dataforseoKeyHint: z.string().optional(),
});

export type WorkspacePlanPolicy = z.infer<typeof workspacePlanPolicySchema>;

export function defaultWorkspacePolicy(
  organizationId: string,
): WorkspacePlanPolicy {
  return {
    organizationId,
    planName: "Agency Plan",
    monthlyPriceUsd: 0,
    status: "active",
    monthlyQuota: null,
    allowSharedAgencyKey: true,
    paymentLinkUrl: "",
    notes: "",
    updatedAt: new Date().toISOString(),
  };
}

export function currentBillingMonth(now = new Date()): string {
  return now.toISOString().slice(0, 7); // YYYY-MM
}

async function getKvNamespace(): Promise<KVNamespace | null> {
  const env = await getWorkersEnv();
  const kv = env && Reflect.get(env, "KV");
  if (
    kv &&
    typeof kv === "object" &&
    "get" in kv &&
    "put" in kv &&
    typeof kv.get === "function"
  ) {
    return kv as KVNamespace;
  }
  return null;
}

async function getVaultAesKey(): Promise<CryptoKey> {
  const configured =
    (await getOptionalEnvValue("STORAGE_SECRET_KEY")) ||
    (await getOptionalEnvValue("BETTER_AUTH_SECRET"));
  // A public deployment must never encrypt customer API keys with a key
  // that is printed in this source file.
  if (
    !configured &&
    getAuthMode(await getOptionalEnvValue("AUTH_MODE")) === "hosted"
  ) {
    throw new Error(
      "STORAGE_SECRET_KEY (or BETTER_AUTH_SECRET) must be set to store API keys.",
    );
  }
  const secret = configured || DEV_FALLBACK_KEY_MATERIAL;

  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret),
  );
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Encrypts a sensitive API secret with AES-256-GCM using the deployment secret. */
export async function encryptPortalSecret(plaintext: string): Promise<string> {
  const key = await getVaultAesKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv as Uint8Array<ArrayBuffer> },
      key,
      encoded as Uint8Array<ArrayBuffer>,
    ),
  );
  return `v1:${bytesToBase64(iv)}:${bytesToBase64(cipher)}`;
}

/** Decrypts a vault ciphertext created by {@link encryptPortalSecret}. */
export async function decryptPortalSecret(
  ciphertext: string,
): Promise<string | null> {
  if (!ciphertext.startsWith("v1:")) return null;
  const parts = ciphertext.split(":");
  if (parts.length !== 3) return null;
  try {
    const key = await getVaultAesKey();
    const iv = base64ToBytes(parts[1]!);
    const cipher = base64ToBytes(parts[2]!);
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as Uint8Array<ArrayBuffer> },
      key,
      cipher as Uint8Array<ArrayBuffer>,
    );
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

export function maskSecretHint(secret: string): string {
  const trimmed = secret.trim();
  return trimmed.length <= 4 ? "••••" : trimmed.slice(-4);
}

export async function getPortalBrandConfig(): Promise<PortalBrandConfig> {
  const kv = await getKvNamespace();
  if (!kv) return DEFAULT_PORTAL_BRAND;
  try {
    const raw = await kv.get(KV_BRAND_KEY);
    if (!raw) return DEFAULT_PORTAL_BRAND;
    const parsed = portalBrandSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_PORTAL_BRAND;
  } catch {
    return DEFAULT_PORTAL_BRAND;
  }
}

export async function savePortalBrandConfig(
  config: PortalBrandConfig,
): Promise<PortalBrandConfig> {
  const kv = await getKvNamespace();
  if (!kv) throw new Error("KV binding unavailable");
  const validated = portalBrandSchema.parse(config);
  await kv.put(KV_BRAND_KEY, JSON.stringify(validated));
  return validated;
}

export async function getAgencySharedDataforseoKey(): Promise<{
  apiKey: string | null;
  hint: string | null;
  source: "kv" | "env" | "none";
}> {
  const kv = await getKvNamespace();
  if (kv) {
    try {
      const raw = await kv.get(KV_AGENCY_DFSEO_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          encrypted?: string;
          hint?: string;
        };
        if (parsed.encrypted) {
          const decrypted = await decryptPortalSecret(parsed.encrypted);
          if (decrypted) {
            return {
              apiKey: decrypted,
              hint: parsed.hint ?? maskSecretHint(decrypted),
              source: "kv",
            };
          }
        }
      }
    } catch {
      // Fall back to env below
    }
  }
  const envKey = await getOptionalEnvValue("DATAFORSEO_API_KEY");
  if (envKey) {
    return { apiKey: envKey, hint: maskSecretHint(envKey), source: "env" };
  }
  return { apiKey: null, hint: null, source: "none" };
}

export async function setAgencySharedDataforseoKey(
  rawBase64Key: string | null,
): Promise<{ hasKey: boolean; hint: string | null }> {
  const kv = await getKvNamespace();
  if (!kv) throw new Error("KV binding unavailable");
  if (!rawBase64Key) {
    await kv.delete(KV_AGENCY_DFSEO_KEY);
    return { hasKey: false, hint: null };
  }
  const encrypted = await encryptPortalSecret(rawBase64Key);
  const hint = maskSecretHint(rawBase64Key);
  await kv.put(KV_AGENCY_DFSEO_KEY, JSON.stringify({ encrypted, hint }));
  return { hasKey: true, hint };
}

export async function getWorkspacePlanPolicy(
  organizationId: string,
): Promise<WorkspacePlanPolicy> {
  const kv = await getKvNamespace();
  if (!kv) return defaultWorkspacePolicy(organizationId);
  try {
    const raw = await kv.get(kvWorkspaceKey(organizationId));
    if (!raw) return defaultWorkspacePolicy(organizationId);
    const parsed = workspacePlanPolicySchema.safeParse(JSON.parse(raw));
    return parsed.success
      ? parsed.data
      : defaultWorkspacePolicy(organizationId);
  } catch {
    return defaultWorkspacePolicy(organizationId);
  }
}

export async function saveWorkspacePlanPolicy(
  policy: WorkspacePlanPolicy,
): Promise<WorkspacePlanPolicy> {
  const kv = await getKvNamespace();
  if (!kv) throw new Error("KV binding unavailable");
  const validated = workspacePlanPolicySchema.parse({
    ...policy,
    updatedAt: new Date().toISOString(),
  });
  await kv.put(
    kvWorkspaceKey(validated.organizationId),
    JSON.stringify(validated),
  );
  return validated;
}

export async function getSaasPlansConfig(): Promise<SaasPlanTier[]> {
  const kv = await getKvNamespace();
  if (!kv) return DEFAULT_SAAS_PLANS;
  try {
    const raw = await kv.get(KV_PLANS_KEY);
    if (!raw) return DEFAULT_SAAS_PLANS;
    const parsed = saasPlansListSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : DEFAULT_SAAS_PLANS;
  } catch {
    return DEFAULT_SAAS_PLANS;
  }
}

export async function saveSaasPlansConfig(
  plans: SaasPlanTier[],
): Promise<SaasPlanTier[]> {
  const kv = await getKvNamespace();
  if (!kv) throw new Error("KV binding unavailable");
  const validated = saasPlansListSchema.parse(plans);
  await kv.put(KV_PLANS_KEY, JSON.stringify(validated));
  return validated;
}

/**
 * Provisions a default Free / Trial policy the first time a self-serve customer
 * workspace is created, without overwriting an existing policy or BYO key.
 */
export async function ensureNewCustomerTrialPolicy(input: {
  organizationId: string;
  clientEmail?: string;
  clientName?: string;
}): Promise<WorkspacePlanPolicy | null> {
  const kv = await getKvNamespace();
  if (!kv) return null;
  const existingRaw = await kv.get(kvWorkspaceKey(input.organizationId));
  if (existingRaw) return null;

  const plans = await getSaasPlansConfig();
  const trialPlan = plans.find((plan) => plan.isDefaultTrial) ?? plans[0]!;
  return saveWorkspacePlanPolicy({
    organizationId: input.organizationId,
    clientName: input.clientName,
    clientEmail: input.clientEmail,
    planId: trialPlan.id,
    planName: trialPlan.name,
    monthlyPriceUsd: trialPlan.monthlyPriceUsd,
    status: trialPlan.monthlyPriceUsd === 0 ? "trial" : "active",
    monthlyQuota: trialPlan.monthlyQuota,
    allowSharedAgencyKey: trialPlan.allowSharedAgencyKey,
    paymentLinkUrl: trialPlan.paymentLinkUrl ?? "",
    notes: "Self-serve signup",
    updatedAt: new Date().toISOString(),
  });
}

export async function setWorkspaceByoDataforseoKey(
  organizationId: string,
  rawBase64Key: string | null,
): Promise<{ hasByoKey: boolean; hint: string | null }> {
  const existing = await getWorkspacePlanPolicy(organizationId);
  if (!rawBase64Key) {
    await saveWorkspacePlanPolicy({
      ...existing,
      encryptedDataforseoKey: undefined,
      dataforseoKeyHint: undefined,
    });
    return { hasByoKey: false, hint: null };
  }
  const encrypted = await encryptPortalSecret(rawBase64Key);
  const hint = maskSecretHint(rawBase64Key);
  await saveWorkspacePlanPolicy({
    ...existing,
    encryptedDataforseoKey: encrypted,
    dataforseoKeyHint: hint,
  });
  return { hasByoKey: true, hint };
}

export async function getWorkspaceByoDataforseoKey(
  organizationId: string,
): Promise<string | null> {
  const policy = await getWorkspacePlanPolicy(organizationId);
  if (!policy.encryptedDataforseoKey) return null;
  return decryptPortalSecret(policy.encryptedDataforseoKey);
}

export async function getWorkspaceMonthlyUsage(
  organizationId: string,
  month = currentBillingMonth(),
): Promise<{ usedCalls: number; lastCallAt: string | null }> {
  const kv = await getKvNamespace();
  if (!kv) return { usedCalls: 0, lastCallAt: null };
  try {
    const raw = await kv.get(kvUsageKey(organizationId, month));
    if (!raw) return { usedCalls: 0, lastCallAt: null };
    const parsed = JSON.parse(raw) as {
      usedCalls?: number;
      lastCallAt?: string | null;
    };
    return {
      usedCalls: typeof parsed.usedCalls === "number" ? parsed.usedCalls : 0,
      lastCallAt:
        typeof parsed.lastCallAt === "string" ? parsed.lastCallAt : null,
    };
  } catch {
    return { usedCalls: 0, lastCallAt: null };
  }
}

export async function incrementWorkspaceMonthlyUsage(
  organizationId: string,
  month = currentBillingMonth(),
): Promise<number> {
  const kv = await getKvNamespace();
  if (!kv) return 0;
  const cur = await getWorkspaceMonthlyUsage(organizationId, month);
  const nextCount = cur.usedCalls + 1;
  await kv.put(
    kvUsageKey(organizationId, month),
    JSON.stringify({
      usedCalls: nextCount,
      lastCallAt: new Date().toISOString(),
    }),
    { expirationTtl: 60 * 60 * 24 * 60 },
  );
  return nextCount;
}

/**
 * Checks whether the current user is the Platform Super Admin (the installation
 * founder or an email configured in `PLATFORM_ADMIN_EMAILS`). Never trusts
 * client-supplied organization owner roles alone, because clients are owners
 * or admins inside their own isolated client workspaces.
 */
export async function isPlatformSuperAdmin(args: {
  userId: string;
  userEmail: string;
  getFounderUserId: () => Promise<string | null>;
}): Promise<boolean> {
  const authMode = getAuthMode(await getOptionalEnvValue("AUTH_MODE"));
  if (authMode === "local_noauth" || authMode === "cloudflare_access") {
    return true;
  }

  const configuredEmails = await getOptionalEnvValue("PLATFORM_ADMIN_EMAILS");
  if (configuredEmails) {
    const allowlist = new Set(
      configuredEmails
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    );
    return allowlist.has(args.userEmail.trim().toLowerCase());
  }

  // Public sign-up: "the first account" is whoever registers first on a
  // fresh deployment, so hosted mode has no admin until the operator names
  // one in PLATFORM_ADMIN_EMAILS.
  if (authMode === "hosted") return false;

  const kv = await getKvNamespace();
  if (kv) {
    const cachedFounder = await kv.get(KV_FOUNDER_USER_KEY);
    if (cachedFounder) {
      return cachedFounder === args.userId;
    }
  }

  const founderId = await args.getFounderUserId();
  if (founderId && kv) {
    await kv.put(KV_FOUNDER_USER_KEY, founderId).catch(() => undefined);
  }
  return founderId !== null && founderId === args.userId;
}
