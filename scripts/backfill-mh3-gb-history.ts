/**
 * One-shot historical backfill for Manchester H3 (mh3-gb, Manchester, UK).
 *
 * The kennel joined Harrier Central around July 2026, and HC's feed is
 * future-only, so prod starts at 2026-07-16. The kennel's own "Past R*ns" page
 * (https://www.manchesterh3.co.uk/past-rns.html) lists 6 earlier runs,
 * 2026-05-23 → 2026-07-05 (handoff 2026-12-06, #3013). Titles are verbatim;
 * multi-hare lines ("A and B", "A & B") are joined with ", " as prod rows are.
 *
 *   - Titles keep the page's `R*n NNN - ` prefix, as HC rows do.
 *   - runNumber only where the page prints an integer (286, 287). "286.5" stays
 *     in the title only; #288 (one of 3–5 July) is unplaced, so left blank.
 *   - No startTime, venue, coords or cost: the page has none. Not synthesized.
 * PII: hare names are published hash nicknames; a re-scan of every string field
 * for emails and phone numbers (dashed / spaced / parenthesised / 10-digit /
 * 7-digit) finds 0.
 *
 * Binds to "Manchester H3 Harrier Central" (upcomingOnly:true → reconcile never
 * cancels these).
 *
 *   Dry run:  npx tsx scripts/backfill-mh3-gb-history.ts
 *   Apply:    BACKFILL_ALLOW_SELF_SIGNED_CERT=1 BACKFILL_APPLY=1 npx tsx scripts/backfill-mh3-gb-history.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/mh3-gb-history.json";

const EXPECTED_ROWS = 6;

runBackfillScript({
  sourceName: "Manchester H3 Harrier Central",
  kennelTimezone: "Europe/London",
  label: "Loading frozen Manchester H3 (mh3-gb) Past R*ns archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`mh3-gb-history.json has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
