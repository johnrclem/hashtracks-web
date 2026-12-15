-- Treat White House H3 as a host on DCFMH3's calendar, like the seven hosts in #3729. Refs #3331.
--
-- Its full-moon run on 3 April 2026 has two cards: its own (#2229, East Falls Church) and DCFMH3's, with
-- DCFMH3's default time and place. The scraper now files that row under White House H3.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Merge blocks rows for a kennel that isn't linked to the source.
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_wh4_dcfmh3_calendar', s.id, k.id
FROM "Source" s
JOIN "Kennel" k ON k."kennelCode" = 'wh4'
WHERE s.name = 'DCFMH3 Google Sites Calendar' AND s.type = 'HTML_SCRAPER'::"SourceType"
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

-- 2. Cancel DCFMH3's card while White House H3 lists the run itself and no one logged attendance on it.
--    The next scrape adds DCFMH3 to White House H3's run.
UPDATE "Event" e
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Event" host, "Kennel" dcfmh3, "Kennel" wh4
WHERE e.id = 'cmpwrjvjc000karhnhs39nv6g'
  AND e.status = 'CONFIRMED'
  AND dcfmh3."kennelCode" = 'dcfmh3' AND e."kennelId" = dcfmh3.id
  AND host.id = 'cmr2iwnpx000c04l18z82rrt4'
  AND host.status = 'CONFIRMED' AND host.date = e.date
  AND wh4."kennelCode" = 'wh4' AND host."kennelId" = wh4.id
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" a WHERE a."eventId" = e.id);

COMMIT;
