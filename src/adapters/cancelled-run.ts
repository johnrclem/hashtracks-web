import type { CancelledRun } from "./types";

/**
 * Report a row the source marks cancelled (`ScrapeResult.cancelledRuns`).
 * Build `row` as if the run were on, so its values match the stored event.
 * For `ownPage`, see {@link CancelledRun.sourceUrl}.
 */
export function toCancelledRun(row: CancelledRun, { ownPage }: { ownPage: boolean }): CancelledRun {
  const { date, kennelTags, startTime, runNumber, title, sourceUrl } = row;
  return { date, kennelTags, startTime, runNumber, title, ...(ownPage && sourceUrl && { sourceUrl }) };
}
