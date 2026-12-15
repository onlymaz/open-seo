import { Link, useMatchRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ChevronDown, ChevronLeft } from "lucide-react";
import { SidebarTrigger } from "@/client/components/ui/sidebar";
import { TAB_PATHS } from "./MobileTabBar";

/**
 * The phone's title bar. On a tab it names the website you are working on (tap
 * to change it); on any other page it is the way back to More. The page's own
 * large title sits below, as in iOS.
 */
export function MobileNavBar({
  projectId,
  site,
  showDrawer,
  children,
}: {
  projectId: string | null;
  site: string;
  /** Pages whose own list lives in the side drawer still need to open it. */
  showDrawer: boolean;
  /** The account button. */
  children: ReactNode;
}) {
  const matchRoute = useMatchRoute();
  const onTab = TAB_PATHS.some((to) => matchRoute({ to, fuzzy: true }));

  return (
    <header className="z-20 flex h-12 shrink-0 items-center justify-between gap-3 bg-background/90 px-4 backdrop-blur-xl md:hidden">
      <div className="flex min-w-0 items-center">
        {showDrawer ? (
          <SidebarTrigger aria-label="Open menu" className="-ml-2 size-11" />
        ) : null}
        {projectId && !onTab ? (
          <Link
            to="/p/$projectId/more"
            params={{ projectId }}
            className="-ml-2 flex h-11 items-center pr-3 text-[17px] text-primary active:opacity-50"
          >
            <ChevronLeft className="size-7" strokeWidth={2.2} aria-hidden />
            More
          </Link>
        ) : (
          <Link
            to="/projects"
            aria-label={`${site}. Change website`}
            className="flex h-11 min-w-0 items-center gap-1 text-[15px] font-semibold active:opacity-50"
          >
            <span className="truncate">{site}</span>
            <ChevronDown
              className="size-4 shrink-0 text-muted-foreground"
              aria-hidden
            />
          </Link>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </header>
  );
}
