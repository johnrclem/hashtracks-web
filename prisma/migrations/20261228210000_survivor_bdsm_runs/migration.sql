-- Survivor H3 gets its page and its runs back, and the runs on BDSM H3's page go to the clubs that held them. BDSM's
-- page keeps its own runs and 15 whose title names no club with a page here.
--
-- Gulf Coast H3's calendar lists Survivor H3's runs (10 since June 2025), which showed as Gulf Coast's. Survivor was
-- hidden in Nov 2026 because its Facebook source never produced an event; the calendar is a source that works.
-- BDSM H3's Meetup group (off since Nov 2026) advertised every Hampton Roads club's runs, and all were filed as BDSM's.
--
-- DATA-ONLY. Rows are guarded on their current kennel or status, so a second run changes nothing. No event
-- with check-ins is cancelled, and none is deleted.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Survivor H3's page (1 row). Its website answers with a server error; its Facebook page is live.
UPDATE "Kennel"
SET "isHidden" = false, website = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'survivor-h3' AND "isHidden";

-- 2. Route Gulf Coast's calendar (1 row), and link the kennel its pattern names (1 row)
UPDATE "Source"
SET config = config || '{"kennelPatterns": [["\\bSurvivor\\b", "survivor-h3"]]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmno3zvom001cdshnvclhh0qh' AND NOT config ? 'kennelPatterns';

INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_gch3_cal_survivor', s.id, k.id
FROM "Source" s
JOIN "Kennel" k ON k."kennelCode" = s.config->'kennelPatterns'->0->>1
WHERE s.id = 'cmno3zvom001cdshnvclhh0qh'
ON CONFLICT DO NOTHING;

-- 3. Runs filed under the wrong kennel (83) --------------------------------------------------------------------
-- By the club the title names: from Gulf Coast H3 to Survivor, from BDSM H3 to the others. A club that already has a run
-- that day keeps its own, and the row here is left alone. Neither page gets such a title again: the calendar now routes
-- them, and BDSM's Meetup source is off.
CREATE TEMP TABLE runs_move ON COMMIT DROP AS
SELECT e.id AS event_id, src.id AS from_id, dst.id AS to_id
FROM (VALUES
  ('gch3', 'survivor-h3', '^Survivor'), -- 10, three of them off the calendar and cancelled
  (NULL, 't3h3-va', 'Tuesday|T3H3'), -- 29
  (NULL, 'hoboh3', 'HOBO'), -- 22
  (NULL, 'twh3', '\mTH3\M|Tidewater H3|Tidewater Hash House Harriers'), -- 18
  (NULL, 'vbfmh3', 'Full ?moon H3') -- 4
) AS v(from_code, to_code, title_names)
JOIN "Kennel" dst ON dst."kennelCode" = v.to_code
JOIN "Kennel" src ON src."kennelCode" = COALESCE(v.from_code, 'bdsmh3')
JOIN "Event" e ON e."kennelId" = src.id AND e.title ~* v.title_names
WHERE NOT EXISTS (
  SELECT 1 FROM "Event" o WHERE o."kennelId" = dst.id AND o.date = e.date AND o.status = 'CONFIRMED'
);

-- Only one primary kennel per event is allowed, and the old kennel wasn't a co-host.
DELETE FROM "EventKennel" ek USING runs_move m WHERE ek."eventId" = m.event_id AND ek."kennelId" = m.from_id;

INSERT INTO "EventKennel" ("eventId", "kennelId", "isPrimary")
SELECT event_id, to_id, true FROM runs_move
ON CONFLICT ("eventId", "kennelId") DO UPDATE SET "isPrimary" = true;

UPDATE "Event" e
SET "kennelId" = m.to_id, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM runs_move m
WHERE e.id = m.event_id;

-- 4. Second cards on BDSM H3's page of a run Fort Eustis H3 lists itself that day (35) ----------------------------
-- Each pair was matched by run number, name or both.
CREATE TEMP TABLE second_cards ON COMMIT DROP AS
SELECT b.id AS second_id, f.id AS kept_id
FROM unnest(ARRAY[
  'cmnxn16gk001bsohn06o92p77', 'cmnxn173k001fsohnq10mjled', 'cmnxn17co001hsohn2h2kswsq', 'cmnxn17re001jsohnmpb7uld4', 'cmnxn182p001lsohnswjnw5ny', -- 2019-01-01 to 2019-05-18
  'cmnxn18fw001nsohn2qeb2xu3', 'cmnxn18u0001psohncuipec0s', 'cmnxn1989001rsohnvc4uxd1c', 'cmnxn19gr001tsohn8e9vs4z3', 'cmnxn1bsc0025sohnh2yb6jf9', -- 2019-05-19 to 2019-09-21
  'cmnxn1ckq0029sohngvjrb363', 'cmnxn1dp6002fsohnnpd0tbhx', 'cmnxn1fxr002rsohn04ionhxi', 'cmnxn1i9v0033sohnkuxb7z26', 'cmnxn1jmq003bsohne3taqwxx', -- 2019-09-28 to 2019-11-09
  'cmnxn1lgk003lsohn9cn7n4qa', 'cmnxn1nye003zsohndcjsy7cz', 'cmnxn1p790047sohnw3a2ph1l', 'cmnxn1qou004fsohnxwzjwljw', 'cmnxn1sik004psohnopzqj3v2', -- 2019-11-30 to 2020-01-25
  'cmnxn1u8i004zsohnnqaf9n9u', 'cmnxn1wbh005dsohn2ggrz3v4', 'cmnxn1xbq005jsohnnn93bc2p', 'cmnxn1y5c005nsohnqwfktfa8', 'cmnxn1z7s005tsohnm68kd4is', -- 2020-02-08 to 2020-03-07
  'cmnxn24ts006psohna1sv3oaq', 'cmnxn252v006rsohnfj4wulia', 'cmnxn26fg006zsohnnt8l7vso', 'cmnxn279g0075sohn82057364', 'cmnxn28nx007dsohnshjhbjo2', -- 2020-06-13 to 2021-04-03
  'cmnxn29df007hsohnpspsrkkz', 'cmmzc17jk000x04jrzkwyhn5n', 'cmmzc16wy000r04jr3io6uioh', 'cmmzc16op000p04jr2hmay2z4', 'cmmzc16b2000l04jrbtywbq5j' -- 2021-04-17 to 2021-05-29
]) AS v(event_id)
JOIN "Event" b ON b.id = v.event_id AND b.status <> 'CANCELLED'
JOIN "Kennel" f_kennel ON f_kennel."kennelCode" = 'feh3'
JOIN LATERAL (
  -- The closest start: two of these days have two Fort Eustis cards.
  SELECT o.id FROM "Event" o
  WHERE o."kennelId" = f_kennel.id AND o.date = b.date AND o.status = 'CONFIRMED'
  ORDER BY abs(EXTRACT(EPOCH FROM o."startTime"::time - b."startTime"::time)), o.id
  LIMIT 1
) f ON true
WHERE b."kennelId" <> f_kennel.id
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = b.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" a WHERE a."eventId" = b.id);

-- Two of the kept cards have no place, and their second card does (2 rows).
UPDATE "Event" e
SET "locationName" = b."locationName", "locationCity" = b."locationCity",
    latitude = b.latitude, longitude = b.longitude, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM second_cards s
JOIN "Event" b ON b.id = s.second_id
WHERE e.id = s.kept_id AND e."locationName" IS NULL AND e.latitude IS NULL AND b."locationName" IS NOT NULL;

UPDATE "Event" e
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM second_cards s
WHERE e.id = s.second_id;

COMMIT;
