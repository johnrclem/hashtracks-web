import type { CancelledRun, RawEventData } from "./types";

/**
 * Report a row the source marks cancelled (`ScrapeResult.cancelledRuns`).
 * Build `row` as if the run were on, so its values match the stored event.
 * Set `ownPage` only when `row.sourceUrl` belongs to this run alone and the
 * source never changes it.
 */
export function toCancelledRun(
  row: Pick<RawEventData, "date" | "kennelTags" | "startTime" | "runNumber" | "title" | "sourceUrl">,
  { ownPage }: { ownPage: boolean },
): CancelledRun {
  const { date, kennelTags, startTime, runNumber, title, sourceUrl } = row;
  return { date, kennelTags, startTime, runNumber, title, ...(ownPage && sourceUrl && { sourceUrl }) };
}
