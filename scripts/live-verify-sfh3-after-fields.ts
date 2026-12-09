/**
 * Live verification for the SFH3 Prelube / On On On mapping (#3159, Refs #2711).
 *
 * Run: `npx tsx scripts/live-verify-sfh3-after-fields.ts`
 *
 * Runs the real iCal and HTML hareline adapters against sfh3.com with the seeded
 * config, passing `days: source.scrapeDays` explicitly. Read-only: no database
 * access. It does hit sfh3.com's run pages (the adapters enrich every upcoming
 * run, up to 200 per source), so the two sources run one after the other.
 */
import "dotenv/config";
import { ICalAdapter } from "@/adapters/ical/adapter";
import { SFH3Adapter } from "@/adapters/html-scraper/sfh3";
import type { RawEventData, ScrapeResult, SourceAdapter } from "@/adapters/types";
import type { Source } from "@/generated/prisma/client";
import { SOURCES } from "../prisma/seed-data/sources";
import { compareText, groupByKennel, isSuspiciousVenue, MAX_VENUE_LENGTH, tally } from "./lib/live-verify-helpers";

const RUNS: Array<{ name: string; adapter: SourceAdapter }> = [
  { name: "SFH3 MultiHash iCal Feed", adapter: new ICalAdapter() },
  { name: "SFH3 MultiHash HTML Hareline", adapter: new SFH3Adapter() },
];
/** Description lines that should have moved into a column but didn't (placeholders stay by design). */
function leftoverVenueLines(e: RawEventData): string[] {
  return (e.description ?? "").split("\n").filter((line) => /^(prelube|on on on):/i.test(line.trim()));
}

function printBarh3(events: RawEventData[]): void {
  const barh3 = events.filter((e) => e.kennelTags[0] === "barh3").sort((a, b) => compareText(b.date, a.date));
  for (const e of barh3.slice(0, 6)) {
    console.log(`  barh3 ${e.date} #${e.runNumber ?? "-"} prelube=${JSON.stringify(e.prelube)} onAfter=${JSON.stringify(e.onAfter)} description=${JSON.stringify(e.description)}`);
  }
}

/** Print one source's tallies and return true when it looks wrong. */
function report(name: string, result: ScrapeResult): boolean {
  const events = result.events;
  console.log(`\n=== ${name}: ${events.length} events, ${result.errors.length} errors`);
  for (const e of result.errors.slice(0, 5)) console.log(`  error: ${e}`);
  const dates = events.map((e) => e.date).sort(compareText);
  console.log(`  dates ${dates[0]} .. ${dates.at(-1)}`);
  console.log("  prelube", tally(events, (e) => e.prelube));
  console.log("  onAfter", tally(events, (e) => e.onAfter));
  for (const [kennel, list] of groupByKennel(events)) {
    console.log(`  ${kennel}: ${list.length} events | prelube`, tally(list, (e) => e.prelube), "| onAfter", tally(list, (e) => e.onAfter));
  }
  const suspicious = events.filter((e) => isSuspiciousVenue(e.prelube) || isSuspiciousVenue(e.onAfter));
  const leftovers = events.flatMap((e) => leftoverVenueLines(e).map((line) => `${e.date} ${e.kennelTags[0]}: ${line}`));
  console.log(`  venues that are a bare link or over ${MAX_VENUE_LENGTH} chars: ${suspicious.length}`);
  console.log(`  Prelube / On On On lines still in a description (placeholders stay): ${leftovers.length}`);
  for (const line of leftovers.slice(0, 8)) console.log(`    ${line}`);
  printBarh3(events);
  // A failed run-page fetch comes back as an error beside the events; the values that remain can look fine.
  return events.length === 0 || result.errors.length > 0 || suspicious.length > 0;
}

async function runSource({ name, adapter }: (typeof RUNS)[number]): Promise<boolean> {
  const seed = SOURCES.find((s) => s.name === name);
  if (!seed) throw new Error(`seed source not found: ${name}`);
  const source = { id: "verify", ...seed } as unknown as Source;
  return report(name, await adapter.fetch(source, { days: source.scrapeDays }));
}

async function main() {
  try {
    let failed = false;
    for (const run of RUNS) failed = (await runSource(run)) || failed;
    process.exitCode = failed ? 1 : 0;
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  }
}

void main();
