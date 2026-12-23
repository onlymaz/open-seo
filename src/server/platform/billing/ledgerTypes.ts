import { isUniqueViolation } from "@/db/isUniqueViolation";
import { AppError } from "@/server/lib/errors";

const MAX_IDEMPOTENCY_KEY_LENGTH = 255;

export function normalizeIdempotencyKey(raw: string): string {
  const key = raw.trim();
  if (!key || key.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Idempotency key must be between 1 and ${MAX_IDEMPOTENCY_KEY_LENGTH} characters.`,
    );
  }
  return key;
}

export function assertPositiveInt(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new AppError("VALIDATION_ERROR", `${field} must be a positive integer.`);
  }
  return value;
}

export function assertNonNegativeInt(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      `${field} must be a non-negative integer.`,
    );
  }
  return value;
}

export function assertNonZeroInt(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value === 0) {
    throw new AppError("VALIDATION_ERROR", `${field} must be a non-zero integer.`);
  }
  return value;
}

export function isUniqueConstraintError(error: unknown): boolean {
  if (isUniqueViolation(error)) return true;
  if (!(error instanceof Error)) return false;
  if (/duplicate key|sqlite_constraint_unique/i.test(error.message)) return true;
  return isUniqueConstraintError(error.cause);
}

export function isCheckConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (/check constraint|sqlite_constraint_check/i.test(error.message)) {
    return true;
  }
  if ("code" in error && error.code === "23514") return true;
  return isCheckConstraintError(error.cause);
}

export function normalizeEpochMs(
  raw: number | undefined,
  fallbackMs: number,
): number {
  if (raw === undefined || !Number.isFinite(raw) || raw <= 0) return fallbackMs;
  return raw < 1e11 ? Math.round(raw * 1000) : Math.round(raw);
}

export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function truncateError(error: unknown, maxLen = 500): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [redacted]")
    .replace(/\b(?:oseo|am_sk|sk|whsec)_[A-Za-z0-9_-]{8,}\b/g, "[redacted]")
    .slice(0, maxLen);
}
