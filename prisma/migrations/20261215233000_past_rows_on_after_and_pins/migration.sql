-- Past rows the fixed scrapers (#3731) can't reach: Edmonton on-after venues, EWH3 station pins and
-- three Tokyo run names.
--
-- DATA-ONLY. Every statement is guarded on the values it replaces, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Edmonton H3: the "On On" venue sat in the description. Both new values are what the fixed
--    scraper writes for the same text; the map link and other notes stay. Expected: 32 rows.
UPDATE "Event" e
SET "onAfter" = v.on_after, description = v.new_desc, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmng9kf0d002n04l50cdt7835', 1846, 'On On: Franco’s Pizza/Pub 6627 177 St Nw (https://maps.app.goo.gl/RvTv5Z6WqH5zAfrW9) | Deals Large Pizza for price of medium, $20 jugs', 'Franco’s Pizza/Pub 6627 177 St Nw', 'On On map: https://maps.app.goo.gl/RvTv5Z6WqH5zAfrW9 | Deals Large Pizza for price of medium, $20 jugs'),
  ('cmng9kf1e002p04l5xq8w77r0', 1847, 'On On: JR’s Bar & Grill 4003 106 Street NW (https://maps.app.goo.gl/ahSVwc5ZLkhtbiZUA) | Pre Circle “Puff Up” arrive at 6pm to enjoy', 'JR’s Bar & Grill 4003 106 Street NW', 'On On map: https://maps.app.goo.gl/ahSVwc5ZLkhtbiZUA | Pre Circle “Puff Up” arrive at 6pm to enjoy'),
  ('cmng9kf28002r04l5s0459m5b', 1848, 'On On: Franco’s, 6627 – 177 St NW (https://maps.app.goo.gl/Ef8AXrdvWEvF2eRbA) | Wear your finest St. George’s Cross’s or Union Jack’s', 'Franco’s, 6627 – 177 St NW', 'On On map: https://maps.app.goo.gl/Ef8AXrdvWEvF2eRbA | Wear your finest St. George’s Cross’s or Union Jack’s'),
  ('cmng9kf34002u04l5pv6vb2qs', 1849, 'On On: Rosario’s Pizza and Pub; 11715 108 Ave Nw (https://maps.app.goo.gl/bXXNxeTh8jQRCs6o9) | This a Star Wars run, so dig deep in your Tickle Trunk for your light sabers, Princess Leia cinnamon bun hair, or your Darth Vader helmet that you wear during your adult play dates.', 'Rosario’s Pizza and Pub; 11715 108 Ave Nw', 'On On map: https://maps.app.goo.gl/bXXNxeTh8jQRCs6o9 | This a Star Wars run, so dig deep in your Tickle Trunk for your light sabers, Princess Leia cinnamon bun hair, or your Darth Vader helmet that you wear during your adult play dates.'),
  ('cmng9kf4f002w04l51rwb0ag5', 1850, 'On On: AC Pub 1919 105 Street NW – (https://maps.app.goo.gl/6YjBs3j1zH3TV5GbA)', 'AC Pub 1919 105 Street NW', 'On On map: https://maps.app.goo.gl/6YjBs3j1zH3TV5GbA'),
  ('cmnukyur1000204kyao3u6ysb', 1851, 'On On: The Bonnie – 8330 Whyte Ave NW (https://maps.app.goo.gl/YDL9ZPdFCDDEu6oEA)', 'The Bonnie – 8330 Whyte Ave NW', 'On On map: https://maps.app.goo.gl/YDL9ZPdFCDDEu6oEA'),
  ('cmnrq35sq000204ic6c9hmxcr', 1852, 'On On: JR Pub & Grill 4003 106 St (https://maps.app.goo.gl/qb4NsM7LHpkrFdCZ6) all food 10% off', 'JR Pub & Grill 4003 106 St', 'On On map: https://maps.app.goo.gl/qb4NsM7LHpkrFdCZ6 | On On: all food 10% off'),
  ('cmng9kf5b002y04l5v2uielfb', 1853, 'On On: Bud’s Lounge 5615 101 Ave NW (https://maps.app.goo.gl/f47ZBWS4CjFMEiYK7) | Dust off your chaps and get ready for a ho-down; pony rides and square dancing; awake your inner cowboy; giddy up, ride a cowboy, save a horse!!!', 'Bud’s Lounge 5615 101 Ave NW', 'On On map: https://maps.app.goo.gl/f47ZBWS4CjFMEiYK7 | Dust off your chaps and get ready for a ho-down; pony rides and square dancing; awake your inner cowboy; giddy up, ride a cowboy, save a horse!!!'),
  ('cmng9kf6e003004l5kxqej7c8', 1854, 'On On: Time Out Pub 9605 66 Ave NW (https://maps.app.goo.gl/FD1qpUkLcRsA3r3m8) | There is construction on 63rd ave eastbound from Calgary Trail to Gateway Blvd eastbound. Traffic’s a shit show at Gateway and 63rd. Avoid if possible.', 'Time Out Pub 9605 66 Ave NW', 'On On map: https://maps.app.goo.gl/FD1qpUkLcRsA3r3m8 | There is construction on 63rd ave eastbound from Calgary Trail to Gateway Blvd eastbound. Traffic’s a shit show at Gateway and 63rd. Avoid if possible.'),
  ('cmnrq35vs000404icmaokvtbp', 1855, 'On On: Bud’s Lounge 5615 101Ave NW (https://maps.app.goo.gl/cULt7HcYsefqAC1B9) | Pull out those school girl or boy outfits lets celebrate summer!', 'Bud’s Lounge 5615 101Ave NW', 'On On map: https://maps.app.goo.gl/cULt7HcYsefqAC1B9 | Pull out those school girl or boy outfits lets celebrate summer!'),
  ('cmnnfrndy000504ifmv34s5xp', 1856, 'On On: Franco’s Pub 6627 117 Street NW (https://maps.app.goo.gl/7vp2uvdq5NqonCqC7)', 'Franco’s Pub 6627 117 Street NW', 'On On map: https://maps.app.goo.gl/7vp2uvdq5NqonCqC7'),
  ('cmng9kf87003204l50fnx18br', 1857, 'On On: Rosario’s 11715 108Ave Nw (https://maps.app.goo.gl/DpcZ17cWd8BTmD139) | Scribe: Rearendee', 'Rosario’s 11715 108Ave Nw', 'On On map: https://maps.app.goo.gl/DpcZ17cWd8BTmD139 | Scribe: Rearendee'),
  ('cmpobb71w003904l14g6w5n75', 1859, 'On On: 5 Fountain Creek Dr – Sherwood Park (https://maps.app.goo.gl/bore2Q8F8mpXCicw8)', '5 Fountain Creek Dr – Sherwood Park', 'On On map: https://maps.app.goo.gl/bore2Q8F8mpXCicw8'),
  ('cmp7615jx003604l8a5a42a6b', 1860, 'On On: Original Joe’s – 2323 Rabbit Hill Road NW (https://maps.app.goo.gl/XvJkbEQto95YgvSB8) | Scribe: Wood If I Could | This trail will provide the Trinity of any good Hash run – BLOOD: mosquitos and more mosquitos, SWEAT: forecast of 27C, and BEERS: ‘nuf said. Be prepared!', 'Original Joe’s – 2323 Rabbit Hill Road NW', 'On On map: https://maps.app.goo.gl/XvJkbEQto95YgvSB8 | Scribe: Wood If I Could | This trail will provide the Trinity of any good Hash run – BLOOD: mosquitos and more mosquitos, SWEAT: forecast of 27C, and BEERS: ‘nuf said. Be prepared!'),
  ('cmnt5j0km000204kyftj6hl6y', 1861, 'On On: AC Pub, 1919 – 105 St NW, https://maps.app.goo.gl/tA2uCRmcrZ6EWQ4J7', 'AC Pub, 1919 – 105 St NW', 'On On map: https://maps.app.goo.gl/tA2uCRmcrZ6EWQ4J7'),
  ('cmpobb73e003b04l1jwmu8bix', 1862, 'On On: Rosario’s Pizza and Pub – 11715 108 Ave NW (https://maps.app.goo.gl/BuxpZ7ijyNtBTfCj7)', 'Rosario’s Pizza and Pub – 11715 108 Ave NW', 'On On map: https://maps.app.goo.gl/BuxpZ7ijyNtBTfCj7'),
  ('cmpzqud0v000604l8icmnp3t3', 1863, 'On On: Dun Grottie – Kitchen & bar will be open ;11060 111 Ave NW (https://maps.app.goo.gl/joLNCDFAk8Piqnxz9) | Scribe: The Sound of Mucas', 'Dun Grottie – Kitchen & bar will be open ;11060 111 Ave NW', 'On On map: https://maps.app.goo.gl/joLNCDFAk8Piqnxz9 | Scribe: The Sound of Mucas'),
  ('cmppqr5xv002n04jvn7e8ghlm', 1865, 'On On: Bud’s Lounge 5804 Terrace Rd NW (https://maps.app.goo.gl/zeyWwbYhedWpVTD46)', 'Bud’s Lounge 5804 Terrace Rd NW', 'On On map: https://maps.app.goo.gl/zeyWwbYhedWpVTD46'),
  ('cmpvgipir003c04jrk5obbjh7', 1866, 'On On: Boston Pizza 378 Bulyea Rd NW (https://maps.app.goo.gl/3Zm2myYdridjRqQc8) | Scribe: Mud Vessel (Miss Muddie Penny)', 'Boston Pizza 378 Bulyea Rd NW', 'On On map: https://maps.app.goo.gl/3Zm2myYdridjRqQc8 | Scribe: Mud Vessel (Miss Muddie Penny)'),
  ('cmpr66xqc002o04l2jx4sqpa6', 1867, 'On On: Bud’s Lounge https://maps.app.goo.gl/NxF8yMqx3qGWUwww6', 'Bud’s Lounge', 'On On map: https://maps.app.goo.gl/NxF8yMqx3qGWUwww6'),
  ('cmsc1truo001k04jmhpie82m1', 1869, 'On On: Budd’s, 5804 Terrace Road. https://maps.app.goo.gl/qinH3gpNiBXoLw3j9?g_st=ic', 'Budd’s, 5804 Terrace Road.', 'On On map: https://maps.app.goo.gl/qinH3gpNiBXoLw3j9?g_st=ic'),
  ('cmsdh9mzu003i04jz6sd99m1a', 1870, 'On On: Budd’s, 5804 Terrace Road.', 'Budd’s, 5804 Terrace Road.', NULL),
  ('cmnhq05vy001104layr8foynj', 1871, 'On On: JR Bar and Grill 4003 – 106 st https://maps.app.goo.gl/mzUR9c3nzQih76nJ6?g_st=ic', 'JR Bar and Grill 4003 – 106 st', 'On On map: https://maps.app.goo.gl/mzUR9c3nzQih76nJ6?g_st=ic'),
  ('cmt8wyfjc006a04jrihv7sx68', 1873, 'On On: Doyle’s Pub, 2619 151 Avenue https://maps.app.goo.gl/VkxfzYYJezUgqjtF8?g_st=ic | Scribe: !', 'Doyle’s Pub, 2619 151 Avenue', 'On On map: https://maps.app.goo.gl/VkxfzYYJezUgqjtF8?g_st=ic | Scribe: !'),
  ('cmt8wyfks006c04jr5j75gpv6', 1874, 'On On: Time Out Pub 9605 66 ave. https://maps.app.goo.gl/mfsHBnxN9YQEcF9s5?g_st=ic', 'Time Out Pub 9605 66 ave.', 'On On map: https://maps.app.goo.gl/mfsHBnxN9YQEcF9s5?g_st=ic'),
  ('cmnhq05yi001304laffql6i5c', 1875, 'On On: Borderline Pub & Grill 3226 82 St NW | It’s the Halloween Run! Wear your Halloween costume! On On Specials: 1/2 priced Appetizers from 4-6pm. Rib night deal.', 'Borderline Pub & Grill 3226 82 St NW', 'It’s the Halloween Run! Wear your Halloween costume! On On Specials: 1/2 priced Appetizers from 4-6pm. Rib night deal.'),
  ('cmnhq05zu001504laww8ahi1o', 1876, 'On On: JR Bar & Grill, 4033 106 St NW https://maps.app.goo.gl/7GmQd8JAcAXswcYDA?g_st=a | Scribe: ! TBD | The Scorpio Birthday / Nookey Memorial Run', 'JR Bar & Grill, 4033 106 St NW', 'On On map: https://maps.app.goo.gl/7GmQd8JAcAXswcYDA?g_st=a | Scribe: ! TBD | The Scorpio Birthday / Nookey Memorial Run'),
  ('cmt8wyfn9006e04jrh9eif0hp', 1877, 'On On: Rendezvous Pub 10108 149 st https://maps.app.goo.gl/nozCt8C1qA7PEkq28?g_st=ic', 'Rendezvous Pub 10108 149 st', 'On On map: https://maps.app.goo.gl/nozCt8C1qA7PEkq28?g_st=ic'),
  ('cmtn7crs7003l04l8j78idpfz', 1878, 'On On: Tipsy Moose Pub & Kitchen, 6464 Cartmell Pl SW https://maps.app.goo.gl/MEEnQmxHbMCMQ9e7A?g_st=ic', 'Tipsy Moose Pub & Kitchen, 6464 Cartmell Pl SW', 'On On map: https://maps.app.goo.gl/MEEnQmxHbMCMQ9e7A?g_st=ic'),
  ('cmusn4m59003w04kzn8oscw61', 1879, 'On On: O2’s 6550 28 Ave NW https://maps.app.goo.gl/VS21nYuJd6u1fw9v5?g_st=ic | Free Moustache Rides!', 'O2’s 6550 28 Ave NW', 'On On map: https://maps.app.goo.gl/VS21nYuJd6u1fw9v5?g_st=ic | Free Moustache Rides!'),
  ('cmusn4m6a003y04kzja61dlsx', 1880, 'On On: A BYOB On On in the garage at 10340-77 St NW https://maps.app.goo.gl/Tyu65Tq78sRDpWTZA?g_st=ic | The Hares recommend short spikes for the Hash. It may be a bit icy! Also BRING YOUR OWN BOOZE and a lawn chair to the On On. Hot Dogs and snacks will be supplied', 'A BYOB On On in the garage at 10340-77 St NW', 'On On map: https://maps.app.goo.gl/Tyu65Tq78sRDpWTZA?g_st=ic | The Hares recommend short spikes for the Hash. It may be a bit icy! Also BRING YOUR OWN BOOZE and a lawn chair to the On On. Hot Dogs and snacks will be supplied'),
  ('cmtq28jr7001c04l7dzivm571', 1881, 'On On: Hilltop Pub, 8220 – 106 Ave NW, https://maps.app.goo.gl/9EykwXw5qMSrM9As5 | Bring out your best Sinatra, Deano and Sammy! Martinis welcome!', 'Hilltop Pub, 8220 – 106 Ave NW', 'On On map: https://maps.app.goo.gl/9EykwXw5qMSrM9As5 | Bring out your best Sinatra, Deano and Sammy! Martinis welcome!')
) AS v(id, run, old_desc, on_after, new_desc)
WHERE e.id = v.id
  AND e."runNumber" = v.run
  AND e.description = v.old_desc
  AND e."onAfter" IS NULL;

-- 2. EWH3: the map placed these metro stations by name and missed, by 0.9 to 7.5 km. #1501 had no pin.
--    Station positions are from OpenStreetMap, the same as in the scraper. Expected: 8 rows.
UPDATE "Event" e
SET latitude = v.lat, longitude = v.lng, "locationCity" = v.city, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmlrh0exs001604jx64srm6za', 'Old Town Alexandria/ King Street (Blue/Yellow)', 38.8055765::float8, 38.80653::float8, -77.06105::float8, 'Alexandria, VA'),
  ('cmlrh0f2x001m04jxoe5jg07n', 'King St-Old Town (Blue & Yellow)', 38.8055765, 38.80653, -77.06105, 'Alexandria, VA'),
  ('cmlrh0f9g002804jx7cgkezcv', 'Potomac Ave (Blue/Orange/Silver Line)', 38.8357762, 38.8813, -76.9852, 'Washington, DC'),
  ('cmlrh0fdh002k04jxzyi93cf6', 'Greenbelt (Green Line)', 39.0045544, 39.01117, -76.91046, 'Greenbelt, MD'),
  ('cmlrh0ffs002q04jxzhyfr0kj', 'King St (Blue/Yellow)', NULL, 38.80653, -77.06105, 'Alexandria, VA'),
  ('cmlrh0fna003g04jxzflngks4', 'Eisenhower Av', 38.8040277, 38.80034, -77.07113, 'Alexandria, VA'),
  ('cmlrh0fy8004k04jx6w31vlma', 'Georgia Avenue/Petworth (Green/Yellow)', 38.9071923, 38.93694, -77.02417, 'Washington, DC'),
  ('cmlrh0fyr004m04jxb29otgpb', 'King Street (Blue/Yellow)', 38.8212155, 38.80653, -77.06105, 'Alexandria, VA')
) AS v(id, venue, old_lat, lat, lng, city)
WHERE e.id = v.id
  AND e."locationName" = v.venue
  AND e.latitude IS NOT DISTINCT FROM v.old_lat;

-- 3. F3H3's hareline lists unnumbered runs under their own name; the old scraper dropped it and stored
--    "F3H3 Friday Trail". DEDUCED, not read from a source: the hares on all three are Crusader and Jelly
--    Mouth, Jelly Mouth founded Sake H3 (gotothehash.net), and their notes ("Start 7:30pm! Hash Cash
--    1000円") open like those of the run the page does label "Sake H3" (18 December). Expected: 3 rows.
UPDATE "Event" e
SET title = 'Sake H3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE e.id IN ('cmpn2ar18002z04lbfqg4g7wh', 'cmvjyw4pa000l04letyfd7tk3', 'cmwlh879h003v08jqkfpbvddr')
  AND e.title = 'F3H3 Friday Trail'
  AND e."haresText" = 'Crusader, Jelly MOuth';

COMMIT;
