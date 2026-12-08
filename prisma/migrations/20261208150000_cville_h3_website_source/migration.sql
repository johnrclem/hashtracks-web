-- Add the cHARLOTtesville H3 (cvilleh3) website source and retire its empty Meetup source (#3248).
-- The Meetup group lists no events; cvilleh3's last run in HashTracks is 20 Apr 2025.
-- cvillehash.com (WordPress.com) posts every trail with labelled Date/Time/Hare/Where lines
-- (#719 on 15 Nov 2026), and its "2026 Hareline" widget lists the Dirty Santa practice (20 Dec)
-- and the Boozy Lights Walk (22 Dec). "Need Hare" rows are skipped: a third had no trail.
-- upcomingOnly keeps reconcile off past runs that age out of the newest-100-posts fetch.
-- The Meetup source is replaced for good, so replacedById is set (prod-data-ops "Retiring a source").
--
-- DATA-ONLY. Mirrors prisma/seed-data/sources.ts. Idempotent (ON CONFLICT on natural keys).
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Source.
INSERT INTO "Source" (
  id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays",
  enabled, "healthStatus", "createdAt", "updatedAt"
)
VALUES (
  'src_cvilleh3_website', 'cHARLOTtesville H3 Website', 'https://cvillehash.com/',
  'HTML_SCRAPER'::"SourceType",
  '{"upcomingOnly": true}'::jsonb,
  8, 'daily', 1095, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

-- 2. SourceKennel link (merge pipeline source-kennel guard).
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_cvilleh3_website', s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'cHARLOTtesville H3 Website' AND s.type = 'HTML_SCRAPER'::"SourceType"
  AND k."kennelCode" = 'cvilleh3'
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

-- 3. Retire the Meetup source in favour of the website.
UPDATE "Source" old
SET enabled = false,
    "replacedById" = new.id,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Source" new
WHERE old.name = 'cHARLOTtesville H3 Meetup' AND old.type = 'MEETUP'::"SourceType"
  AND new.name = 'cHARLOTtesville H3 Website' AND new.type = 'HTML_SCRAPER'::"SourceType"
  AND (old.enabled OR old."replacedById" IS DISTINCT FROM new.id);

COMMIT;
