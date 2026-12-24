# Takeover audit and execution plan

Written 2026-12-24 against `c4a3e5f`. The goal is an SEO platform with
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

Decision: the search data endpoints under `/v1` stay off. **Open question:** the
app's MCP tools also return this data to customers on the shared key. Before
launch, either get written permission or limit those tools to customers who
bring their own DataForSEO key.

## Compared with DataForSEO

| Their product          | Here                                                               |
| ---------------------- | ------------------------------------------------------------------ |
| OnPage                 | Site audit. First-party and working                                |
| SERP                   | Google results and rank tracking. Waiting for credit               |
| Keywords Data and Labs | Keyword research, domain overview, competitors. Waiting for credit |
| Backlinks              | Full profile waits for credit; imports and live checks are free    |
| AI Optimization        | Prompt tracking, brand lookup. Waiting for credit and OpenRouter   |
| Business Data          | Local SEO. Waiting for credit; no reviews from other sites         |
| Domain Analytics       | Not built (WHOIS, technologies)                                    |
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

Still open:

- A failed AI visibility setup still shows a general message.
- OpenRouter and Context.dev costs are not stored yet. Neither key is set.
- Terms, Privacy and Support show placeholders until the owner's details are set.

## Steps

1. **Honest numbers (done).** Record real provider cost per lookup, and remove the
   revenue and credit figures nothing feeds. Show "not measured" for backlinks
   when no source has data.
2. **Free path first (done).** Make each tool that lacks paid data say what it can do
   for free and link to it: connect Search Console, import links, run an audit.
3. **Free data, deeper.** Keyword ideas and opportunities from Search Console,
   Google Ads volume in the keyword tool for customers who connect it, and
   website technology detection from pages we already crawl.
4. **Paid data check.** Once there is credit, test each search tool against real
   answers with a small fixed set of lookups and record the cost.
5. **Launch.** Legal details, support address, MCP data decision, billing test
   setup, deployment, then a check on a real phone.
