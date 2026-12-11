-- WS1 Google Calendar batch (2026-12-10): seven GCal config rows, two kennel profiles, and the
-- event rows the fixed adapters can't reach. Refs #3191 #3287 #3289 #3290 #3292 #3294 #3297 #3298 #3306
-- #3308 #3309 #3353 #3388 #3396 #3400 #3407 #3409 #3433.
--
-- 1. Merge each source's new key into its config (other keys untouched). Mirrors
--    prisma/seed-data/sources.ts. None of these keys exists in prod yet.
-- 2. Kennel profiles (mirrors prisma/seed-data/kennels.ts): Bushman H3's Half-Mind fields fill
--    only empty columns (#3388); DeMon's logo moves off a URL that 404s (#3409).
-- 3. Delete events that are not runs. Each is guarded by kennel, by the source its RawEvents
--    come from, and by having no check-ins, hares or series children:
--    * #3306: chicagohash.org posts the adapter dated by their WordPress post date. Every ch3
--      event whose only RawEvents are the Chicago Hash Website's, dated before 2025-03-02
--      (prod: 112, 2018-12-03..2025-03-01). The real runs are on the Chicagoland calendar.
--    * #3191: seven Mutha Rucker H3 quarterly management meetings.
--    * #3308: one Chicagoland calendar entry that was not a run and has since been removed.
--    Their RawEvents are deleted with them. That is a deliberate exception to the rule that a
--    RawEvent is never changed, not a precedent: each one belongs to a deleted event and records a
--    post or entry that was misdated or never a run.
-- 4. Field fixes the scrape window or merge can't make:
--    * #3309: 83 Chicagoland runs from before the 365-day scrape window whose title is only the
--      kennel's name get the name on their "Event:" line, computed with the adapter's own rule
--      (src/adapters/labelled-title.ts) from each stored description. Newer runs get it on scrape.
--    * #3297: eight Capital H3 "vacant" titles get merge's default title ("Capital H3 Trail #N",
--      the same string merge builds for this kennel).
--    * #3298: thirteen 2025 Capital H3 runs a scrape cancelled while they were inside its window
--      are confirmed again. They are on the calendar, no admin cancelled them, no confirmed event
--      shares their date, and they are now past the 365-day window, so no scrape can cancel them
--      again. Hares come from the deployed adapter's output for each run (a 600-day fetch), with
--      the title reset the #3397 way when the title held the hare. "Capital Hash - Rambo" keeps
--      its title and gets no hare, as the adapter does: its title-hare patterns read "CH - <hare>"
--      and "CH3 - <hare>", not "Capital Hash - <hare>".
--    * #3294: four Capital H3 runs whose location is "<run number> <hare>".
--    * #3292: Cherry City's 2026-09-19 run keeps a 17:00 end from an earlier timed version.
--    * #3287 / #3289: two Cherry City runs older than the 365-day window get the start time and
--      hash cash the deployed adapter now reads from their descriptions (#3460).
--    * #3290: the 2018-04-14 "Cherry City Dreamin'" run belongs to SalemH3, not Cherry City H3.
--      It is years outside the Oregon calendar's scrape window; a backfill of that range would
--      route it to Cherry City again, so route its title first if one is ever run.
--
-- DATA-ONLY. Every statement is guarded on the values it replaces, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Source config ------------------------------------------------------------------------
UPDATE "Source"
SET config = COALESCE("Source".config, '{}'::jsonb) || t.patch,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmlrffh64004hucm9uji4yzl8', '{"descriptionTitleLabel":"Event"}'::jsonb),
  ('cmno3zvhb001adshn7et00ezg', '{"skipPatterns":["\\b(?:MisMan(?:agement)?|MM)\\b(?: Quarterly)? Meeting\\b"]}'::jsonb),
  ('cmn0w1anc0010k0m9h9ugfqn9', '{"summaryRunNumberPatterns":["^DH3\\s+(\\d{3,5})(?=\\s*[:\\-–—])"]}'::jsonb),
  ('cmneo91nl000re0hnyvsvoe3i', '{"harePatterns":["(?:^|\\n)[ \\t]*Hares?[ \\t]*:[ \\t]*(.*)","(?:^|\\n)[ \\t]*Hares?[ \\t]+(?!(?:is|are|says?|will)\\b)([A-Z*][^\\n.!?,:]{0,40}?)(?=\\s+(?:is|are|reminds?|says?|will|wants?|invites?|has|have)\\b|[.!?](?:\\s|$)|\\n|$)"]}'::jsonb),
  ('cmmz0cppg002gzzm9hj5r8udz', '{"includeAllDayEvents":true}'::jsonb),
  ('cmn3d9gbt000q13m9z88puxyv', '{"titleHarePattern":"\\s[-–]\\s+(\\S[^()]*?)\\s+Haring\\b(?:\\s*\\([^)]*\\))?$"}'::jsonb),
  ('cmn0t6067001jkym979ej6vnr', '{"runNumberPatterns":["^[ \\t]*CUNTh[ \\t]*#[ \\t]*(\\d{2,4})[ \\t]*[:–—-]"]}'::jsonb)
) AS t(id, patch)
WHERE "Source".id = t.id AND "Source".type = 'GOOGLE_CALENDAR'::"SourceType"
  AND NOT (COALESCE("Source".config, '{}'::jsonb) @> t.patch);

-- 2. Kennel profiles ----------------------------------------------------------------------
UPDATE "Kennel"
SET "foundedYear" = COALESCE("foundedYear", 2005),
    "facebookUrl" = COALESCE("facebookUrl", 'https://www.facebook.com/groups/335697166557851/'),
    founder = COALESCE(founder, 'Horn-E'),
    "parentKennelCode" = COALESCE("parentKennelCode", 'cfmh3'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'bmh3'
  AND ("foundedYear" IS NULL OR "facebookUrl" IS NULL OR founder IS NULL OR "parentKennelCode" IS NULL);

UPDATE "Kennel"
SET "logoUrl" = 'https://demonh3.com/assets/icons/apple-touch-icon.png',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'demon-h3' AND "logoUrl" = 'https://demonh3.com/DeMon_files/demon_logo.png';

-- 3. Events that are not runs -------------------------------------------------------------
-- Each candidate names the one source all its RawEvents must come from.
CREATE TEMP TABLE ws1_not_runs ON COMMIT DROP AS
SELECT c.id
FROM (
  -- #3306: a post-dated website row carries a 2024-2026 run number (#2565-#2628) on a 2018-2025
  -- date, or is no run at all ("Welcome!", "*** PAST EVENTS ***"); CH3 run #2500 was in 2024.
  SELECT e.id, 'cmltsrw5l0028ylm9urioz9oi' AS source_id
  FROM "Event" e JOIN "Kennel" k ON k.id = e."kennelId"
  WHERE k."kennelCode" = 'ch3' AND e."date" < '2025-03-02'
    AND (e."runNumber" IS NULL OR e."runNumber" > 2500)
  UNION ALL
  SELECT e.id, 'cmno3zvhb001adshn7et00ezg'
  FROM "Event" e JOIN "Kennel" k ON k.id = e."kennelId"
  WHERE k."kennelCode" = 'mrh3'
    AND e.id IN ('cmno5hfd2000204l1yfj43mem', 'cmno5hgwx000s04l1p4grb1ep', 'cmno5hhy9001604l1u6d3yy76',
                 'cmno5hijz001m04l1bz73p0p7', 'cmozufgnu001l04ky7glkexed', 'cmt4g7zza002a04jibfsemh3y',
                 'cmuo6e5bc001r04jqx1wfbtoh')
  UNION ALL
  SELECT e.id, 'cmlrffh64004hucm9uji4yzl8'
  FROM "Event" e JOIN "Kennel" k ON k.id = e."kennelId"
  WHERE k."kennelCode" = 'ch3' AND e.id = 'cmn3o6hgs007q04l4jhzx5amb'
) c
WHERE EXISTS (SELECT 1 FROM "RawEvent" r WHERE r."eventId" = c.id AND r."sourceId" = c.source_id)
  AND NOT EXISTS (SELECT 1 FROM "RawEvent" r WHERE r."eventId" = c.id AND r."sourceId" <> c.source_id)
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = c.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = c.id)
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = c.id)
  AND NOT EXISTS (SELECT 1 FROM "Event" ch WHERE ch."parentEventId" = c.id);

DELETE FROM "RawEvent" WHERE "eventId" IN (SELECT id FROM ws1_not_runs);
-- EventKennel and EventLink cascade on Event delete.
DELETE FROM "Event" WHERE id IN (SELECT id FROM ws1_not_runs);

-- 4. Field fixes --------------------------------------------------------------------------
-- #3309: titles of older bare-kennel-name runs from their "Event:" line (id, stored title, new title).
UPDATE "Event" e
SET title = v.new_title, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmogl3w0d00fp46hnnz96l4go', 'Chicago H3', 'Power of the Pussy 17'),
  ('cmmmityo400vu04jxys8dk8tt', 'Full Moon H3', 'Chicago Full Moon Hash #396 (Malort Moon Hash)'),
  ('cmmmiu0a800w804jxlsxf9pr7', 'First Crack H3', 'Chicago First Crack of the Moon Hash #282'),
  ('cmmmiu1gz00wm04jxs1jhmwgo', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #86'),
  ('cmmmiu3hi00x804jxf0ereov2', 'First Crack H3', 'Chicago First Crack of The Moon Hash #283'),
  ('cmmmiu4i300xk04jx0xgzvd3x', 'Full Moon H3', 'Chicago Full Moon Hash #398'),
  ('cmmmiu5g600xs04jxjusgynnq', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #87'),
  ('cmmmiu6kh00y404jx8pk5h9ya', 'First Crack H3', 'First Crack of the Moon Hash #284'),
  ('cmmmiu8cw00yo04jxzwx4gbt5', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #88'),
  ('cmmmiu9go00z204jx53c2kpsp', 'First Crack H3', 'First Crack of the Moon Hash #285'),
  ('cmmmiuaiw00zi04jx58cerpgj', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #89'),
  ('cmmmiubkq00zw04jxjevovro1', 'First Crack H3', 'First Crack of the Moon Hash #286'),
  ('cmmmiuc13010604jxzh41qkw0', 'Full Moon H3', 'Chicago Full Moon Hash #401'),
  ('cmmmiucs9010g04jxpuhnr83w', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #90'),
  ('cmmmiuder010q04jxh66cyakv', 'First Crack H3', 'Chicago First Crack of the Moon Hash #287'),
  ('cmmmiuf5q011a04jx2q82eypg', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #91'),
  ('cmmmiuft4011k04jxbgjhsa70', 'First Crack H3', 'First Crack of the Moon Hash #288'),
  ('cmmmiugfr011w04jxik2sjjd5', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #92'),
  ('cmmmiugpw012004jx1b9bcf2m', 'Full Moon H3', 'Chicago Full Moon Hash #403'),
  ('cmmmiui78012q04jxb3xuu0v0', 'Chicago H3', 'Birthday Trail'),
  ('cmmmiuijb012u04jxdqnk9d59', 'Full Moon H3', 'Chicago Full Moon Hash #404'),
  ('cmmmiujbb013204jxy8fu1nl7', 'Chicago H3', 'Christmas Hangover Run'),
  ('cmmmiujk4013404jx5l429lmo', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #93'),
  ('cmmmiujvi013804jxo0sgtkxc', 'Chicago H3', 'The 10th Annual Just Justs Run'),
  ('cmmmiul72013w04jxjc2fvciv', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #94'),
  ('cmmmiulm6014004jxzt2bn92h', 'Chicago H3', 'It''s Cupcake''s Birthday!'),
  ('cmmmium8o014804jxuw1tlzya', 'Chicago H3', 'Snow Hash 14 - The Final Blizzard!'),
  ('cmmmiuney014o04jx7lhy70jq', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #95'),
  ('cmmmiup7d015c04jxtrjrafae', 'Full Moon H3', 'Full Moon Hash #407'),
  ('cmmmiuq2h015m04jx5h6xt6uh', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #96'),
  ('cmmmiuq96015q04jxdfjhxao4', 'Chicago H3', 'Lifa''s 30th Hashiversary'),
  ('cmmmiuqhe015s04jxeoq2w46q', 'First Crack H3', 'First Crack of the Moon Hash #293'),
  ('cmmmiura5016404jxxuo1qol6', 'Full Moon H3', 'Chicago Full Moon Hash #408'),
  ('cmmmiuryu016g04jxzmwtlqs5', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #97'),
  ('cmmmiutga017804jxr0625wcb', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #98'),
  ('cmmmiuvl3018a04jx0w9ru4ba', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #99'),
  ('cmmmiuxyb019404jxow1s2fxl', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #100'),
  ('cmmmiv0ja01aa04jxtne0imj0', 'Whiskey Wednesday H3', 'Whiskey Wednesday hash #101'),
  ('cmmmiv2b301b404jxqmgoe1hp', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #102'),
  ('cmmmiv4br01bw04jx488oflfo', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #103'),
  ('cmmmiv53n01c804jx3svz6k7m', 'Chicago H3', 'Punkin’ Chunkin’'),
  ('cmmmiv86801dg04jx2nchmrac', 'Chicago H3', 'Anthrax is over, let the investigation begin!'),
  ('cmmmiv8bz01dm04jxlmcqs7he', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #105'),
  ('cmmmiv9nn01ea04jx85tbqzzn', 'Chicago H3', 'Snow Hash 15 (The Zombie Snow Hash)'),
  ('cmmmive4s01g204jxakcwxvk6', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #108'),
  ('cmmmivi8m01hw04jxm5nduqom', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #110'),
  ('cmmmivjvl01io04jxg5zo8vz8', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #111'),
  ('cmmmivo5t01kc04jxwg7h807p', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #113'),
  ('cmmmivpfx01kq04jx1ujvor2j', 'Chicago H3', 'First Sunday trail of the season'),
  ('cmmmivsqx01lw04jx496dwt24', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #115'),
  ('cmmmivuir01mu04jx0qkuzzjy', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #116'),
  ('cmmmivw0c01nq04jxpinbbs4b', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #117'),
  ('cmmmivwdr01nw04jxcrsy4d5w', 'Holiday Orphan H3', 'CH3 New Years Day Special'),
  ('cmogl97xl01h246hn7qblvecd', 'Chicago H3', 'Post-Shamrock Shuffle'),
  ('cmmmiw2j201qc04jxkoh132gz', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #120'),
  ('cmmmiw4jj01r604jxoy3fo6xr', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #121'),
  ('cmmmiw7h001sa04jxqmv42eot', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #122'),
  ('cmmmiw97w01t204jxmunyatp0', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #122'),
  ('cmmmiwbpd01ty04jxfr9hsj2p', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #124'),
  ('cmmmiwdxg01uy04jxuatb7e1c', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #125'),
  ('cmmmiwipa01ws04jx14ezirz9', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #127'),
  ('cmmmiwl0g01xm04jx3itrddej', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #128'),
  ('cmmmiwmw301yc04jxmf390agh', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #129'),
  ('cmmmiwo9c01ys04jx5qkk7sq1', 'Chicago H3', 'The 13th annual Just Justs run'),
  ('cmmmiwq2301ze04jxv77n8n4d', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #130'),
  ('cmmmiwq8i01zk04jxqutc5zzh', 'Chicago H3', 'Snow Hash 17'),
  ('cmlrfj9es001q04kz1yn2y2gr', 'Chicago H3', 'The Easter Hash is back!'),
  ('cmlrfj9io001y04kz1cchni7m', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #133'),
  ('cmlrfj9ny002804kz19jggg9s', 'Big Dogs H3', 'Big Dogs H3 20th Anniversary'),
  ('cmlrfj9v6002o04kzmf5dllub', 'Chicago H3', 'Memorial Day Prelube Run'),
  ('cmlrfj9vy002q04kz0yguiazo', 'Chicago H3', 'Memorial Day Run'),
  ('cmlrfj9wp002s04kzsto2p0u3', 'Chicago H3', 'Memorial Day Hangover Run'),
  ('cmlrfja3n003804kzt282qmuz', 'Big Dogs H3', 'Let''s kick off the summer hashing season'),
  ('cmlrfjab4003q04kzvxjqd4gc', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #135'),
  ('cmlrfjax1005a04kzswnnrho8', 'Chicago H3', 'PoP Prelube Trail'),
  ('cmlrfjaxt005c04kzywwgjljl', 'Chicago H3', 'PoP Main Event Trail'),
  ('cmlrfjazb005g04kzign617s8', 'Chicago H3', 'PoP Hangover Trail'),
  ('cmlrfjb8m006204kzr6vquc0q', 'Chicago H3', '1st Sunday Run'),
  ('cmlrfjblo006k04kzmq5achvu', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #138'),
  ('cmlrfjbyo007b04kzcb1bvqt5', 'Chicago H3', 'Horn-E Birthday'),
  ('cmlrfjc3m007n04kztlxub5xr', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #139'),
  ('cmlrfjc5c007r04kzhbihdzfb', 'Chicago H3', 'Punkin Chunkin'),
  ('cmlrfjcdt008904kzbuz96w9w', 'Whiskey Wednesday H3', 'Whiskey Wednesday Hash #140')
) AS v(id, old_title, new_title)
WHERE e.id = v.id AND e.title = v.old_title;

-- #3297: a "vacant" title becomes merge's default for a run with no title of its own.
UPDATE "Event"
SET title = 'Capital H3 Trail #' || "runNumber", "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmqqcyu4s003604jynskdl115', 'cmqqcyu5n003804jy3oyk3kci', 'cmuqofk33002904jvoblkt2oi',
             'cmuqofk4e002b04jvjz3fkkdw', 'cmuqofk5f002d04jvkj1q0tia', 'cmuqofk6e002f04jvv1ra2kom',
             'cmuqofk7i002h04jvmyws84tw', 'cmuqofk8l002j04jvh9za59g4')
  AND title = 'vacant' AND "runNumber" IS NOT NULL;

-- #3298: restore the 2025 runs (id, stored title, hares from the adapter's output).
UPDATE "Event" e
SET status = 'CONFIRMED'::"EventStatus",
    "haresText" = COALESCE(e."haresText", v.hares),
    title = CASE WHEN v.hares IS NULL THEN e.title
                 ELSE 'Capital H3 Trail' || COALESCE(' #' || e."runNumber", '') END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmnrlss68000804l88oqq9inx', 'Capital Hash - Rambo', NULL),
  ('cmnrlssup000c04l8ssyr0asl', 'CH -Esra', 'Esra'),
  ('cmnrlstge000g04l8arb88c10', 'CH -SuEllen', 'SuEllen'),
  ('cmnrlstrg000i04l8l97g9ixq', 'CH - Scarlet', 'Scarlet'),
  ('cmnrlsu4f000k04l82iyqy4nt', 'CH - Feels Longer', 'Feels Longer'),
  ('cmnrlsunu000o04l8psgz7nne', 'CH - Box', 'Box'),
  ('cmnrlsuxx000q04l8drwbh9pk', 'CH - Poo Shooter', 'Poo Shooter'),
  ('cmnrlsvh2000u04l8mtbhr8um', 'CH - Sunbeam', 'Sunbeam'),
  ('cmnrlsvmz000y04l8v21uoxgd', 'CH - Kwine', 'Kwine'),
  ('cmnrlsvuy001204l8hntlbm3e', 'CH - Poo Shooter', 'Poo Shooter'),
  ('cmnrlswdn001604l8viibcpgn', 'CH - Messerschmitt', 'Messerschmitt'),
  ('cmnrlswlt001804l8ad8tq7p3', 'CH - Hello Kitty', 'Hello Kitty'),
  ('cmnrlsxal001g04l8f0rcob2z', 'CH - Dunny Gone', 'Dunny Gone')
) AS v(id, old_title, hares)
WHERE e.id = v.id AND e.title = v.old_title
  AND e.status = 'CANCELLED'::"EventStatus" AND e."adminCancelledAt" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "Event" o
    WHERE o."kennelId" = e."kennelId" AND o."date" = e."date" AND o.id <> e.id
      AND o.status = 'CONFIRMED'::"EventStatus"
  );

-- #3294: "2423 Poo Shooter" is the run number and hare, not a place.
UPDATE "Event" e
SET "locationName" = NULL, "locationAddress" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmqqcyu2g003104jygkhvwiti', '2423 Poo Shooter'),
  ('cmqqcyu3h003304jycvvoiutv', '2424 Scarlet'),
  ('cmp94t19p001204lb40ao35nh', '2434 Founders run'),
  ('cmp94t1af001404lbrx8xqm8a', '2435 AGPU')
) AS v(id, old_location)
WHERE e.id = v.id AND e."locationName" = v.old_location
  AND e."locationStreet" IS NULL AND e.latitude IS NULL;

-- #3292: the entry is all-day now ("Trail Saturday at Noon"); a scrape sets the start to 12:00,
-- possibly before this runs, but never clears the old end.
UPDATE "Event"
SET "endTime" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmszg4637001304i9kcz7qp3l' AND "endTime" = '17:00' AND "startTime" IN ('16:00', '12:00');

-- #3287 / #3289: Cherry City runs past both calendars' 365-day scrape window, so no scrape
-- revisits them. The values are the deployed adapter's output for each (a 600-day fetch of the
-- Cherry City and Oregon calendars); dateUtc is composeUtcStart(2025-08-03, 12:30,
-- America/Los_Angeles). Each row changes only while the fields are still empty.
UPDATE "Event"
SET "startTime" = '12:30', "dateUtc" = '2025-08-03 19:30:00', cost = '$5',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn0gfkrw000204jxwgs5eycx' AND "startTime" IS NULL AND cost IS NULL
  AND "dateUtc" = '2025-08-03 12:00:00' AND timezone = 'America/Los_Angeles';
UPDATE "Event"
SET cost = '$5', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmofwy3qh000163hne3vm49p1' AND cost IS NULL;

-- #3290: re-attribute to SalemH3 (its description says "Who: SalemH3"; CCH3's first run was 2025).
-- Both rows move together; each is guarded on still pointing at Cherry City H3.
UPDATE "EventKennel" ek
SET "kennelId" = salem.id
FROM "Kennel" cherry, "Kennel" salem
WHERE cherry."kennelCode" = 'cch3-or' AND salem."kennelCode" = 'salemh3'
  AND ek."eventId" = 'cmw3wmvps002ydlhnezgn3w1o' AND ek."kennelId" = cherry.id
  AND NOT EXISTS (SELECT 1 FROM "EventKennel" x WHERE x."eventId" = ek."eventId" AND x."kennelId" = salem.id);

UPDATE "Event" e
SET "kennelId" = salem.id, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" cherry, "Kennel" salem
WHERE cherry."kennelCode" = 'cch3-or' AND salem."kennelCode" = 'salemh3'
  AND e.id = 'cmw3wmvps002ydlhnezgn3w1o' AND e."kennelId" = cherry.id
  AND EXISTS (SELECT 1 FROM "EventKennel" x WHERE x."eventId" = e.id AND x."kennelId" = salem.id);

COMMIT;
