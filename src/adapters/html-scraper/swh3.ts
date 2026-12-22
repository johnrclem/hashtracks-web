import type { Source } from "@/generated/prisma/client";
import type {
  SourceAdapter,
  RawEventData,
  ScrapeResult,
  ErrorDetails,
} from "../types";
import { hasAnyErrors } from "../types";
import {
  chronoParseDate,
  stripHtmlTags,
  parse12HourTime,
  googleMapsSearchUrl,
  isPlaceholder,
  decodeEntities,
} from "../utils";
import { safeFetch } from "../safe-fetch";

const WPCOM_API =
  "https://public-api.wordpress.com/wp/v2/sites/swh3.wordpress.com";

/** WordPress.com REST API post shape (subset of fields we request) */
interface WPComPost {
  id: number;
  date: string; // ISO 8601 publish date
  link: string;
  title: { rendered: string };
  content: { rendered: string };
}

/**
 * #1647 — strip trailing punctuation that survives the SWH3 title path. The
 * raw WordPress heading is "SWH3 #1792- Sunday, May 24"; parseSWH3Title
 * carves off the date portion ("Sunday, May 24") but the connector dash
 * remains on the title side. When bodyFields has no trail name, the dashed
 * remainder leaks through verbatim. Returns undefined when the whole input
 * collapses to empty so the merge pipeline can synthesize a default title.
 */
export function cleanTrailingPunct(raw: string): string | undefined {
  return raw.replace(/[\s,\-–—:]+$/, "").trim() || undefined; // NOSONAR S5852 — single char class + `+` anchored to `$`, linear in input length
}

/**
 * Parse SWH3 post title into run number and trail date.
 *
 * Observed formats:
 *   "SWH3 #1782- Saturday, March 14"
 *   "SWH3 #1781, Saturday, March 7"
 *   "SWH3 Trail #1779, Sunday, Feb. 22"
 *   "SWH3 #1774, SUNDAY Jan. 18"
 */
export function parseSWH3Title(
  title: string,
  publishDate: string,
): { runNumber?: number; date?: string; trailName?: string } {
  // Extract run number
  const runMatch = title.match(/#(\d+)/);
  const runNumber = runMatch ? parseInt(runMatch[1], 10) : undefined;

  // Extract date from the portion after the run number
  const afterRun = runMatch
    ? title.slice(runMatch.index! + runMatch[0].length)
    : title;
  // Strip leading punctuation/whitespace: "- Saturday, March 14" → "Saturday, March 14"
  const dateText = afterRun.replace(/^[\s,\-–—]+/, "").trim();

  // Use publish date as reference for year inference — trail date is typically
  // within a week of publish date (could be before or after)
  const refDate = new Date(publishDate);
  const date = chronoParseDate(dateText, "en-US", refDate);

  return { runNumber, date: date ?? undefined, trailName: undefined };
}

/**
 * Extract start time from SWH3 time field text.
 *
 * SWH3 posts use varied formats:
 *   "Meet at 2:00 for a 2:30 start" → "14:30" (prefer pack-off time)
 *   "1 PM" → "13:00"
 *   "2 pm gather, 2:30 pack off!" → "14:30"
 *   "at 1 pm (note earlier start time)" → "13:00"
 *   "Meet 1403, Pack off 1436" → "14:36" (#3971)
 *
 * Tries parse12HourTime first (handles "1 PM" with explicit am/pm),
 * then looks for "X:XX start/pack" patterns (afternoon assumed if hour ≤ 6).
 */
export function parseSWH3Time(timeText: string): string | undefined {
  // Check for pack-off/start time FIRST — "2:30 start", "2:30 pack off", "2:30 go"
  // Must come before parse12HourTime so "Meet at 2:00 pm for a 2:30 start" → "14:30" not "14:00"
  const packOff = timeText.match(/(\d{1,2}):(\d{2})\s*(?:start|pack|go)\b/i);
  if (packOff) {
    let hour = parseInt(packOff[1], 10);
    const min = packOff[2];
    if (hour <= 6) hour += 12; // Afternoon assumption for hash trails
    return `${String(hour).padStart(2, "0")}:${min}`;
  }

  // Four digits without a colon are a time only next to the word that says so:
  // the same field can hold a year ("20 December 2026").
  const military =
    /\bpack(?:ing)?[ -]?off (?:at )?([01]\d|2[0-3])([0-5]\d)\b/i.exec(timeText) ??
    /\bmeet (?:at )?([01]\d|2[0-3])([0-5]\d)\b/i.exec(timeText);
  if (military) return `${military[1]}:${military[2]}`;

  // Standard 12-hour parsing (catches "1 PM", "2:30 pm", "@2pm")
  const standard = parse12HourTime(timeText);
  if (standard) return standard;

  // Look for any H:MM pattern (e.g., "2:00", "2:30")
  const anyTime = timeText.match(/(\d{1,2}):(\d{2})/);
  if (anyTime) {
    let hour = parseInt(anyTime[1], 10);
    const min = anyTime[2];
    if (hour <= 6) hour += 12;
    return `${String(hour).padStart(2, "0")}:${min}`;
  }

  // Bare hour with am/pm: "1 PM", "2pm", "at 1 pm"
  const bareAmPm = timeText.match(/(\d{1,2})\s*(am|pm)/i);
  if (bareAmPm) {
    let hour = parseInt(bareAmPm[1], 10);
    const ampm = bareAmPm[2].toLowerCase();
    if (ampm === "pm" && hour !== 12) hour += 12;
    if (ampm === "am" && hour === 12) hour = 0;
    return `${String(hour).padStart(2, "0")}:00`;
  }

  // Bare hour without am/pm: "at 1", "at 2" (afternoon assumed for hash trails)
  const bareHour = timeText.match(/\bat\s+(\d{1,2})\b/i);
  if (bareHour) {
    let hour = parseInt(bareHour[1], 10);
    if (hour <= 6) hour += 12;
    return `${String(hour).padStart(2, "0")}:00`;
  }

  return undefined;
}

/**
 * Parse structured fields from an SWH3 post body.
 *
 * Handles both `<strong>Label:</strong> value` and plain `Label: value` patterns,
 * and `When? value` / `Where? value` at the start of a line (#3971).
 * Fields: Time/When, Where, Hares, On-After, What's da Word (trail theme).
 */
export function parseSWH3Body(html: string): {
  startTime?: string;
  /** Raw text of the Time/When field, e.g. "Saturday, April 11th" — kept
   *  alongside the parsed time so callers can fall back to it for the trail
   *  DATE when the title itself carries none (#2667: "SWH3 Trail #1786"
   *  posts have no date suffix in the title at all — only "When:" in the
   *  body). */
  whenText?: string;
  location?: string;
  hares?: string;
  trailName?: string;
  onAfter?: string;
} {
  // Strip related-posts section and HTML tags
  const cleaned = html.replace(/<div[^>]*jp-relatedposts[^>]*>[\s\S]*$/i, "");
  const text = stripHtmlTags(cleaned, "\n");

  // Label-based extraction — each field captures until newline or next known label
  const stop =
    "(?=\\n|(?:Time|When|Where|Hares?|The Hares?|On[ -]After|Notes|Hash Notes|Rego|Website|Next Week)\\s*:|$)";

  // Time / When — extract pack-off/start time from field like "Meet at 2:00 for a 2:30 start"
  const timeMatch =
    text.match(new RegExp(`(?:Time|When)\\s*:\\s*(.+?)${stop}`, "i")) ?? /^\s*When\?[ \t]*(\S.*)$/im.exec(text);
  const whenText = timeMatch ? timeMatch[1].trim() : undefined;
  // "When? <date>" can be followed by a line with only the times.
  const afterWhen = timeMatch ? text.slice((timeMatch.index ?? 0) + timeMatch[0].length) : "";
  const timesLine = /^\s*(meet\b.*)$/im.exec(afterWhen.trimStart().split("\n", 1)[0])?.[1];
  const startTime = timeMatch
    ? parseSWH3Time(timeMatch[1]) ?? (timesLine ? parseSWH3Time(timesLine) : undefined)
    : undefined;

  // Where / Start location
  const whereMatch =
    text.match(new RegExp(`(?:Where|Start location[^:]*)\\s*:\\s*(.+?)${stop}`, "i")) ??
    /^\s*Where\?[ \t]*(\S.*)$/im.exec(text);
  let location = whereMatch ? whereMatch[1].trim() : undefined;
  if (location) {
    // Clean multiline locations: remove "for the hash" suffixes, normalize whitespace
    location = location
      .replace(/\s*for the hash.*$/i, "")
      .replace(/\n/g, ", ")
      .replace(/,\s*,/g, ",")
      .trim();
    location = trimProseAfterZip(location);
    if (isPlaceholder(location)) location = undefined;
  }

  // Hares / Hare(s) / The Hares — but not "Next Week's Hare:", which names
  // the following trail's hare (#3523).
  const haresMatch = text.match(new RegExp(`(?<!Next Week[’']?s\\s)(?:The\\s+)?Hares?(?:\\(s\\))?\\s*:\\s*(.+?)${stop}`, "i"));
  let hares = haresMatch ? haresMatch[1].trim() : undefined;
  if (hares && isPlaceholder(hares)) hares = undefined;

  // Trail name from "What's da Word" label
  const wordMatch = text.match(
    /What's da Word[?:]?\s*(.+?)(?=\n|(?:Time|When|Where|Hares?))/i,
  );
  const trailName = wordMatch ? wordMatch[1].trim() : undefined;

  // On-After
  const onAfterMatch = text.match(/On[ -]After:\s*(.+?)(?=\n|$)/i);
  const onAfter = onAfterMatch ? onAfterMatch[1].trim() : undefined;

  return { startTime, whenText, location, hares, trailName, onAfter };
}

const US_STATE_ZIP_RE = /\b[A-Z]{2},?\s+\d{5}(?:-\d{4})?\b/;

/**
 * Where-lines sometimes run on past the address into parking directions,
 * coordinates and a hare's phone number ("…, Raleigh, NC 27616 also known as
 * the WRAL Soccer Park. More specifically: … Or call GS: 201 655-2630", #2680).
 * When a "ST 12345" ZIP is followed by a long prose tail, keep the address
 * only — the full post body is already carried in the description.
 */
export function trimProseAfterZip(location: string): string {
  const zip = US_STATE_ZIP_RE.exec(location);
  if (!zip) return location;
  const end = zip.index + zip[0].length;
  if (location.slice(end).trim().length <= 20) return location;
  return location.slice(0, end).trim();
}

/** Process a single WordPress.com post into a RawEventData. */
function processPost(
  post: WPComPost,
  index: number,
  errors: string[],
  errorDetails: ErrorDetails,
): RawEventData | null {
  const titleText = decodeEntities(post.title.rendered);

  const titleFields = parseSWH3Title(titleText, post.date);
  const bodyFields = parseSWH3Body(post.content.rendered);

  // Event date normally comes from the title, NOT the publish date. Some
  // posts (#2667 — "SWH3 Trail #1786") carry no date suffix in the title at
  // all, only a "When: Saturday, April 11th" field in the body — fall back
  // to parsing that with the same publish-date-anchored chrono call the
  // title path uses, rather than failing the whole post.
  //
  // requireCertainDate guards against a real chrono footgun (PR review
  // finding): a post whose "When:"/"Time:" field is time-only ("2:30 pm",
  // no date at all) would otherwise have chrono silently resolve day/month
  // from the publish-date reference and report the PUBLISH day as if it
  // were the trail date — a wrong-but-plausible-looking date is worse than
  // correctly falling through to "no parseable date".
  const date =
    titleFields.date ??
    (bodyFields.whenText
      ? chronoParseDate(bodyFields.whenText, "en-US", new Date(post.date), {
          requireCertainDate: true,
        }) ?? undefined
      : undefined);
  if (!date) {
    const msg = `No date found in title: "${titleText}"`;
    errors.push(msg);
    const whenSuffix = bodyFields.whenText ? ` | When: ${bodyFields.whenText}` : "";
    (errorDetails.parse ??= []).push({
      row: index,
      section: "post",
      field: "date",
      error: msg,
      rawText: `Title: ${titleText}${whenSuffix}`.slice(0, 2000),
    });
    return null;
  }

  const location =
    bodyFields.location && !isPlaceholder(bodyFields.location)
      ? bodyFields.location
      : undefined;
  const locationUrl = location ? googleMapsSearchUrl(location) : undefined;

  // Build description from trail name + on-after
  const descParts: string[] = [];
  if (bodyFields.trailName) descParts.push(bodyFields.trailName);
  if (bodyFields.onAfter) descParts.push(`On-After: ${bodyFields.onAfter}`);

  const title = cleanTrailingPunct(bodyFields.trailName || titleText);

  return {
    date,
    kennelTags: ["swh3"],
    runNumber: titleFields.runNumber,
    title,
    hares: bodyFields.hares,
    location,
    locationUrl,
    startTime: bodyFields.startTime,
    sourceUrl: post.link,
    description: descParts.length > 0 ? descParts.join("\n") : undefined,
  };
}

/**
 * #3523: SWH3 sometimes publishes two posts with the same title for one run, the
 * trail and a party ("SWH3 #1823, Saturday, Dec. 12" twice). HashTracks keeps one
 * run per kennel and day, so whichever post merged last won and the trail's time,
 * place and hares were lost. Keep one row per date and run number: the post that
 * names hares (else the earliest start), with the other posts' time and place
 * added to its description.
 */
export function foldSameRunPosts(events: RawEventData[]): RawEventData[] {
  // Unnumbered posts are left alone: nothing ties two of them to the same run.
  const groups = new Map<string, RawEventData[]>();
  events.forEach((ev, i) => {
    const key = ev.runNumber == null ? `#${i}` : `${ev.date}|${ev.runNumber}`;
    groups.set(key, [...(groups.get(key) ?? []), ev]);
  });
  return [...groups.values()].map((group) => {
    if (group.length === 1) return group[0];
    const [main, ...others] = [...group].sort(
      (a, b) =>
        Number(!a.hares) - Number(!b.hares) ||
        (a.startTime ?? "99:99").localeCompare(b.startTime ?? "99:99") ||
        (a.sourceUrl ?? "").localeCompare(b.sourceUrl ?? ""),
    );
    const notes = others.flatMap((o) => {
      const at = [o.startTime && `from ${o.startTime}`, o.location && `at ${o.location}`]
        .filter(Boolean)
        .join(" ");
      return at ? [`Also posted for this date: ${at}`] : [];
    });
    if (notes.length === 0) return main;
    return { ...main, description: [main.description, ...notes].filter(Boolean).join("\n") };
  });
}

/**
 * SWH3 (Sir Walter Hash House Harriers) WordPress.com Adapter
 *
 * Fetches trail announcements from swh3.wordpress.com via the WordPress.com
 * public REST API. This is a secondary enrichment source — the primary source
 * is the SWH3 Google Calendar which provides the schedule backbone.
 *
 * Posts have structured fields (Time, Where, Hares) in both <strong>-labeled
 * and plain-text formats.
 */
export class SWH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  /** Trail Announcements category ID on swh3.wordpress.com */
  private static readonly CATEGORY_ID = 644054504;

  async fetch(
    _source: Source,
    _options?: { days?: number },
  ): Promise<ScrapeResult> {
    const events: RawEventData[] = [];
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};

    const fetchStart = Date.now();

    const url = `${WPCOM_API}/posts?categories=${SWH3Adapter.CATEGORY_ID}&per_page=20&orderby=date&order=desc&_fields=id,date,link,title,content`;

    let resp: Response;
    try {
      resp = await safeFetch(url, {
        headers: {
          "User-Agent": "HashTracks-Scraper",
          Accept: "application/json",
        },
      });
    } catch (err) {
      const msg = `Fetch failed: ${err}`;
      errors.push(msg);
      (errorDetails.fetch ??= []).push({ url, message: msg });
      return { events, errors, errorDetails, diagnosticContext: { fetchMethod: "wpcom-api" } };
    }

    if (!resp.ok) {
      const msg = `WordPress.com API returned ${resp.status}`;
      errors.push(msg);
      (errorDetails.fetch ??= []).push({
        url,
        status: resp.status,
        message: msg,
      });
      return { events, errors, errorDetails, diagnosticContext: { fetchMethod: "wpcom-api" } };
    }

    let posts: WPComPost[];
    try {
      posts = (await resp.json()) as WPComPost[];
    } catch (err) {
      errors.push(`Failed to parse API response: ${err}`);
      return { events, errors, errorDetails, diagnosticContext: { fetchMethod: "wpcom-api" } };
    }

    const fetchDurationMs = Date.now() - fetchStart;

    for (let i = 0; i < posts.length; i++) {
      const event = processPost(posts[i], i, errors, errorDetails);
      if (event) events.push(event);
    }
    const folded = foldSameRunPosts(events);

    return {
      events: folded,
      errors,
      errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
      diagnosticContext: {
        fetchMethod: "wpcom-api",
        postsFound: posts.length,
        eventsParsed: events.length,
        fetchDurationMs,
      },
    };
  }
}
