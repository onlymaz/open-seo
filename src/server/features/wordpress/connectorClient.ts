/**
 * HTTP client for the Site Check-up Connector WordPress plugin.
 *
 * The site address comes from the user, so every call goes through the same
 * safety check the crawler uses for its start URL (no private, loopback or
 * internal addresses; DNS is resolved and checked) and never follows
 * redirects. The one exception is local development, where a loopback
 * address is allowed so the connector can be tested against a WordPress
 * running on the same machine. Production builds never take that path.
 */
import { z } from "zod";
import { AppError } from "@/server/lib/errors";
import { normalizeAndValidateStartUrl } from "@/server/lib/audit/url-policy";

const TIMEOUT_MS = 15_000;
const NAMESPACE = "/wp-json/site-checkup/v1";

export const statusSchema = z.object({
  plugin: z.literal("site-checkup-connector"),
  version: z.string(),
  siteUrl: z.string(),
  seoPlugin: z.enum(["yoast", "rankmath", "none"]),
});

export const pageSchema = z.object({
  url: z.string(),
  kind: z.enum(["post", "home"]),
  postId: z.number(),
  postTitle: z.string(),
  title: z.string(),
  description: z.string(),
  editable: z.boolean(),
});

export const changeSchema = z.object({
  id: z.string(),
  url: z.string(),
  field: z.enum(["title", "description"]),
  before: z.string(),
  after: z.string(),
  appliedAt: z.string(),
  undoneAt: z.string().nullable(),
});

export const changeResultSchema = z.object({
  change: changeSchema,
  page: pageSchema,
});

const errorSchema = z.object({ code: z.string(), message: z.string() });

export type ConnectorFetch = (url: string, init: RequestInit) => Promise<Response>;

export type ConnectorTarget = {
  siteUrl: string;
  key: string;
  /** Allow loopback addresses. Only local development sets this. */
  allowLoopback?: boolean;
};

function isLoopback(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    hostname === "::1"
  );
}

/** The site's root URL, checked and normalized, without a trailing slash. */
export async function checkedSiteRoot(
  siteUrl: string,
  allowLoopback = false,
): Promise<string> {
  const raw = /^https?:\/\//i.test(siteUrl.trim())
    ? siteUrl.trim()
    : `https://${siteUrl.trim()}`;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new AppError("VALIDATION_ERROR", "That doesn't look like a website address.");
  }
  if (!(allowLoopback && isLoopback(parsed.hostname))) {
    await normalizeAndValidateStartUrl(parsed.origin);
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

export async function callConnector<S extends z.ZodType>(
  target: ConnectorTarget,
  request: { method: "GET" | "POST"; path: string; body?: unknown },
  schema: S,
  fetchImpl: ConnectorFetch = fetch,
): Promise<z.output<S>> {
  const root = await checkedSiteRoot(target.siteUrl, target.allowLoopback);
  let response: Response;
  try {
    response = await fetchImpl(`${root}${NAMESPACE}${request.path}`, {
      method: request.method,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        "X-Site-Checkup-Key": target.key,
        Accept: "application/json",
        ...(request.body ? { "Content-Type": "application/json" } : {}),
      },
      body: request.body ? JSON.stringify(request.body) : undefined,
    });
  } catch {
    throw new AppError(
      "UPSTREAM_UNAVAILABLE",
      "Your WordPress site didn't answer. Check the address and that the site is online.",
    );
  }

  if (response.status >= 300 && response.status < 400) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Your WordPress site redirected the request. Use the exact address shown in the plugin's settings page.",
    );
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const parsedError = errorSchema.safeParse(payload);
    if (response.status === 401) {
      throw new AppError(
        "VALIDATION_ERROR",
        "WordPress refused the connection key. Create a new key in Settings → Site Check-up and connect again.",
      );
    }
    if (response.status === 404 && !parsedError.success) {
      throw new AppError(
        "VALIDATION_ERROR",
        "The Site Check-up Connector plugin wasn't found on that site. Is it installed and active?",
      );
    }
    throw new AppError(
      response.status === 404 ? "NOT_FOUND" : "VALIDATION_ERROR",
      parsedError.success ? parsedError.data.message : `WordPress answered with error ${response.status}.`,
    );
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new AppError(
      "UPSTREAM_UNAVAILABLE",
      "Your WordPress site answered, but not like the Site Check-up Connector plugin. Is the plugin up to date?",
    );
  }
  return parsed.data;
}
