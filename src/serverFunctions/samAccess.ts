import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getOpenRouterAccess } from "@/server/lib/openrouter";
import {
  getOptionalEnvValue,
  getWorkersEnv,
  isHostedServerAuthMode,
} from "@/server/lib/runtime-env";
import { isEveryAppAuthMode } from "@/lib/auth-mode";
import { AuthRepository } from "@/server/auth/repositories/AuthRepository";
import { isPlatformSuperAdmin } from "@/server/portal/workspaceVault";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { BRAND_NAME } from "@/shared/brand";

const OPENROUTER_KEY_MISSING_MESSAGE = `OPENROUTER_API_KEY is not set for this deployment yet. Add it to your environment, restart ${BRAND_NAME}, then confirm here.`;

const projectScopedSchema = z.object({ projectId: z.string().min(1) });

type SamAccessStatus = {
  enabled: boolean;
  /** Whether this person runs the deployment, so can set the missing key. */
  canConfigure: boolean;
  errorMessage: string | null;
};

// Gates the in-app AI agent (SAM) on an OpenRouter key being configured, the
// same way backlinks/AI-search gate on their DataForSEO subscriptions. Hosted
// deployments always have the key provisioned, so only self-hosted is checked.
export const getSamAccessSetupStatus = createServerFn({ method: "GET" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }): Promise<SamAccessStatus> => {
    if (await isHostedServerAuthMode()) {
      return { enabled: true, canConfigure: false, errorMessage: null };
    }

    // Behind an Every App gateway this is the gateway's binding; the gateway
    // answers 503 until an admin sets its OPENROUTER_API_KEY.
    const enabled = Boolean(getOpenRouterAccess((await getWorkersEnv()) ?? {}));
    // Every App shows its own members how an admin sets the key.
    const canConfigure =
      isEveryAppAuthMode(await getOptionalEnvValue("AUTH_MODE")) ||
      (await isPlatformSuperAdmin({
        userId: context.userId,
        userEmail: context.userEmail,
        getFounderUserId: AuthRepository.getFounderUserId,
      }));
    return {
      enabled,
      canConfigure,
      errorMessage: enabled ? null : OPENROUTER_KEY_MISSING_MESSAGE,
    };
  });
