import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { PhoneBackBar } from "@/client/layout/mobile/PhoneBackBar";
import { BRAND_NAME } from "@/shared/brand";

/**
 * The operator's details, shown on the Privacy Policy and Terms. Set the
 * VITE_LEGAL_* variables before launch; until then the pages show bracketed
 * placeholders so a missing detail is obvious rather than silently wrong.
 */
export const legalOperator = {
  name: import.meta.env.VITE_LEGAL_NAME || "[YOUR FULL NAME]",
  address: import.meta.env.VITE_LEGAL_ADDRESS || "[YOUR POSTAL ADDRESS]",
  country: import.meta.env.VITE_LEGAL_COUNTRY || "[YOUR COUNTRY]",
  email: import.meta.env.VITE_LEGAL_EMAIL || "[YOUR CONTACT EMAIL]",
  vatId: import.meta.env.VITE_LEGAL_VAT_ID || "",
};

const LEGAL_LAST_UPDATED = "28 November 2026";

export function LegalPage({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    // Page scroll is locked for the app shell, so this scrolls itself.
    <main className="h-[100dvh] overflow-y-auto bg-background">
      <PhoneBackBar />
      <div className="mx-auto max-w-3xl px-4 pt-2 pb-10 md:py-14">
        <Link
          to="/"
          className="text-sm font-semibold text-primary hover:underline max-md:hidden"
        >
          {BRAND_NAME}
        </Link>
        <h1 className="text-[32px] leading-tight md:mt-6 md:text-3xl font-bold tracking-tight">
          {title}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Last updated: {LEGAL_LAST_UPDATED}
        </p>
        <div className="mt-8 space-y-6 text-[15px] leading-7 text-foreground [&_h2]:mt-10 [&_h2]:text-xl [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_a]:text-primary [&_a]:underline">
          {children}
        </div>
        <nav className="mt-12 flex gap-4 border-t pt-6 text-sm text-muted-foreground">
          <Link to="/legal/privacy" className="hover:text-foreground">
            Privacy Policy
          </Link>
          <Link to="/legal/terms" className="hover:text-foreground">
            Terms of Service
          </Link>
        </nav>
      </div>
    </main>
  );
}

export function OperatorBlock() {
  return (
    <p>
      {legalOperator.name}, sole trader trading as {BRAND_NAME}
      <br />
      {legalOperator.address}, {legalOperator.country}
      <br />
      Email: <a href={`mailto:${legalOperator.email}`}>{legalOperator.email}</a>
      {legalOperator.vatId ? (
        <>
          <br />
          VAT ID: {legalOperator.vatId}
        </>
      ) : null}
    </p>
  );
}
