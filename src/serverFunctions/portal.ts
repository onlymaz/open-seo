/* eslint-disable max-lines -- every portal server function */
import { createServerFn } from "@tanstack/react-start";
import { TEAM_PLAN_SEAT_PRICE_EUR, teamPlanSeatCount } from "@/shared/billing";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { getHostedBaseUrl } from "@/lib/auth";
import { getAuthMode } from "@/lib/auth-mode";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { AppError } from "@/server/lib/errors";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { getPublicOrigin } from "@/server/mcp/public-origin";
import {
  currentBillingMonth,
  getAgencySharedDataforseoKey,
  getPortalBrandConfig,
  getSaasPlansConfig,
  getWorkspaceByoDataforseoKey,
  getWorkspaceMonthlyUsage,
  getWorkspacePlanPolicy,
  isPlatformSuperAdmin,
  portalBrandSchema,
  saasPlansListSchema,
  savePortalBrandConfig,
  saveSaasPlansConfig,
  saveWorkspacePlanPolicy,
  setAgencySharedDataforseoKey,
  setWorkspaceByoDataforseoKey,
  workspaceStatusSchema,
  type PortalBrandConfig,
  type WorkspacePlanPolicy,
} from "@/server/portal/workspaceVault";
import { requireAuthenticatedContext } from "@/serverFunctions/middleware";

// DataForSEO's /appendix/user_data reply, the fields the key check reads.
const userDataResponseSchema = z.object({
  status_code: z.number().optional(),
  status_message: z.string().optional(),
  tasks: z
    .array(
      z.object({
        status_code: z.number().optional(),
        status_message: z.string().optional(),
        result: z
          .array(
            z.object({
              login: z.string().optional(),
              money: z.object({ balance: z.number().optional() }).optional(),
            }),
          )
          .nullable()
          .optional(),
      }),
    )
    .optional(),
});
const DATAFORSEO_USER_DATA_URL =
  "https://api.dataforseo.com/v3/appendix/user_data";

function encodeBasicCredentials(login: string, apiPassword: string): string {
  const cleanLogin = login.trim();
  const cleanPassword = apiPassword.trim();
  if (!cleanLogin || !cleanPassword) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Both DataForSEO login and API password are required.",
    );
  }
  if (cleanLogin.includes(":")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "DataForSEO login cannot contain a colon.",
    );
  }
  return btoa(`${cleanLogin}:${cleanPassword}`);
}

function validateOptionalHttpUrl(url: string | undefined): string {
  const trimmed = url?.trim() ?? "";
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new AppError(
        "VALIDATION_ERROR",
        "URL must begin with http:// or https://.",
      );
    }
    return trimmed;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      "VALIDATION_ERROR",
      "Enter a valid http:// or https:// URL.",
    );
  }
}

function resolvePortalBaseUrl(brand: PortalBrandConfig): string {
  const configured = brand.portalUrl.trim().replace(/\/+$/, "");
  if (configured) return configured;
  try {
    const requestOrigin = getPublicOrigin(getRequest()).replace(/\/+$/, "");
    if (requestOrigin) return requestOrigin;
  } catch {
    // Fall through to hosted base URL when outside an active request header scope.
  }
  return getHostedBaseUrl().replace(/\/+$/, "");
}

async function assertPlatformSuperAdmin(context: {
  userId: string;
  userEmail: string;
}) {
  const allowed = await isPlatformSuperAdmin({
    userId: context.userId,
    userEmail: context.userEmail,
    getFounderUserId: AuthRepository.getFounderUserId,
  });
  if (!allowed) {
    throw new AppError(
      "FORBIDDEN",
      "Only the platform administrator can manage portal clients and branding.",
    );
  }
}

function sanitizePolicy(
  policy: WorkspacePlanPolicy,
): Omit<WorkspacePlanPolicy, "encryptedDataforseoKey"> {
  const { encryptedDataforseoKey: _secret, ...rest } = policy;
  return rest;
}

type DataforseoBalanceCheckResult = {
  valid: boolean;
  balanceUsd: number | null;
  login: string | null;
  message: string;
};

async function testDataforseoCredentials(
  rawBase64Key: string,
): Promise<DataforseoBalanceCheckResult> {
  try {
    const res = await fetch(DATAFORSEO_USER_DATA_URL, {
      method: "GET",
      headers: {
        Authorization: `Basic ${rawBase64Key}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      return {
        valid: false,
        balanceUsd: null,
        login: null,
        message:
          res.status === 401
            ? "DataForSEO rejected these credentials (401 Unauthorized)."
            : `DataForSEO returned HTTP ${res.status}.`,
      };
    }

    const parsedPayload = userDataResponseSchema.safeParse(await res.json());
    if (!parsedPayload.success) {
      return {
        valid: false,
        balanceUsd: null,
        login: null,
        message: "DataForSEO returned an unexpected response.",
      };
    }
    const payload = parsedPayload.data;

    const task = payload.tasks?.[0];
    const result = task?.result?.[0];
    const balance = result?.money?.balance;
    const ok =
      (payload.status_code ?? 20000) === 20000 &&
      (task?.status_code ?? 20000) === 20000;

    if (!ok) {
      return {
        valid: false,
        balanceUsd: typeof balance === "number" ? balance : null,
        login: result?.login ?? null,
        message:
          task?.status_message ||
          payload.status_message ||
          "DataForSEO returned an error status.",
      };
    }

    const formattedBalance =
      typeof balance === "number" ? `$${balance.toFixed(2)}` : "verified";

    return {
      valid: true,
      balanceUsd: typeof balance === "number" ? balance : null,
      login: result?.login ?? null,
      message:
        typeof balance === "number" && balance <= 0
          ? `Connected (${result?.login ?? "account"}), but DataForSEO balance is ${formattedBalance}. Top up credits to run live API queries.`
          : `Connected (${result?.login ?? "account"}) — Balance: ${formattedBalance}`,
    };
  } catch (error) {
    return {
      valid: false,
      balanceUsd: null,
      login: null,
      message:
        error instanceof Error
          ? `Connection failed: ${error.message}`
          : "Connection failed.",
    };
  }
}

export const getPortalBrand = createServerFn({ method: "GET" }).handler(
  async () => getPortalBrandConfig(),
);

export const getWorkspaceProviderSummary = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedContext)
  .handler(async ({ context }) => {
    const [isSuperAdmin, policy, usage, agency, tregToken, rawAuthMode] =
      await Promise.all([
        isPlatformSuperAdmin({
          userId: context.userId,
          userEmail: context.userEmail,
          getFounderUserId: AuthRepository.getFounderUserId,
        }),
        getWorkspacePlanPolicy(context.organizationId),
        getWorkspaceMonthlyUsage(context.organizationId),
        getAgencySharedDataforseoKey(),
        getOptionalEnvValue("TREG_API_TOKEN"),
        getOptionalEnvValue("AUTH_MODE"),
      ]);

    const authMode = getAuthMode(rawAuthMode);
    const hasAgencySharedKey = Boolean(agency.apiKey) || Boolean(tregToken);
    const hasByoDataforseoKey = Boolean(policy.encryptedDataforseoKey);
    const quotaReached =
      policy.monthlyQuota !== null && usage.usedCalls >= policy.monthlyQuota;

    let effectiveMode:
      | "paused"
      | "byo"
      | "agency_shared"
      | "quota_exceeded"
      | "free_mode" = "free_mode";
    if (policy.status === "paused") {
      effectiveMode = "paused";
    } else if (hasByoDataforseoKey) {
      effectiveMode = "byo";
    } else if (policy.allowSharedAgencyKey && hasAgencySharedKey) {
      effectiveMode = quotaReached ? "quota_exceeded" : "agency_shared";
    }

    return {
      organizationId: context.organizationId,
      isSuperAdmin,
      authMode,
      currentBillingMonth: currentBillingMonth(),
      planId: policy.planId ?? null,
      planName: policy.planName,
      pricePerUserEur: policy.pricePerUserEur,
      status: policy.status,
      monthlyQuota: policy.monthlyQuota,
      usedCalls: usage.usedCalls,
      lastCallAt: usage.lastCallAt,
      allowSharedAgencyKey: policy.allowSharedAgencyKey,
      paymentLinkUrl: policy.paymentLinkUrl ?? "",
      pendingUpgradePlanId: policy.pendingUpgradePlanId ?? null,
      pendingUpgradePlanName: policy.pendingUpgradePlanName ?? null,
      pendingUpgradeRequestedAt: policy.pendingUpgradeRequestedAt ?? null,
      hasByoDataforseoKey,
      byoKeyHint: policy.dataforseoKeyHint ?? null,
      hasAgencySharedKey,
      effectiveMode,
    };
  });

const dataforseoKeyMutationSchema = z.object({
  action: z.enum(["save", "clear"]),
  login: z.string().trim().max(200).optional(),
  apiPassword: z.string().trim().max(200).optional(),
});

export const saveWorkspaceDataforseoKey = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(dataforseoKeyMutationSchema)
  .handler(async ({ data, context }) => {
    if (data.action === "clear") {
      return setWorkspaceByoDataforseoKey(context.organizationId, null);
    }
    const encoded = encodeBasicCredentials(
      data.login ?? "",
      data.apiPassword ?? "",
    );
    return setWorkspaceByoDataforseoKey(context.organizationId, encoded);
  });

export const testWorkspaceDataforseoConnection = createServerFn({
  method: "POST",
})
  .middleware(requireAuthenticatedContext)
  .validator(
    z.object({
      target: z.enum(["workspace_byo", "agency_shared"]),
    }),
  )
  .handler(async ({ data, context }) => {
    if (data.target === "agency_shared") {
      await assertPlatformSuperAdmin(context);
      const agency = await getAgencySharedDataforseoKey();
      if (!agency.apiKey) {
        return {
          valid: false,
          balanceUsd: null,
          login: null,
          message: "No Agency DataForSEO key is configured yet.",
        } satisfies DataforseoBalanceCheckResult;
      }
      return testDataforseoCredentials(agency.apiKey);
    }

    const byoKey = await getWorkspaceByoDataforseoKey(context.organizationId);
    if (!byoKey) {
      return {
        valid: false,
        balanceUsd: null,
        login: null,
        message: "No workspace DataForSEO key is saved yet.",
      } satisfies DataforseoBalanceCheckResult;
    }
    return testDataforseoCredentials(byoKey);
  });

export const updatePortalBrand = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(portalBrandSchema)
  .handler(async ({ data, context }) => {
    await assertPlatformSuperAdmin(context);
    const portalUrl = validateOptionalHttpUrl(data.portalUrl);
    return savePortalBrandConfig({
      ...data,
      portalUrl,
    });
  });

export const getAgencyPortalOverview = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedContext)
  .handler(async ({ context }) => {
    await assertPlatformSuperAdmin(context);

    const billingMonth = currentBillingMonth();
    const [brand, plans, agency, tregToken, rawAuthMode, orgs] =
      await Promise.all([
        getPortalBrandConfig(),
        getSaasPlansConfig(),
        getAgencySharedDataforseoKey(),
        getOptionalEnvValue("TREG_API_TOKEN"),
        getOptionalEnvValue("AUTH_MODE"),
        AuthRepository.listAllOrganizationsSummary(),
      ]);

    const baseUrl = resolvePortalBaseUrl(brand);
    const workspaces = await Promise.all(
      orgs.map(async (org) => {
        const [policy, usage] = await Promise.all([
          getWorkspacePlanPolicy(org.id),
          getWorkspaceMonthlyUsage(org.id, billingMonth),
        ]);
        const pendingInviteUrl = org.pendingInvitationId
          ? `${baseUrl}/accept-invitation/${org.pendingInvitationId}`
          : null;

        return {
          id: org.id,
          name: org.name,
          slug: org.slug,
          createdAt: org.createdAt.toISOString(),
          memberCount: org.memberCount,
          projectCount: org.projectCount,
          isCurrentWorkspace: org.id === context.organizationId,
          ...sanitizePolicy(policy),
          clientEmail: policy.clientEmail || org.pendingInvitationEmail || "",
          usedCalls: usage.usedCalls,
          lastCallAt: usage.lastCallAt,
          hasByoDataforseoKey: Boolean(policy.encryptedDataforseoKey),
          byoKeyHint: policy.dataforseoKeyHint ?? null,
          pendingInvitationId: org.pendingInvitationId,
          pendingInvitationEmail: org.pendingInvitationEmail,
          pendingInviteUrl,
          pendingInvitationExpiresAt: org.pendingInvitationExpiresAt
            ? org.pendingInvitationExpiresAt.toISOString()
            : null,
        };
      }),
    );

    const totalMrrEur = workspaces.reduce(
      (sum, ws) =>
        ws.status === "active" && ws.pricePerUserEur > 0
          ? sum + ws.pricePerUserEur * teamPlanSeatCount(ws.memberCount)
          : sum,
      0,
    );
    const activePaidCount = workspaces.filter(
      (ws) => ws.status === "active" && ws.pricePerUserEur > 0,
    ).length;
    const trialCount = workspaces.filter((ws) => ws.status === "trial").length;
    const pausedCount = workspaces.filter(
      (ws) => ws.status === "paused",
    ).length;
    const totalMonthlyCalls = workspaces.reduce(
      (sum, ws) => sum + ws.usedCalls,
      0,
    );
    const pendingUpgradeCount = workspaces.filter((ws) =>
      Boolean(ws.pendingUpgradePlanId),
    ).length;

    return {
      authMode: getAuthMode(rawAuthMode),
      brand,
      plans,
      metrics: {
        totalMrrEur,
        activePaidCount,
        trialCount,
        pausedCount,
        totalMonthlyCalls,
        pendingUpgradeCount,
      },
      baseUrl,
      currentBillingMonth: billingMonth,
      hasAgencyKey: Boolean(agency.apiKey),
      agencyKeyHint: agency.hint,
      agencyKeySource: agency.source,
      hasTregFallback: Boolean(tregToken),
      workspaces,
    };
  });

export const saveAgencySharedDataforseoKey = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(dataforseoKeyMutationSchema)
  .handler(async ({ data, context }) => {
    await assertPlatformSuperAdmin(context);
    if (data.action === "clear") {
      return setAgencySharedDataforseoKey(null);
    }
    const encoded = encodeBasicCredentials(
      data.login ?? "",
      data.apiPassword ?? "",
    );
    return setAgencySharedDataforseoKey(encoded);
  });

export const createClientWorkspace = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(
    z.object({
      name: z.string().trim().min(1).max(80),
      clientEmail: z.string().trim().email().max(200),
      planName: z.string().trim().min(1).max(60).default("Agency Client"),
      pricePerUserEur: z
        .number()
        .min(0)
        .max(100_000)
        .default(TEAM_PLAN_SEAT_PRICE_EUR),
      monthlyQuota: z.number().int().positive().nullable().default(1000),
      allowSharedAgencyKey: z.boolean().default(true),
      paymentLinkUrl: z.string().trim().max(500).optional().default(""),
      notes: z.string().trim().max(500).optional().default(""),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertPlatformSuperAdmin(context);
    const paymentLinkUrl = validateOptionalHttpUrl(data.paymentLinkUrl);
    const brand = await getPortalBrandConfig();

    const created =
      await AuthRepository.createIsolatedClientWorkspaceWithInvite({
        name: data.name,
        clientEmail: data.clientEmail,
        inviterUserId: context.userId,
      });

    await saveWorkspacePlanPolicy({
      organizationId: created.organizationId,
      clientName: created.organizationName,
      clientEmail: created.clientEmail,
      planName: data.planName,
      pricePerUserEur: data.pricePerUserEur,
      status: "active",
      monthlyQuota: data.monthlyQuota,
      allowSharedAgencyKey: data.allowSharedAgencyKey,
      paymentLinkUrl,
      notes: data.notes,
      updatedAt: new Date().toISOString(),
    });

    const baseUrl = resolvePortalBaseUrl(brand);
    return {
      ...created,
      expiresAt: created.expiresAt.toISOString(),
      inviteUrl: `${baseUrl}/accept-invitation/${created.invitationId}`,
    };
  });

export const updateClientWorkspacePolicy = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(
    z.object({
      organizationId: z.string().min(1),
      planId: z.string().trim().max(40).optional(),
      planName: z.string().trim().min(1).max(60),
      pricePerUserEur: z.number().min(0).max(100_000),
      status: workspaceStatusSchema,
      monthlyQuota: z.number().int().positive().nullable(),
      allowSharedAgencyKey: z.boolean(),
      paymentLinkUrl: z.string().trim().max(500).optional().default(""),
      notes: z.string().trim().max(500).optional().default(""),
      clientEmail: z.string().trim().max(200).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertPlatformSuperAdmin(context);
    const paymentLinkUrl = validateOptionalHttpUrl(data.paymentLinkUrl);
    const existing = await getWorkspacePlanPolicy(data.organizationId);

    const saved = await saveWorkspacePlanPolicy({
      ...existing,
      organizationId: data.organizationId,
      planId: data.planId ?? existing.planId,
      planName: data.planName,
      pricePerUserEur: data.pricePerUserEur,
      status: data.status,
      monthlyQuota: data.monthlyQuota,
      allowSharedAgencyKey: data.allowSharedAgencyKey,
      paymentLinkUrl,
      notes: data.notes,
      clientEmail: data.clientEmail ?? existing.clientEmail,
      pendingUpgradePlanId: undefined,
      pendingUpgradePlanName: undefined,
      pendingUpgradeRequestedAt: undefined,
    });

    return sanitizePolicy(saved);
  });

export const getCustomerPlans = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedContext)
  .handler(async () => {
    const plans = await getSaasPlansConfig();
    return { plans };
  });

export const requestWorkspacePlanUpgrade = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(z.object({ planId: z.string().min(1).max(40) }))
  .handler(async ({ data, context }) => {
    const [plans, existing] = await Promise.all([
      getSaasPlansConfig(),
      getWorkspacePlanPolicy(context.organizationId),
    ]);

    const targetPlan = plans.find((plan) => plan.id === data.planId);
    if (!targetPlan) {
      throw new AppError("NOT_FOUND", "Selected plan was not found.");
    }

    if (targetPlan.pricePerUserEur === 0 && existing.status !== "paused") {
      const updated = await saveWorkspacePlanPolicy({
        ...existing,
        planId: targetPlan.id,
        planName: targetPlan.name,
        pricePerUserEur: 0,
        status: "trial",
        monthlyQuota: targetPlan.monthlyQuota,
        allowSharedAgencyKey: targetPlan.allowSharedAgencyKey,
        paymentLinkUrl: targetPlan.paymentLinkUrl ?? existing.paymentLinkUrl,
        pendingUpgradePlanId: undefined,
        pendingUpgradePlanName: undefined,
        pendingUpgradeRequestedAt: undefined,
      });
      return {
        outcome: "activated" as const,
        policy: sanitizePolicy(updated),
        paymentLinkUrl: updated.paymentLinkUrl ?? "",
      };
    }

    const updated = await saveWorkspacePlanPolicy({
      ...existing,
      pendingUpgradePlanId: targetPlan.id,
      pendingUpgradePlanName: targetPlan.name,
      pendingUpgradeRequestedAt: new Date().toISOString(),
    });

    return {
      outcome: "requested" as const,
      policy: sanitizePolicy(updated),
      paymentLinkUrl:
        targetPlan.paymentLinkUrl?.trim() || existing.paymentLinkUrl || "",
    };
  });

export const updateSaasPlans = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(z.object({ plans: saasPlansListSchema }))
  .handler(async ({ data, context }) => {
    await assertPlatformSuperAdmin(context);
    const cleaned = data.plans.map((plan) => ({
      ...plan,
      paymentLinkUrl: validateOptionalHttpUrl(plan.paymentLinkUrl),
    }));
    return saveSaasPlansConfig(cleaned);
  });

export const approveWorkspaceUpgrade = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(
    z.object({
      organizationId: z.string().min(1),
      planId: z.string().min(1).max(40),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertPlatformSuperAdmin(context);
    const [plans, existing] = await Promise.all([
      getSaasPlansConfig(),
      getWorkspacePlanPolicy(data.organizationId),
    ]);
    const targetPlan = plans.find((plan) => plan.id === data.planId);
    if (!targetPlan) {
      throw new AppError("NOT_FOUND", "Plan tier not found in catalog.");
    }
    const saved = await saveWorkspacePlanPolicy({
      ...existing,
      planId: targetPlan.id,
      planName: targetPlan.name,
      pricePerUserEur: targetPlan.pricePerUserEur,
      status: targetPlan.pricePerUserEur === 0 ? "trial" : "active",
      monthlyQuota: targetPlan.monthlyQuota,
      allowSharedAgencyKey: targetPlan.allowSharedAgencyKey,
      paymentLinkUrl: targetPlan.paymentLinkUrl || existing.paymentLinkUrl,
      pendingUpgradePlanId: undefined,
      pendingUpgradePlanName: undefined,
      pendingUpgradeRequestedAt: undefined,
    });
    return sanitizePolicy(saved);
  });

export const reissueClientInvite = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(
    z.object({
      organizationId: z.string().min(1),
      clientEmail: z.string().trim().email().max(200),
    }),
  )
  .handler(async ({ data, context }) => {
    await assertPlatformSuperAdmin(context);
    const brand = await getPortalBrandConfig();
    const reissued = await AuthRepository.reissueClientWorkspaceInvitation({
      organizationId: data.organizationId,
      clientEmail: data.clientEmail,
      inviterUserId: context.userId,
    });
    if (!reissued) {
      throw new AppError("NOT_FOUND", "Client workspace was not found.");
    }
    const baseUrl = resolvePortalBaseUrl(brand);
    return {
      ...reissued,
      expiresAt: reissued.expiresAt.toISOString(),
      inviteUrl: `${baseUrl}/accept-invitation/${reissued.invitationId}`,
    };
  });
