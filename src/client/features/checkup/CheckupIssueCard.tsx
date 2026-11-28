import { useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Bot,
  ChevronDown,
  ChevronRight,
  Clock,
  UserRound,
  Wrench,
} from "lucide-react";
import { Button } from "@/client/components/ui/button";
import { plainHeadline, plainIssue } from "@/shared/checkup";
import type { CheckupIssueView } from "@/serverFunctions/checkup";

const TONE: Record<
  string,
  {
    card: string;
    badge: string;
    text: string;
    label: string;
    borderAccent: string;
  }
> = {
  critical: {
    card: "bg-destructive/8 border-destructive/30 hover:border-destructive/50",
    badge: "bg-destructive/15 text-destructive border border-destructive/30",
    text: "text-destructive",
    label: "Critical Blocker",
    borderAccent: "border-l-4 border-l-destructive",
  },
  warning: {
    card: "bg-warning/8 border-warning/25 hover:border-warning/45",
    badge:
      "bg-warning/15 text-warning-foreground dark:text-warning border border-warning/30",
    text: "text-warning-foreground dark:text-warning",
    label: "Recommended Optimization",
    borderAccent: "border-l-4 border-l-warning",
  },
  info: {
    card: "bg-info/8 border-info/20 hover:border-info/40",
    badge: "bg-info/15 text-info border border-info/30",
    text: "text-info",
    label: "Performance Polish",
    borderAccent: "border-l-4 border-l-info",
  },
};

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
  const Chevron = open ? ChevronDown : ChevronRight;

  return (
    <li
      className={`rounded-xl border p-4 transition-colors duration-150 ${tone.card} ${tone.borderAccent}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <span
            className={`inline-block rounded-md px-2 py-0.5 text-xs font-medium ${tone.badge}`}
          >
            {tone.label}
          </span>
          <h3 className="text-base font-medium text-foreground">
            {plainHeadline(issue.issueType, issue.count)}
          </h3>
        </div>
        {plain ? (
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1 font-medium rounded-md bg-accent/40 px-2 py-0.5 border border-border/50">
              <Clock className="size-3 text-primary" />
              {plain.minutes <= 1 ? "1 min" : `~${plain.minutes} min fix`}
            </span>
            <span className="inline-flex items-center gap-1 font-medium rounded-md bg-accent/40 px-2 py-0.5 border border-border/50">
              <UserRound className="size-3 text-primary" />
              {plain.owner === "web-developer"
                ? "Developer required"
                : "No-code fix"}
            </span>
          </div>
        ) : null}
      </div>

      {plain ? (
        <p className="mt-2 text-sm text-foreground/80 leading-relaxed">
          {plain.why}
        </p>
      ) : null}

      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        {projectId ? (
          <Link to="/p/$projectId/agency" params={{ projectId }}>
            <Button
              size="sm"
              className="rounded-lg bg-primary text-primary-foreground text-xs font-semibold shadow-xs hover:bg-primary/90"
            >
              <Bot className="size-3.5 mr-1.5" />
              Auto-Fix with AI Agent
            </Button>
          </Link>
        ) : null}

        <Button
          variant="outline"
          size="sm"
          className="rounded-lg bg-background/80 border-border/80 text-xs hover:bg-accent/60"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          <Wrench className="size-3.5 mr-1" />
          {open ? "Hide manual steps" : "View manual steps"}
          <Chevron className="size-3.5 ml-1" />
        </Button>
      </div>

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
