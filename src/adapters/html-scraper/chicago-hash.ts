import type { Cheerio, CheerioAPI } from "cheerio";
import type { AnyNode } from "domhandler";
import type { Source } from "@/generated/prisma/client";
import type {
  SourceAdapter,
  RawEventData,
  ScrapeResult,
} from "../types";
import { chronoParseDate, extractHashRunNumber, googleMapsSearchUrl, isPlaceholder, WEEKDAY_NAMES } from "../utils";
import { labelValueAsTitle } from "../labelled-title";
export { parseRunNumber, parseTimeString } from "./chicago-shared";
import { parseTimeString, fetchWordPressBlogEvents } from "./chicago-shared";

const mapsUrl = googleMapsSearchUrl;

/**
 * Parse a date from text using chrono-node.
 * Handles: "February 15, 2026", "Feb 15, 2026"
 * Requires an explicit 4-digit year in the text.
 */
export function parseDateFromText(text: string): string | null {
  if (!/\b\d{4}\b/.test(text)) return null;
  return chronoParseDate(text, "en-US");
}

// Strip leading dash/bullet artifacts (#1467 — CH3 Memorial Day post used
// `<strong>Hares –</strong>` and `Hares: -` formats that leaked the
// separator into the captured value). Safe for all CH3 fields: no
// legitimate value starts with a hyphen, dash, or bullet character.
const LEADING_BULLET_RE = /^[\s\-–—•*]+/;

// Label set + terminator inlined as regex literals to avoid Codacy's
// `security/detect-non-literal-regexp` / `security-node/non-literal-reg-expr`
// findings on `new RegExp(<expression>)` — these only fire on the constructor
// form. The terminator recognizes both `:` and dash separators so a dash-
// separated Hares value can't overrun into a subsequent dash-separated label
// (codex review follow-up). A value ends at its line (#3306): the posts put
// each label on its own `<br>` line, and an empty "Event:" must not run on
// into the "From the hare:" line below it.
// S5852 false-positive — the `\s*` adjacent to a literal-alternation lookahead
// is flagged by Sonar's ReDoS heuristic, but the engine doesn't backtrack
// into a non-capturing lookahead anchored to a finite label set. Inputs come
// from a small WordPress excerpt (<2KB), not user-supplied text.
const CH3_VENUE_RE = /(?:Venue|Where):[ \t]*([^\n]+?)(?=(?:Venue|Hares?|Event|Hash Cash|Transit|Shag Wagon|When|Where|Time)\s*[:–—\-]|$)/im; // NOSONAR S5852
const CH3_HARES_RE = /Hares?\s*[:–—\-][ \t]*([^\n]+?)(?=(?:Venue|Hares?|Event|Hash Cash|Transit|Shag Wagon|When|Where|Time)\s*[:–—\-]|$)/im; // NOSONAR S5852
const CH3_CASH_RE = /Hash Cash:[ \t]*([^\n]+?)(?=(?:Venue|Hares?|Event|Hash Cash|Transit|Shag Wagon|When|Where|Time)\s*[:–—\-]|$)/im; // NOSONAR S5852
const CH3_EVENT_RE = /Event:[ \t]*([^\n]+?)(?=(?:Venue|Hares?|Event|Hash Cash|Transit|Shag Wagon|When|Where|Time)\s*[:–—\-]|$)/im; // NOSONAR S5852
const CH3_TIME_RE = /(?:When|Time):[ \t]*([^\n]+?)(?=(?:Venue|Hares?|Event|Hash Cash|Transit|Shag Wagon|When|Where|Time)\s*[:–—\-]|$)/im; // NOSONAR S5852

function cleanFieldValue(raw: string): string | undefined {
  const cleaned = raw.trim().replace(/\s+/g, " ").replace(LEADING_BULLET_RE, "").trim();
  return cleaned || undefined;
}

/**
 * Parse the body content of a CH3 WordPress post to extract labeled fields.
 * Fields are delimited by labels like "Venue:", "Hare:", "Hash Cash:", etc.
 * Each value ends at its line; within a line, run-together labels are split by
 * lookahead.
 */
export function parseBodyFields(bodyText: string): {
  hares?: string;
  location?: string;
  hashCash?: string;
  eventName?: string;
  startTime?: string;
} {
  const result: {
    hares?: string;
    location?: string;
    hashCash?: string;
    eventName?: string;
    startTime?: string;
  } = {};

  const venueMatch = CH3_VENUE_RE.exec(bodyText);
  if (venueMatch) result.location = cleanFieldValue(venueMatch[1]);

  // `Hares –` (no colon) is accepted alongside `Hares:` — Memorial Day post
  // shape (#1467). `cleanFieldValue` strips any residual leading bullet.
  const hareMatch = CH3_HARES_RE.exec(bodyText);
  if (hareMatch) result.hares = cleanFieldValue(hareMatch[1]);

  const cashMatch = CH3_CASH_RE.exec(bodyText);
  if (cashMatch) result.hashCash = cleanFieldValue(cashMatch[1]);

  const eventMatch = CH3_EVENT_RE.exec(bodyText);
  if (eventMatch) result.eventName = cleanFieldValue(eventMatch[1]);

  const timeMatch = CH3_TIME_RE.exec(bodyText);
  if (timeMatch) {
    const parsed = parseTimeString(timeMatch[1].trim());
    if (parsed) result.startTime = parsed;
  }

  return result;
}

// The run's own date line: "Sunday, December 6, 2026 2:00 PM" (#3306). The
// WordPress post dates are set by hand to order the front page (a 2026 run
// sits in a post dated 2019), so they never date a run. Posts without one
// ("Welcome!", "*** PAST EVENTS ***", the Anthrax page) are not runs.
const RUN_DATE_LINE_RE = /^(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day,?\s+[a-z]+\.?\s+\d{1,2},?\s+\d{4}\b/i;

const BLOCK_ELEMENTS = "p, div, li, h1, h2, h3, h4, h5, h6";

/** The article body as lines: one per block element and per `<br>`. */
function contentLines($: CheerioAPI, $article: Cheerio<AnyNode>): string[] {
  const $body = $article.find(".entry-content, .post-content, .entry-summary").first().clone();
  $body.find("br").replaceWith("\n");
  $body.find(BLOCK_ELEMENTS).each((_i, el) => {
    $(el).append("\n");
  });
  return $body.text().split("\n").map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** Whether the date line's weekday ("Sunday, …") falls on `date` (YYYY-MM-DD).
 *  A copied post can keep last year's year: "Sunday, October 11, 2025" was a Saturday. */
function weekdayMatches(dateText: string, date: string): boolean {
  const weekday = dateText.slice(0, dateText.search(/[\s,]/)).toUpperCase();
  return WEEKDAY_NAMES[weekday] === new Date(`${date}T12:00:00Z`).getUTCDay();
}

/** The run's date and its whole date line, when the first date line's weekday agrees with its date. */
function findRunDate(lines: string[]): { date: string; dateLine: string } | undefined {
  for (const line of lines) {
    const dateText = RUN_DATE_LINE_RE.exec(line)?.[0];
    if (!dateText) continue;
    const date = parseDateFromText(dateText);
    return date && weekdayMatches(dateText, date) ? { date, dateLine: line } : undefined;
  }
  return undefined;
}

/**
 * Parse a single WordPress article element into RawEventData. Returns null
 * for anything that is not a dated run post: no title, no run date line, a
 * date line whose weekday disagrees with its date, or neither a run number
 * in the heading nor a Hare / Venue line in the body.
 */
export function parseArticle(
  $: CheerioAPI,
  $article: Cheerio<AnyNode>,
  baseUrl: string,
): RawEventData | null {
  // Title: look for entry-title heading with link
  const titleEl = $article.find(".entry-title a, .entry-title, h2 a, h2").first();
  const titleText = titleEl.text().trim();
  if (!titleText) return null;

  const lines = contentLines($, $article);
  const runDate = findRunDate(lines);
  if (!runDate) return null;
  const { date, dateLine } = runDate;

  // Source URL from title link or article permalink
  const titleHref = titleEl.attr("href") ?? titleEl.find("a").attr("href");
  const sourceUrl = titleHref
    ? new URL(titleHref, baseUrl).toString()
    : baseUrl;

  // Parse body content for labeled fields, one line per paragraph or <br>
  const fields = parseBodyFields(lines.join("\n"));

  // A dated post with a Hare or Venue line is a run even when its heading lost
  // the "#N" ("CH3 2630"); "Welcome!" and the Anthrax page have neither.
  const runNumber = extractHashRunNumber(titleText);
  if (runNumber === undefined && fields.hares === undefined && fields.location === undefined) return null;

  // Look for Google Maps links in the article
  let locationUrl: string | undefined;
  $article.find("a[href]").each((_i, el) => {
    const href = $(el).attr("href") ?? "";
    if (/maps\./i.test(href) || /google\.\w+\/maps/i.test(href)) {
      locationUrl = href;
      return false; // break
    }
  });
  if (!locationUrl && fields.location) {
    locationUrl = mapsUrl(fields.location);
  }

  // Build description from supplementary fields
  const descParts: string[] = [];
  if (fields.eventName) descParts.push(fields.eventName);
  if (fields.hashCash) descParts.push(`Hash Cash: ${fields.hashCash}`);
  const description = descParts.length > 0 ? descParts.join(". ") : undefined;

  // A run post's heading is only "CH3 #2623"; its name is the "Event:" line,
  // read by the same rule as the Chicagoland calendar so the two sources agree
  // on the title. No name leaves the title to the calendar (or to merge's
  // "Chicago H3 Trail #N").
  const title = fields.eventName ? labelValueAsTitle(fields.eventName) : undefined;

  return {
    date,
    kennelTags: ["ch3"],
    runNumber,
    title,
    // "Hare: Hare needed – Please consider volunteering!" is an open slot.
    hares: fields.hares && !isPlaceholder(fields.hares) ? fields.hares : undefined,
    location: fields.location,
    locationUrl,
    startTime: parseTimeString(dateLine) ?? fields.startTime,
    sourceUrl,
    description,
  };
}

// Stands in for a post that is not a run (no run number in its heading, and no
// dated body with a Hare or Venue line). The shared page loop reports a null as
// a parse error, so such posts come back as this marker and fetch() drops them,
// listing their headings in diagnosticContext.skippedPosts. A numbered post that
// fails to parse stays a null: a parse error, never a silent skip.
const NOT_A_RUN: RawEventData = Object.freeze({ date: "", kennelTags: [] });

/**
 * Chicago Hash (CH3) WordPress Blog Scraper
 *
 * Scrapes chicagohash.org for hash run details. The site is a WordPress blog
 * where each run is posted as an <article> with structured labels in the body
 * (Venue, Hare, Event, Hash Cash, Transit, Shag Wagon). The run date comes from
 * the body's date line, never the post date (#3306); posts that are not runs
 * are skipped.
 * Supports pagination via WordPress /page/N/ URLs.
 */
export class ChicagoHashAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    _options?: { days?: number },
  ): Promise<ScrapeResult> {
    const skippedPosts: string[] = [];
    const result = await fetchWordPressBlogEvents(
      source,
      ($, $article, baseUrl) => {
        const event = parseArticle($, $article, baseUrl);
        if (event) return event;
        const heading = $article.find(".entry-title, h2").first().text().trim();
        if (extractHashRunNumber(heading) !== undefined) return null;
        skippedPosts.push(heading.slice(0, 80));
        return NOT_A_RUN;
      },
      "https://chicagohash.org/",
    );
    const events = result.events.filter((event) => event !== NOT_A_RUN);
    return {
      ...result,
      events,
      // Always present, so a first-page fetch error still reports what was skipped.
      diagnosticContext: { ...result.diagnosticContext, eventsParsed: events.length, skippedPosts },
    };
  }
}
