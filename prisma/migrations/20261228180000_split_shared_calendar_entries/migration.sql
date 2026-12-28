-- Give twelve calendar entries that shared another entry's event their own event again. Refs #4095, #4092.
--
-- Before #3720 a second calendar entry on a day was folded into the day's event, and an entry stays with the event
-- it was folded into. Merge now tells these pairs apart, but only for an entry that isn't on the event yet. So this
-- takes the second entry's stored rows off the event (eventId NULL, processed false, as when an event is deleted):
-- the next scrape of its calendar, which still lists it, makes its event. The kept event gets its own entry as main
-- link and loses what only the other entry said. None of these events has a check-in or attendance.
--
-- One pair, 20 November, starts at the same minute, which merge never splits. Its second event is added here.
--
-- DATA-ONLY. Every statement is guarded on the old value, so a re-run changes nothing.
-- Expected: 1 + 1 + 2 + 1 events lose a value; 24 rows unlinked, 15 links removed, 8 main links; for 20 November
-- 1 Event, 1 EventKennel, 3 rows and 1 link.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Values that only the other entry stated.
-- Houston, 5 December: the $3 is Cychohash's fee. Cychohash itself moved to 12 December.
UPDATE "Event" SET cost = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmw987c400gn04kzqwivouvx' AND "runNumber" = 2590 AND cost = '$3.00';

-- Houston, 1 January: the text is the weekly Happy Hour's. The run's own entry has none.
UPDATE "Event" SET description = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn3qb5hy00wl04l2gimfkb0q' AND title = 'H4 Run #25XX— PP' AND description LIKE '**H6 locations are typically posted by Thursday%';

-- Houston, 18 September, and Austin, 27 September: the hare of the evening PC, and of the morning bike hash.
UPDATE "Event" e SET "haresText" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmn3qb38c00rs04l2rcz83t5b', 'Aryan Sisterhood'),
  ('cmsxhd3bv003704jl18n2lcdp', 'Bike Hash')
) AS v(id, hares)
WHERE e.id = v.id AND e."haresText" = v.hares;

-- Key West, 1 May 2027: price, place and text of the Balkan tour that starts that night.
UPDATE "Event"
SET cost = NULL, "locationName" = NULL, "locationAddress" = NULL, "locationCity" = NULL, latitude = NULL, longitude = NULL,
    description = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmng6yfiu00zc04jsb6g4b5nw' AND title = 'Sofia, Bulgaria Hash' AND cost = 'Free/Pay as you go';

-- 2. The entries, each named by its latest stored row: the one the event shows, and the one that leaves.
CREATE TEMP TABLE shared_event ON COMMIT DROP AS
SELECT v.event_id, kept."rawData"->>'sourceUrl' AS kept_url, moved."rawData"->>'sourceUrl' AS moved_url
FROM (VALUES
  ('cmsxhd3bv003704jl18n2lcdp', 'cmugup7qd000304l8ov481xok', 'cmtnk5lc7001804js7xa4aqvk'), -- ah3 2026-09-27: F@cktronix & Englebert Humble Dick AH3 # | Austin BASH
  ('cmunn1kuh003m04jha95fjv7z', 'cmuoplt3w000404jyfy6f2p7n', 'cmunn1kf3003l04jh5f5kc1z4'), -- ah3 2026-10-02: Hasher Prime Rib Lunch at Pallazio | Hashy Hour @Carousel
  ('cmmujtbf9001004l5czim99rw', 'cmweosr7h00iz08jjozmjww9e', 'cmre79bmi001ow8hn51sstr7o'), -- bah3 2026-06-14: BAH3 #2031 | TOUR DUH HASH: Hangover
  ('cmn3qb17x00nu04l2tsx7saa3', 'cmy0fv2l2000908l2ay1h4f4v', 'cmweot93w00wn08jjokf42j8u'), -- h4-tx 2026-06-26: June PC | Happy Hour
  ('cmn3qb38c00rs04l2rcz83t5b', 'cmweotamn00yk08jjxt04hs4c', 'cmu3t9qdf000b04jhc0ol0oei'), -- h4-tx 2026-09-18: Happy Hour | PC
  ('cmmw987c400gn04kzqwivouvx', 'cmxgdxqtd000z08jwp91x1o5e', 'cmvy98o0b000u04jgzdqdk5nk'), -- h4-tx 2026-12-05: H4 Run- #2590 GREED - CockTails! Woo-oo! | H4 - 7 Deadly Sins X-mas Party
  ('cmn3qb57r00vz04l206vzmeho', 'cmy0fv34t000l08l259nzfu36', 'cmweotbl6010m08jjp6faem6x'), -- h4-tx 2026-12-17: December PC | Running & Riding The Ho' - Memorial Park
  ('cmn3qb5hy00wl04l2gimfkb0q', 'cmxnzwmhk002808l59dt4qzsz', 'cmweotbou010w08jjrsi8d9sk'), -- h4-tx 2027-01-01: H4 Run #25XX— PP | Happy Hour / Drinking Practice
  ('cmn3qb5xd00xf04l2cxec52it', 'cmxzdasse001a08jk94aaqjj8', 'cmxmzgghv000108l9l80y7k5y'), -- h4-tx 2027-01-17: Houston Hash Marathon Mile 24! | H4 Run #25XX— Little Stick
  ('cmtnk459c001504js6ws5zgu0', 'cmtozjzsq000104l7p02xoexc', 'cmtnk44x3001404jsvabg8ov7'), -- kwh3 2026-09-05: Early Buffett Photography Exhibit | Movie
  ('cmtw4rb1m000504lcdt0h9e6s', 'cmvfi30dt000504jvrc2o6g2i', 'cmtw4ranz000404lcdofn692s'), -- kwh3 2026-10-19: Reef Relief Mermaid Party | Fantasy Fest 5K Run/Walk
  ('cmng6yfiu00zc04jsb6g4b5nw', 'cmusa5ygq000204jqji1x8evv', 'cmuhx8ppx003404jyavffajwi'), -- kwh3 2027-05-01: Sofia, Bulgaria Hash | 4 Country Balkan Hash Tour
  ('cmmw987c400gn04kzqwivouvx', 'cmxgdxqtd000z08jwp91x1o5e', 'cmwzcs08z001g07lcz7ts2x6s') -- h4-tx 2026-12-05: Cychohash, since moved to 12 December
) AS v(event_id, kept_row, moved_row)
JOIN "RawEvent" kept ON kept.id = v.kept_row
JOIN "RawEvent" moved ON moved.id = v.moved_row;

UPDATE "RawEvent" r SET "eventId" = NULL, processed = false
FROM shared_event s
WHERE r."eventId" = s.event_id AND r."rawData"->>'sourceUrl' = s.moved_url;

DELETE FROM "EventLink" l USING shared_event s
WHERE l."eventId" = s.event_id AND l.url IN (s.kept_url, s.moved_url);

UPDATE "Event" e SET "sourceUrl" = s.kept_url, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM shared_event s
WHERE e.id = s.event_id AND e."sourceUrl" IS DISTINCT FROM s.kept_url;

-- 3. Houston, 20 November: Happy Hour at 19:00, the same time as the PC trail. Pin as on the bar's earlier events.
INSERT INTO "Event" (id, "kennelId", date, "dateUtc", timezone, title, description, "locationName", "locationAddress", "locationCity",
                     latitude, longitude, "startTime", "endTime", "sourceUrl", "trustLevel", status, "listedAfterDayAt", "createdAt", "updatedAt")
SELECT 'evt_h4tx_20261120_happy_hour', pc."kennelId", pc.date, pc."dateUtc", pc.timezone, r."rawData"->>'title', r."rawData"->>'description',
       r."rawData"->>'location', r."rawData"->>'locationUrl', 'Houston, TX', 29.8029718, -95.4163027, r."rawData"->>'startTime',
       r."rawData"->>'endTime', r."rawData"->>'sourceUrl', pc."trustLevel", 'CONFIRMED', pc."listedAfterDayAt",
       NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Event" pc JOIN "RawEvent" r ON r.id = 'cmwpelrtb001908kz6z5vh06u' AND r."eventId" = pc.id
WHERE pc.id = 'cmn3qb4m100up04l20tn2nml5' AND pc."startTime" = r."rawData"->>'startTime'
ON CONFLICT DO NOTHING;

INSERT INTO "EventKennel" ("eventId", "kennelId", "isPrimary")
SELECT e.id, e."kennelId", true FROM "Event" e WHERE e.id = 'evt_h4tx_20261120_happy_hour'
ON CONFLICT DO NOTHING;

UPDATE "RawEvent" r SET "eventId" = e.id
FROM "Event" e
WHERE e.id = 'evt_h4tx_20261120_happy_hour' AND r."eventId" = 'cmn3qb4m100up04l20tn2nml5' AND r."rawData"->>'sourceUrl' = e."sourceUrl";

DELETE FROM "EventLink" l USING "Event" e
WHERE e.id = 'evt_h4tx_20261120_happy_hour' AND l."eventId" = 'cmn3qb4m100up04l20tn2nml5' AND l.url = e."sourceUrl";

COMMIT;
