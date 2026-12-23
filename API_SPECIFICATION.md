# Public API Specification (`API_SPECIFICATION.md`)

**Date:** 2026-12-23  
**Status:** First-party Phase 2 routes implemented under `src/server/api/v1/` (mounted at `/v1/*` in `src/server.ts`, live OpenAPI 3.1.0 at `GET /v1/openapi.json` with `private, no-store`). `GET /v1/account/credits` exposes `billing_source: "autumn_primary_with_shadow_ledger"` and live SQL ledger counters. A 5-minute cron (`syncOpenSiteAuditTasks`) transitions open `site_audit` tasks and emits `site_audit.completed` / `site_audit.failed` webhooks automatically. Third-party vendor routes remain fail-closed (`403 PERMISSION_DENIED`) pending Gate F.

> **Known OpenAPI follow-up:** `/v1/site-audits/{task_id}/pages` currently returns camelCase `{ rows, totalCount }` and `/issues` returns an array while `openapi.ts` declares a generic object schema; align DTO shapes before v1.0 GA freeze.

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

| Phase / Gate           | Area                | Endpoints                                                                                                                                                                       | License / Readiness                                        |
| ---------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Phase 2 (First launch) | Account & Keys      | `GET /v1/account`, `GET /v1/account/usage`, `GET /v1/account/credits`, `POST /v1/auth/api-keys`, `DELETE /v1/auth/api-keys/{id}`                                                | First-party                                                |
| Phase 2 (First launch) | Site Audits         | `POST /v1/site-audits`, `GET /v1/site-audits/{task_id}`, `GET /v1/site-audits/{task_id}/pages`, `GET /v1/site-audits/{task_id}/issues`, `POST /v1/site-audits/{task_id}/cancel` | First-party (wraps `AuditService`)                         |
| Phase 2                | Tasks & Webhooks    | `GET /v1/tasks/{task_id}`, `POST /v1/webhooks`, `GET /v1/webhooks/events`, `DELETE /v1/webhooks/{id}`                                                                           | First-party                                                |
| Gate F required        | Keywords            | `POST /v1/keywords/overview`, `POST /v1/keywords/suggestions`                                                                                                                   | Gated on DataForSEO written terms or direct Google Ads API |
| Gate F required        | SERP                | `POST /v1/serp/live`, `POST /v1/serp/tasks`, `GET /v1/serp/tasks/{task_id}`                                                                                                     | Gated on provider terms / owned observation                |
| Gate F required        | Rank Tracking       | `POST /v1/rank-tracking/projects`, `GET /v1/rank-tracking/projects/{id}`                                                                                                        | Gated on SERP source rights                                |
| Gate F required        | Backlinks           | `POST /v1/backlinks/summary`, `POST /v1/backlinks/tasks`, `GET /v1/backlinks/tasks/{task_id}`                                                                                   | Customer-imported + first-party first; third-party gated   |
| Gate F required        | Domain / Local / AI | `POST /v1/domain/overview`, `POST /v1/local-seo/search`, `POST /v1/ai-visibility/runs`                                                                                          | Gated on source rights                                     |

## 4. Async Task Lifecycle

`queued -> validating -> running -> succeeded | partially_succeeded | failed | cancelled`

Every transition is persisted in `task_events`. Retries are bounded with exponential backoff + jitter; permanent validation/auth errors never retry. A client retry with the same `Idempotency-Key` returns the existing task and never double-bills.

## 5. Outbound Webhooks (Phase 2)

- Signed with HMAC-SHA256 (`X-Signature`, `X-Timestamp`, `X-Webhook-Id`)
- 5-minute replay tolerance documented for receivers
- Bounded retries with backoff and operator-visible DLQ in `/admin`
- Secret rotation with overlap window
