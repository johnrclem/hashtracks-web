-- Founder names: hash names, and a legal name only where the kennel itself publishes it.
-- Refs #4184.
-- Guards compare a hash of the old value, so the replaced names are not written here again.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Kennel" SET "founder" = 'Vegemite (co-founder Penile Anchor)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'abqh3' AND md5("founder") = '4d5b6b7a99072d1280fd33f37ec04a3a';
UPDATE "Kennel" SET "founder" = 'Hash Mouth', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'abujah3' AND md5("founder") = 'f5eb3180c0916b1353765ecde2c4ca85';
UPDATE "Kennel" SET "founder" = 'No Hands', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'agnews' AND md5("founder") = '127fc249f6e9f437640456cba1ad6f10';
UPDATE "Kennel" SET "founder" = 'Hazukashii (co-founders Anal Farmer, DOT)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ah3-hi' AND md5("founder") = '32a3f5607c6b99eeffc4e6c91d746596';
UPDATE "Kennel" SET "founder" = 'Kraft Dinner', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'bash-eh3' AND md5("founder") = '5b6ad1df0734e6a3b4055c8fa703675c';
UPDATE "Kennel" SET "founder" = 'China Brush', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'bbh3' AND md5("founder") = '85428ddd7723c07c5ffb9d4028caae9f';
UPDATE "Kennel" SET "founder" = 'Overdrive', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'beerh3' AND md5("founder") = '873877e0ae635db6ce9c3653d4085741';
UPDATE "Kennel" SET "founder" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'bh3-ro' AND md5("founder") = '93fd6b411a4279d65b713a8634640dfa';
UPDATE "Kennel" SET "founder" = 'Jammies (co-founders Mad Max, Mealticket)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'bsh3-ch' AND md5("founder") = '61293cfb7d31a27802861ee3a6860ef2';
UPDATE "Kennel" SET "founder" = 'MoneyShot', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'budh3' AND md5("founder") = '123af4f084019260c7eb86ef3f7efa2a';
UPDATE "Kennel" SET "founder" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'bvd-h3' AND md5("founder") = 'b19b8a6078b1989ae001e22f290c45c8';
UPDATE "Kennel" SET "founder" = 'PMW & Basil', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'c2h3-gb' AND md5("founder") = '48c8fffc4a65575da7aa6ccd62b4b8d1';
UPDATE "Kennel" SET "founder" = 'Ewor', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'capital-h3-au' AND md5("founder") = 'aec68635b6a6dbbd84b230528266d876';
UPDATE "Kennel" SET "founder" = 'Downwind (co-founders Horn-E, Cosmo)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'cfmh3' AND md5("founder") = '23b8697be0b0bb7ecd7f0d63e08405e8';
UPDATE "Kennel" SET "founder" = 'Sir Guy of Guy', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ch3' AND md5("founder") = '1f3353d0efa2bd96eacfc007b0b22da9';
UPDATE "Kennel" SET "founder" = 'Phil Spooner', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ch3-gb' AND md5("founder") = '993522e47abd437f050966c8fcd7a883';
UPDATE "Kennel" SET "founder" = 'Fleet Stryder (co-founder Honey Thighs)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ch3-nc' AND md5("founder") = '63a3dc9b96a637c81fa87226bdc7adfa';
UPDATE "Kennel" SET "founder" = 'Pretty Boy', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ch4-dk' AND md5("founder") = '3d451f2d44a846868cd7e003754170c0';
UPDATE "Kennel" SET "founder" = 'I-Feel Tower (co-founders 2nd Cumming, Choo Choo, 17/18)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'chain-gang-hhh' AND md5("founder") = 'cfdba4f0b106fde9320a3951fba39291';
UPDATE "Kennel" SET "founder" = 'Shit Happens (co-founders Melon Molester, Bo Peep)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'chh3' AND md5("founder") = '5d55c6a70dd5a71255f146d899044559';
UPDATE "Kennel" SET "founder" = 'Myrtle', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'cityh3' AND md5("founder") = 'aaec51de9988036e39ddd541aadb0b19';
UPDATE "Kennel" SET "founder" = 'Gnog Gnog (co-founder Dogfish)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'clh3-sd' AND md5("founder") = 'd02cf9fb605cac93502ac191309dcc21';
UPDATE "Kennel" SET "founder" = 'Groucho', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'coeh3' AND md5("founder") = 'c00698f2e03ecdfd4a86df89b50d38e0';
UPDATE "Kennel" SET "founder" = 'Hash Harlot & Slippery Seaman', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'colh3' AND md5("founder") = 'fccda61e2b560063b744752e753c921d';
UPDATE "Kennel" SET "founder" = 'Hoot & Bush Whacker', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ctrh3' AND md5("founder") = '9f01360115b34e9680ce44b2af4aa7b2';
UPDATE "Kennel" SET "founder" = 'Seaman Shower (co-founders Bloody Mary, Astroglide)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'cvh3' AND md5("founder") = 'c132c7673903b77bcd5e0e03f46a953d';
UPDATE "Kennel" SET "founder" = 'Cathusalem', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'da2b' AND md5("founder") = '44fdc43e4fe4672fe712ba654720f982';
UPDATE "Kennel" SET "founder" = 'Animal', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'dafth3' AND md5("founder") = '15660ec35ae99d5ed5a9f38a02cc7281';
UPDATE "Kennel" SET "founder" = 'Black Traka (co-founder Beast of Bahai)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'devonport-h3' AND md5("founder") = '9710c3475eef8750fb5dc1a230b7f80b';
UPDATE "Kennel" SET "founder" = 'OGM (co-founder)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'dh3' AND md5("founder") = '6f356b52b5bbf96ce6b71598cc9b0109';
UPDATE "Kennel" SET "founder" = 'Little Tooter', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'dh3-oh' AND md5("founder") = '5f1da07e375c0748f4147f32989c7824';
UPDATE "Kennel" SET "founder" = 'Rambo', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'dlh3-gb' AND md5("founder") = 'dcf82356fe8d306a178ebb2c4bdc3adf';
UPDATE "Kennel" SET "founder" = 'Hazukashii', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'dst-h3' AND md5("founder") = '52900f580a147d285981d36e1a53db06';
UPDATE "Kennel" SET "founder" = 'Old English (co-founder)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ebh3' AND md5("founder") = 'deddc6fc380e9ae3a0993564cdeee708';
UPDATE "Kennel" SET "founder" = 'Meatless (co-founder Splash & Dash)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'efmh3' AND md5("founder") = '0b9e87eba5816d3e90c95a14f971b626';
UPDATE "Kennel" SET "founder" = 'Lunchbox (co-founder Mouse)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'eh3' AND md5("founder") = '7d5217397c01fb39f41bb4e8e45fd314';
UPDATE "Kennel" SET "founder" = 'Old Sock', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'f3h3' AND md5("founder") = 'a7a028215b165a5a087bb476e6440391';
UPDATE "Kennel" SET "founder" = 'Double D (co-founder Gutten Tite)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'fh3' AND md5("founder") = 'da013c853b2a203899eeacfb3c2d0576';
UPDATE "Kennel" SET "founder" = 'Ace (co-founder Moon)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'flour-city' AND md5("founder") = '8720df4962d355d7f4127d196b873aa0';
UPDATE "Kennel" SET "founder" = 'Rigor Mortis', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gh3-gd' AND md5("founder") = '6cd834ae1b6d8388ff1e8693631318e4';
UPDATE "Kennel" SET "founder" = 'Old Rock', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hannover-h3' AND md5("founder") = 'e063e5df1ad6feb6c37fb68dcb1a734e';
UPDATE "Kennel" SET "founder" = 'Clark Kunt', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hellgate-h3' AND md5("founder") = '92228034ee4aea09ea72c65eb307ba67';
UPDATE "Kennel" SET "founder" = 'Mouth & Gill Gilby (co-founder Robin Higgons)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hwh3' AND md5("founder") = 'c6b4946ee454d529dca8b1c6e2dd9cdc';
UPDATE "Kennel" SET "founder" = 'Mad Dog', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ipoh-h3' AND md5("founder") = '1917302d72c0e6310b15746332b681fe';
UPDATE "Kennel" SET "founder" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kk-h3' AND md5("founder") = 'b2f4d7f2bef35acc89c8bf7a20d68f16';
UPDATE "Kennel" SET "founder" = 'Titanic', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'klfmh3' AND md5("founder") = '10cb081bf81e9e3f89c67eed48728f2e';
UPDATE "Kennel" SET "founder" = 'Mountain Rescue', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kluang-h3' AND md5("founder") = '742ecc60b33b4d995764c83bb70e727b';
UPDATE "Kennel" SET "founder" = 'God Knows', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kuching-h3' AND md5("founder") = '29b510b19c298de89aaeef2794939c6b';
UPDATE "Kennel" SET "founder" = 'Father', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'melbourne-full-moon' AND md5("founder") = '16db47e346bbc5d06846c4aa1ade9f5e';
UPDATE "Kennel" SET "founder" = 'Barnacle Bill & Flip Flop', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'mh3-tn' AND md5("founder") = 'f210ab64db2f8b54cd9a9ba556e5f0f1';
UPDATE "Kennel" SET "founder" = 'Dr. Death (Motown H3, 1987); Babe (Ann Arbor H3, 1989). Kennels merged 8 May 2004.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'moa2h3' AND md5("founder") = '264750298f9afd26b61c710e7e597b7b';
UPDATE "Kennel" SET "founder" = 'China Brush (co-founder Bandana)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'mobh3' AND md5("founder") = '9fdcbbcdc93dac1ad2a659a215a9045c';
UPDATE "Kennel" SET "founder" = 'Paul Ashlin, Dogface & Joyce Saltalamachia', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'nah3' AND md5("founder") = 'd88e0f348885debc1370751062b90f33';
UPDATE "Kennel" SET "founder" = 'Steamer & Four Wheel Drive', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'nawwh3' AND md5("founder") = 'a2daba9b226876819cfedcf521e77706';
UPDATE "Kennel" SET "founder" = 'Ahluetta and His Excellency', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'oh3-no' AND md5("founder") = '15c49f8c49abb393dc4d064e843ef6ea';
UPDATE "Kennel" SET "founder" = 'Jock', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'okinawa-h3' AND md5("founder") = '16971591e85ff66f3368c4e8d912ef7b';
UPDATE "Kennel" SET "founder" = 'Wrong Way & Lazarus', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ph3-phx' AND md5("founder") = 'e1fa3a10e09b8dc4a37444b0db05da6f';
UPDATE "Kennel" SET "founder" = 'Captain Naked (co-founders Puke, Dr. Pocket Rocket)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'sah3' AND md5("founder") = '87899f5d969d8b3158d46862e6f5b489';
UPDATE "Kennel" SET "founder" = 'Pitstop', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'snash-eh3' AND md5("founder") = '79b836f06b3db36ca459737f7c8e28b8';
UPDATE "Kennel" SET "founder" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'worthy-h3' AND md5("founder") = 'd9b1fce9eec8918c7df21cc62f49abd4';
UPDATE "Kennel" SET "founder" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'zh4' AND md5("founder") = 'd463672b24ffb4119870141d2c76698d';
UPDATE "Kennel" SET "description" = 'Founded 29 May 1980 by ''Jonsi'' as a daughter kennel of Penang H3, Butterworth H3 is the men-only mainland-Penang hash. Weekly Wednesday-evening trails through Seberang Perai and the mainland Penang hinterland.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'butterworth-h3' AND md5("description") = 'feede26be39630fe11f822d59f72e64d';
UPDATE "Kennel" SET "description" = 'Biweekly Saturday runs in the Dallas area. Founded 1 October 1978 by ''Pockets'' as a daughter of Singapore H3 — one of the older active kennels in North America.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'dh3-tx' AND md5("description") = '03db2404249505b781629d06873f89c8';
UPDATE "Kennel" SET "description" = 'Enfield Hash was founded in May 1999 by "Lunchbox" and "Mouse", because no existing hash club was making use of the excellent hash territory that is the woods and parks of north London. Each Enfield Hash run typically has a group of 12-15 runners.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'eh3' AND md5("description") = '78a21d6508905ec35e47ac5bb34bc5a4';
UPDATE "Kennel" SET "description" = 'Grenada Hash House Harriers, founded in 1985 by ''Rigor Mortis''. Every Saturday afternoon runners and walkers follow two trails at rotating locations around the Spice Isle (and Carriacou), then share Stag, Carib and local food. Dogs on a leash welcome; voluntary EC$3 hash cash.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gh3-gd' AND md5("description") = '72cc0bf7f3431dcec490d914851db440';
UPDATE "Kennel" SET "description" = 'Founded on 26 August 1985 by ''Big Mac'', Glasgow Hash House Harriers (GH3) was the first Scottish hash to have a website. They run every Monday at 7 PM from pubs and locations in and around Glasgow. Notable hosted events include UK Nash Hash 99 and the Commonwealth Hash 2014.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'glasgowh3' AND md5("description") = '4378f0a55f4f8267e8e62adc79371ed9';
UPDATE "Kennel" SET "description" = 'Jamaica''s islandwide hash, based in Kingston — a drinking club with a running problem. Co-founded 13 Feb 1998 by ''Nutcase'' and ''Bags''. A family hash laying trails across central and eastern Jamaica, usually every other Sunday afternoon.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'jah3' AND md5("description") = 'eee8e5e1ea2cb5b9b5a0299208ed0198';
UPDATE "Kennel" SET "scheduleNotes" = 'Weekly Monday runs through the hills and trails around Kota Kinabalu. Founded 22 June 1964.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kk-h3' AND md5("scheduleNotes") = '3634bd7109a2cf073fa8aa59ad2c6363';
UPDATE "Kennel" SET "description" = 'Founded 11 September 1992 in Kuala Lumpur by ''Titanic''. A monthly full-moon hash — runs are scheduled on the Sunday closest to the full moon rather than a fixed weekday. Approximately 144 runs since founding.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'klfmh3' AND md5("description") = '363e57a213952743561cca02c025fc3d';
UPDATE "Kennel" SET "scheduleNotes" = 'Weekly Wednesday runs through the palm oil plantations and jungle trails around Kluang. Founded 23 Feb 1967 by Mountain Rescue.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kluang-h3' AND md5("scheduleNotes") = 'c303e78329420825338718592d89a216';
UPDATE "Kennel" SET "scheduleNotes" = 'Weekly Tuesday runs around Kuching in Sarawak (East Malaysia). Founded 21 May 1963 by God Knows.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kuching-h3' AND md5("scheduleNotes") = '869979fe87acf452c509bfc89e923521';
UPDATE "Kennel" SET "description" = 'Founded January 6, 1985 by "Jock", "Eject" and "Zapata". Runs Thursday evening during Spring/Summer and Sunday morning in the Fall/Winter, often with 50+ attendance. Visitors and virgins always welcome. Also hosts the Southern California kennel directory at lbh3.org/socal.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'lbh3' AND md5("description") = '41840f321dba67b29508cc2add51caaf';
UPDATE "Kennel" SET "description" = 'One of the oldest hashes in the United States — the 3rd US kennel, founded August 1974 by ''Hazardous Waste'' out of the Seoul H3 lineage. Still running twice a week, every week, 50+ years later.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'lrh3' AND md5("description") = 'd1593b2735c0f83495d4a43e97ca998d';
UPDATE "Kennel" SET "description" = 'Founded 17 May 1987 by Wrong Way Corrigan — THE Mother Hash of Oregon. Biweekly Saturday afternoon trails plus Full Moon evening runs in the Portland metro area.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'oh3' AND md5("description") = 'df8d5793a4de97d6a1c955d10d79e639';
UPDATE "Kennel" SET "description" = 'Puerto Galera Hash House Harriers — a mixed hash founded in October 1990 by ''Moby Dick'', running every Saturday afternoon from Capt''n Greggs Dive Resort on Sabang Beach. A-to-B trails of 4–6 km for runners and walkers around Puerto Galera, Oriental Mindoro.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'pgh3' AND md5("description") = '4329f765f308b99ce4664003c6e9274d';
UPDATE "Kennel" SET "description" = 'The VH3 Monthly Bicycle Hash — an out-of-town bike hash founded by ''Mother Trucker'', with Run #1 on 30 May 2010; held on the last Sunday of the month.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'vbikeh3-la' AND md5("description") = '48d4acb0fbb28e3b03213920288237da';
UPDATE "Kennel" SET "description" = 'Zagreb''s hash, founded on 2 January 1975 by a Washington DC H3 hasher, and one of the oldest kennels in Europe. Trails run fortnightly on Saturday mornings from autumn to spring and on Monday evenings in summer, mostly in the Medvednica hills above the city, with an anniversary run every 2 January from the top of Pantovčak.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'zh4' AND md5("description") = '0333d27312ad5a3f66b7ed795d6e67c5';

-- The same names in the Kuching and KK schedule sources and the events built from them.
UPDATE "Source" SET config = jsonb_set(config, '{defaultDescription}', to_jsonb('Weekly Tuesday evening trail (men''s chapter). Founded 21 May 1963 by God Knows — one of Malaysia''s oldest hash kennels. Check the kennel''s Facebook page for trail details.'::text)), "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE id = 'cmntn2jkn001u93hnka83jr0k' AND md5(config->>'defaultDescription') = 'a1d3353a179bbae8dcc090c0414444aa';
UPDATE "Event" e SET description = 'Weekly Tuesday evening trail (men''s chapter). Founded 21 May 1963 by God Knows — one of Malaysia''s oldest hash kennels. Check the kennel''s Facebook page for trail details.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 FROM "Kennel" k
 WHERE e."kennelId" = k.id AND k."kennelCode" = 'kuching-h3' AND md5(e.description) = 'a1d3353a179bbae8dcc090c0414444aa';
UPDATE "Source" SET config = jsonb_set(config, '{defaultDescription}', to_jsonb('Weekly Monday afternoon trail (men''s chapter). Founded 22 June 1964 — one of Sabah''s earliest hash kennels. The schedule comes from the Genealogy of the Hash directory.'::text)), "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE id = 'cmntn2jre001w93hnoogg4s2a' AND md5(config->>'defaultDescription') = '634410feef86dd93c837998c903821d0';
UPDATE "Event" e SET description = 'Weekly Monday afternoon trail (men''s chapter). Founded 22 June 1964 — one of Sabah''s earliest hash kennels. The schedule comes from the Genealogy of the Hash directory.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 FROM "Kennel" k
 WHERE e."kennelId" = k.id AND k."kennelCode" = 'kk-h3' AND md5(e.description) = '634410feef86dd93c837998c903821d0';

COMMIT;
