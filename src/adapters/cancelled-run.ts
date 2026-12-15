import type { CancelledRun, RawEventData } from "./types";

const OPENS_CANCELLED_RE = /^\W*cancell?ed\b/i;
const CANCELLED_NOTE_RE = /^\W*cancell?ed(?:\W*$|\W+(?:due|owing|because)\b)/i;

/**
 * A hareline row with "CANCELLED" typed over one of its cells. The word must
 * open one of the `values` (run, hare, venue). In `notes` it must stand alone or
 * give its reason ("CANCELLED due to snow"): prose there can mention something
 * else that was cancelled.
 */
export function isMarkedCancelled(values: readonly string[], notes: readonly string[]): boolean {
  return values.some((v) => OPENS_CANCELLED_RE.test(v)) || notes.some((n) => CANCELLED_NOTE_RE.test(n));
}

// #3280 / #3291 — a cancellation marker, not prose that mentions one. The word
// must open or close the summary, or sit next to a delimiter:
// "Canceled - SCH4 Hash", "SCH4 Hash Canceled", "RCH3 (CANCELED)",
// "*CANCELLED* BAH3 #2012", "CANCLED: Third Saturday Hash". A cancel word inside
// a sentence ("Daily Wire Is Canceled because…", "the cancelled one") is kept.
// `cance?l+e?d` also covers the "CANCLED" typo.
const CANCEL_WORD = "cance?l+e?d";
const CANCEL_DELIM = String.raw`[-–—:|()[\]*!#/,]`;
const CANCEL_MARKER_RE = new RegExp(
  String.raw`(?:^|${CANCEL_DELIM})\s*${CANCEL_WORD}\b|\b${CANCEL_WORD}\s*(?:$|${CANCEL_DELIM})`,
  "i",
);
/** A description that says nothing but "Cancelled" (#3291 Cherry City). */
const CANCEL_ONLY_DESCRIPTION_RE = new RegExp(String.raw`^[\W_]*${CANCEL_WORD}[\W_]*$`, "i");

// "never cancelled!", "not canceled", "no longer cancelled", "(rescheduled,
// previously cancelled)", "UN-CANCELLED": the run is on.
const NEGATED_CANCEL_RE = new RegExp(
  String.raw`\b(?:(?:not|never|no\s+longer|isn'?t|wasn'?t|previously|formerly|originally)\s+|un-)${CANCEL_WORD}\b`,
  "i",
);

/** True when a calendar entry or post is a notice that the run is cancelled. */
export function isCancellationNotice(summary: string, rawDescription?: string): boolean {
  if (NEGATED_CANCEL_RE.test(summary)) return false;
  if (CANCEL_MARKER_RE.test(summary)) return true;
  return !!rawDescription && CANCEL_ONLY_DESCRIPTION_RE.test(rawDescription.trim());
}

/** Words that can name the run right before "cancelled": "Red Dress Run CANCELLED", "GSH3 CANCELLED". */
const RUN_WORD_RE = /^(?:hash|run|trail|event|hhh|\w*h[3-7])$/i;
const CANCEL_WORD_RE = new RegExp(`^${CANCEL_WORD}$`, "i");
const REASON_RE = /^(?:due|because|owing)$/i;
const MOVED_RE = /postponed|reschedul|\bmake-?up\b|\bmoved\b|\bnew date\b/i;
const STILL_ON_RE = /\b(?:back|still) on\b|\bas planned\b|\bnow\b|\binstead\b/i;
const WEEKDAY_RE = /(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/gi;

/** "CANCELLED - moved to Friday", "Friday - CANCELLED, Saturday - on". */
function mayBeOn(title: string): boolean {
  return MOVED_RE.test(title) || STILL_ON_RE.test(title) || (title.match(WEEKDAY_RE) ?? []).length > 1;
}

/**
 * "CANCELLED", "#1294 cancelled due to weather". The phrase that `opens` the title
 * may also name the run ("DWH hash is CANCELLED"). Further on, such a phrase tends
 * to mean part of the event: "Hash #900 - short trail cancelled".
 */
function saysRunIsOff(phrase: string, opens: boolean): boolean {
  const words = phrase.split(/\s+/).filter(Boolean);
  const at = words.findIndex((w) => CANCEL_WORD_RE.test(w));
  if (at < 0 || (at + 1 < words.length && !REASON_RE.test(words[at + 1]))) return false;
  const before = words.slice(0, at);
  if (/^is$/i.test(before.at(-1) ?? "")) before.pop();
  if (/^#?\d+$/.test(before.at(-1) ?? "")) before.pop();
  return before.length === 0 || (opens && RUN_WORD_RE.test(before.at(-1) ?? ""));
}

/**
 * True when a run's title calls the whole run off. Reconcile cancels the run on
 * this, so when in doubt it says no, and the run stays published under that title.
 * A phrase of the title has to say it of the run ("COGS - CANCELLED - see home
 * page"), not of the camping, the shuttle or one day of a weekend, and nothing may
 * say that the run has moved or is still on.
 */
export function isCalledOff(title: string): boolean {
  if (mayBeOn(title)) return false;
  return title
    .replaceAll(/-{2,}/g, " - ")
    .split(/[^\p{L}\p{N}#'’&/?\s-]+|\s-|-\s/u)
    .filter((phrase) => phrase.trim())
    .some((phrase, i) => saysRunIsOff(phrase, i === 0));
}

/** Mark a row whose title calls the run off; see {@link RawEventData.calledOff}. */
export function flagCalledOff(row: RawEventData): RawEventData {
  return row.title && isCalledOff(row.title) ? { ...row, calledOff: true } : row;
}

/**
 * Report a row the source marks cancelled (`ScrapeResult.cancelledRuns`).
 * Build `row` as if the run were on, so its values match the stored event.
 * For `ownPage`, see {@link CancelledRun.sourceUrl}; for `onlyRunThatDay`, the
 * field of that name.
 */
export function toCancelledRun(
  row: CancelledRun,
  { ownPage, onlyRunThatDay }: { ownPage: boolean; onlyRunThatDay?: true },
): CancelledRun {
  const { date, kennelTags, startTime, runNumber, title, sourceUrl } = row;
  return {
    date, kennelTags, startTime, runNumber, title,
    ...(ownPage && sourceUrl && { sourceUrl }),
    ...(onlyRunThatDay && { onlyRunThatDay }),
  };
}
