import { toIsoDateString } from "@/lib/date";
import type { CancelledRun } from "@/adapters/types";

/** The canonical Event fields {@link findCancelledRuns} compares. */
export interface StoredRun {
  id: string;
  kennelId: string;
  date: Date;
  sourceUrl: string | null;
  startTime: string | null;
  title: string | null;
  runNumber: number | null;
}

/** A run the source marks cancelled, with the kennel its tag resolved to. */
export type ResolvedCancelledRun = CancelledRun & { kennelId: string | null };

/** Both sides state a value, and it is the same one. */
function agrees<T>(a: T | null | undefined, b: T | null | undefined): boolean {
  return a != null && a === b;
}

/** Both sides state a value, and the values differ. */
function contradicts<T>(a: T | null | undefined, b: T | null | undefined): boolean {
  return a != null && b != null && a !== b;
}

/**
 * The one event in `missing` that is `run`, or undefined when none is or it is
 * unclear which. The date alone never decides it: a kennel can hold two runs a
 * day. In order:
 * 1. the run's own page, in any kennel: a calendar entry retitled "Cancelled"
 *    no longer matches its kennel pattern;
 * 2. its run number in the same kennel, even under another page: the stored
 *    page can be another source's;
 * 3. start time, then title, as long as no more specific field disagrees.
 * After the page, two hits at one step go on to the next: a title can tell apart
 * two runs at the same start time.
 */
function findStoredRun(
  run: ResolvedCancelledRun,
  missing: readonly StoredRun[],
): StoredRun | undefined {
  const sameDay = missing.filter((e) => toIsoDateString(e.date) === run.date);
  const onPage = run.sourceUrl ? sameDay.filter((e) => e.sourceUrl === run.sourceUrl) : [];
  if (onPage.length > 0) return onPage.length === 1 ? onPage[0] : undefined;

  const peers = sameDay.filter((e) =>
    e.kennelId === run.kennelId
    && !contradicts(e.runNumber, run.runNumber));
  const samePage = peers.filter((e) => !contradicts(e.sourceUrl, run.sourceUrl));
  const tiers = [
    peers.filter((e) => agrees(e.runNumber, run.runNumber)),
    samePage.filter((e) => agrees(e.startTime, run.startTime)),
    samePage.filter((e) => agrees(e.title, run.title) && !contradicts(e.startTime, run.startTime)),
  ];
  return tiers.find((hits) => hits.length === 1)?.[0];
}

/**
 * IDs of the `missing` events (stored, but not in this scrape's rows) that the
 * source itself marks cancelled.
 *
 * Pass only missing events: a run listed again under a new page or time is
 * live, whatever the old entry says.
 */
export function findCancelledRuns(
  cancelled: readonly ResolvedCancelledRun[],
  missing: readonly StoredRun[],
): Set<string> {
  const ids = new Set<string>();
  for (const run of cancelled) {
    const stored = findStoredRun(run, missing);
    if (stored) ids.add(stored.id);
  }
  return ids;
}
