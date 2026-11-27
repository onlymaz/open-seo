# OpenSEO Baseline Audit & System Inventory

**Target Repository:** `C:\Users\onlym\development\open-seo`  
**Base Commit:** `780782f` (recommend EveryApp for self-hosting in README)  
**Status:** Complete system baseline established and verified.

---

## 1. System Overview

OpenSEO is a full-featured, enterprise-grade SEO and AI search intelligence platform built on modern TypeScript, Cloudflare Workers, and dual-dialect Drizzle ORM. Rather than a thin wrapper around third-party APIs, it contains a comprehensive suite of SEO analysis engines, an autonomous background crawler, an advanced Model Context Protocol (MCP) server, and structured agent skills.

### Key Metrics

| Metric                                         | Value                                |
| :--------------------------------------------- | :----------------------------------- |
| **Total TypeScript / TSX Files**               | 1,486 files                          |
| **Total Source Lines (src/)**                  | ~198,000 lines                       |
| **Server Code (`src/server`)**                 | 598 files (~95,200 lines)            |
| **Client Code (`src/client`)**                 | 534 files (~63,200 lines)            |
| **Routes (`src/routes`)**                      | 74 route files (~7,000 lines)        |
| **Shared Schemas (`src/shared`, `src/types`)** | 58 files (~5,650 lines)              |
| **Database Layer (`src/db`, `drizzle`)**       | 44 files, 61 tables                  |
| **Test Suites**                                | 297 test files (Vitest + Playwright) |
| **Runtime Dependencies**                       | 53 packages                          |
| **Development Dependencies**                   | 34 packages                          |

---

## 2. Architecture & Technology Stack

### 2.1 Frontend

- **Core Framework:** React 19 with TanStack ecosystem (TanStack Start, TanStack Router, TanStack Query, TanStack Form, TanStack Table).
- **UI Components:** Base UI primitive components (Radix alternative) paired with custom Tailwind CSS styling.
- **Visualization:** Custom interactive chart widgets and embeddable report widgets built with separate Vite bundles (`src/public/report-widgets/v1.js`).

### 2.2 Backend & Runtime

- **Cloudflare Workers:** Serverless edge execution using Cloudflare Workflows, Durable Objects, D1 SQLite, and R2 Object Storage.
- **Separation of Concerns:** Rigid three-tier architecture:
  1. _Transport / Routes:_ TanStack server functions and MCP JSON-RPC handlers.
  2. _Services (`src/server/features/_/services/`):\* Pure business logic, cost estimation, and validation.
  3. _Repositories (`src/server/features/_/repositories/`):\* Data access layer querying Drizzle schema.
- **Multi-Runtime Deployment:**
  - Cloudflare Workers (`wrangler.jsonc` and `wrangler.audit.jsonc`).
  - Standalone Docker container (`deploy/standalone/compose.yaml` using `celld` runtime).
  - EveryApp platform deployment (`deploy/alchemy`).

### 2.3 Data Layer & Dual-Dialect Schema

- **Drizzle ORM:** Employs parallel schema definitions:
  - `src/db/*.schema.ts` for SQLite / Cloudflare D1 (61 tables).
  - `src/db/pg/*.schema.ts` for PostgreSQL.
- **Parity Enforcement:** `src/db/schema-parity.test.ts` executes 304 unit tests on every run, asserting strict 1:1 parity between SQLite and PostgreSQL column names, nullability, primary keys, foreign keys, and indexes.

---

## 3. Subsystem Breakdown

| Feature Module    | Server LOC          | Purpose & Capabilities                                                                                                                                |
| :---------------- | :------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ai-visibility** | 4,103               | LLM prompt tracking across ChatGPT, Perplexity, Claude, Gemini; citation analysis; Share of Voice (SoV) monitoring.                                   |
| **keywords**      | 2,403               | Keyword discovery, volume, CPC, keyword difficulty (KD), clustering algorithms, and SERP feature tracking.                                            |
| **rank-tracking** | 2,336               | Automated search rank monitoring, historical position snapshots, schedule workflows, and cost estimation.                                             |
| **audit**         | 2,298               | Multi-page website crawler, HTML parser, issue categorization (broken links, missing meta, heading structure), Lighthouse scoring.                    |
| **ga4**           | 1,961               | Google Analytics 4 integration, property ingestion, traffic breakdowns, conversions, and e-commerce tracking.                                         |
| **sam**           | 1,836               | In-app conversational AI agent (SAM) operating with tool calls over project SEO data.                                                                 |
| **projects**      | 1,209               | Multi-tenant project workspace management, website research, and onboarding state.                                                                    |
| **local-seo**     | 1,161               | Geo-grid rank tracking, Google Business Profile (GBP) integration, local reviews, and map pack visibility.                                            |
| **ai-search**     | 1,160               | AI search optimization, prompt explorer, competitor source attribution.                                                                               |
| **reports**       | 1,113               | Dynamic client report generation, report templates, and public authenticated share links.                                                             |
| **google**        | 1,086               | Google OAuth 2.0 PKCE integration, token refresh workflows, and API connection lifecycle.                                                             |
| **backlinks**     | 887                 | Backlink profile analysis, referring domains, anchor text distribution, and toxic link detection.                                                     |
| **agency**        | 3,412 (incl. tests) | Autonomous SEO Agency subsystem (Phase 1, uncommitted): Director, Audit Specialist, Quality Controller, orchestrator, and an append-only event trace. |

---

## 4. MCP & Agent Interface

- **MCP Server (`src/server/mcp`):** Exposes **90 tools** (85 upstream + 5 agency) covering all core capabilities. Fully compliant with Model Context Protocol standards over HTTP SSE and stdio transports.
- **Authentication:** Multi-mode authentication supporting Cloudflare Access, API Keys, OAuth 2.0 PKCE, and local no-auth for self-hosting (`AUTH_MODE=local_noauth`).
- **Skills (`.agents/skills/`):** 28 structured prompt playbooks covering keyword research, competitive audits, link prospecting, local SEO, and code maintainer tasks.

---

## 5. Verification & Health Summary

- **Type Safety:** `pnpm types:check` (`tsc --noEmit`) exits 0. This was re-checked 2026-11-19 after fixing 5 type errors in the Phase 1 verification test. An earlier version of this file claimed it was clean when it was not.
- **Linting:** `oxlint --type-aware` reports 0 errors on all agency and MCP files I changed (re-checked 2026-11-19, after fixing 6 errors in Phase 1 tests). A full-repo lint was not re-run.
- **Build Status:** Production builds succeed cleanly for client bundle, server bundle, report widgets, and audit engine.
- **Test Suite (re-run 2026-11-19, Windows):** 2,119 tests in 298 files. 2,072 pass, 14–18 fail and 29–33 are skipped (two runs). All the failures also happen on the untouched base commit: they are Windows timeouts and file locks, not agency code. Agency subsystem: 32/32 pass. MCP suite: 282/282 pass. Details in `PHASE1_TEST_REPORT.md`.
