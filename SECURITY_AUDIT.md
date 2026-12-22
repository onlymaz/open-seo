# Security Audit (`SECURITY_AUDIT.md`)

**Date:** 2026-12-22  
**Branch:** `feat/platform-gate-a` (off `feat/saas-production` at `74a3f52`)  
**Scope:** Code-level audit of auth, tenancy, API keys, crawler/SSRF, billing/webhooks, secrets, and `pnpm audit --prod`. Not a penetration test. No ISO 27001 / SOC 2 certification is claimed.

## 1. Fixed in Gate A (`feat/platform-gate-a`)

| ID | Severity | Finding & Fix | Verification |
| --- | --- | --- | --- |
| SEC-01 | **High** | `freeBacklinksProvider.ts` used a hand-rolled `assertSafeHttpUrl` missing `169.254.169.254`, `172.16.0.0/12`, `0.0.0.0`, `100.64.0.0/10`, `::ffff:*`, `fc00::/7`, `fe80::/10`, and DNS resolution; called `publicFetch` without `redirect: "manual"`; buffered entire response before `.slice(0, 500_000)`. **Fixed:** switched to `normalizeAndValidateStartUrl`, manual redirect loop (max 5 hops, deadline-checked, each revalidated, single body cancel), streaming `readTextUpTo(..., 500_000)`, per-row `try/catch` in `reverifyStoredFreeBacklinks`, and rejected-URL skip set in `readAndSyncStoredRows`. | `freeBacklinksProvider.ssrf.test.ts` |
| SEC-02 | **Medium** | `url-policy.ts` failed open on DoH HTTP errors, `Status !== 0`, NODATA, CNAME-only answers, or exceptions; missed `::ffff:0:0:0/96`, NAT64, 6to4, Teredo, multicast, doc ranges, multiple trailing dots (`localhost..`), non-80/443 ports, and userinfo. **Fixed:** full RFC 4291 / `crawl-gateway.mjs`-aligned IPv4/IPv6 CIDR parser (including `::ffff:0:0:0/96` in both files), `.replace(/\.+$/, "")`, port `80`/`443` allowlist, case-insensitive scheme prefix, CNAME check, and DoH fail-closed. | `url-policy.test.ts`, `scrape.test.ts`, `AuditService.crawlerAccess.test.ts`, `crawl-gateway.test.mjs` |
| SEC-03 | **Medium** | `discovery.ts` buffered the entire `/robots.txt` body via `response.text()` before slicing to 500 KiB and skipped body cancel on `!ok`. **Fixed:** streaming `readTextUpTo` + `body.cancel()`. | `discovery.test.ts`, `discovery.crawlerAccess.test.ts` |
| SEC-04 | **High** | `workspaceVault.ts` allowed encrypting customer BYO API keys with hardcoded `DEV_FALLBACK_KEY_MATERIAL` outside `hosted` mode and skipped secret length checks; `decryptPortalSecret` swallowed config errors. **Fixed:** requires secret length >= 32 whenever `authMode !== "local_noauth"` (including `password`, `cloudflare_access`, `everyapp`, and invalid `AUTH_MODE` typos) and propagates config errors. | `workspaceVault.test.ts` |
| BILL-01 | **Medium** | `envelope.ts` `parseTaskItems` dropped DataForSEO `billing` metadata on Zod validation failure; `result_count` validation could drop valid `path`/`cost`. **Fixed:** throws `DataforseoChargedTaskError` when task billing metadata is present (opt-out `{ preserveBillingError: false }` for unmetered `fetchSerpTaskResult`), and removed unused `result_count` from `billingMetadataSchema`. | `envelope.test.ts`, `serp.test.ts` |
| BILL-02 | **High** | `auto-reload.ts` lacked webhook `occurred_at` ordering, mixed seconds/ms risk, read via `readAutoReload` (null when control absent), and emitted analytics before ordering check. **Fixed:** normalizes seconds to ms, reads `metadata.autoReloadFailure` directly, skips stale `failed`/`succeeded` events, and emits failure analytics after the guard. (Full failed-after-succeeded watermark lands with Phase 4's `payment_events` ledger.) | `auto-reload.test.ts` |
| DB-01 | **Low** | `schema-parity.test.ts` omitted `stripe-projects.schema.ts`. **Fixed:** added both SQLite and PG imports. | `schema-parity.test.ts` (334 tests) |

## 2. Open Production Dependency Advisories (`pnpm audit --prod`)

Summary: **6 CRITICAL, 24 HIGH, 31 MODERATE, 13 LOW** (as of 2026-12-22). Dependency upgrades are tracked as a dedicated follow-up milestone so major upgrades (especially `better-auth` `1.6.22 -> >=1.7.16`) get full auth/schema regression testing.

**Critical advisories:**

- `better-auth` `<1.7.7` (`GHSA-965c-763c-88jm`): OAuth state usable as Magic Link to sign in as another user (also High: OAuth Proxy bypass `<1.7.7`, device login approval `<1.7.0-rc.3`, phone claim `<1.7.16`). **Priority 1 upgrade.**
- `vite` `<8.3.7`: network-exposed dev server RCE (dev server exposure — do not bind `--host` to untrusted networks until upgraded).
- `proxy-addr` `<2.0.8` (`@modelcontextprotocol/sdk > express > proxy-addr`): IP spoofing via IPv4-mapped IPv6 trust subnet.
- `cross-spawn` `<7.1.0` / `<7.1.1` (`@modelcontextprotocol/client > cross-spawn`): Windows command/argument injection.
- `seroval` `<1.6.2` / `<=1.6.7` (`better-auth > solid-js > seroval`, `@tanstack/router-core > seroval`): deserialization callable invocation & DoS.
- `mongodb` `<7.8.0` (`better-auth > mongodb`): SRV validation / timeout reply exposure (unused DB driver unless configured, still flagged).

**Notable High advisories:** `papaparse` `<5.7.1` (CSV DoS — directly used in repo), `domutils` `<=4.0.2` (`htmlparser2` dep — directly used in crawler), `dompurify` `<3.5.0` (`posthog-js`), `body-parser` `<2.4.0`, `ws` `<8.23.0`, `decode-uri-component` `<=0.5.0`, `isomorphic-git` `<1.38.8`, `es-toolkit` `<1.53.1`, `mysql2` `<=3.24.6`.

## 3. Remaining Open Application Security Items

| Severity              | Finding                                                                                                                                                                                                             | Target Phase    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| **Critical (Gate F)** | Third-party data redistribution rights (DataForSEO, keyless Ahrefs DR) unverified for public API resale.                                                                                                            | Gate F / Legal  |
| **High**              | `workspaceVault.ts` uses non-atomic KV read-modify-write for monthly quotas and unsalted `SHA-256` without key-rotation ID.                                                                                         | Phase 1         |
| **High**              | No local append-only `credit_ledger`, `payment_events` dedup table, or reconciliation retry for failed `settleAfterCalls` settles.                                                                                  | Phase 4         |
| **High**              | API keys have no fine-grained scopes (`key_scopes`) and no persistent rate limit outside hosted prod `/mcp`.                                                                                                        | Phase 1         |
| **Medium**            | `url-policy.ts` DNS check has standard TOCTOU window outside `crawl-gateway.mjs` (Workers relies on `global_fetch_strictly_public` as runtime backstop); `isCrawlableUrl` does not resolve DNS per discovered link. | Phase 2 / 5     |
| **Medium**            | No `audit_logs` table for auth/key/billing/export/admin actions; no break-glass admin MFA policy enforced in app.                                                                                                   | Phase 1         |
| **Low**               | `vite-plugin-agency-dispatcher.ts` allows missing `Origin` and unvalidated `verifyHttp` fetch (local Vite dev server only).                                                                                         | Phase 1 cleanup |
| **Verified OK**       | `svix.ts` uses HMAC-SHA256 + 5-min timestamp tolerance + constant-time comparison; `ssh_runner.py` uses `PinnedFingerprintPolicy` (fails closed); only `*.example` env files are tracked.                           | —               |
