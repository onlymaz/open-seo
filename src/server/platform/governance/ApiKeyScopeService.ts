import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { runBatch } from "@/db/runBatch";
import { apiKeyScopes } from "@/db/schema";
import { apiScopeSchema, type ApiScope } from "@/shared/api-scopes";

// Inserted when a key's scopes are explicitly cleared to [] so zero rows
// strictly means "pre-migration legacy key" and revoking all scopes can never
// silently re-grant legacy mcp:access.
const NO_SCOPES_SENTINEL = "__explicit_empty__";
const D1_IN_CHUNK_SIZE = 90;

function parseScopes(rows: { scope: string }[]): ApiScope[] {
  const out: ApiScope[] = [];
  for (const row of rows) {
    if (row.scope === NO_SCOPES_SENTINEL) continue;
    const parsed = apiScopeSchema.safeParse(row.scope);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

export const ApiKeyScopeService = {
  async setScopesForKey(
    apiKeyId: string,
    scopes: readonly ApiScope[],
  ): Promise<ApiScope[]> {
    const unique = Array.from(
      new Set(scopes.map((scope) => apiScopeSchema.parse(scope))),
    );
    const now = new Date().toISOString();
    const values =
      unique.length > 0
        ? unique.map((scope) => ({ apiKeyId, scope, createdAt: now }))
        : [{ apiKeyId, scope: NO_SCOPES_SENTINEL, createdAt: now }];
    await runBatch((tx) => [
      tx.delete(apiKeyScopes).where(eq(apiKeyScopes.apiKeyId, apiKeyId)),
      tx.insert(apiKeyScopes).values(values),
    ]);
    return unique;
  },

  async getScopesForKey(apiKeyId: string): Promise<ApiScope[]> {
    const rows = await db
      .select({ scope: apiKeyScopes.scope })
      .from(apiKeyScopes)
      .where(eq(apiKeyScopes.apiKeyId, apiKeyId));
    return parseScopes(rows);
  },

  async listScopesForKeys(
    apiKeyIds: readonly string[],
  ): Promise<Map<string, ApiScope[]>> {
    const result = new Map<string, ApiScope[]>();
    if (apiKeyIds.length === 0) return result;
    for (let i = 0; i < apiKeyIds.length; i += D1_IN_CHUNK_SIZE) {
      const chunk = apiKeyIds.slice(i, i + D1_IN_CHUNK_SIZE);
      const rows = await db
        .select({
          apiKeyId: apiKeyScopes.apiKeyId,
          scope: apiKeyScopes.scope,
        })
        .from(apiKeyScopes)
        .where(inArray(apiKeyScopes.apiKeyId, chunk));
      for (const row of rows) {
        if (row.scope === NO_SCOPES_SENTINEL) continue;
        const parsed = apiScopeSchema.safeParse(row.scope);
        if (!parsed.success) continue;
        const existing = result.get(row.apiKeyId) ?? [];
        existing.push(parsed.data);
        result.set(row.apiKeyId, existing);
      }
    }
    return result;
  },

  /**
   * Fail-closed scope check. Legacy keys created before `api_key_scopes`
   * existed (zero stored rows) may only exercise `mcp:access` when the caller
   * explicitly sets `allowLegacyMcpAccess: true`. Keys explicitly cleared to
   * `[]` store {@link NO_SCOPES_SENTINEL} and are denied.
   */
  async hasScope(
    apiKeyId: string,
    requiredScope: ApiScope,
    options: { allowLegacyMcpAccess?: boolean } = {},
  ): Promise<boolean> {
    const rows = await db
      .select({ scope: apiKeyScopes.scope })
      .from(apiKeyScopes)
      .where(eq(apiKeyScopes.apiKeyId, apiKeyId));
    if (rows.length === 0) {
      return (
        options.allowLegacyMcpAccess === true && requiredScope === "mcp:access"
      );
    }
    return parseScopes(rows).includes(requiredScope);
  },
};
