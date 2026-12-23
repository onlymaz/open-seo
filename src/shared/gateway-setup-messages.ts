/**
 * What OpenSEO says when the Every App gateway holds no external search data
 * key: the server's refusal (which a rank check stores and the MCP tools answer
 * with) and the setup dialog read this one sentence. The client's
 * DATAFORSEO_AUTH_FAILED copy adds "or the configured provider key was
 * rejected", because that code also covers upstream 401s. Plain text:
 * ErrorState, toasts and tool answers render it as is, so no backticks.
 */
export const DATAFORSEO_NOT_SET_UP_MESSAGE =
  "Live search data isn't set up on your Every App gateway yet. An owner or admin can configure the provider secret on the gateway.";
