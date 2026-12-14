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
 * 2. run number, then start time, then title, in the same kennel, as long as
 *    no more specific field disagrees.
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
    && !contradicts(e.sourceUrl, run.sourceUrl)
    && !contradicts(e.runNumber, run.runNumber));
  const tiers = [
    peers.filter((e) => agrees(e.runNumber, run.runNumber)),
    peers.filter((e) => agrees(e.startTime, run.startTime)),
    peers.filter((e) => agrees(e.title, run.title) && !contradicts(e.startTime, run.startTime)),
  ];
  return tiers.find((hits) => hits.length === 1)?.[0];
}

/**
 * IDs of the `missing` events (stored, but not in this scrape's rows) that the
 * source itself marks cancelled. That is evidence of removal for those runs
 * alone, so reconcile may cancel them when the scrape lists no other upcoming
 * run, or no run at all.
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
