-- Split three events that two same-day entries of one source share, give one run its own details back,
-- and clear three end dates. Refs #3274 #3302 #3359 #3360 #3693.
--
-- Merge used to let a second entry that arrived on a later scrape take over the day's only event
-- (fixed in #3720), and to read an end date from other events announced below a post (#3599, #3721).
-- Neither fix reaches stored rows: an entry stays on an event that already carries its page, and an
-- update without an end date keeps the stored one.
--
-- Each split leaves the existing event, and its URL, on the run its page shows today. The other entry
-- gets an event of its own, filled from its newest stored row; dateUtc, the pin and the city are what
-- merge computes for that row. A split runs only while the event still carries the other entry's link,
-- so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Charlotte H3, 19 September 2026 (#3274). "DJ Squeaky @ Digital Noir" took over the "Yellow Dress
--    Invasion!" event and kept its link and its 14:00 end.
INSERT INTO "Event" (
  id, "kennelId", date, "dateUtc", timezone, title, description, "startTime", "endTime", cost,
  "locationName", "locationAddress", "locationCity", latitude, longitude, "sourceUrl", "trustLevel",
  "createdAt", "updatedAt"
)
SELECT
  'cmxowlclh00035xhnha9sedhf', e."kennelId", e.date, TIMESTAMP '2026-09-19 15:00:00', e.timezone,
  r."rawData" ->> 'title', r."rawData" ->> 'description', r."rawData" ->> 'startTime',
  r."rawData" ->> 'endTime', r."rawData" ->> 'cost', r."rawData" ->> 'location',
  r."rawData" ->> 'locationUrl', 'Greenville, SC', 34.8570918, -82.3943389, r."rawData" ->> 'sourceUrl',
  e."trustLevel", NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Event" e
JOIN "RawEvent" r ON r.id = 'cmrjgygb3000w04jp7s7n8ssm' AND r."eventId" = e.id
WHERE e.id = 'cmrjgyght000x04jp7j760dyz'
  AND e."sourceUrl" = 'https://www.meetup.com/charlotte-hash-house-harriers/events/315668771/'
  AND title = 'DJ Squeaky @ Digital Noir'
ON CONFLICT DO NOTHING;

INSERT INTO "EventKennel" ("eventId", "kennelId", "isPrimary")
SELECT id, "kennelId", true FROM "Event" WHERE id = 'cmxowlclh00035xhnha9sedhf'
ON CONFLICT DO NOTHING;

UPDATE "RawEvent" SET "eventId" = 'cmxowlclh00035xhnha9sedhf'
WHERE id IN ('cmrjgygb3000w04jp7s7n8ssm')
  AND "eventId" = 'cmrjgyght000x04jp7j760dyz'
  AND EXISTS (SELECT 1 FROM "Event" WHERE id = 'cmxowlclh00035xhnha9sedhf');

-- The event's main link becomes its own page, so the extra link to that page goes.
DELETE FROM "EventLink"
WHERE "eventId" = 'cmrjgyght000x04jp7j760dyz'
  AND url = 'https://www.meetup.com/charlotte-hash-house-harriers/events/316284330/'
  AND EXISTS (SELECT 1 FROM "Event" WHERE id = 'cmxowlclh00035xhnha9sedhf');

UPDATE "Event"
SET "sourceUrl" = 'https://www.meetup.com/charlotte-hash-house-harriers/events/316284330/',
    "endTime" = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmrjgyght000x04jp7j760dyz'
  AND "sourceUrl" = 'https://www.meetup.com/charlotte-hash-house-harriers/events/315668771/'
  AND EXISTS (SELECT 1 FROM "Event" WHERE id = 'cmxowlclh00035xhnha9sedhf');

-- 2. Copenhagen H3, 21 November 2026 (#3302). Run 2762 took over the AGM & Christmas Party's event and
--    kept its link and its price.
INSERT INTO "Event" (
  id, "kennelId", date, "dateUtc", timezone, title, description, "startTime", "endTime", cost,
  "locationName", "locationAddress", "locationCity", latitude, longitude, "sourceUrl", "trustLevel",
  "createdAt", "updatedAt"
)
SELECT
  'cmxowld5400075xhnspptqf9u', e."kennelId", e.date, TIMESTAMP '2026-11-21 17:30:00', e.timezone,
  r."rawData" ->> 'title', r."rawData" ->> 'description', r."rawData" ->> 'startTime',
  r."rawData" ->> 'endTime', r."rawData" ->> 'cost', r."rawData" ->> 'location',
  r."rawData" ->> 'locationUrl', 'Østerbro', 55.7146953, 12.5862107, r."rawData" ->> 'sourceUrl',
  e."trustLevel", NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Event" e
JOIN "RawEvent" r ON r.id = 'cmu5yhbnr000o04i9q5xwsmrs' AND r."eventId" = e.id
WHERE e.id = 'cmu58szeo001r04l2vsp9bafq'
  AND e."sourceUrl" = 'https://www.google.com/calendar/event?eid=NGg0M2o4N2R0cm85dms5NTFtbzFyMGJiYWkgY2gzLmFyY2hpdmVAbQ'
  AND "runNumber" = 2762
ON CONFLICT DO NOTHING;

INSERT INTO "EventKennel" ("eventId", "kennelId", "isPrimary")
SELECT id, "kennelId", true FROM "Event" WHERE id = 'cmxowld5400075xhnspptqf9u'
ON CONFLICT DO NOTHING;

UPDATE "RawEvent" SET "eventId" = 'cmxowld5400075xhnspptqf9u'
WHERE id IN ('cmu58sz30001q04l22wa13c0b', 'cmu5yhbnr000o04i9q5xwsmrs')
  AND "eventId" = 'cmu58szeo001r04l2vsp9bafq'
  AND EXISTS (SELECT 1 FROM "Event" WHERE id = 'cmxowld5400075xhnspptqf9u');

-- The event's main link becomes its own page, so the extra link to that page goes.
DELETE FROM "EventLink"
WHERE "eventId" = 'cmu58szeo001r04l2vsp9bafq'
  AND url = 'https://www.google.com/calendar/event?eid=NzNsajV2YmRvZWRwOGpqdmVvZnZmZmthbHMgY2gzLmFyY2hpdmVAbQ'
  AND EXISTS (SELECT 1 FROM "Event" WHERE id = 'cmxowld5400075xhnspptqf9u');

UPDATE "Event"
SET "sourceUrl" = 'https://www.google.com/calendar/event?eid=NzNsajV2YmRvZWRwOGpqdmVvZnZmZmthbHMgY2gzLmFyY2hpdmVAbQ',
    cost = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmu58szeo001r04l2vsp9bafq'
  AND "sourceUrl" = 'https://www.google.com/calendar/event?eid=NGg0M2o4N2R0cm85dms5NTFtbzFyMGJiYWkgY2gzLmFyY2hpdmVAbQ'
  AND EXISTS (SELECT 1 FROM "Event" WHERE id = 'cmxowld5400075xhnspptqf9u');

-- 3. Corpus Christi H3, 26 September 2026 (#3359). "Full moon" took over the "Wedding dress trail"
--    event in Galveston and kept its link. The calendar gives that trail no time, and the app pins no
--    run on a whole town, so it gets no pin.
INSERT INTO "Event" (
  id, "kennelId", date, "dateUtc", timezone, title, description, "startTime", "endTime", cost,
  "locationName", "locationAddress", "locationCity", latitude, longitude, "sourceUrl", "trustLevel",
  "createdAt", "updatedAt"
)
SELECT
  'cmxowld9a00095xhng8ed3ep7', e."kennelId", e.date, TIMESTAMP '2026-09-26 12:00:00', e.timezone,
  r."rawData" ->> 'title', r."rawData" ->> 'description', r."rawData" ->> 'startTime',
  r."rawData" ->> 'endTime', r."rawData" ->> 'cost', r."rawData" ->> 'location',
  r."rawData" ->> 'locationUrl', NULL, NULL, NULL, r."rawData" ->> 'sourceUrl',
  e."trustLevel", NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Event" e
JOIN "RawEvent" r ON r.id = 'cmtf5x7vt000w04lbjwa8mz1o' AND r."eventId" = e.id
WHERE e.id = 'cmtf5x85s000x04lbysrmyexp'
  AND e."sourceUrl" = 'https://www.google.com/calendar/event?eid=djdpOHRlMWM3b2FpdHVuM2Fub3YyYWY2dDQgYzJoM2hhc2hAbQ'
  AND title = 'Full moon'
ON CONFLICT DO NOTHING;

INSERT INTO "EventKennel" ("eventId", "kennelId", "isPrimary")
SELECT id, "kennelId", true FROM "Event" WHERE id = 'cmxowld9a00095xhng8ed3ep7'
ON CONFLICT DO NOTHING;

UPDATE "RawEvent" SET "eventId" = 'cmxowld9a00095xhng8ed3ep7'
WHERE id IN ('cmtf5x7vt000w04lbjwa8mz1o')
  AND "eventId" = 'cmtf5x85s000x04lbysrmyexp'
  AND EXISTS (SELECT 1 FROM "Event" WHERE id = 'cmxowld9a00095xhng8ed3ep7');

-- The event's main link becomes its own page, so the extra link to that page goes.
DELETE FROM "EventLink"
WHERE "eventId" = 'cmtf5x85s000x04lbysrmyexp'
  AND url = 'https://www.google.com/calendar/event?eid=cnRzMWpvc2htZXJhcjZoZm5lYWk2MG1lbW8gYzJoM2hhc2hAbQ'
  AND EXISTS (SELECT 1 FROM "Event" WHERE id = 'cmxowld9a00095xhng8ed3ep7');

UPDATE "Event"
SET "sourceUrl" = 'https://www.google.com/calendar/event?eid=cnRzMWpvc2htZXJhcjZoZm5lYWk2MG1lbW8gYzJoM2hhc2hAbQ',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmtf5x85s000x04lbysrmyexp'
  AND "sourceUrl" = 'https://www.google.com/calendar/event?eid=djdpOHRlMWM3b2FpdHVuM2Fub3YyYWY2dDQgYzJoM2hhc2hAbQ'
  AND EXISTS (SELECT 1 FROM "Event" WHERE id = 'cmxowld9a00095xhng8ed3ep7');

-- 4. Corpus Christi H3, 11 July 2026 (#3360). The weekly "C2H3" entry, which names no venue or hare,
--    wrote its title, time and text over "Bikini Trail". It stays one event: the trail's details come
--    back, and the two links swap places.
UPDATE "EventLink" l
SET url = 'https://www.google.com/calendar/event?eid=OWg3YTV2ZzZhdWdhNTlwcTNjdGhjOTd2bG9fMjAyNjA3MTFUMTkwMDAwWiBjMmgzaGFzaEBt'
FROM "Event" e
WHERE e.id = l."eventId"
  AND e.id = 'cmmqbep0j006504l2kgt4eyzb'
  AND e.title = 'C2H3'
  AND e."sourceUrl" = 'https://www.google.com/calendar/event?eid=OWg3YTV2ZzZhdWdhNTlwcTNjdGhjOTd2bG9fMjAyNjA3MTFUMTkwMDAwWiBjMmgzaGFzaEBt'
  AND l.url = 'https://www.google.com/calendar/event?eid=NDAxcWY2YzRzYm81bmw2aTczcnExbmpjZzAgYzJoM2hhc2hAbQ';

UPDATE "Event" e
SET title = r."rawData" ->> 'title',
    description = r."rawData" ->> 'description',
    "startTime" = r."rawData" ->> 'startTime',
    "dateUtc" = TIMESTAMP '2026-07-11 18:00:00',
    "sourceUrl" = r."rawData" ->> 'sourceUrl',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "RawEvent" r
WHERE r.id = 'cmraygi98000r04l8o7d6sx94'
  AND r."eventId" = e.id
  AND e.id = 'cmmqbep0j006504l2kgt4eyzb'
  AND e.title = 'C2H3'
  AND e."sourceUrl" = 'https://www.google.com/calendar/event?eid=OWg3YTV2ZzZhdWdhNTlwcTNjdGhjOTd2bG9fMjAyNjA3MTFUMTkwMDAwWiBjMmgzaGFzaEBt';

-- 5. EWH3 #1534, #1547 and #1548 (#3693) are Thursday evening runs, not weekends.
UPDATE "Event"
SET "endDate" = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE (id, "endDate") IN (
  ('cmlrh0fy8004k04jx6w31vlma', TIMESTAMP '2026-09-07 12:00:00'),
  ('cmlrh0fzt004q04jxvhq0h59t', TIMESTAMP '2026-09-26 12:00:00'),
  ('cmlrh0g0h004s04jx7hd5ktfa', TIMESTAMP '2026-10-03 12:00:00')
);

COMMIT;
