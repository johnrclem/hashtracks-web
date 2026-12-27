/**
 * Kansas City Hash House Harriers (KCH3) WordPress Trail Scraper
 *
 * Scrapes kansascityh3.com for trail announcements via the WordPress REST API.
 * Post titles contain dates like "14 March Snake Saturday Trail" or
 * "21 March 2026 SHHHHHHH Trail". The body is free text with labeled lines
 * (Meetup, Hash Cash, Hare, Location, On-After, …); it becomes the description
 * whole, and the lines that name a field fill that field too.
 *
 * If a post title contains "PNH3" or "Pearl Necklace", the event is tagged
 * as the sister kennel `pnh3` instead of `kch3`.
 *
 * Uses fetchWordPressPosts() from the shared WordPress API utility.
 */

import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult } from "../types";
import { dogFriendlyFrom } from "../google-calendar/template-fields";
import { cleanOnAfterText } from "../on-after-text";
import { parseShiggy, parseTrailLength } from "../trail-metrics";
import { fetchAllWordPressPosts, type WordPressPost } from "../wordpress-api";
import {
  applyDateWindow,
  buildDateWindow,
  chronoParseDate,
  cleanLocationName,
  htmlToNewlineText,
  parsePublishDate,
} from "../utils";

/** Default start time when the meetup line is missing or unparseable. */
const DEFAULT_START_TIME = "14:00";

/** An hour, with or without minutes, that is no part of a longer number ("10310 Mastin St"). */
const HOUR_RE = /(?<![\d:.$#])(\d{1,2})(?::(\d\d))?(?![\d:])/g;
/** The end of a range, "-10:35", whose "a.m." covers the start as well. */
const RANGE_END_RE = /^\s?-\s?(\d{1,2})(?::\d\d)?/;
const MERIDIEM_RE = /^\s?([ap])(?:\.?\s?m\b|\b)/i;
const MILITARY_TIME_RE = /^([01]\d|2[0-3])([0-5]\d)\b/;

interface TimeMention {
  time: string;
  /** Where the text after the time starts. */
  end: number;
}

/** 24-hour value of an hour with a.m. / p.m.; in "11:30-1 p.m." the marker belongs to the end only. */
function withMeridiem(hour: number, marker: string, rangeEnd: string | undefined): number {
  const crossesNoon = rangeEnd !== undefined && Number.parseInt(rangeEnd, 10) % 12 < hour % 12;
  const isPm = marker.toLowerCase() === "p" && !crossesNoon;
  return (hour % 12) + (isPm ? 12 : 0);
}

/** A bare hour: hashes start in the afternoon or evening, and one at 8 to 11 is a morning trail. */
const withoutMeridiem = (hour: number): number => (hour >= 1 && hour <= 7 ? hour + 12 : hour);

/**
 * The first time in the text of a Meetup line: "2 p.m.", "1400", "6", "10-10:35 a.m.",
 * "2:00 at: Fox & Hound". A bare number counts only where the line starts with it, so a
 * street number is no time. Undefined when there is none ("early as you want") or it is a
 * joke ("1:69", #1874).
 */
function findMeetupTime(text: string): TimeMention | undefined {
  const lead = text.length - text.replace(/^[\s:@]*(?:at\s)?\s*/i, "").length;
  const line = text.slice(lead);
  const military = MILITARY_TIME_RE.exec(line);
  if (military) return { time: `${military[1]}:${military[2]}`, end: lead + 4 };

  for (const m of line.matchAll(HOUR_RE)) {
    const hour = Number.parseInt(m[1], 10);
    const minutes = m[2] ?? "00";
    if (hour > 23 || Number.parseInt(minutes, 10) > 59) continue;
    const afterHour = m.index + m[0].length;
    const range = RANGE_END_RE.exec(line.slice(afterHour));
    const afterRange = afterHour + (range?.[0].length ?? 0);
    const marker = hour <= 12 ? MERIDIEM_RE.exec(line.slice(afterRange)) : null;
    if (!marker && !m[2] && m.index > 0) continue;
    const hour24 = marker ? withMeridiem(hour, marker[1], range?.[1]) : withoutMeridiem(hour);
    return {
      time: `${String(hour24).padStart(2, "0")}:${minutes}`,
      end: lead + afterRange + (marker?.[0].length ?? 0),
    };
  }
  return undefined;
}

/** "HH:MM" of a Meetup line (see `findMeetupTime`), or the kennel's usual 2 p.m. */
export function parseKCH3Time(timeStr?: string): string {
  return (timeStr && findMeetupTime(timeStr)?.time) || DEFAULT_START_TIME;
}

/**
 * Drop a leading parenthetical *label* from a captured location — but only when
 * the parenthetical is immediately followed (after spaces) by a colon, i.e. it
 * was a "Location (label): venue" annotation. A parenthetical that is part of
 * the venue itself ("(near the fountain) Central Park", no following colon) is
 * left intact. Procedural (no regex) so the location-matching regexes stay
 * simple and linear (#2019).
 */
export function stripLeadingParenLabel(value: string): string {
  if (!value.startsWith("(")) return value;
  const close = value.indexOf(")");
  if (close === -1) return value;
  let i = close + 1;
  while (i < value.length && (value[i] === " " || value[i] === "\t")) i++;
  if (value[i] !== ":") return value; // not a label — leave the venue paren alone
  i++; // skip the colon
  while (i < value.length && (value[i] === " " || value[i] === "\t")) i++;
  return value.slice(i).trim();
}

const MEETUP_RE = /\bMeet[ -]?up\b[^\d:@]*?(?:check in)?[:@]?\s*(\S.*)$/i;
/** Posts without a Meetup line: "We will meet at 6:30 a.m.", "10:00 a.m. start". */
const GATHERING_RE = /\b(?:meet|gather|start)\b/i;
const CLOCK_WITH_MERIDIEM_RE = /\d\s?[ap]\.?m\b/i;

/**
 * "Hare: PMS", "Hare(s): …", "Hares Buzz and TC Jerk", "Ye Captain Hares: …". Only at the
 * start of a line: "share with your friends" and "ready to hare with a friend" name nobody.
 */
const HARES_LABELLED_RE = /^(?:Ye Captain )?(?:Hares?|Harriettes)\s?(?:\(s\))?\s?:\s*(\S.*)$/i;
const HARES_BARE_RE = /^(?:Hares?|HARES?) ([A-Z].*)$/;

const HASH_CASH_RE = /^(?:Hash\s*Cash|Cost)\b[\s:–-]*(\S.*)$/i;
/** Longest Hash Cash line that is a price; past it the hares are telling a story. */
const COST_MAX_LENGTH = 60;
const LEADING_PRICE_RE = /^\$[\d.]*\d/;

/** "On-After: X", "On After – X", "On-After at X"; not "On-After-After:" or "On-after festivities …". */
const ON_AFTER_RE = /^On[- ]After\s*(?!-After)(?:[:–-]\s*(?:at\s)?|at\s)\s*(\S.*)$/i;
/** "Prelube: X" and "Show up early for pre-lube at X!". */
const PRELUBE_LABELLED_RE = /^Pre-?lube\s?:\s*(\S.*)$/i;
const PRELUBE_AT_RE = /\bpre-?lube at ([^.!]+)/i;

const LENGTH_LABEL_RE = /^(?:Trail )?(?:Length|Distance)\s?:\s*(\S.*)$/i;
const MILES_RE = /(\d[\d.]*)(?:-ish)?[ -]miles?\b(?! (?:out|from|away))/gi;
/** "1-" or "2.69 to " right before the figure: the start of a range. */
const RANGE_START_RE = /(?:^|[^\d.])(\d[\d.]*)\s?(?:-|–|to|and)\s?$/i;
const SHIGGY_RE = /^Shiggy\s?:\s*(\S.*)$/i;
/** Hash slang for a dog on trail, and the pets the site also writes for dogs. */
const DOG_SLANG_RE = /\b(?:T\.?U\.?R\.?D\.?s?|pets?)(?=[ :])/gi;
const DOG_STATEMENT_RE = /\bdogs?(?:[- ]friendly| ?:| welcome)/i;

/** A line that ends in a Kansas City area ZIP code: "Cliffs Tap House 3044 Gillham Rd, Kansas City, MO 64108". */
const STREET_ADDRESS_LINE_RE = /\b(?:MO|KS),? \d{5}\)?\.?$/;
const NOT_THE_START_RE = /\b(?:on[- ]after|brunch|pre-?lube|parking is)\b/i;
const VENUE_AFTER_TIME_RE = /\b(?:at:?|(?=near\b|just outside\b)) ?(\D.*)$/i;

/** First capture of the first line that matches one of the patterns. */
function firstLine(lines: string[], ...patterns: RegExp[]): string | undefined {
  for (const pattern of patterns) {
    for (const line of lines) {
      const value = pattern.exec(line)?.[1]?.trim();
      if (value) return value;
    }
  }
  return undefined;
}

/** The line that says when to meet, from its time on. */
function findMeetup(lines: string[]): string | undefined {
  const labelled = firstLine(lines, MEETUP_RE);
  if (labelled) return labelled;
  return lines.find((line) => GATHERING_RE.test(line) && CLOCK_WITH_MERIDIEM_RE.test(line));
}

/** The venue a Meetup line names after its time: "9 a.m. at C. Lee Kenagy Park 79th Street & …". */
function venueOnMeetupLine(meetup: string | undefined): string | undefined {
  const time = meetup ? findMeetupTime(meetup) : undefined;
  if (!meetup || !time) return undefined;
  const [sameEntry] = meetup.slice(time.end).split(" / ");
  return VENUE_AFTER_TIME_RE.exec(sameEntry)?.[1].split(/ Google (?:maps )?link/i)[0].trim();
}

/** Where to meet: a labelled line, else the Meetup line, else a street address on a line of its own (#4084). */
function findLocation(lines: string[], meetup: string | undefined): string | undefined {
  // Match each label only at the START of a line and capture same-line text, so
  // prose ("just in time for the start of the winter Olympics") names no venue
  // (#2110 follow-up). The site often writes "Location <venue>" without a colon;
  // bare "Start", "Where" and "Venue" REQUIRE it, which rejects "Start Time 3 p.m."
  // and "Start @ Private Home:" (address on the next line).
  const labelled = firstLine(
    lines,
    /^(?:Start |Starting )?Location(?: Details)?\s?:?\s*([^\s:].*)$/i,
    /^(?:Where|Venue):\s*(\S.*)$/i,
    /^Start:\s*(\S.*)$/i,
  );
  // "(also prelube and on-after): Helen's …": drop the label (#2019).
  if (labelled) return stripLeadingParenLabel(labelled);
  return venueOnMeetupLine(meetup)
    ?? lines.find((line) => STREET_ADDRESS_LINE_RE.test(line) && !NOT_THE_START_RE.test(line));
}

type TrailFields = Pick<
  RawEventData,
  "trailLengthText" | "trailLengthMinMiles" | "trailLengthMaxMiles" | "difficulty" | "dogFriendly"
>;

/** "Distance:1-2 miles for Turkeys and 3-4 miles for Eagles" → "1-2 miles / 3-4 miles", 1 to 4. */
function parseLength(lines: string[]): TrailFields {
  const mentions = lines.flatMap((line) =>
    [...line.matchAll(MILES_RE)].map((m) => {
      const start = RANGE_START_RE.exec(line.slice(0, m.index));
      const from = start ? line.lastIndexOf(start[1], m.index - 1) : m.index;
      return { text: line.slice(from, m.index + m[0].length), figures: [start?.[1] ?? m[1], m[1]] };
    }),
  );
  if (mentions.length > 0) {
    const miles = mentions.flatMap((m) => m.figures).map(Number.parseFloat);
    return {
      trailLengthText: [...new Set(mentions.map((m) => m.text))].join(" / "),
      trailLengthMinMiles: Math.min(...miles),
      trailLengthMaxMiles: Math.max(...miles),
    };
  }
  const labelled = firstLine(lines, LENGTH_LABEL_RE);
  if (!labelled) return {};
  const { text, min, max } = parseTrailLength(labelled);
  return { trailLengthText: text, trailLengthMinMiles: min, trailLengthMaxMiles: max };
}

/** A single level ("Shiggy: 3.69"). "yes", "no idea" and "1-2" are no level: the description has them. */
function parseDifficulty(lines: string[]): TrailFields {
  const shiggy = firstLine(lines, SHIGGY_RE);
  if (!shiggy) return {};
  return { difficulty: /\d\s?[-–]\s?\d/.test(shiggy) ? null : parseShiggy(shiggy).difficulty };
}

/** "Not dog friendly", "TURD friendly", "TURDs: yes". A question answers nothing. */
function parseDogs(lines: string[]): TrailFields {
  const statement = lines
    .map((line) => line.replaceAll(DOG_SLANG_RE, "dog"))
    .find((line) => DOG_STATEMENT_RE.test(line) && !/friendly\s?\?/i.test(line));
  const verdict = statement ? dogFriendlyFrom(statement.replace(/\bdog: yes\b/i, "dogs welcome")) : null;
  return verdict === null ? {} : { dogFriendly: verdict };
}

function parseCost(hashCash: string | undefined): string | undefined {
  if (!hashCash || hashCash.length <= COST_MAX_LENGTH) return hashCash;
  return LEADING_PRICE_RE.exec(hashCash)?.[0];
}

/** Read the lines of a KCH3 post that name a field. A field no line names is left out. */
export function parseKCH3Body(text: string): {
  time?: string;
  hashCash?: string;
  hares?: string;
  location?: string;
  onAfter?: string;
  prelube?: string;
  description?: string;
  trail: TrailFields;
} {
  const lines = text
    .split("\n")
    .map((line) => line.replaceAll(/\s+/g, " ").trim())
    .filter(Boolean);
  const time = findMeetup(lines);
  return {
    time,
    hashCash: firstLine(lines, HASH_CASH_RE),
    hares: firstLine(lines, HARES_LABELLED_RE, HARES_BARE_RE),
    location: findLocation(lines, time),
    onAfter: cleanOnAfterText(firstLine(lines, ON_AFTER_RE)),
    prelube: cleanOnAfterText(firstLine(lines, PRELUBE_LABELLED_RE, PRELUBE_AT_RE)),
    description: lines.join("\n") || undefined,
    trail: { ...parseLength(lines), ...parseDifficulty(lines), ...parseDogs(lines) },
  };
}

/**
 * Determine kennel tag from post title.
 * Returns "pnh3" for the ladies' sister kennel, "kch3" otherwise.
 *
 * PNH3 (Pearl Necklace H3) trails post to the same global KCH3 feed and are
 * titled either "Pearl Necklace …" or, more often, "Ladies Only …" /
 * "Ladies-Only …" (#2110). KCH3's own trails never carry the "Ladies Only"
 * marker, so matching it is a safe per-kennel discriminator. "Ladies" alone is
 * deliberately NOT matched — it appears in KCH3 trail themes.
 */
export function resolveKennelTag(title: string): string {
  if (/PNH3|Pearl\s*Necklace|Ladies[\s-]*Only/i.test(title)) return "pnh3";
  return "kch3";
}

/** The date a title opens with: "19 December", "22 November, 2025", "2-22-2025". */
const TITLE_DATE_RES = [
  /^\d{1,2} [A-Za-z]{3,9},? \d{4}\b/,
  /^\d{1,2} [A-Za-z]{3,9}\b/,
  /^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/,
];
const TITLE_SEPARATOR_RE = /^[\s,:–—-]+/;

/**
 * Process a single WordPress post into a RawEventData.
 * Returns null if the post cannot be parsed into a valid event.
 *
 * `publishDate` (ISO timestamp from the WordPress REST API) anchors the year
 * when the title omits it. Without an anchor, chrono `forwardDate` would roll
 * year-less titles past the current date — "28 February" posted in 2026
 * resolves to 2027 instead of 2026 (#1368). Anchoring on the post's publish
 * date lets chrono pick the year nearest to publication.
 */
export function processKCH3Post(
  titleText: string,
  bodyText: string,
  postUrl: string,
  publishDate?: string,
): RawEventData | null {
  // `parsePublishDate` returns undefined for missing or malformed input,
  // sidestepping a silent parse failure when chrono is handed `Date(NaN)`.
  const refDate = parsePublishDate(publishDate);
  // Only the date the title opens with: in "19 December 5th Annual Chili Cookoff"
  // chrono would read "December 5th" (#4080).
  const title = titleText.trim();
  const leadingDate = TITLE_DATE_RES.map((re) => re.exec(title)?.[0]).find(Boolean);
  const leading = leadingDate && chronoParseDate(leadingDate, "en-US", refDate);
  const dateStr = leading || chronoParseDate(title, "en-US", refDate);
  if (!dateStr) return null;

  const body = parseKCH3Body(bodyText);
  const trailName = (leading ? title.slice(leadingDate.length).replace(TITLE_SEPARATOR_RE, "") : title) || title;

  // Normalize the venue through the shared cleaner (strips residual labels,
  // map anchors, qualifiers). `null` = explicit clear; preserve `undefined`
  // when the post had no Location field so the merge UPDATE path keeps any
  // existing value.
  const location =
    body.location === undefined ? undefined : cleanLocationName(body.location);

  return {
    date: dateStr,
    kennelTags: [resolveKennelTag(title)],
    title: trailName,
    hares: body.hares,
    location,
    startTime: parseKCH3Time(body.time),
    cost: parseCost(body.hashCash),
    ...(body.onAfter && { onAfter: body.onAfter }),
    ...(body.prelube && { prelube: body.prelube }),
    ...body.trail,
    sourceUrl: postUrl,
    description: body.description,
  };
}

/**
 * KCH3 WordPress Trail Scraper
 *
 * Scrapes kansascityh3.com for trail announcements via the WordPress REST API.
 * Each post title contains the date and trail name. Body contains structured
 * fields: Meetup time, Hash Cash, Hare, Location.
 */
export class KCH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const baseUrl = source.url || "https://kansascityh3.com/";
    const days = options?.days ?? source.scrapeDays ?? 365;

    // Paginate the shared KCH3 feed instead of grabbing only the latest 10
    // posts. PNH3 ("Ladies Only") trails are infrequent and posted to the same
    // global feed, so a single page drops them within ~2 weeks (#2110). Stop
    // once a page falls entirely outside the window so a recurring 365-day
    // scrape walks ~1-2 pages; a wide one-shot `days` walks back to the archive
    // root. Returning the full window keeps reconcile safe.
    let posts: WordPressPost[];
    try {
      posts = await fetchAllWordPressPosts(baseUrl, {
        perPage: 100,
        maxPages: 50,
        stopBefore: buildDateWindow(days).minDate,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        events: [],
        errors: [message],
        errorDetails: { fetch: [{ url: baseUrl, message }] },
      };
    }

    const events: RawEventData[] = [];

    for (const post of posts) {
      const bodyText = htmlToNewlineText(post.content);
      const event = processKCH3Post(post.title, bodyText, post.url, post.date);
      if (event) events.push(event);
    }

    return applyDateWindow({
      events,
      errors: [],
      diagnosticContext: {
        fetchMethod: "wordpress-api-paginated",
        postsFound: posts.length,
      },
    }, days);
  }
}
