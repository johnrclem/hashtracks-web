/**
 * Same-title consecutive-day cluster linker (refs #1560 audit bucket A.5).
 *
 * Many kennels publish their multi-day events as N separate same-titled
 * trails on consecutive days without any series metadata — InterScandi
 * 2026 Oslo (OH3 × 4 days), BMPH3 Belgian Nash Hash (× 3 days), IndyScent
 * NASH Hash (× 4 days). The audit (#1718) catches these in bucket A.5;
 * this linker fixes them in the pipeline so the UI renders one umbrella
 * card with a date-range pill + "+ N trails" badge instead of N separate
 * top-level rows.
 *
 * Linker contract:
 *   - Within-kennel only. The query scopes by `kennelId IN linkedKennelIds`
 *     (the source's linked kennels) but does NOT restrict by source — so
 *     a kennel that publishes the same series across both Google Calendar
 *     AND an HTML scraper will get the events linked together. That's
 *     intentional: it generalizes the same-title heuristic to multi-source
 *     kennels at zero extra implementation cost. Cross-KENNEL clusters
 *     (e.g. Boston Marathon week where each day has a different host
 *     kennel) need a shared identifier and are PR J (B.1) territory.
 *   - Promotes the EARLIEST event in the cluster to series parent
 *     (`isSeriesParent=true`, `endDate=lastDate`). Sets `parentEventId`
 *     on the others and clears their `endDate`: a day posted on its own may
 *     have had the venue-weekend guess applied before it was linked.
 *   - All-or-nothing: parent + children writes happen inside a single
 *     `$transaction` so a partial-link state can't be left behind on
 *     a write failure (Codex P1 review on PR #1742). Without that, a
 *     half-linked cluster would be PERMANENTLY skipped by future runs
 *     because the "any member already linked" gate considers the
 *     half-applied parent as "already linked".
 *   - Title rewriting is OUT OF SCOPE for this PR — the umbrella keeps
 *     the earliest event's title verbatim. PR K (title normalization)
 *     will handle synthetic umbrella names, possibly via AI per a user
 *     discussion in PR #1742.
 *   - The shared words must include an event name. Ordinary consecutive runs
 *     often share a title made only of the kennel's name, its town, a run
 *     number and filler ("Glasgow H3 #2216", "Dead Whores", "HOBO H3
 *     Presents"); those are never linked (`hasEventName`). Run numbers that
 *     differ between days are NOT a signal: real weekends often number each
 *     day.
 *   - Idempotent: clusters whose members are ALREADY linked (any member
 *     has `isSeriesParent=true` OR `parentEventId!=null`) skip cleanly.
 *
 * The linker is invoked at the end of `processRawEvents` after the
 * adapter-driven `linkMultiDaySeries` so adapter-emitted `seriesId`
 * groups always win — this linker only acts on the residue. It runs before
 * reconcile, so it can pair a run's new date with the old one about to be
 * cancelled; `releaseBrokenSeries` (series-release.ts) takes those apart.
 */

import type { PrismaClient } from "@/generated/prisma/client";

/** Public for tests + the audit script (so both use the same group key). */
export function normalizeTitleForCluster(title: string): string {
  return title
    .toLowerCase()
    .replaceAll(/[#\-–—:]/g, " ")
    .replaceAll(/\btrail\b/g, "")
    .replaceAll(/\b\d+\b/g, "") // strip standalone run numbers + year suffixes
    .replaceAll(/\s+/g, " ")
    .trim();
}

/**
 * True for a bare numbered-run title with no event name: merge's synthesized
 * default ("Sydney Thirsty H3 Trail #1858") or an adapter's equivalent
 * ("WLH3 Run #2123"). Normalizing strips the run number, so two DIFFERENT runs
 * two days apart (STH3's Thursday #1858 + Saturday #1859) collapse to the same
 * key and were fused into one "multi-day" event (#2456). These titles carry no
 * shared event name, so they are never cluster evidence. "Hash #N" is left
 * out on purpose so "NASH Hash #N"-style event names still cluster.
 */
const NUMBERED_RUN_ONLY_RE = /^[^#]*\b(?:trail|run)\s*#\s*\d+\s*$/i;
export function isNumberedRunOnlyTitle(title: string): boolean {
  return NUMBERED_RUN_ONLY_RE.test(title.trim());
}

/** Words that say "a hash run is happening" without saying which one. */
export const RUN_FILLER_WORDS: ReadonlySet<string> = new Set(
  (
    "a an and at be for in of on or the to with your here " +
    "h3 h4 hhh hash hashes house harriers run runs trail trails weekly monthly " +
    "hare hares needed wanted required found volunteer presents number no " +
    "tba tbc tbd announced confirmed " +
    "monday tuesday wednesday thursday friday saturday sunday " +
    "january february march april may june july august september october november december " +
    "jan feb mar apr jun jul aug sep sept oct nov dec " +
    "biweekly regular upcoming upcumming 1st 2nd 3rd 4th 5th"
  ).split(" "),
);

/** The same, plus the socials kennels repeat every week, which don't name an event either. */
const FILLER_WORDS = new Set([...RUN_FILLER_WORDS, "hashy", "happy", "hour", "drinking", "practice"]);

/** Lower-case words of a string, with punctuation, symbols and emoji removed. */
export function words(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

export interface KennelNames {
  shortName: string;
  fullName: string;
  kennelCode: string;
  region: string;
  aliases: ReadonlyArray<{ alias: string }>;
}

/** The Prisma `select` that yields a {@link KennelNames}. */
export const KENNEL_NAMES_SELECT = {
  shortName: true,
  fullName: true,
  kennelCode: true,
  region: true,
  aliases: { select: { alias: true } },
} as const;

/** Every word of a kennel's names and town: none of them names an event. */
export function kennelNameWords(kennel: KennelNames): Set<string> {
  const names = [kennel.shortName, kennel.fullName, kennel.kennelCode, kennel.region];
  return new Set([...names, ...kennel.aliases.map((a) => a.alias)].flatMap(words));
}

/**
 * True when the group key holds at least one word that names an event: not
 * filler, not part of the kennel's name or town, and not a run number
 * (including a "17xx" placeholder).
 */
export function hasEventName(key: string, kennelWords: ReadonlySet<string>): boolean {
  return words(key).some(
    (w) => !FILLER_WORDS.has(w) && !kennelWords.has(w) && !/^\d*x*$/.test(w),
  );
}

/**
 * Group key for cluster matching = first 4 tokens of the normalized title.
 * Per-day suffixes ("Pub Crawl!", "Hangover Trail!") differ across days but
 * the leading event-name tokens stay stable. Example:
 *   "BMPH3: Trail #2051 – Belgian Nash Hash 2026 Pub Crawl!" →
 *   first-4 normalized tokens → "bmph3 belgian nash hash"
 *
 * Returns `null` when fewer than 2 tokens (too generic to safely cluster).
 */
export function clusterGroupKey(normalizedTitle: string): string | null {
  const tokens = normalizedTitle.split(/\s+/).filter(Boolean);
  if (tokens.length < 2) return null;
  const key = tokens.slice(0, 4).join(" ");
  // Below this length the key is too generic — single short word + filler.
  // Same threshold the audit uses (PR G).
  if (key.length < 8) return null;
  return key;
}

/**
 * The key a title can cluster on, before the kennel-name check
 * ({@link hasEventName}); `null` when it never can.
 */
export function titleClusterKey(title: string): string | null {
  if (isNumberedRunOnlyTitle(title)) return null;
  return clusterGroupKey(normalizeTitleForCluster(title));
}

interface ClusterEvent {
  id: string;
  date: Date;
  title: string;
  isSeriesParent: boolean;
  parentEventId: string | null;
}

const DAY_MS = 1000 * 60 * 60 * 24;
const MAX_CLUSTER_SPAN_DAYS = 7; // longest reasonable hashing weekend
const MAX_CONSECUTIVE_GAP_DAYS = 2; // allow Fri + Sat + recovery Mon

/**
 * Split a date-sorted group of events into "runs" where each run is a
 * maximal contiguous slice whose internal gaps are all in
 * `[1, MAX_CONSECUTIVE_GAP_DAYS]`. Codex P2 review on PR #1743 caught
 * that evaluating the whole bucket as one cluster causes false negatives
 * when a recurring annual event sits in the same 365-day window as the
 * current-year cluster (e.g. BMPH3 Belgian Nash Hash 2026 + 2027 share
 * the same first-4-token key but the year-apart gap makes total span
 * 365 days, which exceeds MAX_CLUSTER_SPAN_DAYS). Splitting into runs
 * lets each recurrence's weekend link independently.
 */
export function splitIntoConsecutiveRuns(sorted: ClusterEvent[]): ClusterEvent[][] {
  if (sorted.length === 0) return [];
  const runs: ClusterEvent[][] = [];
  let currentRun: ClusterEvent[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const gap = (sorted[i].date.getTime() - sorted[i - 1].date.getTime()) / DAY_MS;
    if (gap >= 1 && gap <= MAX_CONSECUTIVE_GAP_DAYS) {
      currentRun.push(sorted[i]);
    } else {
      runs.push(currentRun);
      currentRun = [sorted[i]];
    }
  }
  runs.push(currentRun);
  return runs;
}

/**
 * Returns true when a single run (already known to have gaps ≤
 * MAX_CONSECUTIVE_GAP_DAYS by construction) has at least 2 events AND
 * spans ≤ MAX_CLUSTER_SPAN_DAYS. The span check is the "weekend cap" —
 * a run of 10 single-day-gap events would still be rejected as too long
 * to be a single weekend.
 */
export function isConsecutiveCluster(sorted: ClusterEvent[]): boolean {
  if (sorted.length < 2) return false;
  const last = sorted.at(-1)!;
  const totalDays = (last.date.getTime() - sorted[0].date.getTime()) / DAY_MS;
  return totalDays <= MAX_CLUSTER_SPAN_DAYS;
}

interface LinkResult {
  /** Number of clusters that resulted in a new umbrella+children link. */
  clustersLinked: number;
  /** Number of canonical Events demoted to children (or promoted to parent). */
  eventsLinked: number;
}

/**
 * Scan a set of kennels' upcoming canonical events for same-title
 * consecutive-day clusters and link them. Idempotent — a cluster whose
 * members are already linked is skipped.
 */
interface Bucket {
  kennelId: string;
  key: string;
  events: ClusterEvent[];
}

/**
 * Build the `(kennelId, clusterGroupKey)` → events map from a flat list
 * of upcoming canonical Events. Events with missing titles or
 * non-cluster-key-eligible titles are dropped here.
 */
function bucketByClusterKey(
  events: Array<{
    id: string;
    date: Date;
    title: string | null;
    kennelId: string;
    isSeriesParent: boolean;
    parentEventId: string | null;
  }>,
): Map<string, Bucket> {
  const buckets = new Map<string, Bucket>();
  for (const e of events) {
    if (!e.title) continue;
    const key = titleClusterKey(e.title);
    if (!key) continue;
    const bucketKey = `${e.kennelId}::${key}`;
    const bucket = buckets.get(bucketKey) ?? { kennelId: e.kennelId, key, events: [] };
    bucket.events.push({
      id: e.id,
      date: e.date,
      title: e.title,
      isSeriesParent: e.isSeriesParent,
      parentEventId: e.parentEventId,
    });
    buckets.set(bucketKey, bucket);
  }
  return buckets;
}

/**
 * The buckets of two or more events whose key names an event. Kennel names are
 * read only when some bucket could link.
 */
async function eventNamedBuckets(
  prisma: PrismaClient,
  buckets: Map<string, Bucket>,
): Promise<Bucket[]> {
  const candidates = [...buckets.values()].filter((b) => b.events.length >= 2);
  if (candidates.length === 0) return [];
  const kennels = await prisma.kennel.findMany({
    where: { id: { in: [...new Set(candidates.map((b) => b.kennelId))] } },
    select: { id: true, ...KENNEL_NAMES_SELECT },
  });
  const words = new Map(kennels.map((k) => [k.id, kennelNameWords(k)]));
  return candidates.filter((b) => hasEventName(b.key, words.get(b.kennelId) ?? new Set()));
}

/**
 * Run the link-or-skip decision for a single consecutive-day run, returning
 * `true` when the link was written. Extracted from the linker's main loop
 * (Sonar S3776 — keeps `linkSameTitleConsecutiveClusters` under the
 * cognitive-complexity threshold).
 */
async function linkOneRun(prisma: PrismaClient, run: ClusterEvent[]): Promise<boolean> {
  if (!isConsecutiveCluster(run)) return false;
  // Skip if ANY member of THIS run is already part of a series. Run-local;
  // another year's run can be already-linked or not without affecting this.
  if (run.some((e) => e.isSeriesParent || e.parentEventId != null)) return false;

  const parent = run[0];
  const children = run.slice(1);
  const lastDate = run.at(-1)!.date;

  // Atomic via `$transaction` — partial-link state would permanently skip
  // the cluster on subsequent runs (Codex P1 on PR #1742).
  await prisma.$transaction([
    prisma.event.update({
      where: { id: parent.id },
      data: { isSeriesParent: true, parentEventId: null, endDate: lastDate },
    }),
    prisma.event.updateMany({
      where: { id: { in: children.map((c) => c.id) } },
      data: { parentEventId: parent.id, isSeriesParent: false, endDate: null },
    }),
  ]);
  return true;
}

export async function linkSameTitleConsecutiveClusters(
  prisma: PrismaClient,
  kennelIds: ReadonlySet<string>,
): Promise<LinkResult> {
  const result: LinkResult = { clustersLinked: 0, eventsLinked: 0 };
  if (kennelIds.size === 0) return result;

  // Look only at upcoming, non-cancelled, non-manual canonical events.
  // Anchor to start-of-today-UTC, not `Date.now()`, so the same set of
  // events surfaces regardless of when the scrape fires (Gemini high
  // review on PR #1743). Canonical events store `date` at UTC-noon, so a
  // `Date.now() - DAY_MS` lookback fired at 18:00 UTC would land at
  // 18:00 UTC of yesterday — past yesterday's noon-anchored events, so
  // they'd be excluded from any cluster started yesterday. Floor to
  // start-of-day UTC, then offset by ±1 day.
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);
  const lookback = new Date(todayStart.getTime() - DAY_MS);
  const horizon = new Date(todayStart.getTime() + 365 * DAY_MS);
  const events = await prisma.event.findMany({
    where: {
      kennelId: { in: [...kennelIds] },
      date: { gte: lookback, lte: horizon },
      status: { not: "CANCELLED" },
      isCanonical: true,
      isManualEntry: { not: true },
    },
    select: {
      id: true,
      date: true,
      title: true,
      kennelId: true,
      isSeriesParent: true,
      parentEventId: true,
    },
    orderBy: { date: "asc" },
  });

  for (const { events: bucket } of await eventNamedBuckets(prisma, bucketByClusterKey(events))) {
    const sorted = [...bucket].sort((a, b) => a.date.getTime() - b.date.getTime());
    // Split into per-weekend runs so an annual recurrence in the same window
    // doesn't disqualify the current weekend (Codex P2 on PR #1743).
    for (const run of splitIntoConsecutiveRuns(sorted)) {
      if (await linkOneRun(prisma, run)) {
        result.clustersLinked++;
        result.eventsLinked += run.length;
      }
    }
  }

  return result;
}

