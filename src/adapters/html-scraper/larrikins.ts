import type { CheerioAPI } from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { ErrorDetails, RawEventData, ScrapeResult, SourceAdapter } from "../types";
import { todayInTimezone } from "@/lib/timezone";
import { findClockTime } from "../clock-time";
import { namedOnAfterVenue } from "../on-after-text";
import { applyDateWindow, chronoParseDate, decodeEntities, fetchHTMLPage, isPlaceholder, MS_PER_DAY, stripPlaceholder } from "../utils";

/**
 * Sydney Larrikins (Sydney South Harbour HHH "Tuesday Beers") — sydney.larrikins.org
 *
 * Their "Upcoming Larrikin Runs" page hosts a DataTables grid that is
 * **server-side rendered** — all 19 future `<tr>` rows are present in
 * the initial HTML (Chrome verified). Plain Cheerio works; no
 * browser-render required.
 *
 * Columns:
 *   td.column-1  date    DD/MM/YYYY (UK style)
 *   td.column-2  run #
 *   td.column-3  hare
 *   td.column-4  location: a suburb ("Potts Point", "Cremorne") or "TBC" (#2851)
 *
 * The home page has a panel for the next run with the start time, the meeting
 * point and the on-after (#4240, #4241); see `parseNextRunPanel`.
 */

const KENNEL_TAG = "larrikins-au";
const SOURCE_URL_DEFAULT =
  "https://sydney.larrikins.org/sydney-south-habour-hhh-tuesday-beers/upcoming-larrikin-runs/";

/**
 * Parse a UK-style "D/M/YYYY" date into "YYYY-MM-DD". Returns null on
 * junk. Exported for unit testing.
 */
export function parseLarrikinsDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (!m) return null;
  const day = Number.parseInt(m[1], 10);
  const month = Number.parseInt(m[2], 10);
  const year = Number.parseInt(m[3], 10);
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Parse a single Larrikins row into a RawEventData. Returns null when
 * the row is missing the date or run number columns. A blank or "TBC"
 * location stays undefined so it never clears a venue another source set.
 * Exported for unit testing.
 */
export function parseLarrikinsRow(
  dateCell: string,
  runCell: string,
  hareCell: string,
  sourceUrl: string,
  locationCell = "",
): RawEventData | null {
  const date = parseLarrikinsDate(dateCell);
  if (!date) return null;
  const runDigits = runCell.replace(/\D/g, "");
  if (!runDigits) return null;
  const runNumber = Number.parseInt(runDigits, 10);
  const hares = hareCell.trim() || undefined;
  const venue = locationCell.trim();
  return {
    date,
    kennelTags: [KENNEL_TAG],
    runNumber,
    hares,
    location: venue && !isPlaceholder(venue) ? venue : undefined,
    sourceUrl,
  };
}

/** What the home page's "details for next Tuesday" panel adds to one run. */
export interface NextRunPanel {
  date: string;
  startTime?: string;
  location?: string;
  /** `null` when the "On Inn" label is there but names no venue yet. */
  onAfter?: string | null;
}

/**
 * Read the next-run panel: one `<h3>` per field ("Time: 6:30pm", "Start: …",
 * "On Inn: The Mill"), with the on-after's address in an `<h3>` of its own below
 * the name. Null without a readable date, the only safe key: the panel's run
 * number has been one behind the hareline's. Exported for unit testing.
 */
export function parseNextRunPanel($: CheerioAPI): NextRunPanel | null {
  const headings = $("h3").toArray().map((el) => ({
    text: $(el).text().replaceAll(/\s+/g, " ").trim(),
    isLink: $(el).find("a").length > 0,
  }));
  const indexOf = (label: string) => headings.findIndex(({ text }) => text.toLowerCase().startsWith(`${label}:`));
  const field = (label: string) => {
    const at = indexOf(label);
    return at === -1 ? undefined : headings[at].text.slice(label.length + 1).trim();
  };

  const dateText = field("date");
  const date = dateText ? chronoParseDate(dateText, "en-GB") : null;
  if (!date) return null;

  const onInn = field("on inn");
  const below = headings[indexOf("on inn") + 1];
  const address = below && !below.isLink && isStreetLine(below.text) ? below.text : undefined;
  return {
    date,
    startTime: findClockTime(field("time") ?? "")?.time,
    location: stripPlaceholder(field("start")),
    onAfter: onInn === undefined ? undefined : namedOnAfterVenue([onInn, address].filter(Boolean).join(", ")),
  };
}

/** "58B Oxford Street, …" or "Shop 2, 12 Foo St", not "Long Lunch 2027". */
function isStreetLine(text: string): boolean {
  return /^\d/.test(text) || (text.includes(",") && !text.includes(":") && /\d/.test(text));
}

/** A panel date further than this from today is a typo in the year, not the next run. */
const PANEL_RANGE_DAYS = 60;

/**
 * Add the panel's details to the hareline row of the same date. When the panel couldn't be
 * read or its date is a typo, the next run's area ("East") is held back: it would overwrite
 * the meeting point an earlier scrape took from the panel. Exported for unit testing.
 */
export function applyNextRunPanel(events: RawEventData[], panel: NextRunPanel | null, today: string): void {
  if (!panel || Math.abs(Date.parse(panel.date) - Date.parse(today)) > PANEL_RANGE_DAYS * MS_PER_DAY) {
    const next = events.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
    if (next) next.location = undefined;
    return;
  }
  const event = events.find((e) => e.date === panel.date);
  if (!event) return;
  event.startTime = panel.startTime;
  event.location = panel.location ?? event.location;
  event.onAfter = panel.onAfter;
}

export class LarrikinsAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const url = source.url || SOURCE_URL_DEFAULT;
    // The home page is best effort: the hareline alone is a complete scrape, so one that
    // fails is reported in the diagnostics and doesn't hold up reconcile.
    const [page, home] = await Promise.all([fetchHTMLPage(url), fetchHTMLPage(new URL("/", url).href)]);
    if (!page.ok) return page.result;

    const events: RawEventData[] = [];
    const rows = page.$("table tbody tr");
    rows.each((_i, el) => {
      const $row = page.$(el);
      const dateCell = decodeEntities($row.find("td.column-1").text());
      const runCell = decodeEntities($row.find("td.column-2").text());
      const hareCell = decodeEntities($row.find("td.column-3").text());
      const locationCell = decodeEntities($row.find("td.column-4").text());
      if (!dateCell && !runCell) return;
      const event = parseLarrikinsRow(dateCell, runCell, hareCell, url, locationCell);
      if (event) events.push(event);
    });

    const panel = home.ok ? parseNextRunPanel(home.$) : null;
    applyNextRunPanel(events, panel, todayInTimezone("Australia/Sydney"));

    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    if (events.length === 0) {
      const message = "Larrikins scraper parsed 0 runs — possible DataTables format drift";
      errors.push(message);
      errorDetails.parse = [{ row: 0, error: message }];
    }

    const days = options?.days ?? source.scrapeDays ?? 180;
    return applyDateWindow(
      {
        events,
        errors,
        errorDetails: errors.length > 0 ? errorDetails : undefined,
        structureHash: page.structureHash,
        diagnosticContext: {
          fetchMethod: "html-scrape",
          rowsFound: rows.length,
          eventsParsed: events.length,
          nextRunPanel: panel?.date ?? (home.ok ? "not found" : "fetch failed"),
          fetchDurationMs: page.fetchDurationMs,
        },
      },
      days,
    );
  }
}
