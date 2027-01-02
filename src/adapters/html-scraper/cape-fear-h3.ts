import * as cheerio from "cheerio";
import type { CheerioAPI } from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, ErrorDetails, PaginationOutcome } from "../types";
import { hasAnyErrors } from "../types";
import { safeFetch } from "../safe-fetch";
import { chronoParseDate, parse12HourTime, decodeEntities, isPlaceholder, buildDateWindow, normalizeHaresField, MS_PER_DAY } from "../utils";

/** WordPress.com REST API post shape (subset of fields we request). */
interface WpComPost {
  ID: number;
  date: string;
  title: string;
  URL: string;
  content: string;
}

// Labels used as section delimiters in post body HTML. Each regex tolerates a
// trailing colon and whitespace because the author sometimes types the colon
// inside the <strong> tag (→ strong text is "When:") and sometimes outside
// (→ strong text is "When"). Issue #903 surfaced this on #516/#517.
const LABEL_PATTERNS: Record<string, RegExp> = {
  when: /^when[:\s]*$/i,
  where: /^where[:\s]*$/i,
  hares: /^who\s*[–\-]\s*hares[:\s]*$/i,
  notes: /^notes[:\s]*$/i,
  onAfter: /^on[- ]?after[:\s]*$/i,
  dogFriendly: /^dog\s+friendly\??[:\s]*$/i,
};

/**
 * Find the next <p> sibling(s) after the <p> containing a <strong> with the
 * given label. Returns the text content and optional href of the first link.
 */
function extractFieldAfterLabel(
  $: CheerioAPI,
  labelRegex: RegExp,
): { text: string; href?: string } | null {
  const strongs = $("strong").toArray();
  for (const el of strongs) {
    const strongText = $(el).text().trim();
    if (!labelRegex.test(strongText)) continue;

    // The label's <p>, then find the next <p> sibling
    const labelP = $(el).closest("p");
    const nextP = labelP.nextAll("p").first();
    if (!nextP.length) continue;

    const text = decodeEntities(nextP.text().trim());
    const link = nextP.find("a").first();
    const href = link.length ? link.attr("href") : undefined;

    return { text, href };
  }
  return null;
}

/** How far before its publish date a post's event may fall (a late post or recap). */
const POST_LOOKBACK_DAYS = 7;
/** A weekday-corrected year must land within this many days of the post. */
const WEEKDAY_FIX_MAX_DAYS = 120;

/**
 * Parse a single Cape Fear H3 blog post body into partial RawEventData.
 * A year-less date ("Saturday, November 21st") is the first one on or after
 * a week before the publish date. Anchoring on Jan 1 of the publish year
 * put every autumn post a year early (#3252).
 *
 * Exported for unit testing.
 */
export function parseCfh3Post(
  $: CheerioAPI,
  publishDateIso: string,
): Omit<RawEventData, "sourceUrl"> | null {
  // Extract When field — required
  const whenField = extractFieldAfterLabel($, LABEL_PATTERNS.when);
  if (!whenField) return null;

  const published = new Date(publishDateIso);
  if (Number.isNaN(published.getTime())) return null;
  const refDate = new Date(published.getTime() - POST_LOOKBACK_DAYS * 86_400_000);
  const parsed = chronoParseDate(whenField.text, "en-US", refDate, { forwardDate: true });
  if (!parsed) return null;
  const date = fixYearByWeekday(parsed, whenField.text, published);

  // Extract start time — normalize "p.m."→"pm" since parse12HourTime only handles "am/pm"
  const normalizedWhen = whenField.text.replace(/a\.m\./gi, "am").replace(/p\.m\./gi, "pm");
  const startTime = parse12HourTime(normalizedWhen);

  // Extract other fields
  const whereField = extractFieldAfterLabel($, LABEL_PATTERNS.where);
  const haresField = extractFieldAfterLabel($, LABEL_PATTERNS.hares);
  const notesField = extractFieldAfterLabel($, LABEL_PATTERNS.notes);
  const onAfterField = extractFieldAfterLabel($, LABEL_PATTERNS.onAfter);
  const dogField = extractFieldAfterLabel($, LABEL_PATTERNS.dogFriendly);

  // Build location
  const location = whereField?.text || undefined;
  let locationUrl: string | undefined;
  if (whereField?.href) {
    try {
      const parsed = new URL(whereField.href);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        locationUrl = parsed.href;
      }
    } catch {
      // Invalid URL (e.g., address text used as href) — skip
    }
  }

  // Build description from optional fields
  const descParts: string[] = [];
  if (notesField?.text) descParts.push(notesField.text);
  if (dogField?.text) descParts.push(`Dog Friendly: ${dogField.text}`);
  if (onAfterField?.text && !isPlaceholder(onAfterField.text)) {
    descParts.push(`On After: ${onAfterField.text}`);
  }

  return {
    date,
    kennelTags: ["cfh3"],
    hares: haresField?.text || undefined,
    location,
    locationUrl,
    startTime,
    description: descParts.length > 0 ? descParts.join(" | ") : undefined,
  };
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/**
 * A written year that contradicts the written weekday is a typo: "Saturday,
 * January 11, 2024" in a January 2025 post was 2025-01-11, the only Saturday
 * January 11 near the post. Keeps the date when no neighbouring year matches.
 */
function fixYearByWeekday(date: string, text: string, published: Date): string {
  const named = /\b(sun|mon|tues|wednes|thurs|fri|satur)day\b/i.exec(text);
  if (!named) return date;
  const want = WEEKDAYS.findIndex((d) => d.startsWith(named[1].toLowerCase()));
  const weekday = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();
  if (weekday(date) === want) return date;
  const year = Number(date.slice(0, 4));
  const near = [year + 1, year - 1]
    .map((y) => `${y}${date.slice(4)}`)
    .find((iso) => {
      const t = Date.parse(`${iso}T12:00:00Z`);
      return !Number.isNaN(t) && weekday(iso) === want && Math.abs(t - published.getTime()) < WEEKDAY_FIX_MAX_DAYS * 86_400_000;
    });
  return near ?? date;
}

/** M-D or M/D at the start of a date cell, with an optional year ("1-2-2027"). */
const DATE_PREFIX_RE = /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}))?/;

/**
 * Parse a single row from the CFH3 hare-line upcoming table. `year` is the
 * year the table walk resolved; a year written in the cell wins.
 * Exported for unit testing.
 */
export function parseHarelineRow(
  cells: string[],
  year: number,
  sourceUrl: string,
): RawEventData | null {
  const [trailNum, dateCell, haresCell] = cells;
  if (!dateCell) return null;

  const dateMatch = DATE_PREFIX_RE.exec(dateCell);
  if (!dateMatch) return null;

  const month = Number.parseInt(dateMatch[1], 10);
  const day = Number.parseInt(dateMatch[2], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  if (month === 2 && day > 29) return null;
  if ([4, 6, 9, 11].includes(month) && day > 30) return null;

  const rowYear = dateMatch[3] ? Number.parseInt(dateMatch[3], 10) : year;
  const date = `${rowYear}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  // What follows the date is the name: drop a range end ("– 7/26") and the
  // separators before the name ("7-4 – BASH" → "BASH", #3254).
  const afterDate = dateCell.slice(dateMatch[0].length)
    .replace(/^\s*[–-]\s*\d{1,2}[/-]\d{1,2}\s*/, "")
    .replace(/^[:\s–—-]+/, "")
    .trim();
  const title = afterDate || undefined;

  const runDigits = trailNum?.trim().replace(/\D/g, "");
  const runNumber = runDigits ? Number.parseInt(runDigits, 10) : undefined;

  const hares = haresCell?.trim();
  const isPlaceholderHares = !hares || isPlaceholder(hares);

  return {
    date,
    kennelTags: ["cfh3"],
    runNumber: runNumber && runNumber > 0 ? runNumber : undefined,
    title,
    hares: isPlaceholderHares ? undefined : hares,
    sourceUrl,
  };
}

/**
 * Parse the FIRST table from the CFH3 hare-line page (upcoming events only).
 * Stops before the receding hareline table.
 * Exported for unit testing.
 */
/** A first row more than this far in the past belongs to next year. */
const HARELINE_PAST_GRACE_DAYS = 60;

/**
 * The year of each row, walking the table in order: a written year wins,
 * the first row takes the earliest year that is not long past, and a date earlier
 * than the row before it starts the next year (#3253: "1-16" after
 * "1-2-2027" is 2027, not 2026).
 */
function harelineYears(dateCells: string[], currentYear: number, today: Date): (number | undefined)[] {
  let year: number | undefined;
  let prev = 0;
  return dateCells.map((cell) => {
    const m = DATE_PREFIX_RE.exec(cell);
    if (!m) return undefined;
    const month = Number(m[1]);
    const day = Number(m[2]);
    const key = month * 100 + day;
    if (m[3]) {
      year = Number(m[3]);
    } else if (year === undefined) {
      // The earliest year that is not long past: "12-19" seen on Jan 5 is
      // last December's, "3-7" seen in December is next March's.
      year = currentYear - 1;
      const pastDays = (y: number) => (today.getTime() - Date.UTC(y, month - 1, day, 12)) / 86_400_000;
      while (pastDays(year) > HARELINE_PAST_GRACE_DAYS) year++;
    } else if (key < prev) {
      year++;
    }
    prev = key;
    return year;
  });
}

export function parseHarelineTable(
  $: CheerioAPI,
  currentYear: number,
  sourceUrl: string,
  today: Date = new Date(),
): RawEventData[] {
  const events: RawEventData[] = [];
  const firstTable = $("table").first();
  if (!firstTable.length) return events;

  const rows = firstTable.find("tr").toArray()
    .filter((el) => $(el).find("th").length === 0)
    .map((el) => $(el).find("td").toArray().map((td) => $(td).text().trim()))
    .filter((cells) => cells.length >= 2);
  const years = harelineYears(rows.map((cells) => cells[1] ?? ""), currentYear, today);

  let lastRunNumber: number | undefined;

  for (let i = 0; i < rows.length; i++) {
    const year = years[i];
    if (year === undefined) continue;
    const event = parseHarelineRow(rows[i], year, sourceUrl);
    if (!event) continue;

    // Stop if run numbers decrease (defense-in-depth)
    if (event.runNumber != null && lastRunNumber != null && event.runNumber < lastRunNumber) break;
    if (event.runNumber != null) lastRunNumber = event.runNumber;

    events.push(event);
  }

  return events;
}

/** The hares as a comparable list: "Shamoo & Bismuth" and "Bismuth and Shamoo" are the same. */
function hareKey(hares: string | null | undefined): string | undefined {
  return normalizeHaresField(hares?.toLowerCase().replaceAll(/&|\band\b/g, ","));
}

/**
 * Hare-line rows whose trail a post moved by a day: the same hares on a
 * neighbouring date (#4403). The trail number can't tell, as the posts count one
 * ahead of the hare-line. Not moved: a row with a name of its own ("1-30: Social"),
 * any row when the hare-line also lists the post's date, and two rows that fit one post.
 * Exported for unit testing.
 */
export function findMovedRows(rows: RawEventData[], posts: RawEventData[]): RawEventData[] {
  const listedDates = new Set(rows.map((row) => row.date));
  return posts.filter((post) => !listedDates.has(post.date)).flatMap((post) => {
    const hares = hareKey(post.hares);
    const matches = rows.filter((row) =>
      hares && !row.title && hareKey(row.hares) === hares &&
      Math.abs(Date.parse(row.date) - Date.parse(post.date)) === MS_PER_DAY);
    return matches.length === 1 ? matches : [];
  });
}

/**
 * Why a hare-line page with no readable row isn't simply empty, or null when it
 * is. The kennel numbers its next trails ahead and leaves the date blank until
 * one is set, so rows without a date are normal.
 *
 * Deliberately looser than parseHarelineTable, which reads the second cell as
 * M/D: going by the column heading and any digit, this still sees the dates when
 * a new column shifts them or they are written another way ("Dec 19").
 */
function unreadableHarelineReason($: CheerioAPI): string | null {
  const [header = [], ...rows] = $("table").first().find("tr").toArray()
    .map((tr) => $(tr).find("th, td").toArray().map((cell) => $(cell).text().trim()));
  const dateColumn = header.findIndex((cell) => /^date/i.test(cell));
  if (dateColumn < 0) return "no table with a Date column found";
  const dated = rows.filter((cells) => /\d/.test(cells[dateColumn] ?? "")).length;
  return dated > 0 ? `could not read any of its ${dated} dated row(s)` : null;
}

/**
 * Cape Fear H3 WordPress.com Blog Scraper
 *
 * Fetches trail announcements from the WordPress.com public REST API.
 * Each blog post is one trail, with structured fields (When, Where, Hares)
 * parsed from the post body HTML.
 *
 * The API provides ISO 8601 publish dates with years, which serve as
 * reference dates for resolving year-less event dates in the post body.
 */
const POSTS_PER_PAGE = 100;
const MAX_POST_PAGES = 5;

export class CapeFearH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    _source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const events: RawEventData[] = [];
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};

    // Every post published in the scrape window (plus the lookback), not just
    // the latest 20, so a wider scrape re-reads older trails (#3252).
    const { minDate } = buildDateWindow(options?.days ?? 180);
    const after = new Date(minDate.getTime() - POST_LOOKBACK_DAYS * 86_400_000).toISOString();
    const fetchStart = Date.now();
    const posts: WpComPost[] = [];
    // Set when the page cap stops the walk with posts left: reconcile must not
    // cancel runs from the older posts it never read.
    let stopReason: string | null = null;
    for (let page = 1; page <= MAX_POST_PAGES; page++) {
      // Newest first, asked for explicitly: the same-date dedup below keeps the latest post.
      const apiUrl =
        "https://public-api.wordpress.com/rest/v1.1/sites/capefearh3.com/posts/" +
        `?number=${POSTS_PER_PAGE}&page=${page}&order_by=date&order=DESC` +
        `&after=${encodeURIComponent(after)}&fields=ID,date,title,URL,content`;
      try {
        const response = await safeFetch(apiUrl, {
          headers: { Accept: "application/json" },
        });
        if (!response.ok) {
          const message = `WordPress.com API HTTP ${response.status}`;
          errorDetails.fetch = [{ url: apiUrl, status: response.status, message }];
          return { events: [], errors: [message], errorDetails };
        }
        const data = (await response.json()) as { posts?: WpComPost[] };
        const batch = data.posts ?? [];
        posts.push(...batch);
        if (batch.length < POSTS_PER_PAGE) break;
        if (page === MAX_POST_PAGES) stopReason = `post cap reached (${MAX_POST_PAGES * POSTS_PER_PAGE} posts)`;
      } catch (err) {
        const message = `WordPress.com API fetch failed: ${err}`;
        errorDetails.fetch = [{ url: apiUrl, message }];
        return { events: [], errors: [message], errorDetails };
      }
    }
    for (let i = 0; i < posts.length; i++) {
      const post = posts[i];
      const $ = cheerio.load(post.content);
      const titleText = decodeEntities(post.title);

      const parsed = parseCfh3Post($, post.date);
      if (!parsed) {
        // Non-trail posts (no When field) are silently skipped
        continue;
      }
      // Posts come newest first: a later post for the same date ("Peg Inland 3:
      // JUST KIDDING!") replaces the earlier plan.
      if (events.some((e) => e.date === parsed.date)) continue;

      events.push({
        ...parsed,
        title: titleText || undefined,
        sourceUrl: post.URL,
      });
    }

    const { count: harelineCount, movedByPost } = await this.fetchHarelineUpcoming(events, errors, errorDetails);
    const fetchDurationMs = Date.now() - fetchStart;
    const pagination: PaginationOutcome = { kennelPageFetchErrors: 0, kennelPagesStopReason: stopReason };

    return {
      events,
      errors,
      errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
      pagination,
      diagnosticContext: {
        ...pagination,
        fetchMethod: "wordpress-com-api",
        postsFound: posts.length,
        blogEventsParsed: events.length - harelineCount,
        harelineEventsParsed: harelineCount,
        // Hare-line dates left out because a post has the same trail a day away.
        harelineRowsMovedByPost: movedByPost,
        eventsParsed: events.length,
        fetchDurationMs,
      },
    };
  }

  /**
   * Fetch upcoming events from the hare-line page, adding only trails the blog posts don't already cover.
   * The posts keep the scrape non-empty, so nothing else would notice a page that can't be fetched or
   * read (#3134). The returned `count` is no test for that: it leaves out dates the blog covers.
   */
  private async fetchHarelineUpcoming(
    events: RawEventData[],
    errors: string[],
    errorDetails: ErrorDetails,
  ): Promise<{ count: number; movedByPost: string[] }> {
    const url =
      "https://public-api.wordpress.com/rest/v1.1/sites/capefearh3.com/posts/339" +
      "?fields=content";
    const pageUrl = "https://capefearh3.com/hare-line/";
    const reportFetch = (message: string, status?: number) => {
      errors.push(message);
      (errorDetails.fetch ??= []).push({ url, status, message });
    };
    const blogDates = new Set(events.map(e => e.date));
    const movedByPost: string[] = [];
    let count = 0;
    try {
      const response = await safeFetch(url, {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        reportFetch(`Hare-line fetch failed: HTTP ${response.status}`, response.status);
        return { count, movedByPost };
      }

      const data = (await response.json()) as { content?: string };
      const $ = cheerio.load(data.content ?? "");
      const currentYear = new Date().getUTCFullYear();
      const harelineEvents = parseHarelineTable($, currentYear, pageUrl);
      const reason = harelineEvents.length === 0 ? unreadableHarelineReason($) : null;
      if (reason) {
        const message = `Hare-line page: ${reason} (${pageUrl})`;
        errors.push(message);
        (errorDetails.parse ??= []).push({ row: 0, section: "hareline", error: message });
      }
      const moved = new Set(findMovedRows(harelineEvents, events));
      movedByPost.push(...[...moved].map((row) => row.date));
      for (const evt of harelineEvents) {
        if (!blogDates.has(evt.date) && !moved.has(evt)) {
          events.push(evt);
          count++;
        }
      }
    } catch (err) {
      reportFetch(`Hare-line fetch failed: ${err}`);
    }
    return { count, movedByPost };
  }
}
