/* eslint-disable max-lines, max-lines-per-function -- one comparison table with its filters, columns and data states */
import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  ExternalLink,
  Minus,
  Search,
  Sparkles,
  Target,
} from "lucide-react";
import { toast } from "sonner";
import { SectionHeader } from "@/client/components/PageHeader";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/client/components/ui/alert";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import { Card } from "@/client/components/ui/card";
import { Input } from "@/client/components/ui/input";
import { Skeleton } from "@/client/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/client/components/ui/table";
import { getCompetitorRankingComparison } from "@/serverFunctions/competitors";
import { cn } from "cn";

import { sort } from "remeda";
type ComparisonResponse = Awaited<
  ReturnType<typeof getCompetitorRankingComparison>
>;
type ComparisonRow = ComparisonResponse["rows"][number];
type RankEntry = NonNullable<ComparisonRow["yourRank"]>;
type FilterTab = "all" | "gap" | "losing" | "winning";

const SOURCE_LABELS: Record<RankEntry["source"], string> = {
  serp: "Live SERP",
  rank_tracking: "Rank Tracker",
  domain_keywords: "Ranked Keywords",
  gsc: "Search Console",
  saved: "Saved Keyword",
};

function formatRankBadgeClass(position: number | null | undefined): string {
  if (position == null) {
    return "border-border text-muted-foreground bg-muted/40";
  }
  if (position <= 3) {
    return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  }
  if (position <= 10) {
    return "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300";
  }
  if (position <= 20) {
    return "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300";
  }
  return "border-border text-foreground bg-muted/60";
}

function formatCompactUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    const path = `${parsed.pathname}${parsed.search}`;
    return path === "/" ? parsed.hostname : path;
  } catch {
    return rawUrl;
  }
}

function RankCell({
  entry,
  domain,
}: {
  entry: RankEntry | null | undefined;
  domain?: string;
}) {
  if (!entry || entry.position == null) {
    const hint =
      entry?.source === "serp"
        ? "Not in top 30"
        : domain
          ? "No data yet"
          : "Unranked";
    return <span className="text-xs text-muted-foreground">{hint}</span>;
  }

  const compactUrl = formatCompactUrl(entry.url);

  return (
    <div className="flex flex-col items-end gap-0.5">
      <div className="flex items-center gap-1.5">
        <Badge
          variant="outline"
          className={cn(
            "font-mono text-xs font-semibold tabular-nums",
            formatRankBadgeClass(entry.position),
          )}
        >
          #{entry.position}
        </Badge>
        <span className="text-[10px] text-muted-foreground">
          {SOURCE_LABELS[entry.source]}
        </span>
      </div>
      {compactUrl && entry.url ? (
        <a
          href={entry.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex max-w-[180px] items-center gap-1 truncate text-[11px] text-muted-foreground hover:text-foreground hover:underline"
          title={entry.url}
        >
          <span className="truncate">{compactUrl}</span>
          <ExternalLink className="size-2.5 shrink-0" />
        </a>
      ) : entry.clicks != null ? (
        <span className="text-[11px] text-muted-foreground">
          {entry.clicks.toLocaleString()} clicks ·{" "}
          {(entry.impressions ?? 0).toLocaleString()} impr
        </span>
      ) : null}
    </div>
  );
}

function ComparisonStatusBadge({ row }: { row: ComparisonRow }) {
  if (row.status === "winning") {
    return (
      <Badge
        variant="outline"
        className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
      >
        <ArrowUpRight className="mr-1 size-3" />
        {row.positionDelta != null
          ? `Ahead by +${row.positionDelta}`
          : "Only you rank"}
      </Badge>
    );
  }
  if (row.status === "losing") {
    return (
      <Badge
        variant="outline"
        className="border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300"
      >
        <ArrowDownRight className="mr-1 size-3" />
        Behind by {Math.abs(row.positionDelta ?? 0)}
      </Badge>
    );
  }
  if (row.status === "gap") {
    return (
      <Badge
        variant="outline"
        className="border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
      >
        <Target className="mr-1 size-3" />
        Gap · Rival #{row.bestCompetitor?.position}
      </Badge>
    );
  }
  if (row.status === "tied") {
    return (
      <Badge variant="outline" className="text-muted-foreground">
        <Minus className="mr-1 size-3" />
        Tied at #{row.yourRank?.position}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-muted-foreground">
      Needs SERP check
    </Badge>
  );
}

export function CompetitorKeywordRankingsSection({
  projectId,
  yourDomain,
  competitors,
}: {
  projectId: string;
  yourDomain: string | null;
  competitors: string[];
}) {
  const queryClient = useQueryClient();
  const [filterTab, setFilterTab] = useState<FilterTab>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [keywordInput, setKeywordInput] = useState("");
  const [extraKeywords, setExtraKeywords] = useState<string[]>([]);

  const sortedCompetitors = useMemo(
    () => sort(competitors, (a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    [competitors],
  );

  const queryKey = useMemo(
    () =>
      [
        "competitors",
        "keyword-rankings",
        projectId,
        yourDomain ?? "",
        sortedCompetitors.join(","),
        extraKeywords.join(","),
      ] as const,
    [extraKeywords, projectId, sortedCompetitors, yourDomain],
  );

  const comparisonQuery = useQuery({
    queryKey,
    queryFn: () =>
      getCompetitorRankingComparison({
        data: {
          projectId,
          competitors: sortedCompetitors,
          extraKeywords,
        },
      }),
    staleTime: 2 * 60_000,
    retry: false,
  });

  const liveSerpMutation = useMutation({
    mutationFn: (keyword: string) =>
      getCompetitorRankingComparison({
        data: {
          projectId,
          competitors: sortedCompetitors,
          extraKeywords: Array.from(new Set([...extraKeywords, keyword])),
          liveSerpKeywords: [keyword],
        },
      }),
    onSuccess: (updated, checkedKeyword) => {
      setExtraKeywords((prev) =>
        prev.includes(checkedKeyword) ? prev : [...prev, checkedKeyword],
      );
      queryClient.setQueryData(
        [
          "competitors",
          "keyword-rankings",
          projectId,
          yourDomain ?? "",
          sortedCompetitors.join(","),
          Array.from(new Set([...extraKeywords, checkedKeyword])).join(","),
        ],
        updated,
      );
      if (
        updated.summary.providerNotice &&
        !updated.summary.liveDataAvailable
      ) {
        toast.info(
          "Keyword added using local data; live SERP credits are needed for competitor SERP positions.",
        );
      } else {
        toast.success(`Checked Google SERP positions for "${checkedKeyword}".`);
      }
    },
    onError: () => {
      toast.error("Could not run SERP comparison right now.");
    },
  });

  const handleCheckKeyword = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = keywordInput.trim().toLowerCase();
    if (!cleaned) return;
    setKeywordInput("");
    liveSerpMutation.mutate(cleaned);
  };

  const data = comparisonQuery.data;
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const summary = data?.summary;
  const displayedCompetitors = sortedCompetitors.slice(0, 3);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return rows.filter((row) => {
      if (q && !row.keyword.toLowerCase().includes(q)) return false;
      if (filterTab === "gap") return row.status === "gap";
      if (filterTab === "losing") return row.status === "losing";
      if (filterTab === "winning") return row.status === "winning";
      return true;
    });
  }, [filterTab, rows, searchTerm]);

  return (
    <section className="space-y-4">
      <SectionHeader
        title="Where My Website Ranks vs Competitors"
        hint="Compares keyword positions from your Rank Tracker, Google Search Console, Ranked Keywords, and live SERP snapshots."
      />

      {summary?.providerNotice ? (
        <Alert>
          <AlertCircle className="size-4" />
          <AlertTitle>Showing local & cached ranking data</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{summary.providerNotice}</span>
            <Link
              to="/settings/providers"
              className="font-medium text-foreground underline underline-offset-2"
            >
              Manage API key
            </Link>
            <Link
              to="/plans"
              className="font-medium text-foreground underline underline-offset-2"
            >
              Workspace credits
            </Link>
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Compared Keywords</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">
            {summary?.totalKeywords ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {summary
              ? `${summary.rankTrackingKeywordCount} tracked · ${
                  summary.gscConnected ? "GSC connected" : "GSC not connected"
                }`
              : "Loading sources..."}
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-xs text-muted-foreground">You Rank Higher</p>
          <p className="mt-1 text-2xl font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
            {summary?.winningCount ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Keywords where your site beats rivals
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Competitor Leads</p>
          <p className="mt-1 text-2xl font-semibold text-rose-600 tabular-nums dark:text-rose-400">
            {summary?.losingCount ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Shared keywords where rivals outrank you
          </p>
        </Card>

        <Card className="p-4">
          <p className="text-xs text-muted-foreground">Keyword Gaps</p>
          <p className="mt-1 text-2xl font-semibold text-amber-600 tabular-nums dark:text-amber-400">
            {summary?.gapCount ?? 0}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Rivals rank here and your site doesn&apos;t yet
          </p>
        </Card>
      </div>

      <Card className="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "All", count: rows.length },
                {
                  id: "gap",
                  label: "Competitor Gaps",
                  count: summary?.gapCount ?? 0,
                },
                {
                  id: "losing",
                  label: "Competitor Leads",
                  count: summary?.losingCount ?? 0,
                },
                {
                  id: "winning",
                  label: "You Lead",
                  count: summary?.winningCount ?? 0,
                },
              ] as const
            ).map((tab) => (
              <Button
                key={tab.id}
                type="button"
                size="xs"
                variant={filterTab === tab.id ? "default" : "outline"}
                onClick={() => setFilterTab(tab.id)}
              >
                {tab.label}
                <span className="ml-1.5 font-mono text-[11px] opacity-80">
                  {tab.count}
                </span>
              </Button>
            ))}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter keywords..."
                className="h-8 w-full pl-8 text-xs sm:w-48"
              />
            </div>

            <form
              onSubmit={handleCheckKeyword}
              className="flex items-center gap-2"
            >
              <Input
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                placeholder="Compare keyword on SERP..."
                className="h-8 w-full text-xs sm:w-56"
              />
              <Button
                type="submit"
                size="xs"
                disabled={liveSerpMutation.isPending || !keywordInput.trim()}
              >
                <Sparkles className="mr-1 size-3" />
                {liveSerpMutation.isPending ? "Checking..." : "Check SERP"}
              </Button>
            </form>
          </div>
        </div>
      </Card>

      {comparisonQuery.isLoading ? (
        <Skeleton className="h-72 w-full rounded-xl" />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Keyword</TableHead>
                  <TableHead className="text-right">Volume</TableHead>
                  <TableHead className="text-right">
                    Your Site
                    {yourDomain ? (
                      <span className="block font-normal text-[11px] text-muted-foreground">
                        {yourDomain}
                      </span>
                    ) : null}
                  </TableHead>
                  {displayedCompetitors.map((comp) => (
                    <TableHead key={comp} className="text-right">
                      {comp}
                    </TableHead>
                  ))}
                  {sortedCompetitors.length === 0 ? (
                    <TableHead className="text-right">
                      Best Competitor
                    </TableHead>
                  ) : null}
                  <TableHead className="text-right">Position Gap</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRows.slice(0, 100).map((row) => (
                  <TableRow key={row.keyword}>
                    <TableCell>
                      <div className="flex flex-col gap-0.5">
                        <span className="font-medium text-foreground">
                          {row.keyword}
                        </span>
                        {row.topSerpDomains.length > 0 ? (
                          <span className="text-[11px] text-muted-foreground">
                            Top SERP:{" "}
                            {row.topSerpDomains
                              .map((top) => `#${top.rank} ${top.domain}`)
                              .join(" · ")}
                          </span>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs">
                      {row.searchVolume != null
                        ? row.searchVolume.toLocaleString()
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <RankCell
                        entry={row.yourRank}
                        domain={yourDomain ?? undefined}
                      />
                    </TableCell>
                    {displayedCompetitors.map((comp) => (
                      <TableCell key={comp} className="text-right">
                        <RankCell
                          entry={row.competitorRanks[comp]}
                          domain={comp}
                        />
                      </TableCell>
                    ))}
                    {sortedCompetitors.length === 0 ? (
                      <TableCell className="text-right text-xs text-muted-foreground">
                        Add competitor above
                      </TableCell>
                    ) : null}
                    <TableCell className="text-right">
                      <ComparisonStatusBadge row={row} />
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={liveSerpMutation.isPending}
                        onClick={() => liveSerpMutation.mutate(row.keyword)}
                      >
                        <BarChart3 className="mr-1 size-3" />
                        Check SERP
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {filteredRows.length === 0 ? (
            <div className="border-t border-border/60 px-6 py-8 text-center text-sm text-muted-foreground">
              {rows.length === 0 ? (
                <span>
                  No keywords found yet. Add keywords in{" "}
                  <Link
                    to="/p/$projectId/rank-tracking"
                    params={{ projectId }}
                    className="font-medium text-foreground underline underline-offset-2"
                  >
                    Rank Tracking
                  </Link>{" "}
                  or enter any keyword in{" "}
                  <strong>Compare keyword on SERP</strong> above to benchmark
                  rankings head-to-head.
                </span>
              ) : (
                "No keywords match the selected filter."
              )}
            </div>
          ) : null}
        </Card>
      )}
    </section>
  );
}
