/**
 * Minimal MCP-over-HTTP client for the agency verification scripts.
 * Speaks JSON-RPC to `${base}/mcp`, handles the session header and SSE replies.
 */
export function createMcpClient(base) {
  const endpoint = `${base}/mcp`;
  let sessionId = null;
  let rpcId = 0;

  function headers() {
    const h = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    };
    if (sessionId) h["mcp-session-id"] = sessionId;
    return h;
  }

  async function rpc(method, params) {
    const id = ++rpcId;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    const sid = res.headers.get("mcp-session-id");
    if (sid) sessionId = sid;
    const text = await res.text();
    if (!res.ok)
      throw new Error(`HTTP ${res.status} on ${method}: ${text.slice(0, 400)}`);
    if (
      !(res.headers.get("content-type") ?? "").includes("text/event-stream")
    ) {
      return JSON.parse(text);
    }
    for (const line of text.split("\n")) {
      if (!line.startsWith("data:")) continue;
      try {
        const parsed = JSON.parse(line.slice(5).trim());
        if (parsed.id === id) return parsed;
      } catch {
        /* keep-alive or partial frame */
      }
    }
    throw new Error(`no JSON-RPC payload in SSE response to ${method}`);
  }

  async function initialize(clientName) {
    await rpc("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: clientName, version: "1" },
    });
    await fetch(endpoint, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        jsonrpc: "2.0",
        method: "notifications/initialized",
      }),
    });
  }

  /**
   * Call a tool. Returns { isError, text, structured } without throwing on a
   * tool-level error, so callers can assert on refusals too.
   */
  async function callTool(name, args) {
    const response = await rpc("tools/call", { name, arguments: args });
    if (response.error) {
      throw new Error(
        `${name}: ${response.error.message ?? JSON.stringify(response.error)}`,
      );
    }
    const result = response.result ?? {};
    return {
      isError: Boolean(result.isError),
      text: (result.content ?? []).map((part) => part.text ?? "").join("\n"),
      structured: result.structuredContent ?? null,
    };
  }

  return { rpc, initialize, callTool };
}
