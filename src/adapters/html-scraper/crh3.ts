import type { Source } from "@/generated/prisma/client";
import type { ErrorDetails, RawEventData, ScrapeResult, SourceAdapter } from "../types";
import { hasAnyErrors } from "../types";
import { fetchBloggerPosts } from "../blogger-api";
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
/** Matches CRH3 run posts — requires at least one digit to avoid matching run reports. */
const RUN_TITLE_RE = /CRH3\s*#?\s*\d+/i;
/** Extracts the run number if present. */
const RUN_NUMBER_RE = /CRH3\s*#?\s*(\d+)/i;
/** Recap/report titles share the run number with the announcement but
 * have no future-event metadata. Skip them to avoid duplicate parse
 * errors against `seenRuns`-deduped events.
 *
 * Requires a compound recap phrase (e.g. "Memories of", "Photos from")
 * so legitimate announcement titles like "CRH3 #230 Photo Run" pass
 * through. Not anchored to start-of-title — recap posts sometimes
 * prefix the run number ("CRH3 #186 Memories of Karl"). */
const REPORT_TITLE_RE = /\b(?:(?:Memories|Memory) of|Photos? (?:of|from)|Report (?:of|on)|Write\s*-?\s*Up of|Recap of)\b/i;

type LabelField = "hares" | "location" | "time" | "date" | "cost" | "other";

/** Single source of truth for body field labels, shared by parseCrh3Body,
 * urlAfterLabelLine and extractDescription so they can't drift. Keys are the
 * label's letters in lower case without spaces ("Grand Master" → "grandmaster").
 * "other" labels fill no field but still end the value before them. */
const LABEL_FIELDS = new Map<string, LabelField>([
  ["hare", "hares"], ["hares", "hares"], ["gm", "hares"], ["grandmaster", "hares"],
  ["startinglocation", "location"], ["startingpoint", "location"], ["location", "location"],
  ["runsite", "location"], ["meeting", "location"],
  ["earlytime", "time"], ["start", "time"], ["starttime", "time"], ["time", "time"],
  ["date", "date"],
  ["price", "cost"], ["cost", "cost"], ["hashcash", "cost"],
  ["parking", "other"], ["tips", "other"], ["onafter", "other"], ["circle", "other"], ["ononon", "other"],
]);

/** One to three words, then a delimiter: ":", "=", "-" or an en/em dash
 * ("PRICE – 100 Baht"). Code checks which trailing words form a label, so this
 * stays one literal regex. The lookbehind keeps a word inside a URL query string
 * ("…&isShowMobileAppPrice=false") from counting as a label (#2906). */
const LABEL_TOKEN_RE = /(?<![\w&?/.])([A-Za-z]+(?:[ \t]+[A-Za-z]+){0,2})[ \t]*[:=\-–—]/g;

const WORD_RE = /[A-Za-z]+/g;

/** A line that is just one URL. */
const BARE_URL_RE = /^https?:\/\/\S+$/;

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
  return hits;
}

/** The field a trimmed line is labelled with ("Location - …"), if any. */
function lineLabelField(line: string): LabelField | undefined {
  const first = findLabels(line)[0];
  return first?.start === 0 ? first.field : undefined;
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
  const runMatch = RUN_NUMBER_RE.exec(decoded);
  const runNumber = runMatch ? Number.parseInt(runMatch[1], 10) : undefined;

  // Strip "CRH3#NNN" or "CRH3" prefix and try to parse remaining text as a date
  const stripped = decoded.replace(/CRH3\s*#?\s*\d*\s*/i, "").trim();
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
  description?: string;
} {
  const text = decodeEntities(stripHtmlTags(bodyHtml, "\n")).replaceAll(EMOJI_RE, " ");

  // A value runs from its label's delimiter to the newline, the end of the
  // text, or the next label. Labels need a delimiter (`:`, `=`, `-`, en/em
  // dash) so prose words inside a value (e.g. "at your own cost", "Circle
  // and ON ON ON") don't truncate it mid-sentence.
  const labels = findLabels(text);
  const grab = (field: LabelField): string | undefined => {
    for (const hit of labels) {
      if (hit.field !== field) continue;
      const offset = text.slice(hit.valueStart).search(/\S/);
      if (offset < 0) continue;
      const from = hit.valueStart + offset;
      const newline = text.indexOf("\n", from);
      const nextLabel = labels.find((l) => l.start > from)?.start ?? text.length;
      const end = Math.min(nextLabel, newline === -1 ? text.length : newline);
      // `from` is a non-space character before `end`, so the value is never empty.
      return text.slice(from, end).trim().replaceAll(/\s+/g, " ");
    }
    return undefined;
  };

  const hares = grab("hares");
  const rawLocation = firstSentence(grab("location"));
  const cost = grab("cost");

  // Route bare URLs to `locationUrl` so the merge pipeline's
  // sanitizeLocation() doesn't drop the value (it filters bare URLs)
  // and resolveCoords() can pick up Maps short-link coordinates.
  const isUrlOnly = rawLocation && BARE_URL_RE.test(rawLocation);
  const location = isUrlOnly ? undefined : rawLocation;
  // A map link on the line right after the label ("STARTING POINT: …" then the
  // link on its own line) is the start site; later links (ON AFTER) are not (#2907).
  const locationUrl = isUrlOnly ? rawLocation : urlAfterLabelLine(text);

  // EARLY TIME line: "3 for 3:30 pm start" — pull the LATER (run-start)
  // time when both are present, since hashers stagger arrival vs start.
  const earlyLine = grab("time");
  const startTime = parseStartTime(earlyLine);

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
  const dateLine = grab("date") ?? findWeekdayDateLine(text);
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

  const description = extractDescription(text);

  return { date, hares, location, locationUrl, startTime, cost, description };
}

/** Keep a long free-text location to its first sentence ("Wat Huay Pla Kang. We will…"). */
function firstSentence(value: string | undefined): string | undefined {
  if (!value || value.length <= 80) return value;
  // Not after a common address abbreviation ("Nang Lae Rd. Mueang…").
  const m = /^(.{10,}?[a-z)])(?<!\b(?:Rd|St|Ave|Soi|Moo|Mt|Dr|No))\.(?=\s+[A-Z])/.exec(value);
  return m ? `${m[1]}.` : value;
}

/** The bare URL on the line immediately after a labelled location line, if any. */
function urlAfterLabelLine(text: string): string | undefined {
  const lines = text.split("\n").map((l) => l.trim());
  const i = lines.findIndex((l) => lineLabelField(l) === "location");
  const next = i >= 0 ? lines[i + 1] : undefined;
  return next && BARE_URL_RE.test(next) ? next : undefined;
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

/** Pull freeform description line(s) — anywhere in the body that isn't
 * a header line, date line, labelled line, URL line, or short noise.
 *
 * The labelled-line filter requires a delimiter (`:`, `=`, `-`) after
 * the label name so prose lines starting with a label-shaped word
 * (e.g. "Time for a beer!", "Parking note: keep right") aren't
 * misclassified as labelled fields and dropped from the description. */
function extractDescription(text: string): string | undefined {
  const lines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const headerLike = /^Next\s*Run|^Saturday\b|^(?:https?:|www\.)/i;
  const desc: string[] = [];
  for (const line of lines) {
    if (headerLike.test(line)) continue;
    if (lineLabelField(line)) continue;
    if (line.length < 8) continue;
    desc.push(line);
  }
  if (desc.length === 0) return undefined;
  const joined = desc.join(" ");
  return joined.length > 240 ? `${joined.slice(0, 239)}…` : joined;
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

/**
 * Parse a single CRH3 Blogger post into RawEventData.
 * Exported for unit testing.
 */
export function parseCrh3Post(post: Crh3PostInput): ParseCrh3PostResult {
  const rawTitle = post.title;
  if (!RUN_TITLE_RE.test(rawTitle) || REPORT_TITLE_RE.test(rawTitle)) {
    return { ok: false, reason: "not-run-post", title: rawTitle };
  }

  const titleFields = parseCrh3Title(rawTitle, post.published);
  const body = parseCrh3Body(post.content, post.published);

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
      runNumber: titleFields.runNumber,
      hares: normalizeHaresField(body.hares),
      location: body.location,
      locationUrl: body.locationUrl,
      startTime: body.startTime ?? DEFAULT_START_TIME,
      cost: body.cost,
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
