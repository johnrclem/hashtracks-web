/**
 * One-shot historical backfill for City of Exeter H3 (coeh3), the years before
 * run numbers appear in the blog titles (#2916). Complements
 * `backfill-coeh3-history.ts`, which holds #984 (4 Oct 2020) onwards.
 *
 * 431 runs, 2008-08-31 → 2020-09-20, curated once from the titles of the public
 * Blogger feed (frozen 2026-12-04; the feed serves 987 posts, 720 of them
 * published before 4 Oct 2020). Venue and hares only; recap prose is not loaded.
 *
 * - Notices, directions, AGMs, Autumn Gatherings, virtual "Coronacircles" and
 *   undated titles are left out, as are rows whose title date can't be squared
 *   with the publish date. Non-Sundays are kept only for Boxing Day runs.
 * - Two July "2017" titles published in July 2016 are filed in 2016.
 * - Two 2010 rows are filed on the Sunday their recap text points to, not the
 *   title date: "29th May" → 2010-05-30 and "14th June" → 2010-06-13.
 * - Run numbers: explicit ones (400, 500, 600, 949, 957, 973, 979, 982, 983)
 *   plus those fixed by weekly counting between 949 → 957 → 973 and by row
 *   count between 973 → 979. Every other row has none.
 * - No start time: the titles don't carry one.
 *
 * Binds to "City of Exeter H3 Blogspot Recaps" (upcomingOnly:true → reconcile
 * never cancels these once loaded).
 *
 *   Dry run:  npx tsx scripts/backfill-coeh3-history-pre2020.ts
 *   Apply:    BACKFILL_APPLY=1 npx tsx scripts/backfill-coeh3-history-pre2020.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/coeh3-history-pre2020.json";

/** First date held by `coeh3-history.json`. */
const SEAM_DATE = "2020-10-04";

runBackfillScript({
  sourceName: "City of Exeter H3 Blogspot Recaps",
  kennelTimezone: "Europe/London",
  label: "Loading frozen City of Exeter H3 (coeh3) pre-Oct-2020 archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length === 0) {
      throw new Error("coeh3-history-pre2020.json is empty. Aborting.");
    }
    const late = events.filter((e) => e.date >= SEAM_DATE);
    if (late.length > 0) {
      throw new Error(`${late.length} rows dated on or after ${SEAM_DATE}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
