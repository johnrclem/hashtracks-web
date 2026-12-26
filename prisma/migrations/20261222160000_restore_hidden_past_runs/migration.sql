-- Restore 13 past runs reconcile hid after they were held.
--
-- jHavelina (6) and Dayton H4 (6): the kennel deleted a repeating Google Calendar entry, which
-- deleted the runs already held with it. BruH3 #2367: the run left the kennel's website after its
-- date, between #2366 and #2368, which are both still on.
--
-- "listedAfterDayAt" is set too. The sources no longer list these runs, so without it the next
-- scrape would cancel them again (wasListedAfterItsDay in src/pipeline/reconcile.ts, #3930). The
-- value is 36 h after the run's UTC-noon date, past the 24 h the rule asks for.
--
-- Not restored: the four later copies of Dayton #1653 and jHavelina's two "Hold for" dates.
--
-- DATA-ONLY. Guarded on the row still being the run listed here, cancelled, and not by an admin,
-- with no confirmed run of the kennel on that date or under that number. A re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Event" e
SET status = 'CONFIRMED',
    "listedAfterDayAt" = e.date + INTERVAL '36 hours',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmvcxxx9m007q04l8qqn2fe5o', 'jhav-h3', DATE '2026-10-24', 2104),
  ('cmtcs910b000s04l2v4tfeins', 'jhav-h3', DATE '2026-10-31', 2105),
  ('cmwe3dw0w000707l8di48rcw1', 'jhav-h3', DATE '2026-11-21', 2108),
  ('cmvodgr45000r04l1j78rtdei', 'jhav-h3', DATE '2026-12-05', NULL),
  ('cmvwy3s1e000q04l7f6cpjgzd', 'jhav-h3', DATE '2026-12-12', 2114),
  ('cmx33moac000408jesrox7rx6', 'jhav-h3', DATE '2026-12-19', 2115),
  ('cmogwrm18003404laspnj69zu', 'dh4', DATE '2026-01-17', 1646),
  ('cmogwrm6d003604lapdavbs6z', 'dh4', DATE '2026-01-31', 1647),
  ('cmogwrmk7003b04la8ficyg2b', 'dh4', DATE '2026-02-14', 1649),
  ('cmogwrmsi003f04laqtpxhdiv', 'dh4', DATE '2026-02-28', 1651),
  ('cmogwrn5d003j04lawog9gylc', 'dh4', DATE '2026-03-14', 1653),
  ('cmogwrnhe003n04lad57du41c', 'dh4', DATE '2026-03-28', 1654),
  ('cmv8jddr7001304l5tpjkmufd', 'bruh3', DATE '2026-11-21', 2367)
) AS t(id, code, day, no), "Kennel" k
WHERE e.id = t.id
  AND k.id = e."kennelId" AND k."kennelCode" = t.code
  AND e.date::date = t.day
  AND e."runNumber" IS NOT DISTINCT FROM t.no
  AND e.status = 'CANCELLED'
  AND e."adminCancelledAt" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "Event" x
    WHERE x."kennelId" = e."kennelId" AND x.status = 'CONFIRMED'
      AND (x.date::date = t.day OR x."runNumber" = t.no)
  );

COMMIT;
