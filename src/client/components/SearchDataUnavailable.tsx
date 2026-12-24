import { useParams } from "@tanstack/react-router";
import {
  FreeToolCards,
  LiveSearchDataBadge,
} from "@/client/components/FreeToolCards";
import { Button } from "@/client/components/ui/button";

/**
 * Stands in for results the search data provider refused to give (no credit,
 * or no working key): says why, and links the tools that work without it.
 */
export function SearchDataUnavailable({
  title = "Live search data isn't available right now",
  message,
  onRetry,
  isRetrying = false,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  isRetrying?: boolean;
}) {
  const { projectId } = useParams({ strict: false });
  return (
    <section
      role="alert"
      className="rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6"
    >
      <LiveSearchDataBadge />
      <h2 className="mt-3 text-lg font-semibold tracking-tight">{title}</h2>
      <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
        {message}
      </p>
      {projectId ? (
        <>
          <p className="mt-4 mb-3 text-sm font-medium">
            These work right now, for free:
          </p>
          <FreeToolCards projectId={projectId} />
        </>
      ) : null}
      {onRetry ? (
        <Button
          className="mt-4"
          variant="outline"
          size="sm"
          pending={isRetrying}
          onClick={onRetry}
        >
          Try again
        </Button>
      ) : null}
    </section>
  );
}
