# Public API Specification (`API_SPECIFICATION.md`)

**Date:** 2026-12-23  
**Status:** Phase 2 + Phase 7 + first-party & free customer-OAuth expansion routes implemented under `src/server/api/v1/` (mounted at `/v1/*` in `src/server.ts`, live OpenAPI 3.1.0 at `GET /v1/openapi.json` with `private, no-store`). First-party routes (`/v1/site-audits*`, `/v1/on-page/analyze`, `/v1/on-page/technical-checks`, `/v1/backlinks/verify`, `/v1/backlinks/graph`, `/v1/ai-visibility/evaluate`) and customer-authorized free APIs (`/v1/keywords/gsc/performance`, `/v1/on-page/gsc-inspect`, `/v1/backlinks/import/bing`, `/v1/keywords/google-ads/direct`) are always active with zero paid vendor APIs. Vendor-backed SEO routes (`/v1/keywords/overview|suggestions`, `/v1/serp/*`, `/v1/rank-tracking/*`, `/v1/backlinks/summary|rows|referring-domains`, `/v1/domain/*`, `/v1/local-seo/*`, `/v1/ai-visibility/trackers|responses`) are mounted only when `ENABLE_VENDOR_V1_API=true` (for internal tools, BYO keys, or licensed deployments); otherwise they fail closed (`403 PERMISSION_DENIED`, generic message without disclosing env flags). `/v1/site-audits/{task_id}/pages` and `/issues` return snake_case paginated envelopes matching `SiteAuditPagesResponse` and `SiteAuditIssuesResponse` in `openapi.ts`. `GET /v1/account/credits` exposes `billing_source: "autumn_primary_with_shadow_ledger"` and live SQL ledger counters. A 5-minute cron (`syncOpenSiteAuditTasks`) transitions open `site_audit` tasks and emits `site_audit.completed` / `site_audit.failed` webhooks automatically. All `/v1/*` handlers execute inside `withWorkspaceProviderContext(caller.organizationId, ...)` so BYO keys, workspace status checks, and monthly quotas apply consistently in every auth mode.

## 1. Conventions

- **Base path:** `/v1` (plural resource nouns — resolves the PDF v1.0 inconsistency between `/v1/keyword/overview` and `/v1/keywords/overview`)
- **Auth:** Scoped `oseo_` API key via `Authorization: Bearer oseo_...` or `x-api-key: oseo_...` (reusing Better Auth `@better-auth/api-key` + live org membership verification)
- **Idempotency:** `Idempotency-Key` header required/supported on all billable `POST` task-creation endpoints
- **Pagination:** Cursor or bounded `page` + `page_size` (max 100 default, endpoint-specific cap)
- **Content-Type:** `application/json`; UTF-8; RFC 3339 UTC timestamps
- **OpenAPI:** Generate OpenAPI 3.1 document directly from Zod schemas in Phase 2 (`GET /v1/openapi.json`)

## 2. Standard Response & Error Envelopes

Success:

```json
{
  "data": {},
  "meta": {
    "request_id": "req_...",
    "source": {
      "collection_method": "first_party_crawl",
      "observed_at": "2026-12-22T21:00:00Z",
      "license_class": "first_party",
      "transformation_version": "site-audit-rules/1.0"
    }
  }
}
```

Error:

```json
{
  "error": {
    "code": "INVALID_REQUEST",
    "message": "Concise human-readable summary.",
    "retryable": false,
    "request_id": "req_...",
    "details": [{ "field": "start_url", "issue": "Must use http or https" }]
  }
}
```

Canonical public error codes: `INVALID_REQUEST`, `AUTHENTICATION_FAILED`, `PERMISSION_DENIED`, `QUOTA_EXCEEDED`, `PROVIDER_UNAVAILABLE`, `RATE_LIMITED`, `TASK_NOT_FOUND`, `TASK_FAILED`, `INTERNAL_ERROR`. Never expose secrets, stack traces, or upstream provider credentials.

## 3. Canonical Endpoint Catalog (Phased Rollout)

| Phase / Gate                     | Area              | Endpoints                                                                                                                                                                       | License / Readiness                                                       |
| -------------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Phase 2 (First launch)           | Account & Keys    | `GET /v1/account`, `GET /v1/account/usage`, `GET /v1/account/credits`, `GET/POST /v1/auth/api-keys`, `DELETE /v1/auth/api-keys/{id}`                                            | First-party                                                               |
| Phase 2 (First launch)           | Site Audits       | `POST /v1/site-audits`, `GET /v1/site-audits/{task_id}`, `GET /v1/site-audits/{task_id}/pages`, `GET /v1/site-audits/{task_id}/issues`, `POST /v1/site-audits/{task_id}/cancel` | First-party (wraps `AuditService`)                                        |
| Phase 2                          | Tasks & Webhooks  | `GET /v1/tasks/{task_id}`, `GET/POST /v1/webhooks`, `GET /v1/webhooks/events`, `POST /v1/webhooks/{id}/rotate`, `DELETE /v1/webhooks/{id}`                                      | First-party                                                               |
| Phase 7 (Always on)              | On-Page Analyzer  | `POST /v1/on-page/analyze` (scope `on-page:read`, 60 req/min/org)                                                                                                               | First-party SSRF-safe HTML fetch + `AUDIT_RULE_SET_VERSION`               |
| Phase 7 (Always on)              | Backlink Verifier | `POST /v1/backlinks/verify` (`backlinks:write`, 60/min), `GET /v1/backlinks/graph` (`backlinks:read`, apex-normalized)                                                          | First-party HTTP verification + tenant relational graph                   |
| Phase 7 (Always on)              | Google Ads Direct | `POST /v1/keywords/google-ads/direct` (`keywords:read`, 60/min; requires caller `access_token` + `developer_token` or `GOOGLE_ADS_DEVELOPER_TOKEN`)                             | Customer-authorized official Google Ads API v19 (`null` vs `0` preserved) |
| Phase 7 (`ENABLE_VENDOR_V1_API`) | Keywords          | `POST /v1/keywords/overview`, `POST /v1/keywords/suggestions` (`keywords:read`)                                                                                                 | Wraps `KeywordResearchService.research` (DataForSEO; default off)         |
| Phase 7 (`ENABLE_VENDOR_V1_API`) | SERP              | `POST /v1/serp/live` (60/min, persists `serp_observations`), `GET /v1/serp/locations` (`serp:read`)                                                                             | Wraps `KeywordResearchService.getSerpAnalysis` / geotargets (default off) |
| Phase 7 (`ENABLE_VENDOR_V1_API`) | Rank Tracking     | `GET /v1/rank-tracking/configs`, `GET /v1/rank-tracking/configs/{config_id}/results` (`rank-tracking:read`, requires `project_id`)                                              | Wraps `RankTrackingService` (default off)                                 |
| Phase 7 (`ENABLE_VENDOR_V1_API`) | Backlinks         | `POST /v1/backlinks/summary`, `POST /v1/backlinks/rows`, `POST /v1/backlinks/referring-domains` (`backlinks:read`)                                                              | Wraps `BacklinksService` (DataForSEO; default off)                        |
| Phase 7 (`ENABLE_VENDOR_V1_API`) | Domain            | `POST /v1/domain/overview`, `POST /v1/domain/ranked-keywords`, `POST /v1/domain/top-pages` (`domain:read`)                                                                      | Wraps `DomainService` (default off)                                       |
| Phase 7 (`ENABLE_VENDOR_V1_API`) | Local SEO         | `POST /v1/local-seo/search` (`local-seo:read`)                                                                                                                                  | Wraps `LocalSeoService.lookupBusiness` (default off)                      |
| Phase 7 (`ENABLE_VENDOR_V1_API`) | AI Visibility     | `GET /v1/ai-visibility/trackers` (requires `project_id`), `POST /v1/ai-visibility/responses` (30/min, `ai-visibility:read`)                                                     | Wraps `AiVisibilityService` / `llmResponse` + `ai-visibility-eval/1.0`    |

> **Scope note:** `keywords:read` covers both always-on `POST /v1/keywords/google-ads/direct` and vendor `POST /v1/keywords/overview|suggestions`; `backlinks:read` covers both first-party `GET /v1/backlinks/graph` and vendor `POST /v1/backlinks/summary|rows|referring-domains`. Audit logs record non-secret metadata on mutating, BYO-token, and billed vendor routes (never tokens or prompts).

## 4. Async Task Lifecycle

`queued -> validating -> running -> succeeded | partially_succeeded | failed | cancelled`

Every transition is persisted in `task_events`. Retries are bounded with exponential backoff + jitter; permanent validation/auth errors never retry. A client retry with the same `Idempotency-Key` returns the existing task and never double-bills.

## 5. Outbound Webhooks (Phase 2)

- Signed with HMAC-SHA256 (`X-Signature`, `X-Timestamp`, `X-Webhook-Id`)
- 5-minute replay tolerance documented for receivers
- Bounded retries with backoff and operator-visible DLQ in `/admin`
- Secret rotation with overlap window
