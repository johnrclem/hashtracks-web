-- WS0 follow-up (2026-12-11): stored event rows that no scrape will repair, because the source no
-- longer lists them or the fix only applies to new scrapes. Refs #2909 #2956 #2963 #3266 #3273 #3284.
--
-- 1. #2909 OFH3 #404: the post moved. The stored sourceUrl returns 404; the latest RawEvent (1 Dec)
--    and the event's own EventLink already carry the republished post. Point sourceUrl there and
--    drop the EventLink, which the hareline side panel would otherwise show as a second,
--    identical link (the event page dedupes; the panel doesn't).
-- 2. #2956 Muscateers H3: two un-numbered meets kept the venue as their title. #3319 now puts the
--    venue in location (done) and sends no title, so merge keeps the stored one. Reset both to
--    merge's default for a run with no number ("Muscateers H3 Trail").
-- 3. #2963 Donnington H3: four rows whose street repeats itself, because the Post Code cell was
--    appended to an Area cell that already held it. #3355 now drops the repeat on new scrapes;
--    these rows are older than the page the scraper reads. The one row with extra text after the
--    repeated postcode (2025-01-19, a what3words address) is left as is: the fixed adapter would
--    build the same string.
-- 4. #3266 BSSH3, #3273 Charlotte H3, #3284 Chain Gang: run numbers for past runs older than the
--    Meetup feed. Each number is what the deployed Meetup adapter (#3385) reads from the stored
--    title with the source's prod config, except Charlotte's 2026-06-13 run, whose title quotes
--    "Trail" ("CH3 "Trail" #1243"); the adapter's trail anchor misses it, so it was read by hand.
--    Only CONFIRMED events, and only where no other event of the kennel has that number. Left
--    without a number: the cancelled copies of BSSH3 #26, Chain Gang #42 and Charlotte #1240 (each
--    has a confirmed twin) and BSSH3's "Inaugural" run (no digits in its title). BSSH3 has no
--    #23 of its own: the 2026-05-30 event, "The 22th & 23rd", gets #22, as the adapter reads it.
--
-- DATA-ONLY. Every statement is guarded on the values it replaces, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. #2909 ---------------------------------------------------------------------------------
UPDATE "Event"
SET "sourceUrl" = 'https://www.ofh3.com/2026/11/november-14-2026-ofh3-trail-404-404-not.html',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmvcgrlgs000504l2umytkwui'
  AND "sourceUrl" = 'https://www.ofh3.com/2026/10/ofh3-trail-404-november-trail-111426.html';

DELETE FROM "EventLink" l
USING "Event" e
WHERE e.id = 'cmvcgrlgs000504l2umytkwui'
  AND l."eventId" = e.id AND l.url = e."sourceUrl"
  AND e."sourceUrl" = 'https://www.ofh3.com/2026/11/november-14-2026-ofh3-trail-404-404-not.html';

-- 2. #2956 ---------------------------------------------------------------------------------
UPDATE "Event" e
SET title = 'Muscateers H3 Trail', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmw54m6gw000e08lb52pzfaf6', 'Qurum Public beach'),
  ('cmw54m707000k08lba2i6tmm6', 'Rock Bottom Bar Carpark')
) AS v(id, venue)
WHERE e.id = v.id AND e.title = v.venue AND e."locationName" = v.venue AND e."runNumber" IS NULL;

-- 3. #2963 ---------------------------------------------------------------------------------
UPDATE "Event" e
SET "locationStreet" = v.fixed, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmw58ct6t0349cohnvvrsxajb', 'TF8 7HT, TF8 7HT', 'TF8 7HT'),
  ('cmw58dh52038tcohnar59gavf', 'Buildwas Rd, Coalbrookdale, Ironbridge, Buildwas Rd, Coalbrookdale, Ironbridge', 'Buildwas Rd, Coalbrookdale, Ironbridge'),
  ('cmw58eorw03h3cohn0ihgpvcv', 'High St, Coalport, Telford, High St, Coalport, Telford', 'High St, Coalport, Telford'),
  ('cmw58fkb803mzcohnpkh5cw7q', '20 Coalport Rd, Telford TF7 5DP, TF7 5DP', '20 Coalport Rd, Telford TF7 5DP')
) AS v(id, stored, fixed)
WHERE e.id = v.id AND e."locationStreet" = v.stored;

-- 4. #3266 #3273 #3284 ---------------------------------------------------------------------
-- (id, date, the stored title the number was read from, run number)
UPDATE "Event" e
SET "runNumber" = v.rn, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  -- BSSH3 (#3266)
  ('cmnxmu10d0003zdhn6qv2rlih', DATE '2024-09-28', 'The 2nd Bangkok Weekend Trail Walk & Run (BSSH3)', 2),
  ('cmnxmu1ij0005zdhnl427dhvs', DATE '2024-10-26', 'The 3rd Bangkok Weekend Trail Walk & Run (BSSH3)', 3),
  ('cmnxmu1tt0007zdhnam49uu7i', DATE '2024-11-30', 'The 4th Bangkok Weekend Trail Walk & Run (BSSH3)', 4),
  ('cmnxmu2bk0009zdhnm8jnb0fj', DATE '2024-12-07', 'The 5th Bangkok Weekend Trail Walk & Run (BSSH3) - City Special', 5),
  ('cmnxmu2pn000bzdhn4v9kaexx', DATE '2025-01-25', 'The 6th Bangkok Weekend Trail Walk & Run (BSSH3)', 6),
  ('cmnxmu2ye000dzdhnejfq3z8a', DATE '2025-03-01', 'The 7th Bangkok Weekend Trail Walk & Run (BSSH3)', 7),
  ('cmnxmu38o000fzdhn916plt38', DATE '2025-03-29', 'The 8th Bangkok Weekend Trail Walk & Run (BSSH3)', 8),
  ('cmnw0eq6x000m04jrf7cr5z2u', DATE '2025-04-26', 'The 9th Bangkok Weekend Trail Walk & Run (BSSH3)', 9),
  ('cmnw0eq34000k04jrlvz7b73d', DATE '2025-06-14', 'The 12th Bangkok Weekend Trail Walk & Run (BSSH3)', 12),
  ('cmnw0epza000i04jr0wptcggv', DATE '2025-08-30', 'The 13th Bangkok Weekend Trail Walk & Run (BSSH3) - 1 Year Anniversary', 13),
  ('cmnw0epw5000g04jru69ezlub', DATE '2025-09-20', 'The 14th Bangkok Weekend Trail Walk & Run (BSSH3)', 14),
  ('cmnw0epqi000e04jrojuvisi6', DATE '2025-10-25', 'The 15th Bangkok Weekend Trail Walk & Run (BSSH3)', 15),
  ('cmnw0epjv000c04jroyroqce9', DATE '2025-11-29', 'The 16th Bangkok Weekend Trail Walk & Run (BSSH3)', 16),
  ('cmnw0epdf000a04jrekzyezap', DATE '2025-12-20', 'The 17th Bangkok Weekend Trail Walk & Run (BSSH3)', 17),
  ('cmnw0eozp000804jrhfds3c5w', DATE '2026-01-31', 'The 18th Bangkok Weekend Trail Walk & Run (BSSH3)', 18),
  ('cmnw0eou4000604jrzehluytg', DATE '2026-03-14', 'The 19th Bangkok Weekend Trail Walk & Run (BSSH3)', 19),
  ('cmnw0eomz000404jrndlkii9d', DATE '2026-03-28', 'The 20th Bangkok Weekend Trail Walk & Run (BSSH3)', 20),
  ('cmnw0eofi000204jr4g0ret82', DATE '2026-04-25', 'The 21st Bangkok Weekend Trail Walk & Run (BSSH3)', 21),
  ('cmph6579q000n04jp6hdr6dui', DATE '2026-05-30', 'The 22th & 23rd Bangkok Weekend Trail Walk & Run (BSSH3)', 22),
  ('cmp4b6gnq000404l2lhxz3qw6', DATE '2026-06-20', 'The 24th Bangkok Weekend Trail Walk & Run (BSSH3)', 24),
  ('cmrf6pr6b001r04k37t7v0cz5', DATE '2026-08-29', 'The 25th Bangkok Weekend Trail Walk & Run (BSSH3)', 25),
  -- Charlotte H3 (#3273)
  ('cmnxn4rp3000v9yhnmfcyk3np', DATE '2024-05-25', 'Trail # 1188', 1188),
  ('cmnxn4sb3000z9yhnnrauwesm', DATE '2024-07-06', 'Trail 1191 "Fourth of Juluau (aka Everyone get''s Lei''d)"', 1191),
  ('cmnxn4srd00119yhn6ldl4yx3', DATE '2024-07-20', 'Trail 1192 Running of the Bulls Hash', 1192),
  ('cmnxn51us002f9yhnyz2wflsh', DATE '2025-03-29', 'Charlotte House Harriers!!! Trail # 1211 Sip and Craft……', 1211),
  ('cmnxn5294002h9yhnqlbsgahx', DATE '2025-04-12', 'Charlotte House Harriers, Trail # 1212 - A Hancock House Warming', 1212),
  ('cmnxn52n8002j9yhnm8r1j5lr', DATE '2025-04-26', 'Charlotte House Harriers!!! Trail # 1214 Just Another Saturday', 1214),
  ('cmnxn531t002l9yhnpprplfla', DATE '2025-05-10', 'Charlotte House Harriers - Trail# 1215', 1215),
  ('cmnxn57bu00399yhnvnolf36q', DATE '2025-08-02', 'Charlotte H3 Trail # 1224 - Street hits the Charlotte Streets!', 1224),
  ('cmmsf4ztl001j04jtyexa35ot', DATE '2026-04-18', 'Charlotte H3 Trail #1239 - Reduce, Reuse, Recycle!!!!', 1239),
  ('cmon5ssmx000b04k06j683s8c', DATE '2026-05-03', 'Charlotte H3 Trail #1240 - Stream Cleanup', 1240),
  ('cmo0cvg7m000804kyn95itr64', DATE '2026-05-30', 'Charlotte H3 Trail #1242 - Will Squat for Beer', 1242),
  ('cmo0cvgam000a04kyqjmxqmqc', DATE '2026-06-13', 'CH3 "Trail" #1243 - HasHY BeeRDaY pArtY for Just Kate, BTH, Hung and Brown!', 1243),
  ('cmrjgyfuz000p04jp9p437lpd', DATE '2026-07-25', 'Charlotte H3 Trail #1246 - The Goose Returns!', 1246),
  -- Chain Gang (#3284)
  ('cmw4agtel01nbfohn54ke417a', DATE '2023-04-22', 'Chain Gang Hash House Harriers #2 - Bananta leads!', 2),
  ('cmw4agucp01npfohng2a93a3m', DATE '2023-05-13', 'Chain Gang Hash House Harriers #3 - Tower!', 3),
  ('cmw4agvyt01odfohnv6v0wfau', DATE '2023-06-24', 'Chain Gang Hash House Harriers #4 - 17 Cumming on 18!', 4),
  ('cmw4agwcw01ojfohnip6lpz3b', DATE '2023-07-01', 'Chain Gang Hash House Harriers #5', 5),
  ('cmw4agy4g01p9fohnb3v5ct0g', DATE '2023-08-12', 'Chain Gang Hash House Harriers Ride #6!', 6),
  ('cmw4agzlk01pvfohnr7o879g9', DATE '2023-09-16', 'Chain Gang Hash House Harriers #7: Beginner Friendly Bash!', 7),
  ('cmw4ah0z901qffohnmcdnn4by', DATE '2023-10-21', 'Chain Gang Hash House Harriers: Our 8th Ride!', 8),
  ('cmw4ah27201qxfohnrr70i1hh', DATE '2023-11-18', 'Chain Gang Hash House Harriers: Our 9th Ride!', 9),
  ('cmw4ah36a01rbfohnhm72o9vb', DATE '2023-12-16', 'Chain Gang Hash House Harriers: Our 10th Ride!', 10),
  ('cmw4ah8lz01tjfohnxe092x17', DATE '2024-04-20', 'Chain Gang Hash House Harriers #14 - Bike Hash', 14),
  ('cmw4ah9dg01tvfohnlqqyhw23', DATE '2024-05-11', 'Chain Gang Hash House Harriers #15 - Bike Hash', 15),
  ('cmw4ahb2d01ujfohnjmlfs4qb', DATE '2024-06-22', 'Chain Gang Hash House Harriers #16 - I Feel Tower', 16),
  ('cmw4ahc9o01v1fohnudxbw5h2', DATE '2024-07-20', 'Chain Gang Hash House Harriers #17 - Southside Bike Ride!', 17),
  ('cmw4ahdcn01vhfohn567kxh8v', DATE '2024-08-17', 'Chain Gang Hash House Harriers #18 - Danger Top Bike Hash', 18),
  ('cmw4ahf6k01w7fohnv2yy91ji', DATE '2024-09-28', 'Chain Gang Hash House Harriers #19 - 2nd''s 2nd Bike Dressage!', 19),
  ('cmw4ahg8701wnfohnphq23995', DATE '2024-10-19', 'Chain Gang Hash House Harriers #20 - Capital Trail', 20),
  ('cmw4ahht701xbfohnpfcvhqx0', DATE '2024-11-23', 'Chain Gang H3 #21 - 17 - Anytime Beer Company', 21),
  ('cmw4ahixg01xrfohnqna6z1x6', DATE '2024-12-21', 'Chain Gang Hash House Harriers #22 - Bike Hash', 22),
  ('cmw4ahji201xzfohnkxjbeaa1', DATE '2025-01-04', 'Chain Gang Hash House Harriers #23 - Vomiteen Bike Hash', 23),
  ('cmw4ahks901yhfohn795vhm14', DATE '2025-02-08', 'Chain Gang Hash House Harriers #24 - Choo Choo', 24),
  ('cmw4ahm6z01z1fohn4x8qfwta', DATE '2025-03-15', 'Chain Gang Hash House Harriers #26 AGM & changing of the guard!', 26),
  ('cmw4ahod601zxfohnaw5lb35b', DATE '2025-04-26', 'Chain Gang Hash House Harriers #27- 1st trail. Nailed it!', 27),
  ('cmn97i6sn000804jry910h0q8', DATE '2026-03-28', 'Chain Gang Hash House Harriers Trail #39', 39)
) AS v(id, run_date, title, rn)
WHERE e.id = v.id
  AND e.date::date = v.run_date
  AND e.title = v.title
  AND e.status = 'CONFIRMED'::"EventStatus"
  AND e."runNumber" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Event" o WHERE o."kennelId" = e."kennelId" AND o."runNumber" = v.rn);

COMMIT;
