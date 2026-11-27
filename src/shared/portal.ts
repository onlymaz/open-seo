import { z } from "zod";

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
  tagline: "Search & Crawl Telemetry",
  badgeText: "",
  logoUrl: "",
  supportEmail: "",
  portalUrl: "",
  allowSelfServeSignup: false,
};

export const workspaceStatusSchema = z.enum(["active", "trial", "paused"]);
export type WorkspaceStatus = z.infer<typeof workspaceStatusSchema>;

export const saasPlanTierSchema = z.object({
  id: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(180).optional().default(""),
  monthlyPriceUsd: z.number().min(0).max(100_000),
  monthlyQuota: z.number().int().positive().nullable(),
  allowSharedAgencyKey: z.boolean().default(true),
  isDefaultTrial: z.boolean().optional().default(false),
  highlighted: z.boolean().optional().default(false),
  paymentLinkUrl: z.string().trim().max(500).optional().default(""),
  stripePriceId: z.string().trim().max(120).optional().default(""),
  features: z.array(z.string().trim().min(1).max(140)).max(10).default([]),
});

export type SaasPlanTier = z.infer<typeof saasPlanTierSchema>;

export const saasPlansListSchema = z.array(saasPlanTierSchema).min(1).max(6);

export const DEFAULT_SAAS_PLANS: SaasPlanTier[] = [
  {
    id: "free-trial",
    name: "Free Trial",
    description: "Try the platform with instant Free Mode & starter API calls.",
    monthlyPriceUsd: 0,
    monthlyQuota: 50,
    allowSharedAgencyKey: true,
    isDefaultTrial: true,
    highlighted: false,
    paymentLinkUrl: "",
    stripePriceId: "",
    features: [
      "50 live DataForSEO API requests / month",
      "Free Mode backlink discovery & site check-ups",
      "Google Search Console integration",
      "Add your own DataForSEO key anytime",
    ],
  },
  {
    id: "starter",
    name: "Starter",
    description: "For growing businesses & solo marketers.",
    monthlyPriceUsd: 49,
    monthlyQuota: 1000,
    allowSharedAgencyKey: true,
    isDefaultTrial: false,
    highlighted: true,
    paymentLinkUrl: "",
    stripePriceId: "",
    features: [
      "1,000 live DataForSEO API requests / month",
      "Keyword research, rank tracking & backlinks",
      "Automated technical SEO audits",
      "Shareable client-ready SEO reports",
    ],
  },
  {
    id: "agency-pro",
    name: "Agency Pro",
    description: "For high-volume teams running multiple domains.",
    monthlyPriceUsd: 149,
    monthlyQuota: 5000,
    allowSharedAgencyKey: true,
    isDefaultTrial: false,
    highlighted: false,
    paymentLinkUrl: "",
    stripePriceId: "",
    features: [
      "5,000 live DataForSEO API requests / month",
      "AI visibility & prompt tracking included",
      "Unlimited team members inside workspace",
      "Priority shared API pool + BYO override",
    ],
  },
];
