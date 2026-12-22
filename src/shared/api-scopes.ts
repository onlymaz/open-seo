import { z } from "zod";

export const API_SCOPES = [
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

export const API_SCOPE_DESCRIPTIONS: Record<ApiScope, string> = {
  "account:read": "Read organization account profile and usage counters",
  "account:keys:manage": "Create, list, and revoke API keys",
  "site-audits:read": "Read site audit status, crawled pages, and issues",
  "site-audits:write": "Start and cancel first-party site audits",
  "tasks:read": "Inspect async task lifecycle and events",
  "tasks:write": "Cancel queued or running tasks",
  "webhooks:read": "List webhook endpoints and delivery logs",
  "webhooks:write": "Create, rotate, and delete webhook endpoints",
  "keywords:read": "Keyword research endpoints (Gate F restricted)",
  "serp:read": "SERP endpoints (Gate F restricted)",
  "rank-tracking:read": "Rank tracking reads (Gate F restricted)",
  "rank-tracking:write": "Rank tracking writes (Gate F restricted)",
  "backlinks:read": "Backlinks reads (Gate F restricted)",
  "domain:read": "Domain overview reads (Gate F restricted)",
  "local-seo:read": "Local SEO reads (Gate F restricted)",
  "ai-visibility:read": "AI visibility reads (Gate F restricted)",
  "mcp:access": "Authenticate /mcp clients",
};
