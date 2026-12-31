/**
 * Atlanta Hash Board phpBB Atom Feed Adapter
 *
 * Scrapes board.atlantahash.com for trail announcements via built-in phpBB Atom
 * feeds. Each subforum exposes a feed at:
 *   https://board.atlantahash.com/app.php/feed/forum/{forumId}
 *
 * Returns up to 15 entries per feed with full post content inline.
 * One HTTP request per kennel subforum (9 forums → 9 requests, fetched concurrently).
 */

import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, ErrorDetails, ParseError } from "../types";
import { HARE_PII_RES } from "../hare-pii";
import { safeFetch, type ProxyEgress } from "../safe-fetch";
import { parse12HourTime, validateSourceConfig, decodeEntities, stripHtmlTags, chronoParseDate, buildDateWindow, cleanLocationName, extractHashRunNumber } from "../utils";

// ── Config shape ──

interface ForumConfig {
  kennelTag: string;
  hashDay: string; // e.g. "Saturday", "Monday"
}

interface AtlantaHashBoardConfig {
  forums: Record<string, ForumConfig>;
  /**
   * Route fetches through the NAS residential proxy. The origin WAF blocks
   * cloud-egress IPs entirely; this flag opts a source into proxy routing.
   * Not a guaranteed bypass — some residential IPs (including the NAS at
   * times) are also blocked. (#633) Convenience alias for `egress: "residential"`.
   */
  useResidentialProxy?: boolean;
  /**
   * Proxy-relay egress for feed fetches. board.atlantahash.com sits behind
   * OVH's anti-DDoS firewall, which drops BOTH Vercel and the home residential
   * range (so "residential" is insufficient) but lets a VPN exit through — set
   * `egress: "vpn"` to route via the VPN-relay (#2054). Omit for direct fetch.
   */
  egress?: ProxyEgress;
  /**
   * Egress to retry a forum feed through when the primary `egress` fails
   * (proxy 5xx / timeout / non-OK). OVH's allow/deny list is a moving target:
   * on 2026-11-05 the rotated VPN exit (185.198.240.147) was silently dropped
   * while the home residential range — blocked in mid-2026 — was accepted
   * again. Pairing the two keeps the scrape alive whichever side OVH is
   * currently dropping.
   */
  fallbackEgress?: ProxyEgress;
}

// ── Atom feed types ──

export interface AtomEntry {
  title: string;
  published: string; // ISO 8601
  author: string;
  link: string;
  category: string; // subforum label
  content: string; // raw HTML
}

// ── Exported helpers (for unit testing) ──

/** Check if an Atom entry is a reply (not a new topic). */
export function isReplyEntry(title: string): boolean {
  // phpBB reply titles contain " • Re: " (bullet + "Re:")
  return /\s[•·]\s*Re:\s/i.test(title);
}

/** Parse Atom XML feed into structured entries. */
export function parseAtomFeed(xml: string): AtomEntry[] {
  const $ = cheerio.load(xml, { xml: true });
  const entries: AtomEntry[] = [];

  $("entry").each((_, el) => {
    const entry = $(el);
    const title = decodeEntities(entry.find("title").text().trim());
    const published = entry.find("published").text().trim();
    const author = decodeEntities(entry.find("author > name").text().trim());
    const link = entry.find("link").attr("href") ?? "";
    const category = decodeEntities(entry.find("category").attr("label") ?? "");
    const content = entry.find("content").text().trim();

    if (title && published) {
      entries.push({ title, published, author, link, category, content });
    }
  });

  return entries;
}

/**
 * Extract the event date from a phpBB post title and body.
 *
 * Priority:
 * 1. Explicit date in body (e.g., "When: 3/8/26", "Date: March 8, 2026")
 * 2. Date hint in title (e.g., "Saturday March 8th", "#1638 March 2nd")
 * 3. A Thanksgiving run ("Thanksgiving Morning!") → that year's Thanksgiving
 * 4. Infer from post date + kennel's regular hash day
 */
export function extractEventDate(
  title: string,
  body: string,
  postDate: string,
  hashDay: string,
): string | null {
  return extractExplicitEventDate(title, body, postDate) ?? inferDateFromHashDay(new Date(postDate), hashDay);
}

/** A date the post states (body, title or holiday); null when only the hash day could place it. */
export function extractExplicitEventDate(
  title: string,
  body: string,
  postDate: string,
): string | null {
  const refDate = new Date(postDate);
  if (Number.isNaN(refDate.getTime())) return null;

  // 1. Check body for explicit date patterns
  const dateLinePatterns = [
    /(?:When|Date|Day)\s*:\s*([^\n<]*)(?:\n|<br|$)/i,
    /(\d{1,2}\/\d{1,2}\/\d{2,4})/,
  ];
  for (const pattern of dateLinePatterns) {
    const match = pattern.exec(body);
    if (match) {
      const parsed = parseNearPost(match[1], refDate);
      if (parsed) return parsed;
    }
  }

  // 2. Try parsing date from title
  // Strip kennel prefix like "Atlanta Hash (Saturdays) • " or "Moonlite #1638 "
  const normalized = title.replace(/·/g, "•");
  let titleClean = normalized.includes("•") ? normalized.split("•").pop()!.trim() : title;
  // Strip run numbers (e.g., "#1638") and the "½" of an anniversary
  // ("XXVII 1/2 Bandit", #3148: read as Jan 2) that confuse chrono-node.
  titleClean = titleClean.replace(/#\d+/g, "").replace(/\b([IVXLC]+|\d+) 1\/2\b/gi, "$1").trim();
  // A Thanksgiving run with no written date (#3148). Checked before chrono,
  // which reads "Thanksgiving Morning!" as tomorrow morning. "Saturday after
  // Thanksgiving" or "Black Friday" is that day of Thanksgiving week; "Pre-",
  // "Post-" and "Thanksgiving Eve" are other days, left to chrono.
  if (/\bThanksgiving\b/i.test(titleClean) && !/\d/.test(titleClean) && !NOT_THANKSGIVING_DAY_RE.test(titleClean)) {
    const weekday = WEEK_AFTER_DAY_RE.exec(titleClean)?.[1].toLowerCase();
    return thanksgivingAfter(refDate, weekday ? (WEEKDAY_STEMS.indexOf(weekday) + 3) % 7 : 0);
  }
  const titleParsed = parseNearPost(titleClean, refDate);
  if (titleParsed) return titleParsed;

  // 3. "Thanksgiving morning/day" in the body of an otherwise dateless post
  if (/\bThanksgiving\s+(?:morning|day)\b/i.test(body)) return thanksgivingAfter(refDate);
  return null;
}

/** Days past the post date beyond which a year-less date means last year's, not next year's. */
const MAX_FORWARD_DAYS = 183;
/** Days after Thanksgiving before a post's "Thanksgiving" means next year's. */
const THANKSGIVING_RECAP_DAYS = 30;
const NOT_THANKSGIVING_DAY_RE = /\b(?:before|pre|post)[\s-]*Thanksgiving\b|\bThanksgiving\s+Eve\b/i;
/** Weekday stems from Sunday; Thursday is left out, being Thanksgiving itself. */
const WEEKDAY_STEMS = ["sun", "mon", "tues", "wednes", "thurs", "fri", "satur"];
const WEEK_AFTER_DAY_RE = /\b(sun|mon|tues|wednes|fri|satur)day\b/i;

/**
 * chrono with forwardDate, except a year-less date more than ~6 months past
 * the post is the same day in the post's year: a March post still in the feed
 * in May made "Sat. Mar. 28" 2027 (#3147).
 */
function parseNearPost(text: string, refDate: Date): string | null {
  const parsed = chronoParseDate(text, "en-US", refDate, { forwardDate: true });
  if (!parsed || hasWrittenYear(text, refDate, parsed)) return parsed;
  const days = (Date.parse(`${parsed}T12:00:00Z`) - refDate.getTime()) / 86_400_000;
  if (days <= MAX_FORWARD_DAYS) return parsed;
  const earlier = `${Number(parsed.slice(0, 4)) - 1}${parsed.slice(4)}`;
  // Feb 29 has no earlier-year twin; keep chrono's date.
  return new Date(`${earlier}T12:00:00Z`).toISOString().startsWith(earlier) ? earlier : parsed;
}

/**
 * True when the text states its year in any form chrono reads ("9/18/27",
 * "18 Sep 27", "March 8, 2026"): read from a year earlier, it gives the same
 * date. A year-less date moves with the reference year.
 */
function hasWrittenYear(text: string, refDate: Date, parsed: string): boolean {
  const yearEarlier = new Date(refDate);
  yearEarlier.setUTCFullYear(refDate.getUTCFullYear() - 1);
  return chronoParseDate(text, "en-US", yearEarlier, { forwardDate: true }) === parsed;
}

/**
 * The fourth Thursday of November in the post's year, plus `daysAfter` for a
 * day of that week. A recap posted after it is still that Thanksgiving; only
 * once it is a month past does a post mean next year's.
 */
function thanksgivingAfter(refDate: Date, daysAfter = 0): string {
  const thanksgiving = (y: number) => {
    const first = new Date(Date.UTC(y, 10, 1)).getUTCDay();
    return Date.UTC(y, 10, 1 + ((4 - first + 7) % 7) + 21, 12);
  };
  const year = refDate.getUTCFullYear();
  const past = (refDate.getTime() - thanksgiving(year)) / 86_400_000 > THANKSGIVING_RECAP_DAYS;
  const day = thanksgiving(past ? year + 1 : year) + daysAfter * 86_400_000;
  return new Date(day).toISOString().slice(0, 10);
}

/** Find the next occurrence of a named day of week on or after the reference date. */
function inferDateFromHashDay(refDate: Date, hashDay: string): string | null {
  // An unparseable post date gives no week to place the run in.
  if (Number.isNaN(refDate.getTime())) return null;
  const dayMap: Record<string, number> = {
    sunday: 0, monday: 1, tuesday: 2, wednesday: 3,
    thursday: 4, friday: 5, saturday: 6,
  };
  const target = dayMap[hashDay.toLowerCase()];
  if (target === undefined) return null;

  const d = new Date(refDate);
  const current = d.getUTCDay();
  const daysAhead = (target - current + 7) % 7;
  d.setUTCDate(d.getUTCDate() + daysAhead);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Strip phpBB post-banner lines (e.g. `by mtmedori » Sat Mar 28, 2026 3:19 pm`)
 * from the extracted text. These banner lines bleed into stripHtmlTags() output
 * and leak post-timestamps into start-time extraction (#1588).
 *
 * Heuristic: a banner line carries ALL THREE of:
 *   1. the U+00BB right-pointing double angle quotation mark (`»`), phpBB's
 *      signature author-vs-date separator;
 *   2. a month name (Jan…Dec);
 *   3. a 4-digit year.
 *
 * Requiring `»` keeps legitimate prose lines like
 * `Time: Saturday March 8, 2026, meet 1:30 PM` from being stripped — that's
 * event copy, not a banner (Codex review).
 *
 * Implemented as line-split + per-line predicate to keep each regex provably
 * linear (Sonar S5852).
 */
// Split into abbreviation + full-name regexes. Each has 12 alternations with
// no nested optional groups → regex complexity ~12, well under Sonar S5843's
// budget of 20. Word-boundary `\b` already prevents over-matching on words
// like "Marching" / "Maybe" / "Decoration" (Gemini + Claude-bot review on PR
// #1622), because the next char after the month token is still a word char
// and `\b` requires a word→non-word transition.
const MONTH_ABBR_RE =
  /\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/i;
const MONTH_FULL_RE =
  /\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\b/i;
const FOUR_DIGIT_YEAR_RE = /\b\d{4}\b/;
function isBannerLine(line: string): boolean {
  return (
    line.includes("»") &&
    (MONTH_ABBR_RE.test(line) || MONTH_FULL_RE.test(line)) &&
    FOUR_DIGIT_YEAR_RE.test(line)
  );
}

/**
 * phpBB "Last edited by <user> on <date> <time>, edited N time(s) in total."
 * notice. Unlike the author banner it uses "on" (not `»`), so `isBannerLine`
 * misses it — and its trailing edit timestamp (e.g. `3:48 am`) is a real
 * `H:MM am/pm` token that can leak into startTime, producing improbable pre-dawn
 * start times on evening hashes (soco-h3 6/19 stored `03:48`; suppression #2054).
 * Keyed on the phpBB-fixed "edited … in total" phrasing so it can't match event
 * copy.
 */
const EDIT_NOTICE_RE = /\bedited\s+\d+\s+times?\s+in\s+total\b/i;
function isEditNoticeLine(line: string): boolean {
  return EDIT_NOTICE_RE.test(line);
}
export function stripPhpBbBanners(text: string): string {
  return text
    .split("\n")
    .filter((line) => !isBannerLine(line) && !isEditNoticeLine(line))
    .join("\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/**
 * Strip phpBB markdown emphasis (`**bold**`, `*italic*`, `***both***`) from a
 * captured field value. The Pinelake H3 subforum (and others on the Atlanta
 * board) heavily use markdown-bold/italic wrapping that bleeds verbatim into
 * label captures (#1640 — haresText was `** *Debbie Does Digits*`).
 *
 * Strips every `*` character globally (any literal asterisk in a scribe-
 * authored field is collateral damage — Pinelake posts have no
 * known-good asterisk-bearing hash names, and the markdown emphasis
 * cleanup is more valuable than preserving rare in-name asterisks).
 * Trailing/leading whitespace is trimmed and internal runs collapsed.
 *
 * (#1695 review: gemini flagged a docstring claim about word-boundary
 * conservatism that the implementation never did — the blanket strip
 * was always the intent; only the doc text was misleading.)
 */
function stripMarkdownEmphasis(s: string): string {
  return s
    .replace(/\*+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parse a loose time token into "HH:MM". Handles the colon form ("1:30 PM")
 * AND the bare-hour form ("7pm", "7 pm") that scribes type for round hours —
 * `parse12HourTime` alone requires a colon, so `7pm` slips through. A time with
 * NO meridiem ("12:30", "1:30") is intentionally rejected (undefined): guessing
 * AM/PM would risk a wrong start time, and blank beats wrong.
 */
function parseLooseTime(token: string): string | undefined {
  const t = token.trim();
  // Colon + meridiem → shared parser (also normalizes overflow minutes).
  if (/\d{1,2}:\d{2,3}\s*[ap]m/i.test(t)) return parse12HourTime(t);
  // Bare hour + meridiem ("7pm", "7 pm") → pad to ":00" then reuse the parser.
  const bare = /^(\d{1,2})\s*([ap]m)$/i.exec(t);
  if (bare) return parse12HourTime(`${bare[1]}:00 ${bare[2]}`);
  return undefined;
}

/**
 * A time TOKEN on its own: "1:30 PM", "7pm", "12:30" (bare, no meridiem).
 * Used only inside `classifyTimeInstruction` after connective/suffix stripping,
 * so it must accept the no-meridiem form too (that's still not a location).
 */
const TIME_TOKEN_RE = /^\d{1,2}(?::\d{2})?\s*(?:[ap]m)?$/i;
// Leading connective words a scribe wraps a bare time in. Split into two small
// regexes (each well under the Sonar complexity budget) applied in sequence:
// first the verb phrase ("Meet"/"gather"/"show"/"hares away"), then any residual
// "up at" / "at" — so "show up at 7pm" and "hares away at 7" both reduce to the
// bare time without a single high-complexity alternation.
const TIME_LEAD_WORD_RE = /^(?:meet(?:ing)?|gather|show|hares?\s+away)\s+/i;
const TIME_LEAD_AT_RE = /^(?:up\s+)?at\s+/i;
function stripTimeLead(value: string): string {
  return value.replace(TIME_LEAD_WORD_RE, "").replace(TIME_LEAD_AT_RE, "");
}

/** Separator that legitimately precedes a trailing "out" instruction. */
function isOutSeparator(c: string): boolean {
  return c === " " || c === "," || c === "\t";
}

/**
 * Strip a trailing "out" instruction ("7pm, out", "12:30 out at 1:00") by cutting
 * from the separator run before a standalone `out` token. Procedural (indexOf +
 * boundary checks) rather than a `[\s,]+out` regex — Sonar S8786 flags any
 * `+`-quantified char class adjacent to a literal as backtracking-prone, even
 * though it's linear here (Memory: beat S8786 with string ops, not regex).
 */
function stripOutSuffix(value: string): string {
  const lower = value.toLowerCase();
  for (let i = lower.indexOf("out"); i > 0; i = lower.indexOf("out", i + 1)) {
    if (!isOutSeparator(value[i - 1])) continue;
    const after = value[i + 3];
    if (after !== undefined && /[a-z0-9]/i.test(after)) continue; // not a whole word
    let start = i - 1;
    while (start > 0 && isOutSeparator(value[start - 1])) start--;
    return value.slice(0, start);
  }
  return value;
}

/**
 * "Time: Gather at 1:30" with no AM/PM (#3436). Only the first clock on a
 * Time/Gather/Meet line, and only hours 1–6, which no hash means as night
 * (a dawn "6:30" would read 18:30; this board's runs are afternoons);
 * "7:00" or "12:30" stays blank rather than guess (blank beats wrong).
 */
function afternoonClock(text: string): string | undefined {
  const m = /\b(?:Time|Meet|Gather)\b[^\n\d]{0,30}(\d{1,2}):(\d{2})(?!\s*[ap]\.?m)/i.exec(text);
  if (!m) return undefined;
  const hour = Number(m[1]);
  if (hour >= 1 && hour <= 6) return `${String(hour + 12)}:${m[2]}`;
  return undefined;
}

/**
 * Decide whether a labeled value is really a time/"out" instruction rather than
 * a venue (e.g. `Start: Meet at 7pm, out`, `Meet: 12:30 out`, `Start: 1:30 PM`).
 * Such values must NOT become `location` (#2518 soco-h3 stored `7pm, out`;
 * SLUT 1/1 stored `12:30 out`; PH3 5/23 stored `** 1:30 PM`). Returns the parsed
 * start time when recoverable so the caller can promote it, or `{}` when the
 * value is a time instruction but the time can't be pinned (still drop it as a
 * location). Returns `null` when the value is a genuine venue.
 */
function classifyTimeInstruction(value: string): { time?: string } | null {
  const core = stripOutSuffix(stripTimeLead(value)).trim();
  if (!core || !TIME_TOKEN_RE.test(core)) return null;
  return { time: parseLooseTime(core) };
}

/**
 * The first non-empty line after `idx`, used as a bare label's value. Returns
 * undefined when that line is itself a "Label:" line, so "Where:" ⏎ "Hares: X"
 * can't make the hare line the venue. A clock time ("7:00") is not a label.
 */
function nextValueLine(lines: string[], idx: number): string | undefined {
  for (let i = idx + 1; i < lines.length; i++) {
    const line = stripMarkdownEmphasis(lines[i]);
    if (!line) continue;
    const colon = line.indexOf(":");
    const isLabel = colon > 0 && colon <= 20 && !/\d/.test(line.charAt(colon - 1));
    return isLabel ? undefined : line;
  }
  return undefined;
}

/** Longest description stored, as for Meetup posts. */
const MAX_DESCRIPTION_LENGTH = 2000;
/** The feed ends every post with "Statistics: Posted by Sani — Tue Dec 29, 2026 7:30 pm". */
const POST_FOOTER = "Statistics: Posted by";

/**
 * The post's own text as the description (#3880), without the feed's footer. A phone number or
 * email address is replaced: hares post them for one trail, and an event page outlives it.
 */
function postDescription(text: string): string | undefined {
  const footerAt = text.lastIndexOf(POST_FOOTER);
  const body = footerAt >= 0 ? text.slice(0, footerAt) : text;
  // The odd pieces are links; an id in one ("/events/1234567890/") is not a phone number.
  const withoutContacts = body
    .split(/(https?:\/\/\S+)/)
    .map((piece, i) => (i % 2 ? piece : HARE_PII_RES.reduce((rest, re) => rest.replace(re, "[see post]"), piece)))
    .join("");
  // The cut can fall inside an emoji, and Postgres refuses the half that is left.
  const cut = withoutContacts.trim().slice(0, MAX_DESCRIPTION_LENGTH).replace(/[\uD800-\uDBFF]$/, "");
  return cut.trimEnd() || undefined;
}

const PRICE_RE = /\$\d[\d,]*(?:\.\d\d)?/;
const PRICE_LABEL_RE = /\b(?:cost|how much|hash cash)\b/i;

/** The price on a line that names it ("Cost: $10", "$10 hash cash"), else the post's first dollar amount. */
function postPrice(text: string): string | undefined {
  let price: string | undefined;
  for (const line of text.split("\n")) {
    const label = PRICE_LABEL_RE.exec(line);
    if (!label) continue;
    price = (PRICE_RE.exec(line.slice(label.index)) ?? PRICE_RE.exec(line))?.[0];
    if (price) break;
  }
  price ??= PRICE_RE.exec(text)?.[0];
  return price?.replace(/,$/, "").replace(/\.00$/, "");
}

/**
 * Extract structured event fields from pre-parsed content.
 * Accepts pre-computed plain text (to avoid re-parsing HTML) and Cheerio instance
 * for link extraction.
 */
export function extractEventFields(
  htmlContent: string,
  precomputedText?: string,
  preloaded$?: cheerio.CheerioAPI,
): Partial<RawEventData> {
  const fields: Partial<RawEventData> = {};
  // Strip phpBB post-banner lines BEFORE label-based extraction so banner
  // timestamps like "Sat Mar 28, 2026 3:19 pm" can't leak into startTime (#1588).
  const text = stripPhpBbBanners(precomputedText ?? stripHtmlTags(htmlContent, "\n"));

  // Hares — accept the colon label ("Hares: …") and, as a fallback, the
  // colon-less "HARE IS <name>" / "Hares are <name>" dialect some Atlanta
  // scribes type (#2495 Pinelake body was "HARE IS BAAA", dropped by the
  // colon-only matcher). The IS/ARE form is anchored to the START of a line
  // (`^`, multiline) so mid-sentence prose like "the Red Hare is celebrating…"
  // can't be mistaken for a hare name (caught in the Wayback backfill dry-run).
  // Strip markdown bold/italic asterisks the scribes wrap names in (#1640).
  // Also the dash-label "Hares - the lovely X and Y" form (SLUT Feb 5 2026,
  // #2505), line-anchored for the same reason.
  const hareMatch =
    /\bHares?\s*:\s*([^\n]*)/i.exec(text) ??
    /^[ \t*]*Hares?\s+(?:is|are)\s+([^\n]*)/im.exec(text) ??
    /^[ \t*]*Hares?\s[-–—]\s([^\n]+)/im.exec(text);
  if (hareMatch) {
    const cleaned = stripMarkdownEmphasis(hareMatch[1]);
    if (cleaned) fields.hares = cleaned;
  }

  // Location — scan ALL labeled matches (Start/Where/Location/Meeting/Meet)
  // and pick the first non-time-only value. Time-only captures like
  // "Start: 1:30 PM" (#1640 — Pinelake) get promoted to startTime so a
  // subsequent "Location: <venue>" label can fill `location` cleanly.
  //
  // Walk lines procedurally rather than `matchAll` on a regex with
  // `\s*` quantifiers adjacent to the label alternation — that shape
  // trips Sonar S5852 even though it's linear here (#1695 review).
  // Set for O(1) membership (Sonar S7776). Normalize non-breaking
  // whitespace (` `, `&nbsp;`) before comparison — phpBB editors
  // sometimes pad labels with NBSP that survives `.text()` extraction
  // (#1702 gemini medium).
  // "start/end" — SLUT Apr 2 2026 used a combined "Start/End:" label (#2509).
  const LOC_LABELS = new Set(["start", "start/end", "where", "location", "meeting", "meet"]);
  let locationCandidate: string | undefined;
  const textLines = text.split("\n");
  for (let li = 0; li < textLines.length; li++) {
    const rawLine = textLines[li];
    const colonIdx = rawLine.indexOf(":");
    if (colonIdx <= 0) continue;
    const label = rawLine.slice(0, colonIdx).replaceAll(" ", " ").replaceAll("&nbsp;", " ").trim().toLowerCase();
    if (!LOC_LABELS.has(label)) continue;
    // A bare label ("Start/End:") with the venue on the next line (#2509).
    const value =
      stripMarkdownEmphasis(rawLine.slice(colonIdx + 1)) || nextValueLine(textLines, li);
    if (!value) continue;
    // Time/"out" instructions mislabeled as a location ("Start: Meet at 7pm,
    // out", "Meet: 12:30 out", "Start: 1:30 PM") must not become the venue —
    // promote a recoverable time to startTime, drop the rest (#2518 / #1640).
    const timeInstr = classifyTimeInstruction(value);
    if (timeInstr) {
      if (!fields.startTime && timeInstr.time) fields.startTime = timeInstr.time;
      continue;
    }
    if (!locationCandidate) locationCandidate = value;
  }
  // Colon-less "START IS <venue>" dialect fallback (#2495 Pinelake post body).
  // Line-anchored (`^`, multiline) so prose like "the start is a mystery" can't
  // leak into location (mirrors the anchored hare fallback above).
  if (!locationCandidate) {
    // Also "Details: Start is <venue>" (SLUT Sep 4 2025).
    const startIs = /^[ \t*]*(?:Details:\s?)?Start\s+is\s+([^\n]+)/im.exec(text);
    if (startIs) {
      const v = stripMarkdownEmphasis(startIs[1]);
      if (v && !classifyTimeInstruction(v)) locationCandidate = v;
    }
  }
  if (locationCandidate) {
    let loc = locationCandidate;
    // Truncate the phpBB "Statistics: Posted by … — <timestamp>" footer that
    // bleeds onto the address line when the post body and the forum stats row
    // share a line after HTML flattening (#2045). Use indexOf, not `\b`: there
    // is no word boundary in "…30341Statistics" (digit→letter, both word chars).
    const statsIdx = loc.search(/Statistics:/i);
    if (statsIdx >= 0) loc = loc.slice(0, statsIdx).trim();
    // Strip embedded time patterns: "bankhead station at 1:30" → "bankhead station"
    loc = loc.replace(/\s+at\s+\d{1,2}:\d{2}(?:\s*[AP]M)?/i, "").trim();
    // Insert comma between venue name and street number when concatenated:
    // "Constitution Lakes 1305 S River Industrial Blvd" → "Constitution Lakes, 1305 S River Industrial Blvd"
    loc = loc.replace(/^([A-Z][A-Za-z\s']+?)\s+(\d{2,5}\s+\w)/, "$1, $2");
    // Final pass through the shared cleaner (URL/emoji/CTA/placeholder strip).
    // Preserve its null tri-state: when the source provided a location label
    // that cleans to non-venue text, emit null (explicit clear) rather than
    // `?? undefined` (preserve). cleanLocationName returns `string | null`.
    fields.location = cleanLocationName(loc);
  }

  // Google Maps URL from HTML
  const $ = preloaded$ ?? cheerio.load(htmlContent);
  const mapsLink = $('a[href*="maps"]').first().attr("href")
    ?? $('a[href*="goo.gl"]').first().attr("href");
  if (mapsLink) {
    fields.locationUrl = mapsLink;
  }

  // Time
  const timeMatch = /(?:Time|Meet|Gather|Show)\s*:?\s*[^\n]*?(\d{1,2}:\d{2}\s*[AP][Mm])/i.exec(text);
  if (timeMatch) {
    const parsed = parse12HourTime(timeMatch[1]);
    if (parsed) fields.startTime = parsed;
  } else if (!fields.startTime) {
    fields.startTime = afternoonClock(text);
  }

  // Run number from body — require explicit "Run #NNN" prose marker. The
  // earlier loose `/#(\d{2,})/` regex pulled #2000 from street-address suite
  // numbers ("Kroger 8465 Holcomb Bridge Rd #2000") and #946 from cross-kennel
  // references ("Black Sheep ... all the way to #946…") (#1587). Title-extracted
  // run number is preferred at the call site; this body fallback only fires
  // when the title has no #NNN.
  //
  // `[\s#]+` between "Run" and the digits handles "Run #1638", "Run 1644",
  // and "Run#1638" with a single quantifier — avoids the nested `\s*…\s*`
  // shape Sonar S5852 flags as ReDoS-prone (Memory feedback_sonar_s5852_false_positives).
  const runMatch = /\bRun[\s#]+(\d{2,})\b/i.exec(text);
  if (runMatch) {
    const n = Number.parseInt(runMatch[1], 10);
    if (Number.isFinite(n) && n > 0) fields.runNumber = n;
  }

  // Cost
  const cost = postPrice(text);
  if (cost) fields.cost = cost;

  const description = postDescription(text);
  if (description) fields.description = description;

  return fields;
}

/**
 * Extract run number from Atom entry title.
 *
 * Delegates to the shared `extractHashRunNumber` (utils.ts) so the space-
 * separated (`SLUT # 271`) and single-digit (`SoCo #9`) forms parse — the old
 * `/#(\d{2,})/` required no space and ≥2 digits, silently dropping run numbers
 * on both shapes (#2504 / #2519). The shared helper's delimiter guard
 * (`(?=$|[\s:\-–—,.()/])`) is safe here: topic titles never carry street/suite
 * `#NNN` numbers (those live in post bodies, guarded separately below).
 */
export function extractRunNumberFromTitle(title: string): number | undefined {
  return extractHashRunNumber(title);
}

/** Extract a clean trail name from the Atom title. */
export function extractTitleName(title: string): string | undefined {
  // Titles look like: "Atlanta Hash (Saturdays) • Trail Name Here" (• or · separator)
  const normalized = title.replace(/·/g, "•");
  const afterBullet = normalized.includes("•") ? normalized.split("•").pop()!.trim() : null;
  if (!afterBullet) return undefined;

  // Strip "Re: " prefix (shouldn't get here but just in case), then peel any
  // leading connector punctuation so a title can never surface as
  // "- Murphey Candler Park Pool" (#2495 — the leading dash on a
  // "Date - Venue" topic when an upstream step dropped the date half).
  const cleaned = afterBullet
    .replace(/^Re:\s*/i, "")
    // A leading numeric date ("12/12/2026 - Venue", "10/17 Venue") is the
    // event date, already read; keep only the name after it (#3435).
    .replace(/^\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/, "")
    .replace(/^[\s:.\-–—/]+/, "")
    .trim();
  return cleaned || undefined;
}

// ── Entry processing (extracted to reduce fetch() complexity) ──

interface ProcessedEntries {
  events: RawEventData[];
  parseErrors: ParseError[];
  skippedReplies: number;
  skippedNonTrail: number;
}

/**
 * Whether a dateless topic reads like a trail: a trail field (hares, start,
 * time, run number), "trail"/"hare" in the title, or "hounds out" in the body.
 */
function looksLikeTrailPost(
  fields: Partial<RawEventData>,
  titleRunNumber: number | undefined,
  title: string,
  body: string,
): boolean {
  if (fields.hares || fields.location || fields.startTime || fields.runNumber || titleRunNumber) return true;
  return /\b(?:trail|hares?)\b/i.test(title) || /\bhounds?\s+out\b/i.test(body);
}

function processForumEntries(
  entries: AtomEntry[],
  forumId: string,
  forumConfig: ForumConfig,
  minDate: Date,
  maxDate: Date,
): ProcessedEntries {
  const events: RawEventData[] = [];
  const parseErrors: ParseError[] = [];
  let skippedReplies = 0;
  let skippedNonTrail = 0;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];

    if (isReplyEntry(entry.title)) {
      skippedReplies++;
      continue;
    }

    try {
      const textContent = stripHtmlTags(entry.content, "\n");
      const $content = cheerio.load(entry.content);

      const explicitDate = extractExplicitEventDate(entry.title, textContent, entry.published);
      const fields = extractEventFields(entry.content, textContent, $content);
      const titleRunNumber = extractRunNumberFromTitle(entry.title);
      // A topic with no date and no trail details (a charity appeal, #3279) is
      // not a run: only a post that reads like a trail may take the hash day.
      if (!explicitDate && !looksLikeTrailPost(fields, titleRunNumber, entry.title, textContent)) {
        skippedNonTrail++;
        continue;
      }
      const date = explicitDate ?? inferDateFromHashDay(new Date(entry.published), forumConfig.hashDay);

      if (!date) {
        parseErrors.push({
          row: i, section: `forum-${forumId}`, field: "date",
          error: "Could not extract event date",
          rawText: entry.title.slice(0, 200),
        });
        continue;
      }

      const eventDate = new Date(date + "T12:00:00Z");
      if (eventDate < minDate || eventDate > maxDate) continue;

      const titleName = extractTitleName(entry.title);

      events.push({
        date,
        kennelTags: [forumConfig.kennelTag],
        // Title is canonical when present: "Moonlite #1644 - The Wisening"
        // is ground truth; only fall back to body extraction when the title
        // carries no #NNN (#1587).
        runNumber: titleRunNumber ?? fields.runNumber,
        title: titleName,
        hares: fields.hares,
        location: fields.location,
        locationUrl: fields.locationUrl,
        startTime: fields.startTime,
        cost: fields.cost,
        sourceUrl: entry.link,
        description: fields.description,
      });
    } catch (err) {
      parseErrors.push({
        row: i, section: `forum-${forumId}`,
        error: `Parse error: ${err instanceof Error ? err.message : String(err)}`,
        rawText: entry.title.slice(0, 200),
      });
    }
  }

  return { events, parseErrors, skippedReplies, skippedNonTrail };
}

// ── Adapter class ──

/** Fetch result from a single forum feed. */
interface ForumFetchResult {
  forumId: string;
  forumConfig: ForumConfig;
  xml?: string;
  error?: { url: string; status?: number; message: string };
}

export class AtlantaHashBoardAdapter implements SourceAdapter {
  type = "HTML_SCRAPER" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    const config = validateSourceConfig<AtlantaHashBoardConfig>(
      source.config,
      "AtlantaHashBoardAdapter",
      { forums: "object" },
    );

    const baseUrl = source.url || "https://board.atlantahash.com";
    const useResidentialProxy = config.useResidentialProxy;
    if (
      useResidentialProxy !== undefined &&
      typeof useResidentialProxy !== "boolean"
    ) {
      throw new Error(
        `AtlantaHashBoardAdapter: config.useResidentialProxy must be a boolean, got ${typeof useResidentialProxy}`,
      );
    }
    const egress = config.egress;
    const fallbackEgress = config.fallbackEgress;
    for (const [field, value] of [["egress", egress], ["fallbackEgress", fallbackEgress]] as const) {
      if (value !== undefined && value !== "residential" && value !== "vpn") {
        throw new Error(
          `AtlantaHashBoardAdapter: config.${field} must be "residential" | "vpn", got ${JSON.stringify(value)}`,
        );
      }
    }
    const egressUsed: Record<string, number> = {};
    // Forward both raw; safeFetch resolves precedence + the legacy alias
    // (explicit egress fails closed; useResidentialProxy falls back).
    const { minDate, maxDate } = buildDateWindow(options?.days);

    const allEvents: RawEventData[] = [];
    const allErrors: string[] = [];
    const errorDetails: ErrorDetails = {};
    const allParseErrors: ParseError[] = [];
    let totalEntries = 0;
    let skippedReplies = 0;
    let skippedNonTrail = 0;

    // Fetch all forum feeds concurrently
    const forumEntries = Object.entries(config.forums);
    const feedResults = await Promise.allSettled(
      forumEntries.map(async ([forumId, forumConfig]): Promise<ForumFetchResult> => {
        const feedUrl = `${baseUrl}/app.php/feed/forum/${forumId}`;
        const attempt = async (via: ProxyEgress | undefined): Promise<ForumFetchResult> => {
          try {
            const response = await safeFetch(feedUrl, {
              headers: { "User-Agent": "Mozilla/5.0 (compatible; HashTracks-Scraper)" },
              egress: via,
              useResidentialProxy,
            });
            if (!response.ok) {
              return {
                forumId, forumConfig,
                error: { url: feedUrl, status: response.status, message: `Forum ${forumId} (${forumConfig.kennelTag}): HTTP ${response.status}` },
              };
            }
            return { forumId, forumConfig, xml: await response.text() };
          } catch (err) {
            return {
              forumId, forumConfig,
              error: { url: feedUrl, message: `Forum ${forumId} (${forumConfig.kennelTag}): Fetch failed: ${err}` },
            };
          }
        };
        let result = await attempt(egress);
        let via = egress;
        if (result.error && fallbackEgress && fallbackEgress !== egress) {
          const retry = await attempt(fallbackEgress);
          if (!retry.error) {
            result = retry;
            via = fallbackEgress;
          }
        }
        if (!result.error) egressUsed[via ?? "direct"] = (egressUsed[via ?? "direct"] ?? 0) + 1;
        return result;
      }),
    );

    // Process results
    for (const settled of feedResults) {
      if (settled.status === "rejected") continue;
      const result = settled.value;

      if (result.error) {
        allErrors.push(result.error.message);
        errorDetails.fetch ??= [];
        errorDetails.fetch.push(result.error);
        continue;
      }
      if (!result.xml) continue;

      const entries = parseAtomFeed(result.xml);
      totalEntries += entries.length;

      const processed = processForumEntries(
        entries, result.forumId, result.forumConfig, minDate, maxDate,
      );
      allEvents.push(...processed.events);
      allParseErrors.push(...processed.parseErrors);
      skippedReplies += processed.skippedReplies;
      skippedNonTrail += processed.skippedNonTrail;
    }

    if (allParseErrors.length > 0) {
      errorDetails.parse = allParseErrors;
    }

    return {
      events: allEvents,
      errors: allErrors,
      errorDetails: Object.keys(errorDetails).length > 0 ? errorDetails : undefined,
      diagnosticContext: {
        forumsScraped: Object.keys(config.forums).length,
        totalEntries,
        skippedReplies,
        skippedNonTrail,
        eventsParsed: allEvents.length,
        parseErrors: allParseErrors.length,
        egressUsed,
      },
    };
  }
}
