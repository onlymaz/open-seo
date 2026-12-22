import { AppError } from "@/server/lib/errors";
import { publicFetch } from "@/server/lib/public-fetch";
import type { CrawlerAccess } from "@/shared/crawler-access";
import { auditRequestHeaders } from "@/server/lib/audit/web-bot-auth";

const BLOCKED_HOSTS = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata",
  "169.254.169.254",
  "100.100.100.200",
]);

const BLOCKED_HOST_SUFFIXES = [
  ".localhost",
  ".local",
  ".localdomain",
  ".internal",
  ".home.arpa",
];

const DOH_ENDPOINT = "https://cloudflare-dns.com/dns-query";

function normalizeHost(hostname: string): string {
  let host = hostname.toLowerCase().trim();
  if (host.startsWith("[") && host.endsWith("]")) {
    host = host.slice(1, -1);
  }
  if (host.includes("%")) {
    host = host.split("%", 1)[0];
  }
  if (host.endsWith(".")) {
    host = host.replace(/\.+$/, "");
  }
  return host;
}

function parseIpv4Int(host: string): number | null {
  const parts = normalizeHost(host).split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^(?:0|[1-9]\d{0,2})$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = (value << 8) | octet;
  }
  return value >>> 0;
}

function ipv4Cidr(base: string, prefix: number): [number, number] {
  const baseInt = parseIpv4Int(base);
  if (baseInt === null) throw new Error(`Invalid IPv4 CIDR base: ${base}`);
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return [(baseInt & mask) >>> 0, mask];
}

// Matches scripts/celld/runtime/crawl-gateway.mjs so Workers and standalone
// enforce the exact same non-public address policy.
const BLOCKED_IPV4_CIDRS: ReadonlyArray<[number, number]> = [
  ipv4Cidr("0.0.0.0", 8),
  ipv4Cidr("10.0.0.0", 8),
  ipv4Cidr("100.64.0.0", 10),
  ipv4Cidr("127.0.0.0", 8),
  ipv4Cidr("169.254.0.0", 16),
  ipv4Cidr("172.16.0.0", 12),
  ipv4Cidr("192.0.0.0", 24),
  ipv4Cidr("192.0.2.0", 24),
  ipv4Cidr("192.168.0.0", 16),
  ipv4Cidr("198.18.0.0", 15),
  ipv4Cidr("198.51.100.0", 24),
  ipv4Cidr("203.0.113.0", 24),
  ipv4Cidr("224.0.0.0", 3),
];

function isBlockedIpv4Int(ip: number): boolean {
  return BLOCKED_IPV4_CIDRS.some(([base, mask]) => (ip & mask) >>> 0 === base);
}

function parseIpv6BigInt(host: string): bigint | null {
  let value = normalizeHost(host);
  if (!value.includes(":")) return null;

  // Convert trailing dotted-quad IPv4 (e.g. ::ffff:127.0.0.1) into two hextets.
  const lastColon = value.lastIndexOf(":");
  const tail = value.slice(lastColon + 1);
  if (tail.includes(".")) {
    const v4 = parseIpv4Int(tail);
    if (v4 === null) return null;
    const high = ((v4 >>> 16) & 0xffff).toString(16);
    const low = (v4 & 0xffff).toString(16);
    value = `${value.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const halves = value.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing =
    halves.length === 2 ? 8 - (left.length + right.length) : 8 - left.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;

  const groups = [
    ...left,
    ...Array.from({ length: missing }, () => "0"),
    ...right,
  ];
  if (groups.length !== 8) return null;

  let result = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    result = (result << 16n) | BigInt(Number.parseInt(group, 16));
  }
  return result;
}

function ipv6Cidr(base: string, prefix: number): [bigint, bigint] {
  const baseInt = parseIpv6BigInt(base);
  if (baseInt === null) throw new Error(`Invalid IPv6 CIDR base: ${base}`);
  const shift = BigInt(128 - prefix);
  return [baseInt >> shift, shift];
}

const BLOCKED_IPV6_CIDRS: ReadonlyArray<[bigint, bigint]> = [
  ipv6Cidr("::", 96),
  ipv6Cidr("::ffff:0:0", 96),
  ipv6Cidr("::ffff:0:0:0", 96),
  ipv6Cidr("64:ff9b::", 96),
  ipv6Cidr("64:ff9b:1::", 48),
  ipv6Cidr("100::", 64),
  ipv6Cidr("2001::", 23),
  ipv6Cidr("2001:db8::", 32),
  ipv6Cidr("2002::", 16),
  ipv6Cidr("fc00::", 7),
  ipv6Cidr("fe80::", 10),
  ipv6Cidr("fec0::", 10),
  ipv6Cidr("ff00::", 8),
];
const V4_MAPPED_IPV6_PREFIX = ipv6Cidr("::ffff:0:0", 96);

function isPrivateIpv6(host: string): boolean {
  const ip = parseIpv6BigInt(host);
  if (ip === null) return false;
  if (BLOCKED_IPV6_CIDRS.some(([base, shift]) => ip >> shift === base)) {
    return true;
  }
  if (ip >> V4_MAPPED_IPV6_PREFIX[1] === V4_MAPPED_IPV6_PREFIX[0]) {
    return isBlockedIpv4Int(Number(ip & 0xffffffffn));
  }
  return false;
}

function isIpLiteral(host: string): boolean {
  const normalized = normalizeHost(host);
  return /^\d+\.\d+\.\d+\.\d+$/.test(normalized) || normalized.includes(":");
}

function isBlockedHost(hostname: string): boolean {
  const host = normalizeHost(hostname);
  if (!host) return true;
  if (BLOCKED_HOSTS.has(host)) return true;
  if (BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return true;
  }

  if (isIpLiteral(host)) {
    const v4 = parseIpv4Int(host);
    if (v4 !== null) return isBlockedIpv4Int(v4);
    const v6 = parseIpv6BigInt(host);
    if (v6 !== null) return isPrivateIpv6(host);
    // Unparseable IP-like literal fails closed.
    return true;
  }

  return false;
}

type DnsJsonAnswer = {
  type?: number;
  data?: string;
};

type DnsJsonResponse = {
  Status?: number;
  Answer?: DnsJsonAnswer[];
};

async function resolveAddressRecords(
  hostname: string,
  type: "A" | "AAAA",
): Promise<string[] | null> {
  const response = await fetch(
    `${DOH_ENDPOINT}?name=${encodeURIComponent(hostname)}&type=${type}`,
    {
      headers: { Accept: "application/dns-json" },
      signal: AbortSignal.timeout(2_500),
    },
  );

  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }

  const body: DnsJsonResponse = await response.json();
  if (body.Status !== 0) return null;
  if (!Array.isArray(body.Answer)) return [];

  const expectedType = type === "A" ? 1 : 28;
  // Also surface CNAME targets (type 5) so callers can block aliases pointing
  // at internal hostnames (e.g. localhost, metadata.google.internal).
  return body.Answer.filter(
    (answer): answer is Required<Pick<DnsJsonAnswer, "data" | "type">> =>
      (answer.type === expectedType || answer.type === 5) &&
      typeof answer.data === "string",
  ).map((answer) => normalizeHost(answer.data));
}

async function hostnameResolvesToBlockedAddress(
  hostname: string,
): Promise<boolean> {
  const host = normalizeHost(hostname);
  if (!host || isIpLiteral(host)) return false;

  try {
    const [v4, v6] = await Promise.all([
      resolveAddressRecords(host, "A"),
      resolveAddressRecords(host, "AAAA"),
    ]);
    // Fail closed when DNS-over-HTTPS cannot confirm the target is public.
    if (v4 === null || v6 === null) return true;

    const answers = [...v4, ...v6];
    if (answers.some((answer) => isBlockedHost(answer))) return true;
    const hasPublicIp = answers.some((answer) => {
      const v4Int = parseIpv4Int(answer);
      if (v4Int !== null) return !isBlockedIpv4Int(v4Int);
      return parseIpv6BigInt(answer) !== null && !isPrivateIpv6(answer);
    });
    // Fail closed on NODATA or CNAME-only answers with no confirmed public IP.
    return !hasPublicIp;
  } catch {
    return true;
  }
}

/**
 * Shopify storefronts, custom domains included, resolve into Shopify's
 * 23.227.38.0/24. This identifies a store even when its edge answers with a
 * bare 429 that carries no `powered-by` header.
 */
export async function isShopifyHost(hostname: string): Promise<boolean> {
  try {
    const addresses = await resolveAddressRecords(normalizeHost(hostname), "A");
    return (
      addresses?.some((address) => address.startsWith("23.227.38.")) ?? false
    );
  } catch {
    return false;
  }
}

/**
 * Synchronous SSRF check for URLs discovered mid-crawl (links, redirect
 * targets, sitemap entries). Blocks non-http(s) schemes, private/loopback IP
 * literals, and internal hostnames. DNS resolution is only performed for the
 * start URL (see normalizeAndValidateStartUrl); per-link DoH lookups would be
 * prohibitively slow.
 */
export function isCrawlableUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return false;
  }
  if (parsed.username || parsed.password) {
    return false;
  }
  if (parsed.port && parsed.port !== "80" && parsed.port !== "443") {
    return false;
  }
  return !isBlockedHost(parsed.hostname);
}

export async function normalizeAndValidateStartUrl(
  input: string,
): Promise<string> {
  let raw = input.trim();
  if (!raw) throw new AppError("VALIDATION_ERROR");

  if (!/^https?:\/\//i.test(raw)) {
    raw = `https://${raw}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new AppError("VALIDATION_ERROR");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new AppError("VALIDATION_ERROR");
  }

  if (parsed.username || parsed.password) {
    throw new AppError("CRAWL_TARGET_BLOCKED");
  }

  if (parsed.port && parsed.port !== "80" && parsed.port !== "443") {
    throw new AppError("CRAWL_TARGET_BLOCKED");
  }

  if (isBlockedHost(parsed.hostname)) {
    throw new AppError("CRAWL_TARGET_BLOCKED");
  }

  if (await hostnameResolvesToBlockedAddress(parsed.hostname)) {
    throw new AppError("CRAWL_TARGET_BLOCKED");
  }

  parsed.hash = "";
  return parsed.toString();
}

const START_URL_REDIRECT_HOPS = 5;
const START_URL_PROBE_TIMEOUT_MS = 10_000;

/**
 * Follow redirects on the audit's start URL so the audit anchors to the
 * site's real origin. Without this, auditing a domain that 301s elsewhere
 * (…net -> …com, apex -> www) dead-ends after one page: the redirect target
 * is a different origin, so the same-origin crawl policy can't follow it.
 *
 * Every hop re-runs the full start-URL validation (SSRF, blocked hosts), so
 * a redirect can't smuggle the audit somewhere the user couldn't have
 * pointed it directly. Probe failures (timeouts, HEAD rejected) fall back
 * to the last validated URL — the crawl records the real fetch result.
 *
 * Also reports the final response's `powered-by` header, which is how a
 * Shopify storefront identifies itself.
 */
export async function resolveStartUrlRedirects(
  startUrl: string,
  access?: CrawlerAccess | null,
): Promise<{ url: string; poweredBy: string | null }> {
  let current = startUrl;
  for (let hop = 0; hop < START_URL_REDIRECT_HOPS; hop++) {
    let response: Response;
    try {
      response = await publicFetch(current, {
        method: "HEAD",
        redirect: "manual",
        headers: await auditRequestHeaders(current, access),
        signal: AbortSignal.timeout(START_URL_PROBE_TIMEOUT_MS),
      });
    } catch {
      return { url: current, poweredBy: null };
    }
    if (response.status < 300 || response.status >= 400) {
      return { url: current, poweredBy: response.headers.get("powered-by") };
    }
    const location = response.headers.get("location");
    if (!location) {
      return { url: current, poweredBy: response.headers.get("powered-by") };
    }

    let next: URL;
    try {
      next = new URL(location, current);
    } catch {
      return { url: current, poweredBy: null };
    }
    current = await normalizeAndValidateStartUrl(next.toString());
  }
  return { url: current, poweredBy: null };
}
