/**
 * Live verification for the Google Sheets `columns.onAfter` / `columns.moonName`
 * mappings (#2334 Summit, #2336 Summit Full Moon, #2446 Wanchai; Refs #2711).
 *
 * Run: `npx tsx scripts/live-verify-on-after-sheets.ts`
 *
 * Calls the real adapter against the live sheets with the seeded config, passing
 * `days: source.scrapeDays` explicitly. Read-only: no database access.
 */
import "dotenv/config";
import { GoogleSheetsAdapter } from "@/adapters/google-sheets/adapter";
import type { RawEventData, ScrapeResult } from "@/adapters/types";
import type { Source } from "@/generated/prisma/client";
import { SOURCES } from "../prisma/seed-data/sources";
import { compareText, groupByKennel, isSuspiciousVenue, MAX_VENUE_LENGTH, newestFirst, tally } from "./lib/live-verify-helpers";

const NAMES = ["Summit H3 Spreadsheet", "Wanchai H3 Hareline Sheet"];
function printSamples(events: RawEventData[]): void {
  const withValue = events.filter((e) => e.onAfter).sort(newestFirst);
  for (const e of withValue.slice(0, 6)) {
    console.log(`  sample ${e.date} ${e.kennelTags[0]} #${e.runNumber ?? "-"} onAfter=${JSON.stringify(e.onAfter)} title=${JSON.stringify(e.title)}`);
  }
  // A moon title is any sfm title that is not the default "Summit #<run>".
  const sfm = events.filter((e) => e.kennelTags[0] === "sfm" && !/^Summit #\d+$/.test(e.title ?? "")).sort(newestFirst);
  for (const e of sfm.slice(0, 6)) console.log(`  sfm ${e.date} #${e.runNumber} title=${JSON.stringify(e.title)}`);
  const titles = new Map<string, number>();
  for (const e of sfm) titles.set(e.title as string, (titles.get(e.title as string) ?? 0) + 1);
  if (titles.size > 0) {
    const sorted = [...titles].sort(([a], [b]) => compareText(a, b));
    console.log("  moon titles:", Object.fromEntries(sorted));
  }
}

/** Print one source's tallies and return true when it looks wrong. */
function report(name: string, result: ScrapeResult): boolean {
  const events = result.events;
  console.log(`\n=== ${name}: ${events.length} events, ${result.errors.length} errors`);
  for (const e of result.errors.slice(0, 5)) console.log(`  error: ${e}`);

  const dates = events.map((e) => e.date).sort(compareText);
  console.log(`  dates ${dates[0]} .. ${dates.at(-1)}`);
  console.log("  onAfter  ", tally(events, (e) => e.onAfter));
  for (const [k, list] of groupByKennel(events)) {
    console.log(`  ${k}: ${list.length} events | onAfter`, tally(list, (e) => e.onAfter), "| eventLabel", tally(list, (e) => e.eventLabel));
  }
  const suspicious = events.filter((e) => isSuspiciousVenue(e.onAfter));
  console.log(`  onAfter values that are a bare URL or over ${MAX_VENUE_LENGTH} chars: ${suspicious.length}`);
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = events.filter((e) => e.date >= today);
  console.log(`  upcoming ${upcoming.length}; with onAfter ${upcoming.filter((e) => e.onAfter).length}`);
  printSamples(events);
  return events.length === 0 || suspicious.length > 0;
}

async function fetchSource(name: string): Promise<{ name: string; result: ScrapeResult }> {
  const seed = SOURCES.find((s) => s.name === name);
  if (!seed) throw new Error(`seed source not found: ${name}`);
  const source = { id: "verify", ...seed } as unknown as Source;
  return { name, result: await new GoogleSheetsAdapter().fetch(source, { days: source.scrapeDays }) };
}

async function main() {
  try {
    const sources = await Promise.all(NAMES.map(fetchSource));
    const failed = sources.map(({ name, result }) => report(name, result)).some(Boolean);
    process.exitCode = failed ? 1 : 0;
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  }
}

void main();
