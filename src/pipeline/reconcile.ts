import { prisma } from "@/lib/db";
import { MS_PER_DAY } from "@/adapters/utils";
import { parseUtcNoonDate, toIsoDateString } from "@/lib/date";
import type { CancelledRun, RawEventData } from "@/adapters/types";
import { findCancelledRuns } from "./cancelled-runs";
import { resolveKennelTag } from "./kennel-resolver";
import { SAME_SOURCE_URL_DEDUP_WINDOW_DAYS } from "./merge";

/** Result of stale-event reconciliation after a successful scrape. */
export interface ReconcileResult {
  /** Number of sole-source events marked CANCELLED. */
  cancelled: number;
  /** IDs of the cancelled Event records. */
  cancelledEventIds: string[];
  /** Number of CONFIRMED events examined as reconciliation candidates. */
  candidatesExamined: number;
  /** Number of orphaned events preserved because they have other sources. */
  multiSourcePreserved: number;
  /**
   * Number of past-dated orphaned events preserved because this scrape did not
   * reach back to their date for their kennel (see {@link isPastOutsideCoverage}).
   * Persistently high values on a source mean its fetch drops past runs.
   */
  pastOutsideCoverage: number;
  /**
   * Number of events this pass would have cancelled but kept, because the
   * scrape listed no upcoming run for their kennel (see
   * {@link hasNoUpcomingCoverage}). Non-zero on scrape after scrape means
   * either the source's upcoming list no longer parses, or it really is empty
   * and these runs were called off.
   */
  keptNoUpcomingRow: number;
  /**
   * Number of past runs this pass kept although the scrape dropped them,
   * because an earlier scrape listed them after their day (see
   * {@link wasListedAfterItsDay}). Present only when non-zero. The breaker reads
   * the last completed pass's count to tell newly dropped runs from old ones.
   */
  keptPastListed?: number;
  /**
   * Sorted IDs of the kennels with a `keptNoUpcomingRow` event that is still
   * upcoming. Health alerts on these. A kept run that has gone by is counted
   * above but not here: it was probably held, so there is nothing to cancel.
   */
  keptUpcomingKennels: string[];
  /**
   * Sorted IDs of the kennels this scrape listed an upcoming run for: the only
   * evidence that a kennel's upcoming list works, so what clears that alert.
   */
  upcomingListedKennels: string[];
  /**
   * Number of orphaned events this scrape lists on another date (see
   * {@link findMovedRuns}). Present only when non-zero.
   */
  movedRuns?: number;
  /**
   * Number of missing events the source itself marks cancelled (see
   * {@link findCancelledRuns}). Present only when non-zero.
   */
  markedCancelled?: number;
  /**
   * Sorted IDs of those events. Another source backing one of them reads this
   * list from the scrape's log on its next pass (see {@link markedCancelledIn}).
   */
  markedCancelledEventIds?: string[];
  /**
   * Sorted IDs of the events after today that this source listed before, this scrape covers but
   * doesn't list, and another source keeps on. Absent when the source dropped more than
   * {@link MASS_CANCEL_MIN} such runs, shared or not. That source reads the list from the scrape's log on its next pass.
   */
  droppedEventIds?: string[];
  /**
   * Number of missing events no other source shields any more, because every
   * other source backing them marked them cancelled or stopped listing them in its
   * latest finished scrape (see {@link sourcesThatCancelledToo}). Present only when non-zero.
   */
  cancelledElsewhere?: number;
  /** Number of kennels actually in reconciliation scope. */
  kennelsInScope: number;
  /** Total number of kennels linked to this source (for partial-scrape detection). */
  totalLinkedKennels: number;
  /**
   * Kennel IDs excluded from cancellation decisions because at least one
   * scraped row for that kennel had an unparseable date. Non-empty values are
   * a degraded-state signal — operators should investigate persistent entries
   * since stale CONFIRMED events in these kennels will not be cancelled until
   * the upstream adapter emits valid dates again.
   */
  kennelsSuppressedForBadDate: string[];
  /**
   * Set when the mass-cancel circuit breaker refused to apply this pass's
   * cancellations (see `shouldBlockMassCancel`). `cancelled` is 0 in that
   * case; `wouldCancel` is how many sole-source events went missing, including
   * the `keptNoUpcomingRow` ones. Absent when the breaker did not trip.
   */
  massCancelBlocked?: {
    wouldCancel: number;
    /** In-window CONFIRMED candidates backed by this source (the breaker's denominator). */
    candidatesExamined: number;
  };
}

/** Options for {@link reconcileStaleEvents}. */
export interface ReconcileOptions {
  /**
   * Apply cancellations even when they trip the mass-cancel circuit breaker,
   * when the scrape listed no upcoming run for the kennel
   * ({@link hasNoUpcomingCoverage}), or when a past run was dropped after it was
   * held ({@link wasListedAfterItsDay}). Operator escape hatch for a genuine
   * removal (e.g. a kennel cancelled its season); scheduled scrapes never set
   * it. Past runs outside the scrape's coverage stay protected.
   */
  allowMassCancel?: boolean;
  /**
   * Keep a past run the source stopped listing only after it was held
   * ({@link wasListedAfterItsDay}). Set for every source people post to; a
   * STATIC_SCHEDULE only projects dates, so its listing proves nothing.
   */
  keepPastListed?: boolean;
  /**
   * Runs the source itself marks cancelled (`ScrapeResult.cancelledRuns`).
   * Each is evidence for that one run, so {@link hasNoUpcomingCoverage} doesn't
   * keep it. When the scrape listed no runs at all, the pass looks at these
   * runs and nothing else, unless `allowMassCancel` is set.
   */
  cancelledRuns?: readonly CancelledRun[];
  /**
   * `MergeResult.calledOffRuns`: the events merge stored this scrape's `calledOff`
   * rows on, with the row's date. Like `cancelledRuns`, but the rows are in
   * `scrapedEvents`, where they count as coverage and don't keep a run on.
   */
  calledOffRuns?: ReadonlyMap<string, string>;
  /**
   * `MergeResult.listedRuns`: the events merge stored this scrape's rows that are
   * on. Merge's choice, not the URL / start time / title cascade below, decides
   * which event a row belongs to; an event with a row on its own date is listed.
   */
  listedRuns?: ReadonlyMap<string, readonly string[]>;
}

/** Cancellations at or below this count never trip the breaker. */
export const MASS_CANCEL_MIN = 10;
/** Fraction of in-window CONFIRMED candidates above which a pass is blocked. */
export const MASS_CANCEL_FRACTION = 0.3;

/** One (event, source) backing row for an orphaned event. */
export interface EventBacking {
  eventId: string | null;
  sourceId: string;
  source: { enabled: boolean; replacedById: string | null };
}

/**
 * Orphaned events another source shields from cancellation by `sourceId`:
 * - an enabled source's row always shields;
 * - a disabled source's row shields only a run `sourceId` never reported, so a
 *   partial secondary can't cancel a paused primary's runs during an outage;
 * - a disabled source that `sourceId` replaced (`Source.replacedById`) shields
 *   nothing for the events in `upcomingInCoverage`, the upcoming runs inside
 *   this scrape's coverage: the replacement has listed that date range and the
 *   run isn't there. Elsewhere it counts as disabled. Past runs it recorded are
 *   real history even when the newer feed lacks them, a run beyond the
 *   replacement's furthest row may just not be posted there yet, and another
 *   source's coverage (a partial feed like Hash Rego) proves nothing about it.
 * - a source in `released` for an event shields nothing for it. Either the run
 *   moved and that source has reported it only on its new date since (see
 *   {@link findMovedRuns}), or that source marks the run cancelled too (see
 *   {@link sourcesThatCancelledToo}).
 */
export function protectedByOtherSources(
  sourceId: string,
  rows: EventBacking[],
  upcomingInCoverage: ReadonlySet<string> = new Set(),
  released: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
): Set<string> {
  const own = new Set<string>();
  const disabledOnly = new Set<string>();
  const shielded = new Set<string>();
  for (const { eventId, sourceId: rowSource, source } of rows) {
    if (!eventId) continue;
    if (rowSource === sourceId) own.add(eventId);
    else if (shieldsNothing(sourceId, eventId, rowSource, source, upcomingInCoverage, released)) continue;
    else if (source.enabled) shielded.add(eventId);
    else disabledOnly.add(eventId);
  }
  for (const id of disabledOnly) if (!own.has(id)) shielded.add(id);
  return shielded;
}

/**
 * True when another source's row can't shield its event from `sourceId`: the
 * source was retired for `sourceId` and the run is upcoming inside its
 * coverage, or the source is in `released` for the event.
 */
function shieldsNothing(
  sourceId: string,
  eventId: string,
  rowSource: string,
  source: EventBacking["source"],
  upcomingInCoverage: ReadonlySet<string>,
  released: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  const supersededHere =
    !source.enabled && source.replacedById === sourceId && upcomingInCoverage.has(eventId);
  return supersededHere || released.get(eventId)?.has(rowSource) === true;
}

/**
 * The reconcile result in a scrape log's `diagnosticContext`, or null when the
 * pass didn't run or was blocked by the mass-cancel breaker.
 */
function completedPass(diagnosticContext: unknown): Partial<ReconcileResult> | null {
  const pass = (diagnosticContext as { reconciliation?: Partial<ReconcileResult> } | null)?.reconciliation;
  return pass && !pass.massCancelBlocked ? pass : null;
}

/**
 * The event IDs a scrape's reconcile pass found marked cancelled, read from
 * its log's `diagnosticContext.reconciliation`. Empty when the pass didn't run
 * (failed, forced or empty scrape), found none, or was blocked by the
 * mass-cancel breaker: a blocked scrape looked broken, so its marks can't
 * count against another source's runs either.
 */
export function markedCancelledIn(diagnosticContext: unknown): string[] {
  return idList(completedPass(diagnosticContext)?.markedCancelledEventIds);
}

/** The same for `droppedEventIds`: upcoming runs the scrape covered but no longer listed. */
function droppedIn(diagnosticContext: unknown): string[] {
  return idList(completedPass(diagnosticContext)?.droppedEventIds);
}

function idList(ids: unknown): string[] {
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : [];
}

/**
 * For each event in `shielded`, the other sources whose latest finished scrape
 * marked it cancelled too. Each source reconciles alone, so when two sources
 * list a run and both cancel it, each one's RawEvent would keep it on for the
 * other. A source that marks the run cancelled no longer vouches for it. Nor does one
 * that stopped listing it, for a run in `dropped` (upcoming, covered and missing here
 * too): SFH3's page and calendar kept a deleted run on for each other (#4364).
 *
 * Only runs `sourceId` reported itself: a partial source must not cancel a run
 * it never listed on another source's word, nor on a paused source's last one.
 *
 * Only the latest finished log counts, reconciled or not (unlike the health
 * checks, which skip back to the last reconciled one): a source that has
 * listed the run as on since, or whose last scrape failed or skipped
 * reconcile, still shields it. A running scrape doesn't count, so when both
 * sources scrape at once the run is cancelled on the next pass. If that
 * running scrape lists the run again, merge restores the event on the
 * source's next scrape (`handleDuplicateFingerprint`).
 */
async function sourcesThatCancelledToo(
  sourceId: string,
  shielded: ReadonlySet<string>,
  backing: readonly EventBacking[],
  dropped: ReadonlySet<string>,
): Promise<Map<string, Set<string>>> {
  const own = new Set(backing.filter((b) => b.sourceId === sourceId).map((b) => b.eventId));
  const others = backing.filter((b) =>
    b.sourceId !== sourceId && b.eventId !== null && shielded.has(b.eventId) && own.has(b.eventId));
  const sources = [...new Set(others.map((b) => b.sourceId))];
  const logs = await Promise.all(sources.map((id) => prisma.scrapeLog.findFirst({
    where: { sourceId: id, status: { not: "RUNNING" } },
    orderBy: { startedAt: "desc" },
    select: { diagnosticContext: true },
  })));
  const marked = new Map(sources.map((id, i) => [id, new Set([
    ...markedCancelledIn(logs.at(i)?.diagnosticContext),
    ...droppedIn(logs.at(i)?.diagnosticContext).filter((eventId) => dropped.has(eventId)),
  ])]));
  const cancelledBy = new Map<string, Set<string>>();
  for (const { eventId, sourceId: other } of others) {
    if (eventId !== null && marked.get(other)?.has(eventId)) addTo(cancelledBy, eventId, other);
  }
  return cancelledBy;
}

/** Add `value` to the set at `key`, creating it. */
function addTo(map: Map<string, Set<string>>, key: string, value: string): void {
  const set = map.get(key);
  if (set) set.add(value);
  else map.set(key, new Set([value]));
}

/** How far a run may move for {@link findMovedRuns}: merge's date-correction window. */
const MOVED_RUN_WINDOW_MS = SAME_SOURCE_URL_DEDUP_WINDOW_DAYS * 86_400_000;
/** Rows a source wrote within this span of each other came from one scrape. */
const ONE_SCRAPE_MS = 60 * 60 * 1000;

/** The canonical Event fields {@link findMovedRuns} compares. */
export interface RunIdentity {
  id: string;
  kennelId: string;
  date: Date;
  sourceUrl: string | null;
  runNumber: number | null;
  eventLabel: string | null;
  parentEventId: string | null;
}

/**
 * Orphaned events this scrape lists on another date. A matched event in the
 * same kennel within 30 days carries the same run: the same sourceUrl,
 * runNumber and eventLabel, the identity merge's date correction uses. Two
 * more conditions keep distinct runs apart: every candidate in the kennel on
 * that page is this run (a fixed hareline or sheet URL serves every run),
 * and the two are not days of one series. `candidates` is every event the
 * pass examined. Returns orphan id → its new events' ids.
 *
 * Merge moves a run in place when it can. It can't when a lower-trust source
 * reports the move first (trust gate), when the old event is a day of a
 * series, or when the reporting source's rows carry no run number (the
 * event's run number came from another source). The new date then gets its
 * own event, and the old one used to stay CONFIRMED: every source that
 * reported it counted the others' RawEvents as protection.
 */
export function findMovedRuns(
  orphaned: readonly RunIdentity[],
  candidates: readonly RunIdentity[],
  matchedIds: ReadonlySet<string>,
): Map<string, string[]> {
  const pageUsers = new Map<string, RunIdentity[]>();
  for (const c of candidates) {
    if (!c.sourceUrl) continue;
    const key = `${c.kennelId}|${c.sourceUrl}`;
    const users = pageUsers.get(key);
    if (users) users.push(c);
    else pageUsers.set(key, [c]);
  }
  const orphanIds = new Set(orphaned.map((o) => o.id));
  const sameRun = (a: RunIdentity, b: RunIdentity) =>
    a.runNumber === b.runNumber && a.eventLabel === b.eventLabel;
  const moved = new Map<string, string[]>();
  for (const old of orphaned) {
    if (!old.sourceUrl || old.runNumber == null) continue;
    const users = pageUsers.get(`${old.kennelId}|${old.sourceUrl}`) ?? [];
    const newIds = users
      .filter((m) =>
        matchedIds.has(m.id)
        && sameRun(m, old)
        && m.date.getTime() !== old.date.getTime()
        && Math.abs(m.date.getTime() - old.date.getTime()) <= MOVED_RUN_WINDOW_MS
        && !(old.parentEventId && m.parentEventId === old.parentEventId))
      .map((m) => m.id);
    if (newIds.length === 0) continue;
    // Every event on the page is this run: its new events, or older copies
    // left by an earlier move.
    const ownPage = users.every((u) =>
      newIds.includes(u.id) || (orphanIds.has(u.id) && sameRun(u, old)));
    if (ownPage) moved.set(old.id, newIds);
  }
  return moved;
}

/** First and last scrape of one source's RawEvents on one event. */
interface BackingSpan {
  eventId: string | null;
  sourceId: string;
  _min: { scrapedAt: Date | null };
  _max: { scrapedAt: Date | null };
}

/**
 * For each moved run (from {@link findMovedRuns}), the sources that followed
 * it: their first RawEvent on a new event came from a later scrape than their
 * last one on the old event. A source that wrote both dates in one scrape, or
 * updated the old date after reporting the new one, may list both, so it
 * keeps protecting the old event.
 *
 * A RawEvent is written only when a source's row changes, so this can't see a
 * source that still lists the old date unchanged after adding the new one.
 * That needs one page carrying one run on two dates, which findMovedRuns'
 * own-page rule already makes rare, and merge restores the event on that
 * source's next scrape (`handleDuplicateFingerprint`).
 */
export function sourcesThatFollowedMove(
  moved: ReadonlyMap<string, readonly string[]>,
  spans: readonly BackingSpan[],
): Map<string, Set<string>> {
  const firstSeen = new Map<string, number>();
  for (const { eventId, sourceId, _min } of spans) {
    if (eventId && _min.scrapedAt) firstSeen.set(`${eventId}|${sourceId}`, _min.scrapedAt.getTime());
  }
  const followed = new Map<string, Set<string>>();
  for (const { eventId, sourceId, _max } of spans) {
    const newIds = eventId ? moved.get(eventId) : undefined;
    if (!eventId || !newIds || !_max.scrapedAt) continue;
    const lastOld = _max.scrapedAt.getTime();
    const reportedOnlyNew = newIds.some((newId) => {
      const firstNew = firstSeen.get(`${newId}|${sourceId}`);
      return firstNew !== undefined && firstNew - lastOld > ONE_SCRAPE_MS;
    });
    if (reportedOnlyNew) addTo(followed, eventId, sourceId);
  }
  return followed;
}

/**
 * Mass-cancel circuit breaker. A single reconcile pass that would cancel more
 * than {@link MASS_CANCEL_MIN} events AND more than
 * {@link MASS_CANCEL_FRACTION} of the in-window CONFIRMED candidates this source backs
 * is far more likely to be an adapter/config regression (an unanchored
 * biweekly RRULE flipping parity, a fetch that keeps one stray old row but
 * drops the runs after it, a half-rendered page) than a real mass removal — and a false cancellation is
 * user-visible damage. Blocking is cheap: stale events stay CONFIRMED until
 * an operator confirms (`allowMassCancel`) or the source recovers.
 */
export function shouldBlockMassCancel(
  wouldCancel: number,
  candidatesExamined: number,
): boolean {
  if (wouldCancel <= MASS_CANCEL_MIN) return false;
  return wouldCancel > candidatesExamined * MASS_CANCEL_FRACTION;
}

/**
 * True when `event` is past and the scrape has no row for its kennel dated on
 * or before it: the scrape no longer reaches back that far (upcoming-runs
 * pages, rolling iCal windows, logged-out Meetup), so the miss is not a
 * removal signal. Full-history feeds still cover their past and keep
 * reconciling it. `earliestScrapedByKennel`: kennelId → earliest YYYY-MM-DD.
 */
export function isPastOutsideCoverage(
  event: { kennelId: string; date: Date },
  earliestScrapedByKennel: ReadonlyMap<string, string>,
  now: Date,
): boolean {
  if (event.date >= now) return false;
  const earliest = earliestScrapedByKennel.get(event.kennelId);
  return earliest === undefined || earliest > toIsoDateString(event.date);
}

/**
 * True when the scrape listed no upcoming row for `event`'s kennel and `event`
 * falls after the last row it did list. The miss is then not a removal signal:
 * an adapter that reads an upcoming page and a history page still returns rows
 * when the upcoming page parses to nothing (#3134). One upcoming row is enough
 * to trust the list again. Rows dropped by `silentlySkipPatterns` don't count:
 * Amsterdam's "NO RUN TODAY" placeholder is misdated onto run day, and would
 * lift the guard for every later run.
 *
 * A row is upcoming until noon UTC on its date, the same line reconcile draws
 * for events. Past that, a row for today may be a run already held: at 16:00
 * UTC it is tomorrow in Seoul.
 *
 * Covers a run that has just gone by as well as upcoming ones. Otherwise a run
 * kept while it was upcoming would be cancelled the day after, before the
 * history page lists it. `latestScrapedByKennel`: kennelId → latest YYYY-MM-DD.
 */
export function hasNoUpcomingCoverage(
  event: { kennelId: string; date: Date },
  latestScrapedByKennel: ReadonlyMap<string, string>,
  now: Date,
): boolean {
  const latest = latestScrapedByKennel.get(event.kennelId);
  if (latest === undefined) return true;
  return !isUpcomingRow(latest, now) && latest < toIsoDateString(event.date);
}

/** Whether a scraped row dated `dateKey` (YYYY-MM-DD) is upcoming; see {@link hasNoUpcomingCoverage}. */
function isUpcomingRow(dateKey: string, now: Date): boolean {
  return parseUtcNoonDate(dateKey) >= now;
}

/** When `event`'s day is over everywhere west to Hawaii: 24 h after its UTC-noon date. */
const dayOver = (event: { date: Date }) => event.date.getTime() + MS_PER_DAY;

/**
 * True when a scrape listed `event` after its day was over
 * (`Event.listedAfterDayAt`). Dropping it later is tidying up, not calling it
 * off: deleting a repeating Google Calendar entry deletes the runs already held
 * with it (jHavelina and Dayton, Dec 2026). The stamp is compared with the
 * event's current date, because merge can move a run after it was stamped.
 */
export function wasListedAfterItsDay(event: { date: Date; listedAfterDayAt: Date | null }): boolean {
  return !!event.listedAfterDayAt && event.listedAfterDayAt.getTime() >= dayOver(event);
}

/** Stamp the runs this scrape lists after their day. Raw SQL, so `updatedAt` doesn't move. */
async function stampListedAfterDay(ids: string[], now: Date): Promise<void> {
  if (ids.length === 0) return;
  await prisma.$executeRaw`
    UPDATE "Event" SET "listedAfterDayAt" = ${now.toISOString()}::timestamp
    WHERE "id" = ANY(${ids}::text[])`;
}

/** How far apart a run without a number can be re-posted to correct its date. */
const REPOSTED_WINDOW_MS = 7 * MS_PER_DAY;

/** The canonical Event fields {@link isRelisted} compares. */
type RelistFields = Pick<RunIdentity, "kennelId" | "date" | "runNumber" | "eventLabel"> & {
  title: string | null;
  createdAt: Date;
};

/**
 * True when the scrape lists dropped run `old` as `listed`, another event of the
 * same kennel: the same run number within 30 days, or, without a number, the
 * same title within a week on an event first posted after its own day. The last
 * condition keeps weekly runs that share a title apart.
 */
export function isRelisted(old: RelistFields, listed: RelistFields): boolean {
  if (listed.kennelId !== old.kennelId) return false;
  const apart = Math.abs(listed.date.getTime() - old.date.getTime());
  if (old.runNumber != null && listed.runNumber != null) {
    return listed.runNumber === old.runNumber
      && listed.eventLabel === old.eventLabel
      && apart <= MOVED_RUN_WINDOW_MS;
  }
  return !!old.title
    && listed.title === old.title
    && apart <= REPOSTED_WINDOW_MS
    && listed.createdAt.getTime() >= dayOver(listed);
}

/**
 * True when `event` repeats `other`: the same number and title on a later date.
 * A kennel that types a run over a repeating calendar entry leaves it on every
 * later occurrence (Dayton #1653, on five dates).
 */
export function isCopyOf(event: RelistFields, other: RelistFields): boolean {
  return event.runNumber != null
    && other.kennelId === event.kennelId
    && other.runNumber === event.runNumber
    && other.eventLabel === event.eventLabel
    && other.title === event.title
    && other.date.getTime() < event.date.getTime();
}

/** How many held runs this source's last completed pass kept: the ones already missing. */
async function heldByLastPass(sourceId: string): Promise<number> {
  const logs = await prisma.scrapeLog.findMany({
    where: { sourceId, status: "SUCCESS" },
    orderBy: { startedAt: "desc" },
    take: 30,
    select: { diagnosticContext: true },
  });
  return logs.map((log) => completedPass(log.diagnosticContext)).find(Boolean)?.keptPastListed ?? 0;
}

const sortedUnique = (ids: string[]) => [...new Set(ids)].sort((a, b) => a.localeCompare(b));

/** Scraped rows bucketed for reconcile; see {@link bucketScrapedRows}. */
interface ScrapedBuckets {
  /** `kennelId:YYYY-MM-DD` → scraped rows for that slot, without the ones that call their run off. */
  scrapedBySlot: Map<string, RawEventData[]>;
  /** kennelId → earliest scraped YYYY-MM-DD (the kennel's past coverage). */
  earliestScrapedByKennel: Map<string, string>;
  /** kennelId → latest scraped YYYY-MM-DD. */
  latestScrapedByKennel: Map<string, string>;
  /** Kennels with at least one unparseable scraped date. */
  kennelsWithUnparseableDates: Set<string>;
}

/**
 * Bucket resolved scraped rows by (kennelId, date) slot and record each
 * kennel's earliest scraped date.
 *
 * When a scraped row has an unparseable date we suppress the whole kennel, not
 * just the row: dropping the row would leave its canonical orphaned and the
 * cancellation phase would flip it to CANCELLED — strictly worse than the
 * original slot-key mismatch this hardening prevents. A later successful
 * scrape will reconcile that kennel cleanly.
 */
export function bucketScrapedRows(
  scrapedEvents: RawEventData[],
  resolutions: readonly Awaited<ReturnType<typeof resolveKennelTag>>[],
  sourceId: string,
): ScrapedBuckets {
  const scrapedBySlot = new Map<string, RawEventData[]>();
  const earliestScrapedByKennel = new Map<string, string>();
  const latestScrapedByKennel = new Map<string, string>();
  const kennelsWithUnparseableDates = new Set<string>();
  for (const [i, event] of scrapedEvents.entries()) {
    const { kennelId, matched } = resolutions[i];
    if (!matched || !kennelId) continue;
    let dateKey: string;
    try {
      dateKey = toIsoDateString(event.date);
    } catch (err) {
      // Warn once per kennel; repeat warns on every bad row would spam logs
      // when one kennel has many malformed rows.
      if (!kennelsWithUnparseableDates.has(kennelId)) {
        console.warn(
          `[reconcile] suppressing cancellations for kennel=${kennelId} on source=${sourceId} due to unparseable date: ${String(err)}`,
        );
      }
      kennelsWithUnparseableDates.add(kennelId);
      continue;
    }
    const earliest = earliestScrapedByKennel.get(kennelId);
    if (earliest === undefined || dateKey < earliest) {
      earliestScrapedByKennel.set(kennelId, dateKey);
    }
    const latest = latestScrapedByKennel.get(kennelId);
    if (latest === undefined || dateKey > latest) {
      latestScrapedByKennel.set(kennelId, dateKey);
    }
    if (event.calledOff) continue;
    const key = `${kennelId}:${dateKey}`;
    const list = scrapedBySlot.get(key) ?? [];
    list.push(event);
    scrapedBySlot.set(key, list);
  }
  return {
    scrapedBySlot, earliestScrapedByKennel, latestScrapedByKennel, kennelsWithUnparseableDates,
  };
}

/** Resolve each cancelled run's primary kennel tag, as for a scraped row. */
async function resolveCancelledRuns(runs: readonly CancelledRun[], sourceId: string) {
  return Promise.all(runs.map(async (run) => {
    const { kennelId } = await resolveKennelTag(run.kennelTags.at(0) ?? "", sourceId);
    return { ...run, kennelId };
  }));
}

/**
 * After a successful scrape, detect canonical Events that are no longer
 * present in the source and mark them as CANCELLED.
 *
 * Only cancels events that:
 * - Fall within the scrape time window
 * - Belong to a kennel linked to this source
 * - Are currently CONFIRMED
 * - Have NO RawEvents from another enabled source, nor from a disabled one
 *   unless this source reported the run too; a source this one replaced
 *   protects no upcoming run inside this scrape's coverage, a source that
 *   followed a moved run to its new date no longer protects the old one, and
 *   a source whose latest scrape marked the run cancelled protects nothing
 *   (`protectedByOtherSources`, `findMovedRuns`, `sourcesThatCancelledToo`)
 * - Were not returned in the current scrape results, or only by a row that calls them off
 * - If past-dated, fall within the scrape's past coverage for their kennel
 *   (`isPastOutsideCoverage`); `upcomingOnly` skips the past side entirely
 * - Belong to a kennel the scrape listed an upcoming run for, or are dated on
 *   or before its last listed run (`hasNoUpcomingCoverage`), unless the scrape
 *   lists the run on another date (`findMovedRuns`) or the source marks it
 *   cancelled (`findCancelledRuns`, `options.calledOffRuns`)
 * - With `options.keepPastListed`: were never listed after their day
 *   (`wasListedAfterItsDay`), unless the source marks the run cancelled, lists a
 *   run that day, lists this one on another date (`isRelisted`), or left it as
 *   a copy of an earlier run (`isCopyOf`)
 *
 * A pass that would cancel too many events at once is blocked by the
 * mass-cancel circuit breaker (`shouldBlockMassCancel`).
 * `options.allowMassCancel` lifts the breaker and the last two conditions.
 */
export async function reconcileStaleEvents(
  sourceId: string,
  scrapedEvents: RawEventData[],
  days: number,
  scrapedKennelIds?: string[],
  upcomingOnly?: boolean,
  options?: ReconcileOptions,
): Promise<ReconcileResult> {
  // Resolve kennelId for every scraped event up front so we can bucket them by
  // (kennelId, date) slot below. Slot membership drives the orphan decision
  // after we query canonical candidates from the DB.
  const resolutions = await Promise.all(
    scrapedEvents.map((event) => resolveKennelTag(event.kennelTags[0], sourceId)),
  );
  const {
    scrapedBySlot, earliestScrapedByKennel, latestScrapedByKennel, kennelsWithUnparseableDates,
  } =
    bucketScrapedRows(scrapedEvents, resolutions, sourceId);

  const now = new Date();
  const emptyResult: ReconcileResult = {
    cancelled: 0, cancelledEventIds: [],
    candidatesExamined: 0, multiSourcePreserved: 0, pastOutsideCoverage: 0,
    keptNoUpcomingRow: 0, kennelsInScope: 0, totalLinkedKennels: 0,
    kennelsSuppressedForBadDate: [], keptUpcomingKennels: [],
    upcomingListedKennels: sortedUnique(
      [...latestScrapedByKennel].filter(([, latest]) => isUpcomingRow(latest, now)).map(([id]) => id),
    ),
  };

  // Get all kennel IDs linked to this source
  const sourceKennels = await prisma.sourceKennel.findMany({
    where: { sourceId },
    select: { kennelId: true },
  });
  const allLinkedKennelIds = sourceKennels.map((sk) => sk.kennelId);

  if (allLinkedKennelIds.length === 0) {
    return emptyResult;
  }

  // When scrapedKennelIds is provided, only reconcile events for kennels that were
  // actually in scope for the scrape. This prevents false cancellations when the
  // adapter only scrapes a subset of linked kennels (e.g., HASHREGO with partial
  // externalSlug coverage).
  let linkedKennelIds: string[];
  if (scrapedKennelIds) {
    const scrapedSet = new Set(scrapedKennelIds);
    linkedKennelIds = allLinkedKennelIds.filter((id) => scrapedSet.has(id));
  } else {
    linkedKennelIds = allLinkedKennelIds;
  }

  // Fail-safe: kennels with any unparseable scraped date are excluded from
  // cancellation decisions this run. See the scrapedBySlot loop above for rationale.
  // Intersect with linkedKennelIds (pre-mutation) so the reported set only
  // contains kennels that were actually in-scope for cancellation decisions —
  // otherwise a resolved-but-unlinked kennel would show up as "suppressed"
  // despite never being a reconcile candidate, adding noise for downstream alerts.
  const suppressedKennels = linkedKennelIds.filter((id) =>
    kennelsWithUnparseableDates.has(id),
  );
  if (suppressedKennels.length > 0) {
    linkedKennelIds = linkedKennelIds.filter(
      (id) => !kennelsWithUnparseableDates.has(id),
    );
  }

  if (linkedKennelIds.length === 0) {
    return {
      ...emptyResult,
      totalLinkedKennels: allLinkedKennelIds.length,
      kennelsSuppressedForBadDate: suppressedKennels,
    };
  }

  // `upcomingOnly` skips the past side entirely; still needed when a fetch
  // keeps one stray old row, which makes the gap after it look covered.
  const timeMin = upcomingOnly
    ? now
    : new Date(now.getTime() - days * 86_400_000);
  const timeMax = new Date(now.getTime() + days * 86_400_000);

  // Find CONFIRMED canonical events in the window for this source's kennels.
  // Non-canonical audit rows (merge conflicts kept for fidelity — see
  // prisma/schema.prisma isCanonical docs) are never displayed and must not be
  // counted as double-header peers, or single-canonical slots with shadow rows
  // would incorrectly fall into the multi-candidate cancellation path.
  //
  // Tradeoff: if a scrape row binds (via merge semantics) to a non-canonical
  // shadow rather than the displayed canonical, reconcile here sees only the
  // canonical and preserves it on any slot hit. That can leave a truly-stale
  // canonical CONFIRMED until the next merge run re-promotes the shadow. We
  // accept this because the alternative (including shadows as peers and then
  // cancelling the canonical when a shadow matches) causes user-visible
  // disappearances of displayed events for a rare merge-conflict state.
  const candidates = await prisma.event.findMany({
    where: {
      kennelId: { in: linkedKennelIds },
      date: { gte: timeMin, lte: timeMax },
      status: "CONFIRMED",
      isCanonical: true,
    },
    select: {
      id: true,
      kennelId: true,
      date: true,
      sourceUrl: true,
      startTime: true,
      title: true,
      runNumber: true,
      eventLabel: true,
      parentEventId: true,
      createdAt: true,
      listedAfterDayAt: true,
    },
  });

  // Group candidates by (kennelId, date) slot. Single-candidate slots tolerate
  // sourceUrl drift (many adapters emit the same run with different URLs across
  // upcoming/past/detail pages — the "sourceUrl drift" false-cancellation bug).
  // Multi-candidate slots are genuine double-headers and must disambiguate
  // using the same cascade the merge pipeline uses to pick an update target
  // (sourceUrl → startTime → title — see src/pipeline/merge.ts upsertCanonicalEvent).
  // A run its own row calls off is left out, so a row for another run that day can't keep it.
  const ownRowCallsOff = (event: (typeof candidates)[number]) =>
    options?.calledOffRuns?.get(event.id) === toIsoDateString(event.date);
  const hasListedRow = (event: (typeof candidates)[number]) =>
    options?.listedRuns?.get(event.id)?.includes(toIsoDateString(event.date)) ?? false;
  const candidatesByKey = new Map<string, typeof candidates>();
  for (const event of candidates) {
    if (ownRowCallsOff(event)) continue;
    const key = `${event.kennelId}:${toIsoDateString(event.date)}`;
    let list = candidatesByKey.get(key);
    if (!list) {
      list = [];
      candidatesByKey.set(key, list);
    }
    list.push(event);
  }

  // For each scraped event, mark which canonical Event (if any) it would
  // bind to under merge semantics. Unmatched candidates are orphaned.
  const matchedCandidateIds = new Set<string>(
    candidates.filter(hasListedRow).map((c) => c.id),
  );
  for (const [key, slotCandidates] of candidatesByKey) {
    const scrapedForSlot = scrapedBySlot.get(key);
    if (!scrapedForSlot || scrapedForSlot.length === 0) continue;
    if (slotCandidates.length === 1) {
      // Single canonical in the slot — any scrape hit preserves it.
      matchedCandidateIds.add(slotCandidates[0].id);
      continue;
    }
    // Double-header: mirror merge's URL → startTime → title cascade. Each
    // scraped event binds to at most one canonical; once a candidate is
    // claimed in this slot, later scraped events fall through to the next
    // tier (so two scraped rows without distinguishing fields can't both
    // claim the same canonical and leave another one looking orphaned).
    //
    // This is intentionally stricter than merge's length>1 branch (which has
    // no claim tracking and can bind two rows to the same canonical): reconcile
    // errs toward preserving canonicals on ambiguous matches because a false
    // cancellation is user-visible damage, whereas leaving a truly-stale row
    // CONFIRMED is self-healing on the next full scrape.
    //
    // Bare-row guard: a scraped row with no sourceUrl, startTime, or title
    // cannot bind to any specific canonical in a double-header slot. Rather
    // than orphan every canonical in the slot, preserve all of them — the
    // scrape proves *some* run happened that day, we just can't tell which.
    const hasBareScrape = scrapedForSlot.some(
      (s) => !s.sourceUrl && !s.startTime && !s.title,
    );
    if (hasBareScrape) {
      for (const c of slotCandidates) matchedCandidateIds.add(c.id);
      continue;
    }
    const claimed = new Set<string>();
    for (const scraped of scrapedForSlot) {
      const pick = (predicate: (c: (typeof slotCandidates)[number]) => boolean) =>
        slotCandidates.find((c) => !claimed.has(c.id) && predicate(c));
      let match: (typeof slotCandidates)[number] | undefined;
      if (scraped.sourceUrl) {
        // Runs can share a page (a hareline), so try the ones that agree on more first.
        const onPage = (c: (typeof slotCandidates)[number]) => c.sourceUrl === scraped.sourceUrl;
        match = pick((c) => onPage(c) && c.runNumber !== null && c.runNumber === scraped.runNumber)
          ?? pick((c) => onPage(c) && c.startTime === scraped.startTime)
          ?? pick(onPage);
      }
      if (!match && scraped.startTime) {
        match = pick((c) => c.startTime === scraped.startTime);
      }
      if (!match && scraped.title) {
        match = pick((c) => c.title === scraped.title);
      }
      if (match) {
        claimed.add(match.id);
        matchedCandidateIds.add(match.id);
      }
    }
  }

  const listed = candidates.filter((c) => matchedCandidateIds.has(c.id));
  if (options?.keepPastListed) {
    await stampListedAfterDay(
      listed.filter((c) => now.getTime() >= dayOver(c) && !wasListedAfterItsDay(c)).map((c) => c.id),
      now,
    );
  }

  // Candidates this pass could cancel at all: matched ones are always covered,
  // so this is every candidate minus the protected past ones.
  const cancellable = candidates.filter(
    (c) => !isPastOutsideCoverage(c, earliestScrapedByKennel, now),
  );
  const missing = cancellable.filter((c) => !matchedCandidateIds.has(c.id));
  const markedCancelled = findCancelledRuns(
    await resolveCancelledRuns(options?.cancelledRuns ?? [], sourceId), missing, candidates,
  );
  for (const event of missing) if (ownRowCallsOff(event)) markedCancelled.add(event.id);
  // An empty scrape says nothing about a run the source doesn't mark cancelled.
  const markedOnly =
    scrapedEvents.length === 0 && !!options?.cancelledRuns?.length && !options.allowMassCancel;
  const orphaned = markedOnly ? missing.filter((c) => markedCancelled.has(c.id)) : missing;

  const baseDiag = {
    candidatesExamined: candidates.length,
    pastOutsideCoverage: candidates.length - cancellable.length,
    kennelsInScope: linkedKennelIds.length,
    totalLinkedKennels: allLinkedKennelIds.length,
    kennelsSuppressedForBadDate: suppressedKennels,
    ...(markedCancelled.size > 0 && {
      markedCancelled: markedCancelled.size,
      markedCancelledEventIds: sortedUnique([...markedCancelled]),
    }),
    upcomingListedKennels: emptyResult.upcomingListedKennels,
  };

  if (orphaned.length === 0) {
    return { ...emptyResult, ...baseDiag };
  }

  // Who backs each orphaned event (single query on the RawEvent.eventId index)
  const backing = await prisma.rawEvent.findMany({
    where: { eventId: { in: orphaned.map((e) => e.id) } },
    select: { eventId: true, sourceId: true, source: { select: { enabled: true, replacedById: true } } },
    distinct: ["eventId", "sourceId"],
  });
  const upcomingInCoverage = new Set(
    orphaned
      .filter((c) => {
        const latest = latestScrapedByKennel.get(c.kennelId);
        return c.date >= now && latest !== undefined && toIsoDateString(c.date) <= latest;
      })
      .map((c) => c.id),
  );
  const moved = findMovedRuns(orphaned, candidates, matchedCandidateIds);
  let followedMove = new Map<string, Set<string>>();
  let movedDiag = {};
  if (moved.size > 0) {
    const spans = await prisma.rawEvent.groupBy({
      by: ["eventId", "sourceId"],
      where: { eventId: { in: [...moved.keys(), ...[...moved.values()].flat()] } },
      _min: { scrapedAt: true },
      _max: { scrapedAt: true },
    });
    followedMove = sourcesThatFollowedMove(moved, spans);
    movedDiag = { movedRuns: moved.size };
  }
  let eventsWithOtherSources = protectedByOtherSources(
    sourceId, backing, upcomingInCoverage, followedMove,
  );
  // A source that marks a run cancelled no longer shields it. That covers one
  // this pass marks too, and one this source just stopped listing.
  let cancelledElsewhereDiag = {};
  // Not today's: a page that lists only runs to come drops one as soon as it has been held.
  // Nor when many went missing at once, which looks like a broken scrape.
  const today = toIsoDateString(now);
  const own = new Set(backing.filter((b) => b.sourceId === sourceId).map((b) => b.eventId));
  const missingHere = orphaned
    .filter((c) => own.has(c.id) && upcomingInCoverage.has(c.id) && toIsoDateString(c.date) > today)
    .map((c) => c.id);
  const dropped = missingHere.length > MASS_CANCEL_MIN ? [] : missingHere.filter((id) => eventsWithOtherSources.has(id));
  const droppedDiag = dropped.length > 0 ? { droppedEventIds: sortedUnique(dropped) } : {};
  if (eventsWithOtherSources.size > 0) {
    const cancelledToo = await sourcesThatCancelledToo(sourceId, eventsWithOtherSources, backing, new Set(dropped));
    if (cancelledToo.size > 0) {
      const released = new Map<string, Set<string>>();
      for (const [eventId, sources] of [...followedMove, ...cancelledToo]) {
        for (const source of sources) addTo(released, eventId, source);
      }
      const stillShielded = protectedByOtherSources(sourceId, backing, upcomingInCoverage, released);
      const freed = eventsWithOtherSources.size - stillShielded.size;
      if (freed > 0) cancelledElsewhereDiag = { cancelledElsewhere: freed };
      eventsWithOtherSources = stillShielded;
    }
  }
  const unshielded = orphaned.filter((event) => !eventsWithOtherSources.has(event.id));

  // Keep past runs the source dropped only after they were held.
  const held = new Set(options?.keepPastListed && !options.allowMassCancel
    ? unshielded.filter((event) =>
        wasListedAfterItsDay(event)
        && !moved.has(event.id)
        && !markedCancelled.has(event.id)
        && !scrapedBySlot.has(`${event.kennelId}:${toIsoDateString(event.date)}`)
        && !listed.some((other) => isRelisted(event, other))
        && !candidates.some((other) => isCopyOf(event, other))).map((event) => event.id)
    : []);
  const heldDiag = held.size > 0 ? { keptPastListed: held.size } : {};
  const removed = unshielded.filter((event) => !held.has(event.id));

  // Keep the runs this scrape gives no evidence about. A moved run is an
  // exception (its new date is evidence), and so is one marked cancelled.
  const cancelledEventIds: string[] = [];
  const kept: typeof removed = [];
  for (const event of removed) {
    const noEvidence = !options?.allowMassCancel
      && !moved.has(event.id)
      && !markedCancelled.has(event.id)
      && hasNoUpcomingCoverage(event, latestScrapedByKennel, now);
    if (noEvidence) kept.push(event);
    else cancelledEventIds.push(event.id);
  }
  const keptDiag = {
    keptNoUpcomingRow: kept.length,
    keptUpcomingKennels: sortedUnique(
      kept.filter((event) => event.date >= now).map((event) => event.kennelId),
    ),
  };

  // Mass-cancel circuit breaker. The denominator is the candidates THIS source
  // backs (has RawEvents for), not every CONFIRMED event in the linked kennels:
  // events only another source supplies would otherwise dilute the fraction and
  // let a broken secondary source wipe out most of its own rows. Past runs the
  // coverage guard protects are left out too, for the same reason. Only queried
  // when the floor is exceeded, so ordinary passes pay nothing extra. Runs
  // kept above still count here: a source that lost more than the threshold
  // needs the blocked-cancellation alert, whichever check saved its runs.
  // Held runs count on the pass that first misses them, since a broken fetch
  // drops those too, but not on later ones: they stay missing for good.
  if (!options?.allowMassCancel && removed.length > 0 && unshielded.length > MASS_CANCEL_MIN) {
    const knownHeld = held.size > 0 ? Math.min(held.size, await heldByLastPass(sourceId)) : 0;
    const wouldCancel = unshielded.length - knownHeld;
    const ownBacked = wouldCancel > MASS_CANCEL_MIN
      ? await prisma.rawEvent.groupBy({
          by: ["eventId"],
          where: { eventId: { in: cancellable.map((c) => c.id) }, sourceId },
        })
      : [];
    const sourceCandidates = ownBacked.length - knownHeld;
    if (shouldBlockMassCancel(wouldCancel, sourceCandidates)) {
      return {
        cancelled: 0,
        cancelledEventIds: [],
        multiSourcePreserved: eventsWithOtherSources.size,
        ...keptDiag,
        ...heldDiag,
        ...baseDiag,
        ...movedDiag,
        ...cancelledElsewhereDiag,
        ...droppedDiag,
        massCancelBlocked: {
          wouldCancel,
          candidatesExamined: sourceCandidates,
        },
      };
    }
  }

  // Batch update all sole-source orphaned events to CANCELLED
  if (cancelledEventIds.length > 0) {
    await prisma.event.updateMany({
      where: { id: { in: cancelledEventIds } },
      data: { status: "CANCELLED" },
    });
  }

  return {
    cancelled: cancelledEventIds.length,
    cancelledEventIds,
    multiSourcePreserved: eventsWithOtherSources.size,
    ...keptDiag,
    ...heldDiag,
    ...baseDiag,
    ...movedDiag,
    ...cancelledElsewhereDiag,
    ...droppedDiag,
  };
}
