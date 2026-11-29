import type { AgencyRunView } from "@/serverFunctions/agency";

type BadgeVariant =
  | "info"
  | "warning"
  | "success"
  | "destructive"
  | "secondary";

/** What a person needs to know about a run, in plain words. */
export function runStatusLabel(run: Pick<AgencyRunView, "status" | "stage">): {
  label: string;
  variant: BadgeVariant;
} {
  switch (run.status) {
    case "planning":
      return { label: "Planning", variant: "info" };
    case "awaiting_external":
      return { label: "Crawling the site", variant: "info" };
    case "running":
      return { label: "Checking findings", variant: "info" };
    case "awaiting_approval":
      return { label: "Waiting for your approval", variant: "warning" };
    case "completed":
      return run.stage === "rejected"
        ? { label: "Rejected", variant: "secondary" }
        : { label: "Approved", variant: "success" };
    case "failed":
      return { label: "Failed", variant: "destructive" };
  }
}

export function isRunActive(status: AgencyRunView["status"]): boolean {
  return (
    status === "planning" ||
    status === "awaiting_external" ||
    status === "running"
  );
}

export const TASK_LABELS: Record<string, string> = {
  site_audit: "Crawl the site",
  competitor_analysis: "Check the page title and description",
  striking_distance: "Find searches just off page one",
  blog_generation: "Write the blog post",
  quality_review: "Check every finding against the crawl",
  director_review: "Summarise and recommend",
};
