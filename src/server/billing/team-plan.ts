import { count, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  billingCustomerStatus,
  billingTrialRedemptions,
  member,
} from "@/db/schema";
import { normalizeAuthRedirect } from "@/lib/auth-redirect";
import type { EnsuredUserContext } from "@/middleware/ensure-user/types";
import { requireOrgPermission } from "@/server/auth/org-gate";
import { autumn } from "@/server/billing/autumn";
import {
  customerHasPaidPlan,
  getPaidPlanId,
} from "@/server/billing/subscription";
import { runAfterResponse } from "@/server/lib/background";
import { AppError } from "@/server/lib/errors";
import {
  AUTUMN_CHECKOUT_SESSION_PARAMS,
  AUTUMN_SEATS_FEATURE_ID,
  AUTUMN_TEAM_PLAN_ID,
  SUBSCRIBE_ROUTE,
  TEAM_PLAN_TRIAL_MONTHS,
  teamPlanSeatCount,
} from "@/shared/billing";

type TeamPlanCaller = Pick<
  EnsuredUserContext,
  "organizationId" | "role" | "userEmail"
>;

// Gmail ignores dots and both Gmail and most providers ignore "+tag", so
// "a.b+1@gmail.com" and "ab@gmail.com" reach the same inbox and must count as
// one person for the one-trial rule.
function canonicalTrialEmail(email: string) {
  const [rawLocal = "", rawDomain = ""] = email.trim().toLowerCase().split("@");
  const domain = rawDomain === "googlemail.com" ? "gmail.com" : rawDomain;
  let local = rawLocal.split("+")[0] ?? "";
  if (domain === "gmail.com") local = local.replaceAll(".", "");
  return `${local}@${domain}`;
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function trialKeys(organizationId: string, email: string | null) {
  const keys = [`org:${organizationId}`];
  if (email) keys.push(`email:${await sha256Hex(canonicalTrialEmail(email))}`);
  return keys;
}

/** False once this organization, or anyone with the same canonical email,
 *  has started a trial. */
async function isTeamTrialAvailable(organizationId: string, email: string) {
  const rows = await db
    .select({ key: billingTrialRedemptions.key })
    .from(billingTrialRedemptions)
    .where(
      inArray(
        billingTrialRedemptions.key,
        await trialKeys(organizationId, email),
      ),
    )
    .limit(1);
  return rows.length === 0;
}

/** Idempotent: a replayed billing webhook records nothing new. */
export async function recordTeamTrialRedemption(
  organizationId: string,
  email: string | null,
) {
  const keys = await trialKeys(organizationId, email);
  await db
    .insert(billingTrialRedemptions)
    .values(keys.map((key) => ({ key, planId: AUTUMN_TEAM_PLAN_ID })))
    .onConflictDoNothing();
}

async function countOrganizationMembers(organizationId: string) {
  const [row] = await db
    .select({ value: count() })
    .from(member)
    .where(eq(member.organizationId, organizationId));
  return row?.value ?? 0;
}

/**
 * Stripe Checkout (through Autumn) for the Team plan, one seat per member.
 * The trial needs a card, so it charges automatically when it ends unless
 * the customer cancels, and it is offered once per organization and person.
 */
export async function createTeamPlanCheckoutUrl(
  caller: TeamPlanCaller,
  args: { redirectTo: string; origin: string },
) {
  requireOrgPermission(caller, { billing: ["manage"] });
  if (await customerHasPaidPlan(caller.organizationId)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "This workspace already has a subscription. Manage it from Billing.",
    );
  }

  const [members, trialAvailable] = await Promise.all([
    countOrganizationMembers(caller.organizationId),
    isTeamTrialAvailable(caller.organizationId, caller.userEmail),
  ]);

  const successUrl = new URL(SUBSCRIBE_ROUTE, args.origin);
  successUrl.searchParams.set("checkout", "success");
  successUrl.searchParams.set(
    "redirect",
    normalizeAuthRedirect(args.redirectTo),
  );

  const { paymentUrl } = await autumn.billing.attach({
    customerId: caller.organizationId,
    planId: AUTUMN_TEAM_PLAN_ID,
    redirectMode: "always",
    successUrl: successUrl.href,
    checkoutSessionParams: AUTUMN_CHECKOUT_SESSION_PARAMS,
    featureQuantities: [
      {
        featureId: AUTUMN_SEATS_FEATURE_ID,
        quantity: teamPlanSeatCount(members),
        adjustable: false,
      },
    ],
    // null removes a trial configured on the plan itself, so a repeat
    // customer pays from day one.
    freeTrial: trialAvailable
      ? {
          durationLength: TEAM_PLAN_TRIAL_MONTHS,
          durationType: "month",
          cardRequired: true,
          onEnd: "bill",
        }
      : null,
  });
  if (!paymentUrl) {
    throw new AppError("INTERNAL_ERROR", "Autumn returned no checkout link");
  }
  return { url: paymentUrl, trialOffered: trialAvailable };
}

/** Hosted mode only: runs the seat sync after the response, logging a
 *  failure instead of failing the membership change. Every sync sets the
 *  absolute member count, so the next membership change corrects a missed
 *  update. */
export function scheduleTeamPlanSeatSync(organizationId: string) {
  return runAfterResponse(
    syncTeamPlanSeats(organizationId).catch((error: unknown) => {
      console.error("billing.team-seat-sync failed", organizationId, error);
    }),
  );
}

/**
 * Brings the Team plan's seat quantity in line with the member count after
 * someone joins or leaves. A no-op for organizations on any other plan.
 * Prorated by Stripe: an added seat is charged for the rest of the period.
 */
async function syncTeamPlanSeats(organizationId: string) {
  const planId = await getPaidPlanId(organizationId);
  if (planId !== AUTUMN_TEAM_PLAN_ID) return { updated: false as const };
  const seats = teamPlanSeatCount(
    await countOrganizationMembers(organizationId),
  );
  await autumn.billing.update({
    customerId: organizationId,
    planId: AUTUMN_TEAM_PLAN_ID,
    featureQuantities: [
      { featureId: AUTUMN_SEATS_FEATURE_ID, quantity: seats },
    ],
  });
  return { updated: true as const, seats };
}

/** Daily safety net (hosted cron): re-sends the member count of every Team
 *  workspace, so a seat sync lost to an Autumn outage is billed correctly by
 *  the next day. One workspace's failure doesn't stop the others. */
export async function reconcileTeamPlanSeats() {
  const rows = await db
    .select({ organizationId: billingCustomerStatus.organizationId })
    .from(billingCustomerStatus)
    .where(eq(billingCustomerStatus.paidPlanId, AUTUMN_TEAM_PLAN_ID));
  let updated = 0;
  let failed = 0;
  for (const { organizationId } of rows) {
    try {
      if ((await syncTeamPlanSeats(organizationId)).updated) updated += 1;
    } catch (error) {
      failed += 1;
      console.error(
        "billing.team-seat-reconcile failed",
        organizationId,
        error,
      );
    }
  }
  return { checked: rows.length, updated, failed };
}
