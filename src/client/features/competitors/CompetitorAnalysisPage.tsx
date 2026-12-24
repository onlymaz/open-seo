/* eslint-disable max-lines, max-lines-per-function -- the competitor page and its sections */
import { useMemo, useState, type FormEvent } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Bot,
  ExternalLink,
  Globe,
  Link2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Swords,
  Trash2,
  Trophy,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader, SectionHeader } from "@/client/components/PageHeader";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/client/components/ui/alert";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/client/components/ui/card";
import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { Skeleton } from "@/client/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/client/components/ui/table";
import {
  projectContextQueryKey,
  useContextUpdate,
} from "@/client/features/projects/project-context/shared";
import { useProject } from "@/client/features/projects/useProjectMarket";
import { getBacklinksOverview } from "@/serverFunctions/backlinks";
import { getDomainOverview } from "@/serverFunctions/domain";
import { getProjectContext } from "@/serverFunctions/projectContext";
import { CompetitorKeywordRankingsSection } from "@/client/features/competitors/CompetitorKeywordRankingsSection";
import { cn } from "cn";

function normalizeCompetitorInput(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  try {
    const withProto = /^[a-z]+:\/\//.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const host = new URL(withProto).hostname.replace(/^www\./, "");
    if (!host.includes(".") || /\s/.test(host)) return null;
    return host;
  } catch {
    return null;
  }
}

function formatNum(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return value.toLocaleString();
}

export function CompetitorAnalysisPage({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const project = useProject(projectId);
  const yourDomain = normalizeCompetitorInput(project?.domain ?? "");

  const contextQuery = useQuery({
    queryKey: projectContextQueryKey(projectId),
    queryFn: () => getProjectContext({ data: { projectId } }),
  });

  const updateContext = useContextUpdate(projectId);
  const [domainInput, setDomainInput] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [notesInput, setNotesInput] = useState("");

  const savedCompetitors = useMemo(
    () => contextQuery.data?.competitors ?? [],
    [contextQuery.data?.competitors],
  );

  const benchmarkDomains = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{
      domain: string;
      label: string;
      notes: string;
      isSelf: boolean;
    }> = [];

    if (yourDomain) {
      seen.add(yourDomain);
      list.push({
        domain: yourDomain,
        label: project?.brandName || project?.name || "Your Site",
        notes: "Active project",
        isSelf: true,
      });
    }

    for (const comp of savedCompetitors) {
      const normalized = normalizeCompetitorInput(comp.domain) ?? comp.domain;
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      list.push({
        domain: normalized,
        label: comp.name || "",
        notes: comp.notes || "",
        isSelf: false,
      });
    }

    return list;
  }, [project?.brandName, project?.name, savedCompetitors, yourDomain]);

  const backlinksQueries = useQueries({
    queries: benchmarkDomains.map((entry) => ({
      queryKey: ["competitors", "backlinks", projectId, entry.domain] as const,
      queryFn: () =>
        getBacklinksOverview({
          data: { projectId, target: entry.domain, scope: "domain" },
        }),
      staleTime: 5 * 60_000,
      retry: false,
    })),
  });

  const domainQueries = useQueries({
    queries: benchmarkDomains.map((entry) => ({
      queryKey: ["competitors", "domain", projectId, entry.domain] as const,
      queryFn: async () => {
        try {
          return await getDomainOverview({
            data: { projectId, domain: entry.domain, scope: "domain" },
          });
        } catch {
          // Graceful fallback when DataForSEO credits/keys are unavailable.
          return null;
        }
      },
      staleTime: 5 * 60_000,
      retry: false,
    })),
  });

  const isRefreshing =
    backlinksQueries.some((q) => q.isFetching) ||
    domainQueries.some((q) => q.isFetching);

  const handleRefreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ["competitors", "backlinks", projectId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["competitors", "domain", projectId],
      }),
      queryClient.invalidateQueries({
        queryKey: ["competitors", "keyword-rankings", projectId],
      }),
    ]);
    toast.success("Refreshing competitor benchmarks.");
  };

  const handleAddCompetitor = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeCompetitorInput(domainInput);
    if (!cleaned) {
      toast.error("Enter a valid competitor domain such as ahrefs.com");
      return;
    }
    if (cleaned === yourDomain) {
      toast.error("That is already your active project domain.");
      return;
    }
    if (
      savedCompetitors.some(
        (c) =>
          (normalizeCompetitorInput(c.domain) ?? c.domain.toLowerCase()) ===
          cleaned,
      )
    ) {
      toast.error(`${cleaned} is already in your competitor list.`);
      return;
    }

    updateContext.mutate(
      [
        {
          addCompetitors: [
            {
              domain: cleaned,
              name: nameInput.trim(),
              notes: notesInput.trim(),
            },
          ],
        },
      ],
      {
        onSuccess: () => {
          setDomainInput("");
          setNameInput("");
          setNotesInput("");
          toast.success(`Added ${cleaned} to Competitor Analysis.`);
        },
      },
    );
  };

  const rows = benchmarkDomains.map((entry, idx) => {
    const bl = backlinksQueries[idx];
    const dom = domainQueries[idx];
    const blData = bl?.data;
    const domData = dom?.data;
    return {
      ...entry,
      loading: Boolean(bl?.isLoading || dom?.isLoading),
      rank: blData?.summary.rank ?? null,
      backlinks: blData?.summary.backlinks ?? null,
      referringDomains: blData?.summary.referringDomains ?? null,
      spamScore: blData?.summary.backlinksSpamScore ?? null,
      sourceMode: blData?.sourceMode ?? null,
      organicTraffic: domData?.hasData ? domData.organicTraffic : null,
      organicKeywords: domData?.hasData ? domData.organicKeywords : null,
    };
  });

  const selfRow = rows.find((r) => r.isSelf) ?? null;
  const competitorRows = rows.filter((r) => !r.isSelf);

  const topAuthority = rows.reduce<(typeof rows)[number] | null>(
    (best, cur) =>
      cur.rank !== null && (best === null || (best.rank ?? -1) < cur.rank)
        ? cur
        : best,
    null,
  );
  const topRefDomains = rows.reduce<(typeof rows)[number] | null>(
    (best, cur) =>
      cur.referringDomains !== null &&
      (best === null || (best.referringDomains ?? -1) < cur.referringDomains)
        ? cur
        : best,
    null,
  );
  const topCompetitorRefDomains = competitorRows.reduce<number>(
    (max, r) => Math.max(max, r.referringDomains ?? 0),
    0,
  );
  const refDomainDelta =
    selfRow?.referringDomains !== null &&
    selfRow?.referringDomains !== undefined
      ? selfRow.referringDomains - topCompetitorRefDomains
      : null;

  return (
    <div className="h-full overflow-auto px-4 py-4 pb-24 md:px-6 md:py-6 md:pb-8">
      <div className="mx-auto max-w-7xl space-y-8">
        <PageHeader
          title="Competitor Analysis"
          description="Add websites like yours and see who is stronger on Google, and where."
          actions={
            savedCompetitors.length === 0 ? null : (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleRefreshAll()}
                  disabled={isRefreshing || benchmarkDomains.length === 0}
                >
                  <RefreshCw
                    className={cn(
                      "mr-1.5 size-3.5",
                      isRefreshing && "animate-spin",
                    )}
                  />
                  {isRefreshing ? "Comparing…" : "Compare now"}
                </Button>
                <Button
                  nativeButton={false}
                  size="sm"
                  render={
                    <Link to="/p/$projectId/agency" params={{ projectId }} />
                  }
                >
                  <Bot className="mr-1.5 size-3.5" />
                  Ask the AI assistant
                </Button>
              </div>
            )
          }
        />

        {!yourDomain ? (
          <Alert>
            <ShieldAlert className="size-4" />
            <AlertTitle>Tell us your website first</AlertTitle>
            <AlertDescription>
              Add your website&apos;s address in{" "}
              <Link
                to="/p/$projectId/settings"
                params={{ projectId }}
                className="font-medium underline underline-offset-2"
              >
                Project settings
              </Link>{" "}
              so we can compare you with others.
            </AlertDescription>
          </Alert>
        ) : null}

        {savedCompetitors.length === 0 ? null : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center justify-between text-xs">
                  Competitors
                  <Swords className="size-4 text-muted-foreground" />
                </CardDescription>
                <CardTitle className="text-2xl">
                  {savedCompetitors.length}
                </CardTitle>
              </CardHeader>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center justify-between text-xs">
                  Strongest website (0–100)
                  <Trophy className="size-4 text-muted-foreground" />
                </CardDescription>
                <CardTitle className="truncate text-lg">
                  {topAuthority
                    ? `${topAuthority.domain} (${topAuthority.rank})`
                    : "—"}
                </CardTitle>
              </CardHeader>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center justify-between text-xs">
                  Most websites linking to it
                  <Link2 className="size-4 text-muted-foreground" />
                </CardDescription>
                <CardTitle className="truncate text-lg">
                  {topRefDomains
                    ? `${topRefDomains.domain} (${formatNum(topRefDomains.referringDomains)})`
                    : "—"}
                </CardTitle>
              </CardHeader>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardDescription className="flex items-center justify-between text-xs">
                  You, compared with the leader
                  <Globe className="size-4 text-muted-foreground" />
                </CardDescription>
                <CardTitle className="text-lg">
                  {competitorRows.length === 0 || refDomainDelta === null
                    ? "Add a competitor"
                    : refDomainDelta >= 0
                      ? `Ahead by +${refDomainDelta.toLocaleString()}`
                      : `${Math.abs(refDomainDelta).toLocaleString()} websites behind`}
                </CardTitle>
              </CardHeader>
            </Card>
          </div>
        )}

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Plus className="size-4 text-muted-foreground" />
              Add a competitor
            </CardTitle>
            <CardDescription>
              Type the address of a website you compete with.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
              onSubmit={handleAddCompetitor}
            >
              <div className="space-y-1">
                <Label htmlFor="comp-domain" className="text-xs">
                  Their website
                </Label>
                <Input
                  id="comp-domain"
                  placeholder="competitor.com"
                  value={domainInput}
                  onChange={(e) => setDomainInput(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="comp-name" className="text-xs">
                  Their name (optional)
                </Label>
                <Input
                  id="comp-name"
                  placeholder="e.g. Acme"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="comp-notes" className="text-xs">
                  Notes (optional)
                </Label>
                <Input
                  id="comp-notes"
                  placeholder="e.g. the shop across town"
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                />
              </div>
              <div className="flex items-end">
                <Button
                  type="submit"
                  className="w-full"
                  disabled={updateContext.isPending || !domainInput.trim()}
                >
                  {updateContext.isPending ? "Adding..." : "Add & Compare"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {savedCompetitors.length === 0 ? null : (
          <CompetitorKeywordRankingsSection
            projectId={projectId}
            yourDomain={yourDomain}
            competitors={competitorRows.map((row) => row.domain)}
          />
        )}

        <section className="space-y-3">
          <SectionHeader
            title="Side by side"
            hint="Strength is a 0–100 score. Visitor and keyword numbers need paid search data. For your own site, Google keywords shows them for free."
          />

          {contextQuery.isLoading ? (
            <Skeleton className="h-56 w-full rounded-xl" />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Website</TableHead>
                      <TableHead className="text-right">Strength</TableHead>
                      <TableHead className="text-right">
                        Websites linking
                      </TableHead>
                      <TableHead className="text-right">Links</TableHead>
                      <TableHead className="text-right">Spam Score</TableHead>
                      <TableHead className="text-right">
                        Organic Traffic
                      </TableHead>
                      <TableHead className="text-right">Keywords</TableHead>
                      <TableHead className="text-right">Explore</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((row) => (
                      <TableRow
                        key={row.domain}
                        className={row.isSelf ? "bg-accent/35" : undefined}
                      >
                        <TableCell>
                          <div className="flex flex-col gap-0.5">
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-foreground">
                                {row.domain}
                              </span>
                              {row.isSelf ? (
                                <Badge
                                  variant="secondary"
                                  className="text-[10px]"
                                >
                                  YOU
                                </Badge>
                              ) : null}
                              {row.sourceMode === "free" ||
                              row.sourceMode === "stale_cache" ? (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] text-muted-foreground"
                                >
                                  Free Mode
                                </Badge>
                              ) : null}
                            </div>
                            {row.label || row.notes ? (
                              <span className="text-xs text-muted-foreground">
                                {[row.label, row.notes]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          {row.loading ? "…" : formatNum(row.rank)}
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          {row.loading ? "…" : formatNum(row.referringDomains)}
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          {row.loading ? "…" : formatNum(row.backlinks)}
                        </TableCell>
                        <TableCell className="text-right">
                          {row.loading ? (
                            "…"
                          ) : row.spamScore !== null ? (
                            <Badge
                              variant="outline"
                              className={cn(
                                "font-mono text-xs",
                                row.spamScore >= 30
                                  ? "border-destructive/40 text-destructive"
                                  : row.spamScore >= 15
                                    ? "border-amber-500/40 text-amber-600 dark:text-amber-400"
                                    : "border-emerald-500/40 text-emerald-600 dark:text-emerald-400",
                              )}
                            >
                              {row.spamScore}
                            </Badge>
                          ) : (
                            "—"
                          )}
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          {row.loading ? "…" : formatNum(row.organicTraffic)}
                        </TableCell>
                        <TableCell className="text-right font-mono">
                          {row.loading ? "…" : formatNum(row.organicKeywords)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              nativeButton={false}
                              size="xs"
                              variant="outline"
                              render={
                                <Link
                                  to="/p/$projectId/backlinks"
                                  params={{ projectId }}
                                  search={{ target: row.domain }}
                                />
                              }
                            >
                              Backlinks
                              <ExternalLink className="ml-1 size-3" />
                            </Button>
                            <Button
                              nativeButton={false}
                              size="xs"
                              variant="outline"
                              render={
                                <Link
                                  to="/p/$projectId/domain"
                                  params={{ projectId }}
                                  search={{ domain: row.domain }}
                                />
                              }
                            >
                              Keywords
                            </Button>
                            {!row.isSelf ? (
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                aria-label={`Remove ${row.domain}`}
                                className="text-muted-foreground hover:text-destructive"
                                disabled={updateContext.isPending}
                                onClick={() =>
                                  updateContext.mutate(
                                    [{ removeCompetitors: [row.domain] }],
                                    {
                                      onSuccess: () =>
                                        toast.success(
                                          `Removed ${row.domain} from competitors.`,
                                        ),
                                    },
                                  )
                                }
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {competitorRows.length === 0 ? (
                <div className="border-t border-border/60 px-6 py-8 text-center text-sm text-muted-foreground">
                  No competitors added yet. Enter a rival domain above (such as{" "}
                  <code>ahrefs.com</code> or a direct niche competitor) to
                  compare authority, backlinks, and keywords side by side.
                </div>
              ) : null}
            </Card>
          )}
        </section>
      </div>
    </div>
  );
}
