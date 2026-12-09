/**
 * Second historical backfill for Devonport H3 (devonport-h3).
 *
 * 366 runs, 2012-02-20 to 2025-07-14 (28 fill the Jan-Jul 2025 gap, #2246-#2273;
 * 338 predate April 2024), parsed from the Blogger archive. Excludes every run
 * number and date already in devonport-h3-history.json.
 *
 *   Dry run:  npx tsx scripts/backfill-devonport-h3-history-2.ts
 *   Apply:    BACKFILL_APPLY=1 npx tsx scripts/backfill-devonport-h3-history-2.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/devonport-h3-history-2.json";

runBackfillScript({
  sourceName: "Devonport H3 Blogger Feed",
  kennelTimezone: "Australia/Hobart",
  label: "Loading frozen Devonport H3 (devonport-h3) announcement archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length === 0) {
      throw new Error("devonport-h3-history-2.json is empty — expected 366 frozen runs. Aborting.");
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
