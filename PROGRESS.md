# Progress log

Branch `feat/saas-production`, based on `feat/agency-phase1`. Nothing pushed
or deployed.

## 27.11.2026

| Commit | What |
| --- | --- |
| `7de9abb` | Checkpoint of the earlier sessions' 211 uncommitted changes (personal `scripts/agency/*` kept out of Git: they contain a live token and hosting details) |
| `46389fb` | Team plan: €15/user/month, one-month card-required trial, one trial per workspace and per canonical email, seat sync on join/leave; migrations SQLite `0075`, Postgres `0053` |
| `647af3b` | Security: no first-signup super-admin on hosted; vault refuses built-in key on hosted; SSH host-key verification |
| `f6d8e22` | Subscribe page shows the Team plan; support email configurable |
| `ccb800d` | Fixed earlier-session regressions: portal quota capping hosted customers at 50 calls, first-signup workspace adoption, Docker sign-up open by default, DataForSEO retry bug, vault lint errors; ~85 failing tests fixed |
| `3d1c94a` | GDPR erasure works without PostHog |
| (next) | Documents |

## How to resume

1. Read `IMPLEMENTATION_PLAN.md` (open items P0 8–12, P1 13, 15–17).
2. `pnpm install`, `pnpm types:check`, `pnpm test:ci`.
3. Billing code: `src/server/billing/team-plan.ts`; setup guide
   `deploy/autumn/README.md`.
