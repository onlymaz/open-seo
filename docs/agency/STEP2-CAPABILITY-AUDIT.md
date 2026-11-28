# Step 2 — MCP tool & skill capability audit

Ran against a **live local instance**, not just source. Repo `C:\Users\onlym\development\open-seo`, commit `780782f`, `AUTH_MODE=local_noauth`.

Everything below is either a live call result or a measured static fact. Where a tool was not executed, it says so.

## Method

| Step | What was done                                                                        | Artefact                                                                            |
| ---- | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| 1    | Static extraction of tool definitions, annotations, providers, tests                 | `scripts/agency/capability-audit.mjs` → `capability-matrix.csv`                     |
| 2    | `initialize` + `tools/list` against `http://localhost:3001/mcp`                      | `mcp-runtime-probe.json`                                                            |
| 3    | Targeted calls with real arguments (projects, audit, GSC, GA4, DataForSEO, IndexNow) | `mcp-runtime-probe.json`                                                            |
| 4    | Bulk call of **every** read-only tool with an empty argument object                  | `mcp-bulk-probe.json`                                                               |
| 5    | Merge: server `tools/list` is the source of truth, static data joined by name        | `scripts/agency/build-matrix.mjs` → `CAPABILITY-MATRIX.md`, `matrix-summary.json`   |
| 6    | Existing MCP test suite                                                              | `pnpm exec vitest run src/server/mcp` → **43 files, 282 tests, all passed (161 s)** |

Reproduce:

```sh
node scripts/agency/capability-audit.mjs
node scripts/agency/mcp-probe.mjs http://localhost:3001
node scripts/agency/mcp-bulk-probe.mjs http://localhost:3001
node scripts/agency/build-matrix.mjs
```

## Headline numbers

| Metric                                                          | Value                                                                   |
| --------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Tools advertised to a plain MCP client                          | **85**                                                                  |
| Tools advertised to an MCP-Apps client                          | **87** (adds `show_serp_results`, `show_search_console_performance`)    |
| Tools the static parser found                                   | 87 — 2 were UI-only, so "87 tools" is only true for app-capable clients |
| Verified by live execution                                      | **34**                                                                  |
| … of those, returned real data                                  | **16**                                                                  |
| … of those, returned a correct precondition guard               | **18**                                                                  |
| Blocked by a missing paid credential                            | **8**                                                                   |
| Reachable but not exercised (write/destructive or required IDs) | **45**                                                                  |
| Skills                                                          | **28** — 15 SEO-facing, 13 repo-maintainer                              |

Verification ladder used in the matrix: `missing` → `blocked` → `partially-verified` → `verified`.

## What actually works right now, with zero paid API keys

**The site-audit engine is a genuine free capability.** `run_site_audit` started a crawl of `https://text-humanize.com` and it **completed 28/28 pages**, with issues, pages, and Lighthouse data readable through `get_audit_issues`, `get_audit_pages`, `get_audit_lighthouse`. No DataForSEO, no OpenRouter, no Google.

Other verified-with-data tools:

```
list_projects · get_project_context · get_ai_visibility_results · get_ai_visibility_sources
get_ai_visibility_trend · get_audit_status · get_audit_issues · get_audit_pages
get_audit_lighthouse · list_site_audits · list_reports · list_report_templates
list_search_console_sites · list_google_analytics_properties · whoami
run_site_audit · submit_indexnow_urls
```

`whoami` returns: `Account: admin@localhost  Mode: self-hosted  Scopes: none`.

## Blocked: everything that needs SEO market data

Confirmed at runtime — the error is literal, not inferred:

```
Missing required environment variable: DATAFORSEO_API_KEY
```

| Blocked tool                     | Capability lost without it                    |
| -------------------------------- | --------------------------------------------- |
| `get_domain_overview`            | competitor traffic / ranked-keyword estimates |
| `get_domain_keyword_suggestions` | domain → keyword ideas                        |
| `get_keyword_metrics`            | volume, KD, CPC for known keywords            |
| `get_backlinks_overview`         | backlink profile                              |
| `search_local_businesses`        | local pack / GBP discovery                    |
| `list_business_categories`       | local SEO categories                          |
| `get_serp_results`               | SERP results (fails per-item inside a 200)    |
| `research_keywords`              | keyword ideas (fails per-item inside a 200)   |

Plus two **partial** blockers that don't advertise their failure properly:

- `get_serp_results` and `research_keywords` return `isError: false` with `… FAILED — Missing required environment variable: DATAFORSEO_API_KEY` inside the payload (`0 of 1 queries succeeded`).

That is the single biggest autonomy hazard found: an agent that only checks `isError` will record "researched" for work that never happened. Any agency loop must parse per-item status, not just the transport-level flag.

## Correctly-guarded tools (working, just not connected)

These executed and returned actionable guidance instead of failing:

- 9 × GA4 tools → `Google Analytics is not connected for this project. Continue here: http://localhost:3001/p/<id>/…`
- `get_search_console_performance`, `get_search_opportunities` → `not configured for Search Console yet. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET…`
- `get_ai_visibility_tracker`, `estimate_ai_visibility_cost`, `export_ai_visibility_data` → "set your project's website / no baseline run"
- `get_rank_tracker`, `get_suggested_keywords`, `list_reports`, `list_saved_keywords` → empty-state messages

They become real capability after a free Google OAuth app is registered — no spend required.

## Authentication

| Mode                     | MCP auth                                                                                                                 | Verified      |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ------------- |
| `local_noauth` (current) | **none** — `initialize` and `tools/call` succeed unauthenticated as `admin@localhost`, scopes `none`                     | yes, live     |
| hosted                   | OAuth 2.x via `workers-oauth-provider`, scope `mcp`, PKCE, refresh + revocation (covered by `oauth-refresh.e2e.test.ts`) | by test suite |
| API key                  | account-scoped key → org; 401 invalid, 403 revoked/no-org, 429 rate-limited (`api-key-auth.test.ts`)                     | by test suite |

Project-scoped tools additionally re-authorize `projectId` against the caller's organization (`withMcpProjectAuth` → `FORBIDDEN` otherwise), verified by `project-auth.test.ts`.

**Consequence for the agency:** the local instance has no auth boundary. Bind it to loopback only; never expose port 3001.

## Read/write split

| Kind                                   | Count | Notes                                                                                      |
| -------------------------------------- | ----- | ------------------------------------------------------------------------------------------ |
| read (advertised `readOnlyHint: true`) | 39    | 31 called; 8 skipped because they need real IDs (`runId`, `reportId`, `trackerId`, `urls`) |
| read-with-side-effects                 | 27    | reads that spend credits or start workflows                                                |
| write                                  | 6     |                                                                                            |
| write-destructive                      | 12    | annotation is conservative — it marks `save_*` destructive                                 |

Destructive/write tools were **deliberately not bulk-executed**. They need an approval gate before an autonomous loop may call them: `delete_report`, `delete_report_template`, `delete_site_audit`, `save_keywords`, `save_report`, `save_report_template`, `save_project_website_setup`, `update_project_context`, `set_report_sharing`, `remove_rank_tracking_keywords`, `remove_saved_keywords`, `update_ai_research_keywords`.

## Test coverage

- 43 MCP test files (18 server-level + 21 tool-level + 4 support), **282 tests passing**.
- Notable: `output-schema-contract.test.ts`, `output-schema-validation.test.ts`, `input-rejection.test.ts`, `project-auth.test.ts`, `oauth-refresh.e2e.test.ts`, `tool-text-output.test.ts`.
- **75 of 87** tools are referenced by at least one test file (by tool name, exported symbol, or test filename); 12 have no test reference at all. Reference ≠ assertion depth, so this is a floor, not a guarantee.

## Skills

28 skills, all with valid frontmatter, **0 references to non-existent MCP tools** — every snake_case tool name they mention exists in `tools/list`.

- **SEO-facing (15):** `keyword-research`, `keyword-clustering`, `seo-audit`, `seo-coach`, `ai-prompt-research`, `ai-visibility-audit`, `competitive-landscape`, `competitor-analysis`, `link-prospecting`, `local-seo`, `seo-report`, `seo-project-setup`, `setup-openseo`, `verify-local-mcp`, `evaluate-skill`
- **Repo-maintainer (13):** `merge-ready`, `review-brief`, `review-simplify`, `review-ui-states`, `papercuts`, `takeover`, `test-audit`, `create-repo-skill`, `deslop`, `simple-issue-description`, `observability-triage`, `openseo-release-notes`, `openseo-review-web-content` — dead weight for an agency product.

Skills are instructions, not capabilities: they cannot execute anything the tools cannot. Ten of the fifteen SEO skills depend on DataForSEO data and are therefore _unusable until a key exists_ — `keyword-research`, `keyword-clustering`, `competitor-analysis`, `competitive-landscape`, `link-prospecting`, `local-seo`, `ai-prompt-research`, `ai-visibility-audit` among them.

## Autonomy suitability

| Tier                           | Meaning                                | Tools                                                                                |
| ------------------------------ | -------------------------------------- | ------------------------------------------------------------------------------------ |
| **A — safe to run unattended** | read-only, verified, no spend          | audit family (6), projects/context (2), lists (4), AI-visibility reads (3), `whoami` |
| **B — safe with budget guard** | works, mutates state or spends credits | AI-visibility estimate/export, `submit_indexnow_urls`                                |
| **C — needs human approval**   | writes/destructive                     | 18 tools listed above                                                                |
| **D — blocked**                | needs DataForSEO credential            | 8 tools                                                                              |
| **E — needs Google OAuth**     | free but unconfigured                  | 11 GSC/GA4 tools                                                                     |

## Deliverables

- `docs/agency/CAPABILITY-MATRIX.md` — readable, grouped by classification
- `docs/agency/capability-matrix.csv` — 115 rows (87 tool rows incl. 2 phantom, 28 skill rows) with name, path, functionality, provider, cost, auth, read/write, tests, verification result, suitability, classification
- `docs/agency/mcp-runtime-probe.json`, `docs/agency/mcp-bulk-probe.json` — raw evidence
- `scripts/agency/*.mjs` — repeatable audit harness
