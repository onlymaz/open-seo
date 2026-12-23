import { and, desc, eq, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs } from "@/db/schema";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";

const MAX_METADATA_BYTES = 4096;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const NORMALIZED_REDACTED_KEYS = new Set([
  "authorization",
  "apikey",
  "apipassword",
  "key",
  "password",
  "secret",
  "token",
  "accesstoken",
  "developertoken",
  "refreshtoken",
  "idtoken",
  "clientsecret",
  "signingsecret",
  "webhooksecret",
  "privatekey",
  "cookie",
  "setcookie",
  "credentials",
  "encrypteddataforseokey",
  "login",
  "email",
  "clientemail",
  "useremail",
  "sessionid",
  "otp",
  "xapikey",
  "xtregtoken",
]);

const SECRET_VALUE_PATTERNS = [
  /\b(?:oseo|am_sk|sk|whsec)_[A-Za-z0-9_-]{8,}\b/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
];

function shouldRedactKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[-_\s]/g, "");
  return NORMALIZED_REDACTED_KEYS.has(normalized);
}

function redactString(value: string): string {
  let out = value;
  for (const pattern of SECRET_VALUE_PATTERNS) {
    out = out.replace(pattern, "[redacted]");
  }
  return out.length > 500 ? `${out.slice(0, 500)}...[truncated]` : out;
}

export interface AuditLogEntry {
  organizationId?: string | null;
  actorUserId?: string | null;
  actorApiKeyId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Record<string, unknown>;
  requestId?: string | null;
  ip?: string | null;
}

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 3) return "[truncated]";
  if (
    value === null ||
    typeof value === "boolean" ||
    typeof value === "number"
  ) {
    return value;
  }
  if (typeof value === "string") return redactString(value);
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error)
    return redactString(`${value.name}: ${value.message}`);
  if (Array.isArray(value)) {
    return value.slice(0, 25).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === "object") {
    // Map avoids prototype pollution before materializing a plain JSON object.
    const out = new Map<string, unknown>();
    for (const [k, v] of Object.entries(value)) {
      if (k === "__proto__" || k === "constructor" || k === "prototype")
        continue;
      out.set(
        k,
        shouldRedactKey(k) ? "[redacted]" : sanitizeValue(v, depth + 1),
      );
    }
    return Object.fromEntries(out);
  }
  if (typeof value === "bigint" || typeof value === "symbol") {
    return value.toString();
  }
  return "[unserializable]";
}

function serializeMetadata(metadata?: Record<string, unknown>): string {
  if (!metadata) return "{}";
  const serialized = JSON.stringify(sanitizeValue(metadata));
  const bytes = encoder.encode(serialized);
  if (bytes.length <= MAX_METADATA_BYTES) return serialized;
  const preview = decoder.decode(bytes.slice(0, MAX_METADATA_BYTES - 96));
  return JSON.stringify({ truncated: true, preview });
}

async function hashIpAddress(
  ip: string | null | undefined,
): Promise<string | null> {
  const trimmed = ip?.trim();
  if (!trimmed) return null;
  const secret = (
    (await getOptionalEnvValue("STORAGE_SECRET_KEY")) ||
    (await getOptionalEnvValue("BETTER_AUTH_SECRET"))
  )?.trim();
  // Never fall back to a static salt (trivially reversible for IPv4 space).
  if (!secret) return null;
  const hmacKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", hmacKey, encoder.encode(trimmed)),
  );
  return Array.from(sig.slice(0, 12), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** Reads Cloudflare's trusted edge client IP header (never spoofable XFF). */
export function extractClientIp(request: Request | undefined): string | null {
  return request?.headers.get("cf-connecting-ip")?.trim() || null;
}

export const AuditLogService = {
  async record(entry: AuditLogEntry): Promise<string> {
    const id = crypto.randomUUID();
    const ipHash = await hashIpAddress(entry.ip);
    await db.insert(auditLogs).values({
      id,
      organizationId: entry.organizationId ?? null,
      actorUserId: entry.actorUserId ?? null,
      actorApiKeyId: entry.actorApiKeyId ?? null,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId ?? null,
      metadataJson: serializeMetadata(entry.metadata),
      requestId: entry.requestId ?? null,
      ipHash,
      createdAt: new Date().toISOString(),
    });
    return id;
  },

  async listForOrganization(
    organizationId: string,
    options: { action?: string; limit?: number } = {},
  ) {
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
    const conditions: SQL[] = [eq(auditLogs.organizationId, organizationId)];
    if (options.action) conditions.push(eq(auditLogs.action, options.action));
    return db
      .select()
      .from(auditLogs)
      .where(and(...conditions))
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(limit);
  },

  async listAll(
    options: {
      organizationId?: string;
      action?: string;
      limit?: number;
    } = {},
  ) {
    const limit = Math.min(Math.max(options.limit ?? 100, 1), 250);
    const conditions: SQL[] = [];
    if (options.organizationId) {
      conditions.push(eq(auditLogs.organizationId, options.organizationId));
    }
    if (options.action) {
      conditions.push(eq(auditLogs.action, options.action));
    }
    const query = db.select().from(auditLogs);
    const filtered =
      conditions.length > 0 ? query.where(and(...conditions)) : query;
    return filtered
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(limit);
  },
};
