import { Link } from "@tanstack/react-router";
import { Bot, FileText, HeartPulse, Search } from "lucide-react";
import { cn } from "cn";
import { BrandMark } from "@/client/features/auth/AuthPage";
import { usePortalBrand } from "@/client/features/portal/usePortalBrand";
import { NAV_TONE_CLASSES } from "@/client/navigation/items";
import { useSession } from "@/lib/auth-client";
import { primaryPill } from "./MarketingLayout";

const BENEFITS = [
  {
    icon: HeartPulse,
    tone: "rose",
    title: "Check your website",
    text: "See what to fix first, in plain words.",
  },
  {
    icon: Bot,
    tone: "blue",
    title: "Let AI help",
    text: "It writes better titles. You decide what to use.",
  },
  {
    icon: Search,
    tone: "green",
    title: "See how people find you",
    text: "Your real numbers from Google.",
  },
  {
    icon: FileText,
    tone: "teal",
    title: "Share your results",
    text: "One simple report, one link.",
  },
] as const;

/** The home page on phones: an app's first screen instead of a web page. */
export function PhoneWelcome({ trialText }: { trialText: string }) {
  const brand = usePortalBrand();
  const { data: session } = useSession();
  const signedIn = Boolean(session?.user?.id);

  return (
    <div className="flex h-[100dvh] flex-col bg-card md:hidden">
      <main className="flex flex-1 flex-col overflow-y-auto px-8 pt-8 pb-4">
        <div className="m-auto w-full max-w-sm">
          <div className="flex flex-col items-center text-center">
            <BrandMark
              logoUrl={brand.logoUrl}
              alt=""
              className="size-20 rounded-[22px] [&>svg]:size-10"
            />
            <h1 className="mt-5 text-[32px] leading-tight font-bold tracking-tight text-balance">
              Welcome to {brand.brandName}
            </h1>
            <p className="mt-2 text-[17px] text-muted-foreground">
              Get more visitors from Google.
            </p>
          </div>
          <ul className="mt-9 space-y-6">
            {BENEFITS.map(({ icon: Icon, tone, title, text }) => (
              <li key={title} className="flex items-center gap-4">
                <span
                  className={cn(
                    "flex size-12 shrink-0 items-center justify-center rounded-[14px]",
                    NAV_TONE_CLASSES[tone],
                  )}
                >
                  <Icon className="size-6" aria-hidden />
                </span>
                <span>
                  <span className="block text-[17px] font-semibold">
                    {title}
                  </span>
                  <span className="block text-[15px] leading-snug text-muted-foreground">
                    {text}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </main>

      <footer className="shrink-0 px-6 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] text-center">
        {signedIn ? (
          <Link
            to="/"
            className={cn(primaryPill, "h-[50px] w-full text-[17px]")}
          >
            Open the app
          </Link>
        ) : (
          <>
            <p className="mb-3 text-[13px] text-muted-foreground">
              {trialText}.
            </p>
            <Link
              to="/sign-up"
              className={cn(primaryPill, "h-[50px] w-full text-[17px]")}
            >
              Start free trial
            </Link>
            <Link
              to="/sign-in"
              className="flex h-11 items-center justify-center text-[17px] text-primary active:opacity-50"
            >
              I already have an account
            </Link>
          </>
        )}
        <nav className="flex justify-center text-[13px] text-muted-foreground *:flex *:h-11 *:items-center *:px-3">
          <Link to="/pricing">Pricing</Link>
          <Link to="/legal/terms">Terms</Link>
          <Link to="/legal/privacy">Privacy</Link>
        </nav>
      </footer>
    </div>
  );
}
