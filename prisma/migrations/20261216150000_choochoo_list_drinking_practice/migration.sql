-- List Choo-Choo H3's fourth-Tuesday Drinking Practices (owner decision, 16 Dec 2026). Refs #3349.
-- Drops the skip rule added by 20261110132000; the seed changes with it. The next scrape creates
-- the events. Expected on prod: 1 row. A no-op if the rule is gone or was edited since.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET config = config - 'silentlySkipPatterns', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Choo-Choo H3 iCal Feed'
  AND type = 'ICAL_FEED'
  AND config->'silentlySkipPatterns' = '[{"field": "title", "pattern": "\\bdrinking practice\\b"}]'::jsonb;

COMMIT;
