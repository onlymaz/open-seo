# Skills Audit & Catalog — OpenSEO

**Location:** `.agents/skills/` (mirrored to `plugins/openseo/skills/`)  
**Total Skills Count:** **28 skills** (15 SEO domain skills, 13 repo-maintainer skills)  
**Status:** Audited against local MCP server capabilities and agent execution models.

---

## 1. Skill Classification

OpenSEO categorizes prompt playbooks into two distinct tiers:

1. **Domain Skills (15):** High-level SEO, AI search intelligence, and audit workflows designed to be driven by humans or autonomous agents using OpenSEO MCP tools.
2. **Maintainer Skills (13):** Repository-level engineering, code quality, testing, and PR workflow guidelines.

```
Total Skills: 28
├── SEO Domain Skills: 15 (53.6%)
└── Repo & Engineering Maintainer Skills: 13 (46.4%)
```

---

## 2. SEO Domain Skills (15)

| Skill Name                   | Purpose & Goal                                                                                                          | MCP Tools Required                                                                                                                                       | Primary Outputs                                                                           |
| :--------------------------- | :---------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------- |
| `seo-audit`                  | Audits site health, discovers demand opportunities, and produces high-impact organic traffic recommendations.           | `whoami`, `run_site_audit`, `get_audit_status`, `get_audit_issues`, `get_audit_pages`, `get_ranked_keywords`, `get_serp_results`, `get_keyword_metrics`. | Comprehensive audit report with prioritized technical and content recommendations.        |
| `ai-visibility-audit`        | Audits brand visibility, citation presence, and Share of Voice (SoV) across LLMs (ChatGPT, Claude, Perplexity, Gemini). | `get_ai_visibility_results`, `get_ai_visibility_sources`, `get_ai_visibility_trend`, `get_project_context`.                                              | AI visibility scorecard, cited sources analysis, competitor presence gap report.          |
| `keyword-research`           | Explores search queries, search volume, keyword difficulty (KD), search intent, and CPC metrics.                        | `research_keywords`, `get_keyword_metrics`, `list_saved_keywords`, `save_keywords`, `get_suggested_keywords`.                                            | Structured keyword table categorized by search intent and commercial value.               |
| `keyword-clustering`         | Groups keyword datasets into coherent topical clusters to plan URL architecture and hub-and-spoke content.              | `list_saved_keywords`, `tag_saved_keywords`, `get_keyword_metrics`.                                                                                      | Clustered keyword taxonomy with primary target queries and secondary variants.            |
| `competitive-landscape`      | Maps market competitors across search categories, comparing organic reach, ranked queries, and domain authority.        | `get_domain_overview`, `find_serp_competitors`, `get_domain_keyword_suggestions`, `get_backlinks_overview`.                                              | Cross-domain competitive matrix and visibility overlap analysis.                          |
| `competitor-analysis`        | Deep-dive audit into a single competitor domain's best-performing pages, keyword gaps, and backlink strategies.         | `get_domain_overview`, `get_domain_relevant_pages`, `get_backlinks_profile`, `get_serp_results`.                                                         | Competitor teardown report detailing actionable gaps to exploit.                          |
| `link-prospecting`           | Identifies high-quality backlink opportunities, resource page targets, and broken link prospects.                       | `get_backlinks_overview`, `get_backlinks_profile`, `get_domain_overview`.                                                                                | Vetted outreach target list with domain rank and contextual anchor relevance.             |
| `local-seo`                  | Analyzes local search grid rankings, Google Business Profile (GBP) health, reviews, and NAP consistency.                | `search_local_businesses`, `get_local_rank_grid`, `get_business_profile`, `get_business_reviews`.                                                        | Local visibility report, map pack grid chart, review response recommendations.            |
| `ai-prompt-research`         | Formulates high-intent conversational prompts that prospective buyers ask AI search engines.                            | `generate_ai_visibility_prompts`, `explore_prompt`, `get_ai_visibility_results`.                                                                         | Curated prompt lists categorized into problem-aware, solution-aware, and branded queries. |
| `seo-project-setup`          | Configures project positioning, target audience, core competitors, and business goals in persistent memory.             | `list_projects`, `get_project_context`, `update_project_context`.                                                                                        | Initialized project context memory used by subsequent autonomous agents.                  |
| `seo-report`                 | Formats and exports data findings into clean, client-ready Markdown or HTML dashboards.                                 | `list_report_templates`, `list_reports`, `save_report`.                                                                                                  | Standalone client report with executive summary and key charts.                           |
| `seo-coach`                  | Answers specific SEO questions, triaging technical issues, penalties, or algorithm update drops.                        | `whoami`, `get_project_context`, `get_audit_issues`.                                                                                                     | Tactical answers and step-by-step diagnostic paths.                                       |
| `openseo-review-web-content` | Evaluates landing page copy against search intent, E-E-A-T signals, readability, and conversion paths.                  | Web fetch / scrape tools, `get_keyword_metrics`.                                                                                                         | Line-by-line content critique and copy revision recommendations.                          |
| `setup-openseo`              | Diagnostic onboarding wizard to guide users through configuring API keys and OAuth connections.                         | `whoami`, `list_projects`.                                                                                                                               | Connection status report and configuration instructions.                                  |
| `verify-local-mcp`           | Smoke test script to verify that local MCP tools are responding correctly over SSE.                                     | `whoami`, `list_projects`, `get_project_context`.                                                                                                        | MCP health diagnostic checklist.                                                          |

---

## 3. Engineering & Maintainer Skills (13)

| Skill Name                 | Role & Purpose                                                                                         |
| :------------------------- | :----------------------------------------------------------------------------------------------------- |
| `review-simplify`          | Reviews code diffs to eliminate premature abstractions and enforce minimum-viable PR diffs.            |
| `deslop`                   | Strips bloated AI phrasing, excessive bullet points, redundant summaries, and conversational filler.   |
| `papercuts`                | Identifies and fixes minor UI/UX frictions, layout misalignments, and developer papercuts.             |
| `review-brief`             | Validates implementation briefs before writing code, ensuring boundaries and constraints are clear.    |
| `review-ui-states`         | Audits UI components for complete loading, error, empty, and partial state handling.                   |
| `merge-ready`              | Pre-flight verification before merging: tests, linting, bundle checks, and type compliance.            |
| `observability-triage`     | Analyzes Cloudflare Worker logs, event traces, and error payloads during incidents.                    |
| `test-audit`               | Evaluates test suite quality, ensuring tests verify real behaviors rather than implementation details. |
| `create-repo-skill`        | Scaffolds standardized new skills with valid YAML frontmatter and structured workflows.                |
| `evaluate-skill`           | Benchmarks and scores prompt effectiveness across LLM models.                                          |
| `openseo-release-notes`    | Synthesizes git commit history into clean, categorized product release notes.                          |
| `simple-issue-description` | Converts bugs and feature requests into reproducible, scoped GitHub issue templates.                   |
| `takeover`                 | Resumes an interrupted agent turn or handoff by inspecting git status and recent logs.                 |

---

## 4. Integration with Autonomous Agency Architecture

The autonomous agency subsystem (`src/server/agency/`) interfaces with skills through the **Three-Layer Model**:

- **Layer 1 (Services):** Core TypeScript services (`AuditService`, `KeywordService`).
- **Layer 2 (MCP Tools):** Standardized external interface (`run_site_audit`, `get_audit_issues`).
- **Layer 3 (Skills):** The prompt playbooks above (`seo-audit`, `ai-visibility-audit`).

Autonomous agents invoke **Layer 1** for deterministic steps (crawling, validation, math) and load **Layer 3** skills only when an LLM is requested to write client-facing prose, strategic recommendations, or content briefs.
