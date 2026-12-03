/**
 * One-shot historical backfill for Devon A to B H3 (da2b).
 *
 * The live Harrier Central source only reaches back to #189 (2024-06-01).
 * This loads 89 frozen runs from four sources (2007-06-02 → 2021-10-02):
 * the 2007-08 Google Sites words list, the Blogger feed (2011-2018), the
 * blog's /p/words.html page, and the public hare-raiser calendar (2019-2021).
 * Run numbers 20-44 and the other months with no evidence are not loaded;
 * run 7 (03-Dec-07, a Monday) is skipped as an unconfirmed source typo.
 *
 * Binds to "Devon A2B Harrier Central" (upcomingOnly:true → reconcile never
 * cancels these once loaded). Rows on or after 2024-06-01 belong to that
 * source and are refused.
 *
 *   Dry run:  npx tsx scripts/backfill-da2b-history.ts
 *   Apply:    BACKFILL_APPLY=1 npx tsx scripts/backfill-da2b-history.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/da2b-history.json";

const SEAM_DATE = "2024-06-01";

runBackfillScript({
  sourceName: "Devon A2B Harrier Central",
  kennelTimezone: "Europe/London",
  label: "Loading frozen Devon A2B (da2b) 2007-2021 archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length === 0) {
      throw new Error("da2b-history.json is empty — expected 89 frozen runs. Aborting.");
    }
    const late = events.filter((e) => e.date >= SEAM_DATE);
    if (late.length > 0) {
      throw new Error(`da2b-history.json has ${late.length} row(s) on/after ${SEAM_DATE}, which the live source owns. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
