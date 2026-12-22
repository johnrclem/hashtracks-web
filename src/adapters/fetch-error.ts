/**
 * The error with its undici code, e.g. "TypeError: fetch failed
 * (UND_ERR_CONNECT_TIMEOUT)". A bare "fetch failed" doesn't say whether the
 * site refused, timed out or reset the connection.
 */
export function describeFetchError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const code = (err.cause as { code?: unknown } | undefined)?.code;
  return typeof code === "string" ? `${err.name}: ${err.message} (${code})` : `${err.name}: ${err.message}`;
}
