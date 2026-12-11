-- Add the City of Exeter H3 Hash Diary Google Calendar source (advance schedule + 2019-09 history).
-- Source-add only; the kennel `coeh3` and its blog source already exist. Closes #2911.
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
  'src_coeh3_calendar', 'City of Exeter H3 Hash Diary Calendar', 'cityofexeterh3@gmail.com',
  'GOOGLE_CALENDAR'::"SourceType",
  '{"defaultKennelTag": "coeh3", "timezone": "Europe/London", "defaultTitle": "City of Exeter H3 Trail", "titleHarePattern": ["^City of Exeter H3\\s-\\s[^-]+?\\s-\\s(\\S[^-]*)$"], "titleLocationPattern": ["^City of Exeter H3\\s-\\s([^-]+?)(?:\\s-\\s|$)", "^City of Exeter Hash,\\s([^,]+?)(?:,|$)"], "titleLocationFillOnly": true, "titleStripPatterns": ["^City of Exeter(?:\\s+H3|\\s+Hash)?\\s*[-,]?\\s*"], "skipPatterns": ["^No City of Exeter"]}'::jsonb,
  7, 'daily', 365, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

-- 2. SourceKennel link (merge pipeline source-kennel guard).
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_coeh3_calendar', s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'City of Exeter H3 Hash Diary Calendar' AND s.type = 'GOOGLE_CALENDAR'::"SourceType"
  AND k."kennelCode" = 'coeh3'
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

COMMIT;
