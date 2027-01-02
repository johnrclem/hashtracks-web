/**
 * One-shot historical backfill for DST (dst-h3, Stuttgart), 188 runs, 2009-04-07 → 2014-08-12.
 * Issue #3515.
 *
 * The Stuttgart calendar starts in June 2010 and is nearly empty from September 2011 to August
 * 2014. The kennel's own yearly pages have those runs:
 * http://dsth3.gotothehash.net/trails2009.html to trails2014.html. Method, held-out rows and the
 * corrections to venues and one hare: docs/kennel-onboarding/handoffs/2026-12-25-dst-h3-history.md.
 *
 * Binds to "Stuttgart H3 Google Calendar", like `backfill-dst-h3-2010-history.ts`. Every row is
 * years outside that source's 90-day window, so no scrape can cancel them.
 *
 *   Dry run:  npx tsx scripts/backfill-dst-h3-archive-history.ts
 *   Apply:    BACKFILL_ALLOW_SELF_SIGNED_CERT=1 BACKFILL_APPLY=1 npx tsx scripts/backfill-dst-h3-archive-history.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/dst-h3-archive-2009-2014.json";

const EXPECTED_ROWS = 188;

runBackfillScript({
  sourceName: "Stuttgart H3 Google Calendar",
  kennelTimezone: "Europe/Berlin",
  label: "Loading frozen DST (dst-h3) 2009-2014 trail archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`dst-h3 archive has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
