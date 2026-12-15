import type { Source } from "@/generated/prisma/client";
import type { ErrorDetails, RawEventData, ScrapeResult, SourceAdapter } from "../types";
import { hasAnyErrors } from "../types";
import { fetchBloggerPosts } from "../blogger-api";
import { namedOnAfterVenue } from "../on-after-text";
import {
  applyDateWindow,
  chronoParseDate,
  decodeEntities,
  EMOJI_RE,
  formatAmPmTime,
  normalizeHaresField,
  parsePublishDate,
  stripHtmlTags,
  stripUrls,
} from "../utils";

/**
 * Chiang Rai Hash House Harriers (CRH3) adapter.
 *
 * chiangraihhh.blogspot.com is a Blogger-hosted blog with 364+ posts.
 * Run announcements have titles like:
 *   "CRH3#220 Saturday 26 March"
 *   "CRH3 #218 Saturday 15th February 2025"
 *   "CRH3#217 HAPPY NEW YEAR RUN"
 *
 * Bodies follow a loose emoji-labelled template:
 *   🏃‍♂️Next Run #N🏃‍♀️
 *   Saturday 28th Mar 26 (This coming Saturday)
 *   ▶️Hare: Pussy Rainbow
 *   📍Starting Location - <maps url>
 *   🕞EARLY TIME - 3 for 3:30 pm start.
 *   💲Price - All attendees 100 Baht.
 *
 * Title dates can disagree with body dates (titles sometimes off by a few
 * days). The body line "Saturday Nth Mon YY" is canonical — CRH3 runs
 * monthly on a Saturday, so we prefer the body and treat the title date
 * as a fallback only.
 */

const KENNEL_TAG = "crh3";
const DEFAULT_START_TIME = "15:00"; // 3rd Saturday monthly, 3:00 PM start per Chrome research
/** Default scrape window. CRH3 runs monthly so 12 posts/year. Bumping
 * maxResults to 100 buffers for run reports and non-run posts that
 * intersperse the announcements. */
const BLOGGER_MAX_RESULTS = 100;
/** The club's name as its titles spell it: "CRH3#225", "CRH#223", "CRH# #221",
 * "CR H3 #211", "Chiang Rai Hash House Harriers Meet #214" (#3680). */
const CLUB_RE = /\b(?:CRH3?|CR\s?H3|Chiang Rai (?:H3|Hash House Harriers))/i;
/** Run number in a title: "#225", or the bare "CRH3 218". */
const RUN_NUMBER_RE = /#\s?(\d+)/;
const BARE_RUN_NUMBER_RE = /CRH3\s?(\d+)\b/i;
/** The body's "Next Run #218", for a title without a number ("CRH3 Saturday 17 January"). */
const BODY_RUN_NUMBER_RE = /Next\s+Run\s+#\s?(\d+)/i;
/** Recap/report titles share the run number with the announcement but
 * have no future-event metadata. Skip them to avoid duplicate parse
 * errors against `seenRuns`-deduped events.
 *
 * Requires a compound recap phrase (e.g. "Memories of", "Photos from")
 * so legitimate announcement titles like "CRH3 #230 Photo Run" pass
 * through. Not anchored to start-of-title — recap posts sometimes
 * prefix the run number ("CRH3 #186 Memories of Karl"). */
const REPORT_TITLE_RE = /\b(?:(?:Memories|Memory) of|Photos? (?:of|from)|Report (?:of|on)|Write\s*-?\s*Up of|Recap of)\b/i;

type LabelField = "hares" | "location" | "map" | "time" | "date" | "cost" | "onAfter" | "other";

/** Single source of truth for body field labels, shared by parseCrh3Body,
 * urlAfterLabelLine and extractDescription so they can't drift. Keys are the
 * label's letters in lower case without spaces ("Grand Master" → "grandmaster").
 * "other" labels fill no field but still end the value before them; their lines
 * stay in the description. */
const LABEL_FIELDS = new Map<string, LabelField>([
  ["hare", "hares"], ["hares", "hares"], ["gm", "hares"], ["grandmaster", "hares"],
  ["startinglocation", "location"], ["startingpoint", "location"], ["location", "location"],
  ["runsite", "location"], ["meeting", "location"],
  ["earlytime", "time"], ["start", "time"], ["starttime", "time"], ["time", "time"],
  ["date", "date"],
  ["price", "cost"], ["cost", "cost"], ["hashcash", "cost"],
  ["googlelink", "map"], ["googlemaps", "map"],
  ["onafter", "onAfter"], ["ononon", "onAfter"], ["finishinglocation", "onAfter"],
  ["parking", "other"], ["tips", "other"], ["circle", "other"], ["lifts", "other"], ["hotels", "other"],
]);

/** One to three words, then a delimiter: ":", "=", "-" or an en/em dash
 * ("PRICE – 100 Baht"). Code checks which trailing words form a label, so this
 * stays one literal regex. The lookbehind keeps a word inside a URL query string
 * ("…&isShowMobileAppPrice=false") from counting as a label (#2906). */
const LABEL_TOKEN_RE = /(?<![\w&?/.])([A-Za-z]+(?:[ \t]+[A-Za-z]+){0,2})[ \t]*[:=\-–—]/g;

/** Labels written without a delimiter (#3682, #3683): alone on their line
 * ("Starting Location", value below), or opening a sentence before a name or an
 * amount ("Cost 100b. Location Oh My Cup Restaurant."). */
const LONE_LABEL_RE = /^[ \t]*(Starting Location|Starting Point|Location|On After)[ \t]*$/gim;
const SENTENCE_LABEL_RE = /(?:^|\. )(Location(?= [A-Z])|Cost(?= \d))/gm;

/** A keycap digit: the digit, an optional variation selector, then U+20E3. */
const KEYCAP_DIGIT_RE = /(\d)\uFE0F?\u20E3/g;

const WORD_RE = /[A-Za-z]+/g;

/** A line that is just one URL. */
const BARE_URL_RE = /^https?:\/\/\S+$/;
const URL_RE = /https?:\/\/[^\s\])]+/;
const MAPS_URL_RE = /https?:\/\/(?:maps\.app\.goo\.gl|www\.google\.com\/maps)\/[^\s\])]+/g;

/** Price lines under "Price - As per normal": "Non Drinkers - 100 Baht" (#3683). */
const PRICE_LINE_RE = /^(?:non[ -]?drinkers|drinkers|children)\b.*\d/i;

const PROSE_TIME_RE = /\bat \d{1,2}(?:[.:]\d{2})? ?(?:am|pm)\b/i;

/** "6.5km trail" → "6.5km". */
const TRAIL_KM_RE = /\b(\d{1,2}(?:\.\d)?) ?km trail\b/i;
const MILES_PER_KM = 0.621371;

/** A label in the body: the field it fills, where the label starts, and where
 * its value starts (just after the delimiter). */
interface LabelHit {
  field: LabelField;
  start: number;
  valueStart: number;
}

/** Every label in the text, in order. Within a token the longest run of
 * trailing words that is a label wins ("Starting Location" over "Location"),
 * and a label may follow other words ("the Hares:"). */
function findLabels(text: string): LabelHit[] {
  const hits: LabelHit[] = [];
  for (const m of text.matchAll(LABEL_TOKEN_RE)) {
    const words = [...m[1].matchAll(WORD_RE)];
    for (let n = words.length; n > 0; n--) {
      const tail = words.slice(-n);
      const field = LABEL_FIELDS.get(tail.map((w) => w[0]).join("").toLowerCase());
      if (field) {
        hits.push({ field, start: m.index + (tail[0].index ?? 0), valueStart: m.index + m[0].length });
        break;
      }
    }
  }
  for (const re of [LONE_LABEL_RE, SENTENCE_LABEL_RE]) {
    for (const m of text.matchAll(re)) {
      const field = LABEL_FIELDS.get(m[1].replaceAll(/\s/g, "").toLowerCase());
      const start = m.index + m[0].indexOf(m[1]);
      if (field) hits.push({ field, start, valueStart: start + m[1].length });
    }
  }
  return hits.sort((a, b) => a.start - b.start);
}

/** A label's value and the stretch of text it covers, label included. */
interface LabelValue {
  value: string;
  start: number;
  end: number;
}

/** Every non-empty value of a field, in order. A value runs to the newline, the
 * end of the text, or the next label; when nothing follows the label on its own
 * line, it is the next line. */
function labelValues(text: string, labels: LabelHit[], field: LabelField): LabelValue[] {
  const values: LabelValue[] = [];
  for (const hit of labels) {
    if (hit.field !== field) continue;
    const offset = text.slice(hit.valueStart).search(/\S/);
    if (offset < 0) continue;
    const from = hit.valueStart + offset;
    const next = labels.find((l) => l.start >= from);
    if (next?.start === from) continue; // an empty label, then another label
    const newline = text.indexOf("\n", from);
    const end = Math.min(next?.start ?? text.length, newline === -1 ? text.length : newline);
    values.push({ value: text.slice(from, end).trim().replaceAll(/\s+/g, " "), start: hit.start, end });
  }
  return values;
}

/** The line after `end`, when it is a bare URL. */
function urlOnNextLine(text: string, end: number): string | undefined {
  const next = text.slice(end).split("\n").slice(1).find((l) => l.trim())?.trim();
  return next && BARE_URL_RE.test(next) ? next : undefined;
}

/**
 * Start site and its map link. The link is the location value itself, the line
 * right after it, or a "Google Link -" label. Later links are usually the
 * on-after's (#2907), so a link elsewhere counts only when it is the post's only
 * one and the post names no on-after.
 */
function findLocation(text: string, labels: LabelHit[]): { location?: LabelValue; locationUrl?: string } {
  const values = labelValues(text, labels, "location");
  const location = values.find((v) => !BARE_URL_RE.test(v.value));
  const url =
    (location && urlOnNextLine(text, location.end)) ??
    values.find((v) => BARE_URL_RE.test(v.value))?.value ??
    URL_RE.exec(labelValues(text, labels, "map")[0]?.value ?? "")?.[0];
  if (url) return { location, locationUrl: url };
  const links = text.match(MAPS_URL_RE) ?? [];
  const hasOnAfter = labels.some((l) => l.field === "onAfter");
  return { location, locationUrl: links.length === 1 && !hasOnAfter ? links[0] : undefined };
}

/** Hash cash, with the price list when the label only says "As per normal". */
function findCost(text: string, labels: LabelHit[]): LabelValue | undefined {
  const cost = labelValues(text, labels, "cost")[0];
  if (!cost || !/^as per normal/i.test(cost.value)) return cost;
  const prices: string[] = [];
  let end = cost.end;
  for (const line of text.slice(cost.end + 1).split("\n")) {
    if (line.trim() && !PRICE_LINE_RE.test(line.trim())) break;
    if (line.trim()) prices.push(line.trim());
    end += line.length + 1;
  }
  if (prices.length === 0) return cost;
  return { value: `${cost.value}: ${prices.join(", ")}`, start: cost.start, end: Math.min(end, text.length) };
}

/**
 * Parse a CRH3 post title for run number and optional date.
 * Exported for unit testing.
 */
export function parseCrh3Title(title: string, publishDateIso: string): {
  runNumber?: number;
  date?: string;
} {
  const decoded = decodeEntities(title);
  const runMatch = RUN_NUMBER_RE.exec(decoded) ?? BARE_RUN_NUMBER_RE.exec(decoded);
  const runNumber = runMatch ? Number.parseInt(runMatch[1], 10) : undefined;

  // Strip "CRH3#NNN" or "CRH3" prefix and try to parse remaining text as a date
  const stripped = decoded.replace(CLUB_RE, "").replace(/[\s#]*\d*\s*/, "").trim();
  const refDate = parsePublishDate(publishDateIso);
  const date = chronoParseDate(stripped, "en-GB", refDate, { forwardDate: true })
    ?? chronoParseDate(decoded, "en-GB", refDate, { forwardDate: true });

  return { runNumber, date: date ?? undefined };
}

/**
 * Extract fields from a CRH3 post body. The body is loose emoji-labelled
 * text — see top-of-file template. Exported for unit testing.
 */
export function parseCrh3Body(bodyHtml: string, publishDateIso: string): {
  date?: string;
  hares?: string;
  location?: string;
  locationUrl?: string;
  startTime?: string;
  cost?: string;
  onAfter?: string | null;
  trailKm?: number;
  runNumber?: number;
  description?: string;
} {
  const text = decodeEntities(stripHtmlTags(bodyHtml, "\n"))
    .replaceAll(KEYCAP_DIGIT_RE, "$1") // before the emoji go, or "250" becomes "2 5 0" (#3683)
    .replaceAll(EMOJI_RE, " ");

  // Labels need a delimiter (`:`, `=`, `-`, en/em dash), bar the few forms in
  // LONE_LABEL_RE and SENTENCE_LABEL_RE, so prose words inside a value (e.g. "at
  // your own cost", "Circle and ON ON ON") don't truncate it mid-sentence.
  const labels = findLabels(text);
  const haresValue = labelValues(text, labels, "hares")[0];
  const dateValue = labelValues(text, labels, "date")[0];
  const costValue = findCost(text, labels);

  const { location: locationValue, locationUrl } = findLocation(text, labels);
  const location = firstSentence(locationValue?.value);

  const onAfterValue = labelValues(text, labels, "onAfter").find((v) => !BARE_URL_RE.test(v.value));
  // No label: leave the stored value alone. A label with no venue clears it.
  const onAfter = labels.some((l) => l.field === "onAfter")
    ? namedOnAfterVenue(firstSentence(onAfterValue?.value))
    : undefined;

  // EARLY TIME line: "3 for 3:30 pm start" — pull the LATER (run-start)
  // time when both are present, since hashers stagger arrival vs start.
  // A post without that line may still say it in prose: "on Sunday September 7th at 4PM".
  const startTime =
    parseStartTime(labelValues(text, labels, "time")[0]?.value) ?? parseTitleTime(PROSE_TIME_RE.exec(text)?.[0] ?? "");

  // Isolate the run-date line before chrono. The body's date sits on either a
  // labelled "🗓 Date -" line (#2161) or a bare weekday-prefixed line
  // ("Saturday 28th Mar 26", #220). Passing the WHOLE body to chrono makes it
  // latch onto the "(next Saturday)" relative aside, which resolves to the
  // publish-week Saturday — #2161 stored Jun 13 instead of the body's Jun 20.
  // Strip the parenthetical aside for the same reason, then parse just that
  // line. Fall back to the legacy whole-text parse only when no date line is
  // found, so freeform posts still parse. URLs are stripped in the fallback —
  // Google Maps short-link base64 fragments contain digit sequences chrono
  // mis-parses as dates (verified live: #216 `g_ep=EgoyMDI1MTExMi4w` decoded
  // to "20251112" and chrono picked Nov 16 instead of the title's Nov 22).
  const refDate = parsePublishDate(publishDateIso);
  const dateLine = dateValue?.value ?? findWeekdayDateLine(text);
  // Drop the trailing parenthetical aside ("(next Saturday)") — date tokens
  // never contain "(", so truncating at the first "(" is safe and avoids a
  // backtracking-prone regex (Sonar S5852).
  const cleanedDateLine = dateLine?.split("(")[0].trim();
  const fromDateLine = cleanedDateLine
    ? chronoParseDate(cleanedDateLine, "en-GB", refDate, { forwardDate: true })
    : null;
  const date =
    fromDateLine ??
    chronoParseDate(stripUrls(text), "en-GB", refDate, { forwardDate: true }) ??
    undefined;

  // Cut out what a field now holds in full. A truncated directions line or an
  // on-after that names no venue stays readable in the description.
  const stored = [
    haresValue,
    dateValue,
    costValue,
    location === locationValue?.value ? locationValue : undefined,
    onAfter === onAfterValue?.value ? onAfterValue : undefined,
    // A link-only "Starting Location - https://…" leaves a bare label behind.
    ...labelValues(text, labels, "location").filter((v) => BARE_URL_RE.test(v.value)),
    ...labelValues(text, labels, "map"),
  ].filter((v) => v !== undefined);

  const km = TRAIL_KM_RE.exec(text)?.[1];
  const bodyRun = BODY_RUN_NUMBER_RE.exec(text)?.[1];
  return {
    date,
    hares: haresValue?.value,
    location,
    locationUrl,
    startTime,
    cost: costValue?.value,
    onAfter,
    trailKm: km ? Number.parseFloat(km) : undefined,
    runNumber: bodyRun ? Number.parseInt(bodyRun, 10) : undefined,
    description: extractDescription(text, stored),
  };
}

/** Keep a long free-text location to its first sentence ("Wat Huay Pla Kang. We will…"). */
function firstSentence(value: string | undefined): string | undefined {
  if (!value || value.length <= 80) return value;
  // Not after a common address abbreviation ("Nang Lae Rd. Mueang…").
  const m = /^(.{10,}?[a-z)])(?<!\b(?:Rd|St|Ave|Soi|Moo|Mt|Dr|No))\.(?=\s+[A-Z])/.exec(value);
  return m ? `${m[1]}.` : value;
}

/** Parse "3 for 3:30 pm start" → "15:30". Picks the run-start time
 * (last clock pattern) and the meridiem nearest to it.
 *
 * Returns undefined when the input lacks an am/pm marker AND the hour
 * is < 12 (ambiguous). CRH3 runs are always afternoon, so falling back
 * to DEFAULT_START_TIME is safer than wrongly storing 04:00 for
 * "3 for 4 pm start" with a missing meridiem. */
export function parseStartTime(value: string | undefined): string | undefined {
  if (!value) return undefined;
  // 4-digit 24h times ("1430 for 1500 start"): take the run-start (last) one.
  // Only when the value has no colon/dot clock time or am/pm marker, and not for
  // distances ("1000m", "1500 km"), so "3 for 3:30 pm start. 1000m trail" is unaffected.
  const hasClockOrMeridiem = /\d[:.]\d{2}\b|\b[ap]\.?m\b/i.test(value);
  const military = hasClockOrMeridiem
    ? undefined
    : [...value.matchAll(/\b([01]\d|2[0-3])([0-5]\d)\b(?!\s*(?:km|m|k)\b)/gi)].at(-1);
  if (military) return `${military[1]}:${military[2]}`;
  const re = /(\d{1,2})(?:[:.](\d{2}))?/g;
  const matches = [...value.matchAll(re)];
  if (matches.length === 0) return undefined;
  const last = matches.at(-1);
  if (!last) return undefined;
  const hour = Number.parseInt(last[1], 10);
  const minute = last[2] ? Number.parseInt(last[2], 10) : 0;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return undefined;
  // Anchor meridiem detection to text near the matched time (within
  // ~12 chars on either side) so unrelated "PM"/"AM" elsewhere in the
  // input doesn't flip the hour. Using a symmetric window catches
  // "3 PM for 3:30 start" — the meridiem precedes the matched time.
  const lastIndex = last.index ?? 0;
  const windowStart = Math.max(0, lastIndex - 12);
  const window = value.slice(windowStart, lastIndex + last[0].length + 12);
  let ampm = "";
  if (/pm/i.test(window)) ampm = "pm";
  else if (/am/i.test(window)) ampm = "am";
  if (ampm) return formatAmPmTime(hour, minute, ampm);
  // Hour 12+ is unambiguously 24h or noon; anything < 12 with no
  // meridiem is ambiguous — let the caller fall back to default.
  if (hour < 12) return undefined;
  return `${hour.toString().padStart(2, "0")}:${minute.toString().padStart(2, "0")}`;
}

/**
 * Start time in a title: "3PM", "at 4.30PM", "3.30 for 4.00" (#3684). Takes the
 * last one, the run start. A time without am/pm counts as afternoon: the club
 * never announces a morning run that way.
 */
export function parseTitleTime(title: string): string | undefined {
  const last = [...title.matchAll(/\b(\d{1,2})(?:[.:]([0-5]\d))? ?(am|pm)?\b/gi)]
    .filter((m) => m[2] || m[3])
    .at(-1);
  if (!last) return undefined;
  const hour = Number.parseInt(last[1], 10);
  if (hour < 1 || hour > 12) return undefined;
  return formatAmPmTime(hour, Number.parseInt(last[2] ?? "0", 10), last[3]?.toLowerCase() ?? "pm");
}

/** A guard against a pasted essay, not a summary length. */
const MAX_DESCRIPTION_LENGTH = 2000;

/** Run header, date line or link: shown elsewhere on the event. */
const HEADER_LINE_RE = /^(?:Next\s*Run|Saturday\b|Date\b|https?:|www\.)/i;

/** The body text that no other field holds: prose, and labelled lines such as
 * TIPS, Parking and EARLY TIME (which carries the gather time), one per line
 * (#3686). `stored` are the label values already saved in a field. */
function extractDescription(text: string, stored: LabelValue[]): string | undefined {
  let rest = text;
  // Back to front, so earlier offsets stay valid.
  for (const v of [...stored].sort((a, b) => b.start - a.start)) {
    rest = `${rest.slice(0, v.start)}\n${rest.slice(v.end)}`;
  }
  const lines = rest
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => !HEADER_LINE_RE.test(l))
    .map((l) => stripUrls(l).replaceAll(/\s+/g, " ").trim())
    .filter((l) => l.length >= 8);
  if (lines.length === 0) return undefined;
  const joined = lines.join("\n");
  return joined.length > MAX_DESCRIPTION_LENGTH ? `${joined.slice(0, MAX_DESCRIPTION_LENGTH - 1)}…` : joined;
}

/** Lowercased weekday names + 3-letter abbreviations. CRH3 bodies put the run
 * date on a line whose first word is one of these ("Saturday 28th Mar 26"). */
const WEEKDAYS = new Set([
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "mon", "tue", "wed", "thu", "fri", "sat", "sun",
]);

/**
 * Find the first body line whose first word is a weekday name and which also
 * contains a digit — CRH3's bare run-date line ("Saturday 28th Mar 26"), used
 * when there is no labelled "Date -" line (#220). Matching the whole first word
 * against a Set (rather than a prefix regex) avoids false hits on words that
 * merely start with a weekday prefix ("Mongrel", "Sunscreen") and keeps the
 * scan ReDoS-free. Returns undefined when none matches.
 */
function findWeekdayDateLine(text: string): string | undefined {
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const firstWord = /^[A-Za-z]+/.exec(line)?.[0]?.toLowerCase();
    if (firstWord && WEEKDAYS.has(firstWord) && /\d/.test(line)) return line;
  }
  return undefined;
}

/** A minimal Blogger post shape for parsePost. */
export interface Crh3PostInput {
  title: string;
  content: string;
  url: string;
  published: string;
}

/** Result of parsing a CRH3 post. */
export type ParseCrh3PostResult =
  | { ok: true; event: RawEventData }
  | { ok: false; reason: "not-run-post" | "no-date"; title: string };

/** Trail length fields for a distance the post states in kilometres. */
function trailLength(km: number | undefined): Partial<RawEventData> {
  if (km === undefined) return {};
  const miles = Math.round(km * MILES_PER_KM * 100) / 100;
  return { trailLengthText: `${km}km`, trailLengthMinMiles: miles, trailLengthMaxMiles: miles };
}

/**
 * Parse a single CRH3 Blogger post into RawEventData.
 * Exported for unit testing.
 */
export function parseCrh3Post(post: Crh3PostInput): ParseCrh3PostResult {
  const rawTitle = post.title;
  const notRunPost = { ok: false, reason: "not-run-post", title: rawTitle } as const;
  if (!CLUB_RE.test(rawTitle) || REPORT_TITLE_RE.test(rawTitle)) return notRunPost;

  const titleFields = parseCrh3Title(rawTitle, post.published);
  const body = parseCrh3Body(post.content, post.published);
  const runNumber = titleFields.runNumber ?? body.runNumber;
  if (runNumber === undefined) return notRunPost;

  // Body date is canonical (matches CRH3's Saturday cadence). Title date
  // is fallback for posts where the body date didn't parse.
  const date = body.date ?? titleFields.date;
  if (!date) return { ok: false, reason: "no-date", title: rawTitle };

  return {
    ok: true,
    event: {
      date,
      kennelTags: [KENNEL_TAG],
      title: decodeEntities(rawTitle).trim(),
      description: body.description,
      runNumber,
      hares: normalizeHaresField(body.hares),
      location: body.location,
      locationUrl: body.locationUrl,
      startTime: body.startTime ?? parseTitleTime(rawTitle) ?? DEFAULT_START_TIME,
      cost: body.cost,
      onAfter: body.onAfter,
      ...trailLength(body.trailKm),
      sourceUrl: post.url,
    },
  };
}

export class Crh3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const baseUrl = source.url || "https://chiangraihhh.blogspot.com";
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};

    const bloggerResult = await fetchBloggerPosts(baseUrl, BLOGGER_MAX_RESULTS);
    if (bloggerResult.error) {
      errorDetails.fetch = [
        {
          url: baseUrl,
          message: bloggerResult.error.message,
          status: bloggerResult.error.status,
        },
      ];
      return { events: [], errors: [bloggerResult.error.message], errorDetails };
    }

    const events: RawEventData[] = [];
    let filteredOut = 0;
    // Dedupe by (date, runNumber) — Blogger returns newest-first, so the
    // first post per run# is the most recent (announcement). Later posts
    // with the same run# are typically run reports/recaps and must NOT
    // create additional events.
    const seenRuns = new Set<string>();
    let duplicatesSkipped = 0;
    for (let i = 0; i < bloggerResult.posts.length; i++) {
      const post = bloggerResult.posts[i];
      const result = parseCrh3Post({
        title: post.title,
        content: post.content,
        url: post.url,
        published: post.published,
      });
      if (result.ok) {
        const dedupKey = `${result.event.date}|${result.event.runNumber ?? ""}`;
        if (seenRuns.has(dedupKey)) {
          duplicatesSkipped++;
          continue;
        }
        seenRuns.add(dedupKey);
        events.push(result.event);
        continue;
      }
      if (result.reason === "not-run-post") {
        filteredOut++;
        continue;
      }
      errors.push(`CRH3 post "${result.title.slice(0, 80)}" has no parseable date`);
      errorDetails.parse = [
        ...(errorDetails.parse ?? []),
        {
          row: i,
          section: "post",
          field: "date",
          error: "No parseable date",
          rawText: `Title: ${result.title}`.slice(0, 500),
        },
      ];
    }

    const days = options?.days ?? source.scrapeDays ?? 365;
    return applyDateWindow(
      {
        events,
        errors,
        errorDetails: hasAnyErrors(errorDetails) ? errorDetails : undefined,
        diagnosticContext: {
          fetchMethod: "blogger-api",
          blogId: bloggerResult.blogId,
          postsFound: bloggerResult.posts.length,
          postsFilteredOut: filteredOut,
          duplicatesSkipped,
          eventsParsed: events.length,
          fetchDurationMs: bloggerResult.fetchDurationMs,
        },
      },
      days,
    );
  }
}
