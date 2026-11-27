import { ExternalLink } from "lucide-react";
import { googleSerpUrl } from "@/shared/google-serp-url";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/client/components/ui/tooltip";

export function KeywordSerpLink({
  keyword,
  market,
  className,
}: {
  keyword: string;
  market?: {
    locationCode?: number;
    languageCode?: string;
    locationName?: string | null;
  };
  className?: string;
}) {
  const url = googleSerpUrl(keyword, market);

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className={
              className ??
              "inline-flex items-center justify-center size-6 rounded p-1 text-muted-foreground/60 hover:text-primary hover:bg-muted/80 transition-colors cursor-pointer shrink-0"
            }
            aria-label={`Open live Google SERP for "${keyword}"`}
          >
            <ExternalLink className="size-3.5" />
          </a>
        }
      />
      <TooltipContent>
        Open live Google search for &quot;{keyword}&quot; in a new tab
      </TooltipContent>
    </Tooltip>
  );
}
