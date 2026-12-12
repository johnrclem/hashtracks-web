/**
 * One-shot historical backfill for Steel City H3 (sch3-gb, Sheffield, UK).
 *
 * The kennel joined Harrier Central around June 2026, and HC's feed is
 * future-only, so prod starts at run #22 (2026-07-18). Runs #1–#7, 2025-04-12 →
 * 2025-08-30, come from two pages the kennel runs itself (#3072):
 *   - #1–#3: its Google Site, https://sites.google.com/view/steelcityh3
 *     (which also lists #4–#6, on the same dates as Meetup).
 *   - #4–#7: its Meetup group, https://www.meetup.com/steel-city-hash-house-harriers
 *
 *   - #3 has no startTime or location: the site gives none. Only #4 names hares.
 *   - #5 and #6 met in Sheffield to travel out, so location is the noon meeting
 *     point and the description (trimmed from Meetup) has where to go direct.
 *   - Left out: the unnumbered 11 April 2025 pub crawl and the Manchester H3
 *     weekend the site also lists.
 *   - Runs #8–#21 are on neither page, so that gap stays.
 * PII: a re-scan of every string field for emails and phone numbers finds 0.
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

const EXPECTED_ROWS = 7;

runBackfillScript({
  sourceName: "Steel City H3 Harrier Central",
  kennelTimezone: "Europe/London",
  label: "Loading frozen Steel City H3 (sch3-gb) runs #1–#7",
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
