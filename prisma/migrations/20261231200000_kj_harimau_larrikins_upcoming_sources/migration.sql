-- Two more sources of upcoming runs, one for each of two kennels.
--
-- KJ Harimau's published hareline sheet (#4294): its hares are signed up months ahead, and the
-- blog, the only source so far, posts one run at a time and skips weeks. Trust 5, below the
-- blog's 7: on runs both list, the sheet only fills empty fields.
--
-- Carolina Larrikins' "Next Trail" page (#4297): one run, overwritten each time. Trust 8, above
-- the static schedules' 3, whose card for the same day says only "Raleigh, NC".
--
-- DATA-ONLY. Mirrors prisma/seed-data/sources.ts. Idempotent.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Sources.
INSERT INTO "Source" (
  id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays",
  enabled, "healthStatus", "createdAt", "updatedAt"
)
VALUES (
  'src_kj_harimau_hareline_sheet', 'KJ Harimau H3 Hareline Sheet',
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vRLBosYTOy4b2HVgQYZxJeN20yLUWSha42xwdQ4ED-PrdvOG1fo2Gth34itlvBzn4YvDccm5J3qJ-PN/pubhtml?gid=739245200&single=true',
  'GOOGLE_SHEETS'::"SourceType",
  '{"sheetId":"anonymous","csvUrl":"https://docs.google.com/spreadsheets/d/e/2PACX-1vRLBosYTOy4b2HVgQYZxJeN20yLUWSha42xwdQ4ED-PrdvOG1fo2Gth34itlvBzn4YvDccm5J3qJ-PN/pub?gid=739245200&single=true&output=csv","skipRows":4,"dayFirst":true,"columns":{"runNumber":1,"date":2,"hares":4,"location":7,"title":8,"locationFallback":9},"standInHare":{"column":6,"unlessRemark":{"column":5,"startsWith":"Contracted"},"clubName":"KHHHKJ"},"kennelTagRules":{"default":"kj-harimau"},"requireRunNumber":true,"skipUnplannedRows":["hares","title"],"startTimeRules":{"default":"18:00"},"silentlySkipPatterns":[{"pattern":"^(?:MCO|No Run)$","field":"hares"}]}'::jsonb,
  5, 'daily', 365, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

INSERT INTO "Source" (
  id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays",
  enabled, "healthStatus", "createdAt", "updatedAt"
)
VALUES (
  'src_larrikins_next_trail', 'Carolina Larrikins Next Trail',
  'https://www.carolinalarrikins.com/next-hash/',
  'HTML_SCRAPER'::"SourceType",
  '{"upcomingOnly":true}'::jsonb,
  8, 'daily', 90, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

-- 2. SourceKennel links (merge pipeline source-kennel guard).
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_kj_harimau_hareline_sheet', s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'KJ Harimau H3 Hareline Sheet' AND s.type = 'GOOGLE_SHEETS'::"SourceType"
  AND k."kennelCode" = 'kj-harimau'
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_larrikins_next_trail', s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'Carolina Larrikins Next Trail' AND s.type = 'HTML_SCRAPER'::"SourceType"
  AND k."kennelCode" = 'larrikins'
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

COMMIT;
