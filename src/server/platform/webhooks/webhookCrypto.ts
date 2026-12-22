import { getAuthMode } from "@/lib/auth-mode";
import { normalizeAndValidateStartUrl } from "@/server/lib/audit/url-policy";
import { AppError } from "@/server/lib/errors";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";

const encoder = new TextEncoder();

export async function signWebhookPayload(args: {
  secret: string;
  timestampSeconds: number;
  payload: string;
}): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(args.secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = new Uint8Array(
    await crypto.subtle.sign(
      "HMAC",
      key,
      encoder.encode(`${args.timestampSeconds}.${args.payload}`),
    ),
  );
  return Array.from(signed, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function assertAllowedWebhookUrl(rawUrl: string): Promise<string> {
  const normalized = await normalizeAndValidateStartUrl(rawUrl);
  const authMode = getAuthMode(await getOptionalEnvValue("AUTH_MODE"));
  if (authMode !== "local_noauth" && !normalized.startsWith("https://")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Webhook endpoints must use HTTPS outside local_noauth development mode.",
    );
  }
  return normalized;
}
