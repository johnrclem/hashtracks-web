/**
 * Takes a run's details off an event once its calendar entry is emptied (#3616) or drops one of them (#4110).
 *
 * Clubs reuse a repeating entry: the 21 September slot was "DIM #400" with a
 * venue and a description, then became a bare "DIM #". Merge reads a missing
 * field as "no news" and keeps the stored one, so the event went on showing run
 * 400, its venue and its text on a date nobody had posted a run for.
 *
 * Merge can't tell this case apart by itself: many blank entries sit on events
 * whose details another source supplied. So this pass clears a value only when
 * - the same entry (one calendar URL) now has no run number, hare, venue or text,
 * - an earlier version of that entry stated the value, and
 * - no other entry or source on the event states one.
 *
 * An entry that keeps its run but drops one detail (the hares, the price) loses only that one, and only
 * while the event still shows what the entry used to say and the entry's text no longer mentions it: a
 * detail that is still written there was missed by the adapter, not dropped by the club.
 *
 * Only upcoming events: clubs also blank old entries, and that history stays.
 * It works from what is listed now, not from what changed, so it also puts the
 * details back when the entry returns with its old text. Merge skips that row,
 * because its fingerprint is already stored.
 */

import type { RawEventData } from "@/adapters/types";
import type { Prisma, SourceType } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { parseUtcNoonDate, toIsoDateString } from "@/lib/date";
import { isSameValue, rebuiltEventData, sanitizeHares, sanitizeLocation, sanitizeTitle } from "./merge";
import { MASS_CANCEL_FRACTION, MASS_CANCEL_MIN } from "./reconcile";

export interface EmptiedEntriesArgs {
  sourceId: string;
  sourceType: SourceType;
  trustLevel: number;
  scrapedEvents: RawEventData[];
}

export interface EmptiedEntriesResult {
  cleared: number;
  restored: number;
}

/** Each detail an entry can state, and the event columns that go with it. */
const DETAILS = [
  { columns: ["runNumber"], read: (row) => row.runNumber },
  { columns: ["description"], read: (row) => row.description?.trim() },
  { columns: ["haresText"], read: (row) => sanitizeHares(row.hares) },
  {
    columns: ["locationName", "locationStreet", "locationCity", "locationAddress", "latitude", "longitude"],
    read: (row) => sanitizeLocation(row.location) ?? row.locationStreet ?? row.locationUrl ?? row.latitude,
  },
  { columns: ["cost"], read: (row) => row.cost },
  { columns: ["eventLabel"], read: (row) => row.eventLabel },
  { columns: ["trailType"], read: (row) => row.trailType },
  { columns: ["trailLengthText", "trailLengthMinMiles", "trailLengthMaxMiles"], read: (row) => row.trailLengthText },
  { columns: ["difficulty"], read: (row) => row.difficulty },
  { columns: ["dogFriendly"], read: (row) => row.dogFriendly },
  { columns: ["prelube"], read: (row) => row.prelube },
  { columns: ["onAfter"], read: (row) => row.onAfter },
] as const satisfies ReadonlyArray<{
  columns: readonly (keyof Prisma.EventSelect)[];
  read: (row: RawEventData) => unknown;
}>;

/** Run number, description, hares and venue: what makes an entry a posted run. With none of them it is blank. */
const RUN_DETAILS = DETAILS.slice(0, 4);

const EVENT_SELECT = {
  id: true, kennelId: true, date: true, title: true, updatedAt: true,
  runNumber: true, description: true, haresText: true,
  locationName: true, locationStreet: true, locationCity: true, locationAddress: true, latitude: true, longitude: true,
  cost: true, eventLabel: true, trailType: true,
  trailLengthText: true, trailLengthMinMiles: true, trailLengthMaxMiles: true,
  difficulty: true, dogFriendly: true, prelube: true, onAfter: true,
  rawEvents: { select: { sourceId: true, rawData: true } },
} as const satisfies Prisma.EventSelect;

type StoredEvent = Prisma.EventGetPayload<{ select: typeof EVENT_SELECT }>;

const states = (value: unknown) => value != null && value !== "";
const isBlank = (row: RawEventData) => !RUN_DETAILS.some(({ read }) => states(read(row)));
const showsNoRun = (event: StoredEvent) =>
  event.runNumber == null && !event.description && !event.haresText && !event.locationName;

const plain = (text: string) => text.toLowerCase().replaceAll(/\s+/g, " ").trim();

/**
 * Whether the entry's title or text still has the shown value in it. A yes or no (dogs allowed) is there
 * if dogs are, and the hares if one of them is: the text may join their names in another way.
 */
function mentions(entry: RawEventData, column: string, value: unknown): boolean {
  const text = plain(`${entry.title ?? ""} ${entry.description ?? ""}`);
  if (typeof value === "boolean") return text.includes("dog");
  const shown = plain(String(value));
  const parts = column === "haresText" ? shown.split(/,|&| and /) : [shown];
  return parts.map((part) => part.trim()).some((part) => part !== "" && text.includes(part));
}

/** The scraped rows that are one calendar entry each, by URL. */
function entriesByUrl(rows: RawEventData[]): Map<string, RawEventData> {
  const entries = new Map<string, RawEventData>();
  const shared = new Set<string>();
  for (const row of rows) {
    if (!row.sourceUrl) continue;
    if (entries.has(row.sourceUrl)) shared.add(row.sourceUrl);
    entries.set(row.sourceUrl, row);
  }
  for (const url of shared) entries.delete(url);
  return entries;
}

/** The upcoming events this source has reported and may rewrite, on the dates it has an entry for. */
function loadCandidates(sourceId: string, trustLevel: number, entries: RawEventData[]) {
  return prisma.event.findMany({
    where: {
      date: { gte: new Date(), in: [...new Set(entries.map((row) => row.date))].map(parseUtcNoonDate) },
      status: "CONFIRMED",
      isCanonical: true,
      isManualEntry: false,
      adminCancelledAt: null,
      isSeriesParent: false,
      parentEventId: null,
      trustLevel: { lte: trustLevel },
      rawEvents: { some: { sourceId } },
    },
    select: EVENT_SELECT,
  });
}

/** The columns to rewrite for a blank entry: what only its earlier versions stated. */
function columnsToClear(event: StoredEvent, entry: RawEventData, earlier: RawEventData[], others: RawEventData[]) {
  const columns: string[] = DETAILS
    .filter(({ read }) => earlier.some((row) => states(read(row))) && !others.some((row) => states(read(row))))
    .flatMap(({ columns: names }) => [...names]);
  const showsTitleOf = (row: RawEventData) => sanitizeTitle(row.title) === event.title;
  if (event.title && earlier.some(showsTitleOf) && !others.some(showsTitleOf) && !showsTitleOf(entry)) {
    columns.push("title");
  }
  return columns;
}

/** The columns of each detail a filled entry has dropped while the event still shows it. */
function columnsDropped(event: StoredEvent, entry: RawEventData, earlier: RawEventData[], others: RawEventData[]): string[] {
  return DETAILS
    .filter(({ columns, read }) => {
      const shown = event[columns[0]];
      return states(shown) && !states(read(entry)) && !mentions(entry, columns[0], shown)
        && earlier.some((row) => isSameValue(read(row), shown)) && !others.some((row) => states(read(row)));
    })
    .flatMap(({ columns }) => [...columns]);
}

/** The empty columns of each detail an entry has again after a version without it. */
function columnsReturned(event: StoredEvent, entry: RawEventData, earlier: RawEventData[]): string[] {
  const empty = new Set(Object.entries(event).filter(([, value]) => value == null).map(([column]) => column));
  return DETAILS
    .filter(({ columns, read }) =>
      empty.has(columns[0]) && states(read(entry)) && earlier.some((row) => !states(read(row))))
    .flatMap(({ columns }) => columns.filter((column) => empty.has(column)));
}

interface EventWrite {
  event: StoredEvent;
  kind: keyof EmptiedEntriesResult;
  data: Prisma.EventUpdateManyMutationInput;
}

/** The one entry this scrape lists for the event, with its earlier versions and every other row on the event. */
function findEntry(event: StoredEvent, entries: Map<string, RawEventData>, sourceId: string) {
  const date = toIsoDateString(event.date);
  const rows = event.rawEvents.map(({ sourceId: from, rawData }) => ({ from, row: rawData as unknown as RawEventData }));
  const urls = new Set(rows.filter(({ from }) => from === sourceId).map(({ row }) => row.sourceUrl ?? ""));
  const listed = [...urls].flatMap((url) => entries.get(url) ?? []).filter((row) => row.date === date);
  // Two entries on one event: the other one still speaks for it.
  if (listed.length !== 1) return null;
  const [entry] = listed;
  const isThisEntry = ({ from, row }: (typeof rows)[number]) => from === sourceId && row.sourceUrl === entry.sourceUrl;
  return {
    entry,
    earlier: rows.filter(isThisEntry).map(({ row }) => row),
    others: rows.filter((r) => !isThisEntry(r)).map(({ row }) => row),
  };
}

/** What to write to an event whose entry lost or regained details, or null to leave it alone. */
async function planWrite(
  event: StoredEvent,
  entries: Map<string, RawEventData>,
  { sourceId, sourceType, trustLevel }: EmptiedEntriesArgs,
): Promise<EventWrite | null> {
  const found = findEntry(event, entries, sourceId);
  if (!found) return null;
  const { entry, earlier, others } = found;
  const current: Record<string, unknown> = event;
  const rebuild = (row: RawEventData): Promise<Record<string, unknown>> => rebuiltEventData({
    kennelId: event.kennelId, row: { ...row }, trustLevel, sourceType, stored: event,
  });

  let kind: EventWrite["kind"] = "cleared";
  let columns: string[];
  if (isBlank(entry)) {
    // Nothing but its title left: not worth a rewrite.
    if (showsNoRun(event)) return null;
    columns = columnsToClear(event, entry, earlier, others);
  } else {
    const returned = columnsReturned(event, entry, earlier);
    const dropped = columnsDropped(event, entry, earlier, others);
    if (dropped.length === 0) kind = "restored";
    columns = [...dropped, ...returned];
    // The title only if it is the blank entry's: another source may have given it.
    const blank = returned.length > 0 ? earlier.findLast(isBlank) : undefined;
    if (blank && sanitizeTitle(entry.title) && (event.title == null || event.title === (await rebuild(blank)).title)) {
      columns.push("title");
    }
  }
  if (columns.length === 0) return null;

  const rebuilt = await rebuild(entry);
  const data = Object.fromEntries(
    columns.filter((column) => (rebuilt[column] ?? null) !== (current[column] ?? null))
      .map((column) => [column, rebuilt[column] ?? null]),
  );
  return Object.keys(data).length > 0 ? { event, kind, data } : null;
}

/**
 * Clear the details that entries in this scrape have dropped, and put back those
 * they have again. Call it only after a clean scrape.
 */
export async function settleEmptiedEntries(args: EmptiedEntriesArgs): Promise<EmptiedEntriesResult> {
  const result: EmptiedEntriesResult = { cleared: 0, restored: 0 };
  if (args.sourceType !== "GOOGLE_CALENDAR") return result;
  const entries = entriesByUrl(args.scrapedEvents);
  const today = toIsoDateString(new Date());
  const upcoming = [...entries.values()].filter((row) => row.date >= today);
  if (upcoming.length === 0) return result;

  const writes: EventWrite[] = [];
  for (const event of await loadCandidates(args.sourceId, args.trustLevel, upcoming)) {
    const write = await planWrite(event, entries, args);
    if (write) writes.push(write);
  }

  // A calendar switched to "free/busy only", or a parser bug, blanks everything at once.
  const clears = writes.filter(({ kind }) => kind === "cleared").length;
  if (clears > MASS_CANCEL_MIN && clears > upcoming.length * MASS_CANCEL_FRACTION) {
    console.warn(
      `[emptied-entries] ${clears} of ${upcoming.length} entries look emptied for ${args.sourceId}; cleared none`,
    );
    return result;
  }
  for (const { event: { id, updatedAt }, kind, data } of writes) {
    // Another source's scrape may have changed the event since; the next scrape looks again.
    const { count } = await prisma.event.updateMany({ where: { id, updatedAt, adminCancelledAt: null }, data });
    result[kind] += count;
    if (count > 0) console.info(`[emptied-entries] ${kind} ${Object.keys(data).join(", ")} on event ${id}`);
  }
  return result;
}
