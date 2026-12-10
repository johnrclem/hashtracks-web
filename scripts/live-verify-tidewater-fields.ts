/**
 * Live verification for the Tidewater H3 detail-page fields (#2438, Refs #2711): On-Afters,
 * Dog/Stroller Friendly and Trail Type into onAfter, dogFriendly and trailType, and a
 * campout's labeled End into endDate + endTime.
 *
 * Run: `npx tsx scripts/live-verify-tidewater-fields.ts`
 *
 * Runs the real adapter against tidewaterh3.org with the seeded config, passing
 * `days: source.scrapeDays` explicitly. Read-only: no database access. Exits non-zero on an
 * adapter error, a page that could not be read, no events, or a value that breaks the rules
 * the fields promise.
 */
import "dotenv/config";
import { TidewaterH3Adapter } from "@/adapters/html-scraper/tidewater-h3";
import type { RawEventData } from "@/adapters/types";
import type { Source } from "@/generated/prisma/client";
import { SOURCES } from "../prisma/seed-data/sources";
import { compareText, isSuspiciousVenue, tally } from "./lib/live-verify-helpers";

const SOURCE_NAME = "Tidewater H3 Website Calendar";

/** Rules the mapping promises; every event that breaks one is listed. */
function problems(e: RawEventData): string[] {
  const found: string[] = [];
  if (isSuspiciousVenue(e.onAfter)) found.push(`onAfter is a link or a paragraph: ${e.onAfter}`);
  if (/\btb[da]\b/i.test(e.onAfter ?? "")) found.push(`onAfter is undecided: ${e.onAfter}`);
  if (typeof e.endTime === "string" && !/^\d{2}:\d{2}$/.test(e.endTime)) found.push(`endTime ${e.endTime} is not HH:MM`);
  if (e.endDate && e.endDate <= e.date) found.push(`endDate ${e.endDate} is not after ${e.date}`);
  return found;
}

function describeEvent(e: RawEventData): string {
  const fields = {
    start: e.startTime,
    endDate: e.endDate,
    endTime: e.endTime,
    type: e.trailType,
    dog: e.dogFriendly,
    onAfter: e.onAfter,
  };
  return `  ${e.date} ${e.kennelTags[0]} ${JSON.stringify(e.title)} ${JSON.stringify(fields)}`;
}

async function main() {
  const seed = SOURCES.find((s) => s.name === SOURCE_NAME);
  if (!seed) throw new Error(`seed source not found: ${SOURCE_NAME}`);
  const source = { id: "verify", ...seed } as unknown as Source;
  const result = await new TidewaterH3Adapter().fetch(source, { days: source.scrapeDays });
  const events = result.events;

  console.log(`=== ${SOURCE_NAME}: ${events.length} events, ${result.errors.length} errors`);
  for (const err of result.errors.slice(0, 5)) console.log(`  error: ${err}`);
  // The adapter keeps going when a page fails, and lists it here instead of in `errors`.
  const failedPages = result.errorDetails?.fetch ?? [];
  for (const failure of failedPages.slice(0, 5)) console.log(`  failed page: ${failure.message}`);
  console.log("  diagnostics", JSON.stringify(result.diagnosticContext));
  const dates = events.map((e) => e.date).sort(compareText);
  console.log(`  dates ${dates[0]} .. ${dates.at(-1)}`);

  console.log("  trailType", tally(events, (e) => e.trailType));
  console.log("  dogFriendly", tally(events, (e) => e.dogFriendly));
  console.log("  onAfter", tally(events, (e) => e.onAfter));
  console.log("  endTime", tally(events, (e) => e.endTime));

  const broken = events.map((e) => ({ e, found: problems(e) })).filter((x) => x.found.length > 0);
  console.log(`  events that break a rule: ${broken.length}`);
  for (const { e, found } of broken.slice(0, 10)) console.log(`    ${e.date} ${JSON.stringify(e.title)}: ${found.join("; ")}`);

  const enriched = events.filter((e) => e.onAfter !== undefined || e.endTime !== undefined);
  console.log(`  events with detail-page fields: ${enriched.length}`);
  for (const e of enriched) console.log(describeEvent(e));

  const failed = result.errors.length + failedPages.length + broken.length > 0;
  process.exitCode = events.length === 0 || failed ? 1 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
