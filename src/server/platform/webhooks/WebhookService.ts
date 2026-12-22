import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { webhookDeliveries, webhookEndpoints } from "@/db/schema";
import { AppError } from "@/server/lib/errors";
import { encryptPortalSecret } from "@/server/portal/workspaceVault";
import { assertAllowedWebhookUrl } from "./webhookCrypto";
import { dispatchDueDeliveries } from "./webhookDispatcher";

export { signWebhookPayload } from "./webhookCrypto";

export const WEBHOOK_EVENT_TYPES = [
  "task.queued",
  "task.running",
  "task.succeeded",
  "task.partially_succeeded",
  "task.failed",
  "task.cancelled",
  "site_audit.completed",
  "site_audit.failed",
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

const MAX_ENDPOINTS_PER_ORG = 25;

function generateWebhookSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const b64 = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `whsec_${b64}`;
}

function parseEvents(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

export const WebhookService = {
  async createEndpoint(input: {
    organizationId: string;
    url: string;
    description?: string;
    events: readonly WebhookEventType[];
  }) {
    const safeUrl = await assertAllowedWebhookUrl(input.url);
    const uniqueEvents = Array.from(new Set(input.events));
    if (uniqueEvents.length === 0) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Subscribe to at least one webhook event.",
      );
    }
    const existingEndpoints = await db
      .select({ id: webhookEndpoints.id })
      .from(webhookEndpoints)
      .where(eq(webhookEndpoints.organizationId, input.organizationId));
    if (existingEndpoints.length >= MAX_ENDPOINTS_PER_ORG) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Maximum of ${MAX_ENDPOINTS_PER_ORG} webhook endpoints per organization reached.`,
      );
    }
    const secret = generateWebhookSecret();
    const secretCiphertext = await encryptPortalSecret(secret);
    const id = `wh_${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    const [row] = await db
      .insert(webhookEndpoints)
      .values({
        id,
        organizationId: input.organizationId,
        url: safeUrl,
        description: (input.description ?? "").trim().slice(0, 200),
        eventsJson: JSON.stringify(uniqueEvents),
        secretCiphertext,
        enabled: true,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    return {
      endpoint: {
        id: row.id,
        url: row.url,
        description: row.description,
        events: uniqueEvents,
        enabled: row.enabled,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      },
      signingSecret: secret,
    };
  },

  async listEndpoints(organizationId: string) {
    const rows = await db
      .select()
      .from(webhookEndpoints)
      .where(eq(webhookEndpoints.organizationId, organizationId))
      .orderBy(desc(webhookEndpoints.createdAt));
    return rows.map((row) => ({
      id: row.id,
      url: row.url,
      description: row.description,
      events: parseEvents(row.eventsJson),
      enabled: row.enabled,
      hasRotationOverlap:
        Boolean(row.previousSecretExpiresAt) &&
        Date.parse(row.previousSecretExpiresAt ?? "") > Date.now(),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  },

  async deleteEndpoint(endpointId: string, organizationId: string) {
    const deleted = await db
      .delete(webhookEndpoints)
      .where(
        and(
          eq(webhookEndpoints.id, endpointId),
          eq(webhookEndpoints.organizationId, organizationId),
        ),
      )
      .returning({ id: webhookEndpoints.id });
    return deleted.length > 0;
  },

  async rotateSecret(
    endpointId: string,
    organizationId: string,
    overlapHours = 24,
  ) {
    const [existing] = await db
      .select()
      .from(webhookEndpoints)
      .where(
        and(
          eq(webhookEndpoints.id, endpointId),
          eq(webhookEndpoints.organizationId, organizationId),
        ),
      )
      .limit(1);
    if (!existing) throw new AppError("NOT_FOUND", "Webhook not found.");

    const nextSecret = generateWebhookSecret();
    const nextCipher = await encryptPortalSecret(nextSecret);
    const expiresAt = new Date(
      Date.now() + Math.max(1, Math.min(overlapHours, 168)) * 3_600_000,
    ).toISOString();
    const updated = await db
      .update(webhookEndpoints)
      .set({
        secretCiphertext: nextCipher,
        previousSecretCiphertext: existing.secretCiphertext,
        previousSecretExpiresAt: expiresAt,
        updatedAt: new Date().toISOString(),
      })
      .where(
        and(
          eq(webhookEndpoints.id, endpointId),
          eq(webhookEndpoints.organizationId, organizationId),
          eq(webhookEndpoints.secretCiphertext, existing.secretCiphertext),
        ),
      )
      .returning({ id: webhookEndpoints.id });
    if (updated.length === 0) {
      throw new AppError(
        "CONFLICT",
        "Webhook secret was rotated concurrently. Retry the request.",
      );
    }
    return {
      endpointId,
      signingSecret: nextSecret,
      previousSecretExpiresAt: expiresAt,
    };
  },

  async enqueueEvent(input: {
    organizationId: string;
    eventType: WebhookEventType;
    data: Record<string, unknown>;
  }): Promise<number> {
    const endpoints = await db
      .select()
      .from(webhookEndpoints)
      .where(
        and(
          eq(webhookEndpoints.organizationId, input.organizationId),
          eq(webhookEndpoints.enabled, true),
        ),
      );
    const matching = endpoints.filter((ep) =>
      parseEvents(ep.eventsJson).includes(input.eventType),
    );
    if (matching.length === 0) return 0;

    const now = new Date().toISOString();
    await db.insert(webhookDeliveries).values(
      matching.map((ep) => {
        const deliveryId = `whd_${crypto.randomUUID()}`;
        return {
          id: deliveryId,
          endpointId: ep.id,
          organizationId: input.organizationId,
          eventType: input.eventType,
          payloadJson: JSON.stringify({
            id: deliveryId,
            type: input.eventType,
            created_at: now,
            data: input.data,
          }),
          status: "pending" as const,
          attemptCount: 0,
          maxAttempts: 5,
          nextAttemptAt: now,
          createdAt: now,
          updatedAt: now,
        };
      }),
    );
    return matching.length;
  },

  async listDeliveriesForOrg(organizationId: string, limit = 50) {
    return db
      .select()
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.organizationId, organizationId))
      .orderBy(desc(webhookDeliveries.createdAt))
      .limit(Math.min(Math.max(limit, 1), 100));
  },

  async listDlq(limit = 100) {
    return db
      .select()
      .from(webhookDeliveries)
      .where(eq(webhookDeliveries.status, "dlq"))
      .orderBy(desc(webhookDeliveries.updatedAt))
      .limit(Math.min(Math.max(limit, 1), 200));
  },

  dispatchDueDeliveries,
};
