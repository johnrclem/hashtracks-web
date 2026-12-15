/**
 * Calgary H3 Upcoming Runs Scraper (Events Manager HTML)
 *
 * Scrapes https://home.onon.org/events (the unfiltered Events Manager
 * listing — /upcumming-runs is "Hash"-category-only and drops TGIF/social
 * events, see #895) which uses the WordPress Events Manager plugin. Event
 * items have CSS classes:
 *   .em-event.em-item — event container
 *   .em-item-title a — event title + link
 *   .em-event-date — date string (e.g., "April 2, 2026")
 *   .em-event-time — time range (e.g., "7:00 pm - 10:00 pm")
 *   .em-event-location — venue name
 *
 * Note: Events Manager loads events via AJAX, so this adapter uses
 * fetchBrowserRenderedPage() to get the fully rendered HTML.
 *
 * kennelTags: ["ch3-ab"]
 */

import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult } from "../types";
import {
  fetchBrowserRenderedPage,
  chronoParseDate,
  parse12HourTime,
  stripPlaceholder,
  buildDateWindow,
  CTA_EMBEDDED_PATTERNS,
} from "../utils";
import { splitCalledOff } from "../cancelled-run";

const DEFAULT_START_TIME = "19:00";
const OPEN_HARE_SLOT_RE = /\bcould hare\b/i;
const KENNEL_TAG = "ch3-ab";

/**
 * Extract run number from a title like "#2455 - 5'r Run" or "Bad Thursday Hash".
 * Returns the number or undefined if no leading # pattern.
 */
export function parseCalgaryRunNumber(title: string): number | undefined {
  const match = /^#(\d+)/.exec(title.trim());
  return match ? Number.parseInt(match[1], 10) : undefined;
}

/**
 * Extract clean title from a Calgary event title.
 * Strips the "#NNNN - " prefix if present, EXCEPT when the source title is a
 * bare "#NNNN -" / "#NNNN –" / "#NNNN —" (TBA placeholder with nothing after
 * the dash). Stripping that to empty would let the merge pipeline synthesize
 * a generic "Calgary H3 Trail #N", erasing the TBA marker. Preserve the raw
 * trimmed title verbatim instead so the source's TBA shape survives. See #896.
 */
export function parseCalgaryTitle(title: string): string {
  const trimmed = title.trim();
  const stripped = trimmed.replace(/^#\d+\s*[-–—]\s*/, "").trim();
  return stripped || trimmed;
}

/**
 * Hare names from the listing's attendees line. An open slot ("You could hare this
 * run!") is `null`, so a hare who dropped out is cleared; no line is `undefined`.
 */
export function parseCalgaryHares(text: string | undefined): string | null | undefined {
  const hares = text?.replace(/\s+/g, " ").trim();
  if (!hares) return undefined;
  if (OPEN_HARE_SLOT_RE.test(hares) || CTA_EMBEDDED_PATTERNS.some((re) => re.test(hares))) return null;
  return hares;
}

/**
 * Extract start time from a time range string like "7:00 pm - 10:00 pm".
 * Takes the first time only.
 */
export function parseCalgaryTime(timeText: string): string {
  return parse12HourTime(timeText) ?? DEFAULT_START_TIME;
}

/**
 * Calgary H3 Upcoming Runs Adapter (Events Manager HTML)
 *
 * Fetches the upcoming runs page via browser rendering (Events Manager
 * loads content via AJAX) and extracts events from the rendered HTML.
 */
export class CalgaryH3HomeAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const url = source.url || "https://home.onon.org/events";

    const page = await fetchBrowserRenderedPage(url, {
      waitFor: ".em-event.em-item",
      timeout: 15000,
    });
    if (!page.ok) return page.result;

    const { $, structureHash, fetchDurationMs } = page;

    const days = options?.days ?? source.scrapeDays ?? 90;
    const { minDate, maxDate } = buildDateWindow(days);

    const rows: RawEventData[] = [];
    const errors: string[] = [];

    const eventItems = $(".em-event.em-item");

    eventItems.each((_i, el) => {
      try {
        const $el = $(el);

        // Title and source URL
        const titleLink = $el.find(".em-item-title a");
        const rawTitle = titleLink.text().trim();
        const sourceUrl = titleLink.attr("href") || undefined;

        if (!rawTitle) return;

        // Run number and clean title
        const runNumber = parseCalgaryRunNumber(rawTitle);
        const title = parseCalgaryTitle(rawTitle);

        // Date
        const dateText = $el.find(".em-event-date").text().trim();
        const dateStr = chronoParseDate(dateText, "en-US");
        if (!dateStr) {
          errors.push(`Could not parse date: "${dateText}" for "${rawTitle}"`);
          return;
        }

        // Date window filter
        const eventDate = new Date(dateStr + "T12:00:00Z");
        if (eventDate < minDate || eventDate > maxDate) return;

        // Time
        const timeText = $el.find(".em-event-time").text().trim();
        const startTime = timeText ? parseCalgaryTime(timeText) : DEFAULT_START_TIME;

        // Location
        const location = stripPlaceholder($el.find(".em-event-location").text().trim());

        // #3232: the hare sits in the attendees meta line (an "em-icon-attendees"
        // icon, then "<div>Pyro</div>").
        const hares = parseCalgaryHares($el.find(".em-icon-attendees").first().parent().text());

        rows.push({
          date: dateStr,
          kennelTags: [KENNEL_TAG],
          runNumber,
          title: title || undefined,
          location,
          startTime,
          hares,
          sourceUrl,
        });
      } catch (err) {
        errors.push(`Parse error: ${err}`);
      }
    });

    // Calgary calls a run off in its title: "*CANCELLED* – COGS – …".
    const { events, cancelledRuns } = splitCalledOff(rows, { ownPage: true });
    return {
      events,
      cancelledRuns,
      errors,
      structureHash,
      diagnosticContext: {
        fetchMethod: "browser-render",
        eventItemsFound: eventItems.length,
        eventsParsed: events.length,
        fetchDurationMs,
      },
    };
  }
}
