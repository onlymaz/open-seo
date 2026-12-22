import { z } from "zod";
import { TEAM_PLAN_SEAT_PRICE_EUR, teamPlanSeatCount } from "./billing";

export const portalBrandSchema = z.object({
  brandName: z.string().trim().min(1).max(60),
  tagline: z.string().trim().min(1).max(80),
  badgeText: z.string().trim().max(12),
  logoUrl: z
    .string()
    .trim()
    .max(250_000)
    .optional()
    .default("")
    .refine(
      (v) =>
        !v ||
        v.startsWith("/") ||
        /^https?:\/\//i.test(v) ||
        /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(v),
      "Logo URL must be an http(s) URL, path, or PNG/JPG/WebP/SVG image upload.",
    ),
  supportEmail: z.string().trim().max(120).optional().default(""),
  portalUrl: z.string().trim().max(200).optional().default(""),
  allowSelfServeSignup: z.boolean().optional().default(false),
});

export type PortalBrandConfig = z.infer<typeof portalBrandSchema>;

export const DEFAULT_PORTAL_BRAND: PortalBrandConfig = {
  brandName: "SEO Tracker",
  tagline: "SEO made simple",
  badgeText: "",
  logoUrl: "",
  supportEmail: "",
  portalUrl: "",
  allowSelfServeSignup: false,
};

export const workspaceStatusSchema = z.enum([
  "active",
  "trial",
  "past_due",
  "paused",
]);
export type WorkspaceStatus = z.infer<typeof workspaceStatusSchema>;

export const saasPlanTierSchema = z.object({
  id: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(180).optional().default(""),
  /** Euros per workspace member per month. 0 is no paid plan. */
  pricePerUserEur: z.number().min(0).max(100_000),
  /** SEO data lookups per user per month; null is no limit. */
  monthlyQuota: z.number().int().positive().nullable(),
  allowSharedAgencyKey: z.boolean().default(true),
  isDefaultTrial: z.boolean().optional().default(false),
  highlighted: z.boolean().optional().default(false),
  paymentLinkUrl: z.string().trim().max(500).optional().default(""),
  stripePriceId: z.string().trim().max(120).optional().default(""),
  features: z.array(z.string().trim().min(1).max(140)).max(10).default([]),
});

export type SaasPlanTier = z.infer<typeof saasPlanTierSchema>;

/** Plans set lookups per user; a workspace gets that times its members.
 *  null means no limit. */
export function workspaceLookupLimit(
  lookupsPerUser: number | null,
  memberCount: number,
) {
  return lookupsPerUser === null
    ? null
    : lookupsPerUser * teamPlanSeatCount(memberCount);
}

export const saasPlansListSchema = z.array(saasPlanTierSchema).min(1).max(6);

// One paid plan, at the same price as the public pricing page and the Terms.
// New workspaces start on the first entry, which never uses the operator's
// paid data key: the free month needs a card.
export const DEFAULT_SAAS_PLANS: SaasPlanTier[] = [
  {
    id: "free-trial",
    name: "No plan yet",
    description: "Free tools only, until the customer starts a plan.",
    pricePerUserEur: 0,
    monthlyQuota: null,
    allowSharedAgencyKey: false,
    isDefaultTrial: true,
    highlighted: false,
    paymentLinkUrl: "",
    stripePriceId: "",
    features: [
      "Website check-up of your pages",
      "Your real numbers from Google Search Console",
      "Use your own data key for more lookups",
    ],
  },
  {
    // Workspaces store this id with their plan or upgrade request.
    id: "starter",
    name: "Team",
    description: "Every feature, for you and your team.",
    pricePerUserEur: TEAM_PLAN_SEAT_PRICE_EUR,
    monthlyQuota: 300,
    allowSharedAgencyKey: true,
    isDefaultTrial: false,
    highlighted: true,
    paymentLinkUrl: "",
    stripePriceId: "",
    features: [
      "Website check-up and Google Search Console numbers",
      "Keyword research, rank tracking and backlinks",
      "AI assistant for titles and descriptions",
      "Shareable reports",
    ],
  },
];
