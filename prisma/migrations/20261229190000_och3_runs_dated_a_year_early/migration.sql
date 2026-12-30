-- Move 20 Old Coulsdon H3 runs from 2025 to 2026, the year they were held. Refs #3238.
--
-- The adapter read a date without a year against 1 January, and chrono then
-- chose the nearer year, so every run from July to December 2026 was stored in
-- 2025 (22 rows between runs 2007 and 2032, first scraped between Jul and Dec 2026). The adapter
-- fix in this PR stops new ones; a scrape does not move the stored rows.
--
-- In 2026 the 20 dates alternate Sunday and Monday week by week, the kennel's
-- pattern; in 2025 they fall on Saturdays and Sundays.
--
-- "dateUtc" comes from composeUtcStart, not from Postgres's zone rules. Only
-- run 2024's offset changes: 25 Oct 2025 was still on summer time, and on
-- 25 Oct 2026 the clocks have gone back by 11:00. Start times are left as
-- stored. "dateUtc" is timestamp-without-time-zone holding UTC wall-clock time.
--
-- Guarded: a row moves only while its date, start time, timezone and "dateUtc"
-- are as read on 2026-12-29, and only if the kennel has no other event on the
-- new date. Two more misdated runs are left out for that reason: runs 2008 and
-- 2009 (13 and 19 Jul), whose 2026 dates already hold a cancelled row each.
--
-- The RawEvents keep their 2025 dates (they are immutable), so a forced
-- re-merge of this source's old rows would put the runs back in 2025.

BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Event" e
SET date = v.new_date,
    "dateUtc" = v.new_utc,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmr5lin8w000k04jy72nliwk8', TIMESTAMP '2025-07-05 12:00:00', '11:00', TIMESTAMP '2025-07-05 10:00:00', TIMESTAMP '2026-07-05 12:00:00', TIMESTAMP '2026-07-05 10:00:00'),
  ('cmrwqvtfs000204kzrcc1wq8k', TIMESTAMP '2025-07-27 12:00:00', '19:30', TIMESTAMP '2025-07-27 18:30:00', TIMESTAMP '2026-07-27 12:00:00', TIMESTAMP '2026-07-27 18:30:00'),
  ('cmsb1aby6000604l12y4tivlb', TIMESTAMP '2025-08-02 12:00:00', '11:00', TIMESTAMP '2025-08-02 10:00:00', TIMESTAMP '2026-08-02 12:00:00', TIMESTAMP '2026-08-02 10:00:00'),
  ('cmsdw63xh000204l1vh7dequu', TIMESTAMP '2025-08-10 12:00:00', '19:30', TIMESTAMP '2025-08-10 18:30:00', TIMESTAMP '2026-08-10 12:00:00', TIMESTAMP '2026-08-10 18:30:00'),
  ('cmsqr4rdc000204jjzjmpg33h', TIMESTAMP '2025-08-16 12:00:00', '11:00', TIMESTAMP '2025-08-16 10:00:00', TIMESTAMP '2026-08-16 12:00:00', TIMESTAMP '2026-08-16 10:00:00'),
  ('cmsxwby3k000c04l62z2ffavc', TIMESTAMP '2025-08-24 12:00:00', '19:30', TIMESTAMP '2025-08-24 18:30:00', TIMESTAMP '2026-08-24 12:00:00', TIMESTAMP '2026-08-24 18:30:00'),
  ('cmtnm9cd2001h04jsow1s6jiq', TIMESTAMP '2025-09-07 12:00:00', '11:00', TIMESTAMP '2025-09-07 10:00:00', TIMESTAMP '2026-09-07 12:00:00', TIMESTAMP '2026-09-07 10:00:00'),
  ('cmtw6whe4000f04lcusrkzx2u', TIMESTAMP '2025-09-13 12:00:00', '11:00', TIMESTAMP '2025-09-13 10:00:00', TIMESTAMP '2026-09-13 12:00:00', TIMESTAMP '2026-09-13 10:00:00'),
  ('cmu7mf5sc000b04lflejfp74d', TIMESTAMP '2025-09-21 12:00:00', '07:30', TIMESTAMP '2025-09-21 06:30:00', TIMESTAMP '2026-09-21 12:00:00', TIMESTAMP '2026-09-21 06:30:00'),
  ('cmuermjt2000a04l5b63h6sfu', TIMESTAMP '2025-09-27 12:00:00', '11:00', TIMESTAMP '2025-09-27 10:00:00', TIMESTAMP '2026-09-27 12:00:00', TIMESTAMP '2026-09-27 10:00:00'),
  ('cmuq75d5j000a04l8bb31zkjv', TIMESTAMP '2025-10-05 12:00:00', '11:00', TIMESTAMP '2025-10-05 10:00:00', TIMESTAMP '2026-10-05 12:00:00', TIMESTAMP '2026-10-05 10:00:00'),
  ('cmsdw649t000404l1bzztoohi', TIMESTAMP '2025-10-11 12:00:00', '11:00', TIMESTAMP '2025-10-11 10:00:00', TIMESTAMP '2026-10-11 12:00:00', TIMESTAMP '2026-10-11 10:00:00'),
  ('cmv8rvgm0000a04l72qu6o2as', TIMESTAMP '2025-10-19 12:00:00', '11:00', TIMESTAMP '2025-10-19 10:00:00', TIMESTAMP '2026-10-19 12:00:00', TIMESTAMP '2026-10-19 10:00:00'),
  ('cmudc6p34000a04l907tm9a31', TIMESTAMP '2025-10-25 12:00:00', '11:00', TIMESTAMP '2025-10-25 10:00:00', TIMESTAMP '2026-10-25 12:00:00', TIMESTAMP '2026-10-25 11:00:00'),
  ('cmvu7h6vm000204la9j65y149', TIMESTAMP '2025-11-02 12:00:00', '11:00', TIMESTAMP '2025-11-02 11:00:00', TIMESTAMP '2026-11-02 12:00:00', TIMESTAMP '2026-11-02 11:00:00'),
  ('cmwihymhp000208jsqqpcxodt', TIMESTAMP '2025-11-16 12:00:00', '11:00', TIMESTAMP '2025-11-16 11:00:00', TIMESTAMP '2026-11-16 12:00:00', TIMESTAMP '2026-11-16 11:00:00'),
  ('cmwr2lrga000w07kxakhwkyet', TIMESTAMP '2025-11-22 12:00:00', '11:00', TIMESTAMP '2025-11-22 11:00:00', TIMESTAMP '2026-11-22 12:00:00', TIMESTAMP '2026-11-22 11:00:00'),
  ('cmxb2rrdo000708l2da4mhut0', TIMESTAMP '2025-12-06 12:00:00', '11:00', TIMESTAMP '2025-12-06 11:00:00', TIMESTAMP '2026-12-06 12:00:00', TIMESTAMP '2026-12-06 11:00:00'),
  ('cmxfd3bae000208kwmq08n45o', TIMESTAMP '2025-12-14 12:00:00', '11:00', TIMESTAMP '2025-12-14 11:00:00', TIMESTAMP '2026-12-14 12:00:00', TIMESTAMP '2026-12-14 11:00:00'),
  ('cmxqsm4o6000t08ladxixak7u', TIMESTAMP '2025-12-20 12:00:00', '11:00', TIMESTAMP '2025-12-20 11:00:00', TIMESTAMP '2026-12-20 12:00:00', TIMESTAMP '2026-12-20 11:00:00')
) AS v(id, old_date, start_time, old_utc, new_date, new_utc)
WHERE e.id = v.id
  AND e.date = v.old_date
  AND e."startTime" = v.start_time
  AND e.timezone = 'Europe/London'
  AND e."dateUtc" = v.old_utc
  AND NOT EXISTS (
    SELECT 1
    FROM "EventKennel" ek
    JOIN "EventKennel" mine ON mine."kennelId" = ek."kennelId" AND mine."eventId" = e.id
    JOIN "Event" other ON other.id = ek."eventId"
    WHERE other.id <> e.id
      AND other.date = v.new_date
  )
  AND NOT EXISTS (
    SELECT 1 FROM "Event" o
    WHERE o."kennelId" = e."kennelId" AND o.id <> e.id AND o.date = v.new_date
  );

COMMIT;
