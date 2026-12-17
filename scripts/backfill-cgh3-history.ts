/**
 * One-shot historical backfill for Chiang Mai Grand H3 (cgh3, Chiang Mai, Thailand).
 *
 * The live hareline (chiangmaihhh.com/cgh3-hareline/) lists only the current month onward,
 * so its history survives only in the Internet Archive. 16 Wayback captures (2020-11-27 →
 * 2026-06-09) were fetched raw and parsed; 167 runs load, #2 2020-11-02 → #246 2026-01-19.
 * Prod's oldest CGH3 run is #255 (2026-04-06), so none of these overlap it.
 * As of 2026-12-17 the live page 302s to chiangmaih3.com (hareline path 404s) and the source
 * has failed every scrape since 2026-12-09; this archive doesn't depend on it.
 * Handoff: docs/kennel-onboarding/handoffs/2026-12-11-cgh3-history.md.
 *
 * Tiers (how dates were decided):
 *   A, confirmed (35): the row's date is on or before its capture date; the latest capture
 *     wins. #57 and #171 were captured on the run day, before the run. These rows carry hares.
 *   B, inferred (132): a plan row (latest capture wins) whose capture lands on the next
 *     confirmed anchor: either the capture lists the anchor on its confirmed date, or its last
 *     planned run, carried on weekly, reaches it. Every A+B date is a Monday except #90 (Sunday
 *     "Ball Breaker"); run numbers rise strictly with dates. Planned hares are NOT loaded.
 *   C, held out (39), not in the JSON:
 *     #20–#29  the March 2021 plan; the kennel paused, and Oct 2021 re-plans #30 for 1 Nov.
 *     #30–#37, #40  the Oct 2021 capture lists #40 (4 Oct) before #30–#37 (1 Nov–20 Dec):
 *              a number or date typo, and #38/#39 were never captured.
 *     #58–#69  the May 2022 plan runs two weeks behind the confirmed #70 (5 Sep 2022).
 *     #247–#254  the Jan 2026 plan puts #255 on 23 Mar 2026; prod has it on 6 Apr, so two
 *              Mondays were skipped and the captures don't show which.
 *
 * Fields: date, runNumber, hares (tier A only), title only on #90. startTime "17:00" is the
 * live adapter's defaultTime for cgh3. sourceUrl is the Wayback capture each row came from.
 * PII: a re-scan of every string field for emails and phone numbers finds 0.
 *
 * Binds to "Chiang Mai CGH3 Hareline" (upcomingOnly: true → reconcile never cancels these).
 *
 *   Dry run:  npx tsx scripts/backfill-cgh3-history.ts
 *   Apply:    BACKFILL_ALLOW_SELF_SIGNED_CERT=1 BACKFILL_APPLY=1 npx tsx scripts/backfill-cgh3-history.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/cgh3-history.json";

const EXPECTED_ROWS = 167;

runBackfillScript({
  sourceName: "Chiang Mai CGH3 Hareline",
  kennelTimezone: "Asia/Bangkok",
  label: "Loading frozen Chiang Mai Grand H3 (cgh3) Wayback hareline archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`cgh3-history.json has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
