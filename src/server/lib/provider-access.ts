import {
  ConfigurationError,
  integrationFetch,
  integrationStatus,
} from "@every-app/sdk/server";
import { getAuthMode, isEveryAppAuthMode } from "@/lib/auth-mode";
import { AppError } from "@/server/lib/errors";
import { createTregDataforseoFetch } from "@/server/lib/dataforseo/treg";
import { gatewayCallFor } from "@/server/lib/gateway-attribution";
import { DATAFORSEO_NOT_SET_UP_MESSAGE } from "@/shared/gateway-setup-messages";
import {
  getOptionalEnvValue,
  getRequiredEnvValue,
  getWorkersEnv,
} from "@/server/lib/runtime-env";
import { workspaceLookupLimit } from "@/shared/portal";
import { getActiveProviderOrganizationId } from "@/server/lib/dataforseo/workspaceContext";
import {
  getAgencySharedDataforseoKey,
  getWorkspaceByoDataforseoKey,
  getWorkspacePlanPolicy,
} from "@/server/portal/workspaceVault";

// How OpenSEO reaches the APIs it calls with a key (DataForSEO, Context.dev).
// Self-hosters without a DataForSEO account can reach it through treg
// (dataforseo/treg.ts) with TREG_API_TOKEN.
// Every mode but one holds the keys itself. Behind an Every App gateway
// (AUTH_MODE=everyapp) the gateway holds them: calls go over the gateway's
// binding, which puts the key on them, so the deployment needs no key of its
// own (docs/maintainers/every-app.md). Each call says whose it is: the
// request's identity while serving one, else the organization the work is
// for (gateway-attribution.ts).

async function isBehindEveryAppGateway(): Promise<boolean> {
  return isEveryAppAuthMode(await getOptionalEnvValue("AUTH_MODE"));
}

async function gatewayEnv(): Promise<object> {
  return (await getWorkersEnv()) ?? {};
}

function withAuthorization(authorization: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(init?.headers);
    headers.set("Authorization", authorization);
    return fetch(input, { ...init, headers });
  };
}

/** The gateway capabilities OpenSEO calls through its fetch: its two API-key providers. */
type OpenSeoProvider = "dataforseo" | "context";

/**
 * The gateway's fetch for a capability, or null without its binding. Whose
 * call it is: gateway-attribution.ts.
 */
async function gatewayFetch(provider: OpenSeoProvider) {
  const env = await gatewayEnv();
  try {
    return integrationFetch({ env, provider, for: gatewayCallFor() });
  } catch (error) {
    // No gateway binding (and in local dev, no key in .dev.vars). A call that
    // says nobody's (AttributionError) is a bug, so it is thrown.
    if (error instanceof ConfigurationError) return null;
    throw error;
  }
}

/**
 * How many lookups a DataForSEO call spends: one per task it posts, so a batch
 * of 100 prompts isn't sold as one lookup. Reading a posted task's result and
 * the /appendix helpers are free at DataForSEO.
 */
function countLookups(input: RequestInfo | URL, init?: RequestInit): number {
  const url = input instanceof Request ? input.url : String(input);
  if (init?.method !== "POST" || url.includes("/v3/appendix/")) return 0;
  const tasks: unknown =
    typeof init.body === "string" ? JSON.parse(init.body) : null;
  return Array.isArray(tasks) ? tasks.length : 1;
}

/** A fetch that reaches DataForSEO authenticated, for this deployment / workspace. */
export async function getDataforseoFetch(options?: {
  /** Only set true for idempotent reads where a 5xx proves nothing was billed. */
  refundQuotaOn5xx?: boolean;
}): Promise<typeof fetch> {
  if (await isBehindEveryAppGateway()) {
    const providerFetch = await gatewayFetch("dataforseo");
    if (!providerFetch) {
      // Only local dev gets here (production always has the binding). The
      // thrown message is what a rank check stores and a tool answers with,
      // so it is the member's sentence; the developer's hint goes to the log.
      console.warn(
        "[openseo] no DataForSEO key: set DATAFORSEO_API_KEY in .dev.vars for local development",
      );
      throw new AppError(
        "DATAFORSEO_AUTH_FAILED",
        DATAFORSEO_NOT_SET_UP_MESSAGE,
      );
    }
    return providerFetch;
  }

  const activeOrgId = await getPortalWorkspaceId();
  if (activeOrgId) {
    const policy = await getWorkspacePlanPolicy(activeOrgId);
    if (policy.status === "paused") {
      throw new AppError(
        "PAYMENT_REQUIRED",
        "Workspace subscription is paused. Please contact your portal administrator or upgrade your plan.",
      );
    }

    if (policy.encryptedDataforseoKey) {
      const byoKey = await getWorkspaceByoDataforseoKey(activeOrgId);
      if (!byoKey) {
        // Fail closed instead of silently falling back to shared agency quota.
        throw new AppError(
          "DATAFORSEO_AUTH_FAILED",
          "Stored BYO search data key could not be decrypted. Re-save or remove it in Settings → Data & Keys.",
        );
      }
      // BYO credentials bill the customer's own provider account, not shared quota.
      return withAuthorization(`Basic ${byoKey}`);
    }

    if (policy.status === "past_due") {
      throw new AppError(
        "PAYMENT_REQUIRED",
        "Workspace subscription is past due. Update billing to resume shared data lookups.",
      );
    }

    if (!policy.allowSharedAgencyKey) {
      throw new AppError(
        "DATAFORSEO_AUTH_FAILED",
        "This workspace has no plan that includes live search data. Start one in Plans & Billing, or add your own search data provider key in Settings → Data & Keys.",
      );
    }

    const agency = await getAgencySharedDataforseoKey();
    const tregKey = agency.apiKey
      ? undefined
      : await getOptionalEnvValue("TREG_API_TOKEN");
    if (!agency.apiKey && !tregKey) {
      throw new AppError(
        "DATAFORSEO_AUTH_FAILED",
        "Missing DATAFORSEO_API_KEY or TREG_API_TOKEN.",
      );
    }

    // Loaded lazily so workers that never touch the database avoid importing @/db.
    const [{ AuthRepository }, { TenantPolicyRepository, billingMonthKey }] =
      await Promise.all([
        import("@/server/auth/repositories/AuthRepository"),
        import("@/server/platform/governance/TenantPolicyRepository"),
      ]);
    const limit =
      policy.monthlyQuota !== null
        ? workspaceLookupLimit(
            policy.monthlyQuota,
            await AuthRepository.countOrganizationMembers(activeOrgId),
          )
        : null;
    const innerFetch = agency.apiKey
      ? withAuthorization(`Basic ${agency.apiKey}`)
      : createTregDataforseoFetch(tregKey!);
    const refundQuotaOn5xx = options?.refundQuotaOn5xx === true;

    // Consume the call's lookups right when each HTTP attempt begins (never
    // before a pre-flight abort), and refund at most those on non-abort network
    // failures or idempotent 5xx responses so retries are never free and never
    // over-refund prior calls.
    return async (input, init) => {
      init?.signal?.throwIfAborted();
      const units = countLookups(input, init);
      if (units === 0) return innerFetch(input, init);
      const month = billingMonthKey();
      const quota = await TenantPolicyRepository.consumeMonthlyQuotaAtomically({
        organizationId: activeOrgId,
        limit,
        units,
        month,
      });
      if (!quota.allowed) {
        throw new AppError(
          "INSUFFICIENT_CREDITS",
          "Monthly workspace request quota reached. Upgrade your plan or add your own search data provider key.",
        );
      }
      try {
        const response = await innerFetch(input, init);
        // 402 is our own empty provider balance: nothing ran, nothing was billed.
        if (
          response.status === 402 ||
          (refundQuotaOn5xx && response.status >= 500)
        ) {
          await TenantPolicyRepository.releaseMonthlyQuotaAtomically({
            organizationId: activeOrgId,
            units,
            month,
          }).catch(() => undefined);
        }
        return response;
      } catch (error) {
        if (error instanceof TypeError) {
          await TenantPolicyRepository.releaseMonthlyQuotaAtomically({
            organizationId: activeOrgId,
            units,
            month,
          }).catch(() => undefined);
        }
        throw error;
      }
    };
  }

  // A key saved in the portal settings wins; otherwise the deployment's own.
  const agency = await getAgencySharedDataforseoKey();
  if (agency.source === "kv" && agency.apiKey) {
    return withAuthorization(`Basic ${agency.apiKey}`);
  }
  if (!(await getOptionalEnvValue("DATAFORSEO_API_KEY"))) {
    // No DataForSEO account of its own: buy the calls through treg instead.
    const tregKey = await getOptionalEnvValue("TREG_API_TOKEN");
    if (tregKey) return createTregDataforseoFetch(tregKey);
  }
  const apiKey = await getRequiredEnvValue("DATAFORSEO_API_KEY");
  return withAuthorization(`Basic ${apiKey}`);
}

/** A fetch that reaches Context.dev authenticated, or null without a key. */
export async function getContextFetch(): Promise<typeof fetch | null> {
  if (await isBehindEveryAppGateway()) return gatewayFetch("context");
  const apiKey = await getOptionalEnvValue("CONTEXT_API_KEY");
  return apiKey ? withAuthorization(`Bearer ${apiKey}`) : null;
}

const KEY_ENV: Record<OpenSeoProvider, string> = {
  dataforseo: "DATAFORSEO_API_KEY",
  context: "CONTEXT_API_KEY",
};

/**
 * Whether calls to the provider would go through, without making one. The
 * gateway answers this for no organization in particular, so it needs none.
 */
export async function hasProviderAccess(
  provider: OpenSeoProvider,
): Promise<boolean> {
  if (await isBehindEveryAppGateway()) {
    const status = await integrationStatus({
      env: await gatewayEnv(),
      provider,
    });
    return status.ready;
  }
  if (provider === "dataforseo") {
    const activeOrgId = await getPortalWorkspaceId();
    if (activeOrgId) {
      const policy = await getWorkspacePlanPolicy(activeOrgId);
      if (policy.status === "paused") return false;
      if (await getWorkspaceByoDataforseoKey(activeOrgId)) return true;
      if (!policy.allowSharedAgencyKey) return false;
    }
    const agency = await getAgencySharedDataforseoKey();
    if (agency.apiKey) return true;
    return Boolean(await getOptionalEnvValue("TREG_API_TOKEN"));
  }
  return Boolean(await getOptionalEnvValue(KEY_ENV[provider]));
}

export function hasDataforseoAccess(): Promise<boolean> {
  return hasProviderAccess("dataforseo");
}

// The portal's per-workspace keys and quotas are for self-hosted agency
// deployments. Hosted deployments bill every workspace through Autumn, so
// the portal policy (which starts without paid data) must not block a
// paying customer there.
async function getPortalWorkspaceId() {
  const authMode = getAuthMode(await getOptionalEnvValue("AUTH_MODE"));
  return authMode === "hosted" ? null : getActiveProviderOrganizationId();
}
