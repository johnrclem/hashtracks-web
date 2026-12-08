-- Onboard Worthy Winchester H3 (worthy-h3, worthyh3.com) — weekly Monday 18:45 Winchester
-- hash, founded 1984. Adds the "Winchester" METRO under United Kingdom.
--
-- DATA-ONLY. Vercel runs `prisma migrate deploy`, never `db seed`, so the new
-- region, the kennel, its aliases, its schedule rule, the Tribe-feed source and the
-- SourceKennel link are applied here. src/lib/region.ts and
-- prisma/seed-data/{kennels,aliases,sources}.ts carry the same rows.
-- Idempotent (ON CONFLICT on natural keys); safe to re-apply.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Region: Winchester METRO under United Kingdom.
INSERT INTO "Region" (
  id, name, slug, country, level, timezone, abbrev, "colorClasses", "pinColor",
  "centroidLat", "centroidLng", "parentId", "createdAt", "updatedAt"
)
SELECT
  'rgn_winchester_uk', 'Winchester', 'winchester', 'UK', 'METRO'::"RegionLevel",
  'Europe/London', 'WNC', 'bg-violet-100 text-violet-700', '#8b5cf6',
  51.0632, -1.308, p.id, NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Region" p
WHERE p.name = 'United Kingdom'
ON CONFLICT (name) DO NOTHING;

-- 2. Kennel.
INSERT INTO "Kennel" (
  id, "kennelCode", "shortName", slug, "fullName", region, "regionId", country,
  website, "logoUrl", "foundedYear", "dogFriendly", "walkersWelcome",
  "scheduleDayOfWeek", "scheduleTime", "scheduleFrequency", "scheduleNotes", description,
  "createdAt", "updatedAt"
)
SELECT
  'knl_worthy_h3', 'worthy-h3', 'Worthy Winchester H3', 'worthy-winchester-h3', 'Worthy Winchester Hash House Harriers',
  'Winchester', r.id, 'UK',
  'https://worthyh3.com/', '/kennel-logos/worthy-h3.webp', 1984, true, true,
  'Monday', '6:45 PM', 'Weekly',
  'Every Monday evening (not over Christmas): meet 6:30 PM, off at 6:45 PM. Winter ''Wibbly Wobbly'' live-hare hash on alternate Wednesdays, 7:00 PM.',
  'Founded at Worthy Down, Hampshire, in January 1984, this friendly Winchester hash meets at a pub every Monday evening for a runners'' trail of 4–5 miles and a walkers'' trail of 2–2.5 miles, ending back at the pub for down-downs. Runners, walkers, families and dogs are welcome.',
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Region" r
WHERE r.name = 'Winchester'
ON CONFLICT ("kennelCode") DO NOTHING;

-- 3. Aliases.
INSERT INTO "KennelAlias" (id, "kennelId", alias)
SELECT 'ka_worthy_h3_' || t.n, k.id, t.alias
FROM "Kennel" k,
     (VALUES (1, 'Worthy H3'), (2, 'Worthy Winchester'), (3, 'Worthy Winchester HHH'),
             (4, 'Worthy Winchester Hash'), (5, 'Very Worthy Winchester'), (6, 'Winchester H3'),
             (7, 'Winchester Hash'))
       AS t(n, alias)
WHERE k."kennelCode" = 'worthy-h3'
ON CONFLICT ("kennelId", alias) DO NOTHING;

-- 4. Schedule rule (seed `scheduleRules`; Vercel never seeds, so it goes inline).
INSERT INTO "ScheduleRule" (
  id, "kennelId", rrule, "startTime", confidence, source, "sourceReference",
  "lastValidatedAt", "isActive", label, "displayOrder", "createdAt", "updatedAt"
)
SELECT
  'sr_worthy_h3_1', k.id, 'FREQ=WEEKLY;BYDAY=MO', '18:45', 'HIGH'::"ScheduleConfidence",
  'SEED_DATA'::"ScheduleRuleSource", 'KennelSeed.scheduleRules[worthy-h3]',
  NOW() AT TIME ZONE 'UTC', true, 'Weekly Monday', 0,
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k."kennelCode" = 'worthy-h3'
ON CONFLICT ("kennelId", rrule, source) DO NOTHING;

-- 5. Source. The Tribe feed is forward-only → upcomingOnly so reconcile never cancels
--    runs that age off it (or the frozen history backfill).
INSERT INTO "Source" (
  id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays",
  enabled, "healthStatus", "createdAt", "updatedAt"
)
VALUES (
  'src_worthy_h3_events', 'Worthy Winchester H3 Events Calendar', 'https://worthyh3.com',
  'HTML_SCRAPER'::"SourceType",
  '{"tribeEvents": true, "kennelTag": "worthy-h3", "upcomingOnly": true, "haresFromOrganizers": true, "runNumberFromRunTitle": true, "titleVenueSegment": true}'::jsonb,
  8, 'daily', 180, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

-- 6. SourceKennel link (merge pipeline source-kennel guard).
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_worthy_h3_events', s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'Worthy Winchester H3 Events Calendar' AND s.type = 'HTML_SCRAPER'::"SourceType"
  AND k."kennelCode" = 'worthy-h3'
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

COMMIT;
