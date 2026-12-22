import { z } from "zod";
import { apiScopeSchema } from "@/shared/api-scopes";
import { MIN_AUDIT_PAGES, PAID_MAX_AUDIT_PAGES } from "@/shared/audit-limits";
import { WEBHOOK_EVENT_TYPES } from "@/server/platform/webhooks/WebhookService";

const httpUrlSchema = z
  .string()
  .trim()
  .url()
  .max(2048)
  .refine(
    (value) => /^https?:\/\//i.test(value),
    "URL must use http:// or https://",
  );

export const createApiKeyRequestSchema = z.object({
  name: z.string().trim().min(1).max(80),
  scopes: z.array(apiScopeSchema).min(1).max(20),
  expires_in_seconds: z
    .number()
    .int()
    .min(60)
    .max(60 * 60 * 24 * 365 * 2)
    .optional(),
});

export const createSiteAuditRequestSchema = z.object({
  project_id: z.string().trim().min(1).max(120),
  start_url: httpUrlSchema,
  max_pages: z
    .number()
    .int()
    .min(MIN_AUDIT_PAGES)
    .max(PAID_MAX_AUDIT_PAGES)
    .optional()
    .default(50),
  lighthouse_strategy: z.enum(["auto", "none"]).optional().default("auto"),
  render_javascript: z.boolean().optional().default(false),
  exclude_paths: z.array(z.string().trim().min(1).max(300)).max(50).optional(),
});

export const createWebhookRequestSchema = z.object({
  url: httpUrlSchema,
  description: z.string().trim().max(200).optional(),
  events: z.array(z.enum(WEBHOOK_EVENT_TYPES)).min(1).max(20),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(200).default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(50),
});

export function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  // Zod 4 ships native JSON Schema 2020-12 conversion compatible with OpenAPI 3.1.
  const raw: unknown = z.toJSONSchema(schema, { unrepresentable: "any" });
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const out = new Map<string, unknown>();
    for (const [k, v] of Object.entries(raw)) {
      if (k === "$schema") continue;
      out.set(k, v);
    }
    return Object.fromEntries(out);
  }
  return { type: "object" };
}
