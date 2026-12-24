import { Link, type LinkProps } from "@tanstack/react-router";
import {
  HeartPulse,
  Link2,
  Search,
  Sparkles,
  type LucideIcon,
} from "lucide-react";

/** Marks a card about data that comes from the paid search data provider. */
export function LiveSearchDataBadge() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-xs font-medium text-accent-foreground">
      <Sparkles className="size-3.5" />
      Live search data
    </span>
  );
}

/** The tools that work without the paid search data provider. */
export function FreeToolCards({ projectId }: { projectId: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <FreeToolCard
        icon={HeartPulse}
        tone="bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300"
        title="Website check-up"
        description="A health score and a fix list for your site."
        link={{ to: "/p/$projectId/checkup", params: { projectId } }}
      />
      <FreeToolCard
        icon={Search}
        tone="bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
        title="Your Google keywords"
        description="Clicks and positions from Google Search Console."
        link={{
          to: "/p/$projectId/search-performance",
          params: { projectId },
        }}
      />
      <FreeToolCard
        icon={Link2}
        tone="bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
        title="Backlinks"
        description="Import the links Bing and your own lists know about."
        link={{ to: "/p/$projectId/backlinks", params: { projectId } }}
      />
    </div>
  );
}

function FreeToolCard({
  icon: Icon,
  tone,
  title,
  description,
  link,
}: {
  icon: LucideIcon;
  tone: string;
  title: string;
  description: string;
  link: LinkProps;
}) {
  return (
    <Link
      {...link}
      className={`group flex flex-col gap-2 rounded-xl p-4 transition-transform hover:-translate-y-0.5 ${tone}`}
    >
      <Icon className="size-5" />
      <span className="text-sm font-semibold">{title}</span>
      <span className="text-xs leading-relaxed opacity-80">{description}</span>
    </Link>
  );
}
