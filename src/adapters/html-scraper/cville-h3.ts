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
  const at = labelLineIndex(lines, labels);
  // .at(), not [at]: -1 is handled first, and the result type admits undefined.
  const line = at < 0 ? undefined : lines.at(at);
  return line?.slice(line.indexOf(":") + 1).trim();
}

/** The lower-case label before a line's first colon, if any. */
function lineLabel(line: string): string | undefined {
  const colon = line.indexOf(":");
  return colon > 0 ? line.slice(0, colon).trim().toLowerCase() : undefined;
}

/** Index of the first line labelled with one of `labels`; -1 for none. */
function labelLineIndex(lines: string[], labels: string[]): number {
  return lines.findIndex((line) => labels.includes(lineLabel(line) ?? ""));
}

/** Value of the first matching "Label: value" line, without placeholders ("TBD"). */
function labelValue(lines: string[], labels: string[]): string | undefined {
  return stripPlaceholder(labelRaw(lines, labels));
}

const DATE_LABELS = ["date", "when", "date/time"];
const TIME_LABELS = ["time", "start time", "meet-up", "meet up"];
const WHERE_LABELS = ["where", "location", "start"];
/** Every label a trail post is read for: a line starting with one of these is never another label's value. */
const KNOWN_LABELS = new Set([
  ...DATE_LABELS, ...TIME_LABELS, ...WHERE_LABELS,
  "hare", "hares", "hares away", "distance", "shiggy", "hash cash", "cost", "what to expect", "what to bring", "bring",
]);

/**
 * Like {@link labelValue}, but an empty "Location:" whose venue sits on the next
 * line ("Location:" / "507 Shamrock Rd, …") takes that line.
 */
function labelValueOrNextLine(lines: string[], labels: string[]): string | undefined {
  const at = labelLineIndex(lines, labels);
  if (at < 0) return undefined;
  const own = stripPlaceholder(labelRaw(lines, labels));
  if (own) return own;
  const next = lines.at(at + 1);
  const nextLabel = next === undefined ? undefined : lineLabel(next);
  return nextLabel && KNOWN_LABELS.has(nextLabel) ? undefined : stripPlaceholder(next);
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

/**
 * A "Time:" line's start: an am/pm time, else the first four-digit 24-hour time
 * ("Show 1745, Pack away 1800pm" → "17:45"). Only for time labels: on a date
 * line the year "2026" would read as 20:26.
 */
export function parseTimeLabel(text: string): string | undefined {
  const meridiem = parseMeridiemClock(text);
  if (meridiem) return meridiem;
  const m = /\b([01]\d|2[0-3]):?([0-5]\d)\b/.exec(text);
  return m ? `${m[1]}:${m[2]}` : undefined;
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
  // "Pink Moon Trail updated!" → "Pink Moon Trail": the note isn't part of the name.
  const name = stripPlaceholder(trimEdgeChars(rest.join(" ").replace(/\s+updated!*$/i, ""), " :;,.–—-"));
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

/** "#719", "#713:", or "699" right after "Trail" or a lone "#" ("Trail # 680") → the run number. */
function runNumberWord(word: string, previous: string | undefined): number | undefined {
  const fromHash = extractHashRunNumber(word);
  if (fromHash !== undefined) return fromHash;
  if (previous?.toLowerCase() !== "trail" && previous !== "#") return undefined;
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
  /** A trail the post's title calls off ("CANCELLED!! CHHH Trail #686"): no event, and no widget row for its date. */
  | { kind: "cancelled"; date: string; runNumber?: number }
  | { kind: "skip" }
  | { kind: "error"; error: string };

/**
 * One trail post → one event. The date comes from a "Date:", "When:" or
 * "Date/Time:" line, else a numeric date in the title ("CHHH Trail #701 4-16-2026
 * …"), else a numbered trail's "trail this Thursday" in the body. Posts with
 * none are skipped when they aren't numbered trails (no-trail notices, the call
 * for hares) or only promise details; a numbered trail with no date is an error.
 */
export function parseTrailPost(post: WordPressComPage): PostParse {
  const lines = htmlLines(post.content);
  const title = parsePostTitle(post.title);
  const { runNumber, name } = title;
  const numberedTrail = runNumber !== undefined && !/\bsoon\b/i.test(post.title);
  const dateText = labelValue(lines, DATE_LABELS);
  // An un-numbered post can still announce a dated trail in its prose (#3763).
  const announced = dateText || numberedTrail || title.date ? undefined : announcedTrail(lines);
  const date = dateText
    ? parsePostDate(dateText, post.date)
    : titleDate(title, post.date) ?? (numberedTrail ? relativeBodyDate(lines, post.date) : announced?.date);
  if (dateText && !date) return { kind: "error", error: `unreadable Date line "${dateText}"` };
  if (!date) return numberedTrail ? { kind: "error", error: "trail post has no date" } : { kind: "skip" };
  // "CANCELLED!! CHHH Trail #686": the marker opens the title, so "… not cancelled" isn't one.
  if (/^\W*cancell?ed\b/i.test(post.title)) return { kind: "cancelled", date, runNumber };

  const where = parseWhere(labelValueOrNextLine(lines, WHERE_LABELS) ?? "");
  const length = parseTrailLength(labelValue(lines, ["distance"]));
  const shiggy = parseShiggy(labelValue(lines, ["shiggy"]));
  const notes = [labelValue(lines, ["what to expect"]), labelValue(lines, ["what to bring", "bring"])];
  const description = (announced ? lines.join("\n") : notes.filter(Boolean).join("\n")) || undefined;
  const timeText = labelValue(lines, TIME_LABELS);
  // "When: Sunday July 19th, 2026 1pm" carries the time too.
  const startTime = timeText ? parseTimeLabel(timeText) : (dateText && parseMeridiemClock(dateText)) || announced?.startTime;

  return {
    kind: "event",
    event: {
      date,
      kennelTags: [KENNEL_TAG],
      runNumber,
      title: name,
      hares: readHares(lines),
      startTime: startTime || undefined,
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
  if (readDate(dateText, later) === parsed) return correctYearTypo(parsed, publishedIso);
  const [, month, day] = parsed.split("-").map(Number);
  return inferYearClosestToPublish(day, month, publishedIso) ?? parsed;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** "YYYY-MM-DD" plus `days`. */
function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * A written year one too many: a post published 2024-07-23 for "25 July 2025".
 * When the same day in the publish year falls from 3 days before to 60 days
 * after publishing, the post is for that run, not one 13 months out. A post on
 * 28 Dec for "3 Jan 2027" keeps its year: 3 Jan of the publish year is long past.
 */
export function correctYearTypo(date: string, publishedIso: string): string {
  const publishedDay = publishedIso.slice(0, 10);
  const publishYear = Number.parseInt(publishedDay.slice(0, 4), 10);
  const [year, month, day] = date.split("-").map(Number);
  if (year !== publishYear + 1) return date;
  const sameDayThatYear = isoDate(publishYear, month, day);
  if (!sameDayThatYear) return date;
  const lead = (Date.parse(`${sameDayThatYear}T12:00:00Z`) - Date.parse(`${publishedDay}T12:00:00Z`)) / DAY_MS;
  return lead >= -3 && lead <= 60 ? sameDayThatYear : date;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/**
 * The day a numbered trail post with no date points at: "We will absolutely have
 * trail this Thursday." posted Tuesday 31 March → Thursday 2 April. The publish
 * date's first ten characters are the site's local date (WordPress.com writes
 * the site's offset).
 */
export function relativeBodyDate(lines: string[], publishedIso: string): string | undefined {
  const published = publishedIso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(published)) return undefined;
  for (const line of lines) {
    // Only a line about the trail itself: "rest up for this Sunday" is not the run.
    const match = /\btrail\b.*\bthis (sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.exec(line);
    if (!match) continue;
    const publishedWeekday = new Date(`${published}T12:00:00Z`).getUTCDay();
    return addDays(published, (WEEKDAYS.indexOf(match[1].toLowerCase()) - publishedWeekday + 7) % 7);
  }
  return undefined;
}

const WEEKDAY_WORD_RE = /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i;

/**
 * A trail announced in prose with a full date and a time: "…is blessing us with
 * a trail Saturday 9 January 2027, 1pm." (#3763). Needs the word "trail", a
 * weekday that matches a written year's date, and an am/pm time, so a notice
 * ("No trail Saturday …") or a passing mention of a date is not read as a run.
 */
export function announcedTrail(lines: string[]): { date: string; startTime: string } | undefined {
  for (const line of lines) {
    if (!/\btrail\b/i.test(line) || /\bno trail\b|\bcancell?ed\b/i.test(line)) continue;
    const weekday = WEEKDAY_WORD_RE.exec(line);
    const startTime = parseMeridiemClock(line);
    if (!weekday || !startTime || !/\b20\d{2}\b/.test(line)) continue;
    const date = readDate(line.slice(weekday.index), undefined);
    if (date && new Date(`${date}T12:00:00Z`).getUTCDay() === WEEKDAYS.indexOf(weekday[1].toLowerCase())) {
      return { date, startTime };
    }
  }
  return undefined;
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

/** Words that make a row's free text an event name ("… Drinking Practice"), not a hare's name ("Hotel California"). */
const EVENT_NAME_RE = /\b(?:trail|practice|walk|run|party|crawl|social|hash|moon)\b/i;

/**
 * "Boozy Lights Walk, Hare: Hotel California." → title and hares. Text without
 * a Hare label is the title when it names an event ("Annual Dirty Santa Holiday
 * Drinking Practice"); anything else ("5 March – Hotel California" is a hare)
 * stays description only.
 */
function widgetFields(text: string): Pick<RawEventData, "title" | "hares" | "description"> {
  const clean = trimEdgeChars(text, " .");
  const label = /\bhares?:/i.exec(clean);
  if (!label) return EVENT_NAME_RE.test(clean) ? { title: clean } : { description: clean };
  return {
    title: stripPlaceholder(trimEdgeChars(clean.slice(0, label.index), " ,;–-")),
    hares: normalizeHaresField(trimEdgeChars(clean.slice(label.index + label[0].length), " .")),
  };
}

type ParseError = NonNullable<ErrorDetails["parse"]>[number];

interface CollectedPosts {
  byDate: Map<string, RawEventData>;
  /** Dates a post calls off, with the trail's number: their widget rows are dropped too. */
  cancelled: Map<string, number | undefined>;
  parseErrors: ParseError[];
}

/** Trail posts by run date. Posts come newest first, so a later post for the same date wins. */
function collectPosts(posts: WordPressComPage[]): CollectedPosts {
  const byDate = new Map<string, RawEventData>();
  const cancelled = new Map<string, number | undefined>();
  const parseErrors: ParseError[] = [];
  for (const post of posts) {
    const parsed = parseTrailPost(post);
    if (parsed.kind === "error") parseErrors.push({ row: post.ID, error: parsed.error, rawText: post.title.slice(0, 200) });
    if (parsed.kind === "cancelled") cancelled.set(parsed.date, parsed.runNumber);
    if (parsed.kind !== "event") continue;
    if (byDate.has(parsed.event.date) || cancelled.has(parsed.event.date)) {
      console.warn(`CvilleH3: a newer post covers ${parsed.event.date}; dropping "${post.title}"`);
    } else {
      byDate.set(parsed.event.date, parsed.event);
    }
  }
  return { byDate, cancelled, parseErrors };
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
    const { byDate, cancelled, parseErrors } = collectPosts(postsResult.posts);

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
    // A trail post is the fuller record of the same run, so it beats the widget
    // row; a cancelled trail's row goes too.
    const widgetOnly = widget.events.filter((row) => !byDate.has(row.date) && !cancelled.has(row.date));
    const events = [...byDate.values(), ...widgetOnly].sort((a, b) => a.date.localeCompare(b.date));
    return applyDateWindow(
      {
        events,
        errors,
        // No URL: the stored run may link to its widget row or to an earlier post.
        // A run stored from the widget has a title and no number.
        cancelledRuns: Array.from(cancelled, ([date, runNumber]) => ({
          date, kennelTags: [KENNEL_TAG], runNumber, title: widget.events.find((row) => row.date === date)?.title,
        })),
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
