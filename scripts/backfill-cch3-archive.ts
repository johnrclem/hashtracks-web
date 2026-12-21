/**
 * One-shot historical backfill for Charm City H3 (cch3, Baltimore MD),
 * 2013-05-17 → 2023-04-22. 192 frozen rows (issue #3330).
 *
 * The iCal feed HashTracks scrapes is a rolling window (scripts/backfill-cch3-history.ts
 * loaded it from 2023-05-12 on). The older runs come from the kennel website's per-event
 * pages and the kennel's Facebook past-events list, with time, venue, hares or cost on
 * some Facebook-only rows filled from Internet Archive captures. Sources, provenance and
 * held-out events: docs/kennel-onboarding/handoffs/2026-12-16-cch3-history.md.
 *
 * Rows by source: 71 website only, 49 website (also on Facebook), 72 Facebook only.
 * These are event announcements, as the live iCal feed is.
 * Three venue names differ from the handoff's data file so they geocode: "Union Square
 * Park" and "Crossbar" carry ", Baltimore, MD", and "Taco Fiesta, 618 S …" drops the
 * address it repeats from locationStreet.
 * The 2020-11-07 row also drops its location, "Baltimore City, MD", which names no venue.
 *
 * Binds to "Charm City H3 iCal Feed". The newest row is far older than that source's
 * lookback, so no scrape can cancel these rows.
 *
 *   Dry run:  npx tsx scripts/backfill-cch3-archive.ts
 *   Apply:    BACKFILL_ALLOW_SELF_SIGNED_CERT=1 BACKFILL_APPLY=1 npx tsx scripts/backfill-cch3-archive.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/cch3-archive-2013-2023.json";

const EXPECTED_ROWS = 192;

runBackfillScript({
  sourceName: "Charm City H3 iCal Feed",
  kennelTimezone: "America/New_York",
  label: "Loading frozen Charm City H3 (cch3) 2013-2023 archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`cch3 archive has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
