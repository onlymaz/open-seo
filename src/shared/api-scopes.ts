import { z } from "zod";

const API_SCOPES = [
  "account:read",
  "account:keys:manage",
  "site-audits:read",
  "site-audits:write",
  "tasks:read",
  "tasks:write",
  "webhooks:read",
  "webhooks:write",
  "keywords:read",
  "serp:read",
  "rank-tracking:read",
  "rank-tracking:write",
  "backlinks:read",
  "domain:read",
  "local-seo:read",
  "ai-visibility:read",
  "mcp:access",
] as const;

export const apiScopeSchema = z.enum(API_SCOPES);

export type ApiScope = z.infer<typeof apiScopeSchema>;
