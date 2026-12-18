-- #3625 BFM: split the stale "It's All About The Benjamins 2027" series (read 2026-12-18).
--
-- In November Hash Rego listed the AGM weekend as 18-19 Feb 2027, so merge made the
-- 18 Feb weekly-trail event (cmn3aov4j00x804lh4efy1sgq) a series parent with the AGM title
-- and linked the 19 Feb AGM event (cmueahbp9000w04l5qgi73vnv) under it. Hash Rego now lists
-- the AGM on 02/19 only. The BFM and Philly H3 Google Calendars still list a 7 PM weekly
-- trail on 18 Feb ("BFMH3 Weekly Trail"), so the 18 Feb event is a real run and stays.
-- series-release.ts only takes apart series with a cancelled parent or day, so nothing
-- in the pipeline undoes this one.
--
-- This migration:
--   1. unlinks the 19 Feb event from the 18 Feb parent;
--   2. turns the 18 Feb event back into a plain weekly trail: the calendar's title, no
--      series flag, no end date, and the Google Calendar trust level (7) so the calendars'
--      next changes apply;
--   3. detaches the one stale Hash Rego "Day 1" RawEvent from the 18 Feb event. It stays
--      processed, so merge never re-files it; Hash Rego no longer emits that row;
--   4. removes the AGM's Hash Rego and Google Calendar links from the 18 Feb event (the
--      19 Feb event has its own).
-- Every statement is guarded on the current state, so an admin edit made since is kept and
-- a re-run is a no-op.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- The two events, named once.
CREATE TEMP TABLE bfm_agm_split ON COMMIT DROP AS
SELECT 'cmn3aov4j00x804lh4efy1sgq'::text AS trail_id,
       'cmueahbp9000w04l5qgi73vnv'::text AS agm_id;

UPDATE "Event" e
SET "parentEventId" = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM bfm_agm_split ids
WHERE e.id = ids.agm_id
  AND e."parentEventId" = ids.trail_id;

UPDATE "Event" e
SET "title" = 'BFMH3 Weekly Trail',
    "isSeriesParent" = false,
    "endDate" = NULL,
    "trustLevel" = 7,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM bfm_agm_split ids
WHERE e.id = ids.trail_id
  AND e."date" = '2027-02-18 12:00:00'
  AND e."status" = 'CONFIRMED'
  AND e."isSeriesParent"
  AND e."title" = 'BFMH3 It’s All About The Benjamins 2027'
  AND (SELECT count(*) FROM "Event" c WHERE c."parentEventId" = ids.trail_id) = 0;

UPDATE "RawEvent" r
SET "eventId" = NULL
FROM "Source" s, bfm_agm_split ids
WHERE s.id = r."sourceId"
  AND s.type = 'HASHREGO'
  AND r."eventId" = ids.trail_id
  AND r."rawData"->>'seriesId' = 'bfmh3-its-all-about-the-benjamins-2027'
  AND r."rawData"->>'date' = '2027-02-18'
  AND r.processed;

DELETE FROM "EventLink" l
USING bfm_agm_split ids
WHERE l."eventId" = ids.trail_id
  AND l.url IN (
    'https://hashrego.com/events/bfmh3-its-all-about-the-benjamins-2027',
    'https://www.google.com/calendar/event?eid=M281bGwzOTR0aHEwb2lvdWRyY3BkamxsMjggYmZtaGFzaEBt'
  );

COMMIT;
