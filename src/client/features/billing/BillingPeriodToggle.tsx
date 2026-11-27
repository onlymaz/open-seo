import { Badge } from "@/client/components/ui/badge";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@/client/components/ui/toggle-group";

// The billing period switch is a segmented control: the chosen period sits
// raised on the muted track.
const PERIOD_ITEM_CLASS =
  "h-8 gap-2 rounded-md! px-3 text-muted-foreground hover:bg-transparent aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-sm";

export function BillingPeriodToggle({
  yearly,
  onChange,
}: {
  yearly: boolean;
  onChange: (yearly: boolean) => void;
}) {
  return (
    <ToggleGroup
      spacing={0}
      value={[yearly ? "yearly" : "monthly"]}
      onValueChange={(next) => {
        // A press on the active item empties the group. Keep one item on.
        if (next[0]) onChange(next[0] === "yearly");
      }}
      className="mx-auto rounded-lg bg-foreground/[0.06] p-1"
      aria-label="Billing period"
    >
      <ToggleGroupItem value="monthly" className={PERIOD_ITEM_CLASS}>
        Monthly
      </ToggleGroupItem>
      <ToggleGroupItem value="yearly" className={PERIOD_ITEM_CLASS}>
        Yearly
        <Badge variant="soft">2 months free</Badge>
      </ToggleGroupItem>
    </ToggleGroup>
  );
}
