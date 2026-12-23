import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import { getRequiredEnvValue } from "@/server/lib/runtime-env";
import { captureServerError } from "@/server/lib/posthog";
import { trackDubSalesForOrganization } from "@/server/referrals/dub";
import { sha256Hex } from "@/server/platform/billing/ledgerTypes";
import { PaymentEventsService } from "@/server/platform/billing/PaymentEventsService";
import {
  AUTO_RELOAD_WEBHOOK_TYPES,
  handleAutoReloadWebhook,
} from "./auto-reload";
import { syncAutumnCustomerStatus } from "./customer-status-sync";
import { verifySvixSignature } from "./svix";

export const AUTUMN_WEBHOOK_PATH = "/api/autumn/webhook";
const MAX_WEBHOOK_BYTES = 256 * 1024;
const IGNORED_AUTO_RELOAD_REASONS = new Set([
  "attempt_limit_reached",
  "failed_attempt_limit_reached",
  "purchase_limit_reached",
]);

const autumnWebhookPayloadSchema = z
  .object({
    type: z.string(),
    occurred_at: z.number().optional(),
    data: z.record(z.string(), z.unknown()).optional().default({}),
  })
  .passthrough();

type AutumnWebhookPayload = z.infer<typeof autumnWebhookPayloadSchema>;

export async function handleAutumnWebhookRequest(request: Request) {
  if (request.method !== "POST") {
    return new Response("Method not allowed", {
      headers: { Allow: "POST" },
      status: 405,
    });
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_WEBHOOK_BYTES) {
    return json({ error: "Payload too large" }, 413);
  }
  const rawPayload = await request.text();
  if (rawPayload.length > MAX_WEBHOOK_BYTES) {
    return json({ error: "Payload too large" }, 413);
  }
  const webhookSecret = await getRequiredEnvValue("AUTUMN_WEBHOOK_SECRET");
  const isVerified = await verifySvixSignature({
    headers: request.headers,
    payload: rawPayload,
    secret: webhookSecret,
  });

  if (!isVerified) {
    return json({ error: "Invalid webhook signature" }, 401);
  }

  let payload: AutumnWebhookPayload;
  try {
    payload = autumnWebhookPayloadSchema.parse(JSON.parse(rawPayload));
  } catch {
    return json({ error: "Invalid webhook payload" }, 400);
  }

  const isBillingUpdated = payload.type === "billing.updated";
  if (!isBillingUpdated && !AUTO_RELOAD_WEBHOOK_TYPES.has(payload.type)) {
    return json({ received: true });
  }
  const customerId = getCustomerId(payload);
  if (!customerId) {
    return json({ error: "Missing customer_id" }, 400);
  }

  // Match svix.ts header priority (svix-id or webhook-id) so distinct
  // billing.updated events never collide on rawPayload hash.
  const externalEventId =
    request.headers.get("svix-id") ||
    request.headers.get("webhook-id") ||
    (await sha256Hex(rawPayload));
  let ingested;
  try {
    ingested = await PaymentEventsService.ingestPaymentEvent({
      provider: "autumn",
      externalEventId,
      eventType: payload.type,
      organizationId: customerId,
      occurredAtRaw: payload.occurred_at,
      rawPayload,
    });
  } catch (error) {
    if (error instanceof AppError && error.code === "CONFLICT") {
      return json({ error: "Webhook event ID conflict" }, 409);
    }
    console.error("[billing] payment_events ingest failed", error);
    return json({ error: "Webhook ingestion failed" }, 500);
  }
  if (ingested.action === "duplicate" || ingested.action === "ignored") {
    return json({ received: true, status: ingested.action });
  }

  try {
    if (isBillingUpdated) {
      await syncAutumnCustomerStatus(customerId);
      await PaymentEventsService.markProcessed(ingested.event.id);
    } else {
      await handleAutoReloadWebhook(payload);
      const reason =
        typeof payload.data.reason === "string"
          ? payload.data.reason
          : undefined;
      if (reason && IGNORED_AUTO_RELOAD_REASONS.has(reason)) {
        await PaymentEventsService.markIgnored(
          ingested.event.id,
          `Non-terminal auto-reload event: ${reason}`,
        );
      } else {
        await PaymentEventsService.markProcessed(ingested.event.id);
      }
    }
  } catch (error) {
    await PaymentEventsService.markFailed(ingested.event.id, error).catch(
      (markError: unknown) => {
        console.error("[billing] failed to mark payment event failed", markError);
      },
    );
    // Drizzle truncates its own message to "Failed query:"; the real driver
    // detail (postgres.js code/constraint) lives on error.cause, so log that
    // explicitly. Also forward to PostHog — this raw handler runs outside the
    // server-function middleware, so nothing else captures it as a $exception.
    console.error(`Autumn ${payload.type} webhook failed`, customerId, error, {
      cause: error instanceof Error ? error.cause : undefined,
    });
    // Webhooks carry no user; the Autumn customer id is the organization id,
    // which at least makes "users affected" count organizations instead of events.
    await captureServerError(
      error,
      {
        source: "autumn_webhook",
        customer_id: customerId,
      },
      customerId ?? undefined,
    );
    return json({ error: "Webhook processing failed" }, 500);
  }

  if (customerId && isBillingUpdated) {
    // Referral revenue attribution; internally fire-and-forget and can never
    // fail the webhook response.
    await trackDubSalesForOrganization(customerId);
  }

  return json({ received: true });
}

function getCustomerId(payload: AutumnWebhookPayload) {
  const value = payload.data.customer_id;
  return typeof value === "string" && value.length > 0 ? value : null;
}

function json(data: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(data), {
    headers: { "Content-Type": "application/json" },
    status,
  });
}
