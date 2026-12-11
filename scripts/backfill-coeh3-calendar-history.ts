/**
 * One-shot historical backfill for City of Exeter H3 (Exeter, England).
 *
 * The "City of Exeter H3 Hash Diary" Google Calendar carries every run back to
 * 2019-09-08 (one event per run, no RRULEs). The recurring scrape keeps
 * `scrapeDays: 365`, so the older rows come in through this wide-window pass.
 * GOOGLE_CALENDAR is API-backed, so the wide pull is safe.
 *
 * `timezone` is mandatory: the feed is UTC, so without it every summer run
 * reads as 10:00 instead of 11:00 BST.
 *
 * Usage:
 *   Dry run: npx tsx scripts/backfill-coeh3-calendar-history.ts
 *   Apply:   BACKFILL_APPLY=1 npx tsx scripts/backfill-coeh3-calendar-history.ts
 *   Env:     GOOGLE_CALENDAR_API_KEY, DATABASE_URL
 */

import "dotenv/config";
import { backfillGCalSource } from "./lib/gcal-backfill";

backfillGCalSource({
  sourceName: "City of Exeter H3 Hash Diary Calendar",
  days: 3000,
  timezone: "Europe/London",
}).catch((err) => {
  console.error(err);
  process.exit(1);
});
