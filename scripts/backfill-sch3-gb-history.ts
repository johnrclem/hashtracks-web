/**
 * One-shot historical backfill for Steel City H3 (sch3-gb, Sheffield, UK).
 *
 * The kennel joined Harrier Central around June 2026, and HC's feed is
 * future-only, so prod starts at run #22 (2026-07-18). The kennel's own Google
 * Site (https://sites.google.com/view/steelcityh3) lists runs #1–#6,
 * 2025-04-12 → 2025-07-26 (handoff 2026-12-07, #3072).
 *
 *   - Titles follow HC's "Steel City H3 Run #N"; #1 and #2 add the site's own
 *     names for those runs ("Inaugural Hash", "Hangover Hash").
 *   - startTime and location only for #1 and #2: the site gives none for #3–#6.
 *   - Left out: the unnumbered 11 April 2025 pub crawl and the Manchester H3
 *     weekend the events page also lists.
 *   - Runs #7–#21 are not on the site, so that gap stays.
 * PII: no row carries a hare or contact detail.
 *
 * Binds to "Steel City H3 Harrier Central" (upcomingOnly:true → reconcile never
 * cancels these).
 *
 *   Dry run:  npx tsx scripts/backfill-sch3-gb-history.ts
 *   Apply:    BACKFILL_ALLOW_SELF_SIGNED_CERT=1 BACKFILL_APPLY=1 npx tsx scripts/backfill-sch3-gb-history.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/sch3-gb-history.json";

const EXPECTED_ROWS = 6;

runBackfillScript({
  sourceName: "Steel City H3 Harrier Central",
  kennelTimezone: "Europe/London",
  label: "Loading frozen Steel City H3 (sch3-gb) runs #1–#6",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`sch3-gb-history.json has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
