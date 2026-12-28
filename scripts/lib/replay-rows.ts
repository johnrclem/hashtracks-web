/** Which stored rows a replay (`scripts/replay.ts`) and the golden corpus take, and in what order. */
import type { RawEventData } from "@/adapters/types";
import { isLocalDatabaseUrl } from "@/lib/tzdata-guard";

/** The copy's URL, or an error: this script must never open a connection to another machine. */
export function localCopyUrl(url: string | undefined): URL {
  if (!url) throw new Error("Set DATABASE_URL in the shell to a local copy of production (.env is not read).");
  // node-postgres lets a `host` query parameter override the URL's own host.
  const overridden = URL.canParse(url) && [...new URL(url).searchParams.keys()].some((key) => /^host/i.test(key));
  if (!isLocalDatabaseUrl(url) || overridden) {
    throw new Error("Refusing to run: DATABASE_URL is not a database on this machine.");
  }
  return new URL(url);
}

/** `rawData` as stored: rows from before May 2026 have one `kennelTag` instead of `kennelTags`. */
export type StoredRowData = Omit<RawEventData, "kennelTags"> & { kennelTags?: string[]; kennelTag?: string };

export interface StoredRow {
  id: string;
  rawData: StoredRowData;
}

/** Early iCal rows hold some texts as node-ical gave them: `{ params, val }`. */
const unwrapped = (value: unknown): unknown =>
  value !== null && typeof value === "object" && "val" in value ? value.val : value;

/** The stored row as merge takes it today, as a copy: merge changes the rows it is given. */
export function rowForMerge(stored: StoredRowData): RawEventData {
  const copy = Object.fromEntries(Object.entries(structuredClone(stored)).map(([name, value]) => [name, unwrapped(value)]));
  const { kennelTag, ...row } = copy as unknown as StoredRowData;
  return { ...row, kennelTags: row.kennelTags ?? (kennelTag ? [kennelTag] : []) };
}

/**
 * The current version of every stored row of the sources in `$1`, oldest first: the newest per
 * source, event and page, as merge's `CURRENT_RAW_SQL` (a copy: importing
 * that connects to the database), but one where two were stored at the same instant. A row merge never placed has no event, so
 * its date and kennel tags stand in for it. A processed row without an event is left out: the event
 * was deleted on purpose, and merge doesn't bring it back either.
 */
const UNPLACED = `CASE WHEN r."eventId" IS NULL
  THEN concat_ws('|', r."rawData"->>'date', r."rawData"->>'kennelTags', r."rawData"->>'kennelTag') END`;
const SAME_ROW = `r."sourceId", r."eventId", ${UNPLACED}, r."rawData"->>'sourceUrl'`;
export const CURRENT_ROWS_SQL = `SELECT id, "sourceId", "eventId", "rawData" FROM (
    SELECT DISTINCT ON (${SAME_ROW}) r.id, r."sourceId", r."eventId", r."rawData", r."scrapedAt"
    FROM "RawEvent" r
    WHERE r."sourceId" = ANY($1) AND NOT (r.processed AND r."eventId" IS NULL)
    ORDER BY ${SAME_ROW}, r."scrapedAt" DESC, r.id DESC
  ) current ORDER BY "scrapedAt", id`;

/**
 * Run `work` on every item, at most `limit` at a time, but never two at once that share a key, and
 * those always in list order. The outcome is that of running the list one by one.
 */
export async function inTurn<T>(
  items: readonly T[],
  keysOf: (item: T) => readonly string[],
  limit: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  const waiting = [...items];
  const running = new Set<Promise<void>>();
  const busy = new Set<string>();

  /** The first item none of whose keys is taken, by a running item or by one ahead of it in the list. */
  const nextFree = (): T | undefined => {
    const claimed = new Set(busy);
    const index = waiting.findIndex((item) => {
      const keys = keysOf(item);
      if (keys.every((key) => !claimed.has(key))) return true;
      for (const key of keys) claimed.add(key);
      return false;
    });
    return index === -1 ? undefined : waiting.splice(index, 1)[0];
  };

  while (waiting.length > 0 || running.size > 0) {
    const item = running.size < limit ? nextFree() : undefined;
    if (item === undefined) {
      await Promise.race(running);
      continue;
    }
    const keys = keysOf(item);
    for (const key of keys) busy.add(key);
    const job: Promise<void> = work(item).finally(() => {
      for (const key of keys) busy.delete(key);
      running.delete(job);
    });
    running.add(job);
  }
}
