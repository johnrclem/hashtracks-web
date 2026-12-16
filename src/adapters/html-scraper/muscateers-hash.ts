/**
 * Muscateers Hash House Harriers (MusH3) — first 🇴🇲 Oman kennel (Muscat, est. 2023).
 *
 * Two server-rendered WordPress.com pages:
 *
 *   1. Receding Hareline (`/mush3-meets/receding-hareline/`) — one `<table>` of
 *      every meet since #1 (1.9.23): `Date | Meet | Details | Hares`, newest
 *      first. Dates are dotted D.M.YY. Rows without a meet number are mostly socials
 *      or specials; their Details cell becomes the title, unless it is a venue (see
 *      VENUE_SUFFIX_RE). The kennel only fills a row
 *      in after the meet, so this page is the archive.
 *   2. Diary (`/mush3-meets/calendar/`) — the forward schedule: bold "Month YYYY"
 *      headings followed by one paragraph per meet ("25th September",
 *      "27th November – 50 years of Hashing in Oman event."). Dates only.
 *
 * Diary dates with no hareline row on the same day are emitted as bare upcoming
 * meets. Both pages drop or rewrite rows over time, so the source ships
 * `upcomingOnly: true`. A numbered row whose date runs backwards against the
 * meet numbering is a year typo ("5.6.25" for #72 among 2026 rows): it takes
 * the adjacent year that fits between its neighbouring meets, else it is
 * dropped. No start times are published (meets are by prior registration).
 */

import * as cheerio from "cheerio";
import type { CheerioAPI } from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, ErrorDetails, CancelledRun } from "../types";
import { hasAnyErrors } from "../types";
import { fetchHTMLPage, filterEventsByWindow } from "../utils";
import { isMarkedCancelled, toCancelledRun } from "../cancelled-run";

const KENNEL_TAG = "mush3";
const DEFAULT_URL = "https://muscateersh3.com/mush3-meets/receding-hareline/";
const DIARY_URL = "https://muscateersh3.com/mush3-meets/calendar/";

const MONTHS = new Map<string, number>([
  ["jan", 1], ["feb", 2], ["mar", 3], ["apr", 4], ["may", 5], ["jun", 6],
  ["jul", 7], ["aug", 8], ["sep", 9], ["oct", 10], ["nov", 11], ["dec", 12],
]);
const DOTTED_DATE_RE = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/;
const MONTH_HEADING_RE = /^([A-Za-z]{3,9}) (\d{4})$/;
const DIARY_DAY_RE = /^(\d{1,2})(?:st|nd|rd|th)? ([A-Za-z]{3,9})\b/;
const RUN_RE = /^\d{1,4}$/;
// An un-numbered Details cell ending in one of these is a meeting place, not an event name,
// unless the Hares cell marks the row as a special ("Social", "Hike").
const VENUE_SUFFIX_RE = /\b(?:beach|car[ -]?park)\.?$/i;
const SPECIAL_MARKER_RE = /^(?:social|hike)$/i;
const TYPO_GAP_MS = 120 * 86_400_000;

function clean(text: string): string {
  return text.replaceAll(" ", " ").replaceAll(/\s+/g, " ").trim();
}

function toIso(year: number, month: number, day: number): string | null {
  const d = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d.toISOString().slice(0, 10);
}

/** "11.9.26" / "12.04.25" → "YYYY-MM-DD"; null if malformed. */
export function parseDottedDate(text: string): string | null {
  const m = DOTTED_DATE_RE.exec(text.trim());
  if (!m) return null;
  let year = Number.parseInt(m[3], 10);
  if (year < 100) year += 2000;
  return toIso(year, Number.parseInt(m[2], 10), Number.parseInt(m[1], 10));
}

/** Trail-style descriptor some rows put before the names: "Live Hares Groucho, Tuneless". */
const LIVE_HARE_PREFIX_RE = /^live\s+hares?\b\s*:?\s*/i;

/** "Prozac man, Omar Sharifa" → sorted "Omar Sharifa, Prozac man"; blank → undefined. */
export function splitHares(text: string): string | undefined {
  const names = clean(text)
    .replace(LIVE_HARE_PREFIX_RE, "")
    .replaceAll("&", ",")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (names.length === 0) return undefined;
  return [...new Set(names)].sort((a, b) => a.localeCompare(b)).join(", ");
}

function isCancelled(cells: string[]): boolean {
  return cells.some((c) => c.toLowerCase().includes("cancel"));
}

/**
 * A meet on either page marked "Cancelled", alone or with a reason ("Cancelled
 * flights party" is a theme). Upcoming meets are stored from the diary, which
 * gives only a date.
 */
function cancelledMeet(date: string, texts: string[], runNumber?: number): CancelledRun[] {
  if (!isMarkedCancelled([], texts)) return [];
  return [toCancelledRun({ date, kennelTags: [KENNEL_TAG], runNumber }, { ownPage: false, onlyRunThatDay: true })];
}

/**
 * The year before or after `date` that puts it strictly between the previous and
 * next meets' dates; null if neither does or a neighbour is missing.
 */
function correctYear(date: string, prev?: RawEventData, next?: RawEventData): string | null {
  if (!prev || !next) return null;
  const [year, month, day] = date.split("-").map(Number);
  const fits = [year - 1, year + 1]
    .map((y) => toIso(y, month, day))
    .find((iso) => iso !== null && iso > prev.date && iso < next.date);
  return fits ?? null;
}

/** Parse the receding-hareline table (newest first). Exported for tests. */
export function parseRecedingHareline(html: string): {
  events: RawEventData[];
  /** Every date with a cancelled row; `cancelledRuns` holds the clearly marked ones. */
  cancelledDates: string[];
  cancelledRuns: CancelledRun[];
  droppedTypos: number;
  correctedTypos: number;
} {
  const $ = cheerio.load(html);
  const rows: RawEventData[] = [];
  const cancelledDates: string[] = [];
  const cancelledRuns: CancelledRun[] = [];
  $("table tr").each((_i, tr) => {
    const cells = $(tr).find("td").toArray().map((td) => clean($(td).text()));
    const date = cells.length < 4 ? null : parseDottedDate(cells[0]);
    if (!date) return; // header / spacer rows
    const numbered = RUN_RE.test(cells[1]);
    const runNumber = numbered ? Number.parseInt(cells[1], 10) : undefined;
    if (isCancelled(cells)) {
      cancelledDates.push(date);
      cancelledRuns.push(...cancelledMeet(date, cells.slice(1), runNumber));
      return;
    }
    const details = cells[2] || undefined;
    const detailsIsLocation = numbered || (VENUE_SUFFIX_RE.test(cells[2]) && !SPECIAL_MARKER_RE.test(cells[3]));
    rows.push({
      date,
      kennelTags: [KENNEL_TAG],
      runNumber,
      // Numbered meets: Details is the venue and merge synthesizes the title.
      // Un-numbered rows: Details names the event, with the VENUE_SUFFIX_RE exception.
      title: detailsIsLocation ? undefined : details,
      location: detailsIsLocation ? details : undefined,
      hares: splitHares(cells[3]),
      sourceUrl: DEFAULT_URL,
    });
  });

  // Year-typo guard: a numbered meet whose date is far (>120 days) from BOTH of
  // its run-number neighbours has a mistyped year ("5.6.25" for #72 among 2026
  // rows). A small disagreement between neighbours (#43 28.4.25 vs #44 25.4.25)
  // is left alone. The row is re-dated when correctYear finds a fit, else
  // dropped.
  const numbered = rows.filter((e) => e.runNumber !== undefined).sort((a, b) => a.runNumber! - b.runNumber!);
  const typos = new Set<RawEventData>();
  const corrections = new Map<RawEventData, string>();
  numbered.forEach((e, i) => {
    const t = Date.parse(e.date);
    const far = (other: RawEventData | undefined) => !other || Math.abs(t - Date.parse(other.date)) > TYPO_GAP_MS;
    const hasNeighbour = i > 0 || i < numbered.length - 1;
    if (!hasNeighbour || !far(numbered[i - 1]) || !far(numbered[i + 1])) return;
    // A meet number used twice means the number may be the typo, not the year.
    const repeated = numbered.some((o) => o !== e && o.runNumber === e.runNumber);
    const fixed = repeated ? null : correctYear(e.date, numbered[i - 1], numbered[i + 1]);
    if (fixed) corrections.set(e, fixed);
    else typos.add(e);
  });
  const events = rows
    .filter((e) => !typos.has(e))
    .map((e) => ({ ...e, date: corrections.get(e) ?? e.date }));
  return { events, cancelledDates, cancelledRuns, droppedTypos: typos.size, correctedTypos: corrections.size };
}

function diaryParagraphs($: CheerioAPI): string[] {
  return $("p")
    .toArray()
    .map((p) => clean($(p).text()))
    .filter(Boolean);
}

/** Parse the Diary page's "Month YYYY" headings + "Nth Month" lines. Exported for tests. */
export function parseDiary(html: string): { events: RawEventData[]; cancelledRuns: CancelledRun[] } {
  const events: RawEventData[] = [];
  const cancelledRuns: CancelledRun[] = [];
  let year: number | undefined;
  for (const line of diaryParagraphs(cheerio.load(html))) {
    const heading = MONTH_HEADING_RE.exec(line);
    if (heading && MONTHS.has(heading[1].slice(0, 3).toLowerCase())) {
      year = Number.parseInt(heading[2], 10);
      continue;
    }
    const day = DIARY_DAY_RE.exec(line);
    if (!day || year === undefined) continue;
    const month = MONTHS.get(day[2].slice(0, 3).toLowerCase());
    const date = month ? toIso(year, month, Number.parseInt(day[1], 10)) : null;
    if (!date) continue;
    if (isCancelled([line])) {
      cancelledRuns.push(...cancelledMeet(date, [line.slice(day[0].length)]));
      continue;
    }
    const dash = Math.max(line.indexOf("–"), line.indexOf(" - "));
    const note = dash >= 0 ? clean(line.slice(dash + 1)).replace(/^-\s?/, "").replace(/\.$/, "") : "";
    events.push({ date, kennelTags: [KENNEL_TAG], title: note || undefined, sourceUrl: DIARY_URL });
  }
  return { events, cancelledRuns };
}

export class MuscateersHashAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const url = source.url || DEFAULT_URL;
    const [hareline, diary] = await Promise.all([fetchHTMLPage(url), fetchHTMLPage(DIARY_URL)]);
    if (!hareline.ok) return hareline.result;

    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    const { events, cancelledDates, cancelledRuns, droppedTypos, correctedTypos } = parseRecedingHareline(hareline.html);
    if (events.length === 0) errors.push(`MusH3: no meets parsed from ${url}`);

    let diaryEvents: RawEventData[] = [];
    if (diary.ok) {
      // The diary can still list a meet the hareline marks cancelled.
      const known = new Set([...events.map((e) => e.date), ...cancelledDates]);
      const parsed = parseDiary(diary.html);
      diaryEvents = parsed.events.filter((e) => !known.has(e.date));
      // A meet the hareline lists as held, or already cancels, isn't reported again.
      cancelledRuns.push(...parsed.cancelledRuns.filter((run) => !known.has(run.date)));
    } else {
      errors.push(`MusH3: diary fetch failed (${diary.result.errors.join("; ")})`);
      errorDetails.fetch = diary.result.errorDetails?.fetch;
    }

    const windowed = filterEventsByWindow([...events, ...diaryEvents], options?.days ?? 90);
    return {
      events: windowed,
      cancelledRuns,
      errors,
      structureHash: hareline.structureHash,
      errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
      diagnosticContext: {
        harelineRows: events.length,
        diaryOnly: diaryEvents.length,
        droppedTypos,
        correctedTypos,
        eventsParsed: windowed.length,
        fetchDurationMs: hareline.fetchDurationMs,
      },
    };
  }
}
