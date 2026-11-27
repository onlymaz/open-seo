# Commercial readiness

Assessment 27.11.2026. Verdict: **not yet ready to take paying customers.**
The code is close; the remaining blockers are mostly accounts, configuration,
branding and legal work that only you can do, plus one live test run.

## Acceptance criteria from the brief

| Criterion                           | Status                        | Evidence / what is missing                                                                                  |
| ----------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Critical functionality works        | Partly verified               | Unit tests (see `TEST_REPORT.md`); no end-to-end run against live Autumn/Stripe/DataForSEO                  |
| Production build succeeds           | Yes                           | `pnpm build` passed 27.11.2026                                                                              |
| Critical security issues resolved   | Yes for those found           | `SECURITY_AUDIT.md`; not a penetration test                                                                 |
| Multi-tenant isolation verified     | Code-level only               | Scoping by organization + existing isolation suite; the Playwright isolation suite was not run in this pass |
| Registration and onboarding work    | Inherited, not re-tested live | Upstream production code (openseo.so)                                                                       |
| One-month free trial works          | Code + unit tests             | Needs the Stripe test-mode run (`deploy/autumn/README.md` step 4)                                           |
| €15/user/month billing in test mode | Code + unit tests             | Same: needs your Stripe/Autumn test accounts                                                                |
| Automated SEO monitoring works      | Inherited                     | Crons + Workflows for rank tracking, check-up autopilot, audits; not run live here                          |
| Dashboards show real results        | Yes by design                 | Data comes from DataForSEO, GSC, GA4 and the own crawler; no mock data in production paths found            |
| Automated tests pass                | Mostly                        | 2,248 pass; 9 Windows-environment failures; Knip fails on earlier agency code (`TEST_REPORT.md`)            |
| Commercially sustainable            | Yes on paper                  | `COST_ANALYSIS.md`: ~82–87% gross margin typical, ~71% worst case                                           |
| Reproducible deployment             | Yes                           | `DEPLOYMENT_GUIDE.md`, CI, migrations                                                                       |
| Licensing verified                  | Yes                           | MIT; rebrand needed for name/logo                                                                           |
| Documentation complete              | Yes                           | the ten documents in the repo root                                                                          |

## Blockers, in order

1. **Your accounts**: Stripe, Autumn, Loops, DataForSEO ($50 deposit),
   Google Cloud OAuth, Cloudflare Workers Paid ($5/month).
2. **Stripe test-mode journey**: sign-up → trial → seat change → no second
   trial → invoice after trial → failed payment → cancel.
3. **Brand**: product name, logo, domain; replace "OpenSEO" and openseo.so
   links (about 20 places plus `web/`).
4. **Legal**: terms, privacy policy (mention the hashed trial records and
   each processor: Cloudflare, Stripe, Autumn, Loops, DataForSEO, Google,
   OpenRouter), DPA for business customers, imprint, VAT setup (EU OSS).
5. **Rotate** the Hugging Face token that was stored in
   `scripts/agency/upload_hf.py`.

## Positioning note

The product is strongest as "SEO check-ups, rankings and Search Console for
small businesses and agencies" at a flat per-seat price. Avoid promising
features that depend on paid data beyond the 4,000 monthly credits per seat
without top-ups. Do not claim GDPR, ISO 27001 or SOC 2 compliance in
marketing until you have the documentation and audits behind it.
