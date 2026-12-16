-- BurlyH3 2025 history (2026-12-16). Refs #3229.
--
-- Widens the Burlington H3 Google Calendar's kennelPatterns so the kennel's own runs that carry
-- no "BTVH3" in the title ("BTV #846", Invihash, Red Dress, Bonus Pizza) are kept by strict
-- routing, and turns on readTemplateFields so the "Length:" line fills trail length. Mirrors
-- prisma/seed-data/sources.ts. Other config keys are untouched.
--
-- DATA-ONLY. Guarded on the value it replaces, so a re-run changes nothing. The 2025 events
-- themselves come from scripts/backfill-gcal-history.ts, run by hand after this is deployed.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET config = config || '{"kennelPatterns":[["\\bBTVH3\\b|\\bBurlington H3\\b|\\bBTV #\\d+", "burlyh3"], ["^(?!.*(?:Von Tramp|Non Tramp|Leaf Peeper|Nightmare Bimbo|Slopey Seconds|Soup H3|Oops All Bars|Bougie)).*\\b(?:Invihash|Red Dress|Bonus Pizza)\\b","burlyh3"]],"readTemplateFields":true}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'mig_20261105_burlyh3_gcal' AND type = 'GOOGLE_CALENDAR'::"SourceType"
  AND config -> 'kennelPatterns' = '[["\\bBTVH3\\b|\\bBurlington H3\\b","burlyh3"]]'::jsonb;

COMMIT;
