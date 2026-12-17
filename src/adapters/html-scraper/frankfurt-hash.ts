/**
 * Frankfurt Hash House Harriers (FH3) Website Adapter
 *
 * Scrapes frankfurt-hash.de (Joomla + JEM — Joomla Events Manager) for hash events.
 *
 * Two pages share the same `.jem-event` <li> structure:
 *   1. /coming-runs/category/3:next-fh3-run — upcoming events
 *   2. /coming-runs/category/3?task=archive&filter_reset=1&limit=0 — full archive (1,098+ events, 2008–present)
 *
 * Config-driven multi-kennel support via kennelPatterns (regex → tag) with defaultKennelTag fallback.
 * 5 kennels share this source: FH3, FFMH3, SHITS, DOM, Bike Hash.
 */

import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";
import type { Source } from "@/generated/prisma/client";
import type {
  SourceAdapter,
  RawEventData,
  ScrapeResult,
  ErrorDetails,
  ParseError,
} from "../types";
import {
  fetchHTMLPage,
  buildDateWindow,
  decodeEntities,
  stripHtmlTags,
  validateSourceConfig,
  compilePatterns,
  type FetchHTMLResult,
} from "../utils";
import { safeFetch } from "../safe-fetch";

// ── Config shape ──

interface FrankfurtHashConfig {
  /** Full URL for the archive page */
  archiveUrl: string;
  /** [[regex, kennelTag], ...] — first match wins */
  kennelPatterns: [string, string][];
  /** Fallback kennel tag when no pattern matches */
  defaultKennelTag: string;
}

// ── Pattern matching helper ──

// "Frankfurt Fullmoon Hash re-reloaded #4" is a Full Moon run too (#3744).
const normalizeFullMoon = (title: string): string => title.replaceAll(/full-?moon/gi, "Full Moon");

function matchKennelTag(title: string, compiled: [RegExp, string][], defaultTag: string): string {
  const normalized = normalizeFullMoon(title);
  return compiled.find(([re]) => re.test(normalized))?.[1] ?? defaultTag;
}

/** "Frankfurt Hash House Harriers #2140": the main kennel's own run title. */
const FH3_RUN_TITLE_RE = /^Frankfurt Hash House Harriers\s*#\s*\d+/i;

/**
 * Whether a row is an FH3 run filed in another kennel's category. The site
 * listed FH3 #2139 and #2140 in the Full Moon archive (cat/8), whose source
 * files every row under FFMH3 (#3743). Such a row belongs to the FH3 source.
 */
export function isMisfiledFh3Run(event: RawEventData, compiled: [RegExp, string][]): boolean {
  const title = normalizeFullMoon(event.title ?? "");
  return event.kennelTags[0].toLowerCase() !== "fh3" && FH3_RUN_TITLE_RE.test(title) && !compiled.some(([re]) => re.test(title));
}

/**
 * Strip a trailing " Hare(s): <name>" / " Hare(s) - <name>" / bare " Hares:"
 * suffix from a title. The Frankfurt JEM list page appends hare names to
 * event titles (e.g. "FH3 Run #2119 Hare: Whore Durve"), but the hare name
 * is also extracted into RawEventData.hares from the same `<li>` HTML —
 * keeping it in the title is pure duplication. The trailing-only "Hares:"
 * variant (no hare name) also gets stripped so empty announcements don't
 * ship with the dangling label visible to users (#1228).
 * Returns the original title if stripping would leave nothing (defensive:
 * a malformed bare "Hare: X" passes through). See #961.
 */
export function stripHareSuffix(title: string): string {
  // Two-pass strip: first the separator-required form ("Hares: Name",
  // "Hare - Name"), then the trailing-bare-label form ("Hares:", "Hare").
  // Splitting the patterns keeps the second pass anchored to end-of-string
  // (`$`) so a mid-title token like "Hares vs Hounds" doesn't get clobbered
  // by an over-broad `\s+Hares?\s*[:-]?\s*.*$` regex. The leading `\s+`
  // requirement still prevents matching "FH3-Hare: X" with no whitespace
  // before the keyword. (#1228 + PR #1236 review)
  // Both regexes are end-anchored with single-class character runs and no
  // nested quantifiers — Sonar S5852 fires conservatively on `\s+...\s*.+$`
  // shapes but backtracking here is linear. NOSONAR markers are per-line
  // (Sonar requires them on the same line as the flagged code).
  const stripped = title
    .replace(/\s+Hares?\s*[:-]\s*.+$/i, "")  // NOSONAR S5852 — "Hares: <name>" / "Hare - <name>", linear
    .replace(/\s+Hares?\s*[:-]?\s*$/i, "")   // NOSONAR S5852 — bare trailing "Hares:" / "Hare" / "Hare -", linear
    .trim();
  return stripped || title;
}

/**
 * Generic nav-menu words that are sometimes captured by the Hares regex
 * when it runs against a full detail-page HTML (Joomla menu blocks render
 * "Hares" as a menu link followed by sibling links like "Home", "About", etc.
 * After stripHtmlTags flattens those siblings into the same line, the
 * non-greedy capture grabs the next nav word). Reject these explicitly so
 * a bogus "Home" never overwrites the real `hares` field. (#1228)
 */
const HARES_NAV_DENYLIST = /^(?:Home|About|Contact|Calendar|Members|News|Blog|Login|Logout|Menu|Search|Categories|Archive|Events?|Trail\s*News)$/i;

// ── Exported helpers (for unit testing) ──

/**
 * Parse a single JEM event <li> element into a RawEventData.
 * Returns null if required fields (date, title) are missing.
 */
export function parseJEMEvent(
  $li: cheerio.Cheerio<AnyNode>,
  $: cheerio.CheerioAPI,
  compiledPatterns: [RegExp, string][],
  defaultKennelTag: string,
  baseUrl: string,
): RawEventData | null {
  // Extract date from [itemprop="startDate"] content attribute (ISO format: "2026-03-29T14:30")
  const startDateEl = $li.find('[itemprop="startDate"]');
  const isoDateTime = startDateEl.attr("content");
  if (!isoDateTime) return null;

  const [datePart, timePart] = isoDateTime.split("T");
  if (!datePart || !/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return null;

  // startTime in HH:MM format
  const startTime = timePart && /^\d{2}:\d{2}/.test(timePart)
    ? timePart.slice(0, 5)
    : undefined;

  // "2026-12-20T19:00+01:00": an end time on the same day (#3741).
  const [endDatePart, endTimePart] = ($li.find('[itemprop="endDate"]').attr("content") ?? "").split("T");
  const endTime = endDatePart === datePart && endTimePart && /^\d{2}:\d{2}/.test(endTimePart)
    ? endTimePart.slice(0, 5)
    : undefined;

  // Extract title from .jem-event-title h4 a
  const titleLink = $li.find(".jem-event-title h4 a").first();
  const rawTitle = decodeEntities(titleLink.text()).trim();
  if (!rawTitle) return null;
  // Strip trailing " Hare(s): <name>" — Frankfurt's JEM template appends
  // hare names to the event title (e.g. "FH3 Run #2119 Hare: Whore Durve"),
  // but hares are extracted separately into RawEventData.hares below.
  // See #961.
  const title = stripHareSuffix(rawTitle);

  // Extract sourceUrl from href
  const href = titleLink.attr("href");
  const sourceUrl = href
    ? (() => { try { return new URL(href, baseUrl).toString(); } catch { return undefined; } })()
    : undefined;

  // Extract venue from .jem-event-venue a
  const venueEl = $li.find(".jem-event-venue a").first();
  const location = venueEl.length
    ? decodeEntities(venueEl.text()).trim() || undefined
    : undefined;

  // Extract run number from title: "#2114" or "Run 2114"
  const runMatch = /#(\d+)|Run\s+(\d+)/i.exec(title);
  const runNumber = runMatch
    ? Number.parseInt(runMatch[1] ?? runMatch[2], 10)
    : undefined;

  // Resolve kennel tag from title using compiled patterns
  const kennelTag = matchKennelTag(title, compiledPatterns, defaultKennelTag);

  // Some JEM templates inline event details inside the <li>; scan for "Hares: …"
  // Pass the raw HTML so block-level boundaries survive as newlines (#550).
  const hares = extractHaresFromText($li.html() ?? "");

  return {
    date: datePart,
    kennelTags: [kennelTag],    runNumber,
    title,
    location,
    startTime,
    endTime,
    sourceUrl,
    hares,
  };
}

/**
 * Find a "Hares:" line anywhere in a chunk of HTML or plain text.
 *
 * The input can be either raw HTML (from a detail page) or already-stripped
 * text (from `$li.text()`). For raw HTML we use `stripHtmlTags(.., "\n")`
 * so block-level tag boundaries survive as newlines — without that step,
 * `<h3>HARE: Cummical Nerd</h3><p>Not exactely full moon…</p>` flattens to
 * a single line and the regex's `[^\n.|]` stop no longer stops at the
 * paragraph boundary, capturing the description body as the hare name. #550.
 * Callers that pass plain text should also pre-join with `\n` between what
 * were originally block-level siblings (use the helper below).
 */
export function extractHaresFromText(text: string): string | undefined {
  const looksLikeHtml = /<[a-z][\s\S]*?>/i.test(text);
  // stripHtmlTags already decodes entities via cheerio; only the plain-text
  // branch still needs an explicit decode.
  const cleaned = looksLikeHtml
    ? stripHtmlTags(text, "\n")
    : decodeEntities(text).trim();
  // Match "Hares: <names>", "Hare: <names>", or "Hare - <names>" up to
  // newline/sentence/line break or "by". FH3 archive titles use both colon
  // and dash as the hare separator (e.g. "FH3 Run #1639: Hare - Wankula"),
  // so we accept either — kept in sync with stripHareSuffix(). See #961.
  const m = /\bHares?\s*[:-]\s*([^\n.|]+?)(?=\s*(?:[.|\n]|\bby\b|$))/i.exec(cleaned);
  if (!m) return undefined;
  const value = m[1].trim();
  if (!value) return undefined;
  // Drop nav-menu fall-throughs like "Home" / "About" — these surface when
  // the regex runs against a detail page and the Hares anchor is followed
  // by a sibling menu link in the same flattened block. (#1228)
  if (HARES_NAV_DENYLIST.test(value)) return undefined;
  return value;
}

/** Past runs this recent also get their detail page read. */
const RECENT_ENRICH_DAYS = 14;

/** Cap the number of detail-page fetches per scrape so a long upcoming list can't fan out. */
const MAX_ENRICH_PER_SCRAPE = 30;

/**
 * Narrow a JEM detail-page HTML string to its main-content subtree before
 * the Hares regex runs. Joomla detail pages bundle a global nav/menu block
 * whose flattened text can pollute the non-greedy capture group (a
 * `Hares` link followed by a `Home` link). When no recognized content
 * wrapper is present, return the original HTML so we never fail closed.
 */
function scopeToContent(html: string): string {
  const $ = cheerio.load(html);
  const main = $("main, .jem-event-content, article, .item-page").first();
  return main.length ? (main.html() ?? html) : html;
}

/**
 * Template lines every FH3 detail page carries; a description of nothing else
 * says nothing ("Hares: tba", "Hash Cash: pays for beer / drinks & snacks.").
 */
const BOILERPLATE_LINE_RE = /^(?:hares?\s*:\s*(?:tba|tbd|\?+)|hash\s?cash\s*:\s*pays for\b.*)$/i;

/** Longest description kept from a detail page. */
const MAX_DESCRIPTION_CHARS = 2000;

/**
 * The Description block of a JEM detail page (`itemprop="description"`), one
 * line per paragraph, and the first "Hash Cash: €5,-" amount in it (#3314).
 * Both undefined when the page has no Description block.
 */
export function extractFrankfurtDescription(html: string): { description?: string; cost?: string } {
  const $ = cheerio.load(html);
  const blockLines = (selector: string): string =>
    stripHtmlTags($(selector).first().html() ?? "", "\n")
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter((line) => line && !BOILERPLATE_LINE_RE.test(line))
      .join("\n");
  const eventBlock = $('.event_desc[itemprop="description"]').length
    ? '.event_desc[itemprop="description"]'
    : '[itemprop="description"]:not(.location_desc)';
  if (!$(eventBlock).length && !$('.location_desc[itemprop="description"]').length) return {};
  const text = blockLines(eventBlock);
  // The venue's own Description block holds the directions: station exit,
  // public transport, parking (#3745).
  const directions = blockLines('.location_desc[itemprop="description"]');
  const cost = /\bHash\s?cash\s*:\s*(€\s?\d+(?:[.,]\d{2}|,-)?)/i.exec(text)?.[1].replace(/\s+/g, "");
  const full = [text, directions && `Directions:\n${directions}`].filter(Boolean).join("\n\n");
  return {
    description: full ? full.slice(0, MAX_DESCRIPTION_CHARS) : undefined,
    cost,
  };
}

/**
 * Fetch the detail page of each upcoming event and enrich it in place: hares
 * when the list had none ("Hares: DOMs" in an h1/h2/h3), plus the description
 * and hash cash. Only call this for upcoming events to keep the request count
 * bounded.
 */
export async function enrichFrankfurtDetails(
  events: RawEventData[],
): Promise<{ enriched: number; errors: string[] }> {
  const errors: string[] = [];
  let enriched = 0;

  const toEnrich = events.filter((e) => e.sourceUrl).slice(0, MAX_ENRICH_PER_SCRAPE);
  if (toEnrich.length === 0) return { enriched: 0, errors: [] };

  const BATCH_SIZE = 5;
  for (let b = 0; b < toEnrich.length; b += BATCH_SIZE) {
    const batch = toEnrich.slice(b, b + BATCH_SIZE);
    const results = await Promise.allSettled(
      batch.map(async (event) => {
        const response = await safeFetch(event.sourceUrl!, {
          headers: { "User-Agent": "Mozilla/5.0 (compatible; HashTracks-Scraper)" },
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status} for ${event.sourceUrl}`);
        }
        return { html: await response.text(), event };
      }),
    );

    for (const result of results) {
      if (result.status === "rejected") {
        errors.push(String(result.reason));
        continue;
      }
      const { html, event } = result.value;
      // Scope to the main content area before regex extraction so global
      // nav/menu blocks (whose flattened text can otherwise feed words like
      // "Home" into the Hares regex's capture group) never reach
      // extractHaresFromText. Falls back to the full page when the JEM
      // template doesn't expose a recognized content wrapper. (#1228)
      const hares = event.hares ? undefined : extractHaresFromText(scopeToContent(html));
      const { description, cost } = extractFrankfurtDescription(html);
      if (hares) event.hares = hares;
      if (description) event.description = description;
      if (cost) event.cost = cost;
      if (hares || description || cost) enriched++;
    }
  }

  return { enriched, errors };
}

interface JEMEventList {
  events: RawEventData[];
  /** Rows of events whose date isn't set yet. */
  openDateRows: number;
  /** Positions (from 1) of the rows that should have given an event but didn't. */
  unreadRows: number[];
  /** FH3 runs listed in another kennel's category, left to the FH3 source. */
  misfiledRows: number;
}

const emptyList = (): JEMEventList => ({ events: [], openDateRows: 0, unreadRows: [], misfiledRows: 0 });

/**
 * Whether JEM itself says the event has no date yet. Category pages list those
 * too, with words ("Open date") where the date goes.
 */
function isOpenDateRow($li: cheerio.Cheerio<AnyNode>): boolean {
  const shownDate = $li.find(".jem_date-1").first().text().trim();
  return shownDate !== "" && !/\d/.test(shownDate);
}

/** Read a page of JEM events (both upcoming and archive pages share this structure). */
function readJEMEventList(
  $: cheerio.CheerioAPI,
  compiledPatterns: [RegExp, string][],
  defaultKennelTag: string,
  baseUrl: string,
): JEMEventList {
  const list = emptyList();

  $("li.jem-event").each((i, el) => {
    const $li = $(el);
    const event = parseJEMEvent($li, $, compiledPatterns, defaultKennelTag, baseUrl);
    if (event && isMisfiledFh3Run(event, compiledPatterns)) list.misfiledRows++;
    else if (event) list.events.push(event);
    else if (isOpenDateRow($li)) list.openDateRows++;
    // JEM's optional month headings share the row class.
    else if ($li.find(".row-month").length === 0) list.unreadRows.push(i + 1);
  });

  return list;
}

/** Parse a page of JEM events into an array of RawEventData. */
export function parseJEMEventList(
  html: string,
  compiledPatterns: [RegExp, string][],
  defaultKennelTag: string,
  baseUrl: string,
): RawEventData[] {
  return readJEMEventList(cheerio.load(html), compiledPatterns, defaultKennelTag, baseUrl).events;
}

/**
 * Why the events read from a page aren't all it lists, or null when they are.
 * JEM prints its empty list in the row markup, as one plain
 * `<li class="jem-event">Currently, no events are available.</li>` (the Full Moon
 * category, March to May 2026). Told apart by shape, so a change of site
 * language doesn't matter; a digit means it's a run whose markup changed.
 */
function unreadableListReason($: cheerio.CheerioAPI, unreadRows: number[]): string | null {
  const rows = $("li.jem-event");
  if (rows.length === 0) return "no event list found";
  if (rows.length === 1 && rows.find("a, [itemprop]").length === 0 && !/\d/.test(rows.text())) return null;
  if (unreadRows.length === 0) return null;
  const positions = unreadRows.map((n) => `row ${n}`).join(", ");
  return `could not read ${unreadRows.length} of its ${rows.length} event rows (${positions})`;
}

// ── Page fetch processing helper ──

function processPageFetch(
  page: FetchHTMLResult,
  section: string,
  compiledPatterns: [RegExp, string][],
  defaultTag: string,
  baseUrl: string,
  errors: string[],
  errorDetails: ErrorDetails,
  parseErrors: ParseError[],
): JEMEventList {
  if (!page.ok) {
    errors.push(...page.result.errors);
    if (page.result.errorDetails?.fetch) {
      errorDetails.fetch = [
        ...(errorDetails.fetch ?? []),
        ...page.result.errorDetails.fetch,
      ];
    }
    return emptyList();
  }

  try {
    return readJEMEventList(page.$, compiledPatterns, defaultTag, baseUrl);
  } catch (err) {
    const msg = `${section} parse error: ${err instanceof Error ? err.message : String(err)}`;
    errors.push(msg);
    parseErrors.push({ row: 0, section: section.toLowerCase(), error: msg });
    return emptyList();
  }
}

// ── Adapter class ──

export class FrankfurtHashAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const config = validateSourceConfig<FrankfurtHashConfig>(
      source.config,
      "FrankfurtHashAdapter",
      { kennelPatterns: "array", defaultKennelTag: "string", archiveUrl: "string" },
    );

    const baseUrl = source.url
      ? (() => { try { return new URL(source.url).origin; } catch { return "https://frankfurt-hash.de"; } })()
      : "https://frankfurt-hash.de";

    // Compile kennel patterns once (same approach as PhoenixHHHAdapter)
    const patternStrings = config.kennelPatterns.map(([p]) => p);
    const compiledRegexes = compilePatterns(patternStrings, "i");
    const compiledPatterns: [RegExp, string][] = compiledRegexes.map((re, i) => [
      re,
      config.kennelPatterns[i][1],
    ]);
    const { minDate, maxDate } = buildDateWindow(options?.days);
    const isInWindow = (e: RawEventData) => {
      const eventDate = new Date(e.date + "T12:00:00Z");
      return eventDate >= minDate && eventDate <= maxDate;
    };

    const allErrors: string[] = [];
    const errorDetails: ErrorDetails = {};
    const parseErrors: ParseError[] = [];

    // Fetch upcoming + archive in parallel
    const [upcomingPage, archivePage] = await Promise.all([
      fetchHTMLPage(source.url),
      fetchHTMLPage(config.archiveUrl),
    ]);

    const upcoming = processPageFetch(
      upcomingPage, "Upcoming", compiledPatterns, config.defaultKennelTag,
      baseUrl, allErrors, errorDetails, parseErrors,
    );
    // The archive rows keep the scrape non-empty, so nothing else would notice
    // an upcoming page that stopped parsing (#3134). Reconcile would cancel the
    // runs behind lost rows as soon as one other row still reads.
    if (upcomingPage.ok) {
      const reason = unreadableListReason(upcomingPage.$, upcoming.unreadRows);
      if (reason) {
        const msg = `Upcoming page: ${reason} (${source.url})`;
        allErrors.push(msg);
        parseErrors.push({ row: 0, section: "upcoming", error: msg });
      }
    }
    const archive = processPageFetch(
      archivePage, "Archive", compiledPatterns, config.defaultKennelTag,
      baseUrl, allErrors, errorDetails, parseErrors,
    );

    // Combine and dedup — upcoming events win for same date+title
    const upcomingKeys = new Set(
      upcoming.events.map((e) => `${e.date}|${e.title}`),
    );
    const dedupedArchive = archive.events.filter(
      (e) => !upcomingKeys.has(`${e.date}|${e.title}`),
    );

    const allEvents = [...upcoming.events, ...dedupedArchive];

    // Filter by date window
    const filteredEvents = allEvents.filter(isInWindow);

    // Enrich upcoming events from their detail pages (hares, description, hash cash). Best-effort — failures
    // are logged but never block the scrape, and the call is capped at MAX_ENRICH_PER_SCRAPE.
    // Runs of the last two weeks too: the archive lists a run as soon as it
    // has happened, before anyone looks it up (#3314: #2151, #2153).
    const upcomingUrls = new Set(
      upcoming.events.map((e) => e.sourceUrl).filter((u): u is string => !!u),
    );
    const recentCutoff = new Date(Date.now() - RECENT_ENRICH_DAYS * 86_400_000).toISOString().slice(0, 10);
    const upcomingInWindow = filteredEvents.filter(
      (e) => e.sourceUrl && (upcomingUrls.has(e.sourceUrl) || e.date >= recentCutoff),
    );
    if (upcomingInWindow.length > 0) {
      const enrichResult = await enrichFrankfurtDetails(upcomingInWindow);
      if (enrichResult.errors.length > 0) {
        console.warn("[frankfurt-hash] enrichment errors:", enrichResult.errors.slice(0, 3));
      }
    }

    if (parseErrors.length > 0) {
      errorDetails.parse = parseErrors;
    }

    return {
      events: filteredEvents,
      errors: allErrors,
      structureHash: upcomingPage.ok ? upcomingPage.structureHash : undefined,
      errorDetails: Object.keys(errorDetails).length > 0 ? errorDetails : undefined,
      diagnosticContext: {
        upcomingEventsParsed: upcoming.events.length,
        upcomingOpenDateRows: upcoming.openDateRows,
        archiveEventsParsed: archive.events.length,
        archiveDeduped: archive.events.length - dedupedArchive.length,
        misfiledFh3Rows: upcoming.misfiledRows + archive.misfiledRows,
        eventsAfterWindow: filteredEvents.length,
      },
    };
  }
}
