-- WS1 follow-up (2026-12-13): six event rows found while checking #3539 and #3540 in prod.
--
-- 1. City of Exeter: four "Warren Car Park" runs are pinned at Noss Mayo near Plymouth, 59 km away.
--    The name alone geocodes there. The kennel uses The Warren Car Park on the B3180, Woodbury
--    Common: the calendar entries for the 2020 and 2024 runs link to it, and the kennel's other
--    "Warren Car Park, Woodbury Common" runs already have this pin.
--    The 2015 and 2019 recaps place those runs there too (Otter Valley visitors; the Bicton Blister
--    race and Peter's Pool). The kennel writes "Dawlish Warren" when it means that one.
-- 2. City of Exeter #1261 (2026-05-31):
--    * The pin was cleared when the calendar's venue text replaced the blog's on 2026-12-11. Its
--      map link is Joney's Cross Car Park, where the kennel's other Joney's Cross runs are pinned.
--      A scrape keeps the pin while the venue text and link are unchanged.
--    * Hares: the calendar description says "Pearl and Butcombe". The calendar title and the
--      kennel's recap both say "Pearl and Hansel", and the recap describes the trail Hansel laid.
-- 3. Copenhagen CH3 (2021-08-14): the calendar title "Summerhouse weekend (run 2441)" was read as
--    a hare. It is the run number: #2439 was on 9 August and #2442 on 23 August.
--
-- DATA-ONLY. Every statement is guarded on the values it replaces, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Warren Car Park pins
UPDATE "Event"
SET latitude = 50.6852212, longitude = -3.3587685, "locationCity" = 'Colaton Raleigh, England',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN (
    'cmxdg2rlq00cv4fhnqftwvlm6', -- 2015-09-13
    'cmxdg3rb300mz4fhnx6io9uuf', -- 2019-11-24, #962
    'cmw50um2l0005dohnj39ltkxf', -- 2020-10-18, #986
    'cmw50vjto006pdohnd0nqg8pu'  -- 2024-09-15, #1172
  )
  AND "locationName" = 'Warren Car Park'
  AND "locationCity" = 'Noss Mayo, England';

-- 2. Joney's Cross, #1261
UPDATE "Event"
SET latitude = 50.6995677, longitude = -3.3367736, "locationCity" = 'Stoneyford, England',
    "haresText" = 'Pearl and Hansel', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmw4do78w004i07jxr2slf9bj'
  AND "locationName" = 'Joney''s Cross A3052 Woodbury Common'
  AND latitude IS NULL
  AND "haresText" = 'Pearl and Butcombe';

-- 3. Copenhagen CH3 #2441
UPDATE "Event"
SET "runNumber" = 2441, "haresText" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmof6dpmd017nfdhnnu6fpo1q'
  AND "haresText" = 'run 2441'
  AND "runNumber" IS NULL;

COMMIT;
