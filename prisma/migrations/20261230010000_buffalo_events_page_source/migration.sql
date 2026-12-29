-- Add Buffalo H3's own events page (hashinthebuff.com/new-events) as a second source. Refs #3231.
-- The kennel stopped posting to its Google Calendar in January 2026; its 16 May, 18 July (called
-- off) and 15 August 2026 runs are only on this page, which also keeps every run since 2017.
-- Trust 8, above the calendar's 7: on those dates the calendar holds a blank repeating entry, and
-- the posted run's title, venue, hares and cost replace it.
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
  'src_bh3_squarespace_events', 'Buffalo H3 Squarespace Events',
  'https://www.hashinthebuff.com', 'HTML_SCRAPER'::"SourceType",
  '{"kennelTag":"bh3","collectionPath":"/new-events","readBodyLines":true,"minRunNumber":100,"silentlySkipPatterns":[{"pattern":"^FCH3\\b","field":"title"},{"pattern":"^Mismanagement Meeting","field":"title"}]}'::jsonb,
  8, 'daily', 3650, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

-- 2. SourceKennel link (merge pipeline source-kennel guard).
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_bh3_squarespace_events', s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'Buffalo H3 Squarespace Events' AND s.type = 'HTML_SCRAPER'::"SourceType"
  AND k."kennelCode" = 'bh3'
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

-- 3. 18 July 2026: the page says "CANCELLED --- Family Friendly Frolicking --- CANCELLED" (air quality
--    and a tornado threat). The calendar still holds its blank repeating entry that day, which would
--    keep the run on, so it gets the lock an admin's cancellation sets.
UPDATE "Event" e
SET status = 'CANCELLED', "adminCancelledAt" = NOW() AT TIME ZONE 'UTC',
    "adminCancellationReason" = 'The kennel''s events page calls this run off (#3231)',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE e.id = 'cmmsfi9iq00qm04jt7h26wgm0'
  AND k.id = e."kennelId" AND k."kennelCode" = 'bh3' AND e.date::date = DATE '2026-07-18'
  AND e.status = 'CONFIRMED' AND e."adminCancelledAt" IS NULL AND NOT e."isManualEntry"
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = e.id);

COMMIT;
