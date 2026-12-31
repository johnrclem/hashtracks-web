-- The runs of 31 December to 3 January. Refs #4360, #4362, #4363, #4364, #4366.
--
-- DATA-ONLY. Settings mirror prisma/seed-data/sources.ts. Every row is guarded on its old value, so
-- running it twice changes nothing more.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. RS2H3 sheet (#4362, #4363): read the coming run from the first tab. 1 row.
UPDATE "Source"
SET config = config || '{"nextRunCell": true}'::jsonb, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmnufw52o0020kfhn7mvxyr40' AND NOT config ? 'nextRunCell';

-- 2. Aloha H3 calendar (#4366): hares named in a sentence. 1 row.
UPDATE "Source"
SET config = config || $cfg${"proseHarePatterns": ["\\b[Yy]our (?:[A-Z]+ )?[Hh]ares?,? ([A-Z][^.!?,\\n]{1,70}?),? (?:has|have|will)\\b"]}$cfg$::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn6k231a000lggm9uwrx814b' AND NOT config ? 'proseHarePatterns';

-- 3. Stuttgart calendar (#4360): "Raiba anrufen" is a reminder to call the bank. 1 row.
UPDATE "Source"
SET config = config || $cfg${"skipPatterns": ["\\banrufen\\b"]}$cfg$::jsonb, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn65fvew001qmfm9cpeekxau' AND NOT config ? 'skipPatterns';

-- 4. That reminder, and SFH3 #2338 (#4364), which sfh3.com has deleted from its page and calendar. 2 rows.
UPDATE "Event"
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE status = 'CONFIRMED'
  AND ((id = 'cmyame7lq000807lezqu9674h' AND title = 'Raiba anrufen')
    OR (id = 'cmx3murkt000408k12u0i7cje' AND "runNumber" = 2338));

-- 5. RS2H3's runs since May. Each was cancelled a week ahead, when the sheet moved it to "Next run".
--    Marked as listed after their day, so that no later scrape cancels them again. 35 rows.
UPDATE "Event" e
SET status = 'CONFIRMED', "listedAfterDayAt" = e.date + INTERVAL '1 day', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId" AND k."kennelCode" = 'rs2h3'
  AND e.status = 'CANCELLED' AND e."adminCancelledAt" IS NULL
  AND e.date >= '2026-05-07' AND e.date < '2027-01-01'
  AND e."runNumber" BETWEEN 2827 AND 2862
  AND NOT EXISTS (
    SELECT 1 FROM "Event" o
    WHERE o."kennelId" = e."kennelId" AND o.id <> e.id AND o.status = 'CONFIRMED'
      AND (o.date = e.date OR o."runNumber" = e."runNumber"));

COMMIT;
