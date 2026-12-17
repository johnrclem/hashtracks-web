-- R3-A (2026-12-17): Google Calendar / Sheets config fixes. Refs #3035 #3139 #3637 #3710 #3746
-- #3748 #3762 #3779 #3780 #3708.
--
-- 1. Source configs, mirroring prisma/seed-data/sources.ts. Each update adds keys the source does
--    not have yet, and the two sheet updates are guarded on the current column map.
-- 2. The three upcoming jHavelina runs stored with the template text "IT COULD BE YOU" as hares
--    lose it (#3708). The adapter no longer reads it, but merge keeps an old value when a scrape
--    gives none. They have no EventHare rows.
-- 3. Hares that the code fix in #3813 no longer reads, for the same reason (none has EventHare
--    rows): AH3 "in some states & territories" (#3579), PPH4 "Drinking on Monday" (#3707) and
--    SWH3 #1823's "Next Week's Hare" line (#3523).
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

-- The flag only stops new copies: merge keeps a stored run number when the row sends none.
-- Clear the two later rows already stored with a repeated number (#2512, #2513) and give
-- them the title merge synthesizes for an unnumbered run.
UPDATE "Event" e
SET "runNumber" = NULL,
    title = 'Zagreb H4 Trail',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId" AND k."kennelCode" = 'zh4'
  AND ((e.id = 'cmwegctof002n08jtgqpdzmkv' AND e.date = '2027-01-02 12:00:00' AND e."runNumber" = 2512)
    OR (e.id = 'cmx8glt6h000h07jj27a87dvb' AND e.date = '2027-01-16 12:00:00' AND e."runNumber" = 2513))
  AND e.title = 'Zagreb H4 Trail #' || e."runNumber"
  AND EXISTS (SELECT 1 FROM "Event" f
              WHERE f."kennelId" = e."kennelId" AND f."runNumber" = e."runNumber"
                AND f.date < e.date AND f.status <> 'CANCELLED');

-- 2. jHavelina placeholder hares (#3708) ------------------------------------------------------
UPDATE "Event"
SET "haresText" = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmx33moac000408jesrox7rx6', 'cmwsqn4yj002x07l81q9fi7ak', 'cmx8tf1ui001w08jto71wdo38')
  AND "haresText" = 'IT COULD BE YOU'
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = "Event".id);

-- 3. Hares the #3813 code fix no longer reads -------------------------------------------------
UPDATE "Event" e
SET "haresText" = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId"
  AND ((k."kennelCode" = 'ah3' AND e."haresText" = 'in some states & territories')
    OR (k."kennelCode" = 'pph4' AND e."haresText" = 'Drinking on Monday')
    OR (k."kennelCode" = 'swh3' AND e.id = 'cmmsf60zh006104jtxc4vvsg7'
        AND e."haresText" = 'Santa Slapper on Sunday, Dec. 20'))
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = e.id);

COMMIT;
