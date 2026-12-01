/**
 * Which map links give merge a pin, so the venue was never geocoded. Mirrors
 * `extractCoordsFromMapsUrl` and `resolveShortMapsUrl` in src/lib/geo.ts: a place pin
 * (`!3d…!4d…`), an `@lat,lng` path, a raw `q=`, `ll=` or `query=` coordinate pair, or a short
 * link merge follows. A search link (`maps/search/?api=1&query=<venue>`) or a place-name query
 * gives none, so merge geocoded that venue and a repair must check it.
 */
export const MAPS_COORDS_RE = /!3d-?\d+\.?\d*!4d-?\d|@-?\d+\.?\d*,-?\d|[?&](?:q|ll|query)=-?\d+\.?\d*(?:,|%2C)-?\d+\.?\d*(?:&|$)/i;
export const MAPS_SHORT_LINK_RE = /^https?:\/\/(?:maps\.app\.goo\.gl\/|goo\.gl\/maps)/i;

export function mapsLinkGivesPin(url: string | null | undefined): boolean {
  return !!url && (MAPS_SHORT_LINK_RE.test(url) || MAPS_COORDS_RE.test(url));
}

/** The same test as a SQL boolean over a text expression (Postgres ARE regexes). */
export function mapsLinkGivesPinSql(expr: string): string {
  return `(${expr} ~* '${MAPS_SHORT_LINK_RE.source}' OR ${expr} ~* '${MAPS_COORDS_RE.source}')`;
}
