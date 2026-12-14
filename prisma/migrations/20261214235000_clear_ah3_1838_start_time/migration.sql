-- Clear the 19:00 start on AH3 #1838 (all-day campout, 22-24 May 2026). It was read from "Park closes
-- at 7pm" (fixed in #3667). A scrape with no start time keeps the stored one, so the row needs clearing.
-- The run itself was Saturday at 3pm, but the listing is dated Friday, so it gets no time.
-- DATA-ONLY. Guarded on the value it replaces, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- dateUtc goes back to the event's date (UTC noon), as for any event with no start time.
UPDATE "Event" e
SET "startTime" = NULL, "dateUtc" = e.date, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId"
  AND k."kennelCode" = 'ah3-hi'
  AND e.date = '2026-05-22 12:00:00'::timestamp
  AND e."runNumber" = 1838
  AND e."startTime" = '19:00';

COMMIT;
