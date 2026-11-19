/**
 * The human decision that closes a run.
 *
 * A run that reaches `awaiting_approval` stays "open": `findOpenRun` treats it
 * as covering its target, so the same site cannot be audited again until a
 * person decides. This module is that decision.
 *
 * Approving executes nothing. The slice only produces recommendations, so an
 * approval records that a human accepted the findings; it never publishes,
 * sends, or changes the client's site. Rejecting records that the findings
 * were not accepted, with the reason.
 *
 * The decision is written once. The status change is a compare-and-set on
 * `awaiting_approval`, so two people deciding at the same moment cannot both
 * win, and a decided run cannot be decided again.
 */
import { AppError } from "@/server/lib/errors";
import { getSnapshot } from "./director";
import { appendEvent } from "./events";
import type { AgencyDeps, AgencyRunSnapshot } from "./types";

export type ApprovalDecision = "approve" | "reject";

export type DecideRunInput = {
  projectId: string;
  runId: string;
  decision: ApprovalDecision;
  actorUserId: string;
  /** Required for a rejection: a rejected run must say why. */
  note?: string;
};

export type DecideRunResult = {
  note: string;
  snapshot: AgencyRunSnapshot;
};

const MAX_NOTE_LENGTH = 1000;

export async function decideRun(
  deps: AgencyDeps,
  input: DecideRunInput,
): Promise<DecideRunResult> {
  const run = await deps.store.getRun(input.runId);
  if (!run || run.projectId !== input.projectId) {
    throw new AppError("NOT_FOUND", "Agency run not found in this project.");
  }

  const note = input.note?.trim() ?? "";
  if (input.decision === "reject" && note.length === 0) {
    throw new AppError(
      "VALIDATION_ERROR",
      "A rejection needs a note saying why the findings were not accepted.",
    );
  }
  if (note.length > MAX_NOTE_LENGTH) {
    throw new AppError(
      "VALIDATION_ERROR",
      `The note is longer than ${MAX_NOTE_LENGTH} characters.`,
    );
  }

  if (run.status !== "awaiting_approval") {
    throw new AppError(
      "VALIDATION_ERROR",
      `Run is ${run.status}; only a run awaiting approval can be decided.`,
    );
  }

  const nowIso = deps.now().toISOString();
  const approved = input.decision === "approve";
  const won = await deps.store.updateRunIfStatus(
    input.runId,
    "awaiting_approval",
    {
      status: "completed",
      stage: approved ? "approved" : "rejected",
      nextActionKind: null,
      nextActionAt: null,
      completedAt: nowIso,
      updatedAt: nowIso,
    },
  );
  if (!won) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Another decision was recorded for this run first.",
    );
  }

  await appendEvent(deps, {
    runId: input.runId,
    type: approved ? "approval_granted" : "approval_rejected",
    message: approved
      ? "A human approved the findings. Nothing was executed, published, or sent."
      : `A human rejected the findings: ${note}`,
    data: {
      decision: input.decision,
      decidedBy: input.actorUserId,
      decidedAt: nowIso,
      note: note || null,
    },
  });

  return {
    note: approved
      ? "Run approved and closed. The site can be audited again in a new run."
      : "Run rejected and closed. The reason is in the event log.",
    snapshot: await getSnapshot(deps, input.runId),
  };
}
