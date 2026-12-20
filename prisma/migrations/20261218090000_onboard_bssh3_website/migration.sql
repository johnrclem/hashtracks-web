-- Add the BSSH3 website JSON feed source (schedule ~8 months ahead, run locations).
-- Source-add only; the kennel `bssh3` and its Meetup source already exist. Closes #3264.
--
-- DATA-ONLY. Vercel runs `prisma migrate deploy`, never `db seed`. Mirrors
-- prisma/seed-data/sources.ts. Idempotent (ON CONFLICT on natural keys).
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Source.
INSERT INTO "Source" (
  id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays",
  enabled, "healthStatus", "createdAt", "updatedAt"
)
VALUES (
  'src_bssh3_website', 'BSSH3 Website', 'https://bangkoksaturdayhash.com/api/get_runs.php',
  'HTML_SCRAPER'::"SourceType",
  '{"upcomingOnly": true}'::jsonb,
  6, 'daily', 365, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

-- 2. SourceKennel link (merge pipeline source-kennel guard).
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_bssh3_website', s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'BSSH3 Website' AND s.type = 'HTML_SCRAPER'::"SourceType"
  AND k."kennelCode" = 'bssh3'
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

COMMIT;
