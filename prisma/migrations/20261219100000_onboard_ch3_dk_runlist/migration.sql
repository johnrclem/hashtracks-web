-- Add the CH3 (Copenhagen) website Runlist as a second source for ch3-dk (#3303), correct run
-- numbers the calendar got wrong, and clear the run numbers of six lockdown "circle" posts.
--
-- 1-2. Source "Copenhagen H3 Runlist" (https://ch3.dk/?Runlist), trust 6, below the calendar's 7:
--      it fills blanks only (mostly hares) and adds CH3 runs the calendar skipped. Mirrors
--      prisma/seed-data/sources.ts.
-- 3.   24 run-number corrections. On these dates the calendar title carries a number that doesn't
--      fit the runs before and after it, and the kennel's Runlist has the one that does
--      (2023-10-14 "CH3 #2751" sits between #2570 and #2572). 22 of the 24 events have no run
--      number in prod (they are older than the calendar's 365-day window, so they never got one);
--      this sets the number and fixes it in the title. Each row is guarded on its event id, its
--      current title and its current run number. All dates are older than the calendar's scrape
--      window, so a re-scrape can't write the old numbers back.
--      2026-12-26 (calendar "CH3 2679", Runlist #2769, the case in #3303) is already #2769 in
--      prod and is left out.
-- 4.   March-April 2021: the calendar stored the Friday "Circle for CH3 #N" posts as runs
--      #2416-#2421. The trails were the Saturdays before, which the history backfill adds with
--      those numbers. Clear the circle posts' numbers so each number belongs to one run.
-- 5.   2021-08-14 "Summerhouse weekend": migration 20261213200000 set it to #2441 from the calendar
--      title. The kennel's Runlist has #2440 that Saturday and #2441 on Monday 2021-08-16, which the
--      history backfill adds. Owner's call (2026-12-20): follow the Runlist, so this is #2440.
-- 6.   Start times: the Runlist and the kennel's Meetup say 14:30 for 2026-10-31, 11-07 and 11-14;
--      the calendar says 14:00. Owner's call (2026-12-20): follow the Runlist. Copenhagen is on
--      CET (UTC+1) on all three dates, so 14:30 local is 13:30 UTC. Each row is guarded on the
--      kennel, the date, the stored 14:00 and there being one ch3-dk event that day. As in step 3,
--      an unchanged calendar entry keeps its fingerprint, so a plain re-scrape leaves these alone;
--      an edit to one of those calendar entries would write 14:00 back. 2026-10-24 has no third
--      source and is left as it is.
--
-- DATA-ONLY. Every statement is guarded on the values it replaces, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Source.
INSERT INTO "Source" (
  id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays",
  enabled, "healthStatus", "createdAt", "updatedAt"
)
VALUES (
  'src_ch3_dk_runlist', 'Copenhagen H3 Runlist', 'https://ch3.dk/?Runlist',
  'HTML_SCRAPER'::"SourceType", '{"upcomingOnly":true}'::jsonb,
  6, 'daily', 365, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

-- 2. SourceKennel link (merge pipeline source-kennel guard).
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_ch3_dk_runlist', s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'Copenhagen H3 Runlist' AND s.type = 'HTML_SCRAPER'::"SourceType"
  AND k."kennelCode" = 'ch3-dk'
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

-- 3. Run-number corrections (id, date, stored run, stored title, run, title).
UPDATE "Event" e
SET "runNumber" = t.run, title = t.title, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    ('cmof68nyv0057fdhns6u31x4v', DATE '2013-09-28', NULL::int, 'CH3 1970 - Holte St - Copenhagen Invasion by Oslo - Biggles & Loping Scrotum', 1971, 'CH3 1971 - Holte St - Copenhagen Invasion by Oslo - Biggles & Loping Scrotum'),
    ('cmof68p4t005ffdhnasxdoo6l', DATE '2013-10-19', NULL::int, 'CH3 1974 - Nivå station - Mr Petit', 1975, 'CH3 1975 - Nivå station - Mr Petit'),
    ('cmof6a1az00fdfdhnurxxj27t', DATE '2016-02-27', NULL::int, 'CH3 2118 - Fuglevad St - Codpiece', 2119, 'CH3 2119 - Fuglevad St - Codpiece'),
    ('cmof6aeyj00iffdhnszsimi16', DATE '2016-09-26', NULL::int, 'CH3 2158 - Jægersborg St - Stains the Sheets & Just Grace', 2157, 'CH3 2157 - Jægersborg St - Stains the Sheets & Just Grace'),
    ('cmof6aknr00jpfdhnusi300a6', DATE '2016-12-24', NULL::int, 'CH3 2170 Christmas Day Run - Kongens Nytorv - Old Bailey', 2171, 'CH3 2171 Christmas Day Run - Kongens Nytorv - Old Bailey'),
    ('cmof6ehqu01dffdhn150fmfz6', DATE '2022-09-26', NULL::int, 'CH3 2501 - Mr Petit & Just Dutch', 2508, 'CH3 2508 - Mr Petit & Just Dutch'),
    ('cmof6elux01ebfdhnispwdvfd', DATE '2022-12-03', NULL::int, 'CH3 2520 - Codpiece', 2518, 'CH3 2518 - Codpiece'),
    ('cmof6emsa01ejfdhn36x3h5ou', DATE '2022-12-10', NULL::int, 'CH3 2518 - Traditional Xmas Run - Godmother & Old Bailey', 2519, 'CH3 2519 - Traditional Xmas Run - Godmother & Old Bailey'),
    ('cmof6f3it01i7fdhnuiruwt3b', DATE '2023-08-28', NULL::int, 'CH3 2561 - Chemical Attraction', 2563, 'CH3 2563 - Chemical Attraction'),
    ('cmof6f4vn01ihfdhnvhdvraft', DATE '2023-09-11', NULL::int, 'CH3 2365 - Biggles', 2565, 'CH3 2565 - Biggles'),
    ('cmof6f5lk01infdhnsfsn7sak', DATE '2023-09-18', NULL::int, 'CH3 2561 - Against Nature', 2567, 'CH3 2567 - Against Nature'),
    ('cmof6f72701izfdhn0tj7bhpn', DATE '2023-10-07', NULL::int, 'CH3 2569 - Chemical Atraction', 2570, 'CH3 2570 - Chemical Atraction'),
    ('cmof6f7pr01j5fdhno9o1gcm3', DATE '2023-10-14', 2751, 'CH3 #2751 - Frisky Business & LSM', 2571, 'CH3 #2571 - Frisky Business & LSM'),
    ('cmof6fhkl01l7fdhnifb6lop9', DATE '2024-02-17', NULL::int, 'CH3 2598 - Moneypenny & Alligator', 2595, 'CH3 2595 - Moneypenny & Alligator'),
    ('cmof6fi9401lbfdhn9uj99tt1', DATE '2024-02-24', NULL::int, 'CH3 2569 - 9Balls', 2596, 'CH3 2596 - 9Balls'),
    ('cmof6fii001ldfdhn1af9hamd', DATE '2024-03-02', NULL::int, 'CH3 2579 - Melon & Oh My Dog', 2597, 'CH3 2597 - Melon & Oh My Dog'),
    ('cmof6fp8f01mvfdhn4fnia66w', DATE '2024-06-03', NULL::int, 'CH3 2614 Birkerød Station parking lot - Captain Shitshow', 2615, 'CH3 2615 Birkerød Station parking lot - Captain Shitshow'),
    ('cmof6fpyg01n1fdhn791r4hr3', DATE '2024-06-10', NULL::int, 'CH3 2615 Emdrup St - Just Jenni, Chemical Attraction', 2616, 'CH3 2616 Emdrup St - Just Jenni, Chemical Attraction'),
    ('cmof6fq5v01n3fdhnb2h5womc', DATE '2024-06-17', NULL::int, 'CH3 2616 Nærum Station - Little John', 2617, 'CH3 2617 Nærum Station - Little John'),
    ('cmof6fqso01n7fdhnuufyylr9', DATE '2024-06-24', NULL::int, 'CH3 2617 Mozarts Plads Metro St - Foxpox', 2618, 'CH3 2618 Mozarts Plads Metro St - Foxpox'),
    ('cmof6fr0601n9fdhngifwj4nl', DATE '2024-07-01', NULL::int, 'CH3 2618 Bagsværd St - Fanny Chill, Stand Up Bob', 2619, 'CH3 2619 Bagsværd St - Fanny Chill, Stand Up Bob'),
    ('cmof6fsxg01npfdhnrx4kgq1u', DATE '2024-08-03', 2623, 'CH3 #2623 - Tour de Jylling - Just Finn, Spotty', 2624, 'CH3 #2624 - Tour de Jylling - Just Finn, Spotty'),
    ('cmof6fz6l01p5fdhnpjjk5mph', DATE '2024-11-16', NULL::int, 'CH3 2600 - Taastrup St, Steaming Cougar Bait', 2640, 'CH3 2640 - Taastrup St, Steaming Cougar Bait'),
    ('cmof6fzdo01p7fdhnknmovgbm', DATE '2024-11-23', NULL::int, 'CH3 2614 - Vestamager Naturcenter - Just Marysia & Calapso', 2641, 'CH3 2641 - Vestamager Naturcenter - Just Marysia & Calapso')
) AS t(id, date, stored_run, stored_title, run, title)
WHERE e.id = t.id
  AND e.date::date = t.date
  AND e.title = t.stored_title
  AND e."runNumber" IS NOT DISTINCT FROM t.stored_run;

-- 4. Circle posts (id, date, stored run, stored title).
UPDATE "Event" e
SET "runNumber" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    ('cmof6dhpe015rfdhnlidyczsp', DATE '2021-03-19', 2416, 'Circle for CH3 #2416 - Love is a Battlefield'),
    ('cmof6dhuf015tfdhnict9uca6', DATE '2021-03-26', 2417, 'Circle for CH3 #2417'),
    ('cmof6dhzg015vfdhn1626qoou', DATE '2021-04-02', 2418, 'Circle for CH3 #2418'),
    ('cmof6di45015xfdhnsm6i1kns', DATE '2021-04-09', 2419, 'Circle for CH3 #2419'),
    ('cmof6dio40163fdhnfm6nif2c', DATE '2021-04-16', 2420, 'Circle for CH3 #2420'),
    ('cmof6disv0165fdhncu2fsvd6', DATE '2021-04-23', 2421, 'Circle for CH3 #2421')
) AS t(id, date, stored_run, stored_title)
WHERE e.id = t.id
  AND e.date::date = t.date
  AND e.title = t.stored_title
  AND e."runNumber" = t.stored_run;

-- 5. #2441 -> #2440 on 2021-08-14 (id, date and the value migration 20261213200000 set).
UPDATE "Event"
SET "runNumber" = 2440, title = replace(title, 'run 2441', 'run 2440'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmof6dpmd017nfdhnnu6fpo1q'
  AND date::date = DATE '2021-08-14'
  AND "runNumber" = 2441;

-- 6. Start times 14:00 -> 14:30 (date, dateUtc for 14:30 CET).
UPDATE "Event" e
SET "startTime" = '14:30', "dateUtc" = t.date_utc, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k,
  (VALUES
    (DATE '2026-10-31', TIMESTAMP '2026-10-31 13:30:00'),
    (DATE '2026-11-07', TIMESTAMP '2026-11-07 13:30:00'),
    (DATE '2026-11-14', TIMESTAMP '2026-11-14 13:30:00')
  ) AS t(date, date_utc)
WHERE k."kennelCode" = 'ch3-dk'
  AND e."kennelId" = k.id
  AND e.date::date = t.date
  AND e."startTime" = '14:00'
  AND NOT EXISTS (
    SELECT 1 FROM "Event" o
    WHERE o."kennelId" = k.id AND o.date::date = t.date AND o.id <> e.id
  );

COMMIT;
