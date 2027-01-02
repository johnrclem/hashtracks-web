-- Settings and stored values for 25 runs' details that the source states but their field didn't, or
-- the other way round (junk read into a field). A scrape doesn't repair a past run, so those are
-- corrected here, each only while it still holds the wrong value.
-- Refs #3323, #3785, #3807, #3845, #3882, #3919, #3920, #3922, #3940, #3941, #3985, #4005, #4008, #4013,
-- #4015, #4027, #4040, #4051, #4052, #4130, #4152, #4212, #4356.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- == Source settings (same values as prisma/seed-data/sources.ts) ==

-- #4005 joint names, #4356 the Page's joke venue.
UPDATE "Source"
SET config = config || '{"titleStripPatterns":["^Hollyweird Hash House Harriers(?!\\s*\\+),?\\s*","\\s*~\\s*(?:aka:\\s*)?H6\\s*#\\s*\\d+\\b.*$"],"locationOmitIfMatches":["\\bThere and Every ?Where\\b"]}'::jsonb, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Hollyweird H6 Facebook Hosted Events'
  AND config @> '{"titleStripPatterns":["^Hollyweird Hash House Harriers,?\\s*"]}'
  AND NOT config ?| ARRAY['locationOmitIfMatches'];

-- #3940, #3941.
UPDATE "Source"
SET config = config || '{"titleRunNumberPatterns":["^Trail (\\d{3})\\b","^(\\d{3})th Trail\\b"],"costPatterns":["(\\$\\d{1,3}) hash cash\\b","\\bhash cash (?:at |is )?(\\$\\d{1,3})\\b","^Cost (\\$\\d{1,3})\\b"]}'::jsonb, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Grand Strand H3 Facebook Hosted Events'
  AND NOT config ?| ARRAY['titleRunNumberPatterns', 'costPatterns'];

-- #4051.
UPDATE "Source"
SET config = config || '{"harePatterns":["Hared\\s+by:\\s*([^\\n]+)","(?:^|\\n)\\s*Hares?:\\s*([^\\n]+)","\\bHare[''’]?d by (?:the one and only )?([^\\n]+?)\\.?[ \\t]*$"]}'::jsonb, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Iron City H3 iCal Feed'
  AND jsonb_array_length(config -> 'harePatterns') = 2;

-- #3845.
UPDATE "Source"
SET config = config || '{"titleStripPatterns":["^un\\s*#\\s*[\\d.]+[\\s-]*"]}'::jsonb, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Big Lik H3 Harrier Central'
  AND config @> '{"titleStripPatterns":["^un\\s*#\\s*\\d+[\\s-]*"]}';

-- #3882.
UPDATE "Source"
SET config = config || '{"onAfterPatterns":["^On After(?: at \\d{1,2}:\\d{2})?:[ \\t]*\\r?\\n?((?![^\\n]*:)[^\\n]*)"]}'::jsonb, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Hamburg H7 Harrier Central'
  AND NOT config ?| ARRAY['onAfterPatterns'];

-- #3807.
UPDATE "Source"
SET config = config || '{"readTemplateFields":true}'::jsonb, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Brum and Black Country H3 Meetup'
  AND NOT config ?| ARRAY['readTemplateFields'];

-- == Stored runs ==

-- #4051 Iron City, #3785 Fort Eustis (hare named in the title): empty hares.
UPDATE "Event" e
SET "haresText" = v.value, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM jsonb_each_text(jsonb_build_object(
  'cmpnfx0jm000734hnnnv4f6ye', 'I’ll Finish Tomorrow',
  'cmmsf5mei002804jts3hah2e6', 'I’ll Finish Tomorrow',
  'cmttmteap001804k69b9y9dr9', 'I’ll Finish Tomorrow',
  'cmp02y8b3000o04laqsuyofyf', 'Beets the Shit Outta Me',
  'cmttmtemi001a04k6gt2l63xj', 'Beets the Shit Outta Me',
  'cmv92o383000b04jvgodyjetc', 'I’ll Finish Tomorrow and Shitty Situation',
  'cmpnfx1kj000d34hns8i5athh', 'Sticky w/ Hope and Just Fritz',
  'cmpnfx2om000h34hncxqu15f0', 'KF Weasel',
  'cmng7594402ig04jsl6q313se', 'Cow Poke',
  'cmng759lo02jc04jsykfg2r6h', 'Cow Poke',
  'cmnxmwd5y008f6fhnkxdwk48t', 'The Fast and Bike-urious and Momma''s Little Bag Blower',
  'cmnxmxqmh00gt6fhn8likanzq', 'My PNA',
  'cmnxmxrcx00gx6fhnbixk2mi5', 'SPAM',
  'cmnxmxs2l00h16fhn9v0axxg3', 'Kiss & PNA',
  'cmnxmxsvi00h56fhn33rssj84', 'Cow Poke',
  'cmnxmxt4500h76fhna8vimtwm', 'Cow Poke',
  'cmnxmxtdi00h96fhnwzms8qbi', 'SPAM',
  'cmnxmxufo00hf6fhnlp35842x', 'Whoredor and Cumline',
  'cmnxmxvsb00hn6fhnv4p7ltkl', 'Reach Around',
  'cmng753t502f204js5etllbay', '9SS',
  'cmng756v102fu04js0f3zjtq5', '9SS + Bra',
  'cmnxmz8ff00o96fhnbyh10qss', 'Where''s My Mom?',
  'cmng7577l02fy04jsammt588k', 'Rolling in the Deep',
  'cmnxmza2b00oh6fhn50sj2nah', 'BBQ + 9SS',
  'cmnxmzalv00ol6fhnfnj0qb0d', 'Cow Poke',
  'cmnxmzbnd00or6fhnj1fugr5t', 'Where''s My Mom',
  'cmnxmzesc00p96fhn52fshhnr', 'Cowpoke',
  'cmnxmzfkv00pd6fhndvkhilbs', 'Where''s My Mom'
)) v
WHERE e.id = v.key AND e."haresText" IS NULL;

-- #4130 GyNO, #3922 Fort Collins (the names in the co-hare column).
UPDATE "Event" SET "haresText" = 'Cl*terature & TLP', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmnfca85200a804jydd1wvc9n' AND "haresText" = 'Cl*terature & TLP (Trail 14)';
UPDATE "Event" SET "haresText" = 'Bash, Dick Derailer and CBD', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmxm9w80p000j07kzywalmxum' AND "haresText" = 'Bash';

-- #3920, #4040 and the same text on other clubs' runs: an open slot is no hare.
UPDATE "Event" SET "haresText" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmpr5aina001u97hn4kwha06y', 'cmu1ythrd002304l8a50dxdc5', 'cmtho070j001604l70hwson6v',
    'cmw9otsfg003f08jn94e6jslv', 'cmy7ssif4000707jltgrygh0n', 'cmy7ssij2000b07jloy7emw1d', 'cmpsgu8zo03h7w6hn6fxwfgex',
    'cmpsgv0jb03rrw6hn02lq5ce7', 'cmpsgvt37042hw6hnl8h0p7u7', 'cmmk01eke01zf04l1u7spmtuk', 'cmmk011bp01ny04l1xyj7x4be',
    'cmw44tlpw0080s2hnrbtqk46q', 'cmovz30fv000r04jvdfsmhwdl', 'cmn2d0rhg000804kzwqwyiyaz', 'cmw50ua0r00rjgjhnl0nlpeh9')
  AND "haresText" ~* '^(optional|who knows|tbd volunteer|volunteers please|anyone wanna)';

-- #4152 HSWTF: "HSWTFH3 (World Peace Through Beer)" is a name with no run number. The name went to
-- the hares, there and on eight numbered runs.
UPDATE "Event" SET title = "haresText", "haresText" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmpng1wfh0085zqhnohu0vb9b', 'cmpng2cjk00apzqhnm0iglcfd', 'cmpng6jnm00y5zqhn08jqmh89', 'cmpng949m01ddzqhna98s4ji1',
    'cmpng3wxl00j9zqhny14vqayv', 'cmpng6gpn00xnzqhn1u0vl019', 'cmpng94x301djzqhnctme161c', 'cmpngr2v300j8fwhnefvyt1q1',
    'cmpngr82z00k2fwhnh845x8jj', 'cmpng2z4400ebzqhn0ni48l47', 'cmpng4p9300njzqhnidc24xt7', 'cmn0tjgcp00ju04k4657oxuxg',
    'cmn0tjh5500k204k4d17m6316')
  AND title LIKE 'HSWTF%' AND "haresText" IS NOT NULL;
UPDATE "Event" SET title = "haresText", "haresText" = NULL, "runNumber" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn0ti7m2002004k4rlc0w1ei' AND title = 'HSWTF Trail #1' AND "haresText" IS NOT NULL;
UPDATE "Event" SET "haresText" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmn0tmgb901wy04k4zjl3ryqw', 'cmn0tnau602bq04k4ydcjr1dy', 'cmohq862n00gdfahn6hwtltif', 'cmohqa0yz00tefahndcx8t6h3')
  AND "haresText" = '2011';

-- #4005 Hollyweird joint names lost their first half; #3845 Big Lik.
UPDATE "Event" SET title = 'Hollyweird Hash House Harriers ' || title, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmuoeveyf003n04l35b13s24r', 'cmu4ephgh000i04i6eifnoezg', 'cmoud58b2001r04jo1msqaq68') AND title LIKE '+ %';
UPDATE "Event" SET title = 'Slironman', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmxqfvn3h005608jt92gonxcv' AND title = '.5 - Slironman';

-- #4015: 19 December shows the toy drive's name and text over the club's own run #338.
UPDATE "Event" e
SET title = r."rawData" ->> 'title', description = r."rawData" ->> 'description', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (
  SELECT "rawData" FROM "RawEvent"
  WHERE "eventId" = 'cmwvcz9yv000l08l3hmkk1x1k' AND "rawData" ->> 'runNumber' = '338' AND "rawData" ->> 'description' <> ''
  ORDER BY "scrapedAt" DESC LIMIT 1
) r
WHERE e.id = 'cmwvcz9yv000l08l3hmkk1x1k' AND e.title LIKE 'Ho Ho Ho Hollywood Beach Toy Drive%';

-- #4013 Hollyweird: the venue of an earlier version of the post.
UPDATE "Event" SET "locationName" = 'Hott Legg''z', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmtuemhp0000o04lar5pc1l7o' AND "locationName" = 'Dog Beach of Hollywood FL';
UPDATE "Event" SET "locationName" = 'Tarpon River Brewing', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmtaegiij000h04l8nnk9t2au' AND "locationName" LIKE 'American Legion Post 310%';
UPDATE "Event" SET "locationName" = '3 Sons Brewing Co', "locationStreet" = '236 N Federal Hwy #104, Dania Beach, FL 33004',
    "locationCity" = 'Dania Beach, FL', latitude = 26.0572485, longitude = -80.1431441, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmt0ediw8003j04l98pmosb7h' AND "locationName" = 'Kim''s Alley Bar';
UPDATE "Event" SET "locationName" = 'The Big Easy Casino', "locationStreet" = '831 N Federal Highway, Hallandale Beach, FL 33009',
    "locationCity" = 'Hallandale Beach, FL', latitude = 25.9949378, longitude = -80.1461608, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmrwe1sez001h04jvt5xwgffv' AND "locationName" = 'Dog Beach of Hollywood FL';

-- #4356 the joke venue, #4052 Iron City's bare "PA": no venue, so no pin, city or map link.
UPDATE "Event"
SET "locationName" = NULL, "locationStreet" = NULL, "locationAddress" = NULL, "locationCity" = NULL, latitude = NULL, longitude = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmwwfj1gn000b08icdkf248tm', 'cmy535fpa000j08kyju0imzbn', 'cmqpvt3wo000k04jphjxf8fj1',
    'cmpnfx156000b34hnghn7zqk7', 'cmpnfx3hr000l34hnlp5pq71g')
  AND ("locationName" = 'PA' OR strpos("locationName", 'There and Every Where') > 0);

-- #3940 Grand Strand: run numbers in the titles.
UPDATE "Event" e
SET "runNumber" = v.value::int, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM jsonb_each_text(jsonb_build_object(
  'cmqmgsbu8000d05jvkcutctop', '181',
  'cmowzkhz2004304l8s0ryaxa3', '186',
  'cmqv29kz9001504l21mkhkvon', '190',
  'cmuuhick1000j04l8wtkw68p8', '200'
)) v
WHERE e.id = v.key AND e."runNumber" IS NULL AND e.title ~ v.value
  AND NOT EXISTS (SELECT 1 FROM "Event" o WHERE o."kennelId" = e."kennelId" AND o."runNumber" = v.value::int AND o.status = 'CONFIRMED');

-- #3941 Grand Strand: hash cash, the 200th's shiggy (3.69) and #198's length.
UPDATE "Event" SET cost = '$5', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmqv29kz9001504l21mkhkvon', 'cmvhck6fw000304lfi61ylf5q', 'cmwpn7jxy000b07latuo87f52', 'cmuuhicax000h04l8dnszj3u9', 'cmu7mgsfi000j04lfoemvdta2', 'cmturi5f6000a04l9zi6ouh8p', 'cmtarca0v000k04jswfm67esh', 'cmss6mkk3000704jth4cmznvv', 'cms86gkdv000804kyte6rbffn', 'cmpfkajq5004w04l4ixjy2se3') AND cost IS NULL;
UPDATE "Event" SET cost = '$15', difficulty = 4, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmuuhick1000j04l8wtkw68p8' AND cost IS NULL AND difficulty IS NULL;
UPDATE "Event" SET "trailLengthText" = '2ish miles', "trailLengthMinMiles" = 2, "trailLengthMaxMiles" = 2, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmvhck6fw000304lfi61ylf5q' AND "trailLengthText" IS NULL;

-- #3882 Hamburg, #4008 Copenhagen, #3985 Hong Kong: on-after venues.
UPDATE "Event" e
SET "onAfter" = v.value, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM jsonb_each_text(jsonb_build_object(
  'cmsyqh6df003504kwlaqcd9lf', 'Hofbräu Wirtshaus Speersort, Speersort 1, 20095 Hamburg',
  'cmuzlwjjx002d04jsnyg1qwik', 'Hviids Vinstue, Kongens Nytorv 19',
  'cmq6ngx9a000t04jlx2as0qxi', 'Local Tucker'
)) v
WHERE e.id = v.key AND e."onAfter" IS NULL;

UPDATE "Event" SET "trailType" = 'A to A', description = description || ' — BRING HEAD TORCH', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmq6ngx9a000t04jlx2as0qxi' AND "trailType" IS NULL AND strpos(description, 'TORCH') = 0;

-- #3323 Ladies H4: a trail type stored as the place.
UPDATE "Event" SET "trailType" = "locationName", "locationName" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmx932v08000408ihzd0c6g30' AND "locationName" = 'A~B';

-- #3919 Paramaribo: a map link without "https://" in front of the address.
UPDATE "Event" SET "locationAddress" = 'https://' || split_part("locationName", ', ', 1),
    "locationName" = substr("locationName", position(', ' IN "locationName") + 2), "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmxw5ndmh005m08ku00lsk3ou' AND "locationName" LIKE 'maps.app.goo.gl/%, %';

-- #4212 Survivor: "When: July 11th @ 8amWhere: … RdHash cash: $10It's …".
UPDATE "Event" SET "startTime" = '08:00', "dateUtc" = '2026-07-11 13:00:00', cost = COALESCE(cost, '$10'),
    "locationName" = COALESCE("locationName", substring(description FROM 'Where: (.+?)Hash cash:')), "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmy6lzvms001p08i8424eflbd' AND "startTime" IS NULL
  AND description ~ '8amWhere: .+Hash cash: \$10';

-- #4027 Hangover: two evening full-moon runs stored at the club's usual 10:15 (composeUtcStart values).
UPDATE "Event" e SET "startTime" = '19:15', "dateUtc" = v.utc, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES ('cmmfwnpkr001f04l1vph87m8c', TIMESTAMP '2025-02-09 00:15:00'),
             ('cmqtkkgzn00w604lblkfu15fj', TIMESTAMP '2026-06-27 23:15:00')) AS v(id, utc)
WHERE e.id = v.id AND e."startTime" = '10:15';

COMMIT;
