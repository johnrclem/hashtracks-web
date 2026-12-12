-- Add Melbourne City H3's own Google Calendar (melbourne-city-h3) as a source (#3247).
-- The kennel's only source, the Melbourne New Moon Meetup, last carried one of its runs on 23 Jul 2026.
-- The calendar embedded on melctyhhh.net/next-run lists Run 175 on Thu 17 Dec 2026 and numbered runs after it.
-- The Meetup source stays: it feeds four other kennels and still holds City H3's 2023-2026 history.
-- Trust 6, below the Meetup's 7: on the seven Jun-Jul 2026 runs both list, the calendar only fills gaps.
--
-- Also clears three stored "T.B.A." / "t.b.d." hares. The adapters now treat the dotted forms as
-- placeholders and send no hare, which leaves the stored value alone. One Copenhagen H3 run from
-- 2021, "Summerhouse weekend (run 2441)", stored its run number as the hare; it moves to runNumber.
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
  'src_melbourne_city_h3_gcal', 'Melbourne City H3 Google Calendar', 'melctyhhh@gmail.com',
  'GOOGLE_CALENDAR'::"SourceType",
  '{"kennelPatterns":[["\\bCity\\s+Hash\\b|^Run\\s+\\d+,\\s*5km\\s+beer\\s+run\\b","melbourne-city-h3"],["^(?:12\\s+Pubs\\b|Race\\s+the\\s+Tram\\b|Run\\s+Like\\s+a\\s+Pirate\\b|Mid-?Winter\\s+Run\\b|Beer\\s+Mile\\b)","melbourne-city-h3"]],"strictKennelRouting":true,"futureHorizonDays":90,"timezone":"Australia/Melbourne","summaryRunNumberPatterns":["^(?:City\\s+Hash\\s+)?Run\\s+(\\d{2,4})\\b","\\(Run\\s+(\\d{2,4})\\)"],"titleStripPatterns":["^Run\\s+(?:\\d{2,4}|x+),\\s*","\\s*\\(Melbourne\\)$","\\s*\\(Run\\s+\\d{2,4}\\)$","^City Hash House Harriers$"]}'::jsonb,
  6, 'daily', 365, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

-- 2. SourceKennel link (merge pipeline source-kennel guard).
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_melbourne_city_h3_gcal', s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'Melbourne City H3 Google Calendar' AND s.type = 'GOOGLE_CALENDAR'::"SourceType"
  AND k."kennelCode" = 'melbourne-city-h3'
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

-- 3. Stored dotted placeholders: Norfolk H3 17 Jan 2027, NYCH3 24 Jun 2006 and 27 Oct 2007.
UPDATE "Event"
SET "haresText" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmxda5yzf01ek08layuvi7p23', 'cmpsgoxkk01g6w6hnmwpgq9x1', 'cmpsgq1vd01v8w6hn5r35mcke')
  AND lower("haresText") IN ('t.b.a.', 't.b.d.');

-- 4. CH3 (Copenhagen) 14 Aug 2021. The runs around it are 2439 and 2442.
UPDATE "Event"
SET "haresText" = NULL, "runNumber" = 2441, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmof6dpmd017nfdhnnu6fpo1q'
  AND "haresText" = 'run 2441' AND "runNumber" IS NULL;

COMMIT;
