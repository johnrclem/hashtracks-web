/**
 * Replay the stored source rows through merge on a LOCAL copy of production, and compare two runs.
 * It shows what a change to the pipeline or the shared field readers does to every event.
 *
 *   export DATABASE_URL=postgresql://<you>@localhost:5432/<copy>
 *   npx tsx scripts/replay.ts snapshot /path/before.ndjson.gz      # on main
 *   npx tsx scripts/replay.ts snapshot /path/after.ndjson.gz       # on the branch, same copy
 *   npx tsx scripts/replay.ts diff /path/before.ndjson.gz /path/after.ndjson.gz > report.md
 *
 * `snapshot` options: `--type GOOGLE_CALENDAR` and `--source "<name or id>"`, both repeatable, take
 * a subset. `diff` options: `--samples 3` per field, and `--allow-different-copies`. `diff` exits 0
 * when nothing differs, 1 when something does, 2 on trouble.
 *
 * How it works. Merge skips a row whose fingerprint is stored, and it writes through its own Prisma
 * client and transactions, so neither the copy itself nor one outer transaction would do. The script
 * clones the copy into a scratch database (`CREATE DATABASE … TEMPLATE`), empties the events there,
 * merges the current version of every row again with `processRawEvents`, reads the result and drops
 * the clone. Several processes merge at once, never two for the same kennel. The copy is only read.
 *
 * What the result is, and isn't:
 * - Events rebuilt from scratch, one batch per source, the sources of a kennel in the order they were added. Compare
 *   two snapshots with each other, not one with production.
 * - The current version of a row is merge's own notion: the newest per source, event and page
 *   (`CURRENT_RAW_SQL`), one of them where two were stored at the same instant. Rows merge never placed (an unknown kennel) are replayed too; rows whose
 *   event was deleted on purpose are not.
 * - No network. Only pins the source gives (or a map link spells out) are there, and no towns.
 * - Merge only. Adapters don't run, so a change to one shows only once its output is stored, and
 *   reconcile doesn't cancel anything: status is what merge gives. `calledOff` marks the runs that
 *   merge reports as called off in their name.
 * - The clock is set to noon on the day of the copy's last row, so a snapshot can be reused later.
 *
 * Snapshots hold unscrubbed source text: keep them out of the repo. The report is scrubbed.
 */
import { execFileSync, fork, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createReadStream, createWriteStream } from "node:fs";
import { availableParallelism } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";
import { createGunzip, createGzip } from "node:zlib";
import type { Pool } from "pg";
import { Prisma } from "@/generated/prisma/client";
import { createScriptPool } from "./lib/db-pool";
import { diffSnapshots, filledFields, formatReport, type Snapshot, type SnapshotEvent, type SnapshotMeta } from "./lib/replay-diff";
import { CURRENT_ROWS_SQL, inTurn, localCopyUrl, type StoredRow } from "./lib/replay-rows";
import type { MergeJob, MergeOutcome, WorkerMessage } from "./lib/replay-worker";

/** Merge keeps one core busy, and Postgres needs some too. */
const WORKERS = Math.max(1, Math.min(6, Math.floor(availableParallelism() / 2)));

interface ReplaySource {
  id: string;
  name: string;
  type: string;
  trustLevel: number;
  kennelIds: string[];
}

function poolFor(url: URL): Pool {
  process.env.DATABASE_URL = url.href;
  return createScriptPool();
}

function withDatabase(url: URL, name: string): URL {
  const other = new URL(url);
  other.pathname = `/${name}`;
  return other;
}

async function readSources(pool: Pool, types: string[], names: string[]): Promise<ReplaySource[]> {
  const { rows } = await pool.query<ReplaySource>(
    `SELECT s.id, s.name, s.type::text AS type, s."trustLevel",
            ARRAY(SELECT sk."kennelId" FROM "SourceKennel" sk WHERE sk."sourceId" = s.id ORDER BY 1) AS "kennelIds"
     FROM "Source" s
     WHERE (cardinality($1::text[]) = 0 AND cardinality($2::text[]) = 0)
        OR s.type::text = ANY($1) OR s.id = ANY($2) OR s.name = ANY($2)
     ORDER BY s."createdAt", s.id`,
    [types, names],
  );
  const missing = [
    ...types.filter((t) => !rows.some((s) => s.type === t)),
    ...names.filter((n) => !rows.some((s) => s.id === n || s.name === n)),
  ];
  if (missing.length > 0) throw new Error(`No such source or type: ${missing.join(", ")}`);
  return rows;
}

async function readRows(pool: Pool, sources: ReplaySource[]): Promise<Map<string, StoredRow[]>> {
  const { rows } = await pool.query<StoredRow & { sourceId: string }>(CURRENT_ROWS_SQL, [sources.map((s) => s.id)]);
  return Map.groupBy(rows, (row) => row.sourceId);
}

/** One hash of everything the replay reads: the chosen rows, and the tables merge looks things up in. */
async function hashInput(pool: Pool, sources: ReplaySource[]): Promise<string> {
  const tables = ["Kennel", "KennelAlias", "Region", "Source", "SourceKennel"].map(
    (table) => `(SELECT md5(string_agg(md5(t::text), '' ORDER BY t.id)) FROM "${table}" t)`,
  );
  const { rows } = await pool.query<{ hash: string }>(
    `SELECT md5(concat_ws('-', (SELECT md5(string_agg(md5(r::text), '' ORDER BY r.n)) FROM (SELECT row_number() OVER () AS n, c.* FROM (${CURRENT_ROWS_SQL}) c) r), ${tables.join(", ")})) AS hash`,
    [sources.map((s) => s.id)],
  );
  return rows[0].hash;
}

interface Placed {
  totals: SnapshotMeta["totals"];
  /** `sourceId|fingerprint` → ids of the stored rows with that fingerprint. */
  rowIds: Map<string, string[]>;
  calledOff: Set<string>;
}

/** Ctrl-C, a shell's timeout or a closed terminal: the scratch database is still dropped (`takeSnapshot`). */
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  // `on`, not `once`: tsx ends the process at once when nothing listens any more.
  process.on(signal, () => stop.abort(new Error(`Stopped by ${signal}.`)));
}

async function nextMessage(worker: ChildProcess): Promise<Exclude<WorkerMessage, { failure: string }>> {
  const waiting = new AbortController();
  try {
    const [message] = (await Promise.race([
      once(worker, "message", { signal: waiting.signal }),
      once(worker, "exit", { signal: waiting.signal }).then(([code, signal]) => [{ failure: `a worker exited (${code ?? signal})` }]),
    ])) as [WorkerMessage];
    if ("failure" in message) throw new Error(message.failure);
    return message;
  } finally {
    waiting.abort();
  }
}

async function mergeAll(sources: ReplaySource[], stored: Map<string, StoredRow[]>, scratch: URL, asOf: string): Promise<Placed> {
  const placed: Placed = { totals: {}, rowIds: new Map(), calledOff: new Set() };
  const args = [path.basename(scratch.pathname), String(Date.parse(`${asOf}T12:00:00Z`) - Date.now())];
  const env = { ...process.env, DATABASE_URL: scratch.href };
  const workers = Array.from({ length: Math.min(WORKERS, sources.length) }, () =>
    fork(path.join(__dirname, "lib/replay-worker.ts"), args, { env }),
  );
  // Without its workers the merge below fails, and the caller cleans up.
  stop.signal.addEventListener("abort", () => workers.forEach((w) => w.kill()));
  const idle = [...workers];
  let done = 0;

  const add = (source: ReplaySource, rows: StoredRow[], outcome: MergeOutcome): void => {
    const totals = (placed.totals[source.type] ??= {});
    for (const [name, count] of Object.entries(outcome.counts)) totals[name] = (totals[name] ?? 0) + count;
    rows.forEach((row, i) => {
      const key = `${source.id}|${outcome.fingerprints[i]}`;
      placed.rowIds.set(key, [...(placed.rowIds.get(key) ?? []), row.id]);
    });
    for (const eventId of outcome.calledOff) placed.calledOff.add(eventId);
    for (const message of outcome.errors) console.error(`  ${source.name}: ${message}`);
    done += 1;
    if (done % 50 === 0) console.error(`  ${done}/${sources.length} sources`);
  };

  const mergeSource = async (source: ReplaySource): Promise<void> => {
    const worker = idle.pop();
    if (!worker) throw new Error("no idle worker");
    const rows = stored.get(source.id) ?? [];
    const answer = nextMessage(worker);
    worker.send({ sourceId: source.id, rows } satisfies MergeJob);
    const message = await answer.catch((err: Error) => {
      throw new Error(`${source.name}: ${err.message}`);
    });
    if (!("outcome" in message)) throw new Error("unexpected answer from a worker");
    add(source, rows, message.outcome);
    idle.push(worker);
  };

  try {
    await Promise.all(workers.map(nextMessage));
    await inTurn(sources, (s) => s.kennelIds, workers.length, mergeSource);
  } finally {
    // Wait for them to go, or a merge still running would go on in a database about to be dropped.
    await Promise.all(
      workers.filter((w) => w.exitCode === null && w.signalCode === null).map((w) => {
        const gone = once(w, "exit");
        w.kill();
        return gone;
      }),
    );
  }
  return placed;
}

/** Event columns a snapshot leaves out: they differ on every run, or merge doesn't set them. */
const NOT_COMPARED = new Set<string>([
  "id", "kennelId", "parentEventId", "createdAt", "updatedAt", "listedAfterDayAt", "adminCancelledAt",
  "adminCancelledBy", "adminCancellationReason", "adminAuditLog", "isManualEntry", "submittedByUserId",
]);
// Read from the schema, so that a new column is compared without anybody thinking of this script.
const EVENT_COLUMNS = Object.fromEntries(
  Object.keys(Prisma.EventScalarFieldEnum).filter((name) => !NOT_COMPARED.has(name)).map((name) => [name, true]),
);

const EVENT_RELATIONS = {
  id: true, date: true, dateUtc: true, endDate: true,
  kennel: { select: { kennelCode: true } },
  parentEvent: { select: { date: true, title: true } },
  eventKennels: { where: { isPrimary: false }, select: { kennel: { select: { kennelCode: true } } } },
  eventLinks: { select: { url: true, label: true } },
  rawEvents: { select: { sourceId: true, fingerprint: true } },
} as const;

const PAGE = 5000;

async function readEvents(sources: ReplaySource[], placed: Placed): Promise<SnapshotEvent[]> {
  const { prisma } = await import("@/lib/db");
  const { refreshScheduleOnlyFlags } = await import("@/pipeline/kennel-evidence");
  await refreshScheduleOnlyFlags("all"); // as src/pipeline/scrape.ts does after merge

  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const byName = (a: string, b: string) => a.localeCompare(b);
  const day = (date: Date | null | undefined) => date?.toISOString().slice(0, 10);
  const readPage = (after: string | undefined) =>
    prisma.event.findMany({
      select: { ...EVENT_COLUMNS, ...EVENT_RELATIONS }, orderBy: { id: "asc" }, take: PAGE, ...(after ? { where: { id: { gt: after } } } : {}),
    });

  const events: SnapshotEvent[] = [];
  let page = await readPage(undefined);
  while (page.length > 0) {
    for (const e of page) {
      const backing = [...new Set(e.rawEvents.map((r) => r.sourceId))]
        .flatMap((id) => sourceById.get(id) ?? [])
        .sort((a, b) => b.trustLevel - a.trustLevel || byName(a.name, b.name));
      const { id, date, dateUtc, endDate, kennel, parentEvent, eventKennels, eventLinks, rawEvents, ...columns } = e;
      const fields = filledFields({
        ...columns,
        kennel: kennel.kennelCode,
        date: day(date),
        dateUtc: dateUtc?.toISOString(),
        endDate: day(endDate),
        partOf: parentEvent ? `${day(parentEvent.date) ?? ""} ${parentEvent.title ?? ""}` : undefined,
        coHosts: eventKennels.map((k) => k.kennel.kennelCode).sort(byName),
        links: eventLinks.map((l) => `${l.label}: ${l.url}`).sort(byName),
        calledOff: placed.calledOff.has(id) || undefined,
      });
      events.push({
        rows: rawEvents.flatMap((r) => placed.rowIds.get(`${r.sourceId}|${r.fingerprint}`) ?? []).sort(byName),
        type: backing[0]?.type ?? "(no source)",
        sources: backing.map((s) => s.name),
        fields,
      });
    }
    page = await readPage(page.at(-1)?.id);
  }
  // Event ids are new on every run, so order the file by something that isn't.
  const key = (e: SnapshotEvent) => `${String(e.fields.kennel)} ${String(e.fields.date)} ${e.rows[0] ?? ""}`;
  return events.map((event) => ({ event, key: key(event) })).sort((a, b) => (a.key < b.key ? -1 : 1)).map(({ event }) => event);
}

function commitName(): string {
  const git = (...args: string[]) => execFileSync("/usr/bin/git", args, { encoding: "utf8" }).trim();
  const dirty = git("status", "--porcelain", "--untracked-files=no") === "" ? "" : " with uncommitted changes";
  return `${git("rev-parse", "--short", "HEAD")}${dirty}`;
}

const SCRATCH_PREFIX = "replay_scratch_";

let lapStart = performance.now();
/** Say on stderr how long the step that just ended took. */
function lap(step: string): void {
  const now = performance.now();
  console.error(`  ${step}: ${((now - lapStart) / 1000).toFixed(1)} s`);
  lapStart = now;
  stop.signal.throwIfAborted();
}

/** Drop the clones of earlier runs that were killed before they could. */
async function dropAbandoned(admin: Pool): Promise<void> {
  const { rows } = await admin.query<{ name: string }>(
    `SELECT datname AS name FROM pg_database WHERE datname ~ '^${SCRATCH_PREFIX}[0-9]+$'`,
  );
  for (const { name } of rows) {
    if (!isRunning(Number(name.slice(SCRATCH_PREFIX.length)))) await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  }
}

function isRunning(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

async function takeSnapshot(copy: URL, types: string[], names: string[]): Promise<Snapshot> {
  const scratchName = `${SCRATCH_PREFIX}${process.pid}`;
  const admin = poolFor(withDatabase(copy, "postgres"));
  const copyName = decodeURIComponent(copy.pathname.slice(1));
  if (copyName.startsWith(SCRATCH_PREFIX)) throw new Error(`Rename ${copyName}: databases called ${SCRATCH_PREFIX}… are dropped.`);
  const scratch = withDatabase(copy, scratchName);
  const dropScratch = () => admin.query(`DROP DATABASE IF EXISTS "${scratchName}" WITH (FORCE)`);
  const logError = console.error;
  let pool: Pool | undefined;
  try {
    await dropAbandoned(admin);
    await admin.query(`CREATE DATABASE "${scratchName}" TEMPLATE "${copyName.replaceAll('"', '""')}"`);
    // The clone is thrown away, so waiting for the disk on every commit buys nothing.
    await admin.query(`ALTER DATABASE "${scratchName}" SET synchronous_commit = off`);
    lap("clone");

    // From here on DATABASE_URL is the clone: src/lib/db.ts, imported by readEvents, connects to it too.
    pool = poolFor(scratch);
    const sources = await readSources(pool, types, names);
    const stored = await readRows(pool, sources);
    const input = await hashInput(pool, sources);
    lap("read rows");
    const last = await pool.query<{ day: string }>(`SELECT to_char(max("scrapedAt"), 'YYYY-MM-DD') AS day FROM "RawEvent"`);
    const asOf = last.rows[0].day;
    await pool.query('TRUNCATE "Event", "RawEvent" CASCADE');

    const placed = await mergeAll(sources, stored, scratch, asOf);
    lap("merge");
    const events = await readEvents(sources, placed);
    lap("read events");
    const scope = [...types, ...names].join(", ") || "every source";
    return { meta: { commit: commitName(), input, scope, asOf, totals: placed.totals }, events };
  } catch (err) {
    throw stop.signal.aborted ? stop.signal.reason : err;
  } finally {
    // Dropping the clone cuts the app pool's idle connections, and src/lib/db.ts logs each one.
    console.error = (...args: unknown[]) => {
      if (!String(args[0]).startsWith("[db] idle")) logError(...args);
    };
    try {
      await pool?.end();
      await dropScratch();
      await admin.end();
    } finally {
      console.error = logError;
    }
  }
}

async function writeSnapshot(file: string, { meta, events }: Snapshot): Promise<void> {
  function* lines() {
    yield `${JSON.stringify(meta)}\n`;
    for (const event of events) yield `${JSON.stringify(event)}\n`;
  }
  await pipeline(Readable.from(lines()), createGzip({ level: 1 }), createWriteStream(file));
}

async function readSnapshot(file: string): Promise<Snapshot> {
  let meta: SnapshotMeta | undefined;
  const events: SnapshotEvent[] = [];
  // pipeline() rather than pipe(), so a missing or cut-off file is an error, not a short snapshot.
  await pipeline(createReadStream(file), createGunzip(), async (unzipped: AsyncIterable<Buffer>) => {
    for await (const line of createInterface({ input: Readable.from(unzipped), crlfDelay: Infinity })) {
      if (meta) events.push(JSON.parse(line) as SnapshotEvent);
      else meta = JSON.parse(line) as SnapshotMeta;
    }
  });
  if (!meta) throw new Error(`${file} is empty`);
  return { meta, events };
}

const USAGE = `usage:
  npx tsx scripts/replay.ts snapshot <out.ndjson.gz> [--type <SOURCE_TYPE>]… [--source <name or id>]…
  npx tsx scripts/replay.ts diff <before.ndjson.gz> <after.ndjson.gz> [--samples <n>] [--allow-different-copies]`;

async function runSnapshot(file: string, types: string[], names: string[]): Promise<number> {
  const copy = localCopyUrl(process.env.DATABASE_URL);
  const started = performance.now();
  const snapshot = await takeSnapshot(copy, types, names);
  await writeSnapshot(file, snapshot);
  const seconds = Math.round((performance.now() - started) / 1000);
  console.error(`${snapshot.events.length} events in ${seconds} s → ${file}`);
  console.error(snapshot.meta.totals);
  return 0;
}

async function runDiff(files: string[], samples: number, allowDifferentCopies: boolean): Promise<number> {
  const [before, after] = [await readSnapshot(files[0]), await readSnapshot(files[1])];
  if (before.meta.input !== after.meta.input && !allowDifferentCopies) {
    throw new Error(
      "The snapshots read different data (another copy, or another --type/--source). Take both from one untouched copy, " +
        "or pass --allow-different-copies.",
    );
  }
  const diff = diffSnapshots(before, after);
  process.stdout.write(formatReport(before, after, diff, samples));
  return diff.identical ? 0 : 1;
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      type: { type: "string", multiple: true, default: [] },
      source: { type: "string", multiple: true, default: [] },
      samples: { type: "string", default: "3" },
      "allow-different-copies": { type: "boolean", default: false },
    },
  });
  const [mode, ...files] = positionals;
  const samples = Number(values.samples);
  if (mode === "snapshot" && files.length === 1) return runSnapshot(files[0], values.type, values.source);
  if (mode === "diff" && files.length === 2 && Number.isInteger(samples) && samples > 0) {
    return runDiff(files, samples, values["allow-different-copies"]);
  }
  console.error(USAGE);
  return 2;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(2);
  },
);
