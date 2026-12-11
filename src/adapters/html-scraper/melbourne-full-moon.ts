import type { Source } from "@/generated/prisma/client";
import type { ErrorDetails, PaginationOutcome, RawEventData, ScrapeResult, SourceAdapter } from "../types";
import { hasAnyErrors } from "../types";
import { containsHarePii } from "../hare-pii";
import { cleanOnAfterText } from "../on-after-text";
import {
  applyDateWindow,
  fetchHTMLPage,
  formatAmPmTime,
  isoDate,
  MONTHS,
  normalizeHaresField,
  stripHtmlTags,
  stripPlaceholder,
  trimEdgeChars,
} from "../utils";

/**
 * Melbourne Full Moon H3 (melbourne-full-moon), a Google Site that the server
 * renders, so a plain fetch reads it (#3247).
 *
 * - **Home page**: the next run, under "Next Run/Walk #315", with labelled
 *   "Date :", "Time :", "Hare :", "Venue:" and "On-After:" lines, then notes
 *   for the run up to "About Us".
 * - **"Write Up of Recent Runs" page** (`/last-run`): one write-up per past run,
 *   newest first, back to 2021. Each opens with "Run # 314" / "Run No. 311"
 *   (sometimes with the date and fields on the same line), then the date and
 *   "Location:" / "Hares:" lines. Later "Hare:" lines in a write-up are circle
 *   charges, so fields are read only just below the header. Older write-ups
 *   head with a bare number ("Run 293", "RUN 283 – 26th May, 2024"), give the
 *   venue on an unlabelled line after the date and the hares as a sentence
 *   ("Hares are John (Kokup) & Judy (Punch) Leckie.") (#3446, #3448).
 * - **Home page "FUTURE FULL MOON RUNS" table**: one row per planned run, cells
 *   separated by tabs: "17 Jan 2027", venue ("TBA"), hares (#3447).
 */

const KENNEL_TAG = "melbourne-full-moon";
const DEFAULT_BASE_URL = "https://sites.google.com/view/melbournefullmoonhash";
const WRITE_UP_PATH = "/last-run";
/** Lines below a write-up header that hold its date and fields. */
const RUN_FIELD_LINES = 4;
/** Lines below a write-up header that may hold its date. */
const RUN_DATE_LINES = 2;
/** The most lines a next-run block can have, should the "About Us" heading change. */
const NEXT_RUN_MAX_LINES = 25;

const NEXT_RUN_RE = /^Next\s+Run\b[^#\d]*#?\s*(\d{1,4})?/i;
/** "Run # 314", "Run No. 311", "Full Moon Hash Run no 240". */
// Lines reach these patterns with whitespace collapsed to single spaces, so an
// optional word takes one \s, not \s+: no quantifier nests inside another.
const MARKED_HEADER_RE = /^(?:Full Moon Hash\s)?Run\s*(?:No\.?|#)\s*(\d{2,4})\b(.*)$/i;
/** "Run 293", "RUN 283 – 26th May", "Run 290 Report – 15 Dec 2024" (#3446). */
const BARE_HEADER_RE = /^Run\s+(\d{2,4})\b(.*)$/i;
/**
 * What may follow a bare run number: nothing, a dash, "Report" or a full date
 * ("Run 277 8 October, 2023"). Prose ("Run 10 km of hills") isn't a header.
 */
const BARE_TAIL_RE = /^(?:$|\s*[–—-]|\s+Report\b)/i;
const END_OF_RUN_RE = /^About Us$/i;
/** "20 December 2026", "27th September 2026", "16 th February 2025", "5 October, 2025". */
const DATE_RE = /\b(\d{1,2})\s?(?:st|nd|rd|th)?\s+([A-Za-z]{3,9}),?\s+(20\d\d)\b/;
/** Two older write-up forms: "July 21 2024" (#285) and "3-Sep-23" (#276). */
const MONTH_FIRST_DATE_RE = /\b([A-Za-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d\d)\b/;
const DASHED_DATE_RE = /\b(\d{1,2})-([A-Za-z]{3})-(\d\d)\b/;
/** A day and month without a year: "Sunday 7 May at 3.00 pm". Read only on a line naming a weekday. */
const DAY_MONTH_RE = /\b(\d{1,2})\s?(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\b/;
const WEEKDAY_RE = /\b(?:Sun|Mon|Tues?|Wed|Thu|Thur|Thurs|Fri|Sat)(?:day|nesday|rsday|urday)?\b/i;
/** First clock time with am/pm: "4.00 pm", "3:00pm", "4pm". "3:45 for a 4.00 pm start" gives the start. */
const CLOCK_RE = /\b(\d{1,2})[:.]?(\d\d)?\s*([ap])\.?\s?m\b/i;
/** "3.45pm for a 4pm start": the time after "for (a)" is the start. */
const START_AFTER_RE = /\bfor\s+(?:a\s)?(\d.*)$/i;
const FIELD_LABEL_RE = /\b(Date|Time|Hares?|Venue|Location|Run Site|On[- ]After|RSVP)\s*:/gi;
/** The 2019 write-ups' form, at the start of a line: "Hares – Joan and Alan", "Location – Koomba Park". */
const DASH_LABEL_RE = /^(Hares?|Venue|Location|Run Site)\s+[–—-]\s*(\S.*)$/i;
/** The opening of hares named without a colon: "Hares John …", "The hares for this run are …" (#3448). */
const HARES_LEAD_RE = /^(?:[Tt]he\s)?[Hh]ares?\s+/;
/** Words between "Hares" and the names, dropped in this order. */
const HARES_FILLERS = ["for this run ", "are ", "is "];
/** A name starts with a capital, a quote or a bracket. */
const NAME_START_RE = /^[A-Z"“‘(]/;
/** A line about the hares ("Hares will supply bread"), never a venue. */
const HARES_WORD_RE = /^(?:the\s)?hares?\b/i;
/** A subheading inside a write-up ("The Run"), never a venue. */
const SUBHEADING_RE = /^(?:the\s)?(?:run|walk|circle|trail|on[- ]?after|run report|walk report)\.?$/i;
/** A venue named without a colon: "Location Private Property at 140 Monument Road" (#3448). */
const LOCATION_WORD_RE = /^(?:Location|Venue)\s+([A-Z].*)$/;
/** A street-directory reference after the venue: ", Melway 122 B9 .", " – Melway 103 C10.". */
const MELWAY_RE = /\bMelways?\b/i;
/** Separators left before a removed Melway reference. */
const VENUE_SEPARATORS = " \t,.–—-";
/** The longest unlabelled line taken as a venue; longer lines are prose. */
const VENUE_MAX_LENGTH = 100;
const FUTURE_RUNS_RE = /^FUTURE FULL MOON RUNS$/i;
/** A future-runs row's date cell: "17 Jan 2027", "21 Feb 27". */
const TABLE_DATE_RE = /^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{2}|\d{4})$/;
/** Stands in for a tab, which separates the cells of the future-runs table. */
const CELL = "\u001F";
/** A "location" that is driving directions ("Take Wellington Rd … and turn right"). */
const DIRECTIONS_RE = /^(?:take|turn|drive|head|follow|from)\b/i;
/** Australian mobile and landline shapes ("0419 637 129", "(03) 9876 5432"), which containsHarePii doesn't cover. */
const AU_PHONE_RE = /\b0\d{3}\s?\d{3}\s?\d{3}\b|\(0\d\)\s?\d{4}\s?\d{4}/;

type FieldName = "date" | "time" | "hares" | "location" | "onAfter" | "rsvp";

const FIELD_BY_LABEL: Record<string, FieldName> = {
  date: "date",
  time: "time",
  hare: "hares",
  hares: "hares",
  venue: "location",
  location: "location",
  "run site": "location",
  "on-after": "onAfter",
  "on after": "onAfter",
  rsvp: "rsvp",
};

/** Text lines of a page with each tab kept as CELL: paragraph and block ends become line breaks. */
export function cellLines(html: string): string[] {
  return stripHtmlTags(html.replaceAll("\t", CELL), "\n").split("\n");
}

/** `cellLines` as plain text: a cell break reads as a space, and blank lines go. */
function plainLines(lines: string[]): string[] {
  return lines.map((line) => line.replaceAll(CELL, " ").replaceAll(/\s+/g, " ").trim()).filter(Boolean);
}

/** Text lines of a page: paragraph and block ends become line breaks. */
export function pageLines(html: string): string[] {
  return plainLines(cellLines(html));
}

/** A date from its parts, when the month name is one; a two-digit year is 20xx. */
function toDate(year: string, monthName: string, day: string): string | undefined {
  const month = MONTHS[monthName.toLowerCase()];
  const fullYear = year.length === 2 ? 2000 + Number(year) : Number(year);
  return month ? (isoDate(fullYear, month, Number(day)) ?? undefined) : undefined;
}

/** "Sunday 20 December 2026 - Last of the year" → "2026-12-20"; undefined without a full date. */
export function parseRunDate(text: string): string | undefined {
  const m = DATE_RE.exec(text);
  if (m) return toDate(m[3], m[2], m[1]);
  const monthFirst = MONTH_FIRST_DATE_RE.exec(text);
  if (monthFirst) return toDate(monthFirst[3], monthFirst[1], monthFirst[2]);
  const dashed = DASHED_DATE_RE.exec(text);
  return dashed ? toDate(dashed[3], dashed[2], dashed[1]) : undefined;
}

/** First am/pm clock time in `text` as "HH:MM". */
export function parseClock(text: string): string | undefined {
  const start = START_AFTER_RE.exec(text)?.[1];
  const m = (start ? CLOCK_RE.exec(start) : null) ?? CLOCK_RE.exec(text);
  if (!m) return undefined;
  const hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  if (hour < 1 || hour > 12 || minute > 59) return undefined;
  return formatAmPmTime(hour, minute, `${m[3]}m`);
}

/**
 * Labelled values in a line, first value per field: "Location: Braeside Park
 * Hares: Mike" gives both. A later value for a field already read is ignored.
 */
export function readFields(lines: string[]): Partial<Record<FieldName, string>> {
  const fields: Partial<Record<FieldName, string>> = {};
  for (const line of lines) {
    const dashed = DASH_LABEL_RE.exec(line);
    if (dashed) {
      fields[FIELD_BY_LABEL[dashed[1].toLowerCase()]] ??= dashed[2].trim();
      continue;
    }
    const hits = [...line.matchAll(FIELD_LABEL_RE)];
    hits.forEach((hit, i) => {
      const name = FIELD_BY_LABEL[hit[1].toLowerCase()];
      const end = hits[i + 1]?.index ?? line.length;
      fields[name] ??= line.slice(hit.index + hit[0].length, end).trim();
    });
  }
  return fields;
}

/**
 * A labelled value without a closing full stop. A label left as a placeholder
 * ("TBA") gives null, which clears a stored value; no label gives undefined.
 */
function fieldValue(value: string | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  const kept = stripPlaceholder(value);
  return (kept?.endsWith(".") ? kept.slice(0, -1).trim() : kept) || null;
}

/**
 * The venue without a Melway reference and what follows it, which on this site
 * is the grid square, then directions or notes ("Shelter, Toilets, BBQs").
 */
function stripMelway(venue: string): string {
  const at = venue.search(MELWAY_RE);
  return at < 0 ? venue : trimEdgeChars(venue.slice(0, at), VENUE_SEPARATORS);
}

/** "The hares for this run are Nick & Lai Fun. Bring a plate." → "Nick & Lai Fun"; undefined for other lines. */
function haresSentence(line: string): string | undefined {
  const lead = HARES_LEAD_RE.exec(line);
  if (!lead) return undefined;
  let rest = line.slice(lead[0].length);
  for (const filler of HARES_FILLERS) if (rest.startsWith(filler)) rest = rest.slice(filler.length);
  if (!NAME_START_RE.test(rest)) return undefined;
  const stop = rest.search(/\.(?:\s|$)/);
  return (stop < 0 ? rest : rest.slice(0, stop)).trim();
}

/** Hares and venue of a run, from its fields. A street-directory reference leaves the venue. */
function runPeople(fields: Partial<Record<FieldName, string>>): Pick<RawEventData, "hares" | "location"> {
  const hares = fieldValue(fields.hares);
  const location = fieldValue(fields.location && stripMelway(fields.location));
  return {
    hares: hares ? (normalizeHaresField(hares) ?? null) : hares,
    location: location && DIRECTIONS_RE.test(location) ? null : location,
  };
}

/**
 * A write-up's fields: its labels, then hares written as a sentence and a
 * venue named without a label (#3448). The unlabelled venue can only be the
 * first line after the date that has no label and isn't about the hares; when
 * that line is directions, a subheading ("The Run") or prose, there is none.
 */
function readWriteUpFields(window: string[], dateIndex: number): Partial<Record<FieldName, string>> {
  const fields = readFields(window);
  const afterDate = window.slice(dateIndex + 1);
  for (const line of afterDate) if (HARES_WORD_RE.test(line)) fields.hares ??= haresSentence(line);
  if (fields.location) return fields;
  const candidate = afterDate.find(
    (line) => !HARES_WORD_RE.test(line) && line.search(FIELD_LABEL_RE) < 0 && !DASH_LABEL_RE.test(line),
  );
  const venue = candidate && stripMelway(LOCATION_WORD_RE.exec(candidate)?.[1] ?? candidate);
  if (venue && venue.length <= VENUE_MAX_LENGTH && !DIRECTIONS_RE.test(venue) && !SUBHEADING_RE.test(venue)) {
    fields.location = venue;
  }
  return fields;
}

/** Text after the date on the "Date :" line: "- Last of the year …" → "Last of the year …". */
function dateRemark(dateValue: string): string | undefined {
  const m = DATE_RE.exec(dateValue);
  if (!m) return undefined;
  const rest = dateValue.slice(m.index + m[0].length).replace(/^[\s,–—-]+/, "").trim();
  return rest || undefined;
}

interface NextRun {
  event?: RawEventData;
  /** Why the home page gave no run; reconcile is skipped when set. */
  problem?: string;
}

/** The next run from the home page's "Next Run/Walk #N" block. */
export function parseNextRun(lines: string[], sourceUrl: string): NextRun {
  const start = lines.findIndex((line) => NEXT_RUN_RE.test(line));
  if (start < 0) return { problem: "the home page has no 'Next Run' heading" };
  const number = NEXT_RUN_RE.exec(lines[start])?.[1];
  const runNumber = number ? Number(number) : undefined;
  const end = lines.findIndex((line, i) => i > start && END_OF_RUN_RE.test(line));
  const block = lines.slice(start + 1, Math.min(end < 0 ? lines.length : end, start + 1 + NEXT_RUN_MAX_LINES));

  const fields = readFields(block);
  const dateText = fields.date ?? "";
  const date = parseRunDate(dateText);
  if (!date) {
    const which = runNumber ? ` (#${runNumber})` : "";
    return { problem: `the next run${which} has no readable date` };
  }

  // .search, not .test: FIELD_LABEL_RE is global, and .test would carry lastIndex between lines.
  const notes = block.filter(
    (line) => line.search(FIELD_LABEL_RE) < 0 && !containsHarePii(line) && !AU_PHONE_RE.test(line),
  );
  const remark = dateRemark(dateText);
  const description = [remark, ...notes].filter(Boolean).join("\n");

  return {
    event: {
      date,
      kennelTags: [KENNEL_TAG],
      runNumber,
      startTime: parseClock(fields.time ?? ""),
      ...runPeople(fields),
      onAfter: fields.onAfter === undefined ? undefined : (cleanOnAfterText(fields.onAfter) ?? null),
      description: description || undefined,
      sourceUrl,
    },
  };
}

/** "Sunday 7 May at 3.00 pm" → { day: 7, month: 5 }; prose such as "2 may come" has no weekday. */
function parseDayMonth(text: string): { day: number; month: number } | undefined {
  const m = WEEKDAY_RE.test(text) ? DAY_MONTH_RE.exec(text) : null;
  const month = m ? MONTHS[m[2].toLowerCase()] : undefined;
  return m && month ? { day: Number(m[1]), month } : undefined;
}

interface WriteUpHeader {
  runNumber: number;
  /** The header's own text after the run number, then the lines below it. */
  window: string[];
  /** The line holding the run's date, with or without a year. */
  dateLine?: string;
  /** Where `dateLine` sits in `window`. */
  dateIndex: number;
  date?: string;
}

/** A write-up header's run number and the text after it. */
function runHeader(line: string): { runNumber: number; rest: string } | undefined {
  const marked = MARKED_HEADER_RE.exec(line);
  const m = marked ?? BARE_HEADER_RE.exec(line);
  if (!m || (!marked && !BARE_TAIL_RE.test(m[2]) && !parseRunDate(m[2]))) return undefined;
  return { runNumber: Number(m[1]), rest: m[2] };
}

/**
 * A date written without a year ("Sunday 7 May", run #272) takes the year that
 * puts it between the dated runs numbered just below and just above it.
 */
function inferYears(headers: WriteUpHeader[]): void {
  const dated = headers.filter((h) => h.date);
  for (const header of headers) {
    const dayMonth = !header.date && header.dateLine ? parseDayMonth(header.dateLine) : undefined;
    if (!dayMonth) continue;
    const below = dated.filter((h) => h.runNumber < header.runNumber).sort((a, b) => b.runNumber - a.runNumber)[0];
    const above = dated.filter((h) => h.runNumber > header.runNumber).sort((a, b) => a.runNumber - b.runNumber)[0];
    if (!below?.date || !above?.date) continue;
    const years = new Set([Number(below.date.slice(0, 4)), Number(above.date.slice(0, 4))]);
    for (const year of years) {
      const date = isoDate(year, dayMonth.month, dayMonth.day);
      if (date && date > below.date && date < above.date) header.date = date;
    }
  }
}

interface WriteUps {
  events: RawEventData[];
  /** Run numbers whose header had no readable date. */
  undated: number[];
}

/** Past runs from the "Write Up of Recent Runs" page, newest first. */
export function parseWriteUps(lines: string[], sourceUrl: string): WriteUps {
  const headers: WriteUpHeader[] = [];
  lines.forEach((line, i) => {
    const header = runHeader(line);
    if (!header) return;
    const below = lines.slice(i + 1, i + 1 + RUN_FIELD_LINES);
    const nextHeader = below.findIndex((l) => runHeader(l));
    const window = [header.rest, ...(nextHeader < 0 ? below : below.slice(0, nextHeader))];
    const dateIndex = window.slice(0, RUN_DATE_LINES + 1).findIndex((l) => parseRunDate(l) || parseDayMonth(l));
    const dateLine = dateIndex < 0 ? undefined : window[dateIndex];
    headers.push({ runNumber: header.runNumber, window, dateLine, dateIndex, date: dateLine && parseRunDate(dateLine) });
  });
  inferYears(headers);

  // One header per run: the first, unless only a later one ("Run 290 Report – 15 Dec 2024") has a date.
  const byRun = new Map<number, WriteUpHeader>();
  for (const header of headers) {
    const kept = byRun.get(header.runNumber);
    if (!kept || (!kept.date && header.date)) byRun.set(header.runNumber, header);
  }

  const events: RawEventData[] = [];
  const undated: number[] = [];
  const seen = new Set<string>();
  for (const { runNumber, window, dateLine, dateIndex, date } of byRun.values()) {
    if (!date || !dateLine) {
      undated.push(runNumber);
      continue;
    }
    if (seen.has(date)) continue;
    seen.add(date);
    const fields = readWriteUpFields(window, dateIndex);
    events.push({
      date,
      kennelTags: [KENNEL_TAG],
      runNumber,
      startTime: parseClock(dateLine),
      ...runPeople(fields),
      sourceUrl,
    });
  }
  return { events, undated };
}

/**
 * Runs from the home page's "FUTURE FULL MOON RUNS" table (#3447), read from
 * `cellLines`: the table is tab-separated text. Rows run until the first line
 * that doesn't open with a date. A venue left "TBA" clears the stored one; a
 * row without a hares cell leaves hares alone.
 */
export function parseFutureRuns(lines: string[], sourceUrl: string): RawEventData[] {
  const start = lines.findIndex((line) => FUTURE_RUNS_RE.test(line.replaceAll(CELL, "").trim()));
  if (start < 0) return [];
  const events: RawEventData[] = [];
  for (const line of lines.slice(start + 1)) {
    const cells = line.split(CELL).map((cell) => cell.trim()).filter(Boolean);
    if (cells.length === 0) continue;
    const m = TABLE_DATE_RE.exec(cells[0]);
    const date = m ? toDate(m[3], m[2], m[1]) : undefined;
    if (!date) break;
    events.push({
      date,
      kennelTags: [KENNEL_TAG],
      ...runPeople({ location: cells[1], hares: cells[2] }),
      sourceUrl,
    });
  }
  return events;
}

export class MelbourneFullMoonAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const url = source.url || DEFAULT_BASE_URL;
    const baseUrl = url.replace(/\/$/, "");
    const writeUpUrl = `${baseUrl}${WRITE_UP_PATH}`;
    const days = options?.days ?? source.scrapeDays ?? 365;

    const [home, writeUpPage] = await Promise.all([fetchHTMLPage(baseUrl), fetchHTMLPage(writeUpUrl)]);

    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    const homeLines = home.ok ? cellLines(home.html) : [];
    const next: NextRun = home.ok ? parseNextRun(plainLines(homeLines), baseUrl) : {};
    if (!home.ok) {
      errors.push(...home.result.errors);
      errorDetails.fetch = home.result.errorDetails?.fetch;
    }
    if (next.problem) errorDetails.parse = [{ row: 0, error: next.problem }];

    // Write-ups are history only: a failed fetch keeps reconcile off but doesn't fail the scrape.
    const writeUps: WriteUps = writeUpPage.ok ? parseWriteUps(pageLines(writeUpPage.html), writeUpUrl) : { events: [], undated: [] };
    const pagination: PaginationOutcome = {
      kennelPageFetchErrors: writeUpPage.ok ? 0 : 1,
      kennelPagesStopReason: next.problem ?? null,
    };

    // The home page is the fuller record of the next run, even when a write-up has it on another date.
    // A write-up, with its run number, wins over the future-runs table on the same date.
    const homeRun = next.event?.runNumber;
    const pastRuns = writeUps.events.filter((event) => homeRun === undefined || event.runNumber !== homeRun);
    const futureRuns = parseFutureRuns(homeLines, baseUrl);
    const byDate = new Map([...futureRuns, ...pastRuns].map((event) => [event.date, event]));
    if (next.event) byDate.set(next.event.date, next.event);
    const events = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));

    return applyDateWindow(
      {
        events,
        errors,
        errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
        structureHash: home.ok ? home.structureHash : undefined,
        pagination,
        diagnosticContext: {
          fetchMethod: "html",
          nextRunFound: Boolean(next.event),
          writeUpRuns: writeUps.events.length,
          futureTableRuns: futureRuns.length,
          writeUpRunsUndated: writeUps.undated,
          writeUpFetch: writeUpPage.ok ? "ok" : writeUpPage.result.errors.join("; "),
          ...pagination,
        },
      },
      days,
    );
  }
}
