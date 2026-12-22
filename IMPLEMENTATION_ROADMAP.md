# Implementation Roadmap (`IMPLEMENTATION_ROADMAP.md`)

**Date:** 2026-12-22  
**Primary reference:** _Independent SEO Data Platform — Engineering Specification v1.0_ (22 Dec 2026)  
**Working branch:** `feat/platform-gate-a` (off `feat/saas-production` at `74a3f52`)

## Milestone Status

| Phase                                                | Gate        | Indicative Duration | Primary Outcomes                                                                                                                                                                                                                                                              | Status                                            |
| ---------------------------------------------------- | ----------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| **0. Audit & Gate A Hardening**                      | Gate A      | 1–2 weeks           | Verified repo baseline, 10 deliverables, CVE inventory, surgical SSRF/billing/vault/parity fixes, production build check                                                                                                                                                      | **Done (`2430461`)**                              |
| **0b. Dependency Security Patch**                    | Gate A      | 3–5 days            | Upgrade `better-auth` (`1.7.30`), `jose` (`6.2.12`), `vite` (`8.4.3`), `papaparse` (`5.7.2`), and transitive critical/high advisories (`0 Critical / 2 High [unreachable domutils]`) with full auth/schema tests                                                              | **Done (`1846e59`)**                              |
| **1. SaaS Foundation & Governance**                  | Gate B      | 2–3 weeks           | `audit_logs`, `api_key_scopes`, persistent rate limiting (all modes), relational `tenant_policies` / `tenant_monthly_usage`, HKDF `v2:` vault rotation, cross-tenant negative tests, independent review fixes                                                                 | **Done (pending Phase 2 `/v1/*` negative tests)** |
| **2. Provider-Neutral Platform & First `/v1/*` API** | Gates C & D | 3–4 weeks           | `ProviderAdapter`, `Task`, `Dataset` provenance contracts; `tasks`/`task_events`/`task_attempts`/`idempotency_records`; raw R2 vs. normalized DB separation; ship **`/v1/site-audits`** + OpenAPI 3.1 + signed outbound webhooks                                              | Pending                                           |
| **3. Dashboard, Dev Portal & Admin Ops**             | —           | 2–3 weeks           | API key scope/rotation UI, task/usage explorer, OpenAPI-generated developer portal + sandbox mode, ops health/latency/margin console, browser E2E verifying backend state                                                                                                     | Pending                                           |
| **4. Ledger-First Billing & Unit Economics**         | Gate E      | 2–3 weeks           | Append-only `credit_ledger`, `credit_reservations`, `payment_events`, `refunds`, `provider_usage`; retry/reconcile failed `settleAfterCalls`; full edge-case test suite (duplicates, out-of-order, concurrency, partial completion, expiry, refunds)                          | Pending                                           |
| **5. Independent Data Engines**                      | Gate F      | Ongoing             | (1) Expanded crawler & versioned rule engine -> (2) Direct Google Ads API + first-party GSC keyword store -> (3) Owned rank-tracking / permitted SERP observations -> (4) Reproducible AI visibility runner -> (5) Relational backlink graph from imports + crawl discoveries | Pending                                           |
| **6. Commercial Release**                            | Gates G & H | Milestone-based     | SLO validation, monitoring/alerts, tested backup restore drill, GDPR retention/deletion check, load/resilience tests, rehearsed deploy & rollback, final independent review                                                                                                   | Pending                                           |

## Sequencing Rule

Ship `/v1/site-audits` first in Phase 2 because technical site auditing is already first-party and carries no third-party data redistribution restriction. Keep DataForSEO- and Ahrefs-derived endpoints off any public resale API until Gate F legal review and written agreements are recorded.

## Pending Owner Decisions

1. Whether to merge/cherry-pick the 26 unmerged `upstream/main` commits (`v0.1.29`–`v0.1.31`).
2. Whether to deprecate/drop unused `wordpressConnections`/`wordpressChanges` tables and legacy `scripts/agency/*` local files.
3. Whether Autumn remains the payment processor behind our local `credit_ledger`, or migrates directly to Stripe.
4. Written DataForSEO commercial redistribution status (Gate F).
