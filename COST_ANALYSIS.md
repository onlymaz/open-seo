# Cost analysis at €15 per user per month

Estimates, not quotes. Vendor prices change; check before relying on them.
All figures per month, excluding VAT (VAT is collected from customers and
paid to the tax office, it is not revenue).

## Assumptions per paying seat

| Item                                   | Basis                                                              | € / seat               |
| -------------------------------------- | ------------------------------------------------------------------ | ---------------------- |
| Stripe card fee                        | EU cards ~1.5% + €0.25                                             | 0.48                   |
| Stripe Billing                         | 0.7% of billed volume                                              | 0.11                   |
| SEO data + AI (DataForSEO, OpenRouter) | capped by 4,000 credits/seat = max ~$3.13 (€2.90); typical 40% use | 1.16 typical, 2.90 max |
| Cloudflare Workers/D1/KV usage         | after the $5 base fee                                              | ~0.10                  |

Fixed or stepped costs:

- Cloudflare Workers Paid: $5 (~€4.60) base.
- Loops email: free up to 4,000 sends / 30 days (~8 emails per user → ~500
  users); then paid from $49 (~€45), estimated €90 at 1,000 and €500 at
  10,000 users.
- Autumn: free up to ~$8K billing volume (~490 seats); then from $375
  (~€347). Pricing above $50K volume is not published: estimated €3,000 at
  10,000 seats, or self-host Autumn / bill Stripe directly.
- Not included: your time and support staff, marketing, accounting, legal,
  refunds, chargebacks, corporate tax.

## Results (typical usage)

| Paying users |  Revenue | Stripe | Data + AI | Cloudflare | Email |  Autumn | Total cost | Gross margin |
| -----------: | -------: | -----: | --------: | ---------: | ----: | ------: | ---------: | -----------: |
|           10 |     €150 |     €6 |       €12 |         €6 |    €0 |      €0 |        €24 |          84% |
|          100 |   €1,500 |    €59 |      €116 |        €15 |    €0 |      €0 |       €190 |          87% |
|          500 |   €7,500 |   €295 |      €580 |        €55 |   €45 |    €347 |     €1,322 |          82% |
|        1,000 |  €15,000 |   €590 |    €1,160 |       €105 |   €90 |    €347 |     €2,292 |          85% |
|       10,000 | €150,000 | €5,900 |   €11,600 |     €1,005 |  €500 | ~€3,000 |   ~€22,005 |         ~85% |

**Worst case** (every seat uses its full 4,000 credits): data cost rises to
€2.90/seat and gross margin falls to about 71–76% (lowest at 500 users,
where Autumn's paid tier starts). Usage beyond
the allowance is paid by the customer through top-ups, so a seat cannot
become loss-making from data costs.

## What keeps it profitable

- Paid data and AI calls are metered as credits and blocked when the
  allowance is used up (existing credit holds).
- Google Search Console, GA4, site audits (own crawler) and check-ups use no
  paid data.
- Trial users need a card, and trials are once per person, which limits
  free-data abuse. Trial usage still costs credits: budget ~€1.16 per trial.
- Audit crawls have page limits; rank tracking runs on schedules.

One-time: DataForSEO requires a $50 minimum deposit (prepaid credit, used up
by customers' data calls).
