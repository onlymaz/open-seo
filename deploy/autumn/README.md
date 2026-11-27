# Team plan setup: Stripe + Autumn (test mode first)

The app sells one plan: **Team, €15 per user per month, first month free (card
required)**. Payments run on your own Stripe account; Autumn sits on top of
Stripe and tells the app what each workspace is entitled to. The code is in
`src/server/billing/team-plan.ts`; the IDs below must match
`src/shared/billing.ts` exactly.

Do everything in **test mode** first. Nothing here charges real money until you
switch both Stripe and Autumn to live keys.

## Costs (check the vendors' pages; they change)

- Stripe: no monthly fee. Per-payment fee (EU cards roughly 1.5% + €0.25).
  Stripe Tax (automatic VAT calculation) costs extra per transaction; without
  it you configure tax rates yourself.
- Autumn: free up to about $8K monthly billing volume (about 530 seats at
  €15). Above that their paid tier starts around $375/month. Autumn is open
  source (Apache-2.0) and can be self-hosted.

## 1. Stripe (test mode)

1. Create a Stripe account and set the account country and **EUR** as the
   default currency.
2. Settings → Billing → Subscriptions and emails:
   - Turn on **Smart Retries** for failed payments.
   - Turn on emails for **failed payments**, **expiring cards** and
     **trial ending reminders** (Stripe sends the reminder 7 days before the
     trial ends).
   - Turn on **Customer portal** with: update payment method, view invoices,
     cancel subscription.
3. Settings → Tax: either activate Stripe Tax (paid) or add your VAT rates
   manually. The checkout already collects the billing address and VAT ID.
4. Settings → Invoices: add your legal company name, address and VAT number,
   so every invoice is a valid tax invoice.

## 2. Autumn

1. Create an Autumn account and connect the Stripe account (test mode).
2. Create these **features**:

   | Feature ID               | Type                       | Purpose                          |
   | ------------------------ | -------------------------- | -------------------------------- |
   | `seats`                  | metered, non-consumable    | one unit per workspace member    |
   | `paid_plan`              | boolean                    | already used by the app          |
   | `managed_service_access` | boolean                    | already used by the app          |
   | `usage_credits`          | metered, consumable        | already used by the app          |

3. Create the **plan** `team-plan`:
   - `seats`: **prepaid**, **€15 per unit per month**, **0 included**. The app
     sends the member count as the quantity at checkout and updates it when
     members join or leave.
   - `paid_plan` and `managed_service_access`: granted.
   - `usage_credits`: **4,000 per seat per month**, resetting monthly
     (`TEAM_PLAN_CREDITS_PER_SEAT`). If your Autumn version cannot scale a
     balance by seat count, grant a fixed monthly amount instead and adjust
     the card copy in `src/client/features/billing/TeamPlanCard.tsx`.
   - Free trial: leave it **off on the plan**. The app adds a one-month,
     card-required trial at checkout only when the workspace and the
     person's email have never had one.
4. Webhooks: add an endpoint `https://YOUR-DOMAIN/api/autumn/webhook` for the
   `billing.updated` event. Copy its signing secret.

## 3. Environment variables (Cloudflare secrets)

Set these as secrets, never in Git:

```
AUTH_MODE=hosted
AUTUMN_SECRET_KEY=...          # Autumn test secret key
AUTUMN_WEBHOOK_SECRET=...      # from the Autumn webhook endpoint
PLATFORM_ADMIN_EMAILS=you@yourcompany.com
STORAGE_SECRET_KEY=...         # 32+ random characters
VITE_SUPPORT_EMAIL=support@yourcompany.com   # build-time
```

## 4. Test the whole journey (Stripe test cards)

1. Sign up with a new email, verify it, open **Choose a plan**.
2. Click **Start free month**, pay with `4242 4242 4242 4242`, any future
   date, any CVC. You should land back in the app with full access.
3. Invite a second member and accept the invite: in Autumn the `seats`
   quantity for that customer should become 2.
4. Sign up again with the same Gmail address written with a dot or a
   `+tag`, create a workspace, click Start: the Stripe checkout must show
   **no trial** (charge today).
5. In Stripe test mode, use a **test clock** to move past the trial end and
   confirm the €30 invoice (2 seats) is created.
6. Failed payment: update the card to `4000 0000 0000 0341` (attaches but
   fails to charge) and advance the clock; the app's Billing page should
   show the payment problem and the Fix payment page.
7. Cancel from Billing → Manage subscription; access should end at the
   period end.
