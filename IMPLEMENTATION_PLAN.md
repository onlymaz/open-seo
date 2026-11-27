# Implementation plan

Priority order. Status as of 27.11.2026; details in `PROGRESS.md`.

## P0: needed before the first paying customer

| #   | Task                                                                 | Status                                                          |
| --- | -------------------------------------------------------------------- | --------------------------------------------------------------- |
| 1   | Team plan €15/user/month in code (checkout, seats, trial)            | Done, unit-tested                                               |
| 2   | One trial per workspace and per person, card required                | Done, unit-tested                                               |
| 3   | Super-admin only via `PLATFORM_ADMIN_EMAILS` on hosted               | Done, unit-tested                                               |
| 4   | Vault refuses the built-in key on hosted                             | Done, unit-tested                                               |
| 5   | SSH host-key verification                                            | Done, tested with Python                                        |
| 6   | Subscribe page shows the Team plan                                   | Done, typechecked/linted; not rendered live (needs Autumn keys) |
| 7   | Configurable support email                                           | Done                                                            |
| 8   | Stripe + Autumn test-mode setup                                      | **You**: follow `deploy/autumn/README.md`                       |
| 9   | Run the full customer journey in Stripe test mode                    | **You**, after 8 (steps in the same guide)                      |
| 10  | Rotate the Hugging Face token found in `scripts/agency/upload_hf.py` | **You**                                                         |
| 11  | Rebrand: name, logo, domain, docs links                              | Needs your brand decision                                       |
| 12  | Legal texts (terms, privacy, DPA, imprint)                           | **You** / lawyer                                                |

## P1: first weeks

| #   | Task                                                                                             | Status                                                                                                                                                                                          |
| --- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 13  | Portal plans/quotas out of hosted mode (Autumn is the single source of truth)                    | Done: enforcement off in hosted; `/plans` and Data & Keys redirect away; sidebar opens Billing. The admin dashboard's plan editor is still visible to platform admins (harmless, but confusing) |
| 14  | Fix the 12 pre-existing lint errors in `workspaceVault.ts`                                       | Done                                                                                                                                                                                            |
| 14b | GDPR erasure without PostHog; Docker sign-up closed by default; DataForSEO retry bug             | Done, tested                                                                                                                                                                                    |
| 15  | Daily job that re-syncs Team seat counts (safety net for a missed sync)                          | Done, unit-tested                                                                                                                                                                               |
| 15b | Knip: 3 unused WordPress files and ~40 unused exports in the earlier agency code fail `ci:check` | Open (agency cleanup)                                                                                                                                                                           |
| 16  | Landing page `web/` pricing section: €15/user, free month                                        | Open (web/ still shows upstream copy)                                                                                                                                                           |
| 17  | Enable Stripe trial-ending and failed-payment emails                                             | **You** (Stripe settings)                                                                                                                                                                       |

## P2: later

- Move `scripts/agency` to a private repository.
- Decide whether to keep the agency/SSH remediation feature for customers
  (it writes to live sites; it has approval, backup and verification steps,
  but needs a security review before being sold).
- Above ~500 seats: compare Autumn's paid tier with self-hosting Autumn or
  calling Stripe directly (`COST_ANALYSIS.md`).
