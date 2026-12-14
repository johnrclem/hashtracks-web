-- Correct 295 run pins that sat in the wrong town, state or country, at 66 kennels.
--
-- Most came from geocoding a short venue name that also exists elsewhere ("Winchester" for a West
-- Virginia kennel went to England). The rest came from the source, such as Meetup's 0,0 and its
-- "Online event" point in Tuvalu.
--
-- Part 1 moves 252 pins to the place given by the run's own address, post, map link or event page, or
-- by another run of the same kennel at the same venue. Where only a town or postcode is known, the pin
-- is the centre of it. Part 2 clears 43 pins: online runs, and runs whose place isn't certain. Part 3
-- removes two stored map links that hold the same wrong point. Venue text is left as it is, and the
-- town stays empty where merge leaves it empty (Harrier Central runs, for one).
--
-- DATA-ONLY. Each row is guarded on its date, venue name and old pin (part 3: date and old link), so a
-- re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Move (252 rows)
UPDATE "Event" e
SET latitude = v.lat, longitude = v.lng, "locationCity" = v.city,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    -- a3h: the post's GPS for the meeting point (was 40.4, -3.9)
    ('cmw49ys9k0084xhhnasadj2st', DATE '2022-07-25', '37 Calle Transversal 7, Pozuelo de Alarcón, 28223, España', 40.43749::float8, -3.85089::float8, 37.16624722222222::float8, -7.907283333333334::float8, NULL::text),
    -- a3h: the GPS in its own venue text (was -32.9, 151.7)
    ('cmw49zakx00dqxhhn5vr9h25b', DATE '2024-08-05', NULL::text, -32.90159656211025::float8, 151.7095283625115::float8, 37.09625669653151::float8, -8.386421445524757::float8, NULL::text),
    -- ah3-hi: the post's map link, Hawaii Kai (was Kihei, HI)
    ('cmoxa2ue4014nvfhn5hxa4l7d', DATE '2017-12-09', 'Kalama Village Center', 20.7318829::float8, -156.4518948::float8, 21.2972805::float8, -157.6727571::float8, 'Honolulu, HI'),
    -- ah3-hi: same park as H5's 2016 run, whose post links it in Kaneohe (was Kaumakani, HI)
    ('cmq9sg6s300gs97hn4h1ei2lg', DATE '2014-02-22', 'Kaluapuhi Neighborhood park', 21.9286111::float8, -159.6455556::float8, 21.402657::float8, -157.786337::float8, 'Kaneohe, HI'),
    -- ah3-hi: the post's map link, Niu Valley (was Kula, HI)
    ('cmoxaatte02ndvfhn3fmpqwjw', DATE '2023-01-28', 'Kulepeamoa Loop trailhead', 20.7008333::float8, -156.2852778::float8, 21.2902839::float8, -157.7400971::float8, 'Honolulu, HI'),
    -- ah3-hi: the posts link the Kaka'ako brewpub (was Wailea-Makena, HI)
    ('cmoxa6v5001w3vfhnu2on44j0', DATE '2019-12-11', 'Waikiki Brewing Company', 20.6869202::float8, -156.4411568::float8, 21.2992295::float8, -157.8559881::float8, 'Honolulu, HI'),
    ('cmoxa76im01y3vfhnb0w2d6eq', DATE '2020-02-12', 'Waikiki Brewing Company', 20.6869202::float8, -156.4411568::float8, 21.2992295::float8, -157.8559881::float8, 'Honolulu, HI'),
    ('cmoxa77pl01ybvfhn1q3fnenz', DATE '2020-02-19', 'Waikiki Brewing Company', 20.6869202::float8, -156.4411568::float8, 21.2992295::float8, -157.8559881::float8, 'Honolulu, HI'),
    ('cmoxa797n01ylvfhnm20zerid', DATE '2020-02-26', 'Waikiki Brewing Company', 20.6869202::float8, -156.4411568::float8, 21.2992295::float8, -157.8559881::float8, 'Honolulu, HI'),
    ('cmoxa7adu01ytvfhn156i8asr', DATE '2020-03-04', 'Waikiki Brewing Company', 20.6869202::float8, -156.4411568::float8, 21.2992295::float8, -157.8559881::float8, 'Honolulu, HI'),
    ('cmoxa7ck801z7vfhn87bvqfwk', DATE '2020-03-11', 'Waikiki Brewing Company', 20.6869202::float8, -156.4411568::float8, 21.2992295::float8, -157.8559881::float8, 'Honolulu, HI'),
    ('cmoxa7m460211vfhnvn6vknia', DATE '2020-05-06', 'Waikiki Brewing Company', 20.6869202::float8, -156.4411568::float8, 21.2992295::float8, -157.8559881::float8, 'Honolulu, HI'),
    ('cmoxa7ne8021bvfhnsmmmg74n', DATE '2020-05-13', 'Waikiki Brewing Company', 20.6869202::float8, -156.4411568::float8, 21.2992295::float8, -157.8559881::float8, 'Honolulu, HI'),
    ('cmoxa7oig021jvfhnzavupkl8', DATE '2020-05-20', 'Waikiki Brewing Company', 20.6869202::float8, -156.4411568::float8, 21.2992295::float8, -157.8559881::float8, 'Honolulu, HI'),
    ('cmoxa7plh021rvfhn0it1qurj', DATE '2020-05-27', 'Waikiki Brewing Company', 20.6869202::float8, -156.4411568::float8, 21.2992295::float8, -157.8559881::float8, 'Honolulu, HI'),
    ('cmoxa7qgo021zvfhnfd9c395o', DATE '2020-06-03', 'Waikiki Brewing Company', 20.6869202::float8, -156.4411568::float8, 21.2992295::float8, -157.8559881::float8, 'Honolulu, HI'),
    ('cmoxa7rtq0229vfhn7141uobb', DATE '2020-06-10', 'Waikiki Brewing Company', 20.6869202::float8, -156.4411568::float8, 21.2992295::float8, -157.8559881::float8, 'Honolulu, HI'),
    ('cmoxa7t27022jvfhn5h5roaqb', DATE '2020-06-17', 'Waikiki Brewing Company', 20.6869202::float8, -156.4411568::float8, 21.2992295::float8, -157.8559881::float8, 'Honolulu, HI'),
    -- beantown: the map link in the venue text, Boston Common (was Indianapolis, IN)
    ('cmmhwwcvh00uk04jx34mhywxp', DATE '2022-05-01', 'Soldiers and Sailors Monument https://goo.gl/maps/FUQkRwkXcDKCcoQJ9', 39.7685459::float8, -86.1580437::float8, 42.3554589::float8, -71.0664019::float8, 'Boston, MA'),
    -- bh3: the post says Williamsville (was North York, ON)
    ('cmmsfi94a00qe04jtlstfzsou', DATE '2025-12-05', 'Glen Park', 43.7069987::float8, -79.4532114::float8, 42.96441249999999::float8, -78.744964::float8, 'Williamsville, NY'),
    -- bmh3-bkk: Pratunam is in central Bangkok (was Song Phi Nong, จ. เพชรบุรี)
    ('cmq1as4lc01b52khn8y1cqkgn', DATE '2019-03-04', 'Pratunam, Petchaburi Soi 32', 12.9035085::float8, 99.634135::float8, 13.749363::float8, 100.5413385::float8, 'Makkasan, Bangkok'),
    -- bobbh3: the park by the Forest Hills T station (was Savannah, GA)
    ('cmmk08pjk03jw04l168p4d0m8', DATE '2017-10-21', 'Forrest hills (park next to the t station)', 32.02172720000001::float8, -81.0751016::float8, 42.3008899::float8, -71.1139038::float8, 'Boston, MA'),
    -- boh3: the post says Dana Park in Cambridge (was Chicopee, MA)
    ('cmmhww5ca00nw04jxl3orux8h', DATE '2021-07-14', 'Dana Park', 42.136779::float8, -72.59961539999999::float8, 42.3614101::float8, -71.1078064::float8, 'Cambridge, MA'),
    -- boh3: the downtown Boston bar, 20+ other runs (was Hong Kong)
    ('cmmk06v4502ao04l13q6bri5q', DATE '2011-01-17', 'Hong Kong (Downtown)', 22.3193039::float8, 114.1693611::float8, 42.3596043::float8, -71.0537999::float8, 'Boston, MA'),
    -- boh3: the post gives Cambridge and Bowdoin streets (was Gen. T. de Leon, NCR)
    ('cmmk0773j02hw04l140btuclu', DATE '2012-04-24', 'Red Hat Cafe', 14.6855299::float8, 120.992621::float8, 42.3609881::float8, -71.06304089999999::float8, 'Boston, MA'),
    -- boh3: the kennel's Davis Square bar (was Sligo, SO)
    ('cmmhwvfld001804jx26zgddon', DATE '2018-02-25', 'Sligo', 54.2722602::float8, -8.476179199999999::float8, 42.39503879999999::float8, -71.1214213::float8, 'Somerville, MA'),
    ('cmmhwwn78013o04jxxbh5wjpz', DATE '2023-05-31', 'Sligo', 54.2722602::float8, -8.476179199999999::float8, 42.39503879999999::float8, -71.1214213::float8, 'Somerville, MA'),
    -- boh3: Stony Brook on the Orange Line (was Stony Brook, NY)
    ('cmmk075gn02gy04l1sgdpm5c9', DATE '2012-03-04', 'Stonybrook T Stop on the orange line. Outdoor pre-lubing in the grassy park', 40.9256538::float8, -73.1409429::float8, 42.3171037::float8, -71.10426600000001::float8, 'Boston, MA'),
    -- boh3: its own street address, South Boston (was Manhattan, NY)
    ('cmmk06n6z025u04l14qamfqd6', DATE '2010-02-21', 'The Cornerstone, 16 West Broadway', 40.7134688::float8, -74.0110509::float8, 42.342882::float8, -71.0567642::float8, 'Boston, MA'),
    -- brh3: its own street corner (was Newport, MN)
    ('cmmk01dya01yx04l13ms81g7d', DATE '2016-05-30', '4th Ave and 9th St', 44.86386599999999::float8, -93.003631::float8, 40.6703452::float8, -73.988642::float8, 'Brooklyn, NY'),
    -- brh3: its own street address (was Lafayette, IN)
    ('cmmk00hka018a04l1fvfh76c7', DATE '2018-10-29', '61 9th Street (exit station, turn left, cross canal, enter parking lot)', 40.3802312::float8, -86.8856114::float8, 40.6743227::float8, -73.9951236::float8, 'Brooklyn, NY'),
    -- brh3: its own street address (was Lafayette, IN)
    ('cmmk00isl019504l1w4y9ueth', DATE '2018-10-01', 'Â Die StammkniepeÂ 710 Fulton Street & Lafayette', 40.4326647::float8, -86.88662540000001::float8, 40.6857681::float8, -73.9735216::float8, 'Brooklyn, NY'),
    -- brh3: its own street address (was Phoenix, AZ)
    ('cmmk0033s00x404l1dm9b90mx', DATE '2019-12-23', 'Blue Agave, 7201 16th Ave', 33.54216890000001::float8, -112.0933256::float8, 40.6178138::float8, -73.9988997::float8, 'Brooklyn, NY'),
    -- brh3: its own street address (was Fitzroy, VIC)
    ('cmmjzzema00dh04l1x4hfukec', DATE '2023-04-17', 'Boat, 175 Smith St', -37.7999885::float8, 144.9840933::float8, 40.6857896::float8, -73.9908875::float8, 'Brooklyn, NY'),
    -- brh3: its own street address (was Fitzroy, VIC)
    ('cmmk01c7601xo04l1hdrsphnw', DATE '2016-07-11', 'Camp- 179 Smith St', -37.8038068::float8, 144.9832286::float8, 40.6856892::float8, -73.99097970000001::float8, 'Brooklyn, NY'),
    -- brh3: its own street address (was Wodonga, VIC)
    ('cmmk00lji01bh04l18yp9812l', DATE '2018-07-09', 'Circa Brewing Company, 141 Lawrence Street', -36.1253722::float8, 146.8928824::float8, 40.69166::float8, -73.986036::float8, 'Brooklyn, NY'),
    -- brh3: Clark St subway station, Brooklyn (was Chicago, IL)
    ('cmmk01he1021f04l1ij99zmfe', DATE '2016-03-14', 'Clark Street 2/3 stop', 41.9472105::float8, -87.6565177::float8, 40.6974658::float8, -73.9930887::float8, 'Brooklyn, NY'),
    -- brh3: the Boathouse in Prospect Park, Brooklyn (was Prospect Park, PA)
    ('cmmjzzdkt00cj04l1hdw4agi1', DATE '2023-05-29', 'In Prospect Park, between the Camperdown Elm and the Boathouse', 39.8878904::float8, -75.3082426::float8, 40.6608215::float8, -73.9652444::float8, 'Brooklyn, NY'),
    ('cmmjzz02k003704l1o2cbf8ae', DATE '2024-09-02', 'In Prospect Park, between the Camperdown Elm and the Boathouse', 39.8878904::float8, -75.3082426::float8, 40.6608215::float8, -73.9652444::float8, 'Brooklyn, NY'),
    ('cmlk109c2001r04la4x9rvyh3', DATE '2025-05-26', 'In Prospect Park, between the Camperdown Elm and the Boathouse', 39.8878904::float8, -75.3082426::float8, 40.6608215::float8, -73.9652444::float8, 'Brooklyn, NY'),
    -- brh3: its own street address (was Oak Creek, WI)
    ('cmmjzznni00k104l17p5x5mwh', DATE '2022-05-21', 'Mama Tried, 787 3rd Ave (corner of 3rd Ave and 27th St)', 42.8796868::float8, -87.9511985::float8, 40.6604776::float8, -74.000841::float8, 'Brooklyn, NY'),
    -- brh3: McCarren Park, Brooklyn (was Boston, MA)
    ('cmmjzzu9f00p004l1zc5zdj1f', DATE '2021-09-06', 'McCarren Park (north end, btwn Bedford and Driggs, in the field across from the comfort station)', 42.3652089::float8, -71.0554946::float8, 40.7210405::float8, -73.95134879999999::float8, 'Brooklyn, NY'),
    -- brh3: its own street corner, Manhattan (was Buffalo, NY)
    ('cmmjzzabi00a004l1nddlhuld', DATE '2023-09-11', 'William Street and Pine Street', 42.88485::float8, -78.86335::float8, 40.7069613::float8, -74.00900370000001::float8, 'Manhattan, NY'),
    ('cmmjzyzu7003104l12rlsk9ik', DATE '2024-09-09', 'William Street and Pine Street', 42.88485::float8, -78.86335::float8, 40.7069613::float8, -74.00900370000001::float8, 'Manhattan, NY'),
    -- cch3: the post's map link, Halethorpe MD (was Willow Grove, PA)
    ('cmofwzjx7003zb6hnm4g3cav1', DATE '2025-08-30', 'Willow Grove Park, street parking', 40.1439985::float8, -75.1157286::float8, 39.244823::float8, -76.66759189999999::float8, 'Arbutus, MD'),
    -- cfh3: the destination in its own directions link (was Franklin, NC)
    ('cmncnzy2z000207i0kt0tnepj', DATE '2026-03-21', 'Smith Creek Park', 35.1797248::float8, -83.410944::float8, 34.2841014::float8, -77.8526401::float8, 'Murrayville, NC'),
    -- cfmh3: the Chicago pub, used by CH3 too (was Surrey, BC)
    ('cmmmitfbl00h404jxp50g233s', DATE '2019-07-17', 'Kelly''s Pub', 49.1343421::float8, -122.8447875::float8, 41.9215774::float8, -87.6529676::float8, 'Chicago, IL'),
    -- ch3: Bunker Hill forest preserve, Niles (was Wickford, England)
    ('cmlrfj9vy002q04kz0yguiazo', DATE '2025-05-25', 'Bunker Hill Woods Grove 3', 51.6093638::float8, 0.5296936::float8, 42.006744::float8, -87.78995979999999::float8, 'Niles, IL'),
    -- ch3: chicagohash.org's page for run 2408 gives 6056 N. Broadway (was 43.0, -78.1)
    ('cmmmivcdu01fg04jx25jr73dj', DATE '2023-03-05', 'LICKITY splits', 43.003774::float8, -78.1445629::float8, 41.9925958::float8, -87.66053819999999::float8, 'Chicago, IL'),
    -- ch3: its own street address (was Plymouth, CT)
    ('cmmmivm4b01jk04jxjp950kml', DATE '2023-07-31', 'Plymouth Restaurant & Rooftop Bar(327 S Plymouth Ct)', 41.6720418::float8, -73.0528853::float8, 41.8773338::float8, -87.6284313::float8, 'Chicago, IL'),
    -- ch3-dk: the Copenhagen station, 14 other runs (was Midtbyen)
    ('cmof69kgs00brfdhnvgbkc830', DATE '2015-05-13', 'Nørreport St., Denmark', 56.1609915::float8, 10.212343::float8, 55.68312779999999::float8, 12.5715128::float8, 'Indre By'),
    -- cleh4: its own street address (was 41.9, -80.3)
    ('cmnxmsonl000frthn6amk6pq3', DATE '2016-02-20', 'Muldoon''s Saloon & Eatery, 1020 East 185th Street, Cleveland, OH, US', 41.8881273::float8, -80.3356871::float8, 41.5795583::float8, -81.550119::float8, 'Cleveland, OH'),
    -- columbia: its own street address (was Chicago, IL)
    ('cmmk00xyn01ld04l14jr840h5', DATE '2017-08-12', 'Broadway Dive, 2662 Broadway (between 101st and 102nd st)', 41.7099522::float8, -87.5514044::float8, 40.7979406::float8, -73.9690754::float8, 'Manhattan, NY'),
    -- columbia: its own street corner (was Nieuwmarkt en Lastage, NH)
    ('cmmk0175e01t204l18ss5t384', DATE '2016-12-10', 'Lion’s Head (109th and Amsterdam)', 52.3675734::float8, 4.9041389::float8, 40.80223549999999::float8, -73.96418369999999::float8, 'Manhattan, NY'),
    -- columbia: Lehigh Valley joint campout; the campground's site gives 3500 Forest St, Lehighton (was 47.1, -94.5)
    ('cmmk00mpx01cb04l1zan5189w', DATE '2018-06-09', 'The Woods Campground.Â Rego here $125 through June 1 when rego ends', 47.0772116::float8, -94.50237920000001::float8, 40.8974592::float8, -75.6040378::float8, 'Lehighton, PA'),
    -- crh3: the post's map link (was Phrabat, จ.ลำปาง)
    ('cmwzgwrra004208jsnkqgeli7', DATE '2026-12-19', 'Rotunda at Phong Phra Bat Hotsprings complex', 18.2573827::float8, 99.5407061::float8, 19.9769293::float8, 99.8325209::float8, 'Ban Du, จ.เชียงราย'),
    -- donnington-h3: its listed town, Broseley (was York, England)
    ('cmw580aio00llcohnacnrsyyt', DATE '1989-04-17', 'Duke of York', 53.9614205::float8, -1.0739108::float8, 52.6118688::float8, -2.4819594::float8, 'Broseley, England'),
    ('cmw588trd02bncohnjau1rvez', DATE '2010-01-10', 'Duke of York', 53.9614205::float8, -1.0739108::float8, 52.6118688::float8, -2.4819594::float8, 'Broseley, England'),
    -- donnington-h3: its listed town; the Hollyhead was a pub on Hollybush Road there (was Holyhead, Wales)
    ('cmw57zzew00jbcohnjuplg4ty', DATE '1988-07-11', 'Holyhead', 53.309441::float8, -4.633038::float8, 52.5318797::float8, -2.4205864::float8, 'Bridgnorth, England'),
    -- donnington-h3: its listed village (was New Inn, Wales)
    ('cmw57ycng007jcohncyhfgzo9', DATE '1981-07-20', 'New Inn', 51.690116::float8, -3.009919::float8, 52.61950969999999::float8, -2.4867665::float8, 'Broseley Wood, England'),
    -- donnington-h3: its listed town, Broseley (was New Inn, Wales)
    ('cmw57ylt4009hcohn2qmeuk4q', DATE '1983-02-27', 'New Inn', 51.690116::float8, -3.009919::float8, 52.62039::float8, -2.4884404::float8, 'Benthall, England'),
    -- donnington-h3: its listed village (was New Inn, Wales)
    ('cmw57yxe300bpcohnuj1ukemy', DATE '1984-03-25', 'New Inn', 51.690116::float8, -3.009919::float8, 52.811882::float8, -2.64176::float8, 'Stanton upon Hine Heath, England'),
    ('cmw57z72r00dpcohnnaze2g1h', DATE '1984-12-09', 'New Inn', 51.690116::float8, -3.009919::float8, 52.811882::float8, -2.64176::float8, 'Stanton upon Hine Heath, England'),
    -- donnington-h3: its listed village, Hadnall (was New Inn, Wales)
    ('cmw5802ks00jzcohn3il84lxk', DATE '1988-10-02', 'New Inn', 51.690116::float8, -3.009919::float8, 52.7736932::float8, -2.7103266::float8, 'Hadnall, England'),
    -- donnington-h3: its listed town (was New Inn, Wales)
    ('cmw580lns00ntcohn1anw2fhi', DATE '1990-01-14', 'New Inn', 51.690116::float8, -3.009919::float8, 52.53445499999999::float8, -2.424549::float8, 'Bridgnorth, England'),
    -- donnington-h3: Preston upon the Weald Moors, by Donnington (was Preston, England)
    ('cmw57yifw008pcohnj2nnkt47', DATE '1982-06-28', 'Preston on Weald Farm', 53.75915759999999::float8, -2.7046445::float8, 52.731239::float8, -2.470161::float8, 'Telford, England'),
    -- donnington-h3: its listed town, Madeley (was Six Bells, Wales)
    ('cmw57zb8j00ejcohnsq2fwjj1', DATE '1985-03-24', 'Six Bells', 51.7228173::float8, -3.1271938::float8, 52.6347574::float8, -2.4499655::float8, 'Telford, England'),
    ('cmw57zi8c00fzcohny8q1dv7s', DATE '1985-09-22', 'Six Bells', 51.7228173::float8, -3.1271938::float8, 52.6347574::float8, -2.4499655::float8, 'Telford, England'),
    -- donnington-h3: its listed postcode (was Six Bells, Wales)
    ('cmw58b03p02rdcohn3km3j1ef', DATE '2015-03-29', 'Six Bells', 51.7228173::float8, -3.1271938::float8, 52.490099::float8, -2.9985313::float8, 'Bishop''s Castle, England'),
    -- donnington-h3: its listed town, Bridgnorth (was Stanmore, England)
    ('cmw5891fp02d7cohnw53m44pu', DATE '2010-07-19', 'Stanmore Country Park/Black Horse', 51.62322770000001::float8, -0.3056549::float8, 52.5325947::float8, -2.383803::float8, 'Bridgnorth, England'),
    -- donnington-h3: its listed village, Morville (was Acton, England)
    ('cmw589osp02hzcohnb0tp225g', DATE '2012-02-12', 'The Acton Arms', 51.5084971::float8, -0.2757981::float8, 52.5430328::float8, -2.4872081::float8, 'Morville, England'),
    ('cmw589u8x02j1cohn481j896z', DATE '2012-06-18', 'The Acton Arms', 51.5084971::float8, -0.2757981::float8, 52.5430328::float8, -2.4872081::float8, 'Morville, England'),
    -- donnington-h3: its listed address (was Kingswood, England)
    ('cmw58dj7x0397cohn42i5dr6r', DATE '2022-02-27', 'The Oaken Arms, Near Kingswood', 51.4576114::float8, -2.507493::float8, 52.620808::float8, -2.2276179::float8, 'Codsall, England'),
    -- donnington-h3: its listed village (was Uffington, England)
    ('cmw588cxn0283cohnbo27q2ix', DATE '2008-10-12', 'The Uffington Arms', 51.6010754::float8, -1.5601798::float8, 52.707142::float8, -2.6566609::float8, 'Upton Magna, England'),
    -- donnington-h3: Uffington in Shropshire, pinned where the kennel's Corbett Arms runs there are (was Uffington, England)
    ('cmw583yt201bzcohndjyzug6h', DATE '1998-01-25', 'Uffington then back to The Swan', 51.6010754::float8, -1.5601798::float8, 52.7191667::float8, -2.6997222::float8, 'Uffington, England'),
    -- dst-h3: the post's map link (was Sulzbachtal, RP)
    ('cmqzkj3wv01qe5chnk6cgp0m4', DATE '2024-07-30', 'Sulzbachtal Restaurant', 49.521316::float8, 7.6613357::float8, 48.6672272::float8, 9.091114::float8, 'Schönaich, BW'),
    -- ebh3: the post gives the runners' start in Forestville (was 41.8, -123.0)
    ('cmoufnnbv00ax6whn0h05jhbm', DATE '2024-07-21', 'Russian River (Steelhead for Floaters, Sunset for runners)', 41.77783966::float8, -123.03679657::float8, 38.5020377::float8, -122.9349363::float8, 'Forestville, CA'),
    -- fcmh3: the post's street address (was Wolcott, CT)
    ('cmmmiu0a800w804jxlsxf9pr7', DATE '2021-05-11', 'Peterson Park', 41.6102778::float8, -72.9858333::float8, 41.9843039::float8, -87.7186945::float8, 'Chicago, IL'),
    -- ggfm: its own street corner and map link (was Nieuwmarkt en Lastage, NH)
    ('cmmjzyvc9000g04l1wl2tssyd', DATE '2025-01-31', 'Dive Bar, 96th St and Amsterdam', 52.3675734::float8, 4.9041389::float8, 40.7939548::float8, -73.97069479999999::float8, 'Manhattan, NY'),
    -- h5-hi: the post's map link, Kaneohe (was Kaumakani, HI)
    ('cmoxa0ey900p9vfhnq5kytp4j', DATE '2016-12-06', 'Kaluapuhi Neighborhood Park', 21.9286111::float8, -159.6455556::float8, 21.402657::float8, -157.786337::float8, 'Kaneohe, HI'),
    -- klfmh3: the one in Selangor, as the venue says (was Terong, Perak)
    ('cmnsft2eq000604l4khs69btz', DATE '2025-06-08', 'Sungai Tinggi, Selangor', 4.605781599999999::float8, 100.6647101::float8, 3.425561::float8, 101.471397::float8, NULL::text),
    -- knick: its own street corner (was Tucson, AZ)
    ('cmmk012fk01or04l1oj225d0j', DATE '2017-04-19', 'Desmond’s Tavern, Park Ave and 30th St', 32.1986588::float8, -110.952187::float8, 40.7441921::float8, -73.98321109999999::float8, 'Manhattan, NY'),
    -- knick: same bar as GGFM #417 (was Nieuwmarkt en Lastage, NH)
    ('cmmk017ja01tc04l10tf2vl96', DATE '2016-11-30', 'Dive Bar, Amsterdam and 96th St', 52.3675734::float8, 4.9041389::float8, 40.7939548::float8, -73.97069479999999::float8, 'Manhattan, NY'),
    -- knick: its own street corner (was Overland Park, KS)
    ('cmmk00gll017o04l1pxp6mysj', DATE '2018-11-21', 'The Craftsman on Broadway between 123rd & 124th', 38.9056174::float8, -94.6799133::float8, 40.814691::float8, -73.95941119999999::float8, 'Manhattan, NY'),
    -- knightvillian: its own street address, Portland ME (was Marangaroo, WA)
    ('cmm9a5wte000604jsjgubkvlv', DATE '2025-03-13', 'Dilgergville - 9 Stetson Ct. ', -31.821383::float8, 115.8458387::float8, 43.6504263::float8, -70.26031309999999::float8, 'Portland, ME'),
    -- knightvillian: its own street address, South Portland ME (was Sopó, Cundinamarca)
    ('cmm9a5xe1001a04js044f442m', DATE '2025-05-22', 'SHITS Crib - 69 Providence SoPo', 4.9086113::float8, -73.9414489::float8, 43.6323973::float8, -70.2463976::float8, 'South Portland, ME'),
    -- lh3: London run at Euston (was Euston, England)
    ('cmpmz9l6w00ym2chnh1ilyhal', DATE '2021-05-15', 'Euston', 52.378017::float8, 0.787118::float8, 51.5280408::float8, -0.1333271::float8, 'London, England'),
    -- lil: its own street address (was Kings Park, WA)
    ('cmmk00k4401a404l17wglscn6', DATE '2018-08-25', 'Kings Park. Prelube and Trail Start: Main Street Pub, 21 Main St (map)', -31.9609106::float8, 115.8321929::float8, 40.8847833::float8, -73.25466999999999::float8, 'Kings Park, NY'),
    -- lvh3-cin: its listed address (was Greenup, KY)
    ('cmpy6y90p00wz1chnthdpghpl', DATE '2006-11-26', '3rd & Greenup', 38.5731349::float8, -82.83016769999999::float8, 39.0889483::float8, -84.5074119::float8, 'Covington, KY'),
    -- lvh3-cin: its listed address (was Greenup, KY)
    ('cmpy6xbfs00q01chn8rjug5iy', DATE '2017-03-25', 'Parking Lot at Greenup between 2nd and 3rd', 38.5731349::float8, -82.83016769999999::float8, 39.0897249::float8, -84.50877539999999::float8, 'Covington, KY'),
    -- lvh3-gb: Botton by Wray, used again in 2021 (was 54.4, -0.9)
    ('cmr9rcoel013u58hnrp8h52ss', DATE '2019-10-13', 'Botton', 54.4278983::float8, -0.9286975000000001::float8, 54.087132::float8, -2.555483::float8, NULL::text),
    -- lvh3-gb: the Cumbrian valley, used again in 2003 (was 53.2, -2.7)
    ('cmr9r8xln002b58hn3wtdzbl6', DATE '2002-08-22', 'Duddon', 53.177622::float8, -2.7332591::float8, 54.2979582::float8, -3.2368045::float8, NULL::text),
    ('cmr9r8xs8002d58hngkq021cq', DATE '2002-08-26', 'Duddon', 53.177622::float8, -2.7332591::float8, 54.2979582::float8, -3.2368045::float8, NULL::text),
    -- lvh3-gb: between Thornthwaite and Threlkeld runs the same weekend (was 54.8, -1.5)
    ('cmr9rcf84011458hnz4x9iv3b', DATE '2018-07-07', 'Littletown', 54.7840508::float8, -1.4740423::float8, 54.5657096::float8, -3.1855175::float8, NULL::text),
    -- lvh3-gb: the Lune Valley village (was 53.1, -2.2)
    ('cmr9rabwz00g058hnoacmkix0', DATE '2008-12-28', 'Tunstall', 53.0605166::float8, -2.2011938::float8, 54.1577366::float8, -2.5951744::float8, NULL::text),
    -- lvh3-gb: the Cumbrian village, used again in 2021 (was 53.1, -1.6)
    ('cmr9rad2b00gc58hn2x35ys1e', DATE '2009-03-08', 'Winster', 53.1417821::float8, -1.6426344::float8, 54.334046::float8, -2.89593::float8, NULL::text),
    ('cmr9rb9ed00p858hns64hzv4x', DATE '2013-03-10', 'Winster', 53.1417821::float8, -1.6426344::float8, 54.334046::float8, -2.89593::float8, NULL::text),
    ('cmr9rby8800wa58hn9sdsx89d', DATE '2016-05-22', 'Winster', 53.1417821::float8, -1.6426344::float8, 54.334046::float8, -2.89593::float8, NULL::text),
    ('cmr9rc42w00xy58hnpww4uwvo', DATE '2017-02-12', 'Winster', 53.1417821::float8, -1.6426344::float8, 54.334046::float8, -2.89593::float8, NULL::text),
    ('cmr9rcc21010858hnciacqj8v', DATE '2018-02-11', 'Winster', 53.1417821::float8, -1.6426344::float8, 54.334046::float8, -2.89593::float8, NULL::text),
    -- malvern-h3: after-run pub in Hanley Broadheath; the 2007 run used the same church (was East Ham, England)
    ('cmw511wu800un8ghnd03pbo6q', DATE '2013-08-13', 'Eastham Church', 51.5389394::float8, 0.0447598::float8, 52.3156232::float8, -2.5047762::float8, 'Eastham, England'),
    -- malvern-h3: Hallow near Worcester; the 2017 run's pub is in Grimley, the next village (was Burley, England)
    ('cmw512zzi013d8ghnfr85gb39', DATE '2016-08-23', 'Hallow Church', 53.8082045::float8, -1.5687329::float8, 52.21988229999999::float8, -2.2523206::float8, 'Hallow, England'),
    ('cmw5136vg014z8ghnz25hmbq9', DATE '2017-03-14', 'Hallow Church', 53.8082045::float8, -1.5687329::float8, 52.21988229999999::float8, -2.2523206::float8, 'Hallow, England'),
    -- malvern-h3: Hollybush on the Malverns; the 2022 run's pub is in Castlemorton, next to it (was Sevenoaks, England)
    ('cmw514ckm01e98ghn85v3c5be', DATE '2021-03-30', 'Hollybush Car Park', 51.27965409999999::float8, 0.2000714::float8, 52.0297916::float8, -2.3530124::float8, 'Hollybush, England'),
    ('cmw514px801h98ghn3g9pd59c', DATE '2022-04-26', 'Hollybush Car Park', 51.27965409999999::float8, 0.2000714::float8, 52.0297916::float8, -2.3530124::float8, 'Hollybush, England'),
    -- malvern-h3: the Worcestershire village (was Pirton, England)
    ('cmw514aqi01dv8ghnkqxw2ub1', DATE '2020-08-25', 'Pirton Church', 51.9719401::float8, -0.3290291::float8, 52.1251531::float8, -2.177451::float8, 'Pirton, England'),
    -- mickleover-h3: its listed postcode (was New Inn, Wales)
    ('cmss2b4ma01bz04jsnfhflmon', DATE '1996-05-20', 'New Inn', 51.690116::float8, -3.009919::float8, 52.8707619::float8, -1.3398377::float8, 'Shardlow, England'),
    -- mickleover-h3: its listed postcode (was New Inn, Wales)
    ('cmss2az5y018z04jsh7xx10vc', DATE '2000-05-15', 'New Inn', 51.690116::float8, -3.009919::float8, 52.8289535::float8, -1.5406772::float8, 'Repton, England'),
    -- mijash3: El Higuerón, Fuengirola (was Córdoba, AN)
    ('cmpshbb5t00j7zchn53eiqjy9', DATE '2025-11-09', 'El Higeron', 37.8697076::float8, -4.8543249::float8, 36.5870167::float8, -4.5996649::float8, 'Fuengirola, AN'),
    -- mijash3: El Higuerón, Fuengirola (was Córdoba, AN)
    ('cmpshb85000ihzchn3ty6hbnu', DATE '2025-08-10', 'El Higuerón', 37.8697076::float8, -4.8543249::float8, 36.5870167::float8, -4.5996649::float8, 'Fuengirola, AN'),
    -- mkh3: the kennel's Great Holm pub, 30+ other runs (was Stalham, England)
    ('cmw58q8m4006z1chn1u8dtu8c', DATE '1992-10-12', 'The Grebe', 52.7719614::float8, 1.5151045::float8, 52.0344217::float8, -0.7943743999999999::float8, 'Great Holm, England'),
    -- mth3: the kennel's past-runs page says Aigburth, as for its 2007 run there (was Loughborough, England)
    ('cmney5to1002807l9vcdn1528', DATE '2024-10-24', 'The Toby Carvery', 52.7626202::float8, -1.2226291::float8, 53.3633827::float8, -2.9153494::float8, 'Liverpool, England'),
    -- nah3: the Metro-North station (was Scarborough, England)
    ('cmmk019sw01ve04l145akrito', DATE '2016-10-02', 'Scarborough Metro North Train Sation', 54.283113::float8, -0.399752::float8, 41.138516::float8, -73.8666026::float8, 'Ossining, NY'),
    -- nawwh3: its own street address (was Avalon, NJ)
    ('cmmk00b4e013u04l1l7gzv3ss', DATE '2019-04-03', '203 West 19th Street', 39.1032486::float8, -74.7171838::float8, 40.7419271::float8, -73.9977429::float8, 'Manhattan, NY'),
    -- nawwh3: its own street address (was Broomfield, England)
    ('cmmk0179201t404l1puxmqpys', DATE '2016-12-07', 'Welcome to the Johnson’s -Â 123 RivingtonÂ (btwn.Â Norfolk and Essex)', 51.76683689999999::float8, 0.4757762::float8, 40.7197028::float8, -73.9873361::float8, 'Manhattan, NY'),
    -- nawwh3: its own street address (was 54.5, -105.3)
    ('cmmk00rpi01g604l19b8cz81o', DATE '2018-01-24', 'Wood and Ales 234 W 14th St, b/t 7th Ave & Avenue Of The Americas', 54.5259614::float8, -105.2551187::float8, 40.7390896::float8, -74.0015067::float8, 'Manhattan, NY'),
    -- nwh3: its listed postcode, Marlborough (was London, England)
    ('cmw511mcf00g9r1hnuita3v9d', DATE '2022-11-06', 'The Roebuck', 51.4981242::float8, -0.09064860000000001::float8, 51.4203294::float8, -1.7189128::float8, 'Marlborough, England'),
    ('cmw512lvn00ntr1hn1zr415q8', DATE '2025-05-25', 'The Roebuck', 51.4981242::float8, -0.09064860000000001::float8, 51.4203294::float8, -1.7189128::float8, 'Marlborough, England'),
    -- nych3: its own street corner (was Sarrià-Sant Gervasi, CT)
    ('cmmk01g6o020j04l19cy5tgq4', DATE '2016-04-10', '28th St. and Park Avenue', 41.3991995::float8, 2.1457012::float8, 40.74335689999999::float8, -73.9841472::float8, 'Manhattan, NY'),
    -- nych3: in front of the Custom House (was 38.8, -106.5)
    ('cmmk01ji5022v04l1bq8lsmzd', DATE '2016-01-31', 'Bowling Green (in front of the U.S. Custom House)', 38.7945952::float8, -106.5348379::float8, 40.7040667::float8, -74.01374720000001::float8, 'Manhattan, NY'),
    -- nych3: its own street address (was Holmes Beach, FL)
    ('cmmk01iyv022f04l1l3apua8u', DATE '2016-02-14', 'Carlow East, 1254 Lexington Avenue (84th & 85th Streets)', 27.5240083::float8, -82.7277411::float8, 40.778633::float8, -73.956412::float8, 'Manhattan, NY'),
    -- nych3: its own street address (was Shreveport, LA)
    ('cmmk012bs01oo04l1kyl4ljvy', DATE '2017-04-23', 'Carlow East, 1254 Lexington Avenue (btwn East 84th and East 85th)', 32.4274971::float8, -93.7505029::float8, 40.778633::float8, -73.956412::float8, 'Manhattan, NY'),
    -- nych3: Central Park North subway station (was Durham, NC)
    ('cmmk00uh001ii04l1usfo100u', DATE '2017-11-12', 'Central Park North', 35.9996506::float8, -78.9012407::float8, 40.7985::float8, -73.9526503::float8, 'Manhattan, NY'),
    -- nych3: its own street address (was Old Toronto, ON)
    ('cmmk0019i00v804l1o0530i2w', DATE '2020-03-01', 'David’s Tea, 275 Bleecker St', 43.6688505::float8, -79.3738453::float8, 40.7316255::float8, -74.0030701::float8, 'Manhattan, NY'),
    -- nych3: its own street address (was 53.8, -98.8)
    ('cmmk016qx01sk04l1dkhav98q', DATE '2016-12-25', 'Manitoba’s, 99 Ave B between E 6th st and E 7th st', 53.7608608::float8, -98.81387629999999::float8, 40.7248084::float8, -73.9812889::float8, 'Manhattan, NY'),
    -- nych3: its own street address (was 53.8, -98.8)
    ('cmmk00pyr01es04l1emu1kgm1', DATE '2018-03-11', 'Manitoba’s, 99 Avenue B (between 6th and 7th Streets)', 53.7608608::float8, -98.81387629999999::float8, 40.7248084::float8, -73.9812889::float8, 'Manhattan, NY'),
    -- nych3: the kennel's 24th St bar, 15+ other runs (was Lakewood, OH)
    ('cmmjzz811008i04l1qsds5juy', DATE '2023-11-29', 'One Star Bar', 41.48507::float8, -81.78662659999999::float8, 40.7444774::float8, -73.99419019999999::float8, 'Manhattan, NY'),
    -- nych3: its own street address (was Overland Park, KS)
    ('cmmjzzpgl00ld04l12812t054', DATE '2022-03-16', 'Tap-A-Keg, 2731 Broadway (btwn W 104th and W 105th)', 38.9387977::float8, -94.7241899::float8, 40.8003355::float8, -73.9684499::float8, 'Manhattan, NY'),
    -- nych3: its own street address (was Omaha, NE)
    ('cmmk0086u011o04l1dv6b9uol', DATE '2019-07-03', 'Uptown Bourbon 3631 Broadway, between 149th and 150th', 41.1963044::float8, -96.1469612::float8, 40.8294402::float8, -73.9486174::float8, 'Manhattan, NY'),
    -- pgh3: the Puerto Galera village, spelled Villaflor on other runs (was Omboy, Central Luzon)
    ('cmw568ukn009nhvhnzstoqf88', DATE '2011-10-15', 'Villa Flor', 14.7195565::float8, 120.5397585::float8, 13.4500114::float8, 120.9933678::float8, 'Villaflor, Mimaropa'),
    ('cmw56988s00clhvhnl6ko92t5', DATE '2012-10-13', 'Villa Flor', 14.7195565::float8, 120.5397585::float8, 13.4500114::float8, 120.9933678::float8, 'Villaflor, Mimaropa'),
    ('cmw569okc00g9hvhnh0avnxgu', DATE '2013-12-21', 'Villa Flor', 14.7195565::float8, 120.5397585::float8, 13.4500114::float8, 120.9933678::float8, 'Villaflor, Mimaropa'),
    ('cmw56ac5000llhvhnrgtciqpv', DATE '2015-10-16', 'Villa Flor', 14.7195565::float8, 120.5397585::float8, 13.4500114::float8, 120.9933678::float8, 'Villaflor, Mimaropa'),
    ('cmw56bfga00urhvhnwbcokrf9', DATE '2018-11-03', 'Villa Flor', 14.7195565::float8, 120.5397585::float8, 13.4500114::float8, 120.9933678::float8, 'Villaflor, Mimaropa'),
    -- ph3-my: the park by Desa Subang Permai, 7 other runs (was 1.6, 101.4)
    ('cmq9ot50500k9x8hnpeqqzub1', DATE '2009-12-26', 'Bukit Cahaya', 1.6388995::float8, 101.4333531::float8, 3.14503::float8, 101.526916::float8, 'Desa Subang Permai, Selangor'),
    ('cmq9ot73p00khx8hn4p0viu42', DATE '2010-01-23', 'Bukit Cahaya', 1.6388995::float8, 101.4333531::float8, 3.14503::float8, 101.526916::float8, 'Desa Subang Permai, Selangor'),
    ('cmq9otk8h00ltx8hn4vasp4dh', DATE '2010-07-10', 'Bukit Cahaya', 1.6388995::float8, 101.4333531::float8, 3.14503::float8, 101.526916::float8, 'Desa Subang Permai, Selangor'),
    -- ph3-my: the Batang Kali village, 10+ other runs (was Kampung Batu 30, Johor Darul Ta'zim)
    ('cmq9p43hc01oxx8hn5zecy0cy', DATE '2025-08-02', 'Kampung Batu 30, Batang Kali', 2.267663::float8, 102.8253701::float8, 3.442373::float8, 101.632711::float8, 'Kampung Batu Tiga Puluh, Selangor'),
    -- ph3-my: the beach at Jeram, Selangor (was Pantai Remis, Perak)
    ('cmnr0dalo001i04jy0ul7o8l6', DATE '2026-04-11', 'Pantai Remis (Remis Beach)', 4.455588::float8, 100.629328::float8, 3.2009224::float8, 101.3056934::float8, 'Kampung Dungun, Selangor'),
    -- ph3-my: Kuang in Selangor, where the kennel ran the next week too (was Kampung Ulu Kuang, Perak)
    ('cmqnuxk52003704lgibgmdl2g', DATE '2026-12-05', 'Ulu Kuang (Industrial Park)', 4.7775::float8, 101.1433529::float8, 3.258793::float8, 101.5546471::float8, 'Kuang, Selangor'),
    -- phh-hi: the post's map link, Kaka'ako (was Wailea-Makena, HI)
    ('cmq9t9oyx00l6srhnak1xh04j', DATE '2022-04-01', 'Waikiki Brewing Company', 20.6869202::float8, -156.4411568::float8, 21.2991766::float8, -157.8559555::float8, 'Honolulu, HI'),
    -- pormeh3: the post says Gorham Rd, Scarborough; the next month's run gives the address (was 41.8, -83.6)
    ('cmm9a5xbn001404jsteticks2', DATE '2025-05-10', 'BJ farm', 41.7921144::float8, -83.6282229::float8, 43.6385498::float8, -70.398048::float8, 'Scarborough, ME'),
    -- quorn-h3: its listed address, Lichfield (was York, England)
    ('cmw58gpjc005lu5hn1msoummc', DATE '2016-10-15', 'Duke of York', 53.9614205::float8, -1.0739108::float8, 52.6839093::float8, -1.8222783::float8, 'Lichfield, England'),
    -- quorn-h3: its listed postcode (was New Inn, Wales)
    ('cmw58idvm00h4u5hnde13f77e', DATE '2025-08-17', 'New Inn', 51.690116::float8, -3.009919::float8, 52.7551846::float8, -1.3908139::float8, 'Coleorton, England'),
    ('cmw58if7800heu5hnta6xu83x', DATE '2025-12-07', 'New Inn', 51.690116::float8, -3.009919::float8, 52.7551846::float8, -1.3908139::float8, 'Coleorton, England'),
    -- s2h3: the run's own map link (was Sam Nak Thong, จ.ระยอง)
    ('cmqe6l6y10037vghnpodd0csx', DATE '2023-03-12', 'Chalerm Prakiat 47', 12.7812083::float8, 101.4831028::float8, 13.69545::float8, 100.67288::float8, 'Nong Bon, Bangkok'),
    ('cmqe6o9z9005jvghnjo2jc4u7', DATE '2024-12-08', 'Chalerm Prakiat 47', 12.7812083::float8, 101.4831028::float8, 13.69545::float8, 100.67288::float8, 'Nong Bon, Bangkok'),
    ('cmqe6or190063vghnkzun4asv', DATE '2025-05-11', 'Chalerm Prakiat 47', 12.7812083::float8, 101.4831028::float8, 13.69545::float8, 100.67288::float8, 'Nong Bon, Bangkok'),
    -- s2h3: the run's own map link (was Sam Nak Thong, จ.ระยอง)
    ('cmqe6k5h6002jvghn8b7ps043', DATE '2022-07-31', 'Chalerm Prakiat Soi 47', 12.7812083::float8, 101.4831028::float8, 13.69545::float8, 100.67288::float8, 'Nong Bon, Bangkok'),
    -- sfm: its own street address, Millington NJ (was Millington, TN)
    ('cmlk10fp300b604lae5r63du7', DATE '2024-10-17', 'All Saints Parish, 5 Church Rd, Millington', 35.3403446::float8, -89.8974048::float8, 40.6773297::float8, -74.5184415::float8, 'Long Hill, NJ'),
    -- sfm: Bedminster NJ, off Route 206 (was Bedminster, England)
    ('cmlk10mja00y004la09ps52eg', DATE '2019-03-21', 'Bedminster, Top of the Hill Restaurant off 206 A to B trail', 51.43971699999999::float8, -2.6008973::float8, 40.6791746::float8, -74.6499451::float8, 'Bedminster, NJ'),
    -- sfm: Hops in Morristown (was Rolla, MO)
    ('cmlk10t8501lb04lahnqz8do4', DATE '2014-04-14', 'Hops in Mo-town', 37.9642529::float8, -91.8318334::float8, 40.7971071::float8, -74.4825183::float8, 'Morristown, NJ'),
    -- sfm: the local reservation, 15+ other runs (was Robesonia, PA)
    ('cmlk10sjk01iv04lalyzjwlqd', DATE '2013-08-17', 'South Mountain', 40.3244444::float8, -76.1955555::float8, 40.7534061::float8, -74.2896523::float8, 'Maplewood, NJ'),
    -- sfm: Verona NJ (was Verona, Veneto)
    ('cmlk10szu01kh04laudkw2gs0', DATE '2014-01-15', 'Verona', 45.4383659::float8, 10.9917136::float8, 40.8315121::float8, -74.24504189999999::float8, 'Verona, NJ'),
    -- sh3-de: the Stuttgart square; the weekend's other trails were in Stuttgart (was Old Town, BY)
    ('cmqzkhyq901ik5chnjpu36wr3', DATE '2023-04-23', 'Marienplatz', 48.1373932::float8, 11.5754485::float8, 48.7643494::float8, 9.1675674::float8, 'Karlshöhe, BW'),
    -- sh4: the club's event page: Woodleigh TQ7 4DG (was Banwell, England)
    ('cmw50qk5o00219xhnt8fq4g5p', DATE '2016-06-01', 'Court Park Farm', 51.3384726::float8, -2.8808963::float8, 50.3258496::float8, -3.7738338::float8, 'Woodleigh, England'),
    -- sh4: the club's event page: South Brent TQ10 9BH (was South Stoke, England)
    ('cmw50qu60003z9xhnnrzyffd2', DATE '2017-01-11', 'Packhorse Inn', 51.3495732::float8, -2.3645928::float8, 50.4262081::float8, -3.8340859::float8, 'South Brent, England'),
    ('cmw50r81u006v9xhn9trtjmuk', DATE '2017-12-13', 'Packhorse Inn', 51.3495732::float8, -2.3645928::float8, 50.4262081::float8, -3.8340859::float8, 'South Brent, England'),
    ('cmw50rdaf007x9xhnwhpat5xe', DATE '2018-04-04', 'Packhorse Inn', 51.3495732::float8, -2.3645928::float8, 50.4262081::float8, -3.8340859::float8, 'South Brent, England'),
    ('cmw50rlm4009h9xhn0ly2v1zm', DATE '2018-10-03', 'Packhorse Inn', 51.3495732::float8, -2.3645928::float8, 50.4262081::float8, -3.8340859::float8, 'South Brent, England'),
    ('cmw50rzct00c99xhna5d9jvui', DATE '2019-08-07', 'Packhorse Inn', 51.3495732::float8, -2.3645928::float8, 50.4262081::float8, -3.8340859::float8, 'South Brent, England'),
    -- sh4: the club's event page: Paignton TQ4 6BJ (was Bristol, England)
    ('cmw50rapq007f9xhntsdx6n12', DATE '2018-02-10', 'Palace Hotel', 51.4566215::float8, -2.5798359::float8, 50.438322::float8, -3.560987::float8, 'Paignton, England'),
    ('cmw50razv007h9xhngo67pjoq', DATE '2018-02-11', 'Palace Hotel', 51.4566215::float8, -2.5798359::float8, 50.438322::float8, -3.560987::float8, 'Paignton, England'),
    -- sh4: the club's event page: Totnes TQ9 5HZ (was Weymouth, England)
    ('cmw50typi00rh9xhny9t2dvq3', DATE '2025-01-15', 'Pavilion Car Park', 50.60924720000001::float8, -2.4477841::float8, 50.4353408::float8, -3.6854219::float8, 'Totnes, England'),
    ('cmw50u3q700sj9xhnwi34h1r7', DATE '2025-05-07', 'Pavilion Car Park', 50.60924720000001::float8, -2.4477841::float8, 50.4353408::float8, -3.6854219::float8, 'Totnes, England'),
    -- stlh3: the destination in its own directions link (was 36.0, -92.7)
    ('cms23vokq001104lcpl0zaded', DATE '2026-07-26', 'Suson Park, 6073 Wells Rd, St. Louis, MO 63128', 35.9540294::float8, -92.683596::float8, 38.4725094::float8, -90.3924947::float8, 'St. Louis, MO'),
    -- summit: the coordinates in its venue text (was Milford, CT)
    ('cmlk10g2j00ci04laes5xl9c8', DATE '2025-02-15', 'Apshawa Preserve, 16 Northwood Dr, W Milford, 41.02520° N, 74.37286° W', 41.2306979::float8, -73.064036::float8, 41.0252::float8, -74.37286::float8, 'West Milford, NJ'),
    -- summit: Bridgewater NJ (was Bridgewater, MA)
    ('cmlk10qot01c904lacewhd5dx', DATE '2015-12-19', 'Bridgewater', 41.99024199999999::float8, -70.9754708::float8, 40.5929855::float8, -74.6263783::float8, 'Bridgewater, NJ'),
    ('cmlk10j5400mu04laaspepttm', DATE '2020-12-12', 'Bridgewater', 41.99024199999999::float8, -70.9754708::float8, 40.5929855::float8, -74.6263783::float8, 'Bridgewater, NJ'),
    ('cmlk10j8800n604layp3uvlfp', DATE '2021-01-09', 'Bridgewater', 41.99024199999999::float8, -70.9754708::float8, 40.5929855::float8, -74.6263783::float8, 'Bridgewater, NJ'),
    -- summit: the Newmans Lane lot, Bridgewater NJ (was Chimney Rock, NC)
    ('cmlk10fjn00ao04laqkuvdchl', DATE '2024-08-26', 'Chimney Rock Reservation-Newmans Lane lot', 35.4392854::float8, -82.2465023::float8, 40.5958368::float8, -74.5735323::float8, 'Bridgewater, NJ'),
    -- summit: the Dover NJ station (was Dover, England)
    ('cmlk10fum00bq04lawr062pbp', DATE '2024-12-14', 'Dover RR Sta-S side lot', 51.1278758::float8, 1.3134027::float8, 40.8824064::float8, -74.5582852::float8, 'Dover, NJ'),
    -- summit: Hilltop Lane, Somerset NJ, used again in 2025 (was Kilve, England)
    ('cmlk10rf401et04la8etg10dv', DATE '2014-07-28', 'Hilltop Lane, Sommerset', 51.1809806::float8, -3.2104079::float8, 40.4719973::float8, -74.5367196::float8, 'Franklin Township, NJ'),
    -- summit: Linden NJ, used three other times (was Lindon, UT)
    ('cmlk10oiu014o04la1h8fo25d', DATE '2018-07-16', 'Lindon', 40.3432857::float8, -111.7207608::float8, 40.6265743::float8, -74.24341969999999::float8, 'Linden, NJ'),
    -- summit: Maplewood NJ; the sheet names O'Reilly's, a pub there (was Brampton, ON)
    ('cmlk10q3m01ad04laqfmsk1sa', DATE '2015-06-29', 'Maplehood', 43.68818539999999::float8, -79.7289713::float8, 40.7355105::float8, -74.2679249::float8, 'Maplewood, NJ'),
    -- summit: the Springfield NJ park (was Springfield, IL)
    ('cmlk10ijj00l604lar35b1mso', DATE '2023-03-25', 'Meisel Ave Park, Springfield - Just Another Shitty Trail in Springfield', 39.8006593::float8, -89.64493449999999::float8, 40.70275230000001::float8, -74.3134673::float8, 'Springfield, NJ'),
    -- summit: Millington NJ (was Millington, TN)
    ('cmlk10mq700yq04law0m7uq5z', DATE '2019-06-10', 'Millington Post Office', 35.3414744::float8, -89.8973084::float8, 40.6736229::float8, -74.5234904::float8, 'Long Hill, NJ'),
    -- summit: the Millington NJ station (was Millington, TN)
    ('cmlk10fte00bm04la98nlho7x', DATE '2024-12-01', 'Millington RR Sta', 35.3414744::float8, -89.8973084::float8, 40.6736229::float8, -74.5234904::float8, 'Long Hill, NJ'),
    -- summit: the Vernon NJ resort, used the year before (was Mountain Creek, QLD)
    ('cmlk10s5h01hf04laf07w2p64', DATE '2015-04-11', 'Mountain Creek', -26.7021688::float8, 153.0976072::float8, 41.19213329999999::float8, -74.5023023::float8, 'Vernon Township, NJ'),
    -- summit: the observatory in Voorhees State Park NJ (was High Bridge, KY)
    ('cmlk10i0y00ja04lazba4b67f', DATE '2022-09-24', 'Paul Robinson Observatory, Observatory Road in Vorhees State Park (near High Bridge)', 37.823689::float8, -84.720489::float8, 40.6818414::float8, -74.89802::float8, 'Lebanon Township, NJ'),
    -- summit: Plainfield NJ (was Plainfield, IL)
    ('cmlk10j7r00n404la4iw3o8jl', DATE '2021-01-02', 'Plainfield', 41.6125345::float8, -88.2024208::float8, 40.61788869999999::float8, -74.4176391::float8, 'Plainfield, NJ'),
    -- summit: Roselle NJ (was Roselle, IL)
    ('cmlk10nn0011g04laxd3g6ufc', DATE '2017-09-04', 'Roselle', 41.9847504::float8, -88.07979329999999::float8, 40.6576386::float8, -74.2630358::float8, 'Roselle, NJ'),
    -- summit: Somerset NJ (was Somerton, England)
    ('cmlk10rlh01fh04lajm48ugco', DATE '2014-10-04', 'Somerset', 51.0634565::float8, -2.7546704::float8, 40.4933734::float8, -74.5228916::float8, 'Franklin Township, NJ'),
    -- summit: Somerville NJ (was Somerville, MA)
    ('cmlk10s8z01ht04laopnrpfxa', DATE '2015-05-25', 'Somerville', 42.3875968::float8, -71.0994968::float8, 40.566144::float8, -74.6037212::float8, 'Somerville, NJ'),
    -- summit: the local reservation, 15+ other runs (was Robesonia, PA)
    ('cmlk10qa301az04lai96b3f79', DATE '2015-08-24', 'South Mountain', 40.3244444::float8, -76.1955555::float8, 40.7534061::float8, -74.2896523::float8, 'Maplewood, NJ'),
    -- summit: the town pool in Summit NJ (was Ardmore, PA)
    ('cmlk10s9l01hv04lapy0ywge5', DATE '2015-06-01', 'Summit Pool', 40.0018711::float8, -75.297692::float8, 40.706544::float8, -74.34821389999999::float8, 'Summit, NJ'),
    -- summit: Pyramid Mountain, Montville NJ (was 39.0, 35.2)
    ('cmlk10qvz01cx04la4rrq66ux', DATE '2016-02-20', 'Turkey Mt. in the Pyramid Mt. Natural Historic Area', 38.963745::float8, 35.243322::float8, 40.9468484::float8, -74.3890072::float8, 'Montville, NJ'),
    -- t3h3-va: the GPS in its address line (was Emporia, VA)
    ('cmqv8x13l001j13hnwmc1jaf6', DATE '2026-10-06', 'Food Lion Parking Lot', 36.7046757::float8, -77.54312929999999::float8, 36.778666666666666::float8, -76.191::float8, 'Virginia Beach, VA'),
    -- tdh3-lb: the Long Beach park, 10 other runs (was San Diego, CA)
    ('cmw3wjvyy0022q3hnpckdjayi', DATE '2014-04-09', 'CESAR CHAVEZ PARK', 32.6965845::float8, -117.1502339::float8, 33.7717552::float8, -118.2023621::float8, 'Long Beach, CA'),
    -- tvh3: grid reference SX967803, as in the Exeter fix (was Dawlish, England)
    ('cmw50p9s5002dxnhna4z7bep3', DATE '2024-10-07', 'Cofton Holiday Park, Starcross, Exeter EX6 8RP', 50.5818145::float8, -3.4656457::float8, 50.61369::float8, -3.4607::float8, 'Starcross, England'),
    -- twh3-tw: the post's map link, Bali district (was 55.4, -1.7)
    ('cmqzl5lz400bf5vhn0tygx1xn', DATE '2025-09-07', E'Shuixinggong Park\u000a水興公公園', 55.4117146::float8, -1.7061722::float8, 25.1632916::float8, 121.4230764::float8, NULL::text),
    -- w3h3: Brunswick MD, named on other runs (was Brunswick, GA)
    ('cmls8l5dr00dj04l78ga9yob8', DATE '2021-01-13', 'Brunswick', 31.1510919::float8, -81.4878157::float8, 39.3142682::float8, -77.6277679::float8, 'Brunswick, MD'),
    ('cmls8l5aq00d904l76cns81bx', DATE '2021-02-17', 'Brunswick', 31.1510919::float8, -81.4878157::float8, 39.3142682::float8, -77.6277679::float8, 'Brunswick, MD'),
    ('cmls8l4hq00ar04l7eu2nb1ki', DATE '2021-12-29', 'Brunswick', 31.1510919::float8, -81.4878157::float8, 39.3142682::float8, -77.6277679::float8, 'Brunswick, MD'),
    ('cmlrj50ol003004iemkw8pv8f', DATE '2025-05-21', 'Brunswick', 31.1510919::float8, -81.4878157::float8, 39.3142682::float8, -77.6277679::float8, 'Brunswick, MD'),
    ('cmlrj504i001604ie3tdy93h9', DATE '2026-01-07', 'Brunswick', 31.1510919::float8, -81.4878157::float8, 39.3142682::float8, -77.6277679::float8, 'Brunswick, MD'),
    ('cmlrj4zye000q04ie55fflnh5', DATE '2026-03-04', 'Brunswick', 31.1510919::float8, -81.4878157::float8, 39.3142682::float8, -77.6277679::float8, 'Brunswick, MD'),
    -- w3h3: Longshots in Charles Town (was Troy, OH)
    ('cmlrj50hs002g04iee3sqdgzy', DATE '2025-07-30', 'Long Shots', 40.0060866::float8, -84.2001334::float8, 39.3032198::float8, -77.8145835::float8, 'Charles Town, WV'),
    -- w3h3: Millville WV, in the kennel's home county (was Millville, NJ)
    ('cmls8l58g00d104l7e2kinlxt', DATE '2021-03-17', 'Millville', 39.3985083::float8, -75.0612295::float8, 39.2938425::float8, -77.7854006::float8, 'Millville, WV'),
    ('cmls8l4su00bp04l7w47zv013', DATE '2021-09-01', 'Millville', 39.3985083::float8, -75.0612295::float8, 39.2938425::float8, -77.7854006::float8, 'Millville, WV'),
    ('cmls8l1u4003j04l7djq33qyz', DATE '2024-06-26', 'Millville', 39.3985083::float8, -75.0612295::float8, 39.2938425::float8, -77.7854006::float8, 'Millville, WV'),
    -- w3h3: the Charles Town pub (was 38.6, -80.5)
    ('cmls8l3m5008304l7orl5txo5', DATE '2022-11-30', 'Paddy''s Irish Pub, CTown, WV', 38.5976262::float8, -80.4549026::float8, 39.289406::float8, -77.862268::float8, NULL::text),
    -- w3h3: the Harpers Ferry tavern (was Manhattan, NY)
    ('cmlrj507i001g04ieyiymi5bn', DATE '2025-12-03', 'White horse tavern', 40.7356977::float8, -74.006192::float8, 39.31713209999999::float8, -77.7661719::float8, 'Harpers Ferry, WV'),
    -- w3h3: Williamsport MD, named on other runs (was Williamsport, PA)
    ('cmls8l3pz008f04l76lclbgur', DATE '2022-10-19', 'Williamsport', 41.2411897::float8, -77.00107860000001::float8, 39.6006523::float8, -77.82055079999999::float8, 'Williamsport, MD'),
    ('cmls8l3du007d04l76yz90de6', DATE '2023-03-01', 'Williamsport', 41.2411897::float8, -77.00107860000001::float8, 39.6006523::float8, -77.82055079999999::float8, 'Williamsport, MD'),
    -- w3h3: Winchester VA (was Winchester, England)
    ('cmls8l5ed00dl04l7p3suj9sm', DATE '2021-01-06', 'Winchester', 51.059771::float8, -1.310142::float8, 39.1856597::float8, -78.1633341::float8, 'Winchester, VA'),
    ('cmls8l4vm00bx04l7jjkup3xz', DATE '2021-08-04', 'Winchester', 51.059771::float8, -1.310142::float8, 39.1856597::float8, -78.1633341::float8, 'Winchester, VA'),
    ('cmls8l4fw00al04l74ev2zvdm', DATE '2022-01-19', 'Winchester', 51.059771::float8, -1.310142::float8, 39.1856597::float8, -78.1633341::float8, 'Winchester, VA'),
    ('cmls8l3hw007p04l79u7tvocu', DATE '2023-01-18', 'Winchester', 51.059771::float8, -1.310142::float8, 39.1856597::float8, -78.1633341::float8, 'Winchester, VA'),
    -- w3h3: Longshots in Charles Town (was Ballenger Creek, MD)
    ('cmtbrqfj0001s04l329rv0q4f', DATE '2027-08-18', 'Longshots (CTown)', 39.3785265::float8, -77.4054733::float8, 39.3032198::float8, -77.8145835::float8, 'Charles Town, WV'),
    -- wfh3: its listed postcode (was Blackpool, England)
    ('cmw51a7mv00zjqrhne53y1rph', DATE '2021-05-13', 'Blackpool car park Mortimer Forest', 53.81674229999999::float8, -3.0370485::float8, 52.3627426::float8, -2.7427914::float8, 'Ludlow, England'),
    -- wsh3-ch: the hotel in Wangs (was 0,0)
    ('cmw4a2ypn008bqjhnvulbp94g', DATE '2014-03-01', 'Berg Hotel Alpina, See the link, Wangs', 0.0::float8, 0.0::float8, 47.0017618::float8, 9.4207512::float8, 'Vilters-Wangs, SG'),
    -- wsh3-ch: the post's map link (was Sachseln, OW)
    ('cmw4a2znh008lqjhnrpn17deg', DATE '2014-06-21', 'Schoengeising S Bahn, Munich', 46.803799::float8, 8.222855::float8, 48.147162::float8, 11.19451::float8, 'Schöngeising, BY'),
    -- wsh3-ch: Seen station, Winterthur (was 0,0)
    ('cmw4a35jt00adqjhntg9b7b80', DATE '2016-11-19', 'Seen Train Station', 0.0::float8, 0.0::float8, 47.48743400000001::float8, 8.766810999999999::float8, 'Winterthur, ZH'),
    -- wsh3-ch: the title says St Gallen; Meetup lists it as "Online event" (was Vaiaku, Funafuti)
    ('cmw4a3guu00dnqjhnqexslvmn', DATE '2021-07-30', NULL::text, -8.521147::float8, 179.1962::float8, 47.4244818::float8, 9.3767173::float8, 'St. Gallen, SG'),
    -- wsh3-ch: the post says Prague; Meetup lists it as "Online event" (was Vaiaku, Funafuti)
    ('cmw4a3h1a00dpqjhnwcabwox7', DATE '2021-08-21', NULL::text, -8.521147::float8, 179.1962::float8, 50.0755381::float8, 14.4378005::float8, 'Prague 2, Prague'),
    -- wwh3: the Chicago bar (was Cedar Rapids, IA)
    ('cmmmisw69008o04jxzo39krzk', DATE '2018-09-26', 'The Map Room', 41.9764345::float8, -91.6643039::float8, 41.9176082::float8, -87.6798057::float8, 'Chicago, IL'),
    -- zh3: its own street address (was 0,0)
    ('cmw4a7fng00wxx4hnqqz9ddtg', DATE '2016-07-07', 'Caliremo Pizza, Weinbergstrasse 157, Zürich', 0.0::float8, 0.0::float8, 47.3905891::float8, 8.5394084::float8, 'Unterstrass, ZH'),
    ('cmw4a7jum00y1x4hnicfww7zv', DATE '2016-09-29', 'Caliremo Pizza, Weinbergstrasse 157, Zürich', 0.0::float8, 0.0::float8, 47.3905891::float8, 8.5394084::float8, 'Unterstrass, ZH'),
    ('cmw4a7qmm00zvx4hn7me3qhvj', DATE '2017-02-19', 'Caliremo Pizza, Weinbergstrasse 157, Zürich', 0.0::float8, 0.0::float8, 47.3905891::float8, 8.5394084::float8, 'Unterstrass, ZH'),
    ('cmw4a7tvk010px4hn8ko7dsud', DATE '2017-04-20', 'Caliremo Pizza, Weinbergstrasse 157, Zürich', 0.0::float8, 0.0::float8, 47.3905891::float8, 8.5394084::float8, 'Unterstrass, ZH'),
    ('cmw4a80fo012fx4hnwnyw2qh8', DATE '2017-09-02', 'Caliremo Pizza, Weinbergstrasse 157, Zürich', 0.0::float8, 0.0::float8, 47.3905891::float8, 8.5394084::float8, 'Unterstrass, ZH'),
    -- zh3: its own street address (was 0,0)
    ('cmw4a8at80155x4hns6h9kxai', DATE '2018-03-15', 'Climbidia, Biberlinstrasse 48, Zürich', 0.0::float8, 0.0::float8, 47.3638278::float8, 8.5731074::float8, 'Hirslanden, ZH'),
    -- zh3: its listed village (was 0,0)
    ('cmw4a8jwo017jx4hnpvw7dwkd', DATE '2018-09-08', 'Côtes de l’Orbe, Arnex-sur-Orbe', 0.0::float8, 0.0::float8, 46.6938865::float8, 6.518745099999999::float8, 'Arnex-sur-Orbe, VD'),
    ('cmw4a93pj01cnx4hnhqk2wpqg', DATE '2019-09-07', 'Côtes de l’Orbe, Arnex-sur-Orbe', 0.0::float8, 0.0::float8, 46.6938865::float8, 6.518745099999999::float8, 'Arnex-sur-Orbe, VD'),
    -- zh3: its own street address (was 0,0)
    ('cmw4a4m2o004jx4hngdo7w2lk', DATE '2011-01-06', 'Hooters, Stauffacherstrasse 96, 8004 Zürich', 0.0::float8, 0.0::float8, 47.3765222::float8, 8.5258944::float8, 'Aussersihl, ZH'),
    -- zh3: its own street address (was 0,0)
    ('cmw4a6h9600npx4hnrv7iq04w', DATE '2014-08-07', 'Il Pantheon, Limmattalstrasse 400, 8049 Zurich', 0.0::float8, 0.0::float8, 47.40532169999999::float8, 8.4801963::float8, 'Höngg, ZH'),
    -- zh3: Lucerne, as the venue says (was 0,0)
    ('cmw4a68im00l9x4hnm0l1e5rg', DATE '2014-03-03', 'Luzern, City centre', 0.0::float8, 0.0::float8, 47.05016819999999::float8, 8.3093072::float8, 'Lucerne, LU'),
    -- zh3: its own street address (was 0,0)
    ('cmw4a6ng000pfx4hnm590k4v1', DATE '2014-12-11', 'Mandarin, Weiningerstrasse 46, 8103 Unterengstringen', 0.0::float8, 0.0::float8, 47.4128818::float8, 8.449605499999999::float8, 'Unterengstringen, ZH'),
    -- zh3: the station (was 0,0)
    ('cmw4a6cn000mdx4hnrng4sby5', DATE '2014-05-18', 'Mittelhäusern station', 0.0::float8, 0.0::float8, 46.8764404::float8, 7.3680601::float8, 'Köniz, BE'),
    -- zh3: its own street address (was 0,0)
    ('cmw4a6xxt00sbx4hn6ey8yar4', DATE '2015-08-01', 'Mr. Pickwick Pub, Löwenpl. 8, Baden', 0.0::float8, 0.0::float8, 47.4729257::float8, 8.308309099999999::float8, 'Baden, AG'),
    -- zh3: the station (was 0,0)
    ('cmw4a46w60003x4hnrqrhgmh3', DATE '2009-08-28', 'Outside Schaffhausen SBB, Train, Station', 0.0::float8, 0.0::float8, 47.6982703::float8, 8.6327708::float8, 'Schaffhausen, SH'),
    ('cmw4a4fco002jx4hn4w5md48y', DATE '2010-07-31', 'Outside Schaffhausen SBB, Train, Station', 0.0::float8, 0.0::float8, 47.6982703::float8, 8.6327708::float8, 'Schaffhausen, SH'),
    ('cmw4a5dev00cjx4hndsgc4uag', DATE '2012-07-28', 'Outside Schaffhausen SBB, Train, Station', 0.0::float8, 0.0::float8, 47.6982703::float8, 8.6327708::float8, 'Schaffhausen, SH'),
    ('cmw4a5v2f00hjx4hn8wnce2t7', DATE '2013-07-03', 'Outside Schaffhausen SBB, Train, Station', 0.0::float8, 0.0::float8, 47.6982703::float8, 8.6327708::float8, 'Schaffhausen, SH'),
    ('cmw4a6gxj00nlx4hnoskx82al', DATE '2014-08-01', 'Outside Schaffhausen SBB, Train, Station', 0.0::float8, 0.0::float8, 47.6982703::float8, 8.6327708::float8, 'Schaffhausen, SH'),
    ('cmw4a6h3100nnx4hng8o58ebg', DATE '2014-08-02', 'Outside Schaffhausen SBB, Train, Station', 0.0::float8, 0.0::float8, 47.6982703::float8, 8.6327708::float8, 'Schaffhausen, SH'),
    ('cmw4a6x5600s3x4hn55rci4e6', DATE '2015-07-19', 'Outside Schaffhausen SBB, Train, Station', 0.0::float8, 0.0::float8, 47.6982703::float8, 8.6327708::float8, 'Schaffhausen, SH'),
    -- zh3: its own address (was 0,0)
    ('cmw4a707l00sxx4hnqxetl71r', DATE '2015-09-11', 'Pfadiheim Birchli, 8840 Einsiedeln, Einsiedeln SZ', 0.0::float8, 0.0::float8, 47.1289505::float8, 8.765615::float8, 'Einsiedeln, SZ'),
    -- zh3: its own street address (was 0,0)
    ('cmw4a7pvj00znx4hnwtc8fhkg', DATE '2017-02-02', 'Restaurant Klus, Witikonerstrasse 15, 8032, Zürich', 0.0::float8, 0.0::float8, 47.36412199999999::float8, 8.5670671::float8, 'Hirslanden, ZH'),
    ('cmw4a7rbl0101x4hn22ekhpp5', DATE '2017-03-04', 'Restaurant Klus, Witikonerstrasse 15, 8032, Zürich', 0.0::float8, 0.0::float8, 47.36412199999999::float8, 8.5670671::float8, 'Hirslanden, ZH'),
    -- zh3: its own street address (was 0,0)
    ('cmw4a6ph200pzx4hnz9jk2fqa', DATE '2015-01-29', 'Restaurant Red Lion, Schaffhauserstrasse 147, 8302 Kloten', 0.0::float8, 0.0::float8, 47.452776::float8, 8.5802855::float8, 'Kloten, ZH'),
    -- zh3: its own street address (was 0,0)
    ('cmw4a7myk00yvx4hnqxnfm811', DATE '2016-12-03', 'Richis Kiosk, Gfellstrasse 20, Zürich', 0.0::float8, 0.0::float8, 47.3505027::float8, 8.518192599999999::float8, 'Wollishofen, ZH'),
    ('cmw4a857a013px4hnrey61987', DATE '2017-12-02', 'Richis Kiosk, Gfellstrasse 20, Zürich', 0.0::float8, 0.0::float8, 47.3505027::float8, 8.518192599999999::float8, 'Wollishofen, ZH'),
    -- zh3: its own street address (was 0,0)
    ('cmw4a7jnk00xzx4hn4brnqy5c', DATE '2016-09-22', 'Santa Lucia, Altstetterstrasse 145, Zürich', 0.0::float8, 0.0::float8, 47.3886989::float8, 8.4869954::float8, 'Altstetten, ZH'),
    -- zh3: its listed town (was 0,0)
    ('cmw4abhk001yzx4hn4xrtyl2m', DATE '2024-09-21', 'See below, ---, Uster', 0.0::float8, 0.0::float8, 47.3482747::float8, 8.717873899999999::float8, 'Uster, ZH'),
    -- zh3: its own street address (was 0,0)
    ('cmw4a67yu00l3x4hnrh9nv1ar', DATE '2014-02-24', 'Spielhaus Bar Restaurant Ey, In der Ey 29, Zürich', 0.0::float8, 0.0::float8, 47.3740404::float8, 8.489936499999999::float8, 'Albisrieden, ZH'),
    -- zh3: its own street address (was 0,0)
    ('cmw4a77ch00utx4hn8k2pb2lq', DATE '2016-02-11', 'Stars And Stripes, Wright-Strasse 9, 8152, Zürich', 0.0::float8, 0.0::float8, 47.4205246::float8, 8.5588166::float8, 'Opfikon, ZH'),
    ('cmw4a8r8s019dx4hny3b4xgms', DATE '2019-01-10', 'Stars And Stripes, Wright-Strasse 9, 8152, Zürich', 0.0::float8, 0.0::float8, 47.4205246::float8, 8.5588166::float8, 'Opfikon, ZH'),
    -- zh3: its own street (was 0,0)
    ('cmw4ab0tc01ulx4hn1m247ypf', DATE '2023-10-05', 'Zürich Saalsporthalle/ Allmend, Islerstrasse', 0.0::float8, 0.0::float8, 47.3565848::float8, 8.5201875::float8, 'Alt-Wiedikon, ZH'),
    -- zh3: the event page linked in the post says Addis Ababa; Meetup lists it as "Online event" (was Vaiaku, Funafuti)
    ('cmw4abq2v0215x4hna002rm9n', DATE '2025-03-14', NULL::text, -8.521147::float8, 179.1962::float8, 9.0191936::float8, 38.7524635::float8, 'Lideta, Addis Ababa'),
    -- zh4: the Zagreb tram stop, used again that year (was Mihaljevac, Ličko-senjska županija)
    ('cmwef4gk3008ncnhnf2b9d1vh', DATE '2012-10-06', 'Mihaljevac', 44.7686997::float8, 15.7179758::float8, 45.84168::float8, 15.97472::float8, 'Gornji Grad - Medveščak, City of Zagreb')
) AS v(id, run_date, venue, old_lat, old_lng, lat, lng, city)
WHERE e.id = v.id
  AND e.date::date = v.run_date
  AND e."locationName" IS NOT DISTINCT FROM v.venue
  AND abs(e.latitude - v.old_lat) < 0.00001
  AND abs(e.longitude - v.old_lng) < 0.00001;

-- 2. Clear (43 rows)
UPDATE "Event" e
SET latitude = NULL, longitude = NULL, "locationCity" = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    -- agnews: no venue; the pin was the middle of British Columbia (was 53.7, -127.6)
    ('cmnqfc2qy00axmdhnd0jpzccf', DATE '2020-04-16', NULL::text, 53.72666931::float8, -127.64762115::float8),
    -- bmh3-bkk: two temples of this name near Bangkok (was Wat Sing, จ.ชัยนาท)
    ('cmq1anwje00cl2khnwk3drh2i', DATE '2006-05-15', 'Near Wat Yai/Wat Sing Tong', 15.2617924::float8, 100.0431355::float8),
    -- bmh3-bkk: many temples of this name (was Tha Chai, จ.ชัยนาท)
    ('cmq1anfwb008l2khnpgjv3tvn', DATE '2004-12-20', 'Wat Saphan', 15.1621703::float8, 100.1241165::float8),
    -- bmh3-bkk: two temples of this name near Bangkok (was Wat Sing, จ.ชัยนาท)
    ('cmq1amuhk003l2khn8c21d1jo', DATE '2003-03-31', 'Wat Sing Tong', 15.2617924::float8, 100.0431355::float8),
    ('cmq1amy69004f2khnjru2f22s', DATE '2003-07-14', 'Wat Sing Tong', 15.2617924::float8, 100.0431355::float8),
    ('cmq1an5n900652khnrg3cs9x1', DATE '2004-02-16', 'Wat Sing Tong', 15.2617924::float8, 100.0431355::float8),
    ('cmq1an6fp006b2khnvmzf8vz7', DATE '2004-03-08', 'Wat Sing Tong', 15.2617924::float8, 100.0431355::float8),
    ('cmq1angsj008t2khn0on3k0bj', DATE '2005-01-17', 'Wat Sing Tong', 15.2617924::float8, 100.0431355::float8),
    ('cmq1ao12p00dr2khnw2cu0tot', DATE '2006-10-09', 'Wat Sing Tong', 15.2617924::float8, 100.0431355::float8),
    -- bmh3-tx: exit number only (was Madisonville, TX)
    ('cmoeiygu5006nmahnxzom1tnb', DATE '2010-03-20', 'I-45 Exit 79', 30.9784685::float8, -95.8952656::float8),
    -- cambridge-h3: venue 'Mystery, MYS TRY'; the pin was in the sea off Southwold (was Southwold, England)
    ('cmw58lj8k00pxwfhnchtul5e5', DATE '2015-08-16', 'Seaside Run', 52.327231::float8, 1.694159::float8),
    ('cmw58mp98010vwfhnygc2yb0x', DATE '2019-05-26', 'Mystery', 52.327231::float8, 1.694159::float8),
    ('cmw58nvsu01bzwfhnfcd4e8ib', DATE '2023-06-18', 'Mystery', 52.327231::float8, 1.694159::float8),
    -- donnington-h3: no town given (was Leyland, England)
    ('cmw57xijx001bcohnexb8dpsp', DATE '1977-04-21', 'The Stag', 53.6886417::float8, -2.6978483::float8),
    -- donnington-h3: the kennel used three pubs of this name (was Mitton, England)
    ('cmw585ym901q3cohni771tg9x', DATE '2002-10-27', 'The Three Fishes', 53.8466661::float8, -2.435763::float8),
    -- filth-h3: a private home in Amsterdam, not the South Carolina address (was 32.2, -80.8)
    ('cmw49zm2p00hoxhhnefpvz8jm', DATE '2014-02-15', 'Off the Rails''s place (RLD), details to follow., 19 Edgewater Cir, Bluffton, 2991085, United States Of America', 32.2373::float8, -80.81379::float8),
    -- h5-gb: a trip to Spain; the postcode is not real (was Charlton-All-Saints, England)
    ('cmxe49dbq02ql3ihngxf4h9t2', DATE '2025-05-11', 'Spain', 51.0199649::float8, -1.7605627::float8),
    -- jah3: the geocoder has no Orange Bay in Portland (was Orange Bay, Hanover Parish)
    ('cmw4ea5r600pvrmhn6tro4bo1', DATE '2022-08-28', 'Pretty Beach, Wharf Rd, Orange Bay, Portland', 18.3666403::float8, -78.3047407::float8),
    -- lvh3-gb: place not identified (was 52.9, -3.0)
    ('cmr9r97q8005058hn1gwv9sb0', DATE '2003-12-08', 'St Martins', 52.9203841::float8, -3.0135562::float8),
    -- nawwh3: virtual run (was 38.8, -106.5)
    ('cmmk000e500ui04l1xs8rx990', DATE '2020-03-25', 'For this very first running of the Virtual NAWW, your task is to go for a run, bike, hike, or walk and remember the strangest thingÂ you saw in the midst of the zombie apocalypse. Share your stories with us starting at 8pm!', 38.7945952::float8, -106.5348379::float8),
    -- nych3: no venue was set (was New Orleans, LA)
    ('cmmjzzumh00p404l1vp80wavj', DATE '2021-09-01', 'New start location for Wednesday 9/1 is being urgently determined', 29.9508941::float8, -90.07583559999999::float8),
    -- pgh3: local place not identified (was Baclaran, NCR)
    ('cmw568jbo0077hvhn0fxn55ms', DATE '2010-12-26', 'Baclaran', 14.52475::float8, 120.9847642::float8),
    -- pgh3: local place not identified (was San Juan, Calabarzon)
    ('cmw56d739019fhvhnhkha2rwa', DATE '2024-02-03', 'Kalayaan', 14.3235584::float8, 121.4775674::float8),
    ('cmw56771q000k08jpokhoh7x4', DATE '2026-10-10', 'Kalayaan', 14.3235584::float8, 121.4775674::float8),
    -- pgh3: local place not identified (was San Juan, Calabarzon)
    ('cmw56dxyv01fjhvhn3km89upg', DATE '2026-02-28', 'Kalayaan Taas', 14.3235584::float8, 121.4775674::float8),
    -- pgh3: local place not identified (was Lucutan, Calabarzon)
    ('cmw56bjba00vnhvhnt1dtcjaw', DATE '2019-02-23', 'Lucutan', 14.150611::float8, 121.70387::float8),
    -- pgh3: local place not identified (was Magliman, Central Luzon)
    ('cmw56dlv301cthvhnzxi2d7ng', DATE '2025-03-29', 'Maniknik taas', 15.0302102::float8, 120.6685203::float8),
    -- summit: two or more Black River sites near Chester NJ (was Black River, St. Elizabeth Parish)
    ('cmlk10ta301lj04latad4ry3u', DATE '2014-05-05', 'Black River', 18.0335359::float8, -77.85673799999999::float8),
    -- summit: no venue given (was 23.6, -102.6)
    ('cmlk10pb5017e04laakzny66t', DATE '2016-09-24', 'Mexican Independence Celebration', 23.634501::float8, -102.552784::float8),
    -- th3: place not identified (was Monmouth, IL)
    ('cmmmiszr200a404jxfpam5znk', DATE '2018-11-15', 'Danny''s Tap Room', 40.9112426::float8, -90.64965529999999::float8),
    -- w3h3: a private home (was Agoura Hills, CA)
    ('cmlrj50l6002o04ie42rogkcl', DATE '2025-07-02', 'Doggy''s old place!', 34.114617::float8, -118.778185::float8),
    -- wsh3-ch: Meetup lists them as "Online event" and sends its placeholder point (was Vaiaku, Funafuti)
    ('cmw4a3e1y00ctqjhnomposfmn', DATE '2020-04-18', NULL::text, -8.521147::float8, 179.1962::float8),
    ('cmw4a3e8n00cvqjhnhbve1l9h', DATE '2020-05-16', NULL::text, -8.521147::float8, 179.1962::float8),
    ('cmw4a3mjs00fbqjhns773w4sk', DATE '2024-02-17', NULL::text, -8.521147::float8, 179.1962::float8),
    -- zh3: one cancelled run and one online circle (was Perdana Botanical Gardens, Federal Territory of Kuala Lumpur)
    ('cmw4a9da001f5x4hnrzg48vfh', DATE '2020-03-19', 'Kuala Lumpur, FE', 3.139003::float8, 101.68685::float8),
    ('cmw4a9e4f01ffx4hnm8nl1oqz', DATE '2020-04-23', 'Kuala Lumpur, FE', 3.139003::float8, 101.68685::float8),
    -- zh3: Meetup lists them as "Online event" and sends its placeholder point (was Vaiaku, Funafuti)
    ('cmw4a9dwa01fdx4hn5i01dp65', DATE '2020-04-16', NULL::text, -8.521147::float8, 179.1962::float8),
    ('cmw4a9ejr01fjx4hncz1giwhq', DATE '2020-05-07', NULL::text, -8.521147::float8, 179.1962::float8),
    ('cmw4a9eqy01flx4hn4r9mqe3j', DATE '2020-05-14', NULL::text, -8.521147::float8, 179.1962::float8),
    ('cmw4a9ext01fnx4hn2kgtxkzf', DATE '2020-05-21', NULL::text, -8.521147::float8, 179.1962::float8),
    ('cmw4a9f5801fpx4hnvbqjlyhr', DATE '2020-05-28', NULL::text, -8.521147::float8, 179.1962::float8),
    ('cmw4a9qoz01ipx4hnwuti7a66', DATE '2021-02-27', NULL::text, -8.521147::float8, 179.1962::float8),
    -- zh3: an online circle (was 15, Tokyo)
    ('cmw4a9eci01fhx4hnnlectdhf', DATE '2020-04-30', NULL::text, 35.662148::float8, 139.69894::float8)
) AS v(id, run_date, venue, old_lat, old_lng)
WHERE e.id = v.id
  AND e.date::date = v.run_date
  AND e."locationName" IS NOT DISTINCT FROM v.venue
  AND abs(e.latitude - v.old_lat) < 0.00001
  AND abs(e.longitude - v.old_lng) < 0.00001;

-- 3. Remove the stored map link of the Agnews and East Bay runs above: it is the wrong point (2 rows)
UPDATE "Event" e
SET "locationAddress" = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    ('cmnqfc2qy00axmdhnd0jpzccf', DATE '2020-04-16', 'https://maps.google.com/?q=53.72666931,-127.64762115'),
    ('cmoufnnbv00ax6whn0h05jhbm', DATE '2024-07-21', 'https://maps.google.com/?q=41.77783966,-123.03679657')
) AS v(id, run_date, link)
WHERE e.id = v.id
  AND e.date::date = v.run_date
  AND e."locationAddress" = v.link;

COMMIT;
