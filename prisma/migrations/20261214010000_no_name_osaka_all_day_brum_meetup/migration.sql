-- Source fixes for three dark kennels.
--
-- No Name H3 (n2h3) and Osaka H3 (osaka-h3): their calendars now list runs as all-day entries, which the
-- adapter skips unless the source opts in. No Name stopped at #792 (1 Oct 2026) for that reason; its
-- calendar lists #793 to #813. Osaka lost #279 and #281. No Name's all-day entries keep the 18:45
-- gathering time, and "(B-day trail!)" in a title is not read as the hare.
--
-- Brum and Black Country H3 (bbch3): posts its runs on Meetup. Harrier Central only ever had #1.
--
-- DATA-ONLY. Mirrors prisma/seed-data/sources.ts. Idempotent.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. All-day runs. Guarded on the keys being absent, so an admin's later edit stays.
UPDATE "Source" AS s
SET config = s.config || add.config, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('No Name H3 Calendar',
   '{"includeAllDayEvents":true,"defaultStartTime":"18:45","titleStripPatterns":["\\([^().]*\\b(?:trail|hash)!+\\)$"]}'::jsonb),
  ('Osaka H3 Google Calendar', '{"includeAllDayEvents":true}'::jsonb)
) AS add(source_name, config)
WHERE s.name = add.source_name
  AND s.type = 'GOOGLE_CALENDAR'::"SourceType"
  AND NOT (s.config ?| ARRAY['includeAllDayEvents', 'defaultStartTime', 'titleStripPatterns']);

-- 2. Brum's Meetup source.
INSERT INTO "Source" (
  id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays",
  enabled, "healthStatus", "createdAt", "updatedAt"
)
VALUES (
  'src_bbch3_meetup', 'Brum and Black Country H3 Meetup',
  'https://www.meetup.com/brum-and-black-country-hash-house-harriers/',
  'MEETUP'::"SourceType",
  '{"upcomingOnly":true,"groupUrlname":"brum-and-black-country-hash-house-harriers","kennelTag":"bbch3","extractRunNumber":true}'::jsonb,
  7, 'daily', 365, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

-- 3. Its kennel link (merge pipeline source-kennel guard).
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_bbch3_meetup', s.id, k.id
FROM "Source" s
JOIN "Kennel" k ON k."kennelCode" = 'bbch3'
WHERE s.name = 'Brum and Black Country H3 Meetup' AND s.type = 'MEETUP'::"SourceType"
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

-- 4. No Name #792: the occasion in the title was stored as the hare. A scrape can't correct it: the
--    details glue the label to the run number ("#792Who: Prodigal Son of Dick Cheney"), so no hare is
--    read, and merge then keeps the stored one.
UPDATE "Event"
SET "haresText" = 'Prodigal Son of Dick Cheney', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn0gfskw003204l53z5klntf' AND "haresText" = 'Squirt''s Analversay Hash!';

COMMIT;
