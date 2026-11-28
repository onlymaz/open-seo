import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Info, RefreshCw, Upload } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/client/components/ui/alert";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { Spinner } from "@/client/components/ui/spinner";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  importFreeBacklinksCsv,
  reverifyFreeBacklinks,
  verifyFreeBacklinkUrl,
} from "@/serverFunctions/backlinks";
import { BingImportControl } from "./BingImportControl";
import type { BacklinksOverviewData } from "./backlinksPageTypes";

import { backlinkQueueFileSchema } from "@/shared/backlink-queue";
function normalizeHost(raw: string): string {
  try {
    const withScheme = raw.includes("://") ? raw : `https://${raw}`;
    return new URL(withScheme).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return (
      raw
        .toLowerCase()
        .replace(/^www\./, "")
        .split("/")[0] ?? ""
    );
  }
}

/**
 * Interactive toolbar for Free Backlinks Mode (live HTML `<a href>` verification,
 * public-index discovery, and Ahrefs Webmaster Tools / GSC CSV imports) when
 * paid DataForSEO credits are depleted or when checking custom links for free.
 */
export function FreeBacklinksBar({
  projectId,
  target,
  overviewData,
  loadedUrls,
  rowsLoaded,
}: {
  projectId: string;
  target: string;
  overviewData: BacklinksOverviewData;
  loadedUrls: string[];
  rowsLoaded: boolean;
}) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const syncedHostsRef = useRef(new Set<string>());
  const loadedUrlsRef = useRef<string[]>(loadedUrls);
  loadedUrlsRef.current = loadedUrls;
  const [sourceUrl, setSourceUrl] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isReverifying, setIsReverifying] = useState(false);

  const isFreeFallback =
    overviewData.sourceMode === "free" ||
    overviewData.sourceMode === "stale_cache";

  useEffect(() => {
    if (!isFreeFallback || !rowsLoaded) return;
    const targetHost = normalizeHost(target);
    if (!targetHost || syncedHostsRef.current.has(targetHost)) return;
    syncedHostsRef.current.add(targetHost);

    void (async () => {
      try {
        const res = await fetch("/api/local/backlink-queue");
        if (!res.ok) return;
        const parsedQueue = backlinkQueueFileSchema.safeParse(await res.json());
        if (!parsedQueue.success) return;
        const queue = parsedQueue.data;
        const queueHost = queue.site?.url ? normalizeHost(queue.site.url) : "";
        if (
          !queueHost ||
          (!targetHost.endsWith(queueHost) && !queueHost.endsWith(targetHost))
        ) {
          return;
        }
        const existing = new Set(loadedUrlsRef.current);
        const toVerify: string[] = [];
        for (const h of queue.history ?? []) {
          if (h.backlink_url && !existing.has(h.backlink_url)) {
            toVerify.push(h.backlink_url);
          }
        }
        for (const d of queue.directories ?? []) {
          if (d.status === "live" && d.live_url && !existing.has(d.live_url)) {
            toVerify.push(d.live_url);
          }
        }
        if (toVerify.length === 0) return;

        let verifiedAny = false;
        for (const url of toVerify.slice(0, 5)) {
          await verifyFreeBacklinkUrl({
            data: { projectId, target, sourceUrl: url },
          })
            .then(() => {
              verifiedAny = true;
            })
            .catch(() => undefined);
        }
        if (verifiedAny) {
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ["backlinksOverview"] }),
            queryClient.invalidateQueries({ queryKey: ["backlinksRows"] }),
            queryClient.invalidateQueries({
              queryKey: ["backlinksReferringDomains"],
            }),
            queryClient.invalidateQueries({ queryKey: ["backlinksTopPages"] }),
          ]);
        }
      } catch {
        // Silently ignore when local queue endpoint is unavailable
      }
    })();
  }, [isFreeFallback, projectId, queryClient, rowsLoaded, target]);

  if (!isFreeFallback) return null;

  const invalidateBacklinks = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["backlinksOverview"] }),
      queryClient.invalidateQueries({ queryKey: ["backlinksRows"] }),
      queryClient.invalidateQueries({
        queryKey: ["backlinksReferringDomains"],
      }),
      queryClient.invalidateQueries({ queryKey: ["backlinksTopPages"] }),
    ]);
  };

  const handleVerifyUrl = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = sourceUrl.trim();
    if (!trimmed) return;
    setIsVerifying(true);
    try {
      const res = await verifyFreeBacklinkUrl({
        data: { projectId, target, sourceUrl: trimmed },
      });
      setSourceUrl("");
      await invalidateBacklinks();
      if (res.verifiedLive) {
        const relLabel = res.row.isDofollow ? "dofollow" : "nofollow";
        toast.success(
          `Verified live ${relLabel} backlink (anchor: "${res.row.anchor ?? "n/a"}")`,
        );
      } else if (res.row.isBroken) {
        toast.warning(
          `Page returned HTTP ${res.httpStatus || "error"} — recorded as broken.`,
        );
      } else {
        toast.warning(
          `Fetched page (HTTP ${res.httpStatus}), but no <a href> link pointing to ${target} was found in static HTML.`,
        );
      }
    } catch (error) {
      toast.error(getStandardErrorMessage(error, "Could not verify URL live."));
    } finally {
      setIsVerifying(false);
    }
  };

  const handleCsvUpload = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setIsImporting(true);
    try {
      const csvContent = await file.text();
      const res = await importFreeBacklinksCsv({
        data: { projectId, target, csvContent },
      });
      await invalidateBacklinks();
      toast.success(
        `Imported ${res.importedCount} backlink rows (${res.totalStored} stored total).`,
      );
    } catch (error) {
      toast.error(
        getStandardErrorMessage(error, "Could not parse CSV/URL list."),
      );
    } finally {
      setIsImporting(false);
    }
  };

  const handleReverifyAll = async () => {
    setIsReverifying(true);
    try {
      const res = await reverifyFreeBacklinks({
        data: { projectId, target },
      });
      await invalidateBacklinks();
      if (res.checkedCount === 0) {
        toast.info("No stored free backlinks to re-verify yet.");
      } else {
        toast.success(
          `Checked ${res.checkedCount} URLs: ${res.liveCount} live, ${res.brokenOrLostCount} broken/not found.`,
        );
      }
    } catch (error) {
      toast.error(
        getStandardErrorMessage(error, "Could not re-verify stored links."),
      );
    } finally {
      setIsReverifying(false);
    }
  };

  return (
    <div className="space-y-3 border-b border-border/60 bg-accent/15 px-5 py-3.5">
      <Alert variant="info" className="py-2.5">
        <Info />
        <AlertDescription className="text-foreground text-xs">
          {overviewData.dataSourceNote ??
            "Free Backlink Mode active: verify backlinks live via HTTP or import free exports from Ahrefs Webmaster Tools / Google Search Console."}
        </AlertDescription>
      </Alert>

      <div className="flex flex-wrap items-center gap-2">
        <form
          onSubmit={(e) => void handleVerifyUrl(e)}
          className="flex flex-1 min-w-[260px] items-center gap-2"
        >
          <Input
            type="url"
            value={sourceUrl}
            onChange={(e) => setSourceUrl(e.target.value)}
            placeholder="Paste referring page URL to verify live (e.g. https://telegra.ph/...)"
            className="h-8 text-xs bg-background"
            disabled={isVerifying}
          />
          <Button
            type="submit"
            size="sm"
            variant="default"
            disabled={isVerifying || !sourceUrl.trim()}
            className="h-8 shrink-0"
          >
            {isVerifying ? (
              <Spinner />
            ) : (
              <CheckCircle2 data-icon="inline-start" />
            )}
            Verify Live URL
          </Button>
        </form>

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.tsv,.txt"
          className="hidden"
          onChange={(e) => void handleCsvUpload(e)}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isImporting}
          className="h-8 shrink-0"
          onClick={() => fileInputRef.current?.click()}
        >
          {isImporting ? <Spinner /> : <Upload data-icon="inline-start" />}
          Import Ahrefs / GSC CSV
        </Button>

        <BingImportControl
          projectId={projectId}
          target={target}
          onImported={invalidateBacklinks}
        />

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isReverifying}
          className="h-8 shrink-0"
          onClick={() => void handleReverifyAll()}
        >
          {isReverifying ? <Spinner /> : <RefreshCw data-icon="inline-start" />}
          Re-Verify Stored Links
        </Button>
      </div>
    </div>
  );
}
