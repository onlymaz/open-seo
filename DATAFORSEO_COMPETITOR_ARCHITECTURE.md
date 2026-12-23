# Independent SEO Data Platform Architecture (Competitor Blueprint)

**Date:** 2026-12-23  
**Goal:** Replace external vendor dependencies inside `open-seo` with a standalone, first-party SEO data platform (crawler + backlink graph + keyword/SERP observation store + public `/v1/*` API) without ever showing fake or guessed numbers.

> **Core engineering truth:** Local code alone cannot produce global search traffic, worldwide keyword volumes, or a multi-billion-page backlink index. Achieving true parity with a commercial SEO data provider requires **distributed crawl/ingestion workers, durable columnar/relational storage, and lawful data acquisition**.

---

## 1. Current Baseline (Already Built in This Repo)

| Layer                                   | Current Status     | Notes                                                                                                                                |
| --------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Public REST API (`/v1/*`) + OpenAPI 3.1 | **Built & tested** | Scoped `oseo_` keys, rate limits, audit logs, webhooks, idempotent async tasks, `/developers` Try It tester                          |
| First-Party Technical Crawler & On-Page | **Built & tested** | `open-seo-audit` worker, 33 rules, `/v1/on-page/analyze`, `/v1/on-page/technical-checks`, free first-party Domain Overview fallback  |
| Backlink Graph & Verifier               | **Built & tested** | `backlink_domains`, `backlink_edges`, `backlink_observations`, live HTTP verifier, Bing import, CSV import                           |
| Customer-Authorized Official APIs       | **Built & tested** | Google Search Console (`/v1/keywords/gsc/performance`, `/v1/on-page/gsc-inspect`), GA4, Bing Webmaster, Google Ads direct normalizer |
| AI Visibility Evaluator                 | **Built & tested** | Deterministic `ai-visibility-eval/1.0` evaluator (`/v1/ai-visibility/evaluate`)                                                      |
| Relational Storage & Billing Ledger     | **Built & tested** | 88 dual-dialect tables (D1/SQLite + Postgres), append-only `credit_ledger`                                                           |

---

## 2. Target Standalone Architecture

```mermaid
flowchart LR
  subgraph Sources["Independent Data Sources"]
    CC["Common Crawl\n(WAT/WET/WebGraph)"]
    FC["First-Party\nDistributed Crawler"]
    GSC["Customer OAuth\n(GSC / GA4 / Bing / Google Ads)"]
    LLM["Official LLM APIs\n(AI Visibility)"]
  end

  subgraph Ingest["Ingestion & Queue Layer"]
    Q["Job Queue\n(BullMQ / Cloudflare Queues)"]
    W["Stateless Crawl & Parse\nWorkers (Go / Rust / Node)"]
  end

  subgraph Store["Storage & Index Layer"]
    PG["Postgres\n(Graph, Tenants, Billing, Tasks)"]
    CH["ClickHouse / DuckDB / Parquet\n(Historical SERP, Links, Ranks)"]
    OBJ["S3 / R2 Object Storage\n(WARC slices, Raw Snapshots)"]
  end

  subgraph Serve["Platform API Layer (open-seo)"]
    API["/v1/* REST API\n+ Provenance Metadata"]
    UI["Dashboard & /developers"]
  end

  CC --> Q
  FC --> Q
  GSC --> PG
  LLM --> PG
  Q --> W
  W --> OBJ
  W --> CH
  W --> PG
  PG --> API
  CH --> API
  API --> UI
```

---

## 3. Replacing Each Vendor Capability (Phased & Honest)

### Phase A — Global Backlink Discovery via Common Crawl (Lowest-Cost Real Parity)

- **What it replaces:** Global referring-domain & backlink discovery (monthly cadence instead of real-time).
- **How it works:**
  1. Download Common Crawl **Host-Level / Domain-Level WebGraph** edges (free public S3 dataset, CC-MAIN quarterly/monthly releases) — do **not** crawl the whole web from scratch at Phase A.
  2. Parse inbound domain edges and compute your own **in-house PageRank / Harmonic Centrality** score (0–100), explicitly labeled with `source_id: "common-crawl/webgraph"` and `transformation_version`.
  3. On demand, stream targeted **WAT/WARC slices** via byte-range requests (or verify candidate URLs with the existing SSRF-safe HTTP verifier) to extract exact `url_from`, `anchor`, and `rel` (`dofollow`/`nofollow`).
- **Accuracy caveat:** Captures major/public web links accurately at snapshot date; lags newly published links by weeks until supplemented by live verification.

### Phase B — Dedicated Distributed Site & Link Crawler

- **What it replaces:** Single-worker audit bottlenecks and stale backlink verification.
- **How it works:**
  1. Separate fetch/parse workers (containerized Node/Go/Rust behind `crawl-gateway` SSRF protections) consuming from Redis/BullMQ or Cloudflare Queues.
  2. Per-host politeness limiter, `robots.txt` cache, ETag/If-Modified-Since re-crawls, DNS pinning, and optional isolated headless-browser pool for JS-rendered pages (e.g., SPAs like `uneed.best`).
  3. Persist raw snapshots in R2/S3 and normalized edges/issues into Postgres + Parquet/ClickHouse.

### Phase C — First-Party Keyword Volume & Demand

- **What it replaces:** Paid keyword-metrics endpoints.
- **How it works:**
  1. Obtain an approved **`GOOGLE_ADS_DEVELOPER_TOKEN`** + OAuth client and route volume/ideas through the already-built `official/google-ads-direct` normalizer (`null` vs `0` preserved).
  2. Combine with **customer-scoped GSC** queries (real impressions, clicks, CTR, average position — strictly tenant-isolated, never pooled across customers without consent).
  3. Note honestly in API provenance when a metric is `official_google_ads`, `customer_gsc`, or `unavailable`.

### Phase D — SERP Observation & Rank Tracking

- **What it replaces:** Vendor Google SERP APIs.
- **Reality & risk:** Google actively blocks automated scraping with CAPTCHAs, IP bans, and Terms-of-Service restrictions.
- **Lawful options:**
  1. **Customer GSC position tracking** (100% compliant, free, accurate average position for owned domains).
  2. **Official Search APIs** (e.g., Brave Search API, Bing/licensed SERP partners with written redistribution rights) behind `ProviderAdapter`.
  3. Never bypass anti-bot controls or scrape behind CAPTCHAs.

### Phase E — AI Visibility Tracking

- **What it replaces:** Vendor LLM scraper endpoints.
- **How it works:** Call official model APIs (or self-hosted open models) on scheduled prompt suites and score responses using the already-built deterministic evaluator (`ai-visibility-eval/1.0`, `/v1/ai-visibility/evaluate`), recording model slug, timestamp, grounding citations, and prompt version.

---

## 4. Honest Monthly Infrastructure Cost Bands

| Stage                                              | Scope                                                                            | Estimated Infra / Month | Notes                                                         |
| -------------------------------------------------- | -------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------- |
| **MVP / Demo (Today)**                             | Live crawl, on-page, `robots.txt`/sitemap, link verifier, GSC/Bing, AI evaluator | **$0 – $25 / mo**       | Runs on existing Cloudflare free/low tier + local dev         |
| **Stage 1: Common Crawl Backlink Graph**           | Domain WebGraph ingestion + in-house PageRank + Postgres + object storage        | **$50 – $300 / mo**     | 1–2 compute nodes (batch monthly) + managed Postgres + R2/S3  |
| **Stage 2: Multi-Tenant SaaS + Dedicated Crawler** | Distributed crawl workers, ClickHouse/Timescale, Redis queue, JS renderer pool   | **$500 – $3,000+ / mo** | Scales with active customer domains and crawl frequency       |
| **Stage 3: Web-Scale Fresh Index**                 | Continuous multi-billion-page crawling & live backlink freshness                 | **$50,000+ / mo**       | Bandwidth, NVMe/object storage, cluster ops, engineering team |

---

## 5. Immediate Next Engineering Slice (Recommended)

1. Build `scripts/ingest-common-crawl-graph.ts` (batch importer that loads a Common Crawl domain-level edge slice into `backlink_domains` / `backlink_edges` with `source_id: "common-crawl/webgraph"` and computes a reproducible domain centrality score).
2. Add a standalone ClickHouse/Postgres historical snapshot table + worker queue for scheduled re-verification of discovered edges.
3. Keep every API response carrying explicit `source.source_id`, `source.collection_method`, `source.observed_at`, and `source.license_class` — zero fabricated scores.
