-- Sources for two dark kennels from #3249, and two dead website links.
--
-- Fort Collins H3 (fch3-co): the hareline sheet embedded on the kennel's own site. Its Google Calendar
-- has had no trail since 30 May 2026; the sheet lists a run on 19 Dec 2026 and earlier ones we never had.
-- Trust 6, below the calendar's 7, so on runs both list the sheet only fills gaps.
--
-- San Antonio H3 (sah3): the public JSON feed behind sanantonioh3.com. The kennel had no source.
--
-- Websites: www.sah3.com is a parked domain for sale, and hswtfh3.com answers only with www.
--
-- DATA-ONLY. Mirrors prisma/seed-data. Idempotent.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Sources.
INSERT INTO "Source" (
  id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays",
  enabled, "healthStatus", "createdAt", "updatedAt"
)
VALUES
(
  'src_fch3_co_hareline_sheet', 'Fort Collins H3 Hareline Sheet',
  'https://docs.google.com/spreadsheets/d/1lDv2urqmetpPbRTd9-mIF6JotJYQ_60PNxl4fSyC4kI',
  'GOOGLE_SHEETS'::"SourceType",
  '{"sheetId":"1lDv2urqmetpPbRTd9-mIF6JotJYQ_60PNxl4fSyC4kI","exportTabs":true,"skipUnplannedRows":true,"columns":{"date":0,"runNumber":1,"title":1,"hares":2,"location":4,"description":9},"columnHeaders":{"location":["Location (general)"],"description":["Special Notes"]},"kennelTagRules":{"default":"fch3-co"},"silentlySkipPatterns":[{"pattern":"^cance?l+e?d\\b","field":"title"}]}'::jsonb,
  6, 'daily', 330, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
),
(
  'src_sah3_website_events', 'San Antonio H3 Website Events',
  'https://mc8qc7mip3.execute-api.us-east-1.amazonaws.com/events',
  'HTML_SCRAPER'::"SourceType",
  NULL,
  7, 'daily', 365, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

-- 2. SourceKennel links (merge pipeline source-kennel guard).
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT link.id, s.id, k.id
FROM (VALUES
  ('sk_fch3_co_hareline_sheet', 'Fort Collins H3 Hareline Sheet', 'GOOGLE_SHEETS', 'fch3-co'),
  ('sk_sah3_website_events', 'San Antonio H3 Website Events', 'HTML_SCRAPER', 'sah3')
) AS link(id, source_name, source_type, kennel_code)
JOIN "Source" s ON s.name = link.source_name AND s.type = link.source_type::"SourceType"
JOIN "Kennel" k ON k."kennelCode" = link.kennel_code
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

-- 3. Website links. Guarded on the old value, so an admin's later edit stays.
UPDATE "Kennel" AS k
SET website = fix.new_url, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('sah3', 'https://www.sah3.com/', 'https://sanantonioh3.com/'),
  ('hswtf-h3', 'https://hswtfh3.com', 'https://www.hswtfh3.com')
) AS fix(kennel_code, old_url, new_url)
WHERE k."kennelCode" = fix.kennel_code AND k.website = fix.old_url;

COMMIT;
