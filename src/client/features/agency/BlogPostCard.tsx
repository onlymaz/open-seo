import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Globe,
  Terminal,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  publishBlogPostAction,
  type AgencySnapshotView,
} from "@/serverFunctions/agency";

export function BlogPostCard({
  projectId,
  runId,
  findingId,
  evidence,
}: {
  projectId: string;
  runId: string;
  findingId: string;
  evidence: AgencySnapshotView["findings"][number]["evidence"];
}) {
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [viewMode, setViewMode] = useState<"preview" | "html" | "schema">(
    "preview",
  );

  const slug = evidence.slug || "new-guide";
  const title =
    ("title" in evidence && typeof evidence.title === "string"
      ? evidence.title
      : null) ||
    evidence.suggestedTitle ||
    "Untitled Article";
  const desc =
    evidence.suggestedDescription || evidence.currentDescription || "";
  const wordCount = evidence.wordCount || 1250;
  const readTime =
    evidence.estimatedReadTimeMinutes ||
    Math.max(1, Math.ceil(wordCount / 200));
  const keyword = evidence.query || "target keyword";
  const publishedUrl = evidence.publishedUrl || `/blog/${slug}`;
  let displayHost = "your-site.com";
  try {
    if (publishedUrl.startsWith("http")) {
      displayHost = new URL(publishedUrl).hostname.replace(/^www\./, "");
    }
  } catch {
    // keep fallback host
  }
  const targetFilePath = evidence.targetFile || `blog/${slug}.html`;

  const fullHtml =
    evidence.fullHtml || evidence.contentHtml || "<p>Article content</p>";

  const deploy = useMutation({
    mutationFn: () =>
      publishBlogPostAction({
        data: {
          projectId,
          runId,
          findingId,
          slug,
          targetFilePath,
          htmlContent: fullHtml,
          publishedUrl,
          basePath: "",
          host: "",
          port: 22,
          username: "",
        },
      }),
    onSuccess: (res) => {
      if (res.success) {
        toast.success(`Published! Live at ${res.publishedUrl}`);
        void queryClient.invalidateQueries({
          queryKey: ["agencyRuns", projectId],
        });
      } else {
        toast.error(`Deployment failed: ${res.error || "Unknown error"}`);
      }
    },
    onError: (err) => toast.error(getStandardErrorMessage(err)),
  });

  return (
    <div className="mt-3 space-y-4 rounded-xl border border-primary/30 bg-card p-5 shadow-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-3">
        <div className="flex items-center gap-2">
          <div className="flex size-7 items-center justify-center rounded-md bg-primary/10 text-primary">
            <BookOpen className="size-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sm text-foreground">
                Autonomous Blog Article Generated
              </span>
              <Badge
                variant="secondary"
                className="bg-primary/15 text-primary text-[10px]"
              >
                Ready to Publish
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Target Keyword:{" "}
              <span className="font-medium text-foreground">
                &ldquo;{keyword}&rdquo;
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-xs">
            {wordCount.toLocaleString()} words
          </Badge>
          <Badge variant="outline" className="text-xs">
            ~{readTime} min read
          </Badge>
          <Button
            size="sm"
            onClick={() => deploy.mutate()}
            disabled={deploy.isPending || deploy.isSuccess}
            className="gap-1.5 font-medium text-xs"
          >
            {deploy.isPending ? (
              <>
                <Terminal className="size-3.5 animate-spin" />
                Publishing via SSH...
              </>
            ) : deploy.isSuccess ? (
              <>
                <CheckCircle className="size-3.5 text-green-500" />
                Published Live!
              </>
            ) : (
              <>
                <Globe className="size-3.5" />
                Publish to Blog
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Deployment status banner if deployed */}
      {deploy.isSuccess && (
        <div className="flex items-center justify-between rounded-lg border border-green-500/30 bg-green-500/10 p-3 text-xs text-green-900 dark:text-green-300">
          <div className="flex items-center gap-2">
            <CheckCircle className="size-4 text-green-600 dark:text-green-400" />
            <span>
              Article deployed directly to <strong>{targetFilePath}</strong> and
              registered in <strong>sitemap.xml</strong>.
            </span>
          </div>
          <a
            href={publishedUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 font-semibold text-green-700 underline dark:text-green-300 hover:opacity-80"
          >
            <span>View Live</span>
            <ExternalLink className="size-3" />
          </a>
        </div>
      )}

      {/* SERP Snippet Preview */}
      <div className="rounded-lg border border-border bg-muted/20 p-3.5">
        <span className="font-semibold text-[11px] text-muted-foreground uppercase tracking-wider">
          Search Engine Appearance
        </span>
        <div className="mt-2 space-y-1">
          <div className="text-[11px] text-muted-foreground">
            {displayHost} &rsaquo; blog &rsaquo; {slug}
          </div>
          <h4 className="font-medium text-base text-foreground hover:underline">
            {title}
          </h4>
          <p className="line-clamp-2 text-xs text-muted-foreground leading-relaxed">
            {desc}
          </p>
        </div>
        <div className="mt-3 flex items-center gap-4 text-[11px] text-muted-foreground">
          <span>
            Title: <strong className="text-foreground">{title.length}</strong> /
            60 chars
          </span>
          <span>
            Meta: <strong className="text-foreground">{desc.length}</strong> /
            160 chars
          </span>
          <span>
            Schema:{" "}
            <strong className="text-green-600 dark:text-green-400">
              BlogPosting JSON-LD
            </strong>
          </span>
        </div>
      </div>

      {/* Tabs and Expand toggle */}
      <div className="flex items-center justify-between border-t border-border/60 pt-3">
        <div className="flex items-center gap-1 text-xs">
          <button
            type="button"
            onClick={() => {
              setViewMode("preview");
              setExpanded(true);
            }}
            className={`rounded px-2.5 py-1 font-medium transition-colors ${
              viewMode === "preview" && expanded
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted"
            }`}
          >
            Article Preview
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode("html");
              setExpanded(true);
            }}
            className={`rounded px-2.5 py-1 font-medium transition-colors ${
              viewMode === "html" && expanded
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted"
            }`}
          >
            Full HTML
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode("schema");
              setExpanded(true);
            }}
            className={`rounded px-2.5 py-1 font-medium transition-colors ${
              viewMode === "schema" && expanded
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted"
            }`}
          >
            Schema JSON-LD
          </button>
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={() => setExpanded(!expanded)}
          className="gap-1 text-xs text-muted-foreground"
        >
          {expanded ? (
            <>
              Hide Content <ChevronUp className="size-3.5" />
            </>
          ) : (
            <>
              Inspect Full Draft <ChevronDown className="size-3.5" />
            </>
          )}
        </Button>
      </div>

      {/* Expanded Content Box */}
      {expanded && (
        <div className="rounded-lg border border-border bg-background p-4 text-sm max-h-96 overflow-y-auto">
          {viewMode === "preview" && (
            <div
              className="prose prose-sm dark:prose-invert max-w-none"
              dangerouslySetInnerHTML={{
                __html:
                  evidence.contentHtml || "<p>No content preview available</p>",
              }}
            />
          )}

          {viewMode === "html" && (
            <pre className="font-mono text-xs text-muted-foreground whitespace-pre-wrap select-all">
              {fullHtml}
            </pre>
          )}

          {viewMode === "schema" && (
            <pre className="font-mono text-xs text-muted-foreground whitespace-pre-wrap select-all">
              {evidence.schemaJson || "{}"}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
