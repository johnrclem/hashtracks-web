/**
 * Amsterdam Hash House Harriers (AH3) Website Adapter
 *
 * Scrapes ah3.nl for hash events from two pages:
 *   1. /nextrun/   — upcoming events
 *   2. /previous/  — historical/past events
 *
 * Each event sits between consecutive `<hr>` elements inside `.entry-content`.
 * Within each section:
 *   - The run name is the first line. Older markup put it in
 *     `<p id="NNNN">Title</p>` (id is usually the run number but can be a
 *     placeholder like "1" for special events)
 *   - "Run № NNNN by Hare Name" line carries the authoritative run number
 *     and optional hare(s). Not every event has this line (special events
 *     like pub crawls omit it).
 *   - "Saturday 19 December at 14:45h" line — date + time. Until October 2026
 *     it read "Saturday 04 April, 2026 at 14:45 hrs"; both forms are parsed.
 *   - Bold venue name followed by an address line — location
 *   - Free-text paragraphs between the header and `___good_to_know` — description
 *
 * Deduplication: upcoming events take priority over previous events when
 * the same run number appears in both.
 */

import * as cheerio from "cheerio";
import type { Cheerio } from "cheerio";
import type { AnyNode } from "domhandler";
import type { Source } from "@/generated/prisma/client";
import type {
  SourceAdapter,
  RawEventData,
  ScrapeResult,
  ErrorDetails,
  ParseError,
} from "../types";
import { hasAnyErrors } from "../types";
import { fetchHTMLPage, decodeEntities, stripHtmlTags, filterEventsByWindow, chronoParseDate, parse12HourTime, normalizeHaresField, WEEKDAY_NAMES } from "../utils";
import { inferUpcomingDate } from "../year-inference";
import { onAfterFromPatterns } from "../on-after-text";

// ── Constants ──

const KENNEL_TAG = "ah3-nl";

/** IDs below this threshold on `<p id="N">` elements are WordPress
 *  placeholders (e.g. id="1" for special events), not real run numbers. */
const MIN_VALID_RUN_NUMBER = 100;

/** The site cuts street addresses off at this many characters. */
const SITE_ADDRESS_LIMIT = 30;

// ── Regex patterns ──

/** Match run number and optional hare(s): "Run № 1476 by War 'n Piece & MiaB" */
const RUN_NUMBER_RE = /Run\s*[№#]\s*(\d{4,5})\s*(?:by\s+(.+))?/i;

/** Match date + time: "Saturday 19 December at 14:45h", "Saturday 04 April, 2026 at 14:45 hrs" */
const DATE_TIME_RE =
  /(\w{3,6}day)\s+(\d{1,2}\s+\w+(?:,?\s+\d{4})?)\s+at\s+(\d{1,2}):(\d{2})\s*h(?:rs)?\b/i;

/** Block metadata marker — everything after this is structured metadata
 *  (Bag Drop, BeerMeister, Hash Cash, On After) not event description. */
const GOOD_TO_KNOW_RE = /___good_to_know/i;

/** Imminent-run teaser banner prefix ("We Have A Run Tomorrow – …") that the
 *  editors prepend to the next run's name. Stripped so the event keeps its real
 *  title rather than the banner (#2311). */
const TEASER_BANNER_RE = /^We Have A Run\b[^–—\-]*[–—-]\s*/i;

/** Heading the site puts on a run that has no hare yet, in place of a name. */
const HARE_WANTED_RE = /^Are you the hare\b/i;

/**
 * The on-after line of a run: "• On After at Brouwerij Wispe", "On-after: The Duke of Oz." (#4314).
 * "On After, food" names no venue.
 */
const ON_AFTER_PATTERNS = [/^[\s•–-]*On[ -]After(?:\s*:|\s+at\b)\s*(.*?)\.?$/im, /^[\s•–-]*On[ -]After\b()/im];

/** A complete Dutch postcode: "1077 XS" */
const POSTCODE_RE = /\d{4}\s*[A-Z]{2}/;

/** Resolve the date line to YYYY-MM-DD, or null when the date can't be trusted. */
function resolveRunDate(weekday: string, dateText: string, now: Date): string | null {
  const parsed = chronoParseDate(dateText, "en-US", now, { requireCertainDate: true });
  if (!parsed || /\d{4}$/.test(dateText)) return parsed;
  const [, month, day] = parsed.split("-").map(Number);
  return inferUpcomingDate(day, month, WEEKDAY_NAMES[weekday.toUpperCase()], now);
}

/**
 * Street address from the line under the venue, which carries the Map button.
 * Without a full postcode, the last part of an address that reaches the site's
 * limit is a fragment ("Stationsplein, Amsterdam, 1382").
 */
function parseAddressLine(line: string): string | undefined {
  const hasPostcode = POSTCODE_RE.test(line);
  if (!hasPostcode && !/\bMap$/.test(line)) return undefined;
  const address = line.replace(/Map$/, "").trim();
  const isCutOff = !hasPostcode && address.length >= SITE_ADDRESS_LIMIT - 1; // - 1: a trailing space is trimmed
  return address.replace(isCutOff ? /,[^,]*$/ : /,$/, "") || undefined;
}

/**
 * The run-name heading line of a block: the first pre-date line that is neither
 * the "Run №" line nor a "by <hares>" line. Used when the page omits the
 * `<p id="NNNN">` title element (current ah3.nl markup), so the title comes
 * from the same block as the run number rather than a sibling banner (#2311).
 */
function pickHeadingTitle(preDateLines: string[]): string | undefined {
  for (const l of preDateLines) {
    if (/^Run\s*[№#]/i.test(l)) continue;
    if (/^by\s+/i.test(l)) continue;
    if (l.length < 3) continue;
    return l;
  }
  return undefined;
}

// ── Exported helpers (for unit testing) ──

/**
 * Parse a single `<hr>`-delimited section of the .entry-content into
 * RawEventData. Returns null if the section lacks a valid date. Uses the
 * `<p[id]>` element for the title and the `id` attribute as a fallback
 * run number when the "Run №" line is absent. `now` anchors year-less dates.
 */
export function parseEventSection(
  $section: Cheerio<AnyNode>,
  $: cheerio.CheerioAPI,
  sourceUrl: string,
  now: Date = new Date(),
): RawEventData | null {
  // ── Title from <p id="NNNN"> ──
  // find() only matches descendants; filter() matches the top-level nodes
  // themselves. We need both: the real HTML wraps events in a <div> (so
  // find works), but test fixtures may have <p id> as a direct sibling
  // (so filter is the fallback).
  let titleP = $section.find("p[id]").first();
  if (titleP.length === 0) titleP = $section.filter("p[id]").first();
  // Current markup only has empty `<p id>` anchors, and they belong to the NEXT
  // run: ignore both their text and their id (#3134).
  const title = decodeEntities(titleP.text()).trim() || undefined;
  const pId = title ? titleP.attr("id") : undefined;

  // ── Convert section HTML to text with block-boundary newlines ──
  // $section is a cheerio collection of sibling nodes (text + elements).
  // .html() only returns the first node's innerHTML; we need the full
  // outer HTML of every node in the collection.
  const sectionHtml = $section.toArray().map((n) => $.html(n)).join("");
  const text = stripHtmlTags(sectionHtml, "\n").replaceAll("\u00a0", " ");

  // Split into lines once; the extractors below are line-anchored. A teaser and
  // the next run can share one <hr> block, so the first DATE_TIME line marks the
  // end of THIS event's header — everything the parser binds to it (run number,
  // hares, title heading) lives at or above that line (#2311).
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const dateLineIdx = lines.findIndex((l) => DATE_TIME_RE.test(l));
  const dtMatch = DATE_TIME_RE.exec(lines[dateLineIdx] ?? "");
  if (!dtMatch) return null;

  // ── Run number + hares from the "Run №" line that PRECEDES this block's
  // date. Scoping to the pre-date lines stops a teaser block (its own date +
  // venue but NO "Run №") from borrowing the next block's run number + hares
  // out of the over-collected section text (#2311).
  const preDateLines = lines.slice(0, dateLineIdx);
  const runMatch = RUN_NUMBER_RE.exec(preDateLines.join("\n"));
  let runNumber: number | undefined;
  let hares: string | undefined;
  if (runMatch) {
    runNumber = parseInt(runMatch[1], 10);
    if (runMatch[2]) {
      const hareTrimmed = runMatch[2].trim();
      if (!/Click if you want to hare/i.test(hareTrimmed)) {
        hares = hareTrimmed;
      }
    }
  }

  // Fallback: use the <p id="NNNN"> id as run number when Run № is absent
  // (special events). Skip placeholder ids like "1".
  if (runNumber == null && pId) {
    const parsed = parseInt(pId, 10);
    if (Number.isFinite(parsed) && parsed >= MIN_VALID_RUN_NUMBER) {
      runNumber = parsed;
    }
  }

  // ── Date + time ──
  const [, weekday, dateText, hours, minutes] = dtMatch;
  const date = resolveRunDate(weekday, dateText, now);
  if (!date) return null;
  const startTime = `${hours.padStart(2, "0")}:${minutes}`;

  // ── Location: first bold text after the date line ──
  let location: string | undefined;
  const venueLine = lines[dateLineIdx + 1];
  if (venueLine && !venueLine.endsWith("Map") && !venueLine.includes("Let us know")) {
    // "Leiden Somewhere" → "Leiden"; a bare "somewhere" is no venue at all.
    location = venueLine.replace(/\bsomewhere$/i, "").trim() || undefined;
  }
  const locationStreet = parseAddressLine(lines[dateLineIdx + 2] ?? "");

  // ── Description: text between the event header and ___good_to_know ──
  // Start scanning from dateLineIdx + 1 (after the date line) and filter
  // out structural lines (venue, address, WhatsApp, buttons, images).
  // Description is whatever free-text paragraphs remain before the
  // ___good_to_know marker. The +3 hard-coded offset from the prior
  // version was too aggressive — it skipped the description start when
  // the address line was absent.
  const goodToKnowIdx = lines.findIndex((l) => GOOD_TO_KNOW_RE.test(l));
  const descStartIdx = dateLineIdx + 1;
  // Bound the description at the next block boundary too — the next run's
  // "Run №" or date line — so an over-collected section doesn't fold the
  // following events' prose into this one's description (#2311). The next run's
  // HEADING sits one line ABOVE its "Run №" line, so also stop at `nextRunIdx
  // - 1` to keep that heading ("Bubbles & Beers") out of this description
  // (CodeRabbit review).
  const nextRunIdx = lines.findIndex((l, i) => i > descStartIdx && RUN_NUMBER_RE.test(l));
  const nextRunHeadingIdx = nextRunIdx > descStartIdx ? nextRunIdx - 1 : -1;
  const nextDateIdx = lines.findIndex((l, i) => i > descStartIdx && DATE_TIME_RE.test(l));
  const bounds = [goodToKnowIdx, nextRunHeadingIdx, nextRunIdx, nextDateIdx].filter(
    (x) => x > descStartIdx,
  );
  const descEndIdx = bounds.length > 0 ? Math.min(...bounds) : lines.length;
  const descLines = lines.slice(descStartIdx, descEndIdx).filter((l) => {
    // Skip venue name (already captured as location)
    if (location && l === venueLine) return false;
    // Skip address line (already captured as locationStreet)
    if (/^\d{4}\s*[A-Z]{2}/.test(l)) return false;
    if (locationStreet && l.includes(locationStreet)) return false;
    // Skip plus-codes (e.g. "9M5R+65, Amsterdam, 1077 XS")
    if (/^[A-Z0-9]{4}\+[A-Z0-9]+/.test(l)) return false;
    // Skip non-description noise
    if (/^Let us know/i.test(l)) return false;
    if (/^WhatsApp(?: Harrier Central)?$/i.test(l)) return false;
    if (/^get Harrier Central\b/i.test(l)) return false;
    if (/^RSVP$/i.test(l)) return false;
    if (/^Map$/i.test(l)) return false;
    if (/^Contact\b/i.test(l)) return false;
    if (/^somewhere$/i.test(l)) return false;
    if (/^–\s*$/.test(l)) return false;
    if (l.length < 3) return false;
    return true;
  });
  // The run's own lines end where the next run in the same block starts.
  const nextRun = [nextRunHeadingIdx, nextRunIdx, nextDateIdx].filter((x) => x > descStartIdx);
  const ownLines = lines.slice(descStartIdx, nextRun.length > 0 ? Math.min(...nextRun) : lines.length);
  const onAfter = onAfterFromPatterns(ownLines.join("\n"), ON_AFTER_PATTERNS);
  const descText = descLines.join("\n").trim();
  const description = descText.length > 5 ? descText : undefined;

  // ── Build event title ──
  // Prefer the <p id> title (legacy markup); fall back to the block's heading
  // line (current markup leaves <p id> empty). Strip the imminent-run teaser
  // banner so the title is the run name, not "We Have A Run Tomorrow – …" (#2311).
  const rawTitle = title ?? pickHeadingTitle(preDateLines);
  const isHareWanted = runNumber != null && HARE_WANTED_RE.test(rawTitle ?? "");
  const cleanTitle = rawTitle && !isHareWanted
    ? rawTitle.replace(TEASER_BANNER_RE, "").trim() || rawTitle
    : undefined;
  const eventTitle = [runNumber && `AH3 #${runNumber}`, cleanTitle].filter(Boolean).join(" — ");

  if (!eventTitle) return null;

  return {
    date,
    kennelTags: [KENNEL_TAG],
    title: eventTitle,
    runNumber,
    hares,
    location,
    locationStreet,
    startTime,
    onAfter,
    description,
    // One link per run, never the bare page. After the run its /previous/ tile
    // has a new link, and merge swaps the old one out only if no other row still
    // carries it (`detectSourceUrlMove`). The page has an anchor per run number;
    // for a run without one the date just keeps the link unique.
    sourceUrl: `${sourceUrl}#${runNumber ?? date}`,
  };
}

/**
 * Extract all events from a page's DOM by splitting on `<hr>` elements.
 * Each `<hr>` marks the boundary between events in the .entry-content.
 * A block that is clearly a run but can't be read is reported, never skipped.
 */
export function extractEventsFromDOM(
  $: cheerio.CheerioAPI,
  sourceUrl: string,
  now: Date = new Date(),
): { events: RawEventData[]; errors: ParseError[] } {
  const events: RawEventData[] = [];
  const errors: ParseError[] = [];
  const content = $(".entry-content");
  if (content.length === 0) return { events, errors };

  // Remove <style> blocks that leak CSS rules into .text()
  content.find("style").remove();

  // Split the HTML, not the DOM: the page never closes a run's <div>s, so in
  // the DOM each run is nested inside the one above it.
  const blocks = (content.html() ?? "").split(/<hr\b[^>]*>/i);

  for (const [row, block] of blocks.entries()) {
    try {
      const $block = cheerio.load(block);
      const event = parseEventSection($block("body"), $block, sourceUrl, now);
      if (event) {
        events.push(event);
        continue;
      }
      const text = stripHtmlTags(block);
      if (RUN_NUMBER_RE.test(text) || DATE_TIME_RE.test(text)) {
        // No rawText: it would send the block to AI recovery, which would guess
        // the date that was just rejected.
        errors.push({ row, error: `Can't read the run "${text.slice(0, 160)}"` });
      }
    } catch (err) {
      // Include the section's HTML in the error so the AI parse-recovery
      // pipeline can attempt re-extraction from the raw source material.
      errors.push({ row, error: String(err), rawText: block.slice(0, 2000) });
    }
  }

  return { events, errors };
}

/**
 * Parse a date from the /previous/ gallery tile format:
 *   "Saturday, Apr 4th, 2026 2:45PM"
 * Strips ordinal suffixes then delegates to chronoParseDate + parse12HourTime.
 */
export function parseGalleryDate(text: string): { date: string; startTime?: string } | null {
  const cleaned = text.replace(/(\d+)(?:st|nd|rd|th)/gi, "$1");
  const date = chronoParseDate(cleaned);
  if (!date) return null;
  return { date, startTime: parse12HourTime(cleaned) };
}

/**
 * Extract events from the /previous/ page's Harrier Central gallery grid.
 * Each event is an `<a class="harrier-gallery-tile-link">` with structured
 * `<p><strong>Label:</strong> Value</p>` fields inside.
 */
export function extractEventsFromGallery(
  $: cheerio.CheerioAPI,
  sourceUrl: string,
): { events: RawEventData[]; errors: ParseError[] } {
  const events: RawEventData[] = [];
  const errors: ParseError[] = [];

  $(".harrier-gallery-tile-link").each(function (i) {
    try {
      const $tile = $(this);

      // Title from <h3> or image alt
      const title = $tile.find("h3").first().text().trim()
        || $tile.find("img").first().attr("alt")?.trim()
        || undefined;

      // Parse labeled fields from <p><strong>Label:</strong> text</p>
      const fields = new Map<string, string>();
      $tile.find("p").each(function () {
        const label = $(this).find("strong").first().text().replace(/:$/, "").trim().toLowerCase();
        if (!label) return;
        // Get text after the <strong> — clone the <p>, remove the <strong>, take remaining text
        const $p = $(this).clone();
        $p.find("strong").first().remove();
        const value = decodeEntities($p.text()).trim();
        if (value) fields.set(label, value);
      });

      // Treat missing required fields as structured parse errors instead of
      // silent drops — a silent drop from a successful scrape can drive
      // reconciliation to cancel canonical events it didn't see.
      if (!title) {
        errors.push({ row: i, error: "Missing title", rawText: $tile.text().slice(0, 500) });
        return;
      }
      const dateText = fields.get("date");
      if (!dateText) {
        errors.push({ row: i, error: `Missing date for "${title}"`, rawText: $tile.text().slice(0, 500) });
        return;
      }
      const dateParsed = parseGalleryDate(dateText);
      if (!dateParsed) {
        errors.push({ row: i, error: `Unparseable date: "${dateText}"`, rawText: $tile.text().slice(0, 500) });
        return;
      }

      const location = fields.get("location") || undefined;
      const hares = normalizeHaresField(fields.get("hares"));
      const descRaw = fields.get("description") || undefined;
      const description = descRaw
        ? stripHtmlTags(decodeEntities(descRaw)).trim() || undefined
        : undefined;

      // The tile's own /rundetail page is a 404 for every run, so link to this
      // page. The event id keeps the link unique per run, which merge needs.
      const eventId = new URL($tile.attr("href") ?? "", sourceUrl).searchParams.get("publiceventid");

      events.push({
        date: dateParsed.date,
        kennelTags: [KENNEL_TAG],
        title,
        hares,
        location,
        description,
        startTime: dateParsed.startTime,
        sourceUrl: `${sourceUrl}#${eventId ?? dateParsed.date}`,
      });
    } catch (err) {
      errors.push({ row: i, error: String(err), rawText: $(this).text().slice(0, 500) });
    }
  });

  return { events, errors };
}

// ── Adapter class ──

export class AH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const upcomingUrl = source.url || "https://ah3.nl/nextrun/";
    const days = options?.days ?? source.scrapeDays ?? 365;
    const config = (source.config ?? {}) as Record<string, unknown>;
    const previousUrl =
      (config.previousUrl as string) ??
      // Anchored + plural-aware so a legacy `/nextruns/` URL also derives
      // `/previous/` (an unanchored `/nextrun\/?/` would leave the stray `s`
      // → `/previous/s/`). Only the trailing segment is rewritten.
      upcomingUrl.replace(/nextruns?\/?$/, "previous/");

    const allEvents: RawEventData[] = [];
    const allErrors: string[] = [];
    const errorDetails: ErrorDetails = {};
    const seenRunNumbers = new Set<number>();
    let totalFetchMs = 0;

    // ── 1. Fetch upcoming page ──
    const upcoming = await fetchHTMLPage(upcomingUrl);
    if (!upcoming.ok) return upcoming.result;

    const structureHash = upcoming.structureHash;
    totalFetchMs += upcoming.fetchDurationMs;

    const { events: upcomingEvents, errors: upcomingErrors } = extractEventsFromDOM(
      upcoming.$,
      upcomingUrl,
    );

    for (const ev of upcomingEvents) {
      allEvents.push(ev);
      if (ev.runNumber) seenRunNumbers.add(ev.runNumber);
    }
    if (upcomingErrors.length > 0) {
      (errorDetails.parse ??= []).push(
        ...upcomingErrors.map((e) => ({ ...e, section: "upcoming" })),
      );
    }
    // The /previous/ tiles alone make a scrape look healthy, and reconcile then
    // cancels every stored upcoming run. Only an entry in errors[] stops it (#3134).
    // The prefix is deliberate: scrape.ts clears errors that start with an
    // AI-recovered parse error, and a recovered run would have a guessed year.
    allErrors.push(...upcomingErrors.map((e) => `Upcoming page: ${e.error}`));
    if (upcomingEvents.length === 0 && upcomingErrors.length === 0) {
      allErrors.push(`Upcoming page: no upcoming runs found at ${upcomingUrl}`);
    }

    // ── 2. Fetch previous page ──
    // The /previous/ page uses a Harrier Central gallery grid (not <hr> sections),
    // so we use the gallery parser instead of the DOM-based <hr> splitter.
    const previous = await fetchHTMLPage(previousUrl);
    if (previous.ok) {
      totalFetchMs += previous.fetchDurationMs;

      // Detect which parser to use: gallery grid vs <hr> sections
      const hasGallery = previous.$(".harrier-gallery-tile-link").length > 0;
      const { events: previousEvents, errors: previousErrors } = hasGallery
        ? extractEventsFromGallery(previous.$, previousUrl)
        : extractEventsFromDOM(previous.$, previousUrl);

      for (const ev of previousEvents) {
        if (ev.runNumber && seenRunNumbers.has(ev.runNumber)) continue;
        allEvents.push(ev);
        if (ev.runNumber) seenRunNumbers.add(ev.runNumber);
      }
      if (previousErrors.length > 0) {
        (errorDetails.parse ??= []).push(
          ...previousErrors.map((e) => ({ ...e, section: "previous" })),
        );
      }
    } else {
      allErrors.push(`Previous page fetch failed: ${previous.result.errors[0]}`);
    }

    // ── 3. Filter by date window ──
    const filtered = filterEventsByWindow(allEvents, days);

    const hasErrors = hasAnyErrors(errorDetails);

    return {
      events: filtered,
      errors: allErrors,
      structureHash,
      errorDetails: hasErrors ? errorDetails : undefined,
      diagnosticContext: {
        upcomingEvents: upcomingEvents.length,
        previousEvents: allEvents.length - upcomingEvents.length,
        totalBeforeFilter: allEvents.length,
        totalAfterFilter: filtered.length,
        fetchDurationMs: totalFetchMs,
      },
    };
  }
}
