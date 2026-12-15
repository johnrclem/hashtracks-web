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

/** A title that calls the run off. "CANCELLED/POSTPONED" is a postponed run, so it doesn't. */
export function isCalledOff(title: string): boolean {
  return isCancellationNotice(title) && !/postponed/i.test(title);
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

/**
 * Take the rows whose title calls the run off out of `rows`, all read as if
 * every run were on. For `ownPage`, see {@link CancelledRun.sourceUrl}.
 */
export function splitCalledOff(
  rows: readonly RawEventData[],
  { ownPage }: { ownPage: boolean },
): { events: RawEventData[]; cancelledRuns: CancelledRun[] } {
  const events: RawEventData[] = [];
  const cancelledRuns: CancelledRun[] = [];
  for (const row of rows) {
    if (row.title && isCalledOff(row.title)) cancelledRuns.push(toCancelledRun(row, { ownPage }));
    else events.push(row);
  }
  return { events, cancelledRuns };
}
