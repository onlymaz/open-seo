import { useState } from "react";
import { ChevronDown, ChevronRight, Clock, UserRound, Wrench } from "lucide-react";
import { Button } from "@/client/components/ui/button";
import { plainHeadline, plainIssue } from "@/shared/checkup";
import type { CheckupIssueView } from "@/serverFunctions/checkup";

const TONE: Record<string, { card: string; text: string; label: string }> = {
  critical: {
    card: "bg-destructive/10 border-destructive/20",
    text: "text-destructive",
    label: "Fix first",
  },
  warning: {
    card: "bg-warning/15 border-warning/30",
    text: "text-warning-foreground dark:text-warning",
    label: "Worth fixing",
  },
  info: {
    card: "bg-info/10 border-info/20",
    text: "text-info",
    label: "Small improvement",
  },
};

export function CheckupIssueCard({ issue }: { issue: CheckupIssueView }) {
  const [open, setOpen] = useState(false);
  const plain = plainIssue(issue.issueType);
  const tone = TONE[issue.severity] ?? TONE.info;
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <li className={`rounded-2xl border p-4 ${tone.card}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <p className={`text-xs font-medium uppercase tracking-wide ${tone.text}`}>
            {tone.label}
          </p>
          <h3 className="text-base font-semibold text-foreground">
            {plainHeadline(issue.issueType, issue.count)}
          </h3>
        </div>
        {plain ? (
          <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3.5" />
              {plain.minutes <= 1 ? "1 min" : `about ${plain.minutes} min`}
            </span>
            <span className="inline-flex items-center gap-1">
              <UserRound className="size-3.5" />
              {plain.owner === "web-developer"
                ? "Ask your web developer"
                : "You can do this"}
            </span>
          </div>
        ) : null}
      </div>

      {plain ? (
        <p className="mt-2 text-sm text-foreground/80">{plain.why}</p>
      ) : null}

      <Button
        variant="outline"
        size="sm"
        className="mt-3 rounded-full bg-background"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <Wrench className="size-3.5" />
        {open ? "Hide the steps" : "Show me how"}
        <Chevron className="size-3.5" />
      </Button>

      {open ? (
        <div className="mt-3 space-y-3 rounded-xl bg-background p-4 text-sm">
          {plain ? (
            <ol className="list-decimal space-y-1 pl-5">
              {plain.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          ) : null}
          {issue.samplePages.length > 0 ? (
            <div>
              <p className="mb-1 font-medium">
                {issue.count > issue.samplePages.length
                  ? `Example pages (${issue.samplePages.length} of ${issue.count})`
                  : "Pages to fix"}
              </p>
              <ul className="space-y-0.5">
                {issue.samplePages.map((url) => (
                  <li key={url} className="truncate">
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-primary underline-offset-4 hover:underline"
                    >
                      {url}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Done? Click Check again at the top to confirm it&apos;s fixed.
          </p>
        </div>
      ) : null}
    </li>
  );
}
