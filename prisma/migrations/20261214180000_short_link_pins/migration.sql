-- Correct 36 past run pins that disagree with the run's own map link.
--
-- All 75 runs pinned over 2 km from their short map link were reviewed by hand. 43 stay: their
-- link is a bus stop, an early start or another place. 32 are wrong and move here. Most were pinned
-- from a venue name alone, or from the map view of a link. Each row's note says where the new pin
-- comes from.
--
-- Four more (brh3, riyadh-h3) have a link named with exact coordinates, but were pinned at its map
-- view.
--
-- Part 1 also replaces the town labels that belonged to an old pin. An empty town stays empty. Part 2
-- replaces one stored link to another city's park with the link the source posted later.
--
-- DATA-ONLY. Each row is guarded on its date, venue name and old pin (part 2: date and old link), so
-- a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Move (36 rows)
UPDATE "Event" e
SET latitude = v.lat, longitude = v.lng, "locationCity" = v.city,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    -- brh3: the coordinates in the link's name; the old pin is its map view
    ('cmmjzzvgv00pu04l1grjnenpl', DATE '2021-07-26', 'Parade Ground', 40.6602037::float8, -73.9689558::float8, 40.651556::float8, -73.969::float8, NULL::text),
    -- cch3: the post's updated start: Dewees Park
    ('cmoixm3ll000404l5fg1ifjfb', DATE '2026-06-20', 'Baltimore, MD', 39.2905023::float8, -76.6104072::float8, 39.358225499999996::float8, -76.6048349::float8, 'Baltimore, MD'),
    -- cch3: the post's start: Old Line Spirits, 200 S Janney St
    ('cmt8z0cl3000704l55khmov3b', DATE '2026-11-21', 'Baltimore, MD', 39.2905023::float8, -76.6104072::float8, 39.2904122::float8, -76.5609341::float8, 'Baltimore, MD'),
    -- dh3: looking up the venue text gives the link's point
    ('cmn4qv7t4004204juf9gh4ock', DATE '2024-12-26', 'Ryan''s, Sandymount Green', 53.3410433::float8, -6.2607143::float8, 53.3323612::float8, -6.2153054::float8, 'Dublin'),
    -- dh3-ae: same link as the 2026-05-31 run, which is pinned there; the current pin is the Qudra Lake run's
    ('cmu4etvtg003004i6wyee2lcv', DATE '2026-10-04', 'Al Qudra Desert Camp Spot', 24.85846::float8, 55.37208::float8, 24.985394::float8, 55.346404::float8, 'Al Yalayis 3, Dubai'),
    -- h7: the Christuskirche address
    ('cmpv8pvr6000z3mhnvh8dlh1o', DATE '2022-05-01', 'in front of Christuskirche Church, just outside U-Bahn Station Wandsbeck Markt (U-Bahn line U1)', 53.58772279999999::float8, 10.0924149::float8, 53.5727046::float8, 10.0709568::float8, 'Wandsbek, HH'),
    -- h7: a green 100 m from Altona town hall
    ('cmpv8q223001f3mhn9xwf404l', DATE '2022-09-04', 'Rathaus Altona (Too many Public transport options to list them all here. Do your own research)', 53.57915999999999::float8, 9.8745558::float8, 53.5471753::float8, 9.9341891::float8, 'Ottensen, HH'),
    -- humpin-sd: looking up the venue text gives the link's point
    ('cmn1x573b004u04l4gnit142l', DATE '2025-06-08', '1521 Washington Place, San Diego, CA 92103', 32.8891836::float8, -117.3111218::float8, 32.749058::float8, -117.1775418::float8, NULL::text),
    -- i-love-monday: looking up the venue text gives the link's point
    ('cmn4qv9ww004h04jum22d2zhd', DATE '2024-11-04', 'The Strand, Fairview', 53.3632484::float8, -6.3173102::float8, 53.3632484::float8, -6.2356674::float8, 'Dublin'),
    -- madrid-h3: the coordinates in the link's name; the 2026-05-17 run has the same GPS
    ('cmq46qfoo0005gzhncybv0e2b', DATE '2016-04-17', 'Rat access-friendly run site near Torrelaguna', 40.8275222::float8, -3.5395265::float8, 40.837417::float8, -3.540778::float8, 'Torrelaguna, MD'),
    -- madrid-h3: Canillejas metro; the current pin is the GPS of the run two days before
    ('cmq46qi3c000fgzhn4m72uh07', DATE '2017-10-31', 'Canillejas', 40.309767::float8, -3.742473::float8, 40.450481::float8, -3.6085752::float8, 'Hortaleza, MD'),
    -- nch3-sd: the trailhead the link names; the current pin is the link's map view
    ('cmn1x5rxc00a404l4gbehobxy', DATE '2025-10-04', '______', 32.7865176::float8, -117.1476743::float8, 32.8014297::float8, -117.1291477::float8, 'San Diego, CA'),
    -- nswhhh: the sheet and site gave The Canopy, Lane Cove, until a closing notice replaced it after the run
    ('cmpwzga4p000wxthngeqx1xbt', DATE '2026-09-21', 'After 22 years the club had its last run on Monday 21 Sept 2026', -33.84115::float8, 151.20741::float8, -33.8136796::float8, 151.1691448::float8, 'Lane Cove, NSW'),
    -- nth3-tw: the temple in the venue text, which is the link's first stop, not its end
    ('cmqe1io2j003fjohn8jsyupfc', DATE '2014-03-16', '桃園市 蘆竹區 山 腳 雷藏寺(黃帝廟)', 25.0731136::float8, 121.2853681::float8, 25.09005::float8, 121.294769::float8, 'Taoyuan, Taoyuan City'),
    -- nth3-tw: the school in Gongliao the link ends at; the current pin is its map view
    ('cmqe1jv350079john0nxfqyiz', DATE '2015-07-12', '貢寮', 25.0351084::float8, 121.7537796::float8, 24.986056::float8, 121.88719::float8, NULL::text),
    -- nth3-tw: the link ends at a temple of the venue's name
    ('cmqe1k116007hjohn1ewscv6w', DATE '2015-08-09', '坪林 福德宮', 24.9207611::float8, 121.7423434::float8, 24.9325556::float8, 121.6966938::float8, NULL::text),
    -- nth3-tw: the link's end in Tamsui; the current pin is the district centre
    ('cmqe1la0b00b3johno382h0ni', DATE '2016-11-06', '淡水', 25.1719805::float8, 121.4433706::float8, 25.2089028::float8, 121.4492921::float8, 'New Taipei, New Taipei City'),
    -- nth3-tw: the link's end in Shimen; the current pin is the district centre
    ('cmqe1lupi00cjjohn8yvfvfdg', DATE '2017-05-07', '石門', 25.2908277::float8, 121.5671383::float8, 25.2891989::float8, 121.5379721::float8, NULL::text),
    -- nth3-tw: looking up the temple gives the link's end
    ('cmqe1mgoe00dnjohnckk46yca', DATE '2017-09-24', '坪林 直潭福德宮', 24.9350844::float8, 121.7107613::float8, 24.9351144::float8, 121.6588899::float8, NULL::text),
    -- nth3-tw: exact coordinates in the link, 1.5 km from the school the post names as the nearest bus stop
    ('cmqe1xx9p004o04jpctw6lp53', DATE '2026-11-08', 'No. 141, Chajiao, Sanxia Dist., New Taipei City 237128, Taiwan (R.O.C.)', 24.9358605::float8, 121.3744903::float8, 24.8758889::float8, 121.4144444::float8, 'New Taipei, New Taipei City'),
    -- nych3: looking up the venue text gives the link's point
    ('cmmjzz3d8005l04l11vuca6uo', DATE '2024-05-01', 'White Horse Tavern (FiDi), 25 Bridge St. MAP', 40.7037983::float8, -74.0614031::float8, 40.703806::float8, -74.012371::float8, 'Manhattan, NY'),
    -- nych3: the link names the Financial District tavern; the current pin is the map view
    ('cmmjzyzyj003504l10hdjeylo', DATE '2024-09-04', 'White Horse Tavern', 40.703806::float8, -74.1648063::float8, 40.703806::float8, -74.012371::float8, 'Manhattan, NY'),
    -- nych3: looking up the venue text gives the link's point
    ('cmlk1092c000z04lahmxjj2yx', DATE '2025-07-03', 'Picante Mexican Restaurant, 3424 Broadway (btwn 139 and 140)', 40.7138813::float8, -74.1962711::float8, 40.8227373::float8, -73.9528331::float8, 'Manhattan, NY'),
    -- nych3: looking up the venue text gives the link's point
    ('cmlk108r3000804laqnklcm3r', DATE '2025-08-06', 'Dive Bar LIC, 33-10 36th Ave, Long Island City, NY 11106', 40.7555229::float8, -73.9608547::float8, 40.7555229::float8, -73.9278957::float8, NULL::text),
    -- nych3: looking up the venue text gives the link's point
    ('cmlel8zmz0003ham9pop1h7ak', DATE '2026-02-04', 'White Horse Tavern FiDi, 25 Bridge St, NYC', 40.7038061::float8, -74.0371227::float8, 40.703806::float8, -74.012371::float8, 'Manhattan, NY'),
    -- phnom-penh-h3: looking up the venue text gives the link's point
    ('cmwkvtbdc000l07jzbrxfqlgm', DATE '2026-12-13', 'near Win Win Memorial)', 11.6257043::float8, 104.8116643::float8, 11.6786545::float8, 104.8853112::float8, 'Phnom Penh, Phnom Penh'),
    -- qbk: looking up the venue text gives the link's point
    ('cmljgcom7000t04kwswum2gjd', DATE '2025-10-04', 'The Cottage Restaurant Bar, 108-07 72nd Ave, Forest Hills, NY', 40.6677398::float8, -74.0017808::float8, 40.7196531::float8, -73.8425791::float8, NULL::text),
    -- riyadh-h3: the coordinates in the link's name; the old pin is its map view
    ('cmqucvt35000dinhnkdcrxmvs', DATE '2025-07-04', 'Ammairyah', 24.84325::float8, 46.385194::float8, 24.735667::float8, 46.331389::float8, NULL::text),
    -- riyadh-h3: the coordinates in the link's name; the old pin is its map view
    ('cmqucvz3i001hinhn9od8rvbz', DATE '2025-11-21', 'Al Waseel Area', 24.84325::float8, 46.3851944::float8, 24.735667::float8, 46.331389::float8, NULL::text),
    -- riyadh-h3: the coordinates in the link's name; the old pin is its map view
    ('cmqucw1zk0023inhn9sw0kojg', DATE '2026-02-06', 'Ammairyah', 24.7326389::float8, 46.3637778::float8, 24.729417::float8, 46.362333::float8, NULL::text),
    -- s2h3: the link's point is in Bang Krachao, as the venue says
    ('cmqe6j0uy001rvghnog73pird', DATE '2022-01-09', 'Petchahueng Soi 49, Bang Krajao', 13.7516739::float8, 100.5464848::float8, 13.6932315::float8, 100.5751418::float8, 'Bang Kachao, จ.สมุทรปราการ'),
    -- s2h3: the restaurant the link names, in Bang Khun Thian
    ('cmqe6kirc002rvghn44cvgux0', DATE '2022-09-25', 'OTW to Bang Khun Thian', 13.6332215::float8, 100.4267474::float8, 13.5838562::float8, 100.4287129::float8, 'Tha Kham, Bangkok'),
    -- s2h3: looking up the venue text gives the link's point
    ('cmqe6noo40055vghn5eq2lwte', DATE '2024-08-25', 'Wat Bang Kradi, Ranahan Krua Hong Blue Canal House', 13.7112933::float8, 101.3743122::float8, 13.5988264::float8, 100.4066716::float8, 'Samae Dam, Bangkok'),
    -- s2h3: the restaurant the link names; the venue text is only a road
    ('cmnw4oz8d000i04jihbj75ts3', DATE '2026-08-09', 'Nonthaburi, Nakon In Road', 13.8381692::float8, 100.5073467::float8, 13.8233626::float8, 100.479566::float8, 'Bang Krang, จ.นนทบุรี'),
    -- shith3: the animal hospital's Centreville address; the current pin is the map view
    ('cmlrhx6my001404jpe3h8vdj7', DATE '2025-07-01', 'Caring Hands Animal Hospital', 38.8526303::float8, -77.594837::float8, 38.8526303::float8, -77.4506414::float8, 'Centreville, VA'),
    -- wrong-way: the post's address, 9901 N 7th Ave; the pin and the link are both wrong
    ('cmumqx7b3015d04jma9mjx5rk', DATE '2026-10-31', 'Mountain View Park', 33.571829::float8, -111.8963255::float8, 33.577257::float8, -112.081498::float8, 'Phoenix, AZ')
) AS v(id, run_date, venue, old_lat, old_lng, lat, lng, city)
WHERE e.id = v.id
  AND e.date::date = v.run_date
  AND e."locationName" IS NOT DISTINCT FROM v.venue
  AND abs(e.latitude - v.old_lat) < 0.00001
  AND abs(e.longitude - v.old_lng) < 0.00001;

-- 2. Replace the Wrong Way run's link, which goes to a park in Glendale (1 row)
UPDATE "Event" e
SET "locationAddress" = v.new_link,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    ('cmumqx7b3015d04jma9mjx5rk', DATE '2026-10-31', 'https://maps.app.goo.gl/vSCRkR2ewvt7HPWN9?g_st=ic(It’s',
     'https://www.google.com/maps/search/?api=1&query=Mountain%20View%20Park%2C%209901%207th%20Ave%2C%20Phoenix%2C%20AZ%2C%20United%20States')
) AS v(id, run_date, old_link, new_link)
WHERE e.id = v.id
  AND e.date::date = v.run_date
  AND e."locationAddress" = v.old_link;

COMMIT;
