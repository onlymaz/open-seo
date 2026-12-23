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
  "on-page:read",
  "keywords:read",
  "serp:read",
  "rank-tracking:read",
  "rank-tracking:write",
  "backlinks:read",
  "backlinks:write",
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
  "on-page:read":
    "Analyze live public URLs, robots/sitemap checks, and connected GSC URL inspection",
  "keywords:read":
    "Connected GSC search analytics & direct Google Ads keywords (plus vendor keyword research when ENABLE_VENDOR_V1_API=true; scope grants all)",
  "serp:read": "Live SERP & location lookup (ENABLE_VENDOR_V1_API)",
  "rank-tracking:read": "Rank tracking reads (ENABLE_VENDOR_V1_API)",
  "rank-tracking:write": "Rank tracking writes (ENABLE_VENDOR_V1_API)",
  "backlinks:read":
    "Relational backlink graph (and vendor summary/rows when ENABLE_VENDOR_V1_API=true; scope grants both)",
  "backlinks:write":
    "Verify live HTTP backlinks and import verified Bing Webmaster backlinks",
  "domain:read": "Domain overview & ranked keywords (ENABLE_VENDOR_V1_API)",
  "local-seo:read": "Local Maps business search (ENABLE_VENDOR_V1_API)",
  "ai-visibility:read":
    "First-party AI visibility response evaluator (and vendor trackers/LLM responses when ENABLE_VENDOR_V1_API=true; scope grants both)",
  "mcp:access": "Authenticate /mcp clients",
};
