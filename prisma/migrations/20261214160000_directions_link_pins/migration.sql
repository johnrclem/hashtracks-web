-- Move 40 run pins to the destination of the run's own Google directions link.
--
-- Until #3607, merge read the centre of the map view of a directions link, not its destination, so
-- these pins sat 0.5 to 49 km away. #3607 fixed the reading, but a pin is only read again when the
-- run's source row changes, so past runs keep the old one.
--
-- Each new pin is the point #3607 reads from the stored link. For 35 of the 40, geocoding the venue
-- text gives the same place to within 20 m. The other five were checked against the link's address
-- or coordinates. Five town labels that belonged to the old pin change too. An empty town stays
-- empty, because those venues already carry their address.
--
-- DATA-ONLY. Each row is guarded on its date, venue name and old pin, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Event" e
SET latitude = v.lat, longitude = v.lng, "locationCity" = v.city,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    -- cfh3
    ('cmncm9j0j000d04jo3lpyr3bf', DATE '2026-05-30', 'The Rusty Nail', 34.2253011::float8, -77.8710279::float8, 34.2187794::float8, -77.941497::float8, 'Wilmington, NC'),
    ('cmncm9j6h000p04jo37wx3vnj', DATE '2026-08-22', 'The Good Lie', 34.2253011::float8, -77.8710279::float8, 34.2285397::float8, -77.9408382::float8, 'Wilmington, NC'),
    ('cmncm9j8g000v04jo136uxf85', DATE '2026-09-19', 'The Lazy Pirate in Carolina Beach, NC', 34.2253011::float8, -77.8710279::float8, 34.0397457::float8, -77.8953173::float8, 'Carolina Beach, NC'),
    -- lil
    ('cmmjzz1sr004d04l171jlr18y', DATE '2024-07-06', 'Shooters Tiki Bar', 40.669225::float8, -73.5927997::float8, 40.6692627::float8, -73.5105156::float8, 'Wantagh, NY'),
    ('cmmjzyzaw002k04l1tes21956', DATE '2024-09-28', 'James Joyce 49 S Ocean Ave, Patchogue, NY', 40.7647886::float8, -73.0969386::float8, 40.7647939::float8, -73.0146435::float8, NULL::text),
    -- nych3
    ('cmmjzyz25002e04l14sza0qfl', DATE '2024-10-02', 'Peculiar Pub', 40.7282508::float8, -74.0815497::float8, 40.7282832::float8, -73.9991462::float8, 'Manhattan, NY'),
    -- qbk
    ('cmmk00zyy01ms04l10dyttf9b', DATE '2017-06-23', 'Sunswick 35/35, 35-02 35th St, Astoria, NY 11106', 40.7565474::float8, -73.9955794::float8, 40.7565686::float8, -73.9255395::float8, NULL::text),
    -- rih3
    ('cmn4wpik6000204l1yndn383l', DATE '2026-03-23', 'dog park at Melville Park', 41.5843389::float8, -71.2781693::float8, 41.5884004::float8, -71.2748959::float8, 'Portsmouth, RI'),
    -- riyadh-h3
    ('cmqucvtjv000hinhny0ohmy0d', DATE '2025-07-18', 'Al Mahdiah', 24.6568046::float8, 46.4657447::float8, 24.656794::float8, 46.4707292::float8, 'Riyadh, Riyadh Province'),
    -- stlh3
    ('cmnfgk1yg000l04iim8layxkk', DATE '2026-01-25', 'Twin Rivers Church, 10575 Tesson Ferry Rd, St. Louis, MO 63123', 38.5611964::float8, -90.395561::float8, 38.5326936::float8, -90.3413804::float8, NULL::text),
    ('cmnfgk1qp000j04ii3xt35v3b', DATE '2026-02-02', '47 Marshall Rd, Valley Park, MO 63088', 38.5653126::float8, -90.5088141::float8, 38.5485551::float8, -90.4922706::float8, NULL::text),
    ('cmnfgk1bu000f04iix08cw7xg', DATE '2026-02-15', 'Dupo Community Park, IL 62239', 38.5466339::float8, -90.3815874::float8, 38.5168665::float8, -90.204735::float8, 'Dupo, IL'),
    ('cmnfgk14z000d04ii2mu0nct4', DATE '2026-02-22', 'Fremont Park, 2800 Wisconsin Ave, St. Louis, MO 63118', 38.597612::float8, -90.4549043::float8, 38.601354::float8, -90.21881::float8, NULL::text),
    ('cmnfgk0y0000b04iieg0s6oyn', DATE '2026-03-01', 'Lydia D. Buder Park South, 215 Valley Park Rd, Valley Park, MO 63088', 38.5642423::float8, -90.4687405::float8, 38.538002::float8, -90.488747::float8, NULL::text),
    ('cmnfgk0fc000704iinb1uf1ma', DATE '2026-03-15', 'Best Western Kirkwood Inn, 1200 S Kirkwood Rd, St. Louis, MO 63122', 38.5755773::float8, -90.4234263::float8, 38.5628699::float8, -90.4059831::float8, 'Kirkwood, MO'),
    ('cmnjqvkit000304iefxp9e9ic', DATE '2026-04-05', 'Lafayette Park, 2023 Lafayette Ave, St. Louis, MO 63104', 38.606167::float8, -90.4519102::float8, 38.6158771::float8, -90.2160143::float8, NULL::text),
    ('cmnsbioro000204lc4hyuwarv', DATE '2026-04-12', 'Koch Park Pavilion #2, Florissant, MO 63031', 38.7006182::float8, -90.5555151::float8, 38.8095665::float8, -90.3639661::float8, NULL::text),
    ('cmoeetjzu004w04jp9rqfw0j9', DATE '2026-04-26', '63 Grasso Plaza, Affton, MO 63123', 38.5710126::float8, -90.3710358::float8, 38.5517042::float8, -90.3350518::float8, NULL::text),
    ('cmolk0v98000204jvjbhmi4yi', DATE '2026-05-03', 'Tilles Park, 9551 Litzsinger Rd, St. Louis, MO 63124', 38.6058082::float8, -90.3845408::float8, 38.6208212::float8, -90.3650271::float8, NULL::text),
    ('cmpif5bk2003r04le1xpft4h6', DATE '2026-05-24', 'Chouteau Park, Chouteau Ave, St. Louis, MO 63110', 38.5999634::float8, -90.3654215::float8, 38.6301393::float8, -90.2567791::float8, NULL::text),
    ('cmpqzsgz4003c04l7p5c17u7e', DATE '2026-05-31', 'Christy Park, St. Louis, MO 63116', 38.6062537::float8, -90.3974605::float8, 38.5825743::float8, -90.2770782::float8, NULL::text),
    ('cmq2fba8i002004jv2g8gispc', DATE '2026-06-07', 'Worlds Largest Catsup Bottle, 800 S Morrison Ave, Collinsville, IL 62234', 38.575623::float8, -90.5342001::float8, 38.6629213::float8, -89.9823174::float8, NULL::text),
    ('cmq9kii3g000v04kw6una9keg', DATE '2026-06-14', '1143 Macklind Ave, St. Louis, MO 63110', 38.6062537::float8, -90.4024345::float8, 38.6271014::float8, -90.2755703::float8, NULL::text),
    ('cmrf8u2i4003204k3k4621nh0', DATE '2026-07-12', 'Tower Grove Park Tennis Center, 4360 Northwest Dr, St. Louis, MO 63110', 38.5994529::float8, -90.3929734::float8, 38.6079103::float8, -90.259767::float8, NULL::text),
    ('cmrs3sr45002u04lc6hzbp0tl', DATE '2026-07-19', 'Buder Park, 2829 Rutger St, St. Louis, MO 63104', 38.6044995::float8, -90.3754259::float8, 38.6212544::float8, -90.2249898::float8, NULL::text),
    ('cmsc3ypmb003204jmmwy8nmz5', DATE '2026-08-02', 'Lindell Bank, 6900 Clayton Ave, St. Louis, MO 63139', 38.6060111::float8, -90.3761567::float8, 38.6322003::float8, -90.3044105::float8, NULL::text),
    ('cmsj95z8e000j04l7p87lv7w6', DATE '2026-08-09', 'Hanley Park, 610 Hanley Industrial Ct, Brentwood, MO 63144', 38.5999634::float8, -90.3654215::float8, 38.6217248::float8, -90.3420188::float8, NULL::text),
    ('cmsuoou4s001204l5tn7lyydx', DATE '2026-08-16', 'St. Louis Community College - Meramec, 11333 Big Bend Rd, Kirkwood, MO 63122', 38.5789262::float8, -90.4302637::float8, 38.5687591::float8, -90.4206356::float8, 'Kirkwood, MO'),
    ('cmtd9evy2000z04jipr48ivx4', DATE '2026-08-30', 'Love Park, 2239 Mason Ln, Manchester, MO 63021', 38.5774445::float8, -90.5004945::float8, 38.591534::float8, -90.478616::float8, 'Manchester, MO'),
    ('cmtq4dn92002r04l7wajmlrsu', DATE '2026-09-06', 'Shaw Park Tennis Center, 231 S Brentwood Blvd, Clayton, MO 63105', 38.6189136::float8, -90.3949987::float8, 38.646707::float8, -90.34299::float8, NULL::text),
    ('cmu2zc5zl001q04l955upx4ls', DATE '2026-09-13', 'Dr. Henry Givens Jr. Elementary School, 701 N Rock Hill Rd, St. Louis, MO 63119', 38.5977351::float8, -90.3731759::float8, 38.6043981::float8, -90.3658415::float8, NULL::text),
    ('cmu79nuhe002k04l7j7nsoj70', DATE '2026-09-20', 'Francis R. Slay Park, 3100 McCausland Ave, St. Louis, MO 63143', 38.5967007::float8, -90.377258::float8, 38.6096326::float8, -90.3104465::float8, NULL::text),
    ('cmuh9qrab007004l4lq6b3kjc', DATE '2026-09-27', 'Willmore Park, 7200 Hampton Ave, St. Louis, MO 63109', 38.5818737::float8, -90.3516746::float8, 38.5733606::float8, -90.3039214::float8, NULL::text),
    ('cmuu4ph89002m04l4rr2u5vz6', DATE '2026-10-11', 'Bud Weil Memorial Park, 990 Gregory Ln, Fenton, MO 63026', 38.5530052::float8, -90.4921043::float8, 38.5215651::float8, -90.4520058::float8, NULL::text),
    ('cmve4vcio001404jmueot2npp', DATE '2026-10-25', 'Compton Hill Water Tower, 1700-1898 S Grand Blvd, St. Louis, MO 63104', 38.597325::float8, -90.3905261::float8, 38.6150228::float8, -90.2389402::float8, NULL::text),
    ('cmvo4yb0k000z04ijy56i3pgm', DATE '2026-11-01', 'Forest 44 Conservation Area, 653 Hillsboro Rd, High Ridge, MO 63049', 38.5602407::float8, -90.5177244::float8, 38.5291117::float8, -90.5131568::float8, NULL::text),
    ('cmvy51btw001c04jjgtn133dq', DATE '2026-11-08', '1362 S Main St, St Charles, MO 63303', 38.6608163::float8, -90.5772825::float8, 38.7669536::float8, -90.4899564::float8, NULL::text),
    ('cmwh0fczn004408l3m3soijab', DATE '2026-11-15', 'Heman Park, 7200 Olive Blvd, University City, MO 63130', 38.6370568::float8, -90.3773918::float8, 38.66701::float8, -90.320209::float8, NULL::text),
    ('cmx9l8u6p002j08l0g49qwf1b', DATE '2026-12-06', NULL::text, 38.6322581::float8, -90.390739::float8, 38.6733962::float8, -90.3562148::float8, 'University City, MO'),
    ('cmxi5vxt0000c08l8f2rq5knu', DATE '2026-12-13', '1438 Hawkins Meadow Dr, Fenton, MO 63026', 38.5453013::float8, -90.5099422::float8, 38.5038132::float8, -90.487374::float8, NULL::text)
) AS v(id, run_date, venue, old_lat, old_lng, lat, lng, city)
WHERE e.id = v.id
  AND e.date::date = v.run_date
  AND e."locationName" IS NOT DISTINCT FROM v.venue
  AND abs(e.latitude - v.old_lat) < 0.00001
  AND abs(e.longitude - v.old_lng) < 0.00001;

COMMIT;
