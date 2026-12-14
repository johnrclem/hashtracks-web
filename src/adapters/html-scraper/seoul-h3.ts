import * as cheerio from "cheerio";
import type { Cheerio, CheerioAPI } from "cheerio";
import type { Element } from "domhandler";
import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult } from "../types";
import { fetchHTMLPage, isoDate, MONTHS, MS_PER_DAY, stripHtmlTags } from "../utils";
import { containsHarePii, scrubHarePii } from "./sh3-pii";

/**
 * Seoul Hash House Harriers (SH3) — Seoul, South Korea.
 *
 * HashTracks' first 🇰🇷 kennel: "Korea's Mother Hash", men-only, est. 1972.
 * seoulhash.com is a plain-PHP SSR site (no JS render needed). `index.php`
 * server-renders exactly ONE block — the current week's run — inside a clean,
 * semantically-classed structure:
 *
 *   <div class="event">
 *     <div class="number">2897</div>            ← run number (bare integer)
 *     <div class="title">Anti-Celibacy Day</div> ← run theme
 *     <div class="section">
 *       <div class="label_value">
 *         <div class="label">Meeting Time:</div>
 *         <div class="value">2026/06/13 16:00</div>   ← full date + time
 *       </div>
 *       …Title / Location / Geo Coordinates / Hares / Apres Trail / Hash Cash…
 *     </div>
 *     <div class="section"><div class="subsection"><p>…prose…</p></div></div>
 *   </div>
 *
 * Because the classes are stable and descriptive, parsing keys on the visible
 * `.label` text via a `Map` (`.get()` avoids object-injection sinks) rather than
 * on the rotating-class flattened-text approach used by manila-h3.ts.
 *
 * The last text slot (`.subsection`) normally holds the forward "Hareline"
 * schedule: year-less dated lines, in wordings that change every few months
 * (see `readTextSlot`). `fetch` emits those as separate upcoming events (#2239),
 * year-resolved off the featured run; each carries only date + (optional) hares —
 * the authoritative run number, title, and time arrive when it later becomes the
 * featured run.
 *
 * `archive.php` carries deep history in the SAME `.event` markup — the exported
 * `parseSeoulH3Events` is reused by the one-shot historical backfill (which does
 * not emit Hareline events).
 *
 * Forward-only page → `config.upcomingOnly: true` protects reconcile as runs
 * age off, and a mandatory fail-loud guard surfaces markup drift instead of
 * silently emitting `events: []` (the zero-event health alert can't catch that
 * on a brand-new source whose baseline is already 0).
 */

const KENNEL_TAG = "sh3-kr";
// Kennel default carried on Kennel.hashCash → only set Event.cost when a run differs.
const DEFAULT_HASH_CASH = "W10,000";
// "2026/06/13 16:00" (optionally trailed by " (Sunset: 19:53)") → date + time.
// Anchored at start, so the trailing parenthetical is ignored.
const MEETING_TIME_RE = /^(\d{4})\/(\d{2})\/(\d{2})\s+(\d{1,2}):(\d{2})/;
// A bare "…/maps/place/" link with no place id/coords → not worth storing.
const BARE_MAPS_RE = /\/maps\/place\/?$/i;

// The "Hareline" forward schedule (#2239), in every wording found in the Wayback
// Machine's copies of index.php and in the slots archive.php keeps for past runs:
// headed "Hareline", "Hare Line", "RECEDING HARELINE:", "==== Hare Line ====" or not
// at all, with lines like "March 21 - Hymen", "22 Nov - Hymen", "Aug 15- Hymen",
// "Sept - 5 - Hymen", "Mar 2nd: Hymen", "November 2, Hymen", "MAR 2ND HYMEN" and
// "7/6 - Hymen".
const LIST_HEADING_RE = /^\W*(?:receding\s+)?hare\s?line\b/i;
const LIST_MONTHS: Record<string, number> = { ...MONTHS, sept: 9 };
// Not seen on the site yet: "Sat, Dec 19 - Hymen".
const WEEKDAY_PREFIX_RE = /^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*[,.]?\s+/i;
const MONTH_FIRST_RE = /^([a-z]+)\.?\s+(?:-\s+)?(\d{1,2})(?:st|nd|rd|th)?(?![a-z\d])/i;
const DAY_FIRST_RE = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?/i;
const NUMERIC_DATE_RE = /^(\d{1,2})\/(\d{1,2})(?![\d/])/;
// What follows the date: a dash or colon marks a list line even without a heading.
const DASH_RE = /^\s*[-–—:]/;
const SEPARATOR_RE = /^[\s,:–—-]+/;
// "June 20 is the GM changeover": a lowercase word after the date makes it prose.
// Case-sensitive on purpose: every hare in the archive starts with a capital.
const SENTENCE_RE = /^,?\s+[a-z]/;
// "Hare needed (possibly Bloodfish)" / "TBA" → no hare assigned yet.
const NO_HARE_RE = /^(?:hares?\s+needed|tb[ad])\b/i;
// The furthest line in archive.php was 23 weeks out. Beyond half a year, a
// year-less date is one that has passed, not next year's.
const HARELINE_WINDOW_MS = 183 * MS_PER_DAY;

/** "Meeting Time:" / "Location: " → "meeting time" (lowercased, colon stripped). */
function labelKey(label: string): string {
  return label.replace(/:\s*$/, "").trim().toLowerCase();
}

/** Date (UTC noon) + "HH:MM" from "2026/06/13 16:00", or null on drift. */
function parseMeetingTime(value: string): { date: string; startTime: string } | null {
  const m = MEETING_TIME_RE.exec(value.trim());
  if (!m) return null;
  const year = Number.parseInt(m[1], 10);
  const month = Number.parseInt(m[2], 10);
  const day = Number.parseInt(m[3], 10);
  const hour = Number.parseInt(m[4], 10);
  const minute = Number.parseInt(m[5], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const utc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  // Round-trip rejects impossible dates (e.g. 31 in a 30-day month).
  if (utc.getUTCDate() !== day || utc.getUTCMonth() !== month - 1) return null;
  return {
    date: utc.toISOString().slice(0, 10),
    startTime: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
  };
}

/** A line of the Hareline: "March 21 - Hymen". */
interface HarelineRow {
  month: number;
  day: number;
  /** What follows the date: a hare, "Hare needed" or nothing. */
  text: string;
  isDashed: boolean;
  isNumeric: boolean;
}

/** The date a line starts with. `rest` is what follows it. */
function readLeadingDate(line: string) {
  const text = line.replace(WEEKDAY_PREFIX_RE, "");
  const numeric = NUMERIC_DATE_RE.exec(text);
  if (numeric) {
    const rest = text.slice(numeric[0].length);
    return { month: Number(numeric[1]), day: Number(numeric[2]), rest, isNumeric: true };
  }
  const monthFirst = MONTH_FIRST_RE.exec(text);
  const match = monthFirst ?? DAY_FIRST_RE.exec(text);
  if (!match) return null;
  const [name, day] = monthFirst ? [match[1], match[2]] : [match[2], match[1]];
  const month = name.toLowerCase();
  if (!Object.hasOwn(LIST_MONTHS, month)) return null;
  return { month: LIST_MONTHS[month], day: Number(day), rest: text.slice(match[0].length), isNumeric: false };
}

/** Read a Hareline row, or null for any other line, prose that opens with a date included. */
function readHarelineRow(line: string): HarelineRow | null {
  const date = readLeadingDate(line);
  if (!date) return null;
  const { rest, ...fields } = date;
  const text = rest.replace(SEPARATOR_RE, "");
  if (SENTENCE_RE.test(rest) && !NO_HARE_RE.test(text)) return null;
  return { ...fields, text, isDashed: DASH_RE.test(rest) };
}

/** One of the page's text slots: its prose, and the Hareline it may hold. */
interface TextSlot {
  prose: string;
  hareline: HarelineRow[];
  /** Lines under a heading that hold a number, when none of them reads as a row. */
  unread: string[];
}

/**
 * Split a text slot into prose and Hareline. Rows make a list under a heading, or,
 * in the Hareline's own slot (the last), when one has a dash or there are several.
 * The other slots need two with a dash.
 */
function readTextSlot(html: string, isLast: boolean): TextSlot {
  // A line ends with its paragraph or <br>; a line break in the page's source is a space.
  const lines = stripHtmlTags(html.replace(/\s+/g, " "), "\n").split("\n").filter(Boolean);
  const heading = lines.findIndex((line) => LIST_HEADING_RE.test(line));
  const read = lines.map((line, index) => (index > heading ? readHarelineRow(line) : null));
  const rows = read.filter((row) => row !== null);
  const dashed = rows.filter((row) => row.isDashed).length;
  const isList = heading >= 0 || (isLast ? rows.length > 1 || dashed > 0 : dashed > 1);

  // The list runs to the end of the slot, contact line included. Without a heading
  // in its own slot, the line above it is an intro ("If no one steps up to hare, …").
  let prose = lines;
  if (heading >= 0) prose = lines.slice(0, heading);
  else if (isList) prose = isLast ? [] : lines.slice(0, read.findIndex((row) => row !== null));
  // The Hareline's slot can also hold just the HonSec's contact line.
  if (isLast) prose = prose.filter((line) => !containsHarePii(line));

  // "13/11" can only be day first, and then so is the rest of its list ("6/11").
  const isDayFirst = rows.some((row) => row.month > 12);
  return {
    prose: prose.join(" "),
    hareline: (isList ? rows : []).map((row) =>
      isDayFirst && row.isNumeric ? { ...row, month: row.day, day: row.month } : row,
    ),
    unread:
      heading >= 0 && rows.length === 0
        ? lines.slice(heading + 1).filter((line) => /\d/.test(line) && !containsHarePii(line))
        : [],
  };
}

function readTextSlots($: CheerioAPI, $event: Cheerio<Element>): TextSlot[] {
  return $event
    .find(".section .subsection")
    .toArray()
    .map((slot, index, all) => readTextSlot($(slot).html() ?? "", index === all.length - 1));
}

/** Parse one `.event` block into a RawEventData, or null on unparseable date. */
function parseEventBlock($: CheerioAPI, el: Element, sourceUrl: string): RawEventData | null {
  const $ev = $(el);

  // label → value map; Geo Coordinates href captured separately in the same pass.
  const labels = new Map<string, string>();
  let geoHref: string | undefined;
  $ev.find(".label_value").each((_i, lv) => {
    const label = labelKey($(lv).find(".label").first().text());
    if (!label) return;
    labels.set(label, $(lv).find(".value").first().text().trim());
    if (label === "geo coordinates") {
      geoHref = $(lv).find(".value a").first().attr("href")?.trim();
    }
  });

  const meeting = labels.get("meeting time");
  const dt = meeting ? parseMeetingTime(meeting) : null;
  if (!dt) return null; // caller fails loud

  const runText = $ev.find(".number").first().text().trim();
  const runNumber = /^\d+$/.test(runText) ? Number.parseInt(runText, 10) : undefined;

  // `.title` is the run theme; left undefined when blank → merge synthesizes
  // "Seoul H3 Trail #N".
  const title = $ev.find(".title").first().text().trim() || undefined;

  const location = labels.get("location") || undefined;
  // Scrub phone numbers / emails the live page may embed in hare names — the
  // merge pipeline's sanitizeHares does not strip mid-string PII (#2227).
  const hares = scrubHarePii(labels.get("hares"));

  const hashCash = labels.get("hash cash");
  const cost = hashCash && hashCash !== DEFAULT_HASH_CASH ? hashCash : undefined;

  // Store the Maps URL only if it carries a real place (not the bare stub).
  const locationUrl = geoHref && !BARE_MAPS_RE.test(geoHref) ? geoHref : undefined;

  // Prose subsections (theme/notes/directions) → description; on-after first.
  const proseParts: string[] = [];
  const apres = labels.get("apres trail");
  if (apres) proseParts.push(`Apres: ${apres}`);
  // The Hareline is emitted as its own events (#2239), not folded into this run's description.
  for (const { prose } of readTextSlots($, $ev)) {
    if (prose) proseParts.push(prose);
  }
  const description = proseParts.join("\n\n") || undefined;

  return {
    date: dt.date,
    kennelTags: [KENNEL_TAG],
    runNumber,
    title,
    startTime: dt.startTime,
    location,
    hares,
    cost,
    description,
    locationUrl,
    sourceUrl,
  };
}

/**
 * Parse every `.event` block in a Seoul H3 page (index.php OR archive.php).
 * Blocks with an unparseable Meeting Time are skipped. Reused by the backfill.
 */
export function parseSeoulH3Events(html: string, sourceUrl: string): RawEventData[] {
  const $ = cheerio.load(html);
  const events: RawEventData[] = [];
  $(".content .event").each((_i, el) => {
    const event = parseEventBlock($, el, sourceUrl);
    if (event) events.push(event);
  });
  return events;
}

/** Resolve a year-less month/day to the `YYYY-MM-DD` that follows the anchor (Dec→Jan
 *  wraps), or null when there is none within the Hareline's window. */
function resolveForwardFromAnchor(month: number, day: number, anchorMs: number): string | null {
  const anchorYear = new Date(anchorMs).getUTCFullYear();
  for (const year of [anchorYear, anchorYear + 1]) {
    const date = isoDate(year, month, day);
    if (!date) continue;
    const ahead = Date.parse(`${date}T12:00:00Z`) - anchorMs;
    if (ahead > 0 && ahead <= HARELINE_WINDOW_MS) return date;
  }
  return null;
}

/**
 * Parse the "Hareline" forward schedule (index.php) into upcoming RawEvents, with
 * the year resolved forward off `anchorDate` (the featured run's date). Lines for
 * the featured run itself or earlier ones are skipped, and so is a second line for
 * the same date: merge would take either for an update of the first. Returns []
 * when the page has no Hareline.
 */
export function parseSeoulHareline(
  html: string,
  anchorDate: string,
  sourceUrl: string,
): RawEventData[] {
  const anchorMs = Date.parse(`${anchorDate}T12:00:00Z`);
  if (Number.isNaN(anchorMs)) return [];
  const $ = cheerio.load(html);
  const events = new Map<string, RawEventData>();
  const rows = readTextSlots($, $(".content .event")).flatMap((slot) => slot.hareline);
  for (const row of rows) {
    const date = resolveForwardFromAnchor(row.month, row.day, anchorMs);
    if (!date || events.has(date)) continue;
    // A real name is scrubbed for PII; a placeholder ("Hare needed" / "TBD")
    // emits null (explicit clear) — NOT undefined — so a hare previously assigned
    // to this forward date is wiped rather than preserved by the merge tri-state
    // when the assignment reverts to "Hare needed" (Codex review, #2239).
    const hares = row.text && !NO_HARE_RE.test(row.text) ? scrubHarePii(row.text) : null;
    // title / runNumber / startTime are left undefined: they arrive when the run
    // becomes the featured run, and the merge pipeline keys on kennel + date.
    events.set(date, { date, kennelTags: [KENNEL_TAG], hares, sourceUrl });
  }
  return [...events.values()];
}

/**
 * Why a page that gave no Hareline events isn't simply a week without one, or null
 * when it is. The page always prints its text slots, and the last one is blank when
 * there is no Hareline. A list with only the featured run on it is also fine.
 */
function unreadableHarelineReason($: CheerioAPI, featuredDate: string): string | null {
  const slots = readTextSlots($, $(".content .event"));
  if (slots.length === 0) return "no text slots found";
  const year = Number(featuredDate.slice(0, 4));
  const count = slots.flatMap(({ hareline, unread }) => [
    ...hareline.filter((row) => isoDate(year, row.month, row.day) !== featuredDate),
    ...unread,
  ]).length;
  return count > 0 ? `no upcoming run in its ${count} line(s)` : null;
}

/**
 * Seoul H3 HTML scraper. Fetches index.php (static SSR — no browser render),
 * parses the single current run plus the Hareline, and fails loud on
 * markup/format drift in either.
 */
export class SeoulH3Adapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  // `options.days` is intentionally ignored: index.php renders the current run
  // plus a short forward "Hareline" — both already within any sane window.
  async fetch(source: Source, _options?: { days?: number }): Promise<ScrapeResult> {
    const url = source.url || "https://seoulhash.com/index.php";
    const page = await fetchHTMLPage(url);
    if (!page.ok) return page.result;

    const { html, structureHash, fetchDurationMs } = page;
    const events = parseSeoulH3Events(html, url);

    if (events.length === 0) {
      return {
        events: [],
        errors: ["Seoul H3: no current run parsed"],
        structureHash,
        diagnosticContext: { fetchDurationMs },
      };
    }

    // index.php exposes the current featured run plus a forward "Hareline"
    // schedule (#2239). Emit the featured run + the upcoming Hareline entries,
    // year-resolved off the featured run's date.
    const featured = events[0];
    const hareline = parseSeoulHareline(html, featured.date, url);
    const all = [featured, ...hareline];

    // The featured run keeps the scrape non-empty, so nothing else would notice
    // a Hareline that stopped parsing (#3134).
    const reason = hareline.length === 0 ? unreadableHarelineReason(page.$, featured.date) : null;
    const message = reason ? `Seoul H3 Hareline: ${reason} (${url})` : null;

    return {
      events: all,
      errors: message ? [message] : [],
      errorDetails: message ? { parse: [{ row: 0, section: "hareline", error: message }] } : undefined,
      structureHash,
      diagnosticContext: {
        eventsParsed: all.length,
        harelineEvents: hareline.length,
        fetchDurationMs,
      },
    };
  }
}
