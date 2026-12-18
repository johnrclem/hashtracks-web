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
  const untitled = parsed.filter((e) => !e.title && e.date < today);
  console.log(`  history rows ${parsed.length}, untitled past rows ${untitled.length}`);

  const { taken, earliest } = await storedSlots(kennelCodes);

  const seen = new Set<string>();
  const missing: RawEventData[] = [];
  let present = 0, sameDayTwin = 0, beforeLoaded = 0;
  for (const e of untitled) {
    const key = slotKey(e.kennelTags[0], e.date);
    if (taken.has(key)) { present++; continue; }
    const first = earliest.get(e.kennelTags[0]);
    if (!first || e.date < first) { beforeLoaded++; continue; }
    if (seen.has(key)) { sameDayTwin++; continue; }
    seen.add(key);
    missing.push(e);
  }
  console.log(
    `  already in HashTracks ${present}, older than the kennel's loaded history ${beforeLoaded},` +
      ` second untitled run on a missing day ${sameDayTwin}, missing ${missing.length}`,
  );

  let failed = 0;
  for (const [i, e] of missing.entries()) {
    if (i > 0) await sleep(FETCH_PAUSE_MS);
    const { errors } = await enrichEventsFromDetail([e]);
    if (errors.length > 0) { failed++; console.warn(`  detail fetch failed: ${e.sourceUrl}`); }
  }
  console.log(`  detail pages read ${missing.length - failed}, failed ${failed}`);
  return missing;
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
    const kennelCodes = source.kennels.map((k) => k.kennel.kennelCode);
    const plan = await buildPlan(source.config as unknown as SDH3Config, kennelCodes);
    plan.sort((a, b) => a.date.localeCompare(b.date));
    report(plan);
    writeFileSync("sdh3-untitled-plan.json", JSON.stringify(plan, null, 2));
    console.log("\nPlan written to sdh3-untitled-plan.json. Re-run with BACKFILL_APPLY=1 to merge it.");
    return;
  }

  const plan = JSON.parse(readFileSync("sdh3-untitled-plan.json", "utf8")) as RawEventData[];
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
