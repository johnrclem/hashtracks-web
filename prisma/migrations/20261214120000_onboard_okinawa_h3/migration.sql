-- Onboard Okinawa Hash House Harriers (okinawa-h3), the main Saturday hash. Only its sibling, the
-- Okinawa Poofters (oph3), was on HashTracks. Runs come from the kennel's public Facebook Page.
--
-- DATA-ONLY. Vercel runs `prisma migrate deploy`, never `db seed`, so the kennel, its aliases, its
-- schedule rule, the source and the SourceKennel link are applied here. prisma/seed-data carries the
-- same rows. The "Okinawa" METRO region already exists. Idempotent.
--
-- The Page is shared with the Poofters, so their titles are skipped here; their own Harrier Central
-- source keeps them.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Kennel.
INSERT INTO "Kennel" (
  id, "kennelCode", "shortName", slug, "fullName", region, "regionId", country,
  website, "facebookUrl", "instagramHandle", "foundedYear", founder, "walkersWelcome",
  "scheduleDayOfWeek", "scheduleTime", "scheduleFrequency", "scheduleNotes", description,
  latitude, longitude, "createdAt", "updatedAt"
)
SELECT
  'knl_okinawa_h3', 'okinawa-h3', 'Okinawa H3', 'okinawa-h3', 'Okinawa Hash House Harriers',
  r.name, r.id, 'Japan',
  'https://okinawah3.wixsite.com/okih3', 'https://www.facebook.com/OkinawaH3', 'okinawah3',
  1980, 'Dal "Jock" Trader', true,
  'Saturday', '1:00 PM', 'Weekly',
  'Saturdays at 1pm (2pm in summer), with extra trails on other days posted as they come.',
  'Okinawa Hash House Harriers has been laying trail on Okinawa Island, Japan, since February 1980. The main hash runs every Saturday afternoon, with trails of 2–5 miles for runners and walkers. First trail free.',
  26.34, 127.77, NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Region" r
WHERE r.name = 'Okinawa'
ON CONFLICT ("kennelCode") DO NOTHING;

-- 2. Aliases. No bare "OH3": Oregon and Oslo already use it.
INSERT INTO "KennelAlias" (id, "kennelId", alias)
SELECT 'ka_okinawa_h3_' || t.n, k.id, t.alias
FROM "Kennel" k,
     (VALUES (1, 'Okinawa H3'), (2, 'Okinawa HHH'), (3, 'Okinawa Hash'), (4, 'Okinawa Hash House Harriers'))
       AS t(n, alias)
WHERE k."kennelCode" = 'okinawa-h3'
ON CONFLICT ("kennelId", alias) DO NOTHING;

-- 3. Schedule rule (seed `scheduleRules`).
INSERT INTO "ScheduleRule" (
  id, "kennelId", rrule, "startTime", confidence, source, "sourceReference",
  "lastValidatedAt", "isActive", "displayOrder", "createdAt", "updatedAt"
)
SELECT
  'sr_okinawa_h3_1', k.id, 'FREQ=WEEKLY;BYDAY=SA', '13:00', 'HIGH'::"ScheduleConfidence",
  'SEED_DATA'::"ScheduleRuleSource", 'KennelSeed.scheduleRules[okinawa-h3]',
  NOW() AT TIME ZONE 'UTC', true, 0, NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k."kennelCode" = 'okinawa-h3'
ON CONFLICT ("kennelId", rrule, source) DO NOTHING;

-- 4. Source.
INSERT INTO "Source" (
  id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays",
  enabled, "healthStatus", "createdAt", "updatedAt"
)
VALUES (
  'src_okinawa_h3_facebook', 'Okinawa H3 Facebook Hosted Events',
  'https://www.facebook.com/OkinawaH3/upcoming_hosted_events',
  'FACEBOOK_HOSTED_EVENTS'::"SourceType",
  '{"kennelTag":"okinawa-h3","pageHandle":"OkinawaH3","timezone":"Asia/Tokyo","upcomingOnly":true,"includePastEvents":true,"silentlySkipPatterns":[{"pattern":"^\\s*(?:OPH3\\b|Okinawa Poofter|Poofter)","field":"title"}]}'::jsonb,
  8, 'daily', 90, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

-- 5. SourceKennel link (merge pipeline source-kennel guard).
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_okinawa_h3_facebook', s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'Okinawa H3 Facebook Hosted Events' AND s.type = 'FACEBOOK_HOSTED_EVENTS'::"SourceType"
  AND k."kennelCode" = 'okinawa-h3'
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

COMMIT;
