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
 *   charges, so fields are read only just below the header.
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
const RUN_HEADER_RE = /^Run\s*(?:No\.?|#)\s*(\d{2,4})\b(.*)$/i;
const END_OF_RUN_RE = /^About Us$/i;
/** "20 December 2026", "27th September 2026", "16 th February 2025", "5 October, 2025". */
const DATE_RE = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:(?:st|nd|rd|th)\s+)?([A-Za-z]{3,9}),?\s+(20\d\d)\b/;
/** A day and month without a year: "Sunday 7 May at 3.00 pm". Read only on a line naming a weekday. */
const DAY_MONTH_RE = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:(?:st|nd|rd|th)\s+)?([A-Za-z]{3,9})\b/;
const WEEKDAY_RE = /\b(?:Sun|Mon|Tues?|Wed|Thu|Thur|Thurs|Fri|Sat)(?:day|nesday|rsday|urday)?\b/i;
/** First clock time with am/pm: "4.00 pm", "3:00pm", "4pm". "3:45 for a 4.00 pm start" gives the start. */
const CLOCK_RE = /\b(\d{1,2})[:.]?(\d\d)?\s*([ap])\.?\s?m\b/i;
/** "3.45pm for a 4pm start": the time after "for (a)" is the start. */
const START_AFTER_RE = /\bfor\s+(?:a\s+)?(\d.*)$/i;
const FIELD_LABEL_RE = /\b(Date|Time|Hares?|Venue|Location|Run Site|On[- ]After|RSVP)\s*:/gi;
/** The 2019 write-ups' form, at the start of a line: "Hares – Joan and Alan", "Location – Koomba Park". */
const DASH_LABEL_RE = /^(Hares?|Venue|Location|Run Site)\s+[–—-]\s+(\S.*)$/i;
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

/** Text lines of a page: paragraph and block ends become line breaks. */
export function pageLines(html: string): string[] {
  return stripHtmlTags(html, "\n").split("\n").map((line) => line.trim()).filter(Boolean);
}

/** "Sunday 20 December 2026 - Last of the year" → "2026-12-20"; undefined without a full date. */
export function parseRunDate(text: string): string | undefined {
  const m = DATE_RE.exec(text);
  const month = m ? MONTHS[m[2].toLowerCase()] : undefined;
  if (!m || !month) return undefined;
  return isoDate(Number(m[3]), month, Number(m[1])) ?? undefined;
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

/** Hares and venue of a run, from its labelled fields. */
function runPeople(fields: Partial<Record<FieldName, string>>): Pick<RawEventData, "hares" | "location"> {
  const hares = fieldValue(fields.hares);
  const location = fieldValue(fields.location);
  return {
    hares: hares ? (normalizeHaresField(hares) ?? null) : hares,
    location: location && DIRECTIONS_RE.test(location) ? null : location,
  };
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
  date?: string;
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
    const header = RUN_HEADER_RE.exec(line);
    if (!header) return;
    const below = lines.slice(i + 1, i + 1 + RUN_FIELD_LINES);
    const nextHeader = below.findIndex((l) => RUN_HEADER_RE.test(l));
    const window = [header[2], ...(nextHeader < 0 ? below : below.slice(0, nextHeader))];
    const dateLine = window.slice(0, RUN_DATE_LINES + 1).find((l) => parseRunDate(l) || parseDayMonth(l));
    headers.push({ runNumber: Number(header[1]), window, dateLine, date: dateLine ? parseRunDate(dateLine) : undefined });
  });
  inferYears(headers);

  const events: RawEventData[] = [];
  const undated: number[] = [];
  const seen = new Set<string>();
  for (const { runNumber, window, dateLine, date } of headers) {
    if (!date) {
      undated.push(runNumber);
      continue;
    }
    if (seen.has(date)) continue;
    seen.add(date);
    const fields = readFields(window);
    events.push({
      date,
      kennelTags: [KENNEL_TAG],
      runNumber,
      startTime: parseClock(dateLine ?? ""),
      ...runPeople(fields),
      sourceUrl,
    });
  }
  return { events, undated };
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
    const next: NextRun = home.ok ? parseNextRun(pageLines(home.html), baseUrl) : {};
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
    const homeRun = next.event?.runNumber;
    const pastRuns = writeUps.events.filter((event) => homeRun === undefined || event.runNumber !== homeRun);
    const byDate = new Map(pastRuns.map((event) => [event.date, event]));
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
          writeUpRunsUndated: writeUps.undated,
          writeUpFetch: writeUpPage.ok ? "ok" : writeUpPage.result.errors.join("; "),
          ...pagination,
        },
      },
      days,
    );
  }
}
