/**
 * One-shot backfill of untitled SDH3 history runs (#3507).
 *
 * history.shtml links an untitled run with the bare kennel name ("Larrikins")
 * instead of "Title (Larrikins)". Until #3815 the parser dropped those rows, so
 * runs like CLH3's 2025-03-31 and 2026-01-12 never reached HashTracks. The live
 * scrape now keeps them, but only inside its 90-day window; this script adds the
 * older ones.
 *
 * Scope: past history rows the fixed parser reads with no title, on a kennel
 * the SDH3 source maps, whose (kennel, date) has no event in HashTracks yet,
 * dated on or after that kennel's earliest stored event. A slot that already
 * has an event is left alone. Runs older than a kennel's loaded history stay
 * out: six kennels have most of their titled history still unloaded, and
 * adding only the untitled runs there would leave a history of odd gaps. Each remaining row is filled
 * from its own detail page (title, hares, venue, Notes, cost, …) the same way
 * the live scrape fills a history row, then merged under the SDH3 source.
 *
 * Full-history mode (SDH3_FULL_HISTORY=1): every past history row, titled or
 * not, of the kennels whose older history was never loaded (FULL_HISTORY_KENNELS),
 * whose (kennel, date) has no event yet. When two rows share a missing day, a
 * titled one wins. A titled row whose detail page fails keeps its index data
 * (date, start time, title); an untitled one is dropped. Its plan file is
 * ./sdh3-history-plan.json.
 *
 * Usage (DATABASE_URL in the environment):
 *   Dry run:  npx tsx scripts/backfill-sdh3-untitled-history.ts
 *             Fetches history.shtml and each missing run's page one at a time,
 *             prints counts, and writes the rows to ./sdh3-untitled-plan.json.
 *   Apply:    BACKFILL_APPLY=1 npx tsx scripts/backfill-sdh3-untitled-history.ts
 *             Reads ./sdh3-untitled-plan.json (no fetches) and merges those rows.
 */

import "dotenv/config";
import { readFileSync, writeFileSync } from "node:fs";
import { prisma } from "@/lib/db";
import { processRawEvents } from "@/pipeline/merge";
import { todayInTimezone } from "@/lib/timezone";
import {
  enrichEventsFromDetail,
  fetchSDH3Page,
  parseHistoryEvents,
} from "@/adapters/html-scraper/sdh3";
import type { RawEventData } from "@/adapters/types";

const SOURCE_NAME = "SDH3 Hareline";
const HISTORY_URL = "https://sdh3.com/history.shtml";
const FETCH_PAUSE_MS = 400;
/** Kennels on history.shtml whose pre-2025 history was never loaded (#3507 follow-up). */
const FULL_HISTORY_KENNELS = ["sdh3", "clh3-sd", "humpin-sd", "ljh3", "fmh3-sd", "drh3-sd"];
const FULL_HISTORY = process.env.SDH3_FULL_HISTORY === "1";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type SDH3Config = Parameters<typeof parseHistoryEvents>[1];

const slotKey = (kennelCode: string, date: string) => `${kennelCode}|${date}`;

/** The (kennel, date) slots that already have an event, and each kennel's earliest stored date. */
async function storedSlots(kennelCodes: string[]): Promise<{ taken: Set<string>; earliest: Map<string, string> }> {
  const stored = await prisma.event.findMany({
    where: { kennel: { kennelCode: { in: kennelCodes } } },
    select: { date: true, kennel: { select: { kennelCode: true } } },
  });
  const taken = new Set<string>();
  const earliest = new Map<string, string>();
  for (const e of stored) {
    const day = e.date.toISOString().slice(0, 10);
    taken.add(slotKey(e.kennel.kennelCode, day));
    const first = earliest.get(e.kennel.kennelCode);
    if (!first || day < first) earliest.set(e.kennel.kennelCode, day);
  }
  return { taken, earliest };
}

async function buildPlan(config: SDH3Config, kennelCodes: string[]): Promise<RawEventData[]> {
  const page = await fetchSDH3Page(HISTORY_URL);
  if (!page.ok) throw new Error(`History fetch failed: ${page.result.errors.join("; ")}`);
  const parsed = parseHistoryEvents(page.html, config);
  const today = todayInTimezone("America/Los_Angeles");
  const candidates = parsed
    .filter((e) => e.date < today && (FULL_HISTORY ? kennelCodes.includes(e.kennelTags[0]) : !e.title))
    // A titled row first, so it takes a day it shares with an untitled one.
    .sort((a, b) => Number(!a.title) - Number(!b.title));
  console.log(`  history rows ${parsed.length}, ${FULL_HISTORY ? "past rows of these kennels" : "untitled past rows"} ${candidates.length}`);

  const missing = pickMissing(candidates, await storedSlots(kennelCodes));
  return readDetailPages(missing);
}

/** The candidates whose (kennel, date) has no event yet, one per day. */
function pickMissing(
  candidates: RawEventData[],
  { taken, earliest }: { taken: Set<string>; earliest: Map<string, string> },
): RawEventData[] {
  const seen = new Set<string>();
  const missing: RawEventData[] = [];
  let present = 0, sameDayTwin = 0, beforeLoaded = 0;
  for (const e of candidates) {
    const key = slotKey(e.kennelTags[0], e.date);
    const first = earliest.get(e.kennelTags[0]);
    if (taken.has(key)) present++;
    else if (!FULL_HISTORY && (!first || e.date < first)) beforeLoaded++;
    else if (seen.has(key)) sameDayTwin++;
    else { seen.add(key); missing.push(e); }
  }
  console.log(
    `  already in HashTracks ${present}, older than the kennel's loaded history ${beforeLoaded},` +
      ` second run on a missing day ${sameDayTwin}, missing ${missing.length}`,
  );
  return missing;
}

/** Fill each row from its detail page, one at a time; an untitled row whose page fails is dropped. */
async function readDetailPages(missing: RawEventData[]): Promise<RawEventData[]> {
  const kept: RawEventData[] = [];
  let failed = 0;
  for (const [i, e] of missing.entries()) {
    if (i > 0) await sleep(FETCH_PAUSE_MS);
    const titled = Boolean(e.title);
    const { errors } = await enrichEventsFromDetail([e]);
    if (errors.length > 0) {
      failed++;
      console.warn(`  detail fetch failed: ${e.sourceUrl}`);
    }
    if (errors.length === 0 || titled) kept.push(e); // an untitled row with no page has only a date
    if ((i + 1) % 250 === 0) console.log(`  ${i + 1}/${missing.length} detail pages`);
  }
  console.log(`  detail pages read ${missing.length - failed}, failed ${failed}, rows kept ${kept.length}`);
  return kept;
}

function report(plan: RawEventData[]) {
  const byKennel = new Map<string, number>();
  for (const e of plan) byKennel.set(e.kennelTags[0], (byKennel.get(e.kennelTags[0]) ?? 0) + 1);
  const kennelCounts = [...byKennel].map(([k, n]) => `${k} ${n}`).join(", ");
  console.log(`\n  Rows to merge: ${plan.length}`);
  console.log(`  By kennel: ${kennelCounts}`);
  const count = (pick: (e: RawEventData) => unknown) => plan.filter((e) => pick(e)).length;
  console.log(
    `  With title ${count((e) => e.title)}, hares ${count((e) => e.hares)}, venue ${count((e) => e.location)},` +
      ` start time ${count((e) => e.startTime)}, Notes ${count((e) => e.description)}`,
  );
  if (plan.length > 0) console.log(`  Date range ${plan[0].date} -> ${plan.at(-1)?.date}`);
}

async function main() {
  const apply = process.env.BACKFILL_APPLY === "1";
  const source = await prisma.source.findFirstOrThrow({
    where: { name: SOURCE_NAME },
    select: { id: true, config: true, kennels: { select: { kennel: { select: { kennelCode: true } } } } },
  });
  console.log(`Mode: ${apply ? "APPLY (will write to DB)" : "DRY RUN (no writes)"}`);

  if (!apply) {
    const linked = source.kennels.map((k) => k.kennel.kennelCode);
    const kennelCodes = FULL_HISTORY ? FULL_HISTORY_KENNELS.filter((k) => linked.includes(k)) : linked;
    const plan = await buildPlan(source.config as unknown as SDH3Config, kennelCodes);
    plan.sort((a, b) => a.date.localeCompare(b.date));
    report(plan);
    if (FULL_HISTORY) writeFileSync("sdh3-history-plan.json", JSON.stringify(plan, null, 2));
    else writeFileSync("sdh3-untitled-plan.json", JSON.stringify(plan, null, 2));
    console.log("\nPlan written. Re-run with BACKFILL_APPLY=1 to merge it.");
    return;
  }

  const planText = FULL_HISTORY ? readFileSync("sdh3-history-plan.json", "utf8") : readFileSync("sdh3-untitled-plan.json", "utf8");
  const plan = JSON.parse(planText) as RawEventData[];
  report(plan);
  const result = await processRawEvents(source.id, plan);
  console.log(
    `\nMerge: created ${result.created}, updated ${result.updated}, skipped ${result.skipped},` +
      ` unmatched ${result.unmatched.length}, blocked ${result.blocked}`,
  );
  if (result.eventErrors > 0) {
    console.error(`  ${result.eventErrors} event errors:`, result.eventErrorMessages.slice(0, 5));
    process.exitCode = 1;
  }
}

main()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
