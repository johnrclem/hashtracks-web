-- Key West H3: delete a private booking reminder that was imported as a run. Refs #4092.
--
-- The calendar's filter skips the entry since 20261228200000_key_west_trips and its event (8 October 2027) is cancelled,
-- but a cancelled event keeps its own page, with the text of the booking on it. Deleted the way the admin page does it:
-- the stored calendar row stays, without its event. EventKennel goes with the event.
--
-- Expected: 1 event deleted, 1 stored row unlinked. Skipped when anyone has checked in, or another row or event uses it.
-- A re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TEMP TABLE booking_reminder ON COMMIT DROP AS
SELECT e.id
FROM "Event" e
WHERE e.id = 'cmvpv0ebx004e04jt5m4ylj9z'
  AND e.date::date = DATE '2027-10-08'
  AND e.status = 'CANCELLED'
  AND NOT EXISTS (SELECT 1 FROM "RawEvent" r WHERE r."eventId" = e.id AND r.id <> 'cmvpv0e9a004d04jt39j7d1yb')
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "Event" child WHERE child."parentEventId" = e.id);

UPDATE "RawEvent" SET "eventId" = NULL, processed = false WHERE "eventId" IN (SELECT id FROM booking_reminder);
DELETE FROM "Event" WHERE id IN (SELECT id FROM booking_reminder);

COMMIT;
