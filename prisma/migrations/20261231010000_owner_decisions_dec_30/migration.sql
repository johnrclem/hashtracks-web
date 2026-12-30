-- The owner's decisions of 30 Dec 2026 on the open decision issues: schedules, runs filed or dated wrongly,
-- one dead source, one region and a few profile facts.
-- Refs #3030 #3058 #3176 #3209 #3299 #3321 #3328 #3417 #3418 #3491 #3526 #3584 #3628 #3831 #3943 #4044 #4137 #4213 #4226.
--
-- DATA-ONLY. Mirrors prisma/seed-data and src/lib/region.ts. Every row is guarded on its old value, so a
-- re-run changes nothing, and no run with a check-in is cancelled.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Schedules ------------------------------------------------------------------------------------------------
-- #3584 ColH3: no set day or time, and every run it holds is projected. Listing-only, as in
-- 20261230210000_unverified_schedule_only_kennels: sources off (4), rules off (4), upcoming runs cancelled (6).
UPDATE "Source" s SET enabled = false, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE s.type = 'STATIC_SCHEDULE' AND s.enabled
  AND EXISTS (SELECT 1 FROM "SourceKennel" sk JOIN "Kennel" k ON k.id = sk."kennelId" WHERE sk."sourceId" = s.id AND k."kennelCode" = 'colh3')
  AND NOT EXISTS (SELECT 1 FROM "SourceKennel" sk JOIN "Kennel" k ON k.id = sk."kennelId" WHERE sk."sourceId" = s.id AND k."kennelCode" <> 'colh3');

UPDATE "ScheduleRule" r SET "isActive" = false, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k WHERE k.id = r."kennelId" AND k."kennelCode" = 'colh3' AND r."isActive";

UPDATE "Event" e SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId" AND k."kennelCode" = 'colh3' AND e.status = 'CONFIRMED' AND e."isScheduleOnly"
  AND NOT e."isManualEntry" AND e.date::date >= (NOW() AT TIME ZONE 'UTC')::date
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "EventKennel" ek WHERE ek."eventId" = e.id AND ek."kennelId" <> k.id);

UPDATE "Kennel" SET "listingOnly" = true, "scheduleDayOfWeek" = NULL, "scheduleTime" = NULL, "scheduleFrequency" = 'Irregular',
  "scheduleNotes" = 'No set day or time; at least one trail a quarter. Check the Facebook group.',
  description = 'Oldest kennel in South Carolina (1986). Under-21s need to bring a parent or legal guardian.',
  "hashCash" = '$5', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'colh3' AND NOT "listingOnly"
  AND NOT EXISTS (SELECT 1 FROM "Event" e WHERE e."kennelId" = "Kennel".id AND e.status <> 'CANCELLED' AND NOT e."isScheduleOnly" AND NOT e."isManualEntry");

-- #3176 BMPH3 trails are on Sundays; the Friday rule came from the "Friday Night Drinks". The start is 14:00 in
-- winter and 15:00 in summer, so the rule gives none. 2 rows.
UPDATE "ScheduleRule" r SET "isActive" = (r.rrule = 'FREQ=WEEKLY;BYDAY=SU'), "startTime" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = r."kennelId" AND k."kennelCode" = 'bmph3-be' AND r.rrule IN ('FREQ=WEEKLY;BYDAY=SU', 'FREQ=WEEKLY;BYDAY=FR')
  AND r."isActive" IS DISTINCT FROM (r.rrule = 'FREQ=WEEKLY;BYDAY=SU');

-- #3030 Nuremberg: about monthly on varying Saturdays, most often at 13:00. #3209 Amsterdam: "every first and third
-- weekend", on Saturday or Sunday, usually at 15:00 (ah3.nl). The rules that name one week go; loose ones replace them.
UPDATE "ScheduleRule" r SET "isActive" = false, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = r."kennelId" AND r."isActive"
  AND (k."kennelCode", r.rrule) IN (('nh3-de', 'FREQ=MONTHLY;BYDAY=2SA'), ('ah3-nl', 'FREQ=WEEKLY;BYDAY=SU'));

INSERT INTO "ScheduleRule" (id, "kennelId", rrule, "startTime", confidence, source, "lastValidatedAt", "isActive", "displayOrder", "createdAt", "updatedAt")
SELECT v.id, k.id, v.rrule, v.start, 'LOW'::"ScheduleConfidence", 'SEED_DATA'::"ScheduleRuleSource", NOW() AT TIME ZONE 'UTC', true, v.ord, NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('mig_dec30_nh3-de_sa', 'nh3-de', 'CADENCE=MONTHLY;BYDAY=SA', '13:00', 0),
  ('mig_dec30_ah3-nl_sa', 'ah3-nl', 'CADENCE=BIWEEKLY;BYDAY=SA', '15:00', 0),
  ('mig_dec30_ah3-nl_su', 'ah3-nl', 'CADENCE=BIWEEKLY;BYDAY=SU', '15:00', 1)
) AS v(id, code, rrule, start, ord)
JOIN "Kennel" k ON k."kennelCode" = v.code
ON CONFLICT ("kennelId", rrule, source) DO NOTHING;

UPDATE "Kennel" SET "scheduleTime" = '1:00 PM',
  "scheduleNotes" = 'Roughly monthly, on varying Saturdays; starts between 12:30 and 2:00 PM. Roves across Franconia (Nürnberg, Bamberg, Bayreuth, Würzburg, Regensburg …).',
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'nh3-de' AND "scheduleTime" = '2:00 PM';

UPDATE "Kennel" SET "scheduleDayOfWeek" = NULL, "scheduleTime" = '3:00 PM', "scheduleFrequency" = 'Twice monthly',
  "scheduleNotes" = 'First and third weekend of the month, on Saturday or Sunday afternoon.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ah3-nl' AND "scheduleTime" = '2:45 PM';

-- #4213 Survivor: its calendar lists two runs for 2026.
UPDATE "Kennel" SET "scheduleFrequency" = 'Irregular',
  description = 'Occasional trails in the Pensacola area. Hosts annual Red Dress Run.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'survivor-h3' AND "scheduleFrequency" = 'Monthly';

-- #3321 Hong Kong Ladies H4: "every Tuesday at 7pm"; 6:45 is the walkers' start. Hong Kong has no summer time.
UPDATE "Kennel" SET "scheduleTime" = '7:00 PM', "scheduleNotes" = 'Walkers start at 6:45 PM.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'lh4-hk' AND "scheduleTime" = '6:45 PM';

UPDATE "ScheduleRule" r SET "startTime" = '19:00', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k WHERE k.id = r."kennelId" AND k."kennelCode" = 'lh4-hk' AND r."startTime" = '18:45';

UPDATE "Event" e SET "startTime" = '19:00', "dateUtc" = e."dateUtc" + INTERVAL '15 minutes', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k WHERE k.id = e."kennelId" AND k."kennelCode" = 'lh4-hk' AND e."startTime" = '18:45';

-- 2. Runs under the wrong kennel ------------------------------------------------------------------------------
-- #3418: CvilleH3's Meetup group was a Fredericksburg one until 2024 (#237 to #284; "FU leg of TDH"). 47 to FUH3.
CREATE TEMP TABLE dec30_move ON COMMIT DROP AS
SELECT e.id AS event_id, src.id AS from_id, dst.id AS to_id
FROM (VALUES
  ('cmnxn35vm0001ylhn60ginxuo', DATE '2022-03-26'),
  ('cmnxn363d0003ylhncdr4gg31', DATE '2022-04-09'),
  ('cmnxn36nb0005ylhniw2x7t4f', DATE '2022-04-23'),
  ('cmnxn372r0007ylhnq0cdlgbj', DATE '2022-05-07'),
  ('cmnxn37a80009ylhnnzf4uhd7', DATE '2022-05-21'),
  ('cmnxn37it000bylhn3gzq3rqx', DATE '2022-06-04'),
  ('cmnxn37qx000dylhnzbuvc8rd', DATE '2022-06-10'),
  ('cmnxn37z5000fylhn2splg21h', DATE '2022-07-02'),
  ('cmnxn38r3000jylhn0ja60u0g', DATE '2022-07-16'),
  ('cmnxn38yc000lylhn7b7e00nr', DATE '2022-07-30'),
  ('cmnxn39dt000nylhnp877mz7r', DATE '2022-08-06'),
  ('cmnxn39ln000pylhnar1fkv0v', DATE '2022-08-13'),
  ('cmnxn39t5000rylhn4racehnv', DATE '2022-08-27'),
  ('cmnxn3a0r000tylhn7cq706io', DATE '2022-09-10'),
  ('cmnxn3a8l000vylhn6kkznovp', DATE '2022-09-24'),
  ('cmnxn3aoe000xylhncl8ss05a', DATE '2022-10-08'),
  ('cmnxn3b5n000zylhn4uyxdhai', DATE '2022-10-22'),
  ('cmnxn3bk20011ylhnokdnqt27', DATE '2022-11-05'),
  ('cmnxn3byl0013ylhn8cfp45q7', DATE '2022-11-19'),
  ('cmnxn3c5y0015ylhnkje17be0', DATE '2022-12-03'),
  ('cmnxn3cdt0017ylhnkvz844cx', DATE '2022-12-17'),
  ('cmnxn3cmq0019ylhnn454d8ec', DATE '2022-12-31'),
  ('cmnxn3ctp001bylhn7i9xmfxz', DATE '2023-01-14'),
  ('cmnxn3d7s001dylhn3w5bv1lh', DATE '2023-02-25'),
  ('cmnxn3dmo001fylhnlsgzqqeq', DATE '2023-03-11'),
  ('cmnxn3e1a001hylhnx17uxxcn', DATE '2023-03-25'),
  ('cmnxn3eq5001jylhnxk02dvmu', DATE '2023-04-08'),
  ('cmnxn3f6i001lylhnzjbzlwza', DATE '2023-04-22'),
  ('cmnxn3fo6001nylhnmq7nbrvg', DATE '2023-04-29'),
  ('cmnxn3g2h001pylhnj0kz5msr', DATE '2023-05-06'),
  ('cmnxn3gfy001rylhnvflzx3ni', DATE '2023-05-20'),
  ('cmnxn3gu5001tylhnfrcp5vby', DATE '2023-06-03'),
  ('cmnxn3h7n001vylhn5ynowlca', DATE '2023-06-10'),
  ('cmnxn3hme001xylhn6vkj9usz', DATE '2023-06-17'),
  ('cmnxn3hua001zylhndplaunq1', DATE '2023-07-01'),
  ('cmnxn3i8v0021ylhne0wi1p63', DATE '2023-07-15'),
  ('cmnxn3imd0023ylhnyobczhkj', DATE '2023-07-28'),
  ('cmnxn3izi0025ylhng8z59aq1', DATE '2023-08-12'),
  ('cmnxn3jef0027ylhnva81vbpw', DATE '2023-08-26'),
  ('cmnxn3jpp0029ylhn4s3hqlss', DATE '2023-09-09'),
  ('cmnxn3k27002bylhnwrm0o0uj', DATE '2023-09-23'),
  ('cmnxn3ka7002dylhnbrl3ut02', DATE '2023-10-07'),
  ('cmnxn3knz002fylhn66hg4lin', DATE '2023-10-21'),
  ('cmnxn3kvh002hylhn9hs3a5t2', DATE '2023-11-04'),
  ('cmnxn3l39002jylhnxsopedke', DATE '2023-11-18'),
  ('cmnxn3lal002lylhnwgpn8ahn', DATE '2023-12-02'),
  ('cmnxn3li5002nylhnrbk5tsbt', DATE '2023-12-30')
) AS v(event_id, run_date)
JOIN "Kennel" src ON src."kennelCode" = 'cvilleh3'
JOIN "Kennel" dst ON dst."kennelCode" = 'fuh3'
JOIN "Event" e ON e.id = v.event_id AND e."kennelId" = src.id AND e.date::date = v.run_date AND e.status = 'CONFIRMED'
WHERE NOT EXISTS (SELECT 1 FROM "Event" o WHERE o."kennelId" = dst.id AND o.date = e.date AND o.status = 'CONFIRMED');

DELETE FROM "EventKennel" ek USING dec30_move m WHERE ek."eventId" = m.event_id AND ek."kennelId" = m.from_id;

INSERT INTO "EventKennel" ("eventId", "kennelId", "isPrimary")
SELECT event_id, to_id, true FROM dec30_move
ON CONFLICT ("eventId", "kennelId") DO UPDATE SET "isPrimary" = true;

UPDATE "Event" e SET "kennelId" = m.to_id, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM dec30_move m WHERE e.id = m.event_id;

-- #3299: the Canberra Sunday Bike Hash is a club of its own. 15 rides come off Capital H3, and the calendar skips them.
UPDATE "Source" SET config = jsonb_set(config, '{silentlySkipPatterns}', (config->'silentlySkipPatterns') || '[{"field": "title", "pattern": "\\bbike hash\\b"}]'::jsonb),
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmnrkk5t2001drfhntlwipbjw' AND jsonb_array_length(config->'silentlySkipPatterns') = 2;

UPDATE "Event" e SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId" AND k."kennelCode" = 'capital-h3-au' AND e.status = 'CONFIRMED' AND e.title ~* '\mbike hash\M'
  AND e."runNumber" IS NULL AND NOT e."isManualEntry"
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" a WHERE a."eventId" = e.id);

-- 3. Runs that didn't happen, or are listed twice ----------------------------------------------------------------
-- Locked, because their sources still list them: a scrape would turn them back on.
-- #3328 Charm City #342 and #344: Facebook kept the first date; the kennel's site has the real one (2).
-- #3943 GSH3 (6) and Seven Hills (6): usual-schedule placeholders on days with no run. The numbered runs around them
-- are consecutive, or, for GSH3 on 11 Jul, 21 Nov and 5 Dec, its Facebook page lists none.
UPDATE "Event" e SET status = 'CANCELLED', "adminCancelledAt" = NOW() AT TIME ZONE 'UTC', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmtaitzme002p04ii1lw7nd02', DATE '2026-07-05'),
  ('cmtaitzfi002n04ii5uyrhd8e', DATE '2026-08-15'),
  ('cmmgs1i96000z04lb16uzh09x', DATE '2026-03-21'),
  ('cmo0cvd2t000404kw3itvsf9o', DATE '2026-07-11'),
  ('cmokd3o0i001e04ihlltpgncw', DATE '2026-07-25'),
  ('cmp4d9i8d008t04l2mwdpd9sd', DATE '2026-08-08'),
  ('cmw6huctx000b08l26h32mf4l', DATE '2026-11-21'),
  ('cmw6hud1k000d08l28lavz31b', DATE '2026-12-05'),
  ('cmmt6i0kg011704l7c52lzxs6', DATE '2026-05-20'),
  ('cmsqed2hx000904l7xwwtfo93', DATE '2026-11-04'),
  ('cmt0efzit000504l0izph1egc', DATE '2026-11-11'),
  ('cmtaeixo1001y04l8kh3ok82o', DATE '2026-11-18'),
  ('cmtkem06t001z04jp0wius998', DATE '2026-11-25'),
  ('cmtueoyu3001y04lajaal9gp2', DATE '2026-12-02')
) AS v(event_id, run_date)
WHERE e.id = v.event_id AND e.date::date = v.run_date AND e.status = 'CONFIRMED' AND e."adminCancelledAt" IS NULL AND NOT e."isManualEntry"
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" a WHERE a."eventId" = e.id);

-- Pages that list upcoming runs only, so nothing brings these back. #3491 EFMH3: slots nobody hared, whose numbers
-- #352 and #353 moved to later runs (2). Nuremberg #107: "Santa r*n" dated 12 Oct for 12 Dec (1).
UPDATE "Event" e SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmng9kfam003a04l5iiwc55uz', DATE '2026-04-03'),
  ('cmtlrx334001c04i95ba0mnlz', DATE '2026-09-25'),
  ('cmwjge1vz000i08l50w0dwhiy', DATE '2026-10-12')
) AS v(event_id, run_date)
WHERE e.id = v.event_id AND e.date::date = v.run_date AND e.status = 'CONFIRMED'
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" a WHERE a."eventId" = e.id);

-- 4. Values the source never gave, or gave another way -------------------------------------------------------------
-- #4137 DCFMH3: a time and place the page doesn't state (6 runs). The adapter stops adding them.
UPDATE "Source" SET config = config - 'startTime' - 'defaultLocation', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'DCFMH3 Google Sites Calendar' AND type = 'HTML_SCRAPER'::"SourceType" AND config->>'startTime' = '18:30';

UPDATE "Event" e SET "startTime" = NULL, "dateUtc" = e.date, "locationName" = NULL, "locationCity" = NULL, latitude = NULL, longitude = NULL,
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId" AND k."kennelCode" = 'dcfmh3' AND e.status = 'CONFIRMED' AND e."startTime" = '18:30' AND e."locationName" = 'Washington, DC';

-- #4226: one card for the four trails of Hash de Tucson.
UPDATE "Event" SET title = 'jHavH3 Hash De Tucson 2026 (#2109–#2112)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmwsqn4r0002t07l8367d5uyd' AND title = 'jHavH3 Hash De Tucson 2026';

-- #4044: a meet time read as the venue. The kennel's own map link stays. #3526: a caption run on to the hare's name.
UPDATE "Event" SET "locationName" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmqbfiwa00d804l2usfzbi6c' AND "locationName" = '3:30 pm (note earlier start time)';
UPDATE "Event" SET "haresText" = 'Shemale', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmu2za04c000x04l9glq6bylj' AND "haresText" = 'ShemaleWait! I''m not dead yet!';

-- 5. A dead source and a region --------------------------------------------------------------------------------------
-- #3628: Meetup closed the group. Its runs stay: the source is off, not replaced.
UPDATE "Source" SET enabled = false, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Carolina Trash H3 Meetup' AND type = 'MEETUP'::"SourceType" AND enabled;

-- #3831: GATR H3 runs in Gainesville, 110 miles from Orlando.
INSERT INTO "Region" (id, name, slug, country, level, timezone, abbrev, "colorClasses", "pinColor", "centroidLat", "centroidLng", "parentId", "createdAt", "updatedAt")
SELECT 'rgn_gainesville_fl', 'Gainesville, FL', 'gainesville-fl', 'USA', 'METRO'::"RegionLevel", 'America/New_York', 'GNV',
  'bg-lime-200 text-lime-800', '#65a30d', 29.65, -82.32, p.id, NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Region" p WHERE p.name = 'Florida'
ON CONFLICT (name) DO NOTHING;

UPDATE "Kennel" k SET region = r.name, "regionId" = r.id, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Region" r WHERE r.name = 'Gainesville, FL' AND k."kennelCode" = 'gatr-h3' AND k.region = 'Orlando, FL';

-- 6. Profile facts ----------------------------------------------------------------------------------------------------
-- Founded: the year the present club started, with the earlier one in the text (#3417, #3058). Then the kennel's own site.
UPDATE "Kennel" SET "foundedYear" = 1999,
  description = 'Edmonton''s bicycle hash. Tuesday evenings in summer. Started in 1999, after an earlier Edmonton Bicycle H3 that ran from 1993 to about 1997.',
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'bash-eh3' AND "foundedYear" = 1993;

UPDATE "Kennel" SET "foundedYear" = 2000, description = description || ' First run in 1993, and re-founded in 2000 after a five-year break.',
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'rioh3' AND "foundedYear" IS NULL;

UPDATE "Kennel" SET "hashCash" = '£2', "updatedAt" = NOW() AT TIME ZONE 'UTC' WHERE "kennelCode" = 'edinburghh3' AND "hashCash" IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/groups/2417491059', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'snash-eh3' AND "facebookUrl" IS NULL;

COMMIT;
