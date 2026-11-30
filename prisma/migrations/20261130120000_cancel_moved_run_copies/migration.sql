-- Moved runs left a CONFIRMED copy on their old date (2026-11-30). Refs #3119.
--
-- Each pair below is one run (same kennel, page URL and run number) on two dates; its
-- sources now list only the new date. Merge couldn't move the old event: the iCal feed
-- (trust 8) saw the SFH3 moves before the trust-9 hareline, 26.2H3 #7's old event was a
-- day of the 10th Bare Bunz series, and Morgantown's calendar rows carry no run number.
-- Reconcile never cancelled the old event because each of its two sources counted the
-- other's raw rows as protection; src/pipeline/reconcile.ts now drops that protection
-- once a source has followed the run to its new date.
--   26.2H3 #7          2026-08-15 -> 2026-09-12  sfh3.com/runs/6478 (#3119)
--   Marin H3 #293      2026-07-18 -> 2026-07-25  sfh3.com/runs/6477
--   Morgantown H3 #146 2026-08-23 -> 2026-09-05  same Google Calendar event
--   Morgantown H3 #147 2026-09-11 -> 2026-09-12  same Google Calendar event
-- The old copies are cancelled, as reconcile does for a run its sources dropped. Guarded:
-- a copy changes only while it and the run's new event are CONFIRMED with the same kennel,
-- page and run number, and it has no attendance or hares, so a re-run is a no-op.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Event" AS old
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmmtcm722002g04jppn2mei1v', 'cmrz4mugz000u04l5xhj71av2', DATE '2026-08-15'),
  ('cmmtcm6q6002b04jpoay4ixfu', 'cmqxx1lrp002204l85rhutzp6', DATE '2026-07-18'),
  ('cmsp7hj7w000u04k3060cm6iv', 'cmsxs3tmn00a004l6ss9jdmca', DATE '2026-08-23'),
  ('cmsp7hjil000w04k3tjy8ek9t', 'cmtxi44qt004k04jyn3qh7o9r', DATE '2026-09-11')
) AS moved(old_id, new_id, old_date)
JOIN "Event" AS new ON new.id = moved.new_id
WHERE old.id = moved.old_id
  AND old.date::date = moved.old_date
  AND old.status = 'CONFIRMED'
  AND new.status = 'CONFIRMED'
  AND new.date <> old.date
  AND new."kennelId" = old."kennelId"
  AND new."sourceUrl" = old."sourceUrl"
  AND new."runNumber" = old."runNumber"
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = old.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = old.id)
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = old.id);

COMMIT;
