/**
 * One-shot historical backfill for H5 Hare & Hounds (h5-gb, Bedford).
 *
 * The live hareline is forward-only. The kennel's runsList.php page carries an
 * inline `runData` array of every run; it was parsed once on 2026-12-05 and the
 * rows dated before 2026-11-08 (the first run already in HashTracks) frozen:
 * 1,856 runs, #1 1991-10-13 → #1867 2026-11-01. (h5-history is Honolulu H5.)
 *
 * Extraction rules:
 *   - Two-digit years 91–99 are 19xx. Letter suffixes (1533A) become eventLabel;
 *     V1520–V1569, VGG, VDC are eventLabel "Virtual". EQ3, GI5, 995599, 41?
 *     have no runNumber.
 *   - merge treats an equal run number on one date as the same run, so the
 *     second row of 16 same-day pairs (314B, 424B, 503B, 1066A, 1124A,
 *     1533B–1538B, 1684B, 1738B, 1789B, 1846B, 1862B) carries no runNumber or
 *     startTime. Keep it that way.
 *   - startTime only where the row's own note gives one (hand-checked).
 *   - Notes in the hares cell were moved to title / startTime by hand or dropped;
 *     placeholder hares, venues and towns are omitted.
 *   - Venue legend marks and LOST / CLOSED / MOVED suffixes are stripped.
 *   - Coordinates are the page's OS grid metres converted OSGB36 → WGS84.
 *   - Out-of-order run numbers are kept as the source has them.
 *
 * Binds to "H5 Hare & Hounds Website Hareline" (upcomingOnly:true → reconcile
 * never cancels these).
 *
 *   Dry run:  npx tsx scripts/backfill-h5-gb-history.ts
 *   Apply:    BACKFILL_ALLOW_SELF_SIGNED_CERT=1 BACKFILL_APPLY=1 npx tsx scripts/backfill-h5-gb-history.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/h5-gb-history.json";

runBackfillScript({
  sourceName: "H5 Hare & Hounds Website Hareline",
  kennelTimezone: "Europe/London",
  label: "Loading frozen H5 Hare & Hounds (h5-gb) runsList.php archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length === 0) {
      throw new Error("h5-gb-history.json is empty — expected 1,856 frozen runs. Aborting.");
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
