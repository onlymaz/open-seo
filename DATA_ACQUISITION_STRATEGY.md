# Data Acquisition Strategy (`DATA_ACQUISITION_STRATEGY.md`)

**Date:** 2026-12-22  
**Core principle:** Own the product and processing layer immediately; own the data-acquisition layer progressively. Never advertise coverage or accuracy we cannot demonstrate.

## 1. Source Policy & Licensing Classification

Every dataset/endpoint must carry an explicit `source_id`, `collection_method`, `license_class`, `observed_at`, `retrieved_at`, `geography`, `language`, `freshness`, `confidence`, and `transformation_version`.

| Source Class                         | Examples in Current Repo                                                             | Public `/v1/*` API Status                                                                                                                                   |
| ------------------------------------ | ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **First-party owned**                | Site Audit crawler (`htmlparser2`, 33 rules), on-page analyzer, IndexNow submissions | **Approved for Phase 2 launch**                                                                                                                             |
| **Customer-authorized official API** | Google Search Console, GA4, Bing Webmaster Tools backlink import                     | **Permitted within customer's own tenant scope** (respect Google/Bing terms; no cross-tenant pooling without explicit rights)                               |
| **Licensed third-party API**         | DataForSEO (`api.dataforseo.com/v3/*`), `treg.to` reseller, Context.dev              | **BLOCKED for raw API resale/redistribution** (Gate F). Standard DataForSEO terms require separate written agreement for raw data distribution.             |
| **Unauthenticated public endpoint**  | `api.ahrefs.com/v3/public/domain-rating-free` (`ahrefsDr.ts`)                        | **BLOCKED pending legal/ToS review** — do not expose via commercial API or rely on it as core SLA dependency                                                |
| **Open web APIs / mentions**         | Wikipedia `exturlusage`, HN Algolia, GitHub repo search (`freeBacklinksProvider.ts`) | **Mentions only** — hardcoded DR/rank/spam/dofollow values (`97/90/96`, `0`, `false`) removed in Phase 5 (`null` until verified); respect rate limits and attribution/ToS |

## 2. Phase 5 Implemented Foundations (2026-12-23)

- **Versioned site-audit rule set:** `AUDIT_RULE_SET_VERSION` (`"site-audit-rules/1.0"`) exported from `src/shared/audit-issues.ts`, surfaced in `AuditResultsService.getSummary(...)`, `/v1/site-audits`, and `registry.ts`.
- **Direct Google Ads API normalizer (ready for owner OAuth token):** `src/server/platform/providers/google-ads-direct.ts` (`normalizeGoogleAdsHistoricalMetrics`, `normalizeGoogleAdsKeywordIdeas`) strictly preserves `null` (unavailable) vs real `0` across volume, CPC bids, and competition ratios.
- **Reproducible AI visibility evaluator contract:** `src/server/platform/providers/ai-prompt-contract.ts` (`AI_SCORING_VERSION = "ai-visibility-eval/1.0"`, `evaluateAiVisibilityResponse`) separates observed text/citations from deterministic brand-share scoring.
- **Relational dataset & observation graph (SQLite + PG, 88 tables total):** `src/db/datasets.schema.ts` & `src/db/pg/datasets.schema.ts` add `backlink_domains`, `backlink_edges`, `backlink_observations`, `serp_observations`, and `rank_observations` (`BacklinkGraphRepository`, `SerpObservationRepository`). `verifyAndSaveFreeBacklink` performs best-effort relational dual-writes; `/admin` `Platform Ops` surfaces live row counts.
- **Truthful provenance enforcement:** `freeBacklinksProvider.ts` no longer fabricates domain ranks (`97/90/96`), spam scores (`0`), or dofollow flags (`true`/`false`) when missing from public indexes, CSV rows without link type, or empty averages (`null` instead of `0`).

## 3. Dataset Independence Roadmap (Prioritized by Feasibility, Cost, Legal Risk & Value)

1. **Priority 1 — Technical SEO & Website Crawling (Level 3, already started)**
   - Expand existing `open-seo-audit` engine: versioned rule sets, HTTP/2 & JS-rendering worker isolation, structured-data validation, Core Web Vitals field/lab separation, link-graph analytics persisted per run.
   - Strongest early commercial differentiator with zero third-party data redistribution risk.
2. **Priority 2 — First-Party Keyword Intelligence (Level 3–4)**
   - Add direct **Google Ads API** adapter (`generateHistoricalMetrics`, `generateKeywordIdeas`) using customer-authorized credentials where terms allow.
   - Enrich with customer-scoped GSC query/impression/click baselines (labeled explicitly as estimates/first-party observations, never global volume claims).
   - Cache normalized observations with geography, language, observation date, and refresh cadence.
3. **Priority 3 — Rank Tracking & Selective SERP Observation (Level 3–4)**
   - Define explicit dimensions (`query`, `market`, `language`, `location`, `device`, `search_engine`, `observed_at`, `result_depth`).
   - Evaluate compliant licensed SERP partners (written redistribution terms) and permitted first-party measurement only where lawful and operationally sustainable; track country/device sample bias.
   - Keep rank observations strictly separate from modeled visibility scores.
4. **Priority 4 — AI Search Visibility (Level 3–4)**
   - Build reproducible prompt suites using official LLM APIs where terms permit, recording model slug, timestamp, grounding/citation extraction, and prompt/sampling version.
   - Separate live API model responses from consumer web UI observations.
5. **Priority 5 — Domain Intelligence & Backlink Graph (Level 4–5, long-horizon)**
   - Do **not** attempt a global backlink crawl index before product-market validation (high storage, bandwidth, and compute cost).
   - Establish relational graph schema (`backlink_domains`, `backlink_edges`, `link_observations`) seeded by customer GSC/Bing imports and first-party audit crawl discoveries (internal + discovered outbound links).
   - Verify liveness with SSRF-safe bounded fetcher (`url-policy.ts` + `crawl-gateway.mjs`). Never fabricate DR/authority scores when unknown — represent `unknown`, `unavailable`, and `0` distinctly.

## 4. DataForSEO Exit / Optionality Criteria (Level 5)

- Hide every upstream vendor behind a `ProviderAdapter` contract (no vendor-shaped JSON in public `/v1/*` responses).
- Track per-endpoint cost, error rate, latency, and contractual rights; allow switching/disabling any adapter per capability and region without breaking public API contracts.
- Re-check current DataForSEO Legal FAQ & Terms and Google Ads API policies before Gate F sign-off.
