import type { Prisma } from "@/generated/prisma/client";
import type { HarelineEvent } from "@/components/hareline/EventCard";
import { prisma } from "@/lib/db";
import { getTodayUtcNoon } from "@/lib/date";
import { eventEndMs, HIDE_STOPPED_SCHEDULE_RUNS, withinScheduleOnlyDisplayHorizon } from "@/lib/event-filters";
import { JOINT_RUNS_SELECT, toJointRunLinks } from "@/lib/joint-run-links";

/**
 * The events a kennel's public page shows, and how it counts them. Shared by
 * the page and by the onboarding backfill's verification (design 9.3, V1/V2/V5),
 * so the two can't drift.
 */

/** What the page shows of any event, top-level or a series child. */
const VISIBLE_EVENT = {
  status: { not: "CANCELLED" },
  isManualEntry: { not: true },
  isCanonical: true,
  ...HIDE_STOPPED_SCHEDULE_RUNS,
} as const satisfies Prisma.EventWhereInput;

/**
 * The page's filter: every canonical, non-cancelled, non-manual event the kennel
 * hosts or co-hosts (#1023 step 5), series children included (#1560 PR F).
 * `ignoreStop` drops the stopped-kennel clause, for verification of rows that a
 * stop hides on purpose (design 9.3 V1).
 */
export function kennelPageEventWhere(
  kennelId: string,
  options?: { ignoreStop?: boolean },
): Prisma.EventWhereInput {
  const { NOT: _stopClause, ...withoutStop } = VISIBLE_EVENT;
  return { eventKennels: { some: { kennelId } }, ...(options?.ignoreStop ? withoutStop : VISIBLE_EVENT) };
}

/**
 * What the kennel page itself shows: `kennelPageEventWhere` plus the page's
 * schedule-only display horizon (D5). Shared with the outreach kit script so
 * its run counts match the page.
 */
export function kennelPageVisibleWhere(kennelId: string, today: Date): Prisma.EventWhereInput {
  return { AND: [kennelPageEventWhere(kennelId), withinScheduleOnlyDisplayHorizon(today)] };
}

const EVENT_KENNEL_SELECT = {
  select: { id: true, shortName: true, fullName: true, slug: true, region: true, country: true },
} as const;

/**
 * Co-host kennels (#1023 step 5): the "Cherry City × OH3" conjunction in
 * EventCard. Empty for the common single-kennel case.
 */
const CO_HOSTS_SELECT = {
  where: { isPrimary: false },
  select: { kennel: EVENT_KENNEL_SELECT },
  orderBy: { kennel: { shortName: "asc" } },
} as const satisfies Prisma.Event$eventKennelsArgs;

/** #1560: a series parent's per-trail children, in the HarelineSeriesChild shape. */
const SERIES_CHILDREN_SELECT = {
  where: { ...VISIBLE_EVENT, kennel: { isHidden: false } },
  orderBy: { date: "asc" },
  select: {
    id: true,
    date: true,
    dateUtc: true,
    timezone: true,
    title: true,
    haresText: true,
    startTime: true,
    status: true,
    locationName: true,
    runNumber: true,
  },
} as const satisfies Prisma.Event$childEventsArgs;

export async function getKennelPageEvents(kennelId: string) {
  return prisma.event.findMany({
    // #1023 step 5: filter via EventKennel join so co-host events
    // (where this kennel is a secondary, not the primary) appear here too.
    // #1560 PR F: NO `parentEventId: null` filter — series children whose
    // primary kennel is this kennel (e.g. GGFM Friday Strawberry Moon as
    // a child of NYCH3's 5-Boro umbrella) must appear on this kennel's
    // page. The `eventKennels.some` join correctly fans out to children
    // because each child gets its own primary `EventKennel` row per
    // #1023 step 2. The umbrella itself only appears on its host kennel's
    // page (its `kennelId` is the host's), so dropping the filter doesn't
    // pollute other kennel pages with parents they don't host.
    // The page (not kennelPageEventWhere, which the backfill checks share)
    // hides schedule-only runs past the display horizon (D5).
    where: kennelPageVisibleWhere(kennelId, new Date(getTodayUtcNoon())),
    include: {
      kennel: EVENT_KENNEL_SELECT,
      eventKennels: CO_HOSTS_SELECT,
      childEvents: SERIES_CHILDREN_SELECT,
    },
    orderBy: { date: "asc" },
  });
}

export type KennelPageEvent = Awaited<ReturnType<typeof getKennelPageEvents>>[number];

/**
 * The page's "total events": unique dates, not rows, for resilience against
 * duplicate canonical events. Two runs on one date count once (the Zagreb
 * 716-vs-715 case, design 9.4).
 */
export function countKennelPageEvents(events: ReadonlyArray<{ date: Date }>): number {
  return new Set(events.map((e) => e.date.toISOString().split("T")[0])).size;
}

// ── The page itself: a light index of every event, cards only for the ones shown ──
//
// A big kennel has thousands of events (NYCH3 ~2,000). The page reads one
// light row per event for its stats, map and tab counts, and full card data
// only for the first page of each tab; `loadKennelPageEvents` serves the rest.

/** How many cards the page sends per tab, and per "show more". */
export const KENNEL_PAGE_EVENTS_PAGE_SIZE = 20;

const KENNEL_PAGE_INDEX_SELECT = {
  id: true,
  /** The run's own kennel; a co-host sees the event with the host's id here. */
  kennelId: true,
  date: true,
  endDate: true,
  parentEventId: true,
  runNumber: true,
  isScheduleOnly: true,
  latitude: true,
  longitude: true,
} satisfies Prisma.EventSelect;

export type KennelPageIndexRow = Prisma.EventGetPayload<{ select: typeof KENNEL_PAGE_INDEX_SELECT }>;

export interface KennelPageEventIndex {
  /** Listed events still running today or later, soonest first. */
  upcoming: KennelPageIndexRow[];
  /** Listed events that ended before today, most recent first. */
  past: KennelPageIndexRow[];
  /** The page's "total events" (`countKennelPageEvents` over every event it shows). */
  totalEvents: number;
  oldestEventDate: Date | null;
  /** Every event with precise coordinates, for the trail map. */
  trailLocations: { lat: number; lng: number }[];
}

/**
 * Split the page's events (date order) into its two tabs.
 *
 * #1560 PR F: when a series parent and its children are both this kennel's
 * (NYCH3's 5-Boro umbrella and its Sat/Sun trails), the children show only in
 * the parent's timeline, not again as their own cards. A child whose parent
 * isn't here (GGFM's Friday trail) stays a card.
 *
 * #2452: events are bucketed on the day they end, so an in-progress weekend
 * stays at the top of Upcoming until its last day.
 */
export function buildKennelPageEventIndex(
  rows: readonly KennelPageIndexRow[],
  todayUtcNoon: number,
): KennelPageEventIndex {
  const ids = new Set(rows.map((r) => r.id));
  const upcoming: KennelPageIndexRow[] = [];
  const past: KennelPageIndexRow[] = [];
  for (const row of rows) {
    if (row.parentEventId && ids.has(row.parentEventId)) continue;
    (eventEndMs(row) >= todayUtcNoon ? upcoming : past).push(row);
  }
  past.reverse();
  return {
    upcoming,
    past,
    totalEvents: countKennelPageEvents(rows),
    oldestEventDate: rows[0]?.date ?? null,
    trailLocations: rows.flatMap((r) =>
      r.latitude != null && r.longitude != null ? [{ lat: r.latitude, lng: r.longitude }] : [],
    ),
  };
}

/** How many of a kennel's latest past runs `latestRunNumber` looks at. */
const RECENT_PAST_FOR_RUN = 12;

/**
 * The page's "Latest Run": the highest run number among the kennel's most recent completed runs.
 *
 * - Past only (#2385): kennels like T3H3 pre-populate weekly placeholders far into the future
 *   ("#500 - Hare TBD" in 2027).
 * - The highest of a recent window, not the last run's own (#2184): a low-numbered side series
 *   ("Sloppy Trail #46") can't stand in for the main sequence ("Trail 802").
 * - The kennel's own runs only (#4138): a co-hosted run carries the host's number.
 */
export function latestRunNumber(index: Pick<KennelPageEventIndex, "past">, kennelId: string): number | null {
  const numbers = index.past
    .filter((e) => e.kennelId === kennelId)
    .slice(0, RECENT_PAST_FOR_RUN)
    .flatMap((e) => e.runNumber ?? []);
  return numbers.length > 0 ? Math.max(...numbers) : null;
}

/** The page's event index: the same events `getKennelPageEvents` returns, light rows only. */
export async function getKennelPageEventIndex(
  kennelId: string,
  todayUtcNoon: number = getTodayUtcNoon(),
): Promise<KennelPageEventIndex> {
  const rows = await prisma.event.findMany({
    where: kennelPageVisibleWhere(kennelId, new Date(todayUtcNoon)),
    select: KENNEL_PAGE_INDEX_SELECT,
    orderBy: [{ date: "asc" }, { id: "asc" }],
  });
  return buildKennelPageEventIndex(rows, todayUtcNoon);
}

/**
 * What a kennel-page card renders. The cards link to the event page, so the
 * detail-only fields (description, source URL, full address, prelube) stay out.
 */
const KENNEL_PAGE_CARD_SELECT = {
  id: true,
  date: true,
  dateUtc: true,
  timezone: true,
  kennelId: true,
  runNumber: true,
  title: true,
  eventLabel: true,
  haresText: true,
  startTime: true,
  endTime: true,
  locationName: true,
  locationCity: true,
  status: true,
  trailLengthText: true,
  trailLengthMinMiles: true,
  trailLengthMaxMiles: true,
  difficulty: true,
  trailType: true,
  dogFriendly: true,
  cost: true,
  isScheduleOnly: true,
  isSeriesParent: true,
  parentEventId: true,
  endDate: true,
  kennel: EVENT_KENNEL_SELECT,
  eventKennels: CO_HOSTS_SELECT,
  jointRuns: JOINT_RUNS_SELECT,
  childEvents: SERIES_CHILDREN_SELECT,
} satisfies Prisma.EventSelect;

type KennelPageCardRow = Prisma.EventGetPayload<{ select: typeof KENNEL_PAGE_CARD_SELECT }>;

function toKennelPageCard(row: KennelPageCardRow): HarelineEvent {
  const { eventKennels, childEvents, ...card } = row;
  return {
    ...card,
    date: row.date.toISOString(),
    endDate: row.endDate ? row.endDate.toISOString() : null,
    coHosts: eventKennels.map((ek) => ek.kennel),
    jointRuns: toJointRunLinks(row),
    childEvents: childEvents.map((c) => ({ ...c, date: c.date.toISOString() })),
  };
}

/**
 * Card data for `ids`, in the order given. Take the ids from the page's index,
 * never from a client: the index is what applies the page's visibility rules.
 */
export async function getKennelPageCards(ids: readonly string[]): Promise<HarelineEvent[]> {
  if (ids.length === 0) return [];
  const rows = await prisma.event.findMany({
    where: { id: { in: [...ids] } },
    select: KENNEL_PAGE_CARD_SELECT,
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => {
    const row = byId.get(id);
    return row ? [toKennelPageCard(row)] : [];
  });
}

/** One tab's cards and whether the server has more. */
export interface KennelPageTab {
  events: HarelineEvent[];
  /** How many events the tab has in all. */
  total: number;
  hasMore: boolean;
}

/** The last card the client has: its id and its date. */
export interface KennelPageCursor {
  id: string;
  date: Date;
}

/**
 * Where the page after `after` starts in a tab's list. Normally just past the
 * cursor's event. If that event has left the tab since the client loaded it
 * (cancelled, hidden, or moved from Upcoming to Past), the page starts at the
 * first event that sorts after its (date, id), so the rest stays reachable.
 */
function pageStart(list: readonly KennelPageIndexRow[], tab: "upcoming" | "past", after: KennelPageCursor): number {
  const found = list.findIndex((e) => e.id === after.id);
  if (found !== -1) return found + 1;
  const t = after.date.getTime();
  // Upcoming is in (date, id) order; Past is the reverse.
  const sign = tab === "upcoming" ? 1 : -1;
  const next = list.findIndex((e) => {
    const byDate = Math.sign(e.date.getTime() - t);
    return (byDate === 0 ? Math.sign(e.id.localeCompare(after.id, "en")) : byDate) === sign;
  });
  return next === -1 ? list.length : next;
}

/**
 * A page of one tab's cards: the first page, or the page after `after` (the
 * last card the client has). Paging from a card, not an offset, keeps a run
 * added meanwhile from shifting the pages.
 */
export async function getKennelPageTab(
  index: KennelPageEventIndex,
  tab: "upcoming" | "past",
  after?: KennelPageCursor,
): Promise<KennelPageTab> {
  const list = index[tab];
  const start = after ? pageStart(list, tab, after) : 0;
  const end = start + KENNEL_PAGE_EVENTS_PAGE_SIZE;
  return {
    events: await getKennelPageCards(list.slice(start, end).map((e) => e.id)),
    total: list.length,
    hasMore: end < list.length,
  };
}
