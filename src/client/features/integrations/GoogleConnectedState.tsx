import { TriangleAlert } from "lucide-react";
import { Button } from "@/client/components/ui/button";

export function GoogleConnectedState({
  property,
  detail,
  email,
  onChange,
  onDisconnect,
  disconnecting,
  canManage,
  canManageAccounts,
  disabled,
  otherSiteThan,
  needsReconnect = false,
  onReconnect,
}: {
  property: string;
  detail?: string | null;
  email?: string | null;
  onChange: () => void;
  onDisconnect: () => void;
  disconnecting: boolean;
  canManage: boolean;
  canManageAccounts: boolean;
  disabled: boolean;
  /** The project's domain, set when the property is for a different site. */
  otherSiteThan?: string | null;
  /** Google stopped accepting the saved sign-in. */
  needsReconnect?: boolean;
  onReconnect?: () => void;
}) {
  return (
    <div className="space-y-4">
      <div className="min-w-0">
        <p className="break-words text-sm font-semibold">
          {property || detail}
        </p>
        {detail ? (
          <p className="mt-1 text-xs text-muted-foreground">
            ID {detail.replace(/^properties\//, "")}
          </p>
        ) : null}
        {needsReconnect ? (
          <div className="mt-2 space-y-2 rounded-lg bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:bg-amber-500/15 dark:text-amber-100">
            <p className="flex items-start gap-1.5">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              Google stopped sharing data with this project because the sign-in
              expired. Reconnect to load your numbers again.
            </p>
            {onReconnect && (canManage || canManageAccounts) ? (
              <Button size="sm" onClick={onReconnect} disabled={disabled}>
                Reconnect Google
              </Button>
            ) : (
              <p className="text-xs">
                Ask an admin of this workspace to reconnect it.
              </p>
            )}
          </div>
        ) : null}
        {otherSiteThan ? (
          <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800 dark:bg-amber-500/15 dark:text-amber-200">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            This property is for a different website than {otherSiteThan}. If
            that&apos;s a mistake, change the property.
          </p>
        ) : null}
        {email ? (
          <p className="mt-1 break-all text-sm text-muted-foreground">
            {email}
          </p>
        ) : null}
      </div>
      {canManage || canManageAccounts ? (
        <fieldset
          disabled={disconnecting || disabled}
          className="flex flex-wrap items-center gap-1"
        >
          <Button variant="outline" size="sm" onClick={onChange}>
            {canManage
              ? "Change property or account"
              : "Manage Google accounts"}
          </Button>
          {canManage ? (
            <Button variant="destructive" size="sm" onClick={onDisconnect}>
              {disconnecting ? "Disconnecting…" : "Disconnect project"}
            </Button>
          ) : null}
        </fieldset>
      ) : null}
    </div>
  );
}
