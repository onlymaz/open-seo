# Takeover audit and execution plan

Written 2026-12-24 against `c4a3e5f`, updated 2026-12-25. The goal is an SEO platform with
DataForSEO-like tools, real data and no invented numbers, on a service budget
of $0.

## What $0 can and cannot deliver

| Tool                                       | At $0                                                                                          | Needs paid data                                         |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Site audit, page checks, robots, sitemaps  | Complete, from our own crawler                                                                 | JavaScript rendering, unless the host provides browsers |
| Own-site rankings, clicks, queries         | Complete, from the customer's Search Console                                                   |                                                         |
| Own-site backlinks                         | Links the customer imports (Ahrefs Webmaster Tools, Search Console, Bing) and live-link checks | Link discovery across the whole web                     |
| Keyword volume, CPC, competition           | Only with the customer's Google Ads account and a developer token                              | Everyone else                                           |
| Live Google results, rank tracking         | Not available                                                                                  | DataForSEO credit or similar                            |
| Competitor traffic and keywords, local, AI | Not available                                                                                  | DataForSEO credit or similar                            |

DataForSEO sells prepaid credit with no subscription. Its pricing page lists a
$50 minimum top-up and a $1 trial credit for new accounts.

## DataForSEO terms

Read on 2026-12-24:
[terms](https://dataforseo.com/terms-of-service) (updated 12 June 2026) and
[legal FAQ](https://dataforseo.com/help-center/quick-answers-to-frequently-asked-legal-questions)
(updated 5 November 2026). The FAQ is DataForSEO's own reading, not the contract.

- Allowed: turning API output into reports, dashboards and scores for our own
  paying users.
- Needs a separate written agreement: passing raw or near-raw data on, including
  a public API, white-label API access and MCP endpoints.
- Not allowed: using search results to compete with the search engines.

Decision: the search data endpoints under `/v1` and the MCP tools that return
search data stay off for customers on the shared key (`search-data-license.ts`).
Customers with their own DataForSEO key can use the MCP tools. With written
permission, `ENABLE_VENDOR_V1_API=true` turns both on.

## Compared with DataForSEO

| Their product          | Here                                                               |
| ---------------------- | ------------------------------------------------------------------ |
| OnPage                 | Site audit. First-party and working                                |
| SERP                   | Google results and rank tracking. Waiting for credit               |
| Keywords Data and Labs | Keyword research, domain overview, competitors. Waiting for credit |
| Backlinks              | Full profile waits for credit; imports and live checks are free    |
| AI Optimization        | Prompt tracking, brand lookup. Waiting for credit and OpenRouter   |
| Business Data          | Local SEO. Waiting for credit; no reviews from other sites         |
| Domain Analytics       | Registration and technologies, free, one website at a time         |
| Content Analysis       | Not built                                                          |
| Merchant, App Data     | Not built, and not planned: they are not website SEO               |

## Audit result

Kept: the platform code is sound enough to build on. Ledger writes are atomic
and safe to repeat, webhooks are signed and retried, outbound URLs are screened,
stored keys are encrypted with rotation, and `/v1` checks organization access.

Tested in the app: a 10-page audit of a live website finished in 15 seconds with
real findings. Keyword and domain searches failed because the DataForSEO account
has no credit.

Fixed in this pass:

- The free domain report never appeared, because the fallback did not recognise
  the error for an empty DataForSEO balance.
- A lookup refused for our own empty balance used up the customer's quota.
- A customer calling `/v1` from one server was stopped at 120 requests a minute
  instead of the 600 allowed. Only refused requests now count against the
  address.
- Google Ads calls used `v19`, which is no longer among Google's supported
  versions. Bids were labelled as US dollars, but Google returns them in the
  account's own currency.
- Developer settings were shown to customers on Developers and Site Audit.

Also fixed, as step 1:

- Each paid lookup now stores what it cost us, except when the customer uses
  their own provider key. The admin page shows that total. The revenue, margin
  and liability cards and `/v1/account/credits` are gone, because nothing
  feeds the credit ledger.
- Backlinks says "Not measured" when no source has data, instead of `0`.

Also fixed, as step 2:

- When the search data account has no credit or no working key, a tool shows a
  card with the reason and links to the free tools, instead of a red error.
- A rank or map check refused for that reason says so. Rank checks used to
  blame Google.
- The free domain report says which figures need paid data, and links to Google
  keywords for the customer's own site.

Also fixed, in the full audit of 2026-12-25:

- Every paid lookup now goes through the customer's plan, monthly limit and own
  key. Some background jobs used the shared key without a check.
- Usage reports went to the upstream project by default. They are off unless
  `OPENSEO_TELEMETRY_DISABLED=0`.
- AI setup, assistant and email texts sent customers to the upstream product.
- An API audit task whose audit was deleted stayed "running" forever.
- A one-page website was told that bot protection blocked the audit.
- Customers saw server set-up steps for AI features that are off, and only
  after entering a website or accepting a beta.
- `pnpm.overrides` in `package.json` switched off every security minimum in
  `pnpm-workspace.yaml`. Keep overrides in the workspace file only.

Domain registration has no `/v1` endpoint on purpose: registries restrict bulk
reuse of their data.

Still open:

- Nothing creates credit reservations, so the ledger services and their settlement
  cron have no work. Remove them, or connect them when API billing starts.
- OpenRouter and Context.dev costs are not stored yet. Neither key is set.
- Terms, Privacy and Support show placeholders until the owner's details are set.
- Each search in a batch counts as one lookup, so scheduled rank and AI checks
  use the customer's monthly limit. Review the limit of 300 before launch.

## Steps

1. **Honest numbers (done).** Record real provider cost per lookup, and remove the
   revenue and credit figures nothing feeds. Show "not measured" for backlinks
   when no source has data.
2. **Free path first (done).** Make each tool that lacks paid data say what it can do
   for free and link to it: connect Search Console, import links, run an audit.
3. **Free data, deeper (done).** The keyword tool shows the customer's matching
   Search Console queries when paid data can't load, and Domain Overview shows
   registration and technologies. Google Ads volume in the keyword tool is not
   built: it needs a developer token that Google has to approve.
4. **Paid data check.** Once there is credit, test each search tool against real
   answers with a small fixed set of lookups and record the cost.
5. **Launch.** Legal details, support address, billing test setup, deployment, then a check on a real phone.
