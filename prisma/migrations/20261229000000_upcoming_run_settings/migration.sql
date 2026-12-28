-- Settings and row repairs for defects on upcoming runs (Dec 2026 round). Same values as
-- prisma/seed-data/sources.ts. The settings in 1-4 are read by adapter code that is already
-- live (Houston, NOH3) or ships in the two code PRs named in this PR's description
-- (Stockholm, Memphis, Cha-Am): merge this after them.
-- Every statement is guarded on the old value, so a second run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Houston (#4099): an H4 Sunday slot with no number yet names its hare after the dash
--    ("H4 Run #25XX— Sticky Knickers"). 1 row.
UPDATE "Source"
SET config = config || $cfg${"titleHarePattern":"(?<=^H4 Run #\\d+XX)\\s*[—–-]\\s*(.+?)(?=\\s+-\\s|$)"}$cfg$::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmqb6787001suom93w04xtmg' AND NOT (config ? 'titleHarePattern');

-- 2. NOH3 (#4203): hares named with a role letter each ("Upper Dick'R (t), Tainted Wood (b)
--    and Kneez to Please (f)"). Two patterns added to the five it has. 1 row.
UPDATE "Source"
SET config = jsonb_set(config, '{harePatterns}', (config->'harePatterns') || $cfg$["(?:[Jj]oin|with)\\s+([A-Z0-9][A-Za-z0-9 ,'’&()]*?\\((?:t|f|b)\\))(?=[!.]|\\s+(?:for|as)\\b)","(?:^|- )([A-Z0-9][A-Za-z0-9 ,'’&()]*?\\((?:t|f|b)\\))\\s+are\\b"]$cfg$::jsonb),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmnezrlvx000m5jhn47k16uo7' AND jsonb_array_length(config->'harePatterns') = 5;

-- 3. Stockholm (#3953): the feed names the on-after as "On-Inn: <venue>". 1 row.
UPDATE "Source"
SET config = config || $cfg${"onAfterPatterns":["^On-Inn:[ \\t]*(.*)$"]}$cfg$::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmnev2zlf001zfjhnw7nybf5j' AND NOT (config ? 'onAfterPatterns');

-- 4. Memphis (#4078): run numbers written "MH3 Trail 1405", without a "#". Four digits only,
--    so GyNO's "Trail 16" (given to two runs, #4129) stays unread. 1 row.
UPDATE "Source"
SET config = config || $cfg${"titleRunNumberPatterns":["(?:MH3 |\\()Trail (\\d{4})\\b"]}$cfg$::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmoxaqcaf000e5ehnz4trwx6u' AND NOT (config ? 'titleRunNumberPatterns');

-- 5. Cha-Am (#4186, #4187). The website lists dated runs about eight months ahead: read that
--    far. 1 row.
UPDATE "Source"
SET "scrapeDays" = 240, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmnvydkcd001e9ohnoh4g2zk8' AND "scrapeDays" = 150;

-- 6. Cha-Am's schedule projected the other club's Saturdays since the club moved a week in
--    April 2026. The website replaces it. 1 row.
UPDATE "Source"
SET enabled = false,
    "replacedById" = 'cmnvydkcd001e9ohnoh4g2zk8',
    config = jsonb_set(config, '{anchorDate}', '"2027-01-02"'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmoikzxit0016fvhnbb37is55' AND enabled;

-- 7. The rule Travel predicts from: anchor it on run #553 (2 Jan 2027). 1 row.
UPDATE "ScheduleRule"
SET "anchorDate" = '2027-01-02', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmoil0bpa002yfvhnczf5r3n0' AND "anchorDate" = '2026-01-10';

-- 8. Cha-Am's six upcoming runs on the wrong Saturdays (9 and 23 Jan, 6 and 20 Feb, 6 and
--    20 Mar 2027). Each has one RawEvent, from the schedule, and no attendance. 6 rows.
UPDATE "Event"
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmv6oy9fr000o04js191pds0g', 'cmvqp43td000l04laahdsry2y', 'cmwap9tpb000h08l56ib7hkmb',
             'cmwupfyle019n07kz82iiq0ih', 'cmxepnnhd01gl08jv6jbj780o', 'cmxypth3m01pq07jnasefi7ra')
  AND status = 'CONFIRMED'
  AND title = 'Cha-Am H3 Biweekly Run'
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = "Event".id);

-- 9. Halve Mein (#3925): "KNURD XXIII Camp Crawl" was held 18-20 June 2025; a year-less row
--    put a copy on 18 June 2026. 1 row.
UPDATE "Event"
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmxrmmuwz001v08jv841f9vdq' AND status = 'CONFIRMED' AND date::date = '2026-06-18'
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = "Event".id);

-- 10. Auckland Hussies (#3529): the 28 Dec 2026 row is a notice to join another club's run,
--     not a Hussies run. 1 row.
UPDATE "Event"
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmwmjtx3d001u08l576zsu4k8' AND status = 'CONFIRMED' AND date::date = '2026-12-28'
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = "Event".id);

COMMIT;
