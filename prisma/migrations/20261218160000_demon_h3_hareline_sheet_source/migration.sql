-- Add DeMon H3's hareline sheet as a second source for demon-h3 (#3407).
-- The DeMon calendar puts hares in the title until a run has a theme, and holds no hare at all for
-- some runs; the kennel's own sheet (the "Full Receding Hareline" on demonh3.com) lists run number,
-- hares and theme in separate columns, from run #1 (2025-11-17).
-- Trust 5, below the calendar's 7: on runs both list, the sheet fills only empty hares, a missing
-- run number and generic titles. The calendar keeps its venues, times, hare lists and titles.
--
-- Also clears run #57's stored hare "Tentative" (21 Dec 2026). An old version of the calendar entry
-- left it; the entry now names no hare, so nothing replaced it, and a filled field blocks the
-- sheet's "Hard to Blow & Hairy Tramp Stamp".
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
  'src_demon_h3_hareline_sheet', 'DeMon H3 Hareline Sheet',
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vQrLhTjqkqKLdPLY4hXcxR9EhfPqE77283Kz_-upICYIUACzIZqeWyXSDapPGAmJLNv2Z7v6B0C9sQg/pubhtml?gid=0&single=true',
  'GOOGLE_SHEETS'::"SourceType",
  '{"sheetId":"anonymous","csvUrl":"https://docs.google.com/spreadsheets/d/e/2PACX-1vQrLhTjqkqKLdPLY4hXcxR9EhfPqE77283Kz_-upICYIUACzIZqeWyXSDapPGAmJLNv2Z7v6B0C9sQg/pub?gid=0&single=true&output=csv","skipRows":1,"columns":{"date":1,"runNumber":2,"hares":3,"title":4},"columnHeaders":{"runNumber":["Run #"],"title":["Theme / Name"]},"kennelTagRules":{"default":"demon-h3"},"yearlessWeekday":1,"requireRunNumber":true,"skipUnplannedRows":["hares","title"]}'::jsonb,
  5, 'daily', 800, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

-- 2. SourceKennel link (merge pipeline source-kennel guard).
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_demon_h3_hareline_sheet', s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'DeMon H3 Hareline Sheet' AND s.type = 'GOOGLE_SHEETS'::"SourceType"
  AND k."kennelCode" = 'demon-h3'
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

-- 3. Run #57's stale placeholder hare.
UPDATE "Event"
SET "haresText" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmohouloe00yvnehn0ejjd660'
  AND "runNumber" = 57
  AND "haresText" = 'Tentative';

COMMIT;
