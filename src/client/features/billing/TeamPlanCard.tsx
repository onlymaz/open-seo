import { useState } from "react";
import { Check } from "lucide-react";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import { Card, CardContent } from "@/client/components/ui/card";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { createTeamPlanCheckout } from "@/serverFunctions/billing";
import {
  TEAM_PLAN_CREDITS_PER_SEAT,
  TEAM_PLAN_SEAT_PRICE_EUR,
} from "@/shared/billing";

const FEATURES = [
  "Automatic website check-ups and technical SEO audits",
  "Keyword research, rank tracking and backlink data",
  "Google Search Console and Google Analytics, free",
  "AI search visibility and prioritized recommendations",
  `${TEAM_PLAN_CREDITS_PER_SEAT.toLocaleString("en")} SEO data credits per user each month`,
];

const euro = (value: number) =>
  new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(value);

/** The per-seat Team plan offer on /subscribe. Only billing managers see
 *  the button; the checkout decides the trial and the seat count. */
export function TeamPlanCard({
  canManageBilling,
  redirectTo,
}: {
  canManageBilling: boolean;
  redirectTo: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function startCheckout() {
    setError(null);
    setPending(true);
    try {
      const { url } = await createTeamPlanCheckout({ data: { redirectTo } });
      window.location.assign(url);
    } catch (err) {
      setError(
        getStandardErrorMessage(
          err,
          "We couldn't start the checkout. Please try again.",
        ),
      );
      setPending(false);
    }
  }

  return (
    <Card
      size="lg"
      className="mx-auto w-full max-w-md border-primary ring-1 ring-primary"
    >
      <CardContent className="flex flex-col gap-6">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Team</h2>
            <Badge variant="soft">First month free</Badge>
          </div>
          <p className="flex items-baseline gap-1">
            <span className="text-3xl font-semibold tracking-tight tabular-nums">
              {euro(TEAM_PLAN_SEAT_PRICE_EUR)}
            </span>
            <span className="text-sm text-muted-foreground">
              per user / month
            </span>
          </p>
          <p className="text-sm text-muted-foreground">
            Try everything free for one month. We ask for a card so the
            subscription can continue; cancel before the trial ends and you pay
            nothing. VAT is added where it applies.
          </p>
        </div>

        <ul className="space-y-2.5">
          {FEATURES.map((item) => (
            <li key={item} className="flex gap-2.5 text-sm">
              <Check
                aria-hidden
                className="mt-0.5 size-4 shrink-0 text-primary"
              />
              {item}
            </li>
          ))}
        </ul>

        {canManageBilling ? (
          <Button
            className="w-full"
            pending={pending}
            disabled={pending}
            onClick={() => void startCheckout()}
          >
            {pending ? "Redirecting..." : "Start free month"}
          </Button>
        ) : (
          <p className="text-center text-sm text-muted-foreground">
            Only the workspace owner can subscribe. Ask them to start the trial.
          </p>
        )}
        {error ? (
          <p role="alert" className="text-center text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <p className="text-center text-xs text-muted-foreground">
          Billed per workspace member. Cancel anytime from Billing. Payments by
          Stripe.
        </p>
      </CardContent>
    </Card>
  );
}
