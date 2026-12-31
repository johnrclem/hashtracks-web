import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { DISPLAY_EVENT_WHERE } from "@/lib/event-filters";
import { DAY_MS } from "@/lib/kennel-status";
import { matchJointRun, type JointRunCandidate, type JointRunMatch } from "./joint-run-rule";

/** Runs this long past are still refreshed: a source may name the hares afterwards. */
const PAST_DAYS = 7;

const CANDIDATE_SELECT = {
  id: true,
  kennelId: true,
  date: true,
  runNumber: true,
  title: true,
  description: true,
  haresText: true,
  startTime: true,
  sourceUrl: true,
  latitude: true,
  longitude: true,
  kennel: { select: { shortName: true, fullName: true, kennelCode: true, region: true, latitude: true, longitude: true } },
  eventKennels: { select: { kennelId: true } },
} satisfies Prisma.EventSelect;

/** Runs with a card of their own that a kennel posted, not one its schedule projects. */
const CANDIDATE_WHERE = {
  ...DISPLAY_EVENT_WHERE,
  isScheduleOnly: false,
  isSeriesParent: false,
} satisfies Prisma.EventWhereInput;

export interface JointPair {
  a: JointRunCandidate;
  b: JointRunCandidate;
  match: Exclude<JointRunMatch, null>;
}

/** Every pair of events dated `date` that is, or may be, one run. */
export async function findJointPairs(db: Pick<PrismaClient, "event">, date: Prisma.DateTimeFilter): Promise<JointPair[]> {
  const events = await db.event.findMany({
    where: { ...CANDIDATE_WHERE, date },
    select: CANDIDATE_SELECT,
    orderBy: [{ date: "asc" }, { id: "asc" }],
  });
  const pairs: JointPair[] = [];
  for (const [i, a] of events.entries()) {
    for (let j = i + 1; j < events.length && events[j].date.getTime() === a.date.getTime(); j++) {
      const b = events[j];
      const match = matchJointRun(a, b);
      if (match) pairs.push({ a, b, match });
    }
  }
  return pairs;
}

/** The rows of the linked pairs, in both directions, so each event reads its own links. */
export function toJointRows(pairs: readonly JointPair[]): { eventId: string; jointEventId: string }[] {
  return pairs.filter((p) => p.match === "linked").flatMap(({ a, b }) => [
    { eventId: a.id, jointEventId: b.id },
    { eventId: b.id, jointEventId: a.id },
  ]);
}

/**
 * Bring the links of upcoming and just-held runs up to date, from scratch: many
 * places besides a scrape change an event. A pair an admin dismissed keeps its
 * row, so it isn't linked again. Returns the rows added and removed.
 */
export async function refreshJointRuns(
  db: Pick<PrismaClient, "event" | "jointRun">,
  now: Date = new Date(),
): Promise<{ added: number; removed: number }> {
  const inWindow = { gte: new Date(now.getTime() - PAST_DAYS * DAY_MS) };
  const rows = toJointRows(await findJointPairs(db, inWindow));
  const stored = await db.jointRun.findMany({
    where: { OR: [{ event: { date: inWindow } }, { jointEvent: { date: inWindow } }] },
    select: { eventId: true, jointEventId: true, dismissedAt: true },
  });

  const key = (row: { eventId: string; jointEventId: string }) => `${row.eventId} ${row.jointEventId}`;
  const wanted = new Set(rows.map(key));
  const known = new Set(stored.map(key));
  const missing = rows.filter((row) => !known.has(key(row)));
  const stale = stored.filter((row) => !row.dismissedAt && !wanted.has(key(row)));

  // Two dispatches can overlap, so another one may have added a row since. Adding comes first: it
  // fails when an event was deleted meanwhile, and then nothing has changed that the caller misses.
  const added = missing.length === 0 ? 0 : (await db.jointRun.createMany({ data: missing, skipDuplicates: true })).count;
  const removed = stale.length === 0 ? 0 : (await db.jointRun.deleteMany({
    where: { dismissedAt: null, OR: stale.map(({ eventId, jointEventId }) => ({ eventId, jointEventId })) },
  })).count;
  return { added, removed };
}
