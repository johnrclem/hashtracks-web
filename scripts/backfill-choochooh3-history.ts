/**
 * One-shot historical backfill for Choo-Choo H3 (choochooh3, Chattanooga TN),
 * 2025-01-18 → 2025-12-14: 13 frozen rows, runs #69+8 to #69+20 (issue #3348).
 *
 * The iCal feed HashTracks scrapes is upcoming-only, and prod starts at 2026-01-10.
 * The rows come from the kennel blog's announcements and "Hash Trash" recaps.
 * Sources and held-out events:
 * docs/kennel-onboarding/handoffs/2026-12-17-choochooh3-history.md.
 *
 * Titles use "Hash #69+N - <theme>", matching the 2026 prod rows (the handoff's
 * data file has an en dash). The kennel's "#69+N" numbering has no confirmed
 * integer, so runNumber is left unset. Past Drinking Practices are not loaded.
 *
 * Binds to "Choo-Choo H3 iCal Feed". Every row is older than anything that feed
 * returns, so no scrape can cancel these rows.
 *
 *   Dry run:  npx tsx scripts/backfill-choochooh3-history.ts
 *   Apply:    BACKFILL_ALLOW_SELF_SIGNED_CERT=1 BACKFILL_APPLY=1 npx tsx scripts/backfill-choochooh3-history.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/choochooh3-history-2025.json";

const EXPECTED_ROWS = 13;

runBackfillScript({
  sourceName: "Choo-Choo H3 iCal Feed",
  kennelTimezone: "America/New_York",
  label: "Loading frozen Choo-Choo H3 (choochooh3) 2025 runs #69+8 to #69+20",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`choochooh3 history has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
