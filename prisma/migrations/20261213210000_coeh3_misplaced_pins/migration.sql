-- City of Exeter H3: correct the map pin of 34 past runs.
--
-- The kennel's blog archive gives a short place name per run, and several were geocoded to a place
-- of the same name elsewhere in England (Bampton in Oxfordshire, Iford in Wiltshire, White Cross in
-- Cornwall). Each run below is placed by the kennel's own words: the previous week's "next week
-- we're at" post, the run's recap, its calendar entry, or those of another run at the same venue.
-- The 566 pinned runs were screened by place name and, where there was one, against the kennel's
-- announcement. That finds pins in the wrong place, not small errors. White Cross, Clannaborough
-- Cross, Keepers Cottage, Bampton and Exton are right to about a mile (postcode or village level).
--
-- Only the coordinates and the derived town change. The venue names stay as the kennel wrote them.
-- All 34 runs are older than both Exeter sources' 365-day window, so no scrape touches them.
--
-- DATA-ONLY. Each row is guarded on its date, venue name and old pin, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Event" e
SET latitude = v.lat, longitude = v.lng, "locationCity" = v.city,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    -- Stowford Cross car park, Woodbury Common (the 2021 calendar entry gives EX10 0JB; was North Devon)
    ('cmxdg1dnb00014fhnfjw1lyaj', DATE '2008-08-31', 'Stowford Cross', 51.147694::float8, -3.91342::float8, 50.6714202::float8, -3.3363374::float8, 'Colaton Raleigh, England'),
    ('cmxdg1n5100234fhnw1huu4h5', DATE '2009-05-17', 'Stowford Cross', 51.147694::float8, -3.91342::float8, 50.6714202::float8, -3.3363374::float8, 'Colaton Raleigh, England'),
    ('cmxdg1qlw002z4fhn9hdo90o6', DATE '2009-09-06', 'Stowford Cross', 51.147694::float8, -3.91342::float8, 50.6714202::float8, -3.3363374::float8, 'Colaton Raleigh, England'),
    ('cmxdg2utn00dr4fhnrsh1isep', DATE '2016-01-17', 'Stowford Cross', 51.147694::float8, -3.91342::float8, 50.6714202::float8, -3.3363374::float8, 'Colaton Raleigh, England'),
    ('cmw50unkk000fdohn34dbpnnh', DATE '2021-10-24', 'Stowford Cross', 51.147694::float8, -3.91342::float8, 50.6714202::float8, -3.3363374::float8, 'Colaton Raleigh, England'),
    -- Woodbury Common: announced as Warren CP (2018-02-11) and Four Firs (the other two); was Axminster
    ('cmxdg3das00it4fhns1bmx63o', DATE '2018-02-11', 'Woodbury Common', 50.77394::float8, -2.9975408::float8, 50.6852212::float8, -3.3587685::float8, 'Colaton Raleigh, England'),
    ('cmxdg3flt00jj4fhn0ms65505', DATE '2018-06-24', 'Woodbury Common', 50.77394::float8, -2.9975408::float8, 50.6691257::float8, -3.3713735::float8, 'Budleigh Salterton, England'),
    ('cmxdg3opq00m94fhnv09hrr0y', DATE '2019-08-11', 'Woodbury Common', 50.77394::float8, -2.9975408::float8, 50.6691257::float8, -3.3713735::float8, 'Budleigh Salterton, England'),
    -- Warren Car Park, misspelled; the week before links the Woodbury Common car park (was near Plymouth)
    ('cmxdg2szd00db4fhn52hbysyg', DATE '2015-11-22', 'Waren Car Park', 50.3011271::float8, -4.0500052::float8, 50.6852212::float8, -3.3587685::float8, 'Colaton Raleigh, England'),
    -- Iford Manor, Southbrook Lane, EX5 2PG: the calendar gives these coordinates (was Wiltshire and Dorset)
    ('cmw50uzjf002ndohn1qg45dm4', DATE '2022-11-13', 'Iford Manor (AGPU)', 51.3289698::float8, -2.2880119::float8, 50.759287::float8, -3.388149::float8, 'Whimple, England'),
    ('cmw50v2zh003bdohnbgs0aai6', DATE '2023-02-26', 'Iford', 50.7403548::float8, -1.8078483::float8, 50.759287::float8, -3.388149::float8, 'Whimple, England'),
    ('cmw50vlob0073dohn5vo0gmc7', DATE '2024-11-17', 'Ilford Manor', 51.3289698::float8, -2.2880119::float8, 50.759287::float8, -3.388149::float8, 'Whimple, England'),
    -- White Cross car park, East Hill, EX10 0LR: the recaps look down on Sidmouth (was Cornwall)
    ('cmxdg1nti00294fhnpgiska1e', DATE '2009-06-07', 'White Cross CP', 50.399236::float8, -4.970034::float8, 50.7246076::float8, -3.254052::float8, 'White Cross, England'),
    ('cmxdg254z006x4fhn0i8h9gbb', DATE '2011-04-03', 'White Cross CP', 50.399236::float8, -4.970034::float8, 50.7246076::float8, -3.254052::float8, 'White Cross, England'),
    -- Keepers Cottage, Newton St Cyres: directions posted for the 2010 run; the same two hares laid
    -- the 2009 run from there (was Kentisbeare)
    ('cmxdg1s8t003f4fhnhtnyfxpq', DATE '2009-11-08', 'Keepers Cottage', 50.851884::float8, -3.330734::float8, 50.7625162::float8, -3.5904214::float8, 'Newton Saint Cyres, England'),
    ('cmxdg21se005t4fhnz88efin7', DATE '2010-10-31', 'Keepers Cottage', 50.851884::float8, -3.330734::float8, 50.7625162::float8, -3.5904214::float8, 'Newton Saint Cyres, England'),
    -- Cofton Holiday Park, Starcross EX6 8RP: grid reference SX967803 (was Dawlish)
    ('cmxdg3iyf00kf4fhnf4hv2hl5', DATE '2018-11-11', 'Cofton Holiday Park', 50.5818145::float8, -3.4656457::float8, 50.61369::float8, -3.4607::float8, 'Starcross, England'),
    ('cmw50vqoy0083dohnr5p7os5h', DATE '2025-04-13', 'Cofton Holiday Park', 50.5818145::float8, -3.4656457::float8, 50.61369::float8, -3.4607::float8, 'Starcross, England'),
    -- Woodbury Castle car park: the 2015 announcement links it (was 1.7 to 2.3 km west)
    ('cmxdg1v5m00454fhn3vtmtuts', DATE '2010-02-07', 'Castle CP, Woodbury Common', 50.6743181::float8, -3.404279::float8, 50.676591::float8, -3.370982::float8, 'Colaton Raleigh, England'),
    ('cmxdg28g1007v4fhn2oeeef7q', DATE '2012-01-22', 'Castle Car Park Woodbury Common', 50.677631::float8, -3.3946009::float8, 50.676591::float8, -3.370982::float8, 'Colaton Raleigh, England'),
    ('cmxdg2mo100bl4fhnduzh18os', DATE '2015-03-22', 'Castle Car Park, Woodbury Common', 50.677631::float8, -3.3946009::float8, 50.676591::float8, -3.370982::float8, 'Colaton Raleigh, England'),
    -- Single runs, each placed by the kennel's own announcement, recap or calendar entry
    ('cmxdg28rg007x4fhnrwntwxqd', DATE '2012-01-29', 'Harcombe CP off Haldon Hill', 50.7095211::float8, -3.196292::float8, 50.6307596::float8, -3.5657025::float8, 'Chudleigh, England'), -- recap: Haldon Hill
    ('cmxdg2fy5009t4fhnkzziygma', DATE '2014-06-29', 'Exton', 51.091723::float8, -3.529892::float8, 50.668092::float8, -3.43806::float8, 'Exton, England'), -- map in the recap: Exton on the Exe
    ('cmxdg2pwl00cd4fhnwspwj7ya', DATE '2015-06-28', 'Newton St Cyres', 50.770277::float8, -3.592429::float8, 50.786614::float8, -3.585544::float8, 'Newton Saint Cyres, England'), -- posted map link
    ('cmxdg2wb600e94fhnxisfq8na', DATE '2016-03-20', 'Budleigh Salterton Riding Stables', 50.6305288::float8, -3.3200764::float8, 50.6420283::float8, -3.3567018::float8, 'Budleigh Salterton, England'), -- riding school, Dalditch Lane
    ('cmxdg37nh00hj4fhnb1ego83h', DATE '2017-07-02', 'Estuary View, Woodbury Common', 50.6316451::float8, -3.3165041::float8, 50.676587::float8, -3.371873::float8, 'Woodbury, England'), -- posted map link, Castle CP west side
    ('cmxdg3a6k00i14fhnezrjsznf', DATE '2017-09-17', 'Clannaborough Cross', 50.8080146::float8, -3.7779483::float8, 50.7084476::float8, -3.904252::float8, 'South Zeal, England'), -- posted as EX20 2QD, near Throwleigh
    ('cmxdg3ele00j74fhnvgvhl8sj', DATE '2018-04-22', 'Peak Hill', 50.5094714::float8, -4.0365815::float8, 50.6780521::float8, -3.2622035::float8, 'Sidmouth, England'), -- posted as SY109872, Mutters Moor
    ('cmxdg3n2z00lr4fhnzaczvs3p', DATE '2019-06-02', 'Bampton', 51.7263439::float8, -1.5458701::float8, 50.990462::float8, -3.4883825::float8, 'Bampton, England'), -- posted as Bampton EX16, Devon
    ('cmxdg3s0m00n54fhn2x3w6gni', DATE '2019-12-22', 'The White Hart', 50.6752878::float8, -3.4033119::float8, 50.7206105::float8, -3.5304194::float8, 'Exeter, England'), -- calendar: White Hart, Exeter
    ('cmxdg3s9k00n74fhnyat2tafv', DATE '2020-01-05', 'Joneys Cross, Woodbury Common', 50.6743181::float8, -3.404279::float8, 50.6995677::float8, -3.3367736::float8, 'Stoneyford, England'), -- same pin as the other Joneys Cross runs
    ('cmw50ulfh0001dohnwr6qh4bo', DATE '2020-10-04', 'East Hill, Ottery St Mary', 50.7511782::float8, -3.279352::float8, 50.74846::float8, -3.23951::float8, 'Ottery Saint Mary, England'), -- calendar: SY 126 950
    ('cmw50uqq4000zdohnted8jzjo', DATE '2022-03-06', 'Red Rock Brewery', 50.9399578::float8, -3.3049056::float8, 50.5664338::float8, -3.5552402::float8, 'Humber, England'), -- posted as Higher Humber Farm, TQ14 9TD
    ('cmw50vsez008fdohn4ia54khm', DATE '2025-06-01', 'Littleham', 50.9887284::float8, -4.2256::float8, 50.6218836::float8, -3.3742883::float8, 'Littleham, England') -- calendar: near the Clinton Arms, Exmouth
) AS v(id, run_date, venue, old_lat, old_lng, lat, lng, city)
WHERE e.id = v.id
  AND e.date::date = v.run_date
  AND e."locationName" = v.venue
  AND abs(e.latitude - v.old_lat) < 0.00001
  AND abs(e.longitude - v.old_lng) < 0.00001;

COMMIT;
