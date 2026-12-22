# Architecture (`ARCHITECTURE.md`)

**Date:** 2026-12-22  
**Baseline:** `feat/saas-production` (`74a3f52`) + Gate A branch `feat/platform-gate-a`

## 1. Current Topology (Verified)

OpenSEO runs as a modular monolith deployed across two Cloudflare Workers (or standalone Docker via `deploy/standalone/` + `scripts/celld/`):

1. **Main Worker (`open-seo`, `src/server.ts`)**
   - TanStack Start / Router SSR + RPC server functions (`src/serverFunctions/*`)
   - Better Auth (`/api/auth/*`), OAuth 2.0 MCP server (`/mcp`), `oseo_` API key auth (`src/server/mcp/api-key-auth.ts`)
   - Raw HTTP handlers: `/api/health`, `/api/autumn/webhook`, `/api/autumn/*`, `/api/gsc/oauth/callback`, `/api/ga4/oauth/callback`, `/api/local-seo/maps/...`, `/api/ai-visibility/download`, `/api/csp-report`, `/api/privacy-region`, `/api/sign-up-status`, `/agents/*`, Stripe Projects prefix
   - Workflows: `RankCheckWorkflow`, `AiVisibilityWorkflow`, `LocalRankWorkflow`
   - Durable Object: `SamChatAgent`
   - Crons: `*/5 * * * *` (rank checks, AI visibility, stale-audit reconcile, first-audit emails, agency sweep, check-up autopilot), `17 3 * * *` (OAuth KV GC, Dub sweep, Team seat reconcile, unused Google data purge, due account deletions)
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

## 3. Target Logical Architecture (Phases 1–5)

| Layer                | Current                                                                                                    | Target Addition                                                                                                                     |
| -------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Experience           | Customer dashboard, `/admin`, reports, public pricing                                                      | API key scope UI, usage/task explorer, OpenAPI developer portal + sandbox, ops margin dashboard                                     |
| Edge / API           | TanStack RPC + `/mcp`                                                                                      | Thin versioned REST gateway (`/v1/*`), scoped API keys, persistent rate limits, request IDs                                         |
| Application services | 20 feature modules under `src/server/features/*`                                                           | Reuse directly; wrap with unified `Task` & `Dataset` contracts                                                                      |
| Orchestration        | 4 Cloudflare Workflows + cron sweeps                                                                       | Unified `tasks` / `task_events` / `task_attempts` / `task_results` / `idempotency_records` + outbound webhooks & DLQ                |
| Provider adapters    | DataForSEO (direct/`treg`/EveryApp), Google OAuth, Bing, IndexNow, Ahrefs free DR, Context.dev, OpenRouter | `ProviderAdapter` interface with `health_state`, `cost_model`, `rate_limit`, `legal_use_policy`                                     |
| Data platform        | R2 cache + domain-specific DB tables                                                                       | Raw R2 vs. normalized/derived DB separation with provenance (`source_id`, `observed_at`, `license_class`, `transformation_version`) |
| Platform services    | Better Auth + Autumn + KV `workspaceVault`                                                                 | Relational tenant policies, `audit_logs`, local append-only `credit_ledger` + `reservations` + `payment_events`                     |
| Operations           | Workers Observability + PostHog                                                                            | SLO tracking, backup restore drills, provider health & gross-margin console, incident runbooks                                      |

## 4. Internal Contracts (To Introduce in Phase 2)

- **Task:** `task_id`, `tenant_id`, `product`, `input_schema_version`, `status` (`queued | validating | running | succeeded | partially_succeeded | failed | cancelled`), `created_at`, `started_at`, `completed_at`, `idempotency_key`, `retry_count`, `cost_estimate`, `actual_cost`, `result_reference`, `error_code`
- **Provider:** `provider_id`, `capability`, `supported_regions`, `input_schema`, `output_schema`, `cost_model`, `timeout`, `rate_limit`, `health_state`, `legal_use_policy`
- **Dataset:** `dataset_id`, `source_id`, `collection_method`, `observed_at`, `retrieved_at`, `geography`, `language`, `freshness`, `confidence`, `license_class`, `retention_policy`, `transformation_version`
