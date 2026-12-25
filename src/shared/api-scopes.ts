import { z } from "zod";

export const API_SCOPES = [
  "account:read",
  "account:keys:manage",
  "site-audits:read",
  "site-audits:write",
  "tasks:read",
  "webhooks:read",
  "webhooks:write",
  "on-page:read",
  "keywords:read",
  "serp:read",
  "rank-tracking:read",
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
  "account:read": "Read your account, its projects, and usage counters",
  "account:keys:manage": "Create, list, and revoke API keys",
  "site-audits:read": "Read site audit status, crawled pages, and issues",
  "site-audits:write": "Start and cancel first-party site audits",
  "tasks:read": "Inspect async task lifecycle and events",
  "webhooks:read": "List webhook endpoints and delivery logs",
  "webhooks:write": "Create, rotate, and delete webhook endpoints",
  "on-page:read":
    "Analyze live public URLs, robots/sitemap checks, and connected GSC URL inspection",
  "keywords:read":
    "Connected GSC search analytics, direct Google Ads keywords, and keyword research where enabled",
  "serp:read": "Live SERP & location lookup, where enabled",
  "rank-tracking:read": "Rank tracking reads, where enabled",
  "backlinks:read":
    "Your stored backlinks, and full backlink profiles where enabled",
  "backlinks:write":
    "Verify live HTTP backlinks and import verified Bing Webmaster backlinks",
  "domain:read": "Domain overview & ranked keywords, where enabled",
  "local-seo:read": "Local Maps business search, where enabled",
  "ai-visibility:read":
    "AI answer scoring, and AI trackers and live answers where enabled",
  "mcp:access": "Authenticate /mcp clients",
};
