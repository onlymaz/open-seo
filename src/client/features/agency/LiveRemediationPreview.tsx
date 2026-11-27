import { Sparkles } from "lucide-react";
import { Badge } from "@/client/components/ui/badge";
import type { AgencySnapshotView } from "@/serverFunctions/agency";

export function LiveRemediationPreview({
  evidence,
}: {
  evidence: AgencySnapshotView["findings"][number]["evidence"];
}) {
  const currentTitle =
    evidence.currentTitle ||
    "Original Page Title";
  const suggestedTitle =
    evidence.suggestedTitle ||
    "Optimized Page Title for Search Intent";
  const currentDesc =
    evidence.currentDescription ||
    "Current meta description sampled from the crawled page.";
  const suggestedDesc =
    evidence.suggestedDescription ||
    "Improved meta description aligned with target search intent and click-through clarity.";
  const pageUrl = evidence.page ?? "https://example.com/";

  let displayDomain = "example.com";
  try {
    displayDomain = new URL(pageUrl).hostname;
  } catch {
    // fallback
  }

  return (
    <div className="mt-3 space-y-4 rounded-lg border border-primary/25 bg-muted/20 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" />
          <span className="font-semibold text-xs tracking-wider text-primary uppercase">
            Live Remediation Preview
          </span>
        </div>
        {evidence.query ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>
              Target Query:{" "}
              <span className="font-medium text-foreground">
                &ldquo;{evidence.query}&rdquo;
              </span>
            </span>
            {evidence.position !== null ? (
              <Badge variant="outline" className="text-[10px]">
                Pos {evidence.position.toFixed(1)}
              </Badge>
            ) : null}
            {evidence.impressions !== null ? (
              <Badge variant="secondary" className="text-[10px]">
                {evidence.impressions.toLocaleString()} imp
              </Badge>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Before & After Title */}
      <div className="space-y-1.5">
        <div className="font-medium text-xs text-muted-foreground">
          Title Tag Optimization
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          <div className="rounded-md border border-border bg-card p-3 text-xs">
            <div className="mb-1.5 flex items-center justify-between text-muted-foreground">
              <span className="font-medium">Original Title</span>
              <span className="text-[11px]">{currentTitle.length} chars</span>
            </div>
            <p className="line-clamp-2 text-muted-foreground">{currentTitle}</p>
          </div>
          <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-xs">
            <div className="mb-1.5 flex items-center justify-between text-primary">
              <span className="font-semibold">Optimized Title</span>
              <span className="font-medium text-[11px]">
                {suggestedTitle.length} chars (Target &le; 60)
              </span>
            </div>
            <p className="line-clamp-2 font-medium text-foreground">
              {suggestedTitle}
            </p>
          </div>
        </div>
      </div>

      {/* Before & After Meta Description */}
      <div className="space-y-1.5">
        <div className="font-medium text-xs text-muted-foreground">
          Meta Description Optimization
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          <div className="rounded-md border border-border bg-card p-3 text-xs">
            <div className="mb-1.5 flex items-center justify-between text-muted-foreground">
              <span className="font-medium">Original Description</span>
              <span className="text-[11px]">{currentDesc.length} chars</span>
            </div>
            <p className="line-clamp-3 text-muted-foreground">{currentDesc}</p>
          </div>
          <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-xs">
            <div className="mb-1.5 flex items-center justify-between text-primary">
              <span className="font-semibold">Optimized Description</span>
              <span className="font-medium text-[11px]">
                {suggestedDesc.length} chars (Target &le; 160)
              </span>
            </div>
            <p className="line-clamp-3 font-medium text-foreground">
              {suggestedDesc}
            </p>
          </div>
        </div>
      </div>

      {/* Google SERP Snippet Preview Card */}
      <div className="space-y-1.5 pt-1">
        <div className="font-medium text-xs text-muted-foreground">
          Google SERP Snippet Preview
        </div>
        <div className="rounded-lg border border-border bg-card p-4 shadow-sm">
          <div className="flex items-center gap-2 text-xs">
            <div className="flex size-4.5 items-center justify-center rounded-full bg-muted text-[10px] font-bold text-muted-foreground">
              G
            </div>
            <div className="flex flex-col overflow-hidden">
              <span className="font-medium text-[#202124] dark:text-[#dadce0]">
                {displayDomain}
              </span>
              <span className="max-w-md truncate text-[11px] text-[#4d5156] dark:text-[#bdc1c6]">
                {pageUrl}
              </span>
            </div>
          </div>
          <h4 className="mt-1 cursor-pointer font-normal text-base leading-snug text-[#1a0dab] hover:underline dark:text-[#8ab4f8]">
            {suggestedTitle || currentTitle}
          </h4>
          <p className="mt-1 text-xs leading-relaxed text-[#4d5156] dark:text-[#bdc1c6]">
            {suggestedDesc || currentDesc}
          </p>
        </div>
      </div>
    </div>
  );
}
