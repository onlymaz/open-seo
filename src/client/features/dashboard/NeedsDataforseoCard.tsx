import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
import { EmptyState } from "@/client/components/EmptyState";
import { Button } from "@/client/components/ui/button";
import { dataforseoHelpLinkOptions } from "@/client/navigation/items";
import { getSeoApiKeyStatus } from "@/serverFunctions/config";

/**
 * True only once the server has confirmed no DataForSEO key is set. While the
 * check loads, or if it fails, callers render their normal card.
 */
export function useDataforseoMissing(): boolean {
  const status = useQuery({
    queryKey: ["seoApiKeyStatus"],
    queryFn: () => getSeoApiKeyStatus(),
  });
  return status.data?.configured === false;
}

/**
 * Stands in for a dashboard card whose data comes from DataForSEO when no key
 * is set, instead of letting the request fail into a generic red error.
 */
export function NeedsDataforseoCard({ title }: { title: string }) {
  return (
    <EmptyState
      variant="card"
      icon={KeyRound}
      title={title}
      description="This card uses live search data, which isn't switched on for this workspace yet. Everything else on this dashboard works without it."
      action={
        <Button
          variant="outline"
          nativeButton={false}
          render={<Link {...dataforseoHelpLinkOptions} />}
        >
          How to add the key
        </Button>
      }
    />
  );
}
