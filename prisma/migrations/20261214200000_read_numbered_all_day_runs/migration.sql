-- Three more calendars post some numbered runs as all-day entries, which are
-- skipped unless the source opts in. Their other all-day entries are open slots,
-- socials and placeholders, so they admit only the numbered ones.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET "config" = COALESCE("config", '{}'::jsonb) || '{"includeNumberedAllDayEvents": true}'::jsonb,
    "updatedAt" = now() AT TIME ZONE 'UTC'
WHERE "name" IN ('Aloha H3 Google Calendar', 'Chicagoland Hash Calendar', 'Madison H3 Google Calendar')
  AND "type" = 'GOOGLE_CALENDAR';

COMMIT;
