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
import type { RawEventData } from "@/adapters/types";
import type { Source } from "@/generated/prisma/client";
import { SOURCES } from "../prisma/seed-data/sources";

const NAMES = ["Summit H3 Spreadsheet", "Wanchai H3 Hareline Sheet"];
/** Mirrors `cleanOnAfterCell` on purpose: the verifier re-checks the output independently. */
const MAX_ON_AFTER_LENGTH = 160;
const BARE_URL_RE = /^https?:\/\/\S+$/i;
const newestFirst = (a: RawEventData, b: RawEventData) => b.date.localeCompare(a.date);

function tally(events: RawEventData[], pick: (e: RawEventData) => string | null | undefined) {
  let value = 0, cleared = 0, absent = 0;
  for (const e of events) {
    const v = pick(e);
    if (v === undefined) absent++;
    else if (v === null) cleared++;
    else value++;
  }
  return { value, cleared, absent };
}

async function main() {
  let failed = false;
  for (const name of NAMES) {
    const seed = SOURCES.find((s) => s.name === name);
    if (!seed) throw new Error(`seed source not found: ${name}`);
    const source = { id: "verify", ...seed } as unknown as Source;
    const result = await new GoogleSheetsAdapter().fetch(source, { days: source.scrapeDays });
    const events = result.events;
    console.log(`\n=== ${name}: ${events.length} events, ${result.errors.length} errors`);
    for (const e of result.errors.slice(0, 5)) console.log(`  error: ${e}`);
    if (events.length === 0) failed = true;

    const dates = events.map((e) => e.date).sort();
    console.log(`  dates ${dates[0]} .. ${dates.at(-1)}`);
    console.log("  onAfter  ", tally(events, (e) => e.onAfter));
    const byKennel = new Map<string, RawEventData[]>();
    for (const e of events) {
      const list = byKennel.get(e.kennelTags[0]);
      if (list) list.push(e);
      else byKennel.set(e.kennelTags[0], [e]);
    }
    for (const [k, list] of byKennel) {
      console.log(`  ${k}: ${list.length} events | onAfter`, tally(list, (e) => e.onAfter), "| eventLabel", tally(list, (e) => e.eventLabel));
    }
    // A bare link (a photo or event URL) or a paragraph is never a venue.
    const suspicious = events.filter((e) => typeof e.onAfter === "string" && (BARE_URL_RE.test(e.onAfter) || e.onAfter.length > MAX_ON_AFTER_LENGTH));
    console.log(`  onAfter values that are a bare URL or over ${MAX_ON_AFTER_LENGTH} chars: ${suspicious.length}`);
    if (suspicious.length > 0) failed = true;
    const today = new Date().toISOString().slice(0, 10);
    const upcoming = events.filter((e) => e.date >= today);
    console.log(`  upcoming ${upcoming.length}; with onAfter ${upcoming.filter((e) => e.onAfter).length}`);
    const withValue = events.filter((e) => e.onAfter).sort(newestFirst);
    for (const e of withValue.slice(0, 6)) {
      console.log(`  sample ${e.date} ${e.kennelTags[0]} #${e.runNumber ?? "-"} onAfter=${JSON.stringify(e.onAfter)} label=${JSON.stringify(e.eventLabel)}`);
    }
    const sfm = events.filter((e) => e.kennelTags[0] === "sfm" && e.eventLabel).sort(newestFirst);
    for (const e of sfm.slice(0, 6)) console.log(`  sfm ${e.date} #${e.runNumber} label=${JSON.stringify(e.eventLabel)}`);
    const labels = new Map<string, number>();
    for (const e of sfm) labels.set(e.eventLabel as string, (labels.get(e.eventLabel as string) ?? 0) + 1);
    if (labels.size > 0) console.log("  moon labels:", Object.fromEntries([...labels].sort()));
  }
  if (failed) process.exit(1);
}

main().catch((err) => { console.error(err); process.exit(1); });
