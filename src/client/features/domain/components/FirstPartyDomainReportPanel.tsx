import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileCode2,
  Globe,
  Info,
  Search,
  TrendingUp,
} from "lucide-react";
import { Alert, AlertDescription } from "@/client/components/ui/alert";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/client/components/ui/card";
import type { FirstPartyDomainReport } from "@/server/features/domain/services/freeDomainReport";
import { AUDIT_ISSUE_TYPES } from "@/shared/audit-issues";
import {
  RESEARCH_SCOPE_LABELS,
  type ResearchScope,
} from "@/shared/researchScope";

type Props = {
  projectId: string;
  displayTarget: string;
  scope: ResearchScope;
  report: FirstPartyDomainReport;
};

export function FirstPartyDomainReportPanel({
  projectId,
  displayTarget,
  scope,
  report,
}: Props) {
  return (
    <div className="space-y-4">
      <Alert variant="info">
        <Info className="size-4" />
        <AlertDescription className="text-foreground">
          <strong>Free live check:</strong> read just now from{" "}
          <code>{report.origin}</code>. Search traffic and keywords for any
          website need paid search data. For your own site,{" "}
          <Link
            to="/p/$projectId/search-performance"
            params={{ projectId }}
            className="font-medium underline underline-offset-2"
          >
            Google keywords
          </Link>{" "}
          shows your real numbers for free.
        </AlertDescription>
      </Alert>

      <Card className="gap-0 overflow-hidden border border-border bg-card py-0 shadow-xs dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <div className="flex size-8 items-center justify-center rounded-lg bg-secondary text-foreground">
              <Globe className="size-4" />
            </div>
            <h2 className="font-mono text-lg font-medium tracking-tight text-foreground break-all">
              {displayTarget}
            </h2>
            <Badge variant="outline">{RESEARCH_SCOPE_LABELS[scope]}</Badge>
            <Badge variant="secondary">Free live check</Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={
                <Link
                  to="/p/$projectId/backlinks"
                  params={{ projectId }}
                  search={{ target: displayTarget }}
                />
              }
            >
              View Backlinks
            </Button>
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<Link to="/p/$projectId/audit" params={{ projectId }} />}
            >
              Run Site Audit
            </Button>
          </div>
        </div>

        <div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Home page
              </span>
              {report.statusCode && report.statusCode < 400 ? (
                <CheckCircle2 className="size-4 text-success" />
              ) : (
                <AlertTriangle className="size-4 text-destructive" />
              )}
            </div>
            <p className="mt-2 text-2xl font-medium tracking-tight tabular-nums">
              {report.statusCode === null
                ? "Not reachable"
                : report.statusCode < 400
                  ? "Online"
                  : `Error ${report.statusCode}`}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {report.responseTimeMs != null
                ? `Answered in ${(report.responseTimeMs / 1000).toFixed(1)} seconds`
                : (report.pageError ?? "Unreachable")}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Pages in the sitemap
              </span>
              <FileCode2 className="size-4 text-muted-foreground" />
            </div>
            <p className="mt-2 text-2xl font-medium tracking-tight tabular-nums">
              {report.sitemap.present ? report.sitemap.locCount : 0}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {report.sitemap.present
                ? report.sitemap.sitemapType === "sitemapindex"
                  ? "It lists other sitemaps, counted here"
                  : "The list of pages it gives to Google"
                : "We didn't find a sitemap"}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Home page problems
              </span>
              <AlertTriangle className="size-4 text-muted-foreground" />
            </div>
            <p className="mt-2 text-2xl font-medium tracking-tight tabular-nums">
              {report.issues.length}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {report.wordCount.toLocaleString()} words · {report.internalLinks}{" "}
              internal / {report.externalLinks} external links
            </p>
          </div>

          <div className="rounded-xl border border-border bg-muted/40 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Visits from Google
              </span>
              <TrendingUp className="size-4 text-muted-foreground" />
            </div>
            <p className="mt-2 text-2xl font-medium tracking-tight text-muted-foreground">
              Not measured
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Needs paid search data
            </p>
          </div>

          <div className="rounded-xl border border-border bg-muted/40 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Google keywords
              </span>
              <Search className="size-4 text-muted-foreground" />
            </div>
            <p className="mt-2 text-2xl font-medium tracking-tight text-muted-foreground">
              Not measured
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Needs paid search data
            </p>
          </div>

          <div className="rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                Search engine access
              </span>
              {report.robotsTxt.present ? (
                <CheckCircle2 className="size-4 text-success" />
              ) : (
                <AlertTriangle className="size-4 text-muted-foreground" />
              )}
            </div>
            <p className="mt-2 text-2xl font-medium tracking-tight">
              {report.robotsTxt.present
                ? report.robotsTxt.targetAllowed
                  ? "Allowed"
                  : "Blocked"
                : "No rules"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {report.robotsTxt.present
                ? "What its robots.txt file says about the home page"
                : "No robots.txt file, so everything may be read"}
            </p>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              What the home page tells Google
            </CardTitle>
            <CardDescription className="text-xs">
              Read from <code>{report.url}</code>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <dl className="grid gap-2 text-xs sm:grid-cols-[150px_1fr]">
              <dt className="text-muted-foreground">
                Title ({report.titleLength} chars)
              </dt>
              <dd className="font-medium break-words">{report.title ?? "—"}</dd>
              <dt className="text-muted-foreground">
                Description ({report.metaDescriptionLength} chars)
              </dt>
              <dd className="break-words">{report.metaDescription ?? "—"}</dd>
              <dt className="text-muted-foreground">
                Main headings ({report.h1s.length})
              </dt>
              <dd className="break-words">
                {report.h1s.length > 0 ? report.h1s.join(" | ") : "—"}
              </dd>
              <dt className="text-muted-foreground">Main address</dt>
              <dd className="font-mono break-all">{report.canonical ?? "—"}</dd>
              <dt className="text-muted-foreground">Structured data</dt>
              <dd>
                {report.hasStructuredData
                  ? "Yes, extra details for Google"
                  : "None found"}
              </dd>
              <dt className="text-muted-foreground">Images</dt>
              <dd>
                {report.imagesTotal} images, {report.imagesMissingAlt} without a
                description
              </dd>
            </dl>
            {report.issues.length > 0 ? (
              <div className="space-y-1.5 border-t border-border pt-3">
                <p className="text-xs font-medium text-muted-foreground">
                  What to fix on the home page
                </p>
                <ul className="space-y-3">
                  {report.issues.map(({ code, severity }) => (
                    <li key={code}>
                      <p className="flex flex-wrap items-center gap-2 font-medium">
                        {AUDIT_ISSUE_TYPES[code].title}
                        {severity === "critical" ? (
                          <Badge variant="destructive">Important</Badge>
                        ) : null}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {AUDIT_ISSUE_TYPES[code].howToFix}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">
              Pages from the sitemap ({report.sitemap.sampleUrls.length}
              {report.sitemap.locCount > report.sitemap.sampleUrls.length
                ? ` of ${report.sitemap.locCount}`
                : ""}
              )
            </CardTitle>
            <CardDescription className="text-xs break-all">
              Source: <code>{report.sitemap.url}</code>
            </CardDescription>
          </CardHeader>
          <CardContent>
            {report.sitemap.sampleUrls.length === 0 ? (
              <p className="text-xs text-muted-foreground">No pages found.</p>
            ) : (
              <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1 text-xs">
                {report.sitemap.sampleUrls.map((url) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-2 rounded-md border border-border px-2.5 py-1.5 font-mono hover:bg-muted"
                  >
                    <span className="truncate">{url}</span>
                    <ExternalLink className="size-3 shrink-0 text-muted-foreground" />
                  </a>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
