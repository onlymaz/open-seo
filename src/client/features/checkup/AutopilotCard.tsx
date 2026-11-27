import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/client/components/ui/switch";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  getCheckupAutopilot,
  setCheckupAutopilot,
} from "@/serverFunctions/checkup";

const PLAIN_ERRORS: Record<string, string> = {
  NO_WEBSITE: "The last weekly check was skipped: this project has no website address.",
  AUDIT_ALREADY_RUNNING: "The last weekly check was skipped because a check was already running.",
};

/** "Check my site every week": the free autopilot. */
export function AutopilotCard({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const queryKey = ["checkupAutopilot", projectId];
  const query = useQuery({
    queryKey,
    queryFn: () => getCheckupAutopilot({ data: { projectId } }),
  });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) =>
      setCheckupAutopilot({ data: { projectId, enabled } }),
    onSuccess: (schedule) => {
      queryClient.setQueryData(queryKey, schedule);
      toast.success(
        schedule.enabled
          ? "Weekly check-up is on"
          : "Weekly check-up is off",
      );
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });

  const schedule = query.data;
  const enabled = schedule?.enabled ?? false;
  const nextDate = schedule?.nextCheckAt
    ? new Date(schedule.nextCheckAt).toLocaleDateString(undefined, {
        weekday: "long",
        day: "numeric",
        month: "long",
      })
    : null;

  return (
    <section className="flex items-start gap-4 rounded-xl border border-border bg-card p-5 transition-colors duration-150 hover:border-foreground/20">
      <CalendarClock className="mt-0.5 size-5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <label htmlFor="checkup-autopilot" className="font-medium">
          Check my site automatically every week
        </label>
        <p className="text-sm text-muted-foreground">
          {enabled && nextDate
            ? `Next check: ${nextDate}. Come back to this page to see what changed.`
            : "We'll check your website once a week, for free, and keep the results here."}
        </p>
        {enabled && schedule?.lastErrorCode ? (
          <p className="mt-1 text-sm text-warning-foreground dark:text-warning">
            {PLAIN_ERRORS[schedule.lastErrorCode] ??
              "The last weekly check couldn't start. It will try again next week."}
          </p>
        ) : null}
      </div>
      <Switch
        id="checkup-autopilot"
        checked={enabled}
        disabled={query.isPending || toggle.isPending}
        onCheckedChange={(checked) => toggle.mutate(checked)}
        aria-label="Check my site automatically every week"
      />
    </section>
  );
}
