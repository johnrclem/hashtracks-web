import * as cheerio from "cheerio";
import type { CheerioAPI } from "cheerio";
import * as chrono from "chrono-node";
import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, ErrorDetails, ParseError } from "../types";
import { safeFetch } from "../safe-fetch";
import { namedOnAfterVenue } from "../on-after-text";
import { inferYearClosestToPublish } from "../year-inference";
import { decodeEntities, stripHtmlTags, stripPlaceholder, isPlaceholder, parse12HourTime, buildDateWindow } from "../utils";

/**
 * Page→kennel mapping for EH3 WordPress site.
 * Each page hosts the hareline for one Edmonton-area kennel.
 */
const PAGE_KENNEL_MAP: Record<number, { kennelTag: string; defaultStartTime: string }> = {
  423: { kennelTag: "eh3-ab", defaultStartTime: "18:30" },
  425: { kennelTag: "osh3-ab", defaultStartTime: "14:00" },
  429: { kennelTag: "efmh3", defaultStartTime: "19:00" },
  431: { kennelTag: "bash-eh3", defaultStartTime: "18:30" },
  433: { kennelTag: "snash-eh3", defaultStartTime: "18:30" },
  437: { kennelTag: "divah3-eh3", defaultStartTime: "19:00" },
  439: { kennelTag: "rash-eh3", defaultStartTime: "13:00" },
};

/** Header patterns for each kennel — each page formats headers differently. */
const HEADER_PATTERNS: Record<string, RegExp[]> = {
  // EH3: "EH3 Run # 1845 – Monday April 6 – Title" or "EH3 Run #1854 – Monday June 8 – D-Day Run"
  // Also: "EH Run #1882 Saturday Dec 19 – Christmas Hash"
  // Also without separator: "EH3 Run # 1847 Monday April 20"
  "eh3-ab": [
    /^EH3?\s+Run\s*#\s*(\d+)\s*[–—-]?\s*(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+(.+?)(?:\s*[–—-]\s*(.+))?$/i,
  ],
  // OSH3: "OSH3 #1061 – Title" (date on next line)
  "osh3-ab": [
    /^OSH3\s*#\s*(\d+)\s*[–—-]\s*(.+)$/i,
  ],
  // EFMH3: "Friday Nov 27, 2026, 7:00pm: Full Moon Run 353" (date-first). The
  // separator is the colon with no digit after it, not the one in "7:00pm".
  "efmh3": [
    /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+(.+?):(?!\d)\s*(.+)$/i,
  ],
  // BASH: "Bash#857 – Title" (date on next line)
  "bash-eh3": [
    /^Bash\s*#\s*(\d+)\s*[–—-]\s*(.+)$/i,
  ],
  // SNASH: "SNASH #285 – Title" (date on next line)
  "snash-eh3": [
    /^SNASH\s*#\s*(\d+)\s*[–—-]\s*(.+)$/i,
  ],
  // DivaH3: "Friday, March 13, 2026 – Title" (date-first, no run number)
  "divah3-eh3": [
    /^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+(.+?)\s*[–—-]\s*(.+)$/i,
  ],
  // RASH: "RASH #89 – Title" (date on next line)
  "rash-eh3": [
    /^RASH\s*#\s*(\d+)\s*[–—-]\s*(.+)$/i,
  ],
};

/** Lines below a header searched for the run's date when the header has none. */
const DATE_SEARCH_LINES = 3;

/**
 * Parse EH3 seasonal start time: Monday → 18:30 (summer), Saturday → 14:00 (winter).
 */
function eh3StartTimeFromDay(dayOfWeek: string): string {
  return /saturday/i.test(dayOfWeek) ? "14:00" : "18:30";
}

/**
 * EH3-specific special-event header detector — a guard for the chrono-based
 * fallback in `parseEh3EventBlock`. The page marks special events with either
 * a "Special Event:" prefix or an ALL-CAPS day-of-week (regular numbered runs
 * use mixed-case "Monday"/"Saturday"). Without this guard, incidental dated
 * prose like "Updated April 2, 2026" would be ingested as a phantom event.
 */
function isSpecialEventHeader(headerLine: string): boolean {
  if (/^special event\b/i.test(headerLine)) return true;
  // All-caps day-of-week (no /i flag) — distinguishes "SATURDAY" from "Saturday".
  return /\b(?:MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY)\b/.test(headerLine);
}

/** "Hares: whover steps up" (sic): EFMH3's way of asking for a hare. */
const HARE_WANTED_RE = /^who\w* steps? up\b/i;

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/** A date this far back on an upcoming-runs page is a typo, not last week's run. */
const STALE_DATE_DAYS = 30;

/**
 * Fix last year's number typed on a run after New Year: "Friday Jan 22, 2026" was
 * posted in autumn 2026, and 22 January is a Friday in 2027. Moves the date one
 * year on only when the stated weekday is wrong for the written year, right for
 * the next, and the written date is long past. The last test matters: an ordinary
 * weekday slip can fit next year too.
 */
export function fixStaleYear(isoDate: string, weekday: string, now = new Date()): string {
  const date = new Date(`${isoDate}T12:00:00Z`);
  const stated = WEEKDAYS.indexOf(weekday.toLowerCase());
  const ageDays = (now.getTime() - date.getTime()) / 86_400_000;
  if (stated === -1 || date.getUTCDay() === stated || ageDays <= STALE_DATE_DAYS) return isoDate;
  date.setUTCFullYear(date.getUTCFullYear() + 1);
  return date.getUTCDay() === stated ? date.toISOString().slice(0, 10) : isoDate;
}

/**
 * The EH3 page writes no year ("Saturday December 5"), and chrono's forward-date
 * rule turns a run that has just passed into next year's. The written weekday fits
 * only one of last, this and next year: use the one nearest today. Leaves a date
 * with a written year, or a weekday no nearby year fits, to the caller (null).
 */
export function yearFromWeekday(isoDate: string, datePart: string, weekday: string, now = new Date()): string | null {
  if (/\b\d{4}\b/.test(datePart)) return null;
  const stated = WEEKDAYS.indexOf(weekday.toLowerCase());
  if (stated === -1) return null;
  const [, month, day] = isoDate.split("-").map(Number);
  const picked = inferYearClosestToPublish(day, month, now.toISOString(), stated);
  return picked && new Date(`${picked}T12:00:00Z`).getUTCDay() === stated ? picked : null;
}

/** Extract labeled field value from a line, e.g., "Hares: Foo and Bar" → "Foo and Bar" */
function extractField(line: string, ...labels: string[]): string | undefined {
  for (const label of labels) {
    const re = new RegExp(`^${label}\\s*:\\s*(.+)`, "i");
    const m = re.exec(line);
    if (m) return stripPlaceholder(m[1].trim());
  }
  return undefined;
}

/** Extract a Google Maps link from a line of text */
function extractMapUrl(text: string): string | undefined {
  const m = /https?:\/\/(?:maps\.app\.goo\.gl|www\.google\.com\/maps|goo\.gl\/maps)[^\s)"]*/i.exec(text);
  return m ? m[0] : undefined;
}

/** A link, with or without brackets around it. */
const MAP_LINK_RE = /\(? ?https?:\/\/[^\s)]+\)?/i;

/** Split "Hilltop Pub, 8220 – 106 Ave NW, https://maps…" into the place, the link and what follows it. */
function splitMapLink(text: string): { place: string; rest: string } {
  const m = MAP_LINK_RE.exec(text);
  if (!m) return { place: text.trim(), rest: "" };
  // The dash or comma that led to the link goes with it.
  let end = m.index;
  while (end > 0 && " ,–—-".includes(text[end - 1])) end--;
  return {
    place: text.slice(0, end).trim(),
    rest: text.slice(m.index + m[0].length).trim(),
  };
}

/** One side of "36 Ave & 38 St", "35Ave & 36 St" or "105 Ave NW & 70 St NW". */
const NUMBERED_STREET_RE = /^\d{1,3}[A-Z]? ?(?:Ave|St)\w*\.?(?: [NS][EW])?$/i;

/**
 * Address line for a crossing of two numbered streets. Every town around Edmonton has a
 * "36 Ave & 38 St", so without the city the pin landed in Leduc (#4239). A venue that says
 * more than the crossing is left alone: it may name its own town.
 */
export function crossingStreet(location: string | undefined): string | undefined {
  const streets = location?.split(/ (?:&|and) /i) ?? [];
  const isCrossing = streets.length === 2 && streets.every((street) => NUMBERED_STREET_RE.test(street));
  return isCrossing ? `${location}, Edmonton, AB` : undefined;
}

/** "On On:", "ONON:" (BASH/SNASH), "On-On:" (RASH), "ON IN:". */
const ON_ON_RE = /^(?:On[ -]?On|On In) ?:(.*)$/i;

/**
 * The venue goes to `onAfter`. `notes` keeps for the description what the venue leaves out: its
 * map link, text after the link, or the whole line when it is more than a venue (#1882 opens with
 * "Ritchie Hall." and goes on about the party).
 */
function parseOnOn(text: string): { onAfter: string | null; notes: string[] } {
  const { place, rest } = splitMapLink(text);
  const venue = namedOnAfterVenue(place);
  if (venue) {
    const mapUrl = extractMapUrl(text);
    return {
      onAfter: venue,
      notes: [...(mapUrl ? [`On On map: ${mapUrl}`] : []), ...(rest ? [`On On: ${rest}`] : [])],
    };
  }
  const whole = stripPlaceholder(text);
  const firstSentence = place.slice(0, Math.max(0, place.search(/[.!] /)));
  // One word is an abbreviation ("St. Albert …"), not a sentence.
  const opening = firstSentence.includes(" ") ? firstSentence : undefined;
  return { onAfter: namedOnAfterVenue(opening), notes: whole ? [`On On: ${whole}`] : [] };
}

/** A labelled field line: "Hares: …", "On On: …", "Note from the hares: …". */
const FIELD_LABEL_RE = /^[A-Za-z][A-Za-z -]{0,24}:/;
const HARES_LABEL_RE = /^Hares?\s*:/i;
/** A theme is a few words; a longer line is a note. */
const THEME_LINE_MAX_LENGTH = 80;
const HARE_CALL_RE = /\bhares?(?:\(s\))? (?:needed|wanted|required)\b/i;
const CANCELLATION_WORDS = new Set(["cancelled", "canceled", "runcancelled", "runcanceled"]);

/**
 * The run's theme when EH3 types it on its own line between the header and the
 * "Hares:" line ("THE ROBBIE BURNS RUN!", #3878), not after a dash in the header.
 */
function themeLineBelowHeader(lines: string[]): string | undefined {
  const line = lines[1]?.trim();
  if (!line || !HARES_LABEL_RE.test(lines[2]?.trim() ?? "")) return undefined;
  if (FIELD_LABEL_RE.test(line) || line.length > THEME_LINE_MAX_LENGTH || line.includes("://")) return undefined;
  // "TBD", "HARES NEEDED!" and a bare "CANCELLED" say something about the run; they don't name it.
  const letters = line.replaceAll(/[^A-Za-z]/g, "").toLowerCase();
  if (isPlaceholder(line) || HARE_CALL_RE.test(line) || CANCELLATION_WORDS.has(letters)) return undefined;
  return line;
}

interface ParsedEh3Event {
  runNumber?: number;
  title?: string;
  date?: string;
  hares?: string | null;
  location?: string;
  locationUrl?: string;
  startTime?: string;
  /** `null`, not undefined: a run stored with "On On: …" here must lose that text. */
  description: string | null;
  /** `null` when the "On On" label is there but names no venue yet. */
  onAfter?: string | null;
}

/**
 * Parse one event: a header line plus the lines grouped after it
 * (see `groupEventBlocks`).
 */
export function parseEh3EventBlock(
  lines: string[],
  kennelTag: string,
  defaultStartTime: string,
  now = new Date(),
): ParsedEh3Event | null {
  if (lines.length === 0) return null;

  const headerLine = lines[0];
  const patterns = HEADER_PATTERNS[kennelTag];
  if (!patterns) return null;

  let runNumber: number | undefined;
  let title: string | undefined;
  let headerDate: string | undefined;
  let headerTime: string | undefined;
  let matched = false;

  // Try kennel-specific header patterns
  if (kennelTag === "eh3-ab") {
    for (const pat of patterns) {
      const m = pat.exec(headerLine);
      if (m) {
        runNumber = Number.parseInt(m[1], 10);
        // Weekday in group 2, the date part in group 3, title (if present) in group 4
        const datePart = m[3].trim();
        title = m[4]?.trim() || themeLineBelowHeader(lines);
        const written = parseDate(datePart);
        headerDate = (written && yearFromWeekday(written, datePart, m[2], now)) ?? written ?? undefined;
        matched = true;
        break;
      }
    }

    // Fallback for special events without an "EH3 Run #" prefix (e.g.
    // "Special Event: Hash in Grande Cache – May 22-24", "AGPU SATURDAY
    // AUGUST 29"). Constrained by `isSpecialEventHeader` and a chrono
    // isCertain check so incidental dated prose ("Updated April 2, 2026",
    // "April through September") isn't ingested as a phantom event.
    if (!matched && isSpecialEventHeader(headerLine)) {
      const results = chrono.en.parse(headerLine, { instant: new Date() }, { forwardDate: true });
      if (results.length > 0) {
        const r = results[0];
        const parsed = r.start;
        if (parsed.isCertain("day") && parsed.isCertain("month")) {
          const year = parsed.get("year");
          const month = parsed.get("month");
          const day = parsed.get("day");
          if (year != null && month != null && day != null) {
            headerDate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
            const before = headerLine.substring(0, r.index).trim().replace(/[\s–—\-:]+$/, "").trim();
            // If the date sits at the very start of the line, there's no
            // prefix to use as a title — leave undefined so we don't end up
            // with "SATURDAY AUGUST 29" or similar.
            title = before || undefined;
            matched = true;
          }
        }
      }
    }
  } else if (kennelTag === "efmh3") {
    for (const pat of patterns) {
      const m = pat.exec(headerLine);
      if (m) {
        const written = parseDate(m[2]);
        headerDate = written ? fixStaleYear(written, m[1]) : undefined;
        headerTime = parseLineTime(m[2]);
        title = m[3].trim();
        const num = /(\d+)$/.exec(title);
        if (num) runNumber = Number.parseInt(num[1], 10);
        matched = true;
        break;
      }
    }
  } else if (kennelTag === "divah3-eh3") {
    // Date-first: "Friday, March 13, 2026 – Title"
    for (const pat of patterns) {
      const m = pat.exec(headerLine);
      if (m) {
        headerDate = parseDate(m[1].trim()) ?? undefined;
        title = m[2]?.trim() || undefined;
        matched = true;
        break;
      }
    }
  } else {
    // Standard: "PREFIX #NNN – Title" (date on next line)
    for (const pat of patterns) {
      const m = pat.exec(headerLine);
      if (m) {
        runNumber = Number.parseInt(m[1], 10);
        title = m[2]?.trim() || undefined;
        matched = true;
        break;
      }
    }
  }

  if (!matched) return null;

  // Parse remaining lines for fields
  let hares: string | null | undefined;
  let haresFromLabel = false;
  let location: string | undefined;
  let locationUrl: string | undefined;
  let startTime = headerTime;
  let onOn: ReturnType<typeof parseOnOn> | undefined;
  const descParts: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    // Try to parse date from body lines (for kennels with date on next line).
    // Only just below the header: later lines may be prose absorbed from the
    // paragraphs that follow, and a date there is not this run's.
    if (!headerDate && i <= DATE_SEARCH_LINES) {
      const d = parseDate(line);
      if (d) {
        headerDate = d;
        // Also try to extract time from the same line
        const t = parseLineTime(line);
        if (t) startTime = t;
        continue;
      }
    }

    // Field extraction. The first "Hare(s):" line wins, so a later one absorbed
    // from the text after the run can't replace it. DivaH3 (#1178) labels the
    // hare row "Hostess and hare:", so the hostess/host forms fill in only while
    // no "Hare(s):" line has been seen: OSH3 lists "Hostess:" before "Hares:".
    const hareLine = extractField(line, "Hares?");
    if (hareLine) {
      // `null` clears a placeholder stored as a hare name.
      if (!haresFromLabel) hares = HARE_WANTED_RE.test(hareLine) ? null : hareLine;
      haresFromLabel = true;
      continue;
    }
    const hostLine = extractField(line, "Hostess(?: and hare)?", "Host");
    if (hostLine) {
      hares ??= hostLine; // a Hare(s) line, once seen, has already set hares
      continue;
    }

    // Scribe credit (#1046) — no typed column, so fold into the description.
    const scribe = extractField(line, "Scribe");
    if (scribe) { descParts.push(`Scribe: ${scribe}`); continue; }

    // OSH3 (page 425) labels the meeting point "Address: …" rather than
    // "Location:"/"Start:" (#1899). Only the OSH3 page uses "Address:" — the
    // other six EH3 pages use "Location"/"Start", so this is purely additive.
    const loc = extractField(line, "Location", "Start", "Address");
    if (loc) {
      // First value wins: a later line may come from a following paragraph.
      if (location === undefined) {
        locationUrl = extractMapUrl(line);
        const { place, rest } = splitMapLink(loc);
        location = [place, rest].filter(Boolean).join(" ") || undefined;
      }
      continue;
    }

    const onOnText = ON_ON_RE.exec(line)?.[1];
    if (onOnText !== undefined) { onOn ??= parseOnOn(onOnText); continue; }

    const hc = extractField(line, "Hash Cash");
    if (hc) { continue; } // noted but not stored in RawEventData

    const mapField = extractField(line, "Map");
    if (mapField) {
      locationUrl = locationUrl || extractMapUrl(line) || mapField;
      continue;
    }

    const note = extractField(line, "Notes?", "Note");
    if (note) { descParts.push(note); continue; }

    const hashHold = extractField(line, "Hash Hold");
    if (hashHold) { descParts.push(`Hash Hold: ${hashHold}`); continue; }

    // Check for "Note from hares:" or "Note from the hares:" pattern
    const noteFromHares = /^Note from (?:the )?hares?\s*:\s*(.+)/i.exec(line);
    if (noteFromHares) { descParts.push(noteFromHares[1].trim()); continue; }
  }

  // Build description
  if (onOn) descParts.unshift(...onOn.notes);
  // SNASH #294 types its field lines twice; say each thing once.
  const description = descParts.length > 0 ? [...new Set(descParts)].join(" | ") : null;

  // EH3-specific: derive start time from day of week if Monday/Saturday in header
  if (kennelTag === "eh3-ab" && !startTime) {
    const dayMatch = /(?:Monday|Saturday)/i.exec(headerLine);
    if (dayMatch) {
      startTime = eh3StartTimeFromDay(dayMatch[0]);
    }
  }

  // Emit an explicit title for untitled numbered runs to suppress the
  // downstream merge fallback ("{friendlyKennelName} Trail #N"), which for
  // EH3 expands to the unwanted "Edmonton H3 Trail #N". The source page
  // itself labels these runs "EH3 Run #N".
  if (kennelTag === "eh3-ab" && runNumber !== undefined && !title) {
    title = `EH3 Run #${runNumber}`;
  }

  return {
    runNumber,
    title,
    date: headerDate,
    hares,
    location,
    locationUrl,
    startTime: startTime || defaultStartTime,
    description,
    onAfter: onOn?.onAfter,
  };
}

/** Block elements whose text is read as one block of lines (BASH/SNASH use <p>, RASH <div>). */
const BLOCK_SELECTOR = "p, div";

/** A header plus its field lines; caps how much trailing page text one event can absorb. */
const MAX_EVENT_LINES = 12;

/**
 * Text lines of each leaf block (a `<p>` or `<div>` with no `<p>`/`<div>`
 * inside it), in page order. `<br>` becomes a line break. RASH's page is
 * built from `<div>`s, the others from `<p>`s.
 */
export function pageBlocks($: CheerioAPI): string[][] {
  const blocks: string[][] = [];
  $(BLOCK_SELECTOR).each((_, el) => {
    const $el = $(el);
    if ($el.find(BLOCK_SELECTOR).length > 0) return;
    const lines = decodeEntities(stripHtmlTags($el.html() || "", "\n"))
      .split("\n")
      .map((l) => l.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    if (lines.length > 0) blocks.push(lines);
  });
  return blocks;
}

/**
 * Group page blocks into one line list per event. A block that starts with a
 * run header opens an event; blocks after it (until the next header) are added
 * to it, because BASH and SNASH put the date and each field in its own `<p>`
 * and RASH in its own `<div>`. Blocks before the first header are intro text.
 */
export function groupEventBlocks(blocks: string[][], kennelTag: string): string[][] {
  const groups: string[][] = [];
  let current: string[] | undefined;
  for (const lines of blocks) {
    if (parseEh3EventBlock([lines[0]], kennelTag, "") !== null) {
      current = [...lines];
      groups.push(current);
    } else if (current && current.length < MAX_EVENT_LINES) {
      current.push(...lines.slice(0, MAX_EVENT_LINES - current.length));
    }
  }
  return groups;
}

/**
 * Start time on a date line: "6:30pm" via parse12HourTime, or a bare hour
 * ("Sunday, May 4, 2025, 11 am") that chrono reads with a certain hour.
 */
export function parseLineTime(line: string): string | undefined {
  const t = parse12HourTime(line);
  if (t) return t;
  const start = chrono.en.parse(line, { instant: new Date() })[0]?.start;
  if (!start?.isCertain("hour")) return undefined;
  const hour = start.get("hour") ?? 0;
  const minute = start.get("minute") ?? 0;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * Parse a date string using chrono-node with forward-date preference.
 * Handles various formats across EH3 kennels.
 */
export function parseDate(text: string): string | null {
  // Clean up whitespace
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;

  const ref = new Date();
  const results = chrono.en.parse(cleaned, { instant: ref }, { forwardDate: true });
  if (results.length === 0) return null;

  const parsed = results[0].start;
  const year = parsed.get("year");
  const month = parsed.get("month");
  const day = parsed.get("day");
  if (year == null || month == null || day == null) return null;

  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Edmonton Multi-Kennel Adapter
 *
 * Fetches harelines for 7 Edmonton-area kennels from the EH3.org WordPress
 * site via the REST API. Each kennel has its own page with distinct header
 * formatting patterns.
 *
 * Pages: 423 (EH3), 425 (OSH3), 429 (EFMH3), 431 (BASH), 433 (SNASH),
 *        437 (DivaH3), 439 (RASH)
 */
export class Eh3EdmontonAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const days = options?.days ?? source.scrapeDays ?? 365;
    const { minDate, maxDate } = buildDateWindow(days);
    const events: RawEventData[] = [];
    const errors: string[] = [];
    const parseErrors: ParseError[] = [];
    const fetchErrors: ErrorDetails["fetch"] = [];
    const diagnosticContext: Record<string, unknown> = {};

    // Determine which pages to fetch
    const pageIds = Object.keys(PAGE_KENNEL_MAP).map(Number);

    for (const pageId of pageIds) {
      const { kennelTag, defaultStartTime } = PAGE_KENNEL_MAP[pageId];
      const url = `https://www.eh3.org/wp-json/wp/v2/pages/${pageId}?_fields=content,modified`;

      try {
        const response = await safeFetch(url, {
          headers: { "User-Agent": "Mozilla/5.0 (compatible; HashTracks-Scraper)" },
        });

        if (!response.ok) {
          const msg = `HTTP ${response.status} for page ${pageId} (${kennelTag})`;
          errors.push(msg);
          fetchErrors.push({ url, status: response.status, message: msg });
          continue;
        }

        const json = await response.json() as {
          content: { rendered: string };
          modified: string;
        };

        const html = json.content.rendered;
        const $ = cheerio.load(html);

        const groups = groupEventBlocks(pageBlocks($), kennelTag);
        let pageEventCount = 0;

        for (const [groupIdx, lines] of groups.entries()) {
          try {
            const parsed = parseEh3EventBlock(lines, kennelTag, defaultStartTime);
            if (!parsed?.date) continue;

            // Date window filter
            const eventDate = new Date(parsed.date + "T12:00:00Z");
            if (eventDate < minDate || eventDate > maxDate) continue;

            const event: RawEventData = {
              date: parsed.date,
              kennelTags: [kennelTag],
              runNumber: parsed.runNumber,
              title: parsed.title,
              hares: parsed.hares,
              location: parsed.location,
              locationStreet: crossingStreet(parsed.location),
              locationUrl: parsed.locationUrl,
              startTime: parsed.startTime,
              description: parsed.description,
              onAfter: parsed.onAfter,
              sourceUrl: `https://www.eh3.org/?page_id=${pageId}`,
            };

            events.push(event);
            pageEventCount++;
          } catch (pErr) {
            parseErrors.push({
              row: groupIdx,
              field: "block",
              error: `Parse error in event block ${groupIdx} (${kennelTag}): ${pErr}`,
            });
          }
        }

        diagnosticContext[`page_${pageId}_${kennelTag}`] = pageEventCount;
      } catch (err) {
        const msg = `Fetch failed for page ${pageId} (${kennelTag}): ${err}`;
        errors.push(msg);
        fetchErrors.push({ url, message: msg });
      }
    }

    const errorDetails: ErrorDetails = {};
    if (fetchErrors.length > 0) errorDetails.fetch = fetchErrors;
    if (parseErrors.length > 0) errorDetails.parse = parseErrors;

    return {
      events,
      errors,
      errorDetails: (fetchErrors.length > 0 || parseErrors.length > 0) ? errorDetails : undefined,
      diagnosticContext: {
        ...diagnosticContext,
        pagesAttempted: pageIds.length,
        totalEvents: events.length,
      },
    };
  }
}
