# Project audit: Open-SEO as a commercial SaaS

Audited 27.11.2026 on branch `feat/saas-production` (from `feat/agency-phase1`).
Claims below are backed by code reading and the tests listed in
`TEST_REPORT.md`; anything not verified says so.

## 1. What the project is

A fork of the open-source OpenSEO (upstream `bensenescu/open-seo`), which is
itself the code of the hosted product openseo.so. About 198k lines of
TypeScript: React 19 + TanStack Start on Cloudflare Workers, Drizzle ORM with
parallel SQLite (D1) and Postgres schemas, Better Auth, Autumn (billing on
Stripe), Loops (email), DataForSEO (SEO data), OpenRouter (LLMs), plus an MCP
server for AI agents. Earlier local sessions added an "agency" layer
(autonomous SEO runs, WordPress/SSH remediation with approval) and a "portal"
layer (white-label brand, per-workspace provider keys, admin dashboard).

## 2. License

`LICENSE` is **MIT** (Copyright 2026 Ben Senescu). Commercial use, including
selling it as a hosted SaaS, is permitted. Obligation: keep the copyright and
permission notice in copies of the software. The "OpenSEO" name and logo are
not covered by the code license; rebrand before selling (see section 5).
Third-party services each have their own commercial terms (DataForSEO,
Autumn, Stripe, Loops, Google APIs).

## 3. Already production-grade (inherited from upstream)

| Area          | Evidence                                                                                                                                                                                            |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accounts      | Better Auth: email + password, email verification, password reset (1 h tokens, sessions revoked on reset), Google sign-in, disposable-email block, Turnstile captcha on sign-up, auth rate limiting |
| Multi-tenancy | Every row scoped by organization; tenant scoping is a documented review invariant (`docs/maintainers/review-guidelines.md`); Playwright suite `tests/mcp-tenant-isolation.spec.ts`                  |
| Roles         | owner / admin / member with server-side permission checks (`requireOrgPermission`); owner role cannot be granted through the API                                                                    |
| Billing       | Autumn + Stripe Checkout, invoices, customer portal, failed-payment page, credit metering for paid data, webhook signature verification (Svix HMAC)                                                 |
| GDPR          | Account deletion with grace period and sign-in block, privacy choices                                                                                                                               |
| SSRF          | Workers flag `global_fetch_strictly_public`; Docker edition uses a DNS-pinning crawl gateway                                                                                                        |
| XSS           | `safeHttpUrl` filters every external link; React escaping                                                                                                                                           |
| SEO engine    | Site audit crawler, Lighthouse, keyword research, rank tracking, backlinks, GSC, GA4, local SEO, AI-visibility tracking, reports, AI agent                                                          |
| Ops           | `/api/health`, crons (every 5 min + daily), Workflows for background jobs, CI (`.github/workflows/ci.yml`: format, knip, typecheck, lint, tests, builds), Docker image                              |

## 4. Problems found

Severity: **C** critical, **H** high, **M** medium, **L** low.

| #   | Sev | Problem                                                                                                                                                        | Status                                                                                               |
| --- | --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 1   | C   | Pricing did not match the business model (three USD credit tiers, no trial, no per-seat price)                                                                 | **Fixed**: Team plan €15/user/month, one-month card-required trial, seat sync                        |
| 2   | C   | No protection against repeat free trials                                                                                                                       | **Fixed**: one trial per workspace and per canonical email (hashed), card required                   |
| 3   | C   | Portal super-admin = first account created; on a public sign-up deployment that is whoever registers first                                                     | **Fixed** for hosted mode: only `PLATFORM_ADMIN_EMAILS`                                              |
| 4   | H   | API-key vault fell back to a key hardcoded in source when no secret was set                                                                                    | **Fixed** for hosted mode: refuses to encrypt                                                        |
| 5   | H   | SSH runner trusted any server host key (MITM could capture customer server passwords)                                                                          | **Fixed**: known_hosts or pinned SHA-256 fingerprint                                                 |
| 6   | H   | Hugging Face token hardcoded in `scripts/agency/upload_hf.py`                                                                                                  | Kept out of Git (local exclude). **Revoke/rotate it** — it was on disk in plain text                 |
| 7   | H   | Customer support email hardcoded to the upstream company (4 places)                                                                                            | **Fixed**: `VITE_SUPPORT_EMAIL`                                                                      |
| 8   | H   | Product branding is upstream's ("OpenSEO" name, logo, ~20 links to openseo.so docs/blog)                                                                       | **Open**: needs your brand name and domain                                                           |
| 9   | M   | Two pricing systems coexist: upstream Autumn tiers and the earlier session's KV "portal" plans with payment links and manual approval (no webhook enforcement) | **Open**: hosted mode uses Autumn; the portal plan editor should be hidden or removed in hosted mode |
| 10  | M   | 12 lint errors in `src/server/portal/workspaceVault.ts` (earlier session code)                                                                                 | **Fixed**                                                                                            |
| 11  | M   | `scripts/agency/*` are personal operations scripts for other sites, mixed into the product repo                                                                | Excluded from Git; move them to a separate private repo                                              |
| 12  | M   | Full unit-test suite takes > 15 min on this Windows machine                                                                                                    | See `TEST_REPORT.md`                                                                                 |
| 13  | L   | 30-day money-back guarantee text is upstream's business promise                                                                                                | Hidden on the Team plan screen; still shown in the legacy tier flow                                  |
| 14  | C   | Portal policy applied on hosted deployments: every new workspace got a "Free Trial" policy capping SEO-data calls at 50/month, even for paying customers       | **Fixed**: portal policy only outside hosted mode                                                    |
| 15  | H   | First hosted sign-up could adopt the local admin's leftover workspace                                                                                          | **Fixed**: password mode only                                                                        |
| 16  | H   | Self-hosted (Docker) installs opened public registration by default                                                                                            | **Fixed**: closed by default, operator opts in                                                       |
| 17  | H   | Account erasure failed on any hosted deployment without PostHog configured (GDPR deletion never completed)                                                     | **Fixed**, tested                                                                                    |
| 18  | M   | DataForSEO client retried on every thrown error, including "treg balance empty"                                                                                | **Fixed**: retries only network errors                                                               |
| 19  | M   | ~89 unit tests were failing on the branch (earlier-session changes never run against the suite)                                                                | **Fixed** except environment timeouts; see `TEST_REPORT.md`                                          |

## 5. What cannot be done from code alone

- Stripe and Autumn accounts, keys and plan configuration (guide:
  `deploy/autumn/README.md`).
- Legal: terms of service, privacy policy, data processing agreement,
  imprint (Austria: Impressum, ECG/UGB), VAT registration and OSS scheme.
  The app has terms-acceptance plumbing; the texts must be yours.
- Brand name, domain, logo.
- DataForSEO account with prepaid balance ($50 minimum deposit).
- Security certifications (ISO 27001, SOC 2) are organisational audits, not
  code. Nothing here claims them.
