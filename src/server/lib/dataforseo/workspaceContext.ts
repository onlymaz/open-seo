import { AsyncLocalStorage } from "node:async_hooks";

type WorkspaceProviderStore = {
  organizationId: string;
};

const workspaceProviderStorage =
  new AsyncLocalStorage<WorkspaceProviderStore>();

/**
 * Runs `fn` with the caller's resolved `organizationId` bound to the current
 * async execution context so downstream API clients (DataForSEO, etc.) can
 * enforce workspace-specific keys and monthly quotas safely across concurrent
 * requests without passing org context through every utility signature.
 */
export function withWorkspaceProviderContext<T>(
  organizationId: string,
  fn: () => T,
): T {
  return workspaceProviderStorage.run({ organizationId }, fn);
}

/** Returns the active request's `organizationId`, or undefined outside a request. */
export function getActiveProviderOrganizationId(): string | undefined {
  return workspaceProviderStorage.getStore()?.organizationId;
}
