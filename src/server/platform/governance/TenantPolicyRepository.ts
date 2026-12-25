import { and, eq, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { tenantMonthlyUsage, tenantPolicies } from "@/db/schema";

export type TenantPolicyRow = typeof tenantPolicies.$inferSelect;
export type TenantPolicyInsert = typeof tenantPolicies.$inferInsert;

export function billingMonthKey(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

export const TenantPolicyRepository = {
  async getPolicy(organizationId: string): Promise<TenantPolicyRow | null> {
    const [row] = await db
      .select()
      .from(tenantPolicies)
      .where(eq(tenantPolicies.organizationId, organizationId))
      .limit(1);
    return row ?? null;
  },

  async upsertPolicy(input: TenantPolicyInsert): Promise<TenantPolicyRow> {
    const updatedAt = new Date().toISOString();
    const values = { ...input, updatedAt };
    const [row] = await db
      .insert(tenantPolicies)
      .values(values)
      .onConflictDoUpdate({
        target: tenantPolicies.organizationId,
        set: {
          clientName: values.clientName,
          clientEmail: values.clientEmail,
          planId: values.planId,
          planName: values.planName,
          pricePerUserEur: values.pricePerUserEur,
          status: values.status,
          monthlyQuota: values.monthlyQuota,
          allowSharedAgencyKey: values.allowSharedAgencyKey,
          paymentLinkUrl: values.paymentLinkUrl,
          notes: values.notes,
          pendingUpgradePlanId: values.pendingUpgradePlanId,
          pendingUpgradePlanName: values.pendingUpgradePlanName,
          pendingUpgradeRequestedAt: values.pendingUpgradeRequestedAt,
          encryptedDataforseoKey: values.encryptedDataforseoKey,
          dataforseoKeyId: values.dataforseoKeyId,
          dataforseoKeyHint: values.dataforseoKeyHint,
          updatedAt,
        },
      })
      .returning();
    return row;
  },

  async getMonthlyUsage(
    organizationId: string,
    month = billingMonthKey(),
  ): Promise<{ usedCalls: number; lastCallAt: string | null }> {
    const [row] = await db
      .select({
        usedCalls: tenantMonthlyUsage.usedCalls,
        lastCallAt: tenantMonthlyUsage.lastCallAt,
      })
      .from(tenantMonthlyUsage)
      .where(
        and(
          eq(tenantMonthlyUsage.organizationId, organizationId),
          eq(tenantMonthlyUsage.month, month),
        ),
      )
      .limit(1);
    return row ?? { usedCalls: 0, lastCallAt: null };
  },

  /**
   * Race-free conditional quota increment. Uses a single atomic SQL UPDATE
   * with `used_calls < limit` so concurrent callers cannot overshoot the cap.
   */
  async consumeMonthlyQuotaAtomically(args: {
    organizationId: string;
    limit: number | null;
    /** How many lookups the call makes; all of them fit or none run. */
    units?: number;
    month?: string;
    now?: Date;
  }): Promise<{ allowed: boolean; usedCalls: number }> {
    const now = args.now ?? new Date();
    const month = args.month ?? billingMonthKey(now);
    const nowIso = now.toISOString();
    const units = args.units ?? 1;

    if (args.limit !== null && args.limit < units) {
      const current = await this.getMonthlyUsage(args.organizationId, month);
      return { allowed: false, usedCalls: current.usedCalls };
    }

    await db
      .insert(tenantMonthlyUsage)
      .values({
        organizationId: args.organizationId,
        month,
        usedCalls: 0,
        lastCallAt: null,
        updatedAt: nowIso,
      })
      .onConflictDoNothing();

    const condition =
      args.limit === null
        ? and(
            eq(tenantMonthlyUsage.organizationId, args.organizationId),
            eq(tenantMonthlyUsage.month, month),
          )
        : and(
            eq(tenantMonthlyUsage.organizationId, args.organizationId),
            eq(tenantMonthlyUsage.month, month),
            lte(tenantMonthlyUsage.usedCalls, args.limit - units),
          );

    const [updated] = await db
      .update(tenantMonthlyUsage)
      .set({
        usedCalls: sql`${tenantMonthlyUsage.usedCalls} + ${units}`,
        lastCallAt: nowIso,
        updatedAt: nowIso,
      })
      .where(condition)
      .returning({ usedCalls: tenantMonthlyUsage.usedCalls });

    if (updated) {
      return { allowed: true, usedCalls: updated.usedCalls };
    }
    const current = await this.getMonthlyUsage(args.organizationId, month);
    return { allowed: false, usedCalls: current.usedCalls };
  },

  async releaseMonthlyQuotaAtomically(args: {
    organizationId: string;
    units?: number;
    month?: string;
    now?: Date;
  }): Promise<number> {
    const now = args.now ?? new Date();
    const month = args.month ?? billingMonthKey(now);
    const units = args.units ?? 1;
    const [updated] = await db
      .update(tenantMonthlyUsage)
      .set({
        usedCalls: sql`CASE WHEN ${tenantMonthlyUsage.usedCalls} > ${units} THEN ${tenantMonthlyUsage.usedCalls} - ${units} ELSE 0 END`,
        updatedAt: now.toISOString(),
      })
      .where(
        and(
          eq(tenantMonthlyUsage.organizationId, args.organizationId),
          eq(tenantMonthlyUsage.month, month),
        ),
      )
      .returning({ usedCalls: tenantMonthlyUsage.usedCalls });
    return updated?.usedCalls ?? 0;
  },
};
