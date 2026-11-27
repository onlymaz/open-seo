# Architecture (SaaS deployment)

## Runtime

```
Browser ──> Cloudflare Worker "open-seo" (TanStack Start: pages + server functions + /mcp)
               │  D1 (SQLite) or Postgres        ← all product data, per organization
               │  KV                              ← caches, OAuth state, portal settings
               │  Durable Objects / Workflows     ← long jobs: audits, rank checks, agent runs
               │  Cron: every 5 min + 03:17 daily ← schedulers (rank tracking, check-ups, agency)
               └─> Worker "open_seo_audit"        ← site-audit crawler
External: Autumn → Stripe (billing), Loops (email), DataForSEO (SEO data),
          OpenRouter (LLMs), Google OAuth (Search Console, GA4), Turnstile.
```

`AUTH_MODE=hosted` is the SaaS mode: public sign-up with Better Auth, billing,
email, captcha. Other modes (`password`, `cloudflare_access`, `local_noauth`,
`everyapp`) are self-hosting variants and keep working.

## Code layout

- `src/routes/` pages and HTTP routes; `src/serverFunctions/` RPC endpoints
  (each uses `requireAuthenticatedContext`, which resolves user, organization
  and role server-side).
- `src/server/features/<feature>/services|repositories` business logic and
  data access; every query is scoped by `organizationId`.
- `src/server/billing/` billing seam. `team-plan.ts` (new) is the per-seat
  plan: checkout, trial eligibility, seat sync.
- `src/db/*.schema.ts` SQLite, `src/db/pg/*.schema.ts` Postgres; migrations in
  `drizzle/sqlite` and `drizzle/pg`, kept in parity by
  `src/db/schema-parity.test.ts`.

## Tenancy and roles

Organization = workspace = billing customer (the Autumn customer id is the
organization id). Roles: owner (billing, ownership), admin, member. Platform
super-admin (cross-tenant dashboard) is only an email in
`PLATFORM_ADMIN_EMAILS` on hosted deployments.

## Billing flow (Team plan)

1. Owner clicks **Start free month** → `createTeamPlanCheckout` → Autumn
   `billing.attach` with `seats = member count` and, if eligible, a
   one-month card-required trial → Stripe Checkout.
2. Stripe → Autumn → webhook `POST /api/autumn/webhook` (Svix signature
   verified) → `syncAutumnCustomerStatus` stores the status and records the
   trial redemption (`billing_trial_redemptions`, hashed keys).
3. Feature gates call Autumn `check` for `paid_plan` / `usage_credits`
   server-side; paid data calls hold and settle credits.
4. Member joins/leaves → `scheduleTeamPlanSeatSync` → Autumn
   `billing.update` with the new seat count (Stripe prorates).
5. Cancel, card update, invoices: Stripe customer portal from Billing.

## Background work

Crons dispatch due schedules; long work runs in Cloudflare Workflows with
step-level retries (rank checks, audits, agency runs). Execution history:
audit, rank-check and agency run tables; agency runs keep an append-only
event trace and record the human approval for changes to live sites.
