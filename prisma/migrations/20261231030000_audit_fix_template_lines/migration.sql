-- Read the labelled description lines (shiggy, dogs, pre-lube, on-after, trail type) of Charlotte H3's
-- Meetup posts and jHavelina H3's calendar entries. Refs #3276 #4220.
--
-- DATA-ONLY. Mirrors prisma/seed-data/sources.ts. Idempotent: a source that has the setting is skipped.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object('readTemplateFields', true),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE (type, url) IN (
    ('MEETUP'::"SourceType", 'https://www.meetup.com/charlotte-hash-house-harriers/'),
    ('GOOGLE_CALENDAR'::"SourceType", 'jhavelinahhh@gmail.com')
  )
  AND NOT (COALESCE(config, '{}'::jsonb) ? 'readTemplateFields');

COMMIT;
