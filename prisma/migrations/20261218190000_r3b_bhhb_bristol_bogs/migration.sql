-- R3-B (#3391, #3219, #3220, #3478, #3376, #3377): source config for the new options,
-- mirroring prisma/seed-data/sources.ts, and two past runs the run lists no longer show.
--
-- 1. Bangkok Bikers: Day 1 rides default to the 12:30 ride-off when the page states none.
-- 2. West of England run list: "Noon start" in the Location cell sets the start time;
--    "No hash/run" rows are reported as cancelled runs.
-- 3. BOGS run list: every run row (specials are another colour, so #1085 was skipped),
--    the theme day as title, "7:00pm start" times, "No hash this week" as cancelled.
-- 4. Bristol H3 2026-12-12 (Christmas Party Hash) and BOGS #1079 2026-12-09: title, start
--    time, venue and notes as the run lists stated them; both have left the pages.
--
-- Each statement is guarded on the row's current values, so a re-run changes nothing.
-- DATA-ONLY.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET "config" = COALESCE("config", '{}'::jsonb) || '{"defaultStartTime": "12:30"}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmnw2rdur0039sxhntvw30mdb' AND name = 'Bangkok Bikers Website'
  AND NOT ("config" ? 'defaultStartTime');

UPDATE "Source"
SET "config" = COALESCE("config", '{}'::jsonb) || '{"startTimeFromLocation": true, "cancelledIfMatches": ["^no\\s+(?:hash|run)\\b"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn3teki1000vdqm9z45mzezp' AND name = 'West of England Hash Run List'
  AND NOT ("config" ? 'startTimeFromLocation');

UPDATE "Source"
SET "config" = jsonb_set(
      "config" || '{"rowSelector": "tr[style*=\"vertical-align:top\"]", "titleStripPatterns": ["\\bhare\\s+(?:wanted|needed)\\.?"], "startTimeFromLocation": true, "cancelledIfMatches": ["^no\\s+(?:hash|run)\\b"]}'::jsonb,
      '{columns,title}', '"td:nth-child(3) span[style*=\"comic\"]"'::jsonb),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmogl2s5w0000z9hnxg906ykb' AND name = 'BOGS H3 Run List'
  AND "config"->>'rowSelector' = 'tr[bgcolor="#FFFFAA"]';

-- Europe/London is on GMT in December, so the local start is the UTC start.
UPDATE "Event"
SET title = 'The BH3 Christmas Party Hash!',
    "startTime" = '12:00',
    "dateUtc" = TIMESTAMP '2026-12-12 12:00:00',
    "locationName" = 'The Knights Templar',
    description = 'Central Bristol route. Event is sold out but non-dining tag-alongers still welcome.',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmuk2gdln000x04l0k5b2w047' AND date::date = DATE '2026-12-12'
  AND "startTime" = '11:00' AND title = 'Bristol H3 Trail'
  AND "locationName" LIKE 'The BH3 Christmas Party Hash! Noon start at The Knights Templar.%';

UPDATE "Event"
SET title = 'Llama Day',
    "startTime" = '19:00',
    "dateUtc" = TIMESTAMP '2026-12-09 19:00:00',
    "locationName" = 'The Salthouse, Salthouse Road, Clevedon BS21 7TY',
    description = 'Short hash at 7:00pm followed, at 8:00pm, by The Bogs H3 Grand Christmas Supper.',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmuht149i001p04jyj3fvggle' AND date::date = DATE '2026-12-09' AND "runNumber" = 1079
  AND "startTime" = '19:15' AND "locationName" LIKE 'Short hash at 7:00pm followed%';

COMMIT;
