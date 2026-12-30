-- Larryville H3 (#4279, #4280, #4281): read the hares the calendar names in a sentence, and stop
-- listing committee meetings and private parties as runs.
-- The settings are the same as in prisma/seed-data/sources.ts and use options that are already live.
-- Guarded on the old values and on fixed ids, so a second run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. The source's settings. The next scrape fills in the hares. 1 row.
UPDATE "Source"
SET config = config || $cfg${
  "skipPatterns": [
    "^KCH3\\b",
    "^(?:LH3 )?Misman"
  ],
  "silentlySkipPatterns": [
    {
      "pattern": "\\bprivate(?:-ish)? (?:event|party)\\b",
      "field": "description",
      "unlessHashSignal": true
    }
  ],
  "proseHarePatterns": [
    "\\b[Jj]oin (?:your [a-z -]{0,25}hares?,? +)?(?!The |Larryville|Us\\b)([A-Z][^.!?\\n]{1,80}?),? (?:for the|and an undetermined)\\b",
    "\\bwith hares ([A-Z][^.!?\\n]{1,80}?),? for the\\b"
  ]
}$cfg$::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmnfk6q1p000twnhniaz5ib5f'
  AND config->'skipPatterns' = $old$["^KCH3\\b"]$old$::jsonb
  AND NOT config ? 'proseHarePatterns' AND NOT config ? 'silentlySkipPatterns';

-- 2. Secret Satan (#4281): the address came from an earlier calendar entry for the party. The entry
--    listed now has none and calls it a private event. Step 3 cancels it too. 1 row.
UPDATE "Event"
SET "locationName" = NULL, "locationStreet" = NULL, "locationAddress" = NULL, "locationCity" = NULL,
    latitude = NULL, longitude = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmxicdd6p003m08l5a4rznmrv' AND "locationName" LIKE 'Union Pacific Depot, 402 N 2nd St,%';

-- 3. The three meetings and two parties already listed (#4280). A scrape keeps past ones. 5 rows.
UPDATE "Event" e
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmnfkubrb000a04l2ocnt9as3', 'MISMANAGEMENT'),
  ('cmpk9lwt5003104ieb6xlrl4e', 'LH3 MISMAN MEETING'),
  ('cmwz1x9yy001o07l5gmnaj4jj', 'Misman / necklace making party'),
  ('cmxicdd6p003m08l5a4rznmrv', 'Secret Satan'),
  ('cmy94uajv000h08jwgshmg01a', 'TaTa Game Night!')
) AS v(id, title)
WHERE e.id = v.id AND e.title = v.title AND e.status = 'CONFIRMED'
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id);

COMMIT;
