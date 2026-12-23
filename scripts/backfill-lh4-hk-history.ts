/**
 * One-shot historical backfill for Ladies H4 (lh4-hk, Hong Kong).
 *
 * The live "Ladies H4 Hareline" source reads only forward runs (#2895+). This
 * loads 121 past runs, 2002-05-28 → 2024-07-30, from the kennel's former site
 * hkladieshash.com (Internet Archive newsletters, 2002–2009), plus five runs
 * on the current Wix site (#2563, #2719, #2720, #2727, #2773). Each row's
 * `sourceUrl` points at its capture. Handoff: 2026-12-15-lh4-hk-history.md.
 *
 * Tiers (how the date was decided):
 *   A (60) dated write-up, photo album, flyer or dated announcement
 *   B (24) undated write-up; date is the weekly Tuesday slot, neighbours agree
 *   C (37) planned only (hareline/announcement); planned hares and venues are
 *          left out. Loaded because the weekly count lands on the next dated run.
 *
 * Held out (not loaded): "#2020 ~ #2025" (typo, no dates); 08Feb Peng Chau (no
 * number/year); RUN 1693 14 Oct 2003 (date is #1694's slot); #1623; #1926
 * (a Wednesday); #1942–#1948; #1964–#1968; #1986–#1989; the Discovery Bay run
 * of 2004-04-29; the Macau farewell weekend of Sep 2007; the 2000th-run
 * celebrations of Oct 2009.
 *
 * Lettered runs 1959A–1959F (Nov 2008 – Jan 2009) have no runNumber; the label
 * is in the title. Numbered rows carry the live adapter's "Ladies H4 Run #N"
 * title so history and forward runs read alike. Five bare venue names that
 * the geocoder resolves outside Hong Kong (Aberdeen Boat Club, Disneyland, Gold
 * Coast shopping complex, Prince Edward, Hong Kong Cricket Club) end in
 * ", Hong Kong". startTime is set only where a newsletter or flyer states
 * one (issue #3321 is open on the 18:45 vs 19:00 default).
 *
 * PII: the source newsletters carry phone numbers, emails and surnames. The
 * JSON holds only run facts; a re-scan of every string field finds 0 emails
 * and 0 phone numbers.
 *
 * Binds to "Ladies H4 Hareline" (scrapeDays 365). The newest row is July 2024,
 * so reconcile can never cancel these rows. Don't raise scrapeDays on that
 * source without setting upcomingOnly: true.
 *
 *   Dry run:  npx tsx scripts/backfill-lh4-hk-history.ts
 *   Apply:    BACKFILL_ALLOW_SELF_SIGNED_CERT=1 BACKFILL_APPLY=1 npx tsx scripts/backfill-lh4-hk-history.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/lh4-hk-history.json";

const EXPECTED_ROWS = 121;

runBackfillScript({
  sourceName: "Ladies H4 Hareline",
  kennelTimezone: "Asia/Hong_Kong",
  label: "Loading frozen Hong Kong Ladies H4 (lh4-hk) newsletter archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`lh4-hk-history.json has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
