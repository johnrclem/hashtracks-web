/**
 * Christchurch H3 (New Zealand) homepage adapter: https://christchurchhash.net.nz/
 *
 * The page announces the next run in a paragraph of its own and lists the ones
 * after it in the "Receding Hareline" table. The next run leaves the table when it
 * moves into the paragraph, and only the paragraph gives a start time (#4146):
 *
 *   Run Number: 2667 / Date: 28th December / Time: 3 p.m. / Hare: 007 /
 *   Location: 89 Loburn Kowai Rd
 *
 *   Run # | Date: | Hare:         | Address:
 *   2668  | 5/1   | Dogs Bollocks | Carpark on the corner of … / On on at …
 *
 * The table keeps the selectors, day limits and placeholder list of the source's
 * GenericHtml config. Dates have no year: the nearest one is used and the day
 * limits drop what is left of an old table (#1533).
 */

import type { Cheerio, CheerioAPI } from "cheerio";
import type { AnyNode } from "domhandler";
import type { Source } from "@/generated/prisma/client";
import type { ErrorDetails, RawEventData, ScrapeResult, SourceAdapter } from "../types";
import { hasAnyErrors } from "../types";
import { findClockTime } from "../clock-time";
import { cleanOnAfterText } from "../on-after-text";
import {
  chronoParseDate,
  compilePatterns,
  fetchHTMLPage,
  MS_PER_DAY,
  normalizeHaresField,
  overlayKnownFields,
  stripPlaceholder,
  validateSourceConfig,
} from "../utils";
import { parseEventRow, type GenericHtmlConfig } from "./generic";

const NEXT_RUN_LABEL = "Run Number:";
/** What a hare cell holds when the club typed the occasion there: "Christmas Run", "Winter Camp". */
const OCCASION_RE = /^[^,/&]+\s(?:run|camp)$/i;
/** The second line of a venue cell: "On on at 4 Utah Place". */
const ON_ON_AT_RE = /^on[- ]on\s+(?:at|@)\s+/i;

/** The lines of an element, split where the page breaks them. */
function linesOf($: CheerioAPI, el: Cheerio<AnyNode>): string[] {
  const copy = el.clone();
  copy.find("script, style").remove();
  copy.find("br").replaceWith("\n");
  return copy
    .text()
    .split("\n")
    .map((line) => line.replaceAll(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** Hare cell → hares, plus a start time ("007 3pm start") or an occasion ("Christmas Run") typed there. */
export function parseHareCell(cell: string): Pick<RawEventData, "hares" | "startTime" | "title"> {
  const text = stripPlaceholder(cell);
  if (!text) return {};
  // #3438: `null` clears an occasion stored as the hare by an earlier scrape.
  if (OCCASION_RE.test(text)) return { hares: null, title: text };
  const time = findClockTime(text);
  if (!time) return { hares: normalizeHaresField(text) };
  const names = `${text.slice(0, time.start)} ${text.slice(time.end).replace(/^\s*start\b/i, "")}`;
  return { hares: normalizeHaresField(names.replaceAll(/\s+/g, " ")), startTime: time.time };
}

/** Venue cell lines → the venue, and the on-after the club adds on a line of its own. */
export function parseVenueLines(lines: readonly string[]): Pick<RawEventData, "location" | "onAfter"> {
  const onOn = lines.find((line) => ON_ON_AT_RE.test(line));
  const venue = lines.filter((line) => line !== onOn).join(", ");
  const onAfter = cleanOnAfterText(onOn?.replace(ON_ON_AT_RE, ""));
  return { location: stripPlaceholder(venue), ...(onAfter && { onAfter }) };
}

/**
 * The paragraph that announces the next run, or null when the page has none.
 * Throws when it names a run but no readable date: the run is then on no list,
 * and a scrape without it must not count as a complete one.
 */
export function parseNextRun($: CheerioAPI, config: GenericHtmlConfig, sourceUrl: string): RawEventData | null {
  const paragraph = $("p")
    .filter((_, el) => $(el).text().includes(NEXT_RUN_LABEL))
    .first();
  if (paragraph.length === 0) return null;

  const lines = linesOf($, paragraph);
  const valueOf = (label: string) =>
    stripPlaceholder(lines.find((l) => l.toLowerCase().startsWith(label))?.slice(label.length));
  const runNumber = Number.parseInt(valueOf("run number:") ?? "", 10) || undefined;
  const dateText = valueOf("date:");
  if (!runNumber && !dateText) return null;
  const date = dateText && chronoParseDate(dateText, config.dateLocale);
  if (!date) throw new Error(`next run #${runNumber}: unreadable date "${dateText ?? ""}"`);

  const hareCell = parseHareCell(valueOf("hare:") ?? "");
  const ownTime = findClockTime(valueOf("time:") ?? "")?.time;
  return {
    date,
    kennelTags: [config.defaultKennelTag],
    runNumber,
    ...hareCell,
    ...parseVenueLines([valueOf("location:") ?? ""]),
    startTime: ownTime ?? hareCell.startTime ?? config.defaultStartTime,
    sourceUrl,
  };
}

/** One row of the hareline table; null for the header and rows without a date. */
export function parseTableRow(
  $: CheerioAPI,
  row: Cheerio<AnyNode>,
  config: GenericHtmlConfig,
  sourceUrl: string,
  omit: RegExp[],
): RawEventData | null {
  const event = parseEventRow($, row, config, sourceUrl, { omit });
  if (!event) return null;
  const hareCell = parseHareCell(event.hares ?? "");
  const venue = parseVenueLines(linesOf($, row.find(config.columns.location ?? "")));
  return {
    ...event,
    ...hareCell,
    startTime: hareCell.startTime ?? event.startTime,
    // `null` means the shared parser read a placeholder ("TBA"), which has to stay a clear.
    ...(event.location !== null && venue),
  };
}

export class ChristchurchH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const config = validateSourceConfig<GenericHtmlConfig>(source.config, "ChristchurchH3Adapter", {
      containerSelector: "string",
      rowSelector: "string",
      columns: "object",
    });
    const sourceUrl = source.url;
    const page = await fetchHTMLPage(sourceUrl);
    if (!page.ok) return page.result;
    const { $, structureHash, fetchDurationMs } = page;

    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    const byDate = new Map<string, RawEventData>();
    const read = (row: number, section: string, parse: () => RawEventData | null, rawText: string) => {
      try {
        const event = parse();
        if (!event) return;
        // The paragraph is read last: it is the newer word on a run the table still has.
        const listed = byDate.get(event.date);
        byDate.set(event.date, listed ? overlayKnownFields(listed, event) : event);
      } catch (err) {
        errors.push(`${section}: ${err}`);
        (errorDetails.parse ??= []).push({ row, section, error: String(err), rawText: rawText.slice(0, 500) });
      }
    };

    const omit = compilePatterns(config.locationOmitIfMatches ?? [], "i");
    const rows = $(config.containerSelector).find(config.rowSelector);
    rows.each((i, el) => {
      read(i, "hareline", () => parseTableRow($, $(el), config, sourceUrl, omit), $(el).text());
    });
    read(rows.length, "next run", () => parseNextRun($, config, sourceUrl), $("p").text());

    const days = options?.days ?? source.scrapeDays ?? 365;
    const now = Date.now();
    const from = isoDay(now - Math.min(config.maxPastDays ?? days, days) * MS_PER_DAY);
    const to = isoDay(now + Math.min(config.maxFutureDays ?? days, days) * MS_PER_DAY);
    const events = [...byDate.values()].filter((e) => e.date >= from && e.date <= to);

    return {
      events,
      errors,
      structureHash,
      errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
      diagnosticContext: {
        rowsFound: rows.length,
        eventsParsed: events.length,
        outsideWindow: byDate.size - events.length,
        fetchDurationMs,
      },
    };
  }
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}
