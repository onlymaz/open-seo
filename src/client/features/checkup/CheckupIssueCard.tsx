import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Bot, ChevronDown } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/client/components/ui/button";
import { plainIssue } from "@/shared/checkup";
import { plainHeadline } from "@/shared/checkup-headline";
import type { CheckupIssueView } from "@/serverFunctions/checkup";

const TONE: Record<string, { card: string; badge: string; label: string }> = {
  critical: {
    card: "border-destructive/25 bg-destructive/6",
    badge: "bg-destructive/15 text-destructive",
    label: "Fix first",
  },
  warning: {
    card: "border-warning/25 bg-warning/8",
    badge: "bg-warning/20 text-warning-foreground dark:text-warning",
    label: "Worth fixing",
  },
  info: {
    card: "border-info/20 bg-info/6",
    badge: "bg-info/15 text-info",
    label: "Nice to have",
  },
};

/** The assistant writes page titles and descriptions, and nothing else. */
export function aiCanHelp(issueType: string) {
  return /title|meta-description/.test(issueType);
}

/** One problem: what it is, why it matters, and the steps when asked for. */
export function CheckupIssueCard({
  issue,
  projectId,
}: {
  issue: CheckupIssueView;
  projectId?: string;
}) {
  const [open, setOpen] = useState(false);
  const plain = plainIssue(issue.issueType);
  const tone = TONE[issue.severity] ?? TONE.info;

  return (
    <li className={cn("rounded-2xl border p-5", tone.card)}>
      <span
        className={cn(
          "inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold",
          tone.badge,
        )}
      >
        {tone.label}
      </span>
      <h3 className="mt-2 text-lg leading-snug font-semibold text-foreground">
        {plainHeadline(issue.issueType, issue.count)}
      </h3>
      {plain ? (
        <>
          <p className="mt-1 text-[15px] leading-relaxed text-foreground/80">
            {plain.why}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            About {plain.minutes} {plain.minutes === 1 ? "minute" : "minutes"} ·{" "}
            {plain.owner === "web-developer"
              ? "Ask your web developer"
              : "You can do this yourself"}
          </p>
        </>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2 max-sm:*:w-full">
        <Button
          variant="outline"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          {open ? "Hide the steps" : "Show me how to fix it"}
          <ChevronDown
            className={cn("transition-transform", open && "rotate-180")}
          />
        </Button>
        {projectId && aiCanHelp(issue.issueType) ? (
          <Button
            nativeButton={false}
            render={<Link to="/p/$projectId/agency" params={{ projectId }} />}
          >
            <Bot />
            Let AI write it
          </Button>
        ) : null}
      </div>

      {open ? (
        <div className="mt-3 space-y-3 rounded-xl bg-card p-4 text-[15px]">
          {plain ? (
            <ol className="list-decimal space-y-2 pl-5">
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
          <p className="text-muted-foreground">
            Done? Tap “Check again” at the top to make sure it&apos;s fixed.
          </p>
        </div>
      ) : null}
    </li>
  );
}
