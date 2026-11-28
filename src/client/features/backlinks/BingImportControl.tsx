import { useState } from "react";
import { Globe } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { Spinner } from "@/client/components/ui/spinner";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { importBingBacklinks } from "@/serverFunctions/backlinks";

/**
 * Imports the free inbound-link report from Bing Webmaster Tools. Tries the
 * server's own key first (self-hosted installs); when there is none, asks for
 * the user's key, which is sent for this import only and never stored.
 */
export function BingImportControl({
  projectId,
  target,
  onImported,
}: {
  projectId: string;
  target: string;
  onImported: () => Promise<void>;
}) {
  const [needsKey, setNeedsKey] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [isImporting, setIsImporting] = useState(false);

  const runImport = async () => {
    setIsImporting(true);
    try {
      const res = await importBingBacklinks({
        data: { projectId, target, apiKey: apiKey.trim() || undefined },
      });
      if (res.status === "no_key") {
        setNeedsKey(true);
        toast.info(
          "Paste your Bing Webmaster Tools API key (Settings → API access).",
        );
        return;
      }
      if (res.status === "rejected") {
        setNeedsKey(true);
        toast.error(
          `Bing refused the request. Check the API key and that ${target} is verified in Bing Webmaster Tools.`,
        );
        return;
      }
      setApiKey("");
      setNeedsKey(false);
      await onImported();
      toast.success(
        res.importedCount === 0
          ? "Bing has no inbound links on record for this site yet."
          : `Imported ${res.importedCount} links from Bing (${res.totalStored} stored total).`,
      );
    } catch (error) {
      toast.error(getStandardErrorMessage(error, "Could not reach Bing."));
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void runImport();
      }}
      className="flex items-center gap-2"
    >
      {needsKey ? (
        <Input
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
          placeholder="Bing Webmaster API key"
          aria-label="Bing Webmaster API key"
          className="h-8 w-52 text-xs bg-background"
          disabled={isImporting}
        />
      ) : null}
      <Button
        type="submit"
        size="sm"
        variant="outline"
        disabled={isImporting || (needsKey && !apiKey.trim())}
        className="h-8 shrink-0"
      >
        {isImporting ? <Spinner /> : <Globe data-icon="inline-start" />}
        Import from Bing
      </Button>
    </form>
  );
}
