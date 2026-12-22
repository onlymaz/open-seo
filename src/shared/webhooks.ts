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
