# Test report

Run 27.11.2026 on Windows 11 (Node 22, pnpm 10), branch
`feat/saas-production` at the last commit of this pass.

## Summary

| Check                                                                       | Result                                                                     |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Production build (`pnpm build`: report widgets, Vite build, `tsc --noEmit`) | **Pass**                                                                   |
| Typecheck (`tsc --noEmit`)                                                  | **Pass**                                                                   |
| Formatting (`prettier --check .`)                                           | **Pass**                                                                   |
| Lint on all files changed in this pass (`oxlint --type-aware`)              | **Pass**                                                                   |
| Unit tests (`vitest run`, 2,286 tests)                                      | **2,248 pass, 9 fail, 29 skipped**; every failure is environmental (below) |
| Knip (unused code)                                                          | **Fail**: earlier agency code (3 unused WordPress files, ~40 exports)      |
| Playwright end-to-end, tenant-isolation suite                               | Not run (needs a running app with provider keys)                           |
| Live Stripe/Autumn/DataForSEO calls                                         | Not run (no keys on this machine)                                          |

Before this pass the suite had **89 failing tests** (earlier-session changes
had never been run against it).

## Remaining failures: all environmental

| Kind                                            | Tests                                                                                                                                                                    | Evidence                                        |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| Timeouts under full-suite load                  | workspace-merge, stripe-projects handler, Google connector/OAuth hooks, schema-parity `db.batch` scan, openrouter (2, one leaks a fetch into the next), get-serp-results | Pass when run alone or with longer timeouts     |
| Windows `EPERM` deleting a temp database folder | GoogleAccountService, googleOAuthMigration                                                                                                                               | Assertions pass; cleanup fails on a locked file |
| Child `node` process spawn on Windows           | string-retention (2), site-audit crawl memory                                                                                                                            | Spawned process times out here                  |
| serp poll abort                                 | `fetchSerpTaskResult … signal fires`                                                                                                                                     | Also fails with upstream's unchanged code       |

CI runs on Linux (`.github/workflows/ci.yml`), where these are expected to
pass; confirm on the first CI run.

## New tests in this pass

| File                                              | Covers                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/server/billing/team-plan.test.ts` (8)        | Seats = member count; card-required one-month trial; no second trial for the same Gmail inbox (dots/+tag) or workspace; role check; already-paying refusal; seat sync on member change; other plans untouched; daily reconciliation continues past a failure. Real SQL over all migrations. |
| `src/server/portal/workspaceVault.test.ts` (+2)   | First hosted account is not admin; vault refuses the built-in key on hosted                                                                                                                                                                                                                 |
| `src/server/account-deletion/vendors.test.ts` (2) | Erasure works without PostHog; fails if analytics is on but the deletion key is missing                                                                                                                                                                                                     |
| Python check of `ssh_runner.py`                   | Pinned fingerprint accepted, unknown host key rejected                                                                                                                                                                                                                                      |

## Customer journey

Not executed end to end: it needs Stripe and Autumn test accounts. Step-by-step
test script with Stripe test cards and test clocks: `deploy/autumn/README.md`,
section 4.
