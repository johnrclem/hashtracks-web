/**
 * One-shot historical backfill for Boston H3 (boh3, 102 runs) and Boston Moon (bos-moon, 17 runs),
 * 2008-01-06 → 2009-10-04. Issue #3503.
 *
 * The shared Boston Hash Calendar starts in January 2008; HashTracks starts in October 2009.
 * Method, what was left out and the judgment calls:
 * docs/kennel-onboarding/handoffs/2026-12-24-bos-moon-history.md.
 *
 * Checked again against the live calendar on 2027-01-01, which changed the handoff's data:
 * - hares the entry's own text names were added to 28 rows and completed on 2008-05-07;
 * - a start time was added to 32 all-day rows whose text states one ("6:30 HST" is the time the
 *   club's timed entries use);
 * - the street is left out of four locations that are, or may be, a hasher's home;
 * - 15 more locations were filled or reworded: from the entry's text, because the geocoder pinned
 *   them elsewhere or nowhere ("The Squealing Pig" landed in Provincetown), or so that the merge
 *   keeps the town ("291 Cambridge St, Cambridge, MA" would lose it);
 * - 2009-08-19 was titled "Hare: SUPER Teflon Dong"; it now has the name its text gives.
 *
 * Binds to "Boston Hash Calendar". Every row is far outside that source's 365-day window, so no
 * scrape can cancel them.
 *
 *   Dry run:  npx tsx scripts/backfill-boston-calendar-2008-history.ts
 *   Apply:    BACKFILL_ALLOW_SELF_SIGNED_CERT=1 BACKFILL_APPLY=1 npx tsx scripts/backfill-boston-calendar-2008-history.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/boston-hash-calendar-2008-2009.json";

const EXPECTED_ROWS = 119;

runBackfillScript({
  sourceName: "Boston Hash Calendar",
  kennelTimezone: "America/New_York",
  label: "Loading frozen Boston Hash Calendar 2008-2009 history (boh3, bos-moon)",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`Boston archive has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
