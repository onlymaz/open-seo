# Deployment guide (hosted SaaS on Cloudflare)

Two ways to put the app online:

- **Free demo** (below): password accounts, no payments. Good for showing the
  product to people you invite.
- **Paid SaaS** (sections 1 to 6): public sign-up, free trial and €15 per user
  per month through Stripe. Needs Workers Paid ($5/month) and the accounts
  listed under Requirements. Run the Stripe test-mode journey in
  `deploy/autumn/README.md` first.

## Free demo on Cloudflare's free plan

1. In the Cloudflare dashboard, open **Workers & Pages** once (this creates
   your workers.dev subdomain) and **R2** once (Cloudflare asks for a card to
   turn R2 on, even within the free tier; nothing is charged within it).
2. Log in from this folder:
   `pnpm alchemy login deploy/alchemy/alchemy.run.ts`, then
   `pnpm alchemy cloudflare bootstrap`.
3. In `.env.selfhost` (git-ignored, already created from
   `deploy/.env.selfhost.example`), set `DATAFORSEO_API_KEY` and, before
   showing the app to anyone, the `VITE_LEGAL_*` lines with your name,
   address, country and contact email. They fill in `/legal/privacy` and
   `/legal/terms`, which show `[PLACEHOLDERS]` until set.
4. `pnpm deploy:selfhost --yes`, then open the printed URL at once and create
   the administrator account (the first account to sign up becomes it).
5. Invite people from Settings → Members. Free-plan limit: site audits stop
   after about 40 pages.

Remove it again with the teardown step in `docs/SELF_HOSTING_CLOUDFLARE.md`.

## Requirements

- Cloudflare account with Workers Paid ($5/month: Workflows, Durable Objects,
  cron and D1 limits need it).
- Node 22+, pnpm 10 (`corepack enable`).
- Accounts: Stripe, Autumn, Loops, DataForSEO, Google Cloud (OAuth client for
  sign-in, Search Console and GA4), Cloudflare Turnstile, optionally
  OpenRouter and PostHog.

## 1. Install and check locally

```
pnpm install --frozen-lockfile
pnpm run types:check
pnpm run test:ci
pnpm build
```

## 2. Cloudflare resources

`wrangler.jsonc` declares the D1 database, KV, Workflows, Durable Objects,
the audit Worker and the crons. Create the D1 database and KV namespace with
`wrangler d1 create` / `wrangler kv namespace create` and put their IDs into
`wrangler.jsonc`.

## 3. Secrets (`wrangler secret put NAME`)

Required in hosted mode: `AUTH_MODE=hosted` (var), `BETTER_AUTH_URL`,
`BETTER_AUTH_SECRET`, `STORAGE_SECRET_KEY`, `AUTUMN_SECRET_KEY`,
`AUTUMN_WEBHOOK_SECRET`, `DATAFORSEO_API_KEY`, `LOOPS_API_KEY` (and the Loops
transactional template IDs the app uses), `GOOGLE_CLIENT_ID`,
`GOOGLE_CLIENT_SECRET`, `TURNSTILE_SECRET_KEY`, `PLATFORM_ADMIN_EMAILS`.
Build-time: `TURNSTILE_SITE_KEY`, `VITE_SUPPORT_EMAIL`, `VITE_BRAND_NAME` (your
product name; default "SEO Tracker"), and `VITE_LEGAL_NAME`,
`VITE_LEGAL_ADDRESS`, `VITE_LEGAL_COUNTRY`, `VITE_LEGAL_EMAIL`,
`VITE_LEGAL_VAT_ID` for the Privacy Policy and Terms pages. Replace `src/public/transparent-logo.png`
and the favicons with your logo.
Optional analytics: `POSTHOG_PUBLIC_KEY`, `POSTHOG_HOST`; if you set them,
also set `POSTHOG_PROJECT_ID` and `POSTHOG_ACCOUNT_DELETION_API_KEY`, or
account deletion (GDPR erasure) will fail. See `.env.example`
for the full list and comments. Never commit them.

## 4. Database migrations

```
pnpm db:migrate:prod        # D1: applies drizzle/sqlite migrations
# or, for Postgres:
pnpm db:migrate:pg
```

Migrations are additive and run before each deploy (`pnpm deploy` does it).

## 5. Deploy

```
pnpm deploy
```

builds and deploys the audit Worker, then the app Worker. Point your domain
at it in the Cloudflare dashboard and set `BETTER_AUTH_URL` to that URL.

## 6. After deploy

- `GET https://YOUR-DOMAIN/api/health` → `{"status":"ok"}`.
- Autumn webhook URL → `https://YOUR-DOMAIN/api/autumn/webhook`.
- Google OAuth redirect URIs → your domain.
- Logs: `wrangler tail`, or Workers Logs in the dashboard (errors also go to
  PostHog when configured).
- Backups: D1 Time Travel restores any minute of the last 30 days
  (`wrangler d1 time-travel restore`). Test a restore into a copy once.

## CI/CD

`.github/workflows/ci.yml` runs format, Knip, typecheck, lint, unit tests and
both builds on every push and pull request. The upstream
`deploy-production.yml` targets the upstream repository; adapt the repository
name and secrets before using it for your deployment.

## Docker alternative

`deploy/standalone/` builds a single-server edition (self-hosted accounts,
no Autumn billing). It is not the SaaS billing setup.
