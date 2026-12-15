import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, ErrorDetails } from "../types";
import { generateStructureHash } from "@/pipeline/structure-hash";
import { fetchWordPressPosts } from "../wordpress-api";
import { namedOnAfterVenue } from "../on-after-text";
import { parseShiggy } from "../trail-metrics";
import { applyDateWindow, chronoParseDate, formatAmPmTime, parsePublishDate, stripPlaceholder } from "../utils";

/**
 * Parse a date string using chrono-node.
 * Handles: "February 19, 2026", "Dec 25 2025", "January 29th, 2026"
 */
export function parseEwh3Date(text: string): string | null {
  return chronoParseDate(text, "en-US");
}

const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*";
/** Dates as EWH3 titles write them. A title's year is sometimes typed twice
 * ("August 27, 2026, 2026", "02Jul26, 2026"), so the repeat belongs to the date. */
const TITLE_DATE_RES = [
  `\\b\\d{1,2} ?${MONTH} ?\\d{2}\\b`, // "02Jul26", "2 OCT 25"; first, or "OCT 25, 2025" would win
  `\\b${MONTH}\\.? \\d{1,2}(?:st|nd|rd|th)?,? \\d{4}`, // "December 3rd, 2026"
  `\\b\\d{1,2} ${MONTH},? \\d{4}`, // "30 July, 2026"
  `\\b\\d{1,2}/\\d{1,2}/\\d{4}`, // "7/16/2026"
].map((date) => new RegExp(`(${date})(?:, ?\\d{4}\\b)?`, "i")); // NOSONAR

const WEEKDAY_TAIL_RE = /,? (?:\d{1,2}(?::\d{2})? ?[ap]m )?(?:mon|tues|wednes|thurs|fri|satur|sun)day$/i;

/** "02Jul26" as chrono can read it. */
function spaceOutDate(text: string): string {
  return text.replace(/^(\d{1,2}) ?([a-z]+) ?(\d{2})$/i, "$1 $2 20$3");
}

/**
 * Parse an EWH3 post title: "EWH3 #1506: Huaynaputina's Revenge, February 19,
 * 2026, NoMa/Gallaudet U (Red Line)". The number is optional, the name may end in
 * a weekday or start time, and the date comes in several forms (#3692).
 */
export function parseEwh3Title(title: string): {
  runNumber?: number;
  trailName?: string;
  date?: string;
  metro?: string;
  metroLines?: string;
} | null {
  const text = title.replaceAll("*", "").replaceAll(/\s+/g, " ").replace(/ [–—-] EWH3$/i, "").trim();
  const head = /^EWH3 ?(?:#([\d.]+) ?[:–—-]?)? ?/i.exec(text);
  if (!head || /^EWH3 Trash\b/i.test(text)) return null; // "Trash" is the write-up of a past run
  const rest = text.slice(head[0].length);

  const found = TITLE_DATE_RES.map((re) => re.exec(rest)).find((m) => m);
  if (!found) return null;
  const date = parseEwh3Date(spaceOutDate(found[1]));
  const trailName = rest.slice(0, found.index).replace(/[, ]+$/, "").replace(WEEKDAY_TAIL_RE, "").trim();
  if (!date || !trailName) return null;

  const metroRaw = rest.slice(found.index + found[0].length).replace(/^[, ]+/, "");
  const metroMatch = /^([^(]+)\(([^)]+)\)$/.exec(metroRaw);
  const runNumber = head[1] ? Number.parseFloat(head[1]) : undefined;
  return {
    runNumber: Number.isNaN(runNumber) ? undefined : runNumber,
    trailName,
    date,
    metro: (metroMatch ? metroMatch[1].trim() : metroRaw) || undefined,
    metroLines: metroMatch?.[2].trim(),
  };
}

/** Value of the first line with this label, "" when nothing follows the label. */
function labelValue(lines: string[], label: RegExp): string | undefined {
  for (const line of lines) {
    const m = label.exec(line);
    if (m) return line.slice(m[0].length).trim();
  }
  return undefined;
}

/** A venue without its map link or the footnote star, null when empty, "None" or TBD. */
function venue(value: string | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  const name = value.replace(/https?:\/\/\S+/, "").replace(/[* ]+$/, "").trim();
  return /^none\b/i.test(name) ? null : namedOnAfterVenue(name);
}

/** The first time in the line is the check-in; the next is when the pack leaves.
 * #1482 gave only the second. */
function parseWhenTime(when: string | undefined): string | undefined {
  if (/^pack /i.test(when ?? "")) return undefined;
  const m = /\b(\d{1,2})(?::(\d{2}))? ?([ap])\.?m\b/i.exec(when ?? "");
  if (!m) return undefined;
  return formatAmPmTime(Number.parseInt(m[1], 10), Number.parseInt(m[2] ?? "0", 10), `${m[3].toLowerCase()}m`);
}

interface TrailLength {
  trailLengthText: string | null;
  trailLengthMinMiles: number | null;
  trailLengthMaxMiles: number | null;
}

/** "Runners: 2 miles first half / 1.5 miles second half, Walkers: …". The bounds
 * stay null for a trail given in halves: neither half is the trail's length. */
function parseTrailLength(lines: string[]): TrailLength | undefined {
  const groups = lines.filter((l) => /^(?:ballbuster|runners|walkers):.*\d/i.test(l));
  if (groups.length === 0) return undefined;
  const text = groups.join("; ");
  const miles = /half/i.test(text) ? [] : (text.match(/\d*\.?\d+/g) ?? []).map(Number);
  return {
    trailLengthText: text,
    trailLengthMinMiles: miles.length > 0 ? Math.min(...miles) : null,
    trailLengthMaxMiles: miles.length > 0 ? Math.max(...miles) : null,
  };
}

/**
 * Parse the labelled lines of an EWH3 post. Some labels start with a dash
 * ("– Runners: …"), and "On After*:" carries a footnote star.
 */
export function parseEwh3Body(text: string): {
  hares?: string;
  when?: string;
  where?: string;
  startTime?: string;
  prelube?: string | null;
  onAfter?: string | null;
  endMetro?: string;
  cost?: string;
  trailType?: string;
  trailLength?: TrailLength;
  difficulty?: number | null;
  /** Shiggy text that has no single value on the 1–5 scale. */
  shiggyNote?: string;
} {
  const lines = text
    .split("\n")
    .map((l) => l.replaceAll(/\s+/g, " ").replace(/^[ –—-]+/, "").trim())
    .filter(Boolean);

  // #1549 gave the ballbuster group its own time and place. Everyone else's count.
  const splitStart = labelValue(lines, /^When\/Where for RUNNER[^:]*:/i);
  const when = splitStart ?? labelValue(lines, /^When:/i);
  const splitPlace = / at ([A-Z][^.(]+?) ?[.(]/.exec(splitStart ?? "")?.[1];

  const shiggy = labelValue(lines, /^Shiggy:/i);
  // Runners and walkers often have a value each, which one number can't hold.
  const oneValue = (shiggy?.match(/\d*\.?\d+/g) ?? []).length === 1;
  const difficulty = shiggy === undefined ? undefined : oneValue ? parseShiggy(shiggy).difficulty : null;

  return {
    hares: labelValue(lines, /^Hares?:/i)?.replace(/[, ]+$/, "") || undefined,
    when,
    where: splitPlace ?? (stripPlaceholder(labelValue(lines, /^Where:/i)?.replace(/https?:\/\/\S+/, "")) || undefined),
    startTime: parseWhenTime(when),
    prelube: venue(labelValue(lines, /^Pre-?lube:/i)),
    onAfter: venue(labelValue(lines, /^On[- ]?After\*?:/i)),
    endMetro: labelValue(lines, /^End Metro:/i) || undefined,
    cost: /\$\d+/.exec(labelValue(lines, /^(?:Rego|Hash cash):/i) ?? "")?.[0],
    trailType: /\bTrail is (A to [A-Z]['’]?)/.exec(text)?.[1],
    trailLength: parseTrailLength(lines),
    difficulty,
    shiggyNote: difficulty === null ? stripPlaceholder(shiggy) : undefined,
  };
}

/** EWH3 posts a trail at most this long before it runs. */
const MAX_LEAD_DAYS = 21;

/**
 * The run date. Both the title and the "When:" line carry typos (#1499 says 2025 in
 * the title; #1525 says July 25 under When), so a date must fall within three weeks
 * after the post. The title wins when it does, or when neither date fits.
 */
export function resolveEwh3Date(titleDate: string, when: string | undefined, published: Date | undefined): string {
  if (!published) return titleDate;
  const fits = (iso: string) => {
    const days = (Date.parse(`${iso}T23:59:59Z`) - published.getTime()) / 86_400_000;
    return days >= 0 && days <= MAX_LEAD_DAYS;
  };
  if (fits(titleDate)) return titleDate;
  const whenDate = when ? parseEwh3Date(when) : null;
  return whenDate && fits(whenDate) ? whenDate : titleDate;
}

const METRO_LINE_WORDS = new Set(["red", "blue", "orange", "silver", "yellow", "green", "and", "line", "lines", "metro"]);

/** "Red Line" names no station, and the map placed it in Derwood, MD (#3697). */
function isOnlyMetroLine(metro: string): boolean {
  return metro.toLowerCase().split(/[ /,&]+/).every((word) => METRO_LINE_WORDS.has(word));
}

/**
 * Stations whose name alone the map puts somewhere else: "Eisenhower (Yellow)" landed in
 * northern DC, 20 km from the station, and "King Street" a mile up the street. The other
 * stations EWH3 uses are found by name.
 */
const STATION_PINS: Array<[RegExp, { latitude: number; longitude: number }]> = [
  [/\beisenhower\b/i, { latitude: 38.80034, longitude: -77.07113 }],
  [/\bking st(?:reet)?\b/i, { latitude: 38.80653, longitude: -77.06105 }],
  [/\bpotomac ave(?:nue)?\b/i, { latitude: 38.8813, longitude: -76.9852 }],
  [/\bpetworth\b/i, { latitude: 38.93694, longitude: -77.02417 }],
  [/\bgreenbelt\b/i, { latitude: 39.01117, longitude: -76.91046 }],
];

const DEFAULT_START_TIME = "18:45";

/**
 * Process a single post (from either WordPress API or HTML scrape) into a RawEventData.
 * Returns null if the post cannot be parsed.
 */
function processPost(
  titleText: string,
  bodyText: string,
  postUrl: string,
  baseUrl: string,
  published?: Date,
): RawEventData | null {
  const parsed = parseEwh3Title(titleText);
  if (!parsed?.date) return null;
  const body = parseEwh3Body(bodyText);

  let location = body.where;
  let pin: { latitude: number; longitude: number } | undefined;
  if (parsed.metro && !isOnlyMetroLine(parsed.metro)) {
    const { metro } = parsed;
    location = parsed.metroLines ? `${metro} (${parsed.metroLines})` : metro;
    pin = STATION_PINS.find(([name]) => name.test(metro))?.[1];
  }

  const descParts: string[] = [];
  if (body.where && body.where !== location) descParts.push(`Start: ${body.where}`);
  if (body.endMetro) descParts.push(`End Metro: ${body.endMetro}`);
  if (body.shiggyNote) descParts.push(`Shiggy: ${body.shiggyNote}`);

  return {
    date: resolveEwh3Date(parsed.date, body.when, published),
    kennelTags: ["ewh3"],
    // Run numbers are whole; #1499.5 must not become a second #1499.
    runNumber: Number.isInteger(parsed.runNumber) ? parsed.runNumber : undefined,
    title: parsed.trailName,
    hares: body.hares,
    location,
    ...pin,
    startTime: body.startTime ?? DEFAULT_START_TIME,
    cost: body.cost,
    prelube: body.prelube,
    onAfter: body.onAfter,
    trailType: body.trailType,
    ...body.trailLength,
    difficulty: body.difficulty,
    sourceUrl: postUrl.startsWith("http") ? postUrl : `${baseUrl.replace(/\/$/, "")}${postUrl}`,
    description: descParts.length > 0 ? descParts.join(" | ") : null,
  };
}

/** A number this far from the page's middle one is a typo: 30 July 2026 was posted
 * as #1355 between #1528 and #1530. */
const MAX_RUN_NUMBER_GAP = 100;

function dropStrayRunNumbers(events: RawEventData[]): void {
  const numbers = events.flatMap((e) => e.runNumber ?? []).sort((a, b) => a - b);
  const middle = numbers[Math.floor(numbers.length / 2)];
  for (const event of events) {
    if (event.runNumber && Math.abs(event.runNumber - middle) > MAX_RUN_NUMBER_GAP) event.runNumber = undefined;
  }
}

/**
 * EWH3 WordPress Trail News Scraper
 *
 * Scrapes ewh3.com for trail announcements. Each WordPress post title contains
 * rich structured data: trail number, trail name, date, metro station, and metro lines.
 * Post body contains additional fields: hares, on-after, end metro.
 *
 * Uses the WordPress REST API as primary fetch method (direct HTML scraping is
 * blocked by cloud IP detection). Falls back to HTML scraping if the API is
 * unavailable.
 */
export class EWH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const baseUrl = source.url || "https://www.ewh3.com/";

    // Honor source.scrapeDays via options.days (default 365)
    const days = options?.days ?? source.scrapeDays ?? 365;

    // Try WordPress REST API first
    const apiResult = await this.fetchViaWordPressApi(baseUrl, days);
    if (apiResult) return applyDateWindow(apiResult, days);

    // Fall back to HTML scraping
    const htmlResult = await this.fetchViaHtmlScrape(baseUrl);
    return applyDateWindow(htmlResult, days);
  }

  private async fetchViaWordPressApi(baseUrl: string, days: number): Promise<ScrapeResult | null> {
    // One trail a week plus write-ups, so a post per three days covers the window. 100 is the API's limit.
    const perPage = Math.min(100, Math.max(20, Math.ceil(days / 3)));
    const wpResult = await fetchWordPressPosts(baseUrl, perPage);

    if (wpResult.error) return null;

    const events: RawEventData[] = [];

    for (const post of wpResult.posts) {
      const $ = cheerio.load(post.content);
      // Insert newlines at <p> boundaries so labels don't run together (e.g., "ThursdayHares:")
      $("p, br, li, div").before("\n");
      const bodyText = $.text();
      const event = processPost(post.title, bodyText, post.url, baseUrl, parsePublishDate(post.date));
      if (event) events.push(event);
    }
    dropStrayRunNumbers(events);

    return {
      events,
      errors: [],
      diagnosticContext: {
        fetchMethod: "wordpress-api",
        postsFound: wpResult.posts.length,
        eventsParsed: events.length,
        fetchDurationMs: wpResult.fetchDurationMs,
      },
    };
  }

  private async fetchViaHtmlScrape(baseUrl: string): Promise<ScrapeResult> {
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};

    let html: string;
    try {
      const response = await fetch(baseUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
        },
      });
      if (!response.ok) {
        const message = `HTTP ${response.status}: ${response.statusText}`;
        errorDetails.fetch = [{ url: baseUrl, status: response.status, message }];
        return { events: [], errors: [message], errorDetails };
      }
      html = await response.text();
    } catch (err) {
      const message = `Fetch failed: ${err}`;
      errorDetails.fetch = [{ url: baseUrl, message }];
      return { events: [], errors: [message], errorDetails };
    }

    const structureHash = generateStructureHash(html);
    const $ = cheerio.load(html);

    const events: RawEventData[] = [];

    // Find all article post entries on the page
    const articles = $("article.post, article.type-post, article[class*='post-'], .hentry").toArray();

    for (let i = 0; i < articles.length; i++) {
      const article = $(articles[i]);

      const titleEl = article.find(".entry-title a, h2.entry-title a, h2 a, h1.entry-title a").first();
      const titleText = titleEl.text().trim() || article.find(".entry-title, h2").first().text().trim();
      const postUrl = titleEl.attr("href") || baseUrl;

      if (!titleText) continue;

      const contentEl = article.find(".entry-content, .post-content").first();
      // Insert newlines at <p> boundaries so labels don't run together
      contentEl.find("p, br, li, div").before("\n");
      const bodyText = contentEl.text() || "";
      const event = processPost(titleText, bodyText, postUrl, baseUrl);
      if (event) events.push(event);
    }

    return {
      events,
      errors,
      structureHash,
      errorDetails: (errorDetails.fetch?.length ?? 0) > 0 ? errorDetails : undefined,
      diagnosticContext: {
        fetchMethod: "html-scrape",
        articlesFound: articles.length,
        eventsParsed: events.length,
      },
    };
  }
}
