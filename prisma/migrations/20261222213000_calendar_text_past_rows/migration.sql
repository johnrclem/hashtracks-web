-- Repair past runs whose calendar text was misread, and which no scrape lists any more.
-- Refs #3782 #3783 #3784 #3801 #3802 #3873 #3886 #3887.
--
-- DATA-ONLY. Every update is guarded on the value it replaces, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Fort Eustis: the run number each title already states (113 runs). Left out: 28 March 2026,
--    which the kennel titled "Hash # 2574", the number it had used two weeks before.
UPDATE "Event" e
SET "runNumber" = v.n, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmnxmxbrd00ej6fhn7gt1ka8f', 2326),
  ('cmnxmxkgv00fv6fhnhnsaar3s', 2338),
  ('cmnxmxl9q00fz6fhn9pnx3ckk', 2339),
  ('cmnxmxlwt00g36fhnsgd1dgkh', 2340),
  ('cmnxmy05700ib6fhnz0qc0q7l', 2364),
  ('cmnxmy0ph00if6fhn3klimwmt', 2365),
  ('cmnxmy13n00ih6fhn3u12r8i4', 2366),
  ('cmnxmy1tr00il6fhn81dc7z2f', 2367),
  ('cmnxmy2ma00ip6fhnb1jmphqm', 2368),
  ('cmnxmy3hg00it6fhn9sb1uba0', 2369),
  ('cmnxmy3wf00iv6fhnwzfinx1x', 2370),
  ('cmnxmy4oj00iz6fhnwv3tw5n4', 2371),
  ('cmnxmy4xt00j16fhnuz6mkawp', 2372),
  ('cmnxmy62w00j76fhn846mmlo6', 2373),
  ('cmnxmy78e00jd6fhnfh9witd7', 2374),
  ('cmnxmy7su00jh6fhndah54b8z', 2375),
  ('cmnxmy8uy00jn6fhn1yjb5qjw', 2376),
  ('cmnxmy95t00jp6fhn401wl2oo', 2377),
  ('cmnxmy9ki00jr6fhn11nrxx54', 2378),
  ('cmnxmy9tk00jt6fhn9svun07p', 2379),
  ('cmnxmya7x00jv6fhnbmi8a26b', 2380),
  ('cmnxmyauj00jz6fhnmcsvxnmn', 2382),
  ('cmng74bll026m04js3fff2znm', 2383),
  ('cmng74buy026q04js06atgrs5', 2384),
  ('cmng74d3a027004jszsaz7s89', 2385),
  ('cmng74dem027404js0t3oa3xy', 2386),
  ('cmng74eeo027c04jsgabt3eoi', 2387),
  ('cmng74eof027g04jsk74w1hhf', 2388),
  ('cmng74ezh027m04jszhx7zgit', 2389),
  ('cmng74fud027w04js9orgp8gz', 2390),
  ('cmng74glq028204jsu37of372', 2391),
  ('cmng74hi3028804jsoytg5xso', 2392),
  ('cmng74i0t028c04jsg4ibenqr', 2393),
  ('cmng74i30028e04js5va3vd6h', 2394),
  ('cmng74ib8028g04jsb98g5ft9', 2395),
  ('cmng74iw7028m04js9xwp22hk', 2396),
  ('cmng74izs028q04jsr2o5kyg0', 2397),
  ('cmng74j86028s04jst81n7npg', 2398),
  ('cmng74jx0028y04jsyjmsgjm0', 2399),
  ('cmng74kjz029204js6ax4pyd9', 2400),
  ('cmng74ksi029404jskppu371q', 2401),
  ('cmng74kzt029604jsmaq2vqly', 2402),
  ('cmng74lel029c04jstugnr0on', 2404),
  ('cmng74lnh029e04jsdw1kczpj', 2405),
  ('cmng74m5t029i04jsf2hcmund', 2406),
  ('cmng74mew029k04js7oc95wmt', 2407),
  ('cmng74mn7029m04js83g6k8wq', 2408),
  ('cmng74mvp029o04jsjbyzft8i', 2409),
  ('cmng74n4u029q04js8ewl2q2b', 2410),
  ('cmng74ner029s04jsba6lpub8', 2411),
  ('cmng74nmd029u04jsagtmymga', 2412),
  ('cmnxmyvvf00mp6fhn5y32enu5', 2466),
  ('cmng74zir02dq04jsq13llw18', 2467),
  ('cmng74ztr02ds04jsi0cgu4k7', 2468),
  ('cmng74zv502du04js5h3jd1nz', 2469),
  ('cmng7506e02dy04jsbxa08i2i', 2470),
  ('cmng750xz02e804jszv0zgvmr', 2475),
  ('cmng7523r02ei04jsan7sr991', 2478),
  ('cmng752fo02em04jshy856bbz', 2480),
  ('cmng752or02eo04jst94b5ksj', 2483),
  ('cmng752rb02eq04jsvzdo18lt', 2484),
  ('cmng752up02es04jsauderf7v', 2485),
  ('cmng7534m02eu04jsij65lipz', 2486),
  ('cmng7535q02ew04js2w2wtcmi', 2487),
  ('cmng754dj02f604jsbcqbdz78', 2494),
  ('cmng754to02fa04jsuivskbax', 2495),
  ('cmng755ay02fe04jswkg7k2h1', 2496),
  ('cmng755ie02fi04jsixrlqk0n', 2497),
  ('cmng7560i02fm04jsfp3faojj', 2498),
  ('cmnxmz64300nz6fhnv4hm66ro', 2500),
  ('cmnxmz6kw00o16fhnq8kh2a6i', 2501),
  ('cmng7564s02fo04js7wmibodz', 2503),
  ('cmng756dl02fq04jshxbudpgb', 2504),
  ('cmng756my02fs04jsoc54zlzb', 2508),
  ('cmng756v102fu04js0f3zjtq5', 2509),
  ('cmnxmz8ff00o96fhnbyh10qss', 2510),
  ('cmng7576j02fw04jsqdmykc72', 2511),
  ('cmng7577l02fy04jsammt588k', 2512),
  ('cmnxmza2b00oh6fhn50sj2nah', 2513),
  ('cmng757h702g004js5nc5cajg', 2514),
  ('cmnxmzalv00ol6fhnfnj0qb0d', 2515),
  ('cmnxmzb0h00on6fhnp6p9ao03', 2516),
  ('cmnxmzbfi00op6fhn9fxpksgj', 2517),
  ('cmnxmzbnd00or6fhnj1fugr5t', 2518),
  ('cmnxmzc2000ot6fhn31zitnrm', 2521),
  ('cmng757ia02g204jsdury38gt', 2533),
  ('cmng757kd02g604js4mmul4a8', 2534),
  ('cmng757mi02ga04js2jtiglh9', 2535),
  ('cmng757nj02gc04jsndezhjd0', 2536),
  ('cmng757pu02gg04jsth6vpwr6', 2537),
  ('cmng757qu02gi04jsp0t6rgf6', 2538),
  ('cmng757sw02gm04js4hyag830', 2539),
  ('cmng757tu02go04js96pcsqot', 2540),
  ('cmng757w002gs04jsctkf5rb9', 2541),
  ('cmng757x302gu04js57vein0f', 2542),
  ('cmng757y502gw04js51gzufko', 2543),
  ('cmng757z702gy04jsg9x5fi9j', 2544),
  ('cmng7580a02h004js007aavon', 2545),
  ('cmng7581c02h204js404l51lv', 2546),
  ('cmng7582d02h404jsgp1qxnwq', 2547),
  ('cmng7583f02h604js9cvsbhoi', 2548),
  ('cmng7585m02ha04js3v05lhcw', 2550),
  ('cmmsfj9v300ym04jtiuqzw90a', 2571),
  ('cmmsfj9vq00yo04jtde8wi3jx', 2572),
  ('cmmsfj9wf00yq04jtb8vcly3t', 2573),
  ('cmmsfj9yh00ys04jt7rgs8cne', 2574),
  ('cmng7594402ig04jsl6q313se', 2576),
  ('cmng7595302ii04jsopl2p95b', 2577),
  ('cmng7596402ik04js92gjyltg', 2578),
  ('cmng7598b02io04jsgctd56m9', 2580),
  ('cmng759ak02is04jsjc9o7rox', 2582),
  ('cmng759dw02iy04jsxqnt5eav', 2585),
  ('cmng759f802j004jsc0fchn29', 2586)
) AS v(id, n)
WHERE e.id = v.id
  AND e."runNumber" IS NULL
  AND position(v.n::text IN e.title) > 0;

-- 2. Fort Eustis: the calendar's repeating entry replaced the Meetup post with a bare link.
--    Put back the text of the latest Meetup post stored for the run (15 runs).
UPDATE "Event" e
SET description = m.description, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (
  SELECT DISTINCT ON (r."eventId") r."eventId", r."rawData"->>'description' AS description
  FROM "RawEvent" r
  WHERE r."sourceId" = 'cmmse55bl001wvkm911nrfew8'
  ORDER BY r."eventId", r."scrapedAt" DESC
) m
WHERE m."eventId" = e.id
  AND e.id IN ('cmmsfj9v300ym04jtiuqzw90a', 'cmmsfj9vq00yo04jtde8wi3jx', 'cmmsfj9wf00yq04jtb8vcly3t', 'cmmsfj9yh00ys04jt7rgs8cne', 'cmmsfj9zo00yu04jt5m09epqv', 'cmng7594402ig04jsl6q313se', 'cmng7595302ii04jsopl2p95b', 'cmng7596402ik04js92gjyltg', 'cmng7597602im04jsbpyioc5r', 'cmng7598b02io04jsgctd56m9', 'cmng7599f02iq04jscahcxwwg', 'cmng759ak02is04jsjc9o7rox', 'cmng759bt02iu04jsxu6d1o6l', 'cmng759dw02iy04jsxqnt5eav', 'cmng759f802j004jsc0fchn29')
  AND e.description ~* '^\s*https?://\S*meetup\.com\S*\s*$'
  AND length(m.description) > length(e.description);

-- 3. Fort Eustis, 23 May 2026: Meetup says 10:00, the calendar's repeating entry put back 15:00.
UPDATE "Event"
SET "startTime" = '10:00', "dateUtc" = '2026-05-23 14:00:00', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmng7597602im04jsbpyioc5r'
  AND "startTime" = '15:00'
  AND "dateUtc" = '2026-05-23 19:00:00';

-- 3b. Fort Eustis: trail facts from the Meetup posts of runs outside, or about to leave, the 90 days
--     a scrape covers. "Shiggy: .69" is off the 1-5 scale, so it stays empty.
UPDATE "Event" e
SET "trailLengthText" = v.length, "trailLengthMinMiles" = v.lo, "trailLengthMaxMiles" = v.hi,
    "trailType" = v.type, difficulty = v.shiggy, "onAfter" = v.after, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmng759ge02j204js4s770e9p', '~2.69 - 3milesish', 2.69, 3.0, NULL, NULL::int, 'Brickhouse Tavern'),
  ('cmng759he02j404jsqa6af533', 'about 3.5', 3.5, 3.5, 'A - A', NULL, NULL),
  ('cmng759ic02j604js5oviovzb', NULL, NULL, NULL, 'A - A', 3, NULL)
) AS v(id, length, lo, hi, type, shiggy, after)
WHERE e.id = v.id
  AND e."trailLengthText" IS NULL AND e."trailType" IS NULL AND e.difficulty IS NULL AND e."onAfter" IS NULL;

-- 4. Eugene: event names stored as hares (7 runs). The last is a Hashy Hour that took the campout's.
UPDATE "Event" e
SET "haresText" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmmz0em2h000q04k0pd7j8r6k', 'White Elephant Hash/ Gift Exchange'),
  ('cmmz0embf001a04k0r31j7u48', 'Joint Invihashional in Cottage Grove!'),
  ('cmmz0emn0002404k0y6z020dr', 'March Tutu!'),
  ('cmuc13bve001504l5f16uie3b', 'EH3 TuTu Hash! 👣🍻'),
  ('cmn0gfobv006804gy9zex2l5i', 'Sasha Memorial in Whorevallis'),
  ('cmweounwm01l608jjdtc2gige', 'TCB''s Birthday Hashtravaganza!'),
  ('cmn0gfonv006u04gy1htrpvkd', 'TCB''s Birthday Hashtravaganza!')
) AS v(id, old)
WHERE e.id = v.id
  AND e."haresText" = v.old;

-- 5. Foothill: hares, on-after and hash cash the descriptions state.
UPDATE "Event"
SET "haresText" = 'Dr. Strange Glove and Cum Shui', "onAfter" = 'Taco Rosa Newport Beach',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmpths2x6001s04l5qm2jn29s' AND "haresText" = 'Dr' AND "onAfter" IS NULL;

UPDATE "Event"
SET "haresText" = 'pookie and hop drop', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmr7i6njl000z04l8suw9o312' AND "haresText" IS NULL;

UPDATE "Event"
SET cost = '$5', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmtsdsw8i001704l1ar4juovu' AND cost IS NULL;

-- 6. From Dusk Till Down-Down: "With your Hare: Allrighty Men" and "Bring: $10, …".
UPDATE "Event"
SET "haresText" = 'Allrighty Men', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmw5rdbu0002208l3y6en1aly' AND "haresText" IS NULL;

UPDATE "Event"
SET cost = '$10', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmw5rdbu0002208l3y6en1aly', 'cmn2ojoks002004l5woetqn8n') AND cost IS NULL;

COMMIT;
