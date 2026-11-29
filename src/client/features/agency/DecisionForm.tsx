import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Server } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/client/components/ui/button";
import { Textarea } from "@/client/components/ui/textarea";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  decideAgencyRun,
  deployAgencyRemediation,
  type AgencySnapshotView,
} from "@/serverFunctions/agency";
import {
  SshDeployConfirm,
  type SshDeployConfirmParams,
} from "./SshDeployConfirm";

export function DecisionForm({
  projectId,
  runId,
  findings,
  targetUrl,
  onDeployed,
}: {
  projectId: string;
  runId: string;
  findings: AgencySnapshotView["findings"];
  targetUrl: string;
  onDeployed?: (result: {
    backupPath?: string;
    verified?: boolean;
    host?: string;
  }) => void;
}) {
  const queryClient = useQueryClient();
  const [rejecting, setRejecting] = useState(false);
  const [deployingSsh, setDeployingSsh] = useState(false);
  const [note, setNote] = useState("");

  const decide = useMutation({
    mutationFn: (decision: "approve" | "reject") =>
      decideAgencyRun({
        data: {
          projectId,
          runId,
          decision,
          note: decision === "reject" ? note : undefined,
        },
      }),
    onSuccess: (result) => {
      toast.success(result.note);
      queryClient.setQueryData(
        ["agencyRun", projectId, runId],
        result.snapshot,
      );
      void queryClient.invalidateQueries({
        queryKey: ["agencyRuns", projectId],
      });
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });

  // Only a finding with both a suggested title and description can be
  // deployed; there is no stand-in text to write to someone's live site.
  const remediationFinding = findings.find(
    (f) => f.evidence.suggestedTitle && f.evidence.suggestedDescription,
  );
  const newTitle = remediationFinding?.evidence.suggestedTitle;
  const newDescription = remediationFinding?.evidence.suggestedDescription;

  const deploy = useMutation({
    mutationFn: async (params: SshDeployConfirmParams) => {
      if (!remediationFinding || !newTitle || !newDescription) {
        throw new Error(
          "There is no suggested title and description to deploy.",
        );
      }
      const deployResult = await deployAgencyRemediation({
        data: {
          projectId,
          runId,
          findingId: remediationFinding.id,
          host: params.host,
          port: params.port,
          username: params.username,
          password: params.password,
          pagePath: params.pagePath,
          newTitle,
          newDescription,
          targetUrl: remediationFinding.evidence.page ?? targetUrl,
        },
      });

      if (!deployResult.success) {
        throw new Error(
          deployResult.error ?? "Failed to deploy remediation to live server.",
        );
      }

      const approvalResult = await decideAgencyRun({
        data: {
          projectId,
          runId,
          decision: "approve",
          note: `Approved and deployed to live server ${params.host}:${params.port}. Backup: ${deployResult.backupPath ?? "created"}.`,
        },
      });

      return { deployResult, approvalResult, host: params.host };
    },
    onSuccess: ({ deployResult, approvalResult, host }) => {
      toast.success("Your new title and description are live");
      setDeployingSsh(false);
      onDeployed?.({
        backupPath: deployResult.backupPath,
        verified: deployResult.verified,
        host,
      });
      queryClient.setQueryData(
        ["agencyRun", projectId, runId],
        approvalResult.snapshot,
      );
      void queryClient.invalidateQueries({
        queryKey: ["agencyRuns", projectId],
      });
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });

  if (rejecting) {
    return (
      <div className="space-y-2 rounded-md border border-border p-3">
        <label className="font-medium text-sm" htmlFor={`reject-${runId}`}>
          Why are you rejecting these findings?
        </label>
        <Textarea
          id={`reject-${runId}`}
          value={note}
          maxLength={1000}
          onChange={(event) => setNote(event.target.value)}
          placeholder="For example: this is a staging site."
        />
        <div className="flex gap-2">
          <Button
            variant="destructive"
            disabled={note.trim().length === 0 || decide.isPending}
            onClick={() => decide.mutate("reject")}
          >
            Reject run
          </Button>
          <Button variant="ghost" onClick={() => setRejecting(false)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  if (deployingSsh) {
    return (
      <SshDeployConfirm
        isPending={deploy.isPending}
        onCancel={() => setDeployingSsh(false)}
        onConfirm={(params) => deploy.mutate(params)}
      />
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-semibold text-sm text-foreground">
            Your approval
          </h4>
          <p className="text-xs text-muted-foreground">
            {newTitle
              ? "Check the suggestions, then approve them. You can also put the new title and description live on your server over SSH; a backup is saved first."
              : "Check the findings, then approve or reject them."}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        {newTitle && newDescription ? (
          <Button
            size="lg"
            className="h-10 px-5 font-semibold shadow-xs"
            disabled={decide.isPending || deploy.isPending}
            onClick={() => setDeployingSsh(true)}
          >
            <Server className="mr-2 size-4" />
            Approve and put live
          </Button>
        ) : null}

        <Button
          variant="secondary"
          size="lg"
          className="h-10 text-xs font-medium"
          disabled={decide.isPending || deploy.isPending}
          onClick={() => decide.mutate("approve")}
        >
          Approve findings
        </Button>

        <Button
          variant="outline"
          size="lg"
          className="h-10 text-xs"
          disabled={decide.isPending || deploy.isPending}
          onClick={() => setRejecting(true)}
        >
          Reject
        </Button>
      </div>
    </div>
  );
}
