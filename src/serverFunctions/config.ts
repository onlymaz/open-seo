import { createServerFn } from "@tanstack/react-start";
import { hasDataforseoAccess } from "@/server/lib/provider-access";
import { requireAuthenticatedContext } from "@/serverFunctions/middleware";

export const getSeoApiKeyStatus = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedContext)
  .handler(async () => {
    // Browser tests serve fixture data in place of DataForSEO, so those pages
    // must render as if a key were set.
    if (
      import.meta.env.VITE_E2E_DOMAIN_FIXTURES === "1" ||
      import.meta.env.VITE_E2E_KEYWORD_FIXTURES === "1"
    ) {
      return { configured: true };
    }
    const configured = await hasDataforseoAccess();
    return { configured };
  });
