-- List DCFMH3's hosted full-moon runs under the kennel that hosts them. Refs #3331.
--
-- DCFMH3's calendar names a date and a host and nothing else. Its scraper filed those runs under
-- DCFMH3 with DCFMH3's own time, place and blurb, so a run the host also lists got a second card. The
-- scraper now files them under the host, with DCFMH3 as the co-host. It can't move stored cards: left
-- alone, the next scrape would create five new cards, cancel five and leave the other two as duplicates.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- The seven hosted runs, while their card is still DCFMH3's, so a re-run finds none. A host can post its
-- own run before this applies, so each card is cancelled or moved by what the host lists that day now.
-- On 15 December that cancels two (27 June, Hangover #219; 26 September, Charm City #345) and moves five.
CREATE TEMP TABLE hosted_run ON COMMIT DROP AS
SELECT e.id AS event_id, e."kennelId" AS dcfmh3_id, host.id AS host_id,
  EXISTS (
    SELECT 1 FROM "Event" o
    WHERE o."kennelId" = host.id AND o.date = e.date AND o.status = 'CONFIRMED'
  ) AS host_lists_it
FROM (VALUES
  ('cmpwrjv5h000garhnqf0lxjox', 'ewh3', DATE '2026-02-06'),
  ('cmowzkfzm003804l8izse37l9', 'h4', DATE '2026-06-27'),
  ('cmpwrjtxt0005arhn1tahbp6n', 'dch3', DATE '2026-07-31'),
  ('cmpwrju6w0007arhn545h7y17', 'mvh3', DATE '2026-08-28'),
  ('cmowzkg6o003f04l802c6ejqw', 'cch3', DATE '2026-09-26'),
  ('cmpwrjumz000barhnwfi7cks9', 'fuh3', DATE '2026-11-24'),
  ('cmpwrjuva000darhn2ncpg8qs', 'dch4', DATE '2026-12-23')
) AS v (event_id, host_code, run_date)
JOIN "Event" e ON e.id = v.event_id AND e.date::date = v.run_date AND e.status = 'CONFIRMED'
JOIN "Kennel" dcfmh3 ON dcfmh3.id = e."kennelId" AND dcfmh3."kennelCode" = 'dcfmh3'
JOIN "Kennel" host ON host."kennelCode" = v.host_code;

-- 1. The host lists the run: cancel DCFMH3's card, unless someone logged attendance on it. The next
--    scrape adds DCFMH3 to the host's run.
UPDATE "Event" e
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM hosted_run h
WHERE e.id = h.event_id AND h.host_lists_it
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" a WHERE a."eventId" = e.id);

-- 2. Only DCFMH3 lists it: move the card to the host, so its link keeps working.
-- Only one primary kennel per event is allowed, so DCFMH3 steps down before the host steps up.
UPDATE "EventKennel" ek
SET "isPrimary" = false
FROM hosted_run h
WHERE ek."eventId" = h.event_id AND NOT h.host_lists_it AND ek."kennelId" = h.dcfmh3_id AND ek."isPrimary";

INSERT INTO "EventKennel" ("eventId", "kennelId", "isPrimary")
SELECT event_id, host_id, true FROM hosted_run WHERE NOT host_lists_it
ON CONFLICT ("eventId", "kennelId") DO UPDATE SET "isPrimary" = true;

-- The time, place and blurb were DCFMH3's defaults, not the page's. With no start time, dateUtc is the date.
UPDATE "Event" e
SET "kennelId" = h.host_id, "startTime" = NULL, "dateUtc" = e.date, description = NULL,
    "locationName" = NULL, "locationCity" = NULL, latitude = NULL, longitude = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM hosted_run h
WHERE e.id = h.event_id AND NOT h.host_lists_it;

COMMIT;
