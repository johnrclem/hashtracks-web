/**
 * One-shot historical backfill from the DFW Hash Calendar: Dallas H3 (dh3-tx), Fort Worth H3
 * (fwh3), DUHHH (duhhh) and YakH3 (yakh3), 2012-02-29 → 2024-04-27, plus one NODUHHH run.
 * 1,227 frozen rows (issues #3443, #3796, #3824).
 *
 * The live adapter reads the current month onward, so nothing before May 2024 reached
 * HashTracks for these kennels. The rows were read once from the site's monthly pages and
 * event pages. Method and earlier cleaning:
 * docs/kennel-onboarding/handoffs/2026-12-20-dfw-calendar-history.md.
 *
 * Differences from the handoff's data file (1,431 rows):
 * - 203 NODUHHH rows dropped: prod already has a run on each date. 2015-09-08 is kept.
 * - 2012-04-28 "Big Gulp" dropped: its page describes Muenster H3's own run #22.
 * - Three dates corrected to the event page's: 2013-06-29 (was 06-02), 2013-12-21 (was 12-05)
 *   and 2022-10-09 (was 2021-10-09).
 * - Titles that had lost a leading number get it back ("th Analversary" → "26th Analversary"),
 *   and words run together at a line break are split. Titles that were only a time are unset.
 * - Phone numbers, and real names printed beside a hash name, removed from descriptions.
 * - Hashers' home addresses removed from 75 rows: the street and number go, and any map link
 *   or coordinates to the house; the house's nickname and the town stay.
 * - 20 start times filled from the event pages: the crawler skipped "2:00 P.M." (with full stops),
 *   and two pages give an afternoon time with no am/pm. Two placeholder times (12:00 AM on
 *   2012-05-05, 1:00 AM on 2018-03-24) are unset.
 * - HTML entities decoded.
 * - `endDate: ""` on campout days the site lists one page per day, so the merge doesn't guess
 *   an end date that overlaps the next day's row.
 *
 * Binds to "DFW Hash Calendar". That source is `upcomingOnly`, so no scrape can cancel these rows.
 * `backfill-dfw-history.ts` is separate: it walks recent months to fill gaps.
 *
 *   Dry run:  npx tsx scripts/backfill-dfw-calendar-history.ts
 *   Apply:    BACKFILL_ALLOW_SELF_SIGNED_CERT=1 BACKFILL_APPLY=1 npx tsx scripts/backfill-dfw-calendar-history.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/dfw-calendar-history-2012-2024.json";

const EXPECTED_ROWS = 1227;

runBackfillScript({
  sourceName: "DFW Hash Calendar",
  kennelTimezone: "America/Chicago",
  label: "Loading frozen DFW Hash Calendar history (2012-2024)",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`DFW archive has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
