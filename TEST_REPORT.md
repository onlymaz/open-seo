# Test report

Run 28.11.2026 on Windows 11 (Node 22, pnpm 10), branch
`feat/saas-production`.

## Summary

| Check                                                   | Result                                                                                                            |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Typecheck (`tsc --noEmit`)                              | **Pass**                                                                                                          |
| Formatting (`prettier --check`, all tracked files)      | **Pass**                                                                                                          |
| Lint, whole repo (`oxlint . --type-aware`, 1,573 files) | **Pass**: 0 errors, 0 warnings                                                                                    |
| Knip (unused code)                                      | **Pass**                                                                                                          |
| Unit tests (`vitest run`, 2,289 tests)                  | **2,272 pass, 5 fail, 12 skipped**; the 8 failing files fail the same way on an unchanged `main` checkout (below) |
| Playwright end-to-end, main suite (11 tests)            | **Pass** (local Windows config with longer timeouts)                                                              |
| Playwright tenant-isolation suite                       | Not run: needs hosted mode with Autumn sandbox keys, which this machine does not have                             |
| Live Stripe/Autumn/DataForSEO calls                     | Not run (no keys on this machine)                                                                                 |

Before the first pass the suite had **89 failing tests** (earlier-session
changes had never been run against it).

## Remaining unit-test failures: all environmental

Each of these was run on a clean `main` checkout on the same machine and
fails there too.

| Kind                                            | Tests                                                                      | Evidence                                        |
| ----------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------- |
| Hook timeouts                                   | stripe-projects handler, Google connector/OAuth suites                     | Same on `main`                                  |
| Windows `EPERM` deleting a temp database folder | GoogleAccountService, googleOAuthMigration, connectorIsMember, googleOAuth | Assertions pass; cleanup fails on a locked file |
| Child `node` process spawn on Windows           | string-retention (2), site-audit crawl memory                              | Spawned process fails here                      |

Fixed in this pass: `fetchSerpTaskResult … signal fires` failed only on this
branch. The workspace key lookup let a request start after its deadline; the
DataForSEO client now checks the deadline before each request.

## Browser tests: what changed

- The app now lands on the Website check-up, so the tests wait for
  `/p/<id>/checkup` instead of the project dashboard.
- The domain filter tests looked for the heading "Refine table results"; the
  panel says "Refine results", on `main` too (CI does not run these tests).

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
