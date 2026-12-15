/**
 * One-shot historical backfill for Berlin Full Moon H3 (bh3fm, Berlin, Germany).
 *
 * The live source returns the kennel's whole archive since the 2021 relaunch,
 * but the adapter keeps 365 days, so prod starts at #145 (2026-01-03). These
 * are the 48 earlier runs, #94 2021-11-19 → #143 2025-11-05 (handoff
 * 2026-12-08, #3170). Frozen 2026-12-13 from
 * https://www.berlin-h3.eu/api/v1/runs/all by running each row through the
 * adapter's own `parseBerlinRun`, so they match what a live scrape emits
 * apart from the edits below.
 *
 * Edits:
 *   - #94's sourceUrl used the retired new.berlin-h3.eu host (its TLS
 *     certificate is invalid); it now points at the same post on www.
 *   - #114's startTime is 14:45 in the API; its own post says the trail "will
 *     begin at 7pm", so it is 19:00 here. (#111's odd 18:36 is intentional.)
 *   - #132's hare is Ringpiece in the API; its own post says "Hare: Lemmiwanks".
 *   - #117's description gave a hasher's home address and surname; removed.
 *
 * Not here: #96 (deleted in the source), #97 (never in it), and #144, which the
 * API files under "Berlin H3" and prod already shows under berlinh3.
 *
 * PII: a re-scan of every string field for emails and phone numbers finds 0.
 *
 * Binds to "Berlin H3 Run API". That source is not upcomingOnly, but reconcile
 * looks back only `scrapeDays` (365), and the newest row is older than that.
 * Don't scrape it with a wider window: the API would overwrite the edits above
 * and bring #117's address back.
 *
 *   Dry run:  npx tsx scripts/backfill-bh3fm-history.ts
 *   Apply:    BACKFILL_ALLOW_SELF_SIGNED_CERT=1 BACKFILL_APPLY=1 npx tsx scripts/backfill-bh3fm-history.ts
 */
import "dotenv/config";
import { runBackfillScript } from "./lib/backfill-runner";
import type { RawEventData } from "@/adapters/types";
import history from "./data/bh3fm-history.json";

const EXPECTED_ROWS = 48;

runBackfillScript({
  sourceName: "Berlin H3 Run API",
  kennelTimezone: "Europe/Berlin",
  label: "Loading frozen Berlin Full Moon H3 (bh3fm) run archive",
  fetchEvents: async () => {
    const events = history as RawEventData[];
    if (events.length !== EXPECTED_ROWS) {
      throw new Error(`bh3fm-history.json has ${events.length} rows, expected ${EXPECTED_ROWS}. Aborting.`);
    }
    return events;
  },
}).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
