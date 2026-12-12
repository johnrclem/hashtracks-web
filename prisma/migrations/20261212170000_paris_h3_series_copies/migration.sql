-- Clean up the stored copies Paris H3's overlapping Meetup series left on upcoming Saturdays.
--
-- Paris H3 set the posts of runs #1144, #1145 and #1146 (3, 17 and 31 October) to repeat every two
-- weeks, then posted the later runs separately. Each Saturday therefore listed those three runs
-- again, with their old numbers and hares: three live runs on 26 December and on 6 February, and
-- one wrongly named run on the other dates. The adapter now drops the copies (series-copies.ts in
-- the same PR). A scrape alone leaves two things behind, checked on a copy of prod:
--   * 26 December keeps a live #1144, because reconcile matches it to the run's second Meetup post;
--   * the copies' titles stay ("Paris H3 R*n 1145"), because merge never replaces a stored title
--     with the default one.
--
-- A copy is an upcoming Paris H3 event titled "Paris H3 R*n <n>" for one of those three October
-- runs. Manual and admin-edited events are left alone, and statement 1 also skips an event with
-- attendance, check-ins, hare links or another source. Both match nothing on a second run.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Cancel a copy when its date has the real run (a higher number), or another copy that sorts
--    first by post id, the one the adapter keeps. Expected: 4 rows (2 on 26 Dec, 2 on 6 Feb).
WITH copies AS (
  SELECT e.id, e."kennelId", e.date, e."sourceUrl"
  FROM "Event" e
  JOIN "Kennel" k ON k.id = e."kennelId" AND k."kennelCode" = 'paris-h3'
  WHERE e.date > TIMESTAMP '2026-12-12 12:00:00'
    AND e."runNumber" IN (1144, 1145, 1146)
    AND e.title = 'Paris H3 R*n ' || e."runNumber"
    AND e.status = 'CONFIRMED'  -- NOSONAR plsql:S1192
    AND NOT e."isManualEntry"
    AND e."adminAuditLog" IS NULL
    AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)  -- NOSONAR plsql:S1138
    AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" a WHERE a."eventId" = e.id)  -- NOSONAR plsql:S1138
    AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = e.id)  -- NOSONAR plsql:S1138
    AND NOT EXISTS (  -- NOSONAR plsql:S1138
      SELECT 1 FROM "RawEvent" r JOIN "Source" s ON s.id = r."sourceId"
      WHERE r."eventId" = e.id AND s.name <> 'Paris & Sans Clue H3 Meetup')
)
UPDATE "Event" e
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM copies c
WHERE e.id = c.id
  AND (
    EXISTS (
      SELECT 1 FROM "Event" run
      WHERE run."kennelId" = c."kennelId" AND run.date = c.date
        AND run.status = 'CONFIRMED' AND run."runNumber" > 1146)
    OR EXISTS (
      SELECT 1 FROM copies first
      WHERE first.date = c.date AND first."sourceUrl" COLLATE "C" < c."sourceUrl" COLLATE "C")
  );

-- 2. Give the copy left on each other date the title the adapter's rows now get, and clear the
--    October run's number, hares and write-up (the number may already be NULL if the new adapter
--    scraped first). Expected: 4 rows (23 Jan, 6 Feb, 20 Feb, 6 Mar).
UPDATE "Event" e
SET title = 'Paris H3 Trail', "runNumber" = NULL, "haresText" = NULL, description = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId" AND k."kennelCode" = 'paris-h3'
  AND e.date > TIMESTAMP '2026-12-12 12:00:00'
  AND e.title IN ('Paris H3 R*n 1144', 'Paris H3 R*n 1145', 'Paris H3 R*n 1146')
  AND (e."runNumber" IS NULL OR e.title = 'Paris H3 R*n ' || e."runNumber")
  AND e.status = 'CONFIRMED'
  AND NOT e."isManualEntry"
  AND e."adminAuditLog" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = e.id);  -- NOSONAR plsql:S1138

COMMIT;
