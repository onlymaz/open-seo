# MCP Capability Matrix — OpenSEO

**Total Advertised Tools:** **90 tools** (85 standard + 5 autonomous agency tools; `agency_decide_run` added 2026-11-19)  
**Execution Environment:** `http://localhost:3001/mcp` (Model Context Protocol JSON-RPC over HTTP/SSE)  
**Status:** Live-verified against running local deployment and automated test suite.

---

## 1. Capability Verification Ladder

| Level                                   | Definition                                                                                                | Tool Count |
| :-------------------------------------- | :-------------------------------------------------------------------------------------------------------- | :--------- |
| **Verified (Live Data)**                | Invoked live on local instance; returned actual production data.                                          | **16**     |
| **Verified (Precondition Guard)**       | Invoked live; properly verified project state and returned truthful connection/setup requirements.        | **18**     |
| **Verified (Autonomous Agency)**        | Executed live via vertical slice crawler run, the live approval check and automated verification suite.   | **5**      |
| **Reachable (Write / Parameter Gated)** | Input contract verified, reachable via MCP schema; requires valid project context or write authorization. | **43**     |
| **Blocked (Missing Paid Credential)**   | Reachable and functioning, but refused due to missing `DATAFORSEO_API_KEY`.                               | **8**      |
| **Total Tool Surface**                  |                                                                                                           | **90**     |

---

## 2. Core Functional Clusters

### 2.1 Autonomous Agency Subsystem (5 Tools) — _NEW_

These tools provide programmatic access to the multi-agent SEO execution engine.

- **Safety Contract:** Never publish externally, never send emails, bound to human approval checkpoint.

| Tool Name           | Kind           | Risk  | Upstream / Provider        | Description                                                                                                                                                                                     |
| :------------------ | :------------- | :---- | :------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agency_start_run`  | Plan & Start   | Write | Local D1 / AuditEngine     | Validates website & objective, plans 3 tasks, initiates specialist crawl.                                                                                                                       |
| `agency_tick_run`   | Advance Step   | Write | Local D1 / Specialist / QC | Advances the run by exactly one atomic step. Safe to repeat.                                                                                                                                    |
| `agency_get_run`    | Snapshot       | Read  | Local D1 Store             | Returns complete run snapshot: run, tasks, findings with evidence, event trace.                                                                                                                 |
| `agency_list_runs`  | List           | Read  | Local D1 Store             | Lists recent runs for a project with next scheduled action timestamps.                                                                                                                          |
| `agency_decide_run` | Human decision | Write | Local D1 Store             | Approves or rejects a run awaiting approval (rejection needs a note). Records who decided; executes, publishes and sends nothing. Decides once (compare-and-set). Frees the site for a new run. |

### 2.2 Site Audit & Crawl Engine (6 Tools)

- **Status:** 100% functional without external paid APIs (runs on OpenSEO's native worker crawler).

| Tool Name              | Type        | Cost        | Live Status       | Description                                                            |
| :--------------------- | :---------- | :---------- | :---------------- | :--------------------------------------------------------------------- |
| `run_site_audit`       | Write       | Own compute | **Verified**      | Starts multi-page site crawl (HTML parsing, issues, Lighthouse).       |
| `get_audit_status`     | Read        | Own compute | **Verified**      | Real-time progress monitoring (pages crawled, current phase).          |
| `get_audit_issues`     | Read        | Own compute | **Verified**      | Returns categorized issue groups and affected URLs.                    |
| `get_audit_pages`      | Read        | Own compute | **Verified**      | Tabular page audit data (status, depth, indexability, title, meta).    |
| `get_audit_lighthouse` | Read        | Own compute | **Verified**      | Desktop and mobile Lighthouse performance, SEO, accessibility metrics. |
| `delete_site_audit`    | Destructive | Own compute | Contract Enforced | Safely purges crawl scratchpad, database rows, and R2 assets.          |

### 2.3 AI Visibility & AI Search (10 Tools)

- **Status:** Local DB and tracking operational; external LLM evaluations require OpenRouter / DataForSEO.

| Tool Name                        | Type  | Cost       | Live Status        | Description                                                                  |
| :------------------------------- | :---- | :--------- | :----------------- | :--------------------------------------------------------------------------- |
| `get_ai_visibility_results`      | Read  | Local DB   | **Verified**       | Returns LLM answer results, citations, and presence per prompt.              |
| `get_ai_visibility_sources`      | Read  | Local DB   | **Verified**       | Cited domain and page attribution across AI engines.                         |
| `get_ai_visibility_trend`        | Read  | Local DB   | **Verified**       | 7-day comparative share-of-voice and brand mention velocity.                 |
| `get_ai_visibility_tracker`      | Read  | Local DB   | **Verified Guard** | Verifies prompt tracking configuration and schedules.                        |
| `estimate_ai_visibility_cost`    | Read  | Local DB   | **Verified Guard** | Calculates monthly credit consumption for prompt tracking.                   |
| `export_ai_visibility_data`      | Read  | Local DB   | **Verified Guard** | Raw CSV/JSON export of LLM search observations.                              |
| `get_ai_visibility_answer`       | Read  | Local DB   | Reachable          | Full markdown response text for a specific LLM run.                          |
| `get_ai_visibility_run`          | Read  | Local DB   | Reachable          | Batch execution summary and prompt run status.                               |
| `generate_ai_visibility_prompts` | Read  | OpenRouter | Reachable          | Discovers brand-relevant commercial and informational search prompts.        |
| `save_ai_visibility_tracker`     | Write | Local DB   | Reachable          | Configures tracked prompts and engine targets (ChatGPT, Claude, Perplexity). |

### 2.4 Keywords & SERP Intelligence (14 Tools)

- **Status:** Blocked in local self-host without `DATAFORSEO_API_KEY`.

| Tool Name                        | Type       | Upstream Provider | Live Status                 | Purpose                                                            |
| :------------------------------- | :--------- | :---------------- | :-------------------------- | :----------------------------------------------------------------- |
| `research_keywords`              | Read/Write | DataForSEO        | **Blocked** (Needs API Key) | Keyword discovery from seed keywords with volume & difficulty.     |
| `get_keyword_metrics`            | Read       | DataForSEO        | **Blocked** (Needs API Key) | Search volume, CPC, competition level, 12-month historical trends. |
| `get_serp_results`               | Read       | DataForSEO        | **Blocked** (Needs API Key) | Live search engine result page extraction with SERP features.      |
| `get_domain_keyword_suggestions` | Read       | DataForSEO        | **Blocked** (Needs API Key) | Keyword ideas derived from existing ranked keywords.               |
| `find_serp_competitors`          | Read       | DataForSEO        | Reachable                   | Domain visibility overlap in organic search results.               |
| `list_saved_keywords`            | Read       | Local DB          | **Verified**                | Retrieves project's saved target keywords and tag groupings.       |
| `save_keywords`                  | Write      | Local DB          | Reachable                   | Persists target keywords to project workspace.                     |
| `tag_saved_keywords`             | Write      | Local DB          | Reachable                   | Manages keyword taxonomy and campaign tags.                        |

### 2.5 Rank Tracking (8 Tools)

- **Status:** Scheduled background workflows; calls DataForSEO organic SERP task queue.

| Tool Name                    | Type  | Upstream Provider | Live Status        | Purpose                                                         |
| :--------------------------- | :---- | :---------------- | :----------------- | :-------------------------------------------------------------- |
| `get_rank_tracker`           | Read  | DataForSEO / DB   | **Verified Guard** | Configuration and status of automated rank checks.              |
| `create_rank_tracker`        | Write | DataForSEO / DB   | Reachable          | Establishes daily/weekly search position tracking schedule.     |
| `add_rank_tracking_keywords` | Write | DataForSEO / DB   | Reachable          | Ingests additional keywords into tracking schedule.             |
| `get_rank_tracking_results`  | Read  | Local DB          | Reachable          | Historical position charts and SERP movements.                  |
| `estimate_rank_tracker_cost` | Read  | DataForSEO        | Reachable          | Calculates upstream API cost before initiating rank check runs. |

### 2.6 Backlinks & Domain Overview (6 Tools)

- **Status:** Blocked in local self-host without `DATAFORSEO_API_KEY`.

| Tool Name                   | Type | Upstream Provider | Live Status                 | Purpose                                                        |
| :-------------------------- | :--- | :---------------- | :-------------------------- | :------------------------------------------------------------- |
| `get_domain_overview`       | Read | DataForSEO        | **Blocked** (Needs API Key) | Estimated organic traffic, domain rank, backlink summary.      |
| `get_backlinks_overview`    | Read | DataForSEO        | **Blocked** (Needs API Key) | Total backlinks, referring domains, IP diversity metrics.      |
| `get_backlinks_profile`     | Read | DataForSEO        | Reachable                   | Deep backlink table with anchor text, nofollow/dofollow ratio. |
| `get_domain_relevant_pages` | Read | DataForSEO        | Reachable                   | High-ranking URL inventory for target domain.                  |

### 2.7 Google Integrations (Search Console & GA4) (13 Tools)

- **Status:** Fully functional; requires user Google OAuth app credentials (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`).

| Tool Name                                  | Integration | Live Status        | Capabilities                                                            |
| :----------------------------------------- | :---------- | :----------------- | :---------------------------------------------------------------------- |
| `list_search_console_sites`                | GSC         | **Verified**       | Lists verified Google Search Console properties.                        |
| `get_search_console_performance`           | GSC         | **Verified Guard** | Query/page clicks, impressions, CTR, average position.                  |
| `get_suggested_keywords`                   | GSC         | **Verified Guard** | Striking-distance keywords (positions 4–20).                            |
| `list_google_analytics_properties`         | GA4         | **Verified**       | Lists connected Google Analytics 4 measurement streams.                 |
| `get_google_analytics_organic_overview`    | GA4         | **Verified Guard** | Organic search sessions, engaged sessions, bounce rate.                 |
| `get_google_analytics_page_performance`    | GA4         | **Verified Guard** | Top landing pages and conversion contribution.                          |
| `get_google_analytics_traffic_acquisition` | GA4         | **Verified Guard** | Channel attribution (Direct, Referral, Organic Social, Organic Search). |

### 2.8 Local SEO & Google Business Profile (7 Tools)

- **Status:** Google Maps & DataForSEO integration for local map pack rank grids.

| Tool Name                 | Integration       | Live Status                 | Capabilities                                            |
| :------------------------ | :---------------- | :-------------------------- | :------------------------------------------------------ |
| `search_local_businesses` | DataForSEO / Maps | **Blocked** (Needs API Key) | Business lookup for local ranking grid creation.        |
| `get_local_rank_grid`     | DataForSEO / Maps | Reachable                   | Multi-point geographic radius rank scanning.            |
| `get_business_profile`    | DataForSEO / GBP  | Reachable                   | Business hours, category, NAP consistency verification. |
| `get_business_reviews`    | DataForSEO / GBP  | Reachable                   | Customer review sentiment and rating distribution.      |

### 2.9 Reporting & Administration (7 Tools)

- **Status:** 100% operational with local DB and native worker compute.

| Tool Name               | Type  | Live Status  | Purpose                                                              |
| :---------------------- | :---- | :----------- | :------------------------------------------------------------------- |
| `whoami`                | Read  | **Verified** | Returns signed-in identity, auth mode, and active permissions.       |
| `list_projects`         | Read  | **Verified** | Lists accessible project workspaces and target domains.              |
| `get_project_context`   | Read  | **Verified** | Strategic project memory: positioning, competitors, target audience. |
| `list_reports`          | Read  | **Verified** | Project report inventory with shareable URLs.                        |
| `list_report_templates` | Read  | **Verified** | Structured layout templates for report generation.                   |
| `submit_indexnow_urls`  | Write | **Verified** | Direct fast-indexing ping to Bing and Yandex search engines.         |

---

## 3. Tool Execution Summary

```
Total Tools: 90
├── Self-Hosted / Zero-Cost Tools (DB, Audit Engine, IndexNow, Agency): 38 (42.2%)
├── Google OAuth Tools (Free with personal Google Cloud App): 13 (14.4%)
└── Commercial / DataForSEO Tools (Requires Paid API Key): 39 (43.3%)
```
