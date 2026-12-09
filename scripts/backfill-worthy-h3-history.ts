/**
 * One-shot historical backfill for Worthy Winchester H3 (worthy-h3).
 *
 * The kennel publishes a run table (https://worthyh3.com/most-runners-on-a-hash, WP page 219,
 * one wpDataTable, 905 rows, sorted by attendance) reaching back to 1996. The live Tribe feed
 * is forward-only, so this archive is not reachable by widening its scrape window; it was
 * pulled once via the WP REST API, cleaned by a throwaway extractor (NOT committed, per the
 * frozen-dataset convention) and frozen into `scripts/data/worthy-h3-history.json`:
 * 864 table runs (1996-03-11 -> 2026-08-17) plus the five Tribe runs #2159-#2163
 * (2026-11-09 -> 2026-12-07) that have since left the forward-only feed.
 *
 * Cleaning applied during extraction (each seen in the live table):
 *   - 2 rows with a blank date dropped (an unnumbered "EASTON" row and #2139 "Rising Sun").
 *   - "Covid Zoom Call" rows dropped (virtual calls, not trails; most were listed twice).
 *   - Rows repeated under one run number: the first kept. #1897 is listed twice with two
 *     different venues on 2021-12-20; the first row (Winchester Tennis and Squash Club) is kept.
 *   - #160 (2004-07-03, "Half Baked weekend") dropped: impossible number, a different kennel.
 *   - Year typos corrected from the neighbouring run numbers: #2147 -> 2026-08-17,
 *     #644 -> 1998-01-05, #1899 -> 2022-01-01.
 *   - One-week order inversions (#849/850, #925/926, #1288/1289, #1400/1401, #1500/1501) keep
 *     the source dates. Three same-date pairs (#925/#928 2003-05-26, #1288/#1292 2010-03-22,
 *     #2136/#2137 2026-06-01) also keep the source dates; the run numbers keep them distinct.
 *   - `location` is "<pub>, <locality>"; all-caps source text is title-cased. No run time,
 *     title or hares in the table, so those are left unset (merge synthesizes the title).
 *
 * Binds to the seeded live source "Worthy Winchester H3 Events Calendar", which is
 * `upcomingOnly:true`, so reconcile never reaches back to cancel these frozen rows.
 *
 * Usage:
 *   Dry run:  npx tsx scripts/backfill-worthy-h3-history.ts
 *   Apply:    BACKFILL_APPLY=1 npx tsx scripts/backfill-worthy-h3-history.ts
 *
 * The source row must exist in the target database first (it ships in the
 * `onboard_worthy_h3` migration); the script fails loudly until then.
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/worthy-h3-history.json";

const SOURCE_NAME = "Worthy Winchester H3 Events Calendar";
const KENNEL_TIMEZONE = "Europe/London";

/** The frozen run rows. */
export function loadWorthyH3History(): RawEventData[] {
  return history as RawEventData[];
}

if (process.argv[1]?.endsWith("backfill-worthy-h3-history.ts")) {
  runBackfillScript({
    sourceName: SOURCE_NAME,
    kennelTimezone: KENNEL_TIMEZONE,
    label: "Loading frozen Worthy Winchester H3 (worthy-h3) run history",
    fetchEvents: async () => {
      const events = loadWorthyH3History();
      if (events.length === 0) {
        throw new Error("worthy-h3-history.json is empty — expected ~869 frozen runs. Aborting.");
      }
      return events;
    },
  }).catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
