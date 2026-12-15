import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, ErrorDetails } from "../types";
import { generateStructureHash } from "@/pipeline/structure-hash";
import { fetchWordPressPosts } from "../wordpress-api";
import { namedOnAfterVenue } from "../on-after-text";
import { parseShiggy } from "../trail-metrics";
import { applyDateWindow, formatAmPmTime, stripPlaceholder } from "../utils";

/**
 * Infer the run year for a year-less DCH4 title from the post's publish date.
 *
 * DCH4 trail announcements are posted shortly before the run, so the run's
 * M/D lands closest to the publish date. We pick the candidate year
 * (pubY-1 / pubY / pubY+1) whose date is nearest the publish date, skipping
 * rolled-over candidates (e.g. Feb 29 in a non-leap year). This is the fix for
 * the #1074 zombie: an old December run that resurfaces in a later post was
 * being stamped into a *future* December because the year defaulted to the
 * current year. See reference_yearless_date_infer_closest_to_publish.
 */
export function inferDch4Year(month: number, day: number, publishDate: Date): number {
  const pubMs = publishDate.getTime();
  const pubY = publishDate.getUTCFullYear();
  let best = pubY;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (const y of [pubY - 1, pubY, pubY + 1]) {
    const cand = new Date(Date.UTC(y, month - 1, day, 12, 0, 0));
    // Skip rolled-over candidates (JS Date silently rolls invalid dates forward).
    if (
      cand.getUTCFullYear() !== y ||
      cand.getUTCMonth() !== month - 1 ||
      cand.getUTCDate() !== day
    ) {
      continue;
    }
    const diff = Math.abs(cand.getTime() - pubMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = y;
    }
  }
  return best;
}

/**
 * Parse a DCH4 post title into structured fields.
 *
 * Standard format: "DCH4 Trail# 2299 - 2/14 @ 2pm"
 * Variations:
 *   "DCH4 Trail# 2298 - 2/7/26 @ 2pm"
 *   "DCH4 Trail# 2224 - 2/17 @ 2pm - SWILL TEAM SIX!!"
 *   "DCH4 Trail 1926: 10/15 10am MD Renaissance Festival"
 *
 * `publishDate` is the post's publish date (WordPress API `date`); year-less
 * titles infer their year from it (see `inferDch4Year`).
 */
export function parseDch4Title(title: string, publishDate: Date): {
  runNumber?: number;
  date?: string;
  startTime?: string;
  theme?: string;
} | null {
  // Try standard format: "DCH4 Trail# NNNN - M/D[/YY] @ Npm"
  // NOSONAR — title is short (< 200 chars), all quantifiers are bounded by literals
  // (`\s*` between word literals, `(\d+)`/`(\d{1,2})` digit-bounded), no nested
  // alternation ⇒ linear backtracking on adversarial input.
  const standard = title.match(
    /DCH4\s+Trail\s*#?\s*(\d+)\s*[-–:]\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s*[@]?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)(?:\s*[-–]\s*(.+))?/i // NOSONAR
  );
  if (standard) {
    const runNumber = parseInt(standard[1], 10);
    const month = parseInt(standard[2], 10);
    const day = parseInt(standard[3], 10);
    let year = standard[4] ? Number.parseInt(standard[4], 10) : inferDch4Year(month, day, publishDate);
    if (year < 100) year += 2000;

    let hours = parseInt(standard[5], 10);
    const minutes = standard[6] || "00";
    const ampm = standard[7].toLowerCase();
    if (ampm === "pm" && hours !== 12) hours += 12;
    if (ampm === "am" && hours === 12) hours = 0;

    const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const startTime = `${String(hours).padStart(2, "0")}:${minutes}`;
    const theme = standard[8]?.trim() || undefined;

    return { runNumber, date, startTime, theme };
  }

  return parseLooseTitle(title, publishDate);
}

/** Anchored, and 4 digits: "NO DCH4 TRAIL 1/3/26" names a date, not a run. */
const RUN_RE = /^\s*DCH4\s+Trail\s*#?\s*(\d{4})\b/i;
const DATE_RE = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/;

/**
 * A numbered trail whose date is not right after the number, and may have no time:
 * "DCH4 Trail# 2309 – A trail with a tube job – DCH4 double header 5/23" (#3541).
 */
function parseLooseTitle(title: string, publishDate: Date): ReturnType<typeof parseDch4Title> {
  const run = RUN_RE.exec(title);
  if (!run || /cancel/i.test(title)) return null;
  const rest = title.slice(run.index + run[0].length);
  const date = DATE_RE.exec(rest);
  if (!date) return null;
  const month = Number.parseInt(date[1], 10);
  const day = Number.parseInt(date[2], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  let year = date[3] ? Number.parseInt(date[3], 10) : inferDch4Year(month, day, publishDate);
  if (year < 100) year += 2000;
  return {
    runNumber: Number.parseInt(run[1], 10),
    date: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    startTime: lastClockTime(rest.slice(date.index + date[0].length)),
    theme: trimDashes(rest.slice(0, date.index)) || undefined,
  };
}

function trimDashes(text: string): string {
  return text.replace(/^[\s:–-]+/, "").replace(/[\s:–-]+$/, "");
}

/** The last time with am/pm: "sign in at 2:30, pack away at 3:00 pm" → "15:00". */
function lastClockTime(text: string): string | undefined {
  const last = [...text.matchAll(/\b(\d{1,2})(?::(\d{2}))? ?(am|pm)\b/gi)].at(-1);
  if (!last) return undefined;
  return formatAmPmTime(Number.parseInt(last[1], 10), Number.parseInt(last[2] ?? "0", 10), last[3].toLowerCase());
}

type LabelField = "hares" | "start" | "location" | "cost" | "onAfter" | "time" | "distance" | "shiggy";

/** Labels as the posts spell them, tested on a line whose emoji and bullets are gone. */
const LABELS: readonly (readonly [LabelField, RegExp])[] = [
  ["hares", /^hares?(?:\(s\))?\s*:/i],
  ["start", /^(?:the )?(?:trail start|start location|trail start location|start)(?: details)?\s*(?::|$)/i],
  ["location", /^(?:location|where)\s*(?::|$)/i],
  ["cost", /^(?:hash cash|costs?)\s*(?::|$|(?=\$))/i],
  ["onAfter", /^(?:pre-?lube\/)?on[ -]*after\s*(?::|$)/i],
  ["time", /^(?:when|time|date\/time|day\/time|start time)\s*:/i],
  ["distance", /^distance(?: \([^)]*\))?\s*:/i],
  ["shiggy", /^shiggy(?: level| rating)?(?: \([^)]*\))?\s*[:,]/i],
];

/** Any "Label:" line, known or not. */
const ANY_LABEL_RE = /^[a-z][a-z ()/?'’-]{0,40}:/i;
const URL_RE = /https?:\/\/\S+/i;
const MAP_URL_RE = /^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|www\.google\.com\/maps)\S*/i;
/** "615 College Parkway …": a street number, then a name. */
const ADDRESS_LINE_RE = /^\d{1,5} [A-Z]/;

/** Body lines without leading emoji, bullets or the word "Bullet" some posts paste for one. */
function bodyLines(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.replace(/^[^\p{L}\p{N}$&(]+/u, "").replace(/^Bullet /, "").replaceAll(/\s+/g, " ").trim())
    .filter(Boolean);
}

const isLabelled = (line: string) => ANY_LABEL_RE.test(line) || LABELS.some(([, re]) => re.test(line));

/** First non-empty value of a field, with the index of the line that holds it.
 * A label with nothing after it takes the next line, unless that is labelled too. */
function findValue(lines: string[], field: LabelField): { label: string; value: string; line: number } | undefined {
  const [, re] = LABELS.find(([name]) => name === field)!;
  for (const [i, line] of lines.entries()) {
    const label = re.exec(line)?.[0];
    if (label === undefined) continue;
    const value = line.slice(label.length).trim();
    if (value) return { label, value, line: i };
    const next = lines[i + 1];
    if (next && !isLabelled(next)) return { label, value: next, line: i + 1 };
  }
  return undefined;
}

/** A venue plus the street address on the line below it (#3542). */
function withAddressLine(lines: string[], value: string, line: number): { text: string; end: number } {
  const next = lines[line + 1];
  if (next && value.startsWith("(") && !value.includes(")")) {
    // "(1648 Patriots Way", then "Harper's Ferry WV)".
    return { text: `${value.slice(1)}, ${next.replace(/\)$/, "")}`, end: line + 1 };
  }
  if (next && ADDRESS_LINE_RE.test(next) && !isLabelled(next)) {
    return { text: `${value.replace(/[.,]$/, "")}, ${next}`, end: line + 1 };
  }
  return { text: value, end: line };
}

function findLocation(lines: string[]): { location?: string; mapUrl?: string } {
  // "Where: Bare Bottom, WV" is the area when the post also has a start location.
  const found = findValue(lines, "start") ?? findValue(lines, "location");
  if (!found) {
    // "Meet under 395 at M8 brewery", then the address.
    const i = lines.findIndex((l, n) => /^Meet (?!:)/.test(l) && ADDRESS_LINE_RE.test(lines[n + 1] ?? ""));
    return i < 0 ? {} : { location: withAddressLine(lines, lines[i].replace(/^Meet (?:at )?/, ""), i).text };
  }
  const { text, end } = withAddressLine(lines, found.value, found.line);
  const inline = URL_RE.exec(text)?.[0];
  const mapUrl = [inline, lines[end + 1]].find((l) => l && MAP_URL_RE.test(l));
  return { location: text.replace(URL_RE, "").trim() || undefined, mapUrl };
}

function findHares(lines: string[]): string | undefined {
  const found = findValue(lines, "hares");
  if (!found) return undefined;
  const names = [found.value.replace(/^(?:hares?\s*:\s*)+/i, "")]; // "Hares: Hares: …" (#3547)
  // "Hares:" alone on its line: one hare per line until the next label.
  if (/^hares?(?:\(s\))?\s*:$/i.test(lines[found.line - 1] ?? "")) {
    for (const line of lines.slice(found.line + 1)) {
      if (isLabelled(line)) break;
      names.push(line);
    }
  }
  return names.join(", ");
}

const MILES = String.raw`(\d+(?:\.\d+)?(?: ?[-–] ?\d+(?:\.\d+)?)?)`;
/** "Runners — 3–4 miles", "Walker Trail: … (around 3–4 miles)", "Runners less than 5mi". */
const GROUP_MILES_RE = new RegExp(String.raw`\b(runner|walker)[^\d\n]{0,40}${MILES} ?(?:silly )?mi(?:les?)?\b`, "gi"); // NOSONAR
/** "Walkers – 1.69, pavement": no unit, so only at the start of a line. */
const GROUP_BARE_RE = new RegExp(String.raw`^(runner|walker)s?[ –:~-]+${MILES}(?=[,.]|$)`, "i"); // NOSONAR

interface TrailLength {
  trailLengthText: string | null;
  trailLengthMinMiles: number | null;
  trailLengthMaxMiles: number | null;
}

/** Trail length over both groups: text as posted, bounds from the shortest to the
 * longest. Undefined when the post gives no length; all null when it says TBA. */
function findTrailLength(lines: string[]): TrailLength | undefined {
  const labelled = findValue(lines, "distance");
  let text: string | undefined;
  if (labelled) {
    const next = lines[labelled.line + 1] ?? "";
    text = /^(?:runner|walker)/i.test(next) && !isLabelled(next) ? `${labelled.value}, ${next}` : labelled.value;
    text = stripPlaceholder(text);
    if (!text) return { trailLengthText: null, trailLengthMinMiles: null, trailLengthMaxMiles: null };
  } else {
    const groups = new Map<string, string>();
    for (const line of lines) {
      const bare = GROUP_BARE_RE.exec(line);
      for (const m of [...line.matchAll(GROUP_MILES_RE), ...(bare ? [bare] : [])]) {
        const group = m[1].toLowerCase() === "runner" ? "Runners" : "Walkers";
        if (!groups.has(group)) groups.set(group, `${group} ${m[2]} miles`);
      }
    }
    if (groups.size === 0) return undefined;
    text = [...groups.values()].join(", ");
  }
  // "4.69 miles, trail will be A-A, one trail to rule them all…": keep the length.
  if (text.length > 80) text = text.split(/, |\. /)[0];
  // "1.8/2.6 mi runners" gives each half of the trail, so no bound can be read from it.
  const miles = /\d ?\/ ?\d/.test(text) ? [] : (text.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  return {
    trailLengthText: text,
    trailLengthMinMiles: miles.length > 0 ? Math.min(...miles) : null,
    trailLengthMaxMiles: miles.length > 0 ? Math.max(...miles) : null,
  };
}

/** Shiggy on the 1–5 scale. Null for a scale of 10, or one value per group. */
function readShiggy(label: string, value: string): number | null {
  const outOfFive = /^(\d(?:\.\d+)?) ?\/ ?5\b/.exec(value)?.[1];
  if (outOfFive) return parseShiggy(outOfFive).difficulty;
  if (label.includes("10") || (value.match(/\d+(?:\.\d+)?/g) ?? []).length !== 1) return null;
  return parseShiggy(value).difficulty;
}

/**
 * Parse the labelled lines of a DCH4 post. `text` needs a newline between
 * paragraphs: a value ends at the end of its line.
 */
export function parseDch4Body(text: string): {
  hares?: string;
  location?: string;
  mapUrl?: string;
  startTime?: string;
  cost?: string;
  /** Null when the label has no venue ("TBD"). */
  onAfter?: string | null;
  trailLength?: TrailLength;
  difficulty?: number | null;
  /** Labelled text that its own field could not hold. */
  notes: string[];
} {
  const lines = bodyLines(text);
  const notes: string[] = [];

  const onAfterValue = findValue(lines, "onAfter");
  const onAfterText = onAfterValue && withAddressLine(lines, onAfterValue.value, onAfterValue.line).text;
  const onAfter = onAfterText === undefined ? undefined : namedOnAfterVenue(onAfterText);
  if (onAfterText && onAfter === null && stripPlaceholder(onAfterText)) notes.push(`On After: ${onAfterText}`);

  const shiggy = findValue(lines, "shiggy");
  const difficulty = shiggy && readShiggy(shiggy.label, shiggy.value);
  if (shiggy && difficulty === null && stripPlaceholder(shiggy.value)) notes.push(`Shiggy: ${shiggy.value}`);

  const cost = findValue(lines, "cost")?.value;
  const time = findValue(lines, "time")?.value;
  return {
    hares: findHares(lines),
    ...findLocation(lines),
    startTime: time ? lastClockTime(time) : undefined,
    cost: cost?.replace(/^&(?=\d)/, "$"), // "Cost: &15"
    onAfter,
    trailLength: findTrailLength(lines),
    difficulty,
    notes,
  };
}

/** Post HTML as text, with a newline after each block and for each `<br>`. */
function htmlToLines($: cheerio.CheerioAPI, root: cheerio.Cheerio<never> | null): string {
  const scope = root ?? $.root();
  scope.find("br").replaceWith("\n");
  scope.find("p, div, li, h1, h2, h3, h4, h5, h6").append("\n");
  return scope.text();
}

/**
 * Generate a Google Maps search URL from a location string.
 */
function mapsUrl(location: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`;
}

/**
 * Process a single post (from either WordPress API or HTML scrape) into a RawEventData.
 * Returns null if the post cannot be parsed.
 */
function processPost(
  titleText: string,
  bodyText: string,
  postUrl: string,
  baseUrl: string,
  publishDate: Date,
): RawEventData | null {
  const parsed = parseDch4Title(titleText, publishDate);
  if (!parsed || !parsed.date) return null;

  const bodyFields = parseDch4Body(bodyText);

  let locationUrl = bodyFields.mapUrl;
  if (bodyFields.location && !locationUrl) {
    const gpsMatch = bodyFields.location.match(/([-\d.]+),\s*([-\d.]+)/);
    if (gpsMatch) {
      locationUrl = `https://www.google.com/maps/search/?api=1&query=${gpsMatch[1]},${gpsMatch[2]}`;
    } else {
      locationUrl = mapsUrl(bodyFields.location);
    }
  }

  const descParts = parsed.theme ? [parsed.theme, ...bodyFields.notes] : bodyFields.notes;

  return {
    date: parsed.date,
    kennelTags: ["dch4"],
    runNumber: parsed.runNumber,
    title: parsed.theme || `DCH4 Trail #${parsed.runNumber}`,
    hares: bodyFields.hares,
    location: bodyFields.location,
    locationUrl,
    startTime: parsed.startTime ?? bodyFields.startTime,
    cost: bodyFields.cost,
    onAfter: bodyFields.onAfter,
    ...bodyFields.trailLength,
    difficulty: bodyFields.difficulty,
    sourceUrl: postUrl.startsWith("http") ? postUrl : `${baseUrl.replace(/\/$/, "")}${postUrl}`,
    // Null clears the old summary, whose cost, distances and on-after have their own fields now.
    description: descParts.length > 0 ? descParts.join(" | ") : null,
  };
}

/**
 * DCH4 WordPress Trail Posts Scraper
 *
 * Scrapes dch4.org for trail announcements. DCH4 is one of the most active
 * DC kennels (2299+ trails). Each WordPress blog post contains trail number,
 * date, time, location, hares, distances, and more.
 *
 * Uses the WordPress REST API as primary fetch method (direct HTML scraping is
 * blocked by cloud IP detection). Falls back to HTML scraping if the API is
 * unavailable.
 */
export class DCH4Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const baseUrl = source.url || "https://dch4.org/";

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
    // About one post a week, so a post per three days covers the window. 100 is the API's limit.
    const perPage = Math.min(100, Math.max(20, Math.ceil(days / 3)));
    const wpResult = await fetchWordPressPosts(baseUrl, perPage);

    if (wpResult.error) return null;

    const events: RawEventData[] = [];

    for (const post of wpResult.posts) {
      const $ = cheerio.load(post.content);
      const bodyText = htmlToLines($, null);
      // Year-less titles infer their year from the post's publish date (#1074).
      // Fall back to "now" if the API omitted/garbled the date.
      const parsedDate = post.date ? new Date(post.date) : new Date();
      const publishDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
      const event = processPost(post.title, bodyText, post.url, baseUrl, publishDate);
      if (event) events.push(event);
    }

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
    const events: RawEventData[] = [];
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
    // HTML fallback exposes no per-post publish date; anchor year inference to
    // "now". The WordPress API path (primary) carries real publish dates.
    const publishDate = new Date();

    // Find all article post entries
    const articles = $("article.post, article.type-post, article[class*='post-'], .hentry").toArray();

    for (let i = 0; i < articles.length; i++) {
      const article = $(articles[i]);

      const titleEl = article.find(".entry-title a, h2.entry-title a, h2 a, h1.entry-title a").first();
      const titleText = titleEl.text().trim() || article.find(".entry-title, h2").first().text().trim();
      const postUrl = titleEl.attr("href") || baseUrl;

      if (!titleText) continue;

      const contentEl = article.find(".entry-content, .post-content").first();
      const bodyText = htmlToLines($, contentEl as never);
      const event = processPost(titleText, bodyText, postUrl, baseUrl, publishDate);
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
