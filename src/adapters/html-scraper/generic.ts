/**
 * Generic HTML Scraper Adapter
 *
 * Config-driven HTML event extraction using CSS selectors.
 * Eliminates the need for custom adapter code per hash site.
 *
 * Config shape is stored in Source.config as JSON. The registry routes
 * HTML_SCRAPER sources here when config has containerSelector + rowSelector.
 */

import type { Source } from "@/generated/prisma/client";
import type {
  SourceAdapter,
  RawEventData,
  ScrapeResult,
  ErrorDetails,
  CancelledRun,
} from "../types";
import { toCancelledRun } from "../cancelled-run";
import { hasAnyErrors } from "../types";
import {
  chronoParseDate,
  compilePatterns,
  fetchHTMLPage,
  parse12HourTime,
  validateSourceConfig,
} from "../utils";
import { HARE_PII_RES } from "../hare-pii";
import type { CheerioAPI, Cheerio } from "cheerio";
import type { AnyNode } from "domhandler";

// Re-export client-safe types + guard so existing importers of this file
// still resolve them from here. Client components should import directly
// from `./generic-types` to avoid pulling in the server-side fetch stack.
export {
  isGenericHtmlConfig,
  type DateLocale,
  type GenericHtmlColumns,
  type GenericHtmlConfig,
} from "./generic-types";
import type { GenericHtmlConfig } from "./generic-types";

/**
 * Extract text content from a row element using a CSS selector.
 * Returns trimmed text, or undefined if empty/not found.
 */
function extractText(
  $: CheerioAPI,
  $row: Cheerio<AnyNode>,
  selector: string | undefined,
): string | undefined {
  if (!selector) return undefined;
  const text = $row.find(selector).text().trim();
  return text || undefined;
}

/**
 * Extract href attribute from the first matching <a> within a row element.
 * Returns the href string, or undefined if not found.
 */
function extractHref(
  $: CheerioAPI,
  $row: Cheerio<AnyNode>,
  selector: string | undefined,
): string | undefined {
  if (!selector) return undefined;
  const el = $row.find(selector);
  // If the selector points to an <a>, use its href; otherwise find <a> within
  const href = el.is("a") ? el.attr("href") : el.find("a").first().attr("href");
  return href || undefined;
}

/** Filters CTA/placeholder values from hares column (e.g., "Sign Up!", "TBD", "Volunteer"). */
const CTA_HARES_RE = /^(?:tbd|tba|tbc|n\/a|sign[\s\u00A0]*up!?|volunteer|needed|required)$/i;

/** UK postcode pattern for location truncation. */
const UK_POSTCODE_RE = /([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})/i;

/** A run's own start time typed into the location cell: "Noon start", "7:00pm start", "7.30 pm start". */
const LOCATION_START_RE = /\b(noon|midday|\d{1,2}(?:[:.]\d{2})?\s*[ap]\.?m\.?)\s+start\b/i;

/** "HH:MM" from a "… start" phrase in the location cell, or undefined. Exported for unit testing. */
export function startTimeFromLocationText(text: string | undefined): string | undefined {
  const m = text ? LOCATION_START_RE.exec(text) : null;
  if (!m) return undefined;
  if (/^(noon|midday)$/i.test(m[1])) return "12:00";
  // "7.30pm" → "7:30pm"; "7 p.m." → "7:00 pm" (parse12HourTime needs the minutes).
  const time = m[1].replace(/(\d)\.(\d)/, "$1:$2").replaceAll(".", "");
  return parse12HourTime(time.includes(":") ? time : time.replace(/^(\d+)/, "$1:00"));
}

/** Patterns compiled once per fetch; parseEventRow compiles them itself when called alone (tests). */
export interface GenericRowPatterns {
  omit?: RegExp[];
  titleStrip?: RegExp[];
}

/** UK phone numbers, which the shared patterns don't all cover. */
// eslint-disable-next-line -- security/detect-unsafe-regex (Codacy's ESLint plugin, not loaded locally): the separator class and \d can't match the same character, so the repeat is linear
const UK_PHONE_RE = /(?<![\dA-Za-z])\(?0\d(?:[ ().-]*\d){8,9}(?!\d)/g;

/** The notes that follow the marker comment in the venue cell, plus the grid reference. */
function extractDirections(
  $: CheerioAPI,
  $row: Cheerio<AnyNode>,
  selector: string | undefined,
  { afterComment, skipSelector, gridRefSelector }: NonNullable<GenericHtmlConfig["directions"]>,
): string | null {
  const nodes = selector ? $row.find(selector).contents().toArray() : [];
  const isMarker = (node: AnyNode) => node.type === "comment" && node.data.trim() === afterComment;
  const start = nodes.findIndex(isMarker);
  let notes = "";
  if (start >= 0) {
    const rest = nodes.slice(start + 1);
    const end = rest.findIndex(isMarker);
    notes = rest
      .slice(0, end < 0 ? undefined : end)
      .filter((node) => !(skipSelector && $(node).is(skipSelector)))
      .map((node) => (skipSelector ? $(node).clone().find(skipSelector).remove().end() : $(node)).text())
      .join(" ");
  }
  // Collapse first: a non-breaking space or line break must not hide a number.
  notes = [...HARE_PII_RES, UK_PHONE_RE]
    .reduce((text, re) => text.replace(re, ""), notes.replaceAll(/\s+/g, " "))
    .replaceAll(/\s+/g, " ")
    .trim();
  const gridRef = extractText($, $row, gridRefSelector);
  return [notes, gridRef && `OS ref: ${gridRef}`].filter(Boolean).join(" ") || null;
}

const SIX_MONTHS_MS = 6 * 30 * 24 * 60 * 60 * 1000;

const DAY_MS = 86_400_000;

/**
 * Resolve a `YYYY-MM-DD` cutoff `days` from now. `direction` is `-1` for a
 * past cutoff (maxPastDays) or `1` for a future cutoff (maxFutureDays).
 * Returns undefined when the bound is not configured.
 */
function resolveCutoff(
  days: number | null | undefined,
  direction: 1 | -1,
): string | undefined {
  if (days == null) return undefined;
  return new Date(Date.now() + direction * days * DAY_MS).toISOString().split("T")[0];
}

/** True when `date` (YYYY-MM-DD) falls outside the optional [past, future] window. */
function isOutsideDateWindow(
  date: string,
  pastCutoff: string | undefined,
  futureCutoff: string | undefined,
): boolean {
  if (pastCutoff && date < pastCutoff) return true;
  if (futureCutoff && date > futureCutoff) return true;
  return false;
}

/**
 * Fix year-resolution errors caused by `forwardDate: true` on year-less dates.
 * Uses run-number ordering as a monotonicity constraint: if ascending run numbers
 * have a backward date jump >6 months, the earlier date's year is decremented.
 * Exported for unit testing.
 */
export function fixYearMonotonicity(events: RawEventData[]): RawEventData[] {
  // Need at least 2 events with run numbers
  const withRun = events.filter(e => e.runNumber != null && e.date);
  if (withRun.length < 2) return events;

  // Check run numbers are monotonically non-decreasing
  for (let i = 1; i < withRun.length; i++) {
    if (withRun[i].runNumber! < withRun[i - 1].runNumber!) return events;
  }

  // Build index of events with run numbers for backward walk
  const runIndices = events
    .map((e, i) => (e.runNumber != null && e.date ? i : -1))
    .filter(i => i >= 0);

  const result = events.map(e => ({ ...e }));

  // Walk backward: trust last event, fix earlier ones
  for (let ri = runIndices.length - 2; ri >= 0; ri--) {
    const cur = runIndices[ri];
    const next = runIndices[ri + 1];
    const curDate = new Date(result[cur].date + "T12:00:00Z");
    const nextDate = new Date(result[next].date + "T12:00:00Z");

    if (curDate.getTime() - nextDate.getTime() > SIX_MONTHS_MS) {
      curDate.setUTCFullYear(curDate.getUTCFullYear() - 1);
      result[cur].date = curDate.toISOString().slice(0, 10);
    }
  }

  return result;
}

/**
 * Parse a single row element into RawEventData using the column config.
 * Exported for unit testing.
 *
 * `omitPatterns` is the compiled form of `config.locationOmitIfMatches` —
 * the adapter hoists compilation outside the row loop. When undefined, the
 * row parser compiles inline (slower but convenient for tests).
 */
export function parseEventRow(
  $: CheerioAPI,
  $row: Cheerio<AnyNode>,
  config: GenericHtmlConfig,
  sourceUrl: string,
  patterns: GenericRowPatterns = {},
): RawEventData | null {
  const { columns, defaultKennelTag, dateLocale = "en-US" } = config;

  // Date is required
  const dateText = extractText($, $row, columns.date);
  if (!dateText) return null;

  const date = chronoParseDate(dateText, dateLocale, undefined, { forwardDate: config.forwardDate });
  if (!date) return null;

  // Extract optional fields
  const kennelTag = extractText($, $row, columns.kennelTag) || defaultKennelTag;
  if (config.skipKennelTags?.some((t) => t.toLowerCase() === kennelTag.toLowerCase())) return null;
  const title = cleanTitle(
    extractText($, $row, columns.title),
    patterns.titleStrip ?? compilePatterns(config.titleStripPatterns ?? [], "i"),
  );
  const rawLocation = extractText($, $row, columns.location);
  const rawHares = extractText($, $row, columns.hares);
  const hares = rawHares && !CTA_HARES_RE.test(rawHares) ? rawHares : undefined;
  let location: string | null | undefined = rawLocation;
  // UK postcode truncation: strip driving directions after postcode
  if (config.locationTruncateAfter === "uk-postcode" && location) {
    const postcodeMatch = UK_POSTCODE_RE.exec(location);
    if (postcodeMatch) {
      location = location.slice(0, postcodeMatch.index! + postcodeMatch[0].length).trim();
    } else if (config.locationRequiresPostcode) {
      // No postcode → the cell is theme/day-name/CTA text rather than a
      // geocodable venue (e.g. BOGS col 3 "T.B.A. World Orienteering Day",
      // "World Brain Day Hare wanted" — #1259). Real venues on these sources
      // always carry a UK postcode, so clear it. `null` = explicit clear so a
      // previously-stored venue is overwritten, not preserved.
      location = null;
    }
  }
  // Drop placeholder/CTA location strings (e.g., "T.B.A.", "Contact X to set this run")
  if (location) {
    const omit = patterns.omit ?? compilePatterns(config.locationOmitIfMatches ?? [], "i");
    if (omit.length) {
      const trimmed = location.trim();
      if (omit.some((re) => re.test(trimmed))) {
        // The source says there is no venue ("T.B.A."): `null` clears a stored
        // one, where `undefined` would keep it on the page (#3866).
        location = null;
      }
    }
  }
  const locationUrl = extractHref($, $row, columns.locationUrl) ?? extractHref($, $row, columns.location);
  const sourceEventUrl = extractHref($, $row, columns.sourceUrl);

  // Run number: extract digits
  const runNumberText = extractText($, $row, columns.runNumber);
  const runDigits = runNumberText?.replaceAll(/\D/g, "");
  let runNumber: number | undefined;
  if (runDigits) {
    const parsed = Number.parseInt(runDigits, 10);
    // Sanity cap: real hash run numbers are < 100000; larger values are
    // date strings or other text that leaked into the run-number column
    runNumber = parsed > 0 && parsed < 100000 ? parsed : undefined;
  }

  const startTime = rowStartTime(extractText($, $row, columns.startTime), rawLocation, kennelTag, config);

  return {
    date,
    kennelTags: [kennelTag],    title,
    hares,
    location,
    locationUrl,
    startTime,
    runNumber,
    sourceUrl: sourceEventUrl || sourceUrl,
    ...(config.directions && {
      description: extractDirections($, $row, columns.location, config.directions),
    }),
  };
}

/** Title cell text with the configured strip patterns removed; undefined when nothing is left. */
function cleanTitle(title: string | undefined, strip: RegExp[]): string | undefined {
  if (!title || strip.length === 0) return title;
  const cleaned = strip.reduce((t, re) => t.replace(re, " "), title).replaceAll(/\s+/g, " ").trim();
  return cleaned || undefined;
}

/**
 * Start time for a row: the time column, else (with `startTimeFromLocation`) a
 * "… start" phrase in the location cell, else the per-kennel or single default.
 * Per-kennel map (bristolhash legend "BRIS=11am, GREY=7pm, BOGS=7:15pm") wins
 * over the single defaultStartTime when the row's kennelTag matches.
 */
function rowStartTime(
  timeText: string | undefined,
  locationText: string | undefined,
  kennelTag: string,
  config: GenericHtmlConfig,
): string | undefined {
  if (timeText) {
    const parsed = parse12HourTime(timeText);
    if (parsed) return parsed;
    if (/^\d{2}:\d{2}$/.test(timeText)) {
      const [h, m] = timeText.split(":").map(Number);
      if (h >= 0 && h <= 23 && m >= 0 && m <= 59) return timeText;
    }
  }
  const fromLocation = config.startTimeFromLocation ? startTimeFromLocationText(locationText) : undefined;
  return fromLocation ?? config.defaultStartTimeByKennel?.[kennelTag] ?? config.defaultStartTime;
}

/** Whether the row's location cell says the run is off ("No hash this week."). */
function isCancelledRow(
  $: CheerioAPI,
  $row: Cheerio<AnyNode>,
  config: GenericHtmlConfig,
  cancelPatterns: RegExp[],
): boolean {
  if (cancelPatterns.length === 0) return false;
  const text = extractText($, $row, config.columns.location);
  return !!text && cancelPatterns.some((re) => re.test(text));
}

/**
 * Generic HTML Scraper — config-driven event extraction.
 *
 * Uses CSS selectors from Source.config to find event containers,
 * iterate rows, and extract fields. No custom code per site.
 */
export class GenericHtmlAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    _options?: { days?: number },
  ): Promise<ScrapeResult> {
    const config = validateSourceConfig<GenericHtmlConfig>(
      source.config,
      "GenericHtmlAdapter",
      {
        containerSelector: "string",
        rowSelector: "string",
        columns: "object",
      },
    );

    const sourceUrl = source.url || "";
    const page = await fetchHTMLPage(sourceUrl);
    if (!page.ok) return page.result;
    const { $, structureHash, fetchDurationMs } = page;

    let events: RawEventData[] = [];
    const cancelledRuns: CancelledRun[] = [];
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};

    // Find rows within container
    const container = $(config.containerSelector);
    const rows = container.length > 0
      ? container.find(config.rowSelector)
      : $(config.rowSelector); // fallback: try rowSelector directly

    // Pre-compute optional date-window cutoffs. maxFutureDays bounds a short
    // rolling hareline so a stale source's future-dated rows (e.g. last year's
    // December table still served in June, which year-less parsing resolves to
    // this December) can't be inserted as phantom future runs — GenericHtmlAdapter
    // has no implicit future window. See #1533.
    const pastCutoff = resolveCutoff(config.maxPastDays, -1);
    const futureCutoff = resolveCutoff(config.maxFutureDays, 1);

    let lastRunNumber: number | undefined;
    let stopParsing = false;

    // Compile location-omit regexes once per fetch (large hareline pages can
    // exceed several hundred rows; per-row compile would be wasted work).
    const rowPatterns: GenericRowPatterns = {
      omit: compilePatterns(config.locationOmitIfMatches ?? [], "i"),
      titleStrip: compilePatterns(config.titleStripPatterns ?? [], "i"),
    };
    const cancelPatterns = compilePatterns(config.cancelledIfMatches ?? [], "i");

    rows.each((i, el) => {
      if (stopParsing) return;
      try {
        const event = parseEventRow($, $(el), config, sourceUrl, rowPatterns);
        if (event) {
          // Skip events outside the configured [past, future] date window
          if (isOutsideDateWindow(event.date, pastCutoff, futureCutoff)) return;
          // A row that says the run is off: reported, never listed as a run. The row
          // keeps only its date, so reconcile matches it to the kennel's one run that day.
          if (isCancelledRow($, $(el), config, cancelPatterns)) {
            cancelledRuns.push(toCancelledRun(event, { ownPage: false, onlyRunThatDay: true }));
            return;
          }
          // Stop when run numbers decrease (e.g., Cape Fear receding hareline)
          if (config.stopWhenRunNumberDecreases && event.runNumber != null) {
            if (lastRunNumber != null && event.runNumber < lastRunNumber) {
              stopParsing = true;
              return;
            }
            lastRunNumber = event.runNumber;
          }
          events.push(event);
        }
        // Silently skip rows that don't parse (headers, empty rows, etc.)
      } catch (err) {
        errors.push(`Error parsing row ${i}: ${err}`);
        errorDetails.parse = [
          ...(errorDetails.parse ?? []),
          {
            row: i,
            section: "generic",
            error: String(err),
            rawText: $(el).text().trim().slice(0, 2000),
          },
        ];
      }
    });

    // Fix year-resolution errors from forwardDate before returning
    if (config.forwardDate) {
      events = fixYearMonotonicity(events).filter(
        e => !isOutsideDateWindow(e.date, pastCutoff, futureCutoff),
      );
    }

    const hasErrors = hasAnyErrors(errorDetails);

    return {
      events,
      ...(cancelledRuns.length > 0 && { cancelledRuns }),
      errors,
      structureHash,
      errorDetails: hasErrors ? errorDetails : undefined,
      diagnosticContext: {
        containerFound: container.length > 0,
        rowsFound: rows.length,
        eventsParsed: events.length,
        cancelledRows: cancelledRuns.length,
        fetchDurationMs,
      },
    };
  }
}
