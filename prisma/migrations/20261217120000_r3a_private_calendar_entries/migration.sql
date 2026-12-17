-- R3-A (2026-12-17): keep two private calendar entries off the site. Refs #3704 #3705.
--
-- 1. Key West H3 and Houston Hash calendar configs gain a skipPatterns entry, so neither entry
--    (nor another of the same shape) is imported again. Mirrors prisma/seed-data/sources.ts.
--    Houston already has two skipPatterns; the full array is written and guarded on the old one.
-- 2. The two events are deleted, not cancelled: a cancelled event still renders its title on its
--    public page. Each delete is guarded by id, kennel, date, CONFIRMED status, RawEvents only
--    from that calendar, and no check-ins, hares or series children. Their RawEvents go with them,
--    as in 20261210200000_ws1_gcal_config_and_event_fixes (#3308): each records a private entry
--    that was never a run.
--
-- DATA-ONLY. Every statement is guarded, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Source config ------------------------------------------------------------------------
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb)
      || jsonb_build_object('skipPatterns', jsonb_build_array('\bfamily\s+in\s+(?:unit\s+|#\s*)?\d+\b')),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmgfh1v40050unm9lh14zxyf' AND type = 'GOOGLE_CALENDAR'::"SourceType"
  AND NOT (COALESCE(config, '{}'::jsonb) ? 'skipPatterns');

UPDATE "Source"
SET config = config
      || jsonb_build_object('skipPatterns', jsonb_build_array('^VOICE:', '^Platterpuss', '^\s*chat\s+with\b')),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmqb6787001suom93w04xtmg' AND type = 'GOOGLE_CALENDAR'::"SourceType"
  AND config -> 'skipPatterns' = '["^VOICE:", "^Platterpuss"]'::jsonb;

-- 2. The two private entries ----------------------------------------------------------------
CREATE TEMP TABLE r3a_private_entries ON COMMIT DROP AS
SELECT c.id
FROM (VALUES
  ('cmmgfks9600ai04l5l5d4smeo', 'kwh3', DATE '2026-12-19', 'cmmgfh1v40050unm9lh14zxyf'),
  ('cmxlk0j3q000708jn5z0xv40v', 'h4-tx', DATE '2026-12-29', 'cmmqb6787001suom93w04xtmg')
) AS c(id, kennel_code, event_date, source_id)
JOIN "Event" e ON e.id = c.id AND e."date"::date = c.event_date AND e.status = 'CONFIRMED'
JOIN "Kennel" k ON k.id = e."kennelId" AND k."kennelCode" = c.kennel_code
WHERE EXISTS (SELECT 1 FROM "RawEvent" r WHERE r."eventId" = c.id AND r."sourceId" = c.source_id)
  AND NOT EXISTS (SELECT 1 FROM "RawEvent" r WHERE r."eventId" = c.id AND r."sourceId" <> c.source_id)
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = c.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = c.id)
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = c.id)
  AND NOT EXISTS (SELECT 1 FROM "Event" ch WHERE ch."parentEventId" = c.id);

DELETE FROM "RawEvent" WHERE "eventId" IN (SELECT id FROM r3a_private_entries);
-- EventKennel and EventLink cascade on Event delete.
DELETE FROM "Event" WHERE id IN (SELECT id FROM r3a_private_entries);

COMMIT;
