import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type {
  SourceAdapter,
  RawEventData,
  ScrapeResult,
  ErrorDetails,
} from "../types";
import { hasAnyErrors } from "../types";
import {
  fetchHTMLPage,
  chronoParseDate,
  filterEventsByWindow,
  normalizeHaresField,
  cleanLocationName,
} from "../utils";
import { findClockTime } from "../clock-time";

const DEFAULT_URL = "http://www.aucklandhashhouseharriers.co.nz/";
const KENNEL_TAG = "ah3-nz";

/** Club default — "All runs start at 6:30 PM, unless stated otherwise". */
const DEFAULT_START_TIME = "18:30";

/**
 * A run row starts with a `D-MMM-YY` date (e.g. `1-Jun-26`, `13-Jul-26`).
 * Single simple shape — no month-name enumeration (chrono validates the
 * matched slice). Linear, ReDoS-safe (Sonar S5852/S5843).
 */
const DATE_START_RE = /^\d{1,2}-[A-Za-z]{3}-\d{2}\b/;

/** Hare placeholder for an unassigned trail — emit no hare, no title. */
const HARE_WANTED_RE = /^hare\s+wanted$/i;

/** A hare cell that names an event instead: "RAT Run". */
const EVENT_NAME_RE = /\brun$/i;

/** The venue cell of a row whose details stand in a block of their own. */
const SEE_BELOW_RE = /^see details below\b/i;
const MEETING_POINT_RE = /^Meeting Point:(.*)$/im;
/** "Waitemata Station (Downtown)  - BEFORE 10:00 am" */
const BEFORE_TIME_RE = /[\s-]*\bbefore\s*$/i;
/** Where the notes start that some rows add after the venue: "BYOB (…) $5 towards the kitty". */
const VENUE_NOTES_RE = /\s(?:BYOB\b|\$\d)/i;

/**
 * Locate the "Upcoming Runs" text. The homepage is a Rocketspark site whose
 * run list lives in a Draft.js content block (`.public-DraftEditor-content`)
 * as TAB-delimited text (`<date>\t<hare>\t<venue>`), NOT a table. Key on the
 * block's content ("Upcoming Runs") rather than rotating Rocketspark class
 * names; fall back to whole-document text if the block class ever changes.
 */
export function extractUpcomingText($: cheerio.CheerioAPI): string {
  let found = "";
  $(".public-DraftEditor-content").each((_, el) => {
    const text = $(el).text();
    if (/Upcoming Runs/i.test(text)) {
      found = text;
      return false; // stop at the first matching block
    }
  });
  return found || $.root().text();
}

/**
 * Split the block text into one string per run. Rows are newline-separated,
 * but long venues wrap onto continuation lines (leading whitespace, no leading
 * date) — those are folded back into the preceding row. A blank line closes the
 * current row to further continuation, so trailing junk (e.g. a stray `- `
 * after the last run) is never appended to a real venue.
 */
export function groupRunRows(text: string): string[] {
  const rows: string[] = [];
  let current = "";
  let canAppend = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (DATE_START_RE.test(line)) {
      if (current) rows.push(current);
      // Strip only leading whitespace — a trailing tab is structural (it marks
      // an empty venue, e.g. "Hare Wanted\t"), so trimming it would drop the
      // third field and trip parseRunLine's delimiter-drift guard. Per-field
      // trimming happens in parseRunLine.
      current = rawLine.trimStart();
      canAppend = true;
    } else if (line === "") {
      canAppend = false;
    } else if (canAppend && current) {
      current += ` ${line}`;
    }
  }
  if (current) rows.push(current);
  return rows;
}

/** Parse a stated start time from the venue/notes tail. Defaults to 6:30 PM. */
export function parseStartTime(notes: string): string {
  return findClockTime(notes)?.time ?? DEFAULT_START_TIME;
}

/** True for what the kennel types before a special start time: "26 December (Boxing day), ". */
function isDayLabel(text: string): boolean {
  return text
    .split(/[,()]/)
    .map((part) => part.trim())
    .every((part) => part === "" || /^\d{1,2} [a-z]+$/i.test(part) || /day$/i.test(part));
}

/**
 * The venue without the day and time typed in front of it: "26 December (Boxing day),
 * 4pm Chelsea Sugar works" (#3632), "King's Birthday, 4pm Start. Pakuranga Sailing Club".
 * A closing "- BEFORE 10:00 am" goes as well.
 */
function withoutDayAndTime(venue: string): string {
  const time = findClockTime(venue);
  if (!time) return venue;
  const lead = venue.slice(0, time.start);
  if (BEFORE_TIME_RE.test(lead)) return lead.replace(BEFORE_TIME_RE, "");
  if (!isDayLabel(lead)) return venue;
  return venue.slice(time.end).replace(/^[\s,.]*start\b/i, "").replace(/^[\s,.:-]+/, "");
}

/** The block under a "See Details Below:" row, up to the next dated row. */
export function detailsBelow(text: string, row: string): string {
  const at = text.indexOf(row);
  if (at < 0) return "";
  const lines = text.slice(at + row.length).split(/\r?\n/);
  const next = lines.findIndex((line) => DATE_START_RE.test(line.trim()));
  return lines.slice(0, next < 0 ? undefined : next).join("\n");
}

/**
 * A row with only two fields sometimes joins hare and venue with " - " instead
 * of a tab ("23-Nov-26\tDio - 61A Holly Street, Avondale", Nov 2026). Split the
 * second field on its first " - " so it reads as `<date> <hare> <venue>`. Any
 * other two-field row is left alone and still fails loud in parseRunLine.
 */
function splitHareVenue(parts: string[]): string[] {
  if (parts.length !== 2) return parts;
  const sep = parts[1].indexOf(" - ");
  if (sep <= 0) return parts;
  return [parts[0], parts[1].slice(0, sep).trim(), parts[1].slice(sep + 3).trim()];
}

/**
 * Parse one TAB-delimited run row (`<date>\t<hare>\t<venue/notes>`) into
 * RawEventData. The tab delimiter makes multi-word hares ("Loose Change",
 * "Hard to Port") unambiguous — no greedy boundary heuristic needed. Returns
 * null when the leading token isn't a parseable date (caller records an error
 * so the row failure suppresses reconcile rather than silently dropping).
 */
export function parseRunLine(
  row: string,
  referenceDate = new Date(),
  sourceUrl = DEFAULT_URL,
  details = "",
): RawEventData | null {
  // Fields are normally tab-delimited, but the source is hand-edited and some
  // rows separate fields with runs of spaces instead of tabs (#2558: the
  // "24-Aug-26      Butcher  6 Waterstone Way …" row has no tabs at all, which
  // used to null the row and FAIL the whole scrape). Treat a tab OR a run of
  // 2+ spaces as one field delimiter — multi-word hares/venues use single
  // spaces, so this stays unambiguous. Two ReDoS-safe passes (tab→spaces, then
  // 2+ spaces→tab) avoid a tab/space alternation regex. `venue` below rejoins
  // any over-split tail with a space, so a 2+-space run inside a venue (e.g. a
  // folded continuation line) is harmless.
  const parts = splitHareVenue(
    row
      .replace(/\t/g, "  ")
      .replace(/ {2,}/g, "\t")
      .split("\t")
      .map((p) => p.trim()),
  );
  const dateRaw = parts[0] ?? "";
  const date = chronoParseDate(dateRaw.replaceAll("-", " "), "en-GB", referenceDate, {
    forwardDate: true,
  });
  if (!date) return null;

  // The source emits a fixed `<date> <hare> <venue>` shape — the venue delimiter
  // is present even when the venue is blank ("Hare Wanted\t"). Fewer than three
  // fields after delimiter normalization means the row is genuinely malformed
  // (e.g. a lone date); fail loud (null → caller records an error → reconcile
  // suppressed) rather than silently mis-binding venue text as the hare.
  if (parts.length < 3) return null;

  const hareRaw = parts[1] ?? "";

  // Some rows keep a stray dash in front of the venue ("\t- 49 Sprott Rd.").
  let venue = parts.slice(2).join(" ").replaceAll(/\s+/g, " ").trim().replace(/^-\s*/, "");
  const noHareYet = HARE_WANTED_RE.test(venue);
  // The second cell names an event, not a hare, in "RAT Run" and in "Auckland
  // Anniversary Day - Hare Wanted".
  const occasion = noHareYet || EVENT_NAME_RE.test(hareRaw) ? hareRaw : undefined;
  let hares: string | null | undefined;
  if (occasion) hares = null;
  else if (!HARE_WANTED_RE.test(hareRaw)) hares = normalizeHaresField(hareRaw);

  if (noHareYet) venue = "";
  if (SEE_BELOW_RE.test(venue)) venue = MEETING_POINT_RE.exec(details)?.[1].trim() ?? "";
  const place = withoutDayAndTime(venue);
  const notesAt = place.search(VENUE_NOTES_RE);
  // cleanLocationName returns null for placeholders ("Venue TBC"), CTA copy,
  // and empties — the source always provides the venue field, so null is the
  // correct explicit-clear (not undefined). Real venues pass through verbatim.
  const location = cleanLocationName(notesAt < 0 ? place : place.slice(0, notesAt));

  return {
    date,
    kennelTags: [KENNEL_TAG],
    // #1964 — the source has no per-event title or run number, so synthesize one
    // from the hare ("Run w/ Loose Change"). When the hare is a placeholder
    // ("Hare Wanted"), leave title undefined so merge falls back to the kennel
    // default ("Auckland H3 Trail").
    title: occasion ?? (hares ? `Run w/ ${hares}` : undefined),
    hares,
    location,
    startTime: parseStartTime(venue),
    ...(notesAt >= 0 && { description: place.slice(notesAt).trim() }),
    sourceUrl,
  };
}

/**
 * Auckland Hash House Harriers (Auckland H3) — New Zealand's oldest hash club
 * (est. 25 Aug 1970). Scrapes the rolling "Upcoming Runs" list on the
 * Rocketspark homepage. Server-rendered (Cheerio; no browser render). The list
 * is a Draft.js content block of TAB-delimited rows; venues occasionally wrap
 * onto continuation lines. No run numbers, no archive, no pagination — a
 * future-only rolling list (the source is seeded `upcomingOnly: true`).
 */
export class AucklandHashAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const url = source.url || DEFAULT_URL;
    const page = await fetchHTMLPage(url);
    if (!page.ok) return page.result;
    const { $, structureHash, fetchDurationMs } = page;

    const referenceDate = new Date();
    const upcomingText = extractUpcomingText($);
    const rows = groupRunRows(upcomingText);

    const events: RawEventData[] = [];
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};

    const addParseError = (row: number, error: string, rawText: string) => {
      errorDetails.parse = [
        ...(errorDetails.parse ?? []),
        { row, section: "upcoming-runs", error, rawText: rawText.slice(0, 2000) },
      ];
    };

    // Fail loud on an empty extraction. The "Upcoming Runs" block depends on the
    // Rocketspark Draft.js layout keeping literal newlines; if the markup ever
    // drifts to <br>-only rows (or the block disappears), groupRunRows returns
    // [] and a successful-but-empty scrape would silently look healthy — the
    // zero-event health alert only fires once a source's baseline is >0, so a
    // brand-new source stuck at 0 may never alert. Surface it so reconcile is
    // suppressed and the failure is visible.
    if (rows.length === 0) {
      errors.push("No run rows found in the Upcoming Runs block");
      addParseError(0, "No run rows found in the Upcoming Runs block", upcomingText);
    }

    rows.forEach((row, i) => {
      try {
        const event = parseRunLine(row, referenceDate, url, detailsBelow(upcomingText, row));
        if (event) {
          events.push(event);
        } else {
          // A run-shaped row that won't parse (e.g. a typo'd date) is a hard
          // signal, not noise: surface it in errors[] so scrape.ts suppresses
          // the destructive reconcile rather than CANCELLING a live event.
          errors.push(`Unparseable run row ${i}: ${row.slice(0, 120)}`);
          addParseError(i, "Could not parse run row", row);
        }
      } catch (err) {
        errors.push(`Error parsing row ${i}: ${err}`);
        addParseError(i, String(err), row);
      }
    });

    const filtered = filterEventsByWindow(events, options?.days ?? 365);

    return {
      events: filtered,
      errors,
      structureHash,
      errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
      diagnosticContext: {
        rowsFound: rows.length,
        eventsParsed: filtered.length,
        totalBeforeFilter: events.length,
        fetchDurationMs,
      },
    };
  }
}
