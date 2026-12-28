/**
 * Check, update or rebuild the golden corpus (docs/ops/system.md#golden-corpus).
 *
 *   npx tsx scripts/golden-corpus.ts check     # compare with the stored results; exit 1 when they differ
 *   npx tsx scripts/golden-corpus.ts update    # store today's results, after reading what `check` says
 *   npx tsx scripts/golden-corpus.ts drop <id>…   # take rows out that shouldn't be public
 *   DATABASE_URL=postgresql://<you>@localhost:5432/<copy> npx tsx scripts/golden-corpus.ts build
 *
 * `build` picks new rows from a local copy of production and is rarely needed. It takes the current
 * rows behind visible events, drops every row that could hold something private (`unsafeReason`),
 * and prints how many it left out and why, and the two-word hare names it kept. Read those names, the
 * titles and the descriptions before committing a rebuilt corpus: the repo is public.
 */
import { createHash } from "node:crypto";
import { COUNTED_DETAILS } from "@/lib/counted-details";
import { compareWithStored, NAME_REASONS, processRow, publicRow, readCorpus, readExcluded, readResults, unsafeReason, writeCorpus, writeExcluded, writeResults, type CorpusRow } from "./lib/golden-corpus";
import { createScriptPool } from "./lib/db-pool";
import { CURRENT_ROWS_SQL, localCopyUrl, rowForMerge, type StoredRowData } from "./lib/replay-rows";

const TARGET = 2000;
/** The smallest source types still get this many rows, or as many as they have. */
const MIN_PER_TYPE = 40;
const MAX_DESCRIPTION = 1500;
/** Above this share of rows with somebody's own name, a source's hares are people, not hash names. */
const MAX_NAMED_SHARE = 0.1;
const RUN_NUMBER_IN_TEXT_RE = /\b(?:run|trail|hash)[ \t:#]{0,4}(?:(?:no\.?|number)[ \t:#]{0,4})?\d{2,4}\b/i;

function check(): boolean {
  const { identical, report } = compareWithStored();
  process.stdout.write(report);
  return identical;
}

interface Candidate extends CorpusRow {
  /** Its description states a detail after a label, or a run number: what the shared reader is for. */
  labelled: boolean;
}

function hasLabelledDetail({ description }: { description?: string | null }): boolean {
  if (!description) return false;
  return RUN_NUMBER_IN_TEXT_RE.test(description) || COUNTED_DETAILS.some((d) => d.patterns.some((p) => p.test(description)));
}

/** Up to `count` rows, one source after the other, so a source with 5,000 rows doesn't crowd out the rest. */
function takeAcrossSources(rows: Candidate[], count: number): Candidate[] {
  const bySource = Map.groupBy(rows, (row) => row.source);
  const taken: Candidate[] = [];
  const longest = Math.max(0, ...[...bySource.values()].map((list) => list.length));
  for (let round = 0; round < longest; round += 1) {
    const layer = [...bySource.values()].flatMap((list) => list.slice(round, round + 1));
    taken.push(...layer.slice(0, count - taken.length));
    if (taken.length >= count) break;
  }
  return taken;
}

/** Half labelled, half anything else; either half makes up for the other when a type runs short. */
function pick(rows: Candidate[], count: number): Candidate[] {
  const labelled = takeAcrossSources(rows.filter((r) => r.labelled), Math.ceil(count / 2));
  const others = takeAcrossSources(rows.filter((r) => !r.labelled), count - labelled.length);
  const chosen = new Set([...labelled, ...others]);
  return [...chosen, ...takeAcrossSources(rows.filter((r) => !chosen.has(r)), count - chosen.size)];
}

async function build(): Promise<void> {
  localCopyUrl(process.env.DATABASE_URL);
  const pool = createScriptPool({ readOnly: true });
  const { rows } = await pool.query<{ id: string; rawData: StoredRowData; type: string; source: string }>(
    `SELECT r.id, r."rawData", s.type::text AS type, s.name AS source
     FROM (${CURRENT_ROWS_SQL}) r
     JOIN "Source" s ON s.id = r."sourceId"
     JOIN "Event" e ON e.id = r."eventId"
     JOIN "Kennel" k ON k.id = e."kennelId"
     WHERE e.status = 'CONFIRMED' AND e."isCanonical" AND NOT e."isManualEntry" AND NOT k."isHidden"
     ORDER BY s.name, md5(r.id)`,
    [(await pool.query<{ id: string }>('SELECT id FROM "Source"')).rows.map((s) => s.id)],
  );
  await pool.end();

  const leftOut = new Map<string, number>();
  const candidates: Candidate[] = [];
  const withHares = new Map<string, number>();
  const named = new Map<string, number>();
  const seen = new Set<string>();
  const available = new Map<string, number>();
  for (const { id: rawId, rawData, type, source } of rows) {
    available.set(type, (available.get(type) ?? 0) + 1);
    const id = createHash("sha256").update(rawId).digest("hex").slice(0, 10);
    const row = publicRow(rowForMerge(rawData), id);
    // A weekly entry repeats the same text for years; one of them is enough.
    const text = JSON.stringify([source, row.title, row.description, row.hares, row.location]);
    const tooLong = (row.description?.length ?? 0) > MAX_DESCRIPTION ? "long description" : null;
    const reason = tooLong ?? (seen.has(text) ? "repeat" : unsafeReason(row));
    seen.add(text);
    if (row.hares && reason !== "repeat") withHares.set(source, (withHares.get(source) ?? 0) + 1);
    if (reason) {
      if (NAME_REASONS.has(reason)) named.set(source, (named.get(source) ?? 0) + 1);
      leftOut.set(reason, (leftOut.get(reason) ?? 0) + 1);
      continue;
    }
    candidates.push({ id, type, source, row, labelled: hasLabelledDetail(row) });
  }

  const listsPeople = (source: string): boolean => (named.get(source) ?? 0) > MAX_NAMED_SHARE * (withHares.get(source) ?? 0);
  console.error("Hares are people, not hash names:", [...named.keys()].filter(listsPeople).sort((a, b) => a.localeCompare(b)));
  const excluded = readExcluded();
  const usable = candidates.filter(({ id, source, row }) => !excluded.has(id) && !(row.hares && listsPeople(source)));

  const corpus: CorpusRow[] = [];
  for (const [type, ofType] of [...Map.groupBy(usable, (c) => c.type)].sort((a, b) => a[0].localeCompare(b[0]))) {
    const share = Math.round((TARGET * (available.get(type) ?? 0)) / rows.length);
    const chosen = pick(ofType, Math.max(MIN_PER_TYPE, share));
    console.error(`${type}: ${chosen.length} rows, ${chosen.filter((c) => c.labelled).length} with labelled details`);
    corpus.push(...chosen.map(({ id, source, row }) => ({ id, type, source, row })));
  }
  corpus.sort((a, b) => a.type.localeCompare(b.type) || a.source.localeCompare(b.source) || a.id.localeCompare(b.id));
  writeCorpus(corpus);
  writeResults(corpus.map(processRow));
  const names = corpus.flatMap(({ row }) => row.hares?.match(/\p{Lu}\p{Ll}+ \p{Lu}\p{Ll}+/gu) ?? []);
  console.log([...new Set(names)].sort((a, b) => a.localeCompare(b)).join("\n"));
  console.error(`${corpus.length} rows of ${rows.length}. Left out:`, Object.fromEntries(leftOut));
}

/** Take rows out for good, without picking others in their place: those would be unread. */
function drop(ids: string[]): void {
  const corpus = readCorpus();
  const unknown = ids.filter((id) => !corpus.some((row) => row.id === id));
  if (ids.length === 0 || unknown.length > 0) throw new Error(`Not in the corpus: ${unknown.join(", ") || "(no ids given)"}`);
  const kept = corpus.filter((row) => !ids.includes(row.id));
  writeExcluded([...readExcluded(), ...ids]);
  writeCorpus(kept);
  // Filtered, not worked out again: that would accept changes to the other rows unseen.
  writeResults(readResults().filter((result) => !ids.includes(result.id)));
}

async function main(): Promise<number> {
  switch (process.argv[2]) {
    case "check":
      return check() ? 0 : 1;
    case "update":
      check();
      writeResults(readCorpus().map(processRow));
      return 0;
    case "drop":
      drop(process.argv.slice(3));
      return 0;
    case "build":
      await build();
      return 0;
    default:
      console.error("usage: npx tsx scripts/golden-corpus.ts check | update | drop <id>… | build");
      return 2;
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(2);
  },
);
