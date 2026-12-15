import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { ChartNoAxesColumnIncreasing } from "lucide-react";
import { usePortalBrand } from "@/client/features/portal/usePortalBrand";
import { PhoneBackBar } from "@/client/layout/mobile/PhoneBackBar";
import { useSession } from "@/lib/auth-client";
import { cn } from "cn";

const pillBase =
  "inline-flex h-10 items-center justify-center rounded-full px-5 text-sm font-semibold transition-colors";
export const primaryPill = `${pillBase} bg-primary text-primary-foreground shadow-sm shadow-primary/25 hover:bg-primary/90`;
export const outlinePill = `${pillBase} border border-border bg-card text-foreground hover:bg-accent`;

function BrandLink() {
  const brand = usePortalBrand();
  return (
    <Link to="/home" className="flex items-center gap-2.5">
      {brand.logoUrl ? (
        <img
          src={brand.logoUrl}
          alt=""
          className="size-9 rounded-xl object-cover"
        />
      ) : (
        <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm shadow-primary/30">
          <ChartNoAxesColumnIncreasing className="size-4.5" strokeWidth={2.5} />
        </span>
      )}
      <span className="text-lg font-semibold tracking-tight">
        {brand.brandName}
      </span>
    </Link>
  );
}

/**
 * Header and footer for the public pages (home and pricing). Phones get a back
 * button instead: their home page is the welcome screen.
 */
export function MarketingLayout({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const { data: session } = useSession();
  const signedIn = Boolean(session?.user?.id);

  return (
    // The app shell locks page scroll (html/body overflow hidden), so the
    // public pages scroll inside a full-height container instead.
    <div
      className={cn(
        "h-[100dvh] overflow-y-auto bg-card text-foreground",
        className,
      )}
    >
      <PhoneBackBar />
      <header className="max-md:hidden sticky top-0 z-20 border-b border-border/60 bg-card/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <BrandLink />
          <nav className="flex items-center gap-1 sm:gap-2">
            <Link
              to="/home"
              hash="features"
              className="hidden rounded-full px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground sm:inline-flex"
            >
              Features
            </Link>
            <Link
              to="/pricing"
              className="rounded-full px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground"
              activeProps={{ className: "text-foreground" }}
            >
              Pricing
            </Link>
            {signedIn ? (
              <Link to="/" className={primaryPill}>
                Open the app
              </Link>
            ) : (
              <>
                <Link
                  to="/sign-in"
                  className="hidden rounded-full px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground sm:inline-flex"
                >
                  Sign in
                </Link>
                <Link to="/sign-up" className={primaryPill}>
                  Start free trial
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main>{children}</main>

      <footer className="max-md:hidden border-t border-border bg-background">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <BrandLink />
          <nav className="flex flex-wrap gap-x-5 gap-y-2">
            <Link to="/pricing" className="hover:text-foreground">
              Pricing
            </Link>
            <Link to="/legal/terms" className="hover:text-foreground">
              Terms of Service
            </Link>
            <Link to="/legal/privacy" className="hover:text-foreground">
              Privacy Policy
            </Link>
            <Link to="/sign-in" className="hover:text-foreground">
              Sign in
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
