# Final handover: Open-SEO → per-seat SEO SaaS

27.11.2026 · branch `feat/saas-production` · nothing pushed, nothing deployed.

## Short version

The code now supports the business model (€15 per user per month, one free
month with a card, one trial per person), several serious security and
billing bugs are fixed, the test suite went from 89 failures to only
Windows-environment failures, and the production build succeeds. It is **not
yet ready to sell**: you still need Stripe/Autumn accounts and one test-mode
run of the customer journey, your own brand, and legal texts.

## 1. Original condition

A fork of the MIT-licensed OpenSEO (the code behind openseo.so): mature SEO
platform on Cloudflare Workers with accounts, organizations, Autumn/Stripe
credit billing and a large test suite. Earlier local sessions had added an
"agency" (autonomous SEO runs, changes to live sites with approval) and a
"portal" (white-label, per-workspace keys and quotas) and left 211 files
uncommitted; 89 unit tests failed because of them.

## 2. Problems found and resolved

See `PROJECT_AUDIT.md` for the full table. Highlights:

| Problem                                                                  | Result                                                                                    |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| No trial, no per-seat price                                              | Team plan €15/user/month, card-required one-month trial, seat sync + daily reconciliation |
| Repeat trials                                                            | One per workspace and per canonical email (hashed)                                        |
| Portal quota capped paying hosted customers at 50 data calls/month       | Portal policy off in hosted mode                                                          |
| First public sign-up became platform admin / adopted the admin workspace | Admins only via `PLATFORM_ADMIN_EMAILS`                                                   |
| Vault could encrypt with a key in the source code                        | Refuses on hosted                                                                         |
| SSH runner trusted any server key                                        | known_hosts or pinned fingerprint                                                         |
| GDPR account erasure failed without PostHog                              | Fixed                                                                                     |
| Docker edition open to public sign-up by default                         | Closed by default                                                                         |
| DataForSEO client retried on non-network errors                          | Network errors only                                                                       |
| Customers' support email pointed to upstream                             | `VITE_SUPPORT_EMAIL`                                                                      |
| Two contradictory price lists in hosted mode                             | One billing entry; portal pages redirect                                                  |

## 3. Testing

See `TEST_REPORT.md`. New tests: Team plan checkout/trial/seats/reconcile
(8), hosted admin + vault key (2), GDPR erasure without PostHog (2), SSH
host-key policy (Python check).

## 4. Costs

`COST_ANALYSIS.md`: typical gross margin 82–87% from 10 to 10,000 users;
worst case (every seat uses all its data credits) about 71–76%. Fixed costs
at the start: Cloudflare Workers Paid $5/month, DataForSEO $50 deposit
(prepaid credit). Autumn is free until ~490 seats, then from $375/month.

## 5. Commercial readiness

`COMMERCIAL_READINESS.md`: not ready to take payments until the items in
section 7 are done.

## 6. Remaining limitations

- Not verified live: sign-up email delivery, Stripe checkout, webhooks,
  DataForSEO calls, crawling, Google integrations (no keys on this machine).
- Playwright end-to-end and tenant-isolation suites were not run.
- Landing site `web/` and ~20 in-app links still carry the OpenSEO brand.
- Knip reports unused code in the earlier agency layer, so CI's `ci:check`
  step will fail until it is cleaned up.
- Agency features that change customers' live sites need a separate
  security review before you sell them.

## 7. What you must do

1. Revoke/rotate the Hugging Face token that was in
   `scripts/agency/upload_hf.py`.
2. Create Stripe + Autumn (test mode) and follow `deploy/autumn/README.md`.
3. Create Loops, DataForSEO, Google OAuth, Turnstile, Cloudflare accounts.
4. Run the test-mode customer journey (guide step 4).
5. Choose name/domain/logo; then the rebrand can be done in code.
6. Get terms, privacy policy, DPA and imprint written; set up VAT (EU OSS).
7. Deploy with `DEPLOYMENT_GUIDE.md`.

## 8. Commits

See `PROGRESS.md` for the list (`7de9abb` … latest).
