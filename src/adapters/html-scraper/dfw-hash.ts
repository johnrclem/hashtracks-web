/**
 * DFW Hash House Harriers Calendar Adapter
 *
 * Scrapes dfwhhh.org/calendar/ — a PHP-generated "Martha's Calendar Generator"
 * table-grid calendar covering 5 DFW-area kennels. The page uses:
 *   - <table class="main"> with <th> day-of-week headers (Sunday–Saturday)
 *   - Each day cell (<td class="day">) nests a <table class="inner"> with:
 *     - <td class="dom">N</td> or <td class="holiday"><span class="tag">Label</span>N</td>
 *     - <td class="event"> containing <img> icons, titles, and <em> hare names
 *   - Multi-event days link to multi.php instead of event.php
 *   - Detail pages (event.php?month=M&day=D&year=Y&no=1) have time, location, etc.
 *
 * URL pattern: http://www.dfwhhh.org/calendar/YYYY/$MM-YYYY.php
 * HTTP-only (expired SSL) — uses safeFetch which handles HTTP.
 *
 * Scrapes a forward window of month pages, then enriches each event from its
 * detail page, all over one keep-alive connection (see `createDFWAgent`).
 */
import { Agent, type Dispatcher } from "undici";
import type { Source } from "@/generated/prisma/client";
import type {
  SourceAdapter,
  RawEventData,
  ScrapeResult,
  ErrorDetails,
  PaginationOutcome,
} from "../types";
import { hasAnyErrors } from "../types";
import { describeFetchError, isTransientNetworkError, safeFetch } from "../safe-fetch";
import { MONTHS_ZERO, parse12HourTime, stripHtmlTags, stripPlaceholder } from "../utils";
import { flagCalledOff } from "../cancelled-run";
import { generateStructureHash } from "@/pipeline/structure-hash";
import * as cheerio from "cheerio";
import type { CheerioAPI, Cheerio } from "cheerio";
import type { AnyNode } from "domhandler";

/**
 * Icon filename → kennelCode mapping.
 * Values are immutable kennelCodes (not shortNames) for stable resolution.
 * The <img> src attribute ends with one of these filenames.
 */
export const ICON_TO_KENNEL: Record<string, string> = {
  "dallas.png": "dh3-tx",
  "DUH.png": "duhhh",
  "NoDHHH2.png": "noduhhh",
  "ftworth.png": "fwh3",
  "YAKH3.png": "yakh3",
};

/** Base URL for resolving relative detail page links. */
const DFW_BASE_URL = "http://www.dfwhhh.org/calendar";

/**
 * Build the URL for a given month's calendar page.
 * Format: http://www.dfwhhh.org/calendar/YYYY/$MM-YYYY.php
 */
export function buildDFWMonthUrl(year: number, month: number): string {
  const mm = String(month + 1).padStart(2, "0"); // month is 0-indexed
  return `http://www.dfwhhh.org/calendar/${year}/$${mm}-${year}.php`;
}

/** Event with optional detail page URL for enrichment. */
interface DFWEventWithDetail {
  event: RawEventData;
  detailUrl?: string;
}

/**
 * Extract the day number from a calendar cell's inner table.
 *
 * The DFW calendar nests a <table class="inner"> inside each <td class="day">:
 *   - Normal days: <td class="dom">N</td>
 *   - Holiday days: <td class="holiday"><span class="tag">Label</span>N</td>
 *   - Event weeks:  <td class="blue_bar"><span class="tag">EOP #6</span>N</td>
 *
 * Falls back to scanning for the first standalone number in cell text.
 */
function extractDayNumber($cell: Cheerio<AnyNode>, _$: CheerioAPI): number | undefined {
  // The day number sits in the inner table's first cell, after an optional
  // label tag. Its class varies (dom, holiday, blue_bar for event weeks like
  // "EOP #6"), so read that cell without the tag rather than by class: the
  // number fallback below read "EOP #6 26" as the 6th (#3440).
  const domCell = $cell.find("table.inner tr").first().children("td").first().clone();
  domCell.find("span.tag").remove();
  if (domCell.length > 0) {
    const domText = domCell.text().trim();
    const domMatch = /^(\d{1,2})$/.exec(domText);
    if (domMatch) {
      const day = parseInt(domMatch[1], 10);
      if (day >= 1 && day <= 31) return day;
    }
  }

  // Fallback: scan for first 1-2 digit number in cell text
  const cellText = $cell.text().trim();
  const dayMatch = cellText.match(/\b(\d{1,2})\b/);
  if (dayMatch) {
    const day = parseInt(dayMatch[1], 10);
    if (day >= 1 && day <= 31) return day;
  }

  return undefined;
}

/**
 * Extract events from a single month's calendar HTML.
 * @param $ - Cheerio instance loaded with the page HTML
 * @param year - Calendar year
 * @param month - Calendar month (0-indexed)
 * @param sourceUrl - URL of the page (for sourceUrl field)
 * @returns Array of parsed events (with detail URLs) and any errors
 */
export function extractDFWEvents(
  $: CheerioAPI,
  year: number,
  month: number,
  sourceUrl: string,
): { events: DFWEventWithDetail[]; multiDays: DFWMultiDay[]; errors: string[]; errorDetails: ErrorDetails } {
  const events: DFWEventWithDetail[] = [];
  const multiDays: DFWMultiDay[] = [];
  const errors: string[] = [];
  const errorDetails: ErrorDetails = {};

  // Find the main calendar table — look for table with day-of-week headers
  const tables = $("table");
  if (tables.length === 0) {
    errors.push("No table found on page");
    return { events, multiDays, errors, errorDetails };
  }

  let calendarTable: Cheerio<AnyNode> | null = null;
  tables.each((_i, table) => {
    const firstRowText = $(table).find("tr").first().text().toLowerCase();
    if (
      firstRowText.includes("sun") &&
      firstRowText.includes("mon") &&
      firstRowText.includes("tue")
    ) {
      calendarTable = $(table);
      return false;
    }
  });

  if (!calendarTable) {
    errors.push("No calendar table found (missing day-of-week headers)");
    return { events, multiDays, errors, errorDetails };
  }

  // Process each day cell (skip header row, skip inner nested tables)
  const dayCells = (calendarTable as Cheerio<AnyNode>).find("> tbody > tr > td.day, > tr > td.day");

  // If no td.day cells found, fall back to legacy row-based parsing
  const cells = dayCells.length > 0
    ? dayCells
    : (calendarTable as Cheerio<AnyNode>).find("> tbody > tr > td, > tr > td").not("th");

  cells.each((_j, cell) => {
    const $cell = $(cell);

    try {
      const day = extractDayNumber($cell, $);
      if (day === undefined) return;

      // Find the event content area (prefer td.event inside nested table)
      const $eventCell = $cell.find("td.event");
      const $content = $eventCell.length > 0 ? $eventCell : $cell;

      const imgs = $content.find("img");
      if (imgs.length === 0) return;

      const date = new Date(Date.UTC(year, month, day, 12, 0, 0));
      const dateStr = date.toISOString().split("T")[0];

      let detailUrl: string | undefined;
      const eventLink = $content.find('a[href*="event.php"]').first();
      if (eventLink.length > 0) {
        const href = eventLink.attr("href") ?? "";
        detailUrl = href.startsWith("http") ? href : `${DFW_BASE_URL}/${year}/${href}`;
      }

      const multiLink = $content.find('a[href*="multi.php"]').first();
      const isMultiEvent = multiLink.length > 0;
      if (isMultiEvent) {
        const href = multiLink.attr("href") ?? "";
        multiDays.push({ date: dateStr, url: href.startsWith("http") ? href : `${DFW_BASE_URL}/${year}/${href}` });
      }

      imgs.each((_k, img) => {
        const src = $(img).attr("src") || "";
        // Match icon filename from the end of the src path
        let kennelTag: string | undefined;
        for (const [icon, tag] of Object.entries(ICON_TO_KENNEL)) {
          if (src.endsWith(icon)) {
            kennelTag = tag;
            break;
          }
        }
        if (!kennelTag) return;

        // Extract hares from <em> tags within the event content
        const emTexts: string[] = [];
        $content.find("em").each((_m, em) => {
          const t = $(em).text().trim();
          if (t) emTexts.push(t);
        });
        const hares = emTexts.length > 0 ? emTexts.join(", ") : undefined;

        // Extract title from event content HTML
        const contentHtml = $content.html() ?? "";
        const titleHtml = contentHtml
          .replace(/<em[^>]*>.*?<\/em>/gi, "")
          .replace(/<img[^>]*\/?>/gi, "")
          .replace(/<a[^>]*>.*?<\/a>/gi, "")
          .replace(/<br\s*\/?>/gi, " ");
        let title = titleHtml.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
        // A cell without td.event carries its day number in the same text; td.event
        // holds the name alone, so a number there is part of it ("75th B-Day Hash", #3791).
        if ($eventCell.length === 0) title = title.replace(/^\d{1,2}\s*/, "").trim();
        title = title.replace(/^[,\-–\s]+|[,\-–\s]+$/g, "").trim();
        // Remove multi-event placeholder text
        title = title.replace(/\d+ Events? Today/i, "").trim();

        // For multi-event days, construct per-event detail URL
        let eventDetailUrl = detailUrl;
        if (isMultiEvent && !detailUrl) {
          // Multi-event days: each event has its own event.php?...&no=N link
          const perEventLink = $(img).closest("a").attr("href") ?? "";
          if (perEventLink.includes("event.php")) {
            eventDetailUrl = perEventLink.startsWith("http")
              ? perEventLink
              : `${DFW_BASE_URL}/${year}/${perEventLink}`;
          }
        }

        const event: RawEventData = {
          date: dateStr,
          kennelTags: [kennelTag],          sourceUrl,
          ...(title && { title }),
          ...(hares && { hares }),
        };

        events.push({ event, detailUrl: eventDetailUrl });
      });
    } catch (err) {
      errors.push(`Error parsing cell: ${err}`);
      errorDetails.parse = [
        ...(errorDetails.parse ?? []),
        { row: _j, section: "calendar", error: String(err) },
      ];
    }
  });

  return { events, multiDays, errors, errorDetails };
}

/** A calendar cell that only says "N Events Today": its runs are on multi.php (#3440). */
export interface DFWMultiDay {
  date: string;
  url: string;
}

/**
 * The runs on a multi.php day page. Each `div.event` holds one event: a link
 * to its event.php page around a kennel icon, the event name after it and the
 * hares in `<em>`. Events whose icon is no DFW kennel (happy hours, other
 * cities' hashes) are skipped, as on the month grid.
 */
export function extractDFWMultiEvents(
  $: CheerioAPI,
  day: DFWMultiDay,
  year: number,
  sourceUrl: string,
): DFWEventWithDetail[] {
  const events: DFWEventWithDetail[] = [];
  $("div.event").each((_i, div) => {
    const $div = $(div);
    const $link = $div.find('a[href*="event.php"]').first();
    const src = $link.find("img").attr("src") ?? "";
    const kennelTag = Object.entries(ICON_TO_KENNEL).find(([icon]) => src.endsWith(icon))?.[1];
    if (!kennelTag) return;
    const href = $link.attr("href") ?? "";
    const hares = $div.find("em").map((_k, em) => $(em).text().trim()).get().filter(Boolean).join(", ");
    // "1:00 PM to 5:00 PM" → "13:00". The event page's time overrides it at
    // enrichment; this one stands when that page gives none.
    const startTime = parse12HourTime($div.find(".time").text());
    const $name = $div.clone();
    $name.find(".time, a, em").remove();
    const title = $name.text().replace(/\s+/g, " ").trim();
    events.push({
      event: {
        date: day.date,
        kennelTags: [kennelTag],
        sourceUrl,
        ...(title && { title }),
        ...(hares && { hares }),
        ...(startTime && { startTime }),
      },
      detailUrl: href.startsWith("http") ? href : `${DFW_BASE_URL}/${year}/${href}`,
    });
  });
  return events;
}

/** Separators the cost text puts around "Pay Online:" ("$10.00 - Pay Online:"). */
const COST_SEPARATOR_RE = /[\s,:–—-]/;
const LEADING_SEPARATORS_RE = /^[\s,:–—-]+/;
const PAY_ONLINE_RE = /Pay\s+Online\b/i;
/** A payment button typed as plain text: "Paypal $10", a bare "Paypal", "QR Code". */
const PAY_BUTTON_RE = /^(?:Paypal(?:\s+\$\d+(?:\.\d\d)?|$)|QR\s+Code)/i;
/** " -  - " left where a link sat between two separators. */
const DOUBLED_SEPARATOR_RE = / [-–—] +([-–—]) /;

/**
 * The cost without "Pay Online:" and the payment buttons right after it. Text
 * that follows the buttons stays: it can be the day-of price ("$20 Day off").
 */
function dropPayOnline(text: string): string {
  const match = PAY_ONLINE_RE.exec(text);
  if (!match) return text;
  let end = match.index;
  while (end > 0 && COST_SEPARATOR_RE.test(text[end - 1])) end--;
  const head = text.slice(0, end);
  let rest = text.slice(match.index + match[0].length).replace(LEADING_SEPARATORS_RE, "");
  while (PAY_BUTTON_RE.test(rest)) {
    rest = rest.replace(PAY_BUTTON_RE, "").replace(LEADING_SEPARATORS_RE, "");
  }
  // A closing quote left over from a quoted cost is not worth keeping.
  if (!/[a-z\d]/i.test(rest)) return head;
  return head ? `${head} - ${rest}` : rest;
}

/** "cash -  - Zelle" → "cash - Zelle", one pair at a time (no backtracking scan). */
function collapseDoubledSeparators(text: string): string {
  let out = text;
  while (DOUBLED_SEPARATOR_RE.test(out)) out = out.replace(DOUBLED_SEPARATOR_RE, " $1 ");
  return out;
}

/**
 * Patterns that indicate the heading is a kennel name, not a venue.
 * Case-insensitive matching.
 */
const KENNEL_NAME_PATTERNS = [
  /hash/i,
  /\bh3\b/i,
  /\bh4\b/i,
  /\bhhh\b/i,
  /\bdallas\b/i,
  /\bduh\b/i,
  /\bnoduh\b/i,
  /\bfort worth\b/i,
  /\bdfw\b/i,
  /\byak\b/i,
];

/** Day-of-week prefix pattern (detail pages sometimes have date headings). */
const DAY_PREFIX_PATTERN = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)/i;

/**
 * Hash-specific signals for accepting an <h1> as the event TITLE (#1768).
 * Narrower than KENNEL_NAME_PATTERNS (which also matches bare city names like
 * "Dallas"/"DFW") so a venue heading such as "Dallas Arboretum" can't hijack
 * the title (Codex review). Every DFW kennel's event name carries one of these:
 * "NODUH Hash", "Dallas Urban Hash", "Fort Worth Hash", "YAKH3" (→ "H3").
 */
const HASH_TITLE_PATTERNS = [/hash/i, /h[3-5]\b/i, /\bhhh\b/i];

/** Long-form month + day + year regex for detail-page date headings. */
const DETAIL_DATE_PATTERN =
  /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/i;

/**
 * Extract the canonical event date from a detail-page heading.
 *
 * Detail pages render the date as `<h2>Wednesday, April 22, 2026</h2>` (or
 * occasionally in `<h1>`). This is the source of truth — the calendar grid
 * cell can drift when a wide multi-day event (e.g. Texas Interhash) confuses
 * cell-to-day-of-week alignment, mistagging events with the wrong date (#1155).
 *
 * Returns ISO `YYYY-MM-DD` (UTC) or undefined if no parseable heading is found.
 */
export function extractDetailPageDate($: CheerioAPI): string | undefined {
  const candidates: string[] = [];
  $("h2").each((_i, el) => {
    candidates.push($(el).text().trim());
  });
  $("h1").each((_i, el) => {
    candidates.push($(el).text().trim());
  });

  for (const text of candidates) {
    if (!text || !DAY_PREFIX_PATTERN.test(text)) continue;
    const match = DETAIL_DATE_PATTERN.exec(text);
    if (!match) continue;
    const month = MONTHS_ZERO[match[1].toLowerCase()];
    const day = Number.parseInt(match[2], 10);
    const year = Number.parseInt(match[3], 10);
    if (day < 1 || day > 31) continue;
    // Date.UTC silently normalizes overflowed inputs (Feb 31 → Mar 3); reject
    // those rather than mis-key downstream merge/fingerprint logic.
    const candidate = new Date(Date.UTC(year, month, day, 12, 0, 0));
    if (
      candidate.getUTCFullYear() !== year ||
      candidate.getUTCMonth() !== month ||
      candidate.getUTCDate() !== day
    ) {
      continue;
    }
    return candidate.toISOString().split("T")[0];
  }

  return undefined;
}

/**
 * Extract a venue name from the detail page headings.
 *
 * Looks at <h2> text (skipping date-like headings), then falls back to <h1>.
 * Filters out kennel names and empty/whitespace strings.
 */
function extractVenueName($: CheerioAPI): string | undefined {
  // Collect candidate headings: all <h2> then <h1>
  const candidates: string[] = [];
  $("h2").each((_i, el) => {
    candidates.push($(el).text().trim());
  });
  $("h1").each((_i, el) => {
    candidates.push($(el).text().trim());
  });

  for (const text of candidates) {
    if (!text) continue;
    // Skip date-like headings (e.g. "Monday, March 23, 2026")
    if (DAY_PREFIX_PATTERN.test(text)) continue;
    // Skip kennel name headings
    if (KENNEL_NAME_PATTERNS.some((p) => p.test(text))) continue;
    // Skip event-name headings carrying a hash signal — a heading that
    // qualifies as a title is never a venue. The \b-anchored KENNEL_NAME_PATTERNS
    // miss concatenated acronyms like "YAKH3" (no boundary between K-H-3), so
    // without this the bare <h1>YAKH3</h1> leaked in as a venue prefix (#1826).
    if (HASH_TITLE_PATTERNS.some((p) => p.test(text))) continue;
    // Skip run number headings
    if (/Hash Run No/i.test(text)) continue;
    return text;
  }

  return undefined;
}

/**
 * Extract the event-name title from a detail-page heading (#1768).
 *
 * Detail pages render the event name in <h1> (e.g. "NODUH Hash", "Dallas Urban
 * Hash") — separate from the date <h2> and the "Hash Run No N" <h3>. Without
 * this, the adapter left `title` undefined and merge synthesized the
 * "NODUHHH Trail #N" placeholder.
 *
 * Only event-name headings are titles: those carry a hash signal
 * (`HASH_TITLE_PATTERNS` — "Hash"/"H3"/"HHH"). A bare venue heading like
 * "Twin Peaks" or a city-named venue like "Dallas Arboretum" does NOT match and
 * is left to `extractVenueName`, so it never hijacks the event title. Date-like
 * and run-number headings are skipped too.
 */
function extractDetailPageTitle($: CheerioAPI): string | undefined {
  let title: string | undefined;
  $("h1").each((_i, el) => {
    if (title) return;
    const text = $(el).text().trim();
    if (!text || DAY_PREFIX_PATTERN.test(text)) return;
    if (/Hash Run No/i.test(text)) return;
    if (!HASH_TITLE_PATTERNS.some((p) => p.test(text))) return;
    title = text;
  });
  return title;
}

/**
 * Map a "TURDs? (Dogs)" detail-page value to the structured dogFriendly
 * boolean (#1770). Affirmative values ("Yes", "OK on a leash …") → true;
 * explicit negatives ("No", "No dogs", "Not allowed") → false. Anything the
 * heuristic doesn't recognize returns `null` (unknown) — it must NOT fail open
 * to `true`, or an ambiguous/negative value would publish a dog-hostile trail
 * as dog-friendly (Codex review). The "Nothing yet" placeholder never reaches
 * here (filtered by the value guard in parseDFWDetailPage).
 *
 * The boolean intentionally drops nuanced caveats like "OK on a leash - for
 * their own safety"; a verbatim `dogPolicy` text field is a cycle-15 follow-up.
 * Returns `undefined` (not null) for unrecognized values so the merge pipeline
 * preserves any existing value rather than treating it as an explicit clear.
 */
function parseDogFriendly(value: string): boolean | undefined {
  const v = value.trim().toLowerCase();
  // Negatives win first: "No dogs, even on leash" must be false, not true
  // (Codex review — leash mention alone is not an affirmative signal).
  if (/^no\b/.test(v) || v.includes("no dog") || v.includes("not allow") || v.includes("not permit")) {
    return false;
  }
  if (v.includes("leash") || /^(?:yes|ok|sure|welcome|allowed)\b/.test(v)) {
    return true;
  }
  return undefined;
}

/**
 * Parse a DFW event detail page for time, location, and other fields.
 *
 * Detail pages use <h5><em>Label:</em> Value</h5> format:
 *   - Time: "7:00 PM"
 *   - Start address: "Sam Houston Trail Park, Irving"
 *   - Hares: "Casting Cooch"
 *   - Hash cash: "$7.00 cash - Paypal $7 ..." (verbatim, no cleanup — see #1151)
 *   - Description: free-form prose
 *   - Hash Run No NNN (in <h3>)
 *   - Canonical date in <h2> (e.g. "Wednesday, April 22, 2026") — see #1155
 */
/**
 * Trailing US "<state> <zip>" matcher (e.g. " Tx 76040"). The two-letter state
 * and 5-digit zip are the only unambiguous anchors in a comma-less address, so
 * we leave the street/city boundary alone. Every quantifier is bounded (`\s{1,4}`,
 * no unbounded `\s+`/`.*`) so the match is provably linear — clear of the
 * ReDoS-shape analyzer (Sonar S5852).
 */
const STATE_ZIP_TAIL_RE = /\s([A-Za-z]{2})\s{1,4}(\d{5}(?:-\d{4})?)$/;

/**
 * Valid USPS state/territory codes. The matched two-letter token must be a real
 * state before we treat the tail as "City ST ZIP" — otherwise a stray two-letter
 * word before a zip ("… in 90210", "PO Box 12 in 90210") would be miscapitalized
 * into a bogus state (codex review).
 */
const US_STATE_CODES = new Set([
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA",
  "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD",
  "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ",
  "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC",
  "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
  "DC", "PR", "VI", "GU", "AS", "MP",
]);

/**
 * Normalize an inline, comma-less, lowercase-state address tail so it reads
 * ", ST 12345" — e.g. "309 Maloney Court Euless Tx 76040" →
 * "309 Maloney Court Euless, TX 76040". DFW's source publishes some addresses
 * this way; without the comma + uppercase state the downstream "complete US
 * address" guards in `suppressRedundantCity` (merge.ts) and `getLocationDisplay`
 * miss it, so a reverse-geocoded city ("Rowlett, TX") gets appended and the map
 * pin lands ~20 mi away in the wrong DFW city (#2020). Idempotent on
 * already-formatted "City, TX 12345" input.
 */
export function normalizeStateZipTail(location: string): string {
  const loc = location.trim();
  const m = STATE_ZIP_TAIL_RE.exec(loc);
  if (!m) return loc;
  const state = m[1].toUpperCase();
  if (!US_STATE_CODES.has(state)) return loc;
  // Trim trailing spaces/commas procedurally (a regex `/[\s,]+$/` trips the
  // ReDoS-shape analyzer even though it's linear — Sonar S5852).
  let end = m.index;
  while (end > 0 && " \t,".includes(loc[end - 1])) end--;
  const prefix = loc.slice(0, end);
  if (!prefix) return loc;
  return `${prefix}, ${state} ${m[2]}`;
}

const TRAIL_TYPE_LINE_RE = /^Trail Type\s*:(.*)$/i;
/** Longer than this is a sentence, not a trail type. */
const TRAIL_TYPE_MAX_LENGTH = 40;

/**
 * The "Trail Type: A to A" line of a description (#3792), read from its own
 * `<br>` line: the flattened description runs it into the "Bring:" line after it.
 * `null` when the label is there with no usable value, undefined when it is absent.
 */
function trailTypeFromDescription(html: string): string | null | undefined {
  for (const part of html.split(/<br\s*\/?>/i)) {
    const line = stripHtmlTags(part, " ").replace(/\s+/g, " ").trim();
    const m = TRAIL_TYPE_LINE_RE.exec(line);
    if (!m) continue;
    const value = stripPlaceholder(m[1].trim());
    return value && value.length <= TRAIL_TYPE_MAX_LENGTH ? value : null;
  }
  return undefined;
}

export function parseDFWDetailPage($: CheerioAPI): {
  /** The kennel's name ("Dallas Hash"). */
  title?: string;
  /** The run's own name, when it has one. The daily scrape takes it from the grid. */
  runName?: string;
  startTime?: string;
  location?: string;
  hares?: string;
  runNumber?: number;
  description?: string;
  /** From the description's "Trail Type:" line; the description keeps the line. */
  trailType?: string | null;
  cost?: string;
  date?: string;
  dogFriendly?: boolean;
} {
  const result: {
    title?: string;
    runName?: string;
    startTime?: string;
    location?: string;
    hares?: string;
    runNumber?: number;
    description?: string;
    trailType?: string | null;
    cost?: string;
    date?: string;
    dogFriendly?: boolean;
  } = {};

  // Extract fields from <h5><em>Label:</em> Value</h5> pattern. Multi-line
  // addresses use <br/> for separators; stripHtmlTags replaces those with
  // ", " so the value reads "Venue, Street, City, ST ZIP" instead of the
  // concatenated run-on "VenueStreetCity ST ZIP" (#520).
  $("h5").each((_i, h5) => {
    const $h5 = $(h5);
    const label = $h5.find("em").first().text().trim().toLowerCase();
    const $h5Clone = $h5.clone();
    $h5Clone.find("em").first().remove();
    const rawValue = stripHtmlTags($h5Clone.html() ?? "", ", ");
    // Also collapse any duplicate separators introduced by empty-line <br/><br/>.
    const value = rawValue
      .replace(/^[\s:,]+/, "")
      .replace(/(?:,\s*){2,}/g, ", ")
      .trim();

    if (!value || value.toLowerCase() === "nothing yet") return;

    if (label.startsWith("time:")) {
      result.startTime = parse12HourTime(value);
    } else if (label.startsWith("start address:")) {
      // Multi-line addresses keep ", " separators (#520), but a blank line or
      // trailing space before a break can leave a stray " ," (#1769); drop the
      // whitespace before the comma without collapsing the address fields.
      result.location = value.replace(/\s+,/g, ",");
    } else if (label.startsWith("hares:") || label.startsWith("hare:")) {
      result.hares = value;
    } else if (label.startsWith("hash cash:")) {
      // Verbatim — issue authors explicitly call this out (#1151). Use
      // rawValue (no run-collapsing) so payment instructions and embedded
      // separators are preserved as the source published them.
      // "Pay Online:" leads into payment buttons ("Paypal $10", "QR Code"),
      // linked or plain text; the buttons and the lead-in go, the text after
      // them stays (#3442). Other links lose their label only.
      const $cost = $h5Clone.clone();
      $cost.find("a").remove();
      result.cost = collapseDoubledSeparators(
        dropPayOnline(stripHtmlTags($cost.html() ?? "", ", ").replace(/^[\s:,]+/, "")),
      ).trim();
    } else if (label.startsWith("description:")) {
      // Prose, not an address: join source line breaks with spaces, not ", "
      // (#1769). The shared ", " separator injected "line1., , line2." comma
      // artifacts into descriptions. Re-strip with a space separator and
      // collapse the resulting whitespace runs.
      result.description = stripHtmlTags($h5Clone.html() ?? "", " ")
        .replace(/^[\s:,]+/, "")
        .replace(/\s+/g, " ")
        .trim();
      const trailType = trailTypeFromDescription($h5Clone.html() ?? "");
      if (trailType !== undefined) result.trailType = trailType;
    } else if (label.startsWith("turds")) {
      // "TURDs? (Dogs): Yes" / "OK on a leash - for their own safety" / "No".
      // Map to the structured dogFriendly boolean (#1770). "Nothing yet" is
      // already filtered by the value guard above. Ambiguous values return
      // undefined → leave the field unset (preserve existing) rather than clear.
      const dog = parseDogFriendly(value);
      if (dog !== undefined) result.dogFriendly = dog;
    }
  });

  const detailTitle = extractDetailPageTitle($);
  if (detailTitle) result.title = detailTitle;

  const runName = stripHtmlTags($("h6").first().html() ?? "", " ").replace(/\s+/g, " ").trim();
  if (runName) result.runName = runName;

  const detailDate = extractDetailPageDate($);
  if (detailDate) result.date = detailDate;

  const h3Text = $("h3").first().text().trim();
  // The 2024 pages write "Hash Run № 757".
  const runMatch = h3Text.match(/Hash Run (?:No|№)\s*(\d+)/i);
  if (runMatch) {
    result.runNumber = parseInt(runMatch[1], 10);
  }

  // Extract venue name from <h2> heading and prepend to location, but
  // skip when the location already begins with the same venue string —
  // DUHHH-style addresses often repeat the venue on their first <br/>
  // line, and now that <br/> is preserved as ", " (#520), naively
  // prepending would produce "Venue, Venue, 123 Street, ...".
  if (result.location) {
    const venueName = extractVenueName($);
    if (venueName) {
      // startsWith (not exact match) covers the case where the first address
      // segment extends the venue name, e.g. venue "Twin Peaks" and first
      // line "Twin Peaks Restaurant" — we still don't want to prepend.
      const loweredLocation = result.location.toLowerCase();
      const loweredVenue = venueName.toLowerCase();
      if (!loweredLocation.startsWith(loweredVenue)) {
        result.location = `${venueName}, ${result.location}`;
      }
    }
    result.location = normalizeStateZipTail(result.location);
  }

  return result;
}

const USER_AGENT = "Mozilla/5.0 (compatible; HashTracks-Scraper)";

/**
 * Time the adapter may spend fetching. Vercel stops the scrape function at
 * 300 s, and a merge that rewrites every run has taken up to ~16 s, so the
 * pages must be read well before that or the whole scrape is lost.
 */
const FETCH_BUDGET_MS = 210_000;
/** One request's limit. A new connection has taken 57 s to answer (Dec 2026). */
const REQUEST_TIMEOUT_MS = 90_000;
/** Tries per page. A failure is a connection that never opened or never answered. */
const MAX_ATTEMPTS = 3;
/** Pause before trying a page again. */
const RETRY_DELAY_MS = 2_000;

/** Default forward window when the caller passes no `days` (days fallback). */
const DEFAULT_FORWARD_DAYS = 90;
/** Cap on monthly calendar pages fetched per scrape (≈ one year forward). */
const MAX_MONTHS_AHEAD = 13;

/**
 * Return the current year/month in the DFW (America/Chicago) timezone.
 * The DFW calendar runs on local time, so using UTC month boundaries would
 * roll into the "next" month several hours early on the last evening of a
 * month, causing the adapter to miss events still live on the current-month
 * page (CodeRabbit review).
 */
function getDfwLocalYearMonth(now: Date): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "numeric",
  }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value) - 1; // 0-indexed
  return { year, month };
}

/**
 * Enumerate the (year, month) calendar pages to fetch for a forward `days`
 * window starting from `now` (#1767). Always runs forward — the current month
 * plus enough following months to cover the window. `+1` accounts for the
 * partial month at the far edge; clamped to [2, MAX_MONTHS_AHEAD] so a small
 * window still fetches current+next and a huge one can't fan out unbounded.
 * Uses DFW-local (America/Chicago) month boundaries (#1767 CodeRabbit).
 */
export function computeForwardMonths(
  now: Date,
  days: number,
): { year: number; month: number }[] {
  const { year: currentYear, month: currentMonth } = getDfwLocalYearMonth(now);
  const monthsToFetch = Math.min(
    MAX_MONTHS_AHEAD,
    Math.max(2, Math.ceil(days / 30) + 1),
  );
  return Array.from({ length: monthsToFetch }, (_v, i) => {
    const offset = currentMonth + i;
    return { year: currentYear + Math.floor(offset / 12), month: offset % 12 };
  });
}

/**
 * One keep-alive connection for the whole scrape. Since Dec 2026 dfwhhh.org
 * takes 15–25 s, sometimes over a minute, to answer a new connection, and
 * drops some outright, but answers in about 0.1 s on one already open. It
 * sends `Keep-Alive: timeout=1`, which undici's default 2 s margin turns into
 * "close after every response", so the default fetch reconnected for each of
 * ~125 pages and ran past Vercel's 300 s limit. A 500 ms margin keeps the
 * socket for the next request, which follows at once. A 30 s connect timeout
 * outlasts the dropped SYNs that undici's 10 s default gave up on.
 */
function createDFWAgent(): Agent {
  return new Agent({ connections: 1, keepAliveTimeoutThreshold: 500, connect: { timeout: 30_000 } });
}

/** The scrape's time budget ran out before a page was read. */
class DFWBudgetError extends Error {
  constructor() {
    super("time budget spent");
    this.name = "DFWBudgetError";
  }
}

/** A page answered with an HTTP error status. Not retried. */
class DFWHttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
    this.name = "DFWHttpError";
  }
}

/** The request's AbortSignal.timeout fired. */
function isTimeoutError(err: unknown): boolean {
  return err instanceof Error && err.name === "TimeoutError";
}

/** Failures worth another try: no connection, no answer, or a dropped one. */
function isRetryableFetchError(err: unknown): boolean {
  return isTransientNetworkError(err)
    || isTimeoutError(err)
    || (err instanceof TypeError && err.message === "terminated");
}

function describePageError(err: unknown): string {
  return err instanceof DFWHttpError ? err.message : describeFetchError(err);
}

/** Copy an event page's fields onto the grid event. */
export function applyDetail(evt: RawEventData, detail: ReturnType<typeof parseDFWDetailPage>): void {
  // Canonical event name from the detail page (#1768) — used when the
  // calendar grid yielded no title, so merge uses "NODUH Hash" instead
  // of synthesizing the "NODUHHH Trail #N" placeholder. Don't clobber a
  // real grid title (e.g. a special-run name) that was extracted from
  // the cell (CodeRabbit review).
  if (detail.title && !evt.title) evt.title = detail.title;
  if (detail.startTime) evt.startTime = detail.startTime;
  if (detail.location) evt.location = detail.location;
  if (detail.runNumber) evt.runNumber = detail.runNumber;
  if (detail.hares) evt.hares = detail.hares;
  if (detail.description) evt.description = detail.description;
  if (detail.trailType !== undefined) evt.trailType = detail.trailType;
  if (detail.cost) evt.cost = detail.cost;
  if (detail.dogFriendly !== undefined) evt.dogFriendly = detail.dogFriendly;
  // Detail-page date is canonical — overrides the grid cell date when
  // they disagree. Calendar grid can drift on multi-day cells (#1155).
  if (detail.date && detail.date !== evt.date) {
    console.warn(
      `[dfw-hash] date override for run #${detail.runNumber ?? "?"}: grid=${evt.date} → detail=${detail.date}`,
    );
    evt.date = detail.date;
  }
}

/** A multi-event day found on a month grid. */
interface DFWMultiDayRef {
  day: DFWMultiDay;
  year: number;
  /** The month page it came from (the events' sourceUrl). */
  url: string;
}

/**
 * One scrape's walk over the site: every request goes out one at a time on
 * the scrape's connection, and the walk keeps what it read and how it went.
 */
class DFWWalk {
  readonly events: DFWEventWithDetail[] = [];
  readonly errors: string[] = [];
  readonly errorDetails: ErrorDetails = {};
  structureHash?: string;
  readonly multiDays: DFWMultiDayRef[] = [];
  multiDayPagesFailed = 0;
  detailPagesFetched = 0;
  detailPagesFailed = 0;
  /** Event pages the budget didn't reach. */
  detailPagesSkipped = 0;
  /** Events whose page wasn't read, failed or not reached: left out of the scrape. */
  readonly leftOut = new Set<DFWEventWithDetail>();
  /** Tries after a failure, across the scrape. */
  retries = 0;

  constructor(
    private readonly dispatcher: Dispatcher,
    /** Date.now() past which no request starts. */
    private readonly deadline: number,
    private readonly retryDelayMs: number,
  ) {}

  /**
   * Read one page, trying again after a network failure while the budget
   * lasts. Throws DFWHttpError (not retried) on an HTTP error status and
   * DFWBudgetError once the budget is spent.
   */
  async fetchPage(url: string): Promise<string> {
    for (let attempt = 1; ; attempt++) {
      const remaining = this.deadline - Date.now();
      if (remaining <= 0) throw new DFWBudgetError();
      const endsAtDeadline = remaining <= REQUEST_TIMEOUT_MS;
      try {
        const response = await safeFetch(url, {
          headers: { "User-Agent": USER_AGENT },
          dispatcher: this.dispatcher,
          // This loop retries; safeFetch's own retry would double the waits.
          retryTransient: false,
          signal: AbortSignal.timeout(Math.min(REQUEST_TIMEOUT_MS, remaining)),
        });
        // Read every body, error pages too: an unread body holds the connection.
        // The timeout covers the read (#3441). An error page that stalls is
        // still an HTTP error, so it isn't retried as a timeout.
        if (!response.ok) {
          await response.text().catch(() => undefined);
          throw new DFWHttpError(response.status);
        }
        return await response.text();
      } catch (err) {
        // The deadline cut this try short, so the page went unread for lack of
        // time, even on the last try.
        if (endsAtDeadline && isTimeoutError(err)) throw new DFWBudgetError();
        if (attempt >= MAX_ATTEMPTS || !isRetryableFetchError(err)) throw err;
        this.retries++;
        await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs));
      }
    }
  }

  recordFetchError(url: string, message: string, status?: number): void {
    this.errors.push(message);
    this.errorDetails.fetch = [
      ...(this.errorDetails.fetch ?? []),
      { url, message, ...(status !== undefined && { status }) },
    ];
  }

  private leaveOut(items: DFWEventWithDetail[]): void {
    for (const item of items) this.leftOut.add(item);
  }

  /** The month grids (#3441: all 13 at once timed out). */
  async readMonths(months: { year: number; month: number }[]): Promise<void> {
    for (const { year, month } of months) {
      const url = buildDFWMonthUrl(year, month);
      let html: string;
      try {
        html = await this.fetchPage(url);
      } catch (err) {
        if (err instanceof DFWHttpError) this.recordFetchError(url, `HTTP ${err.status} for ${url}`, err.status);
        else this.recordFetchError(url, `Fetch failed: ${url}: ${describeFetchError(err)}`);
        continue;
      }
      this.structureHash ??= generateStructureHash(html);
      const { events, multiDays, errors, errorDetails } = extractDFWEvents(cheerio.load(html), year, month, url);
      this.events.push(...events);
      for (const day of multiDays) this.multiDays.push({ day, year, url });
      this.errors.push(...errors);
      if (errorDetails.parse?.length) {
        this.errorDetails.parse = [...(this.errorDetails.parse ?? []), ...errorDetails.parse];
      }
    }
  }

  /** Multi-event days: the grid cell carries only a "2 Events Today" link (#3440). */
  async readMultiDays(): Promise<void> {
    const known = new Set(this.events.map((e) => e.detailUrl));
    for (const { day, year, url } of this.multiDays) {
      try {
        const html = await this.fetchPage(day.url);
        // Filter the day as a batch, then record it: events within one day
        // page are all kept, as before.
        const fresh = extractDFWMultiEvents(cheerio.load(html), day, year, url)
          .filter((e) => !known.has(e.detailUrl));
        for (const e of fresh) known.add(e.detailUrl);
        this.events.push(...fresh);
      } catch (err) {
        // A Dallas run missing from one scrape would be cancelled by reconcile,
        // so a failed day page fails the scrape (errors[] skips reconcile).
        this.multiDayPagesFailed++;
        this.recordFetchError(day.url, `Multi-event page failed: ${day.url}: ${describePageError(err)}`);
      }
    }
  }

  /**
   * The event pages, soonest run first, each read once (a grid cell's kennel
   * icons share its page). Events whose page wasn't read, because it failed or
   * the budget ran out first, are left out of the scrape: sent with grid
   * fields only, a drifted grid date (#1155) would land as a new run. Merge
   * runs on a failed scrape too, so an error alone wouldn't stop that. The
   * other events still go out.
   */
  async readDetailPages(): Promise<void> {
    const byUrl = new Map<string, DFWEventWithDetail[]>();
    const withUrls = this.events
      .filter((e) => e.detailUrl)
      .sort((a, b) => a.event.date.localeCompare(b.event.date));
    for (const item of withUrls) {
      const url = item.detailUrl!;
      byUrl.set(url, [...(byUrl.get(url) ?? []), item]);
    }
    const pages = [...byUrl];
    for (const [i, [url, items]] of pages.entries()) {
      let html: string;
      try {
        html = await this.fetchPage(url);
      } catch (err) {
        if (err instanceof DFWBudgetError) {
          const unread = pages.slice(i);
          const unreadItems = unread.flatMap(([, rest]) => rest);
          this.detailPagesSkipped = unread.length;
          this.leaveOut(unreadItems);
          this.errors.push(`Time budget reached: ${unread.length} event pages not read; their ${unreadItems.length} runs were left out`);
          return;
        }
        this.detailPagesFailed++;
        this.leaveOut(items);
        this.recordFetchError(
          url,
          `Event page failed: ${url}: ${describePageError(err)}; runs left out: ${items.length}`,
          err instanceof DFWHttpError ? err.status : undefined,
        );
        continue;
      }
      const detail = parseDFWDetailPage(cheerio.load(html));
      for (const item of items) applyDetail(item.event, detail);
      this.detailPagesFetched++;
    }
  }
}

/** Test seam: the pause between tries. */
export interface DFWHashAdapterTuning {
  retryDelayMs?: number;
}

/**
 * DFW Hash House Harriers Calendar Adapter
 *
 * Scrapes a forward window of monthly PHP calendar pages at dfwhhh.org (sized
 * from `options.days`), then enriches events with time/location from individual
 * detail pages, every request on one keep-alive connection (`createDFWAgent`).
 * The window only ever runs forward from the current month; past months are
 * not refetched and the source's `upcomingOnly` config keeps the reconciler
 * from cancelling historical events (#1263).
 */
export class DFWHashAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;
  readonly #retryDelayMs: number;

  constructor(tuning: DFWHashAdapterTuning = {}) {
    this.#retryDelayMs = tuning.retryDelayMs ?? RETRY_DELAY_MS;
  }

  async fetch(
    _source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    // Honor options.days (#1767): the DFW source publishes biweekly runs months
    // ahead (16 NODUH runs out to December), so a current+next-month window
    // dropped everything past ~6 weeks. Past months are never refetched.
    const months = computeForwardMonths(
      new Date(),
      options?.days ?? DEFAULT_FORWARD_DAYS,
    );

    const fetchStart = Date.now();
    const agent = createDFWAgent();
    const walk = new DFWWalk(agent, fetchStart + FETCH_BUDGET_MS, this.#retryDelayMs);
    try {
      await walk.readMonths(months);
      await walk.readMultiDays();
      await walk.readDetailPages();
    } finally {
      await agent.destroy();
    }

    // A cell that calls its run off says so where the name goes ("CANCELLED"),
    // and the event page never replaces that text.
    const allEvents = walk.events.filter((e) => !walk.leftOut.has(e)).map((e) => flagCalledOff(e.event));
    const stopReason = walk.detailPagesSkipped > 0
      ? `time budget reached: ${walk.detailPagesSkipped} event pages not read`
      : null;
    // Runs missing from this scrape, for a failed page of any kind or the
    // budget, would look removed, so reconcile must stay off (errors[] already
    // does the same).
    const pagination: PaginationOutcome = {
      kennelPageFetchErrors: walk.errorDetails.fetch?.length ?? 0,
      kennelPagesStopReason: stopReason,
    };

    return {
      events: allEvents,
      errors: walk.errors,
      structureHash: walk.structureHash,
      errorDetails: hasAnyErrors(walk.errorDetails) ? walk.errorDetails : undefined,
      pagination,
      diagnosticContext: {
        ...pagination,
        monthsFetched: months.length,
        multiDayPages: walk.multiDays.length,
        multiDayPagesFailed: walk.multiDayPagesFailed,
        eventsParsed: allEvents.length,
        detailPagesFetched: walk.detailPagesFetched,
        detailPagesFailed: walk.detailPagesFailed,
        detailPagesSkipped: walk.detailPagesSkipped,
        runsLeftOut: walk.leftOut.size,
        fetchRetries: walk.retries,
        fetchDurationMs: Date.now() - fetchStart,
      },
    };
  }
}
