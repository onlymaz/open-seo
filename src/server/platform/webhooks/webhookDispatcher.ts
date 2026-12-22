import { and, asc, eq, inArray, lte } from "drizzle-orm";
import { db } from "@/db";
import { webhookDeliveries, webhookEndpoints } from "@/db/schema";
import { publicFetch } from "@/server/lib/public-fetch";
import { decryptPortalSecret } from "@/server/portal/workspaceVault";
import { assertAllowedWebhookUrl, signWebhookPayload } from "./webhookCrypto";

const RETRY_DELAYS_MS = [30_000, 120_000, 600_000, 3_600_000, 21_600_000];
const CLAIM_LEASE_MS = 60_000;

export async function dispatchDueDeliveries(options: {
  limit?: number;
  now?: Date;
  fetchImpl?: typeof publicFetch;
}): Promise<{ delivered: number; retried: number; dlq: number }> {
  const now = options.now ?? new Date();
  const nowIso = now.toISOString();
  const due = await db
    .select()
    .from(webhookDeliveries)
    .where(
      and(
        inArray(webhookDeliveries.status, ["pending", "failed"]),
        lte(webhookDeliveries.nextAttemptAt, nowIso),
      ),
    )
    .orderBy(asc(webhookDeliveries.nextAttemptAt))
    .limit(Math.min(Math.max(options.limit ?? 20, 1), 100));

  let delivered = 0;
  let retried = 0;
  let dlq = 0;
  const doFetch = options.fetchImpl ?? publicFetch;

  for (const candidate of due) {
    const attemptNow = new Date();
    const attemptIso = attemptNow.toISOString();
    const leaseUntil = new Date(
      attemptNow.getTime() + CLAIM_LEASE_MS,
    ).toISOString();
    const nextAttemptCount = candidate.attemptCount + 1;
    // Atomic claim lease prevents overlapping workers from double-delivering
    // or clobbering attempt_count past maxAttempts.
    const [delivery] = await db
      .update(webhookDeliveries)
      .set({
        attemptCount: nextAttemptCount,
        nextAttemptAt: leaseUntil,
        updatedAt: attemptIso,
      })
      .where(
        and(
          eq(webhookDeliveries.id, candidate.id),
          inArray(webhookDeliveries.status, ["pending", "failed"]),
          eq(webhookDeliveries.attemptCount, candidate.attemptCount),
          lte(webhookDeliveries.nextAttemptAt, nowIso),
        ),
      )
      .returning();
    if (!delivery) continue;

    const [endpoint] = await db
      .select()
      .from(webhookEndpoints)
      .where(eq(webhookEndpoints.id, delivery.endpointId))
      .limit(1);
    if (!endpoint || !endpoint.enabled) {
      await db
        .update(webhookDeliveries)
        .set({
          status: "dlq",
          lastError: "Endpoint missing or disabled",
          updatedAt: attemptIso,
        })
        .where(
          and(
            eq(webhookDeliveries.id, delivery.id),
            eq(webhookDeliveries.attemptCount, delivery.attemptCount),
          ),
        );
      dlq += 1;
      continue;
    }

    let lastHttpStatus: number | null = null;
    try {
      const safeUrl = await assertAllowedWebhookUrl(endpoint.url);
      const secret = await decryptPortalSecret(endpoint.secretCiphertext);
      if (!secret) throw new Error("Webhook signing secret unavailable");

      const ts = Math.floor(Date.now() / 1000);
      const sigs = [
        `v1=${await signWebhookPayload({ secret, timestampSeconds: ts, payload: delivery.payloadJson })}`,
      ];
      if (
        endpoint.previousSecretCiphertext &&
        endpoint.previousSecretExpiresAt &&
        Date.parse(endpoint.previousSecretExpiresAt) > Date.now()
      ) {
        const prevSecret = await decryptPortalSecret(
          endpoint.previousSecretCiphertext,
        );
        if (prevSecret) {
          sigs.push(
            `v1=${await signWebhookPayload({ secret: prevSecret, timestampSeconds: ts, payload: delivery.payloadJson })}`,
          );
        }
      }

      const response = await doFetch(safeUrl, {
        method: "POST",
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
        headers: {
          "content-type": "application/json",
          "x-webhook-id": delivery.id,
          "x-timestamp": String(ts),
          "x-signature": `t=${ts},${sigs.join(",")}`,
        },
        body: delivery.payloadJson,
      });
      lastHttpStatus = response.status;
      await response.body?.cancel().catch(() => undefined);

      if (response.status >= 200 && response.status < 300) {
        await db
          .update(webhookDeliveries)
          .set({
            status: "delivered",
            lastHttpStatus,
            lastError: null,
            deliveredAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })
          .where(
            and(
              eq(webhookDeliveries.id, delivery.id),
              eq(webhookDeliveries.attemptCount, delivery.attemptCount),
            ),
          );
        delivered += 1;
        continue;
      }
      throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      const errorLabel =
        lastHttpStatus !== null
          ? `HTTP ${lastHttpStatus}`
          : error instanceof Error &&
              /blocked|https|unavailable/i.test(error.message)
            ? error.message.slice(0, 120)
            : "Webhook delivery failed";
      const exhausted = delivery.attemptCount >= delivery.maxAttempts;
      const baseDelay =
        RETRY_DELAYS_MS[
          Math.min(delivery.attemptCount - 1, RETRY_DELAYS_MS.length - 1)
        ] ?? 3_600_000;
      const jitter = Math.floor(Math.random() * 5_000);
      await db
        .update(webhookDeliveries)
        .set({
          status: exhausted ? "dlq" : "failed",
          lastHttpStatus,
          lastError: errorLabel,
          nextAttemptAt: new Date(
            Date.now() + baseDelay + jitter,
          ).toISOString(),
          updatedAt: new Date().toISOString(),
        })
        .where(
          and(
            eq(webhookDeliveries.id, delivery.id),
            eq(webhookDeliveries.attemptCount, delivery.attemptCount),
          ),
        );
      if (exhausted) dlq += 1;
      else retried += 1;
    }
  }

  return { delivered, retried, dlq };
}
