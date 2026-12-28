-- Key West H3: keep members' trips, events elsewhere and a private booking reminder off the site.
-- Refs #4092. Mirrored from prisma/seed-data/sources.ts.
--
-- Trips abroad are already left out of this calendar (20261227210000_wave1_calendar_settings), but that filter named
-- only the all-day entries. This adds the timed ones. The next scrape no longer lists them and cancels their twelve
-- events: 1, 2, 3, 3 and 9 May (one Balkan trip), 15 June, 15 August, 7, 8, 11 and 30 October and 4 November 2027.
--
-- Expected: 1 source updated. Guarded on the old value, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET config = jsonb_set(config, '{skipPatterns}', (config->'skipPatterns') || '[
    "\\b(?:Balkan Hash Tour|Sofia, Bulgaria|Serbia Hash|N\\. Macedonia|Lefkas)\\b",
    "\\b(?:Vancouver PreLube|Dubrovnik|IAH \\d{4}|Airbnb|Babe''s Hash Cruise|Pan-Asia)\\b"
  ]'::jsonb),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmgfh1v40050unm9lh14zxyf'
  AND config->'skipPatterns' = '[
    "\\bfamily\\s+in\\s+(?:unit\\s+|#\\s*)?\\d+\\b",
    "\\bbirthday$",
    "\\b(?:Phuket|Suriname|PanSoAm|Greece (?:Hash Cat|Sunsail)|Alaska Interhash|Tour through the Balkans|Eurohash|Croatia Sunsail|Pan Asia|Maldives)\\b"
  ]'::jsonb;

COMMIT;
