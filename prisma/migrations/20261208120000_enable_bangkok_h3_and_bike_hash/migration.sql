-- Enable the two Bangkok sources whose adapters were rewritten against the live sites (#3240).
-- Both rows were created disabled on 11 Apr 2026 with guessed selectors and have never run, so
-- Bangkok H3 (bkk-h3) and Bangkok Hash House Bikers (bhhb) have no runs in HashTracks.
-- Live runs on 7 Dec 2026: Bangkok H3 returned #2541 (12 Dec) and #2542 (19 Dec) plus dated
-- specials into 2027; Bangkok Bikers returned 30 ride days, #697 (13 Dec 2025) to #730 (28 Mar 2027).
-- `upcomingOnly` keeps reconcile off past runs: Bangkok H3's pages show only upcoming runs, and a
-- Bikers archive weekend whose detail page fails to parse is logged as a parse error, not dropped.
-- Bangkok H3's window widens from 90 to 365 days so specials up to the June 2027 AGM are kept.
-- WS5 dark-kennel sweep: docs/ops/dark-kennels-2026-11.md.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET "enabled" = true,
    "scrapeDays" = 365,
    config = COALESCE(config, '{}'::jsonb) || '{"upcomingOnly": true}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "id" = 'cmnw2rdmz0037sxhnkbshfbgm'
  AND "name" = 'Bangkok H3 Website'
  AND "enabled" = false;

UPDATE "Source"
SET "enabled" = true,
    config = COALESCE(config, '{}'::jsonb) || '{"upcomingOnly": true}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "id" = 'cmnw2rdur0039sxhntvw30mdb'
  AND "name" = 'Bangkok Bikers Website'
  AND "enabled" = false;

COMMIT;
