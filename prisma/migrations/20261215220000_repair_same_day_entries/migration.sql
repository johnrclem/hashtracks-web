-- Split three events that two same-day entries of one source share, give one run its own details back,
-- and clear three end dates. Refs #3274 #3302 #3359 #3360 #3693.
--
-- Merge used to let a second entry that arrived on a later scrape take over the day's only event
-- (fixed in #3720), and to read an end date from other events announced below a post (#3599, #3721).
-- Neither fix reaches stored rows: an entry stays on an event that already carries its page, and an
-- update without an end date keeps the stored one.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. The shared events. Each keeps its URL and the run its page shows today ("own"); the entry it was
--    first created from ("other") gets an event of its own. Its dateUtc, pin and city are what merge
--    computes for that row. An event is listed only while it still has the title below and the other
--    entry's link, so a re-run finds none and changes nothing.
--    * Charlotte H3, 19 September 2026 (#3274): "DJ Squeaky" has the Yellow Dress trail's link and end time.
--    * Copenhagen H3, 21 November 2026 (#3302): run 2762 has the Christmas party's link and price.
--    * Corpus Christi H3, 26 September 2026 (#3359): "Full moon" has the Wedding dress trail's link. The
--      calendar gives that trail no time, and the app pins no run on a whole town, so it gets no pin.
CREATE TEMP TABLE same_day_split ON COMMIT DROP AS
SELECT
  v.new_id, v.date_utc, v.city, v.lat, v.lng, e.id AS event_id, e."kennelId", e.date, e.timezone, e."trustLevel",
  other."rawData" AS other_row, other."rawData" ->> 'sourceUrl' AS other_url, own."rawData" AS own_row,
  own."rawData" ->> 'sourceUrl' AS own_url, NOW() AT TIME ZONE 'UTC' AS at
FROM (VALUES
  ('cmrjgyght000x04jp7j760dyz', 'DJ Squeaky @ Digital Noir', 'cmtbrrwa9003b04l3qzw08y4e', 'cmrjgygb3000w04jp7s7n8ssm',
   'cmxowlclh00035xhnha9sedhf', TIMESTAMP '2026-09-19 15:00', 'Greenville, SC', 34.8570918, -82.3943389),
  ('cmu58szeo001r04l2vsp9bafq', 'CH3 2762', 'cmxgdx5w8001l08l2s3wsl2kf', 'cmu5yhbnr000o04i9q5xwsmrs',
   'cmxowld5400075xhnspptqf9u', TIMESTAMP '2026-11-21 17:30', 'Østerbro', 55.7146953, 12.5862107),
  ('cmtf5x85s000x04lbysrmyexp', 'Full moon', 'cmudghnc7000u04jpmaj19o9h', 'cmtf5x7vt000w04lbjwa8mz1o',
   'cmxowld9a00095xhng8ed3ep7', TIMESTAMP '2026-09-26 12:00', NULL, NULL, NULL)
) AS v (event_id, title, own_raw, other_raw, new_id, date_utc, city, lat, lng)
JOIN "Event" e ON e.id = v.event_id AND e.title = v.title
JOIN "RawEvent" own ON own.id = v.own_raw AND own."eventId" = e.id
JOIN "RawEvent" other ON other.id = v.other_raw AND other."eventId" = e.id
WHERE e."sourceUrl" = other."rawData" ->> 'sourceUrl';

INSERT INTO "Event" (
  id, "kennelId", date, "dateUtc", timezone, title, description, "startTime", "endTime", cost,
  "locationName", "locationAddress", "locationCity", latitude, longitude, "sourceUrl", "trustLevel",
  "createdAt", "updatedAt"
)
SELECT
  s.new_id, s."kennelId", s.date, s.date_utc, s.timezone, o.title, o.description, o."startTime", o."endTime", o.cost,
  o.location, o."locationUrl", s.city, s.lat, s.lng, s.other_url, s."trustLevel", s.at, s.at
FROM same_day_split s
CROSS JOIN LATERAL jsonb_to_record(s.other_row) AS o (
  title text, description text, "startTime" text, "endTime" text, cost text, location text, "locationUrl" text
)
ON CONFLICT DO NOTHING;

INSERT INTO "EventKennel" ("eventId", "kennelId", "isPrimary")
SELECT new_id, "kennelId", true FROM same_day_split
ON CONFLICT DO NOTHING;

UPDATE "RawEvent" r
SET "eventId" = s.new_id
FROM same_day_split s
WHERE r."eventId" = s.event_id AND r."rawData" ->> 'sourceUrl' = s.other_url;

-- The event's main link becomes its own page, so the extra link to that page goes.
DELETE FROM "EventLink" l
USING same_day_split s
WHERE l."eventId" = s.event_id AND l.url = s.own_url;

UPDATE "Event" e
SET "sourceUrl" = s.own_url, "endTime" = o."endTime", cost = o.cost, "updatedAt" = s.at
FROM same_day_split s
CROSS JOIN LATERAL jsonb_to_record(s.own_row) AS o ("endTime" text, cost text)
WHERE e.id = s.event_id;

-- 2. Corpus Christi H3, 11 July 2026 (#3360). The weekly "C2H3" entry, which names no venue or hare,
--    wrote its title, time and text over "Bikini Trail". It stays one event: the trail's details come
--    back, and the two links swap places.
UPDATE "EventLink" l
SET url = e."sourceUrl"
FROM "Event" e
JOIN "RawEvent" r ON r."eventId" = e.id
WHERE r.id = 'cmraygi98000r04l8o7d6sx94'
  AND e.title = 'C2H3'
  AND l."eventId" = e.id
  AND l.url = r."rawData" ->> 'sourceUrl';

UPDATE "Event" e
SET title = o.title, description = o.description, "startTime" = o."startTime", "sourceUrl" = o."sourceUrl",
    "dateUtc" = TIMESTAMP '2026-07-11 18:00', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "RawEvent" r
CROSS JOIN LATERAL jsonb_to_record(r."rawData") AS o (title text, description text, "startTime" text, "sourceUrl" text)
WHERE r.id = 'cmraygi98000r04l8o7d6sx94'
  AND r."eventId" = e.id
  AND e.title = 'C2H3';

-- 3. EWH3 #1534, #1547 and #1548 (#3693) are Thursday evening runs, not weekends.
UPDATE "Event" e
SET "endDate" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmlrh0fy8004k04jx6w31vlma', TIMESTAMP '2026-09-07 12:00'),
  ('cmlrh0fzt004q04jxvhq0h59t', TIMESTAMP '2026-09-26 12:00'),
  ('cmlrh0g0h004s04jx7hd5ktfa', TIMESTAMP '2026-10-03 12:00')
) AS v (id, wrong_end)
WHERE e.id = v.id AND e."endDate" = v.wrong_end;

COMMIT;
