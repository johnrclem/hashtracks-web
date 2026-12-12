-- WS1 round 2, part 2 (2026-12-12): event rows the fixed Google Calendar configs (part 1,
-- 20261212170000_ws1_r2_gcal_configs) can't reach, because they are older than each source's
-- scrape window or the calendar itself is wrong. Refs #3492 #3493 #3495 #3496 #3497 #3500 #3501
-- #3502 #3505 #3517 #3518 #3519 #3521.
--
-- 1. Copenhagen CH4:
--    * #3492: 33 rows store the theme "Full moon" as the hare. The hare comes from the kennel's
--      own runsheet (https://ch4.dk/, past rows in HTML comments), joined by run number and date.
--      Four have no hare there ("Live Hares") and are cleared.
--    * #3493 / #3495: 34 rows get the hare their title names, the run number from the runsheet,
--      and the title the adapter now builds. The calendar repeats a number for #354 and #361,
--      so those two titles take the runsheet's.
--    * #3496: run #260 was 2017-02-11, not 2012. The calendar entry repeats every 11 February, and
--      an earlier clean-up kept the wrong copy.
-- 2. Kennel moves (Event and its primary EventKennel row):
--    * #3500: 24 "Moom" / "Moooon" trails from Boston H3 to Boston Moon. Three name a second kennel
--      (7-Eleven, Lunar H3) that HashTracks doesn't have, so there is no co-host to add.
--    * #3501: three runs haring "No Man on the Moon" from Boston Moon to Boston H3. The 2020-08-05
--      one has no "BH3:" prefix: BH3 ran every other Wednesday that summer and it fills the gap.
--      Its title still routes to Boston Moon, years outside the scrape window, so route it first
--      if that range is ever backfilled.
--    * #3497: CH4 #233 from CH3 to CH4.
--    No event of the new kennel shares a date with any of them, and none has a check-in.
-- 3. Boston Moon: #3502's 2025-03-21 hare; #3505's three run numbers ("Blue Moon Hash #2" counts
--    blue moons; "99th" and "100th" are ordinals no pattern reads).
-- 4. Stuttgart DST:
--    * #3517: three venues from "🍺 On Start:" lines, pinned from the map link beside each.
--    * #3518: "Hare Roulette" and "Hare Disaster" were cut to "Roulette" and "Disaster".
--    * #3519: ten run numbers from titles with no "#".
--    * #3521: three hares that ran into the next line or the rest of a sentence.
--
-- DATA-ONLY. Every statement is guarded on the values it replaces, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Copenhagen CH4 -------------------------------------------------------------------------
-- #3492: theme stored as the hare
UPDATE "Event" e
SET "haresText" = t.hares, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmof68m8v004vfdhn8iz6wfzf', 'Joint Venture'),
  ('cmof68wh6006xfdhnx82pq4im', 'Codpiece'),
  ('cmof69f4z00anfdhniibj2aq3', 'The Philipino Boys'),
  ('cmof69h1c00b1fdhnelpa83dd', 'Red Carpet'),
  ('cmof6aqca00kzfdhnqxdubodt', 'Codpiece'),
  ('cmof6asvx00lhfdhnd24h628t', 'Joint Venture'),
  ('cmof6aujj00ltfdhn2x35qj8y', 'Codpiece'),
  ('cmof6awh100m7fdhngwcce050', 'Codpiece and friends'),
  ('cmof6ayy900mrfdhnfo4kpxyz', 'Codpiece'),
  ('cmof6b3ks00npfdhnxek639jq', '2 Bottles'),
  ('cmof6b8xx00ovfdhnalekygqo', 'Codpiece and friends'),
  ('cmof6bdoz00pvfdhnax9b4ppy', NULL),
  ('cmof6bf8o00q7fdhnmil7cugv', NULL),
  ('cmof6bmjk00rrfdhn6d81az8q', 'Codpiece'),
  ('cmof6boqv00s7fdhn7d3elnog', 'Stains The Sheets'),
  ('cmof6bqi500slfdhnikxd1bkf', 'The CH4 Junta'),
  ('cmof6bv1400tjfdhnempm5xa3', 'Codpiece'),
  ('cmof6cffj00xrfdhnsxp11lei', 'Flagpole'),
  ('cmof6cm4e00z5fdhnmkbr5t6w', 'Codpiece and friends'),
  ('cmof6coez00zlfdhnwnx9la64', 'Thunderpiss and Just Søren'),
  ('cmof6cuqt010xfdhnn0x7ssrk', 'Stains The Sheets'),
  ('cmof6czwq011zfdhnq493pqhx', NULL),
  ('cmof6d13o0129fdhnlnr31hyr', 'Codpiece'),
  ('cmof6d1u8012ffdhnjtj401su', NULL),
  ('cmof6d2oh012lfdhna4mzhhyk', 'Thunderpiss and Codpiece'),
  ('cmof6d99r013vfdhnkrexlrv4', 'Thunder & Doggy Bag'),
  ('cmof6dc8n014ffdhnwjp64v2v', 'Thunderpiss and Codpiece'),
  ('cmof6dpyb017pfdhnjdbx93cz', 'Ib von Täinen'),
  ('cmof6e88o01bffdhnchsl9f0q', 'Codpiece and friends'),
  ('cmof6ei8q01djfdhntd0yhzzp', 'Flagpole'),
  ('cmof6ekfk01dzfdhn5op8wqd4', 'Thunder'),
  ('cmof6emkx01ehfdhn2spwihht', 'Codpiece'),
  ('cmof6eqb601fbfdhno56ay67w', 'Codpiece')
) AS t(id, hares)
WHERE e.id = t.id AND e."haresText" ~* '^full moon( hash)?$';

-- #3493 / #3495: hare, run number and title
UPDATE "Event" e
SET title = t.title, "haresText" = t.hares, "runNumber" = t.run, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmof68g0p003lfdhnvkj5y471', 'CH4 219 - Red Carpet', 'CH4 219', 'Red Carpet', 219),
  ('cmof68hgb003vfdhney28alfq', 'CH4 220 - Christianshavn Metro - Codpiece', 'CH4 220 - Christianshavn Metro', 'Codpiece', 220),
  ('cmof691hk007vfdhn5mpt6boh', 'CH4 232 Full Moon & Friday 13th Hash part lll Hare: Steaming Cougar Bait', 'CH4 232 Full Moon & Friday 13th Hash part lll', 'Steaming Cougar Bait', 232),
  ('cmof69nqu00cdfdhnwsqjao3n', 'CH4 243 - Vinstuen Femmeren, Classensgade 5 - Calapso', 'CH4 243 - Vinstuen Femmeren, Classensgade 5', 'Calapso', 243),
  ('cmof6a2s000fpfdhn2pwsc6gq', 'CH4 249 (Full Moon) -Nordhavn St - Thunderpiss', 'CH4 249 (Full Moon) -Nordhavn St', 'Thunderpiss', 249),
  ('cmof6acdy00hxfdhn879ko5qy', 'CH4 #254 - Full Moon Hash - Little Sperm Maid', 'CH4 #254 - Full Moon Hash', 'Little Sperm Maid', 254),
  ('cmof6ak4v00jlfdhnqdc4tl3h', 'CH4 run258', 'CH4 run258', NULL, 258),
  ('cmof6cxi6011ffdhn5zwbuy1r', 'CH4 297 (Full moon) - Hare Urine Trouble', 'CH4 297', 'Urine Trouble', 297),
  ('cmof6e04r019tfdhnu0pfkhuh', 'CH4 Full Moon - 315 - Meatloaf Memorial', 'CH4 Full Moon - 315 - Meatloaf Memorial', NULL, 315),
  ('cmof6e6h001b1fdhn8ap1ws4v', 'CH4 Full Moon 318', 'CH4 Full Moon 318', NULL, 318),
  ('cmof6ecnd01cbfdhnceph6g9n', 'CH4 321 (Full moon) - 2 Bottles', 'CH4 321', '2 Bottles', 321),
  ('cmof6eerc01crfdhnpyg8mn9d', 'CH4 #322 - Oh My Dog', 'CH4 #322', 'Oh My Dog', 322),
  ('cmof6esw201fvfdhn79rtgtbr', 'CH4 - #329 - Two Bottles', 'CH4 - #329', 'Two Bottles', 329),
  ('cmof6eyha01h3fdhnjgx9ceay', 'CH4 332 (Full moon) - Mobile Dick - NOTE START TIME', 'CH4 332', 'Mobile Dick', 332),
  ('cmof6f22801hvfdhnvy9hu5aa', 'CH4 334 (Full moon) - Nordhavn METRO - Two Bottles and Sirena', 'CH4 334 (Full moon) - Nordhavn METRO', 'Two Bottles and Sirena', 334),
  ('cmof6f3uu01i9fdhnckgt6jmp', 'CH4 Full Moon #335 - Codpiece and Friends', 'CH4 Full Moon #335', 'Codpiece and Friends', 335),
  ('cmof6f6iv01ivfdhnvf4f30sy', 'CH4 336 - Oh My Dog', 'CH4 336', 'Oh My Dog', 336),
  ('cmof6f8ia01j9fdhngqt7khgt', 'CH4 #337 - Little Sperm Maid', 'CH4 #337', 'Little Sperm Maid', 337),
  ('cmof6fatm01jpfdhnkikwgrhf', 'CH4 - Flagpole', 'CH4 #338', 'Flagpole', 338),
  ('cmof6fjz501lpfdhnpqipdn82', 'CH4 342 - Cafe Ellebo - The Easter Bunnies', 'CH4 342 - Cafe Ellebo', 'The Easter Bunnies', 342),
  ('cmof6flx501m5fdhn96kvgdpb', 'CH4 343 - Codpiece', 'CH4 343', 'Codpiece', 343),
  ('cmof6fofr01mpfdhnug2l79ka', 'CH4 #344 - Nordhavn St - Oh My Dog', 'CH4 #344 - Nordhavn St', 'Oh My Dog', 344),
  ('cmof6fqhy01n5fdhnj8fjhkzi', 'CH4 #345 - Frederiksberg Ølbar - Doggie Bag', 'CH4 #345 - Frederiksberg Ølbar', 'Doggie Bag', 345),
  ('cmof6fsaj01njfdhn0etc9cdn', 'CH4 346 - Amagar Bryghus - Little Spermaid', 'CH4 346 - Amagar Bryghus', 'Little Spermaid', 346),
  ('cmof6fwzt01onfdhnb8xkgugl', 'CH4 349 - Cafe Lystig - Little SPerm Maid', 'CH4 349 - Cafe Lystig', 'Little Sperm Maid', 349),
  ('cmof6fyaf01oxfdhn6u0avw00', 'CH4 350 Dybbølsbro Station, Chemical Attraction', 'CH4 350 Dybbølsbro Station', 'Chemical Attraction', 350),
  ('cmof6g0yo01plfdhnndn4ub2k', 'CH4 351 - Oh My Dog! and friends', 'CH4 351', 'Oh My Dog! and friends', 351),
  ('cmof6g35o01q7fdhnb3l329ew', 'CH4 352 - Carlsberg Station - Red Carpet', 'CH4 352 - Carlsberg Station', 'Red Carpet', 352),
  ('cmof6g4v201qnfdhnv3c1hqpa', 'CH4 353 - Nørdhavn St - Oh My Dog', 'CH4 353 - Nørdhavn St', 'Oh My Dog', 353),
  ('cmof6g6m301r1fdhn43iv0lat', 'CH4 352 - Valby St - Deep and Smelly Penetration', 'CH4 #354 - Valby St', 'Deep and Smelly Penetration', 354),
  ('cmnev4hpy001704l51wvm7cu4', 'CH4 356 Viktoria Bar - Red Carpet, Codpiece', 'CH4 356 Viktoria Bar', 'Red Carpet, Codpiece', 356),
  ('cmnev4omh002r04l5rqw771px', 'CH4 360 ØB Ølbar - Codpiece, Oeuf, Calapso', 'CH4 360 ØB Ølbar', 'Codpiece, Oeuf, Calapso', 360),
  ('cmnev4qoi003704l5q0e0lcvt', 'CH4 360 - Red Carpet and Codpiece', 'CH4 #361', 'Red Carpet and Codpiece', 361),
  ('cmnev4wka004l04l5ce16oma0', 'CH4 364 - Cafe 2''eren, Lust Jucie', 'CH4 364 - Cafe 2''eren, Lust Jucie', 'Lust Jucie', 364)
) AS t(id, stored_title, title, hares, run)
WHERE e.id = t.id AND e.title = t.stored_title AND e."haresText" IS NULL
  AND (e.title, e."haresText", e."runNumber") IS DISTINCT FROM (t.title, t.hares, t.run);

-- #3496: run #260's year
UPDATE "Event"
SET date = '2017-02-11 12:00:00',
    "dateUtc" = '2017-02-11 19:00:00',
    "haresText" = 'Codpiece',
    "sourceUrl" = 'https://www.google.com/calendar/event?eid=dTFtdmFoNTJscm9vamR2Yjh2N3I3bHExMDRfMjAxNzAyMTFUMTkwMDAwWiBjaDMuYXJjaGl2ZUBt',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmof67ust0001fdhnriaqlalr' AND date::date = DATE '2012-02-11';

-- 2. Kennel moves ---------------------------------------------------------------------------
CREATE TEMP TABLE ws1_r2_moves ON COMMIT DROP AS
SELECT e.id AS event_id, f.id AS from_id, k.id AS to_id
FROM (VALUES
  ('cmmhwwxhf01dg04jxr5lvfbuj', 'boh3', 'bos-moon'),
  ('cmmhwwsxs018y04jxudgyr7nc', 'boh3', 'bos-moon'),
  ('cmmhwwqvf017204jxjx2x1a4x', 'boh3', 'bos-moon'),
  ('cmmhwwpgv015m04jxyx5s0t0e', 'boh3', 'bos-moon'),
  ('cmmhwwo3z014k04jxpzgq6nif', 'boh3', 'bos-moon'),
  ('cmmhwwn62013m04jxwurop83h', 'boh3', 'bos-moon'),
  ('cmmhwwl6u011u04jxj1u519wb', 'boh3', 'bos-moon'),
  ('cmmhwwjpo010804jx43td1pw0', 'boh3', 'bos-moon'),
  ('cmmhww1io00ka04jxy5lmtoan', 'boh3', 'bos-moon'),
  ('cmmhww0nw00iy04jxj6k8l2uj', 'boh3', 'bos-moon'),
  ('cmmhww05p00hw04jxoya6uhov', 'boh3', 'bos-moon'),
  ('cmmhwvzv300he04jx2py53e4g', 'boh3', 'bos-moon'),
  ('cmmhwvyw700fm04jx6qp7mc04', 'boh3', 'bos-moon'),
  ('cmmhwvwz900dm04jxlptmuzk5', 'boh3', 'bos-moon'),
  ('cmmhwvw6c00cu04jxm0b2dc6w', 'boh3', 'bos-moon'),
  ('cmmhwvvuk00cg04jxso656ail', 'boh3', 'bos-moon'),
  ('cmmhwvvlf00ca04jx11yzel5l', 'boh3', 'bos-moon'),
  ('cmmhwvua800be04jxe06fbtlz', 'boh3', 'bos-moon'),
  ('cmmhwvtzp00b404jxh2r67d5g', 'boh3', 'bos-moon'),
  ('cmmhwvs1u009m04jxpv66uhm8', 'boh3', 'bos-moon'),
  ('cmmhwvd5b000404jx6viow421', 'boh3', 'bos-moon'),
  ('cmmk08fhq03co04l1vlzj5gjm', 'boh3', 'bos-moon'),
  ('cmmk08ea503bs04l1cjafo9a0', 'boh3', 'bos-moon'),
  ('cmmk08cjz03as04l1v7nd2y6h', 'boh3', 'bos-moon'),
  ('cmmhwx20e01hi04jx4fy4lx61', 'bos-moon', 'boh3'),
  ('cmmhwwn3o013i04jxp3ckzuz4', 'bos-moon', 'boh3'),
  ('cmmhww01b00hm04jx7ufyfbk5', 'bos-moon', 'boh3'),
  ('cmof693ew0089fdhnaqyzdxkj', 'ch3-dk', 'ch4-dk')
) AS t(id, from_code, to_code)
JOIN "Kennel" f ON f."kennelCode" = t.from_code
JOIN "Kennel" k ON k."kennelCode" = t.to_code
JOIN "Event" e ON e.id = t.id AND e."kennelId" = f.id;

UPDATE "EventKennel" ek
SET "kennelId" = m.to_id
FROM ws1_r2_moves m
WHERE ek."eventId" = m.event_id AND ek."kennelId" = m.from_id AND ek."isPrimary";

UPDATE "Event" e
SET "kennelId" = m.to_id, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM ws1_r2_moves m
WHERE e.id = m.event_id AND e."kennelId" = m.from_id;

-- #3497 and #3501: the fields that go with the move
UPDATE "Event"
SET title = 'CH4 #233', "haresText" = 'Steaming Cougar Bait', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmof693ew0089fdhnaqyzdxkj' AND "haresText" IS NULL;

UPDATE "Event" e
SET title = t.title, "runNumber" = t.run, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmmhwx20e01hi04jx4fy4lx61', 'Just Hein and No Man on the Moon #2730', 2730),
  ('cmmhwwn3o013i04jxp3ckzuz4', 'No Man on the Moon', NULL)
) AS t(id, title, run)
WHERE e.id = t.id AND e.title LIKE 'BH3: %' AND e."runNumber" IS NULL;

-- 3. Boston Moon ----------------------------------------------------------------------------
UPDATE "Event"
SET "haresText" = 'Swedish Eagle', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmlk10aoo004y04la00nkjkbo' AND "haresText" IS NULL;

UPDATE "Event" e
SET "runNumber" = t.run, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmmk06lv4025404l1g6i4gj47', 2, NULL),
  ('cmmk06tf0029m04l1046r04ap', NULL, 99),
  ('cmmk06tz8029y04l1l7ocporl', NULL, 100)
) AS t(id, stored, run)
WHERE e.id = t.id AND e."runNumber" IS NOT DISTINCT FROM t.stored;

-- 4. Stuttgart DST --------------------------------------------------------------------------
-- #3517: venues
UPDATE "Event" e
SET "locationName" = t.venue, "locationAddress" = t.url, latitude = t.lat, longitude = t.lng,
    "locationCity" = t.city, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmn6677ec002k04laii42z5vi', 'Karlsplatz (Corner closest to the Bo Complex Store)', 'https://www.google.com/maps/search/?api=1&query=Karlsplatz%20(Corner%20closest%20to%20the%20Bo%20Complex%20Store)', 48.7765321, 9.1807471, 'Rathaus, BW'),
  ('cmnqexk2n000204k4s1tzj3g5', 'Academy Garden', 'https://www.google.com/maps/search/?api=1&query=Academy%20Garden', 48.7776372, 9.1830197, 'Oberer Schlossgarten, BW'),
  ('cmo0f0ifh000204jrxtxci1l6', 'Parking close to La Grazia', 'https://www.google.com/maps/search/?api=1&query=Parking%20close%20to%20La%20Grazia', 48.7471746, 9.2040083, 'Sillenbuch, BW')
) AS t(id, venue, url, lat, lng, city)
WHERE e.id = t.id AND e."locationName" = 'Stuttgart, Germany' AND e.latitude IS NULL;

-- #3518 and #3521: hares
UPDATE "Event" e
SET "haresText" = t.hares, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmqzke9yi00p15chn58ppkm9p', 'Disaster', 'Hare Disaster'),
  ('cmqzkiz6901pg5chnler4ihse', 'Roulette', 'Hare Roulette'),
  ('cmo3cvsbc000i04l4a0lf6fzg', 'Roulette', 'Hare Roulette'),
  ('cmn6671l9000r04laexfugp21', 'Roulette', 'Hare Roulette'),
  ('cmqzkiqg101nq5chn6sfavehf', 'Benwa Balls, Pack - DST Crazies', 'Benwa Balls'),
  ('cmqzkiu4201og5chn3k4c0lr6', 'Benwa Balls, Pack - DST Crazies', 'Benwa Balls'),
  ('cmqzkbo6p004e5chnbrpctpp5', 'Extraordinaire Dutchy will set trail from his favorite parking area', 'Dutchy')
) AS t(id, stored, hares)
WHERE e.id = t.id AND e."haresText" = t.stored;

-- #3519: run numbers
UPDATE "Event" e
SET title = t.title, "runNumber" = t.run, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmqzkd3y600f65chnus7moyqi', 'DST 290', 'DST #290', 290),
  ('cmqzkf3lt00vq5chn9jud78mw', 'DST 488', 'DST #488', 488),
  ('cmqzkfa7j00x25chn7xmbzt1c', 'DST 498', 'DST #498', 498),
  ('cmqzkfsz1011c5chn7d76lw0z', 'DST 541', 'DST #541', 541),
  ('cmqzkft3d011e5chnpo1vv2r1', 'DST 542 !!!!4pm!!!!!', 'DST #542 !!!!4pm!!!!!', 542),
  ('cmqzkg8pt01505chnel2qix8f', 'DST 573', 'DST #573', 573),
  ('cmqzkg99o01545chnxjsl36g0', 'DST 574 - Benwa Balls', 'DST #574', 574),
  ('cmqzkgvzt01au5chnus4qt0q7', 'DST 634 - Benwa Balls', 'DST #634', 634),
  ('cmqzkgw5301aw5chnuphaaw1e', 'DST 635', 'DST #635', 635),
  ('cmqzkh3ma01ci5chnr8nxthd1', 'DST 651', 'DST #651', 651)
) AS t(id, stored_title, title, run)
WHERE e.id = t.id AND e.title = t.stored_title AND e."runNumber" IS NULL;

COMMIT;
