-- Add the Melbourne Full Moon H3 (melbourne-full-moon) website source and fill its kennel profile (#3247).
-- The Melbourne New Moon Meetup, the kennel's only source, never carried its runs, so it has none in HashTracks.
-- The kennel's Google Site lists run #315 on Sun 20 Dec 2026 on its home page, and its
-- "Write Up of Recent Runs" page has every run back to #233 in Apr 2019.
-- upcomingOnly: the write-up page is edited by hand, so reconcile stays off past runs.
-- The profile replaces the Meetup-era stub, field by field, only where the stub value is still in place.
--
-- DATA-ONLY. Mirrors prisma/seed-data/sources.ts and kennels.ts. Idempotent.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Source.
INSERT INTO "Source" (
  id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays",
  enabled, "healthStatus", "createdAt", "updatedAt"
)
VALUES (
  'src_melbourne_full_moon_website', 'Melbourne Full Moon H3 Website', 'https://sites.google.com/view/melbournefullmoonhash',
  'HTML_SCRAPER'::"SourceType",
  '{"upcomingOnly": true}'::jsonb,
  8, 'daily', 3650, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

-- 2. SourceKennel link (merge pipeline source-kennel guard).
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_melbourne_full_moon_website', s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'Melbourne Full Moon H3 Website' AND s.type = 'HTML_SCRAPER'::"SourceType"
  AND k."kennelCode" = 'melbourne-full-moon'
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

-- 3. Kennel profile, from the site. Each field changes only while it still holds the stub value.
UPDATE "Kennel"
SET
    "description" = CASE WHEN "description" = 'Melbourne Full Moon HHH — the New Moon HHH''s country cousin (per the aggregator Meetup About). Events publish through the melbourne-new-moon-running-group Meetup. Profile is a stub pending full research.' THEN 'The Melbourne Howlers Full Moon Hash House Harriers run and walk bush trails within about an hour''s drive of the Melbourne CBD. Families welcome; no fees.' ELSE "description" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" = 'Posted via Melbourne New Moon Meetup aggregator — full cadence TBD (stub).' THEN 'Sunday nearest the full moon: 3:00 PM in winter, 4:00 PM during daylight saving.' ELSE "scheduleNotes" END,
    "scheduleDayOfWeek" = CASE WHEN "scheduleDayOfWeek" IS NULL THEN 'Sunday' ELSE "scheduleDayOfWeek" END,
    "scheduleFrequency" = CASE WHEN "scheduleFrequency" = 'Monthly' THEN 'Full Moon' ELSE "scheduleFrequency" END,
    "facebookUrl" = CASE WHEN "facebookUrl" IS NULL THEN 'https://www.facebook.com/groups/201723250489804' ELSE "facebookUrl" END,
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 2000 ELSE "foundedYear" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'melbourne-full-moon'
  AND ("description" = 'Melbourne Full Moon HHH — the New Moon HHH''s country cousin (per the aggregator Meetup About). Events publish through the melbourne-new-moon-running-group Meetup. Profile is a stub pending full research.'
       OR "scheduleNotes" = 'Posted via Melbourne New Moon Meetup aggregator — full cadence TBD (stub).'
       OR "scheduleDayOfWeek" IS NULL OR "scheduleFrequency" = 'Monthly'
       OR "facebookUrl" IS NULL OR "foundedYear" IS NULL);

COMMIT;
