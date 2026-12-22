/**
 * Read at most `maxBytes` of a response body, then hang up. For a page that can
 * go on without end (Chiang Mai CSH3, #3963), where `response.text()` would run
 * the scrape out of time or memory. `truncated` says whether there was more.
 */
export async function readCapped(
  response: Response,
  maxBytes: number,
): Promise<{ bytes: Uint8Array<ArrayBuffer>; truncated: boolean }> {
  const reader = response.body?.getReader();
  if (!reader) return { bytes: new Uint8Array(), truncated: false };
  const bytes = new Uint8Array(maxBytes);
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { bytes: bytes.subarray(0, length), truncated: false };
    const room = maxBytes - length;
    bytes.set(value.subarray(0, room), length);
    length += Math.min(value.length, room);
    if (value.length > room) {
      await reader.cancel().catch(() => {}); // the connection may already be gone
      return { bytes, truncated: true };
    }
  }
}
