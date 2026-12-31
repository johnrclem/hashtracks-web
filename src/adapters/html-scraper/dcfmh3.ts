import type { Source } from "@/generated/prisma/client";
import type {
  SourceAdapter,
  RawEventData,
  ScrapeResult,
  ErrorDetails,
} from "../types";
import { hasAnyErrors } from "../types";
import { applyDateWindow, chronoParseDate, fetchHTMLPage, stripHtmlTags } from "../utils";

/**
 * DC Full Moon Hash House Harriers (DCFMH3) Google Sites adapter.
 *
 * sites.google.com/site/dcfmh3/home/dc-kennel-calendar publishes a hand-maintained
 * annual schedule where each monthly full-moon trail carries a distinct moon name
 * AND a rotating host kennel — DCFMH3 is an umbrella that doesn't run its own
 * trails; a different DC-area kennel hosts each month. Each entry is one
 * `<p><span>` line, e.g.:
 *
 *   July 31, 2026: Full Buck Moon - DCH3
 *   February 6, 2026: Full Snow Moon - EWH3 Hash Olympdicks Trail
 *   January 3, 2026: Smutty Crab H3            (no moon name — host is the title)
 *   March 6 - Worm Blood Moon                  (dash separator, no year)
 *   June 6-14: ¡Tour Duh Hash!                 (date range — emit on start date)
 *   30 May, 2026 - BAH3A                       (day first)
 *
 * Replaces the former STATIC_SCHEDULE (lunar) source, which could only synthesize
 * a generic placeholder title ("DCFMH3 Full Moon Run") and drifted 1–3 days off
 * the published dates (#1399). Parsing the published schedule fixes both the
 * titles and the dates, and surfaces the host kennel:
 *   - #1399: title = the verbatim source text (moon name + host).
 *   - #1400, #3331: when the host matches a seeded kennel, the run is filed under
 *     the host with DCFMH3 as the co-host, so it joins the run the host's own
 *     calendar lists that day instead of adding a second card. The page gives no
 *     time or place, so no row carries one (#4137), and a hosted row leaves out
 *     DCFMH3's default description too. Any other
 *     host stays in the title only, under DCFMH3. That includes kennels we hide
 *     (Smutty Crab, Hillbilly, DC Red Tent, Over the Hump): a run filed under one
 *     of those would show nowhere.
 */

interface DCFMH3Config {
  kennelTag?: string; // primary kennel; defaults to "dcfmh3"
  defaultDescription?: string;
}

const MONTH_NAMES = new Set([
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
]);

/**
 * One schedule line: `<Month> <Day>[-<Day2>][, <Year>] <sep> <title>` where the
 * first `:` or ` - ` after the date opens the title. The optional `-<Day2>` range
 * end is captured so a multi-day entry (`June 6-14: ¡Tour Duh Hash!`) emits a
 * single Event with `endDate` set (a campout — NOT a per-day series split).
 * Groups: 1=monthWord, 2=startDay, 3=endDay?, 4=year?, 5=title.
 *
 * The leading word is matched generically (`[A-Za-z]+`) and validated against
 * MONTH_NAMES in code — keeping the regex a literal (no `new RegExp` →
 * Codacy/Semgrep detect-non-literal-regexp) while avoiding a 12-branch month
 * alternation that would blow Sonar's regex-complexity cap (S5843). The range
 * uses spaceless `-` (source ranges are `6-14`); the separator is the char class
 * `[-:]` (S6035 wants a class, not an alternation). The leading word uses
 * `[A-Z]` (not `[A-Za-z]`) because the `i` flag already matches lowercase —
 * `[A-Za-z]` under `/i` makes `a-z` a duplicate of `A-Z` (S5869). The title is
 * captured with `(.+)` and trimmed.
 */
const SCHEDULE_LINE_RE =
  /^([A-Z]+)\s+(\d{1,2})(?:-(\d{1,2}))?(?:,\s*(\d{4}))?\s*[-:](.+)$/i;

/**
 * The page's schedule rows, matched. A row typed day-first ("30 May, 2026 - BAH3A",
 * #4134) is read as if it were month-first like the rest.
 */
function matchScheduleRows(html: string): RegExpExecArray[] {
  // stripHtmlTags flattens each <p>/block to its own line, removes script/style,
  // decodes entities, and collapses internal whitespace: one entry per line.
  return stripHtmlTags(html, "\n")
    .split("\n")
    .map((line) => SCHEDULE_LINE_RE.exec(line.trim().replace(/^(\d{1,2}) ([A-Z]+)(?=[\s,:-])/i, "$2 $1")))
    // The regex matches any leading word; only real month names are schedule rows.
    .filter((m): m is RegExpExecArray => m != null && MONTH_NAMES.has(m[1].toLowerCase()));
}

/**
 * Host kennel detection (#1400). Only DC-area kennels with a public page are listed; the
 * matched kennelCode becomes the row's primary tag. Keep in sync with the
 * DCFMH3 source's `kennelCodes` in prisma/seed-data/sources.ts (the merge
 * source-kennel guard blocks tags the source isn't linked to). `\b…\b` boundaries
 * keep DCH3 from matching DCH4 / DCFMH3.
 */
const HOST_KENNEL_PATTERNS: readonly [RegExp, string][] = [
  [/\bEWH3\b/i, "ewh3"],
  [/\bBAH3/i, "bah3"], // the page types "BAH3A" (#4134)
  [/\bDCH4\b/i, "dch4"],
  [/\bDCH3\b/i, "dch3"],
  [/\bCharm City\b/i, "cch3"],
  [/\bMount Vernon\b/i, "mvh3"],
  [/\bFredericksburg Urban\b/i, "fuh3"],
  [/\bHangover\b/i, "h4"],
  [/\bWhite House\b/i, "wh4"],
];

/** Resolve a seeded host kennelCode from the event title, or undefined. */
export function detectHostKennel(title: string): string | undefined {
  for (const [re, code] of HOST_KENNEL_PATTERNS) {
    if (re.test(title)) return code;
  }
  return undefined;
}

export interface ParsedScheduleEntry {
  date: string; // YYYY-MM-DD (start)
  endDate?: string; // YYYY-MM-DD, set only for multi-day ranges (campouts)
  title: string;
  hostKennelCode?: string;
}

/**
 * Flatten the Google Sites HTML into one line per schedule paragraph, then parse
 * each `<date>: <title>` entry. `fallbackYear` fills year-less rows ("March 6").
 */
export function parseDCFMH3Schedule(
  html: string,
  fallbackYear: number,
): ParsedScheduleEntry[] {
  const seen = new Set<string>();
  const entries: ParsedScheduleEntry[] = [];
  for (const [, month, startDay, endDay, year, rawTitle] of matchScheduleRows(html)) {
    const title = rawTitle.trim();
    if (!title) continue;
    const yr = year ?? fallbackYear;
    const date = chronoParseDate(`${month} ${startDay}, ${yr}`, "en-US");
    if (!date) continue;
    // Multi-day range ("June 6-14") → single Event spanning to endDate (campout),
    // not a per-day series. Only when the end day is later in the same month.
    let endDate: string | undefined;
    if (endDay && Number.parseInt(endDay, 10) > Number.parseInt(startDay, 10)) {
      endDate = chronoParseDate(`${month} ${endDay}, ${yr}`, "en-US") ?? undefined;
    }
    // Dedup repeated lines (the page echoes a "next trail" banner up top).
    const key = `${date}|${title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ date, endDate, title, hostKennelCode: detectHostKennel(title) });
  }
  return entries;
}

/**
 * Pick the year for year-less rows ("March 6") from the years that appear on
 * actual SCHEDULE rows — not every `20xx` in the page source (script islands and
 * Google Sites boilerplate would otherwise outvote the real schedule year).
 */
function inferScheduleYear(html: string): number {
  const years = matchScheduleRows(html)
    .map((m) => m[4]) // group 4 = explicit year, if present
    .filter((y): y is string => Boolean(y))
    .map((y) => Number.parseInt(y, 10));
  if (years.length === 0) return new Date().getUTCFullYear();
  const counts = new Map<number, number>();
  for (const y of years) counts.set(y, (counts.get(y) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

export class DCFMH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const url = source.url || "https://sites.google.com/site/dcfmh3/home/dc-kennel-calendar";
    const config = (source.config ?? {}) as DCFMH3Config;
    const kennelTag = config.kennelTag ?? "dcfmh3";

    const page = await fetchHTMLPage(url);
    if (!page.ok) return page.result;
    const { html, structureHash, fetchDurationMs } = page;

    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};

    const fallbackYear = inferScheduleYear(html);
    const entries = parseDCFMH3Schedule(html, fallbackYear);

    const events: RawEventData[] = entries.map((e) => ({
      date: e.date,
      ...(e.endDate ? { endDate: e.endDate } : {}),
      // A row that says only which kennel hosts ("BAH3A") leaves the host's own name for the run alone.
      title: e.hostKennelCode && !e.title.includes(" ") ? undefined : e.title,
      sourceUrl: url,
      ...(e.hostKennelCode
        ? { kennelTags: [e.hostKennelCode, kennelTag] }
        : {
            kennelTags: [kennelTag],
            description: config.defaultDescription,
          }),
    }));

    if (events.length === 0) {
      errors.push("DCFMH3: zero schedule entries parsed from Google Sites calendar");
      errorDetails.parse = [
        { row: 0, section: "calendar", error: "No <date>: <title> lines matched", rawText: html.slice(0, 500) },
      ];
    }

    const days = options?.days ?? source.scrapeDays ?? 365;
    return applyDateWindow(
      {
        events,
        errors,
        structureHash,
        errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
        diagnosticContext: {
          url,
          fetchMethod: "fetchHTMLPage",
          entriesParsed: entries.length,
          eventsWithHost: entries.filter((e) => e.hostKennelCode).length,
          fallbackYear,
          fetchDurationMs,
        },
      },
      days,
    );
  }
}
