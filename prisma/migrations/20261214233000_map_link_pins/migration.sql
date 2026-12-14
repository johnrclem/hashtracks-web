-- Pin 83 runs that had none, and correct 39 pins that disagree with the run's own map link.
--
-- #3660 taught the link parser to read three more kinds of map link, but it only acts on new or changed
-- source rows. Every run whose link now gives a new point, and whose pin was missing or over 0.5 km from
-- it, was reviewed against its post (128 runs). Nine stay as they are: seven madrid-h3 runs whose link
-- ends at a bus stop, one abqh3 run whose venue is the bus pick-up, and one cancelled flour-city run.
--
-- Three more rows were found by hand: two riyadh-h3 runs and one sh3-kr run. Their notes say why. Four
-- brh3 and riyadh-h3 notes in 20261214180000 blame the link's map view; the old pin was in fact the
-- place viewed before the one the link shows.
--
-- Part 1 names each run's town as merge would. Part 2 replaces the town labels that belonged to an old
-- pin, except where the venue itself names that town. An empty one stays empty. Part 3 names the bar in
-- one post whose venue had changed. Part 4 replaces the link left over on the 21 November riyadh-h3 run.
--
-- DATA-ONLY. Each row is guarded on its date, venue name and old pin (or the lack of one), so a re-run
-- changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Add a pin (83 rows)
UPDATE "Event" e
SET latitude = v.lat, longitude = v.lng, "locationCity" = v.city,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    -- abqh3
    ('cmnhuall3001804l12d77van6', DATE '2025-06-14', NULL::text, 35.870846::float8, -106.629065::float8, 'Jemez Springs, NM'),
    ('cmp9uibb6002a04ksb0ct4dbp', DATE '2026-05-22', NULL::text, 35.260067::float8, -106.602025::float8, 'Corrales, NM'),
    ('cmngf79b8001808mg2nf2sk8j', DATE '2026-05-23', 'Corrales', 35.260067::float8, -106.602025::float8, 'Corrales, NM'),
    ('cmngf79r2001c08mgfr5zk8rg', DATE '2026-05-24', '7267 Corrales Rd', 35.260067::float8, -106.602025::float8, 'Corrales, NM'),
    -- ah3-hi
    ('cmu6bd92u001r04if4rgs4l8i', DATE '2026-09-19', NULL::text, 21.39863::float8, -157.900315::float8, 'Aiea, HI'),
    ('cmn938l5j008r04l8i0d698at', DATE '2026-09-23', 'Dixie Grill BBQ & Crab Shack, 99-016 Kamehameha Hwy, Aiea, HI 96701, USA', 21.301832::float8, -157.841224::float8, 'Honolulu, HI'),
    ('cmwueqpww002207l0pkh6dsha', DATE '2026-11-28', NULL::text, 21.660503::float8, -157.929129::float8, 'Laie, HI'),
    -- bah3
    ('cmnw2dl1c001404lacoz4yjkz', DATE '2025-08-24', NULL::text, 39.077552::float8, -76.559669::float8, 'Severna Park, MD'),
    -- bth3
    ('cmoh6o1y900c1kzhno3cpvcs9', DATE '2026-03-26', 'Over the bridge & under the station', 13.713318::float8, 100.468864::float8, 'Talat Phlu, Bangkok'),
    -- cah3
    ('cmnw0fboi000204jiq5o3j8n0', DATE '2026-04-10', NULL::text, 12.235718::float8, 99.990893::float8, 'Sam Roi Yot, จ.ประจวบคีรีขันธ์'),
    -- capital-h3-au
    ('cmof6xabd00vx0qhnbxwspz68', DATE '2024-12-09', NULL::text, -35.320671::float8, 149.163865::float8, 'Fyshwick, ACT'),
    -- cch3
    ('cmofwyzku0009b6hntk8gqhpn', DATE '2023-06-17', 'Oak Ave and Pine Ave, specifically:', 39.263583::float8, -76.532253::float8, 'Baltimore, MD'),
    ('cmofwz28t000nb6hnk2nl82r7', DATE '2023-09-16', 'Start location:', 39.281894::float8, -76.579071::float8, 'Baltimore, MD'),
    -- cvilleh3
    ('cmmzc1h1g001g04jrrrkd3ofm', DATE '2024-11-21', 'Riverside North, 1770 Timberwood Blvd, Ste 110, Charlottesville, VA', 38.128079::float8, -78.436309::float8, NULL::text),
    -- dh3-co
    ('cmoglc3yk0005p6hnh7bueg95', DATE '2023-09-17', NULL::text, 39.581536::float8, -105.027952::float8, 'Littleton, CO'),
    ('cmoglcbvu001zp6hndlg5ncx9', DATE '2024-06-09', NULL::text, 39.73002::float8, -104.992651::float8, 'Denver, CO'),
    ('cmoglcej9002hp6hnbc9et9ri', DATE '2024-08-18', NULL::text, 39.611262::float8, -105.012305::float8, 'Littleton, CO'),
    ('cmoglcknk003np6hnudtwxvrn', DATE '2025-03-16', NULL::text, 39.663444::float8, -105.034163::float8, 'Denver, CO'),
    ('cmncfnc6x001j04ib7hjb2lkl', DATE '2025-12-21', NULL::text, 39.914803::float8, -104.937912::float8, 'Thornton, CO'),
    ('cmr8r7uh1001q04jry2v3ayqe', DATE '2026-07-11', NULL::text, 39.65959::float8, -105.067664::float8, 'Denver, CO'),
    -- dlh3-gb
    ('cmss28xf9003w04jsv03xw69p', DATE '2023-08-01', NULL::text, 50.385965::float8, -4.051887::float8, 'Plympton, England'),
    ('cmss28ypb004e04jssmvqg3nv', DATE '2024-04-24', NULL::text, 50.701208::float8, -3.26967::float8, 'Bowd, England'),
    ('cmss2918k005c04js88x5dflr', DATE '2025-08-09', NULL::text, 50.710491::float8, -3.456336::float8, 'Clyst Saint Mary, England'),
    ('cmss291un005m04jsv34gm01d', DATE '2026-01-03', NULL::text, 50.641943::float8, -3.562605::float8, 'Kennford, England'),
    ('cmss292ir005w04jsfzolbd72', DATE '2026-05-31', NULL::text, 50.718572::float8, -3.289893::float8, 'Tipton Saint John, England'),
    -- dst-h3
    ('cmqzkibuh01l05chnzexqgvv5', DATE '2023-09-26', NULL::text, 48.776654::float8, 9.133779::float8, 'Kräherwald, BW'),
    -- flour-city
    ('cmmr2gck8000m04juj87shxuk', DATE '2026-02-22', NULL::text, 43.11225::float8, -77.508129::float8, 'St. John Fisher College, NY'),
    ('cmmsfikb200uy04jtfsigblh0', DATE '2026-10-08', NULL::text, 43.158519::float8, -77.58112::float8, 'Rochester, NY'),
    -- h4-tx
    ('cmqzl2fo50336oshn6i7xuxq7', DATE '2023-12-24', NULL::text, 29.76499::float8, -95.437457::float8, 'Houston, TX'),
    ('cmqzl3vdl03eyoshnwe0yrq5t', DATE '2024-08-11', NULL::text, 29.764664::float8, -95.440054::float8, 'Houston, TX'),
    ('cmn3qaakp006604l27p3kzuq9', DATE '2025-07-19', NULL::text, 29.802634::float8, -95.425031::float8, 'Houston, TX'),
    ('cmn3qarfr00fj04l2xcq81bh8', DATE '2026-01-11', NULL::text, 29.761134::float8, -95.388196::float8, 'Houston, TX'),
    ('cmn3qb4ii00uh04l2f394spdu', DATE '2026-11-15', NULL::text, 29.771907::float8, -95.430019::float8, 'Houston, TX'),
    -- hhhpenang
    ('cmnqh2yrn000e04jslzvshtgu', DATE '2026-05-21', 'Waterfall Rd Big Car Park', 5.433034::float8, 100.297005::float8, 'George Town, Penang'),
    ('cmnqh2ywj000k04js3mpegw7c', DATE '2026-06-11', 'Waterfall Rd Big Car Park', 5.433034::float8, 100.297005::float8, 'George Town, Penang'),
    ('cmpn2bepg004604lblac1rduk', DATE '2026-07-30', 'Waterfall Rd Big Car Park', 5.433034::float8, 100.297005::float8, 'George Town, Penang'),
    ('cmsusyt2v003o04l1zjdwqkd8', DATE '2026-10-01', 'Waterfall Rd Big Car Park', 5.433034::float8, 100.297005::float8, 'George Town, Penang'),
    ('cmsusyt3q003q04l1kvhv035i', DATE '2026-10-08', 'Waterfall Rd Big Car Park', 5.433034::float8, 100.297005::float8, 'George Town, Penang'),
    -- humpin-sd
    ('cmn1x5vuu00b804l4y7ppv3ug', DATE '2025-11-02', 'Sefton Park', 32.760659::float8, -117.189824::float8, 'San Diego, CA'),
    -- irh3-sd
    ('cmn1x57oa005004l42tf84siv', DATE '2025-06-13', 'A is Old Coach Trail South Staging Area', 33.021501::float8, -117.029595::float8, 'Poway, CA'),
    -- kaohsiung-h3
    ('cmqu1tndq000904l7e2ggw61e', DATE '2026-07-25', '7:00 p', 22.624239::float8, 120.287419::float8, 'Kaohsiung, Kaohsiung City'),
    ('cmtt7ty9u001104jxrn6dktx0', DATE '2026-10-17', '19:00; Hares off at 19:30 Cost: NT300 (includes beer, drinks, and snacks)On On! Details: This will be a winter rules night run, which means the trail could be up to 10 km in length', 22.640043::float8, 120.294169::float8, 'Kaohsiung, Kaohsiung City'),
    -- ljh3
    ('cmppx5v39002904l7msidhbcj', DATE '2026-06-01', 'East side of Doyle Park at tables near bathrooms', 32.864733::float8, -117.217267::float8, 'San Diego, CA'),
    -- mihi-huha
    ('cmogld1ml005yp6hnkce85b02', DATE '2023-07-12', NULL::text, 39.720552::float8, -104.884655::float8, 'Denver, CO'),
    ('cmogld5ge006hp6hnn154we21', DATE '2023-09-13', NULL::text, 39.716379::float8, -104.893259::float8, 'Denver, CO'),
    ('cmogldmnm008lp6hnr6b31uta', DATE '2024-03-27', NULL::text, 39.743239::float8, -104.958956::float8, 'Denver, CO'),
    ('cmogldnnu008rp6hn6dzvkqr4', DATE '2024-04-17', NULL::text, 39.716379::float8, -104.893259::float8, 'Denver, CO'),
    ('cmogldrr10096p6hngqx1z9l6', DATE '2024-06-05', NULL::text, 39.73071::float8, -104.993529::float8, 'Denver, CO'),
    ('cmogle28300aep6hnm2tn3o9l', DATE '2024-09-25', NULL::text, 39.716379::float8, -104.893259::float8, 'Denver, CO'),
    ('cmogle9qt00bdp6hnqa13sfqv', DATE '2025-01-01', NULL::text, 39.695278::float8, -104.86208::float8, 'Aurora, CO'),
    ('cmogleb7r00bkp6hnt86ce4v1', DATE '2025-01-15', NULL::text, 39.904931::float8, -105.047591::float8, 'Westminster, CO'),
    ('cmoglefk700c2p6hn291ykmpb', DATE '2025-04-02', NULL::text, 39.715145::float8, -105.136059::float8, 'Lakewood, CO'),
    ('cmoglege000c7p6hnwa5j5cjx', DATE '2025-04-16', NULL::text, 39.716379::float8, -104.893259::float8, 'Denver, CO'),
    ('cmoglepod00dcp6hntowexrki', DATE '2025-07-16', NULL::text, 39.863328::float8, -104.93405::float8, 'Thornton, CO'),
    ('cmoglerqg00dlp6hn8bwus9m7', DATE '2025-08-06', NULL::text, 39.622051::float8, -105.018717::float8, 'Littleton, CO'),
    ('cmogleuww00dxp6hnck6af9lb', DATE '2025-09-10', NULL::text, 39.716379::float8, -104.893259::float8, 'Denver, CO'),
    ('cmoglf4r400f6p6hny3t5pjnd', DATE '2025-12-17', NULL::text, 39.903951::float8, -105.04773::float8, 'Westminster, CO'),
    ('cmn0wbht3000604ibr6efmyuw', DATE '2026-01-07', NULL::text, 39.748248::float8, -104.98293::float8, 'Denver, CO'),
    ('cmn0wbi8h001004ib4lkdt1m5', DATE '2026-03-04', NULL::text, 39.703755::float8, -104.959676::float8, 'Denver, CO'),
    -- newch3
    ('cmw50yt17008vyghnz9nvvor7', DATE '2025-11-09', 'BYO Food & Drink for picnic', 51.895837::float8, -1.954805::float8, 'Sevenhampton, England'),
    -- oxford-h3
    ('cmw599zv900qr9xhnlwsh8184', DATE '2026-01-21', 'Burns Night, Mason''s Arms', 51.758521::float8, -1.197139::float8, 'Headington, England'),
    -- penangh3
    ('cmq79b3mj006sfyhn05yadg7k', DATE '2024-11-25', 'Bonsai', 5.437368::float8, 100.298008::float8, 'George Town, Penang'),
    ('cmq79bik100a8fyhnwpir38ec', DATE '2026-01-26', 'Bonsai', 5.437368::float8, 100.298008::float8, 'George Town, Penang'),
    ('cmrf4ijpe002q04jrbq6rtp04', DATE '2026-11-23', 'Poh Poh Shack', 5.356327::float8, 100.271824::float8, 'Balik Pulau, Pulau Pinang'),
    -- phnom-penh-h3
    ('cms69ycdl002g04l1uuu2cjkb', DATE '2026-09-06', NULL::text, 11.461752::float8, 104.992983::float8, 'Svay Rolum, Kandal Province'),
    ('cmtuag30b005g04ldu36cp967', DATE '2026-10-31', 'the sandlot/soup shop at the first junction, Arey Kasat)', 11.56649::float8, 104.955149::float8, 'Phnom Penh, Kandal Province'),
    ('cmvl5tnvu003104la3tc0c249', DATE '2026-11-22', 'the sandlot/soup shop at the first junction, Arey Kasat)', 11.56649::float8, 104.955149::float8, 'Phnom Penh, Kandal Province'),
    -- riyadh-h3
    ('cmqucvyx9001finhn878ylvin', DATE '2025-11-14', 'Ammairyah', 24.74019::float8, 46.327455::float8, NULL::text),
    ('cmqucw0jb001rinhn7yisosyk', DATE '2025-12-26', 'Mahdiyah Dam', 24.657005::float8, 46.421386::float8, 'Riyadh, Riyadh Province'),
    -- saigon-h3
    ('cmqoh5u77013lgihntkvgirqq', DATE '2025-05-10', NULL::text, 10.717428::float8, 106.869887::float8, 'Nhon Trach, Dong Nai City'),
    ('cmqoh6bkd015xgihnvia70to3', DATE '2026-03-01', NULL::text, 10.89547::float8, 106.667733::float8, 'Dong Thanh, Ho Chi Minh'),
    -- sdh3
    ('cmn1x5uhh00aw04l4kex6zjcj', DATE '2025-10-24', 'Morley Field Archery range/ballfields parking lot on Joe Schloss Way', 32.737327::float8, -117.138145::float8, 'San Diego, CA'),
    -- sh3-kr
    ('cmqi5se1k0003xghnn0pcumj6', DATE '2015-06-27', 'Namteryoung Station, Line: 4, Exit: 2', 37.456571::float8, 126.990082::float8, 'Gwacheon-daero, Gyeonggi-do'),
    ('cmqi5sgde000gxghnekwzn0l3', DATE '2018-12-01', 'NAMBU BUS TERMINAL STATION EXIT 1 ON ORANGE LINE NO. 3', 37.485327::float8, 127.016229::float8, 'Seochojungang-ro, Seoul'),
    ('cmqi5sifb000uxghn2irivy3n', DATE '2019-01-19', 'Gyeongbokgung Station Exit 3 on Orange Line 3 (See below for further, more detailed directions)', 37.58553::float8, 126.966066::float8, 'Jahamun-ro 33-gil, Seoul'),
    ('cmqi5siy6000yxghnaest0c01', DATE '2019-02-02', 'Jichuk Station Exit 1 on Orange Line No. 3', 37.6480101::float8, 126.9135958::float8, 'Jichuk-dong, Gyeonggi-do'),
    ('cmqi5srbv002oxghnmaz1fl58', DATE '2019-08-31', 'Bugaksan (Read For Directions)', 37.595847::float8, 126.966725::float8, 'Baekseokdong-gil, Seoul'),
    ('cmqi5t2xx004yxghnz4zezakz', DATE '2020-06-13', 'Sungkyungwan Station Exit 2 on Blue Line No. 1', 37.301953::float8, 126.961175::float8, 'Yuljeon-dong, Gyeonggi-do'),
    -- shith3
    ('cmlrhx6lv001204jpnv735wxk', DATE '2025-06-24', '22825 Davis Dr, Sterling, VA 20164', 38.987069::float8, -77.414665::float8, NULL::text),
    -- soh4
    ('cmn0mjn9d000204i2unpqk3bc', DATE '2026-03-21', 'Behind Marshalls in Fairmount', 43.046753::float8, -76.230903::float8, 'Fairmount, NY'),
    ('cmn0mjnf7000c04i2xdgqcg34', DATE '2026-04-20', 'Tops Side Parking Lot, Manlius', 43.001428::float8, -75.981143::float8, 'Manlius, NY'),
    ('cmn0mjnno000w04i2erj5f5qc', DATE '2026-06-08', 'Elmwood Park', 43.019082::float8, -76.163393::float8, 'Syracuse, NY'),
    -- sth3-au
    ('cmph8b0qh018104jpdwq4x1iq', DATE '2026-06-13', 'Camperdown Park @ the Rotunda', -33.888844::float8, 151.176997::float8, 'Camperdown, NSW')
) AS v(id, run_date, venue, lat, lng, city)
WHERE e.id = v.id
  AND e.date::date = v.run_date
  AND e."locationName" IS NOT DISTINCT FROM v.venue
  AND e.latitude IS NULL
  AND e.longitude IS NULL;

-- 2. Move a pin (39 rows)
UPDATE "Event" e
SET latitude = v.lat, longitude = v.lng, "locationCity" = v.city,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    -- bfh3: the link's point
    ('cmp5k2vwj001h04jmhrblm0ov', DATE '2026-06-05', 'Brown County State Park, Rally Campground 1', 39.1933217::float8, -86.2165859::float8, 39.157222::float8, -86.229578::float8, NULL::text),
    -- brh3: the link's point
    ('cmmk00lpn01bl04l1kdj9dqg4', DATE '2018-07-02', 'Franklin Park', 40.6602037::float8, -73.9689558::float8, 40.6722897::float8, -73.9578071::float8, NULL::text),
    ('cmmk007hb011704l189u07iyt', DATE '2019-07-22', 'Farrell’s – 215 Prospect Park West', 40.671123::float8, -73.953447::float8, 40.6601935::float8, -73.9801989::float8, NULL::text),
    -- ch3-ae: the link's point
    ('cmu33o1fj006c04l565xak3e7', DATE '2026-09-17', 'Seaman’s Mission, Bur Dubai', 25.2145565::float8, 55.3032906::float8, 25.251603::float8, 55.28318::float8, 'Al Raffa, Dubai'),
    -- clh3-sd: the link's point
    ('cmn1x5l94008i04l44nfqru8j', DATE '2025-08-25', 'San Diego DMV', 32.715738::float8, -117.1610838::float8, 32.751041::float8, -117.149097::float8, 'San Diego, CA'),
    -- drinking-practice-nyc: the link's point
    ('cmpvc4yjw004e04jmdu0rr97o', DATE '2025-11-02', 'West side of 95th St and 5th Ave (mile ~23.5) Here!', 40.7842867::float8, -73.9482357::float8, 40.78798::float8, -73.955763::float8, 'Manhattan, NY'),
    -- ggfm: the link's point
    ('cmmk000rt00uu04l1canwdmad', DATE '2020-03-13', 'Subway Inn 1140 2nd Avenue (2nd Ave @ 60th Street)', 40.757136::float8, -73.9719129::float8, 40.7612044::float8, -73.963535::float8, NULL::text),
    -- glasgowh3: the link's point
    ('cmp2rdlzn006u04l8ihzosuuh', DATE '2026-06-22', 'Strathclyde Country Park', 55.7852877::float8, -4.0148117::float8, 55.797635::float8, -4.035325::float8, 'Motherwell, Scotland'),
    -- humpin-sd: the link's point
    ('cmoxcci9v004304k0pemezduv', DATE '2026-05-10', 'Elfin Forest where all the witches live besides the one I know in Mira Mesa', 32.9184763::float8, -117.1382404::float8, 33.077442::float8, -117.159437::float8, 'Elfin Forest, CA'),
    ('cmri7yktn001o04juuh05dpz7', DATE '2026-07-26', 'Balboa Park, Morley field between Archery Range and Baseball fields', 32.7341479::float8, -117.144553::float8, 32.737287::float8, -117.137919::float8, 'San Diego, CA'),
    ('cmuej3pch001g04kz713a3401', DATE '2026-09-27', 'Rancho $anta Fe Little League Field on', 33.0028569::float8, -117.2510419::float8, 33.018114::float8, -117.230051::float8, 'Rancho Santa Fe, CA'),
    -- ih3: the link's point
    ('cmpckzdo3000304jxoqqomta3', DATE '2026-08-02', 'Jenksville State Forest', 42.2755979::float8, -76.2218394::float8, 42.2712674::float8, -76.2143794::float8, 'Newark Valley, NY'),
    -- isca-h3: the link's point
    ('cmss29n3r00k704jsmlmi9d6u', DATE '2024-10-16', 'Core Copse', 50.7424693::float8, -3.2313143::float8, 50.745802::float8, -3.23995::float8, 'Sidmouth, England'),
    ('cmss29naq00kb04jsqxv42vo4', DATE '2024-10-30', 'Castle Lane, Exmouth', 50.6242::float8, -3.3702694::float8, 50.632172::float8, -3.354061::float8, 'Exmouth, England'),
    ('cmss29nrm00kj04jsn7oc51sq', DATE '2024-11-27', 'Tennis Courts CP, Newton Poppleford', 50.701422::float8, -3.300897::float8, 50.702013::float8, -3.292312::float8, 'Newton Poppleford, England'),
    ('cmss29pxy00lr04jspghcdzsh', DATE '2025-04-23', 'The Lawns, Bishopsteignton', 50.553664::float8, -3.543173::float8, 50.551355::float8, -3.550199::float8, 'Bishopsteignton, England'),
    ('cmss29rur00mn04jsomqecxw1', DATE '2025-08-06', 'Bowd Inn Layby A3052 - OD Cannon Inn, Newton Poppleford (Adonis)', 50.699726::float8, -3.298143::float8, 50.701223::float8, -3.269684::float8, 'Bowd, England'),
    ('cmss29vv700op04jswc7ygpes', DATE '2026-04-22', 'The Lawns, Bishopsteignton', 50.553664::float8, -3.543173::float8, 50.551355::float8, -3.550199::float8, 'Bishopsteignton, England'),
    ('cmss29whi00p104js5hheccfk', DATE '2026-06-03', 'Shilley Pool, Dartmoor', 50.704842::float8, -3.909191::float8, 50.706384::float8, -3.900348::float8, 'South Zeal, England'),
    ('cmss29xon00pj04jsdai6dps9', DATE '2026-07-29', 'Castle Lane, nr Exmouth recycling centre', 50.6242::float8, -3.3702694::float8, 50.632269::float8, -3.354189::float8, 'Exmouth, England'),
    ('cmss29yzb00rn04jsu8fkq7fi', DATE '2027-04-21', 'The Lawns, Bishopsteignton', 50.553664::float8, -3.543173::float8, 50.551355::float8, -3.550199::float8, 'Bishopsteignton, England'),
    -- lil: the link's point
    ('cmmjzzw5200ql04l1u669v8je', DATE '2021-06-19', 'Long Beach Skate Park', 40.5884373::float8, -73.657908::float8, 40.5923423::float8, -73.6670761::float8, 'Long Beach, NY'),
    -- ljh3: the link's point
    ('cmn1x5qau009q04l4z4l1pe1q', DATE '2025-09-22', 'Torrey Hills Neighborhood Park', 32.9112603::float8, -117.2260895::float8, 32.917608::float8, -117.222262::float8, 'San Diego, CA'),
    ('cmqfn2sbd001g04kz1n0s9h9t', DATE '2026-06-29', 'Eucalyptus grove near UCSD tennis courts', 32.881168::float8, -117.2343605::float8, 32.871542::float8, -117.248442::float8, 'San Diego, CA'),
    -- n2th3: the link's point
    ('cmnugojce000i04jpld60ktl7', DATE '2026-02-11', 'Sitting-out area near riverfront path, behind Tai Wo station', 22.4716::float8, 114.154536::float8, 22.449961::float8, 114.159673::float8, 'Hong Kong'),
    -- nch3-sd: the link's point
    ('cmpehmto0001s04kymcxoakb1', DATE '2026-05-23', 'Eucalyptus Grove on the corner of Horizon Way (it makes a 90 degree turn) in La Jolla. Next to La Jolla Shores Drive', 32.8644397::float8, -117.2524369::float8, 32.871664::float8, -117.248181::float8, 'San Diego, CA'),
    -- nych3: the link's point
    ('cmljgcoe2000904kwydtm9qux', DATE '2025-11-02', 'West side of 95th St and 5th Ave (mile ~23.5) Here!', 40.7842867::float8, -73.9482357::float8, 40.78798::float8, -73.955763::float8, 'Manhattan, NY'),
    -- phnom-penh-h3: the link's point
    ('cmqmitlyh000604jo59yuzqp7', DATE '2026-07-05', 'Ksach Kandal', 11.7467539::float8, 105.0098556::float8, 11.73253::float8, 104.993761::float8, 'Khsach Kandal, Kandal Province'),
    ('cms69ycem002i04l1fe6alb3d', DATE '2026-09-13', 'Oudong', 11.8180738::float8, 104.7422242::float8, 11.798765::float8, 104.764921::float8, 'Udong, Kampong Speu Province'),
    -- riyadh-h3: the link's point, which is the kennel's usual Al Waseel spot
    ('cmqucvtbl000finhn1ow06pwx', DATE '2025-07-11', 'Al Waseel Area', 24.733028::float8, 46.296028::float8, 24.843246::float8, 46.385198::float8, NULL::text),
    -- riyadh-h3: put back: 20261214180000 moved it to a link left over from an Ammariyah run
    ('cmqucvz3i001hinhn9od8rvbz', DATE '2025-11-21', 'Al Waseel Area', 24.735667::float8, 46.331389::float8, 24.84325::float8, 46.3851944::float8, NULL::text),
    -- s2h3: the link's point
    ('cmqe6pq51006xvghnud1imylk', DATE '2025-12-28', 'TalingChan, Ratchapruek Road', 13.9254976::float8, 100.4529134::float8, 13.772423::float8, 100.443815::float8, 'Bang Ramat, Bangkok'),
    -- sdh3: the link's point
    ('cmrci73ky002k04jw35mprez8', DATE '2026-07-26', 'Balboa Park, Morley field between Archery Range and Baseball fields', 32.7341479::float8, -117.144553::float8, 32.737287::float8, -117.137919::float8, 'San Diego, CA'),
    -- sh3-kr: the link's point
    ('cmqi5slux001ixghnt8nk4m5w', DATE '2019-04-13', '(Gyeongbokkung Station Exit 3 on Orange Line 3; go straight ahead for 15 mins and turn left up Jahamunro 33 Gil)', 37.5790186::float8, 126.9713009::float8, 37.58553::float8, 126.966066::float8, 'Jahamun-ro 33-gil, Seoul'),
    ('cmqi5sosd0026xghnv6brxzf7', DATE '2019-06-29', 'Wall of Whines - Anguk Station', 37.576556::float8, 126.985472::float8, 37.589528::float8, 126.991428::float8, 'Myeongnyun 3(sam)-ga, Seoul'),
    ('cmqi5sxo9003wxghn06irqyyz', DATE '2020-02-01', 'Namtaeryeong Station Exit 2 (Double Pagoda)', 37.540597::float8, 126.971171::float8, 37.456571::float8, 126.990082::float8, 'Gwacheon-daero, Gyeonggi-do'),
    ('cmqi5u5vm00d9xghn1hjhnwvo', DATE '2023-09-30', 'Yangpyeong Station, Exit 1', 37.525606::float8, 126.886191::float8, 37.4921::float8, 127.48987::float8, 'Yeokjeon-gil, Gyeonggi-do'),
    -- sh3-kr: no link: was at Namyeong station; now where the kennel's other runs from this exit are pinned
    ('cmqjmrjer002304lek8v3g3n4', DATE '2026-07-18', 'Namtaeryeong Station, Line 4, Exit 2', 37.540597::float8, 126.971171::float8, 37.464237::float8, 126.989097::float8, 'Gwacheon-daero, Seoul'),
    -- taipei-h3: the link's point
    ('cmwgps71e000r08kzk1rjgqcr', DATE '2026-12-12', '土城 Tucheng', 24.968371::float8, 121.438034::float8, 24.977519::float8, 121.447342::float8, 'New Taipei, New Taipei City')
) AS v(id, run_date, venue, old_lat, old_lng, lat, lng, city)
WHERE e.id = v.id
  AND e.date::date = v.run_date
  AND e."locationName" IS NOT DISTINCT FROM v.venue
  AND abs(e.latitude - v.old_lat) < 0.00001
  AND abs(e.longitude - v.old_lng) < 0.00001;

-- 3. Name the bar the ah3-hi post and its link give; the venue was its first plan (1 row)
UPDATE "Event" e
SET "locationName" = 'Beer Lab Beretania',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE e.id = 'cmn938l5j008r04l8i0d698at'
  AND e.date::date = DATE '2026-09-23'
  AND e."locationName" = 'Dixie Grill BBQ & Crab Shack, 99-016 Kamehameha Hwy, Aiea, HI 96701, USA';

-- 4. Replace that run's link with the one from the kennel's 27 June 2025 run of the same name (1 row)
UPDATE "Event" e
SET "locationAddress" = 'https://www.google.com/maps/place/24%C2%B050''35.7%22N+46%C2%B023''06.7%22E/@24.8432466,46.3814048,1493m/data=!3m1!1e3!4m4!3m3!8m2!3d24.843246!4d46.385198?entry=ttu&g_ep=EgoyMDI1MDYyMi4wIKXMDSoASAFQAw%3D%3D',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE e.id = 'cmqucvz3i001hinhn9od8rvbz'
  AND e.date::date = DATE '2025-11-21'
  AND e."locationAddress" = 'https://www.google.com/maps/place/24%C2%B044''08.4%22N+46%C2%B019''53.0%22E/@24.7348263,46.3318031,464m/data=!3m1!1e3!4m10!1m5!3m4!2zMjTCsDUwJzM1LjciTiA0NsKwMjMnMDYuNyJF!8m2!3d24.84325!4d46.3851944!3m3!8m2!3d24.735662!4d46.33139?entry=ttu&g_ep=EgoyMDI1MDYyMy4yIKXMDSoASAFQAw%3D%3D';

COMMIT;
