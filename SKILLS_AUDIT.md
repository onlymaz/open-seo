# Skills Audit — OpenSEO

**Repository:** `C:\Users\onlym\development\open-seo` (base commit `780782f`)
**Date:** 2026-11-19
**Sources:** `.agents/skills/*/SKILL.md`, `plugins/openseo/skills/*/SKILL.md`, the server's live `tools/list`. Full evidence is in `docs/agency/STEP2-CAPABILITY-AUDIT.md`, and the row-level data is in `docs/agency/capability-matrix.csv`.

---

## 1. Summary

| Metric | Value |
| --- | --- |
| Skills in `.agents/skills/` | **28** |
| SEO-facing | **15** |
| Repo-maintainer (contributor tooling) | **13** |
| Shipped in the Claude Code plugin (`plugins/openseo/skills/`) | **12**, all byte-identical to their `.agents/skills/` copies |
| Skills with valid frontmatter | 28 / 28 |
| Skills referencing a non-existent MCP tool | **0** (every backticked snake_case token that isn't a tool is a data field, e.g. `business_overview`, `place_id`) |
| SEO skills usable at $0 today | **5** of 15 |
| SEO skills blocked until `DATAFORSEO_API_KEY` is set | **10** of 15 |
| Skills for writing or publishing content | **0**: this is a gap |

Skills are prompt playbooks. They can only use what the MCP tools can do, so a skill is usable only if the tools it calls work.

---

## 2. SEO-facing skills (15)

"Tools" is how many real MCP tool names the skill mentions. "$0 today" means the skill's core path works with no paid key on the local instance.

| Skill | Lines | Tools | In plugin | $0 today | Blocker | Agency agent |
| --- | ---: | ---: | :---: | :---: | --- | --- |
| `seo-audit` | 140 | 16 | ✅ | ✅ | — (crawl verified at 28/28 pages) | Technical SEO |
| `seo-report` | 265 | 5 | ✅ | ✅ | GSC/GA4 sections need Google OAuth (free) | SEO Director |
| `seo-coach` | 165 | 5 | ✅ | ✅ | — | SEO Director |
| `seo-project-setup` | 195 | 10 | ✅ | ✅ | — | SEO Director |
| `setup-openseo` | 84 | 2 | — | ✅ | — | SEO Director |
| `verify-local-mcp` | 71 | 2 | — | ✅ | — | Technical SEO |
| `evaluate-skill` | 89 | 3 | — | ✅ | — (meta-skill: grades other skills) | — |
| `keyword-research` | 83 | 14 | ✅ | ❌ | DataForSEO | Keyword Research |
| `keyword-clustering` | 82 | 10 | ✅ | ❌ | DataForSEO | Keyword Research |
| `competitor-analysis` | 91 | 12 | ✅ | ❌ | DataForSEO | Competitor Intelligence |
| `competitive-landscape` | 87 | 13 | ✅ | ❌ | DataForSEO | Competitor Intelligence |
| `link-prospecting` | 117 | 10 | ✅ | ❌ | DataForSEO | Backlink Outreach |
| `local-seo` | 141 | 11 | ✅ | ❌ | DataForSEO + Google Business Profile | Local SEO |
| `ai-prompt-research` | 95 | 8 | ✅ | ❌ | DataForSEO | Competitor Intelligence |
| `ai-visibility-audit` | 109 | 18 | ✅ | ❌ | DataForSEO (AI-visibility *reads* of existing runs work) | Competitor Intelligence |

The "$0 today" column for the first seven is a judgement from which tools they use (audit, project, report and context tools, all verified live in Step 2). Running each skill end to end is not part of this audit.

---

## 3. Repo-maintainer skills (13)

These help people working on the OpenSEO codebase. An SEO agency has no use for them. Leave them in `.agents/skills/` and keep them out of any agency agent's skill list.

`merge-ready` · `review-brief` · `review-simplify` · `review-ui-states` · `papercuts` · `takeover` · `test-audit` · `create-repo-skill` · `deslop` · `simple-issue-description` · `observability-triage` · `openseo-release-notes` · `openseo-review-web-content`

None of them call an MCP tool.

---

## 4. Findings

1. **Tool references are clean.** No skill points to a tool that doesn't exist. Step 4's conformance test (`agent.tools ⊆ tools/list`) keeps it that way for agency agents.
2. **Two thirds of the SEO skills depend on one paid key.** Without DataForSEO, the keyword, competitor, backlink, local and AI-visibility research skills stop at the first tool call.
3. **There is a silent-failure risk.** `research_keywords` and `get_serp_results` return `isError: false` with `0 of 1 queries succeeded` in the payload. A skill that only checks `isError` reports work that never ran. The agency's Quality Controller (L3 truthfulness gate) is where this gets caught. Skills cannot catch it themselves.
4. **Content skills are missing.** Nothing writes a brief, outline or article, and nothing publishes. The Content & Publishing agent has no playbook.
5. **The plugin copies are identical to `.agents/skills/`.** There is no drift today, but it is a manual copy, so a check in CI would stop it from drifting later.

---

## 5. Recommendations

| # | Action | Effort | Cost |
| --- | --- | --- | --- |
| S1 | Load only the 15 SEO skills into agency agents, using the map in `AUTONOMOUS_AGENCY_ARCHITECTURE.md` §4 | config | $0 |
| S2 | Add a short "check per-item status, not `isError`" section to the 10 DataForSEO skills | ~10 lines each | $0 |
| S3 | Write content skills: `content-brief`, `content-outline`, `content-draft`, `content-edit` | 4 new `SKILL.md` | $0 |
| S4 | Add a test asserting `plugins/openseo/skills/*` matches `.agents/skills/*` | ~20 L | $0 |
| S5 | Unblock the 10 research skills | set `DATAFORSEO_API_KEY` | **paid**: DataForSEO, about $50 minimum prepaid |
