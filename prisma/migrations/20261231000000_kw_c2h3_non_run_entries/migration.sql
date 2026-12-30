-- Key West H3 (#4090) and Corpus Christi H3 (#3361): keep entries that aren't runs off the site, on the
-- owner's decision of 30 Dec 2026. Mirrored from prisma/seed-data/sources.ts.
--
-- 1. Key West H3 Google Calendar: three more skipPatterns, for the town's own events (Christmas Lights
--    Parade, Seafood Festival, King Mango Strut, Fantasy Fest, Conch Republic Days, Hemingway Days) and
--    for socials (Brunch at ..., Reef Relief ..., Movie). "Hash Fantasy Fest" and the Fantasy Fest 5K
--    don't match. Guarded on the old value. 1 row.
-- 2. Corpus Christi H3 Calendar: its first skipPatterns, for four social entries with no run number or
--    hare. Guarded on the key being absent. 1 row.
-- 3. The Key West and C2H3 events with those titles already listed are cancelled, at any date: the next
--    scrape no longer lists them, and it would not cancel past ones. Runs someone checked in to, hared
--    or logged are kept. The private-looking address on "Crafting and singing" is cleared, because a
--    cancelled event keeps its own page.
--
-- A re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1.
UPDATE "Source"
SET config = jsonb_set(config, '{skipPatterns}', (config->'skipPatterns') || '[
    "\\b(?:Christmas Lights Parade|Seafood Festival)\\b",
    "^(?:King Mango Strut|Movie|Fantasy Fest|Conch Republic Days|Hemingway Days)$",
    "^(?:Brunch at|Reef Relief)\\b"
  ]'::jsonb),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmgfh1v40050unm9lh14zxyf' AND type = 'GOOGLE_CALENDAR'::"SourceType"
  AND config->'skipPatterns' = '[
    "\\bfamily\\s+in\\s+(?:unit\\s+|#\\s*)?\\d+\\b",
    "\\bbirthday$",
    "\\b(?:Phuket|Suriname|PanSoAm|Greece (?:Hash Cat|Sunsail)|Alaska Interhash|Tour through the Balkans|Eurohash|Croatia Sunsail|Pan Asia|Maldives)\\b",
    "\\b(?:Balkan Hash Tour|Sofia, Bulgaria|Serbia Hash|N\\. Macedonia|Lefkas)\\b",
    "\\b(?:Vancouver PreLube|Dubrovnik|IAH \\d{4}|Airbnb|Babe''s Hash Cruise|Pan-Asia)\\b"
  ]'::jsonb;

-- 2.
UPDATE "Source"
SET config = config || jsonb_build_object('skipPatterns', jsonb_build_array(
      '^(?:Crafting and singing|Barefoot Mardi Gras|Icbinm|Teal dress .*TYT[''’]?S)$')),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmqb687f0025uom9kdh0s97f' AND type = 'GOOGLE_CALENDAR'::"SourceType"
  AND NOT (COALESCE(config, '{}'::jsonb) ? 'skipPatterns');

-- 3.
UPDATE "Event" e
SET "locationName" = NULL, "locationStreet" = NULL, "locationAddress" = NULL, "locationCity" = NULL,
    latitude = NULL, longitude = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId" AND k."kennelCode" = 'c2h3'
  AND lower(e.title) = 'crafting and singing' AND e.date::date = DATE '2026-02-16'
  AND NOT e."isManualEntry"
  AND COALESCE(e."locationName", e."locationStreet", e."locationAddress", e."locationCity") IS NOT NULL;

UPDATE "Event" e
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId"
  AND e.status <> 'CANCELLED' AND NOT e."isManualEntry"
  AND (
    (k."kennelCode" = 'kwh3' AND (
      e.title ~* '\m(?:Christmas Lights Parade|Seafood Festival)\M'
      OR e.title ~* '^(?:King Mango Strut|Movie|Fantasy Fest|Conch Republic Days|Hemingway Days)$'
      OR e.title ~* '^(?:Brunch at|Reef Relief)\M'))
    OR (k."kennelCode" = 'c2h3'
      AND e.title ~* '^(?:Crafting and singing|Barefoot Mardi Gras|Icbinm|Teal dress .*TYT[''’]?S)$')
  )
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = e.id);

COMMIT;
