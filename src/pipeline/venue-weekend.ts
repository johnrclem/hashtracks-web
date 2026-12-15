/**
 * Venue-weekend campout end-date heuristic — shared across the merge
 * pipeline and individual adapters (refs #1560).
 *
 * Originally lived in `src/adapters/hashrego/parser.ts` (PR #1637) where
 * it ran during Hash Rego parse-time. Lifted here in PR H so:
 *   1. It runs on every canonical Event description in `mergePipeline`,
 *      regardless of source adapter. The audit (#1718) found 4 non-Hash-
 *      Rego events (Hollyweird HapPy Hour, RIH3 Analversary, KWH3 1993,
 *      Oregon HHH Spring) with Friday:/Saturday:/Sunday: section labels
 *      that the adapter never knew to interpret as a date range.
 *   2. The Hash Rego adapter continues to call it directly so its
 *      RawEventData.endDate reflects the same value the merge pipeline
 *      would compute — keeping the existing per-day kennel-attribution
 *      branch in `splitToRawEvents` informed when the heuristic fires.
 *
 * Trigger criteria (ALL required):
 *   1. The title OR description contains `camp(out)|weekend|retreat|rendezvous`.
 *   2. The description mentions ≥ 2 DISTINCT weekday names.
 *   3. At least one of them is a later day of the event.
 *
 * The result is the latest such day, at most MAX_FORWARD_OFFSET days after the
 * start. Descriptions also name weekdays that aren't days of the event (rego
 * deadlines, the holiday after a Sunday run, last week's trail), so:
 *   - A weekday followed by a date counts only when the date is that day:
 *     "Regos close on Wednesday, 5/13/26" is no day of a May 16 event.
 *   - Saturday and Sunday count when the event starts Thursday to Saturday.
 *   - Any other day counts only when the text spells it out: with its date, in a
 *     range over the start day ("Friday to Monday"), or day by day
 *     ("Saturday: … Sunday: … Monday: …").
 *   - Nothing below an "Upcoming Events and Announcements" heading counts: those
 *     are other events' days (EWH3 #1547, #3693).
 *
 * It stays a guess. A one-evening event that says "weekend" and mentions
 * Sunday's trail still ends on Sunday, and a weekend with "Brunch Sunday. Back
 * to work Monday." on Monday. An adapter that knows better sends `endDate`
 * itself ("" for a single day), and merge then skips this.
 *
 * Returns the inclusive last day (`YYYY-MM-DD`). Returns `null` when
 * criteria aren't met.
 */

const VENUE_WEEKEND_TRIGGER_RE = /\b(?:camp\s?out|weekend|retreat|rendezvous)\b/i;

/**
 * Broad 3–9 letter token matcher. We then filter against the explicit
 * weekday allow-list `WEEKDAY_NAMES_SET` below. The split (broad regex
 * + Set lookup) keeps regex complexity under Sonar's S5843 threshold —
 * the alternation-heavy original form scored ~24.
 */
const WEEKDAY_NAME_RE = /\b([A-Za-z]{3,9})\b/g;

/**
 * Allow-list of every form `detectVenueWeekendEndDate` accepts. Lowercase
 * for case-insensitive matching without a global `i` flag. "Tues" and
 * "Thurs" are common 4–5 letter abbreviations in hashing descriptions.
 */
const WEEKDAY_NAMES_SET: ReadonlySet<string> = new Set([
  "sun", "sunday",
  "mon", "monday",
  "tue", "tues", "tuesday",
  "wed", "wednesday",
  "thu", "thurs", "thursday",
  "fri", "friday",
  "sat", "saturday",
]);

/**
 * Short forms that are also words: "sun protection", "c'mon", "across the Mon".
 * They count only when capitalised and not right after "the" or an apostrophe, so
 * "Sun screen provided." still reads as Sunday.
 */
const AMBIGUOUS_SHORT_FORMS: ReadonlySet<string> = new Set(["sun", "mon", "wed", "sat"]);

/** Indexed 0=Sun, 6=Sat — matches `Date.getUTCDay()`. */
const WEEKDAY_PREFIXES: ReadonlyArray<string> = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/**
 * Cap the forward-wrap on each mentioned weekday's offset. Without this,
 * a description naming a "Thursday prelube" on a Friday-start campout
 * (`(Thu - Fri + 7) % 7 = 6`) would inflate endDate to NEXT Thursday
 * instead of the actual Sunday (Codex P1 on PR #1637). 4 days is the
 * practical ceiling for hashing-weekend lengths — Thu→Mon, Fri→Tue.
 * Anything beyond is treated as a backward reference, not an end-of-
 * range signal. Multi-week events need the explicit
 * `MM/DD ... to MM/DD` format (Strategy 1 in the Hash Rego parser).
 */
const MAX_FORWARD_OFFSET = 4;

const SUNDAY = 0;
const THURSDAY = 4;
const SATURDAY = 6;

const MONTH_NAMES: ReadonlyArray<string> = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];
const ORDINAL_SUFFIXES: ReadonlySet<string> = new Set(["st", "nd", "rd", "th"]);

/** What can stand between a weekday and its date: "Saturday (the 5th", "Sunday – May 31". */
const DATE_LEAD_INS: ReadonlySet<string> = new Set([",", ".", ":", "(", "-", "–", "—", "the"]);
/** How much text after a weekday to read: ", September 4, 2026 to September 6, 2026". */
const DATE_LOOKAHEAD = 48;

const RANGE_WORDS: ReadonlySet<string> = new Set([
  "-", "–", "—", "to", "thru", "through", "til", "till", "until",
]);
const LIST_WORDS: ReadonlySet<string> = new Set([",", "&", "and"]);
/** What follows a number that is a time: "May 13, 6 pm", "May 13 - 6:30". */
const TIME_MARKS: ReadonlySet<string> = new Set([":", "am", "pm", "a", "p"]);
/** Longest text between the two ends of a range: "Fri 7pm - Mon". */
const MAX_RANGE_GAP = 24;

/** A date as written: no month for "Friday the 5th". */
interface WrittenDate {
  month?: number;
  day: number;
}

interface WeekdayMention {
  dow: number;
  /** Days from the start date to the next such weekday, 0 to 6. */
  offset: number;
  /** Whether the date written after it is that day. Undefined when there is none. */
  dateAgrees?: boolean;
  start: number;
  end: number;
}

/** Words, numbers and single signs, without the * and _ of bold text. */
function toTokens(text: string): string[] {
  return text.toLowerCase().match(/[a-z]+|\d+|[^\s*_]/g) ?? [];
}

/** Day or month number, or undefined when the token isn't one. */
function smallNumber(token: string | undefined): number | undefined {
  const n = Number(token);
  return n >= 1 && n <= 31 ? n : undefined;
}

/** 1 to 12 for a month name or its short form ("Sept"). */
function monthNumber(token: string | undefined): number | undefined {
  if (!token || token.length < 3) return undefined;
  const index = MONTH_NAMES.findIndex((name) => name.startsWith(token));
  return index < 0 ? undefined : index + 1;
}

/**
 * Read the date `tokens` open with, and how many tokens it takes. "5/6" can be
 * month or day first, so it gives both readings.
 */
function readDate(tokens: string[]): { dates: WrittenDate[]; length: number } | null {
  const month = monthNumber(tokens[0]);
  if (month) {
    const skip = tokens[1] === "." ? 2 : 1;
    const day = smallNumber(tokens[skip]);
    return day ? { dates: [{ month, day }], length: skip + 1 } : null;
  }

  const first = smallNumber(tokens[0]);
  if (!first) return null;
  if (tokens[1] === "/") {
    const second = smallNumber(tokens[2]);
    return second
      ? { dates: [{ month: first, day: second }, { month: second, day: first }], length: 3 }
      : null;
  }

  const isOrdinal = ORDINAL_SUFFIXES.has(tokens[1]);
  let next = isOrdinal || tokens[1] === "." ? 2 : 1;
  if (tokens[next] === "of") next++;
  const trailingMonth = monthNumber(tokens[next]);
  if (trailingMonth) return { dates: [{ month: trailingMonth, day: first }], length: next + 1 };
  return isOrdinal ? { dates: [{ day: first }], length: 2 } : null;
}

function isYear(token: string | undefined): boolean {
  return token?.length === 4 && Number(token) > 0;
}

/** Whether `rest`, the text after a date, goes on to another: "June 5-7", "June 5, 6 & 7". */
function hasMoreDates(rest: string[]): boolean {
  let next = ORDINAL_SUFFIXES.has(rest[0]) ? 1 : 0;
  // The year, in "June 5, 2026 to June 7, 2026" or "6/5/26 - 6/7/26".
  if (rest[next] === "/" || isYear(rest[next + 1])) next += 2;
  else if (isYear(rest[next])) next++;

  if (!RANGE_WORDS.has(rest[next]) && !LIST_WORDS.has(rest[next])) return false;
  const other = rest.slice(next + 1);
  return readDate(other) !== null || (smallNumber(other[0]) !== undefined && !TIME_MARKS.has(other[1]));
}

/**
 * Whether the date right after a weekday is `expected`. Undefined when there is
 * none, or when it can't tell: in "Fri-Sun, June 5-7" the 5th isn't the Sunday,
 * and in "Sunday: 2nd trail" the 2nd isn't a date.
 */
function dateAfterAgrees(textAfter: string, expected: Date): boolean | undefined {
  const tokens = toTokens(textAfter);
  const start = tokens.findIndex((token) => !DATE_LEAD_INS.has(token));
  if (start < 0) return undefined;
  const written = readDate(tokens.slice(start));
  if (!written) return undefined;
  const agrees = written.dates.some(
    ({ month, day }) =>
      day === expected.getUTCDate() && (month === undefined || month === expected.getUTCMonth() + 1),
  );
  if (agrees) return true;
  const isDate = written.dates[0].month !== undefined || tokens[start - 1] === "the";
  return isDate && !hasMoreDates(tokens.slice(start + written.length)) ? false : undefined;
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

/** Whether an ambiguous short form is written as a word: "the sun", "C'Mon". */
function isOrdinaryWord(word: string, textBefore: string): boolean {
  if (!AMBIGUOUS_SHORT_FORMS.has(word.toLowerCase())) return false;
  const isCapitalised = /^[A-Z]/.test(word);
  const before = textBefore.toLowerCase();
  return !isCapitalised || before === "the " || before.endsWith("'") || before.endsWith("’");
}

function findWeekdayMentions(description: string, startDate: Date): WeekdayMention[] {
  const mentions: WeekdayMention[] = [];
  for (const match of description.matchAll(WEEKDAY_NAME_RE)) {
    const word = match[1];
    const start = match.index;
    const end = start + word.length;
    if (!WEEKDAY_NAMES_SET.has(word.toLowerCase())) continue;
    if (isOrdinaryWord(word, description.slice(Math.max(0, start - 4), start))) continue;

    const dow = WEEKDAY_PREFIXES.indexOf(word.slice(0, 3).toLowerCase());
    const offset = (dow - startDate.getUTCDay() + 7) % 7;
    const textAfter = description.slice(end, end + DATE_LOOKAHEAD);
    // "Sat. June 6" is one date, "… through Sunday. May 20 is the last day" isn't.
    const endsSentence = textAfter.startsWith(".") && word.toLowerCase().endsWith("day");
    const dateAgrees = endsSentence
      ? undefined
      : dateAfterAgrees(textAfter, addDays(startDate, offset));
    mentions.push({ dow, offset, dateAgrees, start, end });
  }
  return mentions;
}

/** Whether `mention` closes a range that covers the start day: "Friday to Monday". */
function endsRange(
  previous: WeekdayMention | undefined,
  mention: WeekdayMention,
  description: string,
): boolean {
  if (!previous) return false;
  const coversStart = previous.offset === 0 || previous.offset > MAX_FORWARD_OFFSET;
  const gap = description.slice(previous.end, mention.start);
  if (!coversStart || gap.length > MAX_RANGE_GAP) return false;
  return RANGE_WORDS.has(toTokens(gap).at(-1) ?? "");
}

/**
 * Whether the mentions up to `index` name each day from the start on, three or
 * more: "Sunday: … Monday: … Tuesday: …". Two could be a Sunday trail and the
 * Monday after it.
 */
function endsSchedule(mentions: WeekdayMention[], index: number): boolean {
  let expected = mentions[index].offset;
  if (expected < 2) return false;
  for (let i = index - 1; i >= 0; i--) {
    if (mentions[i].offset === expected) continue;
    expected--;
    if (mentions[i].offset !== expected) return false;
    if (expected === 0) return true;
  }
  return false;
}

/** Days from the start to the event's last day, 0 when the text names no later one. */
function lastDayOffset(mentions: WeekdayMention[], description: string, startDow: number): number {
  const startsOnWeekend = startDow >= THURSDAY && startDow <= SATURDAY;
  let last = 0;
  // Offset of the previous mention when it counted as a later day of the event.
  let previousDay: number | undefined;
  for (const [i, mention] of mentions.entries()) {
    const { dow, offset, dateAgrees } = mention;
    const isPossible = offset > 0 && offset <= MAX_FORWARD_OFFSET && dateAgrees !== false;
    const isWeekendDay = startsOnWeekend && (dow === SUNDAY || dow === SATURDAY);
    const followsDayBefore = previousDay === offset - 1;
    const isSpelledOut =
      dateAgrees ||
      followsDayBefore ||
      endsSchedule(mentions, i) ||
      endsRange(mentions[i - 1], mention, description);
    previousDay = isPossible && (isWeekendDay || isSpelledOut) ? offset : undefined;
    last = Math.max(last, previousDay ?? 0);
  }
  return last;
}

const OTHER_EVENTS_QUALIFIERS: ReadonlySet<string> = new Set(["upcoming", "upcumming", "future", "other"]);
const OTHER_EVENTS_NOUNS: ReadonlySet<string> = new Set(["event", "events", "trails", "runs", "hashes"]);
const ANNOUNCEMENT_WORDS: ReadonlySet<string> = new Set(["announcement", "announcements"]);

/** Whether a line is only a heading for other events: "**Upcoming Events and Announcements!**". */
function isOtherEventsHeading(line: string): boolean {
  const words: string[] = line.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const has = (set: ReadonlySet<string>) => words.some((word) => set.has(word));
  return (
    words.every(
      (word) =>
        word === "and" || OTHER_EVENTS_QUALIFIERS.has(word) || OTHER_EVENTS_NOUNS.has(word) || ANNOUNCEMENT_WORDS.has(word),
    ) &&
    (has(ANNOUNCEMENT_WORDS) || (has(OTHER_EVENTS_QUALIFIERS) && has(OTHER_EVENTS_NOUNS)))
  );
}

/** The text above the first such heading, or all of it when nothing stands above one. */
function withoutOtherEvents(description: string): string {
  const lines = description.split("\n");
  const heading = lines.findIndex(isOtherEventsHeading);
  const own = heading < 0 ? "" : lines.slice(0, heading).join("\n");
  return own.trim() ? own : description;
}

export function detectVenueWeekendEndDate(
  fullDescription: string,
  title: string,
  startDateStr: string,
): string | null {
  const description = withoutOtherEvents(fullDescription);
  if (!VENUE_WEEKEND_TRIGGER_RE.test(title) && !VENUE_WEEKEND_TRIGGER_RE.test(description)) {
    return null;
  }

  // Anchor in UTC noon so the offset arithmetic doesn't slip across a
  // DST boundary (matches the project's UTC-noon date convention from
  // CLAUDE.md §F.4).
  const startDate = new Date(`${startDateStr}T12:00:00Z`);
  if (Number.isNaN(startDate.getTime())) return null;

  const mentions = findWeekdayMentions(description, startDate);
  if (new Set(mentions.map((m) => m.dow)).size < 2) return null;

  const last = lastDayOffset(mentions, description, startDate.getUTCDay());
  return last === 0 ? null : addDays(startDate, last).toISOString().split("T")[0];
}
