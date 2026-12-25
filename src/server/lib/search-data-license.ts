import { getAuthMode } from "@/lib/auth-mode";
import { AppError } from "@/server/lib/errors";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { getWorkspacePlanPolicy } from "@/server/portal/workspaceVault";

// DataForSEO's standard terms let customers see its data inside the app, but
// passing it on through a public API or an MCP connection needs a separate
// written agreement (docs/maintainers/takeover-plan.md).

/** Whether the operator has that agreement: opens the `/v1` data endpoints and MCP. */
export async function isVendorV1ApiEnabled(): Promise<boolean> {
  const value = await getOptionalEnvValue("ENABLE_VENDOR_V1_API");
  return value === "true" || value === "1";
}

/** MCP tools that answer with search data bought from the provider. */
const SEARCH_DATA_TOOLS = new Set([
  "research_keywords",
  "get_keyword_metrics",
  "get_domain_overview",
  "get_domain_keyword_suggestions",
  "get_ranked_keywords",
  "find_serp_competitors",
  "get_backlinks_overview",
  "get_backlinks_profile",
  "get_serp_results",
  "show_serp_results",
  "explore_prompt",
  "search_local_businesses",
  "get_local_serp_results",
  "get_google_business_questions",
  "get_business_profile",
  "get_business_reviews",
  "get_business_updates",
  "get_local_rank_grid",
]);

/**
 * Refuses a search data tool over MCP for a customer on the operator's shared
 * key. Customers with their own provider key, the operator's own workspace and
 * single-owner installs use data they bought themselves.
 */
export async function assertSearchDataAllowedOverMcp(
  toolName: string,
  organizationId: string,
): Promise<void> {
  if (!SEARCH_DATA_TOOLS.has(toolName)) return;
  const authMode = getAuthMode(await getOptionalEnvValue("AUTH_MODE"));
  if (authMode !== "hosted" && authMode !== "password") return;
  if (await isVendorV1ApiEnabled()) return;
  if (authMode === "password") {
    // Only customers have a plan; the operator's workspace never gets one.
    const policy = await getWorkspacePlanPolicy(organizationId);
    if (!policy.planId || policy.encryptedDataforseoKey) return;
  }
  throw new AppError(
    "FORBIDDEN",
    authMode === "password"
      ? "Live search data isn't available through a connected AI tool on this plan. Use it in the app, or add your own search data provider key in Settings → Data & Keys."
      : "Live search data isn't available through a connected AI tool. Use it in the app instead.",
  );
}
