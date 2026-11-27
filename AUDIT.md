# OpenSEO — repo audit (fork `onlymaz/open-seo`)

Scanned locally at `C:\Users\onlym\development\open-seo` — commit `780782f` (2026-11-17), shallow clone (depth 1).

## Verdict

Not a thin MVP or a scrape of someone's SaaS. This is a full production SaaS codebase: ~198k lines, 293 test files, dual SQLite/Postgres schema, Cloudflare Workers runtime, a real MCP server with 87 tools, and 28 agent skills. It also still contains the _commercial_ parts of the hosted business (billing, Stripe, referrals, telemetry), which are dead weight — and possible liability — in a self-host fork.

## Size

| Metric       | Value                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------- |
| TS/TSX files | 1,416                                                                                             |
| Lines (src)  | ~197,600 (incl. 10,946 generated `worker-configuration.d.ts`, 1,645 generated `routeTree.gen.ts`) |
| `src/server` | 598 files, 95,153 lines                                                                           |
| `src/client` | 534 files, 63,215 lines                                                                           |
| `src/routes` | 74 route files, 7,027 lines                                                                       |
| `src/shared` | 58 files, 5,653 lines                                                                             |
| `src/db`     | 44 files, 4,771 lines                                                                             |
| Test files   | 293 (vitest + @playwright/test)                                                                   |
| Runtime deps | 53                                                                                                |
| Dev deps     | 34                                                                                                |

## Feature map (server LOC, non-test)

| Feature         | LOC   | What it is                                                                       |
| --------------- | ----- | -------------------------------------------------------------------------------- |
| ai-visibility   | 4,103 | Prompt tracking across ChatGPT/Perplexity/Claude/etc., citations, share-of-voice |
| keywords        | 2,403 | Keyword research, clustering, volume/CPC/KD, SERP reads                          |
| rank-tracking   | 2,336 | Positions over time, workflows, retries, cost estimation                         |
| audit           | 2,298 | Site crawler, Lighthouse, issue detection                                        |
| ga4             | 1,961 | GA4 properties, traffic, ecommerce, key events                                   |
| sam             | 1,836 | In-app AI chat over project data                                                 |
| projects        | 1,209 | Project/workspace + website research                                             |
| local-seo       | 1,161 | Local rank grid, business profile, reviews, Maps                                 |
| ai-search       | 1,160 | Prompt explorer, cited sources, share of voice                                   |
| reports         | 1,113 | Dynamic reports, templates, public share links                                   |
| google          | 1,086 | Google OAuth / Search Console / Analytics plumbing                               |
| backlinks       | 887   | Backlink profile, referring domains, rows                                        |
| project-context | 854   | Project memory / context docs                                                    |
| dashboard       | 703   | Website dashboard                                                                |
| gsc             | 702   | Search Console performance                                                       |
| domain          | 684   | Domain overview, ranked keywords, relevant pages                                 |
| activation      | 420   | Onboarding                                                                       |
| indexnow        | 260   | URL submission to IndexNow                                                       |

Client mirrors this: ai-visibility 40 files/5.9k LOC, rank-tracking 30/5.1k, keywords 33/3.8k, audit 19/3.4k, backlinks 21/3.2k, billing 24/2.3k.

## Architecture

- **Frontend**: React 19, TanStack Router/Start/Query/Form/Table, Base UI (not Radix), 33 UI primitives, Tailwind-ish shadcn setup.
- **Backend**: TanStack server functions → services → repositories (per `AGENTS.md`). 12,000+ lines of `src/server/lib` vendor clients.
- **Data**: Drizzle ORM with **two parallel schemas** — `src/db/*.schema.ts` (SQLite/D1, 49 `sqliteTable`s) and `src/db/pg/*` (Postgres). All queries must stay dialect-agnostic.
- **Runtime**: Cloudflare Workers. Bindings in `wrangler.jsonc`: D1, R2, KV, Durable Objects, Workflows. Separate audit worker (`wrangler.audit.jsonc`).
- **Three deploy paths**: `wrangler` (Cloudflare), `deploy/standalone` (Docker Compose, prebuilt `ghcr.io/every-app/open-seo-standalone`), `deploy/alchemy` + `everyapp.config.ts` (EveryApp).
- **Scheduled work**: Workflows (`RankCheckWorkflow`, `AiVisibilityWorkflow`, scheduled collection jobs).

## Agent surface (the interesting half)

- **MCP server** at `src/server/mcp` — **87 tools**: projects, keywords, SERP, rank tracking, backlinks, domain, site audit, AI visibility, GSC, GA4, local SEO, reports, widget tools. OAuth provider + API-key auth + guest accounts, JSON schemas, structured output.
- **28 skills** in `.agents/skills/` (keyword-research, keyword-clustering, seo-audit, seo-coach, ai-visibility-audit, competitive-landscape, link-prospecting, local-seo, seo-report, seo-project-setup, ai-prompt-research, plus internal ones like review-simplify, deslop, papercuts).
- Plugin manifests for Claude Code, Cursor, plus `.agents/plugins/marketplace.json`.

## External services (what costs money)

| Service                     | Role                                                                    | Cost                                                                             |
| --------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| DataForSEO                  | Every SEO dataset: keywords, SERP, backlinks, domain, rank, LLM answers | **Paid, prepaid, per call**                                                      |
| treg                        | Alternative reseller for the same DataForSEO data                       | Paid per call                                                                    |
| OpenRouter                  | SAM chat, website research                                              | Paid (can repoint to Ollama/vLLM via `OPENROUTER_BASE_URL` + `OPENROUTER_MODEL`) |
| Context.dev                 | JS rendering for audits (optional)                                      | Paid                                                                             |
| Google OAuth + GSC/GA4 APIs | Search performance (optional)                                           | Free, needs your own OAuth app                                                   |
| Google Maps API             | Local SEO map (optional)                                                | Paid                                                                             |
| Loops                       | Transactional email (verify/reset)                                      | Paid                                                                             |
| PostHog                     | Telemetry (optional; env-gated by `POSTHOG_PUBLIC_KEY`)                 | Free tier                                                                        |
| Cloudflare Turnstile        | Bot protection on auth                                                  | Free                                                                             |
| IndexNow                    | URL submission                                                          | Free                                                                             |
| Trustpilot                  | Review API (hosted marketing)                                           | —                                                                                |
| Stripe / Autumn             | Billing + credits (hosted product)                                      | —                                                                                |

## Hosted-service leftovers to strip in a fork

Counted 29 non-test files across `src/server/billing`, `src/server/stripe-projects`, `src/server/referrals`, `src/server/trustpilot`. Also present: `src/client/features/billing` (24 files), `billing` schema, `stripe-projects` schema, `telemetry` schema, credit/plan gating, referral and "free tools protection" logic. None of it is needed for self-hosting and all of it is surface area you'd have to keep secure.

## Fork state

```
origin    https://github.com/onlymaz/open-seo.git       (fork)
upstream  https://github.com/every-app/open-seo.git     (source)
branch    main @ 780782f, shallow (depth 1)
```

- License MIT — modification and redistribution fine. `package.json` still says `"private": true` and the OpenSEO name/brand is the authors' — rename before publishing anything.
- History is truncated: `git fetch --unshallow upstream` if you want to reverse-engineer _changes_ over time rather than the current snapshot.
- Upstream is very active (1,127 commits, 64 open PRs) — a hard fork will drift fast; decide early whether you rebase or stop tracking.

## Key seams for reverse engineering

1. `src/server/lib/dataforseo/` — one `createDataforseoClient()` behind almost every feature, plus `pricing.ts` cost tables. Swap or stub here to run free.
2. `src/server/features/*/services/*` — business logic is separated from transport; each feature is readable in isolation.
3. `src/server/mcp/tools/*` — self-describing tool definitions: the fastest way to learn the whole data model.
4. `docs/maintainers/specs/` — 21 design specs (project scoping, keyword data routing, audit crawl architecture, MCP credential scope, report templates) explain intent before code.
