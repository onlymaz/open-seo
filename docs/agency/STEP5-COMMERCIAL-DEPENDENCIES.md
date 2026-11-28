# Step 5 — Commercial dependency analysis

**Nothing was deleted, disabled, or modified.** This is a read-only assessment plus a recommendation set.

**Verdict: the commercial layer is already isolated behind one predicate, and it is off in this fork.** The real work is not removing billing — it is three specific adaptations, one of which (report sharing) blocks the agency's core deliverable today.

---

## 1. License and branding — the actual constraints

```
MIT License
Copyright (c) 2026 Ben Senescu
```

| Right                                                | Status                                                              |
| ---------------------------------------------------- | ------------------------------------------------------------------- |
| Fork, modify, run commercially                       | granted                                                             |
| Sell access to a modified version                    | granted                                                             |
| Sub-license, redistribute                            | granted                                                             |
| Remove the copyright notice                          | **not granted** — must ship in "all copies or substantial portions" |
| Use the "OpenSEO" name, logo, or openseo.so identity | **not granted** — MIT covers code, not trademarks                   |

### What must be preserved

1. `LICENSE` at repo root, unmodified, in every distributed copy.
2. The `Copyright (c) 2026 Ben Senescu` line if the license is reproduced anywhere else (about page, bundle, docs).
3. Any per-file license headers — none were found, so the root file is the whole obligation.

### What must change, and why

Branding is not cosmetic here — it is **client-visible**:

| Measure                               | Count                                                                         |
| ------------------------------------- | ----------------------------------------------------------------------------- |
| `openseo.so` URL references in `src/` | **178** across **77** files                                                   |
| `"OpenSEO"` string literals in `src/` | **325**                                                                       |
| Concentrations                        | `src/server/mcp` (40), `ai-visibility/services` (35), `shared` (11), auth (6) |

These are not all equal. The ones that matter for an agency product are the ones a **client or another agent sees**:

- **MCP tool descriptions** — an agent reading `get_serp_results` is told it uses OpenSEO and is handed `openseo.so` links.
- **Dashboard URLs** returned in tool output (`buildDashboardUrl` in `src/server/mcp/urls.ts`) — every deep link points at the upstream domain.
- **Report sharing page** and its footer.
- **Emails** (Loops templates, sign-up verification).
- **`whoami`** — literally prints `Mode: hosted | self-hosted | every-app`.

Recommendation: a single `src/shared/brand.ts` (`name`, `origin`, `supportEmail`, `logoPath`) consumed by `buildDashboardUrl`, `mcp/urls.ts`, the report template, and email subjects. **Not** a find-and-replace across 178 sites — most of those are prose inside AI-visibility prompts where the word "OpenSEO" is describing the product's own capability, not a client-facing brand claim.

**Trademark caution, stated plainly:** rebranding the software is fine under MIT; presenting the fork _as_ OpenSEO, or implying endorsement by the upstream author, is not. A different product name plus a "built on OpenSEO (MIT)" credit in the README is the clean path.

---

## 2. "Billing" here is not Stripe

A correction worth making before designing around it:

| Layer                                          | Actual provider                                                                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Plans, entitlements, credit balances, metering | **Autumn** (`autumn-js ^1.3.26`)                                                                                               |
| Card processing                                | Stripe, _behind_ Autumn — this repo never calls the Stripe API for payments                                                    |
| `deploy/stripe-app/`                           | a **Stripe Projects provider manifest** — a distribution channel that provisions an instance and writes env vars. Not billing. |
| `src/server/stripe-projects/`                  | the provisioning endpoints that manifest points at. 404 until `STRIPE_PROJECTS_SIGNING_SECRET` is set.                         |

Verified: `rg 'stripe\.(checkout|paymentIntents|subscriptions|customers)' src` → **no matches**. There is no payment code to remove, only a marketplace hook.

Also worth knowing: the upstream product already sells an **`agency-plan`** (`AUTUMN_AGENCY_PLAN_ID` in `src/shared/billing.ts`). The fork's multi-client ambition collides with that only in naming — no code conflict.

---

## 3. The seam: how billing is already off

One predicate decides everything:

```ts
// src/server/lib/runtime-env.ts
export async function isHostedServerAuthMode(): Promise<boolean> {
  return isHostedAuthMode(await getOptionalEnvValue("AUTH_MODE"));
}
```

With `AUTH_MODE=local_noauth` (this fork's `.env.local`), every gate below short-circuits:

| Path                                          | Behaviour in self-host                     | Evidence                                                                                                                                             |
| --------------------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Autumn SDK load                               | **never imported**                         | `billing/autumn.ts`: _"Lazy: keeps the ~450 kB autumn-js SDK out of the eager isolate startup graph (self-hosted deployments never load it at all)"_ |
| Paid research admission                       | `return work()` — ungated                  | `billing/researchSpend.ts`                                                                                                                           |
| Usage settlement                              | early return                               | same file                                                                                                                                            |
| Rendered-audit credit holds                   | returns no locks, "rendering is unmetered" | `lib/audit/rendering-billing.ts`                                                                                                                     |
| `whoami` credits line                         | skipped                                    | `mcp/tools/whoami.ts`                                                                                                                                |
| DataForSEO per-call reservation               | skipped                                    | `lib/dataforseo/client.ts`                                                                                                                           |
| Scheduled rank checks "paid plan" requirement | skipped                                    | `rank-tracking/services/scheduledRankChecks.ts`                                                                                                      |

That is a genuinely good design, and it is the reason this fork runs at $0 without a payment account.

### But the _import_ surface is wide

| Metric                                         | Count   |
| ---------------------------------------------- | ------- |
| Files importing `@/server/billing`             | **66**  |
| Files importing `@/server/lib/posthog`         | **36**  |
| Test files touching billing / autumn / credits | **76**  |
| Files calling `isHostedServerAuthMode`         | **27**  |
| Lines in `billing/subscription.ts` alone       | **772** |

66 files means "delete the billing module" is a 66-file refactor with zero runtime benefit — every one of those call sites already no-ops. **Removing it now is pure risk.** That is the central recommendation of this document.

---

## 4. Credit metering — what is worth reusing

The metering model is exactly the shape the agency needs for its own budget, and it is already hardened by two production incidents documented in comments.

**Model:**

- Two balances: `monthly` and `topup`.
- `holdCredits` / `holdTaskCredits` → reserve before work, TTL 24 h (`LOCK_TTL_MS`), settle after.
- `reserveUsageCredits` → per-provider-call upper bound from `dataforseo/pricing.ts`.
- `settleUsageCredits` / `finalizeHold` → post-hoc, never blocks.
- `creditsForProviderUsd` + `applyBillingMarkupUsd` → markup applied at the credit boundary, not per call site.

**Design lessons already encoded (reuse these, don't relearn them):**

| Comment in the code                                                                      | What it means for the agency                            |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| _"A metering failure must not discard completed research"_                               | a budget write failure must never lose a finished cycle |
| _"Autumn track has no idempotency key. Do not replay an uncertain charge."_              | our budget writes need a hint, not a retry loop         |
| _"a caller that can't gate surfaces an error rather than hanging"_ (2026-07-06 incident) | never block a scheduler tick on a budget service        |
| _"the first start of a tick is always admitted"_                                         | budget admission must never starve the scheduler        |

**Recommendation for Step 4's `agency_runs.budget_usd`:** keep the hold/settle API shape, swap the balance source from Autumn to `agency_runs.spent_usd`. The `BillingCustomerContext` type stays — it is the identity tuple threaded through 66 files, and it costs nothing.

Credit features already enumerated (`shared/billing-credit-features.ts`): `keyword_research`, `domain_overview`, `backlinks`, `site_audit`, `rank_tracking`, `ai_citations`, `ai_prompt_responses`, `local_seo`, `agent`. Map agency tasks onto these — no new taxonomy needed.

---

## 5. Referrals — inert, keep inert

`src/server/referrals/` (dub.ts 260 L, meta.ts 200 L, dub-sale 62 L) + 2 test files.

- **Dub** — partner attribution via `dub_id` cookie → KV pin → sale events. Every entry point no-ops without `DUB_API_KEY`.
- **Meta Conversions API** — ad signup attribution via `META_PIXEL_ID` / `META_CONVERSIONS_API_TOKEN`. Inert unset.

Both are hosted-growth machinery with no function in a single-operator agency. **Disable by leaving the keys unset.** No code change.

One caveat: `dub.ts` writes KV pins and is called from the billing webhook and a daily cron sweep. With no key it returns early — but confirm the daily sweep still exits cheaply rather than looping over invoices. Low risk, worth one test run.

---

## 6. Telemetry — two systems, and one phones home

### Hosted (inert here)

`lib/posthog.ts` — 36 importing files. Returns `null` when `POSTHOG_PUBLIC_KEY`/`POSTHOG_HOST` are unset, so every `captureServerEvent` is a no-op. Error tracking deliberately strips messages:

> _"its type, AppError code and stack frames, never its message. Messages can quote customer content (DataForSEO echoes request params, failed queries print their values, model errors include output)"_

That redaction design is worth keeping regardless of provider.

### Self-hosted heartbeat — **ON by default**

`lib/self-host-telemetry.ts` sends `self_host.heartbeat` to a **hardcoded PostHog key** (`phc_xaXj4…`) at `us.i.posthog.com`:

- **Cadence:** daily; every **5 minutes for the first 2 hours** after install.
- **Payload:** counts only — `userCount`, `projectCount`, `siteAuditCount`, `rankTrackingKeywordCount`, `savedKeywordCount`, `gscConnected` (bool), `samChatUsed` (bool), `deployTarget`, `dbBackend`, `version`, `prevVersion`, `firstRun`, `minutesSinceInstall`, `mcpToolCalls`, `setupIssues` (enumerable `"check:status"` pairs), `$process_person_profile: false`, `disableGeoip: true`.
- **Not sent:** domains, URLs, emails, project names, query text, report content.

That is a well-built heartbeat — no client data leaves. But for a 24/7 agency running on your machine against **client** sites, the default should be off.

```bash
# .env.local
DO_NOT_TRACK=1
# or OPENSEO_TELEMETRY_DISABLED=1
```

**Recommendation: disable it, and say so in the README.** It costs nothing and removes a question a client will eventually ask.

---

## 7. Hosted-service restrictions that affect functionality

Ranked by impact on the agency build. This is the section that changes plans.

### 7.1 Report sharing is refused in self-host — **blocking**

```ts
// src/server/features/reports/shareAccess.ts
export function sharesEnabled(): Promise<boolean> {
  return usesBetterAuthServer(); // hosted or password mode only
}
```

```ts
// ReportService.ts:255
if (!(await sharesEnabled()))
  throw new AppError(
    "VALIDATION_ERROR",
    "Sharing is only available on hosted OpenSEO.",
  );
```

With `AUTH_MODE=local_noauth`, a client report **cannot be shared by link**. The reports themselves generate fine and `save_report` works — only the public link is refused.

This matters because the agency's deliverable is a report a client can open. Three options:

| Option                                                     | Cost              | Fit                                                                 |
| ---------------------------------------------------------- | ----------------- | ------------------------------------------------------------------- |
| **A. Run `AUTH_MODE=password`**                            | free, config only | good — sharing works as designed, and you get a real login boundary |
| **B. Self-host share path** — HMAC-signed link, no session | ~80 L             | best long-term; no accounts needed for readers                      |
| **C. Deliver the report as a file** (HTML/PDF export)      | ~40 L             | adequate, but loses the live link                                   |

Recommendation: **A now, B when the agency loop ships.** Option A also removes the "no auth boundary on port 3001" risk flagged in Step 2.

### 7.2 Rendered audits need a renderer

`isAuditRenderingAllowed()` → true only with `CONTEXT_API_KEY` or `AUDIT_BROWSER_RENDERING=true` (Cloudflare Browser Run). Docker/legacy installs have neither.

Impact: **static audit only** — no JS-rendered page analysis. The Step 2 crawl (28/28 pages) was static and still produced issues, pages, and Lighthouse data, so the agency is functional without it. Note the limitation in reports rather than silently skipping.

### 7.3 Everything else is cleanly gated

| Restriction                                                  | Gate                                                                                | Impact                                      |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------- |
| Feature flags                                                | `env.FLAGS` only bound in hosted deploy; `isFeatureFlagOn` returns false without it | none — "nothing may depend on one being on" |
| SAM (in-app agent)                                           | needs `OPENROUTER_API_KEY`; self-host checked explicitly                            | none — the agency runtime replaces it       |
| Guest accounts, account deletion, Turnstile, ChatGPT sign-in | hosted-only branches                                                                | none                                        |
| Stripe Projects endpoints                                    | 404 without signing secret                                                          | none                                        |
| Google OAuth (GSC/GA4)                                       | needs own `GOOGLE_CLIENT_ID` / `SECRET`                                             | **free to fix** — unlocks 11 tools          |

### 7.4 One hosted module sits on a core path — verify, don't assume

`billing/subscription.ts` and `lib/audit/rendering-billing.ts` both import `email/onboarding-drip.ts` (`sendCreditsExhaustedEvent`). Traced: `sendOnce()` does `getOptionalEnvValue("LOOPS_API_KEY")` and **returns early if unset**. Safe. Confirmed by reading the function, not by assumption.

---

## 8. Recommendations

### RETAIN — do not touch

| Component                                          | Why                                                                                |
| -------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `isHostedServerAuthMode()` seam + `runtime-env.ts` | the reason the fork runs at $0                                                     |
| `BillingCustomerContext` type                      | identity tuple in 66 files; removing it is pure churn                              |
| `shared/billing.ts` pricing primitives             | already used by provider metering; harmless, reusable                              |
| `dataforseo/pricing.ts` (11.8 kB, tested)          | real provider cost basis — the agency estimator should read it, not invent numbers |
| `featureFlags.ts`                                  | inert without `FLAGS`; no action needed                                            |
| `shared/billing-credit-features.ts`                | a ready-made task taxonomy                                                         |
| `lib/posthog.ts` redaction logic                   | sound regardless of provider                                                       |

### DISABLE — configuration, no code

| Component                | How                                                 |
| ------------------------ | --------------------------------------------------- |
| Autumn billing           | already off via `AUTH_MODE=local_noauth`            |
| Dub referrals, Meta CAPI | leave `DUB_API_KEY`, `META_*` unset                 |
| Trustpilot invitations   | leave unset                                         |
| Loops emails             | leave `LOOPS_API_KEY` unset (verified no-op)        |
| Stripe Projects          | leave signing secret unset → 404                    |
| **Self-host heartbeat**  | **set `DO_NOT_TRACK=1`** — this one is currently ON |

### ADAPT — small, high-value

| #   | Change                                                                                    | Size           | Why                                                              |
| --- | ----------------------------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------- |
| A1  | `AUTH_MODE=password` (or a self-host share path)                                          | config / ~80 L | **unblocks client report sharing**                               |
| A2  | Agency budget on the hold/settle shape, balance from `agency_runs`                        | ~120 L         | reuses hardened metering; no new model                           |
| A3  | `shared/brand.ts` consumed by `buildDashboardUrl`, `mcp/urls.ts`, report template, emails | ~100 L         | stops "OpenSEO" leaking to clients                               |
| A4  | `whoami` reports agency budget; drop `readOnlyHint: false`                                | ~15 L          | it currently advertises a billing side effect that cannot happen |
| A5  | Read `dataforseo/pricing.ts` in the agency cost estimator                                 | ~30 L          | no invented prices                                               |

### REMOVE LATER — after Phase A ships, never in this phase

`billing/{plan-upgrade,checkout,invoices,auto-reload,usage,billing-account,svix,autumn-webhook,customer-status-sync,lifecycle-events,loops-*}.ts`, `trustpilot/*`, `referrals/*`, `stripe-projects/*`, `auth/guest-accounts.ts`, `deploy/stripe-app/`, `serverFunctions/billing.ts` + the client billing UI.

**Why defer:** 76 test files provide regression coverage for code that costs nothing at runtime (lazy-loaded, gated). Deleting it while the agency runtime is being built mixes two large changes and destroys a working reference implementation of credit holding — which A2 depends on.

---

## 9. Risk register

| Risk                                                    | Severity | Mitigation                                       |
| ------------------------------------------------------- | -------- | ------------------------------------------------ |
| Client report cannot be shared (7.1)                    | **high** | A1, before any client work                       |
| Heartbeat sends install telemetry by default            | medium   | `DO_NOT_TRACK=1` in `.env.local`                 |
| "OpenSEO" reaches clients via MCP output and links      | medium   | A3                                               |
| Deleting billing breaks 66 importers                    | medium   | don't delete — that's this phase's rule          |
| `AUTUMN_SECRET_KEY` accidentally set → billing attempts | low      | never set it; `local_noauth` also short-circuits |
| MIT notice dropped during rebrand                       | low      | keep `LICENSE`; add a NOTICE line                |

---

## 10. What was and wasn't done

- **Deleted:** nothing.
- **Modified:** nothing.
- **Read:** `LICENSE`, 18 billing files, `runtime-env`, `featureFlags`, `researchSpend`, `rendering-billing`/`policy`, `shareAccess`, `autumn`, `posthog`, `self-host-telemetry`, `referrals/dub`, `trustpilot`, `account-deletion/vendors`, `onboarding-drip`, `samAccess`, `whoami`, `mcp/context`, `shared/billing*`.
- **Counted:** 66 billing importers, 36 PostHog importers, 27 hosted-mode call sites, 76 billing-related tests, 178 `openseo.so` refs in 77 files, 325 "OpenSEO" literals.

---

## 11. Your to-do

1. **Add `DO_NOT_TRACK=1` to `.env.local`** — the heartbeat is on by default.
2. **Decide auth mode** for the agency: `local_noauth` (no report sharing, no login) vs `password` (sharing works, real boundary). This is now a blocking decision, not a preference.
3. **Pick the brand name** you want clients to see, or accept "OpenSEO" appearing in MCP output and links.
4. Confirm you're **not** setting `AUTUMN_SECRET_KEY` anywhere.
