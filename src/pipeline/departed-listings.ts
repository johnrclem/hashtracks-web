/**
 * Takes a moved event's details off the date it left.
 *
 * When a Facebook event moves, the Event on its old date keeps its title, venue
 * and time if anything else holds the date: a weekly STATIC_SCHEDULE
 * placeholder keeps reconcile from cancelling it, and a second event listed
 * that day is an unchanged row, which merge skips. Nothing then overwrites the
 * moved details, because they came at a higher trust or after what remains.
 *
 * It acts only on proof of a move: the same event page listed on another date
 * by this scrape. A page merely missing from a batch proves nothing (the parser
 * drops malformed entries without an error), so a deleted event is not handled.
 *
 * Only for sources whose event URL names one event for good. A Harrier Central
 * URL follows the run number, which shifts when a run is inserted, and many
 * sources share one page URL between runs.
 */

import type { ListedPage, RawEventData } from "@/adapters/types";
import type { Prisma, SourceType } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { toIsoDateString } from "@/lib/date";
import { resolveKennelTag } from "./kennel-resolver";
import { rebuiltEventData, sanitizeTitle } from "./merge";
import { bucketScrapedRows } from "./reconcile";
import { releaseLinkedSeries } from "./series-release";

const EVENT_PAGE: Partial<Record<SourceType, RegExp>> = {
  FACEBOOK_HOSTED_EVENTS: /^https:\/\/www\.facebook\.com\/events\/\d+\/?$/,
};

export interface DepartedListingsArgs {
  sourceId: string;
  sourceType: SourceType;
  trustLevel: number;
  scrapedEvents: RawEventData[];
  listedOutsideWindow?: ListedPage[];
}

const EVENT_SELECT = {
  id: true, kennelId: true, date: true, title: true, trustLevel: true,
  isSeriesParent: true, parentEventId: true,
  locationName: true, latitude: true, longitude: true,
} as const satisfies Prisma.EventSelect;

type StoredEvent = Prisma.EventGetPayload<{ select: typeof EVENT_SELECT }>;

/** A row to build the Event from, and the source it speaks for. */
interface Replacement {
  row: RawEventData;
  trustLevel: number;
  sourceType: SourceType;
}

const dataOf = (raw: { rawData: unknown }) => raw.rawData as RawEventData;

/** Every date each event page is listed on by this scrape. */
function datesByPage(rows: ReadonlyArray<{ date: string; sourceUrl?: string }>) {
  const dates = new Map<string, Set<string>>();
  for (const { date, sourceUrl } of rows) {
    if (!sourceUrl) continue;
    dates.set(sourceUrl, (dates.get(sourceUrl) ?? new Set()).add(date));
  }
  return dates;
}

/**
 * The upcoming events this source has reported and may rewrite, each with the
 * rows this source wrote on it. A more trusted source's event is left alone.
 */
async function loadCandidates(sourceId: string, trustLevel: number) {
  const events = await prisma.event.findMany({
    where: {
      date: { gte: new Date() },
      status: "CONFIRMED",
      isCanonical: true,
      isManualEntry: false,
      adminCancelledAt: null,
      trustLevel: { lte: trustLevel },
      rawEvents: { some: { sourceId } },
    },
    select: { ...EVENT_SELECT, rawEvents: { where: { sourceId }, select: { rawData: true } } },
  });
  return events.map(({ rawEvents, ...event }) => ({ event, own: rawEvents.map(dataOf) }));
}

/** Page URLs this source has on the kennel's other events that day, cancelled ones included. */
async function pagesTakenBySiblings(sourceId: string, event: StoredEvent) {
  const raws = await prisma.rawEvent.findMany({
    where: { sourceId, eventId: { not: event.id }, event: { kennelId: event.kennelId, date: event.date } },
    select: { rawData: true },
  });
  return new Set(raws.map((raw) => dataOf(raw).sourceUrl));
}

/** The latest row each other enabled source still has for the event's date, most trusted first. */
async function otherSourceRows(sourceId: string, eventId: string, date: string): Promise<Replacement[]> {
  const raws = await prisma.rawEvent.findMany({
    where: { eventId, sourceId: { not: sourceId }, source: { enabled: true } },
    select: { sourceId: true, rawData: true, source: { select: { trustLevel: true, type: true } } },
    orderBy: [{ source: { trustLevel: "desc" } }, { scrapedAt: "desc" }],
  });
  const seen = new Set<string>();
  const rows: Replacement[] = [];
  for (const raw of raws) {
    if (seen.has(raw.sourceId)) continue;
    seen.add(raw.sourceId);
    if (dataOf(raw).date !== date) continue;
    rows.push({ row: dataOf(raw), trustLevel: raw.source.trustLevel, sourceType: raw.source.type });
  }
  return rows;
}

const VENUE_KEYS = ["location", "locationStreet", "locationUrl", "latitude", "longitude"] as const;

/**
 * `row` with its gaps filled from the other rows, so their details survive the
 * rebuild. A venue comes whole from one row.
 */
function fillGaps(row: RawEventData, others: RawEventData[]): RawEventData {
  const filled: Record<string, unknown> = { ...row };
  for (const other of others) {
    const hasVenue = VENUE_KEYS.some((key) => filled[key] != null);
    for (const [key, value] of Object.entries(other)) {
      if (hasVenue && (VENUE_KEYS as readonly string[]).includes(key)) continue;
      filled[key] ??= value;
    }
  }
  return filled as unknown as RawEventData;
}

/** Write the rebuilt content and undo what hung off the moved details, all or nothing. */
async function writeRebuild(
  event: StoredEvent,
  sourceId: string,
  data: Prisma.EventUpdateInput,
  movedPages: string[],
): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const parentId = event.isSeriesParent ? event.id : event.parentEventId;
    // A series a source states keeps its days; leave this one as it is.
    if (parentId && !(await releaseLinkedSeries(tx, parentId))) return false;
    await tx.event.update({ where: { id: event.id, adminCancelledAt: null }, data });
    if (movedPages.length > 0) {
      await tx.eventLink.deleteMany({ where: { eventId: event.id, sourceId, url: { in: movedPages } } });
    }
    return true;
  });
}

/**
 * Rebuild each upcoming event that shows details of an event page now listed on
 * another date, from what still lists the old one. Also puts the details back
 * if the page returns. With no other row left, the event is reconcile's to
 * cancel.
 *
 * @returns how many events were rebuilt.
 */
export async function rebuildDepartedListings(args: DepartedListingsArgs): Promise<number> {
  const { sourceId, sourceType, trustLevel, scrapedEvents } = args;
  const eventPage = EVENT_PAGE[sourceType];
  if (!eventPage) return 0;
  const listedDates = datesByPage([...scrapedEvents, ...(args.listedOutsideWindow ?? [])]);
  if (listedDates.size === 0) return 0;

  const resolutions = await Promise.all(
    scrapedEvents.map((row) => resolveKennelTag(row.kennelTags[0], sourceId)),
  );
  const { scrapedBySlot } = bucketScrapedRows(scrapedEvents, resolutions, sourceId);

  let rebuilt = 0;
  for (const { event, own } of await loadCandidates(sourceId, trustLevel)) {
    const date = toIsoDateString(event.date);
    const listed = scrapedBySlot.get(`${event.kennelId}:${date}`) ?? [];
    const movedAway = (url: string) =>
      eventPage.test(url) && listedDates.has(url) && !listedDates.get(url)!.has(date);
    const isShown = (row: RawEventData) => sanitizeTitle(row.title) === event.title;

    const moved = own.filter((row) => movedAway(row.sourceUrl ?? ""));
    const showsMoved = moved.some(isShown) && !listed.some(isShown);
    // Rebuilt at a lower trust earlier; the returning row is unchanged, so merge skips it.
    const ownPages = new Set(own.map((row) => row.sourceUrl));
    const returned = event.trustLevel < trustLevel
      ? listed.find((row) => ownPages.has(row.sourceUrl))
      : undefined;
    if (!showsMoved && !returned) continue;

    const taken = await pagesTakenBySiblings(sourceId, event);
    const free = listed.filter((row) => !taken.has(row.sourceUrl));
    const mine = returned ?? free.find((row) => ownPages.has(row.sourceUrl)) ?? free[0];
    // Another source's row under the moved title is the same stale news.
    const others = (await otherSourceRows(sourceId, event.id, date))
      .filter((other) => !moved.some((row) => sanitizeTitle(row.title) === sanitizeTitle(other.row.title)));
    const rows = mine ? [{ row: mine, trustLevel, sourceType }, ...others] : others;
    if (rows.length === 0) continue;
    const [top, ...rest] = rows;

    const data = await rebuiltEventData({
      kennelId: event.kennelId,
      row: fillGaps(top.row, rest.map((r) => r.row)),
      trustLevel: top.trustLevel,
      sourceType: top.sourceType,
      stored: event,
    });
    if (!(await writeRebuild(event, sourceId, data, moved.map((row) => row.sourceUrl!)))) continue;
    console.info(`[departed-listings] rebuilt ${event.id} (${date}): "${event.title}" moved`);
    rebuilt++;
  }
  return rebuilt;
}
