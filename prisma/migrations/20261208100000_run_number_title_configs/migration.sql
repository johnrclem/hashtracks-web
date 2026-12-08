-- Run numbers read from titles and descriptions (WS-DS, 2026-12-08).
-- Closes #3307 #3282 #3326 #3335. Refs #3273 #3266 #3284 (their reported runs are past the scrape window).
--
-- Seed changes reach prod only through a migration; these mirror prisma/seed-data/sources.ts.
-- Every statement is guarded by the value it replaces, so a re-run is a no-op and an admin
-- edit made since is left alone. The source configs let the next scheduled scrape number
-- the runs it still reaches; Charm City #3326 needs none (the shared parser now reads
-- "CCH3#347~"). The last statement is a one-row data fix.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Chicagoland Hash Calendar: #3307: one "What: <kennel> No. N / #N" pattern replaces the three
-- per-kennel ones, adding CH3, Full Moon, First Crack and Whiskey Wednesday (none changed or lost).
UPDATE "Source"
SET config = jsonb_set(config, '{runNumberPatterns}', '["What:\\s*[^\\n]{0,60}?(?:\\bNo\\b\\.?|#)\\s*(\\d+)"]'::jsonb),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Chicagoland Hash Calendar' AND type = 'GOOGLE_CALENDAR'::"SourceType"
  AND config->'runNumberPatterns' = '["What:\\s*4x2\\s*H4\\s*No\\.?\\s*(\\d+)","What:\\s*Big\\s+Dogs(?:\\s+HHH)?\\s*No\\.?\\s*(\\d+)","What:\\s*Bushman(?:\\s+HHH)?\\s*No\\.?\\s*(\\d+)"]'::jsonb;

-- Surf City H3 Google Calendar: #3282: "Surf City Hash 1446 - Toys for Tots".
UPDATE "Source"
SET config = config || '{"summaryRunNumberPatterns":["^Surf City Hash\\s+(\\d{3,5})\\b"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Surf City H3 Google Calendar' AND type = 'GOOGLE_CALENDAR'::"SourceType"
  AND config->'summaryRunNumberPatterns' IS NULL;

-- Charlotte H3 Meetup: #3273: "Charlotte H3 Trail #1254 - …"; socials carry no number.
UPDATE "Source"
SET config = config || '{"extractRunNumber":true,"anchorTrailRunNumber":true}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Charlotte H3 Meetup' AND type = 'MEETUP'::"SourceType"
  AND config->'extractRunNumber' IS NULL AND config->'anchorTrailRunNumber' IS NULL;

-- BSSH3 Meetup: #3266: ordinal titles, "The 29th Bangkok Weekend Trail Walk & Run (BSSH3)".
UPDATE "Source"
SET config = config || '{"titleRunNumberPatterns":["^The\\s+(\\d{1,3})(?:st|nd|rd|th)\\b"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'BSSH3 Meetup' AND type = 'MEETUP'::"SourceType"
  AND config->'titleRunNumberPatterns' IS NULL;

-- Richmond H3 Meetup: #3284: "Chain Gang Hash House Harriers #26 …", "…: Our 8th Ride!".
UPDATE "Source"
SET config = config || '{"titleRunNumberPatterns":["^Chain Gang (?:Hash House Harriers|H3)\\b[^#]{0,8}#\\s*(\\d{1,4})\\b","^Chain Gang Hash House Harriers: Our (\\d{1,3})(?:st|nd|rd|th) Ride\\b"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Richmond H3 Meetup' AND type = 'MEETUP'::"SourceType"
  AND config->'titleRunNumberPatterns' IS NULL;

-- Asheville, Fort Eustis, Melbourne New Moon Meetup: titles carry "#N" ("AVLH3 #873 - …",
-- "Trail #2591 - …", "City Hash Beer Run #151 …"); the sources never opted in.
UPDATE "Source"
SET config = config || '{"extractRunNumber":true}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name IN ('Asheville H3 Meetup', 'Fort Eustis H3 Meetup', 'Melbourne New Moon Meetup')
  AND type = 'MEETUP'::"SourceType"
  AND config->'extractRunNumber' IS NULL;

-- BVDH3 #3335: run #679 (28 Mar 2026), stored as 67 from the source's "#67-9" retitle. The run is
-- past BVD's 90-day scrape window, so no scrape changes it back.
UPDATE "Event"
SET "runNumber" = 679, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmksvtax006c04joq2oy4bpj' AND "runNumber" = 67 AND date::date = '2026-03-28';

COMMIT;
