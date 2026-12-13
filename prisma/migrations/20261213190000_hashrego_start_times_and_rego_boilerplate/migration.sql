-- Stored Hash Rego rows the fixed parser can't reach (2026-12-13). Hash Rego drops an event from
-- its index when it ends, so a re-scrape repairs the upcoming events but not these.
-- Refs #3548 #3510.
--
-- 1. Two multi-day events whose first day has no start time. The page header gives it:
--      DCH4 24-Hour Book Bender  "11/28 11:00 AM to 11/29 11:00 AM"  (#3548)
--      CTrH3 Doomsday Prom       "12/11 04:00 PM to 12/13 11:15 PM"
--    Both are America/New_York (UTC-5 on those dates); dateUtc is composeUtcStart's value. A scrape
--    with the fixed parser may set the CTrH3 row first, and then its guard skips it.
-- 2. Four events whose whole description is "Rego opens <time>" (#3510): three are over, and the
--    fourth (BFM, 2027-02-18) stopped getting Hash Rego rows when the page moved to 2027-02-19.
--    Cleared rather than filled: one page is gone, and the other texts carry payment details that
--    don't belong in this file. Each event still links to its Hash Rego page.
--
-- DATA-ONLY. Every statement is guarded on the values it replaces, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Event" e
SET "startTime" = t.start, "dateUtc" = t.utc::timestamp, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmwnk3a6k000208l8bu9zwjje', '2026-11-28 12:00:00', '11:00', '2026-11-28 16:00:00'),
  ('cmwwe9v5u002y08l4veqeyue7', '2026-12-11 12:00:00', '16:00', '2026-12-11 21:00:00')
) AS t(id, day, start, utc)
WHERE e.id = t.id
  AND e.date = t.day::timestamp
  AND e."dateUtc" = t.day::timestamp
  AND e.timezone = 'America/New_York'
  AND e."startTime" IS NULL;

UPDATE "Event" e
SET description = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmn698kkr001g04jmog9v8khp', 'Rego opens 05/01 12:00 AM EDT'), -- IH3 Rainbow Dress Run, 2026-05-30
  ('cmo37r2ah000404l4gn6kwbk9', 'Rego opens 05/09 03:13 PM EDT'), -- BFM Second Anal Train Hash, 2026-06-20
  ('cmnq6y9xb000804jvlzpmf99t', 'Rego opens 05/20 03:56 PM EDT'), -- Madison Red Dress, 2026-10-09
  ('cmn3aov4j00x804lh4efy1sgq', 'Rego opens 01/01 06:00 PM EST')  -- BFM All About The Benjamins, 2027-02-18
) AS t(id, old)
WHERE e.id = t.id AND e.description = t.old;

COMMIT;
