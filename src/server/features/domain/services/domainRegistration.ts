import { getDomain } from "tldts";
import { z } from "zod";
import { getCached, setCached } from "@/server/lib/r2-cache";

// Registration details come straight from the domain's registry over RDAP, the
// public successor to WHOIS. IANA lists which registry answers for which TLD.
const IANA_RDAP_LIST_URL = "https://data.iana.org/rdap/dns.json";
const IANA_CACHE_KEY = "rdap:iana-dns-list";
const IANA_CACHE_SECONDS = 7 * 24 * 60 * 60;
const TIMEOUT_MS = 8_000;

const ianaListSchema = z.object({
  services: z.array(z.tuple([z.array(z.string()), z.array(z.string())])),
});

const rdapDomainSchema = z.object({
  status: z.array(z.string()).optional(),
  events: z
    .array(z.object({ eventAction: z.string(), eventDate: z.string() }))
    .optional(),
  nameservers: z.array(z.object({ ldhName: z.string().optional() })).optional(),
  secureDNS: z.object({ delegationSigned: z.boolean().optional() }).optional(),
  entities: z
    .array(
      z.object({
        roles: z.array(z.string()).optional(),
        vcardArray: z
          .tuple([z.string(), z.array(z.array(z.unknown()))])
          .optional(),
      }),
    )
    .optional(),
});

export const domainRegistrationSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("found"),
    domain: z.string(),
    registrar: z.string().nullable(),
    registeredAt: z.string().nullable(),
    updatedAt: z.string().nullable(),
    expiresAt: z.string().nullable(),
    nameservers: z.array(z.string()),
    transferLocked: z.boolean(),
    dnssec: z.boolean(),
  }),
  z.object({
    // not_published: this ending's registry has no public RDAP service.
    status: z.enum(["not_published", "not_registered", "unavailable"]),
    domain: z.string(),
  }),
]);

export type DomainRegistration = z.infer<typeof domainRegistrationSchema>;

async function fetchJson(url: string) {
  return fetch(url, {
    headers: { Accept: "application/rdap+json, application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

async function findRegistryUrl(tld: string): Promise<string | null> {
  const cached = ianaListSchema.safeParse(await getCached(IANA_CACHE_KEY));
  let list = cached.data;
  if (!list) {
    const response = await fetchJson(IANA_RDAP_LIST_URL);
    if (!response.ok) throw new Error(`IANA list: HTTP ${response.status}`);
    list = ianaListSchema.parse(await response.json());
    await setCached(IANA_CACHE_KEY, list, IANA_CACHE_SECONDS);
  }
  const service = list.services.find(([tlds]) => tlds.includes(tld));
  return service?.[1].find((url) => url.startsWith("https://")) ?? null;
}

function registrarName(
  entities: z.infer<typeof rdapDomainSchema>["entities"],
): string | null {
  const registrar = entities?.find((e) => e.roles?.includes("registrar"));
  const name = registrar?.vcardArray?.[1].find(
    ([field]) => field === "fn",
  )?.[3];
  return typeof name === "string" && name.trim() ? name.trim() : null;
}

export async function getDomainRegistration(
  hostname: string,
): Promise<DomainRegistration> {
  const domain = getDomain(hostname) ?? hostname;
  try {
    const tld = domain.slice(domain.lastIndexOf(".") + 1);
    const registryUrl = await findRegistryUrl(tld);
    if (!registryUrl) return { status: "not_published", domain };

    const response = await fetchJson(
      new URL(`domain/${encodeURIComponent(domain)}`, registryUrl).href,
    );
    if (response.status === 404) return { status: "not_registered", domain };
    if (!response.ok) return { status: "unavailable", domain };

    const data = rdapDomainSchema.parse(await response.json());
    const eventDate = (action: string) =>
      data.events?.find((event) => event.eventAction === action)?.eventDate ??
      null;
    return {
      status: "found",
      domain,
      registrar: registrarName(data.entities),
      registeredAt: eventDate("registration"),
      updatedAt: eventDate("last changed"),
      expiresAt: eventDate("expiration"),
      nameservers: (data.nameservers ?? []).flatMap((ns) =>
        ns.ldhName ? [ns.ldhName.toLowerCase()] : [],
      ),
      transferLocked: (data.status ?? []).some((status) =>
        /transfer ?prohibited/i.test(status),
      ),
      dnssec: data.secureDNS?.delegationSigned ?? false,
    };
  } catch (error) {
    console.warn("[domain-registration] lookup failed:", domain, error);
    return { status: "unavailable", domain };
  }
}
