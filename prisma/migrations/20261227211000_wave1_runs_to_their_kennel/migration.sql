-- File past runs under the kennel that held them, and take entries that were no run off the site.
-- Refs #3097 #3786 #3787 #3914 #3915 #4092 #4119 #4145 #4155.
--
-- The calendars' settings (20261227210000_wave1_calendar_settings) fix the next scrape. These runs are outside its
-- window, or stored under the wrong kennel, where a scrape doesn't move them. A run is moved, not deleted.
--
-- DATA-ONLY. Every row is guarded on its current kennel, date and CONFIRMED status, so a re-run changes nothing,
-- and no run with check-ins is cancelled or deleted.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Runs filed under the wrong kennel (66) -----------------------------------------------------------------
-- A kennel that already lists a run that day keeps its own, and the row here is left alone.
CREATE TEMP TABLE wave1_move ON COMMIT DROP AS
SELECT e.id AS event_id, src.id AS from_id, dst.id AS to_id
FROM (VALUES
  -- #3786 Tuesday Tuesday Tuesday H3: 30
  ('cmnxmvgsw002x6fhn13z3b7gy', 'feh3', 't3h3-va', DATE '2012-09-11'),
  ('cmnxmvhnr00316fhn45nsu6bq', 'feh3', 't3h3-va', DATE '2012-09-18'),
  ('cmnxmviuh00396fhnc2911vaa', 'feh3', 't3h3-va', DATE '2012-10-09'),
  ('cmnxmvjje003d6fhnbzmlayjy', 'feh3', 't3h3-va', DATE '2012-10-16'),
  ('cmnxmvl4y003n6fhnybgcx0tu', 'feh3', 't3h3-va', DATE '2012-11-06'),
  ('cmnxmvlxj003r6fhnp0nal51v', 'feh3', 't3h3-va', DATE '2012-11-13'),
  ('cmnxmvmkt003v6fhnuke5ra50', 'feh3', 't3h3-va', DATE '2012-11-20'),
  ('cmnxmvpg3004d6fhninz9hk76', 'feh3', 't3h3-va', DATE '2013-01-08'),
  ('cmnxmvqwq004j6fhnkyvn277g', 'feh3', 't3h3-va', DATE '2013-01-22'),
  ('cmnxmwxue00c96fhnioub9481', 'feh3', 't3h3-va', DATE '2015-12-08'),
  ('cmnxmx15a00ct6fhnwm4wxxdr', 'feh3', 't3h3-va', DATE '2016-03-08'),
  ('cmnxmx2gz00d16fhndhlvjxs4', 'feh3', 't3h3-va', DATE '2016-04-12'),
  ('cmnxmx3jy00d76fhndaczga71', 'feh3', 't3h3-va', DATE '2016-05-10'),
  ('cmnxmx5qt00dj6fhn4eztaj1u', 'feh3', 't3h3-va', DATE '2016-07-05'),
  ('cmnxmx86100dx6fhn51xkbihz', 'feh3', 't3h3-va', DATE '2016-08-16'),
  ('cmnxmxapj00ed6fhnr7c2c8gq', 'feh3', 't3h3-va', DATE '2016-09-27'),
  ('cmnxmxg1y00f96fhn8gwktz8a', 'feh3', 't3h3-va', DATE '2017-01-31'),
  ('cmnxmxhzj00fj6fhnbccptn3f', 'feh3', 't3h3-va', DATE '2017-02-21'),
  ('cmnxmxjnu00fr6fhn3r4d65i3', 'feh3', 't3h3-va', DATE '2017-03-21'),
  ('cmnxmxkvs00fx6fhneo7qworo', 'feh3', 't3h3-va', DATE '2017-04-18'),
  ('cmnxmxlnt00g16fhnfmjkpqs3', 'feh3', 't3h3-va', DATE '2017-05-02'),
  ('cmnxmxnpv00gd6fhnntmbpiph', 'feh3', 't3h3-va', DATE '2017-06-13'),
  ('cmnxmxptd00gp6fhn02zq8oji', 'feh3', 't3h3-va', DATE '2017-07-25'),
  ('cmnxmxrrw00gz6fhnb3dgimmb', 'feh3', 't3h3-va', DATE '2017-08-22'),
  ('cmnxmxu4n00hd6fhnsbokdfz0', 'feh3', 't3h3-va', DATE '2017-10-03'),
  ('cmng74flx027u04js0txdz096', 'feh3', 't3h3-va', DATE '2019-02-22'),
  ('cmng74jf3028u04jsoh8z9fmg', 'feh3', 't3h3-va', DATE '2019-06-18'),
  ('cmng74kbn029004jssxw55e98', 'feh3', 't3h3-va', DATE '2019-07-09'),
  ('cmng74omt02a604jssxxbpa9q', 'feh3', 't3h3-va', DATE '2020-01-28'),
  ('cmnxmyvhe00mn6fhnwz25cvb9', 'feh3', 't3h3-va', DATE '2021-11-09'),
  -- #3786 Tidewater H3: 8
  ('cmng74cok026w04js1cclmh7q', 'feh3', 'twh3', DATE '2018-12-09'),
  ('cmng74dnc027604js51g8twcq', 'feh3', 'twh3', DATE '2018-12-30'),
  ('cmng74e68027a04jsfxzsf1ub', 'feh3', 'twh3', DATE '2019-01-06'),
  ('cmng74epp027i04jspwieb9ll', 'feh3', 'twh3', DATE '2019-01-27'),
  ('cmng74eqv027k04jsvc8ptsq2', 'feh3', 'twh3', DATE '2019-02-02'),
  ('cmng74fkr027s04js9blc8t8p', 'feh3', 'twh3', DATE '2019-02-16'),
  ('cmng757rx02gk04jsl3bjbg85', 'feh3', 'twh3', DATE '2024-10-26'),
  ('cmng757uv02gq04js1pz1rdom', 'feh3', 'twh3', DATE '2024-11-30'),
  -- #3786 Virginia Beach Full Moon H3: 6
  ('cmnxmxr1v00gv6fhnw0uujxdg', 'feh3', 'vbfmh3', DATE '2017-08-11'),
  ('cmng74btw026o04jspdl2j0ra', 'feh3', 'vbfmh3', DATE '2018-11-23'),
  ('cmng74efw027e04jsb31tcuho', 'feh3', 'vbfmh3', DATE '2019-01-18'),
  ('cmng74fbc027q04jso9zo3v8v', 'feh3', 'vbfmh3', DATE '2019-02-15'),
  ('cmng74h7g028604js54yuyi67', 'feh3', 'vbfmh3', DATE '2019-03-22'),
  ('cmng74ist028k04jsanbb4951', 'feh3', 'vbfmh3', DATE '2019-05-17'),
  -- #3786 HOBO H3: 3
  ('cmng74cu4026y04jsoc20xka3', 'feh3', 'hoboh3', DATE '2018-12-13'),
  ('cmng74d4n027204jsq6skevdz', 'feh3', 'hoboh3', DATE '2018-12-20'),
  ('cmng74l68029a04jsji8x4ezp', 'feh3', 'hoboh3', DATE '2019-09-01'),
  -- #3786 BDSM H3: 2
  ('cmnxmy0g500id6fhnawgwgy7j', 'feh3', 'bdsmh3', DATE '2018-02-19'),
  ('cmnxmy5nt00j56fhnet2zfeei', 'feh3', 'bdsmh3', DATE '2018-06-04'),
  -- #3786 Richmond H3: 1
  ('cmng757lc02g804js7loa1re0', 'feh3', 'rvah3', DATE '2024-09-13'),
  -- #4119 Kimchi H3: 2
  ('cmn0wbjze000l04l2h56npgfm', 'pph4', 'kimchi-h3', DATE '2025-12-27'),
  ('cmti0vazt000r04jj7k3fcjc3', 'pph4', 'kimchi-h3', DATE '2026-09-19'),
  -- #4155 HSWTF H3: 1
  ('cmn0tkka3010e04k4x30ep1jq', 'sh3-wa', 'hswtf-h3', DATE '2020-02-23'),
  -- #3915 Fool Moon H3: 10
  ('cmoxa6byn01sdvfhnx91s1g4s', 'ah3-hi', 'fool-moon-h3', DATE '2019-08-12'),
  ('cmoxa7qyj0223vfhn3w9otfhi', 'ah3-hi', 'fool-moon-h3', DATE '2020-06-05'),
  ('cmox9wp4m0041vfhny1pej7dg', 'h5-hi', 'fool-moon-h3', DATE '2024-07-21'),
  ('cmox9wqtk004bvfhnkerp22hl', 'h5-hi', 'fool-moon-h3', DATE '2024-08-19'),
  ('cmox9wup6004xvfhn2nie5n87', 'h5-hi', 'fool-moon-h3', DATE '2024-10-17'),
  ('cmox9wwpd0059vfhn27w26jiv', 'h5-hi', 'fool-moon-h3', DATE '2024-11-14'),
  ('cmox9x03g005vvfhnsyoak8gz', 'h5-hi', 'fool-moon-h3', DATE '2025-02-12'),
  ('cmox9x1kt0065vfhnz6stihro', 'h5-hi', 'fool-moon-h3', DATE '2025-03-13'),
  ('cmn937vfb000604l52zo7vcb0', 'h5-hi', 'fool-moon-h3', DATE '2025-04-10'),
  ('cmn93830k002a04l5ct3qy03f', 'h5-hi', 'fool-moon-h3', DATE '2025-12-05'),
  -- #3915 Pau Hana Hui: 3
  ('cmn9381av001q04l5joik59nw', 'h5-hi', 'phh-hi', DATE '2025-10-10'),
  ('cmn9381x3002004l5xtgdh3gi', 'h5-hi', 'phh-hi', DATE '2025-11-07'),
  ('cmn9382h0002404l5grnw4slx', 'h5-hi', 'phh-hi', DATE '2025-11-14')
) AS v(event_id, from_code, to_code, run_date)
JOIN "Kennel" src ON src."kennelCode" = v.from_code
JOIN "Kennel" dst ON dst."kennelCode" = v.to_code
JOIN "Event" e ON e.id = v.event_id AND e."kennelId" = src.id AND e.date::date = v.run_date AND e.status = 'CONFIRMED'
WHERE NOT EXISTS (
  SELECT 1 FROM "Event" o WHERE o."kennelId" = dst.id AND o.date = e.date AND o.status = 'CONFIRMED'
);

-- Only one primary kennel per event is allowed, and the old kennel wasn't a co-host.
DELETE FROM "EventKennel" ek USING wave1_move m WHERE ek."eventId" = m.event_id AND ek."kennelId" = m.from_id;

INSERT INTO "EventKennel" ("eventId", "kennelId", "isPrimary")
SELECT event_id, to_id, true FROM wave1_move
ON CONFLICT ("eventId", "kennelId") DO UPDATE SET "isPrimary" = true;

UPDATE "Event" e
SET "kennelId" = m.to_id, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM wave1_move m
WHERE e.id = m.event_id;

-- 2. Second cards of a run its own kennel already lists that day (9) ------------------------------------------
-- #3915: four Fool Moon H3 runs, one Aloha H3 run and one bare "Full Moon H3 Run" whose numbered twin moves above.
-- #3786: Richmond H3's Green Dress runs of 2019 and 2020, and TMFMH3 #232.
UPDATE "Event" e
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmox9vz2s0001vfhnmaevgz0a', 'h5-hi', DATE '2016-03-19'),
  ('cmox9w01i0007vfhnj34f8714', 'h5-hi', DATE '2016-05-23'),
  ('cmox9w0mz000dvfhnq0buv721', 'h5-hi', DATE '2018-08-27'),
  ('cmox9w158000fvfhn5sl0gx2o', 'h5-hi', DATE '2018-09-24'),
  ('cmng74gcr028004js0mvksuvk', 'feh3', DATE '2019-03-09'),
  ('cmox9w1ny000jvfhnvxnpbav9', 'h5-hi', DATE '2019-08-12'),
  ('cmng74pql02ag04jsplq38dxh', 'feh3', DATE '2020-03-14'),
  ('cmng74uu502c004jsj4i4v7tk', 'feh3', DATE '2021-02-26'),
  ('cmn6kilyl001a04les4y3zeg9', 'h5-hi', DATE '2025-06-12')
) AS v(event_id, code, run_date)
JOIN "Kennel" k ON k."kennelCode" = v.code
WHERE e.id = v.event_id AND e."kennelId" = k.id AND e.date::date = v.run_date AND e.status = 'CONFIRMED'
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" a WHERE a."eventId" = e.id);

-- 3. Days without a run ------------------------------------------------------------------------------------
-- #3097: W3H3 doesn't run on the first Wednesday of the month (15: 12 past, 3 upcoming). Schedule-only rows.
UPDATE "Event" e
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId" AND k."kennelCode" = 'w3h3-ga' AND e.status = 'CONFIRMED'
  AND EXTRACT(DOW FROM e.date) = 3 AND EXTRACT(DAY FROM e.date) <= 7
  AND e.date BETWEEN '2026-01-01' AND '2027-12-31'
  AND EXISTS (SELECT 1 FROM "RawEvent" r WHERE r."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "RawEvent" r WHERE r."eventId" = e.id AND r."sourceId" <> 'cmmgfh6pq006aunm97ml2qm5c')
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" a WHERE a."eventId" = e.id);

-- #4145: entries titled "No Hash Today" (New Orleans) and "No trail" (Isca, March and April 2020) (4)
UPDATE "Event" e
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmnf114c9014m07kzh9za3m8x', 'No Hash Today'),
  ('cmnf117gq015g07kzvh0ccons', 'No Hash Today'),
  ('cmss295ng008p04jszwqebv1q', 'No trail'),
  ('cmss295od008r04jskyjca39o', 'No trail')
) AS v(event_id, title)
WHERE e.id = v.event_id AND e.title = v.title AND e.status = 'CONFIRMED'
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" a WHERE a."eventId" = e.id);

-- 4. Wrong numbers -------------------------------------------------------------------------------------------
-- #3914: the calendar's title has a typing error. Its own text, and the runs before and after, say #2330 (1).
UPDATE "Event"
SET "runNumber" = 2330, title = 'H5 Hash Run#2330 - Ala Puumalu Community Park', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmwl4c77o003q08l1m2jbemah' AND "runNumber" = 2339
  AND title = 'H5 Hash Run#2339 - Ala Puumalu Community Park';

-- #3786: #55 and #11 are the numbers of two neighbours without a page here, not Fort Eustis's (2).
UPDATE "Event" e
SET "runNumber" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES ('cmnxmxy7i00hz6fhnzuel4nc1', 55), ('cmnxmz02e00n56fhna2592ers', 11)) AS v(event_id, run_number)
WHERE e.id = v.event_id AND e."runNumber" = v.run_number;

-- 5. Key West (#4092): old start times on four cards that all-day entries now fill (4) ----------------------------
-- Three are cancelled, one is the weekly entry of a day the campout took over. A scrape reuses the card of the same day,
-- and an entry without a time keeps the time already there: "Fantasy Fest" would start at 17:30.
UPDATE "Event" e
SET "startTime" = NULL, "dateUtc" = e.date, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmmgfkqxw006a04l57jwwd83t', DATE '2026-01-16', '17:30'),
  ('cmp2cc7wt001104jruo5vboiy', DATE '2026-09-02', '01:00'),
  ('cmonc7sb7001l04jysywevan4', DATE '2026-10-16', '17:30'),
  ('cmonc7tg3003204jyquj74b6r', DATE '2027-04-16', '17:30')
) AS v(event_id, run_date, start_time)
WHERE e.id = v.event_id AND e.date::date = v.run_date AND e."startTime" = v.start_time;

-- 6. HSWTF #120, 14 February 2016 (#4155) ---------------------------------------------------------------------
-- In the calendar, never imported: no pattern read "HS!WTF?". Built from the entry with the adapter and merge code.
-- Joined to the source: a database seeded on its own has the kennel under another source id, and gets nothing here.
WITH v AS (
  SELECT '{"date": "2016-02-14", "title": "HS!WTF? #120 (Valentines Day Hash)", "latitude": 47.65959, "location": "47.659590, -122.757684", "longitude": -122.757684, "runNumber": 120, "sourceUrl": "https://www.google.com/calendar/event?eid=bTNja2ppNm0xZG1tZDg2NWJnbWNxbDhtN28gOGQ2NW9tN2xyZHE1Mzhrc3FlZG5oMm42NDhAZw", "kennelTags": ["hswtf-h3"], "description": "Love is in the air! Hashy Valentines!\nRoses are red,\nBeer is cold,\nThe trail''s really muddy,\nand you will be too!\n\nDetrails:\nParking is going to be tight so Carpooling (snuggle up close to that special someone..) is Highly recomended. Parking will be on the side of Anderson Hill road and Wade Road. Feel free to get busy on trail in all the shiggyliciousness, just make sure you don''t get prickers on/in your junk.\n\nWhat to Bring:\n- $7\n- Roses\n- Dry bag\n- Shiggy stick\n- Dry bag\n- Poetry\n- New shoes\n- Cranium Lamp\n- Dry bag\n- Virgins\n- Valentines\n- Bad Decisions\n\nhttp://www.facebook.com/events/1694012437481413/", "locationUrl": "https://www.google.com/maps/search/?api=1&query=47.659590%2C%20-122.757684"}'::jsonb AS raw
), ev AS (
  INSERT INTO "Event" (
    id, "kennelId", date, "dateUtc", timezone, "runNumber", title, description, "locationAddress", latitude, longitude,
    "sourceUrl", "trustLevel", status, "isCanonical", "createdAt", "updatedAt"
  )
  SELECT 'ev_wave1_hswtf_120', k.id, TIMESTAMP '2016-02-14 12:00:00', TIMESTAMP '2016-02-14 12:00:00', 'America/Los_Angeles',
    120, raw->>'title', raw->>'description', raw->>'locationUrl', (raw->>'latitude')::float8, (raw->>'longitude')::float8,
    raw->>'sourceUrl', 7, 'CONFIRMED', true, NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
  FROM v JOIN "Kennel" k ON k."kennelCode" = 'hswtf-h3'
  JOIN "Source" s ON s.id = 'cmn0t6067001jkym979ej6vnr'
  WHERE NOT EXISTS (SELECT 1 FROM "Event" o WHERE o."kennelId" = k.id AND o.date = TIMESTAMP '2016-02-14 12:00:00')
  RETURNING id, "kennelId"
), ek AS (
  INSERT INTO "EventKennel" ("eventId", "kennelId", "isPrimary") SELECT id, "kennelId", true FROM ev
)
INSERT INTO "RawEvent" (id, "sourceId", "rawData", fingerprint, "scrapedAt", processed, "eventId")
SELECT 'raw_wave1_hswtf_120', 'cmn0t6067001jkym979ej6vnr', v.raw,
  '51ee75ff8fe4a4ddbcc214ab629798e3871577a2af81f497b55283ab4d86db52', NOW() AT TIME ZONE 'UTC', true, ev.id
FROM ev, v
ON CONFLICT ("sourceId", fingerprint) DO NOTHING;

-- 7. Three personal entries on Fort Eustis's calendar (#3787) ----------------------------------------------------
-- Deleted, not cancelled: a cancelled event still shows its title. The settings migration blocks their calendar ids.
CREATE TEMP TABLE wave1_personal ON COMMIT DROP AS
SELECT e.id
FROM (VALUES
  ('cmng750v002e604jsxu8yqqkz', DATE '2022-05-26'),
  ('cmng7517o02ec04jskeg2uyu9', DATE '2022-06-12'),
  ('cmng751h002ee04jszgj212fc', DATE '2022-06-12')
) AS c(id, event_date)
JOIN "Event" e ON e.id = c.id AND e.date::date = c.event_date AND e.status = 'CONFIRMED'
JOIN "Kennel" k ON k.id = e."kennelId" AND k."kennelCode" = 'feh3'
WHERE EXISTS (SELECT 1 FROM "RawEvent" r WHERE r."eventId" = c.id AND r."sourceId" = 'cmmse556u001uvkm9ejfaanm5')
  AND NOT EXISTS (SELECT 1 FROM "RawEvent" r WHERE r."eventId" = c.id AND r."sourceId" <> 'cmmse556u001uvkm9ejfaanm5')
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = c.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = c.id)
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = c.id)
  AND NOT EXISTS (SELECT 1 FROM "Event" ch WHERE ch."parentEventId" = c.id);

DELETE FROM "RawEvent" WHERE "eventId" IN (SELECT id FROM wave1_personal);
-- EventKennel and EventLink cascade on Event delete.
DELETE FROM "Event" WHERE id IN (SELECT id FROM wave1_personal);

COMMIT;
