-- Founder names: hash names, and a legal name only where the kennel itself publishes it.
-- Refs #4184.
-- Guards compare a hash of the old value, so the replaced names are not written here again.
BEGIN;
SET LOCAL lock_timeout = '5s';
-- Each statement reads its rows from one JSON value; "was" is the md5 of the text being replaced.

UPDATE "Kennel" k SET "founder" = v.value, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM jsonb_to_recordset('[
{"code": "abqh3", "value": "Vegemite (co-founder Penile Anchor)", "was": "4d5b6b7a99072d1280fd33f37ec04a3a"},
{"code": "abujah3", "value": "Hash Mouth", "was": "f5eb3180c0916b1353765ecde2c4ca85"},
{"code": "agnews", "value": "No Hands", "was": "127fc249f6e9f437640456cba1ad6f10"},
{"code": "ah3-hi", "value": "Hazukashii (co-founders Anal Farmer, DOT)", "was": "32a3f5607c6b99eeffc4e6c91d746596"},
{"code": "bash-eh3", "value": "Kraft Dinner", "was": "5b6ad1df0734e6a3b4055c8fa703675c"},
{"code": "bbh3", "value": "China Brush", "was": "85428ddd7723c07c5ffb9d4028caae9f"},
{"code": "beerh3", "value": "Overdrive", "was": "873877e0ae635db6ce9c3653d4085741"},
{"code": "bh3-ro", "value": null, "was": "93fd6b411a4279d65b713a8634640dfa"},
{"code": "bsh3-ch", "value": "Jammies (co-founders Mad Max, Mealticket)", "was": "61293cfb7d31a27802861ee3a6860ef2"},
{"code": "budh3", "value": "MoneyShot", "was": "123af4f084019260c7eb86ef3f7efa2a"},
{"code": "bvd-h3", "value": null, "was": "b19b8a6078b1989ae001e22f290c45c8"},
{"code": "c2h3-gb", "value": "PMW & Basil", "was": "48c8fffc4a65575da7aa6ccd62b4b8d1"},
{"code": "capital-h3-au", "value": "Ewor", "was": "aec68635b6a6dbbd84b230528266d876"},
{"code": "cfmh3", "value": "Downwind (co-founders Horn-E, Cosmo)", "was": "23b8697be0b0bb7ecd7f0d63e08405e8"},
{"code": "ch3", "value": "Sir Guy of Guy", "was": "1f3353d0efa2bd96eacfc007b0b22da9"},
{"code": "ch3-gb", "value": "Phil Spooner", "was": "993522e47abd437f050966c8fcd7a883"},
{"code": "ch3-nc", "value": "Fleet Stryder (co-founder Honey Thighs)", "was": "63a3dc9b96a637c81fa87226bdc7adfa"},
{"code": "ch4-dk", "value": "Pretty Boy", "was": "3d451f2d44a846868cd7e003754170c0"},
{"code": "chain-gang-hhh", "value": "I-Feel Tower (co-founders 2nd Cumming, Choo Choo, 17/18)", "was": "cfdba4f0b106fde9320a3951fba39291"},
{"code": "chh3", "value": "Shit Happens (co-founders Melon Molester, Bo Peep)", "was": "5d55c6a70dd5a71255f146d899044559"},
{"code": "cityh3", "value": "Myrtle", "was": "aaec51de9988036e39ddd541aadb0b19"},
{"code": "clh3-sd", "value": "Gnog Gnog (co-founder Dogfish)", "was": "d02cf9fb605cac93502ac191309dcc21"},
{"code": "coeh3", "value": "Groucho", "was": "c00698f2e03ecdfd4a86df89b50d38e0"},
{"code": "colh3", "value": "Hash Harlot & Slippery Seaman", "was": "fccda61e2b560063b744752e753c921d"},
{"code": "ctrh3", "value": "Hoot & Bush Whacker", "was": "9f01360115b34e9680ce44b2af4aa7b2"},
{"code": "cvh3", "value": "Seaman Shower (co-founders Bloody Mary, Astroglide)", "was": "c132c7673903b77bcd5e0e03f46a953d"},
{"code": "da2b", "value": "Cathusalem", "was": "44fdc43e4fe4672fe712ba654720f982"},
{"code": "dafth3", "value": "Animal", "was": "15660ec35ae99d5ed5a9f38a02cc7281"},
{"code": "devonport-h3", "value": "Black Traka (co-founder Beast of Bahai)", "was": "9710c3475eef8750fb5dc1a230b7f80b"},
{"code": "dh3", "value": "OGM (co-founder)", "was": "6f356b52b5bbf96ce6b71598cc9b0109"},
{"code": "dh3-oh", "value": "Little Tooter", "was": "5f1da07e375c0748f4147f32989c7824"},
{"code": "dlh3-gb", "value": "Rambo", "was": "dcf82356fe8d306a178ebb2c4bdc3adf"},
{"code": "dst-h3", "value": "Hazukashii", "was": "52900f580a147d285981d36e1a53db06"},
{"code": "ebh3", "value": "Old English (co-founder)", "was": "deddc6fc380e9ae3a0993564cdeee708"},
{"code": "efmh3", "value": "Meatless (co-founder Splash & Dash)", "was": "0b9e87eba5816d3e90c95a14f971b626"},
{"code": "eh3", "value": "Lunchbox (co-founder Mouse)", "was": "7d5217397c01fb39f41bb4e8e45fd314"},
{"code": "f3h3", "value": "Old Sock", "was": "a7a028215b165a5a087bb476e6440391"},
{"code": "fh3", "value": "Double D (co-founder Gutten Tite)", "was": "da013c853b2a203899eeacfb3c2d0576"},
{"code": "flour-city", "value": "Ace (co-founder Moon)", "was": "8720df4962d355d7f4127d196b873aa0"},
{"code": "gh3-gd", "value": "Rigor Mortis", "was": "6cd834ae1b6d8388ff1e8693631318e4"},
{"code": "hannover-h3", "value": "Old Rock", "was": "e063e5df1ad6feb6c37fb68dcb1a734e"},
{"code": "hellgate-h3", "value": "Clark Kunt", "was": "92228034ee4aea09ea72c65eb307ba67"},
{"code": "hwh3", "value": "Mouth & Gill Gilby (co-founder Robin Higgons)", "was": "c6b4946ee454d529dca8b1c6e2dd9cdc"},
{"code": "ipoh-h3", "value": "Mad Dog", "was": "1917302d72c0e6310b15746332b681fe"},
{"code": "kk-h3", "value": null, "was": "b2f4d7f2bef35acc89c8bf7a20d68f16"},
{"code": "klfmh3", "value": "Titanic", "was": "10cb081bf81e9e3f89c67eed48728f2e"},
{"code": "kluang-h3", "value": "Mountain Rescue", "was": "742ecc60b33b4d995764c83bb70e727b"},
{"code": "kuching-h3", "value": "God Knows", "was": "29b510b19c298de89aaeef2794939c6b"},
{"code": "melbourne-full-moon", "value": "Father", "was": "16db47e346bbc5d06846c4aa1ade9f5e"},
{"code": "mh3-tn", "value": "Barnacle Bill & Flip Flop", "was": "f210ab64db2f8b54cd9a9ba556e5f0f1"},
{"code": "moa2h3", "value": "Dr. Death (Motown H3, 1987); Babe (Ann Arbor H3, 1989). Kennels merged 8 May 2004.", "was": "264750298f9afd26b61c710e7e597b7b"},
{"code": "mobh3", "value": "China Brush (co-founder Bandana)", "was": "9fdcbbcdc93dac1ad2a659a215a9045c"},
{"code": "nah3", "value": "Paul Ashlin, Dogface & Joyce Saltalamachia", "was": "d88e0f348885debc1370751062b90f33"},
{"code": "nawwh3", "value": "Steamer & Four Wheel Drive", "was": "a2daba9b226876819cfedcf521e77706"},
{"code": "oh3-no", "value": "Ahluetta and His Excellency", "was": "15c49f8c49abb393dc4d064e843ef6ea"},
{"code": "okinawa-h3", "value": "Jock", "was": "16971591e85ff66f3368c4e8d912ef7b"},
{"code": "ph3-phx", "value": "Wrong Way & Lazarus", "was": "e1fa3a10e09b8dc4a37444b0db05da6f"},
{"code": "sah3", "value": "Captain Naked (co-founders Puke, Dr. Pocket Rocket)", "was": "87899f5d969d8b3158d46862e6f5b489"},
{"code": "snash-eh3", "value": "Pitstop", "was": "79b836f06b3db36ca459737f7c8e28b8"},
{"code": "worthy-h3", "value": null, "was": "d9b1fce9eec8918c7df21cc62f49abd4"},
{"code": "zh4", "value": null, "was": "d463672b24ffb4119870141d2c76698d"}
]'::jsonb) AS v(code text, value text, was text)
WHERE k."kennelCode" = v.code AND md5(k."founder") = v.was;

UPDATE "Kennel" k SET "description" = v.value, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM jsonb_to_recordset('[
{"code": "butterworth-h3", "value": "Founded 29 May 1980 by ''Jonsi'' as a daughter kennel of Penang H3, Butterworth H3 is the men-only mainland-Penang hash. Weekly Wednesday-evening trails through Seberang Perai and the mainland Penang hinterland.", "was": "feede26be39630fe11f822d59f72e64d"},
{"code": "dh3-tx", "value": "Biweekly Saturday runs in the Dallas area. Founded 1 October 1978 by ''Pockets'' as a daughter of Singapore H3 — one of the older active kennels in North America.", "was": "03db2404249505b781629d06873f89c8"},
{"code": "eh3", "value": "Enfield Hash was founded in May 1999 by \"Lunchbox\" and \"Mouse\", because no existing hash club was making use of the excellent hash territory that is the woods and parks of north London. Each Enfield Hash run typically has a group of 12-15 runners.", "was": "78a21d6508905ec35e47ac5bb34bc5a4"},
{"code": "gh3-gd", "value": "Grenada Hash House Harriers, founded in 1985 by ''Rigor Mortis''. Every Saturday afternoon runners and walkers follow two trails at rotating locations around the Spice Isle (and Carriacou), then share Stag, Carib and local food. Dogs on a leash welcome; voluntary EC$3 hash cash.", "was": "72cc0bf7f3431dcec490d914851db440"},
{"code": "glasgowh3", "value": "Founded on 26 August 1985 by ''Big Mac'', Glasgow Hash House Harriers (GH3) was the first Scottish hash to have a website. They run every Monday at 7 PM from pubs and locations in and around Glasgow. Notable hosted events include UK Nash Hash 99 and the Commonwealth Hash 2014.", "was": "4378f0a55f4f8267e8e62adc79371ed9"},
{"code": "jah3", "value": "Jamaica''s islandwide hash, based in Kingston — a drinking club with a running problem. Co-founded 13 Feb 1998 by ''Nutcase'' and ''Bags''. A family hash laying trails across central and eastern Jamaica, usually every other Sunday afternoon.", "was": "eee8e5e1ea2cb5b9b5a0299208ed0198"},
{"code": "klfmh3", "value": "Founded 11 September 1992 in Kuala Lumpur by ''Titanic''. A monthly full-moon hash — runs are scheduled on the Sunday closest to the full moon rather than a fixed weekday. Approximately 144 runs since founding.", "was": "363e57a213952743561cca02c025fc3d"},
{"code": "lbh3", "value": "Founded January 6, 1985 by \"Jock\", \"Eject\" and \"Zapata\". Runs Thursday evening during Spring/Summer and Sunday morning in the Fall/Winter, often with 50+ attendance. Visitors and virgins always welcome. Also hosts the Southern California kennel directory at lbh3.org/socal.", "was": "41840f321dba67b29508cc2add51caaf"},
{"code": "lrh3", "value": "One of the oldest hashes in the United States — the 3rd US kennel, founded August 1974 by ''Hazardous Waste'' out of the Seoul H3 lineage. Still running twice a week, every week, 50+ years later.", "was": "d1593b2735c0f83495d4a43e97ca998d"},
{"code": "oh3", "value": "Founded 17 May 1987 by Wrong Way Corrigan — THE Mother Hash of Oregon. Biweekly Saturday afternoon trails plus Full Moon evening runs in the Portland metro area.", "was": "df8d5793a4de97d6a1c955d10d79e639"},
{"code": "pgh3", "value": "Puerto Galera Hash House Harriers — a mixed hash founded in October 1990 by ''Moby Dick'', running every Saturday afternoon from Capt''n Greggs Dive Resort on Sabang Beach. A-to-B trails of 4–6 km for runners and walkers around Puerto Galera, Oriental Mindoro.", "was": "4329f765f308b99ce4664003c6e9274d"},
{"code": "vbikeh3-la", "value": "The VH3 Monthly Bicycle Hash — an out-of-town bike hash founded by ''Mother Trucker'', with Run #1 on 30 May 2010; held on the last Sunday of the month.", "was": "48d4acb0fbb28e3b03213920288237da"},
{"code": "zh4", "value": "Zagreb''s hash, founded on 2 January 1975 by a Washington DC H3 hasher, and one of the oldest kennels in Europe. Trails run fortnightly on Saturday mornings from autumn to spring and on Monday evenings in summer, mostly in the Medvednica hills above the city, with an anniversary run every 2 January from the top of Pantovčak.", "was": "0333d27312ad5a3f66b7ed795d6e67c5"}
]'::jsonb) AS v(code text, value text, was text)
WHERE k."kennelCode" = v.code AND md5(k."description") = v.was;

UPDATE "Kennel" k SET "scheduleNotes" = v.value, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM jsonb_to_recordset('[
{"code": "kk-h3", "value": "Weekly Monday runs through the hills and trails around Kota Kinabalu. Founded 22 June 1964.", "was": "3634bd7109a2cf073fa8aa59ad2c6363"},
{"code": "kluang-h3", "value": "Weekly Wednesday runs through the palm oil plantations and jungle trails around Kluang. Founded 23 Feb 1967 by Mountain Rescue.", "was": "c303e78329420825338718592d89a216"},
{"code": "kuching-h3", "value": "Weekly Tuesday runs around Kuching in Sarawak (East Malaysia). Founded 21 May 1963 by God Knows.", "was": "869979fe87acf452c509bfc89e923521"}
]'::jsonb) AS v(code text, value text, was text)
WHERE k."kennelCode" = v.code AND md5(k."scheduleNotes") = v.was;

UPDATE "Source" s SET config = jsonb_set(s.config, '{defaultDescription}', to_jsonb(v.value)), "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM jsonb_to_recordset('[
{"id": "cmntn2jkn001u93hnka83jr0k", "value": "Weekly Tuesday evening trail (men''s chapter). Founded 21 May 1963 by God Knows — one of Malaysia''s oldest hash kennels. Check the kennel''s Facebook page for trail details.", "was": "a1d3353a179bbae8dcc090c0414444aa"},
{"id": "cmntn2jre001w93hnoogg4s2a", "value": "Weekly Monday afternoon trail (men''s chapter). Founded 22 June 1964 — one of Sabah''s earliest hash kennels. The schedule comes from the Genealogy of the Hash directory.", "was": "634410feef86dd93c837998c903821d0"}
]'::jsonb) AS v(id text, value text, was text)
WHERE s.id = v.id AND md5(s.config->>'defaultDescription') = v.was;

UPDATE "Event" e SET description = v.value, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k,
  jsonb_to_recordset('[
{"code": "kuching-h3", "value": "Weekly Tuesday evening trail (men''s chapter). Founded 21 May 1963 by God Knows — one of Malaysia''s oldest hash kennels. Check the kennel''s Facebook page for trail details.", "was": "a1d3353a179bbae8dcc090c0414444aa"},
{"code": "kk-h3", "value": "Weekly Monday afternoon trail (men''s chapter). Founded 22 June 1964 — one of Sabah''s earliest hash kennels. The schedule comes from the Genealogy of the Hash directory.", "was": "634410feef86dd93c837998c903821d0"}
]'::jsonb) AS v(code text, value text, was text)
WHERE e."kennelId" = k.id AND k."kennelCode" = v.code AND md5(e.description) = v.was;

COMMIT;
