-- Ben Franklin Mob: put the website's runs on the date they were held. Refs #3172.
--
-- Until #3533 (16 Dec 2026) the website reader gave July-December dates the year before, so each 2026 run was
-- stored in 2025 while its real date kept only the calendar's "BFMH3 Weekly Hash". The site has dropped those runs, so
-- no scrape can repair them. The event already on the real date is kept (it holds the
-- calendar's rows and links); the misdated one gives it its details and is deleted.
--
--   replace  21  #1168, #1170-1179, #1181-1190 fill the weekly placeholder
--   fill      2  #1169 and #1180: the real date has its own title and text, so only blank fields are filled
--   drop      6  the real date already has the details
--   and two 2025 calendar events a misdated row wrote over get their details back; one is then cancelled (4, 5)
--
-- DATA-ONLY. A pair is skipped if an event moved, was cancelled or edited by an admin, the kept one has been filled
-- since (30 Dec 2026), or anyone is recorded on the misdated one. A re-run changes nothing. Stored rows are only pointed
-- at the right event; their data is untouched.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- start_time: the calendar's 19:00, except where the page gives another start (#1168, #1174, #1188). #1170 and #1171
-- stored the 19:30 pack-off, but their pages say "7pm gather". date_utc is its composeUtcStart. NULL = leave as is.
CREATE TEMP TABLE bfm_pair ON COMMIT DROP AS
SELECT v.*
FROM (VALUES
  ('replace', 1168, 'cmqidm62i000404jl1ix23y77', 'cmn3aoud300v104lh99uawu62', DATE '2026-07-09', '19:30', TIMESTAMP '2026-07-09 23:30:00'),
  ('replace', 1170, 'cmr0yc8o0000304jx4zpyows9', 'cmn3aouer00v604lhbfyskav0', DATE '2026-07-23', '19:00', TIMESTAMP '2026-07-23 23:00:00'),
  ('replace', 1171, 'cmr9izdig000504l7vd8qy576', 'cmn3aoufp00v904lh927rbjlk', DATE '2026-07-30', '19:00', TIMESTAMP '2026-07-30 23:00:00'),
  ('replace', 1172, 'cmrf8qoui002204k3mhvpe6yq', 'cmn3aougc00vb04lh4xvlvmkf', DATE '2026-08-06', '19:00', TIMESTAMP '2026-08-06 23:00:00'),
  ('replace', 1173, 'cmrs3pcp1001t04lcjuvyz5k3', 'cmn3aouhc00ve04lhy55uhfcr', DATE '2026-08-13', '19:00', TIMESTAMP '2026-08-13 23:00:00'),
  ('replace', 1174, 'cmrz8wmh7000404jsxj5jqxiw', 'cmn3aoui300vg04lh7kio3tp5', DATE '2026-08-20', '19:30', TIMESTAMP '2026-08-20 23:30:00'),
  ('replace', 1175, 'cmsdjb4ce000504jlufj924z8', 'cmn3aouj000vj04lhp1zgnh0g', DATE '2026-08-27', '19:00', TIMESTAMP '2026-08-27 23:00:00'),
  ('replace', 1176, 'cmsnje4ol002704l4yr14ijww', 'cmn3aoujs00vl04lh43qn6ssb', DATE '2026-09-03', '19:00', TIMESTAMP '2026-09-03 23:00:00'),
  ('replace', 1177, 'cmthjn2c5000404l4j4y70jcc', 'cmn3aoukk00vn04lhecbjs78o', DATE '2026-09-10', '19:00', TIMESTAMP '2026-09-10 23:00:00'),
  ('replace', 1178, 'cmt7jk10z001w04ickaqw8dc2', 'cmn3aoulj00vq04lhlf66eye8', DATE '2026-09-17', '19:00', TIMESTAMP '2026-09-17 23:00:00'),
  ('replace', 1179, 'cmthjn2fu000604l4h1yxd2tg', 'cmn3aoum800vs04lh9cmixhtn', DATE '2026-09-24', '19:00', TIMESTAMP '2026-09-24 23:00:00'),
  ('replace', 1181, 'cmu2z8rb7000604l9sie6rdgs', 'cmn3aouo000vx04lh3jgy1vgr', DATE '2026-10-08', '19:00', TIMESTAMP '2026-10-08 23:00:00'),
  ('replace', 1182, 'cmua4g2fu000504jspvtu5r6q', 'cmn3aoup300w004lhhecpmik1', DATE '2026-10-15', '19:00', TIMESTAMP '2026-10-15 23:00:00'),
  ('replace', 1183, 'cmuvk1vta000404jsej7h2kxc', 'cmn3aoupw00w204lhfmxne23y', DATE '2026-10-22', '19:00', TIMESTAMP '2026-10-22 23:00:00'),
  ('replace', 1184, 'cmuvk1vvx000604jsp48bdkgx', 'cmn3aour200w504lhtimyq39w', DATE '2026-10-29', '19:00', TIMESTAMP '2026-10-29 23:00:00'),
  ('replace', 1185, 'cmv44p0k9001m04i1uh5f4qm7', 'cmn3aourv00w704lhhwr6m0dl', DATE '2026-11-05', '19:00', TIMESTAMP '2026-11-06 00:00:00'),
  ('replace', 1186, 'cmve4rylk000504jm8iud08oa', 'cmn3aousk00w904lhmctt8h7n', DATE '2026-11-12', '19:00', TIMESTAMP '2026-11-13 00:00:00'),
  ('replace', 1187, 'cmvqzqm33000504jyx9rh0ev2', 'cmn3aoutw00wc04lhqnjwl2nk', DATE '2026-11-19', '19:00', TIMESTAMP '2026-11-20 00:00:00'),
  ('replace', 1188, 'cmw0ztk9k000404lbwd49vnh3', 'cmn3aouup00we04lh8t8fvbrw', DATE '2026-11-26', '09:45', TIMESTAMP '2026-11-26 14:45:00'),
  ('replace', 1189, 'cmw850roy000308l1qxr8ag92', 'cmn3aouvo00wh04lh3uvmfx7t', DATE '2026-12-03', '19:00', TIMESTAMP '2026-12-04 00:00:00'),
  ('replace', 1190, 'cmwjkjhkf002708l5pcza2i01', 'cmn3aouwe00wj04lh0cuytx6k', DATE '2026-12-10', '19:00', TIMESTAMP '2026-12-11 00:00:00'),
  ('fill', 1169, 'cmq8dj5au000304jjznek5j0p', 'cmn3aoue400v404lhxjw88grw', DATE '2026-07-16', NULL, NULL),
  ('fill', 1180, 'cmori9a3l000804l74r86jm1f', 'cmn3aoun600vv04lhtqht5nud', DATE '2026-10-01', NULL, NULL),
  ('drop', NULL, 'cmm1odtzc002i04l4ycabb4it', 'cmlk19xrl000f04jomt90up7x', DATE '2025-10-23', NULL, NULL),
  ('drop', NULL, 'cmm1odtyr002g04l4tpbvv879', 'cmnnqhdkp001o04l14wpzhmg5', DATE '2026-08-08', NULL, NULL),
  ('drop', 1191, 'cmws56ngi000308l2hs4mi6fu', 'cmn3aouxh00wm04lh5tyhlv3e', DATE '2026-12-17', NULL, NULL),
  ('drop', NULL, 'cmx6fl52c002h08l6uvnntfe7', 'cmn3aouy500wo04lhht0zx6wd', DATE '2026-12-24', NULL, NULL),
  ('drop', NULL, 'cmxc5cmsu000408js4u5i73yg', 'cmn3aouz600wr04lhj8jesrj7', DATE '2026-12-31', NULL, NULL),
  ('drop', NULL, 'cmxkpzpgp002e08l2glp8gp36', 'cmn3aouzx00wt04lh1oe4acj7', DATE '2027-01-07', NULL, NULL)
) AS v(mode, run_number, wrong_id, right_id, run_date, start_time, date_utc)
JOIN "Event" w ON w.id = v.wrong_id
JOIN "Event" r ON r.id = v.right_id AND r."kennelId" = w."kennelId"
JOIN "Kennel" k ON k.id = r."kennelId" AND k."kennelCode" = 'bfm'
WHERE w.date::date = (v.run_date - INTERVAL '1 year')::date
  AND r.date::date = v.run_date
  AND w.status = 'CONFIRMED' AND r.status = 'CONFIRMED'
  AND w."runNumber" IS NOT DISTINCT FROM v.run_number
  AND w."adminAuditLog" IS NULL AND r."adminAuditLog" IS NULL
  AND (v.mode <> 'replace' OR (r.title = 'BFMH3 Weekly Hash' AND r."trustLevel" = 7
    AND r."runNumber" IS NULL AND r."haresText" IS NULL AND r."locationName" IS NULL))
  AND (v.mode <> 'fill' OR (r."runNumber" IS NULL AND r."locationName" IS NULL))
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = w.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = w.id)
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = w.id)
  AND NOT EXISTS (SELECT 1 FROM "Event" c WHERE c."parentEventId" = w.id)
  AND NOT EXISTS (SELECT 1 FROM "RawEvent" x JOIN "Source" s ON s.id = x."sourceId"
                  WHERE x."eventId" = w.id AND s.name <> 'BFM Website');

-- 1. The weekly placeholder becomes the run (21). Three titles are the page's "The Boring Part: When: ..." block, and
--    #1184's hares say "Open!": those stay as the placeholder has them.
UPDATE "Event" r
SET "runNumber" = w."runNumber",
    title = CASE WHEN w.title LIKE 'The Boring Part:%' THEN r.title ELSE w.title END,
    "haresText" = NULLIF(w."haresText", 'Open!'),
    "locationName" = w."locationName", "locationStreet" = w."locationStreet", "locationCity" = w."locationCity",
    "locationAddress" = w."locationAddress", latitude = w.latitude, longitude = w.longitude,
    description = COALESCE(w.description, r.description),
    "startTime" = p.start_time, "dateUtc" = p.date_utc,
    "endTime" = CASE WHEN p.start_time < '12:00' THEN NULL ELSE r."endTime" END, -- the calendar's 22:00
    "trustLevel" = w."trustLevel", "isScheduleOnly" = false,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM bfm_pair p
JOIN "Event" w ON w.id = p.wrong_id
WHERE r.id = p.right_id AND p.mode = 'replace';

-- Like the runs merged normally: the calendar entry stays the event's page, and the website is a link.
INSERT INTO "EventLink" (id, "eventId", url, label, "sourceId")
SELECT 'mig_bfm_web_' || p.run_number, p.right_id, 'https://benfranklinmob.com', 'benfranklinmob.com', s.id
FROM bfm_pair p JOIN "Source" s ON s.name = 'BFM Website'
WHERE p.mode = 'replace'
ON CONFLICT DO NOTHING;

-- 2. #1169 and #1180 (2).
UPDATE "Event" r
SET "runNumber" = w."runNumber",
    "haresText" = COALESCE(r."haresText", w."haresText"),
    "locationName" = w."locationName", "locationStreet" = w."locationStreet", "locationCity" = w."locationCity",
    "locationAddress" = w."locationAddress", latitude = w.latitude, longitude = w.longitude,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM bfm_pair p
JOIN "Event" w ON w.id = p.wrong_id
WHERE r.id = p.right_id AND p.mode = 'fill';

-- 3. The stored website rows and links follow the run (the rows also keep the schedule-only flag right); then the 29
--    misdated events go. EventKennel goes with them.
UPDATE "RawEvent" x SET "eventId" = p.right_id FROM bfm_pair p WHERE x."eventId" = p.wrong_id;
UPDATE "EventLink" l SET "eventId" = p.right_id
FROM bfm_pair p WHERE l."eventId" = p.wrong_id
  AND NOT EXISTS (SELECT 1 FROM "EventLink" o WHERE o."eventId" = p.right_id AND o.url = l.url);
DELETE FROM "Event" e USING bfm_pair p WHERE e.id = p.wrong_id;

-- 4. 16 Oct 2025 was an ordinary weekly run. Its hares belong to the Philly Full Moon run of 16 Oct 2026.
CREATE TEMP TABLE bfm_full_moon ON COMMIT DROP AS
SELECT w.id AS wrong_id, r.id AS right_id
FROM "Event" w JOIN "Event" r ON r.id = 'cmxi3osww000e08l0pq7nl6u3'
WHERE w.id = 'cmlk19zmp003k04jo1atoicrd' AND w.date::date = DATE '2025-10-16'
  AND w."haresText" = 'Philly Full Moon with Cunterfeit Bills' AND w."adminAuditLog" IS NULL
  AND r.date::date = DATE '2026-10-16' AND r."haresText" IS NULL AND r."adminAuditLog" IS NULL;

UPDATE "Event" e
SET "haresText" = NULL, "trustLevel" = 7, "isScheduleOnly" = true, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM bfm_full_moon m WHERE e.id = m.wrong_id;
UPDATE "Event" e
SET "haresText" = 'Cunterfeit Bills', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM bfm_full_moon m WHERE e.id = m.right_id;
UPDATE "RawEvent" x SET "eventId" = m.right_id
FROM bfm_full_moon m WHERE x.id = 'cmuip36nr002p04jpdife1cia' AND x."eventId" = m.wrong_id;
UPDATE "EventLink" l SET "eventId" = m.right_id
FROM bfm_full_moon m WHERE l.id = 'cmuip36r3002r04jplayihlan' AND l."eventId" = m.wrong_id;

-- 5. The Marathon Beer Check is on 22 Nov 2026, which has its own event. What is left on 22 Nov 2025 is the calendar's
--    copy of a Philly H3 run that Philly H3 already lists, so it is cancelled like BFM's 37 other "Philly Hash" copies.
CREATE TEMP TABLE bfm_marathon ON COMMIT DROP AS
SELECT w.id AS wrong_id, r.id AS right_id, c."rawData"->>'sourceUrl' AS calendar_url
FROM "Event" w
JOIN "Event" r ON r.id = 'cmr5pxkf5000823hn9rdxn3yn'
JOIN "RawEvent" c ON c.id = 'cmnnqhco6000p04l1vwpvqf34' AND c."eventId" = w.id
WHERE w.id = 'cmm1odtzt002k04l4zp9rp6rl' AND w.date::date = DATE '2025-11-22'
  AND w.title = 'Marathon Beer Check' AND w."adminAuditLog" IS NULL
  AND r.date::date = DATE '2026-11-22' AND r.title = 'Marathon Beer Check'
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = w.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = w.id);

UPDATE "Event" e
SET status = 'CANCELLED', title = 'Philly Hash', "haresText" = NULL, "startTime" = '15:00',
    "dateUtc" = TIMESTAMP '2025-11-22 20:00:00', "sourceUrl" = m.calendar_url, "trustLevel" = 7,
    "isScheduleOnly" = true, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM bfm_marathon m WHERE e.id = m.wrong_id;
UPDATE "RawEvent" x SET "eventId" = m.right_id
FROM bfm_marathon m, "Source" s
WHERE x."eventId" = m.wrong_id AND s.id = x."sourceId" AND s.name = 'BFM Website';
UPDATE "EventLink" l SET "eventId" = m.right_id
FROM bfm_marathon m WHERE l.id = 'cmwjkjhmm002808l5rpa2ja0p' AND l."eventId" = m.wrong_id;

COMMIT;
