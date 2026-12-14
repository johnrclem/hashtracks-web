/**
 * Takes apart a multi-day series that a cancellation broke.
 *
 * A series day is listed only through its parent's card (`DISPLAY_EVENT_WHERE`
 * requires `parentEventId: null`), so a live day under a cancelled parent is on
 * no list at all. Two things leave one there:
 *   - A run's date is corrected by a day or two. Merge adds the new date next to
 *     the old one, `linkSameTitleConsecutiveClusters` takes the pair for a
 *     weekend, and reconcile then cancels the old date.
 *   - The source drops an umbrella or a first day, but keeps the other days.
 *
 * A correction to an EARLIER date leaves the mirror image: the cancelled old
 * date is the day, and the live run keeps a range and a weekend card for it.
 *
 * Works from stored state, not from what a scrape just cancelled, so it also
 * catches a day the source lists again after its parent was cancelled.
 */

import type { Prisma } from "@/generated/prisma/client";
import { parseUtcNoonDate } from "@/lib/date";

type Db = Pick<Prisma.TransactionClient, "event" | "rawEvent">;

export const SERIES_DAY_SELECT = {
  id: true,
  date: true,
  status: true,
  parentEvent: { select: { id: true, date: true, status: true } },
} as const satisfies Prisma.EventSelect;

type SeriesDay = Prisma.EventGetPayload<{ select: typeof SERIES_DAY_SELECT }>;
type SeriesRow = Pick<SeriesDay, "id" | "date" | "status">;
interface Series {
  parent: SeriesRow;
  days: SeriesRow[];
}

/** The `RawEvent.rawData` keys read here. */
type SeriesRawData = { seriesParent?: boolean; seriesId?: string | null; endDate?: string | null };

const isLive = (event: SeriesRow) => event.status !== "CANCELLED";

/** A cancelled parent with a live day, or a live parent with none. */
const isBroken = ({ parent, days }: Series) => isLive(parent) !== days.some(isLive);

function groupByParent(rows: SeriesDay[]): Series[] {
  const byParent = new Map<string, Series>();
  for (const { parentEvent: parent, ...day } of rows) {
    if (!parent) continue;
    const series = byParent.get(parent.id) ?? { parent, days: [] };
    series.days.push(day);
    byParent.set(parent.id, series);
  }
  return [...byParent.values()];
}

/** Each source's latest raw for the given events, the most trusted source first. */
async function loadLatestRaws(db: Db, eventIds: string[]): Promise<Map<string, SeriesRawData[]>> {
  const raws = await db.rawEvent.findMany({
    where: { eventId: { in: eventIds } },
    select: { eventId: true, sourceId: true, rawData: true },
    orderBy: [{ source: { trustLevel: "desc" } }, { scrapedAt: "desc" }],
  });
  const seen = new Set<string>();
  const byEvent = new Map<string, SeriesRawData[]>();
  for (const { eventId, sourceId, rawData } of raws) {
    const key = `${eventId}:${sourceId}`;
    if (!eventId || seen.has(key)) continue;
    seen.add(key);
    const list = byEvent.get(eventId) ?? [];
    list.push(rawData as SeriesRawData);
    byEvent.set(eventId, list);
  }
  return byEvent;
}

/**
 * The end date an event's own sources give it. Linking a series replaces it, and
 * merge won't put it back: an unchanged raw never reaches the upsert.
 */
function ownEndDate(event: SeriesRow, raws: SeriesRawData[]): Date | null {
  const stated = raws.map((raw) => raw.endDate).find((endDate) => endDate !== undefined);
  if (!stated) return null;
  const endDate = parseUtcNoonDate(stated);
  return endDate > event.date ? endDate : null;
}

/**
 * Turn each broken series matching `parentWhere` back into separate runs.
 *
 * No day is promoted in the cancelled parent's place: an umbrella's days can
 * belong to several kennels. If what remains is still a weekend, the next scrape
 * links it again.
 *
 * @returns how many series were taken apart.
 */
export async function releaseBrokenSeries(db: Db, parentWhere: Prisma.EventWhereInput): Promise<number> {
  const broken = groupByParent(
    await db.event.findMany({
      where: { parentEventId: { not: null }, parentEvent: parentWhere },
      select: SERIES_DAY_SELECT,
    }),
  ).filter(isBroken);
  if (broken.length === 0) return 0;

  const raws = await loadLatestRaws(db, broken.flatMap(({ parent, days }) => [parent.id, ...days.map((d) => d.id)]));
  const rawsOf = (event: SeriesRow) => raws.get(event.id) ?? [];

  let released = 0;
  for (const series of broken) {
    const { parent, days } = series;
    // A source's own umbrella is an event in itself, with or without days.
    if (isLive(parent) && rawsOf(parent).some((raw) => raw.seriesParent === true)) continue;
    if (!(await unlinkSeries(db, series, rawsOf))) continue;
    console.info(`[series-release] ${parent.status} parent ${parent.id}: released ${days.map((d) => d.id).join(", ")}`);
    released++;
  }
  return released;
}

/**
 * Make a series' parent and days separate runs again, each with its own end date.
 * Returns false when the parent changed status since it was read.
 */
async function unlinkSeries(
  db: Db,
  { parent, days }: Series,
  rawsOf: (event: SeriesRow) => SeriesRawData[],
): Promise<boolean> {
  // Unlinking comes last: if a write fails, the series still reads as broken
  // and the next call finishes the job.
  const { count } = await db.event.updateMany({
    // Another source may have restored or cancelled the parent since the read.
    where: { id: parent.id, status: parent.status },
    data: { isSeriesParent: false, endDate: ownEndDate(parent, rawsOf(parent)) },
  });
  if (count === 0) return false;
  for (const day of days) {
    const endDate = ownEndDate(day, rawsOf(day));
    if (endDate) await db.event.updateMany({ where: { id: day.id }, data: { endDate } });
  }
  await db.event.updateMany({ where: { parentEventId: parent.id }, data: { parentEventId: null } });
  return true;
}

/**
 * Take apart the series `parentId` heads, when the same-title linker made it.
 * A series a source states (`seriesId`) is that source's to keep, so it is left
 * whole and `false` is returned.
 */
export async function releaseLinkedSeries(db: Db, parentId: string): Promise<boolean> {
  const rows = await db.event.findMany({ where: { parentEventId: parentId }, select: SERIES_DAY_SELECT });
  const [series] = groupByParent(rows);
  if (!series) return false;
  const ids = [series.parent.id, ...series.days.map((day) => day.id)];
  const raws = await loadLatestRaws(db, ids);
  const rawsOf = (event: SeriesRow) => raws.get(event.id) ?? [];
  if ([...raws.values()].flat().some((raw) => raw.seriesId != null)) return false;
  return unlinkSeries(db, series, rawsOf);
}
