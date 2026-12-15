import { createServerFn } from "@tanstack/react-start";
import { getAuthMode } from "@/lib/auth-mode";
import { hasDataforseoAccess } from "@/server/lib/provider-access";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { getWorkspacePlanPolicy } from "@/server/portal/workspaceVault";
import { requireAuthenticatedContext } from "@/serverFunctions/middleware";

export const getSeoApiKeyStatus = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedContext)
  .handler(async ({ context }) => {
    // Browser tests serve fixture data in place of DataForSEO, so those pages
    // must render as if a key were set.
    if (
      import.meta.env.VITE_E2E_DOMAIN_FIXTURES === "1" ||
      import.meta.env.VITE_E2E_KEYWORD_FIXTURES === "1"
    ) {
      return { configured: true, needsPlan: false };
    }
    const configured = await hasDataforseoAccess();
    const passwordMode =
      getAuthMode(await getOptionalEnvValue("AUTH_MODE")) === "password";
    if (configured || !passwordMode) return { configured, needsPlan: false };
    const policy = await getWorkspacePlanPolicy(context.organizationId);
    return { configured, needsPlan: !policy.allowSharedAgencyKey };
  });
