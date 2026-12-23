import { Badge } from "@/client/components/ui/badge";
import { getBacklinkSourceMeta } from "./backlinksPageUtils";

export function BacklinkSourceBadge({
  sourceId,
  confidence,
}: {
  sourceId?: string;
  confidence?: "high" | "medium" | "low";
}) {
  const meta = getBacklinkSourceMeta(sourceId, confidence);
  if (!meta) return null;

  if (meta.tone === "verified") {
    return (
      <Badge
        variant="outline"
        title={meta.title}
        className="border-emerald-500/40 bg-emerald-500/10 text-[10px] font-medium text-emerald-700 dark:text-emerald-400"
      >
        {meta.label}
      </Badge>
    );
  }

  return (
    <Badge
      variant={meta.tone}
      title={meta.title}
      className="text-[10px] font-medium"
    >
      {meta.label}
    </Badge>
  );
}
