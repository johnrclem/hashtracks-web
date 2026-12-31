-- Read hares named in a sentence ("Hared by Wrap It Up!") on the Memphis calendar, which lists GyNO H3
-- and Memphis H3. Refs #4131.
--
-- DATA-ONLY. Mirrors prisma/seed-data/sources.ts. Idempotent: a source that has the setting is skipped.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object('proseHarePatterns', jsonb_build_array(
      $re$\b[Hh]ared by (?=[A-Z])(?!(?:You|YOU|TB[AD])\b)((?:(?:Dr|Mrs?|Ms)\.|[^.!?\n]){2,100}?)(?=,? (?:on (?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day|at \d)|[.!?\n]|$)$re$
    )),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE type = 'GOOGLE_CALENDAR'::"SourceType"
  AND name = 'Memphis H3 Google Calendar'
  AND NOT (COALESCE(config, '{}'::jsonb) ? 'proseHarePatterns');

COMMIT;
