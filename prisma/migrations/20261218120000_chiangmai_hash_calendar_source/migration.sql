-- Add the Chiang Mai kennels' shared Google Calendar (chiangmaih3@gmail.com) as the source for
-- CH4 (ch4-cm) and CGH3 (cgh3). Their hareline pages went away with the chiangmaihhh.com ->
-- chiangmaih3.com move, and #3811 paused both hareline sources. The calendar lists every Chiang Mai
-- kennel; strictKennelRouting keeps only CH4 and CGH3 (CH3, CSH3 and CBH3 have hareline sources).
--
-- replacedById on the two paused hareline sources lets the calendar's reconcile cancel an upcoming
-- run that only the old pages listed, inside the dates the calendar covers. Past runs (including the
-- #3800 CGH3 history backfill, bound to the CGH3 hareline source) stay shielded. Refs #3374.
--
-- DATA-ONLY. Mirrors prisma/seed-data/sources.ts. Idempotent.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Source.
INSERT INTO "Source" (
  id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays",
  enabled, "healthStatus", "createdAt", "updatedAt"
)
VALUES (
  'src_chiangmai_hash_gcal', 'Chiang Mai Hash Google Calendar', 'chiangmaih3@gmail.com',
  'GOOGLE_CALENDAR'::"SourceType",
  '{"kennelPatterns":[["\\bCH4\\b","ch4-cm"],["\\bCGH3\\b","cgh3"]],"strictKennelRouting":true,"timezone":"Asia/Bangkok","skipPatterns":["#\\s*\\d*X{2,}\\b","\\bNO\\s+RUN\\b"],"titleHarePattern":["\\bHares?\\s*:\\s*(\\S.*)$","\\bRun\\s*#\\s*\\d+\\s*-\\s*((?!.*\\b(?:out\\s*station|birthday|run|hash|crawl|party|christmas|new\\s+year)\\b)\\S.*)$"],"alwaysStripTitleHareSpan":true,"titleStripPatterns":["^.*?\\b(?:CH4|CGH3)\\b\\s*(?:Run\\s*#\\s*\\d+)?\\s*-?\\s*"],"summaryIsCanonicalTitle":true}'::jsonb,
  7, 'daily', 365, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

-- 2. SourceKennel links (merge pipeline source-kennel guard).
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_chiangmai_hash_gcal_' || replace(k."kennelCode", '-', '_'), s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'Chiang Mai Hash Google Calendar' AND s.type = 'GOOGLE_CALENDAR'::"SourceType"
  AND k."kennelCode" IN ('ch4-cm', 'cgh3')
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

-- 3. The paused CH4 and CGH3 hareline sources are replaced by the calendar.
UPDATE "Source" old
SET "replacedById" = s.id, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Source" s
WHERE s.name = 'Chiang Mai Hash Google Calendar' AND s.type = 'GOOGLE_CALENDAR'::"SourceType"
  AND old.id IN ('cmnw2rcrh002zsxhnmu7dip1v', 'cmnw2rcke002xsxhn1cr8cd7p')
  AND NOT old.enabled
  AND old."replacedById" IS NULL;

COMMIT;
