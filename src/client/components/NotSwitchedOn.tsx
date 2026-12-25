import { Clock3 } from "lucide-react";
import { GateCard } from "@/client/components/GateCard";
import { Button } from "@/client/components/ui/button";
import { SUPPORT_EMAIL } from "@/shared/support";

/**
 * Stands in for a feature whose provider key the operator hasn't set. A
 * customer can't set it, so they get a contact instead of setup steps.
 */
export function NotSwitchedOn({ feature }: { feature: string }) {
  return (
    <GateCard
      icon={Clock3}
      title={`${feature} isn't switched on yet`}
      description={
        <p>
          We haven't turned this on for your workspace. Everything else keeps
          working. Ask us if you'd like to use it.
        </p>
      }
      actions={
        <Button
          size="lg"
          nativeButton={false}
          render={
            <a
              href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(`${feature} access`)}`}
            />
          }
        >
          Contact support
        </Button>
      }
    />
  );
}
