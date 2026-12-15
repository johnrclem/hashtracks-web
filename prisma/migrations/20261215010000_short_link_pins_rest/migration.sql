-- Pin 22 more runs that had none, and move 30 pins to the point the run's own short map link gives.
--
-- Reviewed: every run whose short link (maps.app.goo.gl, goo.gl/maps) gives a point and whose pin was missing
-- or 0.5-2 km from it (99 runs), plus two over 2 km not reviewed before. Each was checked against its post or
-- source row. Forty-nine stay as they are: 42 madrid-h3 runs pinned at the GPS in their own post (their links
-- end at bus stops), one dh3-ae and one tymh3-tw run pinned at the source's own coordinates, a nth3-tw run
-- whose link has three stops, and four runs that are cancelled or were left earlier (abqh3, flour-city,
-- nswhhh, eh3-ab 2027). Runs whose short link gives no point (an address search) were not part of this review.
--
-- Part 1 names each run's town as merge would. Part 2 replaces the town label that belonged to the old pin;
-- an empty one stays empty, and two h7 runs keep the district their venue names.
--
-- DATA-ONLY. Each row is guarded on its date, venue name and old pin (or the lack of one), so a re-run
-- changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Add a pin (22 rows)
UPDATE "Event" e
SET latitude = v.lat, longitude = v.lng, "locationCity" = v.city,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    -- clh3-sd
    ('cmn1x545g004604l4s53rfkha', DATE '2025-05-26', 'Bock South Park', 32.7219086::float8, -117.1299451::float8, 'San Diego, CA'),
    -- dst-h3
    ('cmqzkf9ar00wu5chns67j0h3m', DATE '2019-02-19', NULL::text, 48.8405975::float8, 9.1414718::float8, 'Stammheim-Süd, BW'),
    -- eh3-ab
    ('cmng9kf28002r04l5s0459m5b', DATE '2026-04-27', 'north end of Willowby Park, opposite house 18224 – 66 Ave (Ormsby Reservior)', 53.5003537::float8, -113.6375455::float8, 'Edmonton, AB'),
    -- h7
    ('cmpv8qf72002n3mhnc86wn928', DATE '2023-09-17', 'In front of Immenöven 24, 200m from U-Bahn Station Langenhorn Nord (Line U1)', 53.6617091::float8, 10.0210595::float8, 'Langenhorn, HH'),
    ('cmpv8qhrj002x3mhnx0m3my87', DATE '2023-12-03', 'S-Bahn Station Alte Wöhr', 53.5977249::float8, 10.0354675::float8, 'Barmbek-Nord, HH'),
    ('cmpv8qjgm00313mhnjxiueeu7', DATE '2024-01-07', 'S-Bahn/U-Bahn Station Elbbrücken', 53.535219::float8, 10.0236177::float8, 'HafenCity, HH'),
    ('cmpv8qnfw003d3mhnklrftnbm', DATE '2024-04-06', 'Outside U-Bahn station Rauhes Haus', 53.554158::float8, 10.0660239::float8, 'Hamm-Nord, HH'),
    -- hhhpenang
    ('cmnqh2xvz000404js56ddskan', DATE '2026-04-16', 'Permai Shop lots', 5.4540694::float8, 100.2904608::float8, 'Tanjung Bungah, Penang'),
    ('cmnqh2zii000o04jsxqjfarwg', DATE '2026-06-25', 'Kim Kim Restaurant', 5.3429123::float8, 100.2273703::float8, 'Taman Sri Indah, Pulau Pinang'),
    ('cmpn2benn004204lbwipock0n', DATE '2026-07-16', 'Permai Shop lots', 5.4540694::float8, 100.2904608::float8, 'Tanjung Bungah, Penang'),
    ('cmrwieaoi002f04l2ax1nh9lk', DATE '2026-09-17', 'Turf Club/Retirement Home', 5.4161485::float8, 100.2948952::float8, 'Jelutong, Penang'),
    ('cmrwieapl002h04l2fl7cfg2k', DATE '2026-09-24', 'Turf Club/Retirement Home', 5.4161485::float8, 100.2948952::float8, 'Jelutong, Penang'),
    ('cmsusytex003u04l1deefs1jg', DATE '2026-10-22', 'Permai Shop lots', 5.4540694::float8, 100.2904608::float8, 'Tanjung Bungah, Penang'),
    -- madrid-h3
    ('cmq46qe2w0001gzhnp5mr7dfi', DATE '2015-06-21', 'El Gurugu', 40.4561389::float8, -3.3403056::float8, 'El Gurugú, MD'),
    -- mihi-huha
    ('cmn0wbhs3000404ibgcjhemtd', DATE '2025-12-31', NULL::text, 39.8688686::float8, -105.028685::float8, 'Westminster, CO'),
    -- mrhappy
    ('cmn2d0q6t000z04l8jy3b5jbd', DATE '2026-02-04', NULL::text, 32.2347067::float8, -110.93335119999999::float8, 'Tucson, AZ'),
    -- s2h3
    ('cmqe6h1310001vghn34ymless', DATE '2020-01-12', NULL::text, 13.7693251::float8, 100.451442::float8, 'Bang Ramat, Bangkok'),
    ('cmqe6hpny000nvghnqf7hhg0e', DATE '2020-09-27', NULL::text, 14.1972621::float8, 100.5469266::float8, 'Ko Koet, จ.พระนครศรีอยุธยา'),
    ('cmqe6imw4001hvghnsk5af3x3', DATE '2021-11-14', 'Krua Hong Blue Canal House', 13.5988264::float8, 100.4066716::float8, 'Samae Dam, Bangkok'),
    ('cmqe6j30f001tvghnbsgsx5kr', DATE '2022-01-23', NULL::text, 13.9182222::float8, 100.49475::float8, 'Bang Tanai, จ.นนทบุรี'),
    ('cmqe6l8jd0039vghns2htpn75', DATE '2023-03-26', 'Prapadeang - Pa Jeab pier (ท่าเรือแพเจี๊ยบ) -', 13.705::float8, 100.5587::float8, 'Bang Kachao, จ.สมุทรปราการ'),
    -- tth3-ab
    ('cmpeb8eui002w04l43dekj18i', DATE '2026-07-02', 'Original Joes', 53.5434292::float8, -113.5387333::float8, 'Edmonton, AB')
) AS v(id, run_date, venue, lat, lng, city)
WHERE e.id = v.id
  AND e.date::date = v.run_date
  AND e."locationName" IS NOT DISTINCT FROM v.venue
  AND e.latitude IS NULL
  AND e.longitude IS NULL;

-- 2. Move a pin (30 rows)
UPDATE "Event" e
SET latitude = v.lat, longitude = v.lng, "locationCity" = v.city,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    -- exact coordinates in the link, at the south end of Chemin Vanier as the venue says
    ('cmod5oxfk000c04icbc21mcsy', DATE '2026-11-09', 'Parking lot - south end of Chemin Vanier, Aylmer', 45.3965039::float8, -75.8059724::float8, 45.3802466::float8, -75.804537::float8, 'Gatineau, QC'),
    -- exact coordinates in the link, the park's extra lot the post names
    ('cmvmgxm5o002404l51t518gup', DATE '2026-11-21', 'Glendale Heroes Regional Park', 33.5263956::float8, -112.2364476::float8, 33.521994::float8, -112.2330542::float8, 'Glendale, AZ'),
    -- exact coordinates in the link; the pin was a road marker
    ('cmqe1xwqd004204jpadaflw6s', DATE '2026-08-23', '700次1日特跑 桃園復興 (新竹關西交界) 高遶溪古圳廣場', 24.7893334::float8, 121.2775711::float8, 24.795095::float8, 121.280371::float8, NULL::text),
    -- exact coordinates in the link; the pin was the town centre
    ('cmq46qgfu0007gzhnxic8u72o', DATE '2016-06-12', 'San Agustín de Guadalix', 40.6788466::float8, -3.6163061::float8, 40.69075::float8, -3.6100833::float8, 'San Agustín del Guadalix, MD'),
    ('cmq46qha40009gzhnd7gfblgv', DATE '2017-01-29', 'Just north of El Vellón', 40.7674389::float8, -3.581902::float8, 40.7735::float8, -3.5753::float8, 'El Vellón, MD'),
    -- pin was the link's map view; moved to the place the link names
    ('cmn1x4yue002q04l4g8kt6ebc', DATE '2025-04-21', 'Hearth House, 5505 Jackson Dr, La Mesa, CA 91942', 32.7745583::float8, -117.0357535::float8, 32.7790077::float8, -117.0181894::float8, 'La Mesa, CA'),
    ('cmmzbpnen000s04l907fgmy5x', DATE '2026-01-05', 'Joycee''s Cocktails', 32.7122597::float8, -117.026768::float8, 32.713194::float8, -117.0167426::float8, 'La Presa, CA'),
    ('cmn4qvtcp008b04juwplu4yht', DATE '2023-08-07', 'McGettgans, Swords Road, Whitehall, Dublin 9', 53.389692::float8, -6.265186::float8, 53.3777198::float8, -6.2467608::float8, 'Dublin'),
    ('cmn4qud4x000n04juvne4pvm2', DATE '2026-02-02', 'Leonard''s Corner Bar', 53.3387584::float8, -6.2786583::float8, 53.3321414::float8, -6.2753466::float8, 'Dublin'),
    ('cmn1x62aw00cw04l4s020v5d4', DATE '2025-12-11', 'Mazara Trattoria', 32.7255506::float8, -117.127188::float8, 32.729833::float8, -117.1298171::float8, 'San Diego, CA'),
    ('cmn1x5pds009i04l4laurk9wk', DATE '2025-09-20', 'Ocean Air Community Park and Recreation Center. 4770 Fairport Way, San Diego, CA 92130', 32.9278126::float8, -117.2351633::float8, 32.927814::float8, -117.2167094::float8, 'San Diego, CA'),
    ('cmmjzz7be008204l130kyxuve', DATE '2023-12-20', 'Finnegan’s Wake', 40.7727113::float8, -73.960058::float8, 40.7686647::float8, -73.9556278::float8, 'Manhattan, NY'),
    ('cmlk109ht002704laxk67ptog', DATE '2025-04-30', 'Whiskey Trader, 71 W 55th St at 6th Ave New York, NY 10019 MAP', 40.7633491::float8, -73.9861254::float8, 40.7629501::float8, -73.9774876::float8, NULL::text),
    ('cmljgcou0001f04kwovyqfu8t', DATE '2025-09-03', 'Dive Bar, 732 Amsterdam Ave (corner of 96th St)', 40.7821569::float8, -73.9776436::float8, 40.7939548::float8, -73.9706948::float8, 'Manhattan, NY'),
    ('cmlel8zxo0007ham9gbnfc2t7', DATE '2026-01-28', 'Blue and Gold Tavern 79 E 7th St, New York, NY 10003', 40.7273245::float8, -73.9965614::float8, 40.727325::float8, -73.9862831::float8, NULL::text),
    ('cmn4qvsxn008704jul6b3q8d5', DATE '2023-08-19', 'Naas, W91 H7AC', 53.2226388::float8, -6.6623895::float8, 53.2226398::float8, -6.6520683::float8, 'Naas, County Kildare'),
    ('cmn4qve07005904ju2qo5sve3', DATE '2024-08-03', 'The Shed, Naas, W91 H7AC', 53.2226388::float8, -6.662368::float8, 53.2226398::float8, -6.6520683::float8, 'Naas, County Kildare'),
    -- pin was the link's map view; moved to the route's end, the start the post links
    ('cmn0wbjg0000804l21q86pwvk', DATE '2026-01-18', NULL::text, 39.6066013::float8, -105.0036272::float8, 39.6075621::float8, -104.9973107::float8, 'Littleton, CO'),
    -- the post's only map link, McGettigan's Dubai Science Park; the pin was the 18 May run's coordinates, which the source reused
    ('cmsaok9mv002l04juz7ghsxvw', DATE '2026-08-17', NULL::text, 25.0745478::float8, 55.239559::float8, 25.0759857::float8, 55.2483213::float8, 'Al Barsha South Second, Dubai'),
    -- the run's own dropped pin; the venue is the source's Station field, the nearest transit
    ('cmobj4cka000dtfhnis60jnqm', DATE '2024-09-20', 'BTS Asok', 13.7367311::float8, 100.5605338::float8, 13.7398611::float8, 100.5644722::float8, 'Khlong Toei Nuea, Bangkok'),
    ('cmobj4hdo000vtfhnptzvt5wa', DATE '2025-07-11', 'Station: MRT Phetchaburi or BTS Nana', 13.740523::float8, 100.555434::float8, 13.7519444::float8, 100.5527778::float8, 'Makkasan, Bangkok'),
    -- the source's own address and coordinates, 26/5 Lam Sai, Lam Luk Ka; the pin was a lookup of Nong Chok
    ('cmxe3yn4a000f08jv8v42yis7', DATE '2026-12-13', 'The Barn Coffee, Nong Chok', 13.8563339::float8, 100.8630399::float8, 13.9509561::float8, 100.8437453::float8, 'Lam Sai, จ.ปทุมธานี'),
    -- the station the venue and link name; the pin was the district or town
    ('cmpv8pw8500113mhn38whxcfu', DATE '2022-05-14', 'at Lauenburg/Elbe train station', 53.3762523::float8, 10.5496697::float8, 53.3699214::float8, 10.566821::float8, 'Lauenburg an der Elbe, SH'),
    ('cmpv8pwsp00133mhnbtdupg6l', DATE '2022-06-05', 'at Bergedorf train station (S-Bahn train S21 or RE1 regional train)', 53.48598399999999::float8, 10.2162551::float8, 53.48994::float8, 10.205933::float8, 'Bergedorf, HH'),
    ('cmpv8q7oz001z3mhni3u4qcwd', DATE '2023-02-19', 'Outside of S-Bahn Stellingen', 53.5908023::float8, 9.931585799999999::float8, 53.5899523::float8, 9.9185793::float8, 'Stellingen, HH'),
    ('cmpv8qc50002d3mhnslb4psio', DATE '2023-06-18', 'Outside of station Tonndorf', 53.5889011::float8, 10.1159999::float8, 53.5865886::float8, 10.1230085::float8, 'Tonndorf, HH'),
    ('cmpv8qdio002f3mhnex22a8tw', DATE '2023-07-02', 'Outside of station S-Bahn Aumühle', 53.5253556::float8, 10.3134179::float8, 53.529916::float8, 10.314755::float8, 'Aumühle, SH'),
    ('cmpv8qgt7002t3mhng0tfi5i5', DATE '2023-11-05', 'Wellingsbüttel S-Bahn Station', 53.6356872::float8, 10.0804528::float8, 53.6412299::float8, 10.0826695::float8, 'Wellingsbüttel, HH'),
    ('cmpv8qlb000353mhny45jsvca', DATE '2024-02-04', 'S-Bahn Veddel', 53.5265879::float8, 10.0283141::float8, 53.521148::float8, 10.0130555::float8, 'Veddel, HH'),
    -- the temple the link names, on the venue's hill in Guishan; the pin was in Yingge
    ('cmqe1o5zy00hhjohnw33qyegn', DATE '2019-01-20', '桃園龜山 福源山', 24.9785609::float8, 121.3648664::float8, 24.9904408::float8, 121.3567326::float8, NULL::text)
) AS v(id, run_date, venue, old_lat, old_lng, lat, lng, city)
WHERE e.id = v.id
  AND e.date::date = v.run_date
  AND e."locationName" IS NOT DISTINCT FROM v.venue
  AND abs(e.latitude - v.old_lat) < 0.00001
  AND abs(e.longitude - v.old_lng) < 0.00001;

COMMIT;
