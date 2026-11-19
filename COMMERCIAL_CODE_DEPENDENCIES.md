# Commercial Code Dependencies

**Status:** Assessment only. Nothing was deleted or disabled.
**Full analysis:** `docs/agency/STEP5-COMMERCIAL-DEPENDENCIES.md`

**Verdict:** The hosted/commercial layer is already isolated behind one predicate, `isHostedServerAuthMode()` in `src/server/lib/runtime-env.ts`. With `AUTH_MODE=local_noauth` it is off. **Do not remove billing now.** Three changes matter: report sharing (blocking), the telemetry heartbeat (on by default), and branding.

---

## 1. License

MIT, `Copyright (c) 2026 Ben Senescu`.

| Allowed | Not allowed |
| --- | --- |
| Fork, modify, sell access, redistribute | Removing the copyright notice |
| Rebrand the software | Using the "OpenSEO" name/logo/`openseo.so` as your product, or implying endorsement |

Keep `LICENSE` unchanged. Use your own product name, and credit "Built on OpenSEO (MIT)".

---

## 2. Inventory

| Component | Provider / location | Self-host behaviour | Size of coupling |
| --- | --- | --- | --- |
| Plans, credits, metering | **Autumn** (`autumn-js`), `src/server/billing/` | SDK never loaded; all gates short-circuit | 66 importing files, 76 related tests, `subscription.ts` 772 L |
| Card payments | Stripe, *behind* Autumn | none in this repo (no `stripe.checkout/paymentIntents/...` calls) | 0 |
| Stripe Projects | `deploy/stripe-app/`, `src/server/stripe-projects/` | 404 without signing secret | marketplace hook only |
| Referrals | Dub, Meta Conversions API (`src/server/referrals/`) | no-op without keys | ~520 L |
| Emails | Loops (`email/onboarding-drip.ts`) | returns early without `LOOPS_API_KEY` (verified by reading the code) | imported from billing + audit rendering |
| Reviews | Trustpilot | no-op unset | small |
| Product analytics | PostHog (`lib/posthog.ts`) | `null` client without keys | 36 importing files |
| **Self-host heartbeat** | PostHog, **hardcoded key**, `lib/self-host-telemetry.ts` | **ON by default**: daily, every 5 min for the first 2 h | counts only, no domains/URLs/emails |
| Feature flags | `env.FLAGS` | false without binding | none |
| SAM in-app agent | OpenRouter | off without key | replaced by the agency runtime |
| Rendered audits | Context API / Cloudflare Browser Rendering | static crawl only | audits still work (28/28 verified) |
| Report share links | `reports/shareAccess.ts` | **refused**: "Sharing is only available on hosted OpenSEO." | **blocks client deliverable** |
| Branding | 178 `openseo.so` refs in 77 files, 325 "OpenSEO" literals | shown in MCP output, dashboard links, share page, emails, `whoami` | client-visible |

---

## 3. Decisions

### Retain (do not touch)
`isHostedServerAuthMode()` seam · `BillingCustomerContext` · `shared/billing.ts` pricing primitives · `dataforseo/pricing.ts` (real provider cost basis) · `shared/billing-credit-features.ts` (ready-made task taxonomy) · PostHog message-redaction logic · `featureFlags.ts`.

### Disable by configuration (no code)
| Item | How |
| --- | --- |
| Autumn | already off (`AUTH_MODE=local_noauth`); never set `AUTUMN_SECRET_KEY` |
| Dub, Meta CAPI, Trustpilot, Loops, Stripe Projects | leave their keys unset |
| **Self-host heartbeat** | **add `DO_NOT_TRACK=1` to `.env.local`** (or `OPENSEO_TELEMETRY_DISABLED=1`) |

### Adapt (small, high value)
| # | Change | Size |
| --- | --- | --- |
| A1 | `AUTH_MODE=password` now (sharing works, adds a login boundary); HMAC-signed self-host share link later | config / ~80 L |
| A2 | Agency budget on the existing hold/settle API, balance from `agency_runs` | ~120 L |
| A3 | `src/shared/brand.ts` used by `buildDashboardUrl`, `mcp/urls.ts`, report template, emails. **Not** a find-and-replace | ~100 L |
| A4 | `whoami` reports the agency budget; drop its false `readOnlyHint: false` | ~15 L |
| A5 | The agency cost estimator reads `dataforseo/pricing.ts` | ~30 L |

### Remove later (only after the agency loop ships)
`billing/{plan-upgrade,checkout,invoices,auto-reload,usage,billing-account,svix,autumn-webhook,customer-status-sync,lifecycle-events,loops-*}`, `trustpilot/*`, `referrals/*`, `stripe-projects/*`, `auth/guest-accounts.ts`, `deploy/stripe-app/`, client billing UI.
**Why wait:** it costs nothing at runtime, 76 tests cover it, and A2 reuses its credit-hold logic.

---

## 4. Risks

| Risk | Severity | Mitigation |
| --- | --- | --- |
| Client report can't be shared by link | **High** | A1 before any client work |
| Install telemetry sent by default | Medium | `DO_NOT_TRACK=1` |
| "OpenSEO" brand reaches clients | Medium | A3 |
| Deleting billing breaks 66 importers | Medium | don't delete in this phase |
| `AUTUMN_SECRET_KEY` set by accident | Low | never set it |
| MIT notice lost during rebrand | Low | keep `LICENSE`, add a NOTICE line |

## 5. Costs

At the current config, all of this runs at **$0**. Only DataForSEO (optional, about $50 minimum prepaid) and Cloudflare Workflows above 3,000 steps/day ($5/mo) would cost money.
