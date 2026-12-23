/* eslint-disable max-lines -- the portal store: brand, plans, workspace policies, usage and the key vault */
import { z } from "zod";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { getAuthMode } from "@/lib/auth-mode";
import {
  DEFAULT_PORTAL_BRAND,
  DEFAULT_SAAS_PLANS,
  portalBrandSchema,
  saasPlansListSchema,
  workspaceStatusSchema,
  type PortalBrandConfig,
  type SaasPlanTier,
} from "@/shared/portal";

export {
  DEFAULT_PORTAL_BRAND,
  DEFAULT_SAAS_PLANS,
  portalBrandSchema,
  saasPlansListSchema,
  workspaceStatusSchema,
  type PortalBrandConfig,
};

const KV_BRAND_KEY = "portal:brand:v1";
const KV_PLANS_KEY = "portal:saas-plans:v1";
const KV_AGENCY_DFSEO_KEY = "portal:agency-dataforseo-key:v1";
const KV_FOUNDER_USER_KEY = "portal:founder-user-id:v1";
const kvWorkspaceKey = (orgId: string) => `portal:workspace:${orgId}:v1`;

const DEV_FALLBACK_KEY_MATERIAL = "openseo-local-dev-vault-key-change-in-prod";

export const workspacePlanPolicySchema = z.object({
  organizationId: z.string().min(1),
  clientName: z.string().trim().max(120).optional(),
  clientEmail: z.string().trim().max(200).optional(),
  planId: z.string().trim().max(40).optional(),
  planName: z.string().trim().min(1).max(60).default("Agency Client"),
  pricePerUserEur: z.number().min(0).max(100_000).default(0),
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
  dataforseoKeyId: z.string().optional(),
  dataforseoKeyHint: z.string().optional(),
});

export type WorkspacePlanPolicy = z.infer<typeof workspacePlanPolicySchema>;

export function defaultWorkspacePolicy(
  organizationId: string,
): WorkspacePlanPolicy {
  return {
    organizationId,
    planName: "Agency Plan",
    pricePerUserEur: 0,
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

function isKvNamespace(value: unknown): value is KVNamespace {
  return (
    typeof value === "object" &&
    value !== null &&
    "get" in value &&
    "put" in value &&
    typeof value.get === "function"
  );
}

// Imported lazily and tolerated when absent (Node scripts, unit tests that
// don't mock the Workers runtime): no KV simply means no portal settings.
async function getKvNamespace(): Promise<KVNamespace | null> {
  try {
    const { env } = await import("cloudflare:workers");
    const kv: unknown = Reflect.get(env, "KV");
    return isKvNamespace(kv) ? kv : null;
  } catch {
    return null;
  }
}

// Stored JSON is parsed, not trusted: a malformed value reads as empty.
const storedSecretSchema = z.object({
  encrypted: z.string().optional(),
  hint: z.string().optional(),
});
function parseStored<T>(schema: z.ZodType<T>, raw: string): T | null {
  try {
    const result = schema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

const MIN_VAULT_SECRET_LENGTH = 32;
const DEFAULT_VAULT_KEY_ID = "k1";
const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;

function assertValidKeyId(keyId: string, envName: string): string {
  if (!KEY_ID_PATTERN.test(keyId)) {
    throw new Error(
      `${envName} must match /^[A-Za-z0-9_-]{1,32}$/ (got invalid characters or length).`,
    );
  }
  return keyId;
}

async function resolveVaultKeyRing(): Promise<{
  active: { keyId: string; secret: string };
  all: Map<string, string>;
}> {
  const configured = (
    (await getOptionalEnvValue("STORAGE_SECRET_KEY")) ||
    (await getOptionalEnvValue("BETTER_AUTH_SECRET"))
  )?.trim();
  // Never encrypt customer API keys with the source-printed dev key outside
  // explicit local_noauth development mode (unset/typo AUTH_MODE defaults to
  // cloudflare_access and therefore fails closed here too).
  const authMode = getAuthMode(await getOptionalEnvValue("AUTH_MODE"));
  if (
    authMode !== "local_noauth" &&
    (!configured || configured.length < MIN_VAULT_SECRET_LENGTH)
  ) {
    throw new Error(
      `STORAGE_SECRET_KEY (or BETTER_AUTH_SECRET) of at least ${MIN_VAULT_SECRET_LENGTH} characters must be set to store API keys.`,
    );
  }
  const activeSecret = configured || DEV_FALLBACK_KEY_MATERIAL;
  const activeKeyId = assertValidKeyId(
    (await getOptionalEnvValue("STORAGE_SECRET_KEY_ID"))?.trim() ||
      DEFAULT_VAULT_KEY_ID,
    "STORAGE_SECRET_KEY_ID",
  );
  const ring = new Map<string, string>([[activeKeyId, activeSecret]]);
  const previousSecret = (
    await getOptionalEnvValue("STORAGE_SECRET_PREVIOUS_KEY")
  )?.trim();
  if (previousSecret) {
    if (previousSecret.length < MIN_VAULT_SECRET_LENGTH) {
      throw new Error(
        `STORAGE_SECRET_PREVIOUS_KEY must be at least ${MIN_VAULT_SECRET_LENGTH} characters when set.`,
      );
    }
    const previousKeyId = assertValidKeyId(
      (await getOptionalEnvValue("STORAGE_SECRET_PREVIOUS_KEY_ID"))?.trim() ||
        "prev",
      "STORAGE_SECRET_PREVIOUS_KEY_ID",
    );
    if (ring.has(previousKeyId)) {
      throw new Error(
        `STORAGE_SECRET_PREVIOUS_KEY_ID ("${previousKeyId}") must differ from STORAGE_SECRET_KEY_ID.`,
      );
    }
    ring.set(previousKeyId, previousSecret);
  }
  return { active: { keyId: activeKeyId, secret: activeSecret }, all: ring };
}

async function deriveLegacyAesKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret),
  );
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, [
    "encrypt",
    "decrypt",
  ]);
}

async function deriveHkdfAesKey(
  secret: string,
  salt: Uint8Array<ArrayBuffer>,
  keyId: string,
): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    "HKDF",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt,
      info: new TextEncoder().encode(`openseo-vault-v2:${keyId}`),
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/** Encrypts a sensitive API secret with HKDF-SHA256 + AES-256-GCM and a key rotation ID. */
export async function encryptPortalSecret(plaintext: string): Promise<string> {
  const { active } = await resolveVaultKeyRing();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveHkdfAesKey(active.secret, salt, active.keyId);
  const encoded = new TextEncoder().encode(plaintext);
  const aad = new TextEncoder().encode(`v2:${active.keyId}`);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: aad },
      key,
      encoded,
    ),
  );
  return `v2:${active.keyId}:${bytesToBase64(salt)}:${bytesToBase64(iv)}:${bytesToBase64(cipher)}`;
}

/** Decrypts a vault ciphertext created by {@link encryptPortalSecret} (supports v2 HKDF and legacy v1). */
export async function decryptPortalSecret(
  ciphertext: string,
): Promise<string | null> {
  const parts = ciphertext.split(":");
  if (parts[0] === "v2") {
    const [, keyId, saltB64, ivB64, cipherB64, ...rest] = parts;
    if (
      !keyId ||
      !KEY_ID_PATTERN.test(keyId) ||
      !saltB64 ||
      !ivB64 ||
      !cipherB64 ||
      rest.length > 0
    ) {
      return null;
    }
    const { all } = await resolveVaultKeyRing();
    const secret = all.get(keyId);
    if (!secret) return null;
    try {
      const salt = base64ToBytes(saltB64);
      const iv = base64ToBytes(ivB64);
      if (salt.length !== 16 || iv.length !== 12) return null;
      const key = await deriveHkdfAesKey(secret, salt, keyId);
      const aad = new TextEncoder().encode(`v2:${keyId}`);
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv, additionalData: aad },
        key,
        base64ToBytes(cipherB64),
      );
      return new TextDecoder().decode(plain);
    } catch {
      return null;
    }
  }
  if (!ciphertext.startsWith("v1:")) return null;
  const [, ivB64, cipherB64, ...rest] = parts;
  if (!ivB64 || !cipherB64 || rest.length > 0) return null;
  const { all } = await resolveVaultKeyRing();
  for (const secret of all.values()) {
    try {
      const iv = base64ToBytes(ivB64);
      if (iv.length !== 12) return null;
      const key = await deriveLegacyAesKey(secret);
      const plain = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv },
        key,
        base64ToBytes(cipherB64),
      );
      return new TextDecoder().decode(plain);
    } catch {
      // Try previous rotated secret if configured.
    }
  }
  return null;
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
      const parsed = raw ? parseStored(storedSecretSchema, raw) : null;
      const decrypted = parsed?.encrypted
        ? await decryptPortalSecret(parsed.encrypted)
        : null;
      if (decrypted) {
        return {
          apiKey: decrypted,
          hint: parsed?.hint ?? maskSecretHint(decrypted),
          source: "kv",
        };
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
  // Best-effort dual-write into relational tenant_policies so /v1/* and
  // account credits enforce paused/past_due status and real monthly quotas.
  try {
    const { TenantPolicyRepository } =
      await import("@/server/platform/governance/TenantPolicyRepository");
    if (typeof TenantPolicyRepository.upsertPolicy === "function") {
      await TenantPolicyRepository.upsertPolicy({
        organizationId: validated.organizationId,
        clientName: validated.clientName || null,
        clientEmail: validated.clientEmail || null,
        planId: validated.planId || null,
        planName: validated.planName,
        pricePerUserEur: validated.pricePerUserEur,
        status: validated.status,
        monthlyQuota: validated.monthlyQuota,
        allowSharedAgencyKey: validated.allowSharedAgencyKey,
        paymentLinkUrl: validated.paymentLinkUrl,
        notes: validated.notes,
        pendingUpgradePlanId: validated.pendingUpgradePlanId ?? null,
        pendingUpgradePlanName: validated.pendingUpgradePlanName ?? null,
        pendingUpgradeRequestedAt: validated.pendingUpgradeRequestedAt ?? null,
        encryptedDataforseoKey: validated.encryptedDataforseoKey ?? null,
        dataforseoKeyId: validated.dataforseoKeyId ?? null,
        dataforseoKeyHint: validated.dataforseoKeyHint ?? null,
      });
    }
  } catch (error) {
    console.warn("[workspaceVault] tenant_policies sync skipped:", error);
  }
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
 * Provisions the default (no plan yet) policy the first time a self-serve customer
 * workspace is created, without overwriting an existing policy or BYO key.
 */
export async function ensureNewCustomerPolicy(input: {
  organizationId: string;
  clientEmail?: string;
  clientName?: string;
}): Promise<WorkspacePlanPolicy | null> {
  const kv = await getKvNamespace();
  if (!kv) return null;
  const existingRaw = await kv.get(kvWorkspaceKey(input.organizationId));
  if (existingRaw) return null;

  const plans = await getSaasPlansConfig();
  const defaultPlan = plans.find((plan) => plan.isDefaultTrial) ?? plans[0];
  return saveWorkspacePlanPolicy({
    organizationId: input.organizationId,
    clientName: input.clientName,
    clientEmail: input.clientEmail,
    planId: defaultPlan.id,
    planName: defaultPlan.name,
    pricePerUserEur: defaultPlan.pricePerUserEur,
    status: defaultPlan.pricePerUserEur === 0 ? "trial" : "active",
    monthlyQuota: defaultPlan.monthlyQuota,
    allowSharedAgencyKey: defaultPlan.allowSharedAgencyKey,
    paymentLinkUrl: defaultPlan.paymentLinkUrl ?? "",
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
