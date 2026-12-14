-- Five calendars post some runs as all-day entries, which are skipped unless the
-- source opts in. Three calendars have no other all-day entries to keep out;
-- Austin and Houston do, so they admit only the numbered ones.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET "config" = COALESCE("config", '{}'::jsonb) || '{"includeAllDayEvents": true}'::jsonb,
    "updatedAt" = now() AT TIME ZONE 'UTC'
WHERE "name" IN ('Pittsburgh Hash Calendar', 'DH4 Google Calendar', 'Oregon Hashing Calendar')
  AND "type" = 'GOOGLE_CALENDAR';

UPDATE "Source"
SET "config" = COALESCE("config", '{}'::jsonb) || '{"includeNumberedAllDayEvents": true}'::jsonb,
    "updatedAt" = now() AT TIME ZONE 'UTC'
WHERE "name" IN ('Austin H3 Calendar', 'Houston Hash Calendar')
  AND "type" = 'GOOGLE_CALENDAR';

COMMIT;
