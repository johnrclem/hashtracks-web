-- Onboard the Canberra Sunday Bike Hash (canberra-bike-hash) from its own Google Calendar. Refs #3299.
-- Its rides also show on Capital H3's calendar as "Bike hash" and were listed as Capital H3 runs.
-- This step only adds the club and its calendar. Once its first scrapes show the same rides, a
-- follow-up stops Capital's calendar from listing them.
--
-- DATA-ONLY. Vercel runs `prisma migrate deploy`, never `db seed`, so the kennel, its aliases, the
-- source and the SourceKennel link are applied here. prisma/seed-data carries the same rows. The
-- "Australian Capital Territory" region already exists (Capital H3 uses it). No schedule rule: the
-- club's ride Sundays aren't settled yet. Idempotent.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Kennel.
INSERT INTO "Kennel" (
  id, "kennelCode", "shortName", slug, "fullName", region, "regionId", country,
  website, "contactEmail", "scheduleDayOfWeek", "scheduleTime", "scheduleNotes", description,
  latitude, longitude, "createdAt", "updatedAt"
)
SELECT
  'knl_canberra_bike_hash', 'canberra-bike-hash', 'Canberra Bike Hash', 'canberra-bike-hash',
  'Canberra Sunday Bike Hash', r.name, r.id, 'Australia',
  'https://www.canberrabikehash.com', 'csbikehash@gmail.com', 'Sunday', '10:30 AM',
  'Sunday mornings at 10:30; ride dates are on the club''s calendar.',
  'Canberra''s Sunday morning bike hash, a mixed club that rides trail on bikes rather than running it.',
  -35.2809, 149.1300, NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Region" r
WHERE r.name = 'Australian Capital Territory'
ON CONFLICT ("kennelCode") DO NOTHING;

-- 2. Aliases.
INSERT INTO "KennelAlias" (id, "kennelId", alias)
SELECT 'ka_canberra_bike_hash_' || t.n, k.id, t.alias
FROM "Kennel" k,
     (VALUES (1, 'Canberra Sunday Bike Hash'), (2, 'Canberra Bike Hash'),
             (3, 'Canberra Sunday Bike Hash House Harriers')) AS t(n, alias)
WHERE k."kennelCode" = 'canberra-bike-hash'
ON CONFLICT ("kennelId", alias) DO NOTHING;

-- 3. Source.
INSERT INTO "Source" (
  id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays",
  enabled, "healthStatus", "createdAt", "updatedAt"
)
VALUES (
  'src_canberra_bike_hash_gcal', 'Canberra Sunday Bike Hash Calendar', 'csbikehash@gmail.com',
  'GOOGLE_CALENDAR'::"SourceType", '{"defaultKennelTag":"canberra-bike-hash"}'::jsonb,
  7, 'every_6h', 365, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

-- 4. SourceKennel link (merge pipeline source-kennel guard).
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_canberra_bike_hash_gcal', s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'Canberra Sunday Bike Hash Calendar' AND s.type = 'GOOGLE_CALENDAR'::"SourceType"
  AND k."kennelCode" = 'canberra-bike-hash'
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

COMMIT;
