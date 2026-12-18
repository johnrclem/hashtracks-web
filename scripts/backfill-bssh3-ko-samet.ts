/**
 * One-shot historical backfill for Bangkok Sabai Saturday Hash (BSSH3).
 *
 * Runs 10 and 11 (Ko Samet outstation weekend, Sat 31 May and Sun 1 June 2025)
 * are missing from HashTracks: Meetup never listed them, and they fall outside
 * the "BSSH3 Website" source's 365-day scrape window.
 *
 * Dates are from the site's JSON feed (https://bangkoksaturdayhash.com/api/get_runs.php,
 * read 2026-12-12): run 10 `"date":"2025-05-31"`, run 11 `"date":"2025-06-01"`,
 * both with `meet_time: null`. The site's pages show each date a day early in a
 * browser west of UTC, which is where #915's "30 May / 31 May" came from (fixed
 * per handoff 2026-12-12-bssh3-website). No start time: the feed has none.
 *
 * Bound to "BSSH3 Website", the source the rows come from. It needs that
 * source's migration to have deployed first.
 *
 * Usage:
 *   1. Dry run first:  npx tsx scripts/backfill-bssh3-ko-samet.ts
 *   2. Execute:        BACKFILL_APPLY=1 npx tsx scripts/backfill-bssh3-ko-samet.ts
 */

import "dotenv/config";
import { reportAndApplyBackfill } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";

const KENNEL_CODE = "bssh3";
const SOURCE_NAME = "BSSH3 Website";
const KENNEL_TIMEZONE = "Asia/Bangkok";

const KO_SAMET_EVENTS: RawEventData[] = [
  {
    date: "2025-05-31",
    kennelTags: [KENNEL_CODE],
    runNumber: 10,
    title: "Run 10 - Ko Samet",
    location: "Ko Samet",
  },
  {
    date: "2025-06-01",
    kennelTags: [KENNEL_CODE],
    runNumber: 11,
    title: "Run 11 - Ko Samet",
    location: "Ko Samet",
  },
];

async function main() {
  const apply = process.env.BACKFILL_APPLY === "1";
  console.log(`Mode: ${apply ? "APPLY (will write to DB)" : "DRY RUN (no writes)"}`);

  await reportAndApplyBackfill({
    apply,
    sourceName: SOURCE_NAME,
    events: KO_SAMET_EVENTS,
    kennelTimezone: KENNEL_TIMEZONE,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
