/**
 * One-shot backfill of SDH3 Notes for past runs (#3317, #3506).
 *
 * #3815 fixed the Notes parser (it stopped at the first line with a colon, so
 * many descriptions were cut short or empty). The live scrape re-reads a past
 * run only while it is in the 90-day window AND listed on history.shtml, which
 * lags the hareline by weeks: runs in that gap, and older runs, keep the cut
 * description. This script re-reads each past run's own detail page and sends
 * the full Notes through the merge pipeline.
 *
 * Scope: past, non-cancelled events since 2025-03-24 whose sourceUrl is an
 * sdh3.com detail page, on any of the SDH3 source's kennels. A run gets a row
 * only when the fixed parser reads Notes that differ from the stored
 * description; an empty parse never clears one. Runs where another source has
 * given a description are left alone.
 *
 * Each row carries only date, kennel, start time, source URL and description,
 * so merge keeps every other field as it is (undefined = keep).
 *
 * Usage (DATABASE_URL in the environment):
 *   Dry run:  npx tsx scripts/backfill-sdh3-notes.ts
 *             Fetches the detail pages one at a time, prints counts, and
 *             writes the rows to ./sdh3-notes-plan.json (review it there).
 *   Apply:    BACKFILL_APPLY=1 npx tsx scripts/backfill-sdh3-notes.ts
 *             Reads ./sdh3-notes-plan.json (no fetches) and merges those rows.
 */

import "dotenv/config";
import { readFileSync, writeFileSync } from "node:fs";
import { prisma } from "@/lib/db";
import { processRawEvents } from "@/pipeline/merge";
import { fetchSDH3Page, parseDetailHtml } from "@/adapters/html-scraper/sdh3";
import type { RawEventData } from "@/adapters/types";

const SOURCE_NAME = "SDH3 Hareline";
const SINCE = new Date("2025-03-24T00:00:00Z");
const FETCH_PAUSE_MS = 400;

interface PlanRow {
  eventId: string;
  stored: string | null;
  row: RawEventData;
}

const normalize = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function buildPlan(sourceId: string): Promise<PlanRow[]> {
  const events = await prisma.event.findMany({
    where: {
      sourceUrl: { startsWith: "https://sdh3.com/e/event-" },
      dateUtc: { gte: SINCE, lt: new Date() },
      status: { not: "CANCELLED" },
    },
    select: {
      id: true,
      sourceUrl: true,
      description: true,
      kennel: { select: { kennelCode: true } },
      rawEvents: { select: { sourceId: true, rawData: true, scrapedAt: true }, orderBy: { scrapedAt: "desc" } },
    },
    orderBy: { dateUtc: "asc" },
  });
  console.log(`  ${events.length} past SDH3 events since ${SINCE.toISOString().slice(0, 10)}`);

  const plan: PlanRow[] = [];
  let same = 0, emptyParse = 0, otherSource = 0, noRaw = 0, fetchFailed = 0;
  for (const [i, e] of events.entries()) {
    const own = e.rawEvents.find((r) => r.sourceId === sourceId);
    if (!own) { noRaw++; continue; }
    const otherDesc = e.rawEvents.some(
      (r) => r.sourceId !== sourceId && (r.rawData as RawEventData | null)?.description,
    );
    if (otherDesc) { otherSource++; continue; }
    const sourceUrl = e.sourceUrl;
    if (!sourceUrl) continue; // the query only returns sdh3.com URLs

    if (i > 0) await sleep(FETCH_PAUSE_MS);
    const page = await fetchSDH3Page(sourceUrl);
    if (!page.ok) { fetchFailed++; console.warn(`  fetch failed: ${sourceUrl}`); continue; }
    const notes = parseDetailHtml(page.html).fields.description;
    if (!notes) { emptyParse++; continue; }
    if (normalize(notes) === normalize(e.description)) { same++; continue; }

    const raw = own.rawData as unknown as RawEventData;
    plan.push({
      eventId: e.id,
      stored: e.description,
      row: {
        date: raw.date,
        kennelTags: [e.kennel.kennelCode],
        startTime: raw.startTime,
        sourceUrl,
        description: notes,
      },
    });
  }
  console.log(
    `  Unchanged ${same}, no Notes on page ${emptyParse}, other source has a description ${otherSource},` +
      ` no SDH3 RawEvent ${noRaw}, fetch failed ${fetchFailed}`,
  );
  return plan;
}

function report(plan: PlanRow[]) {
  const filled = plan.filter((p) => !p.stored).length;
  const extended = plan.filter((p) => p.stored && normalize(p.row.description).startsWith(normalize(p.stored))).length;
  console.log(`\n  Rows to merge: ${plan.length} (empty -> Notes ${filled}, cut -> full ${extended}, other change ${plan.length - filled - extended})`);
  const byKennel = new Map<string, number>();
  for (const p of plan) byKennel.set(p.row.kennelTags[0], (byKennel.get(p.row.kennelTags[0]) ?? 0) + 1);
  const kennelCounts = [...byKennel].map(([k, n]) => k + " " + n).join(", ");
  console.log(`  By kennel: ${kennelCounts}`);
  // Ids and lengths only: the text is on the event page (and in the plan file).
  for (const p of plan.filter((x) => x.stored && !normalize(x.row.description).startsWith(normalize(x.stored)))) {
    console.log(`  other change ${p.eventId} ${p.row.date}: ${p.stored?.length ?? 0} -> ${p.row.description?.length ?? 0} chars`);
  }
}

async function main() {
  const apply = process.env.BACKFILL_APPLY === "1";
  const source = await prisma.source.findFirstOrThrow({ where: { name: SOURCE_NAME }, select: { id: true } });
  console.log(`Mode: ${apply ? "APPLY (will write to DB)" : "DRY RUN (no writes)"}`);

  if (!apply) {
    const plan = await buildPlan(source.id);
    report(plan);
    writeFileSync("sdh3-notes-plan.json", JSON.stringify(plan, null, 2));
    console.log("\nPlan written to sdh3-notes-plan.json. Re-run with BACKFILL_APPLY=1 to merge it.");
    return;
  }

  const plan = JSON.parse(readFileSync("sdh3-notes-plan.json", "utf8")) as PlanRow[];
  report(plan);
  const result = await processRawEvents(source.id, plan.map((p) => p.row));
  console.log(`\nMerge: created ${result.created}, updated ${result.updated}, skipped ${result.skipped}, unmatched ${result.unmatched.length}, blocked ${result.blocked}`);
  if (result.eventErrors > 0) {
    console.error(`  ${result.eventErrors} event errors:`, result.eventErrorMessages.slice(0, 5));
    process.exitCode = 1;
  }
}

main()
  .catch((err) => { console.error(err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
