# Implementation Roadmap (`IMPLEMENTATION_ROADMAP.md`)

**Date:** 2026-12-22  
**Primary reference:** _Independent SEO Data Platform — Engineering Specification v1.0_ (22 Dec 2026)  
**Working branch:** `feat/platform-gate-a` (off `feat/saas-production` at `74a3f52`)

## Milestone Status

| Phase                                                | Gate        | Indicative Duration | Primary Outcomes                                                                                                                                                                                                                                                              | Status                                          |
| ---------------------------------------------------- | ----------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| **0. Audit & Gate A Hardening**                      | Gate A      | 1–2 weeks           | Verified repo baseline, 10 deliverables, CVE inventory, surgical SSRF/billing/vault/parity fixes, production build check                                                                                                                                                      | **Done (`2430461`)**                            |
| **0b. Dependency Security Patch**                    | Gate A      | 3–5 days            | Upgrade `better-auth` (`1.7.30`), `jose` (`6.2.12`), `vite` (`8.4.3`), `papaparse` (`5.7.2`), and transitive critical/high advisories (`0 Critical / 2 High [unreachable domutils]`) with full auth/schema tests                                                              | **Done (`1846e59`)**                            |
| **1. SaaS Foundation & Governance**                  | Gate B      | 2–3 weeks           | `audit_logs`, `api_key_scopes`, persistent rate limiting (all modes), relational `tenant_policies` / `tenant_monthly_usage`, HKDF `v2:` vault rotation, cross-tenant negative tests, independent review fixes                                                                 | **Done (`4dcab97`)**                            |
| **2. Provider-Neutral Platform & First `/v1/*` API** | Gates C & D | 3–4 weeks           | `tasks`/`task_events`/`task_attempts`/`datasets`/`webhook_*` dual-dialect schemas, `/v1/*` REST API (`/v1/account*`, `/v1/auth/api-keys`, `/v1/site-audits`, `/v1/tasks`, `/v1/webhooks`, `/v1/openapi.json`), Gate F blocking, independent review fixes                      | **Done (`f0da7fd`)**                            |
| **3. Dashboard, Dev Portal & Admin Ops**             | —           | 2–3 weeks           | `/developers` portal (live OpenAPI 3.1 viewer, cURL/TS quickstarts, scoped key editor, webhooks + rotation, async tasks), `/admin` `Platform Ops` tab (providers, DLQ retry, audit logs), browser E2E pending live deploy                                                        | **Done (code & build verified; E2E pending)**   |
| **4. Ledger-First Billing & Unit Economics**         | Gate E      | 2–3 weeks           | Append-only `credit_ledger`, `credit_accounts` (CHECK non-neg), `credit_reservations`, `payment_events` (dedup + watermark), `refunds`, `provider_usage`, `settlement_retries` (cron + DLQ), SQL unit economics, tenant-scoped keys, PG `bigint`, independent review fixes    | **Done (`e98c586`; shadow mode, consolidated `0078`/`0056`)** |
| **5. Independent Data Engines**                      | Gate F      | Ongoing             | Versioned `AUDIT_RULE_SET_VERSION`, fake-score removal in `freeBacklinksProvider.ts`, dual-dialect `backlink_domains`/`backlink_edges`/`backlink_observations`/`serp_observations`/`rank_observations` (88 tables), direct Google Ads normalizer (`null` vs `0`), reproducible AI visibility evaluator contract, `/admin` counts | **Done (`ffe9627`; external OAuth/licensing pending)** |
| **6. Commercial Release**                            | Gates G & H | Milestone-based     | Operations runbook (`commercial-saas-operations.md`), full verification sweep, final branch audit (`6bd327a8`) + consolidated migration fix + High/Medium remediation, updated 10 deliverables. Live cloud deploy, restore drill, Linux CI & Playwright E2E remain external owner gates. | **Done (`82b3ea8`; external gates pending)** |
| **7. Live `/v1/*` SEO Endpoints & BYO Integration**  | Gate F opt-in | 1–2 days          | 4 always-on endpoints (`on-page/analyze`, `backlinks/verify`, `backlinks/graph`, `keywords/google-ads/direct` w/ live v19 REST client) + 15 DataForSEO-backed endpoints behind `ENABLE_VENDOR_V1_API=true` (internal/BYO/licensed). Fixed `withWorkspaceProviderContext`, per-route rate limits, audit logging, redirect/HTML/token hardening, `crawl-gateway.mjs` IPv4-mapped/translated split `BlockList`, `405` routing, OpenAPI 3.1 params. | **Done (security-reviewed & verified)** |

## Sequencing Rule

Ship `/v1/site-audits` first in Phase 2 because technical site auditing is already first-party and carries no third-party data redistribution restriction. Keep DataForSEO- and Ahrefs-derived endpoints off any public resale API until Gate F legal review and written agreements are recorded.

## Pending Owner Decisions

1. Whether to merge/cherry-pick the 26 unmerged `upstream/main` commits (`v0.1.29`–`v0.1.31`).
2. Whether to deprecate/drop unused `wordpressConnections`/`wordpressChanges` tables and legacy `scripts/agency/*` local files.
3. Whether Autumn remains the payment processor behind our local `credit_ledger`, or migrates directly to Stripe.
4. Written DataForSEO commercial redistribution status (Gate F).
