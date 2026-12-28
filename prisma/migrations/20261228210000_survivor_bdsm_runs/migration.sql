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
-- Every title names the club. A club that already has a run that day keeps its own, and the row here is left alone.
CREATE TEMP TABLE runs_move ON COMMIT DROP AS
SELECT e.id AS event_id, src.id AS from_id, dst.id AS to_id
FROM (VALUES
  -- Survivor H3: 10, from Gulf Coast H3 (three were taken off the calendar and stay cancelled)
  ('survivor-h3', ARRAY[
    'cmno5hgoe000e04k06lwe95eg', -- 2025-06-14
    'cmy6lzu1f001408i8pbbugbbu', -- 2025-07-12
    'cmno5hgxu000i04k0jjaefzcm', -- 2025-08-09
    'cmy6lzu4l001c08i8gzkz76so', -- 2025-10-11
    'cmno5hi80001204k05egte2z1', -- 2025-12-19
    'cmp5k6v0t000m05jjcpy6uoem', -- 2026-06-06
    'cmy6lzvms001p08i8424eflbd', -- 2026-07-11
    'cmp5k6v21000o05jjiowa8hl7', -- 2026-08-08
    'cmp5k6v33000q05jjk58pftkk', -- 2026-09-12
    'cmp5k6v46000s05jj5y39w9sg' -- 2026-10-10
  ]),
  -- Tuesday Tuesday Tuesday H3: 29, from BDSM H3
  ('t3h3-va', ARRAY[
    'cmnxn1b320021sohn3qk9sbsu', -- 2019-09-17
    'cmnxn1dbk002dsohnvytkpnkx', -- 2019-10-01
    'cmnxn1ei2002jsohnq133w29t', -- 2019-10-08
    'cmnxn1fb0002nsohnzf68j0e4', -- 2019-10-15
    'cmnxn1gd2002tsohn4fa2jmrp', -- 2019-10-22
    'cmnxn1hiv002zsohn69nhsk41', -- 2019-10-29
    'cmnxn1izw0037sohn0xph4pn3', -- 2019-11-05
    'cmnxn1kbx003fsohnekupg7qy', -- 2019-11-12
    'cmnxn1kp7003hsohnf32uz23e', -- 2019-11-26
    'cmnxn1oz80045sohnoes6qzva', -- 2019-12-31
    'cmnxn1qb5004dsohns2wsvc13', -- 2020-01-07
    'cmnxn1r4f004hsohn3qwpqzcb', -- 2020-01-14
    'cmnxn1s5a004nsohne9q1xdvg', -- 2020-01-21
    'cmnxn1v320055sohnyms2imqh', -- 2020-02-11
    'cmnxn1w2v005bsohngshztbhs', -- 2020-02-18
    'cmnxn1wo8005fsohnmk8v4oai', -- 2020-02-25
    'cmnxn1ywd005rsohn2ant7y3b', -- 2020-03-03
    'cmnxn2045005zsohn0a12655n', -- 2020-03-17
    'cmnxn218g0065sohnhswp2ih3', -- 2020-03-24
    'cmnxn22ve006dsohn1obs6jzz', -- 2020-05-19
    'cmnxn23fs006hsohns9gx6xjd', -- 2020-05-26
    'cmnxn23u7006jsohn26pqsryv', -- 2020-06-02
    'cmnxn247m006lsohn672z6s85', -- 2020-06-09
    'cmnxn25g6006tsohnar3qebdy', -- 2020-06-30
    'cmnxn270x0073sohnvoqqp7bc', -- 2020-10-13
    'cmnxn27np0077sohnlie9u2zz', -- 2020-11-10
    'cmnxn28140079sohnn13bf9zw', -- 2020-11-24
    'cmnxn29qz007jsohnr4f0555v', -- 2021-04-20
    'cmmzc17bx000v04jrfff4isvh' -- 2021-05-04
  ]),
  -- HOBO H3: 22, from BDSM H3
  ('hoboh3', ARRAY[
    'cmnxn1ap4001zsohnger1p46l', -- 2019-09-15
    'cmnxn1cy6002bsohnk16awaig', -- 2019-09-29
    'cmnxn1ews002lsohn8wy158q7', -- 2019-10-10
    'cmnxn1gqv002vsohna180cbm1', -- 2019-10-24
    'cmnxn1hwr0031sohn50vp0j52', -- 2019-10-31
    'cmnxn1jdt0039sohn3swtuvvk', -- 2019-11-07
    'cmnxn1l2j003jsohn72v3g98i', -- 2019-11-28
    'cmnxn1ltk003nsohng6pusy4i', -- 2019-12-05
    'cmnxn1mie003rsohn2ae9hgmp', -- 2019-12-19
    'cmnxn1pl70049sohn685z76wi', -- 2020-01-02
    'cmnxn1rhz004jsohnhltsqxnv', -- 2020-01-16
    'cmnxn1t6x004tsohnid7wi2zt', -- 2020-01-30
    'cmnxn1vgl0057sohnczr4cy0x', -- 2020-02-13
    'cmnxn1x30005hsohnprn2rom7', -- 2020-02-27
    'cmnxn1zkk005vsohnfko78foh', -- 2020-03-12
    'cmnxn21jp0067sohnio35xc1u', -- 2020-03-26
    'cmnxn223v0069sohnuzlqo9lx', -- 2020-04-12
    'cmnxn22hb006bsohnoi3s282w', -- 2020-04-26
    'cmnxn238b006fsohnnvqbpcp6', -- 2020-05-24
    'cmnxn25t4006vsohnu5uuq0zf', -- 2020-07-05
    'cmnxn26sd0071sohn5iyae8ka', -- 2020-10-08
    'cmmzc174g000t04jrw6ibjqhl' -- 2021-05-09
  ]),
  -- Tidewater H3: 18, from BDSM H3
  ('twh3', ARRAY[
    'cmnxn19y1001vsohn2yd7u0su', -- 2019-09-12
    'cmnxn1c720027sohn3sb9clqa', -- 2019-09-26
    'cmnxn1e4b002hsohnv9yrc59o', -- 2019-10-06
    'cmnxn1h4z002xsohnwzlee9b0', -- 2019-10-26
    'cmnxn1img0035sohnbmi66hij', -- 2019-11-03
    'cmnxn1jzn003dsohnbwoh4ztn', -- 2019-11-10
    'cmnxn1pwy004bsohnqdzazuh0', -- 2020-01-05
    'cmnxn1rw1004lsohnon657uqd', -- 2020-01-19
    'cmnxn1stj004rsohnha49gptz', -- 2020-01-26
    'cmnxn1uuk0053sohnrf18mbnc', -- 2020-02-09
    'cmnxn1vu70059sohnu030rpf3', -- 2020-02-16
    'cmnxn1yix005psohnaxyf8y8f', -- 2020-03-01
    'cmnxn20uv0063sohndnr1klmv', -- 2020-03-21
    'cmnxn24ku006nsohnmjvake1u', -- 2020-06-11
    'cmnxn266j006xsohnzraau0l3', -- 2020-07-16
    'cmnxn290w007fsohnl8au8b4u', -- 2021-04-15
    'cmnxn2a4v007lsohn3uprniji', -- 2021-04-22
    'cmnxn2aha007nsohn1wafs0dk' -- 2021-04-29
  ]),
  -- Virginia Beach Full Moon H3: 4, from BDSM H3
  ('vbfmh3', ARRAY[
    'cmnxn1mvp003tsohncsqglt8j', -- 2019-12-20
    'cmnxn1txw004xsohnj04adekx', -- 2020-02-07
    'cmnxn20hp0061sohnff0vz8kf', -- 2020-03-20
    'cmmzc17pr000z04jrqegyo2w4' -- 2021-04-30
  ])
) AS v(to_code, event_ids)
JOIN "Kennel" dst ON dst."kennelCode" = v.to_code
JOIN "Event" e ON e.id = ANY (v.event_ids)
JOIN "Kennel" src ON src.id = e."kennelId" AND src."kennelCode" IN ('gch3', 'bdsmh3')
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
    'cmnxn16gk001bsohn06o92p77', -- 2019-01-01
    'cmnxn173k001fsohnq10mjled', -- 2019-01-26
    'cmnxn17co001hsohn2h2kswsq', -- 2019-02-06
    'cmnxn17re001jsohnmpb7uld4', -- 2019-05-04
    'cmnxn182p001lsohnswjnw5ny', -- 2019-05-18
    'cmnxn18fw001nsohn2qeb2xu3', -- 2019-05-19
    'cmnxn18u0001psohncuipec0s', -- 2019-06-01
    'cmnxn1989001rsohnvc4uxd1c', -- 2019-07-27
    'cmnxn19gr001tsohn8e9vs4z3', -- 2019-09-07
    'cmnxn1bsc0025sohnh2yb6jf9', -- 2019-09-21
    'cmnxn1ckq0029sohngvjrb363', -- 2019-09-28
    'cmnxn1dp6002fsohnnpd0tbhx', -- 2019-10-05
    'cmnxn1fxr002rsohn04ionhxi', -- 2019-10-19
    'cmnxn1i9v0033sohnkuxb7z26', -- 2019-11-02
    'cmnxn1jmq003bsohne3taqwxx', -- 2019-11-09
    'cmnxn1lgk003lsohn9cn7n4qa', -- 2019-11-30
    'cmnxn1nye003zsohndcjsy7cz', -- 2019-12-28
    'cmnxn1p790047sohnw3a2ph1l', -- 2020-01-01
    'cmnxn1qou004fsohnxwzjwljw', -- 2020-01-11
    'cmnxn1sik004psohnopzqj3v2', -- 2020-01-25
    'cmnxn1u8i004zsohnnqaf9n9u', -- 2020-02-08
    'cmnxn1wbh005dsohn2ggrz3v4', -- 2020-02-22
    'cmnxn1xbq005jsohnnn93bc2p', -- 2020-02-29
    'cmnxn1y5c005nsohnqwfktfa8', -- 2020-03-01
    'cmnxn1z7s005tsohnm68kd4is', -- 2020-03-07
    'cmnxn24ts006psohna1sv3oaq', -- 2020-06-13
    'cmnxn252v006rsohnfj4wulia', -- 2020-06-27
    'cmnxn26fg006zsohnnt8l7vso', -- 2020-09-19
    'cmnxn279g0075sohn82057364', -- 2020-10-17
    'cmnxn28nx007dsohnshjhbjo2', -- 2021-04-03
    'cmnxn29df007hsohnpspsrkkz', -- 2021-04-17
    'cmmzc17jk000x04jrzkwyhn5n', -- 2021-05-01
    'cmmzc16wy000r04jr3io6uioh', -- 2021-05-15
    'cmmzc16op000p04jr2hmay2z4', -- 2021-05-23
    'cmmzc16b2000l04jrbtywbq5j' -- 2021-05-29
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
