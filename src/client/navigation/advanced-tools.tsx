import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

/**
 * Simple mode: a non-expert sees only "Your website" in the sidebar. The
 * expert tools stay one click away and the choice is remembered. Opening an
 * advanced page directly (a link, a bookmark) shows them, so nobody lands on a
 * page whose menu entry is hidden.
 */
const STORAGE_KEY = "openseo:show-advanced-tools";

function readStored(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function useAdvancedTools(onAdvancedPage: boolean) {
  const [stored, setStored] = useState(readStored);
  const show = stored || onAdvancedPage;
  const toggle = () => {
    const next = !show;
    try {
      localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
    } catch {
      // Storage blocked: the choice lasts until reload.
    }
    setStored(next);
  };
  return { show, toggle, forced: onAdvancedPage && !stored };
}

export function AdvancedToolsToggle({
  show,
  forced,
  onToggle,
}: {
  show: boolean;
  forced: boolean;
  onToggle: () => void;
}) {
  if (forced) return null;
  const Icon = show ? ChevronUp : ChevronDown;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={show}
      className="mx-3 my-2 inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs text-sidebar-foreground/70 transition-colors duration-150 hover:bg-sidebar-accent hover:text-sidebar-foreground"
    >
      <Icon className="size-3.5" />
      {show ? "Hide advanced tools" : "Show advanced tools"}
    </button>
  );
}
