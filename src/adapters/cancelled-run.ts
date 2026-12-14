import type { CancelledRun } from "./types";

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
