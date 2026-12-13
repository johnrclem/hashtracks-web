-- Later days of a series were stored with an end date of their own (2026-12-13).
--
-- The merge guesses a weekend's last day from its description. Every day of a series repeats the
-- whole weekend's text, so the guess also landed on later days, sometimes past the end of the event:
--   * five days of two Hash Rego events (FEARadelphia 2026, 5-boro 2026)
--   * two NashHash26 days, whose own posts carry the full text
--   * Anthrax 2026's Saturday, guessed while it was still a run of its own and linked later
-- The series parent carries the range, so a child's end date is NULL. The merge now clears it when it
-- links or rewrites a series day, which repairs Party Gras 2027 on the next scrape. A normal scrape
-- leaves the eight rows below alone: their sources no longer list them or haven't changed them.
--
-- DATA-ONLY. Every statement is guarded on the values it replaces, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Eight later days: no end date of their own
UPDATE "Event" e
SET "endDate" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmr5f3z6v003b04kyinv8mgf5', DATE '2026-10-04'), -- FEARadelphia 2026, Day 2
  ('cmr5f3zbx003d04kywc1m24o1', DATE '2026-10-04'), -- FEARadelphia 2026, Day 3
  ('cmr5f3zgw003f04ky6a9ll1oc', DATE '2026-10-08'), -- FEARadelphia 2026, Day 4 (event ends 10-04)
  ('cmljgcp48002304kwju36c38h', DATE '2026-06-28'), -- Strawberry Moon (5-boro weekend)
  ('cmnq6x7qs000f04jms3e01fwm', DATE '2026-06-28'), -- 5-boro Pub Crawl
  ('cmoip5g37005o04la03pz5bdc', DATE '2026-07-04'), -- NashHash26, Friday
  ('cmopucm89004404jusyirbhnq', DATE '2026-07-09'), -- NashHash26, Sunday
  ('cmn3o6iue009l04l4sj7xljp8', DATE '2026-12-13')  -- Anthrax 2026, Saturday
) AS v(id, bad_end)
WHERE e.id = v.id
  AND e."endDate"::date = v.bad_end
  AND e."parentEventId" IS NOT NULL;

-- 2. NashHash26 itself: the same guess moved the parent's end back to Saturday 4 July, but the
--    weekend's last run was on Sunday the 5th.
UPDATE "Event" p
SET "endDate" = TIMESTAMP '2026-07-05 12:00:00', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE p.id = 'cmoip5g26005m04la3z7ijmgj'
  AND p."isSeriesParent"
  AND p."endDate"::date = DATE '2026-07-04'
  AND EXISTS (
    SELECT 1 FROM "Event" c
    WHERE c."parentEventId" = p.id AND c.date::date = DATE '2026-07-05' AND c.status <> 'CANCELLED'
  );

COMMIT;
