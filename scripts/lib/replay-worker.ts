/**
 * One of the processes `scripts/replay.ts` merges in. It gets the scratch database as DATABASE_URL,
 * takes one source at a time, and exits when the parent disconnects.
 */
import type { RawEventData } from "@/adapters/types";
import { prisma } from "@/lib/db";
import { prepareRowForMerge, processRawEvents } from "@/pipeline/merge";
import { rowForMerge, type StoredRow } from "./replay-rows";

export interface MergeJob {
  sourceId: string;
  rows: StoredRow[];
}

export interface MergeOutcome {
  counts: Record<string, number>;
  /** The fingerprint of each row, in the order the rows came in. */
  fingerprints: string[];
  calledOff: string[];
  errors: string[];
}

export type WorkerMessage = { ready: true } | { outcome: MergeOutcome } | { failure: string };

/** Shift `new Date()` and `Date.now()` by a fixed amount, the same in every worker. */
function shiftClock(offset: number): void {
  const RealDate = Date;
  globalThis.Date = new Proxy(RealDate, {
    construct: (target, args: unknown[], newTarget) =>
      Reflect.construct(target, args.length > 0 ? args : [target.now() + offset], newTarget) as Date,
    get: (target, key) => (key === "now" ? () => target.now() + offset : (Reflect.get(target, key) as unknown)),
  });
}

/** Empty for a row that can't be read: processRawEvents below counts it as an error and goes on, as in production. */
function fingerprintOf(event: RawEventData): string {
  try {
    return prepareRowForMerge(event).fingerprint;
  } catch {
    return "";
  }
}

async function mergeSource({ sourceId, rows }: MergeJob): Promise<MergeOutcome> {
  const batch: RawEventData[] = rows.map((row) => rowForMerge(row.rawData));
  const fingerprints = batch.map(fingerprintOf);
  const result = await processRawEvents(sourceId, batch);
  return {
    counts: {
      rows: rows.length,
      created: result.created,
      updated: result.updated,
      skipped: result.skipped,
      "unknown kennel tags": result.unmatched.length,
      "blocked rows": result.blocked,
      errors: result.eventErrors,
    },
    fingerprints,
    calledOff: [...(result.calledOffRuns?.keys() ?? [])],
    errors: result.eventErrorMessages.slice(0, 3),
  };
}

const send = (message: WorkerMessage): void => void process.send?.(message);
const asText = (err: unknown): string => (err instanceof Error ? (err.stack ?? err.message) : String(err));

async function start(scratchName: string, clockOffset: number): Promise<void> {
  const [{ name }] = await prisma.$queryRaw<{ name: string }[]>`SELECT current_database()::text AS name`;
  if (name !== scratchName) throw new Error(`Refusing to merge into ${name}: it isn't the scratch database.`);

  // Nothing a replay does may reach the network or depend on a local setting.
  delete process.env.GOOGLE_CALENDAR_API_KEY;
  delete process.env.MERGE_FUZZY_DEDUP;
  globalThis.fetch = () => Promise.reject(new Error("replay: no network"));
  shiftClock(clockOffset);

  process.on("message", (job: MergeJob) => {
    mergeSource(job).then(
      (outcome) => send({ outcome }),
      (err: unknown) => send({ failure: asText(err) }),
    );
  });
  process.once("disconnect", () => process.exit(0));
  send({ ready: true });
}

start(process.argv[2], Number(process.argv[3])).catch((err: unknown) => {
  send({ failure: asText(err) });
});
