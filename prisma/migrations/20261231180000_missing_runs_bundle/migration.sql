-- Missing-runs bundle, 31 Dec 2026: four source settings, 26 runs restored, 2 events cancelled,
-- one date corrected. Issues #3630, #3996, #4134, #4195, #4211, #4232, #4233, #4251, #4249, #4282, #4352.
--
-- DATA-ONLY. Every statement is guarded on the row as it stands today; a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Settings, as in prisma/seed-data/sources.ts. ------------------------------------------------

-- DCFMH3's calendar names BAH3 as the host of 30 May 2026 (#4134). The new parser files that row
-- under bah3, which the merge guard blocks without this link. Every BAH3 run is backed by its own
-- calendar, so this source's reconcile cannot cancel one.
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT gen_random_uuid()::text, s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'DCFMH3 Google Sites Calendar' AND s.type = 'HTML_SCRAPER' AND k."kennelCode" = 'bah3'
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

-- A tech meet-up on the hash calendar (#4232).
UPDATE "Source"
SET config = config || '{"skipPatterns": ["\\bCDLE\\b"]}'::jsonb, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Kyoto H3 Google Calendar' AND type = 'GOOGLE_CALENDAR' AND NOT config ? 'skipPatterns';

-- "Low key (Ocean Springs) & Survivor (Pcola)" was left out on 27 December (#4172) as one entry for two
-- kennels' runs in two towns. Survivor H3's half is a run its page lacks (#4211), and the entry routes there.
UPDATE "Source"
SET config = config - 'skipPatterns', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Gulf Coast H3 Google Calendar' AND type = 'GOOGLE_CALENDAR'
  AND config->'skipPatterns' = '["^Low key \\(Ocean Springs\\) & Survivor"]'::jsonb;

-- The yearly campout is an all-day entry (#4282).
UPDATE "Source"
SET config = config || '{"includeAllDayEvents": true}'::jsonb, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Larryville H3 Google Calendar' AND type = 'GOOGLE_CALENDAR' AND NOT config ? 'includeAllDayEvents';

-- 2. Restore runs reconcile cancelled after they were held. ---------------------------------------
--
-- Each is still on its source (checked 31 Dec 2026):
--   San Diego (9)      the history page used to skip runs without a title (fixed in #3815, #3851)
--   Kyoto, Osaka (4)   cancelled the day they left the calendar's 365-day window
--   GPH3, Agnews (2)   sfh3.com/runs/6516 and /6376; the title is the page's
--   Hash Rego (11)     cancelled on leaving its upcoming index, before the source was upcomingOnly
-- "listedAfterDayAt" keeps the next scrape from cancelling them again (wasListedAfterItsDay in
-- src/pipeline/reconcile.ts). Not for a run that has another confirmed event on that day or under that number.
UPDATE "Event" e
SET status = 'CONFIRMED',
    title = COALESCE(t.title, e.title),
    "runNumber" = COALESCE(t.no, e."runNumber"),
    "endDate" = COALESCE(t.last_day + TIME '12:00', e."endDate"),
    "listedAfterDayAt" = e.date + INTERVAL '36 hours',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmn1x4rg3000w04l4izmjii95', 'ljh3',        DATE '2026-03-30', NULL::int, NULL::text, NULL::date),
  ('cmnun3zyx000204jpem0ggimx', 'ljh3',        DATE '2026-04-20', NULL, NULL, NULL),
  ('cmrs81gq8000c04kw0e2h4hri', 'ljh3',        DATE '2026-07-20', NULL, NULL, NULL),
  ('cmoixplgy001604l5q4nz35s1', 'irh3-sd',     DATE '2026-05-01', NULL, NULL, NULL),
  ('cmplmu6eb002g04l4ccg9y2cx', 'irh3-sd',     DATE '2026-05-29', NULL, NULL, NULL),
  ('cmtj3exyi001g04jmoftlbo87', 'irh3-sd',     DATE '2026-09-04', NULL, NULL, NULL),
  ('cmo62mv93000204lg3ycq45k6', 'sdh3',        DATE '2026-05-03', NULL, NULL, NULL),
  ('cmpiryh7w002u04ldbihhv71c', 'sdh3',        DATE '2026-05-31', NULL, NULL, NULL),
  ('cmqh2ijfm001d04l5khg0g85l', 'sdh3',        DATE '2026-06-28', NULL, NULL, NULL),
  ('cmndklr4a001a04jldp64r7oh', 'kyoto-h3',    DATE '2025-05-18', NULL, NULL, NULL),
  ('cmndklrmb001e04jlag6runyp', 'kyoto-h3',    DATE '2025-09-28', NULL, NULL, NULL),
  ('cmndklrxk001g04jl6735t1b9', 'kyoto-h3',    DATE '2025-10-26', NULL, NULL, NULL),
  ('cmndkno7i000e04iebiqhyq2t', 'osaka-h3',    DATE '2025-10-19', NULL, NULL, NULL),
  ('cmo64sfag000804jvwakcfawg', 'gph3',        DATE '2026-04-23', NULL, 'Almost Old Enough to be a Museum Piece', NULL),
  ('cmmtcm5qc001n04jpfznqbsoo', 'agnews',      DATE '2026-05-21', NULL, 'The 25th‑ish FHAC‑U Consolation Trail', NULL),
  ('cmn698jfb000m04jm0b7a02ff', 'pch3',        DATE '2026-03-27', NULL, NULL, DATE '2026-03-30'),
  -- The kennel's website numbers this trail 2229; its #2230 is the 26 April run (#3630).
  ('cmn698jtn000v04jm48vsdopc', 'ctrh3',       DATE '2026-04-17', 2229, 'CTrH3 #2229 CheapMex 2026', DATE '2026-04-19'),
  ('cmn698jw7000y04jmxvn9zt8m', 'pgh-h3',      DATE '2026-04-22', NULL, NULL, DATE '2026-04-26'),
  ('cmnpgnlxm000504l42z4a0l4c', 'mrh3',        DATE '2026-05-01', NULL, NULL, NULL),
  ('cmngaklge000404l4mr1h9vhm', 'pfh3',        DATE '2026-05-09', NULL, NULL, NULL),
  ('cmngakmh4000d04l4qvjxcse2', 'pfh3',        DATE '2026-09-12', NULL, NULL, NULL),
  ('cmngakmmj000g04l45xsplac3', 'pfh3',        DATE '2026-10-09', NULL, NULL, NULL),
  ('cmn698kg9001a04jmk8dv0oyc', 'uh3',         DATE '2026-05-23', NULL, NULL, DATE '2026-05-24'),
  ('cmn698knq001j04jm9akvo4ep', 'mosquito-h3', DATE '2026-06-05', NULL, NULL, NULL),
  ('cmnabg0em000204jg5e10mhid', 't3h3',        DATE '2026-06-27', NULL, NULL, NULL),
  ('cmnq6y9t3000504jvkxq92hzv', 'pnh3',        DATE '2026-08-29', NULL, NULL, NULL)
) AS t(id, code, day, no, title, last_day), "Kennel" k
WHERE e.id = t.id
  AND k.id = e."kennelId" AND k."kennelCode" = t.code
  AND e.date::date = t.day
  AND e.status = 'CANCELLED'
  AND e."adminCancelledAt" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "Event" x
    WHERE x."kennelId" = e."kennelId" AND x.status = 'CONFIRMED' AND x."isCanonical"
      AND x.id <> e.id
      AND (x.date::date = t.day OR x."runNumber" = COALESCE(t.no, e."runNumber"))
  );

-- Agnews #1515 moved from page 6359, now gone, to 6376.
UPDATE "Event"
SET "sourceUrl" = 'https://www.sfh3.com/runs/6376', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmtcm5qc001n04jpfznqbsoo' AND "sourceUrl" = 'https://www.sfh3.com/runs/6359';

-- Kyoto #159 met at Nishioji station in Kyoto; its stored pin and city are in Osaka.
UPDATE "Event"
SET latitude = NULL, longitude = NULL, "locationCity" = 'Kyoto', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmndklrmb001e04jlag6runyp' AND "locationCity" = 'Osaka';

-- The Pink n Purple page's schedule has the meet at 10:00; that is 15:00 UTC in Kansas City.
UPDATE "Event"
SET "startTime" = '10:00', "dateUtc" = TIMESTAMP '2026-08-29 15:00:00', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmnq6y9t3000504jvkxq92hzv' AND "startTime" = '12:00';

-- 3. Cancel two events that are not runs. ---------------------------------------------------------

-- The Kyoto tech meet-up (#4232) and KL Junior #471 of 10 January 2021, "CANCELED" in its title (#4251).
UPDATE "Event" e
SET status = 'CANCELLED', title = COALESCE(t.title, e.title), "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmvtqdkf0000804jn6t4oov22', DATE '2026-10-30', NULL::text),
  ('cmp9yo8w50023hshnyehmpmys', DATE '2021-01-10', 'Run #471 - CANCELLED')
) AS t(id, day, title)
WHERE e.id = t.id AND e.date::date = t.day AND e.status = 'CONFIRMED';

-- 4. KL Junior #463 was held on 8 December 2019; the post's date line says 2018 (#4249). -----------
-- The post also gives the start, 12:30, which was stored as the usual 14:00. 12:30 in Kuala Lumpur is 04:30 UTC.
UPDATE "Event" e
SET date = TIMESTAMP '2019-12-08 12:00:00', "dateUtc" = TIMESTAMP '2019-12-08 04:30:00', "startTime" = '12:30',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE e.id = 'cmp9yo4070019hshnlpe85gnp' AND e.date = TIMESTAMP '2018-12-08 12:00:00'
  AND e."startTime" = '14:00'
  AND NOT EXISTS (SELECT 1 FROM "Event" x WHERE x."kennelId" = e."kennelId" AND x.date::date = DATE '2019-12-08');

COMMIT;
