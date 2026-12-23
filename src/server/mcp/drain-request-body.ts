const MAX_DRAIN_BYTES = 65_536;

// Bounded drain before returning early error responses on POST /mcp so local
// Miniflare/undici does not abort subsequent keep-alive calls with fetch failed.
export async function drainRequestBody(request: Request): Promise<void> {
  const reader = request.body?.getReader();
  if (!reader) return;
  let drained = 0;
  try {
    while (drained < MAX_DRAIN_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      drained += value.byteLength;
    }
    if (drained >= MAX_DRAIN_BYTES) await reader.cancel();
  } catch {
    // Ignore body drain errors on already-rejected requests.
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Lock may already be released after cancel.
    }
  }
}
