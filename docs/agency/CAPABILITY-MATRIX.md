# OpenSEO capability matrix

Generated 2026-11-19T06:15:39.131Z from a running local instance (`http://localhost:3001/mcp`).

Verification levels, weakest to strongest:

| Level | Meaning |
| --- | --- |
| `missing` | Declared somewhere but not advertised by `tools/list` |
| `blocked` | Advertised and reached, but refuses to work (credential or auth) |
| `partially-verified` | Reachable and contract-enforced, but the data path was not exercised |
| `verified` | Called live against the local server and behaved correctly (either returned data or a truthful precondition guard) |

## Numbers

- `tools/list` advertises **85** tools; the static parser found **87**.
- Phantom (parsed but not advertised): show_search_console_performance, show_serp_results.
- Unparsed (advertised but missed statically): none.
- Verified by live execution: **34**.
- Blocked by a missing paid credential: **8**.
- Skills: 28 total — 15 SEO-facing, 13 repo-maintainer.

## Verified — returned real data (16)

| Tool | Provider | Read/Write | Cost | Verification |
| --- | --- | --- | --- | --- |
| `get_ai_visibility_results` | none (local DB only) | read | none | executed live: Scope: neutral prompts only. Branded diagnostics are excluded; these are not whole-run totals. Results: 0/0 result rows; 0/0 valid answers, 0 no- |
| `get_ai_visibility_sources` | none (local DB only) | read | none | executed live: Scope: neutral prompts only. Branded diagnostics are excluded; these are not whole-run totals. Sources: 0/0 cited pages; 0/0 valid answers, 0 no- |
| `get_ai_visibility_trend` | none (local DB only) | read | none | executed live: Last 7 days vs the 7 days before (neutral prompts). No finished baseline or scheduled run in the current period. Brand mentions: no eligible answ |
| `get_audit_issues` | OpenSEO audit worker (own Worker) | read | own compute | executed live: Audit 4bcd6693-77e2-456a-bd4e-4ab268964dc9 (https://text-humanize.com/): 7 issues across 2 issue types. [info] Meta description too long (meta-de |
| `get_audit_lighthouse` | OpenSEO audit worker (own Worker) | read | own compute | executed live: Audit 4bcd6693-77e2-456a-bd4e-4ab268964dc9 ran without Lighthouse, so it has no results. Call list_site_audits to find an audit that ran it, or s |
| `get_audit_pages` | OpenSEO audit worker (own Worker) | read | own compute | executed live: Audit 4bcd6693-77e2-456a-bd4e-4ab268964dc9: 28 pages. url \| status \| fetch \| title \| description \| words \| indexable \| depth \| in sitemap |
| `get_audit_status` | OpenSEO audit worker (own Worker) | read-with-side-effects | own compute | executed live: Audit 4bcd6693-77e2-456a-bd4e-4ab268964dc9 (https://text-humanize.com/): running — phase discovery, 0/50 pages. |
| `get_project_context` | none (local DB only) | read | none | executed live: # Project context ## Business overview _Empty_ ## Current goal _Empty_ ## Positioning _Empty_ ## Writing preferences _Empty_ ## Competitors _Empt |
| `list_google_analytics_properties` | Google Search Console API; Google Analytics Admin/Data API | read | free, OAuth app required | executed live: No Google account with Google Analytics access is connected to this OpenSEO user. Connect one here: http://localhost:3001/p/2e902e5f-f385-42ef-8f |
| `list_projects` | none (local DB only) | read | none | executed live: Projects (1): - 2e902e5f-f385-42ef-8f69-df10b4265926 Agency Probe (text-humanize.com) market:2840/en |
| `list_report_templates` | none (local DB only) | read | none | executed live: This project has no report templates. Reports use the running skill's own format. |
| `list_search_console_sites` | Google Search Console API; Google Analytics Admin/Data API | read | free, OAuth app required | executed live: No Google account with Search Console access is connected to this OpenSEO user. Connect one here: http://localhost:3001/p/2e902e5f-f385-42ef-8f69 |
| `list_site_audits` | OpenSEO audit worker (own Worker) | read | own compute | executed live: 4bcd6693-77e2-456a-bd4e-4ab268964dc9 https://text-humanize.com/ completed 28 pages no Lighthouse 2026-11-19 06:11:19 71769a97-516b-4ab6-b88e-2154 |
| `run_site_audit` | OpenSEO audit worker (own Worker) | read-with-side-effects | own compute | executed live: Audit 4bcd6693-77e2-456a-bd4e-4ab268964dc9 started for https://text-humanize.com. Poll get_audit_status until it finishes, then call get_audit_is |
| `submit_indexnow_urls` | IndexNow (Bing/Yandex) | read-with-side-effects | free | executed live: IndexNow key: 9432cf002d9440179ee50298d3f5e71f text-humanize.com: failed. No key file at the root of https://text-humanize.com. Upload it there,  |
| `whoami` | none (local DB only) | read-with-side-effects | none | executed live: Account: admin@localhost Mode: self-hosted Scopes: none |

## Verified — correct precondition guard (not connected) (18)

| Tool | Provider | Read/Write | Cost | Verification |
| --- | --- | --- | --- | --- |
| `estimate_ai_visibility_cost` | none (local DB only) | read | none | executed live, precondition guard: Set your project's website and pass proposed prompts, or save tracking before estimating. Read get_ai_visibility_tracker and  |
| `export_ai_visibility_data` | none (local DB only) | read | none | executed live, precondition guard: There is no baseline or scheduled run to export. Select a manual run explicitly if that is the evidence you want. Read get_ai |
| `get_ai_visibility_tracker` | none (local DB only) | read | none | executed live: AI tracking is not configured. To set it up, draft prompts with research_ai_visibility_prompts or generate_ai_visibility_prompts, then call save_ |
| `get_google_analytics_audience_breakdown` | Google Search Console API; Google Analytics Admin/Data API | read | free, OAuth app required | executed live: Google Analytics is not connected for this project. Continue here: http://localhost:3001/p/2e902e5f-f385-42ef-8f69-df10b4265926/settings/integrat |
| `get_google_analytics_ecommerce_performance` | Google Search Console API; Google Analytics Admin/Data API | read | free, OAuth app required | executed live: Google Analytics is not connected for this project. Continue here: http://localhost:3001/p/2e902e5f-f385-42ef-8f69-df10b4265926/settings/integrat |
| `get_google_analytics_key_events` | Google Search Console API; Google Analytics Admin/Data API | read | free, OAuth app required | executed live: Google Analytics is not connected for this project. Continue here: http://localhost:3001/p/2e902e5f-f385-42ef-8f69-df10b4265926/settings/integrat |
| `get_google_analytics_measurement_health` | Google Search Console API; Google Analytics Admin/Data API | read | free, OAuth app required | executed live: Google Analytics is not connected for this project. Continue here: http://localhost:3001/p/2e902e5f-f385-42ef-8f69-df10b4265926/settings/integrat |
| `get_google_analytics_organic_landing_pages` | Google Search Console API; Google Analytics Admin/Data API | read | free, OAuth app required | executed live: Google Analytics is not connected for this project. Continue here: http://localhost:3001/p/2e902e5f-f385-42ef-8f69-df10b4265926/settings/integrat |
| `get_google_analytics_organic_overview` | Google Search Console API; Google Analytics Admin/Data API | read | free, OAuth app required | executed live: Google Analytics is not connected for this project. Continue here: http://localhost:3001/p/2e902e5f-f385-42ef-8f69-df10b4265926/settings/integrat |
| `get_google_analytics_page_performance` | Google Search Console API; Google Analytics Admin/Data API | read | free, OAuth app required | executed live: Google Analytics is not connected for this project. Continue here: http://localhost:3001/p/2e902e5f-f385-42ef-8f69-df10b4265926/settings/integrat |
| `get_google_analytics_site_search` | Google Search Console API; Google Analytics Admin/Data API | read | free, OAuth app required | executed live: Google Analytics is not connected for this project. Continue here: http://localhost:3001/p/2e902e5f-f385-42ef-8f69-df10b4265926/settings/integrat |
| `get_google_analytics_traffic_acquisition` | Google Search Console API; Google Analytics Admin/Data API | read | free, OAuth app required | executed live: Google Analytics is not connected for this project. Continue here: http://localhost:3001/p/2e902e5f-f385-42ef-8f69-df10b4265926/settings/integrat |
| `get_rank_tracker` | DataForSEO API | read | paid per call (prepaid credits) | executed live: No rank trackers configured for this project. |
| `get_search_console_performance` | Google Search Console API | read | free, OAuth app required | executed live: This self-hosted OpenSEO deployment is not configured for Search Console yet. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and BETTER_AUTH_SECRET, |
| `get_search_opportunities` | Google Search Console API; Google Analytics Admin/Data API | read | free, OAuth app required | executed live: Google Analytics is not connected for this project. Continue here: http://localhost:3001/p/2e902e5f-f385-42ef-8f69-df10b4265926/settings/integrat |
| `get_suggested_keywords` | Google Search Console API | read | free, OAuth app required | executed live: No suggested keywords yet: the project has no saved topics. research_project_website with the project's website suggests topics and keywords from |
| `list_reports` | none (local DB only) | read | none | executed live: No reports saved for this project yet. 0 reports. 0 shown. |
| `list_saved_keywords` | none (local DB only) | read | none | executed live: No saved keywords yet. |

## Blocked — missing paid credential (8)

| Tool | Provider | Read/Write | Cost | Verification |
| --- | --- | --- | --- | --- |
| `get_backlinks_overview` | DataForSEO API | read-with-side-effects | paid per call (prepaid credits) | blocked live: Missing required environment variable: DATAFORSEO_API_KEY |
| `get_domain_keyword_suggestions` | DataForSEO API | read-with-side-effects | paid per call (prepaid credits) | blocked live: Missing required environment variable: DATAFORSEO_API_KEY |
| `get_domain_overview` | DataForSEO API | read-with-side-effects | paid per call (prepaid credits) | blocked live: Missing required environment variable: DATAFORSEO_API_KEY |
| `get_keyword_metrics` | DataForSEO API | read-with-side-effects | paid per call (prepaid credits) | blocked live: Missing required environment variable: DATAFORSEO_API_KEY |
| `get_serp_results` | DataForSEO API | read-with-side-effects | paid per call (prepaid credits) | blocked live: "humanize ai text": FAILED — Missing required environment variable: DATAFORSEO_API_KEY 0 of 1 queries succeeded. |
| `list_business_categories` | DataForSEO API; Trustpilot API | read | paid per call (prepaid credits); paid/hosted only | blocked live: DATAFORSEO_API_KEY missing |
| `research_keywords` | none (local DB only) | read-with-side-effects | none | blocked live: ## "humanize ai text" — FAILED Missing required environment variable: DATAFORSEO_API_KEY Researched 0 of 1 seeds (1 failed). Columns: volume = mon |
| `search_local_businesses` | DataForSEO API | read-with-side-effects | paid per call (prepaid credits) | blocked live: Missing required environment variable: DATAFORSEO_API_KEY |

## Partially verified — reachable, not exercised (45)

| Tool | Provider | Read/Write | Cost | Verification |
| --- | --- | --- | --- | --- |
| `add_rank_tracking_keywords` | DataForSEO API | read-with-side-effects | paid per call (prepaid credits) | not executed (write/destructive tool - excluded from probe) |
| `complete_ai_research_setup` | none (local DB only) | write | none | not executed (write/destructive tool - excluded from probe) |
| `create_project` | Trustpilot API | read-with-side-effects | paid/hosted only | not executed (write/destructive tool - excluded from probe) |
| `create_rank_tracker` | DataForSEO API | read-with-side-effects | paid per call (prepaid credits) | not executed (write/destructive tool - excluded from probe) |
| `delete_report` | none (local DB only) | write-destructive | none | not executed (write/destructive tool - excluded from probe) |
| `delete_report_template` | none (local DB only) | write-destructive | none | not executed (write/destructive tool - excluded from probe) |
| `delete_site_audit` | OpenSEO audit worker (own Worker) | write-destructive | own compute | not executed (write/destructive tool - excluded from probe) |
| `estimate_rank_tracker_cost` | DataForSEO API | read | paid per call (prepaid credits) | reachable; input contract enforced (requires projectId, trackerId - contract advertised, not exercised) |
| `explore_prompt` | none (local DB only) | read-with-side-effects | none | not executed (write/destructive tool - excluded from probe) |
| `find_serp_competitors` | DataForSEO API | read-with-side-effects | paid per call (prepaid credits) | not executed (write/destructive tool - excluded from probe) |
| `generate_ai_visibility_prompts` | none (local DB only) | read | none | not executed (write/destructive tool - excluded from probe) |
| `get_ai_visibility_answer` | none (local DB only) | read | none | reachable; input contract enforced (requires projectId, observationId - contract advertised, not exercised) |
| `get_ai_visibility_run` | none (local DB only) | read | none | reachable; input contract enforced (requires projectId, runId - contract advertised, not exercised) |
| `get_backlinks_profile` | DataForSEO API | read-with-side-effects | paid per call (prepaid credits) | not executed (write/destructive tool - excluded from probe) |
| `get_business_profile` | DataForSEO API; Trustpilot API | read-with-side-effects | paid per call (prepaid credits); paid/hosted only | not executed (write/destructive tool - excluded from probe) |
| `get_business_reviews` | DataForSEO API; Trustpilot API | read-with-side-effects | paid per call (prepaid credits); paid/hosted only | not executed (write/destructive tool - excluded from probe) |
| `get_business_updates` | DataForSEO API; Trustpilot API | read-with-side-effects | paid per call (prepaid credits); paid/hosted only | not executed (write/destructive tool - excluded from probe) |
| `get_google_business_questions` | DataForSEO API | read-with-side-effects | paid per call (prepaid credits) | not executed (write/destructive tool - excluded from probe) |
| `get_local_rank_grid` | DataForSEO API; Trustpilot API | read-with-side-effects | paid per call (prepaid credits); paid/hosted only | not executed (write/destructive tool - excluded from probe) |
| `get_local_serp_results` | DataForSEO API | read-with-side-effects | paid per call (prepaid credits) | not executed (write/destructive tool - excluded from probe) |
| `get_rank_history` | DataForSEO API | read | paid per call (prepaid credits) | reachable; input contract enforced (requires projectId, trackerId - contract advertised, not exercised) |
| `get_ranked_keywords` | DataForSEO API | read-with-side-effects | paid per call (prepaid credits) | not executed (write/destructive tool - excluded from probe) |
| `get_report` | none (local DB only) | read | none | reachable; input contract enforced (requires projectId, reportId - contract advertised, not exercised) |
| `inspect_urls` | Google Search Console API | read | free, OAuth app required | reachable; input contract enforced (requires projectId, urls - contract advertised, not exercised) |
| `pin_rank_tracking_keywords` | none (local DB only) | read-with-side-effects | none | not executed (write/destructive tool - excluded from probe) |
| `remove_rank_tracking_keywords` | DataForSEO API | write-destructive | paid per call (prepaid credits) | not executed (write/destructive tool - excluded from probe) |
| `remove_saved_keywords` | none (local DB only) | write-destructive | none | not executed (write/destructive tool - excluded from probe) |
| `research_ai_visibility_prompts` | none (local DB only) | read | none | reachable; input contract enforced (requires projectId, keyword - contract advertised, not exercised) |
| `research_project_website` | none (local DB only) | read-with-side-effects | none | not executed (write/destructive tool - excluded from probe) |
| `run_ai_visibility_check` | none (local DB only) | write | none | not executed (write/destructive tool - excluded from probe) |
| `run_rank_tracker` | DataForSEO API | read-with-side-effects | paid per call (prepaid credits) | not executed (write/destructive tool - excluded from probe) |
| `save_ai_visibility_tracker` | none (local DB only) | write | none | not executed (write/destructive tool - excluded from probe) |
| `save_keywords` | DataForSEO API | write-destructive | paid per call (prepaid credits) | not executed (write/destructive tool - excluded from probe) |
| `save_project_website_setup` | none (local DB only) | write-destructive | none | not executed (write/destructive tool - excluded from probe) |
| `save_report` | none (local DB only) | write-destructive | none | not executed (write/destructive tool - excluded from probe) |
| `save_report_template` | none (local DB only) | write-destructive | none | not executed (write/destructive tool - excluded from probe) |
| `search_serp_locations` | DataForSEO API | read | paid per call (prepaid credits) | reachable; input contract enforced (requires query, countryCode - contract advertised, not exercised) |
| `set_ai_visibility_schedule` | none (local DB only) | write | none | not executed (write/destructive tool - excluded from probe) |
| `set_google_analytics_property` | Google Search Console API; Google Analytics Admin/Data API | write | free, OAuth app required | not executed (write/destructive tool - excluded from probe) |
| `set_report_sharing` | none (local DB only) | write-destructive | none | not executed (write/destructive tool - excluded from probe) |
| `set_search_console_site` | Google Search Console API; Google Analytics Admin/Data API | write | free, OAuth app required | not executed (write/destructive tool - excluded from probe) |
| `show_search_console_performance` | Google Search Console API | read | free, OAuth app required | not executed (write/destructive tool - static inspection only) |
| `show_serp_results` | Google Search Console API | read | free, OAuth app required | not executed (write/destructive tool - static inspection only) |
| `update_ai_research_keywords` | none (local DB only) | write-destructive | none | not executed (write/destructive tool - excluded from probe) |
| `update_project_context` | none (local DB only) | write-destructive | none | not executed (write/destructive tool - excluded from probe) |

## Skills

| Skill | Scope | Classification | Verification |
| --- | --- | --- | --- |
| `ai-prompt-research` | seo | verified | frontmatter valid; 8 referenced tool(s) exist in tools/list |
| `ai-visibility-audit` | seo | verified | frontmatter valid; 18 referenced tool(s) exist in tools/list |
| `competitive-landscape` | seo | verified | frontmatter valid; 13 referenced tool(s) exist in tools/list |
| `competitor-analysis` | seo | verified | frontmatter valid; 12 referenced tool(s) exist in tools/list |
| `create-repo-skill` | contributor | verified | frontmatter valid; 0 referenced tool(s) exist in tools/list |
| `deslop` | contributor | verified | frontmatter valid; 0 referenced tool(s) exist in tools/list |
| `evaluate-skill` | seo | verified | frontmatter valid; 3 referenced tool(s) exist in tools/list |
| `keyword-clustering` | seo | verified | frontmatter valid; 10 referenced tool(s) exist in tools/list |
| `keyword-research` | seo | verified | frontmatter valid; 14 referenced tool(s) exist in tools/list |
| `link-prospecting` | seo | verified | frontmatter valid; 10 referenced tool(s) exist in tools/list |
| `local-seo` | seo | verified | frontmatter valid; 11 referenced tool(s) exist in tools/list |
| `merge-ready` | contributor | verified | frontmatter valid; 0 referenced tool(s) exist in tools/list |
| `observability-triage` | contributor | verified | frontmatter valid; 0 referenced tool(s) exist in tools/list |
| `openseo-release-notes` | contributor | verified | frontmatter valid; 0 referenced tool(s) exist in tools/list |
| `openseo-review-web-content` | contributor | verified | frontmatter valid; 0 referenced tool(s) exist in tools/list |
| `papercuts` | contributor | verified | frontmatter valid; 0 referenced tool(s) exist in tools/list |
| `review-brief` | contributor | verified | frontmatter valid; 0 referenced tool(s) exist in tools/list |
| `review-simplify` | contributor | verified | frontmatter valid; 0 referenced tool(s) exist in tools/list |
| `review-ui-states` | contributor | verified | frontmatter valid; 0 referenced tool(s) exist in tools/list |
| `seo-audit` | seo | verified | frontmatter valid; 16 referenced tool(s) exist in tools/list |
| `seo-coach` | seo | verified | frontmatter valid; 5 referenced tool(s) exist in tools/list |
| `seo-project-setup` | seo | verified | frontmatter valid; 10 referenced tool(s) exist in tools/list |
| `seo-report` | seo | verified | frontmatter valid; 5 referenced tool(s) exist in tools/list |
| `setup-openseo` | seo | verified | frontmatter valid; 2 referenced tool(s) exist in tools/list |
| `simple-issue-description` | contributor | verified | frontmatter valid; 0 referenced tool(s) exist in tools/list |
| `takeover` | contributor | verified | frontmatter valid; 0 referenced tool(s) exist in tools/list |
| `test-audit` | contributor | verified | frontmatter valid; 0 referenced tool(s) exist in tools/list |
| `verify-local-mcp` | seo | verified | frontmatter valid; 2 referenced tool(s) exist in tools/list |

Full per-tool detail (functionality, auth, tests, suitability): `capability-matrix.csv`.
