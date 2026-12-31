/**
 * One-shot historical backfill for Copenhagen Howling H3 (ch4-dk): 182 runs,
 * 2002-04-25 (#82) → 2025-12-05 (#363). Issue #3498.
 *
 * ch4.dk keeps its old runsheet rows inside HTML comments. The live adapter reads only the
 * visible rows, so these never reached HashTracks. The rows were read once from the page source.
 * Method and caveats: docs/kennel-onboarding/handoffs/2026-12-23-ch4-dk-history.md.
 *
 * Difference from the handoff's data file: a stray comma left by a line break is removed from
 * three hare cells (#104, #111, #200) and two locations (#204, #208).
 *
 * Every row has its own `sourceUrl` fragment (the page has no such anchors). With one shared URL,
 * the merge's same-URL date correction could move a stored run: #222 and #243 are each on
 * HashTracks under another date within 30 days.
 *
 * Binds to "Copenhagen Howling H3 Runsheet". Every row is more than 365 days old, outside that
 * source's scrape window, so no scrape can cancel them.
 *
 *   Dry run:  npx tsx scripts/backfill-ch4-dk-runsheet-history.ts
 *   Apply:    BACKFILL_ALLOW_SELF_SIGNED_CERT=1 BACKFILL_APPLY=1 npx tsx scripts/backfill-ch4-dk-runsheet-history.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/ch4-dk-runsheet-2002-2025.json";

const EXPECTED_ROWS = 182;

runBackfillScript({
  sourceName: "Copenhagen Howling H3 Runsheet",
  kennelTimezone: "Europe/Copenhagen",
  label: "Loading frozen CH4 (ch4-dk) 2002-2025 runsheet archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`ch4-dk archive has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
