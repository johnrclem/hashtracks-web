import * as cheerio from "cheerio";
import type { CheerioAPI } from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { ErrorDetails, ParseError, RawEventData, ScrapeResult, SourceAdapter } from "../types";
import { fetchWordPressComPosts, type WordPressComPage } from "../wordpress-api";
import {
  applyDateWindow,
  chronoParseDate,
  decodeEntities,
  extractHashRunNumber,
  fetchHTMLPage,
  isoDate,
  MONTHS,
  normalizeHaresField,
  stripPlaceholder,
  trimEdgeChars,
} from "../utils";
import { inferYearClosestToPublish } from "../year-inference";
import { parseShiggy, parseTrailLength } from "./tidewater-h3";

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
const DASHES = ["–", "—", " - "];

/** Text lines of an HTML fragment: `<br>` and block ends become line breaks. */
export function htmlLines(html: string): string[] {
  const $ = cheerio.load(html);
  $("br").replaceWith("\n");
  $("p, div, li, h1, h2, h3, h4, h5, h6").append("\n");
  return $.root()
    .text()
    .split("\n")
    .map((line) => decodeEntities(line).replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

/** Value of the first "Label: value" line whose label is one of `labels` (lower-case). */
function labelValue(lines: string[], labels: string[]): string | undefined {
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon > 0 && labels.includes(line.slice(0, colon).trim().toLowerCase())) {
      return stripPlaceholder(line.slice(colon + 1));
    }
  }
  return undefined;
}

/** First clock time with am/pm in `text`: "Show 6pm", "12:45pm", "615pm" → "HH:MM". */
export function parseMeridiemClock(text: string): string | undefined {
  const m = /\b(\d{1,2})(?::?(\d{2}))?\s?([ap])\.?m\b/i.exec(text);
  if (!m) return undefined;
  const hour = Number.parseInt(m[1], 10);
  const minute = m[2] ? Number.parseInt(m[2], 10) : 0;
  if (hour < 1 || hour > 12 || minute > 59) return undefined;
  const hour24 = (hour % 12) + (m[3].toLowerCase() === "p" ? 12 : 0);
  return `${String(hour24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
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
  if (!value.startsWith("(")) return { location: stripPlaceholder(value) };
  const close = value.indexOf(")");
  if (close < 0) return { location: stripPlaceholder(value) };
  const [lat, lng] = value.slice(1, close).split(",").map((part) => Number.parseFloat(part));
  const location = stripPlaceholder(trimEdgeChars(value.slice(close + 1), " ,;"));
  const valid = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  return valid ? { location, latitude: lat, longitude: lng } : { location: stripPlaceholder(value) };
}

/**
 * Run number and the post's own name from its title: "CHHH Trail 796: Who's Your
 * Daddy" → 796 and "Who's Your Daddy". The name is whatever follows the run
 * number; none when that is empty, a date ("Trail #697 Thursday 15 January
 * 2026") or an "updated!" note.
 */
export function parsePostTitle(title: string): { runNumber?: number; name?: string } {
  const words = title.split(/\s+/).filter(Boolean);
  const at = words.findIndex((word, i) => runNumberWord(word, words[i - 1]) !== undefined);
  const runNumber = at >= 0 ? runNumberWord(words[at], words[at - 1]) : undefined;
  const rest = trimEdgeChars(words.slice(at + 1).join(" "), " :;,.–—-");
  const name = stripPlaceholder(rest);
  if (!name || name.toLowerCase().startsWith("updated")) return { runNumber };
  const hasDate = chronoParseDate(normalizeMonthWord(name), "en-US", undefined, { requireCertainDate: true }) !== null;
  return { runNumber, name: hasDate ? undefined : name };
}

/** "#719", "#713:", or "699" right after "Trail" → the run number. */
function runNumberWord(word: string, previous: string | undefined): number | undefined {
  const fromHash = extractHashRunNumber(word);
  if (fromHash !== undefined) return fromHash;
  if (previous?.toLowerCase() !== "trail") return undefined;
  const digits = /^(\d{3,4})\b/.exec(word);
  return digits ? Number.parseInt(digits[1], 10) : undefined;
}

/** "Grape Gape, and Pegachu" → "Grape Gape, Pegachu" before the shared normalizer sorts the names. */
function cleanHares(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const names = value.split(",").map((name) => {
    const trimmed = name.trim();
    return trimmed.toLowerCase().startsWith("and ") ? trimmed.slice(4) : trimmed;
  });
  return normalizeHaresField(names.filter(Boolean).join(", "));
}

export type PostParse =
  | { kind: "event"; event: RawEventData }
  | { kind: "skip" }
  | { kind: "error"; error: string };

/**
 * One trail post → one event. Posts without a "Date:" line (no-trail notices,
 * "details will post soon", the hareline call for hares) are skipped.
 */
export function parseTrailPost(post: WordPressComPage): PostParse {
  const lines = htmlLines(post.content);
  const dateText = labelValue(lines, ["date"]);
  if (!dateText) return { kind: "skip" };
  const date = parsePostDate(dateText, post.date);
  if (!date) return { kind: "error", error: `unreadable Date line "${dateText}"` };

  const where = parseWhere(labelValue(lines, ["where", "location"]) ?? "");
  const length = parseTrailLength(labelValue(lines, ["distance"]));
  const shiggy = parseShiggy(labelValue(lines, ["shiggy"]));
  const notes = [labelValue(lines, ["what to expect"]), labelValue(lines, ["what to bring"])];
  const description = notes.filter(Boolean).join("\n") || undefined;
  const timeText = labelValue(lines, ["time", "start time", "meet-up", "meet up"]);
  const { runNumber, name } = parsePostTitle(post.title);

  return {
    kind: "event",
    event: {
      date,
      kennelTags: [KENNEL_TAG],
      runNumber,
      title: name,
      hares: cleanHares(labelValue(lines, ["hare", "hares"])),
      startTime: timeText ? parseMeridiemClock(timeText) : undefined,
      location: where.location,
      locationUrl: where.locationUrl,
      latitude: where.latitude,
      longitude: where.longitude,
      cost: labelValue(lines, ["hash cash"]),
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
 * A post's "Date:" line. A year-less "Sunday, April 19" takes the year closest to
 * the publish date: "January 3" posted on 28 Dec is next year's, and "18 June"
 * posted that evening stays this year's.
 */
function parsePostDate(dateText: string, publishedIso: string): string | null {
  const text = normalizeMonthWord(dateText);
  const parsed = chronoParseDate(text, "en-US", publishedIso ? new Date(publishedIso) : undefined, {
    requireCertainDate: true,
  });
  if (!parsed || /\b\d{4}\b/.test(text) || !publishedIso) return parsed;
  const [, month, day] = parsed.split("-").map(Number);
  return inferYearClosestToPublish(day, month, publishedIso) ?? parsed;
}

/** The site writes "3 Sept 2026"; chrono reads "Sep". */
function normalizeMonthWord(text: string): string {
  return text.replace(/\bSept\b/gi, "Sep");
}

/** Row openings that mean no confirmed run: "Need Hare", "No Trail", "Possible travel hasher …", "TBD". */
const EMPTY_ROW_PREFIXES = ["need hare", "hare needed", "hares needed", "no trail", "possible", "tbd", "tba"];

function isEmptyRow(text: string): boolean {
  const lower = text.toLowerCase();
  return EMPTY_ROW_PREFIXES.some((prefix) => lower.startsWith(prefix)) || stripPlaceholder(text) === undefined;
}

/** "20 December, Sunday" → day and month; undefined for anything else. */
function readDayMonth(text: string): { day: number; month: number } | undefined {
  const [dayToken, monthToken] = text.split(/[\s,]+/);
  const month = MONTHS[(monthToken ?? "").toLowerCase()];
  const day = /^\d{1,2}$/.test(dayToken ?? "") ? Number.parseInt(dayToken, 10) : undefined;
  return day !== undefined && month !== undefined ? { day, month } : undefined;
}

function splitOnDashes(row: string): string[] {
  let parts = [row];
  for (const dash of DASHES) parts = parts.flatMap((part) => part.split(dash));
  return parts.map((part) => part.trim()).filter(Boolean);
}

export interface WidgetRows {
  events: RawEventData[];
  /** Why no rows were read, when the widget is missing or not for the current year. */
  problem?: string;
}

/**
 * Upcoming rows of the home page's "YYYY Hareline" widget. The year comes only
 * from the heading; a missing heading or a past year gives no rows.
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
  heading
    .closest(".widget")
    .find("li, p")
    .each((_, el) => {
      const parts = splitOnDashes($(el).text().replace(/\s+/g, " ").trim());
      const dateAt = parts.findIndex((part) => readDayMonth(part) !== undefined);
      if (dateAt < 0) return;
      const when = readDayMonth(parts[dateAt]);
      const date = when ? isoDate(year, when.month, when.day) : null;
      const text = parts.slice(dateAt + 1).join(" – ");
      if (!date || date < today || !text || isEmptyRow(text)) return;
      events.push({ ...widgetFields(text), date, kennelTags: [KENNEL_TAG], sourceUrl });
    });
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

export class CvilleH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(source: Source, options?: { days?: number }): Promise<ScrapeResult> {
    const baseUrl = source.url || DEFAULT_BASE_URL;
    const days = options?.days ?? source.scrapeDays ?? 365;
    const today = new Date().toISOString().slice(0, 10);
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    const parseErrors: ParseError[] = [];

    const [postsResult, home] = await Promise.all([
      fetchWordPressComPosts(SITE_DOMAIN, { number: POSTS_PER_FETCH }),
      fetchHTMLPage(baseUrl),
    ]);

    const byDate = new Map<string, RawEventData>();
    if (postsResult.error) {
      errors.push(`CvilleH3 posts: ${postsResult.error.message}`);
      errorDetails.fetch = [
        { url: `wordpress.com posts for ${SITE_DOMAIN}`, message: postsResult.error.message, status: postsResult.error.status },
      ];
    }
    // Newest first, so a later post for the same date wins over an earlier one.
    for (const post of postsResult.posts) {
      const parsed = parseTrailPost(post);
      if (parsed.kind === "error") {
        parseErrors.push({ row: post.ID, error: parsed.error, rawText: post.title.slice(0, 200) });
      } else if (parsed.kind === "event") {
        if (byDate.has(parsed.event.date)) {
          console.warn(`CvilleH3: two posts for ${parsed.event.date}; keeping the newer one, dropping "${post.title}"`);
        } else {
          byDate.set(parsed.event.date, parsed.event);
        }
      }
    }

    let widget: WidgetRows = { events: [] };
    if (home.ok) {
      widget = parseHarelineWidget(home.$, today, baseUrl);
      if (widget.problem) parseErrors.push({ row: 0, error: widget.problem });
    } else {
      errors.push(...home.result.errors);
    }
    // A trail post is the fuller record of the same run.
    for (const row of widget.events) if (!byDate.has(row.date)) byDate.set(row.date, row);

    if (parseErrors.length) errorDetails.parse = parseErrors;
    const events = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
    return applyDateWindow(
      {
        events,
        errors,
        errorDetails: errorDetails.fetch || errorDetails.parse ? errorDetails : undefined,
        structureHash: home.ok ? home.structureHash : undefined,
        diagnosticContext: {
          fetchMethod: "wordpress-com-api+html",
          postsFetched: postsResult.posts.length,
          widgetRows: widget.events.length,
        },
      },
      days,
    );
  }
}
