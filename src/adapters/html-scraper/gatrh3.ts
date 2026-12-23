import type { Source } from "@/generated/prisma/client";
import type {
  SourceAdapter,
  RawEventData,
  ScrapeResult,
  ErrorDetails,
  CancelledRun,
} from "../types";
import { hasAnyErrors } from "../types";
import { isCancellationNotice, toCancelledRun } from "../cancelled-run";
import {
  chronoParseDate,
  stripHtmlTags,
  parse12HourTime,
  googleMapsSearchUrl,
  isPlaceholder,
  decodeEntities,
  extractHashRunNumber,
} from "../utils";
import { parseShiggy } from "../trail-metrics";
import { cleanOnAfterText } from "../on-after-text";
import { safeFetch } from "../safe-fetch";

/**
 * GATR H3 (Gainesville Area Trailmasters H3) WordPress.com adapter.
 *
 * Fetches per-trail announcement posts from gatrh3.wordpress.com via the
 * WordPress.com public REST API (`public-api.wordpress.com/wp/v2/sites/...`).
 * Onboarded above the STATIC_SCHEDULE fallback (trust 3) as the higher-trust
 * source (#static-only-audit): each post carries the real run number, date,
 * start time, location, cost, and trail length — so the placeholder static
 * events get replaced with real data on any date the blog covers.
 *
 * Post shape (verified live 2026-07):
 *   Title: "Gainesville Hash Trail (GATRH3 #343 AD) <theme>"
 *   Body:  When: <date>[, at <time> ET]
 *          <intro prose>
 *          Location: / Meet at: / Where: / Start: <place>[; pin: <maps url>]
 *          [Show: <time>, Go: <time>]
 *          Length: <text>  Shiggy[ level]: <n>  Hash Cash: $N  Theme: <prose>
 *          Bring: / What to bring: <list>  On After: <text>
 * Field labels and layout drift between posts (fields on one <br>-joined line,
 * bare "$5 hash cash", "pin:" anchor), so parsing is label-based and tolerant.
 */

const WPCOM_API =
  "https://public-api.wordpress.com/wp/v2/sites/gatrh3.wordpress.com";

/** WordPress.com REST API post shape (subset of fields we request) */
interface WPComPost {
  id: number;
  date: string; // ISO 8601 publish date
  link: string;
  title: { rendered: string };
  content: { rendered: string };
}

/** Prefix through GATR's own tag, "(GATRH3 #343 AD)" or drifted "(GATR H3 …)". */
const GATR_TAG_RE = /^.*?(\(\s*GATR\s*H3\b[^)]*\))\s*/i;
/** A parenthetical run tag of another kennel, e.g. "(BOPH3 #749)". */
const OTHER_KENNEL_TAG_RE = /\(\s*(?!GATR)[^()#]*#\s*\d+/i;

/**
 * Strip the "Gainesville Hash Trail (GATRH3 #NNN AD)" prefix off a post title,
 * leaving the theme. The run-number group can itself be followed by a nested
 * parenthetical theme ("Friday the 13th (on Saturday)"), so we anchor the strip
 * to the GATRH3 group specifically rather than the first ")".
 *
 * The run number comes only from GATR's tag. A guest trail with another
 * kennel's tag and no GATR tag ("(BOPH3 #749)") gives `null`, which also clears
 * a stored number (#3149); other titles keep the plain "#N" lookup.
 */
export function parseGatrTitle(title: string): {
  runNumber?: number | null;
  theme?: string;
} {
  const tag = GATR_TAG_RE.exec(title);
  const runNumber = tag
    ? extractHashRunNumber(tag[1])
    : OTHER_KENNEL_TAG_RE.test(title)
      ? null
      : extractHashRunNumber(title);
  const theme = (tag ? title.slice(tag[0].length) : title).trim();
  return { runNumber, theme: theme || undefined };
}

/** Pull the first mile figure(s) out of a free-form length string. */
function parseTrailLength(text: string): {
  min: number | null;
  max: number | null;
} {
  const nums = text.match(/\d+(?:\.\d+)?/g);
  if (!nums || nums.length === 0) return { min: null, max: null };
  const isRange = /\d\s*(?:-|–|to)\s*\d/.test(text) && nums.length >= 2;
  if (isRange) {
    return { min: Number(nums[0]), max: Number(nums[1]) };
  }
  const v = Number(nums[0]);
  return { min: v, max: v };
}

/**
 * Extract the first http(s) URL following a "pin:" marker, minus tracking query.
 * Tolerates a `&nbsp;`/whitespace gap before the anchor ("pin:&nbsp;<a href…>").
 */
const PIN_URL_RE =
  /pin:(?:\s|&nbsp;|&#160;)*(?:<a[^>]+href=")?(https?:\/\/[^\s"<]+)/i;

function extractPinUrl(html: string): string | undefined {
  const m = PIN_URL_RE.exec(html);
  if (!m) return undefined;
  return m[1].split("?")[0];
}

interface GatrBodyFields {
  hasWhenField: boolean;
  date?: string;
  startTime?: string;
  location?: string;
  locationUrl?: string;
  cost?: string;
  trailLengthText?: string;
  trailLengthMin: number | null;
  trailLengthMax: number | null;
  difficulty?: number | null;
  onAfter?: string | null;
  description?: string;
}

/** A time that names am/pm, with or without minutes: "5:15pm", "4pm". */
const CLOCK_RE = /\b(\d{1,2})[:.]?(\d{0,3})\s?([ap]m)\b/i; // 3-digit minutes: "6:009pm"
/** What sits before the "6pm" of a "4-6pm" range. */
const RANGE_START_RE = /\b\d{1,2}\s?(?:[-–—]|to)\s?$/;
/** The same when both ends carry minutes: "4:00 - 6:00pm". */
const TIMED_RANGE_START_RE = /\d[:.]\d{2}\s?(?:[-–—]|to)\s?$/;

function parseClockTime(text: string): string | undefined {
  const m = CLOCK_RE.exec(text);
  // A range that names am/pm only on its end time gives no start time.
  if (!m) return undefined;
  const rangeStart = m[2] ? TIMED_RANGE_START_RE : RANGE_START_RE;
  if (rangeStart.test(text.slice(0, m.index))) return undefined;
  return parse12HourTime(`${m[1]}:${m[2] || "00"} ${m[3]}`);
}

/** The text after "Label:" on the first line that starts with one of `labels`. */
function lineValue(lines: readonly string[], labels: RegExp): string | undefined {
  const line = lines.find((l) => labels.test(l));
  return line?.slice(line.indexOf(":") + 1).trim();
}

const START_LINE_RE = /^Start\s?:/i;
const SHOW_LINE_RE = /^Show\s?:/i;
/** Where the Go time starts on a "Show: …, Go: …" line. */
const GO_FIELD_RE = /\bGo\b/i;
const ON_AFTER_LINE_RE = /^On[- ]After\s?:/i;
/** "Show" or "Go" typed before the time on a "Start:" line. */
const SHOW_GO_PREFIX_RE = /^(?:Show|Go)\b[\s:]*/i;
const LEADING_TIME_RE = /^\d{1,2}(?::\d{2}|\s?[ap]m\b)/i;
/** A theme or bring list typed after another field on the same line. */
const INLINE_PROSE_LABEL_RE = /(?<!\bto)\s(?=(?:Theme|Bring|What to bring|Things to bring)\s?:)/i;

/** Lines already carried by another field, or the RSVP form's lead-in. */
const NOT_DESCRIPTION_RE =
  /^(?:(?:When|Location|Meet at|Where|Start|Length|Shiggy(?: level)?|Hash Cash|On[- ]After)\s?:|RSVP\b)/i;
/** An email address: never republished. */
const EMAIL_RE = /[\w.+-]@[\w-]+\.\w/;
/** Digits and the characters typed between them in a phone number. */
const DIGIT_RUN_RE = /[\d\s().+\u2010-\u2015-]+/g;
const DESCRIPTION_MAX_LENGTH = 2000;

/** A "Start:" value that is a time ("2:00pm", "Show 4:00"), not a venue. */
function isTimeValue(value: string): boolean {
  return LEADING_TIME_RE.test(value.replace(SHOW_GO_PREFIX_RE, ""));
}

function hasContact(text: string): boolean {
  // Ten or more digits in one run is a phone number, however it is spaced.
  const runs = text.match(DIGIT_RUN_RE) ?? [];
  return EMAIL_RE.test(text) || runs.some((run) => run.replace(/\D/g, "").length >= 10);
}

/** The next field on a "Start:" or "On After:" line, when fields share it. */
const NEXT_FIELD_RE =
  /\b(?:When|Location|Meet at|Where|Length|Shiggy level|Shiggy|Hash Cash|Theme|What to bring|Things to bring|Bring|On After|On-After|pin|Show)\s?:/i;

/** A venue line's own value, without any field typed after it. */
function venueValue(lines: readonly string[], labels: RegExp): string | undefined {
  // "Joe's Pub; pin: <url>" leaves a ";" behind once the pin is cut off.
  return lineValue(lines, labels)?.split(NEXT_FIELD_RE)[0].trim().replace(/[;,]$/, "");
}

/** No label: no signal. A label with no publishable venue clears the stored one. */
function parseOnAfter(value: string | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  const venue = cleanOnAfterText(value);
  return venue && !hasContact(venue) ? venue : null;
}

/** A rating out of 10 ("3/10") has no place on the 1-5 scale. */
function parseGatrShiggy(value: string | undefined): number | null | undefined {
  if (value === undefined) return undefined;
  return /(?:\/|\bout of)\s?10\b/i.test(value) ? null : parseShiggy(value).difficulty;
}

/** The post's prose, theme, Show/Go and bring lines, in the order written. */
function buildDescription(lines: readonly string[]): string | undefined {
  const kept = lines
    .flatMap((l) => l.split(INLINE_PROSE_LABEL_RE))
    .filter((l) => {
      const startTimeLine = START_LINE_RE.test(l) && isTimeValue(l.replace(START_LINE_RE, "").trim());
      return (startTimeLine || !NOT_DESCRIPTION_RE.test(l)) && !hasContact(l);
    });
  return kept.join("\n").slice(0, DESCRIPTION_MAX_LENGTH) || undefined;
}

/**
 * Parse the labeled body of a GATR post. Field values run until the next known
 * label or a line break (mirrors the SWH3 approach).
 */
export function parseGatrBody(html: string, publishDate: string): GatrBodyFields {
  const pinUrl = extractPinUrl(html);
  const text = decodeEntities(stripHtmlTags(html, "\n"));
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  // Lookahead terminating a field value: newline, end, or the next known label.
  const stop = String.raw`(?=\n|(?:When|Location|Meet at|Where|Length|Shiggy(?: level)?|Hash Cash|Theme|What to bring|Things to bring|Bring|On[- ]After|pin)\s*:|$)`;

  const grab = (labels: string): string | undefined => {
    const re = new RegExp(String.raw`(?:${labels})\s*:\s*(.+?)${stop}`, "i");
    const m = re.exec(text);
    const v = m?.[1]?.trim();
    return v && !isPlaceholder(v) ? v : undefined;
  };

  const whenText = grab("When");
  const hasWhenField = /\bWhen\s*:/i.test(text);
  // WordPress.com `date` is site-local without an offset ("2026-06-04T14:00:00").
  // Anchor it to UTC before constructing Date so the year-inference reference
  // can't skew across a midnight boundary (repo rule: no bare new Date()).
  const utcPublish =
    publishDate.endsWith("Z") || /[+-]\d{2}:?\d{2}$/.test(publishDate)
      ? publishDate
      : `${publishDate}Z`;
  const refDate = new Date(utcPublish);
  const date = whenText
    ? chronoParseDate(whenText, "en-US", refDate) ?? undefined
    : undefined;
  // "When:" may carry no time; newer posts give it as "Show: 5:30pm, Go: 6:00pm".
  // A Show time with no am/pm must not borrow the Go time.
  const showTime = lineValue(lines, SHOW_LINE_RE)?.split(GO_FIELD_RE)[0] ?? "";
  const startTime = whenText
    ? parseClockTime(whenText) ?? parseClockTime(showTime)
    : undefined;

  // Location may carry a trailing "; pin: <url>" — keep only the place name.
  // "Start:" counts only at the head of its line, never "Start Time:".
  const startLine = venueValue(lines, START_LINE_RE);
  const startVenue =
    startLine && !isPlaceholder(startLine) && !isTimeValue(startLine) && !hasContact(startLine)
      ? startLine
      : undefined;
  let location = grab("Location|Meet at|Where") ?? startVenue;
  if (location) {
    location = location.split(/;\s*pin:/i)[0].replace(/;\s*$/, "").trim();
    if (/emailed after RSVP|after RSVP|details will be/i.test(location)) {
      location = undefined;
    }
  }
  const locationUrl =
    pinUrl ?? (location ? googleMapsSearchUrl(location) : undefined);

  // Hash cash: labeled "Hash Cash: $10" or a bare "$5 hash cash".
  let cost = grab("Hash Cash");
  if (!cost) {
    const bare = /\$\s?\d+(?:\.\d+)?/.exec(text);
    if (bare && /hash cash/i.test(text)) cost = bare[0].replace(/\s/g, "");
  }

  const trailLengthText = grab("Length");
  const { min: trailLengthMin, max: trailLengthMax } = trailLengthText
    ? parseTrailLength(trailLengthText)
    : { min: null, max: null };

  const shiggy = grab("Shiggy(?: level)?");
  const onAfter = parseOnAfter(venueValue(lines, ON_AFTER_LINE_RE));

  return {
    hasWhenField,
    date,
    startTime,
    location,
    locationUrl,
    cost,
    trailLengthText,
    trailLengthMin: trailLengthText ? trailLengthMin : null,
    trailLengthMax: trailLengthText ? trailLengthMax : null,
    difficulty: parseGatrShiggy(shiggy),
    onAfter,
    description: buildDescription(lines),
  };
}

/**
 * The trail of a post titled "(cancelled)", or null. Its link identifies it: the
 * kennel types the word over the run tag, and WordPress keeps the old link.
 */
export function parseCancelledPost(post: WPComPost): CancelledRun | null {
  if (typeof post?.title?.rendered !== "string" || typeof post.content?.rendered !== "string") return null;
  const title = decodeEntities(post.title.rendered);
  if (typeof post.date !== "string" || !isCancellationNotice(title)) return null;
  const { date, startTime } = parseGatrBody(post.content.rendered, post.date);
  if (!date) return null;
  const { runNumber } = parseGatrTitle(title);
  return toCancelledRun(
    { date, kennelTags: ["gatr-h3"], startTime, runNumber, sourceUrl: post.link },
    { ownPage: true },
  );
}

/** Process a single WordPress.com post into a RawEventData (null if no date). */
export function processPost(
  post: WPComPost,
  index: number,
  errors: string[],
  errorDetails: ErrorDetails,
): RawEventData | null {
  // Don't trust the API payload's shape — a malformed post (non-object, or
  // missing title/content/date) is skipped with a logged error rather than
  // throwing and failing the whole scrape.
  if (
    !post ||
    typeof post !== "object" ||
    typeof post.title?.rendered !== "string" ||
    typeof post.content?.rendered !== "string" ||
    typeof post.date !== "string"
  ) {
    const msg = `Malformed post at index ${index}: missing title, content, or date`;
    errors.push(msg);
    const parse = (errorDetails.parse ??= []);
    parse.push({ row: index, section: "post", field: "shape", error: msg });
    return null;
  }

  const titleText = decodeEntities(post.title.rendered);

  // Cancelled-trail posts ("(cancelled)" in the title) aren't real runs — skip
  // them silently so their "TRAIL CANCELLED" placeholder text can't leak into an
  // event. `parseCancelledPost` reports them.
  if (/cancel{1,2}ed/i.test(titleText) || isCancellationNotice(titleText)) return null;

  const { runNumber, theme } = parseGatrTitle(titleText);
  const body = parseGatrBody(post.content.rendered, post.date);

  if (!body.date) {
    // Non-trail posts (the pinned "UPCOMING…" index, general announcements) have
    // no "When:" field — skip silently. Only a post that HAS a "When:" we failed
    // to parse is a genuine parse error worth surfacing to the health pipeline.
    if (body.hasWhenField) {
      const msg = `Unparseable trail date in post: "${titleText}"`;
      errors.push(msg);
      const parse = (errorDetails.parse ??= []);
      parse.push({
        row: index,
        section: "post",
        field: "date",
        error: msg,
        rawText: `Title: ${titleText}`.slice(0, 2000),
      });
    }
    return null;
  }

  return {
    date: body.date,
    kennelTags: ["gatr-h3"],
    runNumber,
    title: theme,
    location: body.location,
    locationUrl: body.locationUrl,
    startTime: body.startTime,
    cost: body.cost,
    trailLengthText: body.trailLengthText ?? null,
    trailLengthMinMiles: body.trailLengthMin,
    trailLengthMaxMiles: body.trailLengthMax,
    difficulty: body.difficulty,
    onAfter: body.onAfter,
    description: body.description,
    sourceUrl: post.link,
  };
}

/**
 * GATR H3 WordPress.com Adapter.
 *
 * The WordPress.com API returns the newest 20 posts (a natural ~2-year bound for
 * a monthly kennel), so we emit every parseable post — past trails are a valid
 * historical record and upcoming ones enrich the static placeholder. Posts that
 * don't carry a parseable "When:" date (rare free-prose holiday posts) are
 * skipped with a logged parse error rather than dropped silently.
 */
export class GATRH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    _source: Source,
    _options?: { days?: number },
  ): Promise<ScrapeResult> {
    const events: RawEventData[] = [];
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    const fetchStart = Date.now();

    const url = `${WPCOM_API}/posts?per_page=20&orderby=date&order=desc&_fields=id,date,link,title,content`;

    let resp: Response;
    try {
      resp = await safeFetch(url, {
        headers: { "User-Agent": "HashTracks-Scraper", Accept: "application/json" },
      });
    } catch (err) {
      const msg = `Fetch failed: ${err}`;
      errors.push(msg);
      const fetchErrs = (errorDetails.fetch ??= []);
      fetchErrs.push({ url, message: msg });
      return { events, errors, errorDetails, diagnosticContext: { fetchMethod: "wpcom-api" } };
    }

    if (!resp.ok) {
      const msg = `WordPress.com API returned ${resp.status}`;
      errors.push(msg);
      const fetchErrs = (errorDetails.fetch ??= []);
      fetchErrs.push({ url, status: resp.status, message: msg });
      return { events, errors, errorDetails, diagnosticContext: { fetchMethod: "wpcom-api" } };
    }

    let posts: WPComPost[];
    try {
      posts = (await resp.json()) as WPComPost[];
    } catch (err) {
      errors.push(`Failed to parse API response: ${err}`);
      return { events, errors, errorDetails, diagnosticContext: { fetchMethod: "wpcom-api" } };
    }

    if (!Array.isArray(posts)) {
      errors.push("WordPress.com API response was not an array");
      return { events, errors, errorDetails, diagnosticContext: { fetchMethod: "wpcom-api" } };
    }

    for (let i = 0; i < posts.length; i++) {
      const event = processPost(posts[i], i, errors, errorDetails);
      if (event) events.push(event);
    }

    return {
      events,
      cancelledRuns: posts.map(parseCancelledPost).filter((run) => run !== null),
      errors,
      errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
      diagnosticContext: {
        fetchMethod: "wpcom-api",
        postsFound: posts.length,
        eventsParsed: events.length,
        fetchDurationMs: Date.now() - fetchStart,
      },
    };
  }
}
