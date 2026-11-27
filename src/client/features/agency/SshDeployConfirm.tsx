import { useState } from "react";
import { Loader2, Server } from "lucide-react";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";

export interface SshDeployConfirmParams {
  host: string;
  port: number;
  username: string;
  password?: string;
  pagePath: string;
}

export function SshDeployConfirm({
  isPending,
  onCancel,
  onConfirm,
}: {
  isPending: boolean;
  onCancel: () => void;
  onConfirm: (params: SshDeployConfirmParams) => void;
}) {
  const [sshHost, setSshHost] = useState("");
  const [sshPort, setSshPort] = useState("22");
  const [sshUser, setSshUser] = useState("");
  const [sshPassword, setSshPassword] = useState("");
  const [sshPath, setSshPath] = useState("");

  return (
    <div className="space-y-4 rounded-lg border border-primary/30 bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between border-b border-border pb-2">
        <div className="flex items-center gap-2">
          <Server className="size-4 text-primary" />
          <h4 className="font-semibold text-sm">
            Confirm SSH Deployment Parameters
          </h4>
        </div>
        <Badge variant="outline" className="text-xs">
          Live Server Dispatch
        </Badge>
      </div>

      <p className="text-xs text-muted-foreground">
        Confirm the SSH connection parameters below to deploy optimized meta
        tags directly to the web host. A timestamped backup will be created
        automatically prior to modification.
      </p>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-xs sm:col-span-2">
          <span className="font-medium text-muted-foreground">Host</span>
          <Input
            value={sshHost}
            onChange={(e) => setSshHost(e.target.value)}
            placeholder="ssh.example.com"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-muted-foreground">Port</span>
          <Input
            value={sshPort}
            onChange={(e) => setSshPort(e.target.value)}
            placeholder="22"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-muted-foreground">Username</span>
          <Input
            value={sshUser}
            onChange={(e) => setSshUser(e.target.value)}
            placeholder="deploy"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-muted-foreground">
            Password (optional)
          </span>
          <Input
            type="password"
            value={sshPassword}
            onChange={(e) => setSshPassword(e.target.value)}
            placeholder="SSH password (or use agent key)"
          />
        </label>
      </div>

      <label className="flex flex-col gap-1 text-xs">
        <span className="font-medium text-muted-foreground">
          Remote Target File Path
        </span>
        <Input
          value={sshPath}
          onChange={(e) => setSshPath(e.target.value)}
          placeholder="/var/www/example.com/public_html/index.html"
        />
      </label>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button
          disabled={isPending || !sshHost.trim() || !sshUser.trim()}
          onClick={() =>
            onConfirm({
              host: sshHost.trim(),
              port: Number(sshPort) || 65002,
              username: sshUser.trim(),
              password: sshPassword || undefined,
              pagePath: sshPath.trim(),
            })
          }
        >
          {isPending ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" />
              Deploying to Live Server…
            </>
          ) : (
            <>
              <Server className="mr-2 size-4" />
              Confirm &amp; Deploy to Live Server
            </>
          )}
        </Button>
        <Button variant="ghost" disabled={isPending} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
