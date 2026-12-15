-- Pin 290 more runs that had none, and move 90 pins to the place the run's own short map link names.
--
-- These short links open a place by name and address, with no coordinates in the URL, so merge could not read a
-- point from them. The URL does carry Google's id for the place (ftid, or 1s0x...:0x... in the data part). Each
-- id was turned into a place_id and looked up with the Geocoding API. Checked on 40 links whose URL also has
-- the point: all within 45 m. A few links were typed into the venue text or cut short; those were cleaned
-- and resolved first, and some of them give a point directly.
--
-- Moves are only pins 250 m or more from the link. Left as they are: links to the bar after the run or another
-- venue, a pin at the source's own coordinates, cancelled runs, a link to a whole neighbourhood, and Hanoi pins already at the named trail area
-- (their link is the bus pick-up; it replaces only generic city-centre pins and one in the wrong district).
--
-- Part 1 names each run's town as merge would. Part 2 replaces the town label that belonged to the old pin;
-- an empty one stays empty, and "Bukit Jambul" and "Miaoli" keep the name the run itself uses.
--
-- DATA-ONLY. Each row is guarded on its date, venue name and old pin (or the lack of one), so a re-run
-- changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Add a pin (290 rows)
UPDATE "Event" e
SET latitude = v.lat, longitude = v.lng, "locationCity" = v.city,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    -- abqh3
    ('cmnq3s15p002y04laja1kwvkk', DATE '2023-04-29', 'UNMH Land''s West Parking Lot', 35.0942124::float8, -106.6296382::float8, 'Albuquerque, NM'),
    ('cmnq3sf8l007o04laj5x069h2', DATE '2024-01-20', 'Dropped pin', 35.1588379::float8, -106.6940528::float8, 'Albuquerque, NM'),
    ('cmnq3sfdv007s04la0o4l1f9e', DATE '2024-01-27', 'Gravity Bound Brewing', 35.0924711::float8, -106.6486949::float8, 'Albuquerque, NM'),
    ('cmnq3sgky008c04larfvje54v', DATE '2024-03-02', 'ttps://maps.app.goo.gl/4thsaDYjmUjxjwqK8', 35.2317567::float8, -106.6114013::float8, 'Corrales, NM'),
    ('cmnq3shhh008o04lae4k74h8u', DATE '2024-03-23', NULL::text, 35.16255900000001::float8, -106.636413::float8, 'Los Ranchos de Albuquerque, NM'),
    ('cmnq3shtp008u04lap39difur', DATE '2024-03-30', NULL::text, 35.0907707::float8, -106.6028738::float8, 'Albuquerque, NM'),
    ('cmnq3sjki009g04lae345bjuu', DATE '2024-05-04', NULL::text, 35.0948654::float8, -106.5645909::float8, 'Albuquerque, NM'),
    ('cmnq3sjpy009k04la4kxryowf', DATE '2024-05-11', 'Hoffman Park', 35.1113627::float8, -106.5462539::float8, 'Albuquerque, NM'),
    ('cmnq3sox100bm04la7756amgp', DATE '2024-09-07', NULL::text, 35.0942124::float8, -106.6296382::float8, 'Albuquerque, NM'),
    ('cmnhuaimi000i04l1v5e1yojb', DATE '2025-05-03', NULL::text, 35.1717233::float8, -106.5515018::float8, 'Albuquerque, NM'),
    ('cmnhuaj0o000m04l1r3xlsq0i', DATE '2025-05-10', 'Location:', 35.0942124::float8, -106.6296382::float8, 'Albuquerque, NM'),
    ('cmnhuam26001c04l106epxk9m', DATE '2025-06-21', NULL::text, 35.0479102::float8, -106.3523055::float8, 'Tijeras, NM'),
    ('cmnhuatpv003i04l1p4zhx4ej', DATE '2025-10-25', 'Menual Trailhead', 35.1050018::float8, -106.4883153::float8, 'Albuquerque, NM'),
    ('cmorzji16003h04juz49yjwlx', DATE '2026-05-30', 'near Unser /Cherry Rd NE (Must be in Rio Rancho)', 35.2856413::float8, -106.7110714::float8, 'Rio Rancho, NM'),
    -- ah3-hi
    ('cmoxaboak02slvfhnzy22rcp0', DATE '2023-11-18', 'Location:', 21.4801135::float8, -158.0159322::float8, 'Mililani Mauka, HI'),
    ('cmwb494fe001z08jma3y51v7o', DATE '2026-11-14', NULL::text, 21.4301666::float8, -157.9387916::float8, 'Pearl City, HI'),
    -- bah3
    ('cmnw2dh1c000404lalzmuc9v5', DATE '2025-04-20', NULL::text, 39.2355556::float8, -76.7329498::float8, 'Catonsville, MD'),
    ('cmnw2dka6000w04lajzvn3qy7', DATE '2025-07-27', NULL::text, 38.9696891::float8, -76.90464089999999::float8, 'East Riverdale, MD'),
    ('cmnw2dm0q001g04laxssiqp5o', DATE '2025-10-05', NULL::text, 39.60097570000001::float8, -75.93958409999999::float8, 'North East, MD'),
    ('cmnw2dmtw001q04larkrk8zpb', DATE '2025-11-09', NULL::text, 39.0545019::float8, -77.043251::float8, 'Wheaton-Glenmont, MD'),
    ('cmlyt460r001t04jpybfrh9os', DATE '2026-02-15', 'https://maps.app.goo.gl/zDe2CkHmG8hvAFvm7?g_st=ic', 39.0274797::float8, -76.4290793::float8, 'Annapolis, MD'),
    ('cmpak45qs000u04l4zdrj2bcz', DATE '2026-07-05', NULL::text, 39.01935395002225::float8, -76.7641462999586::float8, 'Bowie, MD'),
    -- bh4
    ('cmnqy82sa001h04l5opu8z8nh', DATE '2026-11-18', 'Meramec Community College-West Parking Lot', 38.5686052::float8, -90.42400669999999::float8, 'Kirkwood, MO'),
    -- bmh3-tx
    ('cmmtj9y8l000i04l5egq4x7gm', DATE '2025-11-22', 'Start relocated to here.', 30.267091599999997::float8, -95.5713555::float8, 'Montgomery, TX'),
    ('cmn98fjn400dm04k0ovd6v69y', DATE '2026-07-18', NULL::text, 29.8297621::float8, -95.6177046::float8, 'Houston, TX'),
    -- boh3
    ('cmmhwwvh701b604jxbkfr41z5', DATE '2024-04-15', 'https://maps.app.goo.gl/i8uBav7Br8g3WvZR8', 42.3363889::float8, -71.1879444::float8, 'Newton, MA'),
    -- brh3
    ('cmmjzz5za007704l1ggu6qkbu', DATE '2024-02-05', 'The Owl Farm, 9th St near 5th Ave', 40.6695658::float8, -73.986655::float8, 'Brooklyn, NY'),
    -- bth3
    ('cmoh6lh4t0011kzhnfrhkqnom', DATE '2020-09-10', NULL::text, 13.7123392::float8, 100.5933117::float8, 'Phra Khanong, Bangkok'),
    ('cmoh6li6k001bkzhnag28all2', DATE '2020-10-22', NULL::text, 13.7497146::float8, 100.5306278::float8, 'Thanon Phetchaburi, Bangkok'),
    -- c2h3
    ('cmogl0p1t00gpoahn0ksdrr5f', DATE '2024-06-22', NULL::text, 27.6007115::float8, -97.21675789999999::float8, 'Corpus Christi, TX'),
    ('cmogl0xg900jloahnd8owas7x', DATE '2025-03-08', NULL::text, 27.82375161383137::float8, -97.39225482452217::float8, 'Corpus Christi, TX'),
    ('cmmqbeku5001t04l2cbhn4e2s', DATE '2025-04-19', NULL::text, 27.71096565006936::float8, -97.34812845030616::float8, 'Corpus Christi, TX'),
    ('cmmqbemlu003p04l282bp4nop', DATE '2025-10-10', NULL::text, 27.828632::float8, -97.0524648::float8, 'Port Aransas, TX'),
    -- capital-h3-au
    ('cmnrlss68000804l88oqq9inx', DATE '2025-05-04', NULL::text, -35.3435898::float8, 149.0901264::float8, 'Phillip, ACT'),
    ('cmnrlstge000g04l8arb88c10', DATE '2025-06-02', NULL::text, -35.323864::float8, 149.0322138::float8, 'Wright, ACT'),
    ('cmnrlswzi001c04l8iybeopve', DATE '2025-09-22', 'Mercure Hotel', -35.2758361::float8, 149.1427373::float8, 'Braddon, ACT'),
    -- clh3-sd
    ('cmn1x55ne004k04l4g671h4hi', DATE '2025-06-02', 'The Rail', 32.7468303::float8, -117.1607394::float8, 'San Diego, CA'),
    ('cmn1x57i7004y04l4yl4j7vz2', DATE '2025-06-09', 'Aero Club', 32.7381483::float8, -117.176468::float8, 'San Diego, CA'),
    ('cmn1x5bzi006404l4kac0jusq', DATE '2025-07-07', 'MAZARA', 32.729833::float8, -117.1298171::float8, 'San Diego, CA'),
    ('cmn1x5u0v00as04l4i06709w5', DATE '2025-10-20', 'The High Dive', 32.7791744::float8, -117.2073135::float8, 'San Diego, CA'),
    ('cmn1x5y4000by04l4vz216dut', DATE '2025-11-17', 'Paradise Bar and grill', 32.7480812::float8, -117.2026824::float8, 'San Diego, CA'),
    -- coeh3
    ('cmxitr2f4000708lboa23j68b', DATE '2026-01-18', 'Four Firs Woodbury Common', 50.6691257::float8, -3.3713735::float8, 'Budleigh Salterton, England'),
    ('cmxitr6s1000t08lbhwbo1yk3', DATE '2026-05-17', 'Model Airplane Car Park Woodbury Common', 50.66906549999999::float8, -3.3631513::float8, 'Colaton Raleigh, England'),
    ('cmw4do749004g07jxbn73ppez', DATE '2026-06-21', 'Four FirsWoodbury Common', 50.6691257::float8, -3.3713735::float8, 'Budleigh Salterton, England'),
    -- crh3
    ('cmnw0epcb000a04la70v3f7ps', DATE '2026-02-28', NULL::text, 19.9210357::float8, 100.0461807::float8, 'Pha Ngam, จ.เชียงราย'),
    -- dh3-ae
    ('cmqsgvcdc001g8nhneyeb5x7x', DATE '2025-12-14', NULL::text, 24.9998831::float8, 55.30721579999999::float8, 'Al Yalayis 1, Dubai'),
    ('cmqsgv8ki00048nhnn4urfutd', DATE '2026-06-14', NULL::text, 24.9998831::float8, 55.30721579999999::float8, 'Al Yalayis 1, Dubai'),
    ('cmtn9j8c2006104l813ng0a7u', DATE '2026-09-13', NULL::text, 24.9998831::float8, 55.30721579999999::float8, 'Al Yalayis 1, Dubai'),
    -- dh3-co
    ('cmoglcewn002lp6hncv5ctpy0', DATE '2024-09-01', NULL::text, 39.82649900000001::float8, -104.9430369::float8, 'Commerce City, CO'),
    ('cmoglci760039p6hn2tf9our1', DATE '2025-01-19', NULL::text, 39.7277178::float8, -104.9813524::float8, 'Denver, CO'),
    ('cmoglcjbt003hp6hnpljurcu1', DATE '2025-02-07', NULL::text, 39.7499593::float8, -104.9996918::float8, 'Denver, CO'),
    ('cmncfn8en000f04ibrglxzk72', DATE '2025-05-25', NULL::text, 39.62757800000319::float8, -105.0029157500587::float8, 'Englewood, CO'),
    ('cmncfn8hm000j04ib9d8xsidt', DATE '2025-07-06', NULL::text, 39.62757800000319::float8, -105.0029157500587::float8, 'Englewood, CO'),
    ('cmn0wbjjb000h04l28lmtsxcp', DATE '2026-03-15', NULL::text, 39.6865263::float8, -104.9625616::float8, 'Denver, CO'),
    ('cmotewxc4000w04jm66frmaz4', DATE '2026-05-05', NULL::text, 39.6661459::float8, -104.8644803::float8, 'Aurora, CO'),
    ('cmoq75w8a000304jstwthrrbj', DATE '2026-05-09', NULL::text, 39.7694998::float8, -104.9705494::float8, 'Denver, CO'),
    ('cmufs467e000l04jp4acflyeu', DATE '2026-09-27', NULL::text, 39.6846958::float8, -104.8425171::float8, 'Aurora, CO'),
    -- dst-h3
    ('cmqzkfcfd00xm5chnttmhfqku', DATE '2019-04-16', NULL::text, 48.7515605::float8, 9.1890872::float8, 'Waldau, BW'),
    ('cmqzkins801n85chn4pljl44w', DATE '2024-02-06', NULL::text, 48.77337319999999::float8, 9.1811914::float8, 'Rathaus, BW'),
    ('cmqzkiole01nc5chnbsd7ydgb', DATE '2024-02-13', NULL::text, 48.73747::float8, 9.113710099999999::float8, 'Österfeld, BW'),
    ('cmqzkjyv501wm5chna1ygnqgr', DATE '2025-09-02', NULL::text, 48.7326784::float8, 9.107959::float8, 'Vaihingen-Mitte, BW'),
    ('cmn6674a7001204labr7c1y1s', DATE '2026-02-03', 'Stuttgart, Germany', 48.7008991::float8, 9.213317::float8, 'Plieningen, BW'),
    ('cmn6677he002q04la8mh9l1si', DATE '2026-04-07', 'Stuttgart, Germany', 48.7469981::float8, 9.2041642::float8, 'Sillenbuch, BW'),
    ('cmnpccnki000804jp2oqih5qm', DATE '2026-06-30', 'Stuttgart, Germany', 48.8079773::float8, 9.2214495::float8, 'Kurpark, BW'),
    ('cmpojvew8001904l54m4gjktx', DATE '2026-08-25', 'Stuttgart, Germany', 48.7723747::float8, 9.1336154::float8, 'Kräherwald, BW'),
    ('cmo3cvutw001204l46lq8nfpe', DATE '2026-09-15', 'Stuttgart, Germany', 48.7649049::float8, 9.1348712::float8, 'Kräherwald, BW'),
    -- flour-city
    ('cmmr2gdny001a04ju2syvzibo', DATE '2026-04-30', NULL::text, 43.07017849600278::float8, -77.81940490328552::float8, 'North Chili, NY'),
    ('cmmsfik2o00u804jty0q8oqti', DATE '2026-07-09', NULL::text, 43.0341886::float8, -77.5634196::float8, 'Henrietta, NY'),
    -- fm-stgt
    ('cmqzkijok01mk5chnz1z538mu', DATE '2023-12-27', NULL::text, 48.717009::float8, 9.142607::float8, 'Möhringen-Süd, BW'),
    -- gch3
    ('cmolk117q000804jvm1ky0sp0', DATE '2026-05-02', NULL::text, 30.63826665000463::float8, -87.8572491000162::float8, 'Daphne, AL'),
    -- ggfm
    ('cmljgcop6001104kwmcmkyrzs', DATE '2025-09-26', '30 Love, 13th St and 3rd Ave', 40.7328144::float8, -73.987873::float8, 'Manhattan, NY'),
    ('cmlel94s8001vham9lk9jpezp', DATE '2026-03-06', 'Wide Shut Bar, Houston and LaGuardia', 40.7272458::float8, -73.99994670000001::float8, 'Manhattan, NY'),
    ('cmljgcp2l001z04kwyld6tncr', DATE '2026-05-29', 'One Star, 24th between 6th and 7th', 40.7444774::float8, -73.99419019999999::float8, 'Manhattan, NY'),
    ('cmlk10a2y003v04lakjl94g9r', DATE '2026-09-25', 'Heidelberg', 40.7774408::float8, -73.951729::float8, 'Manhattan, NY'),
    -- h4-tx
    ('cmqzl4exz03jeoshnafyrrplq', DATE '2024-11-09', NULL::text, 29.7787459::float8, -95.38548::float8, 'Houston, TX'),
    ('cmn3qa6a7003q04l2fsa9lf6q', DATE '2025-06-01', NULL::text, 29.82345729999999::float8, -95.41049380000001::float8, 'Houston, TX'),
    ('cmn3qayql00ju04l2sn0qe75h', DATE '2026-04-02', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qayxi00k404l2weu5bz0h', DATE '2026-04-09', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qaz9000kk04l27rahx1fc', DATE '2026-04-16', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qazeh00ks04l2aanrqule', DATE '2026-04-23', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qazkp00l404l2iy4ny591', DATE '2026-04-30', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qazrx00lg04l2s3er4em0', DATE '2026-05-07', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qazz800lu04l2n2qimmng', DATE '2026-05-14', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb05e00m404l2c4otx8iy', DATE '2026-05-21', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb0bx00mg04l2bnttbl6y', DATE '2026-05-28', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb0ht00mq04l2witwuvak', DATE '2026-06-04', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb10e00ng04l26iuk6802', DATE '2026-06-18', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb17100ns04l2dh7jw2pj', DATE '2026-06-25', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb1bx00o204l2gus2lmuf', DATE '2026-07-02', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb1kj00og04l2i1j3d4wx', DATE '2026-07-09', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb1q800os04l2j9294vki', DATE '2026-07-16', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb1v500p204l2l56qabbp', DATE '2026-07-23', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb20w00pc04l2km63w85c', DATE '2026-07-30', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb29l00pq04l23z934llh', DATE '2026-08-06', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb2g100q204l2eiivzotr', DATE '2026-08-13', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb2lh00qe04l20q5xcwjo', DATE '2026-08-20', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb2q000qo04l2nea9xo6g', DATE '2026-08-27', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb2v000r004l2fnhwzc5u', DATE '2026-09-03', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb32000re04l2m62p8wwy', DATE '2026-09-10', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb37j00rq04l2uv0yqm4e', DATE '2026-09-17', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb3c000s004l2jij9jyiz', DATE '2026-09-24', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb3gs00sb04l2a0dlhklv', DATE '2026-10-01', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb3o700sn04l2j548xfcb', DATE '2026-10-08', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb3u700t104l2joayqj8t', DATE '2026-10-15', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb3z600tb04l20eswkaj6', DATE '2026-10-22', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb44000tn04l2w6u4mwxr', DATE '2026-10-29', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb48l00tx04l2dxfma2qw', DATE '2026-11-05', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb4ha00ud04l2zb4kd9an', DATE '2026-11-12', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb4lc00un04l2up8eq0v4', DATE '2026-11-19', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb4qd00uz04l2afqqvcmr', DATE '2026-11-26', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb4v000v904l2nvo6er6l', DATE '2026-12-03', NULL::text, 29.7647519::float8, -95.4401304::float8, 'Houston, TX'),
    ('cmn3qb53500vp04l2bo9dtw4i', DATE '2026-12-10', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb5df00wb04l2rtirrubz', DATE '2026-12-24', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb5h700wj04l2rr5z8ymu', DATE '2026-12-31', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb5pl00wx04l2fdresr8f', DATE '2027-01-07', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb5v900x904l2w95xku90', DATE '2027-01-14', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb60j00xl04l2pgo2pixm', DATE '2027-01-21', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb66800xv04l2zmcvg5td', DATE '2027-01-28', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb6ho00y704l2yggfyl7p', DATE '2027-02-04', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb6p600yl04l2j4zsi6iu', DATE '2027-02-11', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb6u100yx04l26fzytftj', DATE '2027-02-18', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb6yo00z704l288mcg3i7', DATE '2027-02-25', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb74k00zj04l2cwlev65z', DATE '2027-03-04', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb7bn00zx04l2ccszzbso', DATE '2027-03-11', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn3qb7hj010904l27i9wg6u3', DATE '2027-03-18', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmn7wcu8o001j04jvv3duman1', DATE '2027-03-25', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmnhuancc000204js7kg9fycp', DATE '2027-04-01', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmnqld8di000404joyn5jnz4t', DATE '2027-04-08', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmo0lg6x0000204lbk198m68z', DATE '2027-04-15', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmoau3rhg000504kvamr8ibya', DATE '2027-04-22', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmoku7zwj00ui04ldxewnscdg', DATE '2027-04-29', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmouuahld001b04l707glbk70', DATE '2027-05-06', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmp4udeip001704jo0kvypwra', DATE '2027-05-13', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmpeugcxh000e04k34te1v5ao', DATE '2027-05-20', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmpoujaiq001c04l7vgv851uq', DATE '2027-05-27', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmpyum9e7000n04l8no638lme', DATE '2027-06-03', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmq8up50i000k04i9bncebr07', DATE '2027-06-10', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmqius33v000g04l8erfook4n', DATE '2027-06-17', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmqsuv21p000n04lbkl4nxq2z', DATE '2027-06-24', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmr2ssb91000204l8vw530fu1', DATE '2027-07-01', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmrcv0ubt000l04igcoussrld', DATE '2027-07-08', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmrmv3vmc000m04kvzwkrrear', DATE '2027-07-15', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmrwv6w6v000j04kvnbivm5j6', DATE '2027-07-22', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cms6v9uqf000m04jvivx0gift', DATE '2027-07-29', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmsgvcrl1000i04l432x3fnnk', DATE '2027-08-05', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmsqvfsa3002r04l5g3p83qfb', DATE '2027-08-12', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmt0viwbn000l04l5t34jpl3a', DATE '2027-08-19', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmtavlrt7001d04k1dfjpkgz2', DATE '2027-08-26', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmtkvoqq1001204l7jrbgts0k', DATE '2027-09-02', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmtuvrpk0000n04l2y2n9vi6e', DATE '2027-09-09', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmu4vujqm000k04lgm404s9ap', DATE '2027-09-16', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmuevxoa4000j04l6t8v3fs6r', DATE '2027-09-23', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmuow0m5l000j04l64o9ndwsr', DATE '2027-09-30', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmuyw3ja5002s04js0648t8sb', DATE '2027-10-07', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmv8w6psn001504l3rii42ljg', DATE '2027-10-14', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmviw9k4l001204jsehk49279', DATE '2027-10-21', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmvswcfjg000i04jqdz53kb6w', DATE '2027-10-28', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmw2wfebt000l04l2b67ewpnk', DATE '2027-11-04', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmwcwi8kr000z08k2c5vvfi0v', DATE '2027-11-11', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmwmwlc4v001408l6bh9xah98', DATE '2027-11-18', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmwwwodsq002b07i6enh0c3g0', DATE '2027-11-25', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmx6um98b001n08jyn9wxegkq', DATE '2027-12-02', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    ('cmxgsk51g001b08l0jm9x7k3l', DATE '2027-12-09', NULL::text, 29.7652467::float8, -95.44576939999999::float8, 'Houston, TX'),
    -- hanoi-h3
    ('cmw55zngo002a08lbz2e5s00k', DATE '2026-11-07', '8 Hai Bà Trưng Street, Hoàn Kiếm District', 21.0238434::float8, 105.8560678::float8, 'Cua Nam, Ha Noi'),
    -- hch3
    ('cmw6ltgny01qzpphn5rnvblne', DATE '2025-03-08', NULL::text, 31.031941::float8, -97.608441::float8, 'Harker Heights, TX'),
    ('cmw6lthb601r3pphnj6pbaq3y', DATE '2025-03-22', NULL::text, 31.0932718::float8, -97.3265516::float8, 'Temple, TX'),
    ('cmw6ltk6z01rtpphngu8zhpdt', DATE '2025-07-26', NULL::text, 31.0411377::float8, -97.67263849999999::float8, 'Killeen, TX'),
    ('cmw6llafu002008l7vwc5lq8g', DATE '2026-10-03', NULL::text, 31.3342487::float8, -97.46785899999999::float8, 'Moody, TX'),
    -- hhhpenang
    ('cmnqh2z4z000m04jsqtd5wxqm', DATE '2026-06-18', 'Bkt Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmrwiealg002a04l29rg8uwd3', DATE '2026-09-03', 'Bkt Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmrwieamk002c04l26vq8bk1u', DATE '2026-09-10', 'Bkt Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmsusytfs003w04l1lviutc76', DATE '2026-10-29', 'Bkt Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmsusythg004004l1f5q7vog5', DATE '2026-11-12', 'Bkt Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    -- hoth3-humpin
    ('cmw6lsf6301ilpphnwh69l0jd', DATE '2021-08-18', 'Dropped pin', 31.0709415::float8, -97.6603088::float8, 'Harker Heights, TX'),
    -- humpin-sd
    ('cmn1x5ilo007q04l4ok1d1031', DATE '2025-08-10', NULL::text, 32.8886432::float8, -117.2511266::float8, 'San Diego, CA'),
    ('cmn1x5o4z009804l48edytd46', DATE '2025-09-14', 'Lake Murray Recreational Area', 32.7850927::float8, -117.0416129::float8, 'San Diego, CA'),
    ('cmn1x5sq100ae04l4ip59503y', DATE '2025-10-12', 'Ok', 32.9064941::float8, -117.2060776::float8, 'San Diego, CA'),
    ('cmo0cvfiy000204jskpcygrxq', DATE '2026-03-15', 'Visitor centers loop trail head, overflow parking', 32.8175301::float8, -117.0594567::float8, 'San Diego, CA'),
    -- lah3
    ('cmmzbpn5m001004jybqiep1mx', DATE '2026-03-28', NULL::text, 34.1800125::float8, -118.4722081::float8, 'Los Angeles, CA'),
    -- lds-h3
    ('cmnwb4gky000204jxqvvvthlb', DATE '2025-06-19', NULL::text, 40.7494571::float8, -111.8945389::float8, 'Salt Lake City, UT'),
    -- madisonh3
    ('cmpn0aym3021004jrkuh6j59r', DATE '2022-06-04', 'Firemen''s Park
(608) 821-8350', 43.1002446::float8, -89.509241::float8, 'Middleton, WI'),
    -- marinh3
    ('cmpn043v8003jqvhnziyde3ll', DATE '2019-02-09', 'China Camp: Turtleback Nature Trail', 38.0076842::float8, -122.4904427::float8, 'Santa Venetia, CA'),
    -- mh4-sd
    ('cmn1x5cls006a04l44fppapdw', DATE '2025-07-12', 'The Hole in the Wall', 32.743608::float8, -117.210639::float8, 'San Diego, CA'),
    -- mihi-huha
    ('cmoglczr0005sp6hnglwdfj67', DATE '2023-06-21', NULL::text, 39.7128076::float8, -104.9465889::float8, 'Denver, CO'),
    ('cmogld76i006pp6hn6mo34qp8', DATE '2023-09-27', NULL::text, 39.6841027::float8, -104.9514147::float8, 'Denver, CO'),
    ('cmogldaag0071p6hnsjdskhex', DATE '2023-10-25', NULL::text, 39.7452737::float8, -105.0170844::float8, 'Denver, CO'),
    ('cmogldkg8008bp6hn5a6lnj59', DATE '2024-03-06', NULL::text, 39.6596113::float8, -104.9381876::float8, 'Denver, CO'),
    ('cmogldlwq008ip6hn87y5qso4', DATE '2024-03-20', NULL::text, 39.6254718::float8, -104.8989866::float8, 'Denver, CO'),
    ('cmogldp7h008vp6hn3upet0ew', DATE '2024-05-01', NULL::text, 39.6684705::float8, -104.8235701::float8, 'Aurora, CO'),
    ('cmogldqg2008zp6hnvu19p75i', DATE '2024-05-15', NULL::text, 39.7063746::float8, -104.9354175::float8, 'Glendale, CO'),
    ('cmoglduy9009hp6hnim57b1wd', DATE '2024-07-03', NULL::text, 39.65874035122472::float8, -104.838652250012::float8, 'Aurora, CO'),
    ('cmogldwcu009pp6hnwn8oozk2', DATE '2024-07-24', NULL::text, 39.8858676::float8, -105.0559304::float8, 'Westminster, CO'),
    ('cmogldwwz009sp6hnpgrtrknu', DATE '2024-07-31', NULL::text, 39.6737182::float8, -104.8950952::float8, 'Four Square Mile, CO'),
    ('cmogle89n00b5p6hne67tytpb', DATE '2024-12-11', NULL::text, 39.6782672::float8, -104.9666989::float8, 'Denver, CO'),
    ('cmogledh800bup6hnsvy4u4yi', DATE '2025-03-12', NULL::text, 39.8552673::float8, -104.9883563::float8, 'Thornton, CO'),
    ('cmoglee6300bxp6hnhixvklfb', DATE '2025-03-19', NULL::text, 39.753134::float8, -105.0534522::float8, 'Edgewater, CO'),
    ('cmogleg2600c4p6hnvvhxmi8a', DATE '2025-04-09', NULL::text, 39.6591325::float8, -104.8787169::float8, 'Denver, CO'),
    ('cmogleijx00cip6hnr90i9adt', DATE '2025-04-30', NULL::text, 39.6684705::float8, -104.8235701::float8, 'Aurora, CO'),
    ('cmoglej1m00ckp6hndfgmayxh', DATE '2025-05-07', NULL::text, 39.8223069::float8, -105.0348125::float8, 'Westminster, CO'),
    ('cmogleqjg00dgp6hnjn79i34n', DATE '2025-07-30', NULL::text, 39.711747::float8, -104.9870972::float8, 'Denver, CO'),
    ('cmoglezl500efp6hnassv2fij', DATE '2025-10-25', NULL::text, 39.7533512::float8, -105.0610842::float8, 'Edgewater, CO'),
    ('cmoglf0ts00emp6hnwx4fzy7r', DATE '2025-11-05', NULL::text, 39.8305478::float8, -104.9498901::float8, 'Welby, CO'),
    ('cmoglf1f600epp6hnspankpn8', DATE '2025-11-12', NULL::text, 39.6869815::float8, -104.9637215::float8, 'Denver, CO'),
    ('cmoglf22t00esp6hnal25ro8q', DATE '2025-11-19', NULL::text, 39.7414222::float8, -104.8129444::float8, 'Aurora, CO'),
    ('cmoglf2yz00exp6hnj6a9vk6c', DATE '2025-11-26', NULL::text, 39.7083461::float8, -104.9337467::float8, 'Glendale, CO'),
    ('cmoglf3js00f0p6hn7wkz9sbw', DATE '2025-12-03', NULL::text, 39.6542236::float8, -104.8681236::float8, 'Denver, CO'),
    ('cmn0wbhv5000804ibend9p9nz', DATE '2026-01-14', NULL::text, 39.7290908::float8, -104.9357465::float8, 'Denver, CO'),
    -- mlh4
    ('cmmgfl1e500qh04l5h26oep3x', DATE '2026-02-09', NULL::text, 33.8257308::float8, -84.2905413::float8, 'Decatur, GA'),
    -- moooouston-h3
    ('cmqzl1gmu02w6oshnoxh1jsep', DATE '2023-08-14', NULL::text, 29.773799::float8, -95.35082399999999::float8, 'Houston, TX'),
    ('cmpo51b6m00fzlwhn74mqr3st', DATE '2026-03-23', NULL::text, 29.8638707::float8, -95.464109::float8, 'Houston, TX'),
    ('cmpo51lcj00j6lwhn9zh694z7', DATE '2026-07-06', NULL::text, 29.7683728::float8, -95.4305343::float8, 'Houston, TX'),
    -- nh3-de
    ('cmw54mn2w006d08lb91bu2f8u', DATE '2025-12-20', 'Near A&O hostel by the main train station', 49.448372::float8, 11.086337::float8, 'Marienvorstadt, BY'),
    -- nvhhh
    ('cmpsm85jk01570whnagekqoqy', DATE '2022-10-29', 'Dropped pin', 40.8146248::float8, -77.84932529999999::float8, 'State College, PA'),
    -- nych3
    ('cmpsgxv07054cw6hni96rpjw9', DATE '2022-09-17', 'Luminescence at Hunter’s Point South Park in Long Island City, Queens', 40.7408816::float8, -73.96169119999999::float8, 'Queens, NY'),
    ('cmmjzz9q6009e04l1pm2p6gj5', DATE '2023-10-11', 'Billymark’s West, 29th and 9th', 40.7502925::float8, -73.9983268::float8, 'Manhattan, NY'),
    ('cmmjzywqr000w04l1iw4jc0ul', DATE '2025-01-01', 'Prospect Park, Detective Dillon Playground', 40.6510759::float8, -73.9651686::float8, 'Brooklyn, NY'),
    ('cmlel90ts000jham992b2k8f1', DATE '2026-01-07', 'Hekate, Ave B between 10th and 11th St', 40.7270994::float8, -73.97945610000001::float8, 'Manhattan, NY'),
    ('cmrf4gdmf000h04jr65fb63kl', DATE '2026-10-14', 'Milano’s', 40.7246208::float8, -73.99457550000001::float8, 'Manhattan, NY'),
    ('cmrf4gdti000r04jrvh5zyotn', DATE '2026-11-18', 'Nobody''s Perfect', 40.7600578::float8, -73.9953872::float8, 'Manhattan, NY'),
    -- ochump
    ('cmpsm2a4i008zv6hns2sn9ekh', DATE '2025-01-08', NULL::text, 33.65975930167965::float8, -117.9925508994789::float8, 'Huntington Beach, CA'),
    ('cmn98hfbv00l204k0i1pnttjp', DATE '2026-07-10', '100 Dover Dr #92663, Newport Beach, CA 92663', 33.6176697::float8, -117.9066165::float8, 'Newport Beach, CA'),
    -- penangh3
    ('cmq79a6mn000lfyhnikdvwvns', DATE '2019-06-24', 'TAR College', 5.453205200000001::float8, 100.2848745::float8, 'Tanjung Bungah, Penang'),
    ('cmq79a8fm000rfyhnjgwi0uig', DATE '2019-07-15', 'TAR College', 5.453205200000001::float8, 100.2848745::float8, 'Tanjung Bungah, Penang'),
    ('cmq79afoa001mfyhn7chhd8ge', DATE '2023-02-27', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79ajjq0028fyhn3x7g4461', DATE '2023-05-08', 'TAR College', 5.453205200000001::float8, 100.2848745::float8, 'Tanjung Bungah, Penang'),
    ('cmq79amgf0030fyhnv7n4doee', DATE '2023-08-14', 'Nirvana', 5.3998395::float8, 100.2720552::float8, 'Air Itam, Penang'),
    ('cmq79annp0038fyhn28ctsqdf', DATE '2023-09-11', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79askm004afyhn700m6ybr', DATE '2024-01-15', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79atsp004kfyhnid4midzs', DATE '2024-02-19', 'Nirvana', 5.3998395::float8, 100.2720552::float8, 'Air Itam, Penang'),
    ('cmq79aud6004qfyhnbtjxtn6k', DATE '2024-03-11', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79avn00050fyhnijxf9u2d', DATE '2024-04-15', 'TAR College', 5.453205200000001::float8, 100.2848745::float8, 'Tanjung Bungah, Penang'),
    ('cmq79awhn0056fyhnyqpgu0xm', DATE '2024-05-06', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79awv7005afyhni0p4k0lj', DATE '2024-05-20', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79ay62005ofyhnprr4mx11', DATE '2024-07-08', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79aycg005qfyhneum9wcla', DATE '2024-07-15', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79ayxe005ufyhnb9g8apet', DATE '2024-07-29', 'TAR College', 5.453205200000001::float8, 100.2848745::float8, 'Tanjung Bungah, Penang'),
    ('cmq79b1q9006gfyhnn9pultv7', DATE '2024-10-14', 'TAR College', 5.453205200000001::float8, 100.2848745::float8, 'Tanjung Bungah, Penang'),
    ('cmq79b2qo006mfyhnv720k88z', DATE '2024-11-04', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79b2x3006ofyhn49t719kv', DATE '2024-11-11', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79b3sm006ufyhnrk3hr1ks', DATE '2024-12-02', 'TAR College', 5.453205200000001::float8, 100.2848745::float8, 'Tanjung Bungah, Penang'),
    ('cmq79b4c70070fyhnlz4o68c1', DATE '2024-12-23', 'TAR College', 5.453205200000001::float8, 100.2848745::float8, 'Tanjung Bungah, Penang'),
    ('cmq79ba8k0088fyhnbuuorari', DATE '2025-05-19', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79bbgh008gfyhnsfcutjhk', DATE '2025-06-16', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79bc0f008ifyhndnn8dg10', DATE '2025-06-23', 'Charlie Market', 5.4483201::float8, 100.3006602::float8, 'Taman Erskine, Pulau Pinang'),
    ('cmq79be1q0094fyhnpjpvuhod', DATE '2025-09-08', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79be870096fyhnqwgp5agi', DATE '2025-09-15', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79bfng009kfyhntfmwdmg4', DATE '2025-11-03', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79bhg100a0fyhnwu94gunl', DATE '2025-12-29', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79biay00a6fyhn7yhs1vd9', DATE '2026-01-19', 'Charlie Market', 5.4483201::float8, 100.3006602::float8, 'Taman Erskine, Pulau Pinang'),
    ('cmq79bit500aafyhnkb65l3ur', DATE '2026-02-02', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmq79bj0y00acfyhnj9tydoyg', DATE '2026-02-09', 'Nirvana', 5.3998395::float8, 100.2720552::float8, 'Air Itam, Penang'),
    ('cmq79bj8600aefyhnyek2ycfn', DATE '2026-02-16', 'Charlie Market', 5.4483201::float8, 100.3006602::float8, 'Taman Erskine, Pulau Pinang'),
    ('cmq79bjxr00amfyhn3mxidvgj', DATE '2026-03-16', 'TAR College', 5.453205200000001::float8, 100.2848745::float8, 'Tanjung Bungah, Penang'),
    ('cmq79bkn700aqfyhnd14a13r3', DATE '2026-03-30', 'Summer Garden', 5.4572232::float8, 100.2883017::float8, 'Tanjung Bungah, Penang'),
    ('cmq79bktz00asfyhn5uuc1wd4', DATE '2026-04-06', 'Charlie Market', 5.4483201::float8, 100.3006602::float8, 'Taman Erskine, Pulau Pinang'),
    ('cmnqh2rb3000804jg1z68dmcf', DATE '2026-05-04', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmnqh2rd1000c04jgqatizfdb', DATE '2026-05-18', 'Charlie Market', 5.4483201::float8, 100.3006602::float8, 'Taman Erskine, Pulau Pinang'),
    ('cmnqh2rdy000e04jgvrpu9dw3', DATE '2026-05-25', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmnqh2rf6000g04jgq6y8vftu', DATE '2026-06-01', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmpeho6au003704kyv784dhft', DATE '2026-06-15', 'Charlie Market', 5.4483201::float8, 100.3006602::float8, 'Taman Erskine, Pulau Pinang'),
    ('cmnqh2rjd000m04jg5lhsr599', DATE '2026-07-13', 'Charlie Market', 5.4483201::float8, 100.3006602::float8, 'Taman Erskine, Pulau Pinang'),
    ('cmrf4ijen002a04jr4oqp18lm', DATE '2026-08-03', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmpeho6d2003b04kyvabsymiq', DATE '2026-08-17', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmpfx43zc003n04k0v8okpcuh', DATE '2026-08-31', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmplmvhyg000y04jr4hdeagii', DATE '2026-09-21', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    ('cmrf4ijjc002g04jrcws4g9fx', DATE '2026-10-05', 'Bukit Gambir', 5.375894499999999::float8, 100.294869::float8, 'Gelugor, Penang'),
    -- phnom-penh-h3
    ('cmqmiqep50009mshnvu7qsupi', DATE '2026-04-25', 'Big Silk Island', 11.6676225::float8, 104.9266943::float8, 'Khan Chroy Changvar, Phnom Penh'),
    ('cmvl5tnyj003304lah6wcn2mf', DATE '2026-11-28', NULL::text, 11.5180442::float8, 105.0120931::float8, 'Khan Chbar Ampov, Phnom Penh'),
    -- riyadh-h3
    ('cmqucvuzo000rinhnysy3m137', DATE '2025-08-22', 'Amariyah River', 24.78239550939752::float8, 46.30862573046431::float8, 'العمارية, Riyadh Province'),
    -- s2h3
    ('cmqe6i1o7000vvghn12wq9g4g', DATE '2020-11-22', 'Koo Klong', 13.54941::float8, 100.7357951::float8, 'Bang Pla, จ.สมุทรปราการ'),
    ('cmqe6i4gi000zvghnmjlzicn2', DATE '2020-12-27', 'Koo Klong', 13.54941::float8, 100.7357951::float8, 'Bang Pla, จ.สมุทรปราการ'),
    -- saigon-h3
    ('cmqoh602q0147gihn7927q3xr', DATE '2025-07-27', NULL::text, 10.7712136::float8, 106.5047877::float8, 'Binh Loi, Ho Chi Minh'),
    ('cmqoh658t0151gihn631t3kxr', DATE '2025-11-09', NULL::text, 10.7900404::float8, 106.7123766::float8, 'Thanh My Tay, Ho Chi Minh'),
    ('cmqoh66jt0155gihn07e6hsev', DATE '2025-11-23', NULL::text, 11.139153::float8, 106.6591955::float8, 'Chanh Phu Hoa, Binh Duong'),
    ('cmqoh69g5015jgihngtuoe7am', DATE '2026-01-11', NULL::text, 10.7584915::float8, 106.7540711::float8, 'Cat Lai, Ho Chi Minh'),
    ('cmqoh6a1s015ngihnqvwzu24f', DATE '2026-01-24', NULL::text, 10.8435625::float8, 106.8410625::float8, 'Long Binh, Ho Chi Minh'),
    ('cmqoiipur001604jn9lsxf1gs', DATE '2026-11-08', 'Nhà hàng Sông Quê Phước Khánh', 10.698845::float8, 106.8160383::float8, 'Dai Phuoc, Dong Nai City'),
    ('cmqoiipvy001804jnezovk72m', DATE '2026-11-15', 'Quán Đồng Xanh restaurant', 10.8201745::float8, 106.7398009::float8, 'Binh Quoi, Ho Chi Minh'),
    -- sch3-ca
    ('cmn6b542p002i04ifeimvlh9a', DATE '2025-11-20', NULL::text, 36.9802937::float8, -121.9576514::float8, 'Capitola, CA'),
    -- sdh3
    ('cmormlq84002e04l1qqy788pl', DATE '2026-05-08', 'Bottle''s House', 33.0070322::float8, -117.0428039::float8, 'Poway, CA'),
    ('cmobse8qi000204jr6c5rftwg', DATE '2026-05-17', 'Murphy Canyon Bike Path', 32.795528::float8, -117.1137931::float8, 'San Diego, CA'),
    ('cmq8hvm69001p04jryd2oturx', DATE '2026-06-11', 'Las Flores Dr and the 5 South', 33.17048721927623::float8, -117.3474579953601::float8, 'Carlsbad, CA'),
    ('cmvleb969001o04jpeirgr0ue', DATE '2026-10-23', 'Home and Away', 32.7478631::float8, -117.1911315::float8, 'San Diego, CA'),
    -- sh3-de
    ('cmqzkj69a01qu5chn19mevhdz', DATE '2024-08-25', NULL::text, 48.6889191::float8, 9.313985899999999::float8, 'Denkendorf, BW'),
    -- soh4
    ('cmn0mjnft000e04i2eac1ycdo', DATE '2026-04-27', 'Tops Parking lot at Nottingham Plaza', 43.020724099999995::float8, -76.1097751::float8, 'De Witt, NY'),
    ('cmn0mjnqb001204i2jf7mofcv', DATE '2026-06-29', 'Caz Art Park', 42.9117581::float8, -75.8344911::float8, 'Cazenovia, NY'),
    ('cmv6zmc51000m04jxr6z8gajr', DATE '2026-11-07', 'Firefighter''s Memorial Park', 43.0483271::float8, -76.1463381::float8, 'Syracuse, NY'),
    -- ssh3-wa
    ('cmohq8s7c00ktfahn23avmqq0', DATE '2024-12-21', NULL::text, 47.0346225::float8, -122.8864454::float8, 'Olympia, WA'),
    -- whh3
    ('cmnqcsehd000404jxtrql8kdf', DATE '2026-04-12', NULL::text, 33.7396392::float8, -84.36177169999999::float8, 'Atlanta, GA'),
    -- yoko-yoko-h3
    ('cmndo7zfn002504jmdbbsfvll', DATE '2024-05-03', NULL::text, 35.2812566::float8, 139.6712098::float8, 'Ogawacho, Kanagawa')
) AS v(id, run_date, venue, lat, lng, city)
WHERE e.id = v.id
  AND e.date::date = v.run_date
  AND e."locationName" IS NOT DISTINCT FROM v.venue
  AND e.latitude IS NULL
  AND e.longitude IS NULL;

-- 2. Move a pin (90 rows)
UPDATE "Event" e
SET latitude = v.lat, longitude = v.lng, "locationCity" = v.city,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    -- bah3
    ('cmlyt45wj001d04jpals3lers', DATE '2025-12-21', 'Rosaryville State Park pavilions', 38.780762::float8, -76.7994954::float8, 38.7820431::float8, -76.81261780000001::float8, 'Rosaryville, MD'),
    ('cmlyt465h002d04jp2hgugaw0', DATE '2026-04-26', 'Walker Family Cemetery and Indian spring Trailhead, Greenbelt, MD', 39.0045544::float8, -76.87552819999999::float8, 39.0000649::float8, -76.8941567::float8, 'Greenbelt, MD'),
    -- bfmh3
    ('cmobj4o81001jtfhnlyevcg79', DATE '2020-07-03', 'MRT Sam Yot (Blue Line)', 13.74709::float8, 100.5017067::float8, 13.746619::float8, 100.4981031::float8, 'Wang Burapha Phirom, Bangkok'),
    ('cmobj48vi0001tfhndejrkb9b', DATE '2024-03-22', 'BTS National Stadium', 13.7466498::float8, 100.5291613::float8, 13.7430902::float8, 100.5233647::float8, 'Wang Mai, Bangkok'),
    -- bsh3
    ('cmpq3jnuy000304jx6op1f17t', DATE '2026-05-31', 'South Bend Park Tennis Courts', 33.6985479::float8, -84.387058::float8, 33.7003599::float8, -84.3838145::float8, 'Atlanta, GA'),
    -- bth3
    ('cmoh6ll9p001rkzhnq2qh54vw', DATE '2021-01-07', 'Phra Khanong', 13.6902667::float8, 100.6086055::float8, 13.7123392::float8, 100.5933117::float8, 'Phra Khanong, Bangkok'),
    ('cmoh6lmig001vkzhns9710l0m', DATE '2021-01-21', 'MRT Lumpini or BTS Chong Nonsi', 13.723718::float8, 100.5295147::float8, 13.7085709::float8, 100.5457587::float8, 'Chong Nonsi, Bangkok'),
    ('cmoh6ls8y002hkzhn9l3a8221', DATE '2021-11-04', 'BTS Phra Khanong', 13.7151737::float8, 100.5912598::float8, 13.7123392::float8, 100.5933117::float8, 'Phra Khanong, Bangkok'),
    ('cmoh6lt6q002lkzhnv11atgvm', DATE '2021-12-02', 'MRT Phetkasem 48', 13.7162096::float8, 100.446495::float8, 13.7187253::float8, 100.4461945::float8, 'Bang Duan, Bangkok'),
    ('cmoh6lter002nkzhnbjpuaoay', DATE '2021-12-09', 'BTS Phra Khanong', 13.7151737::float8, 100.5912598::float8, 13.7123392::float8, 100.5933117::float8, 'Phra Khanong, Bangkok'),
    ('cmoh6lx7j0033kzhnd3odxt3l', DATE '2022-02-24', 'BTS Phra Khanong', 13.7151737::float8, 100.5912598::float8, 13.7123392::float8, 100.5933117::float8, 'Phra Khanong, Bangkok'),
    ('cmoh6lxss0039kzhno75i9ulh', DATE '2022-03-25', 'BTS Phra Khanong', 13.7151737::float8, 100.5912598::float8, 13.7123392::float8, 100.5933117::float8, 'Phra Khanong, Bangkok'),
    ('cmoh6m3z5003xkzhnfoeyb49c', DATE '2022-07-07', 'BTS Phra Khanong', 13.7151737::float8, 100.5912598::float8, 13.7123392::float8, 100.5933117::float8, 'Phra Khanong, Bangkok'),
    ('cmoh6maon004hkzhnh0y4snbx', DATE '2022-10-13', 'BTS Phra Khanong', 13.7151737::float8, 100.5912598::float8, 13.7123392::float8, 100.5933117::float8, 'Phra Khanong, Bangkok'),
    ('cmoh6me3e004tkzhn1vq87hkp', DATE '2022-12-01', 'BTS On Nut', 13.7055123::float8, 100.6008805::float8, 13.7067236::float8, 100.6059196::float8, 'Suan Luang, Bangkok'),
    ('cmoh6merv004xkzhn1aiigzzf', DATE '2022-12-22', 'BTS Phra Khanong', 13.7151737::float8, 100.5912598::float8, 13.7123392::float8, 100.5933117::float8, 'Phra Khanong, Bangkok'),
    ('cmoh6mij8005fkzhn7p7joqvq', DATE '2023-03-16', 'BTS On Nut', 13.7055123::float8, 100.6008805::float8, 13.7067236::float8, 100.6059196::float8, 'Suan Luang, Bangkok'),
    ('cmoh6mxz8007bkzhnvm17eq11', DATE '2024-01-18', 'BTS Phra Khanong', 13.7151737::float8, 100.5912598::float8, 13.7123392::float8, 100.5933117::float8, 'Phra Khanong, Bangkok'),
    ('cmoh6n2eo007rkzhn8k0fs9u0', DATE '2024-04-04', 'BTS Phra Khanong', 13.7151737::float8, 100.5912598::float8, 13.7123392::float8, 100.5933117::float8, 'Phra Khanong, Bangkok'),
    ('cmoh6nlus00a1kzhn1lnfvnvv', DATE '2025-05-01', 'BTS Phra Khanong', 13.7151737::float8, 100.5912598::float8, 13.7123392::float8, 100.5933117::float8, 'Phra Khanong, Bangkok'),
    ('cmoh6nnno00a7kzhnhp7hlt3x', DATE '2025-05-29', 'BTS Asok/ MRT Sukhumvit', 13.7756379::float8, 100.543198::float8, 13.7389245::float8, 100.5632572::float8, 'Khlong Toei Nuea, Bangkok'),
    ('cmoh6noh400abkzhn4nyt4uqk', DATE '2025-06-19', 'BTS Phra Khanong', 13.7151737::float8, 100.5912598::float8, 13.7123392::float8, 100.5933117::float8, 'Phra Khanong, Bangkok'),
    -- cch3
    ('cmlyt40b4000l04jpeqf57hq2', DATE '2026-05-22', 'Baltimore, MD', 39.2905023::float8, -76.6104072::float8, 39.320064::float8, -76.6373122::float8, 'Baltimore, MD'),
    ('cmst95voz000604jtwqa3ib53', DATE '2026-10-16', 'Baltimore, MD, United States, Maryland', 39.2905023::float8, -76.6104072::float8, 39.2821957::float8, -76.5972561::float8, 'Baltimore, MD'),
    -- clh3-sd
    ('cmn1x61ya00cs04l4y6rec96g', DATE '2025-12-08', 'TapRoom Beer Company', 32.7983033::float8, -117.2466471::float8, 32.7555168::float8, -117.1435663::float8, 'San Diego, CA'),
    -- coeh3
    ('cmw4do60i003y07jx26ym7pnp', DATE '2026-09-13', 'Ashclyst Forest Gate', 50.7831161::float8, -3.4248575::float8, 50.78607119999999::float8, -3.4210651::float8, 'Broadclyst, England'),
    -- flour-city
    ('cmvpg13p0000z04l9zsvhxyvz', DATE '2026-12-27', 'Irondequoit bay park west boating Launch', 43.1891134::float8, -77.5320007::float8, 43.1831655::float8, -77.52774950000001::float8, 'Irondequoit, NY'),
    -- galh3
    ('cmn6f4i1o006n04jo5cnpypy9', DATE '2025-11-22', 'San Luis Beach Access Point # 40.', 29.0836537::float8, -95.11635799999999::float8, 29.0970685::float8, -95.1042226::float8, 'Galveston, TX'),
    -- ggfm
    ('cmmjzyx4o001204l1sbi8nw96', DATE '2024-12-13', 'One Star, 24th St between 6th and 7th Ave', 40.7669479::float8, -73.9790515::float8, 40.7444774::float8, -73.99419019999999::float8, 'Manhattan, NY'),
    ('cmlel9330001bham901gmcl8h', DATE '2025-11-14', '74th St Track, on the west side', 40.770561::float8, -73.958446::float8, 40.7823594::float8, -73.9871149::float8, 'Manhattan, NY'),
    -- h4
    ('cmmoau78v000i04lb79vfeq5s', DATE '2026-01-01', 'Black Hill Regional Park, Shelter A Parking 20930 Lake Ridge Dr, Boyds, MD 20841', 39.1928033::float8, -77.2953307::float8, 39.195154::float8, -77.2914728::float8, NULL::text),
    ('cmmfwnozi000p04l10uh6121q', DATE '2026-01-11', 'Lake Needwood Parking Lot 15800 Beach Dr, Derwood, MD 20855', 39.1212789::float8, -77.1266034::float8, 39.118773::float8, -77.125979::float8, NULL::text),
    -- h4-tx
    ('cmqzktvlq012foshnmj4q8k3l', DATE '2019-08-04', 'N Picnic Ln, Houston, TX 77007', 29.7661515::float8, -95.446401::float8, 29.7650063::float8, -95.4414424::float8, 'Houston, TX'),
    -- h7
    ('cmpv8pqk8000d3mhn7mw4g92x', DATE '2021-11-21', 'Outside U-bahn station Langenhorn Nord (line U1), by the Croquehütte', 53.6487256::float8, 10.0103117::float8, 53.6615401::float8, 10.018148::float8, 'Langenhorn, HH'),
    ('cmpv8q0yc001d3mhn7lfg031i', DATE '2022-08-21', 'Biergarten "Zum Anleger" Am Ernst-August-Kanal in Hamburg-Wilhelmsburg, Vogelhüttendeich 123, 21107 Hamburg', 53.5252171::float8, 9.978389499999999::float8, 53.5156558::float8, 9.9982587::float8, 'Wilhelmsburg, HH'),
    ('cmpv8qhae002v3mhn6448aim2', DATE '2023-11-19', 'S-Bahn Station Hasselbrook (lower exit to Hasselbrookstraße)', 53.5650279::float8, 10.0454575::float8, 53.5645914::float8, 10.0543189::float8, 'Eilbek, HH'),
    -- hah3-sd
    ('cmqpn5lii001c04lcum88sx4i', DATE '2026-07-11', '711 San diego', 32.715738::float8, -117.1610838::float8, 32.7222473::float8, -117.1694775::float8, 'San Diego, CA'),
    -- hanoi-h3
    ('cmqv2ad28002004l2vkrryny5', DATE '2026-06-27', 'Banana island inside of Hanoi city', 21.0277644::float8, 105.8341598::float8, 21.0363021::float8, 105.8073931::float8, 'Giang Vo, Ha Noi'),
    ('cmqxx5ywz004504l878kj9v41', DATE '2026-07-04', 'outside of Hanoi city', 21.0277644::float8, 105.8341598::float8, 21.0238434::float8, 105.8560678::float8, 'Cua Nam, Ha Noi'),
    ('cms1zmxv1002704ljia3cgr0t', DATE '2026-08-01', 'Soc Son outside of Hanoi city', 21.0277644::float8, 105.8341598::float8, 21.0238434::float8, 105.8560678::float8, 'Cua Nam, Ha Noi'),
    ('cmsbzpv10002c04jiwau80ce8', DATE '2026-08-08', 'Bat Trang outside of Hanoi city', 21.0277644::float8, 105.8341598::float8, 21.0238434::float8, 105.8560678::float8, 'Cua Nam, Ha Noi'),
    ('cmt353480002404l4bu768qyf', DATE '2026-08-22', 'Hung Yen outside of Hanoi city', 21.0277644::float8, 105.8341598::float8, 21.0238434::float8, 105.8560678::float8, 'Cua Nam, Ha Noi'),
    ('cmt8uuirv004m04jrky8007pf', DATE '2026-08-29', 'outside of Hanoi city', 21.0277644::float8, 105.8341598::float8, 21.0238434::float8, 105.8560678::float8, 'Cua Nam, Ha Noi'),
    ('cmtkad90j001304kywnpnvj9i', DATE '2026-09-26', 'Dong Anh town outside of Hanoi city', 20.9173367::float8, 105.6999122::float8, 21.0238434::float8, 105.8560678::float8, 'Cua Nam, Ha Noi'),
    ('cmulfthts002504gxjr5vgfyc', DATE '2026-10-03', 'Thach That town outside of Hanoi city', 21.0277644::float8, 105.8341598::float8, 21.0238434::float8, 105.8560678::float8, 'Cua Nam, Ha Noi'),
    -- hhhpenang
    ('cmnqh2xo2000204js68vafnq2', DATE '2026-04-09', 'Bkt Jambul', 5.3339076::float8, 100.2815767::float8, 5.3428739::float8, 100.2820161::float8, 'Bukit Jambul, Penang'),
    ('cmnqh2y69000804jst8ngf61w', DATE '2026-04-30', 'Bkt Jambul', 5.3339076::float8, 100.2815767::float8, 5.3428739::float8, 100.2820161::float8, 'Bukit Jambul, Penang'),
    -- humpin-sd
    ('cmo4n6zus000a04jp3hh9u4m3', DATE '2026-04-19', 'Liberty Station Park', 32.7348386::float8, -117.216182::float8, 32.7378774::float8, -117.2121377::float8, 'San Diego, CA'),
    -- madisonh3
    ('cmpn0gsos018v04jrf4tuvrhn', DATE '2023-09-09', 'Lake farm county Park.', 43.03087559999999::float8, -89.3361752::float8, 43.0312466::float8, -89.32937::float8, 'Madison, WI'),
    ('cmpn0guiv019l04jrplveyozg', DATE '2023-11-25', 'Oak meadow park, Fitchburg.', 43.0023146::float8, -89.424092::float8, 42.997462::float8, -89.4315389::float8, 'Fitchburg, WI'),
    -- marinh3
    ('cmpn047sj0045qvhnqbh3kze6', DATE '2020-02-22', 'Indian Tree Open Space Preserve in Novato', 38.0941785::float8, -122.6437291::float8, 38.1027603::float8, -122.63367::float8, NULL::text),
    -- mh4-sd
    ('cmr5d04xt002104l9cvlxgeif', DATE '2026-07-10', 'R Place', 32.7085749::float8, -117.1552664::float8, 32.7481313::float8, -117.154646::float8, 'San Diego, CA'),
    -- moooouston-h3
    ('cmpo51det00golwhnj1qdqpxg', DATE '2026-04-13', 'Herman Park (Parking Lot C)', 29.7148885::float8, -95.3884987::float8, 29.720233::float8, -95.3852539::float8, 'Houston, TX'),
    -- nawwh3
    ('cmobjtlg4000g04if6kwi3cvi', DATE '2026-08-23', 'Air Bar - Inside LIRR Station @ Jamaica', 40.7037439::float8, -73.7991953::float8, 40.6991591::float8, -73.8073962::float8, 'Queens, NY'),
    -- nh3-de
    ('cmw54mlho006108lbo9crdl2t', DATE '2025-07-12', 'Creusen Bf', 49.844414::float8, 11.6246417::float8, 49.849335::float8, 11.6283317::float8, 'Creußen, BY'),
    ('cmw54mp75006r08lbhayk5a1e', DATE '2026-08-22', 'Würzburg Ludwigkai (Kurt-Schumacher-Promenade, 97072 Würzburg)', 49.7786234::float8, 9.931724299999999::float8, 49.7819204::float8, 9.9291673::float8, 'Sanderau, BY'),
    -- nth3-tw
    ('cmqe1xxaf004q04jp99toge6c', DATE '2026-11-15', 'Magong Friendship Park, Xindian District', 24.978282::float8, 121.5394822::float8, 24.9683429::float8, 121.5425309::float8, 'New Taipei, New Taipei City'),
    ('cmqe1xxij004u04jp05fw40zt', DATE '2026-11-29', 'Tucheng Linear Park', 24.9926473::float8, 121.449298::float8, 24.9903371::float8, 121.4486886::float8, 'New Taipei, New Taipei City'),
    -- nych3
    ('cmsnyjdza002p04l7xgn2axg3', DATE '2026-08-14', 'Valhalla', 41.0748188::float8, -73.77513259999999::float8, 40.7659887::float8, -73.9874078::float8, 'Manhattan, NY'),
    ('cmrf4gde8000504jramgj95v2', DATE '2026-09-02', 'Overlook', 40.743083::float8, -73.99065220000001::float8, 40.7517163::float8, -73.97228439999999::float8, 'Manhattan, NY'),
    ('cmuetwu6o000k04l2d9a96xix', DATE '2026-11-06', '74th Street Running Track', 40.7501571::float8, -73.891971::float8, 40.7823594::float8, -73.9871149::float8, 'Manhattan, NY'),
    -- oxford-h3
    ('cmw599gd600ox9xhnvvbu3j2d', DATE '2025-04-30', 'Swan, Suton Courtenay', 51.6408739::float8, -1.277537::float8, 51.643726::float8, -1.272563::float8, 'Sutton Courtenay, England'),
    -- penangh3
    ('cmq79ac6l0015fyhn6x9q23pp', DATE '2019-09-02', 'Bukit Jambul', 5.3339076::float8, 100.2815767::float8, 5.3428739::float8, 100.2820161::float8, 'Bukit Jambul, Penang'),
    ('cmq79aidr0020fyhn8o6h6wwy', DATE '2023-04-10', 'Bukit Jambul', 5.3339076::float8, 100.2815767::float8, 5.3428739::float8, 100.2820161::float8, 'Bukit Jambul, Penang'),
    ('cmq79auma004sfyhndjqxu9gi', DATE '2024-03-18', 'Bukit Jambul', 5.3339076::float8, 100.2815767::float8, 5.3428739::float8, 100.2820161::float8, 'Bukit Jambul, Penang'),
    ('cmq79ax2s005cfyhn07jjcsn2', DATE '2024-05-27', 'Bukit Jambul', 5.3339076::float8, 100.2815767::float8, 5.3428739::float8, 100.2820161::float8, 'Bukit Jambul, Penang'),
    ('cmq79ayr3005sfyhnsy82ulie', DATE '2024-07-22', 'Bukit Jambul', 5.3339076::float8, 100.2815767::float8, 5.3428739::float8, 100.2820161::float8, 'Bukit Jambul, Penang'),
    ('cmq79b4sa0074fyhnf5ari1zs', DATE '2025-01-06', 'Bukit Jambul', 5.3339076::float8, 100.2815767::float8, 5.3428739::float8, 100.2820161::float8, 'Bukit Jambul, Penang'),
    ('cmq79bfwy009mfyhn2j4zgcms', DATE '2025-11-10', 'Bukit Jambul', 5.3339076::float8, 100.2815767::float8, 5.3428739::float8, 100.2820161::float8, 'Bukit Jambul, Penang'),
    ('cmnqh2r81000404jgnb39vh42', DATE '2026-04-20', 'Bukit Jambul', 5.3339076::float8, 100.2815767::float8, 5.3428739::float8, 100.2820161::float8, 'Bukit Jambul, Penang'),
    ('cmnqh2rh9000k04jg1ogw736r', DATE '2026-06-22', 'Bukit Jambul', 5.3339076::float8, 100.2815767::float8, 5.3428739::float8, 100.2820161::float8, 'Bukit Jambul, Penang'),
    ('cmrf4ijkr002i04jr9b2gec77', DATE '2026-10-12', 'Bukit Jambul', 5.3339076::float8, 100.2815767::float8, 5.3428739::float8, 100.2820161::float8, 'Bukit Jambul, Penang'),
    -- phnom-penh-h3
    ('cmqmitm0r000a04jog2on6gw5', DATE '2026-07-19', 'Wat Suwannrasi Ratanaram', 11.7740333::float8, 105.0839042::float8, 11.692418::float8, 104.8321722::float8, 'Khan Preaek Pnov, Phnom Penh'),
    -- rch3-wa
    ('cmn6bxmz300hk04jro3kj0s6q', DATE '2026-11-29', 'Dash point trailhead', 47.3131856::float8, -122.4049297::float8, 47.3043246::float8, -122.4004891::float8, 'Tacoma, WA'),
    -- s2h3
    ('cmqe6phlb006rvghnb8ph3pim', DATE '2025-11-09', 'Pracha Uthit 76 alley, Thung Khru', 13.6146733::float8, 100.5042871::float8, 13.6043073::float8, 100.4773024::float8, 'Thung Khru, Bangkok'),
    -- sdh3
    ('cmn1x569a004o04l4j5r829y1', DATE '2025-06-04', 'SB I-5 Las Flores Dr. Carlsbad', 33.1706821::float8, -117.3443371::float8, 33.17048721927623::float8, -117.3474579953601::float8, 'Carlsbad, CA'),
    ('cmqe7myir001204ikmgr2p2uo', DATE '2026-06-19', 'Garden Road Neighborhood Park.13368 Whitewater Dr, Poway, CA 92064', 32.9628232::float8, -117.0358646::float8, 32.95708::float8, -117.0100591::float8, 'Poway, CA'),
    ('cmure2e0d001g04kyzx44mhwt', DATE '2026-10-09', '3337 Balboa Dr', 32.7403615::float8, -117.15875::float8, 32.7356839::float8, -117.1584623::float8, 'San Diego, CA'),
    -- seamon-h3
    ('cmn0tmy4g025004k415bm1vg9', DATE '2023-02-27', 'Magnuson Park and Ride, Frog Pond', 47.6797687::float8, -122.2536022::float8, 47.6765741::float8, -122.2567397::float8, 'Seattle, WA'),
    -- sfm
    ('cmljgd04x002g04kwpdqyf9o2', DATE '2025-09-06', 'Tourne County Park, 50 McCaffrey Ln, Mountain Lakes, NJ 07046', 40.9059422::float8, -74.4437696::float8, 40.90859::float8, -74.436274::float8, NULL::text),
    -- soh4
    ('cmn0mjnh7000i04i2182nlyov', DATE '2026-05-01', 'Camillus Unique Area', 43.0675088::float8, -76.2870113::float8, 43.06772::float8, -76.2788163::float8, 'Camillus, NY'),
    -- summit
    ('cmlk10i1z00je04laq0ksjpsb', DATE '2022-10-08', 'HughForce Canal, Wharton.', 40.8988296::float8, -74.58309009999999::float8, 40.9025823::float8, -74.5892796::float8, 'Wharton, NJ'),
    ('cmlk10il400lc04la0n4bpy2t', DATE '2023-04-08', 'HughForce Canal, Wharton.', 40.8988296::float8, -74.58309009999999::float8, 40.9025823::float8, -74.5892796::float8, 'Wharton, NJ'),
    -- taipei-h3
    ('cmqbd18l8000ur7hni6gkh26l', DATE '2026-04-11', '平溪 Pingxi', 25.0248314::float8, 121.7408654::float8, 25.0355278::float8, 121.8066933::float8, NULL::text),
    ('cmqbd19qz000wr7hn90pqfobc', DATE '2026-04-18', '苗栗 Miaoli', 24.5711502::float8, 120.8154358::float8, 24.6237059::float8, 120.9597901::float8, 'Miaoli, Miaoli County'),
    ('cmqbd1bqx000yr7hn8pl787ng', DATE '2026-04-25', '木柵 Muzha', 24.99168::float8, 121.5711331::float8, 25.0076386::float8, 121.5918393::float8, 'Taipei'),
    ('cmqbd1hi40018r7hnmfvq92im', DATE '2026-05-30', '瑞芳 Ruifang', 25.103052::float8, 121.822098::float8, 25.1111717::float8, 121.8387069::float8, NULL::text),
    -- wrong-way
    ('cmtd9j4av002304jid7dn1isy', DATE '2026-10-03', 'Northern & 55th Ave', 33.5876142::float8, -112.1774343::float8, 33.557733::float8, -112.177547::float8, 'Glendale, AZ'),
    -- yoko-yoko-h3
    ('cmndo7y1p001n04jmdpcp5ag3', DATE '2024-10-25', 'Infront of Vivre Yokohama', 35.4436739::float8, 139.6379639::float8, 35.4649507::float8, 139.6182514::float8, 'Yokohama, Kanagawa'),
    ('cmndo7x67001b04jmpvybw0m1', DATE '2025-01-24', 'Yokosuka Chuo Station', 35.278699::float8, 139.67004::float8, 35.2812566::float8, 139.6712098::float8, 'Ogawacho, Kanagawa')
) AS v(id, run_date, venue, old_lat, old_lng, lat, lng, city)
WHERE e.id = v.id
  AND e.date::date = v.run_date
  AND e."locationName" IS NOT DISTINCT FROM v.venue
  AND abs(e.latitude - v.old_lat) < 0.00001
  AND abs(e.longitude - v.old_lng) < 0.00001;

COMMIT;
