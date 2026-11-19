/**
 * Id generation and the one write helper every step uses to leave a trace.
 *
 * Events are the slice's only observability: no metrics backend, no external
 * logging. A run that stalls must be diagnosable from its own rows.
 */
import type { AgencyDeps } from "./types";

/** Prefixed UUIDs keep ids readable in logs ("run_…", "task_…", "evt_…"). */
export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

export async function appendEvent(
  deps: AgencyDeps,
  input: {
    runId: string;
    taskId?: string | null;
    type: string;
    message: string;
    data?: Record<string, unknown>;
  },
): Promise<void> {
  await deps.store.appendEvent({
    id: newId("evt"),
    runId: input.runId,
    taskId: input.taskId ?? null,
    type: input.type,
    message: input.message,
    dataJson: input.data ? JSON.stringify(input.data) : null,
    createdAt: deps.now().toISOString(),
  });
}
