import { useState } from "react";
import { Brain, CheckCircle2, ShieldCheck, Sparkles } from "lucide-react";
import { Badge } from "@/client/components/ui/badge";
import type { AgentDeliberationResult } from "@/server/agency/types";

export function AgentDeliberationCard({
  deliberation,
  onSelectAngle,
}: {
  deliberation?: AgentDeliberationResult | null;
  onSelectAngle?: (title: string, description: string) => void;
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);

  if (
    !deliberation ||
    !deliberation.angles ||
    deliberation.angles.length === 0
  ) {
    return null;
  }

  const handleSelect = (idx: number) => {
    setSelectedIdx(idx);
    const angle = deliberation.angles[idx];
    if (angle && onSelectAngle) {
      onSelectAngle(angle.title, angle.description);
    }
  };

  return (
    <div className="space-y-3.5 rounded-lg border border-border/80 bg-card/60 p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
        <div className="flex items-center gap-2">
          <Brain className="size-4 text-foreground" />
          <h4 className="font-semibold text-xs tracking-wider uppercase text-foreground">
            Multi-Agent Cognitive Deliberation
          </h4>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-[10px] bg-background">
            {deliberation.provider === "gemini"
              ? "Gemini 3.1 Flash (Neural Engine)"
              : "Autonomous Heuristic Reasoning"}
          </Badge>
          <Badge className="bg-foreground text-background text-[10px] gap-1 font-medium">
            <ShieldCheck className="size-3" />
            Auditor Score: {deliberation.auditorScore}/100
          </Badge>
        </div>
      </div>

      {/* Intent Analysis */}
      <div className="space-y-1 text-xs">
        <span className="font-semibold text-muted-foreground flex items-center gap-1.5">
          <Sparkles className="size-3.5 text-foreground/70" />
          Search Intent Perception:
        </span>
        <p className="rounded-md border border-border/50 bg-background/60 p-2.5 text-muted-foreground italic leading-relaxed">
          &ldquo;{deliberation.intentAnalysis}&rdquo;
        </p>
      </div>

      {/* 3 Formulated Strategic Angles */}
      <div className="space-y-2">
        <span className="font-semibold text-xs text-muted-foreground">
          Strategist Agent Formulated Angles (Select to Apply):
        </span>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
          {deliberation.angles.map((angle, idx) => {
            const isSelected = selectedIdx === idx;
            return (
              <button
                type="button"
                key={angle.angleName}
                onClick={() => handleSelect(idx)}
                className={`relative flex flex-col justify-between rounded-lg border p-3 text-left transition-all cursor-pointer ${
                  isSelected
                    ? "border-foreground bg-accent/40 ring-1 ring-foreground/20 shadow-xs"
                    : "border-border/80 bg-card/40 hover:border-border hover:bg-accent/20"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="font-semibold text-xs text-foreground">
                      {angle.angleName}
                    </span>
                    {isSelected ? (
                      <span className="flex items-center gap-1 font-semibold text-[10px] text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="size-3" />
                        Active
                      </span>
                    ) : null}
                  </div>
                  <p className="font-medium text-xs text-foreground line-clamp-2 mb-1">
                    {angle.title}
                  </p>
                  <p className="text-[11px] text-muted-foreground line-clamp-2">
                    {angle.description}
                  </p>
                </div>

                <div className="mt-2.5 pt-2 border-t border-border/40 text-[10px] text-muted-foreground">
                  <span className="font-semibold text-foreground/80">
                    CTR Rationale:{" "}
                  </span>
                  {angle.rationale}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Adversarial Auditor Critique */}
      {deliberation.auditorFeedback ? (
        <div className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 p-2.5 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
          <div>
            <span className="font-semibold text-foreground">
              Quality Auditor Verdict:{" "}
            </span>
            <span>{deliberation.auditorFeedback}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
