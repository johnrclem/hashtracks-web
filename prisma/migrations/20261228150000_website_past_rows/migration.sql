-- Past runs of ten club websites that their fixed adapters no longer reach.
-- Refs #3991 #3438 #4056 #4058 #3955 #3956 #3957 #4080 #4081 #4083 #4084 #4001 #4002 #4126 #4127
-- #3839 #3632 #3150.
--
-- DATA-ONLY. The values come from the clubs' own pages, read with the fixed adapters on 27 December
-- 2026; the two exceptions are named below. Each update names the value it replaces, so a re-run
-- changes nothing.
-- Expected on 2026-12-27: 10 runs added; 7 single rows, 101 Penang, 160 + 6 + 30 San Diego and 183 + 1
-- Kansas City updates.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Runs the site listed that were never stored.
--    * The Hague (#3991): the club's hareline table, https://calendar.haguehash.nl/hareline.html.
--    * Ithaca (#4058): headings with a range ("#1131–1132: August 15–16"), from the archived page of
--      15 August 2026.
--    * Gainesville (#3150): the pub crawl was only ever a line on the club's list of upcoming trails,
--      which drops past dates. The line is the one #3150 quotes from it on 26 November 2026.
--    listedAfterDayAt keeps them on: a past run a scrape doesn't list would be cancelled again.

CREATE TEMP TABLE missing_run (
  id text, raw_id text, kennel_id text, source_id text, date timestamp, date_utc timestamp, tz text, fingerprint text, raw jsonb
) ON COMMIT DROP;
INSERT INTO missing_run VALUES
  ('cmy73yp1y3htq23bzslbkmhaj', 'cmy75dhiqxmzxppqwwt9txd5u', 'cmneuxw3m000afjhn15fiolat', 'cmnev2yzl001tfjhnjj12glap', TIMESTAMP '2026-06-17 12:00:00', TIMESTAMP '2026-06-17 17:00:00', 'Europe/Amsterdam', '345230c27abee4a4598d8bbafc330955860f3f242153e4c89bd96c4200ee7fde', '{"date":"2026-06-17","kennelTags":["hagueh3"],"title":"Hague H3 #2425","runNumber":2425,"hares":"Coconut","startTime":"19:00","sourceUrl":"https://haguehash.nl/"}'::jsonb),
  ('cmy7126mnuugoexh7dezbwxsk', 'cmy756ta0ojco2i1ywba3sjkj', 'cmneuxw3m000afjhn15fiolat', 'cmnev2yzl001tfjhnjj12glap', TIMESTAMP '2026-11-22 12:00:00', TIMESTAMP '2026-11-22 13:00:00', 'Europe/Amsterdam', 'fd273dffad485606e0c4351984272006cee20f32e8e1da6690f4c192df7fee7e', '{"date":"2026-11-22","kennelTags":["hagueh3"],"title":"Hague H3 #2447","runNumber":2447,"hares":"Do Me Moore","startTime":"14:00","sourceUrl":"https://haguehash.nl/"}'::jsonb),
  ('cmy7qnt17sndl292ml6e9mt2m', 'cmy7ye889hzoddj4f0qic3y4c', 'cmneuxw3m000afjhn15fiolat', 'cmnev2yzl001tfjhnjj12glap', TIMESTAMP '2026-11-29 12:00:00', TIMESTAMP '2026-11-29 13:00:00', 'Europe/Amsterdam', '124e89aa64f5e4b94bf1678c01d5ce254b98b6b6b0ca749f13bca62f9e8f5f1c', '{"date":"2026-11-29","kennelTags":["hagueh3"],"title":"Hague H3 #2448","runNumber":2448,"hares":"Coconut","startTime":"14:00","sourceUrl":"https://haguehash.nl/"}'::jsonb),
  ('cmy74pt8cyta0vawutjjcnfg9', 'cmy7173du2d2zl232sas942q7', 'cmneuxw3m000afjhn15fiolat', 'cmnev2yzl001tfjhnjj12glap', TIMESTAMP '2026-12-13 12:00:00', TIMESTAMP '2026-12-13 13:00:00', 'Europe/Amsterdam', 'd886f97c54bd59d5f8a485984b36694194efc849baca64d66c3c2a4d775ef1d3', '{"date":"2026-12-13","kennelTags":["hagueh3"],"title":"Hague H3 #2450","runNumber":2450,"hares":"Double Whopper","startTime":"14:00","sourceUrl":"https://haguehash.nl/"}'::jsonb),
  ('cmy753vz6o7g9v19baxu6y5n2', 'cmy73l67ki7r0a9vnixbqmda6', 'cmneuxw3m000afjhn15fiolat', 'cmnev2yzl001tfjhnjj12glap', TIMESTAMP '2026-12-20 12:00:00', TIMESTAMP '2026-12-20 13:00:00', 'Europe/Amsterdam', 'ebd09b78989078e6819b0fc0f8c538a2476c2c428bdde23a52d422182184ace9', '{"date":"2026-12-20","kennelTags":["hagueh3"],"title":"Hague H3 #2451","runNumber":2451,"hares":"Balls on a Dyke","startTime":"14:00","sourceUrl":"https://haguehash.nl/"}'::jsonb),
  ('cmy73ikgvosp37m6b1p3fw6ec', 'cmy74ozui6nkmpv781vfq5a1y', 'cmmr1w4560008fcm9bgu7whbo', 'cmmr1yd7d001bfcm9q37b61l1', TIMESTAMP '2026-08-15 12:00:00', TIMESTAMP '2026-08-16 00:00:00', 'America/New_York', '53a766e834f3606b337340f6696343fb311b5ef82ec9b56ec096cfb0d091c581', '{"date":"2026-08-15","runNumber":1131,"kennelTags":["ih3"],"title":"A Tasty Campout Double Feature","sourceUrl":"http://ithacah3.org/hare-line/","hares":"Tasty","location":"Foster’s Pond, FLNF","startTime":"20:00","cost":"$0 (BYOB)"}'::jsonb),
  ('cmy71bsmcnyv3au0rp3tkavyk', 'cmy76azikon4elx8h6lewz638', 'cmmr1w4560008fcm9bgu7whbo', 'cmmr1yd7d001bfcm9q37b61l1', TIMESTAMP '2026-08-28 12:00:00', TIMESTAMP '2026-08-28 16:00:00', 'America/New_York', '63d2aeebe3bce41c510e62d0557d05ce18c1ef3f4a12ba6800fcc87ef6bd4a3a', '{"date":"2026-08-28","runNumber":1134,"kennelTags":["ih3"],"title":"Yabba Dabba Do Me!","sourceUrl":"http://ithacah3.org/hare-line/","location":"Preolithic McGraw","startTime":"12:00","cost":"$150"}'::jsonb),
  ('cmy75wmnwswdsgknl6sb9ak53', 'cmy72r22w6ildfk08tb03ftuf', 'cmmr1w4560008fcm9bgu7whbo', 'cmmr1yd7d001bfcm9q37b61l1', TIMESTAMP '2026-08-29 12:00:00', TIMESTAMP '2026-08-29 12:00:00', 'America/New_York', 'c0bafed624ef225dd0f5768db298c2bf1c4537910b1a1902bbe7c1ab47a64080', '{"date":"2026-08-29","runNumber":1135,"kennelTags":["ih3"],"title":"Yabba Dabba Do Me!","sourceUrl":"http://ithacah3.org/hare-line/","location":"Preolithic McGraw"}'::jsonb),
  ('cmy74fipz0ge3fer3cdkzisb5', 'cmy757791nio53v5y32b5lzz0', 'cmmr1w4560008fcm9bgu7whbo', 'cmmr1yd7d001bfcm9q37b61l1', TIMESTAMP '2026-08-30 12:00:00', TIMESTAMP '2026-08-30 12:00:00', 'America/New_York', '8cace2aee781d7bfd9f2a987f8bd2bfcfbb1fcd19953332139c9e0789050641d', '{"date":"2026-08-30","runNumber":1136,"kennelTags":["ih3"],"title":"Yabba Dabba Do Me!","sourceUrl":"http://ithacah3.org/hare-line/","location":"Preolithic McGraw"}'::jsonb),
  ('cmy73l56az6tlqj2n21u68cwu', 'cmy739jtenk2cjep2d8jo89cn', 'cmmgffarj000cunm9aciagvtx', 'src_gatr_h3_wordpress', TIMESTAMP '2026-11-27 12:00:00', TIMESTAMP '2026-11-27 12:00:00', 'America/New_York', '7480cd03cc835ec64bbc0bebf609260c84c343f11e38013091fe848756645ba4', '{"date":"2026-11-27","kennelTags":["gatr-h3"],"title":"GATRH3 Gainesville Bartender Adventure Pub Crawl","sourceUrl":"https://gatrh3.wordpress.com/2026/09/19/upcoming-gainesville-hash-trails/"}'::jsonb);

-- Skip a day the kennel has a run on by now, and a kennel or source this database doesn't have.
DELETE FROM missing_run m
WHERE EXISTS (SELECT 1 FROM "Event" e WHERE e."kennelId" = m.kennel_id AND e.date = m.date AND e.status = 'CONFIRMED')
  OR NOT EXISTS (SELECT 1 FROM "Kennel" k WHERE k.id = m.kennel_id)
  OR NOT EXISTS (SELECT 1 FROM "Source" s WHERE s.id = m.source_id);

INSERT INTO "Event" (
  id, "kennelId", date, "dateUtc", timezone, "runNumber", title, "haresText", "locationName", "startTime", cost,
  "sourceUrl", "trustLevel", "listedAfterDayAt", "createdAt", "updatedAt"
)
SELECT m.id, m.kennel_id, m.date, m.date_utc, m.tz, (m.raw ->> 'runNumber')::int, m.raw ->> 'title', m.raw ->> 'hares',
  m.raw ->> 'location', m.raw ->> 'startTime', m.raw ->> 'cost', m.raw ->> 'sourceUrl', s."trustLevel",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM missing_run m JOIN "Source" s ON s.id = m.source_id
ON CONFLICT DO NOTHING;

INSERT INTO "EventKennel" ("eventId", "kennelId", "isPrimary")
SELECT m.id, m.kennel_id, true FROM missing_run m JOIN "Event" e ON e.id = m.id
ON CONFLICT DO NOTHING;

INSERT INTO "RawEvent" (id, "sourceId", "rawData", fingerprint, "scrapedAt", processed, "eventId")
SELECT m.raw_id, m.source_id, m.raw, m.fingerprint, NOW() AT TIME ZONE 'UTC', true, m.id
FROM missing_run m JOIN "Event" e ON e.id = m.id
ON CONFLICT DO NOTHING;

-- 2. Single rows.
-- The Hague, 15 July 2026: "Run # 2429." was read as a title.
UPDATE "Event" SET title = 'Hague H3 #2429', "runNumber" = 2429, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmrjetqf1001904l7s4cpyj0b' AND title = 'Hague H3 — Run # 2429.' AND "runNumber" IS NULL;

-- Christchurch #2664 (#3438): the hare column named the run.
UPDATE "Event" SET title = 'Christmas Run', "haresText" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmwye9q4a000h08l0u146tmvr' AND "haresText" = 'Christmas Run';

-- Ithaca #1138 (#4056): the 27 September 2026 run, filed a second time a year later.
UPDATE "Event" SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmvqmx9sc000304l54jcd9kz7' AND date = TIMESTAMP '2027-09-27 12:00' AND status = 'CONFIRMED';

-- Ithaca #1132 (#4058): the second day of the campout, stored as #1131 and cancelled when the club
-- merged the two days into one heading.
UPDATE "Event"
SET status = 'CONFIRMED', "runNumber" = 1132, title = 'A Tasty Campout Double Feature', "haresText" = 'Tasty',
    "locationName" = 'Foster’s Pond, FLNF', "startTime" = '15:00', "dateUtc" = TIMESTAMP '2026-08-16 19:00',
    "listedAfterDayAt" = NOW() AT TIME ZONE 'UTC', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmq0vgx8r000b04jpezob4ebc' AND status = 'CANCELLED' AND "adminCancelledAt" IS NULL;

-- Glasgow #2249 (#3839): "Sunday 13 December @ 12:30pm".
UPDATE "Event" SET "startTime" = '12:30', "dateUtc" = TIMESTAMP '2026-12-13 12:30', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmuyaop88001s04l5secxst6a' AND "startTime" = '19:00';

-- Auckland, 26 December 2026 (#3632): the day, the time and the notes stood in the venue.
UPDATE "Event"
SET "locationName" = 'Chelsea Sugar works tennis court (the usual spot)',
    description = 'BYOB (bring your own booze!) $5 towards the kitty for nibbles and light food after run',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmx4tr7ep000508jv49ha35v8' AND "locationName" LIKE '26 December (Boxing day), 4pm Chelsea Sugar works%';

-- Humpin' Hash, 20 December 2026 (#4126): "The Run has been Cancelled!!!" was stored as its venue.
UPDATE "Event" SET status = 'CANCELLED', "locationName" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmxrns9ue000u07jq564tdt3v' AND "locationName" = 'The Run has been Cancelled!!!';

-- 3. Penang (#3955 #3956 #3957). The site keeps every past run; these are its hares and venues where
--    the stored run has none or an older one. Runs hared by a group ("Club", "Indians") had no hares.
--    The pins are those other runs at the same map link already carry; a new link gets none.
CREATE TEMP TABLE penang_run (
  id text, old_hares text, old_place text, hares text, place text, url text, lat float8, lng float8, city text
) ON COMMIT DROP;
INSERT INTO penang_run VALUES
  ('cmvfol8dw003104l3m3ibires', NULL, 'Shamrock Beach', 'Club', NULL, NULL, NULL, NULL, NULL),
  ('cmsusyti9004204l1ph2go48n', NULL, 'Yew Bee Estate Temple', 'Indians', NULL, NULL, NULL, NULL, NULL),
  ('cmnqh2yui000i04jsgsxkdo43', 'Excellent Choice', NULL, NULL, 'Shamrock Beach', 'https://maps.app.goo.gl/6sYjGXsrKKKJzsp68', 5.4735413, 100.2735538, 'Tanjung Bungah, Penang'),
  ('cmnqh2ytp000g04jssarpxhfh', 'Blue Cock', 'Shamrock Beach', NULL, 'Restoran Hin Hin Seafood', 'https://maps.app.goo.gl/umZgWkbPwqy7kk948', NULL, NULL, NULL),
  ('cmnqh2yrn000e04jslzvshtgu', 'Biking Sheila', 'Waterfall Rd Big Car Park', NULL, 'Charlie Market', 'https://maps.app.goo.gl/hwMyZsSNQoeNpdcF6', 5.4481835, 100.3006747, 'Taman Erskine, Pulau Pinang'),
  ('cmnqh2yiz000c04jsw3n9kpmd', 'Alagappa', NULL, NULL, 'Waterfall Rd Big Car Park', 'https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7', 5.433034, 100.297005, 'George Town, Penang'),
  ('cmpn02gxr003nmohnaejacbj0', 'Akz Hole', NULL, NULL, 'Turf Club/Retirement Home', 'https://maps.app.goo.gl/qMMDkJSMwE44A3P17', 5.4161485, 100.2948952, 'Jelutong, Penang'),
  ('cmpn02gto003lmohncp5mc1je', 'Stinky Tofu', NULL, NULL, 'Waterfall Rd Big Car Park', 'https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7', 5.433034, 100.297005, 'George Town, Penang'),
  ('cmpn02gpa003jmohnkt3rlnrw', 'General', NULL, NULL, 'Francis Corner', 'https://maps.app.goo.gl/L44cvbGz4vdaSNwo8', 5.4742009, 100.2578039, 'Kawasan Perumahan Sungai Emas, Pulau Pinang'),
  ('cmpn02gkq003hmohnlw5zzklt', NULL, NULL, 'Club', 'Permai Shop lots', 'https://maps.app.goo.gl/nMfQdj4iDXgXLazp7', 5.4540694, 100.2904608, 'Tanjung Bungah, Penang'),
  ('cmpn02ggr003fmohnuu8d2nuj', 'June Bug', NULL, NULL, 'TAR College', 'https://maps.app.goo.gl/UehpVYgSMkbNDFdP9', NULL, NULL, NULL),
  ('cmpn02gcg003dmohnla542i1k', NULL, NULL, 'Chinese', 'Waterfall Rd Big Car Park', 'https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7', 5.433034, 100.297005, 'George Town, Penang'),
  ('cmpn02g84003bmohnx63idnmv', 'Ball Handler', NULL, NULL, 'Waterfall Rd Big Car Park', 'https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7', 5.433034, 100.297005, 'George Town, Penang'),
  ('cmpn02g3s0039mohnm5yz31gq', 'Ball Jangler', NULL, NULL, 'Permai Shop lots', 'https://maps.app.goo.gl/nMfQdj4iDXgXLazp7', 5.4540694, 100.2904608, 'Tanjung Bungah, Penang'),
  ('cmpn02fyz0037mohn3pmx1h5f', 'Nutcracker', NULL, NULL, 'Bkt Gambir', 'https://maps.app.goo.gl/XAtBGAHs7SR9p1TSA', 5.375894499999999, 100.294869, 'Gelugor, Penang'),
  ('cmpn02fut0035mohnkrlkqsha', 'Iceman', NULL, NULL, 'Granito', 'https://maps.app.goo.gl/rxVDNZ4vt7iBBsqy7', 5.4552295, 100.2796626, 'Tanjung Bungah, Penang'),
  ('cmpn02fq60033mohnm9f34tud', 'Puki Merah', NULL, NULL, 'Charlie Market', 'https://maps.app.goo.gl/hwMyZsSNQoeNpdcF6', 5.4481835, 100.3006747, 'Taman Erskine, Pulau Pinang'),
  ('cmpn02fle0031mohntarpxkqd', 'Skinny Hulk', NULL, NULL, 'Permai Shop lots', 'https://maps.app.goo.gl/nMfQdj4iDXgXLazp7', 5.4540694, 100.2904608, 'Tanjung Bungah, Penang'),
  ('cmpn02fgr002zmohnfabbmgmj', 'Speed Hound', NULL, NULL, 'Turf Club/Retirement Home', 'https://maps.app.goo.gl/qMMDkJSMwE44A3P17', 5.4161485, 100.2948952, 'Jelutong, Penang'),
  ('cmpn02fck002xmohnad3a8dog', 'Moshin', NULL, NULL, 'Charlie Market', 'https://maps.app.goo.gl/hwMyZsSNQoeNpdcF6', 5.4481835, 100.3006747, 'Taman Erskine, Pulau Pinang'),
  ('cmpn02f84002vmohnixsjptc4', NULL, NULL, 'Club', NULL, NULL, NULL, NULL, NULL),
  ('cmpn02f2y002tmohn4pgv4qfe', 'Batty Lindy', NULL, NULL, 'Shamrock Beach', 'https://maps.app.goo.gl/6sYjGXsrKKKJzsp68', 5.4735413, 100.2735538, 'Tanjung Bungah, Penang'),
  ('cmpn02eyl002rmohna9x1x2ow', NULL, NULL, 'Caucasians', 'TAR College', 'https://maps.app.goo.gl/UehpVYgSMkbNDFdP9', NULL, NULL, NULL),
  ('cmpn02eu6002pmohn2udxeyuv', 'Oil', NULL, NULL, 'Bkt Gambir', 'https://maps.app.goo.gl/XAtBGAHs7SR9p1TSA', 5.375894499999999, 100.294869, 'Gelugor, Penang'),
  ('cmpn02eq0002nmohnmhw02iou', 'Confuse Us', NULL, NULL, 'Permai Shop lots', 'https://maps.app.goo.gl/nMfQdj4iDXgXLazp7', 5.4540694, 100.2904608, 'Tanjung Bungah, Penang'),
  ('cmpn02el2002lmohnngxbor8h', 'Justbeer', NULL, NULL, 'Waterfall Rd Big Car Park', 'https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7', 5.433034, 100.297005, 'George Town, Penang'),
  ('cmpn02ege002jmohn6flsk6zn', 'Shit in a Pit', NULL, NULL, 'Permai Shop lots', 'https://maps.app.goo.gl/nMfQdj4iDXgXLazp7', 5.4540694, 100.2904608, 'Tanjung Bungah, Penang'),
  ('cmpn02eby002hmohnpclr9m50', 'Betty Blue', NULL, NULL, 'Charlie Market', 'https://maps.app.goo.gl/hwMyZsSNQoeNpdcF6', 5.4481835, 100.3006747, 'Taman Erskine, Pulau Pinang'),
  ('cmpn02e7l002fmohng30wtxe2', NULL, NULL, 'Indians', 'Waterfall Rd Big Car Park', 'https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7', 5.433034, 100.297005, 'George Town, Penang'),
  ('cmpn02e2i002dmohnahmpf8r7', 'Sai Seng', NULL, NULL, 'Shamrock Beach', 'https://maps.app.goo.gl/6sYjGXsrKKKJzsp68', 5.4735413, 100.2735538, 'Tanjung Bungah, Penang'),
  ('cmpn02dy2002bmohn4r5s55gq', 'Ronnie Tour', NULL, NULL, 'Charlie Market', 'https://maps.app.goo.gl/hwMyZsSNQoeNpdcF6', 5.4481835, 100.3006747, 'Taman Erskine, Pulau Pinang'),
  ('cmpn02dtp0029mohn6puesvqw', 'Sweathog', NULL, NULL, 'Charlie Market', 'https://maps.app.goo.gl/hwMyZsSNQoeNpdcF6', 5.4481835, 100.3006747, 'Taman Erskine, Pulau Pinang'),
  ('cmpn02dph0027mohns91jedop', 'Wankston Churchill', NULL, NULL, 'Waterfall Rd Big Car Park', 'https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7', 5.433034, 100.297005, 'George Town, Penang'),
  ('cmpn02dk90025mohn9r2sc5hs', 'MyPix', NULL, NULL, 'Turf Club/Retirement Home', 'https://maps.app.goo.gl/qMMDkJSMwE44A3P17', 5.4161485, 100.2948952, 'Jelutong, Penang'),
  ('cmpn02dfq0023mohnu19572cl', 'Greasy Palms', NULL, NULL, 'Shamrock Beach', 'https://maps.app.goo.gl/6sYjGXsrKKKJzsp68', 5.4735413, 100.2735538, 'Tanjung Bungah, Penang'),
  ('cmpn02dbm0021mohn06jvbln8', 'Dolly', NULL, NULL, 'Permai Shop lots', 'https://maps.app.goo.gl/nMfQdj4iDXgXLazp7', 5.4540694, 100.2904608, 'Tanjung Bungah, Penang'),
  ('cmpn02d6l001zmohnilxt3ptn', 'Blue Tits', NULL, NULL, 'Waterfall Rd Big Car Park', 'https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7', 5.433034, 100.297005, 'George Town, Penang'),
  ('cmpn02d1u001xmohn8xim8b1j', 'Jangle Balls', NULL, NULL, 'Waterfall Rd Big Car Park', 'https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7', 5.433034, 100.297005, 'George Town, Penang'),
  ('cmpn02cx6001vmohndzh4au38', 'Miss Bollywood', NULL, NULL, 'Permai Shop lots', 'https://maps.app.goo.gl/nMfQdj4iDXgXLazp7', 5.4540694, 100.2904608, 'Tanjung Bungah, Penang'),
  ('cmpn02crh001tmohnxmy2snfv', 'Pukka Sahib', NULL, NULL, 'Anjung Indah', 'https://maps.app.goo.gl/N627THmqzynaP1B69', 5.349975, 100.2523068, 'Balik Pulau, Penang'),
  ('cmpn02cmp001rmohncd2kcap8', 'Happy Ghost', NULL, NULL, 'Charlie Market', 'https://maps.app.goo.gl/hwMyZsSNQoeNpdcF6', 5.4481835, 100.3006747, 'Taman Erskine, Pulau Pinang'),
  ('cmpn02ch7001pmohn95xptrwk', 'Blue Cock', NULL, NULL, '406 Dusun Durian Balik Pulau', 'https://maps.app.goo.gl/D6qCTDGJ4aFJQn3F9', NULL, NULL, NULL),
  ('cmpn02cd3001nmohn9hejx1n7', 'Toddy Tan', NULL, NULL, 'Kim Kim Restaurant', 'https://maps.app.goo.gl/XitBsNudXNRN3Cm88', 5.3429123, 100.2273703, 'Taman Sri Indah, Pulau Pinang'),
  ('cmpn02c8k001lmohn3tevn7i7', 'Amazing Grace', NULL, NULL, 'Bkt Gambir', 'https://maps.app.goo.gl/XAtBGAHs7SR9p1TSA', 5.375894499999999, 100.294869, 'Gelugor, Penang'),
  ('cmpn02c43001jmohnwez9obvf', 'Akz Hole', NULL, NULL, 'Batu Gantung', 'https://maps.app.goo.gl/sJv8fdZ88AZKKMZbA', 5.413222, 100.2935514, 'George Town, Penang'),
  ('cmpn02bvz001hmohnadulu64m', 'No Choice', NULL, NULL, 'Waterfall Rd Big Car Park', 'https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7', 5.433034, 100.297005, 'George Town, Penang'),
  ('cmpn02bmc001fmohnmjskfrlo', 'Blah Blah', NULL, NULL, 'Charlie Market', 'https://maps.app.goo.gl/hwMyZsSNQoeNpdcF6', 5.4481835, 100.3006747, 'Taman Erskine, Pulau Pinang'),
  ('cmpn02bhv001dmohnjry03idb', 'Excellent Choice', NULL, NULL, 'Shamrock Beach', 'https://maps.app.goo.gl/6sYjGXsrKKKJzsp68', 5.4735413, 100.2735538, 'Tanjung Bungah, Penang'),
  ('cmpn02bdd001bmohnjgszob85', 'Botak Chin', NULL, NULL, 'Permai Shop lots', 'https://maps.app.goo.gl/nMfQdj4iDXgXLazp7', 5.4540694, 100.2904608, 'Tanjung Bungah, Penang'),
  ('cmpn02b8q0019mohnt1ld57rc', 'Wild Thing', NULL, NULL, 'Bkt Gambir', 'https://maps.app.goo.gl/XAtBGAHs7SR9p1TSA', 5.375894499999999, 100.294869, 'Gelugor, Penang'),
  ('cmpn02b490017mohnaoyd3f9s', 'Pussycat', NULL, NULL, 'Waterfall Rd Big Car Park', 'https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7', 5.433034, 100.297005, 'George Town, Penang'),
  ('cmpn02au20015mohng1r4ghle', 'Toto Lady', NULL, NULL, 'Charlie Market', 'https://maps.app.goo.gl/hwMyZsSNQoeNpdcF6', 5.4481835, 100.3006747, 'Taman Erskine, Pulau Pinang'),
  ('cmpn02aq40013mohnm0imd7cx', 'Biking Sheila', NULL, NULL, 'Charlie Market', 'https://maps.app.goo.gl/hwMyZsSNQoeNpdcF6', 5.4481835, 100.3006747, 'Taman Erskine, Pulau Pinang'),
  ('cmpn02alt0011mohni5nxwq46', 'Sayor', NULL, NULL, 'Bkt Jambul', 'https://maps.app.goo.gl/mohi9AE6Unf8o1V49', 5.3428739, 100.2820161, 'Bukit Jambul, Penang'),
  ('cmpn02ahk000zmohnveig5g24', NULL, NULL, 'Club', 'Waterfall Rd Big Car Park', 'https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7', 5.433034, 100.297005, 'George Town, Penang'),
  ('cmpn02ad8000xmohn7d9k9i61', 'Rupiah', NULL, NULL, 'Permai Shop lots', 'https://maps.app.goo.gl/nMfQdj4iDXgXLazp7', 5.4540694, 100.2904608, 'Tanjung Bungah, Penang'),
  ('cmpn02a91000vmohnpqlodx6t', 'Well Oiled', NULL, NULL, 'Shamrock Beach', 'https://maps.app.goo.gl/6sYjGXsrKKKJzsp68', 5.4735413, 100.2735538, 'Tanjung Bungah, Penang'),
  ('cmpn02a4t000tmohnvjtkusev', 'Speed Hound', NULL, NULL, 'Waterfall Rd Big Car Park', 'https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7', 5.433034, 100.297005, 'George Town, Penang'),
  ('cmpn02a0s000rmohnij69qhdq', 'GoodYear', NULL, NULL, 'Bkt Jambul', 'https://maps.app.goo.gl/mohi9AE6Unf8o1V49', 5.3428739, 100.2820161, 'Bukit Jambul, Penang'),
  ('cmpn029wc000pmohns8hw0qoa', 'Stinky Tofu', NULL, NULL, 'Waterfall Rd Big Car Park', 'https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7', 5.433034, 100.297005, 'George Town, Penang'),
  ('cmpn029ro000nmohnpvrufyr5', 'General', NULL, NULL, 'Pocket Park Jessleton', 'https://maps.app.goo.gl/hViaSieUDLRdcugs9', NULL, NULL, NULL),
  ('cmpn029nc000lmohnkk7p0cxr', NULL, NULL, 'Club', 'Permai Shop lots', 'https://maps.app.goo.gl/nMfQdj4iDXgXLazp7', 5.4540694, 100.2904608, 'Tanjung Bungah, Penang'),
  ('cmpn029is000jmohnuqojsn4a', 'Nutcracker', NULL, NULL, 'Bkt Gambir', 'https://maps.app.goo.gl/XAtBGAHs7SR9p1TSA', 5.375894499999999, 100.294869, 'Gelugor, Penang'),
  ('cmpn029ej000hmohnns5hb21t', 'June Bug', NULL, NULL, 'Tg Bungah Market', 'https://maps.app.goo.gl/2jy2Nf5PtBsXFwrQ9', NULL, NULL, NULL),
  ('cmpn029a6000fmohn46i067jt', 'Iceman', NULL, NULL, 'Permai Shop lots', 'https://maps.app.goo.gl/nMfQdj4iDXgXLazp7', 5.4540694, 100.2904608, 'Tanjung Bungah, Penang'),
  ('cmpn0295u000dmohnps3cqoq1', NULL, NULL, 'Chinese', 'Waterfall Rd Big Car Park', 'https://maps.app.goo.gl/iaoXsbdQ1eFyJCwg7', 5.433034, 100.297005, 'George Town, Penang'),
  ('cmpn0291j000bmohn7wl3xh0i', 'Puki Merah', NULL, NULL, 'Charlie Market', 'https://maps.app.goo.gl/hwMyZsSNQoeNpdcF6', 5.4481835, 100.3006747, 'Taman Erskine, Pulau Pinang'),
  ('cmpn028xf0009mohn5jd9zy6p', 'Skinny Hulk', NULL, NULL, 'Permai Shop lots', 'https://maps.app.goo.gl/nMfQdj4iDXgXLazp7', 5.4540694, 100.2904608, 'Tanjung Bungah, Penang'),
  ('cmpn028tb0007mohnzfkugcms', 'Ball Handler', NULL, NULL, 'Shamrock Beach', 'https://maps.app.goo.gl/6sYjGXsrKKKJzsp68', 5.4735413, 100.2735538, 'Tanjung Bungah, Penang'),
  ('cmpn028ox0005mohnufobbikp', 'Moshin', NULL, NULL, 'Charlie Market', 'https://maps.app.goo.gl/hwMyZsSNQoeNpdcF6', 5.4481835, 100.3006747, 'Taman Erskine, Pulau Pinang'),
  ('cmpn028kp0003mohnmnvuy8bk', 'Mem Sahib', NULL, NULL, 'Anjung Indah', 'https://maps.app.goo.gl/N627THmqzynaP1B69', 5.349975, 100.2523068, 'Balik Pulau, Penang'),
  ('cmpn028g90001mohnh6vuakh3', 'Cocktail', NULL, NULL, 'Charlie Market', 'https://maps.app.goo.gl/hwMyZsSNQoeNpdcF6', 5.4481835, 100.3006747, 'Taman Erskine, Pulau Pinang'),
  ('cmq85qtkw000lm3hnlda4p0ew', 'VicTim von Uber Grab', 'Farlim Market', 'Indians', NULL, NULL, NULL, NULL, NULL),
  ('cmq85qteb000jm3hnd5m2e7yl', 'Sai Seng', 'Batu Gantung', NULL, 'Turf Club', 'https://maps.app.goo.gl/L6WdF44mhJpaMjBn7', NULL, NULL, NULL),
  ('cmpyhu2m8001204l5n1hnqyc0', NULL, 'Hean Boo Keong Temple', 'Angmohs', NULL, NULL, NULL, NULL, NULL),
  ('cmnqh2rd1000c04jgqatizfdb', 'K-Pop Cock Hugger', 'Charlie Market', 'Punjabs', NULL, NULL, NULL, NULL, NULL),
  ('cmq79bkn700aqfyhnd14a13r3', NULL, 'Summer Garden', 'Committee', NULL, NULL, NULL, NULL, NULL),
  ('cmq79bjko00aifyhnxp2covvj', NULL, 'Anjung Indah', 'Chinese', NULL, NULL, NULL, NULL, NULL),
  ('cmq79bfgu009ifyhn5kag9eis', NULL, 'Farlim Market', 'Indians', NULL, NULL, NULL, NULL, NULL),
  ('cmq79bc0f008ifyhndnn8dg10', NULL, 'Charlie Market', 'Angmohs', NULL, NULL, NULL, NULL, NULL),
  ('cmq79b9on0082fyhnwflgn4bu', NULL, 'Youth Park', 'Punjabs', NULL, NULL, NULL, NULL, NULL),
  ('cmq79b74k007ofyhnza7zvnr7', NULL, 'Farlim Market', 'Committee', NULL, NULL, NULL, NULL, NULL),
  ('cmq79b6y5007mfyhngtlb9n6e', NULL, 'FTAC', 'Chinese', NULL, NULL, NULL, NULL, NULL),
  ('cmq79b64l007ifyhnwypvu42v', NULL, 'Anjung Indah', 'Petaling H3', NULL, NULL, NULL, NULL, NULL),
  ('cmq79b5re007efyhnneyz0riq', NULL, 'Dildo Playground', 'Rescue Team', NULL, NULL, NULL, NULL, NULL),
  ('cmq79b4iy0072fyhnfcq2ty3k', NULL, 'Green Hall', 'Committee', NULL, NULL, NULL, NULL, NULL),
  ('cmq79b2x3006ofyhn49t719kv', NULL, 'Bukit Gambir', 'Indians', NULL, NULL, NULL, NULL, NULL),
  ('cmq79avu30052fyhn1p91dugv', NULL, 'Bee Gallery', 'Punjabs', NULL, NULL, NULL, NULL, NULL),
  ('cmq79ava3004wfyhninzqtswy', NULL, 'Francis Corner', 'Christians', NULL, NULL, NULL, NULL, NULL),
  ('cmq79av3g004ufyhnf5ju2fxu', NULL, 'Satay Corner', 'Committee', NULL, NULL, NULL, NULL, NULL),
  ('cmq79atsp004kfyhnid4midzs', NULL, 'Nirvana', 'Chinese', NULL, NULL, NULL, NULL, NULL),
  ('cmq79as760046fyhnndy9jzw7', NULL, 'Old Frees Club', 'Committee', NULL, NULL, NULL, NULL, NULL),
  ('cmq79as010044fyhn4gf6d20r', NULL, 'Green Hall', 'Christians', NULL, NULL, NULL, NULL, NULL),
  ('cmq79aqa7003ufyhnzrz1048x', NULL, 'Waterfall Café', 'Punjabs', NULL, NULL, NULL, NULL, NULL),
  ('cmq79ap7w003mfyhno76kc1z1', NULL, 'Bee Gallery', 'Committee', NULL, NULL, NULL, NULL, NULL),
  ('cmq79aoc6003efyhn3mm45o58', NULL, 'Songkla (Thailand)', 'Songkla HHH', NULL, NULL, NULL, NULL, NULL),
  ('cmq79aliu002ufyhnxpsl64sa', NULL, NULL, 'Rescue Team', NULL, NULL, NULL, NULL, NULL),
  ('cmq79ajc90026fyhno2w7f5zv', NULL, 'Shark Corner', 'Committee', NULL, NULL, NULL, NULL, NULL),
  ('cmq79aj4v0024fyhnez3muhok', NULL, 'Bee Gallery', 'Punjabs', NULL, NULL, NULL, NULL, NULL),
  ('cmq79ahct001ufyhn9bzzpdl4', NULL, 'Moral Uplifting Society', 'Committee', NULL, NULL, NULL, NULL, NULL),
  ('cmq79a5jl000hfyhn83y3h88r', NULL, 'FTAC', 'Committee', NULL, NULL, NULL, NULL, NULL);

UPDATE "Event" e
SET "haresText" = COALESCE(p.hares, e."haresText"),
    "locationName" = COALESCE(p.place, e."locationName"),
    "locationAddress" = CASE WHEN p.place IS NULL THEN e."locationAddress" ELSE p.url END,
    latitude = CASE WHEN p.place IS NULL THEN e.latitude ELSE p.lat END,
    longitude = CASE WHEN p.place IS NULL THEN e.longitude ELSE p.lng END,
    "locationCity" = CASE WHEN p.place IS NULL THEN e."locationCity" ELSE p.city END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM penang_run p
WHERE e.id = p.id AND e.status = 'CONFIRMED'
  AND e."haresText" IS NOT DISTINCT FROM p.old_hares AND e."locationName" IS NOT DISTINCT FROM p.old_place;

-- 4. San Diego (#4001 #4002 #4127): what the runs' own pages say under "Directions:", and "Dog friendly:
--    Trail Only". These are the runs neither list of the site shows now: before 2 October 2026, and
--    28 November to 26 December, which its history page has not reached yet. Eleven runs whose
--    directions lead to a private home are left as they are.
CREATE TEMP TABLE sd_lead (id text, old_md5 text, lead text) ON COMMIT DROP;
INSERT INTO sd_lead VALUES
  ('cmmzbpna2000k04l901fvtqmu', '66ec237b78ce0ebcd9452cb44cae4007', 'Directions: I8 to Severin/Fuerte off ramp - take Fuerte toward the Brigintine Restaurant. Continue on Fuerte for about a mile & right on Lemon. Just past Lake Helix, make a right on Candy Lane. | '),
  ('cmmzbpnb7000m04l9rgypaun5', '0eccef01e9608fa22cc59712eed7d4f1', 'Directions: Parking in lot on west side of park, or on street. We''ll meet as close to the parking lot as possible. | '),
  ('cmmzbpncn000o04l9o2z5wbum', '97b6192ba9c0fdb5c9550acde369ab29', 'Directions: East of I 5 on Del Mar Heights. North of 56 on Carmel Country, Right on Carmel Valley, Left on Del Mar Heights. | '),
  ('cmmzbpng8000u04l9xh27qry4', '108a1d8953595f0473721aec7fd46d70', 'Directions: Get on 52 East and get off on Mast Blvd and go East for 1/4 mile and then right into the West Hills Park. | '),
  ('cmmzbpnj2000y04l9z8tu1tvt', '40464f74d1ea1fddbe018b816cddb250', 'Directions: 5 or 805 to La Jolla Village drive Eastbound, then look for Torrey Pines Scenic Drive. Blue Line lets off on UCSD campus a reasonable walk away. | '),
  ('cmmzbpnkb001004l95wt3dgyv', '330752d2e85ccdf286567b50cb4bb2fd', 'Directions: Scripps Ranch - I-15 to East on Pomerado Rd. to north on Avenida Magnifica | '),
  ('cmxt5oqqw00ehu6hn6ssoelap', '8d3b67c19bacab8eac79ccfed39476f7', 'Directions: East of 163 at Clairemont Mesa Blvd. | '),
  ('cmmzbpnl2001204l9zakd9i0k', '7f4d332ee06b2ed1c45303edf204fd86', 'Directions: Drive onto Fiesta Island and drive counterclockwise around, passing the dog park. We''ll be at the first or second fire pit after the dog park, on the beach on the east side of Hidden Anchorage. Look for Screaming Hashers. | '),
  ('cmmzbpnmq001604l98kya0d8m', '600dc8eda5dd583877ffe1b7c150f756', 'Directions: Exit SR-52 at Regents Rd and go north until it ends at Rose Canyon. Look for Screaming Hashers | '),
  ('cmmzbpnng001804l9gnqe8wp5', 'bd36c077d30f948ca525650a1f48046d', 'Dog friendly: Trail Only | '),
  ('cmmzbpnpm001c04l9ab6znr6g', '1b1ad809aa41daa58f0d8d26e2ff145d', 'Directions: East of the 15, before Euclid. Right near Tower Bar | Dog friendly: Trail Only | '),
  ('cmxt5oquy00eju6hnnnjiq6my', 'd71f1373cfc7b5db85dac7b3e2f1f4fd', 'Directions: If coming down I8, take the Severin/Fuerte off ramp. Turn onto Fuerte (you will go past the Brigintine). Right on Lemon Ave. and then a right on Candy Lane. From 94/125 take the Lemon Ave. exit, turn right & go up hill. Then a left on Candy Lane...next street past the stop sign. | '),
  ('cmmzbpnqi001e04l9xzlqaky9', '10adb18a85f2dc12b2149b11a5ae225c', 'Directions: 15 to Mira Mesa Blvd. Go east to Scripps Ranch Blvd. Turn right to Meanly Drive. Turn left on Meanly Dr. and the meet up is on the left. | '),
  ('cmmzbpnrn001g04l92zn27sz7', '3e2d72d452599e63672eea47cc6fed35', 'Directions: Up up down down left right left right B A Start | '),
  ('cmmzbpnsc001i04l9kcqaj67j', '5aaa4291cefc75c9bd2f5d10ed7d9508', 'Directions: Coming from Downtown area use the Freeway 163 North until it incorporates to Freeway 15 North, take the exit Mercy Rd towards to Scripps Ranch Poway Pkwy,use the left line to do a "U" turn on the first light Scripps Highlands Dr, then turn right towards Cara Way. | '),
  ('cmmzbpnt3001k04l9fmr6qn4c', '7f5d66ca7bed48d137d5a3571b5032e3', 'Directions: Coming from South take Freeway 15 North, take the exit 18 for Poway Rd towards Rancho Peñasquitos Blvd, use the left line to turn left onto Rancho Peñasquitos Blvd, turn left onto Paseo Montril, drive 0.9 m until La Tortola and Ridgewood Park is on the left. | '),
  ('cmmzbpntr001m04l9to4akjwj', '9196602218a0c3d3afd3c64483ea314c', 'Directions: From the 5 take the La Jolla Pkwy. Make a left at Hidden Valley Rd., right at Via Capri. Turn left at Soledad Park Rd. and find parking. Additional parking is available at the church or preschool, .25 miles from the start location | '),
  ('cmmzbpnuf001o04l9ykyyppkw', '1dbf7276fd196c04e1a5a05993c34bc9', 'Directions: Right where Fairmont Ave and Mission Gorge intersect | '),
  ('cmxt5or4l00elu6hn5txsbf08', '5f4a72d4a55386cc0146c5d2a7288d7e', 'Directions: Trail will start and end near the parking area in the southwest corner of Pioneer Park. | '),
  ('cmmzbpnvc001q04l9pf3at1ek', '50e6f39c6e8bac6debaab0ec687d9f24', 'Directions: Off 15 & Poway Rd across the street from AMPM and park n ride. Park at the park n ride. We will be on the Savannah Terrace side of the park. | '),
  ('cmmzbpnx1001u04l9vn00rz00', '9c364e436dd534335e3662ada748ce5b', 'Dog friendly: Trail Only | '),
  ('cmmzbpnxp001w04l9flbj26fa', '9afaed2507f34f8497b838cbff3984c8', 'Directions: 52 to Mission Gorge Road and turn left. Right on Fanita and left on Valley Lake and then right on Windmill View and come up the hill. | '),
  ('cmmzbpnyv001y04l979p104hi', '7a45893c0f03b068d364204adf75e2e5', 'Directions: Plenty of parking in the adjecent lot (connected to Canyon Crest Academy) Look for us in the back, by the dog park and behind the field. We will try to lock down the big gayzebo in the corner. | '),
  ('cmmzbpo25002604l9a4p0t877', '8faa3b4f1c80e1cbc8c42d1aea6f9e3c', 'Directions: From Highway 805 southbound exit on La Jolla Village Drive west, take the first left on Towne Center Drive, turn left on Golden Haven Drive, turn right on Renaissance Ave, then left on Toscana Way . Follow about 1/4 mile to the picnic tables. From highway 805 northbound, exit on Nobel Drive to the west. Turn right on Shoreline Drive, then right on Toscana Drive and follow about 1/2 mile to the picnic tables. From Highway 5 exit on La Jolla Village Drive to the East, follow about 1 mile and turn right on Towne Center Drive, at about 1/2 mile turn left on Golden Haven Drive, then right on Renaissance Ave., then turn left on Toscana Way. Drive about 1/4 mile to the picnic tables at the corner of Toscana Way and Toscana Drive. | '),
  ('cmmzbpo31002804l9k9nkfthy', '340f0b51c221c14595d0adbc7dfa6f96', 'Directions: Look at your Map Quest or ask your mom. | '),
  ('cmmzbpo44002a04l9k1l5kamb', '0bba05b0715db64dd0dab6d52ef2d10a', 'Directions: South of Juniper on Commonwealth | Dog friendly: Trail Only | '),
  ('cmmzbpo52002c04l9ku8q6eli', 'fc49fe130f4ef30d707cf84f152a8229', 'Directions: Park on the street if you are young and cheap. $5 parking in the park- look for the QR code on the FB event page | '),
  ('cmmzbpo6y002e04l9e0i6ogbt', '75907b4b4fe153707e7e6572f5739c03', 'Directions: Look for Wankers in Onesies! | '),
  ('cmmzbpo7v002g04l9w41zj940', '51527ac678511c466ba8a1baee6777e3', 'Directions: Run Start/End will be at top of park in the grassy field near the restroom. If all street parking is taken when you arrive, park in the lower parking lot near the witches tower. | '),
  ('cmmzbpo8w002i04l9jylza037', '226be53b103a239e26083b6429aceb9b', 'Directions: Black Mountain Road and N''ira Mesa BLVD. About 2 blocks off the 15. | Dog friendly: Trail Only | '),
  ('cmxt5orbq00enu6hnb06p0uce', 'a9db4861364861c008751b4d2a9b4595', 'Dog friendly: Trail Only | '),
  ('cmn6bx45200fg04jr57a0wujh', '6b31eaef73ffac145f22398de4123615', 'Directions: From I-15 take Poway Rd. east for about 2 miles, a left on Iola (first stop lite inside Poway), a quick rite on Allbrook, a quick left on Francine Ter., up the hill on the rite. | Dog friendly: Trail Only | '),
  ('cmn6bx4a100fi04jrqustxluk', 'a1d61e0b3bb4a48049830ecd278a9d1f', 'Directions: East on Palomar Airport Rd. from I-5, No. on The Crossings Dr. Park near Trailhead, parking allowed in west end of parking lot. | '),
  ('cmn6bx4hl00fk04jrhh1uq8tp', '4f09e4f2f998dd2651ea0407b3ab822a', 'Directions: Highway 5 to Grand Ave exit. Grand Ave towards PB, one mile. Turn left/south on Lamont. Go straight at the intersection stop sign at Corona Oriente Rd. Go down the hill to Crown Point, pass closed parking lot, turn left into basketball court parking lot. Look for screaming hashers. The nearest house address above the start is 3664 Crown Point Dr, but don''t bother them. | '),
  ('cmn6bx4r700fm04jrr2a0mnfi', 'b0103f6d43470a50647e1a09556fe288', 'Directions: Take I-5 north or south, exit La Costa Ave, head east on La Costa Ave, turn left on La Quinta, turn left on Pueblo Street. La Coasta Canyon Park will be on the right side | '),
  ('cmn7s2hqm000d04laayxoualp', '3fc05f1d3e73484d59deb296eab8c3b5', 'Directions: when your toes get wet at big wet blue salty thing back off east a few blocks | '),
  ('cmxt5orfu00epu6hn2x17hgv6', '5708aa66543c8f01c392ed250431935c', 'Directions: From I-5, take Del Mar Heights Rd going east for 2.2 miles. At the Ashley Falls Dr stoplight, turn right. Drive about 1/8 mile and turn right into large parking lot. From 56, take Carmel Country Rd offramp, take a right to Carmel Canyon Rd going north, turn right/east on Del Mar Heights Rd. Turn right at Ashley Falls Dr stoplight and then right into large parking lot. | Dog friendly: Trail Only | '),
  ('cmndhtxx8000j07lbk6odb6qd', '93a159ff8ca6c0dffcc9cd56d7ce29dd', 'Directions: Emerald Hills Neighborhood Park From 94, exit Kelton Rd, go up the hill and the park is on the left. | '),
  ('cmnex9ose000204l231uq5uj0', 'd31b947fee670693b99e1f94f9fe5a21', 'Directions: Take I-5, exit at Via de la Valle and go east. Turn right (after the shopping center) on to San Andres Dr. Turn left at the wooden sign into a driveway (just past California Bank & Trust building). Watch for this small driveway on the left. Drive a short ways and park in large dirt parking lot. This is where we will meet. Additional parking is on San Andres Dr. | '),
  ('cmngcpm5x001i07l8cq40l326', '8baa28547847ad197da0e420b074b476', 'Directions: Parking lot near little league junior field. | '),
  ('cmnhs5g3p000604la91dfas21', 'f83753bc4f8a6f34a8c3e7ea8e3f9d96', 'Directions: I-15 to Miramar Rd/Pomerado Rd., east 4 traffic lights to left turn on Avenida Magnifica to Jerebek Park. Meet at new gazebo. | '),
  ('cmnhs5geb000804la7znql47x', '73b84105ef44aa06ffeb0decc7c3a1b5', 'Directions: Get on a map and go to the address 2351 Soto St, San Diego, CA 92107 | '),
  ('cmnnhwsja000504jrmbutrtq1', '0cce7964a7c2263f043a481b69e98a59', 'Directions: This is main parking lot for Old Poway shopping district. | Dog friendly: Trail Only | '),
  ('cmnoxcm3f000204l1u6pe28sf', '6193e7258112b160c558b9eabae47660', 'Directions: Go to the very end of the park near field 8 and we will be near the large gazebo | '),
  ('cmnqcsi95000904jvehvn5b0o', '532865612552fe6665ea9ec9440b8c39', 'Directions: Drive to the most south-eastern tip of Balboa park and find fellow half-minds | '),
  ('cmnrs8byy000404jsc98ga4rw', '8d44876c534a7497a837199a63ed39f1', 'Dog friendly: Trail Only | '),
  ('cmnrs8c8u000604jsaltivldv', '31021f11b5312dedc3e843041507204a', 'Directions: It''s Hillcrest, make sure you check the signs and/or curb paint before parking. | '),
  ('cmnyxfkcl000304jmyxxl4to0', '4fa982ee2e984b391dc41bf69d3955a1', 'Directions: Park in the south end of the lot, near Missouri/Cleveland entrance. Street parking available too around there. | '),
  ('cmo0cvfiy000204jskpcygrxq', 'bafea7ae32e0d4b7c08de0c6df24f5eb', 'Directions: Mission Trals Visitor center overflow parking | '),
  ('cmo1sbbqr000204jp5plxwk85', '2f1e577e682b79fb30632134079e90da', 'Directions: I-15 to Clairemont Mesa Blvd East. In 2/3s of a mile turn north on Antigua Blvd. Go 3 blocks and turn left on Robusto Rd. The park is on your left. Look for Screaming Hashers. | '),
  ('cmo4n717v000e04jpcc8kkfsa', 'f4385d19cc421fa72a4e8fe27f4d3e44', 'Directions: The lot in front of the bar is tiny, so give yourself a little time to find street parking. | '),
  ('cmo8xiltb000404jocxxvip9r', 'db0a6e8c4b663268fd0a1e5aa00b126a', 'Directions: Park at end of cul-de-sac, as usual | '),
  ('cmn1x4q6c000o04l4wrey8nf7', 'f6b28d84d2f0e662dcb02229c0b6e399', 'Directions: University Ave & Washington St will have some closures for SD Half Marathon so be mindful of those when planning your route to the run start. You can access Pioneer Park / Mission Hills by coming up through Old Town. | '),
  ('cmobse9nd000404jrwl2luq8w', '9f746c66e077f8967096a16f4a3b98ea', 'Directions: Carmel Mtn extension off of rte 5 at Sorrento Vista Pky to Calle Mar de Mariposa | '),
  ('cmn1x4r2l000u04l46rb23ogn', 'b64994f1794fbc4c5dae69b9ce61e4e0', 'Directions: Parking lot by the tennis courts. From the 52-- Genesee exit, N to Governor From the 805-- Governor exit, go west young hasher From the 5, use your Thomas Bros, or AI nav software of your choice | '),
  ('cmn6bx2z100fd04jrzb5psff1', '7f96b7e616e6fd5524e038c6889efaab', 'Directions: We will be set up on the grassy area just before the park entrance. Lots of street parking. | '),
  ('cmn7s2gni000904lacsmk5sh1', '33c1a11d42532cbfb35e36c60832bd61', 'Directions: https://maps.app.goo.gl/bG4HTPgzzA895NAg8?g_st=ifm | '),
  ('cmnamy62x000804l7kjr1z4gd', '331230b529d96001e2abb770f3699f90', 'Directions: Take 805 to Clairemont Mesa Blvd West. Proceed to Diane Ave (Dollar Store), make a Right turn (North) until you get to Lehrer Dr. | '),
  ('cmn1x4rs6000y04l4oqbt36fc', '440cff221b53b4e59352b13b40de1b25', 'Directions: I5 south to Palm avenue. Go west on Palm Avenue to 13th Street take a left on 13th Street. Go to Elder Avenue and look for hasher/Start. | Dog friendly: Trail Only | '),
  ('cmndhtwo6000f07lbbp5ul98a', 'b54c1e536c46e9f6c630dc2542b03e38', 'Directions: I-5 north to Palomar Airport Road. Go east to first traffic light, Paseo del Norte, turn left. Enter Flower Fields parking lot. Go to southern most parking area. Pay your $8. Be ready to leave promptly at 6:00 p.m. If you arrive after 6 you may not be able to get in. No dwaddling in the flower fields. Enjoy the flowers, but keep moving. There are two trails, regular, and walker. When you return to your car, head back to I-5. Go south to Leucadia Blvd exit. Go east about one mile to traffic light at Sidonia Street. Make a u-turn and go back west a short block to Passiflora Avenue. Turn right, 942 is the sixth house on the left. Sorry, no dogs allowed in the flower fields, or in the back yard. | '),
  ('cmnhs5drw000204laohefzsor', 'f12e0e7d09d72497efb3eeb3bacd7c30', 'Directions: Take the 8 or 94 to College Ave. Turn east on El Cajon Blvd. This is the old Effin''s building | Dog friendly: Trail Only | '),
  ('cmnnhwrls000304jr3c7m1umf', '9e2edb1b8b54af4f22bcc529a100fbe7', 'Directions: All the way down near the trail start. | '),
  ('cmnkn13fg000s04jogoys9k8n', '8edf136134e272776864063f3d7b5419', 'Directions: Many ways, Hwy 67 from down south, Or Scripps Poway Pkwy to the 67, or the back way from Rancho Bernardo up Highland Valley Rd. or Hwy 78 through San Pasqual. | '),
  ('cmnrs8arv000204js1o7h65es', '61812bdb56ce392b60524e610c03904d', 'Directions: It''s the parking lot adjacent to the building. Don''t try to enter the building. | '),
  ('cmnw2jv3w000204l971tb65yj', '86732f07b4621702ff0afa30ed339586', 'Directions: H-56 to Camino del Sur, go north, turn left on Torrey Meadows Drive, go .3 miles to Park, look for screaming hashers. Parking all along Torrey Meadows Dr. | '),
  ('cmn1x4snx001404l4ouplcwre', 'd96e89b0567900c42243b4f39bb46602', 'Directions: We will be meeting by the bathrooms hopefully | '),
  ('cmo4n70b1000c04jpewk5ny2f', 'ee3c2b61e2577ebb53ffc968c1fd7b74', 'Directions: Meet at the west end of Cliffridge Ave, past the Dan McKinney YMCA. Park on the street and look for Screaming Hashers. | '),
  ('cmod7y1od000j04l5zpkhv5hr', '52423dcdee0edb3bb7c4f19a756d6ef0', 'Directions: Use Google. It works or Thomas Bros. | Dog friendly: Trail Only | '),
  ('cmo8xil4a000204jo5p19kf55', 'ecf3e508f708bca383b3b044b9a6ecde', 'Directions: Picnic Table at northeast corner of Point Loma Community Park (Pt. Lomo Little League fields) Varona St / Liggett Drive intersection | '),
  ('cmokd669j002m04ihjdtr50ib', 'c51df2022a74656db76e7bf682ffb2e1', 'Dog friendly: Trail Only | '),
  ('cmolwubls001j04jpvihs1qps', 'b6c62b8ac1d24e109a8f5945cea48e39', 'Directions: Take I5 to Garnet/Balboa (or Grand Ave) exit.. Go Westbound on Garnet/Balboa/Grand Ave until you get to Lamont Ave. Make a Right onto Lamont heading North until you reach Law Street. Head West (make left) onto Law Street and find first available parking spots as you head West. Run Start is at 1836 Law Street | '),
  ('cmonca5t2001d04jf6pkgtj2w', 'e0467443a264cd821b1ccaeb179c749b', 'Directions: Lots of Parking around building near Chavez Park but a ride share or Blue Line Trolley is the smart move. | '),
  ('cmoorq22s002a04judkqeqsom', '5c842f475fbd782f63e3e886a415ac64', 'Directions: We are in the same place as last year. West of playground and restrooms (over the small hill) | '),
  ('cmoxcci9v004304k0pemezduv', '9d4a124e4712a6a20a95c6b4e784b670', 'Directions: Harmony Grove Road just east of Via Ambiente | '),
  ('cmovwxb1f003q04l26fuwd92c', '1224dc041584310a15b754570fe86d66', 'Directions: I-5 to Santa Fe Dr. exit west. Go past round-about to first right turn on Stratford. Runstart is 3 houses before Melba Rd. | '),
  ('cmp323y8t001404k1ybrbzx05', '743420d71a7b78767ff5089deabc7020', 'Directions: You have been there before. | '),
  ('cmp323yq8001704k1nr0t9hmg', 'a09b3118ef08c6ad32153f3ddaaaaea0', 'Directions: Exit I-15 at Scripps Poway Parkway Caraway is the small accessroad off of Scripps Poway directly next to the 1-15 on ramp. Look closely! The road passes behind Chilis and proceeds North. Drive to the end to the gazebo and park along the road. | '),
  ('cmobse8qi000204jr6c5rftwg', '9e4a4e81642dbb572fcc880e6418792e', 'Directions: Fwy 15 to Aero Drive to Murphy Canyon Rd. HEAD South to the very end where the fuel farms are and the entry to the Murphy Canyon Bike Path. | '),
  ('cmp4hjryt002904jv0u8h2sws', '84680a70d252ccd1fd248c41c27c6e3c', 'Directions: Nestled in the heart of Hillcrest/Bankers Hill, Number One Fifth Avenue is conveniently located near Balboa Park and San Diego''s finest cultural institutions. Find parking nearby and follow the sound of poorly made art puns and even poorer life choices. | '),
  ('cmp5wzmz9003304jtndzbomf4', '7454d871272fcb0986da4d82c2231b5e', 'Directions: We will be to the left of the playground and basketball courts. You could park by the basketball courts by 3486 Pomeroy St or in the rec center parking lot. | '),
  ('cmp7cfi84002t04l8imtvw4pv', '1c50565be07d320777984f13040bd8a6', 'Directions: !-5 to Clairemont Drive, all the way up the hill, turn right on Dakota Drive, turn left on Waco Street, look for screaming hashers | '),
  ('cmpehmto0001s04kymcxoakb1', '8f65ec36eb8045d829897bda2fb63281', 'Directions: From I-5, take La Jolla Village Dr or Genesee to North Torrey Pines Road. Turn west on La Jolla Shores Drive and go about 3/4 mile to Horizon Way. Turn right and park on Horizon Way or Ellentown Rd. We will meet in the Eucalyptus Grove about 20 yards from the street. | '),
  ('cmp7cfir8002v04l8d3wxq8x1', '730f7f5b388936bea34fe2ba9329de94', 'Directions: I-5 exit east on Del Mar Heights RD. to north on Lansdale Dr., to Torrey Highlands Park Rd. | '),
  ('cmpfx2xip002904k05w83i4e1', 'a5a9e523fbd7c8938e8e84d20d8e48ef', 'Dog friendly: Trail Only | '),
  ('cmpn2a4yg002d04lb1ws1yezb', '1b48bbbde46fbfe37a606a9bf253be67', 'Directions: Lower stage coach park near the restrooms | '),
  ('cmpss1hbl001404i9e25nr3sn', 'cfe5023f72b7e706ea5571d5aac3c5bf', 'Directions: 5, Exit Manchester, go East, first Left. | Dog friendly: Trail Only | '),
  ('cmppx5v39002904l7msidhbcj', '2907c97d24dba9d9c6e9041d6700fb74', 'Directions: Highway 5 Southbound: Exit east on La Jolla Village Drive. Drive .8 mile and turn right (south) on Costa Verde Drive. Drive .6 mile. The park driveway is just past Nobel Drive on your right. Highway 5 northbound: Exit highway 5 at Nobel Drive and turn east. Drive .6 mile and turn right (south) on Cargill Drive. Park driveway is 1/2 block on your right. 805 southbound: Exit on La Jolla Village Drive to the west. Drive .5 mile and turn south (left) on Genesee Ave. Drive about .3 mile and turn right (west) on Noble Avenue. Go 1 block and turn left (south) on Cargill Avenue. Drive 1/2 block to park driveway on your right. 805 northbound: Exit on Nobel Drive to the west. Drive 1.5 miles and turn left (south) on Cargill Avenue. Drive 1/2 block to park driveway on your right. | '),
  ('cmplmu6m6002i04l43vf8ekjw', 'de68cd74fe68e68244f0d9c3ffef9a8b', 'Directions: See URL. West end of Playground Rd. in Idyllwild. | '),
  ('cmpyhsrj0001g04jmctvzy0b6', '34becc41a532840ec6a62ac44803147f', 'Directions: Park near Civita Blvd/ Civita Park. Trail runs A to A Prime ish, ending about a half mile from Civita Park. Parking near Aquatera Apartments will save you some walking at the end.The trail will start at the parking lot west of the amphitheater. | Dog friendly: Trail Only | '),
  ('cmpa7bagr001q04l2npgh9uvt', '72639736dec610fedca33f0f65a42ee4', 'Directions: Corner of Fern St and Ivy St in North Park, San Diego. | '),
  ('cmq5mzvg1002z04joh1r9cle6', '873eb2436d19bef0ee54fb56204f106f', 'Directions: I-15 to Pomerado Rd. east to north on Avenida Magnifica. Jerebak Park is on the left. | '),
  ('cmq72fo3q001004l7p05bijy4', 'e372c5814f60c38d62b9c6d7d52ced3d', 'Directions: Click on the googles link and listen to the nice lady. | '),
  ('cmq8hvmny001r04jrnujhoj9s', '081bd21db866408b5346ab78de2a8b5d', 'Directions: Parking lot Rose Canyon Trail | '),
  ('cmq1cof97001p04jot1pmakcx', '56fcf5b60e4ff7bdb8d82905386494fa', 'Directions: The Loft | '),
  ('cmqcs71e400kc04i8qezrwooo', '5a15ff84057d8030dfca6e6d65db9b91', 'Directions: I-8 to Sunset Cliffs Blvd. Follow signs to Sunset Cliffs, right onto W Point Loma Ave, left onto Bacon St, right onto Newport Ave. Building will be on the left side close to the end of the street. Parking will most likely be difficult this time of year. | '),
  ('cmqe7myir001204ikmgr2p2uo', '52ddf62bc54999e16ed54cf2995631b1', 'Directions: Go straight into poway, then straigt passed thr Brigantine and the AMC, and then straight some more. When the road bends, don''t bend, just keep going straight. I mean forward. | '),
  ('cmqcs71o000ke04i8ua8eqy8r', '82f3ff3b0eb5fa07abc00068b98cf267', 'Directions: I-15 to Rancho Bernardo Rd. Go East. Turn right on Martincoit. Drive south 1.3 miles. Park on Martincoit. | '),
  ('cmqmsa03g003j04jss0t2ykmf', '297ca54e879d40774d07532ef04f4e2f', 'Directions: I-15 to Rancho Bernardo Rd. Go East. Turn right on Martincoit. Drive south 1.3 miles. Park on Martincoit. | '),
  ('cmqsi1eho000x04i8bkifto1k', 'defe98496cef95c5557d57a6ca0a2269', 'Directions: East end of park near basketball court. Park is near Highway 56 and Carmel Country Rd. | '),
  ('cmqfn2sbd001g04kz1n0s9h9t', '763ea0d22921f049b9af3162f79519cc', 'Directions: west of La Jolla Shores Dr. and south of Horizon Way, La Jolla | '),
  ('cmqo7ptoh001304jpg8ap2q2u', '23e9a836261f6acb4303324230d984df', 'Directions: Hash START FOUNTAIN NEAR CAMPLAND ENTRY On in on the grass far opposite of Campland stage (maybe at picnic tables) PARKING FREE*****READ THOROUGHLY**** Enter resort, ask for Coastal Commission parking. SAY YOU''RE GOING TO THE BEACH. (EV peps can fill up L2s .30 Pkwh) | '),
  ('cmp7cfj4k002x04l8cpoip68o', '159bdb10d988fedd9cec23c4afdd94a2', 'Directions: Park here: https://maps.app.goo.gl/BRtcn56783YvNHFo9 | '),
  ('cmr87vs7h001704l21dk5xs0v', 'a795a9dd04172efe019a38be1029e2e6', 'Directions: The start is a few blocks south of Doyle Community Park in University City. Just keep going south on Regents and look for screaming hashers. | '),
  ('cmrci736s002h04jwvttwkahz', 'f2489e1b9c8c4d69546f5b39db9ccf91', 'Dog friendly: Trail Only | '),
  ('cmqr2lj4o001n04l8ns4lxy29', '0f375476fc294d3e4b1977b331a0358a', 'Directions: Important: New Run Start Location: The run Start will be just past the Dog Park. Drive on to the island, when the road splits Keep Left, go past the OTL entrance, Dog Park will then be on your Right continue until the chain link fence ends, Park your car. | '),
  ('cmr6sg0v9002804joeribrwi6', '9e7417617e77e4e97389209a6379382e', 'Directions: https://maps.app.goo.gl/v4MdJ51kiSMSND8b6?g_st=im | '),
  ('cmr87vsno001a04l2w3lmj3nt', '485b63fd33e0843646bb4674f7355ead', 'Directions: I-15 to Rancho Bernardo Rd. Go east. Turn left on Valle Verde Rd | '),
  ('cmrdxmzu7001404ibptvar6sg', '7afe4a97428ced3363c0a7affd796f68', 'Directions: get thee to Shelter Island via either Rosecrans, or road past the airport | '),
  ('cmrv2x3ap001m04ifmlbsangd', 'c6f2a4021fbc11030e08c86ee48ae2fa', 'Directions: From I-15 go East on Poway Rd., Left on Iola(only way you can turn, just inside Poway), right on Allbrook, left on Francine Ter., look for parked cars as road bends right. | Dog friendly: Trail Only | '),
  ('cmrtnhc2s001i04l700nlgyev', '66772fb0b331d0773b805fecaaa08082', 'Directions: H-5 or H-52 down into La Jolla village. Left Girard, Right Pearl, left La Jolla Blvd, left Via del Norte, park. Look for screaming hashers! Hares and Beermeister park by 533 Vicente Way. Pack parks on Via del Norte , Dowling Dr, Electric Ave, and walk onto bike path. | '),
  ('cmrci73ky002k04jw35mprez8', '7b049816190a482b93844b736cafbeb9', 'Directions: Follow Upas west from 30th, then South (left) on to Arnold into Balboa park. At the T, jog right to Joe Schloss way and follow it to the parking lot at the end. | '),
  ('cmri7yktn001o04juuh05dpz7', 'd7aa5e468bfea699aa6a60c4c6b53dbb', 'Directions: Follow Upas west from 30th, then South (left) on to Arnold into Balboa park. At the T, jog right to Joe Schloss way and follow it to the parking lot at the end. | '),
  ('cmrtnhceu001l04l76sgizm4g', '25b27aa014c442790778db85592a3a7f', 'Directions: From Fwy 15 go east on Tierrasanta Blvd, turn right on La Cuenta, park is on the right about three blocks down! | '),
  ('cmrwid037001i04l2kg68n1sb', '65095b0fd348ddfb1423c0c03df74419', 'Directions: We going back to where our reign as GMs began. | '),
  ('cmrzd8o84001d04kzxi1kvz3u', '0ddbaa8d05214dd39d4fdf02f2f1ddbe', 'Directions: Casa Dee-maniacal | Dog friendly: Trail Only | '),
  ('cms6ig09g001l04l4w81sjlqs', 'c65c04fece760c502be05362c54a887a', 'Directions: From DelMar Heights Rd. turn north on High Bluff Drive | '),
  ('cms5305pt001i04l8so22xhta', '22e9244860c6f2e265052295070e8ca3', 'Directions: I-15 to Rancho Bernardo Rd. Go east. Turn right on Martincoit. Drive 1.3 miles. Park on Martincoit | Dog friendly: Trail Only | '),
  ('cmsasrjkn001j04jj2xwj19xz', 'a8c78f203f66c4d078a951c724f86c00', 'Directions: From Interstate 15, take the Mira Mesa Boulevard exit and turn east. In approximately 3.4 miles, turn right onto Camino Santa Fe. In approximately 1 mile, turn right onto Calle Cristobal. The center is on the right, approximately 0.7 miles. From Interstate 805, take the Mira Mesa Boulevard/Vista Sorrento Parkway exit and turn east onto Mira Mesa Boulevard. In approximately 2.4 miles, turn left onto Camino Santa Fe. In approximately 1 mile, turn right onto Calle Cristobal. The center is on the right, approximately 0.7 miles. | '),
  ('cmsc87cdo001p04l3j7x9lenv', '36c2380e68832c36c9edade6f3e09c1b', 'Directions: Coming from South use the Freeway 15 North until the exit Carroll Canyon, turn right to take Carroll Canyon Rd, on 0.5 miles turn right towards to Hoty Park Dr, then turn left towards Meanley Dr. Look for the hashers on the street, the trail will start on the street. | '),
  ('cmrs81h25000e04kw7j2e1bcy', '6f1ff29d2b030e5f3198dbb3ee507927', 'Directions: I-15 to Rancho Bernardo Rd. Go east. Turn right on Martincoit. Drive 1.3 miles. Park on Martincoit. | Dog friendly: Trail Only | '),
  ('cmsjdek66002h04l7lgaus97t', 'fbd67f17defb6e5b7a891b89c1f8ce1b', 'Directions: Take the 5 to Rosecrans and head past Liberty Station. If you hit the Weinerschnitzel, then you''ve made it! | '),
  ('cmsqilt6f002d04jtk23z4ovn', 'fefaed01bbd179556b228fae620e55fb', 'Directions: Plenty of street parking. | '),
  ('cmsry1sd3002t04jsi7worq1k', 'd8f060f044278f1369e47c9153d9bbb1', 'Directions: Get off the I5 in PB and head west toward that undulating big wet blue thing. Then north toward those inviting flanks of Mt. Soledad. You have been there before. Ahhh . . . Look for moaning hashers. | '),
  ('cmsxnt3hv001t04icpc6369aw', '1d30683010f1150e2ded52597a92282f', 'Directions: Take I5 to Garnet(from North) / Grand Ave(from South) going Westbound. Make Right turn (North) on Lamont, and a left on Law Street | '),
  ('cms3nk84b001o04jyra4mll6o', '510ef41e77cf0d77f94d34daaccd47df', 'Directions: Small parking lot available, otherwise plenty of street parking. Uber/Lyft may be a good idea ;) | '),
  ('cmt0iouao001i04jrfjjzss1n', 'b499fc029a9846d3f933d90fd943112d', 'Directions: You can park in the parking lot on Orinda, on the street, and around the south side of the park is some parking as well. Avoid red curbs. You can also park over by the shopping area and on side streets. Its the beach, find some parking! | '),
  ('cmsxnt3ow001v04ic7i61kwbs', 'be1d95a950c71c011579930d4f1d746e', 'Directions: Take I5 to Garnet(from North) / Grand Ave(from South) going Westbound. Make Right turn (North) on Lamont, and a left on Law Street | '),
  ('cmt3dkl5u001r04l63fcyvz5e', '908208c093d1f24cb6c46713b79d2e6b', 'Directions: From the SW, take Lone Jack Rd to Fortuna Ranch Rd to Canyon de Oro, turn right on Paint Mtn and LFP. From all other directions, find Elfin Forest Rd to Fortuna del Este, which turns into Canyon de Oro, turn left on Paint Mtn and LFP. | '),
  ('cmsf335ou001c04l4vgilfjsx', 'cc9411cecc4c54559f1647fe284212fd', 'Directions: Mt Acadia Park in God''s Country Clairemont. | '),
  ('cmt7nw3s0001h04ii9vldsgiq', '26085c6dd20a03898d7bddc11df4c95f', 'Directions: Park out on Vallejo Ave/Saginaw Ave. It''s two houses away. Walk onto the Court, look for screaming hashers. | '),
  ('cmtby7pyz001i04jitaehz4cj', '976420a42500e97e2476283895d5b8a6', 'Directions: I-15 to Miramar Rd/Pomerado Rd.east. North on Avenida Magnifica | '),
  ('cmtj3eydc001i04jmcv6ed3lg', '530251694fbd4d75d92e9782460ab5c7', 'Directions: I-5 or I-15 to 78, exit at El Camino Real north into Oceanside. Drive north up the past Fire Mtn Dr and continue down the hill, immediately after crossing the railroad tracks take the left turn lane onto Industry St and into the Sprinter parking lot. or I-5 north past 78 and exit onto Oceanside Blvd. Turn left onto Oside Blvd and head east for 2 miles and turn right onto El camino Real then take the first street to the right onto Industry St and into the Sprinter lot. From the start/finish turn right onto El Camino and go to the first light at the top of the hill and turn right onto Fire Mtn Dr. At the 5th stop sign turn right onto Avocado St and then take the street to the left, Fuerte, 3rd house on the right. | '),
  ('cmtj3eyu3001k04jmhvo0w31w', 'dc525f598c78c2ba9dcb3b343687383e', 'Directions: From I15 take Clairemont Mesa Drive East to the end of the road. | '),
  ('cmtj3ez09001m04jm3vf4ov4t', '22bc1975f035c7ee1b6e1f6fcd599421', 'Directions: navajo road to boulder lake road to barker way A-A on trail, drive to B - 1 mile away 6471 Lake Badin Ave. Get there via Boulder Lake to Beaver Lake to Lake Badin A is Barker Way trailhead ( who said) is run start | '),
  ('cmtlyaoiq002404l7zos1firi', '58bc0031f238f5e5b26a113442f5261e', 'Directions: Park along Dowling Dr and Vincente Way | '),
  ('cmthnz2qr001i04lac09k6pxq', '50baaa249ac2fedc6d0b51e67f7fbd2e', 'Directions: Meet East of the Skate Park | '),
  ('cmtt3hwui001i04jigdqg84bm', '9fc19ce127dc89ec412b8f2b6d941372', 'Directions: From northbound or southbound Highway 5, exit on Genesee Avenue to the west. Drive up the hill about 3/4 mile where Genesee and Torrey Pines Road merge. Continue on Torrey Pines Road to the north another 1/2 mile then turn right onto Science Park Road eastbound. Drive down the hill about a quarter mile to the corner of Science Park Road and Torreyana Road, turn left and park along Torreyana Road. Meet in the green park the corner of Torreyana and Science Park Road. | '),
  ('cmtlyaoo0002604l79mi6xgtx', '4c5607f7eb90c2b5a6e27e199185c4f1', 'Directions: Get to the intersection of Juniper and Commonwealth in Kenny killing South Park and march your beerhole about half a block Southward. | Dog friendly: Trail Only | '),
  ('cmu33ktew001j04l53e0q61wa', 'd4a2200f924dcdae60ab4ed1967f13f0', 'Directions: 5 or 805 to Nobel Dr. Left or right onto Shoreline Dr. Right onto Toscana Dr. Start is at the covered pavilion on the right before the road turns left. Street parking avail. | '),
  ('cmu8tc7kr001g04jtt7axdhi3', '271d618c01aa2b48b69a20a08c9e4dcb', 'Directions: Use you GPS. | Dog friendly: Trail Only | '),
  ('cmu7dwcnj001404l9odykz9bt', 'd1a8b6b1f7f74a644601b69a17a52a38', 'Directions: Put the address in your favorite mapping app or click the Url below. | '),
  ('cmua8s226001l04l6hbugbfmu', '1d7558ef33e5fd64dfafe23912514a50', 'Directions: I-5 exit Sea World Dr/Tecolote Rd. east to west end of Tecolote Canyon Park | '),
  ('cmvo96wtv001g04l11c4m7daz', '4e63ce5e6df22602cdbcb5aa40322eff', 'Directions: Take Jamacha Rd off of I125 | '),
  ('cmtro22l0001l04l53jy622mb', 'b182e202e06671dc711c153a78e4a6b7', 'Directions: Park on Bonair St or Nautilus St, or along La Jolla Blvd | '),
  ('cmud3nuqx003g04l6cfkt4x64', '60537fe88ca47bf2353c898978241c38', 'Directions: North I-5 to Tamarack exit. Tamarack to Highland to Chestnut to Donna. Hwy 78 take El Camino to Chestnut to Donna. Park on street. | '),
  ('cmuej3pch001g04kz713a3401', '8ee4b9390a205f7665b753f7e6aa2e08', 'Directions: This parking lot is on Rambla De Las Flores just south of El Secreto road *** USE the Maps link! *** | '),
  ('cmufyjk2b002s04jqr2y4cdlp', '6e2224a9160297706250e6ebcbf51c75', 'Directions: Bay Ho - fairly near I-5 and SR-52 using Jutland Dr. or Morena Blvd. | '),
  ('cmwxoj26c003q08l361x06tfe', '0553c25bc0f8d3ceb573a5fdda107f01', 'Directions: From 56, take Carmel Valley Rd north. Turn left (north) on Pacific Highlands Ranch Pkwy. Park is about 1/4 mile on the right. We will be in the back of the park on the far left. | '),
  ('cmwnog3br000308l7lmv8c8z6', '16ad762cae1fb027a7a7c5b4a020c17b', 'Directions: click on the link below... | Dog friendly: Trail Only | '),
  ('cmx4tq0b8000208jylz7b7erl', '5f62090a453f16576ed090271a30092d', 'Dog friendly: Trail Only | '),
  ('cmx7olo56000208jk5hkaerl6', 'eb636b9bbc16804ded85bcad24c5d0df', 'Directions: We will be in the back in between the baseball field and tennis court. | '),
  ('cmwathhzm000j07jva7z7x7sm', 'b5da7d9d87bda842639722832a805864', 'Directions: West of the 805, off of Clairmont Mesa Blvd | Dog friendly: Trail Only | '),
  ('cmxg98sj4000207i92d9nqa63', 'f88b0f2a1e723666f97e0e4e4c4b40a5', 'Directions: Google Maps works | '),
  ('cmu1o4xma001q04jnhrtbp0uu', 'ec1e3ae56a3003498c7043995b7b750e', 'Directions: you know where it is!!! | '),
  ('cmxhoomgn000208lcpgx6h201', '1be4502c1d81fc53e7d209cf1548c817', 'Directions: I15 to Rancho Bernardo Rd East. RB Road Turns into Espola in Poway. NW Corner of the park | '),
  ('cmwte7t95000e08i9l59ha8s9', 'c10f276ba76ee7cc3d60e46688f9598e', 'Directions: SR56 exit Camino Del Sur south. Left on Torrey Santa Fe. Take the last before the road ends (a gate). Santa Fe Canyon Pl will be on the left | '),
  ('cmxetstn9002j08l0qoa0gxnq', 'ecbdb5393c399b199104f99237f380a1', 'Directions: I-5 north or south to Lomas Santa Fe, west on Lomas to the end at Fletcher Cove. End is on Cedros, two stop lights back up Lomas and take a right. | '),
  ('cmwktkd84003i08l5tk7x4d83', '172398578537784e88af59d442ea222f', 'Directions: Spreckels Park is on Orange Ave between 6th and 7th St in Coronado. Street parking around the park. | '),
  ('cmxqbhpxl001k07l3gkp45sn6', '9d91105e6f579f5006f36eba13906a00', 'Directions: Take the Mission Village Road exit from Friar''s Road (nearby 1-15). Head south towards Snapdragon Stadium. At the second light below Friar''s take a left onto Jacaranda which becomes San Diego Mission Road. Take the first left you come to and turn right into the parking lot. Park near the orange k-rails. Head to your left. Follow the sidewalk to the right until you see hashers. Try to be discreet because I''m not certain if hashing is authorized here, but the run start is pretty well hidden from prying eyes. | '),
  ('cmxujo37h000k08l7kn070s1w', '87e2f6d3b4c20b10b2ac9dc70899cca1', 'Directions: I5 to Lomas Santa Fe west, left on S. Nardo. If you get to that big blue thing with crashing waves, you have gone too far. | ');

UPDATE "Event" e SET description = l.lead || e.description, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM sd_lead l WHERE e.id = l.id AND md5(e.description) = l.old_md5;

-- The same for runs with nothing stored, or with other text between the two.
CREATE TEMP TABLE sd_full (id text, old_md5 text, description text) ON COMMIT DROP;
INSERT INTO sd_full VALUES
  ('cmo4n6zus000a04jp3hh9u4m3', '5a4547d462dc0399bb65fc5e65700c4e', 'Sunday, April 19, 2026 10:00am 3rd Anal HNT Earth Week run/Bar2Bar Hangover | Directions: We will be meeting by the bathrooms hopefully | Run and trash pick up while you are hungover and look like you lost the fight in the Blunder Dome! This is the 3rd Anal Hashers Not Trashers Earth Week Event brought to you by Remember the AlaMILF and Ain''t Nuthin'' but a Horn Dog ! This year we have decided to make Liberty Station and the water front area a better beautiful place. We will have trail and lunch per usual with some community service sprinkles! Please bring clothing or other hash items for a swap or donation to DAV if there are no takers. Bring gloves and a picker if you have one. We will provide Adopt a Highway trash bags.'),
  ('cmppx5ve3002b04l7i0h3mvij', '57a705f055ee5ab46d128d9c3b72418a', 'Directions: West of I5 and Genesee/N. Torrey Pines Rd | On After: Bring snacks and beverages to hang out after or New English Brewery: 11545 Sorrento Valley Rd #305, San Diego, CA 92121 | This is a unique trail for the fact that it will take you through Torrey Pines Preserve for the Turkeys and Eagles while the Super Eagle will proceed through the marsh area on the east side of Torrey Pines Rd. As a result of entering the park (and the threat of rangers), we cannot lay marks through this area, which gives you the opportunity to create your own trail, OR use the suggestions that we have provided in the Run Link above. Note: if you plan on entering either of the park areas, read the rules and don''t get caught. No dogs, food, bikes and other restrictions. The rest of trail outside of the Preserve will be marked. There will be two beer checks: Beer Check One on the west side of Torrey Pines Rd near the southern entrance to the park and Beer Check Two for the Super Eagles on the eastern side below the run start. There are links and QR codes for these locations on the Run Link. The Walker trail, Turkey and Eagle are an out and back trail, and will use Beer Check One twice. The idea is to hit the Beer Check One on your way into the park, and then hit it on the way back to the On-In. Keep in mind, if you start at 10:15am, you will have one hour and forty-five minutes to complete trail before food will be served at noon. So, make the correct choice and track your time so you are back at the On-In around noon. As you may want more time for the trail, we will have trail ready at 9am. If you choose to leave earlier than the 10am start, please sign your name at the run start in chalk and cross it out when you return. Walker Trail is approximately 2.6 miles, 1 beer check and all road. Turkey is about 5 miles with two beer checks, one water check and 50/50 trail and road. Eagle is about 5.8 miles with two beer checks, two water checks or more and 40/60 trail to road. Super Eagle is about 7 miles with two beer checks, one water check and 65/35 trail to road. Prepare yourself by reading the run link page and we will be available for questions at the NCH3 Saturday, May 30th run and at the beginning of the NCH3 Saturday, June 6th run.'),
  ('cmr12oja0001h04jp2ig9818l', NULL, 'Dog friendly: Trail Only'),
  ('cmqpn5lii001c04lcum88sx4i', NULL, 'Directions: 1670 Kettner'),
  ('cmt93bwuq001f04kwgt4e6kc3', 'dca0673a91d3a8fa0d5dd8a61353b71e', 'Directions: Overflow parking available at Gloria McLellan Senior Center | Cum along to see who will be your new mismanagement and welcome the GMs who will guide you into Saturday morning shenanigans for the foreseeable future. 50% road/trail suitable for road shoes - racists will be in their element. It will be hot so be aware of conditions for yourself as well as furry friends. Bring more water than you think you''ll need. On-After: 508 Tavern Walker: 2.5 miles Turkey: 4 miles Eagle: 6 miles with panoramic views'),
  ('cmu5ygjz7001k04ju2d0hm1fc', 'bcbf69e2389cdb3fae9e3173619f7c58', 'Directions: Go to Midland and Orange Blossom in Poway, park, walk deep into Eucalyptus forest, look for hashers, watch out for topless Fräuleins. | Welcome to the 55th Anal North County Oktoberfest! There will be beer, keg tossing, stein holding, Fräuleins in dirndls, men in lederhosen, ridiculous beer hats, and assorted Bavarian foolishness. But wait - thats not all! There will be a Douchebag Trail™ designed to make your knees weak and your lungs cry. All trails are engineered to break your heart. Bring poles if you need ''em. THREE BEER CHECKS: Two for normal hashers. One for Douchebags only. Bratwurst and sauerkraut provided by the Mayor of Poway hisself.* Costumes strongly encouraged. Dirndls, lederhosen, beer hats, and other questionable interpretations of Bavarian culture are encouraged. *The actual Mayor of Poway may or may not know about this. On-on');

UPDATE "Event" e SET description = f.description, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM sd_full f WHERE e.id = f.id AND md5(e.description) IS NOT DISTINCT FROM f.old_md5;

UPDATE "Event" SET "dogFriendly" = true, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "dogFriendly" IS NULL AND id IN (
  'cmmzbpnng001804l9gnqe8wp5',
  'cmmzbpnpm001c04l9ab6znr6g',
  'cmmzbpnx1001u04l9vn00rz00',
  'cmmzbpo44002a04l9k1l5kamb',
  'cmmzbpo8w002i04l9jylza037',
  'cmxt5orbq00enu6hnb06p0uce',
  'cmn6bx45200fg04jr57a0wujh',
  'cmxt5orfu00epu6hn2x17hgv6',
  'cmnnhwsja000504jrmbutrtq1',
  'cmnrs8byy000404jsc98ga4rw',
  'cmn1x4rs6000y04l4oqbt36fc',
  'cmnhs5drw000204laohefzsor',
  'cmod7y1od000j04l5zpkhv5hr',
  'cmokd669j002m04ihjdtr50ib',
  'cmormlq84002e04l1qqy788pl',
  'cmpss1hbl001404i9e25nr3sn',
  'cmpyhsrj0001g04jmctvzy0b6',
  'cmq8hvn0t001t04jr6duv9wow',
  'cmqwsczfp001f04leagws7ni0',
  'cmr12oja0001h04jp2ig9818l',
  'cmrci736s002h04jwvttwkahz',
  'cmrv2x3ap001m04ifmlbsangd',
  'cmrzd8o84001d04kzxi1kvz3u',
  'cms5305pt001i04l8so22xhta',
  'cmrs81h25000e04kw7j2e1bcy',
  'cmtlyaoo0002604l79mi6xgtx',
  'cmu8tc7kr001g04jtt7axdhi3',
  'cmwnog3br000308l7lmv8c8z6',
  'cmx4tq0b8000208jylz7b7erl',
  'cmwathhzm000j07jva7z7x7sm'
);

-- 5. Kansas City, 2017 to 2026 (#4080 #4081 #4083 #4084, and hares misread the same way). The adapter
--    reads the latest 100 posts, so these are the values of all 567, picked by hand where the stored
--    one is wrong: "19 December 5th Annual" filed on 5 December, "10-10:35 a.m." read as 22:00,
--    "Hares Away: 6:15pm" read as a hare, "ing at Stoll Dog Park" as a venue.
--    A scrape has already put the last 12 months right, but it never empties a hare it can no longer read.
--    NULL leaves a field alone and '' empties it. before_md5 is the row as it was read.
CREATE TEMP TABLE kc_run (
  id text, before_md5 text, date timestamp, start_time text, date_utc timestamp, title text, hares text, place text, clear_pin boolean
) ON COMMIT DROP;
INSERT INTO kc_run VALUES
  ('cms1vbqmc002d04kt7z903r6c', 'd0809de8c5a3b31e8de6729e7524d144', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1ck69100saplhnoddtmyo7', '4248a49bde60e5a1c3ea5ec1cc22c271', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1ck5vb00s8plhnwp4ie9s6', '78da1897f57516921c9d86b43b721b1a', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1ck4wf00s2plhnktgk1lrr', '0beb0d0126e44624fa059989c7fad5e4', NULL, '09:00', TIMESTAMP '2025-11-27 15:00:00', NULL, NULL, NULL, false),
  ('cmp1ck4op00s0plhng94rkksf', 'a9457629b73ea44412edc04e8e93a0df', NULL, NULL, NULL, 'Drinksgiving Trail and On-After', NULL, NULL, false),
  ('cmp1ck3au00rsplhnq79pahkw', 'c9dcc20f705f3d8b476cedb6ad62f0ed', NULL, '10:00', TIMESTAMP '2025-10-25 15:00:00', '9th Annal Pink ‘n Purple Dress Run', '', NULL, false),
  ('cmp1ck1nr00rgplhnl2wmpjnw', 'c19b1b7d3224d3e143831f190704309e', NULL, '17:45', TIMESTAMP '2025-09-19 22:45:00', NULL, NULL, NULL, false),
  ('cmp1ck16a00rcplhn5t5wx9r6', 'eff43285ddbca91c3e5eccfee0f415e6', NULL, '10:00', TIMESTAMP '2025-09-06 15:00:00', NULL, NULL, '7103 Harvard Ave Raytown, MO 64133', true),
  ('cmp1cjxhu00qqplhnq50m4acf', '1639bd43936d3b3f2dbc9f0fe4f9db38', NULL, '18:00', TIMESTAMP '2025-07-16 23:00:00', NULL, NULL, NULL, false),
  ('cmq9ot6x300dfrdhny0a9t4cb', '6d12e7c3c4052c9dd27ca8f99f9c0edc', NULL, '10:15', TIMESTAMP '2025-06-08 15:15:00', NULL, NULL, NULL, false),
  ('cmp1cjszh00pwplhnt8d8svdh', 'a3f6b10d91d04eca0e73658f6035bbfc', NULL, NULL, NULL, NULL, NULL, 'Parking lot near 1321 Burlington St Suite A, North Kansas City, MO 64116', true),
  ('cmp1cjpxu00pbplhn8i4kyqkv', '4ee76bce6533959a03bca53f19b4c594', TIMESTAMP '2025-04-16 12:00:00', NULL, TIMESTAMP '2025-04-16 23:00:00', NULL, NULL, NULL, false),
  ('cmp1cjnwr00ozplhnp0f99vk9', '1dfd5e1c81be4a210030f997a0de4a0d', NULL, NULL, NULL, 'Bring a Towel and Tu-Tu To Trail', NULL, NULL, false),
  ('cmp1cjmp700orplhnjyjx685z', '98b4243898c87810a281403d705b6dda', NULL, NULL, NULL, NULL, NULL, '507 Cherokee St, Leavenworth, KS 66048', true),
  ('cmp1cjl9n00ojplhnuzajakli', '73bae3eb90d7d11bb81a5b0f3b834479', NULL, NULL, NULL, NULL, NULL, '11018 Johnson Dr, Shawnee, KS 66205', true),
  ('cmp1cjku500ofplhnnlhkiwrg', '8b2773f2bf9c0593f85ec57370a96ec7', NULL, NULL, NULL, '3rd Annual Chili Cookoff and Trail', NULL, NULL, false),
  ('cmp1cjkhz00odplhnsrf3imjp', 'ec3aad6800612e91eb81e76507f3a205', NULL, NULL, NULL, '12 Down-Downs of Hashmas', NULL, NULL, false),
  ('cmp1cjjgf00o5plhn8yqv8hc5', 'e236c8bce2834b5c4bd59cbf8cb630fe', NULL, NULL, NULL, NULL, NULL, 'Cave Spring Park 8701 E Gregory Blvd, Kansas City, MO 64133', false),
  ('cmp1cjd3x00n7plhnkju5kms5', '85222748f1e6b9f5134164da6551bb19', NULL, NULL, NULL, NULL, NULL, 'Rockhill Grille (I may update the starting bar if it is too crowded) 2000 Grand Blvd, Kansas City, MO 64108', false),
  ('cmp1cjc2z00n1plhnuol41jhk', '25683b97f13e5778cfa9ce2ce6d62186', NULL, NULL, NULL, NULL, 'Jungle Jism’s Playground and Squirting KC', NULL, false),
  ('cmp1cjajf00mtplhnmp3ohm33', '9e8c8dadb09f28a100dd060ae27c4631', NULL, '18:00', TIMESTAMP '2024-05-31 23:00:00', NULL, NULL, 'Taps on Main 1715 Main St. KCMO', true),
  ('cmp1cj7l000mbplhn9pjnqdkt', '2a76f4795cc585a55d3cfb0d9eb7bc37', NULL, '11:20', TIMESTAMP '2024-04-20 16:20:00', NULL, NULL, NULL, false),
  ('cmp1cj6m500m5plhng1ee4chk', '170283ae4212d5deeacdc6fb382c5563', NULL, NULL, NULL, NULL, NULL, 'Chicken N Pickle 1761 Burlington St, North Kansas City, MO 64116', true),
  ('cmp1cj55d00ltplhn7gz0ppz0', '59d0465f73f4ae30a2492ba7ad3296f5', NULL, NULL, NULL, NULL, NULL, 'Casual Animal Brewing in the crossroads. 1725 McGee St, Kansas City, MO 64108', false),
  ('cmp1cj4aq00lnplhne7y3snbp', '6a37a5658a1e0ec313a7b55b7b21e8a9', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1cj3mw00ljplhn7253pnzd', '49225afeedfd05ed8641d93b7e8867cc', NULL, NULL, NULL, NULL, NULL, 'Gilhouly’s, 1721 W 39th St, Kansas City, MO 64111', true),
  ('cmp1cj36n00lfplhnhtvl42vt', '69dc1823d65e3365c92b4e0f7d00926f', NULL, NULL, NULL, NULL, NULL, '', true),
  ('cmp1cj2p100lbplhny2r9a5x1', '93f41c0074e87162c4dc2148ef0cd5f4', NULL, NULL, NULL, NULL, NULL, 'Parking lot across from the apartment complex at the intersection of East Missouri and The Paseo across The Paseo from this address: 449 The Paseo, Kansas City, MO 64106', true),
  ('cmp1cj22100l5plhn5r5lsye8', 'a146e88b1ebe8f6d89c8be7ca02125a2', TIMESTAMP '2023-12-02 12:00:00', NULL, TIMESTAMP '2023-12-02 20:00:00', NULL, NULL, NULL, false),
  ('cmp1ciyak00khplhnxb53320l', 'e67be9613116d5071685871477d5a36e', NULL, NULL, NULL, 'Get Maced!', NULL, NULL, false),
  ('cmp1ciur000jxplhn7eq00b8i', '24fd99150cfae5608175c7cfbfa6e7f4', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1ciuil00jvplhnigc6hbfm', 'c4183a93e668c775dd150ecb73368797', NULL, NULL, NULL, NULL, 'Visitor from Oklahoma Mace Turbater', NULL, false),
  ('cmp1cirg000jdplhnxmjw4pwd', '3c95f263ba661a8c0986eaabede6ed7c', NULL, NULL, NULL, NULL, NULL, 'Parking lot just east of 10701 Lee Blvd, Leawood, KS 66206', true),
  ('cmp1ciras00jbplhnyr9ornfj', '03fbd377bd78b3bd8035a769375c73a1', NULL, NULL, NULL, NULL, 'Black to the Cooter and Sampler', NULL, false),
  ('cmp1cipqp00j3plhnbdkrwh09', '7bbb19e3271eb6ce9b437bec65de2c43', NULL, '13:57', TIMESTAMP '2023-05-27 18:57:00', NULL, 'Whistles While He Jerks', NULL, false),
  ('cmp1cipem00j1plhnqobnyjqv', '46c1a7d41ac03ec5df34f6e2c9ed5188', NULL, NULL, NULL, NULL, 'Just Kirby', NULL, false),
  ('cmp1cioxe00ixplhnmf0o8h8c', 'a4932364224522eb54e4106d6f98120e', NULL, NULL, NULL, NULL, 'Just Kirby', NULL, false),
  ('cmp1cime400ijplhnjme69gp9', '9553f76e07bd9f48e867f976d2b8043f', NULL, NULL, NULL, NULL, NULL, '11477 Blue River Rd, Kansas City, MO 64137', true),
  ('cmp1cim5d00ihplhn53b1wfpp', 'afe7c32c64e660cee0c8f5cfb754620b', NULL, NULL, NULL, NULL, NULL, 'Shark bar on Shawnee Mission Parkway in Shawnee', false),
  ('cmq9osho80099rdhnozvsb7pg', '386cbe9b3a2cf56944769fa167da2733', NULL, NULL, NULL, NULL, NULL, 'iFLY parking lot 10975 Metcalf Ave, Overland Park, KS 66210', true),
  ('cmp1cijub00i5plhn0r38sdhy', '386cbe9b3a2cf56944769fa167da2733', NULL, NULL, NULL, NULL, NULL, 'iFLY parking lot 10975 Metcalf Ave, Overland Park, KS 66210', true),
  ('cmp1cijp800i3plhnqb2nx0g9', '41401a435e9b24ed076e55ca3f9bb81f', NULL, '10:00', TIMESTAMP '2023-03-11 16:00:00', NULL, NULL, '1340 Burlington St, North Kansas City, MO 64116', true),
  ('cmp1ciipu00hxplhnbo2z8soj', 'abef28634ccbb90fe6bfe81f6626837e', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1ciigw00hvplhn3y88jfo7', '0273baf0c11dfce7247c617d46329c23', NULL, NULL, NULL, 'Onesies, and Doughnuts, and Beers on Trail!', NULL, NULL, false),
  ('cmp1cihzm00htplhnqn00psrs', '20f6546ceb83cfcaa2ad123db5b35fcb', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1cifxp00hhplhn64a8a4l8', '23c1dbb3fdee1ebd1a42af3d2809f402', NULL, '18:00', TIMESTAMP '2022-12-27 00:00:00', NULL, NULL, 'Arno Park (corner of Ward Parkway and Arno Road)', true),
  ('cmp1cifrp00hfplhnx7qk621w', '76474bc72110b3abc96dd1b12f75fb5d', NULL, NULL, NULL, NULL, NULL, 'Parking lot west of Blvd Tavern behind Town Topic on Broadway', false),
  ('cmp1cifjr00hdplhnct6seb7f', '70e7e432f92a779e1e4c5432cc95dc07', NULL, NULL, NULL, NULL, NULL, '7103 Harvard Ave, Raytown, MO 64133', true),
  ('cmp1cif7r00hbplhnmpkowmoh', 'f4ffaad35ba8021306ae44610ecd99f5', NULL, NULL, NULL, '12 Down-Downs of Hashmas', '', NULL, false),
  ('cmp1cif1z00h9plhn98x3jmz2', 'f8563a22caca9f571844e710ec8b5051', TIMESTAMP '2022-12-31 12:00:00', NULL, TIMESTAMP '2022-12-31 17:00:00', NULL, NULL, NULL, false),
  ('cmp1ciex000h7plhnf23x7xjp', '45e3949fccc835cf97ad95f42249be76', NULL, NULL, NULL, NULL, 'I’m So Wet', NULL, false),
  ('cmp1cie5800h1plhnxgs8ir0r', 'd5ac063b2ffe55bb8b255d14aa2210fd', NULL, NULL, NULL, NULL, 'USSR, LickER, and Whory', NULL, false),
  ('cmp1cictt00gtplhn5dvmrzk5', '9723750df21ab58809deeab24236b567', NULL, NULL, NULL, NULL, 'Eco-Dildo & Pretty Woman', NULL, false),
  ('cmp1cickc00grplhnynj9azwv', 'eb858278e728179a414d1b9ffb3f48cb', NULL, NULL, NULL, 'Hasher, I NEED A HASHER / An In-Memoriam Trail', NULL, NULL, false),
  ('cmp1cic6h00gpplhn8jae9j09', '4aa5928f3de8f46194ad832c18035c4e', NULL, NULL, NULL, NULL, NULL, '', true),
  ('cmp1ciayn00ghplhnmzgw2ii8', 'b7321e4215decb563aebc1c5c8357ffb', NULL, '10:00', TIMESTAMP '2022-09-25 15:00:00', NULL, NULL, 'Big Crossroads parking lot between Lidia’s and the Union Station railroad', true),
  ('cmp1ci8qq00g3plhnrtwvvyra', '196d1c1bd33ecf3d85560bdf7c7cfcad', NULL, '15:00', TIMESTAMP '2022-08-06 20:00:00', NULL, NULL, NULL, false),
  ('cmp1ci7he00ftplhnc60sdc48', '03d105f31ac3593dd23a2e15bfddaeda', NULL, NULL, NULL, NULL, NULL, '6601 Craig Rd, Mission, KS 66202', false),
  ('cmp1ci6eg00fnplhnwm7yzouy', '8af948f0af03fea7e1010e9cbabd309f', NULL, '10:45', TIMESTAMP '2022-07-02 15:45:00', NULL, 'PMS', '', true),
  ('cmp1ci66w00flplhnyndwcwlb', '8e282a662410291351c9bfb8d8782dc2', NULL, NULL, NULL, NULL, NULL, 'Indian Creek Recreation Center at 103rd and Foster, 10308 Marty St, Overland Park, KS 66212', false),
  ('cmp1ci4n100fdplhnm5kj1bqi', '4931a67a2f2203a5074b28deaea98a3d', NULL, NULL, NULL, NULL, NULL, 'Frank A Theis Park 533 Emanuel Cleaver II Boulevard Kansas City, MO 64110', false),
  ('cmp1ci3ys00f9plhnnd64aak5', '6b3c392483389d8cd71d5352fd298bd3', NULL, NULL, NULL, NULL, '', 'Northeast parking lot of Bob Dougherty Park in Leavenworth. N 3rd St, Leavenworth, KS 66048 cross street Kiowa', true),
  ('cmp1ci3qk00f7plhntmrxx7wg', '2bd499d761280349be5a6ca6ab885b08', NULL, '18:00', TIMESTAMP '2022-06-08 23:00:00', NULL, NULL, NULL, false),
  ('cmp1ci3a600f3plhnefewh83y', 'e54ccc62dd96770635ccf46a16e266a5', NULL, NULL, NULL, 'Spock’s Annual Voyage Around the Sun Trail', NULL, NULL, false),
  ('cmp1ci29400explhnidii6831', '3373df2c40382d4eb970e2130ae16273', NULL, NULL, NULL, NULL, NULL, 'Mount Marty park! Seminary St & S Hill St, Kansas City, KS 66103', true),
  ('cmp1ci07700elplhnv6j5je94', '1bf8837dcde8f8f9fe31b5f5372c3221', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1chzto00ejplhn71qtb0x1', '0039e85d35441148192c34b4a901f89f', NULL, '10:00', TIMESTAMP '2022-03-20 15:00:00', NULL, NULL, NULL, false),
  ('cmp1chz0700efplhnepjajhe2', 'bc98928c0d896671badc13533d6a0ada', NULL, '10:00', TIMESTAMP '2022-03-12 16:00:00', NULL, NULL, 'Christine’s Firehouse', true),
  ('cmp1chy9f00e9plhnfevfcd26', '150b6c33fd8cf674dac96b0de419d6e4', NULL, NULL, NULL, '02222022 Great Twosday Trail', NULL, NULL, false),
  ('cmp1chxl700e5plhnqg4w7bxm', 'fc27882913dcaa88d490f3055e84dff6', NULL, NULL, NULL, NULL, NULL, 'Little Blue Valley Park 8259 S Noland Rd, Kansas City, MO 64138', true),
  ('cmp1chx2u00e1plhnzvydzwhx', '015662453040a8cbbb74f35b350f4a30', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1chwbq00dvplhncah16mbu', 'c76711028c74c18a39c737c73271fc18', NULL, NULL, NULL, NULL, NULL, 'Dirty Bird in Raytown', false),
  ('cmp1chw2100dtplhn08d10sma', 'b4765592ddaa7b5a44d346150145cfa8', NULL, NULL, NULL, NULL, NULL, 'Rock Island Woodson Trailhead near 7198 Woodson Rd. Raytown, MO 64133', true),
  ('cmp1chvwb00drplhnirtemtm1', '6adcf53ef41831f88bfe30dd9676f86a', NULL, NULL, NULL, NULL, NULL, '', true),
  ('cmp1chvbe00dnplhnxgmgpfgo', 'a9d54173b97d09a630030238e074ae4c', NULL, NULL, NULL, 'PMS Leads the Pack', 'PMS', NULL, false),
  ('cmp1chsv400d9plhnoykit7xr', '6764affac5487aadfce4ce39d9122f82', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1chsj800d7plhn7cmj6y73', 'ade11d0784515897ce6995b13e70ad21', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1chqf600cvplhnd1dvla3k', '5202dc7f7d49cad2580cd4ef60bc71ab', NULL, '09:45', TIMESTAMP '2021-09-06 14:45:00', NULL, NULL, NULL, false),
  ('cmp1chq2700ctplhnjs82jg8q', '7c13c7f90dc4d855b1ad272c2f5fa669', NULL, NULL, NULL, NULL, 'PMS', NULL, false),
  ('cmp1chpjf00crplhno7d3e6kl', 'c815faa00c9d4a2de4e7da334fa28c20', NULL, NULL, NULL, NULL, 'PMS & Naked Rider', NULL, false),
  ('cmp1chp6i00cpplhn9qzisb13', '309ca35284d1a84f12331d859a1f7569', NULL, NULL, NULL, NULL, 'PMS', 'Old Macy’s parking lot at the northwest corner of Mission and 71st Street – 4000 W 71st Street, Prairie Village, KS', false),
  ('cmp1cholu00cnplhnonrddlzp', '3eb8baa89f63a892f6dfae2aa85ead08', NULL, '10:30', TIMESTAMP '2021-08-22 15:30:00', NULL, NULL, 'The Sandbox 509 NW Barry Rd, Kansas City, MO 64155 near 169', false),
  ('cmp1cho7l00clplhnrmdwj5tz', 'de4cfa18bcd62b9ca497dbbc4f88d294', NULL, '10:00', TIMESTAMP '2021-08-21 15:00:00', NULL, NULL, NULL, false),
  ('cmp1chnu800cjplhnk5hfrnh7', 'a6e6aef48d879908a9e00b473bca7d45', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1chnoe00chplhn9ij75umq', '240424b34ba85d95a223fd6e2bb5bc4d', NULL, '09:45', TIMESTAMP '2021-08-15 14:45:00', NULL, NULL, NULL, false),
  ('cmp1chmqz00cbplhnddxefuuh', '064ef110ef358e8b16fdc6ce21311af6', NULL, NULL, NULL, NULL, NULL, '7004 Manchester Ave, Kansas City, MO 64133', false),
  ('cmp1chlen00c5plhnoz5oktvu', '70fef1600fc9c7eb32cbcb8b3d7ee378', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1chky700c3plhn2vftukoz', '011ed034c099975f6a7d5c6336dc0e63', NULL, NULL, NULL, NULL, 'PMS and Sampler', NULL, false),
  ('cmp1chjn600bxplhno76igllf', '8e9557f59ce21487ab11568ea9c13a94', NULL, NULL, NULL, NULL, 'PMS', NULL, false),
  ('cmp1chjc600btplhnh5i5tjzj', 'a362ec2acc827aa952fbb9c2b4d4c300', NULL, '11:00', TIMESTAMP '2021-06-05 16:00:00', NULL, '', 'Kelly’s Westport Inn 500 Westport Rd, Kansas City, MO 64111', true),
  ('cmp1chh2r00bdplhnxp81vsy7', 'b9d9dfd205fcdbc154bd86f3e29af5e5', NULL, '18:00', TIMESTAMP '2021-05-05 23:00:00', 'Drinko De Mayo', NULL, 'Tennis courts behind Shawnee Park on S 7th Street Trfy (between Shawnee & Osage Ave)', true),
  ('cmp1chflt00b5plhnnxetuudd', 'be4272e68485fe0cf4e9c6cfe303a785', NULL, '13:57', TIMESTAMP '2021-04-10 18:57:00', NULL, NULL, '7600 NE Antioch Rd, Kansas City, MO 64119', true),
  ('cmp1che6x00axplhnwhsoxnaj', 'a1b4abfe318a9c261ecaaeeefcb194af', NULL, NULL, NULL, NULL, 'Frankentitties, Dogshit, and SowCow', NULL, false),
  ('cmp1chdph00atplhnzgf7a8zs', 'd04f74d32a2ab2d8d158a1f49a2db09c', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1chbop00ahplhncn0ual4r', 'a39de85f7383f2ffca3797f2663ec4ac', NULL, NULL, NULL, NULL, NULL, '4701 E Gregory Blvd, Kansas City, MO 64132', true),
  ('cmp1chaeh00a7plhndq7q5xek', 'c9f62214dd7a71830a2b8c23b82e2c2a', NULL, '11:00', TIMESTAMP '2020-12-05 17:00:00', NULL, NULL, '10800 Blue River Rd, Kansas City, MO 64131', true),
  ('cmp1ch9kb00a1plhnzvfzqa7p', 'cfc2c697ed3a5cb3f92be386cdfd7340', NULL, NULL, NULL, NULL, '', 'Loose Park', false),
  ('cmp1ch960009zplhn7jbrfyjw', '2b337c713fc570426fbb72113dafd4fc', NULL, NULL, NULL, NULL, NULL, 'Stoll Dog Park 12500 W 119th St. Overland Park, KS', false),
  ('cmp1ch84n009tplhn4w045tfs', '4e957cecfb3db2b0734dccef54d33a0f', NULL, NULL, NULL, NULL, NULL, 'Tiffany Springs Park: N.W. 88th St. & N. Hampton Road, Kansas City, MO 64153', true),
  ('cmp1ch7zf009rplhn92nhafdu', '38012cb82ea772bed7e4f8e2c049177c', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1ch7dv009nplhn51p3hq05', '1bbc8ba7bbbd4bc2ed20bed41cabb886', NULL, NULL, NULL, NULL, 'PMS, CB, and Ditcher', 'East side of Sunnyside Park at 83rd and Wornall', false),
  ('cmp1ch751009lplhn6rgmuekp', '6370f23e58bd62326e2c2d0b895d903d', NULL, NULL, NULL, NULL, NULL, '', true),
  ('cmp1ch6xa009jplhn3i1prb3s', '8b8a05105bb3d20c21434994e73c7b41', NULL, '14:00', TIMESTAMP '2020-10-10 19:00:00', NULL, NULL, NULL, false),
  ('cmp1ch67z009fplhn17zbyfpr', '0cfc7de4d8177d1e54f33f5ab6eed2b3', NULL, NULL, NULL, NULL, 'PMS', 'Parking lot at the entrance to city park at the intersection of Park Drive, Grandview Blvd, and City Park Drive in Kansas City Kansas', false),
  ('cmp1ch5nw009bplhneeq4kk06', 'c260bb203d39860fdd40e5a417bfc2e0', NULL, NULL, NULL, NULL, NULL, 'Old bowling alley across from the Peanut at 5400 Martway St, Mission, KS 66205', false),
  ('cmp1ch57r0099plhngf1rzdza', 'f2cdc7d7691cf5d653c4c3e50f211de2', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1ch4tm0097plhnki413udz', '885ebeb3245191894510a439cfb84c6a', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1ch4og0095plhnh70nlf0x', '6baf3509d16e1a716243d1fc5926e294', NULL, NULL, NULL, NULL, NULL, 'Heritage Park Baseball Field parking lot 328 E Main St, Smithville, MO 64089', true),
  ('cmp1ch4cu0091plhnphysgs6u', 'e30668ab3f65326cd15ffc665a4c4f46', NULL, NULL, NULL, NULL, NULL, 'Herman Laird Park 11500 Johnson Dr, Shawnee, KS 66203', true),
  ('cmp1ch379008tplhnqo7bhtxt', 'ea5fbbb5e5806c1245c9c58bd5aeae18', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1ch2fx008pplhngba4lalm', 'c32642cf64c05a184c2185d7c36cdf96', NULL, NULL, NULL, NULL, NULL, 'Riverside Mid-Continent Public Library 2700 NW Vivion Rd. Riverside MO 64150', true),
  ('cmp1ch2ar008nplhnhb8l9jav', '84b959fc86f176f271e24b83199e00b2', NULL, '09:25', TIMESTAMP '2020-07-25 14:25:00', NULL, '', '', true),
  ('cmp1ch1zl008lplhndw3rkm1c', 'c944f6cac439a9c6a3b9335f17f5be58', NULL, NULL, NULL, NULL, '', '', true),
  ('cmp1ch0yx008fplhnobvwvo2i', '48f23c04d8347d5b1edbc86e1ca4d97f', NULL, '10:00', TIMESTAMP '2020-07-12 15:00:00', NULL, NULL, 'Green Room Burgers and Beer 4010 Pennsylvania Ave. KCMO', true),
  ('cmp1ch0sh008dplhnip5blh7d', 'f4481928e0751740e47bd432f0968f72', NULL, NULL, NULL, NULL, NULL, '', true),
  ('cmp1ch0gy008bplhnav5kwwtd', '503f8c54d92f7e1fe7e9f77552137a98', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1ch02p0089plhn4suf35j3', '7a56e67f8561c87222306ed139e2dbe2', NULL, '18:00', TIMESTAMP '2020-07-01 23:00:00', 'Franken Trail', NULL, 'KC Bier Company 310 W 79th St Kansas City, Missouri', true),
  ('cmp1cgzct0083plhn9vx3m92e', '91c310c30bc6e0b7990e6d73d8e6f44a', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1cgyux007xplhng8jvzopu', 'b2780811556bbb10f6481134b4232e69', NULL, NULL, NULL, NULL, NULL, '', true),
  ('cmp1cgy86007tplhne7o48xqc', '53730d1361e492b5708c65149c389c79', NULL, NULL, NULL, NULL, 'Just Zach, Just Lazarus, Just Eric', NULL, false),
  ('cmp1cgxth007rplhnqnlve3cj', '049896e2118c291c7630f6ab3b975031', NULL, NULL, NULL, NULL, NULL, 'Blue Line Bar near City Market. 529 Walnut St, Kansas City, MO 64106', false),
  ('cmp1cgxej007pplhni0czcd9q', '5addd183f2d3ea0feab1e79795d9de69', NULL, NULL, NULL, 'Future’s Too Tu Tu Bright Trail', '', NULL, false),
  ('cmp1cgx14007nplhn9zatayhf', '11ff70194dc016c4d35f5ec5af41a776', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1cgwvz007lplhnc8qmo9xm', 'bafa363d9ae67186918e418098a5ffca', NULL, NULL, NULL, NULL, '', 'KC Firefighters Memorial 4000-4038 E 87th St, Kansas City, MO 64132', true),
  ('cmp1cgwnl007jplhnekr5gci2', '5e21e29bb6a1dde3b78bffa713924ce2', NULL, '14:00', TIMESTAMP '2020-02-08 20:00:00', NULL, NULL, NULL, false),
  ('cmp1cgw7a007hplhnkpkuste0', '0eee03e1001ba9e844b6801f5581eb12', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1cgvp4007dplhncb1hal25', '1272460ad76e2905b070fdbe018d2ed2', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1cgvgr007bplhnm6ufo4t4', '72637341c316eea8cc0d6c18c8b2eafc', NULL, '13:30', TIMESTAMP '2020-01-11 19:30:00', NULL, NULL, NULL, false),
  ('cmp1cgv7n0079plhndqt61dgn', 'd01d2d94616c3bdc5742898821370dc0', NULL, NULL, NULL, NULL, '', 'Cronin’s Bar & Grill 12227 W. 87th Pkwy Lenexa, KS 66215', true),
  ('cmp1cguxk0075plhn4cho5gcp', '0c2ea806ff22de0e67f4288c540c401c', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1cgt1r006tplhn9v5dvvi8', '6db21cf5d72bbafd26da532f2e58d081', NULL, NULL, NULL, NULL, 'Two Wall Bangers and Black to the Cooter', NULL, false),
  ('cmp1cgrvj006lplhnnav127e6', '929276b0ff3f5905440ed76511730d94', NULL, '09:45', TIMESTAMP '2019-10-27 14:45:00', NULL, NULL, NULL, false),
  ('cmp1cgr7p006hplhnsaunoetu', 'd22401b22586b32de82820fca3efeafb', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1cgqpb006fplhnrxjbiew0', 'b943f21a3bb83583b435f9119d16ed5d', NULL, NULL, NULL, NULL, NULL, 'Wyandotte County Lake / Shelter 7', true),
  ('cmp1cgq4f0069plhnelv8pxxg', 'fa69ee7a681296a5d30604072e551600', NULL, NULL, NULL, NULL, NULL, '8703 Shawnee Mission Pkwy, Mission, KS 66202', true),
  ('cmp1cgpvc0067plhnnncy1ivn', 'ec01ab504298a572257a5134ea720b3e', NULL, '18:00', TIMESTAMP '2019-09-25 23:00:00', NULL, NULL, NULL, false),
  ('cmp1cgntw005vplhnyq307789', 'e92edbb5321b7cd3c156d260f2fcecae', NULL, NULL, NULL, NULL, 'PMS', NULL, false),
  ('cmp1cgnow005tplhnn0wktgl7', '113c9d9efcf89e2d2d5544a9537c417d', NULL, NULL, NULL, NULL, 'Sampler and Just Lenin', NULL, false),
  ('cmp1cgncz005rplhn9gbilfgc', 'f353a284e98fc838d66785c392b96a6b', NULL, NULL, NULL, NULL, 'Spock', NULL, false),
  ('cmp1cgmi7005lplhn9yb4jjr2', '0d216119eb6e8292c16b753f09908e9a', NULL, NULL, NULL, NULL, 'Once Over Easy and Tooth Fairy', NULL, false),
  ('cmp1cgm4m005jplhnnsuiw25a', '9012a7beef95aee0de88f6e5ca42a6ce', NULL, NULL, NULL, NULL, 'Frankentitties', NULL, false),
  ('cmp1cgl0p005dplhn25cuqvrn', 'b877264dcc1768702df60b279e6963ff', NULL, NULL, NULL, NULL, NULL, '16 43rd St, Kansas City, MO 64111', true),
  ('cmp1cgkvi005bplhn14cwpzv4', 'b71b104db67c7c1c1d7c896ecb4450e4', NULL, '15:00', TIMESTAMP '2019-07-20 20:00:00', NULL, '', '', true),
  ('cmp1cgkn40059plhnhpha83sb', '33333113ef612358a814b3ab1fcef0b7', NULL, NULL, NULL, NULL, NULL, '12 W 63rd St. Kansas City, MO 64113', true),
  ('cmp1cgivu0051plhn2ze0mko1', 'da3528db155889b3f80e470444a43f4e', NULL, '15:00', TIMESTAMP '2019-06-22 20:00:00', NULL, NULL, NULL, false),
  ('cmp1cgiaf004xplhncjooisxg', '9fe62898c2468f8f9f07ad39a6dfa3e7', NULL, NULL, NULL, NULL, NULL, '', true),
  ('cmp1cgi3h004vplhndmf59p3x', '831b4846ca93112f426eb0ccac5de7cf', NULL, NULL, NULL, NULL, '', '', true),
  ('cmp1cghu8004tplhndlwfe5tc', '8d70611b775aefbc2bb5d5c75103424c', NULL, '18:00', TIMESTAMP '2019-06-05 23:00:00', NULL, NULL, NULL, false),
  ('cmp1cghc7004rplhn2qr4je0y', '7eb2d45be586d7db11c2c1dde4fb207c', NULL, NULL, NULL, 'KC Campout DNR Edition', NULL, NULL, false),
  ('cmp1cggy2004pplhnyed9luh5', '9baf0906423400e3bb348a7baea206d3', NULL, NULL, NULL, NULL, 'PMS', 'Englewood Park', false),
  ('cmp1cggji004nplhn661wdslu', '9ce0e911b14031a3ef756602807fc51a', NULL, NULL, NULL, NULL, NULL, 'The Levee Bar & Grill 16 43rd Street Westport', false),
  ('cmq9or8lv002brdhnbnd2s53k', '193ac4d1d588d00e1192baa6705ae77a', NULL, '10:00', TIMESTAMP '2019-05-19 15:00:00', NULL, NULL, 'El Pueblito', true),
  ('cmp1cgfsj004jplhne6mnz2o2', '193ac4d1d588d00e1192baa6705ae77a', NULL, '10:00', TIMESTAMP '2019-05-19 15:00:00', NULL, NULL, 'El Pueblito', true),
  ('cmp1cgfmd004hplhnsubkhtq1', '1d77ec605f47153ea47959fb6ca84701', NULL, NULL, NULL, NULL, NULL, 'Fat Matt’s Vortex, 411 N 6th St, Kansas City, KS 66101', true),
  ('cmp1cgfeo004fplhnk7u5e3ma', '50865281cfe23e1b45c28f3a6dcf725f', NULL, '18:00', TIMESTAMP '2019-05-15 23:00:00', NULL, NULL, NULL, false),
  ('cmp1cgew7004bplhnyf0tzpxv', '2b487d56e5ef705a9cc51fd7f04c63b2', NULL, NULL, NULL, NULL, 'PMS', NULL, false),
  ('cmp1cgd03003zplhntt88m3ie', '06707f4c0a2ba57f04e0b8b29f2861fe', NULL, NULL, NULL, NULL, NULL, '', true),
  ('cmp1cgcdg003vplhn88y4bmgx', '91d4526ab59e4214ef2174b738036e21', NULL, NULL, NULL, NULL, 'Sweaty Hot Lips and Two Wall Bangers', 'O’Malley’s Pub 500 Welt St, Weston, Missouri 64098', true),
  ('cmp1cgc5i003tplhnlnh7es3y', '564911b20c2b427dde1eb0b60d42c0ef', NULL, NULL, NULL, NULL, NULL, 'The Campground 1531 Genessee St. Kansas City, MO 64102', true),
  ('cmp1cgb3j003pplhnc4rak4c2', '127b694d893f1ed58f811562e2b087c8', NULL, NULL, NULL, NULL, NULL, 'Macken Park in NKC 3005 Howell St, North Kansas City, MO 64116', true),
  ('cmp1cgaue003nplhncqskion0', 'a31cdda7873523c09e20d23ece5f50d1', NULL, NULL, NULL, NULL, NULL, 'BrewTop Pub & Patio', true),
  ('cmp1cgam5003lplhndeyd2mnx', '8e9385784a432571203809883a746d93', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1cg8v10039plhns9v10882', 'a9a66f6ce598e456c4b648ec8c00390d', NULL, '18:00', TIMESTAMP '2019-01-31 00:00:00', NULL, NULL, 'Broadway Arcade 1000 Broadway Blvd. Kansas City, MO 64105', true),
  ('cmp1cg8cu0035plhnbavukqm5', '1f1981600ac1a4ea70464826b04265e6', NULL, NULL, NULL, NULL, NULL, 'Fluffy’s Swedish Pub 507 Cherokee St. Leavenworth, KS 66048', true),
  ('cmp1cg6f0002rplhn1y9udzj0', '1448abe69eddb5bb7109e47f0af011e9', NULL, '14:00', TIMESTAMP '2018-12-08 20:00:00', NULL, NULL, NULL, false),
  ('cmp1cg5ha002nplhnv3dd25y4', '5a8c3d3199fa50ab26e0755bbacee19b', NULL, NULL, NULL, NULL, '', '', true),
  ('cmp1cg57r002lplhn9kf4z7pf', '01bc65e279a33ad490fae6b848ecb2c4', NULL, NULL, NULL, NULL, NULL, '4125 N Mulberry Dr. Riverside, MO 64116', true),
  ('cmp1cg3ro0029plhnbejsfon5', 'b8385094bc26ecdecfa49caccdd73d94', NULL, NULL, NULL, NULL, NULL, 'Lidia’s Kansas City 101 W 22nd St Kansas City, MO 64108', true),
  ('cmp1cg3kr0027plhn5n09tvby', '0e28ba1a79cc23a4dd916252265e0928', NULL, NULL, NULL, NULL, 'Mammwich and Sweaty Hot Lips', 'Tiffany Springs Water Park 9400 N Congress Ave. Kansas City, MO 64153', true),
  ('cmp1cg2q20021plhn9rxbvwqy', 'f8a9de19efc0f5e3adca8877262ad7ce', NULL, NULL, NULL, NULL, '', 'The Ship, the epic bar in the West Bottoms!', true),
  ('cmp1cg1sf001tplhnemg85q56', 'c715b35e1b38e34fac9a079c99975661', NULL, NULL, NULL, NULL, 'Two Wall Bangers', 'Summercrest Park Overland Park, KS 66210', true),
  ('cmp1cg11x001nplhn70kw20al', '33267243680aa2e2f007645e16b0ca68', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1cg0nx001lplhnlvml5wbi', 'fc018dc8b31de5fe3047683050a516d3', NULL, NULL, NULL, NULL, 'PMS', 'Tower Park at 7500 Holmes Rd, Kansas City, MO 64131', false),
  ('cmp1cfxyx0017plhnu8sic76y', '3760a37d48e9a81353bedb3ab303cff6', NULL, NULL, NULL, NULL, '', NULL, false),
  ('cmp1cfx870013plhni40pa91v', 'd2fd14b77f6d7a690e7613b95512ffb7', NULL, '18:15', TIMESTAMP '2018-07-11 23:15:00', NULL, NULL, NULL, false),
  ('cmp1cfw2d000xplhnj3feydko', 'bf0d561783b654870749daf418aedbea', NULL, NULL, NULL, 'No MINK Trail', NULL, NULL, false),
  ('cmp1cfvo3000vplhna295lm9y', '6780ca178d15cdd21413d1ba266cfb21', NULL, NULL, NULL, 'Pitch Perfect Trail', NULL, NULL, false),
  ('cmp1cfvak000tplhnaxglzfhc', 'cd4fbff8042da4e8669b68186283f17b', NULL, NULL, NULL, 'Spawns of June Trail', NULL, NULL, false),
  ('cmp1cfux1000rplhn1hilkeh7', 'f92998b903a50eeac7a813a4a10de5b1', NULL, NULL, NULL, NULL, NULL, 'Minor Park, North entrance', true),
  ('cmp1cfsuo000hplhnpm4x46qc', '32e84ed2131e463accaf1fa0ec3c4f5b', NULL, '18:15', TIMESTAMP '2018-05-30 23:15:00', NULL, NULL, NULL, false),
  ('cmp1cfrxs000bplhnusvuog02', '1ceef4cf8da0550b127831f94157541c', NULL, '18:15', TIMESTAMP '2018-05-16 23:15:00', NULL, NULL, NULL, false),
  ('cmp1cfr720007plhnyro27lxj', '33accd7f081b5f40a11742c4fa1762ad', NULL, '18:15', TIMESTAMP '2018-05-09 23:15:00', 'Wednesday Hash', NULL, NULL, false),
  ('cmp1cfq1m0001plhnepzvjun1', 'f1a8df1455d9b73f95be4da10ba52e5d', NULL, '18:00', TIMESTAMP '2017-07-18 23:00:00', NULL, NULL, 'Buzzard Beach (a KCH3 favorite hangout)', true);

UPDATE "Event" e
SET date = COALESCE(k.date, e.date),
    "startTime" = COALESCE(k.start_time, e."startTime"),
    "dateUtc" = COALESCE(k.date_utc, e."dateUtc"),
    title = COALESCE(k.title, e.title),
    "haresText" = NULLIF(COALESCE(k.hares, e."haresText"), ''),
    "locationName" = NULLIF(COALESCE(k.place, e."locationName"), ''),
    latitude = CASE WHEN k.clear_pin THEN NULL ELSE e.latitude END,
    longitude = CASE WHEN k.clear_pin THEN NULL ELSE e.longitude END,
    "locationCity" = CASE WHEN k.clear_pin THEN NULL ELSE e."locationCity" END,
    "locationAddress" = CASE WHEN k.clear_pin THEN NULL ELSE e."locationAddress" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM kc_run k
WHERE e.id = k.id AND e.status = 'CONFIRMED'
  AND k.before_md5 = md5(concat_ws('|', to_char(e.date, 'YYYY-MM-DD'), COALESCE(e."startTime", ''), COALESCE(e.title, ''),
                                   COALESCE(e."haresText", ''), COALESCE(e."locationName", '')))
  AND (k.date IS NULL OR NOT EXISTS (
    SELECT 1 FROM "Event" o WHERE o."kennelId" = e."kennelId" AND o.date = k.date AND o.status = 'CONFIRMED'));

-- The run stored on 10 August is the one of 29 August ("29 August 10th Annual"), which the scrape has
-- since filed on its day.
UPDATE "Event" e SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE e.id = 'cmsj0lwvt001u04lacwxbzx5y' AND e.date = TIMESTAMP '2026-08-10 12:00' AND e.status = 'CONFIRMED'
  AND EXISTS (SELECT 1 FROM "Event" n WHERE n."kennelId" = e."kennelId" AND n.date = TIMESTAMP '2026-08-29 12:00'
              AND n."sourceUrl" = e."sourceUrl" AND n.status = 'CONFIRMED');

COMMIT;
