import { lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { rateLimitBuckets } from "@/db/schema";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSeconds: number;
}

export const RateLimitService = {
  /**
   * Persistent fixed-window limiter backed by SQLite/D1 or Postgres. Safe
   * across concurrent isolates and available in every AUTH_MODE.
   */
  async check(args: {
    bucketKey: string;
    limit: number;
    windowMs: number;
    nowMs?: number;
  }): Promise<RateLimitResult> {
    if (!Number.isFinite(args.windowMs) || args.windowMs <= 0) {
      throw new Error(
        "RateLimitService windowMs must be a positive finite number",
      );
    }
    if (!Number.isInteger(args.limit) || args.limit < 0) {
      throw new Error("RateLimitService limit must be a non-negative integer");
    }
    const nowMs = args.nowMs ?? Date.now();
    const windowStartMs = Math.floor(nowMs / args.windowMs) * args.windowMs;
    const resetAtMs = windowStartMs + args.windowMs;
    const expiresAtMs = resetAtMs + args.windowMs;

    const [row] = await db
      .insert(rateLimitBuckets)
      .values({
        bucketKey: args.bucketKey,
        windowStartMs,
        count: 1,
        expiresAtMs,
      })
      .onConflictDoUpdate({
        target: [rateLimitBuckets.bucketKey, rateLimitBuckets.windowStartMs],
        set: {
          count: sql`CASE WHEN ${rateLimitBuckets.count} <= ${args.limit} THEN ${rateLimitBuckets.count} + 1 ELSE ${rateLimitBuckets.count} END`,
        },
      })
      .returning({ count: rateLimitBuckets.count });

    const count = row?.count ?? 1;
    const allowed = count <= args.limit;
    return {
      allowed,
      limit: args.limit,
      remaining: Math.max(0, args.limit - count),
      resetAtMs,
      retryAfterSeconds: Math.max(1, Math.ceil((resetAtMs - nowMs) / 1000)),
    };
  },

  async purgeExpiredBuckets(nowMs = Date.now()): Promise<void> {
    await db
      .delete(rateLimitBuckets)
      .where(lt(rateLimitBuckets.expiresAtMs, nowMs));
  },
};
