import { findClockTime } from "../clock-time";
import type { Source } from "@/generated/prisma/client";
import type { SourceAdapter, RawEventData, ScrapeResult, ErrorDetails, ParseError } from "../types";
import { hasAnyErrors } from "../types";
import { googleMapsSearchUrl, validateSourceConfig, overlayKnownFields, stripPlaceholder, parse12HourTime, buildRunHareTitle, MS_PER_DAY } from "../utils";
import { safeFetch } from "../safe-fetch";
import { cleanOnAfterText } from "../on-after-text";
import { extractMoonName, headerMatches } from "./row-fields";
import { parseNextRunCell } from "./next-run-cell";

/**
 * Titles starting with these verbs are instructions/notes, not event names.
 * Also hare-swap notes ("Formerly <hare>…", "Covering for <hare>") that
 * organizers type into the theme column. (#2857)
 * Also reschedule notes ("Makeup trail for 8/17/26") that SeaMon typed into
 * the theme cell of run #579.
 */
const INSTRUCTION_TITLE_RE = /^(?:(?:bring|check|don['\u2019]t|remember|note|pack|wear|formerly)\b|covering\s+for\b|make[\s-]?up\s+trail\s+for\b)/i;

/**
 * Detects all-lowercase single-token values that look like city/area
 * shorthands typed into a venue column. Some kennels (W3H3) use the same
 * sheet column for both real venue names and city hints; the city-hint
 * rows are usually short, lowercase, and unpunctuated (e.g. "sheperdstown",
 * "harpers", "brunswick").
 *
 * Treating these as venue names produces double-rendered locations like
 * "sheperdstown, Shepherdstown, WV" once the geocoder appends the resolved
 * city. Dropping the value here (caller sets `location = undefined` when
 * this returns `true`) leaves the geocoder with the kennel's region bias
 * still pointing it at the right place — without the typo'd shorthand
 * lingering in user-facing text (#893).
 *
 * Capitalized one-word values like "Charlestown" are intentionally NOT
 * caught \u2014 they could be real venues (e.g. "Subway", "Roxy") and need
 * a different signal (geocoded-city equality) handled downstream.
 */
function isCityShorthand(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 30) return false;
  // Single token, all lowercase letters/apostrophes/hyphens, no whitespace
  // or punctuation. Allows common typo'd or shorthanded city names.
  return /^[a-z][a-z'-]+$/.test(trimmed);
}

/** Fields `skipUnplannedRows` can ask a row to carry. */
type UnplannedRowField = "runNumber" | "hares" | "title";

/** Optional columns a tab can lose when its header disagrees (`columnHeaders`). */
type GuardedColumn = Exclude<keyof GoogleSheetsConfig["columns"], "date" | "hares" | "extraHares">;

/** Config stored in Source.config JSON for Google Sheets sources */
export interface GoogleSheetsConfig {
  sheetId: string;
  /** Optional explicit tab names. If omitted, auto-discovers year-prefixed tabs. */
  tabs?: string[];
  columns: {
    /**
     * Optional. Column index for the kennel's authentic hash run number.
     * If your source only carries a sequential row counter (which becomes
     * unstable when rows are inserted or deleted above), leave this
     * undefined. `runNumber` participates in the fingerprint hash, so
     * feeding in an unstable counter re-fingerprints unchanged events on
     * every sheet edit. When undefined, the row's validity is gated by
     * the date column instead (rows with empty dates are skipped upstream).
     */
    runNumber?: number;
    specialRun?: number;
    date: number;
    hares: number;
    /**
     * Additional hare columns to merge with `hares` when the source splits
     * hares across multiple columns (e.g. KH3 has separate Hare1/Hare2 cells).
     * Non-empty cells are joined with " / ", deterministically sorted to keep
     * fingerprints stable when the underlying API reorders columns.
     */
    extraHares?: number[];
    /**
     * Optional. Column index for the venue/location label. Most harelines
     * carry a venue column, but some forward-schedule sheets list only
     * date + run # + hare (e.g. NSWHHH, whose venue lives on the website
     * source instead). When undefined, `location`/`locationStreet`/
     * `locationUrl` are all left unset and a sibling source enriches them
     * at merge.
     */
    location?: number;
    /** Optional column read as the venue of a row whose `location` cell is blank (KJ Harimau's "Run Location", #4294). */
    locationFallback?: number;
    /**
     * Optional column index for a separate street-address column. Some sheets
     * split the location across two cells: a short venue/city label (e.g.
     * "Orlando") and a full street address (e.g. "215 Chapin St, Ann Arbor,
     * MI, 48103"). When configured, the cell populates `locationStreet` on
     * the RawEventData (and gets combined into the maps query). When blank,
     * `location` still flows to `locationName` independently — neither
     * column is gated on the other being populated (#1579).
     */
    address?: number;
    /**
     * Optional column index for the event title. May be the `runNumber` column
     * when one cell holds either the number or the name of an unnumbered run
     * (Fort Collins H3: "314" / "Mismanagement hash"): a numeric cell is then the
     * run number only.
     */
    title?: number;
    description?: number;
    /**
     * Optional column index for an explicit start-time string ("HH:MM" or
     * "H:MMam/pm" — both 24-hour and 12-hour formats accepted). When set
     * and the cell is non-empty, this beats `startTimeRules`-based
     * day-of-week inference. Empty cells fall through to the rules. (#923)
     */
    startTime?: number;
    /**
     * Optional column index for a per-row "group" / "kennel" label used by
     * shared multi-kennel sheets (e.g. Munich H3's hareline lists MH3, MFMH3,
     * MASS H3, and BNH rows in the same tab — #1542). When set with
     * `groupFilter`, rows whose cell value (trimmed, case-insensitive) is not
     * in the filter list are skipped — they belong to a sibling kennel that
     * should be routed via its own source row.
     */
    group?: number;
    /**
     * Optional column index for the post-run on-after venue ("On-After" /
     * "On-On" on Summit, "Bash" on Wanchai) → `RawEventData.onAfter` (#2711).
     * Once configured the adapter OWNS the field: a blank or placeholder cell
     * ("?", "tba") emits an explicit `null`, so a venue the hares later delete
     * is cleared rather than inherited. Unconfigured → `undefined`.
     */
    onAfter?: number;
    /**
     * Optional column index for a free-text Notes cell whose moon name
     * ("Wolf Moon") becomes the event title (#2336), in place of the default
     * "Summit #316". Applies only to rows resolved to
     * `kennelTagRules.numericSpecialTag` (the full-moon kennel): the same Notes
     * column on the host kennel's rows holds directions and jokes. A row whose
     * Notes names no moon keeps its default title.
     */
    moonName?: number;
    /**
     * #3762 Fort Collins "Trail Type (ex A-A)". A cell that starts with a type ("A-A",
     * "A-B", "a-a prime") is stored as written; anything else ("Expect shots", an
     * address typed one column over) clears. Unconfigured → `undefined`.
     */
    trailType?: number;
    /** #3762 Fort Collins "Hash Cash": "7" or "$7" → "$7". A blank cell or other text clears. Unconfigured → `undefined`. */
    cost?: number;
    /**
     * #3779 Fort Collins "Special Event?": a theme that becomes the title of a row with
     * no title of its own ("Halloween"). Yes/no answers ("no.", "no, god no.", "Yes.")
     * are ignored.
     */
    theme?: number;
  };
  /**
   * Header labels that vouch for an optional column (case and punctuation are
   * ignored: "On-After", "ON-on" and "on after" are one label). Season tabs of
   * one sheet are not laid out alike: Summit's 2009-10 tab has "Photos" where
   * 2012-26 have the on-on column, so a bare index would fill `onAfter` with
   * photo links across years of history. A tab whose header row (the row above
   * the data) does not carry an accepted label at the column's index loses that
   * column for its rows (`undefined`: preserve whatever is stored).
   */
  columnHeaders?: Partial<Record<GuardedColumn, string[]>>;
  /**
   * Required group-cell value(s) for rows to be ingested when `columns.group`
   * is configured. String or string[] — first match wins. Empty cells never
   * match (a row with no group label is treated as ambiguous and skipped to
   * avoid silent cross-kennel conflation). Comparison is trimmed +
   * case-insensitive so "MH3", " mh3 ", and "Mh3" all hit the same filter. (#1542)
   */
  groupFilter?: string | string[];
  kennelTagRules: {
    default: string;
    specialRunMap?: Record<string, string>;
    numericSpecialTag?: string;
  };
  startTimeRules?: {
    byDayOfWeek?: Record<string, string>;
    default?: string;
  };
  /**
   * A second column that can name who hares in place of `columns.hares` (KJ Harimau's "OC /
   * Replacing Hare", #4294). A filled cell replaces the hare; `columns.extraHares` joins them.
   * `unlessRemark`: a remark under which the hare who signed up still counts ("Contracted to").
   * `clubName`: what the hares column holds for a run the club itself hosts; never a hare.
   */
  standInHare?: {
    column: number;
    unlessRemark?: { column: number; startsWith: string };
    clubName?: string;
  };
  /** Fallback title when title cell is empty/placeholder. Use with runNumber: "${defaultTitle} #${runNumber}" */
  defaultTitle?: string;
  /**
   * Opt-in: when the title cell is empty/absent, synthesize a source-anchored
   * "Run #<N> w/ <hares>" title (falls back to "Run #<N>" when no hares) instead
   * of letting merge.ts emit a bare "<Kennel> Trail #N". For harelines that
   * carry only date + run # + hare (e.g. NSWHHH #1973). Takes precedence over
   * `defaultTitle`. No-op when the row has no run number.
   */
  runHareTitle?: boolean;
  /** Rows to skip before the header row (title rows, notes). Default: 0 */
  skipRows?: number;
  /** Explicit Google Sheet tab gid (numeric). When set, uses export?format=csv&gid=X instead of gviz URL */
  gid?: number;
  /** Direct CSV export URL for anonymous published sheets (e.g., /d/e/.../pub?output=csv). Bypasses tab discovery. */
  csvUrl?: string;
  /**
   * Opt-in: skip rows with no resolvable run number instead of emitting them
   * with `runNumber: undefined` (the #1625 default). For sheets that mix
   * numbered trails with un-numbered social/pub-meet rows (e.g. Mickleover
   * H3's winter "social only" rows, which lack a Run # cell entirely) — the
   * numbered-runs-only kennel wants those dropped, not ingested as blank
   * events. Default `false` preserves existing behavior for sheets that
   * legitimately mix numbered and unnumbered rows (MASS H3, MFMH3).
   */
  requireRunNumber?: boolean;
  /**
   * Opt-in: the sheet lists weeks nobody has planned yet, so a row needs one of these
   * fields to count as a run. `true` means run number or hare: Fort Collins H3 dates
   * every Saturday of the year up front. DeMon H3 (#3407) numbers its weeks ahead, so
   * it asks for `["hares", "title"]` (title after placeholders like "TBD" are dropped).
   */
  skipUnplannedRows?: boolean | UnplannedRowField[];
  /**
   * Opt-in: read each discovered tab through `export?format=csv&gid=` instead of
   * the gviz URL. gviz gives a column one type and blanks the cells that don't
   * fit, so in a mostly-numeric column it drops the text ones ("Mismanagement
   * hash", "cancelled due to no interest").
   */
  exportTabs?: boolean;
  /**
   * Read two-digit-first numeric dates day-first ("04/01/2026" = 4 Jan), as UK
   * sheets write them. Default false keeps the month-first US reading. Year-first
   * ISO dates and month-name formats are unaffected. Newcastle H3 (#2591).
   */
  dayFirst?: boolean;
  /**
   * #3407 DeMon H3: the sheet writes year-less "M/D" dates ("11/17", "1/4"), in order,
   * and every run falls on this weekday (0 = Sunday … 6 = Saturday). Years are read
   * from the weekday and the row order (`resolveYearlessDates`); a cell off the weekday
   * is reported as a parse error.
   */
  yearlessWeekday?: number;
  /**
   * #3035 Zagreb H4: a run number already used by an earlier-dated row of the same kennel
   * in this fetch is a typo; the later row keeps its date and hares but no run number.
   * Only rows inside the scrape window are compared: once the first row leaves it, the
   * repeat is read as that run's number again.
   */
  dropRepeatedRunNumbers?: boolean;
  /**
   * #4362 RS2H3: the first tab's "Next run" block holds the coming run, which the tab in `gid`
   * no longer lists. It replaces that tab's row for the same day or the same run. A block that can't be read is
   * an error, so reconcile doesn't cancel the coming run.
   */
  nextRunCell?: boolean;
}

/** Month abbreviation → 1-based month number lookup. */
const MONTH_NAMES: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** Expand 2-digit years: 0–49 → 2000s, 50–99 → 1900s, ≥100 returned as-is. */
function normalizeYear(rawYear: number): number {
  if (rawYear > 99) return rawYear;
  return rawYear < 50 ? 2000 + rawYear : 1900 + rawYear;
}

/** Format a validated (year, month, day) triple as YYYY-MM-DD, or null if the date is invalid. */
function formatValidDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Parse D-Mon-YY / DD-Mon-YYYY dates: "3-Jan-26", "20-Dec-25", "15-Mar-2026". */
function parseDMonDate(cleaned: string): string | null {
  const match = /^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})$/.exec(cleaned);
  if (!match) return null;
  const day = Number.parseInt(match[1], 10);
  const month = MONTH_NAMES[match[2].toLowerCase()];
  if (!month) return null;
  const year = normalizeYear(Number.parseInt(match[3], 10));
  return formatValidDate(year, month, day);
}

/**
 * Pick the year (from {today-1, today, today+1}) for which `month/day` is no
 * more than 30 days behind today, then return the closest such date.
 * Shared by the year-less date parsers below (`Day-name DD MonthName`,
 * `Mon-DD`). Returns null if no candidate is valid.
 */
function inferYearForMonthDay(month: number, day: number, today: Date): string | null {
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const graceCutoff = todayUtc - 30 * 86_400_000;

  let best: { date: string; distance: number } | null = null;
  for (const yearOffset of [-1, 0, 1]) {
    const year = today.getUTCFullYear() + yearOffset;
    const candidate = formatValidDate(year, month, day);
    if (!candidate) continue;
    const candidateUtc = Date.UTC(year, month - 1, day);
    if (candidateUtc < graceCutoff) continue;
    const distance = Math.abs(candidateUtc - todayUtc);
    if (best === null || distance < best.distance) {
      best = { date: candidate, distance };
    }
  }
  return best?.date ?? null;
}

/**
 * Parse "Mon-DD" or "Mon-D" (no year, hyphen-separated) — e.g. "May-18",
 * "Dec-5". Year is inferred via {@link inferYearForMonthDay}.
 * Used by Hibiscus H3's hareline sheet.
 */
function parseMonDDate(cleaned: string, today: Date): string | null {
  const match = /^([A-Za-z]{3})-(\d{1,2})$/.exec(cleaned);
  if (!match) return null;
  const month = MONTH_NAMES[match[1].toLowerCase()];
  if (!month) return null;
  const day = Number.parseInt(match[2], 10);
  return inferYearForMonthDay(month, day, today);
}

/**
 * Parse "Day-name DD MonthName" (no year) — e.g. "Thu 7 May", "Mon 14 Sep".
 * Year is inferred via {@link inferYearForMonthDay} (same 30-day grace
 * window). Gated by the explicit day-name prefix so we don't mis-parse
 * generic "DD MonthName" cells from other layouts.
 */
function parseDayNameDMonNoYear(cleaned: string, today: Date): string | null {
  const match = /^[A-Za-z]{3,9}\s+(\d{1,2})\s+([A-Za-z]{3,9})$/.exec(cleaned);
  if (!match) return null;
  const day = Number.parseInt(match[1], 10);
  const monthKey = match[2].slice(0, 3).toLowerCase();
  const month = MONTH_NAMES[monthKey];
  if (!month) return null;
  return inferYearForMonthDay(month, day, today);
}

const WEEKDAY_INDEX: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };

/**
 * Parse a weekday-prefixed two-digit-triple date: "Mon 26-06-22" (Summit H3's
 * 2026-2027 tab writes YY-MM-DD, #2332/#2333). Two-digit triples are
 * ambiguous, so try YY-MM-DD, then M-D-YY, then D-M-YY and accept the first
 * valid candidate whose weekday matches the prefix. A mismatching prefix
 * rejects the cell rather than guessing.
 */
function parseWeekdayPrefixedTriple(cleaned: string): string | null {
  const match = /^([A-Za-z]{3})[A-Za-z]*\.?,?\s+(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})$/.exec(cleaned);
  if (!match) return null;
  const weekday = WEEKDAY_INDEX[match[1].toLowerCase()];
  if (weekday === undefined) return null;
  const [a, b, c] = [match[2], match[3], match[4]].map((n) => Number.parseInt(n, 10));
  const candidates: Array<[number, number, number]> = [
    [normalizeYear(a), b, c], // YY-MM-DD
    [normalizeYear(c), a, b], // M-D-YY
    [normalizeYear(c), b, a], // D-M-YY
  ];
  for (const [year, month, day] of candidates) {
    const iso = formatValidDate(year, month, day);
    if (iso && isOnWeekday(iso, weekday)) return iso;
  }
  return null;
}

const YEARLESS_MD_RE = /^(\d{1,2})\/(\d{1,2})$/;

/** Longest gap between two consecutive year-less rows (a weekly sheet skips a few weeks at most). */
const MAX_YEARLESS_ROW_GAP_DAYS = 183;

function isOnWeekday(iso: string, weekday: number): boolean {
  return new Date(`${iso}T12:00:00Z`).getUTCDay() === weekday;
}

/** The latest date `month/day` falls on `weekday` within [`from`, `to`] (ISO strings), or null. */
function latestWeekdayDate(month: number, day: number, weekday: number, from: string, to: string): string | null {
  for (let year = Number.parseInt(to.slice(0, 4), 10); year >= Number.parseInt(from.slice(0, 4), 10); year--) {
    const iso = formatValidDate(year, month, day);
    if (iso && iso >= from && iso <= to && isOnWeekday(iso, weekday)) return iso;
  }
  return null;
}

/**
 * Dates for a tab's year-less "M/D" cells (`GoogleSheetsConfig.yearlessWeekday`), by row
 * index; null for a cell that is not on the weekday. The sheet lists runs in order, so
 * the last such row takes the one year in [today − 3, today + 1] where it falls on the
 * weekday (a date's weekday moves one or two days a year, so that year is unique), and
 * each earlier row takes the latest weekday date on or before the row below it, at most
 * {@link MAX_YEARLESS_ROW_GAP_DAYS} earlier. Old rows of a whole-history sheet keep their
 * year however far they fall behind today, and a typo'd cell ("12/9" between two Mondays)
 * fails instead of landing on that weekday a year back.
 */
export function resolveYearlessDates(
  rows: string[][],
  dateCol: number,
  weekday: number,
  today: Date,
): Map<number, string | null> {
  const resolved = new Map<number, string | null>();
  const thisYear = today.getUTCFullYear();
  let next: string | undefined;
  for (let rowIdx = rows.length - 1; rowIdx >= 1; rowIdx--) {
    const match = YEARLESS_MD_RE.exec(rows[rowIdx][dateCol]?.trim() ?? "");
    if (!match) continue;
    const [from, to] = next === undefined
      ? [`${thisYear - 3}-01-01`, `${thisYear + 1}-12-31`]
      : [new Date(Date.parse(`${next}T12:00:00Z`) - MAX_YEARLESS_ROW_GAP_DAYS * MS_PER_DAY).toISOString().slice(0, 10), next];
    const iso = latestWeekdayDate(Number.parseInt(match[1], 10), Number.parseInt(match[2], 10), weekday, from, to);
    resolved.set(rowIdx, iso);
    if (iso) next = iso;
  }
  return resolved;
}

/**
 * Parse dates in multiple formats found across hash kennel spreadsheets:
 * - "Mon 26-06-22" (weekday + two-digit triple, weekday-validated)
 * - "6-15-25" (M-D-YY with hyphens)
 * - "7/1/2024" (M/D/YYYY with slashes; D/M/YYYY with `opts.dayFirst`)
 * - "2.1.2026" / "11.10.2025." (D.M.YYYY, optional trailing dot — `opts.dayFirst` only)
 * - "6/13/22" (M/DD/YY with slashes)
 * - "2026-03-29" (YYYY-MM-DD ISO 8601)
 * - "2026/03/07" (YYYY/MM/DD)
 * - "2026/03/07 (Sat)" (YYYY/MM/DD with day-name suffix)
 * - "Thu 7 May" (Day-name DD MonthName, year inferred from `today`)
 * - "May-18" (Mon-DD, year inferred from `today`)
 *
 * `today` is injectable for testability; defaults to the current UTC date.
 */
export function parseDate(
  dateStr: string,
  today: Date = new Date(),
  opts: { dayFirst?: boolean } = {},
): string | null {
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  // Strip trailing day-name suffix: "2026/03/07 (Sat)" → "2026/03/07"
  const cleaned = trimmed.replace(/\s*\(.*\)\s*$/, "");

  // D-Mon-YY or DD-Mon-YYYY: "3-Jan-26", "20-Dec-25", "15-Mar-2026"
  const dMonResult = parseDMonDate(cleaned);
  if (dMonResult) return dMonResult;

  // "Mon-DD" no year: "May-18", "Dec-5" — Hibiscus H3 layout
  const monDResult = parseMonDDate(cleaned, today);
  if (monDResult) return monDResult;

  // "Thu 7 May" / "Mon 14 Sep" — year inferred from today
  const dayNameResult = parseDayNameDMonNoYear(cleaned, today);
  if (dayNameResult) return dayNameResult;

  const weekdayTriple = parseWeekdayPrefixedTriple(cleaned);
  if (weekdayTriple) return weekdayTriple;

  // With `dayFirst`, dots also separate ("2.1.2026", Zagreb H4) and one
  // trailing dot is dropped ("11.10.2025."). Month-first sheets never write
  // dotted dates, so dots stay unsupported there (unchanged behaviour).
  const numeric = opts.dayFirst && cleaned.endsWith(".") ? cleaned.slice(0, -1) : cleaned;
  const separator = opts.dayFirst ? /[/.\-]/ : /[/\-]/;
  const parts = numeric.split(separator).map((s) => Number.parseInt(s, 10));
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  // "6/23 - 25" is a run of days with no year, not 23 June 2025 (Summit's 2023 outstation).
  if (/^\d{1,2}\/\d{1,2} ?- ?\d{1,2}$/.test(numeric)) return null;

  let year: number, month: number, day: number;

  if (parts[0] > 99) {
    // Year-first: YYYY-MM-DD or YYYY/MM/DD
    [year, month, day] = parts;
  } else if (opts.dayFirst) {
    // Day-first: D/M/YY or D/M/YYYY (UK sheets, `config.dayFirst`)
    [day, month, year] = parts;
    year = normalizeYear(year);
  } else {
    // Month-first: M/D/YY or M/D/YYYY
    [month, day, year] = parts;
    year = normalizeYear(year);
  }

  return formatValidDate(year, month, day);
}

/**
 * Parse an explicit start-time cell from a Google Sheets row into "HH:MM"
 * (24-hour). Accepts "15:00", "3:00 pm", "3pm", "15:00:00", or an
 * am/pm time with words around it ("11AM start", #3949). A bare number is no time. Returns
 * undefined for empty / placeholder / unparseable values so the caller can
 * fall through to `inferStartTime` rules. See #923 (Munich H3).
 *
 * Exported for unit testing.
 */
export function parseSheetStartTimeCell(raw: string | undefined): string | undefined {
  if (raw == null) return undefined;
  const cleaned = stripPlaceholder(raw);
  if (!cleaned) return undefined;
  // 24-hour "HH:MM" or "HH:MM:SS"
  const hm = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(cleaned);
  if (hm) {
    const h = Number(hm[1]); const m = Number(hm[2]);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
      return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}`;
    }
    return undefined;
  }
  // 12-hour "H:MM am/pm" or "Ham/pm"
  // At the start of the cell only: "22 (3 left at 5pm)" is a head count.
  const clock = findClockTime(cleaned);
  return parse12HourTime(cleaned) ?? (clock?.start === 0 ? clock.time : undefined);
}

/**
 * Infer start time from day of week using config rules.
 * Summit schedule: Mon evenings (summer) = 19:00, Sat afternoons (fall-May) = 15:00
 */
export function inferStartTime(
  dateStr: string,
  rules?: GoogleSheetsConfig["startTimeRules"],
): string | undefined {
  if (!rules) return undefined;
  const d = new Date(dateStr + "T12:00:00Z");
  const dayName = d.toLocaleDateString("en-US", {
    weekday: "short",
    timeZone: "UTC",
  });
  return rules.byDayOfWeek?.[dayName] ?? rules.default;
}

/**
 * Minimal CSV parser for Google Sheets export.
 * Handles quoted fields with escaped double-quotes ("").
 */
/** Parse a quoted CSV field (handles escaped double-quotes). */
function parseQuotedCSVField(text: string, startIdx: number): { value: string; nextIdx: number } {
  const len = text.length;
  let i = startIdx + 1; // skip opening quote
  let field = "";
  while (i < len) {
    if (text[i] === '"') {
      if (i + 1 < len && text[i + 1] === '"') {
        field += '"';
        i += 2;
      } else {
        return { value: field, nextIdx: i + 1 }; // closing quote
      }
    } else {
      field += text[i];
      i++;
    }
  }
  return { value: field, nextIdx: i };
}

/** Parse a single CSV field (quoted or unquoted) starting at position startIdx. */
function parseCSVField(text: string, startIdx: number): { value: string; nextIdx: number } {
  const len = text.length;
  let i = startIdx;

  if (i < len && text[i] === '"') { // nosemgrep: object-injection — safe: string char access with integer index
    return parseQuotedCSVField(text, i);
  }

  // Unquoted field
  let field = "";
  while (i < len && text[i] !== "," && text[i] !== "\n" && text[i] !== "\r") {
    field += text[i];
    i++;
  }
  return { value: field, nextIdx: i };
}

/**
 * Minimal CSV parser for Google Sheets export.
 * Handles quoted fields with escaped double-quotes ("").
 */
export function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let i = 0;
  const len = text.length;

  while (i < len) {
    const row: string[] = [];
    while (i < len) {
      const { value, nextIdx } = parseCSVField(text, i);
      row.push(value);
      i = nextIdx;

      if (i < len && text[i] === ",") {
        i++;
      } else {
        break;
      }
    }

    // Skip line endings
    if (i < len && text[i] === "\r") i++;
    if (i < len && text[i] === "\n") i++;

    if (row.length > 1 || (row.length === 1 && row[0] !== "")) {
      rows.push(row);
    }
  }

  return rows;
}

const mapsUrl = googleMapsSearchUrl;

/** Cross-tab identity for de-duplicating overlapping season tabs (#2332). */
function sheetEventKey(ev: RawEventData): string {
  return `${ev.kennelTags[0] ?? ""}|${ev.date}|${ev.runNumber ?? ""}`;
}

interface SheetTab {
  name: string;
  gid?: number;
}

/** Discover sheet tabs via Sheets API, returning year-prefixed tabs sorted newest-first. */
async function discoverSheetTabs(sheetId: string, apiKey: string): Promise<{ tabs: SheetTab[]; error?: { message: string; url?: string; status?: number } }> {
  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}?fields=sheets.properties(title,sheetId)&key=${apiKey}`;
  const safeMetaUrl = metaUrl.replace(/key=[^&]+/, "key=***");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const metaRes = await safeFetch(metaUrl, { signal: controller.signal });
    if (!metaRes.ok) {
      const message = `Sheets API error ${metaRes.status}: ${await metaRes.text()}`;
      return { tabs: [], error: { message, url: safeMetaUrl, status: metaRes.status } };
    }
    const meta = await metaRes.json();
    if (!meta || !Array.isArray(meta.sheets)) {
      return { tabs: [], error: { message: "Unexpected Sheets API response shape", url: safeMetaUrl } };
    }
    const tabs = (meta.sheets as Array<{ properties?: { title?: string; sheetId?: number } }>)
      .map((s) => ({ name: s.properties?.title ?? "", gid: s.properties?.sheetId }))
      .filter((tab) => /^\d/.test(tab.name))
      .sort((a, b) => a.name.localeCompare(b.name))
      .reverse();
    return { tabs };
  } catch (err) {
    return { tabs: [], error: { message: `Failed to discover tabs: ${err}`, url: safeMetaUrl } };
  } finally {
    clearTimeout(timeout);
  }
}

/** Read and trim the cell at the configured column index, or `undefined` if
 *  the column isn't configured. Avoids repeated `colIdx != null ? ... : undefined`
 *  ternaries and keeps callers free of Sonar's "negated condition" lint. */
function cellByOptionalIndex(row: string[], colIdx: number | undefined): string | undefined {
  if (colIdx === undefined) return undefined;
  return row[colIdx]?.trim();
}

/**
 * Normalize a `groupFilter` config value into a Set of lower-cased tokens, or
 * `null` when no filter is configured. Blank / non-string entries are dropped
 * so a misconfigured `[""]` doesn't silently disable the filter. (#1542)
 *
 * Exported for unit testing.
 */
export function normalizeGroupFilter(raw: string | string[] | undefined): Set<string> | null {
  if (raw == null) return null;
  const list = Array.isArray(raw) ? raw : [raw];
  const tokens = list
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim().toLowerCase())
    .filter((v) => v.length > 0);
  return tokens.length === 0 ? null : new Set(tokens);
}

/**
 * Split a Group-column cell value into normalized lowercased tokens, splitting
 * on `/ , ;` so co-branded cells like "MH3 / BNH" match either member. Whole-
 * token equality (no substring) prevents "MH3FAKE" matching "MH3". (#1542)
 *
 * Exported for unit testing.
 */
export function tokenizeGroupCell(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[/,;]/)
    .map((tok) => tok.trim().toLowerCase())
    .filter((tok) => tok.length > 0);
}

/**
 * Decide whether a Group-column cell value matches the configured filter set.
 *
 * Two-stage match:
 *  1. Whole-token equality after splitting on `/ , ;` (#1542) — `"MH3 / BNH"`
 *     matches either token; `"MH3FAKE"` does NOT match `"MH3"`.
 *  2. Host-prefix relaxation (#1592) — if token equality fails on a token,
 *     accept it when a filter token is a prefix AND the next character is NOT
 *     a Unicode letter (`\p{L}`), digit (`\p{N}`), combining mark (`\p{M}`),
 *     format character / ZWJ / ZWNJ (`\p{Cf}`), or underscore. Applied per
 *     token (post-split) so co-host cells route correctly regardless of order
 *     — `"BNH / MH3 - Birthday"` lands on the MH3 filter just like
 *     `"MH3 - Birthday"`. Still rejects every continuation class:
 *     `"MH3FAKE"`, `"MH3α"` (Greek), `"MH3Ａvent"` (fullwidth), `"MH3٨"`
 *     (Arabic-Indic digit), `"MH3́FAKE"` (combining acute), `"MH3‍Birthday"`
 *     (ZWJ).
 *
 * Empty / whitespace cells return false so callers can treat them as
 * ambiguous-and-skipped without a separate check.
 *
 * Exported for unit testing.
 */
export function cellMatchesFilter(raw: string | undefined, filterSet: Set<string>): boolean {
  if (!raw) return false;
  const tokens = tokenizeGroupCell(raw);
  if (tokens.length === 0) return false;

  return tokens.some((token) => {
    if (filterSet.has(token)) return true;
    // Per-token prefix mode — applies to each split token so co-host cells
    // like "BNH / MH3 - Birthday" route correctly via the second token.
    for (const filterToken of filterSet) {
      if (token.length <= filterToken.length) continue;
      if (!token.startsWith(filterToken)) continue;
      if (!/[\p{L}\p{N}\p{M}\p{Cf}_]/u.test(token[filterToken.length])) return true;
    }
    return false;
  });
}

/**
 * Extract the trailing sub-event label from a Group cell that matched a
 * filter via host-prefix mode (#1624). Examples (filter = "mh3"):
 *   "MH3"                       → undefined (whole-token equality, no label)
 *   "MH3 - Bayern Nash Hash"    → "Bayern Nash Hash"
 *   "MH3 — Birthday"            → "Birthday" (em-dash)
 *   "BNH / MH3 - Pink Moon"     → "Pink Moon" (co-host cell, label on matched token)
 *
 * Returns `undefined` when the cell doesn't match, matches via whole-token
 * equality, or the trailing portion is empty after stripping the separator.
 * Preserves original casing of the label (the lowercased filter is only used
 * for matching).
 *
 * Exported for unit testing.
 */
export function extractEventLabelFromCell(
  raw: string | undefined,
  filterSet: Set<string>,
): string | undefined {
  if (!raw) return undefined;
  // Same split as tokenizeGroupCell but preserve original casing for the label.
  const segments = raw.split(/[/,;]/).map((s) => s.trim()).filter((s) => s.length > 0);
  for (const segment of segments) {
    const lower = segment.toLowerCase();
    // Whole-token equality on this segment → no label here; keep looking
    // (co-host cells may carry the label on a different segment).
    if (filterSet.has(lower)) continue;
    for (const filterToken of filterSet) {
      if (lower.length <= filterToken.length) continue;
      if (!lower.startsWith(filterToken)) continue;
      const continuation = lower[filterToken.length];
      if (/[\p{L}\p{N}\p{M}\p{Cf}_]/u.test(continuation)) continue;
      // Prefix matched — slice the original-casing segment past the filter
      // token, then strip leading separators (-, –, —, :, |) + whitespace.
      const rest = segment.slice(filterToken.length).trimStart();
      const stripped = rest.replace(/^[-–—:|]\s*/u, "").trim();
      return stripped || undefined;
    }
  }
  return undefined;
}

// Three-state return: undefined = no specialRunMap match (caller falls through to the
// other resolution branches), null = matched but rejected by requireRunNumber, object = matched.
function resolveSpecialRunMapMatch(
  specialRunCell: string | undefined,
  runNumberCell: string | undefined,
  config: GoogleSheetsConfig,
): { kennelTag: string; runNumber: number | undefined } | null | undefined {
  if (!specialRunCell || !config.kennelTagRules.specialRunMap) return undefined;
  const mapped = new Map(Object.entries(config.kennelTagRules.specialRunMap)).get(specialRunCell);
  if (!mapped) return undefined;
  const runNumber = runNumberCell ? Number.parseInt(runNumberCell, 10) || undefined : undefined;
  if (runNumber === undefined && config.requireRunNumber) return null;
  return { kennelTag: mapped, runNumber };
}

/** Resolve kennel tag and run number from a sheet row. Returns null if the row should be skipped. */
function resolveKennelTagFromSheetRow(
  row: string[],
  config: GoogleSheetsConfig,
): { kennelTag: string; runNumber: number | undefined } | null {
  const runNumberCell = cellByOptionalIndex(row, config.columns.runNumber);
  const specialRunCell = cellByOptionalIndex(row, config.columns.specialRun);

  const specialMatch = resolveSpecialRunMapMatch(specialRunCell, runNumberCell, config);
  if (specialMatch !== undefined) return specialMatch;

  if (specialRunCell && /^\d+$/.test(specialRunCell) && config.kennelTagRules.numericSpecialTag) {
    return {
      kennelTag: config.kennelTagRules.numericSpecialTag,
      runNumber: Number.parseInt(specialRunCell, 10),
    };
  }
  if (runNumberCell && /^\d+$/.test(runNumberCell)) {
    return {
      kennelTag: config.kennelTagRules.default,
      runNumber: Number.parseInt(runNumberCell, 10),
    };
  }
  // Either the runNumber column is unconfigured, or it's configured but the
  // cell is empty / non-numeric. In both cases the date column has already
  // validated the row upstream in processRows, so emit with the default
  // kennelTag and an undefined runNumber rather than dropping the row.
  // (#1625) Empty-# rows like MASS H3's 5th Birthday (#1639) and MFMH3's
  // 12-of-13 unnumbered rows (#1657) used to fall through here and get
  // silently filtered.
  if (config.requireRunNumber) return null;
  return { kennelTag: config.kennelTagRules.default, runNumber: undefined };
}

/** A "GPS" label directly in front of a decimal coordinate pair. */
const GPS_LABEL_RE = /\bGPS\s*:?\s*(?=-?\d{1,3}\.\d{3,},)/gi;

/**
 * Resolve location/locationStreet/locationUrl from sheet row + config.
 *
 * Encapsulates the three-field bundle: a city-shorthand-filtered `location`
 * (col `columns.location`), an independent `locationStreet` (col
 * `columns.address` — optional, #1579), and a maps query built from whichever
 * fragment is most specific (combined venue+street > street alone > venue
 * alone). Extracted from `buildEventFromSheetRow` to keep that function under
 * Sonar's cognitive-complexity threshold.
 */
function resolveLocationFields(
  row: string[],
  config: GoogleSheetsConfig,
): { location: string | null | undefined; locationStreet: string | null | undefined; locationUrl: string | undefined } {
  const locationIdx = config.columns.location;
  // A configured-but-blank location cell emits an explicit `null` (clear stale
  // venue) rather than `undefined` (preserve): a row that loses its venue
  // between scrapes must scrub the canonical `locationName`, not inherit the
  // previous value (#2237). An UNCONFIGURED column stays `undefined` so a
  // sibling source can still enrich it (#1579).
  let location = locationIdx == null
    ? undefined
    : (stripPlaceholder(row[locationIdx]) ?? stripPlaceholder(cellByOptionalIndex(row, config.columns.locationFallback)) ?? null);
  // Drop all-lowercase single-token "city shorthand" values (e.g. "sheperdstown")
  // that aren't real venue names. This is a "don't use as venue but don't clear"
  // signal, so leave it `undefined` (preserve) — the merge pipeline still has the
  // kennel's region/country bias for geocoding. See #893.
  if (location && isCityShorthand(location)) location = undefined;
  // Summit types "GPS: <lat>, <lng>" after the venue. The pipeline removes the
  // coordinates and would leave the label behind (#3950).
  location &&= location.replace(GPS_LABEL_RE, "");
  const addressIdx = config.columns.address;
  const locationStreet = addressIdx == null
    ? undefined
    : (stripPlaceholder(row[addressIdx]) ?? null);
  const mapsQuery = location && locationStreet
    ? `${location}, ${locationStreet}`
    : (locationStreet || location);
  return {
    location,
    locationStreet,
    locationUrl: mapsQuery ? mapsUrl(mapsQuery) : undefined,
  };
}

/** The `hares` cell, or who hares in their place (see `standInHare`). */
function resolvePrimaryHare(row: string[], config: GoogleSheetsConfig): string | undefined {
  const signedUp = stripPlaceholder(row[config.columns.hares]);
  const rule = config.standInHare;
  if (!rule) return signedUp;
  const { unlessRemark } = rule;
  const standsIn = !unlessRemark
    || !row[unlessRemark.column]?.trim().toLowerCase().startsWith(unlessRemark.startsWith.toLowerCase());
  const standIn = standsIn ? stripPlaceholder(row[rule.column]) : undefined;
  return standIn ?? (signedUp === rule.clubName ? undefined : signedUp);
}

/** Resolve the merged hares string for a sheet row. The hares column is always
 *  configured, so a blank/placeholder cell yields an explicit `null` (clear),
 *  never `undefined` — a row that loses its hares must scrub the stale canonical
 *  `haresText`, not inherit the neighbouring row's value (#2237). */
function resolveHares(row: string[], config: GoogleSheetsConfig): string | null {
  const primaryHare = resolvePrimaryHare(row, config);
  const extraHareCols = config.columns.extraHares ?? [];
  if (extraHareCols.length === 0) return primaryHare ?? null;
  const all = [primaryHare, ...extraHareCols.map((idx) => stripPlaceholder(row[idx]))]
    .filter((h): h is string => Boolean(h));
  if (all.length === 0) return null;
  // Deterministic sort so column-order changes don't churn fingerprints.
  all.sort((a, b) => a.localeCompare(b));
  return all.join(" / ");
}

/** Resolve the description for a sheet row. Tri-state: an unconfigured column →
 *  `undefined` (preserve existing); a configured-but-blank cell → `null` (clear
 *  the stale canonical value, #2237); otherwise the trimmed cell capped at 2000
 *  chars. */
function resolveDescription(row: string[], config: GoogleSheetsConfig): string | null | undefined {
  if (config.columns.description == null) return undefined;
  const writeUp = row[config.columns.description]?.trim();
  if (!writeUp) return null;
  return writeUp.substring(0, 2000) || null;
}

/** On-after venue for a row; tri-state like `resolveDescription` (see `columns.onAfter`). */
function resolveOnAfter(row: string[], config: GoogleSheetsConfig): string | null | undefined {
  const idx = config.columns.onAfter;
  if (idx == null) return undefined;
  return cleanOnAfterText(row[idx]) ?? null;
}

/** "A-A", "A to B", "a-a prime", "A-Aish": a cell that starts with a trail type. */
const SHEET_TRAIL_TYPE_RE = /^A\s*(?:-|–|to|2)\s*[A-Z]/i;
/** A yes/no answer in a "Special Event?" cell, not a theme. */
const YES_NO_ANSWER_RE = /^(?:yes|no|nope|nah|n\/a)\b/i;

/** Trail type for a row; tri-state like `resolveDescription` (see `columns.trailType`). */
function resolveTrailType(row: string[], config: GoogleSheetsConfig): string | null | undefined {
  const idx = config.columns.trailType;
  if (idx == null) return undefined;
  const value = row[idx]?.trim().replaceAll(/\s+/g, " ");
  return value && SHEET_TRAIL_TYPE_RE.test(value) ? value : null;
}

/** Hash cash for a row; tri-state like `resolveDescription` (see `columns.cost`). */
function resolveCost(row: string[], config: GoogleSheetsConfig): string | null | undefined {
  const idx = config.columns.cost;
  if (idx == null) return undefined;
  const value = stripPlaceholder(row[idx]);
  if (!value) return null;
  // Only a plain amount ("7", "$7"): the column also holds chat ("5 is fine", "put 5 on it").
  const amount = value.startsWith("$") ? value.slice(1).trim() : value;
  return isPlainAmount(amount) ? `$${amount}` : null;
}

/** "7", "10", "7.50": 1–3 digits, optionally a dot and 2 digits. */
function isPlainAmount(text: string): boolean {
  const parts = text.split(".");
  if (parts.length > 2 || !/^\d{1,3}$/.test(parts[0])) return false;
  return parts.length === 1 || /^\d{2}$/.test(parts[1]);
}

/** A theme title for a row (see `columns.theme`). */
function resolveTheme(row: string[], config: GoogleSheetsConfig): string | undefined {
  const idx = config.columns.theme;
  if (idx == null) return undefined;
  const value = stripPlaceholder(row[idx]?.replaceAll(/\s+/g, " "));
  return value && !YES_NO_ANSWER_RE.test(value) ? value : undefined;
}

/** Moon name for a row of the full-moon kennel only (see `columns.moonName`). */
function resolveMoonName(row: string[], config: GoogleSheetsConfig, kennelTag: string): string | undefined {
  const idx = config.columns.moonName;
  const moonKennel = config.kennelTagRules.numericSpecialTag;
  if (idx == null || !moonKennel || kennelTag !== moonKennel) return undefined;
  return extractMoonName(row[idx]) ?? undefined;
}

/** Drop the optional columns whose header, in this tab, isn't one the source
 *  config vouches for (see `GoogleSheetsConfig.columnHeaders`). */
function guardColumnsByHeader(config: GoogleSheetsConfig, header: string[]): GoogleSheetsConfig {
  const guards = config.columnHeaders;
  if (!guards) return config;
  const columns = { ...config.columns };
  for (const key of Object.keys(guards) as GuardedColumn[]) {
    const idx = columns[key];
    const accepted = guards[key];
    if (idx != null && accepted?.length && !headerMatches(header[idx], accepted)) columns[key] = undefined;
  }
  return { ...config, columns };
}

/** Build a RawEventData from a sheet row. Returns null if the row should be skipped.
 *
 * `eventLabel` (#1624) is surfaced by `processRows` when the Group cell matched
 * via host-prefix mode (see `extractEventLabelFromCell`). Passed in rather than
 * recomputed here so the helper doesn't need to know about `groupFilterSet`.
 * Tri-state: `undefined` = preserve existing, `null` = explicit clear (used
 * when a groupFilter-owned row reverts from "MH3 - Birthday" to "MH3"),
 * string = overwrite.
 */
export function buildEventFromSheetRow(
  row: string[],
  config: GoogleSheetsConfig,
  sourceUrl: string,
  dateStr: string,
  eventLabel?: string | null,
): RawEventData | null {
  const resolved = resolveKennelTagFromSheetRow(row, config);
  if (!resolved) return null;

  const hares = resolveHares(row, config);

  const { location, locationStreet, locationUrl } = resolveLocationFields(row, config);
  let title = config.columns.title != null ? stripPlaceholder(row[config.columns.title]) : undefined;

  if (title && INSTRUCTION_TITLE_RE.test(title)) {
    title = undefined;
  }

  // One column for number and name: the number is not also the title.
  if (resolved.runNumber !== undefined && config.columns.title === config.columns.runNumber) {
    title = undefined;
  }

  if (!title) title = resolveTheme(row, config);
  if (isUnplannedRow(config.skipUnplannedRows, { runNumber: resolved.runNumber, hares, title })) return null;

  // Synthesize "Run #<N> w/ <hares>" when opted in and no title cell (#1973).
  // Takes precedence over defaultTitle; no-op when the row lacks a run number.
  if (!title && config.runHareTitle) {
    title = buildRunHareTitle(resolved.runNumber, hares);
  }

  // Apply defaultTitle fallback when title is empty
  if (!title && config.defaultTitle) {
    title = resolved.runNumber
      ? `${config.defaultTitle} #${resolved.runNumber}`
      : config.defaultTitle;
  }

  const description = resolveDescription(row, config);
  const onAfter = resolveOnAfter(row, config);
  // #923: prefer an explicit startTime cell when configured, fall back to
  // day-of-week inference. Cell may be "HH:MM", "H:MM am/pm", or empty/TBD.
  const startTimeCell = config.columns.startTime == null ? undefined : row[config.columns.startTime];
  const startTime = parseSheetStartTimeCell(startTimeCell) ?? inferStartTime(dateStr, config.startTimeRules);

  return {
    date: dateStr,
    kennelTags: [resolved.kennelTag],
    runNumber: resolved.runNumber,
    title,
    description,
    eventLabel,
    onAfter,
    hares,
    location,
    locationStreet,
    locationUrl,
    startTime,
    sourceUrl,
    ...optionalField("trailType", resolveTrailType(row, config)),
    ...optionalField("cost", resolveCost(row, config)),
  };
}

/** "Row 3" or "Row 3 in tab "2026"" for parse errors. */
function rowLabel(rowIdx: number, section: string | undefined): string {
  return section ? `Row ${rowIdx} in tab "${section}"` : `Row ${rowIdx}`;
}

/** Whether `skipUnplannedRows` drops a row that carries none of the fields it asks for. */
function isUnplannedRow(
  rule: GoogleSheetsConfig["skipUnplannedRows"],
  fields: Record<UnplannedRowField, unknown>,
): boolean {
  if (!rule) return false;
  const required: UnplannedRowField[] = rule === true ? ["runNumber", "hares"] : rule;
  return required.every((field) => fields[field] === undefined || fields[field] === null || fields[field] === "");
}

/** `{ [key]: value }`, or nothing for `undefined`, so an unconfigured column leaves the key out (and the fingerprint as it was). */
function optionalField<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>);
}

/**
 * Clear the run number of each row whose (kennel, run number) an earlier-dated row
 * already carries (see `dropRepeatedRunNumbers`).
 */
export function dropRepeatedRunNumbers(events: RawEventData[]): void {
  const firstDate = new Map<string, string>();
  for (const ev of [...events].sort((a, b) => a.date.localeCompare(b.date))) {
    if (ev.runNumber == null) continue;
    const key = `${ev.kennelTags[0] ?? ""}|${ev.runNumber}`;
    const first = firstDate.get(key);
    if (first === undefined) firstDate.set(key, ev.date);
    else if (first < ev.date) ev.runNumber = undefined;
  }
}

/**
 * Find the rows where the sheet disagrees with itself, to leave them out of the
 * on-after / moon-title rollout. A new `onAfter` value or moon title re-fingerprints
 * a row and re-merges it, and rows the sheet numbers two ways (Summit's season tabs
 * repeat each other's first runs, one number apart) shuffle dates and run numbers
 * when that happens. A row is held back, and keeps its current fingerprint, when its
 * (kennel, run number) sits on two different dates, or when two tabs both emit its
 * (kennel, date). A double-header inside one tab is untouched.
 *
 * Temporary shield. The cause is in merge's same-sourceUrl date-correction probe,
 * which moves a canonical event when it sees its run number on another date and
 * never checks whether the same batch lists that run on both. Delete this (and
 * `tabOf`) once that probe skips such runs, as `reconcile.findMovedRuns` already does.
 */
function findSeamRows(events: RawEventData[], tabOf: ReadonlyMap<RawEventData, string>): Set<RawEventData> {
  const kennel = (ev: RawEventData) => ev.kennelTags[0] ?? "";
  const seams = [
    { groups: Map.groupBy(events, (ev) => `${kennel(ev)}|${ev.date}`), spread: (ev: RawEventData) => tabOf.get(ev) },
    {
      groups: Map.groupBy(events.filter((ev) => ev.runNumber != null), (ev) => `${kennel(ev)}|${ev.runNumber}`),
      spread: (ev: RawEventData) => ev.date,
    },
  ];
  const held = new Set<RawEventData>();
  for (const { groups, spread } of seams) {
    for (const group of groups.values()) {
      if (new Set(group.map(spread)).size >= 2) group.forEach((ev) => held.add(ev));
    }
  }
  return held;
}

/**
 * Apply the on-after / moon-title rollout to one fetch's events, minus the rows it
 * must leave on their current fingerprint: seam rows (see `findSeamRows`) and, when a
 * tab failed to fetch, every row, since the missing tab hides its seams.
 */
function applyRollout(
  config: GoogleSheetsConfig,
  events: RawEventData[],
  moons: ReadonlyMap<RawEventData, string>,
  tabOf: ReadonlyMap<RawEventData, string>,
  fetchIncomplete: boolean,
): void {
  if (config.columns.onAfter == null && config.columns.moonName == null) return;
  const held = fetchIncomplete ? new Set(events) : findSeamRows(events, tabOf);
  for (const ev of events) {
    if (held.has(ev)) {
      ev.onAfter = undefined;
      continue;
    }
    const moon = moons.get(ev);
    if (moon) ev.title = moon;
  }
}

/** Per-fetch context for `processRows`. Bundled to keep the method arity
 *  below the Sonar S107 limit (max 7 params) while still threading the
 *  pre-normalized `groupFilterSet` through per-tab calls. */
interface ProcessRowsCtx {
  sourceUrl: string;
  minISO: string;
  maxISO: string;
  today: Date;
  groupFilterSet: Set<string> | null;
  /** Tab name for diagnostic labels — omitted for single-CSV fetches. */
  section?: string;
}

/** Google Sheets CSV adapter. Fetches published spreadsheet tabs as CSV and parses config-driven column mappings. */
export class GoogleSheetsAdapter implements SourceAdapter {
  type = "GOOGLE_SHEETS" as const;

  async fetch(
    source: Source,
    options?: { days?: number },
  ): Promise<ScrapeResult> {
    let config: GoogleSheetsConfig;
    try {
      config = validateSourceConfig<GoogleSheetsConfig>(
        source.config, "GoogleSheetsAdapter", { sheetId: "string", columns: "object", kennelTagRules: "object" },
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : "Invalid source config";
      return { events: [], errors: [message], errorDetails: { fetch: [{ message }] } };
    }
    // Fail loud rather than silently leak sibling-kennel rows: a `groupFilter`
    // without a `columns.group` mapping cannot possibly filter anything, so the
    // shared-multi-kennel-sheet pattern (#1542) would silently regress into the
    // original cross-kennel conflation. Reject the scrape so the misconfig
    // surfaces as an alert instead of as dirty data.
    if (config.groupFilter != null && config.columns.group === undefined) {
      const message = "groupFilter configured without columns.group — cannot route rows; fix the source config";
      return { events: [], errors: [message], errorDetails: { fetch: [{ message }] } };
    }

    const days = options?.days ?? 90;
    const now = new Date();
    const minDate = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    const maxDate = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
    const minISO = minDate.toISOString().slice(0, 10);
    const maxISO = maxDate.toISOString().slice(0, 10);

    // ── Direct CSV URL mode — skip tab discovery (and the API key check).
    // Published-to-web `/pub?output=csv` URLs don't require an API key. ──
    if (config.csvUrl) {
      return this.fetchDirectCsv(config, source.url, minISO, maxISO, now);
    }

    const apiKey = process.env.GOOGLE_CALENDAR_API_KEY;
    if (!apiKey) {
      return {
        events: [],
        errors: ["Missing GOOGLE_CALENDAR_API_KEY environment variable"],
        errorDetails: { fetch: [{ message: "Missing GOOGLE_CALENDAR_API_KEY environment variable" }] },
      };
    }

    const events: RawEventData[] = [];
    const errors: string[] = [];
    const errorDetails: ErrorDetails = {};
    const tabsProcessed: string[] = [];
    const rowsPerTab: Record<string, number> = {};
    let sampleRows: string[][] | undefined;
    // Materialize the group filter once per fetch — `processRows` runs per
    // tab and would otherwise re-normalize on every iteration. (#1542)
    const groupFilterSet = normalizeGroupFilter(config.groupFilter);

    // Step 1: Discover tabs via Sheets API (or use explicit tabs/gid from config)
    let tabs: SheetTab[];
    if (config.tabs && config.tabs.length > 0) {
      tabs = config.tabs.map((name) => ({ name, gid: config.gid }));
    } else if (config.gid != null) {
      // Explicit gid — single tab, no discovery needed
      tabs = [{ name: "", gid: config.gid }];
    } else {
      const discovery = await discoverSheetTabs(config.sheetId, apiKey);
      if (discovery.error) {
        return {
          events: [],
          errors: [discovery.error.message],
          errorDetails: { fetch: [{ url: discovery.error.url, status: discovery.error.status, message: discovery.error.message }] },
        };
      }
      tabs = config.exportTabs ? discovery.tabs : discovery.tabs.map(({ name }) => ({ name }));
    }

    // Step 2: Process each tab (newest first, stop when all events are too old)
    const seenKeys = new Set<string>();
    const tabOf = new Map<RawEventData, string>();
    const moons = new Map<RawEventData, string>();
    for (const { name: tabName, gid } of tabs) {
      let csvText: string;
      const csvUrl = gid != null
        ? `https://docs.google.com/spreadsheets/d/${config.sheetId}/export?format=csv&gid=${gid}`
        : `https://docs.google.com/spreadsheets/d/${config.sheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tabName)}`;
      const csvController = new AbortController();
      const csvTimeout = setTimeout(() => csvController.abort(), 15_000);
      try {
        const csvRes = await safeFetch(csvUrl, { signal: csvController.signal });
        if (!csvRes.ok) {
          const message = `Failed to fetch tab "${tabName}": ${csvRes.status}`;
          errors.push(message);
          errorDetails.fetch = [...(errorDetails.fetch ?? []), { url: csvUrl, status: csvRes.status, message }];
          continue;
        }
        csvText = await csvRes.text();
      } catch (err) {
        const message = `Error fetching tab "${tabName}": ${err}`;
        errors.push(message);
        errorDetails.fetch = [...(errorDetails.fetch ?? []), { url: csvUrl, message: String(err) }];
        continue;
      } finally {
        clearTimeout(csvTimeout);
      }

      tabsProcessed.push(tabName);
      const rows = parseCSV(csvText);
      if (config.skipRows) {
        rows.splice(0, config.skipRows);
      }
      rowsPerTab[tabName] = rows.length;
      if (rows.length === 0) continue;

      if (sampleRows === undefined) {
        sampleRows = rows.slice(0, 10);
      }

      const processed = this.processRows(rows, config, { sourceUrl: source.url, minISO, maxISO, today: now, groupFilterSet, section: tabName });
      // Tabs are processed newest-first. Season tabs often overlap: Summit H3
      // left stale copies of the new season's first runs at the bottom of the
      // previous tab (#2332), and emitting both made the older copy's fields
      // bleed into the canonical event. A row already emitted by a newer tab
      // (same kennel + date + run number) wins; same-tab duplicates are kept.
      const tabKeys = new Set<string>();
      for (const ev of processed.events) {
        const key = sheetEventKey(ev);
        if (seenKeys.has(key)) continue;
        tabKeys.add(key);
        events.push(ev);
        tabOf.set(ev, tabName);
        const moon = processed.moons.get(ev);
        if (moon) moons.set(ev, moon);
      }
      for (const key of tabKeys) seenKeys.add(key);
      errors.push(...processed.errors);
      if (processed.parseErrors.length > 0) {
        errorDetails.parse = [...(errorDetails.parse ?? []), ...processed.parseErrors];
      }

      if (!processed.hasEventsInWindow && events.length > 0) {
        break;
      }
    }

    if (config.nextRunCell) {
      const url = `https://docs.google.com/spreadsheets/d/${config.sheetId}/export?format=csv`;
      try {
        await this.addNextRun(url, config, source.url, minISO, maxISO, events);
      } catch (err) {
        const message = `"Next run" block: ${err instanceof Error ? err.message : String(err)}`;
        errors.push(message);
        errorDetails.fetch = [...(errorDetails.fetch ?? []), { url, message }];
      }
    }

    applyRollout(config, events, moons, tabOf, Boolean(errorDetails.fetch?.length));
    if (config.dropRepeatedRunNumbers) dropRepeatedRunNumbers(events);

    const hasErrorDetails = hasAnyErrors(errorDetails);

    return {
      events,
      errors,
      errorDetails: hasErrorDetails ? errorDetails : undefined,
      diagnosticContext: {
        tabsDiscovered: tabs.map((tab) => tab.name),
        tabsProcessed,
        rowsPerTab,
      },
      sampleRows,
    };
  }

  /** Put the first tab's "Next run" in `events`, in place of the row for that day or that run (`nextRunCell`). */
  private async addNextRun(
    url: string, config: GoogleSheetsConfig, sourceUrl: string, minISO: string, maxISO: string, events: RawEventData[],
  ): Promise<void> {
    const res = await safeFetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const next = parseNextRunCell(parseCSV(await res.text()));
    if (!next) throw new Error("no run found");
    if (next.date < minISO || next.date > maxISO) return;
    // The sheet can give two runs one number (2863 on 1 and 7 January), so the hare has to agree too.
    const isNext = (event: RawEventData) => event.date === next.date
      || (event.runNumber === next.runNumber && !!next.hares && event.hares === next.hares);
    const listed = events.find((event) => event.date === next.date);
    const others = events.filter((event) => !isNext(event));
    const base = { date: next.date, kennelTags: [config.kennelTagRules.default], sourceUrl };
    const merged = overlayKnownFields(listed ?? base, next);
    if (next.hares === null) merged.hares = null;
    events.splice(0, events.length, merged, ...others);
  }

  /** Process parsed CSV rows into events, returning results + parse errors.
   * `ctx.today` is the reference timestamp for year-less date inference; pass
   * a single value per fetch so a scrape spanning midnight resolves all rows
   * against the same anchor. `ctx.groupFilterSet` is materialized once by the
   * caller (per fetch, not per tab) so multi-tab scrapes don't re-normalize
   * the filter on every tab. (#1542) */
  private processRows(
    rows: string[][],
    sourceConfig: GoogleSheetsConfig,
    ctx: ProcessRowsCtx,
  ): {
    events: RawEventData[];
    /** Moon name of each full-moon row whose Notes names one (see `columns.moonName`). */
    moons: Map<RawEventData, string>;
    errors: string[];
    parseErrors: ParseError[];
    hasEventsInWindow: boolean;
  } {
    const { sourceUrl, minISO, maxISO, today, groupFilterSet, section } = ctx;
    // Row 0 is this tab's header: it decides which optional columns the tab has.
    const config = guardColumnsByHeader(sourceConfig, rows[0]);
    const events: RawEventData[] = [];
    const moons = new Map<RawEventData, string>();
    const errors: string[] = [];
    const parseErrors: ParseError[] = [];
    let hasEventsInWindow = false;
    const yearlessDates = config.yearlessWeekday === undefined
      ? undefined
      : resolveYearlessDates(rows, config.columns.date, config.yearlessWeekday, today);

    for (let rowIdx = 1; rowIdx < rows.length; rowIdx++) {
      const row = rows[rowIdx];
      try {
        const dateCell = row[config.columns.date]?.trim();
        if (!dateCell) continue;

        const yearless = yearlessDates?.get(rowIdx);
        const dateStr = yearless === undefined ? parseDate(dateCell, today, { dayFirst: config.dayFirst }) : yearless;
        if (!dateStr) {
          // A year-less cell off the run weekday is a typo or a changed schedule: report
          // it as a parse error (which does not fail the scrape) rather than drop it unseen.
          if (yearless === null) {
            parseErrors.push({
              row: rowIdx,
              section,
              error: `Date "${dateCell}" does not fall on weekday ${config.yearlessWeekday}`,
              rawText: rowLabel(rowIdx, section),
            });
          }
          continue;
        }

        if (dateStr < minISO || dateStr > maxISO) continue;
        hasEventsInWindow = true;

        // Group-column routing: skip rows belonging to a sibling kennel on a
        // shared sheet (#1542). Empty cells are ambiguous and skipped rather
        // than silently leaking into the configured kennel. Host-kennel cells
        // with free-form sub-labels (e.g. "MH3 - Birthday") stay attributed
        // via cellMatchesFilter's prefix relaxation (#1592).
        let eventLabel: string | null | undefined;
        if (groupFilterSet && config.columns.group !== undefined) {
          const groupCell = row[config.columns.group];
          if (!cellMatchesFilter(groupCell, groupFilterSet)) continue;
          // #1624 — surface the trailing portion of a host-prefix match (e.g.
          // "MH3 - Bayern Nash Hash" → "Bayern Nash Hash") as the event badge
          // label. Returns undefined on whole-token equality matches.
          //
          // For matched groupFilter rows, the adapter OWNS this field: a row
          // that drops its host-prefix suffix between scrapes (e.g.
          // "MH3 - Birthday" → "MH3") must explicit-clear the stale label,
          // otherwise the canonical Event keeps the old badge indefinitely
          // (Codex P2 review on #1721). Convert undefined → null so the merge
          // pipeline writes `eventLabel = null` rather than preserving the
          // stale value.
          eventLabel = extractEventLabelFromCell(groupCell, groupFilterSet) ?? null;
        }

        const event = buildEventFromSheetRow(row, config, sourceUrl, dateStr, eventLabel);
        if (event) {
          events.push(event);
          const moon = resolveMoonName(row, config, event.kennelTags[0]);
          if (moon) moons.set(event, moon);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const label = rowLabel(rowIdx, section);
        errors.push(`${label}: ${message}`);
        parseErrors.push({
          row: rowIdx,
          section,
          error: message,
          rawText: `${label}`.slice(0, 2000),
        });
      }
    }

    return { events, moons, errors, parseErrors, hasEventsInWindow };
  }

  /** Fetch from a direct CSV URL, bypassing tab discovery entirely. */
  private async fetchDirectCsv(
    config: GoogleSheetsConfig,
    sourceUrl: string,
    minISO: string,
    maxISO: string,
    today: Date,
  ): Promise<ScrapeResult> {
    const events: RawEventData[] = [];
    const errors: string[] = [];

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    let csvText: string;
    try {
      const res = await safeFetch(config.csvUrl!, { signal: controller.signal });
      if (!res.ok) {
        const message = `Failed to fetch CSV URL: ${res.status}`;
        return { events: [], errors: [message], errorDetails: { fetch: [{ url: config.csvUrl, status: res.status, message }] } };
      }
      csvText = await res.text();
    } catch (err) {
      const message = `Error fetching CSV URL: ${err}`;
      return { events: [], errors: [message], errorDetails: { fetch: [{ url: config.csvUrl, message: String(err) }] } };
    } finally {
      clearTimeout(timeout);
    }

    const rows = parseCSV(csvText);
    if (config.skipRows) {
      rows.splice(0, config.skipRows);
    }
    if (rows.length === 0) {
      return { events: [], errors: [] };
    }

    const sampleRows = rows.slice(0, 10);
    const groupFilterSet = normalizeGroupFilter(config.groupFilter);

    const processed = this.processRows(rows, config, { sourceUrl, minISO, maxISO, today, groupFilterSet });
    events.push(...processed.events);
    applyRollout(config, events, processed.moons, new Map(), false);
    if (config.dropRepeatedRunNumbers) dropRepeatedRunNumbers(events);
    errors.push(...processed.errors);
    const errorDetails: ErrorDetails = {};
    if (processed.parseErrors.length > 0) {
      errorDetails.parse = processed.parseErrors;
    }

    const hasErrs = hasAnyErrors(errorDetails);

    return {
      events,
      errors,
      errorDetails: hasErrs ? errorDetails : undefined,
      diagnosticContext: { csvUrl: config.csvUrl },
      sampleRows,
    };
  }
}
