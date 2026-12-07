/**
 * One-shot historical backfill for Agana H3 (ah3-gu).
 *
 * The live source is a weekly static schedule with no hares or run names. This
 * loads 107 frozen runs (2023-01-07 → 2024-12-28) from the two run tabs of the
 * kennel's published "Receding Hareline" Google Sheet. The sheet stops there.
 * Three rows have no run number (DH3, 2154b, 2175b: second or extra runs).
 *
 * Binds to the disabled "Agana H3 Receding Hareline Archive" source
 * (migration 20261207160000_add_ah3_gu_archive_source), not to the live
 * "Agana H3 Static Schedule". The archive RawEvent shields every row from the
 * schedule's reconcile, so no scrape of the schedule can cancel them. Still
 * don't scrape the schedule with a `days` override that reaches back to 2024:
 * its trust (5) is below the archive's (7), so it can't overwrite these rows,
 * but it would fill their empty location, description and start time with
 * the weekly defaults.
 *
 * If an apply reports eventErrors, check 2023-09-23 and 2024-02-17 before
 * re-running: a second run of the day can merge onto its already-loaded sibling.
 *
 *   Dry run:  npx tsx scripts/backfill-ah3-gu-history.ts
 *   Apply:    BACKFILL_APPLY=1 npx tsx scripts/backfill-ah3-gu-history.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/ah3-gu-history.json";

const LAST_SHEET_DATE = "2024-12-28";

runBackfillScript({
  sourceName: "Agana H3 Receding Hareline Archive",
  kennelTimezone: "Pacific/Guam",
  label: "Loading frozen Agana H3 (ah3-gu) receding-hareline history",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length === 0) {
      throw new Error("ah3-gu-history.json is empty — expected 107 frozen runs. Aborting.");
    }
    const late = events.filter((e) => e.date > LAST_SHEET_DATE);
    if (late.length > 0) {
      throw new Error(`ah3-gu-history.json has ${late.length} row(s) after ${LAST_SHEET_DATE}, past the sheet's end. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
