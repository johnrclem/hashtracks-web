/**
 * Keeps "CANCELLED" on a run that a source calls off and that is still on here.
 *
 * An adapter whose source cancels a run by typing it into the name keeps that
 * row out of `events`, so that reconcile can cancel the stored run. Reconcile
 * can't always do that: another source still lists the run, the run is today's
 * (past noon UTC it is outside an `upcomingOnly` window), the mass-cancel
 * breaker tripped, or the scrape had an error. The run then stays on, and
 * without its row it would keep its old name and look live. So the row is
 * merged after all, as the source shows it.
 */

import type { CancelledRun, MergeResult, RawEventData } from "@/adapters/types";
import { prisma } from "@/lib/db";
import { parseUtcNoonDate, toIsoDateString } from "@/lib/date";
import { resolveKennelTag } from "./kennel-resolver";
import { processRawEvents } from "./merge";

/** The kennel and day of each row, or null for a tag that resolves to no kennel. */
async function slotsOf(rows: readonly RawEventData[], sourceId: string) {
  return Promise.all(rows.map(async (row) => {
    const { kennelId } = await resolveKennelTag(row.kennelTags[0], sourceId);
    return kennelId ? { kennelId, date: row.date, key: `${kennelId}:${row.date}` } : null;
  }));
}

/**
 * Merge each called-off row (`CancelledRun.asListed`) whose run is still on.
 * Call it after reconcile, whether or not reconcile ran.
 *
 * A row is left out when its kennel has no run stored that day (merge would
 * create one), has a cancelled one (merge would restore it), or has another run
 * in this scrape that day (merge could put the name on that one).
 *
 * @returns the merge's result, or null when there was nothing to merge.
 */
export async function showCalledOffRows(
  sourceId: string,
  cancelledRuns: readonly CancelledRun[],
  scrapedEvents: readonly RawEventData[],
): Promise<MergeResult | null> {
  const rows = cancelledRuns.flatMap((run) => run.asListed ?? []);
  if (rows.length === 0) return null;

  const slots = await slotsOf(rows, sourceId);
  const days = slots.flatMap((slot) => (slot ? [{ kennelId: slot.kennelId, date: parseUtcNoonDate(slot.date) }] : []));
  if (days.length === 0) return null;
  const stored = await prisma.event.findMany({
    where: { OR: days, isCanonical: true },
    select: { kennelId: true, date: true, status: true },
  });
  const keyOf = (e: (typeof stored)[number]) => `${e.kennelId}:${toIsoDateString(e.date)}`;
  const on = new Set(stored.filter((e) => e.status === "CONFIRMED").map(keyOf));
  const cancelled = new Set(stored.filter((e) => e.status === "CANCELLED").map(keyOf));
  const dates = new Set(rows.map((row) => row.date));
  const listed = new Set(
    (await slotsOf(scrapedEvents.filter((e) => dates.has(e.date)), sourceId)).map((slot) => slot?.key),
  );

  const stillOn = rows.filter((_row, i) => {
    const key = slots[i]?.key;
    return key !== undefined && on.has(key) && !cancelled.has(key) && !listed.has(key);
  });
  return stillOn.length > 0 ? processRawEvents(sourceId, stillOn) : null;
}
