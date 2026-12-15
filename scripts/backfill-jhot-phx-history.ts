/**
 * One-shot historical backfill for JHOT (jhot-phx, Phoenix, AZ).
 *
 * The Phoenix sources only look forward, so prod starts at 2025-03-25. These are
 * the 35 earlier runs the site still has pages for, 2023-02-14 → 2025-03-11
 * (#3178). Frozen 2026-12-15 from the event pages that
 * https://www.phoenixhhh.org/?s=JHOT lists.
 *
 *   - Title, start and end time are the page's own, minus the date inside two
 *     titles (merge strips it and leaves "#666.69 :"). Location is the venue and
 *     address in the event's text, or the calendar's venue when the text has none.
 *   - Hares: 2023-03-14 adds the co-hare its text names; 2023-09-26 drops a note
 *     about the hare's family.
 *   - 2023-07-25 was at a private house; only the published cross streets are here.
 *   - No runNumber: "#666.69" is a running joke, not a count.
 *   - Left out: 2023-06-13, which became "drinking practice" for want of a hare.
 * PII: a re-scan of every string field for emails and phone numbers finds 0.
 *
 * Binds to "Phoenix H3 Big Ass Calendar" (upcomingOnly:true → reconcile never
 * cancels these).
 *
 *   Dry run:  npx tsx scripts/backfill-jhot-phx-history.ts
 *   Apply:    BACKFILL_ALLOW_SELF_SIGNED_CERT=1 BACKFILL_APPLY=1 npx tsx scripts/backfill-jhot-phx-history.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/jhot-phx-history.json";

const EXPECTED_ROWS = 35;

runBackfillScript({
  sourceName: "Phoenix H3 Big Ass Calendar",
  kennelTimezone: "America/Phoenix",
  label: "Loading frozen JHOT (jhot-phx) runs, 2023-02-14 → 2025-03-11",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`jhot-phx-history.json has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
