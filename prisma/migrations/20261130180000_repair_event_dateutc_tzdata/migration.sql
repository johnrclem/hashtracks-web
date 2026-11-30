-- Move 13 Alberta runs' "dateUtc" back an hour, to the year-round UTC-6 that
-- Alberta has kept since 2026-11-01 (tzdata 2026c). Refs #3084.
--
-- Railway's Postgres ships tzdata 2026b, which still puts America/Edmonton on
-- UTC-7 from November. The earlier repair (20261120150000_repair_event_dateutc)
-- recomputed dateUtc with Postgres's AT TIME ZONE and so set the Alberta runs
-- then on file an hour late. Scrapes have since rewritten most of them with
-- the app's own composeUtcStart (prod's Node has the rule). On 2026-11-30 these
-- 13 were still wrong: 11 past Calgary H3 and Edmonton H3 runs (2026-11-02 to
-- 11-21) and 2 Edmonton H3 runs in November 2027.
--
-- The new values come from composeUtcStart, not Postgres, so this migration
-- doesn't depend on Postgres's zone rules. dateUtc is
-- timestamp-without-time-zone holding UTC wall-clock time.
--
-- Guarded: a row changes only while its date, start time, timezone and the
-- wrong value are all still as read on 2026-11-30, so a re-run, or a row a
-- scrape has fixed or changed since, is left alone.

BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Event" e
SET "dateUtc" = v.fixed,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmtho06o4001304l7ucfsf7pp', DATE '2026-11-02', '19:00', TIMESTAMP '2026-11-03 02:00:00', TIMESTAMP '2026-11-03 01:00:00'),
  ('cmvponvrt001z04l23b5qboa0', DATE '2026-11-05', '19:00', TIMESTAMP '2026-11-06 02:00:00', TIMESTAMP '2026-11-06 01:00:00'),
  ('cmw3z2e9j000w08lbfoch9d3p', DATE '2026-11-06', '16:00', TIMESTAMP '2026-11-06 23:00:00', TIMESTAMP '2026-11-06 22:00:00'),
  ('cmnhq05zu001504laww8ahi1o', DATE '2026-11-07', '14:00', TIMESTAMP '2026-11-07 21:00:00', TIMESTAMP '2026-11-07 20:00:00'),
  ('cmtj3g24o001204jwzl89zqz8', DATE '2026-11-09', '19:00', TIMESTAMP '2026-11-10 02:00:00', TIMESTAMP '2026-11-10 01:00:00'),
  ('cmwdz5e51003o07jy5zothpxp', DATE '2026-11-13', '16:00', TIMESTAMP '2026-11-13 23:00:00', TIMESTAMP '2026-11-13 22:00:00'),
  ('cmt8wyfn9006e04jrh9eif0hp', DATE '2026-11-14', '14:00', TIMESTAMP '2026-11-14 21:00:00', TIMESTAMP '2026-11-14 20:00:00'),
  ('cmtt3izbn001b04lbae8yvmj1', DATE '2026-11-15', '14:00', TIMESTAMP '2026-11-15 21:00:00', TIMESTAMP '2026-11-15 20:00:00'),
  ('cmtxduiam001804i3or192pcy', DATE '2026-11-16', '19:00', TIMESTAMP '2026-11-17 02:00:00', TIMESTAMP '2026-11-17 01:00:00'),
  ('cmwnz8hyg002t08jsbjgbf0tv', DATE '2026-11-20', '16:00', TIMESTAMP '2026-11-20 23:00:00', TIMESTAMP '2026-11-20 22:00:00'),
  ('cmtn7crs7003l04l8j78idpfz', DATE '2026-11-21', '14:00', TIMESTAMP '2026-11-21 21:00:00', TIMESTAMP '2026-11-21 20:00:00'),
  ('cmw6njjgi000r08l2izzrjbeu', DATE '2027-11-07', '14:00', TIMESTAMP '2027-11-07 21:00:00', TIMESTAMP '2027-11-07 20:00:00'),
  ('cmwgnmhk9000n08iirozo3urg', DATE '2027-11-14', '14:00', TIMESTAMP '2027-11-14 21:00:00', TIMESTAMP '2027-11-14 20:00:00')
) AS v(id, local_date, start_time, wrong, fixed)
WHERE e.id = v.id
  AND e.date::date = v.local_date
  AND e."startTime" = v.start_time
  AND e.timezone = 'America/Edmonton'
  AND e."dateUtc" = v.wrong;

COMMIT;
