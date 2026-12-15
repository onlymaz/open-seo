import {
  Bookmark,
  Bot,
  Brain,
  ChartLine,
  ClipboardCheck,
  FileText,
  Globe,
  HeartPulse,
  LayoutDashboard,
  Link2,
  MapPin,
  MessageSquare,
  Search,
  Swords,
  TrendingUp,
} from "lucide-react";
import { linkOptions } from "@tanstack/react-router";
import { GoogleGlyphMuted } from "@/client/features/gsc/GoogleGlyph";

const projectNavItems = [
  {
    to: "/p/$projectId/agency" as const,
    tone: "blue",
    label: "AI assistant",
    hint: "Suggests better titles and descriptions",
    icon: Bot,
  },
  {
    to: "/p/$projectId/checkup" as const,
    tone: "rose",
    label: "Website check-up",
    hint: "Finds problems on your website",
    icon: HeartPulse,
  },
  {
    to: "/p/$projectId/competitors" as const,
    tone: "orange",
    label: "Competitor Analysis",
    hint: "See how you compare with other websites",
    icon: Swords,
  },
  {
    to: "/p/$projectId" as const,
    tone: "blue",
    label: "Dashboard",
    hint: "All your numbers on one page",
    icon: LayoutDashboard,
    // Without exact matching, the index path is a prefix of every project
    // route and the Dashboard item would render active everywhere.
    activeOptions: { exact: true, includeSearch: false },
  },
  {
    to: "/p/$projectId/keywords" as const,
    tone: "sky",
    label: "Keyword Research",
    hint: "Find what people type into Google",
    icon: Search,
  },
  {
    to: "/p/$projectId/saved" as const,
    tone: "amber",
    label: "Saved Keywords",
    hint: "Searches you want to remember",
    icon: Bookmark,
  },
  {
    to: "/p/$projectId/rank-tracking" as const,
    tone: "emerald",
    label: "Rank Tracking",
    hint: "Follow your place on Google over time",
    icon: TrendingUp,
  },
  {
    to: "/p/$projectId/local-seo" as const,
    tone: "rose",
    label: "Local SEO",
    hint: "Your place on Google Maps",
    icon: MapPin,
  },
  {
    to: "/p/$projectId/search-performance" as const,
    tone: "green",
    label: "Google keywords",
    hint: "Searches that already bring you visitors",
    icon: GoogleGlyphMuted,
  },
  {
    to: "/p/$projectId/domain" as const,
    tone: "teal",
    label: "Domain Overview",
    hint: "Look up any website",
    icon: Globe,
  },
  {
    to: "/p/$projectId/backlinks" as const,
    tone: "amber",
    label: "Backlinks",
    hint: "Websites that link to you",
    icon: Link2,
  },
  {
    to: "/p/$projectId/audit" as const,
    tone: "blue",
    label: "Site Audit",
    hint: "Detailed technical check for experts",
    icon: ClipboardCheck,
  },
  {
    to: "/p/$projectId/ai-visibility" as const,
    tone: "cyan",
    label: "Prompt Tracking",
    hint: "Follow what AI answers about you",
    icon: ChartLine,
    activeOptions: { exact: true, includeSearch: false },
  },
  {
    to: "/p/$projectId/ai-visibility/research" as const,
    tone: "sky",
    label: "Prompt Research",
    hint: "Find questions people ask AI",
    icon: Search,
  },
  {
    to: "/p/$projectId/prompt-explorer" as const,
    tone: "teal",
    label: "Prompt Explorer",
    hint: "See how AI answers a question",
    icon: MessageSquare,
  },
  {
    to: "/p/$projectId/reports" as const,
    tone: "teal",
    label: "Reports",
    hint: "Share your results with a link",
    icon: FileText,
  },
  {
    to: "/p/$projectId/context" as const,
    tone: "orange",
    label: "Context",
    hint: "What AI helpers know about your business",
    icon: Brain,
  },
] as const;

// Project-independent. Rendered inside the project "AI Tools" group when a project
// is selected, and on its own (connectNavGroup) when none is.
const aiNavItem = linkOptions({
  to: "/ai" as const,
  tone: "blue",
  label: "Agent setup",
  hint: "Connect ChatGPT or Claude",
  icon: Bot,
});

// Shown only when no project is selected; with a project, Agent setup lives in
// the "AI Tools" group below.
export const connectNavGroup = {
  label: "AI Tools",
  items: [aiNavItem],
};

function getProjectNavItems(projectId: string) {
  return linkOptions(
    projectNavItems.map((item) => ({
      ...item,
      params: { projectId },
      search: {},
    })),
  );
}

// Grouped by scope: "My Site" is the project's own domain (tracked data),
// "Research" is point-at-anything lookup tools. "Your website" is the simple
// set a non-expert needs; every other group is `advanced` and hidden from the
// sidebar until the user asks for advanced tools.
export function getProjectNavGroups(projectId: string) {
  const all = getProjectNavItems(projectId);
  const byPath = (path: (typeof projectNavItems)[number]["to"]) =>
    all.find((i) => i.to === path)!;

  return [
    {
      label: "Your website",
      advanced: false,
      items: [
        byPath("/p/$projectId/agency"),
        byPath("/p/$projectId/checkup"),
        byPath("/p/$projectId/competitors"),
        byPath("/p/$projectId/reports"),
      ],
    },
    {
      label: "Overview",
      advanced: true,
      items: [byPath("/p/$projectId")],
    },
    {
      label: "Research",
      advanced: true,
      items: [
        byPath("/p/$projectId/keywords"),
        byPath("/p/$projectId/domain"),
        byPath("/p/$projectId/backlinks"),
      ],
    },
    {
      label: "AI Visibility",
      advanced: true,
      items: [
        byPath("/p/$projectId/ai-visibility/research"),
        byPath("/p/$projectId/prompt-explorer"),
        byPath("/p/$projectId/ai-visibility"),
      ],
    },
    {
      label: "My Site",
      advanced: true,
      items: [
        byPath("/p/$projectId/search-performance"),
        byPath("/p/$projectId/rank-tracking"),
        byPath("/p/$projectId/local-seo"),
        byPath("/p/$projectId/saved"),
        byPath("/p/$projectId/audit"),
      ],
    },
    {
      label: "AI Tools",
      advanced: true,
      items: [byPath("/p/$projectId/context"), aiNavItem],
    },
  ];
}

export const dataforseoHelpLinkOptions = linkOptions({
  to: "/help/dataforseo-api-key",
});

/** Pastel icon chips for the sidebar, one colour per tool. No purple. */
export const NAV_TONE_CLASSES = {
  blue: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300",
  sky: "bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300",
  cyan: "bg-cyan-50 text-cyan-700 dark:bg-cyan-500/15 dark:text-cyan-300",
  teal: "bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300",
  green: "bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300",
  emerald:
    "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  amber: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  orange:
    "bg-orange-50 text-orange-600 dark:bg-orange-500/15 dark:text-orange-300",
  rose: "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300",
} as const;

export type NavTone = keyof typeof NAV_TONE_CLASSES;
