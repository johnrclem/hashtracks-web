-- SFH3: end times, run names and descriptions from the run pages (2026-11-30).
-- Refs #3130 #3131 #3132 #3133 #3119.
--
-- The hareline (trust 9) owns SFH3 runs, and the iCal feed (trust 8) only fills empty
-- fields. Forward fixes are in the SFH3 run-page parser and merge; this repairs stored rows.
-- 1. The iCal feed's DTEND is always DTSTART + 3h, a generator default: run pages give only
--    a start time. It went stale when Agnews moved from 17:00 to 18:30 (#3131: #1527 and
--    #1528 still end at 20:00). The source ignores it from now on, and the end times it
--    alone supplied are cleared. East Bay runs whose own feed gives an end time keep it.
-- 2. Agnews #1528 was named on its run page after it happened (#3130).
-- 3. 26.2H3 #7's stored description is only the Comment; the run page also has hares,
--    directions, prelube and on-after, and a $10 cost (#3119). Upcoming runs (#1529,
--    #1530) refresh from the page on the next hareline scrape (#3132, #3133).
-- Every statement is guarded by the value it replaces, so a re-run is a no-op.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. SFH3 MultiHash iCal Feed: ignore DTEND.
UPDATE "Source"
SET config = config || '{"ignoreEndTime": true}'::jsonb, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmlrjz08k002dp9m936fal0nw'
  AND name = 'SFH3 MultiHash iCal Feed'
  AND config->'ignoreEndTime' IS NULL;

WITH ical AS (
  SELECT id FROM "Source" WHERE id = 'cmlrjz08k002dp9m936fal0nw' AND name = 'SFH3 MultiHash iCal Feed'
)
UPDATE "Event" AS e
SET "endTime" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM ical
WHERE e."endTime" IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM "RawEvent" r
    WHERE r."eventId" = e.id
      AND r."sourceId" = ical.id
      AND r."rawData"->>'endTime' = e."endTime"
  )
  AND NOT EXISTS (
    SELECT 1 FROM "RawEvent" r
    WHERE r."eventId" = e.id
      AND r."sourceId" <> ical.id
      AND r."rawData"->>'endTime' IS NOT NULL
  );

-- 2. Agnews #1528 (2026-11-19).
UPDATE "Event"
SET title = '🧪🌧️ HASH HYDROLOGY FIELD STUDY 🌧️🍺', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cms94pp3c000r04l2fc3ak8ij'
  AND title = 'Agnews Run #1528';

-- 3. 26.2H3 #7 (2026-09-12).
UPDATE "Event"
SET description = E'Hares: Lost in Fourskin, Who''s Your Daddy, 30-Grit\n\n'
    || E'Directions: NEW INFORMATION: the wee folk that prefer the half-serving of this event, '
    || E'please make your way to the end of the N-Judah line, and await further instructions. '
    || E'Beer will be provided. Do not expect service until 1pm. Bring your courage. '
    || E'And get your living trust notarized.\n\n'
    || E'Prelube: No.\n\n'
    || E'On On On: Pier 23\n\n'
    || E'Comment: You do not want to miss this event. A guaranteed life-changing experience.',
  cost = '$10',
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmrz4mugz000u04l5xhj71av2'
  AND description = 'Comment: You do not want to miss this event. A guaranteed life-changing experience.'
  AND cost IS NULL;

COMMIT;
