/**
 * Herts H3 (Hertfordshire, England) HTML Scraper
 *
 * Scrapes hertshash.co.uk/hare_line.htm — a static legacy FrontPage-generated
 * page with a single 7-column `<table>` of forward runs. The table is
 * mixed-kennel: it interleaves Herts H3 runs with F.U.K Full Moon H3 runs and
 * occasional one-off social events (Charity Quiz, ADULT PANTO, ...). Only
 * rows whose first cell reads "Herts H3 <number>" are Herts H3 runs — every
 * other row is filtered out by design (not routed elsewhere).
 *
 * Columns: [0] kennel+run designator | [1] weekday+date | [2] time |
 * [3] hares | [4] venue (linked) | [5] address | [6] postcode+what3words
 *
 * The venue and address cells stack several <p> lines: the real value first, then
 * notes, a second venue or a "Volunteer Scribe Please!" banner (#2812). Cells keep
 * those line breaks as "\n"; the first real line is the value, and any leftover
 * notes go to the description.
 *
 * A row marked "CANCELLED" is reported in `cancelledRuns`, not `events`.
 */

import type { Source } from "@/generated/prisma/client";
import type {
  SourceAdapter,
  RawEventData,
  ScrapeResult,
  ErrorDetails,
  CancelledRun,
} from "../types";
import { hasAnyErrors } from "../types";
import { isMarkedCancelled, toCancelledRun } from "../cancelled-run";
import { fetchHTMLPage, buildDateWindow } from "../utils";
import { parseHrsTime, isPlaceholderCell } from "./legacy-frontpage-utils";

// Bounded gaps: the run cell breaks "Herts H 3 2250" over lines, never by more than a few characters.
const RUN_RE = /Herts\s{0,8}H\s{0,8}3\s{0,8}(\d{3,5})/i;
/**
 * Length of a weekend's run-range suffix right after the run number: "-52" in
 * "2250-52", "/89" in "2288/89". The first number is the run. String checks,
 * not a regex: Codacy flagged every regex form of this.
 */
function runRangeLength(text: string): number {
  if (!text.startsWith("-") && !text.startsWith("/")) return 0;
  let end = 1;
  while (end < 3 && end < text.length && text[end] >= "0" && text[end] <= "9") end++;
  const nextIsDigit = end < text.length && text[end] >= "0" && text[end] <= "9";
  return end > 1 && !nextIsDigit ? end : 0;
}
const DATE_RE = /(\d{1,2})\/(\d{1,2})\/(\d{2,4})/;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** "8th", "19th December", "Friday 10th": the first day-of-month in a text date. */
const TEXT_DAY_RE = /\b(\d{1,2})(?:st|nd|rd|th)\b/i;
const MONTH_NAME_RE = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i;
/** Run-cell notes that are booking status, not a run name. */
const STATUS_NOTE_RE = /^(?:fully booked|sold out|cancelled)!*$/i;
const UK_POSTCODE_RE = /[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}/i;
const CELL_LINE_BREAK = "\uE000"; // Private-use marker, survives whitespace collapsing.

function toUtcNoon(day: number, month: number, year: number): string | null {
  if (year < 100) year += 2000;
  const d = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Lines too short or too generic to be a venue, address or useful note ("V", the rugby-style "N1 V S1"). */
function isNoiseLine(line: string): boolean {
  return (
    line.length <= 2 ||
    /volunteer scribe/i.test(line) ||
    /^[NS]\d+ V [NS]\d+/i.test(line) ||
    /^\d{1,2}:\d{2} ?Hrs$/i.test(line)
  );
}

/**
 * Index of the street line, or -1. A street starts with a house number or has
 * comma-separated parts; notes usually do neither.
 */
function streetIndex(lines: string[], hasVenue: boolean): number {
  const numbered = lines.findIndex((line) => /^\d/.test(line));
  if (numbered !== -1 || !hasVenue) return numbered; // With no venue, a comma line is a theme note ("CAVEMAN TRAIL, DRESS AS…").
  return Math.max(lines.findIndex((line) => line.includes(",")), 0);
}

/** A cell's meaningful lines, dropping placeholders ("TBC") and noise. */
function cellLines(cell: string | undefined): string[] {
  return (cell ?? "")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line && !isPlaceholderCell(line) && !isNoiseLine(line));
}

/** The run before this row on the page, used to read text dates and typo'd run numbers. */
export interface HertsPrevRow {
  date: string;
  runNumber: number;
}

/**
 * A year-less text date ("Sat 6th February", "Friday 8th -Sunday 10th
 * January", "Friday 10th Sunday 12th"): its first day, in the named month or,
 * with no month, the previous row's month (the next one if the day is
 * earlier), in the first year on or after the previous row's date (#2987).
 */
function textDate(cell: string, prev: HertsPrevRow | undefined): string | null {
  const day = TEXT_DAY_RE.exec(cell);
  if (!day || !prev) return null;
  const prevYear = Number(prev.date.slice(0, 4));
  const prevMonth = Number(prev.date.slice(5, 7));
  const prevDay = Number(prev.date.slice(8, 10));
  const named = MONTH_NAME_RE.exec(cell);
  const dayNum = Number(day[1]);
  let month = named ? MONTHS.indexOf(named[1].toLowerCase()) + 1 : prevMonth;
  if (!named && dayNum < prevDay) month++;
  // Earlier in the year than the row before means the next year.
  const year = month > 12 || month * 100 + dayNum < prevMonth * 100 + prevDay ? prevYear + 1 : prevYear;
  return toUtcNoon(dayNum, month > 12 ? 1 : month, year);
}

/**
 * A run number with a stray digit ("22567" between 2256 and 2258) is the
 * previous run + 1 when dropping one digit gives exactly that (#2987).
 */
function fixRunTypo(runNumber: number, prev: HertsPrevRow | undefined): number {
  if (!prev || runNumber < prev.runNumber * 5) return runNumber;
  const digits = String(runNumber);
  for (let i = 0; i < digits.length; i++) {
    const candidate = Number(digits.slice(0, i) + digits.slice(i + 1));
    if (candidate === prev.runNumber + 1) return candidate;
  }
  return runNumber;
}

/** The run cell's text after "Herts H 3 <run>" and any run range. */
function afterRunNumber(cell: string, runMatch: RegExpExecArray): string {
  const afterRun = cell.slice(runMatch.index + runMatch[0].length);
  return afterRun.slice(runRangeLength(afterRun));
}

/** "CANCELLED" typed into a Herts row. The venue cell's later lines, the address and the postcode cells hold notes. */
function isCancelledRow(cells: string[]): boolean {
  const [run = "", date = "", time = "", hares = "", venue = "", ...notes] = cells;
  const runMatch = RUN_RE.exec(run);
  const [venueName, ...venueNotes] = venue.split("\n");
  const values = [run, runMatch ? afterRunNumber(run, runMatch) : "", date, time, hares].flatMap((cell) => cell.split("\n"));
  return isMarkedCancelled([...values, venueName], [...venueNotes, ...notes.flatMap((cell) => cell.split("\n"))]);
}

/** The run name after "Herts H 3 <run>" in the run cell ("LASCAUX CAVEMAN TRAIL!"), if any (#2988). */
function runCellTitle(cell: string, runMatch: RegExpExecArray): string | undefined {
  const rest = afterRunNumber(cell, runMatch)
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line && !STATUS_NOTE_RE.test(line))
    .join(" ");
  return rest || undefined;
}

/**
 * Parse a single hareline `<tr>`'s cell texts into a RawEventData, or null to
 * skip the row. `prev` is the Herts run on the row before, for text dates.
 */
export function parseHertsRow(
  cells: string[],
  hrefs: (string | undefined)[],
  prev?: HertsPrevRow,
): RawEventData | null {
  if (cells.length < 7) return null;

  const runMatch = RUN_RE.exec(cells[0] ?? "");
  if (!runMatch) return null; // F.U.K Full Moon H3 / one-off social rows — not ours
  const runNumber = fixRunTypo(Number.parseInt(runMatch[1], 10), prev);

  const dateMatch = DATE_RE.exec(cells[1] ?? "");
  const date = dateMatch
    ? toUtcNoon(
      Number.parseInt(dateMatch[1], 10),
      Number.parseInt(dateMatch[2], 10),
      Number.parseInt(dateMatch[3], 10),
    )
    : textDate(cells[1] ?? "", prev);
  if (!date) return null;

  const startTime = parseHrsTime(cells[2]);
  const hares = isPlaceholderCell(cells[3]) ? undefined : cells[3]?.replace(/\s+/g, " ").trim();
  const venueLink = hrefs[4];
  const venueLines = cellLines(cells[4]);
  // .at(0) so the type admits an empty TBC cell.
  const location = venueLines.at(0);
  const venueNotes = venueLines.slice(1);
  const addressLines = cellLines(cells[5]);
  const streetAt = streetIndex(addressLines, location !== undefined);
  // An address can break across two <p> lines: "47 Heath Road, Little Heath," / "Potter's Bar".
  const streetLines = streetAt === -1 ? [] : addressLines.slice(streetAt, streetAt + (addressLines[streetAt]?.endsWith(",") ? 2 : 1));
  const street = streetLines.join(" ") || undefined;
  const notes = [...venueNotes, ...addressLines.filter((_, i) => i < streetAt || i >= streetAt + streetLines.length)];
  const postcodeMatch = UK_POSTCODE_RE.exec(cells[6] ?? "");
  const locationStreet = postcodeMatch
    ? [street, postcodeMatch[0]].filter(Boolean).join(", ")
    : street;

  return {
    date,
    kennelTags: ["herts-h3"],
    runNumber,
    title: runCellTitle(cells[0] ?? "", runMatch),
    startTime,
    hares,
    // null (not undefined) so a venue or street now "TBC" clears an old value (#2986).
    // A TBC venue with a known street falls back to the street: merge geocodes
    // only a non-null location, so null there would drop the run's map pin.
    location: location ?? locationStreet ?? null,
    locationStreet: locationStreet ?? null,
    // null (not undefined) so a note removed from the page clears on the event.
    description: notes.length > 0 ? notes.join(" ") : null,
    // what3words is not a Maps URL — never set locationUrl from it.
    locationUrl: venueLink && /maps\.google|goo\.gl\/maps|maps\.app\.goo\.gl/i.test(venueLink) ? venueLink : undefined,
  };
}

export class HertsHashAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const sourceUrl = source.url || "https://www.hertshash.co.uk/hare_line.htm";
    // The site declares a non-UTF-8 charset (meta tag only); decode per that
    // declaration so "£6" doesn't become "\uFFFD6".
    const page = await fetchHTMLPage(sourceUrl, { charsetAware: true });
    if (!page.ok) return page.result;
    const { $, structureHash, fetchDurationMs } = page;

    const events: RawEventData[] = [];
    const cancelledRuns: CancelledRun[] = [];
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    const { minDate, maxDate } = buildDateWindow(options?.days);

    const rows = $("table tr");
    let herts = 0;
    let prev: HertsPrevRow | undefined;

    rows.each((i, el) => {
      const $row = $(el);
      const cells: string[] = [];
      const hrefs: (string | undefined)[] = [];
      $row.find("td").each((_j, td) => {
        const $td = $(td);
        // The HTML source wraps long lines, so only <br>/<p> count as line breaks.
        $td.find("br").replaceWith(CELL_LINE_BREAK);
        $td.find("p").prepend(CELL_LINE_BREAK);
        cells.push(
          $td.text().replace(/\s+/g, " ").replaceAll(CELL_LINE_BREAK, "\n").replace(/ ?\n ?/g, "\n").trim(),
        );
        hrefs.push($td.find("a").first().attr("href") || undefined);
      });
      if (cells.length === 0) return;

      try {
        const event = parseHertsRow(cells, hrefs, prev);
        if (!event) return;
        herts++;
        prev = { date: event.date, runNumber: event.runNumber ?? prev?.runNumber ?? 0 };
        if (isCancelledRow(cells)) {
          cancelledRuns.push(toCancelledRun(event, { ownPage: false }));
          return;
        }
        const eventDate = new Date(event.date + "T12:00:00Z");
        if (eventDate < minDate || eventDate > maxDate) return;
        events.push(event);
      } catch (err) {
        errors.push(`Error parsing row ${i}: ${err}`);
        errorDetails.parse ??= [];
        errorDetails.parse.push({
          row: i,
          section: "hareline",
          error: String(err),
          rawText: $row.text().trim().slice(0, 2000),
        });
      }
    });

    if (herts === 0) {
      errors.push("Herts hareline: 0 Herts H3 rows parsed — markup drift");
    }

    const hasErrors = hasAnyErrors(errorDetails);

    return {
      events,
      cancelledRuns,
      errors,
      structureHash,
      errorDetails: hasErrors ? errorDetails : undefined,
      diagnosticContext: {
        rowsFound: rows.length,
        hertsRowsParsed: herts,
        eventsInWindow: events.length,
        fetchDurationMs,
      },
    };
  }
}
