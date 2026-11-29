import { Link } from "@tanstack/react-router";
import { ArrowRight, MapPinOff } from "lucide-react";
import { Button } from "@/client/components/ui/button";

export function NotFound() {
  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
        <span className="mx-auto flex size-12 items-center justify-center rounded-xl bg-accent text-accent-foreground">
          <MapPinOff className="size-6" aria-hidden />
        </span>
        <h1 className="mt-4 text-xl font-semibold tracking-tight">
          We couldn&apos;t find that page
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The link may be old or mistyped. Your data is safe; let&apos;s get you
          back on track.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button nativeButton={false} render={<Link to="/" />}>
            Back to my website
            <ArrowRight className="size-4" />
          </Button>
          <Button
            variant="outline"
            nativeButton={false}
            render={<Link to="/support" />}
          >
            Get help
          </Button>
        </div>
      </div>
    </div>
  );
}
