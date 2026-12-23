# Architecture (`ARCHITECTURE.md`)

**Date:** 2026-12-23  
**Baseline:** `feat/platform-gate-a` (off `feat/saas-production` at `74a3f52`; 88 tables across SQLite `0000`–`0078` and Postgres `0000`–`0056`)

## 1. Current Topology (Verified)

OpenSEO runs as a modular monolith deployed across two Cloudflare Workers (or standalone Docker via `deploy/standalone/` + `scripts/celld/`):

1. **Main Worker (`open-seo`, `src/server.ts`)**
   - TanStack Start / Router SSR + RPC server functions (`src/serverFunctions/*`)
   - Better Auth (`/api/auth/*`), OAuth 2.0 MCP server (`/mcp`), `oseo_` API key auth (`src/server/mcp/api-key-auth.ts`)
   - Raw HTTP handlers: `/v1/*` public REST gateway (`src/server/api/v1/`), `/api/health`, `/api/autumn/webhook` (deduped via `payment_events`), `/api/autumn/*`, `/api/gsc/oauth/callback`, `/api/ga4/oauth/callback`, `/api/local-seo/maps/...`, `/api/ai-visibility/download`, `/api/csp-report`, `/api/privacy-region`, `/api/sign-up-status`, `/agents/*`, Stripe Projects prefix
   - Workflows: `RankCheckWorkflow`, `AiVisibilityWorkflow`, `LocalRankWorkflow`
   - Durable Object: `SamChatAgent`
   - Crons: `*/5 * * * *` (billing maintenance: stale reservation expiry + settlement retries, `syncOpenSiteAuditTasks()`, outbound webhook dispatch, rank checks, AI visibility, stale-audit reconcile, first-audit emails, agency sweep, check-up autopilot), `17 3 * * *` (OAuth KV GC, expired `rate_limit_buckets` purge, Dub sweep, Team seat reconcile, unused Google data purge, due account deletions)
2. **Audit Auxiliary Worker (`open-seo-audit`, `src/audit-worker.ts`)**
   - Hosts `SiteAuditWorkflow` and per-audit `AuditScratchpad` DO (SQLite-backed crawl frontier, link edges, slim page mirror) to isolate crawl/Lighthouse memory spikes from the main Worker
   - Reached from `open-seo` via cross-script `SITE_AUDIT_WORKFLOW` and `AUDIT_ENGINE` service bindings
3. **Storage & Bindings**
   - Relational DB via Drizzle ORM (dual-dialect SQLite/D1 default; Postgres via Hyperdrive opt-in)
   - `KV` (portal vault policies, caches, Autumn customer-ensured marker, Ahrefs DR cache), `OAUTH_KV` (MCP OAuth grants/tokens), `R2` (DataForSEO response cache, free backlink blobs, Lighthouse payloads)
   - Optional Cloudflare Browser Run (`AUDIT_BROWSER_RENDERING=true`) or Context.dev (`CONTEXT_API_KEY`) for JS rendering
   - Standalone Docker crawl isolation: `scripts/celld/runtime/crawl-gateway.mjs` (DNS-pinning public-only proxy with IPv4/IPv6 CIDR `BlockList`)

## 2. Backend Layering Convention

Default application flow:

```text
TanStack server function -> service -> repository -> provider-aware db/schema
```

Raw routes, Workflows, DOs, and webhooks establish their own explicit trust boundary (`withPgClient`, `pgStep`, signature verification, or `withMcpProjectAuth`).

## 3. Platform Architecture (Implemented Phases 1–5)

| Layer                | Implemented State                                                                                                                            | Notes                                                                    |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Experience           | Customer dashboard, `/developers` portal (OpenAPI 3.1 viewer, scoped keys, webhooks, tasks), `/admin` `Platform Ops` tab, reports, pricing   | Live Playwright E2E pending staging deploy                               |
| Edge / API           | TanStack RPC + `/mcp` + versioned `/v1/*` REST gateway, scoped `oseo_` keys, persistent SQL rate limits, request IDs, Gate F prefix blocking | First-party `/v1/site-audits` live; vendor routes blocked (`403`)        |
| Application services | 20 feature modules under `src/server/features/*`                                                                                             | Reused directly; `AUDIT_RULE_SET_VERSION` surfaced on summaries & `/v1`  |
| Orchestration        | 4 Cloudflare Workflows + cron sweeps + `tasks`/`task_events`/`task_attempts` + outbound HMAC webhooks & DLQ                                  | `syncOpenSiteAuditTasks()` pushes completion/failure webhooks every 5m   |
| Provider adapters    | `src/server/platform/providers/registry.ts` (first-party, Google Ads direct normalizer, AI evaluator contract, gated vendor/public entries)  | `vendor/dataforseo` & `public/ahrefs-dr-free` blocked for public resale  |
| Data platform        | `datasets` provenance + relational `backlink_domains`/`backlink_edges`/`backlink_observations` + `serp_observations`/`rank_observations`     | Preserves `null` vs `0`; heuristic spam excluded from `backlink_edges`   |
| Platform services    | Better Auth `1.7.30` + HKDF `v2:` vault (dual-writes `tenant_policies`) + `audit_logs` + shadow `credit_ledger`/`reservations`/`refunds`     | Autumn remains primary billing; `billing_source` disclosed on `/v1`      |
| Operations           | Workers Observability + PostHog + DLQ alerts + [commercial-saas-operations.md](docs/maintainers/runbooks/commercial-saas-operations.md)      | Backup restore drill & deploy/rollback rehearsal pending live cloud      |

## 4. Internal Contracts (To Introduce in Phase 2)

- **Task:** `task_id`, `tenant_id`, `product`, `input_schema_version`, `status` (`queued | validating | running | succeeded | partially_succeeded | failed | cancelled`), `created_at`, `started_at`, `completed_at`, `idempotency_key`, `retry_count`, `cost_estimate`, `actual_cost`, `result_reference`, `error_code`
- **Provider:** `provider_id`, `capability`, `supported_regions`, `input_schema`, `output_schema`, `cost_model`, `timeout`, `rate_limit`, `health_state`, `legal_use_policy`
- **Dataset:** `dataset_id`, `source_id`, `collection_method`, `observed_at`, `retrieved_at`, `geography`, `language`, `freshness`, `confidence`, `license_class`, `retention_policy`, `transformation_version`
