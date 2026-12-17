-- R3-A (2026-12-17): Google Calendar / Sheets config fixes. Refs #3035 #3139 #3637 #3710 #3746
-- #3748 #3762 #3779 #3780 #3708.
--
-- 1. Source configs, mirroring prisma/seed-data/sources.ts. Each update adds keys the source does
--    not have yet, and the two sheet updates are guarded on the current column map.
-- 2. The three upcoming jHavelina runs stored with the template text "IT COULD BE YOU" as hares
--    lose it (#3708). The adapter no longer reads it, but merge keeps an old value when a scrape
--    gives none. They have no EventHare rows.
--
-- DATA-ONLY. Every statement is guarded, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Source configs -------------------------------------------------------------------------

-- Flour City: skip "Trail is <day>" notices (#3748); prose hares (#3746).
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object(
      'skipPatterns', jsonb_build_array('\bTrail is (?:mon|tues|wednes|thurs|fri|satur|sun)day\b'),
      'proseHarePatterns', jsonb_build_array(
        '\bhares ([A-Z][\w''’]*(?: [A-Z][\w''’]*)*(?: (?:&|and) [A-Z][\w''’]*(?: [A-Z][\w''’]*)*)?)',
        '^([A-Z][\w''’]*(?: [A-Z][\w''’]*)*(?: (?:&|and) [A-Z][\w''’]*(?: [A-Z][\w''’]*)*)?) will be setting\b')),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmr1ycrh0015fcm99v3d917m' AND type = 'GOOGLE_CALENDAR'::"SourceType"
  AND NOT (COALESCE(config, '{}'::jsonb) ? 'skipPatterns')
  AND NOT (COALESCE(config, '{}'::jsonb) ? 'proseHarePatterns');

-- Pittsburgh: "SAC #2" is not a PGH H3 run number (#3637).
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb)
      || jsonb_build_object('notRunNumberPatterns', jsonb_build_array('\bSAC(?:-H3)?\s*#\s*\d+')),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmrt6g0r00174um9qzjhw37x' AND type = 'GOOGLE_CALENDAR'::"SourceType"
  AND NOT (COALESCE(config, '{}'::jsonb) ? 'notRunNumberPatterns');

-- Fort Collins calendar (#3780) and Whoreman (#3710): read the description template lines.
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || jsonb_build_object('readTemplateFields', true),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmn0w1b7n0017k0m9iulhp7hh', 'cmnwa8iu8001stphnofz8idwv')
  AND type = 'GOOGLE_CALENDAR'::"SourceType"
  AND NOT (COALESCE(config, '{}'::jsonb) ? 'readTemplateFields');

-- Aloha: "<names> in Hawaii" visitor notices are not runs (#3139).
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb)
      || jsonb_build_object('skipPatterns', jsonb_build_array('^[^#]*\bin Hawai.?i\s*$')),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn6k231a000lggm9uwrx814b' AND type = 'GOOGLE_CALENDAR'::"SourceType"
  AND NOT (COALESCE(config, '{}'::jsonb) ? 'skipPatterns');

-- Fort Collins sheet: Trail Type, Special Event? and Hash Cash columns (#3762, #3779).
UPDATE "Source"
SET config = config || jsonb_build_object(
      'columns', '{"date": 0, "runNumber": 1, "title": 1, "hares": 2, "location": 4, "trailType": 5, "theme": 6, "cost": 8, "description": 9}'::jsonb,
      'columnHeaders', '{"location": ["Location (general)"], "description": ["Special Notes"], "trailType": ["Trail Type (ex A-A)"], "theme": ["Special Event?"], "cost": ["Hash Cash"]}'::jsonb),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'src_fch3_co_hareline_sheet' AND type = 'GOOGLE_SHEETS'::"SourceType"
  AND config -> 'columns' = '{"date": 0, "hares": 2, "title": 1, "location": 4, "runNumber": 1, "description": 9}'::jsonb;

-- Zagreb: a repeated run number on a later row is a typo (#3035, owner decision 2026-12-11).
UPDATE "Source"
SET config = config || jsonb_build_object('dropRepeatedRunNumbers', true),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'src_zh4_sheet' AND type = 'GOOGLE_SHEETS'::"SourceType"
  AND NOT (config ? 'dropRepeatedRunNumbers');

-- 2. jHavelina placeholder hares (#3708) ------------------------------------------------------
UPDATE "Event"
SET "haresText" = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmx33moac000408jesrox7rx6', 'cmwsqn4yj002x07l81q9fi7ak', 'cmx8tf1ui001w08jto71wdo38')
  AND "haresText" = 'IT COULD BE YOU'
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = "Event".id);

COMMIT;
