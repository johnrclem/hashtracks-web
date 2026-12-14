/**
 * Takes a departed source event's details off the date it left.
 *
 * When a Facebook event moves or is deleted, the Event on its old date keeps
 * its title, venue and time if anything else holds the date: a weekly
 * STATIC_SCHEDULE placeholder keeps reconcile from cancelling it, and a second
 * event listed that day is an unchanged row, which merge skips. Nothing then
 * overwrites the departed details, because they came at a higher trust or
 * after the rows that remain.
 *
 * Only the current batch says what a source still lists (a RawEvent is written
 * only when a row changes), so this runs on a scrape reconcile trusts.
 *
 * Only for sources whose event URL names one event for good. A Harrier Central
 * URL follows the run number, which shifts when a run is inserted, and many
 * sources share one page URL between runs.
 */

import type { RawEventData } from "@/adapters/types";
import type { SourceType } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { parseUtcNoonDate, toIsoDateString } from "@/lib/date";
import { resolveKennelTag } from "./kennel-resolver";
import { rebuildEventFromRow, sanitizeTitle } from "./merge";

const EVENT_PAGE: Partial<Record<SourceType, RegExp>> = {
  FACEBOOK_HOSTED_EVENTS: /^https:\/\/www\.facebook\.com\/events\/\d+\/?$/,
};

export interface DepartedListingsArgs {
  sourceId: string;
  sourceType: SourceType;
  trustLevel: number;
  scrapedEvents: RawEventData[];
}

const slotKey = (kennelId: string, date: string) => `${kennelId}:${date}`;

/** The batch's rows by (kennel, date), and each kennel's furthest listed date. */
async function bucketListed(sourceId: string, rows: RawEventData[]) {
  const bySlot = new Map<string, RawEventData[]>();
  const latest = new Map<string, string>();
  for (const row of rows) {
    const { kennelId, matched } = await resolveKennelTag(row.kennelTags[0], sourceId);
    if (!matched || !kennelId) continue;
    const key = slotKey(kennelId, row.date);
    bySlot.set(key, [...(bySlot.get(key) ?? []), row]);
    if (row.date > (latest.get(kennelId) ?? "")) latest.set(kennelId, row.date);
  }
  return { bySlot, latest };
}

/** The upcoming events this source has reported, up to the furthest date it lists. */
function loadCandidates(sourceId: string, latest: ReadonlyMap<string, string>) {
  return prisma.event.findMany({
    where: {
      kennelId: { in: [...latest.keys()] },
      date: { gte: new Date(), lte: parseUtcNoonDate([...latest.values()].sort().at(-1)!) },
      status: "CONFIRMED",
      isCanonical: true,
      isManualEntry: false,
      adminCancelledAt: null,
      rawEvents: { some: { sourceId } },
    },
    select: {
      id: true, kennelId: true, date: true, title: true, trustLevel: true,
      isSeriesParent: true, parentEventId: true,
    },
  });
}

function loadRaws(eventIds: string[]) {
  return prisma.rawEvent.findMany({
    where: { eventId: { in: eventIds } },
    select: {
      eventId: true, sourceId: true, rawData: true,
      source: { select: { trustLevel: true, type: true } },
    },
    orderBy: [{ source: { trustLevel: "desc" } }, { scrapedAt: "desc" }],
  });
}

type Candidate = Awaited<ReturnType<typeof loadCandidates>>[number];
type StoredRaw = Awaited<ReturnType<typeof loadRaws>>[number];

const dataOf = (raw: StoredRaw) => raw.rawData as unknown as RawEventData;

/** A multi-day card was built from the departed details, so it goes too. */
async function dissolveSeries(event: Candidate): Promise<void> {
  if (event.isSeriesParent) {
    await prisma.event.updateMany({ where: { parentEventId: event.id }, data: { parentEventId: null } });
    await prisma.event.update({ where: { id: event.id }, data: { isSeriesParent: false } });
  } else if (event.parentEventId) {
    await prisma.event.update({ where: { id: event.id }, data: { parentEventId: null } });
    if ((await prisma.event.count({ where: { parentEventId: event.parentEventId } })) === 0) {
      await prisma.event.update({
        where: { id: event.parentEventId },
        data: { isSeriesParent: false, endDate: null },
      });
    }
  }
}

/**
 * Rebuild each upcoming event that shows details of an event page its source no
 * longer lists on that date, from the most trusted row that still does. Also
 * puts the details back when the page returns. With no other row left, the
 * event is reconcile's to cancel.
 *
 * @returns how many events were rebuilt.
 */
export async function rebuildDepartedListings(
  { sourceId, sourceType, trustLevel, scrapedEvents }: DepartedListingsArgs,
): Promise<number> {
  const eventPage = EVENT_PAGE[sourceType];
  if (!eventPage) return 0;
  const { bySlot, latest } = await bucketListed(sourceId, scrapedEvents);
  if (latest.size === 0) return 0;
  const events = await loadCandidates(sourceId, latest);
  if (events.length === 0) return 0;
  const raws = await loadRaws(events.map((e) => e.id));

  let rebuilt = 0;
  for (const event of events) {
    const date = toIsoDateString(event.date);
    // Past a kennel's furthest listed date, a missing page says nothing.
    if (date > latest.get(event.kennelId)!) continue;
    const listed = bySlot.get(slotKey(event.kennelId, date)) ?? [];
    const listedUrls = new Set(listed.map((row) => row.sourceUrl));
    const attached = raws.filter((raw) => raw.eventId === event.id);
    const own = attached.filter((raw) => raw.sourceId === sourceId).map(dataOf);
    const ownUrls = new Set(own.map((row) => row.sourceUrl));

    const gone = own.filter((row) => eventPage.test(row.sourceUrl ?? "") && !listedUrls.has(row.sourceUrl));
    const isShown = (row: RawEventData) => sanitizeTitle(row.title) === event.title;
    const showsGone = gone.some(isShown) && !listed.some(isShown);
    // Rebuilt at a lower trust earlier; the returning row is unchanged, so merge skips it.
    const returned = event.trustLevel < trustLevel && listed.some((row) => ownUrls.has(row.sourceUrl));
    if (!showsGone && !returned) continue;

    // A listed row that another event on this date already holds is that event's.
    const takenUrls = new Set(
      events
        .filter((other) => other.id !== event.id && other.kennelId === event.kennelId && toIsoDateString(other.date) === date)
        .flatMap((other) => raws.filter((raw) => raw.eventId === other.id).map((raw) => dataOf(raw).sourceUrl)),
    );
    const mine = listed.find((row) => !takenUrls.has(row.sourceUrl));
    const theirs = attached.find((raw) => raw.sourceId !== sourceId && dataOf(raw).date === date);
    if (!mine && !theirs) continue;

    await rebuildEventFromRow({
      eventId: event.id,
      kennelId: event.kennelId,
      row: mine ?? dataOf(theirs!),
      trustLevel: mine ? trustLevel : theirs!.source.trustLevel,
      sourceType: mine ? sourceType : theirs!.source.type,
    });
    await dissolveSeries(event);
    const goneUrls = gone.map((row) => row.sourceUrl!);
    if (goneUrls.length > 0) {
      await prisma.eventLink.deleteMany({ where: { eventId: event.id, sourceId, url: { in: goneUrls } } });
    }
    console.info(`[departed-listings] rebuilt ${event.id} (${date}): "${event.title}" is no longer listed`);
    rebuilt++;
  }
  return rebuilt;
}
