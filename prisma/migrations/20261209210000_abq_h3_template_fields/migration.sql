-- ABQ H3 Google Calendar: read the Type / Length / Friendliness / On After template lines.
-- Refs #2711 #3126.
--
-- The Google Calendar adapter gains the opt-in source config `readTemplateFields`: the ABQ
-- description template's Type, Length, Friendliness and On After lines become trailType, the
-- trail length, the shiggy level (only an explicit "shiggy N" / "N/5"), dogFriendly and onAfter.
-- prisma/seed-data/sources.ts carries the same key. The statement is guarded on the key it adds,
-- so a re-run is a no-op. The next scrape re-merges the events whose description has the lines,
-- inside the source's fetch window (365 days back, 180 ahead); older events keep what they have.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET config = config || '{"readTemplateFields": true}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'ABQ H3 Google Calendar'
  AND type = 'GOOGLE_CALENDAR'::"SourceType"
  AND config -> 'readTemplateFields' IS NULL;

COMMIT;
