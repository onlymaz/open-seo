import { Link } from "@tanstack/react-router";
import { Bot, Ellipsis, FileText, HeartPulse, Search } from "lucide-react";

// The five places a phone user needs, like an iOS tab bar. Everything else is
// one tap away under More.
const TABS = [
  { to: "/p/$projectId/checkup", label: "Check-up", icon: HeartPulse },
  { to: "/p/$projectId/agency", label: "Assistant", icon: Bot },
  { to: "/p/$projectId/search-performance", label: "Google", icon: Search },
  { to: "/p/$projectId/reports", label: "Reports", icon: FileText },
  { to: "/p/$projectId/more", label: "More", icon: Ellipsis },
] as const;

export const TAB_PATHS = TABS.map((tab) => tab.to);

export function MobileTabBar({ projectId }: { projectId: string }) {
  return (
    <nav
      aria-label="Main"
      className="z-20 shrink-0 border-t border-border/70 bg-card/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
    >
      <ul className="flex h-[52px]">
        {TABS.map(({ to, label, icon: Icon }) => (
          <li key={to} className="flex-1">
            <Link
              to={to}
              params={{ projectId }}
              className="flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-transform active:scale-95"
              activeProps={{ className: "text-primary" }}
              inactiveProps={{ className: "text-muted-foreground" }}
            >
              <Icon className="size-6" strokeWidth={1.9} aria-hidden />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
