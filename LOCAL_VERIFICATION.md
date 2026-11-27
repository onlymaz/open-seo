# Local Verification: What Works on This PC

**Date:** 2026-11-19 · **Where:** `http://localhost:3001` (dev server, `AUTH_MODE=local_noauth`) · **Branch:** `feat/agency-phase1`
**Keys set:** none (no DataForSEO, no Google, no OpenRouter). **Cost of everything below: $0.**

Every result here comes from a live run today. Nothing was mocked.

---

## 1. Summary

| Area                                     | Result                                                                                    |
| ---------------------------------------- | ----------------------------------------------------------------------------------------- |
| Web app: 14 pages opened                 | ✅ all load, none crash                                                                   |
| Site Audit started **from the web page** | ✅ 28/28 pages crawled, 11 issues found                                                   |
| Full agency cycle on text-humanize.com   | ✅ plan → crawl → quality check → summary → approved                                      |
| MCP tools that need no key               | ✅ 29 called live; all returned data or a correct "not set up yet" message                |
| Features needing a paid key              | ⛔ blocked as expected (DataForSEO, OpenRouter)                                           |
| Search Console / Analytics               | ⛔ needs a free Google login app first (see `docs/SELF_HOSTING_GOOGLE_SEARCH_CONSOLE.md`) |

---

## 2. Web pages

| Page                                                                                   |  Loads  | What you see without keys                                                             |
| -------------------------------------------------------------------------------------- | :-----: | ------------------------------------------------------------------------------------- |
| Dashboard                                                                              |   ✅    | Site health works; **Backlinks card shows "Something went wrong"** (needs DataForSEO) |
| Site Audit                                                                             |   ✅    | **Fully usable**                                                                      |
| Reports                                                                                |   ✅    | Empty list, usable                                                                    |
| Context                                                                                |   ✅    | Usable (business overview, competitors, key pages)                                    |
| Project settings / Integrations                                                        |   ✅    | GSC + GA4 say "not configured"; IndexNow works                                        |
| Projects                                                                               |   ✅    | Create and switch projects                                                            |
| Keyword Research, Domain Overview, Backlinks, Rank Tracking, Local SEO, Saved Keywords | ✅ load | Need DataForSEO to return data                                                        |
| Prompt Tracking, Prompt Explorer                                                       | ✅ load | Ask for an OpenRouter key (paid AI)                                                   |
| GSC Insights                                                                           | ✅ load | "Google Search Console not configured"                                                |

**Usability problems found, and fixed the same day (commit after `2dcc4b9`):**

1. ~~The DataForSEO pop-up opened on every page.~~ It now shows only on Keywords, Saved, Rank Tracking, Local SEO, Domain, Backlinks and Brand lookup, and **only once**: after Dismiss, those pages show a banner instead. Verified in the browser: no pop-up on Dashboard or Site Audit; pop-up on Keywords; after Dismiss, only the banner on Backlinks.
2. ~~Red "Something went wrong" on the dashboard.~~ The "New backlinks" card and the Backlinks tab now say "This card needs a DataForSEO API key… Everything else on this dashboard works without it", with a link to the setup steps. Verified: no red error on the dashboard.
3. ~~No agency page.~~ New **Agency** page in the sidebar (AI Tools → Agency). Verified in the browser:
   - "Start agency run" on text-humanize.com moved by itself through crawl → check findings → waiting for approval in about 2 minutes, with no script needed
   - findings show severity, page count, sample URLs and "checked"
   - **Approve findings** closed the run ("Run approved and closed…") and the badge changed to Approved
   - a bug found during the test was fixed: the status badge lagged until the run finished, and now it updates at each step ("Crawling the site" → "Checking findings")
   - **Reject** (it needs a note) is covered by the decision tests and the live approval script. It was **not** clicked in the browser, because you were using the page at the time.

Still seen in the browser console: `GET /api/auth/get-session → 404`, once per page load. This is expected with no login (`local_noauth`) and harmless.

## 3. Site Audit, used the way a person would

Typed `https://text-humanize.com` → **Start Audit** → "Audit started!" → finished.

|            |                                                                                                                   |
| ---------- | ----------------------------------------------------------------------------------------------------------------- |
| Audit      | `ecae1340-8dde-4f57-ac6f-7667e544b841`                                                                            |
| Pages      | 28 / 28                                                                                                           |
| Issues     | 11 across 3 types (all `info`): meta description too long (6 pages), slow server response (4), title too long (1) |
| Lighthouse | off (it needs a renderer this local setup doesn't have)                                                           |

## 4. Agency cycle (live)

`node scripts/agency/run-agency-cycle.mjs https://text-humanize.com 50 approve`

| Step                | Result                                                  |
| ------------------- | ------------------------------------------------------- |
| Director plans      | run `run_bbe5db1b-…`, 3 tasks                           |
| Specialist crawls   | audit `b268f246-…`, 28 pages                            |
| Quality Controller  | 2 findings, **both validated** against the audit record |
| Director summary    | verdict `pass` → `awaiting_approval`                    |
| Human decision      | approved → `completed / approved`                       |
| Publishing / emails | none                                                    |

Evidence: `docs/agency/cycle-text-humanize-com.json`.

**Why the agency found 2 issue types and the page audit found 3:** the two crawls differ only by "Slow server response" (4 pages), which appeared in the first crawl and not the second. That measures response time, which changes from one crawl to the next. The agency reported exactly what its own crawl found, so this isn't a bug. It does mean timing-based findings should only be reported after they repeat across crawls. That's the "finding lifecycle" item in the roadmap.

## 5. MCP tools (what an AI agent can call)

`node scripts/agency/mcp-bulk-probe.mjs`: calls every read-only tool with no arguments. Write and paid tools are deliberately **not** called.

| Outcome                                          | Count | Notes                                                                                                              |
| ------------------------------------------------ | ----: | ------------------------------------------------------------------------------------------------------------------ |
| Called, returned data or a correct guard message |    29 | projects, context, audit results, reports, agency runs; GA4/GSC answer "not connected" with a link                 |
| Correctly asked for missing IDs                  |     9 | e.g. `get_report` needs a report id                                                                                |
| Guard messages flagged as errors                 |     2 | `estimate_ai_visibility_cost`, `export_ai_visibility_data`: "set up AI tracking first". These are correct messages |
| Blocked by DataForSEO                            |     1 | `list_business_categories`                                                                                         |
| Not called on purpose (write or paid)            |    49 | covered by tests and by the live agency and approval runs                                                          |

## 6. What this means

**Ready to use today, free:** Site Audit (crawl, issues, pages), Projects, Context, Reports, IndexNow, and the agency loop (audit → quality check → your approval).

**Free, after a one-time Google setup:** Search Console and Analytics.

**Paid only:** keyword, competitor, backlink and local data (DataForSEO); AI-answer tracking (OpenRouter).

**Not built yet:** agency pages in the web app, client reports from agency runs, and repeat-before-report for flaky findings.

## 7. How to repeat this

```powershell
cd C:\Users\onlym\development\open-seo
pnpm dev                                                           # leave running
node scripts/agency/run-agency-cycle.mjs https://your-site.com 50 none   # audit + QC, waits for you
node scripts/agency/mcp-bulk-probe.mjs                             # tool check
```

---

## 8. Simple mode for non-experts (added 2026-11-19, evening)

**Website check-up** is now the landing page (`/` → `/p/<project>/checkup`). The sidebar shows only _Your website_: Check-up, Agency, Reports. Everything else is behind **Show advanced tools**.

| Feature                                                | Verified in the browser                                                                                                                                                |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Score 0–100 with a plain verdict                       | text-humanize.com: **98, "Your site is in good shape"**, 2 things to fix                                                                                               |
| Plain-language problem cards (what, why, minutes, who) | "6 description(s) are too long · about 3 min · You can do this"                                                                                                        |
| **Show me how**                                        | numbered steps + the actual pages to fix (5 of 6 shown)                                                                                                                |
| **Check again**                                        | started a real 28-page check, the page showed live progress and updated on its own when it finished                                                                    |
| Since your last check                                  | compares only checks of the **same** site (a bug comparing against an example.com test run was found and fixed)                                                        |
| **Download report**                                    | standalone HTML file, print to PDF; page addresses are escaped (tested)                                                                                                |
| Show / hide advanced tools                             | 3 items → 17 items → 3 items; the choice is remembered                                                                                                                 |
| **Weekly autopilot** switch                            | on → "Next check: Thursday, November 26"                                                                                                                               |
| Autopilot scheduler                                    | made the schedule due, triggered the 5-minute cron: `[checkup] started 1 weekly check(s)`, audit ran, next check moved a week ahead; triggered again: **no duplicate** |

Plain-language copy exists for **all 33** audit issue types (a test fails if one is missing). Score formula: 100 minus, per problem type, 15 (critical) / 6 (warning) / 2 (minor) × (0.5 + 0.5 × share of pages affected).

Tests: `src/shared/checkup.test.ts` (11), `src/client/features/checkup/checkup-report.test.ts` (4), `src/server/features/checkup/autopilot.test.ts` (7, mocked), schema parity (304) with the new `checkup_schedules` table.

**Not built yet (free, but larger):** applying fixes for you (needs a WordPress plugin or similar on the customer's site). Search Console and Analytics connect from the check-up page, but the one-time Google app setup is still needed.
