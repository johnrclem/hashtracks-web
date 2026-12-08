import type { CheerioAPI } from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { ErrorDetails, PaginationOutcome, RawEventData, ScrapeResult, SourceAdapter } from "../types";
import { hasAnyErrors } from "../types";
import { fetchWordPressComPosts, type WordPressComPage } from "../wordpress-api";
import {
  applyDateWindow,
  chronoParseDate,
  extractHashRunNumber,
  fetchHTMLPage,
  formatAmPmTime,
  isoDate,
  MONTHS,
  normalizeHaresField,
  stripHtmlTags,
  stripPlaceholder,
  trimEdgeChars,
} from "../utils";
import { isValidCoords } from "@/lib/geo";
import { parseShiggy, parseTrailLength } from "../trail-metrics";
import { inferYearClosestToPublish } from "../year-inference";

/**
 * cHARLOTtesville H3 (cvilleh3), cvillehash.com, a WordPress.com blog.
 *
 * - **Trail posts** (category Hareline) carry labelled lines: "Date: Sunday,
 *   15 Nov 2026", "Time: Show 12:45pm. Go 1:00 pm", "Hare: …", "Where: …",
 *   "Distance: …", "Shiggy: …", "Hash Cash: $7". Read through the WordPress.com
 *   API, so the home page's rate limit doesn't apply.
 * - **"2026 Hareline" sidebar widget** on the home page: a year-less row per
 *   planned date ("20 December, Sunday – Annual Dirty Santa …"). Only upcoming
 *   rows with real content become events. "Need Hare" / "No Trail" rows are
 *   skipped: a third of the 2026 "Need Hare" dates had no trail.
 */

const SITE_DOMAIN = "cvillehash.com";
const DEFAULT_BASE_URL = "https://cvillehash.com/";
const KENNEL_TAG = "cvilleh3";
/** Posts per fetch: the newest 100 reach back about two and a half years. */
const POSTS_PER_FETCH = 100;
/** Separators between a widget row's parts: "Off Cycle – 22 December, Tuesday – Boozy Lights Walk". */
const ROW_SEPARATOR = /–|—| - /;

/** Text lines of an HTML fragment: `<br>` and block ends become line breaks. */
export function htmlLines(html: string): string[] {
  return stripHtmlTags(html, "\n").split("\n").map((line) => line.trim()).filter(Boolean);
}

/** Text after the first "Label:" whose label is one of `labels` (lower-case); "" for an empty label, undefined for none. */
function labelRaw(lines: string[], labels: string[]): string | undefined {
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon > 0 && labels.includes(line.slice(0, colon).trim().toLowerCase())) {
      return line.slice(colon + 1).trim();
    }
  }
  return undefined;
}

/** Value of the first matching "Label: value" line, without placeholders ("TBD"). */
function labelValue(lines: string[], labels: string[]): string | undefined {
  return stripPlaceholder(labelRaw(lines, labels));
}

/** First clock time with am/pm in `text`: "Show 6pm", "12:45pm", "615pm" → "HH:MM". */
export function parseMeridiemClock(text: string): string | undefined {
  const m = /\b(\d{1,2})(?::?(\d{2}))?\s?([ap])\.?m\b/i.exec(text);
  if (!m) return undefined;
  const hour = Number.parseInt(m[1], 10);
  const minute = m[2] ? Number.parseInt(m[2], 10) : 0;
  if (hour < 1 || hour > 12 || minute > 59) return undefined;
  return formatAmPmTime(hour, minute, `${m[3]}m`);
}

interface Where {
  location?: string;
  locationUrl?: string;
  latitude?: number;
  longitude?: number;
}

/** "(38.1063731, -78.4542083) , Near Archer …" → coordinates plus the venue text; a bare map link → locationUrl. */
export function parseWhere(value: string): Where {
  if (/^https?:\/\//i.test(value)) return { locationUrl: value };
  const close = value.startsWith("(") ? value.indexOf(")") : -1;
  const [lat, lng] = close > 0 ? value.slice(1, close).split(",").map((part) => Number.parseFloat(part)) : [];
  if (lat === undefined || lng === undefined || !isValidCoords(lat, lng)) return { location: stripPlaceholder(value) };
  return { location: stripPlaceholder(trimEdgeChars(value.slice(close + 1), " ,;")), latitude: lat, longitude: lng };
}

/** "4-16-2026" or "6-18-26" (month first) as a whole word. */
const NUMERIC_DATE_RE = /^(\d{1,2})-(\d{1,2})-(\d{2}|\d{4})$/;

export interface PostTitle {
  runNumber?: number;
  /** The post's own name: "CHHH Trail 796: Who's Your Daddy" → "Who's Your Daddy". */
  name?: string;
  /** A numeric date written in the title: "CHHH Trail #701 4-16-2026 …" → "2026-04-16". */
  date?: string;
  /** The text after the run number when it holds a spelled-out date: "Trail 677 – 1 May" → "1 May". */
  dateText?: string;
}

/**
 * Run number, name and any numeric date in a post title. The name is whatever
 * follows the run number, without a numeric date; none when that is empty, a
 * spelled-out date ("Trail #697 Thursday 15 January 2026") or an "updated!" note.
 */
export function parsePostTitle(title: string): PostTitle {
  const words = title.split(/\s+/).filter(Boolean);
  let at = -1;
  let runNumber: number | undefined;
  for (let i = 0; i < words.length && runNumber === undefined; i++) {
    runNumber = runNumberWord(words[i], words[i - 1]);
    if (runNumber !== undefined) at = i;
  }
  const date = numericTitleDate(words);
  const rest = words.slice(at + 1).filter((word) => !NUMERIC_DATE_RE.test(word));
  const name = stripPlaceholder(trimEdgeChars(rest.join(" "), " :;,.–—-"));
  if (!name || name.toLowerCase().startsWith("updated")) return { runNumber, date };
  const hasDate = chronoParseDate(name, "en-US", undefined, { requireCertainDate: true }) !== null;
  return hasDate ? { runNumber, date, dateText: name } : { runNumber, name, date };
}

/** The first "4-16-2026" or "6-18-26" word as "YYYY-MM-DD". */
function numericTitleDate(words: string[]): string | undefined {
  const match = words.map((word) => NUMERIC_DATE_RE.exec(word)).find(Boolean);
  if (!match) return undefined;
  const year = Number.parseInt(match[3], 10);
  const fullYear = year < 100 ? 2000 + year : year;
  return isoDate(fullYear, Number.parseInt(match[1], 10), Number.parseInt(match[2], 10)) ?? undefined;
}

/** "#719", "#713:", or "699" right after "Trail" → the run number. */
function runNumberWord(word: string, previous: string | undefined): number | undefined {
  const fromHash = extractHashRunNumber(word);
  if (fromHash !== undefined) return fromHash;
  if (previous?.toLowerCase() !== "trail") return undefined;
  const digits = /^(\d{3,4})\b/.exec(word);
  return digits ? Number.parseInt(digits[1], 10) : undefined;
}

/**
 * Hares from a "Hare:" line. "Grape Gape, and Pegachu" → "Grape Gape, Pegachu"
 * before the shared normalizer sorts the names. A line holding only a
 * placeholder ("TBD") clears stored hares (null); no line keeps them (undefined).
 */
function readHares(lines: string[]): string | null | undefined {
  const raw = labelRaw(lines, ["hare", "hares"]);
  if (raw === undefined) return undefined;
  return normalizeHaresField(stripPlaceholder(raw)?.replaceAll(/,\s*and\s/gi, ", ")) ?? null;
}

export type PostParse =
  | { kind: "event"; event: RawEventData }
  | { kind: "skip" }
  | { kind: "error"; error: string };

/**
 * One trail post → one event. The date comes from a "Date:" or "When:" line, or
 * else a numeric date in the title ("CHHH Trail #701 4-16-2026 …"). Posts with
 * neither are skipped when they aren't numbered trails (no-trail notices, the
 * call for hares) or only promise details; a numbered trail with no date is an error.
 */
export function parseTrailPost(post: WordPressComPage): PostParse {
  const lines = htmlLines(post.content);
  const title = parsePostTitle(post.title);
  const { runNumber, name } = title;
  const dateText = labelValue(lines, ["date", "when"]);
  const date = dateText ? parsePostDate(dateText, post.date) : titleDate(title, post.date);
  if (dateText && !date) return { kind: "error", error: `unreadable Date line "${dateText}"` };
  if (!date) {
    const numberedTrail = runNumber !== undefined && !/\bsoon\b/i.test(post.title);
    return numberedTrail ? { kind: "error", error: "trail post has no date" } : { kind: "skip" };
  }

  const where = parseWhere(labelValue(lines, ["where", "location", "start"]) ?? "");
  const length = parseTrailLength(labelValue(lines, ["distance"]));
  const shiggy = parseShiggy(labelValue(lines, ["shiggy"]));
  const notes = [labelValue(lines, ["what to expect"]), labelValue(lines, ["what to bring", "bring"])];
  const description = notes.filter(Boolean).join("\n") || undefined;
  // "When: Sunday July 19th, 2026 1pm" carries the time too.
  const timeText = labelValue(lines, ["time", "start time", "meet-up", "meet up"]) ?? dateText;

  return {
    kind: "event",
    event: {
      date,
      kennelTags: [KENNEL_TAG],
      runNumber,
      title: name,
      hares: readHares(lines),
      startTime: timeText ? parseMeridiemClock(timeText) : undefined,
      location: where.location,
      locationUrl: where.locationUrl,
      latitude: where.latitude,
      longitude: where.longitude,
      cost: labelValue(lines, ["hash cash", "cost"]),
      trailLengthText: length.text,
      trailLengthMinMiles: length.min,
      trailLengthMaxMiles: length.max,
      difficulty: shiggy.difficulty,
      description,
      sourceUrl: post.URL || undefined,
    },
  };
}

/**
 * The date a numbered trail's title gives: "4-16-2026", or a spelled-out "1 May"
 * after the run number. Un-numbered titles give none: "No trail tonight- Thursday
 * 2-5-26" is a notice, not a run.
 */
function titleDate(title: PostTitle, publishedIso: string): string | undefined {
  if (title.runNumber === undefined) return undefined;
  if (title.date) return title.date;
  return (title.dateText && parsePostDate(title.dateText, publishedIso)) || undefined;
}

/**
 * A post's "Date:" line. A year-less "Sunday, April 19" takes the year closest to
 * the publish date: "January 3" posted on 28 Dec is next year's, and "18 June"
 * posted that evening stays this year's. A written year, "2026" or "3 Jan 27", is kept.
 */
function parsePostDate(dateText: string, publishedIso: string): string | null {
  const published = publishedIso ? new Date(publishedIso) : undefined;
  const parsed = readDate(dateText, published);
  if (!parsed || !published) return parsed;
  // chrono fills a missing year from the reference date, so a written year is
  // one that survives moving the reference two years on.
  const later = new Date(published);
  later.setUTCFullYear(published.getUTCFullYear() + 2);
  if (readDate(dateText, later) === parsed) return parsed;
  const [, month, day] = parsed.split("-").map(Number);
  return inferYearClosestToPublish(day, month, publishedIso) ?? parsed;
}

function readDate(text: string, reference: Date | undefined): string | null {
  return chronoParseDate(text, "en-US", reference, { requireCertainDate: true });
}

/** Row openings that mean no confirmed run: "Need Hare", "No Trail", "Possible travel hasher …", "TBD". */
const EMPTY_ROW_PREFIXES = ["need hare", "hare needed", "hares needed", "no trail", "possible", "tbd", "tba"];

function isEmptyRow(text: string): boolean {
  const lower = text.toLowerCase();
  return EMPTY_ROW_PREFIXES.some((prefix) => lower.startsWith(prefix)) || stripPlaceholder(text) === undefined;
}

/** "20 December, Sunday" or "3 Sept" → day and month; undefined for anything else. */
function readDayMonth(text: string): { day: number; month: number } | undefined {
  const [dayToken, monthToken = ""] = text.split(/[\s,]+/);
  const word = monthToken.toLowerCase();
  const month = MONTHS[word] ?? (word === "sept" ? 9 : undefined);
  const day = /^\d{1,2}$/.test(dayToken) ? Number.parseInt(dayToken, 10) : undefined;
  return day !== undefined && month !== undefined ? { day, month } : undefined;
}

export interface WidgetRows {
  events: RawEventData[];
  /** Why the widget could not be read: missing, not for the current year, or no dated rows. */
  problem?: string;
}

/**
 * Upcoming rows of the home page's "YYYY Hareline" widget. The year comes only
 * from the heading; a missing heading, a past year or a widget with no dated
 * rows (past ones included) gives a problem and no rows.
 */
export function parseHarelineWidget($: CheerioAPI, today: string, sourceUrl: string): WidgetRows {
  const heading = $(".widget-title")
    .filter((_, el) => /^\d{4}\s+hareline$/i.test($(el).text().trim()))
    .first();
  if (heading.length === 0) return { events: [], problem: 'no "YYYY Hareline" widget on the home page' };
  const year = Number.parseInt(heading.text().trim(), 10);
  if (year < Number.parseInt(today.slice(0, 4), 10)) {
    return { events: [], problem: `the hareline widget is still for ${year}` };
  }

  const events: RawEventData[] = [];
  let datedRows = 0;
  heading
    .closest(".widget")
    .find("li, p")
    .each((_, el) => {
      const parts = $(el).text().replace(/\s+/g, " ").split(ROW_SEPARATOR).map((part) => part.trim()).filter(Boolean);
      const dateAt = parts.findIndex((part) => readDayMonth(part) !== undefined);
      const when = dateAt >= 0 ? readDayMonth(parts[dateAt]) : undefined;
      if (!when) return;
      datedRows++;
      const date = isoDate(year, when.month, when.day);
      const text = parts.slice(dateAt + 1).join(" – ");
      if (!date || date < today || !text || isEmptyRow(text)) return;
      events.push({ ...widgetFields(text), date, kennelTags: [KENNEL_TAG], sourceUrl });
    });
  if (datedRows === 0) return { events: [], problem: `the ${year} hareline widget has no dated rows` };
  return { events };
}

/** "Boozy Lights Walk, Hare: Hotel California." → title and hares; text without a Hare label is description only. */
function widgetFields(text: string): Pick<RawEventData, "title" | "hares" | "description"> {
  const clean = trimEdgeChars(text, " .");
  const label = /\bhares?:/i.exec(clean);
  if (!label) return { description: clean };
  return {
    title: stripPlaceholder(trimEdgeChars(clean.slice(0, label.index), " ,;–-")),
    hares: normalizeHaresField(trimEdgeChars(clean.slice(label.index + label[0].length), " .")),
  };
}

type ParseError = NonNullable<ErrorDetails["parse"]>[number];

/** Trail posts by run date. Posts come newest first, so a later post for the same date wins. */
function collectPosts(posts: WordPressComPage[]): { byDate: Map<string, RawEventData>; parseErrors: ParseError[] } {
  const byDate = new Map<string, RawEventData>();
  const parseErrors: ParseError[] = [];
  for (const post of posts) {
    const parsed = parseTrailPost(post);
    if (parsed.kind === "error") parseErrors.push({ row: post.ID, error: parsed.error, rawText: post.title.slice(0, 200) });
    if (parsed.kind !== "event") continue;
    if (byDate.has(parsed.event.date)) {
      console.warn(`CvilleH3: two posts for ${parsed.event.date}; keeping the newer one, dropping "${post.title}"`);
    } else {
      byDate.set(parsed.event.date, parsed.event);
    }
  }
  return { byDate, parseErrors };
}

export class CvilleH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const baseUrl = source.url || DEFAULT_BASE_URL;
    const days = options?.days ?? source.scrapeDays ?? 365;
    const today = new Date().toISOString().slice(0, 10);
    const config = (source.config ?? {}) as { useResidentialProxy?: unknown };

    const [postsResult, home] = await Promise.all([
      fetchWordPressComPosts(SITE_DOMAIN, { number: POSTS_PER_FETCH }),
      fetchHTMLPage(baseUrl, { useResidentialProxy: config.useResidentialProxy === true }),
    ]);

    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    if (postsResult.error) {
      errors.push(`CvilleH3 posts: ${postsResult.error.message}`);
      errorDetails.fetch = [
        { url: `wordpress.com posts for ${SITE_DOMAIN}`, message: postsResult.error.message, status: postsResult.error.status },
      ];
    }
    const { byDate, parseErrors } = collectPosts(postsResult.posts);

    const widget: WidgetRows = home.ok ? parseHarelineWidget(home.$, today, baseUrl) : { events: [] };
    if (!home.ok) errors.push(...home.result.errors);
    if (widget.problem) parseErrors.push({ row: 0, error: widget.problem });
    // Upcoming runs often appear only in the widget, so an unread widget must
    // keep reconcile from cancelling them; the posts still go through.
    const pagination: PaginationOutcome = {
      kennelPageFetchErrors: home.ok ? 0 : 1,
      kennelPagesStopReason: widget.problem ?? null,
    };

    if (parseErrors.length) errorDetails.parse = parseErrors;
    // A trail post is the fuller record of the same run, so it beats the widget row.
    const widgetOnly = widget.events.filter((row) => !byDate.has(row.date));
    const events = [...byDate.values(), ...widgetOnly].sort((a, b) => a.date.localeCompare(b.date));
    return applyDateWindow(
      {
        events,
        errors,
        errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
        structureHash: home.ok ? home.structureHash : undefined,
        pagination,
        diagnosticContext: {
          fetchMethod: "wordpress-com-api+html",
          postsFetched: postsResult.posts.length,
          widgetRows: widget.events.length,
          ...pagination,
        },
      },
      days,
    );
  }
}
