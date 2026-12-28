-- Repair runs that kept a value or a date their source had changed (bundle 3, "Stale values").
-- Refs #3902, #3995, #4012, #4016, #4039, #4041, #4050, #4057, #4066, #4110, #4132, #4024.
--
-- Most of these runs are over, and merge and reconcile leave past runs alone, so a scrape can't correct
-- them. Each new value is one the source states: in a stored RawEvent (immutable), or on its page as read
-- on 2026-12-27. The shared causes are fixed in src/pipeline/merge.ts and emptied-entries.ts.
--
-- DATA-ONLY. Every row is guarded on its old value, so a re-run changes nothing. A run is cancelled only while
-- it has no attendance and no linked hares, and isn't admin-locked or entered by hand.
-- Expected: 20 titles, 2 Gold Coast, 1 Iron City, 3 Hogtown + 1, 1 GyNO, 2 Bangkok, 3 KAW, 2 Hollyweird;
-- 3 + 4 runs cancelled; 1 RawEvent, 1 Event and 1 EventKennel added.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Gypsies in the Palace (#3995): the feed dropped its run names on 22 May 2026.
--    Names as on gypsiesh3.com/pages/182/runs, and sfh3.com/runs/6417 and /6418 for #1686 and #1687.
UPDATE "Event" e
SET title = v.title, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  (1686, DATE '2025-12-18', 'Do Herons Have Queens?'),
  (1687, DATE '2025-12-25', 'The Turd in the Punch Bowl'),
  (1688, DATE '2026-01-01', 'A New Year is Spewed Out of The Hellmouth'),
  (1689, DATE '2026-01-08', 'To a Not Dry January'),
  (1690, DATE '2026-01-15', 'Don''t Worry Mutha, I''m Cuming!'),
  (1691, DATE '2026-01-22', 'Only a Moron Would Start Here!'),
  (1692, DATE '2026-01-29', 'Flaccid No More, Phew!'),
  (1693, DATE '2026-02-05', 'Don''t Slip in the Slop'),
  (1696, DATE '2026-02-26', 'Gimme Shelter'),
  (1697, DATE '2026-03-05', 'Manhole Takes You Down and Dirty!'),
  (1698, DATE '2026-03-12', 'The Backside of Blow Queen'),
  (1699, DATE '2026-03-19', 'Isn''t He Tall for a Leprechaun?'),
  (1700, DATE '2026-03-26', 'Little Black Number'),
  (1701, DATE '2026-04-02', '33 Years Old and Still the Same'),
  (1702, DATE '2026-04-09', 'Bitchin'' on the Beach'),
  (1705, DATE '2026-04-30', 'Getting Older Beats the Alternative'),
  (1706, DATE '2026-05-07', 'Blowing in the Wind'),
  (1707, DATE '2026-05-14', 'Who''s Your Daddy is an Old Master'),
  (1708, DATE '2026-05-21', 'Quit Your Bitchin''!'),
  (1709, DATE '2026-05-28', 'The Queen Saved Your Useless Asses!')
) AS v(run, run_date, title), "Kennel" k
WHERE k."kennelCode" = 'gph3' AND e."kennelId" = k.id
  AND e."runNumber" = v.run AND e.date::date = v.run_date AND e.title = 'GPH3 #' || v.run;

-- 2. Gold Coast #2535 and #2536 (#3902): the hareline went back to its July version (Ahpisto on the 14th,
--    Hierarchy's Xmas Run on the 21st).
UPDATE "Event" e
SET title = v.title, "haresText" = v.hares, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmrb0kv9n002t04l80ra07zid', 'Gold Coast H3 Run #2535 — Birthday', 'Ahpisto', 'Hierarchy'),
  ('cmrb0kvar002v04l8y37ooi8k', 'Gold Coast H3 Run #2536 — Xmas Run', 'Hierarchy', 'Ahpisto')
) AS v(id, title, hares, old_hares)
WHERE e.id = v.id AND e."haresText" = v.old_hares;

-- 3. Iron City, 24 July 2026 (#4050): #61 again, with the text of that version.
UPDATE "Event" e
SET "runNumber" = 61, description = r."rawData"->>'description', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "RawEvent" r
WHERE r.id = 'cmqxbo9ut000704kyi34bnaw8' AND r."eventId" = e.id
  AND e.id = 'cmqxboa8k000804kyndceif5o' AND e."runNumber" = 62;

-- 4. Hogtown (#4039, #4041): the venue Meetup named while the website still said TBD, with Meetup's text.
--    The Mugshot Tavern still had the pin of September's Vaughan run.
UPDATE "Event" e
SET "locationName" = v.venue, "locationCity" = v.city, latitude = v.lat, longitude = v.lng, "haresText" = v.hares,
    description = r."rawData"->>'description', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmuajgktz002904l48hcb7zqe', 'cmv17raj2000m04jpw1j378z5', 'TBD, but definitely TTC accessible',
   'Crafty Coyote, 511 Bloor St W, Toronto, ON M5S 1Y4', NULL::text, 43.6654832, -79.4087491, 'Tailring'),
  ('cmuotv3ld000704jmrts273tw', 'cmxw3gf4m003s08jyuo00b0cj', 'TBD, but definitely TTC accessible',
   'Loons Restaurant & Pub, 416 Roncesvalles Ave, Toronto, ON', NULL, 43.6517092, -79.4514252, 'Baroness Beer Bitch'),
  ('cmswj1q20001r04ld3orvc8hd', 'cmv17rai3000l04jp2yf04pzp', 'Mugshot Tavern',
   'Mugshot Tavern', 'Toronto, ON', 43.6546417, -79.4596194, NULL)
) AS v(id, raw_id, old_venue, venue, city, lat, lng, hares), "RawEvent" r
WHERE e.id = v.id AND r.id = v.raw_id AND r."eventId" = e.id
  AND e."locationName" = v.old_venue AND e.latitude IS DISTINCT FROM v.lat;

-- The cottage near Madoc still had the pin and the text of July's Barrie run. No exact place is given.
UPDATE "Event"
SET "locationCity" = NULL, latitude = NULL, longitude = NULL, description = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmq5xssht000p04le6usksk1w' AND "locationName" = 'Cottage near Madoc, Ontario' AND "locationCity" = 'Barrie, ON';

-- 5. GyNO, 1 October 2026 (#4132): the venue the Memphis calendar and the Facebook text both name.
UPDATE "Event"
SET "locationName" = 'Spoken For, 477 S Main St, Memphis, TN 38103, USA', "locationCity" = NULL,
    latitude = 35.134393, longitude = -90.0593363, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmnfca7el009c04jybb7tibq2' AND "locationName" = 'Memphis, TN (TBD)';

-- 6. Bangkok Harriettes #2283 and #2287 (#4024): Pattanakan is in Bangkok, but the guessed pin is in
--    Nonthaburi. The source gives no pin, so there is none to put in its place.
UPDATE "Event"
SET "locationCity" = NULL, latitude = NULL, longitude = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmr3mvsr8001n04kzx1twmw7q', 'cms7pcmu2001w04l3rr1q5xvx')
  AND "locationName" IN ('Pattanakan 13, Kham Toh', 'Pattanakarn 13, Kham Toh') AND latitude = 13.8696025;

-- 7. Keep Austin Weird #657, #659, #661 (#4110): details one version of the entry had and the last one doesn't.
UPDATE "Event" e
SET cost = NULL, "haresText" = CASE WHEN e.id = 'cmmqbfiux00d404l25upr7xmo' THEN NULL ELSE e."haresText" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmmqbfitp00d004l23lspxsyd', 'Free for virgins, $5 for hash cash, $5 for beer.', NULL::text),
  ('cmmqbfiux00d404l25upr7xmo', '$5', 'Spitting Image & Long Haul Tucker'),
  ('cmmqbfiwa00d804l2usfzbi6c', '$5', NULL)
) AS v(id, old_cost, old_hares)
WHERE e.id = v.id AND e.cost = v.old_cost AND e."haresText" IS NOT DISTINCT FROM v.old_hares;

-- 8. Hollyweird, 19 February and 26 March 2027 (#4016): the venue lost its first word, and the first run its title.
UPDATE "Event"
SET "locationName" = 'Here, There and Every Where, Hollywood, FL',
    title = CASE WHEN title = 'H6 Weekly Run' THEN 'Return To Gender might or might not hare H6#?' ELSE title END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmwwfj1gn000b08icdkf248tm', 'cmy535fpa000j08kyju0imzbn')
  AND "locationName" = 'There and Every Where, Hollywood, FL';

-- 9. Old dates of runs that moved or never happened, left on because the day had passed.
--    ich3 17 Jul -> 7 Aug (#4050), ih3 25 Oct -> 31 Oct and 19 Apr -> 26 Apr (#4057), thicch3 9 Dec -> 21 Nov (#4066).
UPDATE "Event" e
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmra6my46001l04kz8dfqx8m2', 'ich3', DATE '2026-07-17', 61),
  ('cmsrgwe8u000704l902z98nc1', 'ih3', DATE '2026-10-25', 1140),
  ('cmmr2it9w004a04jujo318p1p', 'ih3', DATE '2026-04-19', 1122),
  ('cmw9otsfg003f08jn94e6jslv', 'thicch3', DATE '2026-12-09', 1148)
) AS v(id, kennel_code, run_date, run), "Kennel" k
WHERE e.id = v.id AND k.id = e."kennelId" AND k."kennelCode" = v.kennel_code AND e.date::date = v.run_date
  AND e."runNumber" = v.run AND e.status = 'CONFIRMED' AND e."adminCancelledAt" IS NULL AND NOT e."isManualEntry"
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = e.id);

--    Hollyweird, 23 and 30 October and 11 December 2026 (#4012): Facebook moved these posts to other dates, or
--    dropped them. The kennel's "every Friday" schedule source lists the dates for 90 days and would turn the
--    runs back on, so they get the lock an admin's cancellation sets.
UPDATE "Event" e
SET status = 'CANCELLED', "adminCancelledAt" = NOW() AT TIME ZONE 'UTC',
    "adminCancellationReason" = 'Facebook moved or dropped this post before the day (#4012)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cms6e4rep000i04ligbwvycm6', DATE '2026-10-23'),
  ('cmsge7nec002w04l524b7se5z', DATE '2026-10-30'),
  ('cmu4ephgh000i04i6eifnoezg', DATE '2026-12-11')
) AS v(id, run_date), "Kennel" k
WHERE e.id = v.id AND k.id = e."kennelId" AND k."kennelCode" = 'h6' AND e.date::date = v.run_date
  AND e.status = 'CONFIRMED' AND e."adminCancelledAt" IS NULL AND NOT e."isManualEntry"
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = e.id);

-- 10. IndyScent #1148, 21 November 2026 (#4066): moved to a past date, so the upcoming page never showed it.
--     The values are those of https://indyhhh.com/hashes/hash-1148-thicc-moon/ (10:00 EST = 15:00 UTC), as the
--     adapter reads them. It is an event of its own beside #1146 (15:00 that day). listedAfterDayAt: the page
--     still lists the run, so reconcile keeps it.
INSERT INTO "Event" (id, "kennelId", date, "dateUtc", timezone, "runNumber", title, description, "haresText",
                     "startTime", "sourceUrl", "trustLevel", status, "listedAfterDayAt", "createdAt", "updatedAt")
SELECT 'evt_indyh3_1148_20261121', k.id, TIMESTAMP '2026-11-21 12:00:00', TIMESTAMP '2026-11-21 15:00:00',
       'America/Indiana/Indianapolis', 1148, 'Concreting Camo''s Pool',
       'Stealing this trail from the THICC Moon which never happened, to commemorate Concreting Camo’s Pool',
       'Camo Tow, Jacoochie', '10:00', 'https://indyhhh.com/hashes/hash-1148-thicc-moon/', 7, 'CONFIRMED',
       NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k."kennelCode" = 'indyh3'
  AND NOT EXISTS (SELECT 1 FROM "Event" x WHERE x."kennelId" = k.id AND x."runNumber" = 1148)
ON CONFLICT DO NOTHING;

INSERT INTO "EventKennel" ("eventId", "kennelId", "isPrimary")
SELECT e.id, e."kennelId", true FROM "Event" e WHERE e.id = 'evt_indyh3_1148_20261121'
ON CONFLICT DO NOTHING;

INSERT INTO "RawEvent" (id, "sourceId", "rawData", fingerprint, processed, "eventId", "scrapedAt")
SELECT 'raw_indyh3_1148_20261121', s.id,
       jsonb_build_object('date', '2026-11-21', 'kennelTags', jsonb_build_array('indyh3'), 'runNumber', 1148,
                          'title', e.title, 'hares', e."haresText", 'startTime', e."startTime",
                          'description', e.description, 'sourceUrl', e."sourceUrl"),
       'ea1c42e14e8e8047c6ff963b7942d555b672c8b2eba464784228708b6def15ba', true, e.id, NOW() AT TIME ZONE 'UTC'
FROM "Event" e JOIN "Source" s ON s.name = 'IndyScent H3 Upcumming Hashes'
WHERE e.id = 'evt_indyh3_1148_20261121'
ON CONFLICT DO NOTHING;

COMMIT;
