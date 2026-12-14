/**
 * Which map links give merge a pin, so the venue was never geocoded. Mirrors
 * `extractCoordsFromMapsUrl` and `resolveShortMapsUrl` in src/lib/geo.ts. A search for a
 * venue by name (`maps/search/?api=1&query=<venue>`) or a place-name query gives none, so merge geocoded
 * that venue and a repair must check it. One literal per link shape keeps each regex
 * simple enough for Sonar (S5843, S8786); `\d+(?:\.\d*)?` matches what merge's
 * `\d+\.?\d*` does without its backtracking.
 */
export const MAPS_PIN_RES: readonly RegExp[] = [
  /^https?:\/\/(?:maps\.app\.goo\.gl\/|goo\.gl\/maps)/i, // a short link merge follows
  /!3d-?\d+(?:\.\d*)?!4d-?\d/i, // a place pin
  /^(?!.*\/maps\/dir\/).*@-?\d+(?:\.\d*)?,-?\d/i, // an @lat,lng path; in a directions link that is only the map view
  /\/maps\/dir\/.*!2m2!1d-?\d+(?:\.\d*)?!2d-?\d/i, // directions to a named place
  /\/maps\/dir.*\/-?\d+(?:\.\d*)?(?:,|%2C)(?:\+|%20)*-?\d+(?:\.\d*)?\/?(?:$|[?#@]|data=)/i, // directions to plain coordinates
  /\/maps\/(?:place|search)\/(?:\+|%20| )*-?\d+\.\d+(?:,|%2C|\+|%20| )+-?\d+\.\d+(?:$|[/?#@])/i, // named with decimal coordinates
  /\/maps\/(?:place|search)\/(?:\+|%20| )*\d{1,3}(?:°|%C2%B0)\d/i, // named with coordinates in degrees
  /[?&](?:q|ll|query)=-?\d+(?:\.\d*)?(?:,|%2C)-?\d+(?:\.\d*)?(?:&|$)/i, // a q=, ll= or query= coordinate pair
];

export function mapsLinkGivesPin(url: string | null | undefined): boolean {
  return !!url && MAPS_PIN_RES.some((re) => re.test(url));
}

/** The same test as a SQL boolean over a text expression (Postgres ARE regexes, `~*`). */
export function mapsLinkGivesPinSql(expr: string): string {
  const tests = MAPS_PIN_RES.map((re) => `${expr} ~* '${re.source}'`);
  return `(${tests.join(" OR ")})`;
}
