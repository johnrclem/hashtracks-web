-- Correct past rows whose source no longer lists them, so the fixed adapters can't reach them.
-- Refs #3649 #3651 #3652 (Edinburgh H3), #3487 #3488 #3490 (EFMH3), #3675 (F3H3), #3692 #3694 (EWH3).
--
-- DATA-ONLY. Every statement is guarded on the values it replaces, so a re-run changes nothing.
-- The Edinburgh and EFMH3 events have no attendance or hare links (checked 2026-12-15).
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Edinburgh H3 #2339 and #2340: the parser lost the day and stored both on 1 December.
--    The kennel lists 6 December for #2339 (Harrier Central) and "13th December 2026" for #2340.
--    London is on UTC in December, so dateUtc is the start time itself. Expected: 2 rows.
UPDATE "Event" e
SET date = v.new_date, "dateUtc" = v.new_utc, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmwjow2zc000m07jqw5xghf4e', 2339, '11:00', TIMESTAMP '2026-12-06 12:00:00', TIMESTAMP '2026-12-06 11:00:00'),
  ('cmwjow39t000o07jq1jbvyivk', 2340, '12:30', TIMESTAMP '2026-12-13 12:00:00', TIMESTAMP '2026-12-13 12:30:00')
) AS v(id, run, start, new_date, new_utc)
WHERE e.id = v.id
  AND e."runNumber" = v.run
  AND e."startTime" = v.start
  AND e.date = TIMESTAMP '2026-12-01 12:00:00'
  AND e."adminAuditLog" IS NULL;

-- 2. EFMH3 #354 on 2026-01-22: the source typed last year's number for 22 January 2027. The fixed
--    adapter created the real run on 2027-01-22; this copy never happened. Expected: 1 row.
UPDATE "Event" e
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE e.id = 'cmwdsqweb000w08l6kq571l9w'
  AND e."runNumber" = 354
  AND e.date = TIMESTAMP '2026-01-22 12:00:00'
  AND e.status = 'CONFIRMED'
  AND e."adminAuditLog" IS NULL
  AND EXISTS (
    SELECT 1 FROM "Event" n
    WHERE n."kennelId" = e."kennelId" AND n."runNumber" = 354
      AND n.date = TIMESTAMP '2027-01-22 12:00:00' AND n.status = 'CONFIRMED');

-- 3. EFMH3 titles that start with the minutes of the start time ("00pm: Full Moon Run 353").
--    Expected: 3 rows.
UPDATE "Event" e
SET title = v.good, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmwdsqweb000w08l6kq571l9w', '00pm: Full Moon Run 354', 'Full Moon Run 354'),
  ('cmtlrx334001c04i95ba0mnlz', '00pm: Full Moon Run 353', 'Full Moon Run 353'),
  ('cmrmbwbrs001a04jovlm6ezxv', '30pm: Eclipse Run #22 & Full Moon Run 352', 'Eclipse Run #22 & Full Moon Run 352')
) AS v(id, bad, good)
WHERE e.id = v.id AND e.title = v.bad;

-- 4. EFMH3's "whover steps up" asks for a hare; it is not one. Expected: 2 rows.
UPDATE "Event" e
SET "haresText" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE e.id IN ('cmwdsqweb000w08l6kq571l9w', 'cmtlrx334001c04i95ba0mnlz')
  AND e."haresText" = 'whover steps up';

-- 5. F3H3 hares that lost the line break between them. Expected: 7 rows.
UPDATE "Event" e
SET "haresText" = v.good, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmoajdtca000404lddtagk0wa', 'Grand CanyonVagina Monitor', 'Grand Canyon, Vagina Monitor'),
  ('cmpn2ar18002z04lbfqg4g7wh', 'CrusaderJelly MOuth', 'Crusader, Jelly MOuth'),
  ('cmqr2m3fs000i04l58kr3tlwm', 'Vagina MonitorFaceballs', 'Vagina Monitor, Faceballs'),
  ('cmqo7qesf001l04jpooeaukzp', 'Hungry ManguriJust Sanjay', 'Hungry Manguri, Just Sanjay'),
  ('cmvjyw4pa000l04letyfd7tk3', 'CrusaderJelly MOuth', 'Crusader, Jelly MOuth'),
  ('cmwlh879h003v08jqkfpbvddr', 'CrusaderJelly MOuth', 'Crusader, Jelly MOuth'),
  ('cmw1468rb000p04jhzauzmrbv', 'Hello PussyManko Slurper Jr.', 'Hello Pussy, Manko Slurper Jr.')
) AS v(id, bad, good)
WHERE e.id = v.id AND e."haresText" = v.bad;

-- 6. F3H3 venues: a space between the English name and the Japanese one on the line below it
--    ("Meiji Park明治公園"), as the fixed adapter writes them. Expected: 19 rows.
UPDATE "Event" e
SET "locationName" = regexp_replace(e."locationName", '([A-Za-z])([ぁ-んァ-ヶ一-龥])', '\1 \2'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId" AND k."kennelCode" = 'f3h3'
  AND e.date < TIMESTAMP '2026-12-15 12:00:00'
  AND e."locationName" ~ '[A-Za-z][ぁ-んァ-ヶ一-龥]';

-- 7. F3H3 descriptions: the same space in the "Station:" line, and the line breaks after the first
--    note ("...Summer Tsukiji Run!Hibiya Line", "Hash Cash 1000円Oedo Line"). Expected: 16 rows.
UPDATE "Event" e
SET description = regexp_replace(
      regexp_replace(e.description, '^(Station: [A-Za-z -]+)([ぁ-んァ-ヶ一-龥])', '\1 \2'),
      '(!|円|店付近)([A-Z])', E'\\1\n\\2', 'g'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId" AND k."kennelCode" = 'f3h3'
  AND e.date < TIMESTAMP '2026-12-15 12:00:00'
  AND (e.description ~ '^Station: [A-Za-z -]+[ぁ-んァ-ヶ一-龥]' OR e.description ~ '(!|円|店付近)[A-Z]');

-- 8. Edinburgh H3: a zero-width space hid the "ON INN:" label, so the on-after venue sat at the end
--    of the directions. Split there and drop the invisible characters. Expected: 4 rows.
UPDATE "Event" e
SET "onAfter" = btrim(split_part(e.description, U&'\200B ON INN: ', 2), U&' \200B'),
    description = btrim(split_part(e.description, U&'\200B ON INN: ', 1), U&' \200B'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE e.id IN (
    'cmvbe8hn4000a04jkod3nvmx4',  -- #2335
    'cmvpon22r000c04l2rogqa47g',  -- #2337
    'cmw9osxaw002c08jn0xry7ah9',  -- #2338
    'cmwjow39t000o07jq1jbvyivk')  -- #2340
  AND e."onAfter" IS NULL
  AND e.description LIKE U&'%\200B ON INN: %';

-- 9. #2339: the same, but its text also holds the price and the sign-up form, which stay in the
--    description on a line of their own. Expected: 1 row.
UPDATE "Event" e
SET "onAfter" = 'The Everest Nepalese and Indian Restaurant',
    description = replace(e.description, U&' \200B ON INN: ', E'\nON INN: '),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE e.id = 'cmwjow2zc000m07jqw5xghf4e'
  AND e."onAfter" IS NULL
  AND e.description LIKE U&'%\200B ON INN: The Everest Nepalese and Indian Restaurant - %';

-- 10. #2340's name, from the hareline heading "Run No. 2340 - The Christmas Crapper (SCRAN)".
--     Expected: 1 row.
UPDATE "Event" e
SET title = 'The Christmas Crapper (SCRAN)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE e.id = 'cmwjow39t000o07jq1jbvyivk' AND e.title = 'Edinburgh H3 #2340';

-- 11. EWH3, 17 April 2025: "Yellow" is the metro line from the calendar title. The hares are those in
--     Trail News #1464, which is too old for the scraper to reach. Expected: 1 row.
UPDATE "Event" e
SET "haresText" = 'Ha-Cum-On My Tatas, Pussy has Defects (PhD), and Close Encounters of the Turd Kind',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE e.id = 'cmlrh0eoy000k04jxlbidvcsr' AND e."haresText" = 'Yellow';

-- 12. EWH3, 30 July 2026: the blog post is numbered #1355 by mistake, so the scraper ignores it. Hash
--     Rego lists "EWH3 #1529", between #1528 (23 July) and #1530 (6 August). Expected: 1 row.
UPDATE "Event" e
SET "runNumber" = 1529, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE e.id = 'cmlrh0fvf004a04jxnhdp7glw'
  AND e.date = TIMESTAMP '2026-07-30 12:00:00'
  AND e."runNumber" IS NULL
  AND e."adminAuditLog" IS NULL;

COMMIT;
