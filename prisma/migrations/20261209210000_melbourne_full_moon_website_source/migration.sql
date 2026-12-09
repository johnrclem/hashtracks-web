-- Add the Melbourne Full Moon H3 (melbourne-full-moon) website source and fill its kennel profile (#3247).
-- The Melbourne New Moon Meetup, the kennel's only source, never carried its runs, so it has none in HashTracks.
-- The kennel's Google Site lists run #315 on Sun 20 Dec 2026 on its home page, and its
-- "Write Up of Recent Runs" page has every run back to #233 in Apr 2019.
-- upcomingOnly: the write-up page is edited by hand, so reconcile stays off past runs.
-- The profile replaces the Meetup-era stub, and only while the stub is still in place.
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

-- 3. Kennel profile, from the site.
UPDATE "Kennel"
SET description = 'The Melbourne Howlers Full Moon Hash House Harriers run and walk bush trails within about an hour''s drive of the Melbourne CBD. Families welcome; no fees.',
    "scheduleDayOfWeek" = 'Sunday',
    "scheduleFrequency" = 'Full Moon',
    "scheduleNotes" = 'Sunday nearest the full moon: 3:00 PM in winter, 4:00 PM during daylight saving.',
    "facebookUrl" = COALESCE("facebookUrl", 'https://www.facebook.com/groups/201723250489804'),
    "foundedYear" = COALESCE("foundedYear", 2000),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'melbourne-full-moon'
  AND "scheduleNotes" LIKE 'Posted via Melbourne New Moon Meetup aggregator%';

COMMIT;
