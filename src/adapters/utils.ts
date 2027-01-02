/**
 * Shared adapter utilities — deduplicates common parsing logic across adapters.
 *
 * NOTE: This module is imported by client components (via
 * html-scraper/generic.ts → SourceOnboardingWizard). It must not pull in
 * Node built-ins like `node:dns`. DNS-based SSRF validation lives in
 * `./ssrf-dns.ts` (server-only).
 */

import * as cheerio from "cheerio";
import * as chrono from "chrono-node";
import he from "he";
import { buildUrlVariantCandidates } from "@/adapters/url-variants";
import { toIsoDateString } from "@/lib/date";
import { describeFetchError } from "./fetch-error";
import { safeFetch } from "./safe-fetch";
import { readCapped } from "./read-capped";
import { generateStructureHash } from "@/pipeline/structure-hash";
import type { ErrorDetails, ScrapeResult, RawEventData } from "./types";

/**
 * Decode all HTML entities (named, hex, decimal) in a string.
 * Wraps the `he` library for consistent usage across adapters.
 * Normalizes non-breaking spaces (\u00A0 from &nbsp;) to regular spaces.
 */
export function decodeEntities(text: string): string {
  return he.decode(text).replace(/\u00A0/g, " ");
}

// ---------------------------------------------------------------------------
// Weekday shift \u2014 opt-in remap of generated/scraped occurrences from one
// weekday to another. Used when a kennel's published schedule disagrees with
// when they actually run.
//
// Not wired into STATIC_SCHEDULE: that adapter's RRULE is the single source
// of truth, and a hidden second-shift layer would let a future RRULE edit
// silently re-misdate events.
// ---------------------------------------------------------------------------

/**
 * Weekday name \u2192 JS Date.getUTCDay() number (Sunday=0..Saturday=6).
 * Accepts both full names ("FRIDAY") and RFC 5545 abbreviations ("FR").
 * Keys are uppercase; callers must normalize input before lookup.
 */
export const WEEKDAY_NAMES: Record<string, number> = {
  SUNDAY: 0, MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3, THURSDAY: 4, FRIDAY: 5, SATURDAY: 6,
  SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6,
};

export const MS_PER_DAY = 86_400_000;

export interface WeekdayShiftConfig {
  /** Source weekday \u2014 full name ("Friday") or RFC 5545 abbr ("FR"). */
  from: string;
  /** Target weekday \u2014 same forms accepted as `from`. */
  to: string;
  /** When set, only events with this exact startTime ("HH:MM") get shifted. */
  placeholderTime?: string;
  /** When set, the shifted event's startTime is rewritten to this value. */
  defaultStartTime?: string;
}

function parseWeekday(name: string, field: string): number {
  const key = name.trim().toUpperCase();
  const num = WEEKDAY_NAMES[key];
  if (num === undefined) {
    throw new Error(`applyWeekdayShift: unknown weekday "${name}" for ${field}`);
  }
  return num;
}

/**
 * Apply a weekday shift to a (date, startTime) pair if eligible.
 *
 * Eligibility:
 *   - the source date's weekday matches `cfg.from`, AND
 *   - either no `placeholderTime` is configured or `startTime === placeholderTime`.
 *
 * When eligible, the date is shifted by the shortest signed day-delta from
 * `from` to `to` (Friday\u2192Thursday is \u22121, Sunday\u2192Saturday is also \u22121 across
 * the week boundary). If `defaultStartTime` is set, the returned startTime
 * is rewritten to that value; otherwise the original is preserved.
 *
 * Date in/out is YYYY-MM-DD. Internally normalized at UTC noon to match the
 * project-wide UTC-noon date convention.
 */
export function applyWeekdayShift(
  date: string,
  startTime: string | undefined,
  cfg: WeekdayShiftConfig,
): { date: string; startTime: string | undefined; shifted: boolean } {
  const fromDow = parseWeekday(cfg.from, "from");
  const toDow = parseWeekday(cfg.to, "to");
  const dt = new Date(date + "T12:00:00Z");
  if (Number.isNaN(dt.getTime())) {
    throw new TypeError(`applyWeekdayShift: invalid date "${date}" (expected YYYY-MM-DD)`);
  }
  if (dt.getUTCDay() !== fromDow) return { date, startTime, shifted: false };
  if (cfg.placeholderTime !== undefined && startTime !== cfg.placeholderTime) {
    return { date, startTime, shifted: false };
  }

  // Shortest signed delta in [-3, +3]. Friday(5)\u2192Thursday(4) = -1; Sunday(0)\u2192Saturday(6) = -1.
  let delta = toDow - fromDow;
  if (delta > 3) delta -= 7;
  if (delta < -3) delta += 7;

  // Same-weekday shift is a no-op \u2014 return shifted: false so callers don't
  // mistakenly treat a same-day pass-through as a successful remap.
  if (delta === 0) return { date, startTime, shifted: false };

  const shifted = new Date(dt.getTime() + delta * MS_PER_DAY);
  return {
    date: toIsoDateString(shifted),
    startTime: cfg.defaultStartTime ?? startTime,
    shifted: true,
  };
}

/**
 * Strip HTML tags from a string, converting `<br>` and closing block-level
 * tags to the specified separator. Removes `<script>` and `<style>` blocks
 * entirely, then strips remaining tags.
 */
export function stripHtmlTags(
  text: string,
  separator = " ",
): string {
  // `<br\b[^>]*>` also catches `<br class="…" />` (Timely and Facebook paste markup).
  const withBr = text.replace(/<br\b[^>]*>/gi, separator);
  // Insert replacement before closing block-level tags so paragraph boundaries survive .text()
  const withBlocks = withBr.replace(/<\/(?:p|div|li|tr|blockquote|h[1-6])\s*>/gi, separator);
  const $ = cheerio.load(withBlocks);
  $("script, style").remove();
  return $.text()
    .replace(/[^\S\r\n]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();
}

/**
 * Replace literal `<br>` tags left in plain text, which would otherwise show
 * on screen. Titles pass " ", list-like fields (hares, venue) ", ", and
 * descriptions "\n" (keeping at most one blank line). Empty segments from
 * doubled or trailing tags are dropped. Text without a `<br` is unchanged.
 */
export function replaceBrTags(text: string, separator: " " | ", " | "\n"): string {
  if (!/<br/i.test(text)) return text;
  if (separator === "\n") {
    return collapseBlankLines(text.replaceAll(/[ \t]*<br\b[^>]*>/gi, "\n")).trim();
  }
  return text.split(/<br\b[^>]*>/i).map((s) => s.trim()).filter(Boolean).join(separator);
}

/** Keep at most one blank line between paragraphs. */
function collapseBlankLines(text: string): string {
  return text.replaceAll(/\n{3,}/g, "\n\n");
}

/** A common HTML tag that a feed author left in a plain-text field. */
const COMMON_HTML_TAG_RE = /<\/?(?:a|b|blockquote|br|div|em|font|h[1-6]|hr|i|img|li|ol|p|span|strong|table|td|tr|u|ul)\b[^>]*>/i;

/**
 * Convert a plain-text field that arrived as HTML (Jacksonville H3's Timely
 * iCal DESCRIPTION) to text via `stripHtmlTags`. Text with no common HTML tag is returned
 * unchanged, so a "<3" or "< 5 miles" in an ordinary description survives.
 * Keeps at most one blank line between paragraphs.
 */
export function stripHtmlIfTagged(text: string | undefined): string | undefined {
  if (!text || !COMMON_HTML_TAG_RE.test(text)) return text;
  return collapseBlankLines(stripHtmlTags(text, "\n"));
}

/**
 * Compile an array of regex pattern strings into RegExp objects.
 * Malformed patterns are silently skipped. Used by adapters to pre-compile
 * config-driven patterns once per scrape instead of per event.
 *
 * @see validatePatternArray in src/app/admin/sources/config-validation.ts
 *      — patterns are validated for syntax + ReDoS safety (via safe-regex2)
 *      before storage, so all inputs here have already passed validation.
 */
export function compilePatterns(patterns: string[], flags = "im"): RegExp[] {
  const compiled: RegExp[] = [];
  for (const p of patterns) {
    try {
      // nosemgrep: detect-non-literal-regexp — patterns are pre-validated via safe-regex2 (see config-validation.ts)
      compiled.push(new RegExp(p, flags)); // NOSONAR
    } catch {
      // Skip malformed patterns from source config
    }
  }
  return compiled;
}

/** The trail type a source's `trailTypePatterns` find; no key when none matches. */
export function trailTypeFrom(description: string, patterns: RegExp[]): { trailType?: string | null } {
  for (const re of patterns) {
    const trailType = re.exec(description)?.[1]?.trim();
    if (trailType) return { trailType: isPlaceholder(trailType) ? null : trailType };
  }
  return {};
}

/**
 * Month name → 1-indexed month number (for YYYY-MM-DD string formatting).
 * Used by: london-hash, city-hash, west-london-hash, bfm, hashphilly
 */
export const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
  apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
  aug: 8, august: 8, sep: 9, september: 9, oct: 10, october: 10,
  nov: 11, november: 11, dec: 12, december: 12,
};

/**
 * Month name → 0-indexed month number (for Date.UTC() calls).
 * Used by: hashnyc
 */
export const MONTHS_ZERO: Record<string, number> = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
  apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6,
  aug: 7, august: 7, sep: 8, september: 8, oct: 9, october: 9,
  nov: 10, november: 10, dec: 11, december: 11,
};

/**
 * Parse a Blogger / WordPress / WordPress.com publish-date string into a
 * chrono reference Date. These APIs emit ISO 8601 timestamps with explicit
 * timezone offsets like `"2026-03-22T18:07:00+07:00"`; passing them straight
 * to `new Date()` is correct.
 *
 * Earlier per-adapter copies of this helper appended `"Z"` unconditionally,
 * which produced an Invalid Date on offset-bearing inputs. chrono then fell
 * back to the system clock and `forwardDate: true` mis-resolved every
 * year-less title to null. The bug shipped in three adapters before being
 * caught (CRH3, CAH3, BKK Harriettes) — keep this helper as the single
 * source of truth so a future regression can't reach production.
 *
 * Returns `undefined` when the input is missing or unparseable.
 */
export function parsePublishDate(iso: string | undefined): Date | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? undefined : d;
}


/**
 * Check if an IPv4 address (as 4 octets) falls within private/reserved ranges.
 * Exported for reuse by `./ssrf-dns.ts` (DNS-based rebinding protection).
 */
export function isPrivateIPv4(a: number, b: number, c: number, d: number): boolean {
  return (
    a === 127 ||                                  // loopback 127.0.0.0/8
    a === 10 ||                                   // private  10.0.0.0/8
    (a === 172 && b >= 16 && b <= 31) ||          // private  172.16.0.0/12
    (a === 192 && b === 168) ||                   // private  192.168.0.0/16
    (a === 169 && b === 254) ||                   // link-local 169.254.0.0/16
    (a === 0 && b === 0 && c === 0 && d === 0) || // 0.0.0.0
    (a === 100 && b >= 64 && b <= 127) ||         // CGNAT    100.64.0.0/10
    (a >= 224 && a <= 239) ||                     // multicast 224.0.0.0/4
    a >= 240                                      // reserved  240.0.0.0/4 (incl broadcast)
  );
}

/** Resolve IPv4-mapped IPv6 addresses to their IPv4 equivalent. */
export function resolveIPv4Mapped(bare: string): string {
  const v4MappedDotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/i.exec(bare);
  if (v4MappedDotted) return v4MappedDotted[1];

  const v4MappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(bare);
  if (v4MappedHex) {
    const hi = Number.parseInt(v4MappedHex[1], 16);
    const lo = Number.parseInt(v4MappedHex[2], 16);
    return `${(hi >> 8) & 0xFF}.${hi & 0xFF}.${(lo >> 8) & 0xFF}.${lo & 0xFF}`;
  }

  return bare;
}

/** Check if a single-integer IP (decimal or hex) maps to a private IPv4 range. */
function checkIntegerIP(ip: string): void {
  if (!/^(?:0x[\da-f]+|\d+)$/i.test(ip)) return;
  const num = Number(ip);
  if (num >= 0 && num <= 0xFFFFFFFF) {
    const a = (num >>> 24) & 0xFF;
    const b = (num >>> 16) & 0xFF;
    const c = (num >>> 8) & 0xFF;
    const d = num & 0xFF;
    if (isPrivateIPv4(a, b, c, d)) {
      throw new Error("Blocked URL: private/reserved IP");
    }
  }
}

/** Check if an IPv6 address is in a private/reserved range. */
export function checkIPv6Private(bare: string): void {
  if (!bare.includes(":")) return;
  if (
    bare === "::1" || bare === "::0" || bare === "::" ||
    bare.startsWith("fc") || bare.startsWith("fd") ||  // unique-local
    bare.startsWith("fe80")                              // link-local
  ) {
    throw new Error("Blocked URL: private/reserved IP");
  }
}

/**
 * Block ambiguous dotted-IPv4 notations that bypass the standard
 * `(\d{1,3}).(\d{1,3}).(\d{1,3}).(\d{1,3})` regex. Specifically: octets
 * with leading zeros (interpreted as octal by `getaddrinfo`) and octets
 * longer than 3 digits. `getaddrinfo` — and therefore Node's
 * `dns.lookup` — will silently interpret `0177.0.0.1` as `127.0.0.1`,
 * so we reject these forms outright before any DNS is involved.
 */
function checkAmbiguousDottedQuad(ip: string): void {
  const parts = ip.split(".");
  if (parts.length !== 4) return;
  if (!parts.every((p) => /^[0-9a-f]+$/i.test(p))) return;
  if (parts.some((p) => /^0\d/.test(p) || p.length > 3)) {
    throw new Error("Blocked URL: ambiguous IPv4 notation");
  }
}

/**
 * Validate a source URL is safe for server-side fetching (SSRF prevention).
 * Blocks non-HTTP protocols, localhost, private IPs (including alternate
 * representations like decimal, hex, octal, IPv4-mapped IPv6), and cloud
 * metadata endpoints.
 *
 * NOTE: This is the synchronous fast-path check that only validates the
 * hostname string. It does NOT resolve DNS and therefore does NOT protect
 * against DNS rebinding or domains that resolve directly to private IPs.
 * Callers that issue an outbound request should use
 * `validateSourceUrlWithDns()` from `./ssrf-dns` instead.
 */
export function validateSourceUrl(url: string): void {
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Blocked URL: non-HTTP protocol");
  }
  const hostname = parsed.hostname.toLowerCase();

  if (hostname === "localhost" || hostname === "metadata.google.internal") {
    throw new Error("Blocked URL: internal hostname");
  }

  const bare = hostname.replace(/^\[/, "").replace(/\]$/, "");
  const ipToCheck = resolveIPv4Mapped(bare);

  // Reject ambiguous dotted-quad (octal / padded) before the strict regex.
  checkAmbiguousDottedQuad(ipToCheck);

  // Check dotted IPv4 (standard notation)
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ipToCheck);
  if (ipv4Match) {
    const [, a, b, c, d] = ipv4Match.map(Number);
    if (isPrivateIPv4(a, b, c, d)) {
      throw new Error("Blocked URL: private/reserved IP");
    }
    return;
  }

  checkIntegerIP(ipToCheck);
  checkIPv6Private(bare);
}

export { buildUrlVariantCandidates };

/**
 * Parse a 12-hour time string into 24-hour "HH:MM" format.
 * Matches: "4:00 pm", "7:15 PM", "12:00 am"
 * Returns undefined if no match found.
 */
/**
 * Convert an already-extracted (hour, minute, am/pm) tuple into a 24-hour
 * "HH:MM" string. Used by adapters that match their own surrounding-context
 * regex (e.g. "Run starts 5:30PM" or "Friday, 03 April, 6 pm sharp") and just
 * need the conversion + zero-padding.
 */
export function formatAmPmTime(hour: number, minute: number, ampm: string): string {
  let h = hour;
  const lower = ampm.toLowerCase();
  if (lower === "pm" && h !== 12) h += 12;
  if (lower === "am" && h === 12) h = 0;
  return `${String(h).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * Wide emoji-strip regex used by adapters whose source bodies are
 * decorated with emoji bullets/icons. Explicit ranges rather than
 * `\p{Emoji}` because the latter also matches digits, `#`, `*`.
 * Covers: Misc Technical (clocks), Geometric Shapes (▶), Misc Symbols
 * (☎ ☀), Dingbats (✓), all main emoji blocks, variation selectors,
 * ZWJ, keycap combiner, and tag chars.
 *
 * Each alternation arm holds at most one range and no adjacent
 * codepoints — Sonar S5868 flags any single codepoint sitting next
 * to a range boundary inside a character class as a possible
 * "combined character" sequence.
 */
export const EMOJI_RE = /[\u{2300}-\u{27BF}]|[\u{1F300}-\u{1FFFF}]|[\u{E0020}-\u{E007F}]|[\u{FE00}-\u{FE0F}]|\u{200D}|\u{20E3}/gu;

/** Strip http/https URLs from text. Useful before passing user-facing
 * text to chrono — base64 fragments inside Maps short-links commonly
 * mis-parse as dates. */
export function stripUrls(text: string): string {
  return text.replaceAll(/https?:\/\/\S+/g, " ");
}

/**
 * Render WordPress / WYSIWYG HTML to plain text with `<p>` and `<br>`
 * boundaries preserved as newlines. Adapters parse labeled fields like
 * `Hash Cash: $5` on a per-line basis, so without this collapse cheerio's
 * whitespace coalescing would join all paragraphs into one line and break
 * the label extraction.
 *
 * Used by every adapter that consumes WP post bodies (kch3, ewh3, voodoo-h3
 * et al.) plus the matching one-shot backfill scripts.
 */
export function htmlToNewlineText(html: string): string {
  const $ = cheerio.load(html);
  $("p, br").before("\n");
  return $.text();
}

export function parse12HourTime(text: string): string | undefined {
  const match = /(\d{1,2}):(\d{2,3})\s*(am|pm)/i.exec(text);
  if (!match) return undefined;

  let hours = Number.parseInt(match[1], 10);
  let mins = Number.parseInt(match[2], 10);
  const ampm = match[3].toLowerCase();

  // Convert 12-hour to 24-hour first
  if (ampm === "pm" && hours !== 12) hours += 12;
  if (ampm === "am" && hours === 12) hours = 0;

  // Normalize overflow minutes after AM/PM conversion (hash humor: "1:69 PM" = "2:09 PM")
  if (mins >= 60) {
    hours += Math.floor(mins / 60);
    mins = mins % 60;
  }
  hours = hours % 24; // wrap past midnight

  return `${hours.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}`;
}

/**
 * Generate a Google Maps search URL from a location string.
 */
export function googleMapsSearchUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * Validate a source config object from the database.
 * Returns the validated config or throws a descriptive error.
 *
 * Usage:
 *   const config = validateSourceConfig<MyConfig>(source.config, "MyAdapter", {
 *     sheetId: "string",
 *     columns: "object",
 *   });
 */
export function validateSourceConfig<T>(
  raw: unknown,
  adapterName: string,
  requiredFields: Record<string, "string" | "object" | "array">,
): T {
  if (raw === null || raw === undefined) {
    throw new Error(`${adapterName}: source.config is ${raw} — expected a config object`);
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${adapterName}: source.config must be an object, got ${typeof raw}`);
  }

  const obj = raw as Record<string, unknown>;
  for (const [field, expectedType] of Object.entries(requiredFields)) {
    const value = obj[field];
    if (value === undefined || value === null) {
      throw new Error(`${adapterName}: missing required config field "${field}"`);
    }
    if (expectedType === "array" && !Array.isArray(value)) {
      throw new Error(`${adapterName}: config.${field} must be an array, got ${typeof value}`);
    } else if (expectedType === "object" && (typeof value !== "object" || Array.isArray(value))) {
      throw new Error(`${adapterName}: config.${field} must be an object, got ${typeof value}`);
    } else if (expectedType === "string" && typeof value !== "string") {
      throw new Error(`${adapterName}: config.${field} must be a string, got ${typeof value}`);
    }
  }

  return raw as T;
}

/**
 * Compute a date window centered on "now" for event filtering.
 * Returns minDate (days ago) and maxDate (days ahead).
 */
export function buildDateWindow(days = 90): { minDate: Date; maxDate: Date } {
  const now = new Date();
  const ms = days * 24 * 60 * 60 * 1000;
  return {
    minDate: new Date(now.getTime() - ms),
    maxDate: new Date(now.getTime() + ms),
  };
}

/**
 * Normalize a hares field for stable RawEvent fingerprints. Splits
 * comma-separated names, trims, dedupes, sorts alphabetically, and
 * rejoins. When a source API returns participants in nondeterministic
 * order, unsorted joins produce fresh fingerprints on every scrape and
 * break idempotency — see `feedback_fingerprint_stability` memory and
 * `seletar-h3.ts` for the precedent. Returns `undefined` if the input
 * is nullish/empty.
 */
export function normalizeHaresField(hares: string | null | undefined): string | undefined {
  if (!hares) return undefined;
  const parts = hares
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (parts.length === 0) return undefined;
  const unique = Array.from(new Set(parts));
  unique.sort((a, b) => a.localeCompare(b));
  return unique.join(", ");
}

/**
 * Build a UTC-noon "YYYY-MM-DD" string from numeric components (1-based month),
 * or null for an out-of-range or impossible calendar date.
 */
export function isoDate(year: number, month: number, day: number): string | null {
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
  // Reject impossible calendar dates ("31st June", "30th February"). Without this,
  // the merge path's parseUtcNoonDate would roll an overflow onto a different real
  // day (31 Jun → 1 Jul), silently moving the run — the opposite of why an adapter
  // trusts an explicit date. Round-trip through Date to validate.
  const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Filter events to those within `±days` of now. Honors the adapter
 * contract that fetch() should respect `options.days` (which is itself
 * sourced from `source.scrapeDays`). Events are keyed by their
 * `"YYYY-MM-DD"` date string; the window is inclusive at both ends.
 */
export function filterEventsByWindow<T extends { date: string }>(
  events: T[],
  days: number,
): T[] {
  const { minDate, maxDate } = buildDateWindow(days);
  return events.filter((e) => {
    const d = new Date(`${e.date}T12:00:00Z`);
    return d >= minDate && d <= maxDate;
  });
}

/**
 * Apply the date window to a ScrapeResult-shaped object, replacing
 * `events` with the filtered array and updating diagnosticContext so
 * `eventsParsed` reflects the post-filter count and `totalBeforeFilter`
 * captures the pre-filter total. Use this instead of spreading +
 * overriding `events` alone — otherwise the diagnostic counts lie about
 * what the merge pipeline actually receives.
 */
export function applyDateWindow<
  R extends { events: { date: string }[]; diagnosticContext?: Record<string, unknown> },
>(result: R, days: number): R {
  const before = result.events.length;
  const filtered = filterEventsByWindow(result.events, days);
  return {
    ...result,
    events: filtered,
    diagnosticContext: {
      ...(result.diagnosticContext ?? {}),
      eventsParsed: filtered.length,
      totalBeforeFilter: before,
    },
  } as R;
}

/**
 * Extract UK postcode from a text string.
 * UK postcodes: "SE11 5JA", "SW18 2SS", "N1 9AA", "EC1A 1BB"
 */
export function extractUkPostcode(text: string): string | null {
  const match = /[A-Z]{1,2}\d[A-Z\d]?\s?\d[A-Z]{2}/i.exec(text);
  return match ? match[0].toUpperCase() : null;
}

export type DateLocale = "en-US" | "en-GB";

/**
 * Parse a natural-language date string into "YYYY-MM-DD" format using chrono-node.
 *
 * @param text - Date text (e.g., "18th March 2026", "March 14, 2026", "21/02/2026")
 * @param locale - "en-US" for MM/DD interpretation, "en-GB" for DD/MM interpretation
 * @param referenceDate - Optional reference date for year inference when year is omitted
 * @param options - Optional parsing options (forwardDate: prefer next future occurrence)
 * @returns "YYYY-MM-DD" string, or null if parsing fails
 */
/**
 * Pre-parse the unambiguous "D[D] MMM YY[YY]" format (e.g. "5 May 26",
 * "28-Apr-2026") before falling through to chrono-node. chrono mis-parses
 * single-digit-day variants of this pattern: it reads "5 May 26" as
 * 2026-05-26 (interpreting the year fragment as the day) instead of
 * 2026-05-05. This format is fully deterministic when the components are
 * separated and the month is a recognized 3-letter abbreviation, so
 * handling it explicitly is both safer and faster than the chrono path.
 *
 * Returns "YYYY-MM-DD" on a clean match, or null if the pattern doesn't fit.
 */
function parseDmyAbbrevDate(text: string): string | null {
  // Year quantifier is exactly 2 OR exactly 4 digits — `\d{4}|\d{2}`
  // (alternation, not `\d{2,4}`) so we don't accidentally match 3-digit years.
  const match = /^\s*(\d{1,2})[\s-]+([A-Za-z]{3})[\s-]+(\d{4}|\d{2})\s*$/.exec(text);
  if (!match) return null;
  const day = Number.parseInt(match[1], 10);
  const month = MONTHS[match[2].toLowerCase()];
  if (!month) return null;
  let year = Number.parseInt(match[3], 10);
  if (year < 100) year += year < 50 ? 2000 : 1900;
  // Date round-trip catches invalid days (e.g. "31 Apr 26" → null).
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function chronoParseDate(
  text: string,
  locale: DateLocale = "en-US",
  referenceDate?: Date,
  options?: {
    forwardDate?: boolean;
    /**
     * Reject a parse whose day/month were only IMPLIED from the reference
     * date rather than explicitly present in `text` — e.g. chrono parses a
     * bare time-only string like "2:30 pm" as "today [referenceDate] at
     * 2:30pm", silently returning the reference date with no date signal in
     * the source text at all. Callers that fall back to a secondary field
     * (a body "When:"/"Time:" label used as a date backstop when the primary
     * source has none) should set this so a time-only value correctly
     * reports "no date" instead of masquerading as a real one. Defaults to
     * false to preserve existing behavior for the many callers that
     * legitimately rely on year/month defaulting from the reference date
     * (e.g. year-less "March 14" titles).
     */
    requireCertainDate?: boolean;
  },
): string | null {
  // Fast-path: "D[D] MMM YY[YY]" with space or hyphen separators. Bypasses
  // a chrono-node bug where "5 May 26" becomes 2026-05-26 instead of
  // 2026-05-05. Affects Ladies H4 HK and any other adapter feeding this
  // format. See unit tests in utils.test.ts.
  const dmyResult = parseDmyAbbrevDate(text);
  if (dmyResult) return dmyResult;

  // Normalize hyphenated M-D dates (e.g., "3-7", "10-31: HALLOWEEN") → "M/D"
  // before parsing. Chrono can't parse "3-7" but handles "3/7" natively.
  // Negative lookahead excludes M-D-YY patterns (e.g., "3-7-26").
  const normalized = text.replace(/^(\d{1,2})-(\d{1,2})(?![\d-])/, "$1/$2");

  const parser = locale === "en-GB" ? chrono.en.GB : chrono.en;
  const ref: chrono.ParsingReference | undefined = referenceDate
    ? { instant: referenceDate }
    : undefined;
  const results = parser.parse(normalized, ref, {
    forwardDate: options?.forwardDate ?? false,
  });

  if (results.length === 0) return null;

  const parsed = results[0].start;
  const year = parsed.get("year");
  const month = parsed.get("month");
  const day = parsed.get("day");

  if (year == null || month == null || day == null) return null;

  if (options?.requireCertainDate && (!parsed.isCertain("day") || !parsed.isCertain("month"))) {
    return null;
  }

  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// ---------------------------------------------------------------------------
// Shared HTML fetch helper — eliminates boilerplate across HTML scrapers
// ---------------------------------------------------------------------------

export type FetchHTMLSuccess = {
  ok: true;
  html: string;
  /** The page was longer than `maxBytes`; the rest was not read. */
  truncated?: boolean;
  $: cheerio.CheerioAPI;
  structureHash: string;
  fetchDurationMs: number;
};

type FetchHTMLError = { ok: false; result: ScrapeResult };

export type FetchHTMLResult = FetchHTMLSuccess | FetchHTMLError;

const META_CHARSET_RE = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i;
const CONTENT_TYPE_CHARSET_RE = /charset\s*=\s*"?([\w-]+)"?/i;

/**
 * Decode an HTML body using its declared charset: HTTP `Content-Type` header
 * first, then a `<meta charset>` / `<meta http-equiv=Content-Type>` in the
 * first 2KB, then `fallbackCharset`. Legacy FrontPage / Excel-export sites
 * declare iso-8859-1 or windows-1252 only in the meta tag, and decoding their
 * bytes as UTF-8 turns every £ / smart quote / NBSP into U+FFFD (#1506, #2679).
 * An unknown label falls back to `fallbackCharset` instead of throwing.
 */
export function decodeHtmlBytes(
  bytes: Uint8Array,
  contentType: string | null,
  fallbackCharset = "utf-8",
): string {
  let label = contentType ? CONTENT_TYPE_CHARSET_RE.exec(contentType)?.[1] : undefined;
  if (!label) {
    // UTF-8 is ASCII-compatible, so it safely decodes an all-ASCII meta prefix
    // even when the body itself isn't UTF-8.
    const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, 2048));
    label = META_CHARSET_RE.exec(head)?.[1];
  }
  try {
    return new TextDecoder((label ?? fallbackCharset).toLowerCase(), { fatal: false }).decode(bytes);
  } catch (err) {
    console.warn(`[decodeHtmlBytes] Unsupported charset label "${label}" — falling back to ${fallbackCharset}`, err);
    return new TextDecoder(fallbackCharset, { fatal: false }).decode(bytes);
  }
}

/**
 * Fetch a URL, validate via safeFetch, compute structureHash, and load Cheerio.
 * Returns a discriminated union: check `result.ok` before accessing fields.
 *
 * Pass `useResidentialProxy: true` to egress through the NAS residential proxy
 * for datacenter-IP-blocked domains (e.g. bangkokhash.com 403s Vercel — #2247).
 * Pass `userAgent` to override the default "HashTracks-Scraper" UA — some WAFs
 * (e.g. bangkokhash.com) 403 the bot UA but allow a normal browser UA.
 * Pass `charsetAware: true` for non-UTF-8 pages: the body is decoded with the
 * charset its header / meta tag declares (see `decodeHtmlBytes`).
 * Pass `maxBytes` for a page that may never end: the rest is not read, and the
 * result says `truncated` (see `readCapped`).
 */
export async function fetchHTMLPage(
  url: string,
  options?: { useResidentialProxy?: boolean; userAgent?: string; charsetAware?: boolean; maxBytes?: number },
): Promise<FetchHTMLResult> {
  const fetchStart = Date.now();
  try {
    let response = await safeFetch(url, {
      headers: {
        "User-Agent": options?.userAgent ?? "Mozilla/5.0 (compatible; HashTracks-Scraper)",
      },
      useResidentialProxy: options?.useResidentialProxy,
    });
    if (!response.ok) {
      const message = `HTTP ${response.status}: ${response.statusText}`;
      const errorDetails: ErrorDetails = {
        fetch: [{ url, status: response.status, message }],
      };
      return { ok: false, result: { events: [], errors: [message], errorDetails } };
    }
    const capped = options?.maxBytes ? await readCapped(response, options.maxBytes) : undefined;
    if (capped) response = new Response(capped.bytes, { headers: response.headers });
    const html = options?.charsetAware
      ? decodeHtmlBytes(new Uint8Array(await response.arrayBuffer()), response.headers.get("content-type"))
      : await response.text();
    return {
      ok: true,
      ...(capped?.truncated ? { truncated: true } : {}),
      html,
      $: cheerio.load(html),
      structureHash: generateStructureHash(html),
      fetchDurationMs: Date.now() - fetchStart,
    };
  } catch (err) {
    const message = `Fetch failed: ${describeFetchError(err)}`;
    const errorDetails: ErrorDetails = { fetch: [{ url, message }] };
    return { ok: false, result: { events: [], errors: [message], errorDetails } };
  }
}

// ---------------------------------------------------------------------------
// Hare boilerplate detection — shared across adapters + pipeline
// ---------------------------------------------------------------------------

/**
 * Regex matching boilerplate markers that indicate description text leaked into
 * the hares field. Used by both adapter-level extractHares() and pipeline-level
 * sanitizeHares() to truncate at the first marker.
 *
 * The pipeline's sanitizeHares() is the authoritative safety net; adapter-level
 * usage is best-effort early cleanup.
 */
export const HARE_BOILERPLATE_RE = /\s*\b(?:WHAT TIME|WHAT TO WEAR|WHERE|Location|HASH CASH|Cost|Price|Length|Distance|Directions|Trail Type|Trail is|Start|Meet at|Registration|WHAT IS THE COST|On-On|On On|Hares?\s+Needed|Question|Call\s|Lost\?)[:\s].*|\s*\(\d{3}\)\s*\d{3}.*/i;

/**
 * Embedded CTA phrases like "Hares needed for Friday evening." Used by both the
 * pipeline audit (`checkTitleQuality`) and the Google Calendar adapter to filter
 * placeholder recruitment events out of ingestion. See #755, #758, #759.
 */
export const CTA_EMBEDDED_PATTERNS = [
  // #3747 Flour City: "… - Co-Hare Needed" has a hare already; it asks only for a second one.
  /\b(?<!\bco-?)hares?\s+(?:needed|wanted|required|volunteer\w*)\b/i,
  /\bneed(?:ed)?\s+(?:a\s+)?hares?\b/i,
  /\blooking\s+for\s+(?:a\s+)?hares?\b/i,
  // RVA's hare-wanted placeholder (#1549). Kennel uses "CLAIM THIS TRAIL"
  // in the GCal summary when a trail is open for volunteer hares.
  /\bclaim\s+this\s+trail\b/i,
] as const;

// ---------------------------------------------------------------------------
// Non-English country name normalization
// ---------------------------------------------------------------------------

/**
 * Trailing non-English country name patterns. Strips ", États-Unis" and similar
 * suffixes that leak in when a GCal calendar owner's locale is non-English, or
 * when the geocoder returns localized country names despite `language=en`.
 * Currently only covers US country names (French, German, Spanish variants).
 */
const NON_ENGLISH_COUNTRY_SUFFIX_RE = /,\s*(?:États[ -]Unis|Vereinigte Staaten|Estados Unidos|Etats[ -]Unis)\s*$/i;

/**
 * Strip trailing non-English country names from a location string.
 * e.g. "Rochester, NY 14609, États-Unis" → "Rochester, NY 14609"
 */
export function stripNonEnglishCountry(location: string): string {
  return location.replace(NON_ENGLISH_COUNTRY_SUFFIX_RE, "").trim();
}

/**
 * Strip zero-width / BOM characters (U+200B–U+200F, U+FEFF) that Wix, Weebly,
 * and other site builders inject into rendered text. These survive
 * `String.trim()` and JS `\s` (U+200B is not matched by `\s`), so a leading
 * zero-width space defeats anchored `^\d`/`^\w` regexes — e.g. a date cell
 * leaks through as an event title (OCH3 #1814, Northboro Wix). Shared across
 * adapters; reference: memory reference_wix_zero_width_and_chrono_anchor.
 */
export function stripZeroWidth(s: string): string {
  return s.replace(/[\u200B-\u200F\uFEFF]/g, "");
}

/**
 * A bare kennel-code token like "CH3", "SWH3", "MH3", "BH3" — the kennel's own
 * abbreviation, never a hash name. Shape: starts with a letter, ends with
 * "H<digit>" (the H3/H4/H5 hash-family marker). Deliberately tighter than a
 * blanket all-caps reject: real 2-3-char hash names ("DJ", "MJ", "FBI") do NOT
 * end in H+digit and still pass. See #1882 (Capital H3 "CH3 - vacant"). Shared
 * by the GCal adapter's `looksLikeHareName` and hare-extraction's hare reject.
 */
export const BARE_KENNEL_CODE_RE = /^[A-Za-z][A-Za-z\d]*H\d$/;

/**
 * Match `#NNN` in free-form text and return the integer. Lookahead requires a
 * clean delimiter after the digits so ambiguous tokens like `#30X?` (kennel
 * signaling unknown run number) reject instead of being parsed as 30 (#1147).
 * Accepts both ASCII `#` (U+0023) and fullwidth `＃` (U+FF03) — Japanese
 * kennels (Kyoto/Tokyo/Osaka) routinely encode "Run＃132" with the fullwidth
 * variant (#1440). Shared by the Google Calendar summary path
 * (`extractRunNumber` in `google-calendar/adapter.ts`) and the Phoenix HHH
 * HTML scraper which preempts a stale-WordPress-slug fallback (#1211).
 *
 * The gap between the marker and the digits is `[\s:]*` so O2H3's `#: 2340`
 * colon form parses (#1796) alongside the spaced `# 1882` and bare `#2355`
 * variants. A single char-class quantifier (no `\s*`-adjacent alternation)
 * keeps the pattern provably linear for Sonar S5852/S5843.
 *
 * `~` and `!` also end a run number: Charm City writes "CCH3#347~ Pirate
 * Ghosts" (#3326) and many kennels "Run #2200!" (#2089). `?` stays out, so
 * "#30?" still reads as an unknown number.
 */
const HASH_RUN_NUMBER_RE = /[#＃][\s:]*(\d+)(?=$|[\s:\-–—,.()/~!])/;
/**
 * What follows a half run's number: "Trail# 1799.5", "Run #1154 & 1/2". Only
 * ".5" — other decimals are jokes on a real run (SFH3 "#2274.69" is run 2274).
 */
const HALF_RUN_SUFFIX_RE = /^(?:\.5(?!\d)| ?(?:&|and) ?1\/2)/i;

const isHalfRunMatch = (text: string, m: RegExpExecArray) =>
  HALF_RUN_SUFFIX_RE.test(text.slice(m.index + m[0].length));

/**
 * True when the `#NNN` in `text` is a half run ("Trail# 1799.5", "Run #1154 &
 * 1/2"). It shares its parent run's number, so taking NNN would give two
 * events the same run number (NOH3 #1154, #1799).
 */
export function hasHalfRunNumber(text: string): boolean {
  const m = HASH_RUN_NUMBER_RE.exec(text);
  return m !== null && isHalfRunMatch(text, m);
}

export function extractHashRunNumber(text: string | undefined): number | undefined {
  if (!text) return undefined;
  const m = HASH_RUN_NUMBER_RE.exec(text);
  if (!m || isHalfRunMatch(text, m)) return undefined;
  const n = Number.parseInt(m[1], 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * First positive integer captured (group 1) by any of `patterns`, in order.
 * For per-source run-number regexes from config (GCal `runNumberPatterns` /
 * `summaryRunNumberPatterns`, iCal `runNumberPatterns`, Meetup
 * `titleRunNumberPatterns`): the caller compiles them once with `compilePatterns`.
 */
export function extractNumberFromPatterns(text: string, patterns: readonly RegExp[]): number | undefined {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (!match?.[1]) continue;
    const n = Number.parseInt(match[1], 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return undefined;
}

/**
 * Build a source-anchored "Run #<N> w/ <hares>" event title for kennels whose
 * source carries only run-number + hare (no separate title column). Folds the
 * hares we already capture into the title instead of leaving the merge pipeline
 * to synthesize a bare "<Kennel> Trail #N" (NSWHHH #1973). Falls back to
 * "Run #<N>" when hares are absent, and `undefined` when there's no run number
 * (so merge.ts still synthesizes the kennel-name default). Shared by the
 * GOOGLE_SHEETS adapter, the NSWHHH HTML adapter, and the NSWHHH backfill so all
 * three emit identical titles (no title churn on the in-window overlap).
 */
export function buildRunHareTitle(
  runNumber: number | undefined,
  hares: string | null | undefined,
): string | undefined {
  // `== null` covers null/undefined but NOT NaN (NaN == null is false), so a
  // stray NaN would otherwise render "Run #NaN". Guard it explicitly — this is
  // a shared helper and a future caller might pass an unguarded parseInt.
  if (runNumber == null || Number.isNaN(runNumber)) return undefined;
  const h = hares?.trim();
  return h ? `Run #${runNumber} w/ ${h}` : `Run #${runNumber}`;
}

/**
 * Detect placeholder run-number markers like `#25XX`, `#208X`, `#30X?`,
 * `#30TBD`, `#2784 TBA`, plus digit-free variants like `#TBD`, `#?`, `#X`
 * — "next run, number not yet assigned" (#1272/#1274/#1275). Callers
 * emit `null` so merge.ts's tri-state clears stale runNumbers from prior
 * scrapes when a retitle drops the digit.
 *
 * Split into two patterns, each carrying at most one zero-or-more
 * quantifier so Sonar S5852 sees them as provably linear: the digit form
 * matches `#NN[ ?][suffix]`, the bare form matches `#[suffix]` directly.
 * `#` is never followed by a space in real reported placeholder titles
 * — dropping the leading `[ \t]*` after `#` keeps each pattern
 * unambiguous.
 */
// Suffix `(?:X+\??|TB[ADC]|\?+)(?=$|[^A-Z0-9])` is intentionally
// duplicated inline across both regexes — extracting it forces template
// literals or `new RegExp(...)` which Sonar S7780 then flags.
const HASH_RUN_NUMBER_PLACEHOLDER_DIGITS_RE =
  /[#＃]\d+[ \t]*(?:X+\??|TB[ADC]|\?+)(?=$|[^A-Z0-9])/i;
const HASH_RUN_NUMBER_PLACEHOLDER_BARE_RE =
  /[#＃](?:X+\??|TB[ADC]|\?+)(?=$|[^A-Z0-9])/i;
export function hasPlaceholderRunNumber(text: string | undefined): boolean {
  if (!text) return false;
  return HASH_RUN_NUMBER_PLACEHOLDER_DIGITS_RE.test(text)
    || HASH_RUN_NUMBER_PLACEHOLDER_BARE_RE.test(text);
}

// ---------------------------------------------------------------------------
// Placeholder detection — shared across adapters for TBD/TBA/TBC cleanup
// ---------------------------------------------------------------------------

// Split into narrow patterns to stay under SonarCloud's per-regex complexity
// budget (S5856). `(?:venue[\s-]+)?` on the TBC branch lets "venue TBC" /
// "venue TBD" / "venue TBA" pass through (#1222 Capital H3). Dotted "T.B.D." /
// "T.B.A" count too (#3247 Melbourne City H3, Norfolk H3, West of England). The
// `hares?\s+needed` / `needs?\s+(?:a\s+)?hares?` branches share the same
// `[\s\S]*` tail so they're folded into a single anchored regex via
// alternation and a single tail.
// #3752 Flour City: "TDB", a typo for TBD.
const PLACEHOLDER_TBD_RE = /^(?:venue[\s-]+)?(?:tb[dac]|tdb|t\.b\.[dac]\.?)$/i;
const PLACEHOLDER_OTHER_RE =
  /^(?:n\/a|none|null|needed|required|registration|sign[\s\-_]*up!?|volunteer|vacant|\?{1,3})$/i;
// "Hare(s) required(!?)" / "Hare(s) wanted" added in WS6 (#1521/#1523) —
// Capital H3 was storing the hare-needed placeholder as the location.
const PLACEHOLDER_HARES_NEEDED_RE = /^(?:hares?\s+(?:needed|required|wanted)|needs?\s+(?:a\s+)?hares?)\b[\s\S]*$/i;
function isPlaceholderText(value: string): boolean {
  return PLACEHOLDER_TBD_RE.test(value)
    || PLACEHOLDER_OTHER_RE.test(value)
    || PLACEHOLDER_HARES_NEEDED_RE.test(value);
}

/**
 * Field labels that frequently appear next to a colon in event descriptions
 * (Hash Cash, Where, When, What, etc.). Used to truncate hare extraction when
 * HTML stripping has collapsed multiple fields onto one line.
 *
 * The regex is intentionally case-sensitive (no /i flag): labels must be capitalized.
 * This matches the collapsed-field case "AmazonWhat:" (capital W is the boundary signal)
 * while avoiding false positives on words like "Somewhere:" (lowercase w would match an
 * insensitive regex). A `\b` word-boundary doesn't help here because "AmazonWhat" has
 * no word break — both characters are word chars.
 *
 * All-caps variants live in {@link EVENT_FIELD_LABEL_UPPERCASE_RE} so each regex stays
 * under SonarCloud's complexity budget and callers can apply both passes.
 *
 * Single source of truth used by both google-calendar and html-scraper adapters.
 */
export const EVENT_FIELD_LABEL_RE =
  /(?:What|Where|When|Why|How|Time|Start|Location|Hash\s*Cash|Cost|Price|Registration|On[\s-]After|Directions|Pack\s*Meet|Circle|Chalk\s*Talk)\s*:.*$/;

/** All-caps counterpart of {@link EVENT_FIELD_LABEL_RE} for BJH3/BMPH3-style descriptions. */
export const EVENT_FIELD_LABEL_UPPERCASE_RE =
  /(?:WHAT|WHERE|WHEN|WHY|HOW|WHO|TIME|START|LOCATION|HASH\s*CASH|COST|PRICE)\s*:.*$/;

/**
 * Check if a value is a common placeholder (TBD, TBA, TBC, N/A, ?, ??, needed, required).
 * Fully anchored + case-insensitive. Trims input before matching.
 */
export function isPlaceholder(value: string): boolean {
  return isPlaceholderText(value.trim());
}

/** Two-letter USPS codes of the states, DC and the territories. */
export const US_STATE_CODES = new Set([
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "FL", "GA",
  "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD",
  "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ",
  "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC",
  "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
  "DC", "PR", "VI", "GU", "AS", "MP",
]);

// "TBC (The Brewing Company)" can be a name, so only TBD and TBA may be followed by more text.
const TBD_VENUE_RE = /^tb[adc]\.? ?$|^tb[ad]\.? ?[@(]/i;
const VENUE_LABEL_RE = /^(?:location|venue|details) ?:? ?/i;
/** "Location is TBD for now!"; a longer note may go on to name a place. */
const UNDECIDED_NOTE_MAX_LENGTH = 30;
const LOCATION_IS_TBD_RE = /\blocation (?:is )?(?:still )?tb[adc]\b/i;
/**
 * A place that says it isn't one yet: "TBD (Memphis, TN)", "TBD @ 123 Somplace Avenue"
 * (#3884), "Location TBD", "Somewhere in Downtown Detroit -- Location is TBD for now!"
 * (#3885). A named venue with one open detail ("Cadover Bridge. O/D. TBC.", "TBA but will
 * be near Rock n' Bowl") is still a place.
 */
export function isVenueUndecided(location: string): boolean {
  const text = location.replaceAll(/\s+/g, " ").trim();
  // #4052 "PA": a calendar without a venue fills in the state alone.
  if (US_STATE_CODES.has(text) || TBD_VENUE_RE.test(text.replace(VENUE_LABEL_RE, ""))) return true;
  // "Central Park (exact location TBD)" and "Joe's Bar, 123 Main St. On-after location TBD" name a
  // place, so the words count only on their own or after "Somewhere in …".
  const at = text.search(LOCATION_IS_TBD_RE);
  return (at === 0 && text.length <= UNDECIDED_NOTE_MAX_LENGTH) || (at > 0 && /^somewhere\b/i.test(text));
}

/**
 * Copy `overlay` onto `base`, skipping fields the overlay doesn't know: `undefined`
 * and `null` both leave the base value alone. For a secondary block on a page, whose
 * blank field says nothing about the primary row (unlike a primary row's explicit clear).
 */
export function overlayKnownFields(base: RawEventData, overlay: Partial<RawEventData>): RawEventData {
  const known = Object.entries(overlay).filter(([, value]) => value !== undefined && value !== null);
  return { ...base, ...Object.fromEntries(known) };
}

// Placeholder run token immediately after a "#" marker — the non-word markers:
// a bounded run of "X" (optionally with a trailing "?"), or a bounded run of
// "?". Bounded quantifiers keep it linear (no Sonar S5852 ReDoS shape). The
// "TBD"/"TBA"/"TBC" word markers don't need stripping here — isPlaceholder
// catches them on the residual theme.
const LEADING_PLACEHOLDER_TOKEN_RE = /^(?:x{1,8}\?{0,3}|\?{1,4})/i;
// Leading connector punctuation/whitespace left after the marker is stripped
// (e.g. "? - TBD" → " - TBD" → "TBD"). Single char class — linear.
const LEADING_CONNECTOR_RE = /^[\s:.\-–—/]+/;

/**
 * Content of a trailing "(...)" theme slot, or null when the title doesn't end
 * in a parenthetical. Pure string ops (no regex) to avoid a Sonar S5852
 * ReDoS false-positive on the equivalent `/\(([^)]*)\)$/`. An empty "()" yields
 * an empty string (still a themeless slot).
 */
function trailingParenContent(s: string): string | null {
  if (!s.endsWith(")")) return null;
  const open = s.lastIndexOf("(", s.length - 1);
  return open === -1 ? null : s.slice(open + 1, -1);
}

/** More words than this before the "#?" are a name, not a kennel: "Return To Gender might or might not hare H6#?" (#4016). */
const MAX_KENNEL_NAME_WORDS = 5;
/** Words any kennel's title can have, so they don't count: "Colorado Springs Hash House Harriers Run #TBD". */
const COMMON_KENNEL_WORDS = new Set(["hash", "house", "harriers", "harriettes", "h3", "run", "trail"]);

/**
 * True when a title is a pure placeholder shell: it carries a placeholder run
 * marker ("#?", "#TBD") AND its theme (the trailing parenthetical, else whatever
 * follows the last "#" after stripping the placeholder token + leading
 * connectors) is empty or itself a placeholder. Used to null such titles so the
 * merge pipeline synthesizes a "<Kennel> Trail #N" default or a richer secondary
 * source wins (#2065).
 *
 *   "SH3 #? (TBD)"  / "SH3 #? - TBD" / "SH3 #?: TBD" / "SH3 #?"  → true
 *   "SH3 #? (Catholic School Girl)"                              → false (real theme)
 *   "NBH3/SH3 #?/#753 (…)"  / "SH3/NBH3 #753/#?"                 → false (real run #)
 *   "TH3 #? (A Trail)"                                           → false (non-placeholder theme)
 *
 * ReDoS-safe: bounded/char-class regexes only; the post-marker theme is sliced
 * with lastIndexOf, not a `\s*`-adjacent alternation.
 */
export function isThemelessPlaceholderTitle(title: string): boolean {
  const trimmed = title.trim();
  if (!hasPlaceholderRunNumber(trimmed)) return false;
  // A real "#NNN" anywhere means a co-host carries a genuine run number — keep it
  // regardless of marker ordering. Reuses the delimiter-guarded shared parser so
  // an ambiguous "#30X?" stays a placeholder, not "30".
  if (extractHashRunNumber(trimmed) !== undefined) return false;
  const paren = trailingParenContent(trimmed);
  let theme: string;
  if (paren === null) {
    const hashIdx = trimmed.lastIndexOf("#");
    const beforeHash = trimmed.slice(0, Math.max(hashIdx, 0)).trim();
    const nameWords = beforeHash.split(/\s+/).filter((word) => !COMMON_KENNEL_WORDS.has(word.toLowerCase()));
    if (nameWords.length > MAX_KENNEL_NAME_WORDS) return false;
    const afterHash = trimmed.slice(hashIdx + 1);
    theme = afterHash.replace(LEADING_PLACEHOLDER_TOKEN_RE, "");
  } else {
    theme = paren;
  }
  theme = theme.replace(LEADING_CONNECTOR_RE, "").trim();
  return theme === "" || isPlaceholder(theme);
}

/**
 * Read a string field off a Source's JSON `config`, falling back to the
 * provided default if the field is missing, non-string, or the config
 * itself is null/non-object. Removes the boilerplate `typeof config === "object" && ... ?? default`
 * dance that adapters were repeating per-field.
 */
export function configString(
  config: unknown,
  field: string,
  fallback: string,
): string {
  if (typeof config !== "object" || config === null) return fallback;
  const value = (config as Record<string, unknown>)[field];
  return typeof value === "string" && value.length > 0 ? value : fallback;
}

/**
 * Strip leading markdown-bullet (`* `, `- `) and collapse repeated leading `$`
 * sigils on a cost value (#1670). Defends against two production-observed
 * shapes:
 *   - "$$10"   ← historical double-prefix (verbatim value already carried `$`)
 *   - "* $10"  ← markdown-bullet leak when value follows a bulleted label
 * Both collapse to "$10". A single leading `$` or "Free"/"€10" passes through.
 * Idempotent — safe to call on already-clean values.
 */
export function normalizeCostSigil(value: string): string {
  let v = value.trim();
  // Drop a leading markdown-bullet token: "* $10" or "- $10".
  v = v.replace(/^[-*]\s+/, "");
  // Collapse runs of leading `$` to one ("$$10" → "$10").
  v = v.replace(/^\$+/, "$");
  return v;
}

/** "no run fee", "no cost", "no charge": the run is free. */
const NO_FEE_RE = /^no (?:run |hash )?(?:fee|cost|charge)$/i;
/** The fee a source's own `costPatterns` find in prose. */
export function costFromPatterns(description: string, patterns: RegExp[] | undefined): string | undefined {
  const value = firstCapture(description, patterns);
  if (!value) return undefined;
  return NO_FEE_RE.test(value) || value.toLowerCase() === "free" ? "Free" : normalizeCostSigil(value);
}

/** The first capture any of `patterns` makes in `text`, skipping placeholders ("TBD"). */
export function firstCapture(text: string, patterns: RegExp[] | undefined): string | undefined {
  for (const re of patterns ?? []) {
    const value = re.exec(text)?.[1]?.trim();
    if (value && !isPlaceholder(value)) return value;
  }
  return undefined;
}

/**
 * Return the value if it's non-empty and not a placeholder, otherwise undefined.
 * Convenience wrapper: `stripPlaceholder(cell) ?? fallback`
 */
export function stripPlaceholder(value: string | undefined | null): string | undefined {
  if (value == null) return undefined;
  const trimmed = value.trim();
  if (!trimmed || isPlaceholderText(trimmed)) return undefined;
  return trimmed;
}

// ---------------------------------------------------------------------------
// Location name cleaning — shared post-processor for HTML scrapers
// (#1729 #1730 #1731 #1747 #1749). Adapters keep leaking non-venue text into
// the location field: map-anchor text ("(Link)", "CLICK HERE FOR MAP"),
// labeled-field values ("Hares: …"), uncertainty qualifiers ("T.B.A.",
// "Maybe,", "Details to follow"), and hare-contact CTA copy ("Contact X to
// set this run"). `cleanLocationName` strips the recoverable noise and
// rejects (→ null) anything that isn't a real venue, composing the existing
// placeholder/CTA infrastructure above.
// ---------------------------------------------------------------------------

/**
 * Strip every "CLICK HERE FOR MAP" anchor-text occurrence (case-insensitive,
 * arbitrary whitespace between tokens) from `s`. False matches of the leading
 * word "click" (e.g. "click to enlarge") advance the search past the false hit
 * instead of terminating the loop, so later valid sentinels in the same string
 * are still stripped (Gemini caught the original break-on-false logic in
 * PR #1702). Implemented procedurally rather than with a `CLICK\s*HERE\s*FOR\s*MAP`
 * regex — the per-token `\s*` runs trip Sonar S5852's ReDoS heuristic even
 * though they're linear (memory `feedback_sonar_s5852_procedural_over_regex`).
 */
export function stripClickHereForMap(s: string): string {
  const TOKENS = ["click", "here", "for", "map"];
  let out = s;
  // `lower` mirrors `out` and is only recomputed when `out` is mutated, not on
  // every loop pass (non-match advances leave `out` unchanged).
  let lower = out.toLowerCase();
  let startIdx = 0;
  while (startIdx < out.length) {
    const idx = lower.indexOf("click", startIdx);
    if (idx < 0) break;
    let pos = idx;
    let matched = true;
    for (const word of TOKENS) {
      while (pos < lower.length && /\s/.test(lower[pos])) pos++;
      if (lower.slice(pos, pos + word.length) !== word) {
        matched = false;
        break;
      }
      pos += word.length;
    }
    if (matched) {
      out = out.slice(0, idx) + out.slice(pos);
      lower = out.toLowerCase();
      startIdx = idx;
    } else {
      startIdx = idx + 1;
    }
  }
  return out;
}

// Field labels that are NOT a location — a value that is entirely
// "<label>: …" for one of these is rejected outright (#1730 "Hares: Sexy
// Hares Needed", #1731 "Hares: …" captured when Start: was blank). "Start:"
// is intentionally absent: it IS a location label, so its prefix is stripped
// and the address kept (see cleanLocationName step 2).
// Whole-value labels that are never a venue. Split across two regexes (each
// under Sonar S5843's complexity budget) and OR'd at the call site: the
// original hare/on-on/map set, plus the cost/time/meetup/pack-out set added in
// the #2110 follow-up ("Hash Cash: $5", "Time: 1400", "Meetup: 2 p.m.").
const NON_LOCATION_LABEL_RE = /^(?:hares?|hare\(s\)|on[\s-]?on|map)\s*:/i;
const NON_LOCATION_META_LABEL_RE =
  /^(?:hash\s*cash|cost|meet\s*up|pack\s*(?:away|up|out)|time)\s*:/i;
const START_LABEL_RE = /^start\s*:\s*/i;

// Segment-separator characters. Includes "/" because Norfolk venue blocks use
// " / " between the address and a trailing "updates to follow" / "T.B.C."
// marker (#1747 / Codex P2) — without it the slash blocks further stripping.
const LOCATION_SEPARATOR_CHARS = new Set([",", "/", " ", "\t", "\n", "\r", "\f", "\v"]);

/** True when `ch` is a segment boundary for qualifier stripping (edge/separator). */
function isQualifierBoundary(ch: string | undefined): boolean {
  return ch === undefined || LOCATION_SEPARATOR_CHARS.has(ch);
}

/** Trim leading + trailing separator chars (",", "/", whitespace) procedurally. */
function trimLocationSeparators(s: string): string {
  let start = 0;
  let end = s.length;
  while (start < end && LOCATION_SEPARATOR_CHARS.has(s[start])) start++;
  while (end > start && LOCATION_SEPARATOR_CHARS.has(s[end - 1])) end--;
  return s.slice(start, end);
}

/** Trim trailing whitespace only (single-char check — no quantified regex). */
function trimTrailingWhitespace(s: string): string {
  let end = s.length;
  while (end > 0 && /\s/.test(s[end - 1])) end--;
  return s.slice(0, end);
}

/**
 * Trim leading/trailing characters that appear in `edgeChars` from a string,
 * procedurally. Used by adapters to strip separator/decoration chars off a
 * parsed title or theme segment without an anchored `^[…]+|[…]+$` regex, which
 * SonarCloud flags as a ReDoS shape (S5852) even when linear. `edgeChars` is the
 * per-caller set (e.g. `" \t\n.-–|"` for theme text, `" \t\n-–—:"` for titles).
 */
export function trimEdgeChars(value: string, edgeChars: string): string {
  let lo = 0;
  let hi = value.length;
  while (lo < hi && edgeChars.includes(value[lo])) lo++;
  while (hi > lo && edgeChars.includes(value[hi - 1])) hi--;
  return value.slice(lo, hi);
}

/**
 * Strip a trailing Google-Maps "(Link)" or bare " Link" anchor (#1729 / #1258).
 * Procedural rather than a `\s*\(\s*link\s*\)\s*$` regex, which Sonar S5852
 * flags as ReDoS-prone (memory `feedback_sonar_s5852_procedural_over_regex`).
 */
function stripTrailingLinkAnchor(input: string): string {
  let s = trimTrailingWhitespace(input);
  const lower = s.toLowerCase();
  if (lower.endsWith("(link)")) {
    s = s.slice(0, -"(link)".length);
  } else if (
    lower.endsWith("link") &&
    (s.length === 4 || /\s/.test(s.at(-5) ?? ""))
  ) {
    // Bare trailing "Link" only when it's a standalone word (preceded by
    // whitespace or at the start) — "Funlink" / "uplink" survive.
    s = s.slice(0, -"link".length);
  }
  return trimTrailingWhitespace(s);
}

// Uncertainty qualifiers the kennels write to flag "not finalized" — dotted
// "T.B.A/B/C/D" forms plus a leading "Maybe" and trailing "… to follow"
// phrases (#1747 Norfolk). Matched as whole tokens (must be bounded by a
// separator or string edge) so a bare-word venue like "TBC Park" or a venue
// literally named "…Maybes…" is never bitten. Stripped procedurally to keep
// Sonar S5843/S5852 happy (no `\s*`-adjacent-to-alternation).
const LOCATION_QUALIFIER_TOKENS = [
  "t.b.a.",
  "t.b.c.",
  "t.b.d.",
  "t.b.a",
  "t.b.c",
  "t.b.d",
  "maybe",
];
const LOCATION_TRAILING_PHRASES = ["details to follow", "updates to follow"];
// Trailing-strip order: multi-word phrases first, then dotted markers. "maybe"
// is excluded — a trailing "Maybe" is not an uncertainty marker.
const LOCATION_TRAILING_FRAGMENTS = [
  ...LOCATION_TRAILING_PHRASES,
  ...LOCATION_QUALIFIER_TOKENS.filter((t) => t !== "maybe"),
];

function stripLeadingQualifiers(input: string): string {
  let s = input;
  let changed = true;
  while (changed) {
    changed = false;
    const lower = s.toLowerCase();
    for (const tok of LOCATION_QUALIFIER_TOKENS) {
      if (lower.startsWith(tok) && isQualifierBoundary(s[tok.length])) {
        s = trimLocationSeparators(s.slice(tok.length));
        changed = true;
        break;
      }
    }
  }
  return s;
}

function stripTrailingQualifiers(input: string): string {
  let s = input;
  let changed = true;
  while (changed) {
    changed = false;
    const lower = s.toLowerCase();
    for (const frag of LOCATION_TRAILING_FRAGMENTS) {
      if (lower.endsWith(frag) && isQualifierBoundary(s[s.length - frag.length - 1])) {
        s = trimLocationSeparators(s.slice(0, s.length - frag.length));
        changed = true;
        break;
      }
    }
  }
  return s;
}

/** The hare-contact CTA Bristol GREY emits when no hare has signed up (#1749). */
function isContactToSetRunCta(lower: string): boolean {
  return lower.startsWith("contact ") && lower.includes(" to set this run");
}

// Venue-qualifier dash-suffixes (#1880, narrowed #2057). Organizers append an
// uncertainty flag to the venue field with a " - " separator, e.g.
// "Victoria Tavern, Petone - Maybe." — that degrades geocoding and isn't part of
// the address, so it's stripped. Run-type descriptors like "The Co-Op Whitby -
// Memorial Run" or "… - Away Run" carry real meaning (this is a memorial/away
// trail) and are PRESERVED — #2057 reversed the original #1880 behaviour, which
// truncated any "… run" suffix. Only a SPACE-dash-SPACE separator counts, so a
// hyphenated venue token like "Co-Op" (no surrounding spaces) is never bitten;
// generic suffixes like "- Restaurant" were always preserved.
const VENUE_QUALIFIER_DASHES = [" - ", " – ", " — "];

function isVenueQualifierSuffix(suffix: string): boolean {
  // Tolerate a trailing period the organizer leaves on the qualifier ("Maybe.").
  // Procedural trailing-dot strip (not `/\.+$/`) keeps clear of Sonar S5852's
  // ReDoS heuristic, which flags the anchored `+` even though it's linear.
  let trimmed = suffix.trim();
  while (trimmed.endsWith(".")) trimmed = trimmed.slice(0, -1);
  const lower = trimmed.trim().toLowerCase();
  if (!lower) return false;
  // Only uncertainty markers ("maybe" / dotted T.B.x) qualify. Run-type
  // descriptors ("Memorial Run", "Away Run") are intentionally NOT matched (#2057).
  return LOCATION_QUALIFIER_TOKENS.includes(lower);
}

function stripVenueQualifierSuffix(input: string): string {
  let s = input;
  let changed = true;
  while (changed) {
    changed = false;
    for (const dash of VENUE_QUALIFIER_DASHES) {
      const idx = s.lastIndexOf(dash);
      if (idx < 0) continue;
      if (isVenueQualifierSuffix(s.slice(idx + dash.length))) {
        s = s.slice(0, idx).trim();
        changed = true;
        break;
      }
    }
  }
  return s;
}

/**
 * Clean a raw scraped location string into a real venue name, or return
 * `null` when the value is not a location at all.
 *
 * IMPORTANT — preserve the `null`. The merge pipeline is tri-state on
 * `location`: `undefined` = preserve existing, `null` = explicit clear, value
 * = overwrite (merge.ts WS6 #1516). When the SOURCE PROVIDED a location field
 * but it cleans to non-venue text (e.g. a venue that changed to "T.B.A." or a
 * hare-contact CTA), the adapter must emit `location: null` so the stale
 * canonical value is cleared — NOT `?? undefined`, which would silently
 * preserve the old address forever. Only fall back to `undefined` when the
 * source had no location field at all.
 *
 * Order matters: reject non-location labels first, then strip anchor/URL/emoji
 * noise, then peel uncertainty qualifiers, then reject pure placeholder/CTA
 * residuals. The rules are deliberately conservative and global (no per-kennel
 * tuning) — the dotted "T.B.x" markers are universal hash phrasing.
 */
export function cleanLocationName(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  let s = raw.trim();
  if (!s) return null;

  // 1. Reject whole-value non-location labeled fields ("Hares: …", "Map: …").
  if (NON_LOCATION_LABEL_RE.test(s) || NON_LOCATION_META_LABEL_RE.test(s)) return null;

  // 2. "Start:" is a location label — drop the prefix, keep the address.
  s = s.replace(START_LABEL_RE, "").trim();

  // 3. Strip map-anchor text, URLs, and emoji.
  s = stripClickHereForMap(s);
  s = stripUrls(s);
  s = s.replace(EMOJI_RE, "");
  s = stripTrailingLinkAnchor(s);

  // 4. Peel leading/trailing uncertainty qualifiers (dotted T.B.x / Maybe /
  //    "… to follow"). Bare-word prefixes ("TBC Park") are preserved.
  s = stripLeadingQualifiers(s);
  s = stripTrailingQualifiers(s);

  // 4b. Strip a trailing " - <uncertainty>" venue qualifier (#1880 Geriatrix:
  //     "… - Maybe"). Space-dash-space only, so hyphenated venue tokens ("Co-Op")
  //     survive. Run-type descriptors ("… - Memorial Run") are preserved (#2057).
  s = stripVenueQualifierSuffix(s);

  // 5. Collapse internal whitespace + trim dangling separators.
  s = trimLocationSeparators(s.replace(/\s{2,}/g, " "));

  // 6. Reject pure placeholder / CTA residuals.
  if (!s) return null;
  if (isPlaceholder(s)) return null;
  const lower = s.toLowerCase();
  if (isContactToSetRunCta(lower)) return null;
  if (CTA_EMBEDDED_PATTERNS.some((re) => re.test(s))) return null;

  return s;
}

/**
 * Walk a chronologically-sorted run list and bump a date's year forward
 * until it strictly exceeds the previous row's date. Used when the source
 * page omits the year and rows roll past December → January mid-list (NZ
 * hareline pages like Auckland Hussies and the Miteri-themed Christchurch
 * sites).
 *
 * Returns the input verbatim when `prevDate` is undefined or already
 * earlier. Both arguments use the "YYYY-MM-DD" string shape; lexicographic
 * comparison matches calendar order. Feb 29 inputs that would land on a
 * non-leap year after bumping are clamped to Feb 28 instead of silently
 * rolling over to March 1 (which JS `new Date()` would otherwise do).
 */
export function bumpYearIfBefore(date: string, prevDate: string | undefined): string {
  // Strict `<` (not `<=`): same-day rows on a chronologically-sorted page
  // are most commonly typos/duplicates rather than a year roll, so leaving
  // them in the current year is the safer default. A genuine same-day
  // year-roll (vanishingly rare) would need explicit year metadata anyway.
  if (!prevDate || date >= prevDate) return date;
  const [origY, m, d] = date.split("-").map(Number);
  let year = origY;
  let result = date;
  // The (m, d) anchor stays fixed; we only walk the year forward. This
  // preserves Feb 29 across leap-year bumps — the final emission re-checks
  // leap-year validity and clamps Feb 29 → Feb 28 only when the landing
  // year is non-leap (otherwise downstream `new Date()` silently rolls to
  // March 1).
  while (result < prevDate) {
    year += 1;
    let day = d;
    if (m === 2 && d === 29) {
      const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
      if (!leap) day = 28;
    }
    result = `${year}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  return result;
}

/**
 * Append a static suffix to an event description.
 * Used by adapters that support `descriptionSuffix` config (e.g., Facebook page note).
 * Returns the original description if no suffix is provided.
 */
export function appendDescriptionSuffix(
  description: string | null | undefined,
  suffix: string | undefined,
): string | undefined {
  const trimmedSuffix = suffix?.trim();
  if (!trimmedSuffix) return description ?? undefined;
  return description ? `${description}\n\n${trimmedSuffix}` : trimmedSuffix;
}

/**
 * Split a description into blank-line-delimited paragraph blocks (trimmed,
 * empties dropped). Shared by `dedupeRepeatedDescription` and the Meetup
 * boilerplate detector — both key off paragraph boundaries, so the split lives
 * here to avoid drift between them.
 */
export function splitDescriptionBlocks(desc: string): string[] {
  return desc
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter((b) => b.length > 0);
}

/**
 * Normalize a description (or block) for whitespace-/case-insensitive equality:
 * collapse all whitespace runs to a single space, trim, lowercase. Used as a
 * comparison key only — never stored.
 */
export function normalizeDescriptionKey(desc: string): string {
  return desc.replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Collapse a description whose blank-line-separated blocks are the same
 * sequence repeated twice back-to-back (#1889 Morgantown: a Google Calendar
 * entry whose body block is pasted verbatim twice). Splits on blank lines into
 * blocks; when there's an even number and the first half deep-equals the second
 * half (whitespace-/case-insensitive), returns just the first half rejoined.
 *
 * Idempotent and conservative: any non-doubled description (odd block count, or
 * halves that differ) is returned unchanged, so legitimately repetitive copy is
 * never truncated. Tri-state preserving — passes `null`/`undefined`/empty
 * through untouched so the merge pipeline's preserve/clear semantics hold.
 */
export function dedupeRepeatedDescription(
  description: string | null | undefined,
): string | null | undefined {
  if (!description) return description;
  const text = description.trim();
  if (!text) return description;

  const blocks = splitDescriptionBlocks(text);
  if (blocks.length < 2 || blocks.length % 2 !== 0) return description;

  const half = blocks.length / 2;
  const isDoubled = blocks
    .slice(0, half)
    .every((b, i) => normalizeDescriptionKey(b) === normalizeDescriptionKey(blocks[half + i]));

  return isDoubled ? blocks.slice(0, half).join("\n\n") : description;
}

/**
 * Extract a street address from a text blob using Gemini.
 * Returns the extracted address string, or null if none found.
 * Intended as a fallback when deterministic parsing fails on long text.
 */
export async function extractAddressWithAi(text: string): Promise<string | null> {
  if (!text || text.length < 20) return null;

  try {
    const { callGemini } = await import("@/lib/ai/gemini");
    const prompt = `Extract the street address or venue location from this text. Return ONLY a JSON object with a single "address" field containing the address. If no clear address is found, return {"address": null}.

Text: "${text.slice(0, 500)}"`;

    const response = await callGemini({ prompt, temperature: 0.1, maxOutputTokens: 256 });
    if (!response.text) return null;
    const parsed = JSON.parse(response.text);
    const addr = parsed?.address;
    if (typeof addr === "string" && addr.trim().length > 0 && addr.length < 200) {
      return addr.trim();
    }
    return null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Browser-rendered HTML fetch helper — for Wix, Google Sites, SPAs
// ---------------------------------------------------------------------------

/**
 * Fetch a URL via the NAS headless browser rendering service, compute
 * structureHash, and load Cheerio. Same discriminated union pattern as
 * fetchHTMLPage() so adapters can use `page.ok` / `page.$` identically.
 *
 * Use this for JS-rendered sites (Wix, Google Sites, SPAs) where standard
 * HTTP fetch returns empty containers.
 */
export async function fetchBrowserRenderedPage(
  url: string,
  options?: {
    waitFor?: string;
    selector?: string;
    frameUrl?: string;
    timeout?: number;
    /** IANA timezone for the rendering context. See `RenderOptions.timezoneId`
     *  in `@/lib/browser-render`. Required for Wix/JS-rendered calendars whose
     *  date strings are formatted client-side and depend on viewer locale (#960). */
    timezoneId?: string;
  },
): Promise<FetchHTMLResult> {
  const fetchStart = Date.now();
  try {
    const { browserRender } = await import("@/lib/browser-render");
    const html = await browserRender({ url, ...options });
    return {
      ok: true,
      html,
      $: cheerio.load(html),
      structureHash: generateStructureHash(html),
      fetchDurationMs: Date.now() - fetchStart,
    };
  } catch (err) {
    const message = `Browser render failed: ${err}`;
    const errorDetails: ErrorDetails = { fetch: [{ url, message }] };
    return { ok: false, result: { events: [], errors: [message], errorDetails } };
  }
}

/**
 * Trimmed, case-insensitive equality; false when either side is empty/nullish.
 * Shared by the "title/hares must never equal X" guards across adapters
 * (HC #2408/#2409, iCal #2160/#2316).
 */
export function eqTrimLc(a: string | undefined | null, b: string | undefined | null): boolean {
  return !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** What may follow the kennel name in a run-number-only title: "run #12", "trail12", "#12". */
const RUN_MARKER_TAIL_RE = /^(?:run|trail)?#?\d*$/;

/**
 * Whether `title` is one of `names` followed by nothing but an optional
 * "Run"/"Trail" and "#N" ("Agnews Run #1528", "SFH3 #2325", "26.2H3 Trail #7").
 * Spaces, dots and case are ignored. `requireNumber` rejects a bare name or
 * "Agnews Run" with no run number.
 */
export function isKennelRunMarkerTitle(
  title: string,
  names: readonly string[],
  { requireNumber = false }: { requireNumber?: boolean } = {},
): boolean {
  const squash = (s: string) => s.replaceAll(/[\s.]+/g, "").toLowerCase();
  const squashed = squash(title);
  return names.some((name) => {
    const prefix = squash(name);
    if (!prefix || !squashed.startsWith(prefix)) return false;
    const tail = squashed.slice(prefix.length);
    return RUN_MARKER_TAIL_RE.test(tail) && (!requireNumber || /\d/.test(tail));
  });
}
