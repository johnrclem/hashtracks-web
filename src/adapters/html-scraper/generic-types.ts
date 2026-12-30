/**
 * Client-safe types and type guards for GenericHtmlAdapter configs.
 *
 * Separated from `./generic` (which imports server-only utils like
 * fetchHTMLPage) so client components — e.g., SourceOnboardingWizard /
 * ConfigureAndTest — can import the type guard without pulling in
 * Node built-ins (`node:dns`) through the server-side fetch stack.
 */

/** Date locale for `chrono-node` parsing. Mirrors the union defined in `../utils`. */
export type DateLocale = "en-US" | "en-GB";

/** Column selectors for extracting event fields from each row. */
export interface GenericHtmlColumns {
  date: string;             // required — CSS selector (e.g., "td:nth-child(2)")
  kennelTag?: string;
  title?: string;
  hares?: string;
  location?: string;
  locationUrl?: string;     // extracts href from <a>
  startTime?: string;
  runNumber?: string;
  sourceUrl?: string;       // extracts href from <a>
}

/** Config shape stored in Source.config for generic HTML sources. */
export interface GenericHtmlConfig {
  containerSelector: string;  // CSS selector for the event container
  rowSelector: string;        // CSS selector for each row within container
  columns: GenericHtmlColumns;
  defaultKennelTag: string;
  dateLocale?: DateLocale;    // "en-US" | "en-GB" — defaults to "en-US"
  locationTruncateAfter?: "uk-postcode";  // truncate location at first UK postcode match
  locationRequiresPostcode?: boolean;      // with locationTruncateAfter="uk-postcode": when NO postcode is present, clear the location (it's theme/CTA text, not a geocodable venue — BOGS col 3, #1259)
  locationOmitIfMatches?: string[];        // regex strings; trimmed location matching any pattern is dropped (TBA, "Contact X to set this run", etc.)
  defaultStartTime?: string;               // "HH:MM" fallback when page doesn't have per-event times
  defaultStartTimeByKennel?: Record<string, string>; // per-kennelTag "HH:MM" map; takes precedence over defaultStartTime when the row's kennelTag matches a key
  skipKennelTags?: string[];               // raw kennel-column codes to drop (case-insensitive) — rows a sibling source already covers, e.g. BOGS on the West of England allprint page; otherwise they raise SOURCE_KENNEL_MISMATCH every scrape
  forwardDate?: boolean;                   // resolve year-less dates to next future occurrence
  maxPastDays?: number;                    // skip events with dates more than N days in the past
  maxFutureDays?: number;                  // skip events with dates more than N days in the future — bounds a short rolling hareline so a stale source's future-dated rows can't become phantom runs (#1533)
  directions?: {                           // description = the venue-cell notes after an HTML comment marker, plus a grid reference (#3867)
    afterComment: string;                  // comment text that opens the notes; a second one closes them
    skipSelector?: string;                 // elements among the notes that aren't directions
    gridRefSelector?: string;              // cell holding a map grid reference
  };
  stopWhenRunNumberDecreases?: boolean;    // stop parsing when run number drops (e.g., Cape Fear receding hareline)
  titleStripPatterns?: string[];           // regex strings removed from the title cell's text ("Hare wanted." inside the BOGS theme span, #3377); an empty result leaves no title
  startTimeFromLocation?: boolean;         // read a per-run "Noon start" / "7:00pm start" from the location cell, over the default times (Bristol, BOGS — #3478, #3377)
  cancelledIfMatches?: string[];           // regex strings tested on the location cell: a match reports the row as a cancelled run ("No hash this week.", #3376), matched on its date alone, so only for a source with one run per kennel and day
}

/** Type guard: does this config look like a GenericHtmlConfig? */
export function isGenericHtmlConfig(
  config: unknown,
): boolean {
  if (!config || typeof config !== "object") return false;
  const obj = config as Record<string, unknown>;
  return (
    typeof obj.containerSelector === "string" &&
    typeof obj.rowSelector === "string" &&
    typeof obj.columns === "object" &&
    obj.columns !== null &&
    !Array.isArray(obj.columns)
  );
}
