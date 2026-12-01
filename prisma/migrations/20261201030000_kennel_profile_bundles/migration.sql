-- Kennel profile bundles (WS-DS cluster 5, 2026-12-01): 18 kennels from the open profile audit issues.
-- Each value comes from the kennel's own site or a Half-Mind listing, named per kennel below.
-- Mirrors prisma/seed-data/kennels.ts. Each column is written only while it still holds the value
-- prod had when this was written (NULL for fills), so an admin edit made since survives and a
-- re-run is a no-op.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- #2989 High Wycombe H3: founders from hwh3.co.uk/about (first hash Tue 5 Mar 1991).
UPDATE "Kennel"
SET
    "founder" = CASE WHEN "founder" IS NULL THEN 'Mike Gilby & Gill Gilby (co-founder Robin Higgons)' ELSE "founder" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'hwh3'
  AND ("founder" IS NULL);

-- #3018 Moon Over Barbados H3: Half-Mind #28 as read by the audit (first hash 2001-05-01, founders, FB group, parent Barbados H3).
UPDATE "Kennel"
SET
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 2001 ELSE "foundedYear" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Francie ''China Brush'' Ammon (co-founder Carlos ''Bandana'' Freitas)' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'barbados-h3' ELSE "parentKennelCode" END,
    "facebookUrl" = CASE WHEN "facebookUrl" IS NULL THEN 'https://www.facebook.com/groups/256241394710860/' ELSE "facebookUrl" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'mobh3'
  AND ("foundedYear" IS NULL
    OR "founder" IS NULL
    OR "parentKennelCode" IS NULL
    OR "facebookUrl" IS NULL);

-- #3029 North Wilts H3: header logo (self-hosted) and the club address, both on nwh3.net.
UPDATE "Kennel"
SET
    "logoUrl" = CASE WHEN "logoUrl" IS NULL THEN '/kennel-logos/nwh3.png' ELSE "logoUrl" END,
    "contactEmail" = CASE WHEN "contactEmail" IS NULL THEN 'info@nwh3.net' ELSE "contactEmail" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'nwh3'
  AND ("logoUrl" IS NULL
    OR "contactEmail" IS NULL);

-- #3098 W3H3 (Macon): mgh4.com kennels page (meet 6:30, hare away 7, no trail on the 1st Wednesday, 2-5 miles, beer stops).
UPDATE "Kennel"
SET
    "website" = CASE WHEN "website" IS NULL THEN 'https://mgh4.com' ELSE "website" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" IS NULL THEN 'Meet 6:30 PM, hare away 7:00 PM. No trail on the first Wednesday of the month (drinking practice at a local bar).' ELSE "scheduleNotes" END,
    "description" = CASE WHEN "description" = 'Weekly Wednesday evening runs in Macon.' THEN 'Weekly Wednesday evening hash in Macon, except on the first Wednesday of the month. Trails are usually 2-5 miles with beer stops. Shares its website and mismanagement with sister kennel MGH4.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'w3h3-ga'
  AND ("website" IS NULL
    OR "scheduleNotes" IS NULL
    OR "description" = 'Weekly Wednesday evening runs in Macon.');

-- #3111 YakH3: dfwhhh.org/Kennels ('began on April 22, 2018'; 'held occasionally on Thursdays and Sundays').
UPDATE "Kennel"
SET
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 2018 ELSE "foundedYear" END,
    "fullName" = CASE WHEN "fullName" = 'YAK Hash House Harriers' THEN 'Kayak Hash House Harriers' ELSE "fullName" END,
    "description" = CASE WHEN "description" = 'Dallas-Fort Worth area hash kennel.' THEN 'Kayak hash on the lakes, rivers and creeks around Dallas-Fort Worth, held occasionally on Thursdays and Sundays: day trips, overnight and multi-day trips. Most trips suit beginners.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'yakh3'
  AND ("foundedYear" IS NULL
    OR "fullName" = 'YAK Hash House Harriers'
    OR "description" = 'Dallas-Fort Worth area hash kennel.');

-- #3122 4X2H4: Half-Mind #747 as read by the audit (first hash 2015-07-21, founder, parent Whiskey Wednesday H3).
UPDATE "Kennel"
SET
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 2015 ELSE "foundedYear" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Snotcho Mama' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'wwh3' ELSE "parentKennelCode" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = '4x2h4'
  AND ("foundedYear" IS NULL
    OR "founder" IS NULL
    OR "parentKennelCode" IS NULL);

-- #3125 ABQ H3: Half-Mind #349 as read by the audit (first hash 1983-12-31, founders). Parent Bitburg H3 isn't in HashTracks.
UPDATE "Kennel"
SET
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 1983 ELSE "foundedYear" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Ray ''Vegemite'' Cody (co-founder Dick ''Penile Anchor'' Danforth)' ELSE "founder" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'abqh3'
  AND ("foundedYear" IS NULL
    OR "founder" IS NULL);

-- #3129 Agnews: Half-Mind #100 (first hash 1984-01-31, founder, parent Silicon Valley H3), re-read 2026-12-01.
UPDATE "Kennel"
SET
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 1984 ELSE "foundedYear" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Eron ''No Hands'' Flory' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'svh3' ELSE "parentKennelCode" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'agnews'
  AND ("foundedYear" IS NULL
    OR "founder" IS NULL
    OR "parentKennelCode" IS NULL);

-- #3135 Amsterdam H3: ah3.nl/nextrun (Hash Cash EUR 7.50; 'a run every first and third weekend of the Month, on the Saturday- or Sunday afternoon').
UPDATE "Kennel"
SET
    "hashCash" = CASE WHEN "hashCash" = '€5' THEN '€7.50' ELSE "hashCash" END,
    "description" = CASE WHEN "description" = 'Amsterdam''s weekly hash, usually Sundays at 14:45. Trails through parks, streets, and hidden gems, 6-10 km. Annual Canal Hash on boats through UNESCO canals.' THEN 'Amsterdam''s hash, running on the first and third weekend of each month (Saturday or Sunday afternoon, usually 15:00). Trails through parks, streets, and hidden gems, 6-10 km. Annual Canal Hash on boats through UNESCO canals.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ah3-nl'
  AND ("hashCash" = '€5'
    OR "description" = 'Amsterdam''s weekly hash, usually Sundays at 14:45. Trails through parks, streets, and hidden gems, 6-10 km. Annual Canal Hash on boats through UNESCO canals.');

-- #3137 Aloha H3: founders from alohah3.com/history (first run 22 Sep 1991).
UPDATE "Kennel"
SET
    "founder" = CASE WHEN "founder" IS NULL THEN 'Ed ''Hazukashii'' Howell (co-founders Scott ''Anal Farmer'' Sheldon, Kip ''DOT'' Carpenter)' ELSE "founder" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ah3-hi'
  AND ("founder" IS NULL);

-- #3146 Adelaide H3: drop the run number that goes stale every week.
UPDATE "Kennel"
SET
    "description" = CASE WHEN "description" = 'Adelaide''s main mixed hash kennel in South Australia. Weekly Monday evening runs, currently around Run #2645+.' THEN 'Adelaide''s main mixed hash kennel in South Australia. Weekly Monday evening runs.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ah3-au'
  AND ("description" = 'Adelaide''s main mixed hash kennel in South Australia. Weekly Monday evening runs, currently around Run #2645+.');

-- #3152 AUGH3: Half-Mind #671 as read by the audit (first hash 2012-03-14, parent Secession H3) and the kennel's Facebook About text.
UPDATE "Kennel"
SET
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 2012 ELSE "foundedYear" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'sech3' ELSE "parentKennelCode" END,
    "description" = CASE WHEN "description" = 'Alternate Saturday runs in the Augusta area.' THEN 'A drinking group with a running problem, meeting every other Saturday in the greater Augusta area.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'augh3'
  AND ("foundedYear" IS NULL
    OR "parentKennelCode" IS NULL
    OR "description" = 'Alternate Saturday runs in the Augusta area.');

-- #3154 Austin H3: X/Twitter account linked in the austinh3.org footer.
UPDATE "Kennel"
SET
    "twitterHandle" = CASE WHEN "twitterHandle" IS NULL THEN 'austin_h3' ELSE "twitterHandle" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ah3'
  AND ("twitterHandle" IS NULL);

-- #3156 B3H4: bostonhash.com/about/kennels ('Bring $5 and a 6-pack').
UPDATE "Kennel"
SET
    "hashCash" = CASE WHEN "hashCash" = '$3.69 + 6-pack' THEN '$5 + 6-pack' ELSE "hashCash" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'bobbh3'
  AND ("hashCash" = '$3.69 + 6-pack');

-- #3165 Brew City H3: drop the run number that goes stale every week.
UPDATE "Kennel"
SET
    "description" = CASE WHEN "description" = 'Milwaukee''s weekly Thursday evening hash. Trail #359+.' THEN 'Milwaukee''s weekly Thursday evening hash.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'bch3'
  AND ("description" = 'Milwaukee''s weekly Thursday evening hash. Trail #359+.');

-- #3187 Berlin H3: weekly runs are on Sundays (berlin-h3.eu run API: 100 of 109 runs since 2025), plus a monthly Full Moon run; the day filter also reads this column.
UPDATE "Kennel"
SET
    "scheduleDayOfWeek" = CASE WHEN "scheduleDayOfWeek" = 'Saturday' THEN 'Sunday' ELSE "scheduleDayOfWeek" END,
    "scheduleTime" = CASE WHEN "scheduleTime" = '2:00 PM' THEN '2:45 PM' ELSE "scheduleTime" END,
    "description" = CASE WHEN "description" = 'Berlin''s flagship weekly Saturday hash. Drinking since 1979. Run #2329+ and counting.' THEN 'Berlin''s flagship weekly hash, running every Sunday afternoon since 1979, plus a monthly Full Moon run on varying weekdays.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'berlinh3'
  AND ("scheduleDayOfWeek" = 'Saturday'
    OR "scheduleTime" = '2:00 PM'
    OR "description" = 'Berlin''s flagship weekly Saturday hash. Drinking since 1979. Run #2329+ and counting.');

-- #3193 Big Hump H3: Facebook group linked in the big-hump.com hareline footer.
UPDATE "Kennel"
SET
    "facebookUrl" = CASE WHEN "facebookUrl" IS NULL THEN 'https://www.facebook.com/groups/BigHump' ELSE "facebookUrl" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'bh4'
  AND ("facebookUrl" IS NULL);

-- #3202 Bangkok Full Moon H3: Facebook page linked from bangkokhash.com/fullmoon.
UPDATE "Kennel"
SET
    "facebookUrl" = CASE WHEN "facebookUrl" IS NULL THEN 'https://www.facebook.com/bfmh3/' ELSE "facebookUrl" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'bfmh3'
  AND ("facebookUrl" IS NULL);

-- Rule labels that only restate a fortnightly rule's cadence ("Biweekly Saturday"): the profile now
-- renders "Every other Saturday", so the label would repeat it. Mirrored in seed-data.
UPDATE "ScheduleRule" AS r
SET label = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" AS k
WHERE k.id = r."kennelId"
  AND (k."kennelCode", r.rrule, r.label) IN (
    ('hch3', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA', 'Biweekly Saturday'),
    ('mush3', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR', 'Fortnightly Friday'),
    ('yh3', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SU', 'Fortnightly Sunday'),
    ('blhhh', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SA', 'Fortnightly Saturday'),
    ('ch3-gb', 'FREQ=WEEKLY;INTERVAL=2;BYDAY=SU', 'Alternate Sundays')
  );

COMMIT;
