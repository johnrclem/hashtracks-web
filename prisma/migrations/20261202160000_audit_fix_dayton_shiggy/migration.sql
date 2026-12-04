-- Dayton H3 HashStats iCal writes a "Shiggy: N - …" line in each run's description.
-- Opt the source into reading it as the event's difficulty
-- (ICalSourceConfig.shiggyFromDescription). Refs #2949.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || '{"shiggyFromDescription": true}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'src_dayton_h3_hashstats_ical'
  AND type = 'ICAL_FEED'::"SourceType"
  AND (config -> 'shiggyFromDescription') IS DISTINCT FROM 'true'::jsonb;

COMMIT;
