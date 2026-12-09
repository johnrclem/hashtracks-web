/**
 * Pure cell helpers for the optional Google Sheets columns that feed
 * `RawEventData.onAfter` (cleaned by `cleanOnAfterText`) and the moon-name event
 * title (#2711, #2334, #2336, #2446). Kept apart from `adapter.ts` so the cell
 * rules are unit-tested against the real cells that motivated them.
 */
/**
 * The traditional full-moon names, keyed by how a cell may spell them. Only
 * these become a badge: Summit's older Notes cells also hold jokes before the
 * word "Moon" ("Ass Moon", "Man Moon", "Moonglow Moon") that must not surface as
 * an event title. "Hunter", "Hunters" and "Hunter's" are one moon.
 */
const MOON_NAMES: ReadonlyMap<string, string> = new Map([
  ["wolf", "Wolf Moon"],
  ["snow", "Snow Moon"],
  ["worm", "Worm Moon"],
  ["pink", "Pink Moon"],
  ["flower", "Flower Moon"],
  ["strawberry", "Strawberry Moon"],
  ["buck", "Buck Moon"],
  ["sturgeon", "Sturgeon Moon"],
  ["corn", "Corn Moon"],
  ["harvest", "Harvest Moon"],
  ["hunter", "Hunter's Moon"],
  ["hunters", "Hunter's Moon"],
  ["hunter's", "Hunter's Moon"],
  ["beaver", "Beaver Moon"],
  ["cold", "Cold Moon"],
  ["blood", "Blood Moon"],
  ["blue", "Blue Moon"],
]);

/** A letter or apostrophe: what a moon name's own word is made of. */
const NAME_CHAR_RE = /[\p{L}'\u2019]/u;
/** The word "moon" at the start of a token, not the front of a longer word ("Moonglow"). */
const MOON_TOKEN_RE = /^moon(?![a-z0-9_])/i;

/** The run of letters and apostrophes that ends `token` ("(Wolf" → "Wolf"). Walks back
 *  from the end instead of using a regex, which backtracks quadratically on long words. */
function trailingName(token: string): string {
  let start = token.length;
  while (start > 0 && NAME_CHAR_RE.test(token[start - 1])) start--;
  return token.slice(start);
}

/**
 * Pull the traditional moon name ("Wolf Moon", "Hunter's Moon") out of a
 * free-text Notes cell, or `null` when the cell names none. The Summit Full
 * Moon sheet buries it among other text: "#284; 6/02; Full Strawberry Moon",
 * "Summit Full Moon H3 #274 Harvest Moon", "June 29 (Mon) 19:56 — Strawberry
 * Moon (Micro Moon)", "First Saturday/Full Moon Hash? Corn Moon". The first
 * word before "Moon" that is a traditional name wins; the cell is never used
 * verbatim because Notes also holds directions and prelube lines.
 */
export function extractMoonName(cell: string | undefined): string | null {
  if (!cell) return null;
  let previous: string | undefined;
  for (const token of cell.split(/\s+/)) {
    if (previous !== undefined && MOON_TOKEN_RE.test(token)) {
      const name = MOON_NAMES.get(trailingName(previous).replaceAll("\u2019", "'").toLowerCase());
      if (name) return name;
    }
    previous = token;
  }
  return null;
}

/** Lowercase letters and digits only, so "On-After", "ON-on" and "on after" compare equal. */
function normalizeHeaderLabel(label: string | undefined): string {
  return (label ?? "").toLowerCase().replaceAll(/[^a-z0-9]/g, "");
}

/** True when `header` is one of the accepted labels (punctuation and case ignored). */
export function headerMatches(header: string | undefined, accepted: readonly string[]): boolean {
  const normalized = normalizeHeaderLabel(header);
  return normalized !== "" && accepted.some((label) => normalizeHeaderLabel(label) === normalized);
}
