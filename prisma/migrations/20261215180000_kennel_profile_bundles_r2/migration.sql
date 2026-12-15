-- Kennel profile facts from the 21 "Profile bundle" audit issues of December 2026, plus the
-- DCH4 schedule note (#3543). Sources were read on 2026-12-15. Every column is guarded on its
-- old value, so an admin edit made since then is kept and a re-run is a no-op. The same values
-- are in prisma/seed-data/kennels.ts and aliases.ts.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- #3466 East Bay H3. Half-Mind #105 (verified 2026-10-17).
UPDATE "Kennel"
SET
    "founder" = CASE WHEN "founder" IS NULL THEN 'Dave Davis (co-founder Bob ''Old English'' English)' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'motherh3' ELSE "parentKennelCode" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ebh3'
  AND ("founder" IS NULL
       OR "parentKennelCode" IS NULL);

-- #3473 Dublin H3. Half-Mind #1023. Parent hash Athlone H3 is not in HashTracks.
UPDATE "Kennel"
SET
    "founder" = CASE WHEN "founder" IS NULL THEN 'Tom Balzer (co-founder Kevin ''OGM'' Lynch)' ELSE "founder" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'dh3'
  AND ("founder" IS NULL);

-- #3489 EFMH3. founder, parent and fee: Half-Mind #1233; time, sporadic runs, hare contact: eh3.org/efmh3.
UPDATE "Kennel"
SET
    "founder" = CASE WHEN "founder" IS NULL THEN 'Bruce ''Meatless'' Thomas (co-founder John ''Splash & Dash'' Cosco)' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'eh3-ab' ELSE "parentKennelCode" END,
    "hashCash" = CASE WHEN "hashCash" IS NULL THEN 'Free (pay as you go)' ELSE "hashCash" END,
    "hareRaiser" = CASE WHEN "hareRaiser" IS NULL THEN 'Dr. Diddle' ELSE "hareRaiser" END,
    "scheduleTime" = CASE WHEN "scheduleTime" IS NULL THEN '7:00 PM' ELSE "scheduleTime" END,
    "description" = CASE WHEN "description" = 'Edmonton''s monthly full-moon hash. Friday closest to the full moon at 7pm. Also runs eclipse events.' THEN 'Edmonton''s full-moon hash, on the Friday closest to the full moon at 7pm. Runs are sporadic: one only happens when a hare steps up. Also runs during eclipses.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'efmh3'
  AND ("founder" IS NULL
       OR "parentKennelCode" IS NULL
       OR "hashCash" IS NULL
       OR "hareRaiser" IS NULL
       OR "scheduleTime" IS NULL
       OR "description" = 'Edmonton''s monthly full-moon hash. Friday closest to the full moon at 7pm. Also runs eclipse events.');

-- #3499 CH4. ch4.dk and ch4.dk/wtf; founder and parent: Half-Mind #989.
UPDATE "Kennel"
SET
    "website" = CASE WHEN "website" = 'https://ch3.dk' THEN 'https://ch4.dk' ELSE "website" END,
    "contactEmail" = CASE WHEN "contactEmail" IS NULL THEN 'codpiece@ch4.dk' ELSE "contactEmail" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Morten ''Pretty Boy'' Bromose' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'ch3-dk' ELSE "parentKennelCode" END,
    "scheduleTime" = CASE WHEN "scheduleTime" IS NULL THEN '8:00 PM' ELSE "scheduleTime" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" = 'Full moon Fridays' THEN 'Friday closest to the full moon' ELSE "scheduleNotes" END,
    "description" = CASE WHEN "description" = 'Copenhagen''s full-moon Friday night hash.' THEN 'Copenhagen''s full-moon hash: Friday evening pub crawls in the Copenhagen area.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ch4-dk'
  AND ("website" = 'https://ch3.dk'
       OR "contactEmail" IS NULL
       OR "founder" IS NULL
       OR "parentKennelCode" IS NULL
       OR "scheduleTime" IS NULL
       OR "scheduleNotes" = 'Full moon Fridays'
       OR "description" = 'Copenhagen''s full-moon Friday night hash.');

-- #3504 Boston Moon. year and founder: Half-Mind #283; time and fee: the 2026 calendar entries.
UPDATE "Kennel"
SET
    "website" = CASE WHEN "website" IS NULL THEN 'https://www.bostonhash.com/about/kennels' ELSE "website" END,
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 2002 ELSE "foundedYear" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'theJizzMoppa' ELSE "founder" END,
    "hashCash" = CASE WHEN "hashCash" IS NULL THEN '$5' ELSE "hashCash" END,
    "scheduleTime" = CASE WHEN "scheduleTime" IS NULL THEN '6:30 PM' ELSE "scheduleTime" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'bos-moon'
  AND ("website" IS NULL
       OR "foundedYear" IS NULL
       OR "founder" IS NULL
       OR "hashCash" IS NULL
       OR "scheduleTime" IS NULL);

-- #3509 CLH3. sdh3.com/clh3 and its intro page; year, founder and parent: Half-Mind #103.
UPDATE "Kennel"
SET
    "website" = CASE WHEN "website" IS NULL THEN 'https://sdh3.com/clh3/' ELSE "website" END,
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 1980 ELSE "foundedYear" END,
    "contactEmail" = CASE WHEN "contactEmail" IS NULL THEN 'clh3@sdh3.com' ELSE "contactEmail" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Mark ''Gnog Gnog'' Carass (co-founder Bob ''Dogfish'' Fenner)' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'sdh3' ELSE "parentKennelCode" END,
    "description" = CASE WHEN "description" = 'San Diego weekly Monday evening hash.' THEN 'San Diego''s weekly Monday evening hash, with starts all over the city. Meet at 6:15 PM, hares off at 6:30. Trails run 2–5 miles, usually with Turkey and Eagle options and a beer check about halfway, and normally end at a bar.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'clh3-sd'
  AND ("website" IS NULL
       OR "foundedYear" IS NULL
       OR "contactEmail" IS NULL
       OR "founder" IS NULL
       OR "parentKennelCode" IS NULL
       OR "description" = 'San Diego weekly Monday evening hash.');

-- #3516 DST. stuttgarthash.de/history.html; fee: dsth3.gotothehash.net; the mailing list serves all Stuttgart kennels.
UPDATE "Kennel"
SET
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 2009 ELSE "foundedYear" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Ed ''Hazukashii'' Howell' ELSE "founder" END,
    "hashCash" = CASE WHEN "hashCash" IS NULL THEN 'Free (bring your own drinks and snacks)' ELSE "hashCash" END,
    "mailingListUrl" = CASE WHEN "mailingListUrl" IS NULL THEN 'https://groups.io/g/stuttgarthash' ELSE "mailingListUrl" END,
    "description" = CASE WHEN "description" = 'Stuttgart weekly Tuesday evening hash.' THEN 'Stuttgart''s weekly Tuesday evening hash: free and no-frills, so bring your own drinks and snacks. Founded in 2009 to run on Wednesdays, it moved to Tuesdays by popular demand.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'dst-h3'
  AND ("foundedYear" IS NULL
       OR "founder" IS NULL
       OR "hashCash" IS NULL
       OR "mailingListUrl" IS NULL
       OR "description" = 'Stuttgart weekly Tuesday evening hash.');

-- #3545 and #3543 DCH4. dch4.org posts and history page; email: Hash Rego event page. https://dch4.org serves a certificate for another host.
UPDATE "Kennel"
SET
    "website" = CASE WHEN "website" = 'https://dch4.org' THEN 'http://www.dch4.org' ELSE "website" END,
    "contactEmail" = CASE WHEN "contactEmail" IS NULL THEN 'dch4hashhouse@gmail.com' ELSE "contactEmail" END,
    "hashCash" = CASE WHEN "hashCash" IS NULL THEN '$7' ELSE "hashCash" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Naoe Hiruta' ELSE "founder" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" = '2:00 PM daylight, 3:00 PM standard time' THEN 'About 3:00 PM April to September, 2:00 PM in winter' ELSE "scheduleNotes" END,
    "description" = CASE WHEN "description" = 'Weekly Saturday afternoon hash. First co-ed kennel in DC (est. 1978). 2299+ trails.' THEN 'Weekly Saturday afternoon hash in the Washington, DC area. Founded in 1978 as a female-only kennel; co-ed since the early 1980s.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'dch4'
  AND ("website" = 'https://dch4.org'
       OR "contactEmail" IS NULL
       OR "hashCash" IS NULL
       OR "founder" IS NULL
       OR "scheduleNotes" = '2:00 PM daylight, 3:00 PM standard time'
       OR "description" = 'Weekly Saturday afternoon hash. First co-ed kennel in DC (est. 1978). 2299+ trails.');

-- #3556 El Paso H3. elpasohash.com home page; start times: the 2026 calendar entries.
UPDATE "Kennel"
SET
    "contactEmail" = CASE WHEN "contactEmail" IS NULL THEN 'elpasohash@gmail.com' ELSE "contactEmail" END,
    "hashCash" = CASE WHEN "hashCash" IS NULL THEN '$7 (first-timers free)' ELSE "hashCash" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Little John' ELSE "founder" END,
    "scheduleFrequency" = CASE WHEN "scheduleFrequency" = 'Every Sunday and on other special occasions. The hareline should be checked for start times and locations as they may change.' THEN 'Weekly' ELSE "scheduleFrequency" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" = 'Every Sunday and on other special occasions. The hareline should be checked for start times and locations as they may change.' THEN 'Sundays at 3:00 PM in summer and 2:00 PM in winter. Full moon runs usually start at 7:00 PM on the day of the full moon. Check the hareline, as times and places may change.' ELSE "scheduleNotes" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'eph3'
  AND ("contactEmail" IS NULL
       OR "hashCash" IS NULL
       OR "founder" IS NULL
       OR "scheduleFrequency" = 'Every Sunday and on other special occasions. The hareline should be checked for start times and locations as they may change.'
       OR "scheduleNotes" = 'Every Sunday and on other special occasions. The hareline should be checked for start times and locations as they may change.');

-- #3563 DWH3. the kennel calendar (2026 and 2027 entries).
UPDATE "Kennel"
SET
    "hashCash" = CASE WHEN "hashCash" IS NULL THEN '$5–$10' ELSE "hashCash" END,
    "scheduleTime" = CASE WHEN "scheduleTime" = '12:00 PM' THEN '1:00 PM' ELSE "scheduleTime" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" IS NULL THEN 'Meet from about noon, hares off around 1:00 PM.' ELSE "scheduleNotes" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'dwh3'
  AND ("hashCash" IS NULL
       OR "scheduleTime" = '12:00 PM'
       OR "scheduleNotes" IS NULL);

-- #3565 CVH3. founder: Half-Mind #15; email: Hash Rego kennel page. Parent hash Yong-San H3 is not in HashTracks.
UPDATE "Kennel"
SET
    "contactEmail" = CASE WHEN "contactEmail" IS NULL THEN 'ChattValleyHash@yahoo.com' ELSE "contactEmail" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Gwen ''Seaman Shower'' Pedigo (co-founders Bloody Mary, Astroglide)' ELSE "founder" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'cvh3'
  AND ("contactEmail" IS NULL
       OR "founder" IS NULL);

-- #3576 CFMH3. Half-Mind #251.
UPDATE "Kennel"
SET
    "founder" = CASE WHEN "founder" IS NULL THEN 'Cable ''Downwind'' Spence (co-founders E ''Horn-E'' Foertsch, Vince ''Cosmo'' Orazatti)' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'ch3' ELSE "parentKennelCode" END,
    "description" = CASE WHEN "description" = 'Monthly hash near the full moon (est. 1987). Day of week varies with the lunar cycle.' THEN 'Monthly hash near the full moon (est. 1987). Day of week varies with the lunar cycle. Prelaid A-to-A trails of about 4–5 miles from local pubs, with a small mixed pack; visitors welcome.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'cfmh3'
  AND ("founder" IS NULL
       OR "parentKennelCode" IS NULL
       OR "description" = 'Monthly hash near the full moon (est. 1987). Day of week varies with the lunar cycle.');

-- #3585 ColH3. the kennel's Google site and pedigree document; parent: Half-Mind #415.
UPDATE "Kennel"
SET
    "website" = CASE WHEN "website" IS NULL THEN 'https://sites.google.com/site/columbianhhh/' ELSE "website" END,
    "contactEmail" = CASE WHEN "contactEmail" IS NULL THEN 'ch3hashflash@gmail.com' ELSE "contactEmail" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Debra ''Hash Harlot'' Stakes & Clay ''Slippery Seaman'' Kelley' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'samurai-h3' ELSE "parentKennelCode" END,
    "description" = CASE WHEN "description" = 'Oldest kennel in South Carolina (1986). 1st & 3rd Sunday runs in Columbia. 21+ only.' THEN 'Oldest kennel in South Carolina (1986). 1st & 3rd Sunday runs in Columbia. Under-21s need to bring a parent or legal guardian.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'colh3'
  AND ("website" IS NULL
       OR "contactEmail" IS NULL
       OR "founder" IS NULL
       OR "parentKennelCode" IS NULL
       OR "description" = 'Oldest kennel in South Carolina (1986). 1st & 3rd Sunday runs in Columbia. 21+ only.');

-- #3603 San Antonio H3. Half-Mind #455; gotothehash.net agrees on 1987.
UPDATE "Kennel"
SET
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 1987 ELSE "foundedYear" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Robert ''Captain Naked'' Holden (co-founders John ''Puke'' Smith II, Barry ''Dr. Pocket Rocket'' Jarvis)' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'h4-tx' ELSE "parentKennelCode" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'sah3'
  AND ("foundedYear" IS NULL
       OR "founder" IS NULL
       OR "parentKennelCode" IS NULL);

-- #3621 DIM. fee: calendar entries and Half-Mind #154; founders: Half-Mind #154.
UPDATE "Kennel"
SET
    "hashCash" = CASE WHEN "hashCash" IS NULL THEN 'Free (BYOB)' ELSE "hashCash" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Crack Climber (co-founder Pee Wee)' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'pph4' ELSE "parentKennelCode" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'dim-h3'
  AND ("hashCash" IS NULL
       OR "founder" IS NULL
       OR "parentKennelCode" IS NULL);

-- #3631 CTrH3. ctrh3.com; founders and parent: Half-Mind #322.
UPDATE "Kennel"
SET
    "website" = CASE WHEN "website" IS NULL THEN 'https://www.ctrh3.com' ELSE "website" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Byron ''Hoot'' Hooten & Terry ''Bush Whacker'' Brady' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'lrh3' ELSE "parentKennelCode" END,
    "description" = CASE WHEN "description" = 'Weekly Sunday runs in the Fayetteville area since 1984.' THEN 'Weekly Sunday runs in the Fayetteville area since 1984. The kennel calls itself "the shiggiest, most rowdy kennel on the Eastern Seaboard".' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ctrh3'
  AND ("website" IS NULL
       OR "founder" IS NULL
       OR "parentKennelCode" IS NULL
       OR "description" = 'Weekly Sunday runs in the Fayetteville area since 1984.');

-- #3653 Edinburgh H3. the club's founders page; parent: Half-Mind #1131. The old address was a former On Sec's.
UPDATE "Kennel"
SET
    "contactEmail" = CASE WHEN "contactEmail" = 'EH3Brewer@aol.com' THEN NULL ELSE "contactEmail" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Willie Coupar (co-founders Alan Thomson, Susan Thomson, Sara Vye, Ken McGukin)' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'surrey-h3' ELSE "parentKennelCode" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'edinburghh3'
  AND ("contactEmail" = 'EH3Brewer@aol.com'
       OR "founder" IS NULL
       OR "parentKennelCode" IS NULL);

-- #3665 Okinawa H3. site footer (email) and /calendar-and-events.
UPDATE "Kennel"
SET
    "contactEmail" = CASE WHEN "contactEmail" IS NULL THEN 'okinawah3.webmaster@gmail.com' ELSE "contactEmail" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" = 'Saturdays at 1pm (2pm in summer), with extra trails on other days posted as they come.' THEN 'Saturdays at 1pm (2pm in summer), 18 and over. Also a monthly Family Trail at noon and a monthly Full Moon Trail at 7pm on the Friday nearest the full moon.' ELSE "scheduleNotes" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'okinawa-h3'
  AND ("contactEmail" IS NULL
       OR "scheduleNotes" = 'Saturdays at 1pm (2pm in summer), with extra trails on other days posted as they come.');

-- #3678 F3H3. f3h3.net (founder, GM); gotothehash.net (founder, parent).
UPDATE "Kennel"
SET
    "founder" = CASE WHEN "founder" IS NULL THEN 'John ''Old Sock'' Antweiler' ELSE "founder" END,
    "gm" = CASE WHEN "gm" IS NULL THEN 'Grand Canyon' ELSE "gm" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'tokyo-h3' ELSE "parentKennelCode" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'f3h3'
  AND ("founder" IS NULL
       OR "gm" IS NULL
       OR "parentKennelCode" IS NULL);

-- #3687 Chiang Rai H3. the blog: /p/our-history.html, the "When and Where" box, and the 2026 run posts.
UPDATE "Kennel"
SET
    "facebookUrl" = CASE WHEN "facebookUrl" IS NULL THEN 'https://www.facebook.com/ChiangRaiHHH/' ELSE "facebookUrl" END,
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 2003 ELSE "foundedYear" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Brain Health' ELSE "founder" END,
    "hashCash" = CASE WHEN "hashCash" = '200 baht (drinkers) / 100 baht (non)' THEN 'Usually 100 baht; 250 baht when food and drinks are included' ELSE "hashCash" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'crh3'
  AND ("facebookUrl" IS NULL
       OR "foundedYear" IS NULL
       OR "founder" IS NULL
       OR "hashCash" = '200 baht (drinkers) / 100 baht (non)');

-- #3695 EWH3. ewh3.com/join-us, its footer and trail posts; founder and parent: Half-Mind #169.
UPDATE "Kennel"
SET
    "contactEmail" = CASE WHEN "contactEmail" IS NULL THEN 'ewh3info@gmail.com' ELSE "contactEmail" END,
    "mailingListUrl" = CASE WHEN "mailingListUrl" IS NULL THEN 'https://groups.google.com/g/everydayiswednesday' ELSE "mailingListUrl" END,
    "hashCash" = CASE WHEN "hashCash" IS NULL THEN '$10' ELSE "hashCash" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'JAGQueen (co-founder Transparent D)' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'wh4' ELSE "parentKennelCode" END,
    "signatureEvent" = CASE WHEN "signatureEvent" IS NULL THEN 'WIE Weekend (spring)' ELSE "signatureEvent" END,
    "walkersWelcome" = CASE WHEN "walkersWelcome" IS NULL THEN true ELSE "walkersWelcome" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ewh3'
  AND ("contactEmail" IS NULL
       OR "mailingListUrl" IS NULL
       OR "hashCash" IS NULL
       OR "founder" IS NULL
       OR "parentKennelCode" IS NULL
       OR "signatureEvent" IS NULL
       OR "walkersWelcome" IS NULL);

-- Aliases -----------------------------------------------------------------------------------

-- #3466: the name on Half-Mind #105. #3516: both names from stuttgarthash.de/history.html.
INSERT INTO "KennelAlias" (id, "kennelId", alias)
SELECT a.id, k.id, a.alias
FROM (VALUES
    ('ka_r2c_ebh3_1', 'ebh3', 'East Bay Devil H3'),
    ('ka_r2c_dst_h3_1', 'dst-h3', 'Dienstag Schnitzeljagd Truppe'),
    ('ka_r2c_dst_h3_2', 'dst-h3', 'Stuttgart Daylights Savings Time')
  ) AS a(id, kennel_code, alias)
JOIN "Kennel" k ON k."kennelCode" = a.kennel_code
ON CONFLICT ("kennelId", alias) DO NOTHING;

-- Schedule rules ----------------------------------------------------------------------------

-- 1. Explicit seed rules (planSeedRule: HIGH, lastValidatedAt set on create). El Paso runs at
-- 3 PM from March to October and 2 PM from November to February (#3556); DWH3 runs on the 3rd
-- Sunday at 1 PM (#3563); DCH4 runs at 3 PM from April to September, else 2 PM (#3543).
CREATE TEMP TABLE r2c_rules (
  id text, kennel_code text, rrule text, start_time text, label text,
  valid_from text, valid_until text, display_order int
) ON COMMIT DROP;

INSERT INTO r2c_rules VALUES
    ('mig_r2c_eph3_0', 'eph3', 'FREQ=WEEKLY;BYDAY=SU;BYMONTH=3,4,5,6,7,8,9,10', '15:00', 'Summer', '03-01', '10-31', 0),
    ('mig_r2c_eph3_1', 'eph3', 'FREQ=WEEKLY;BYDAY=SU;BYMONTH=11,12,1,2', '14:00', 'Winter', '11-01', '02-28', 1),
    ('mig_r2c_dwh3_0', 'dwh3', 'FREQ=MONTHLY;BYDAY=3SU', '13:00', NULL, NULL, NULL, 0),
    ('mig_r2c_dch4_0', 'dch4', 'FREQ=WEEKLY;BYDAY=SA;BYMONTH=4,5,6,7,8,9', '15:00', 'Summer', '04-01', '09-30', 0),
    ('mig_r2c_dch4_1', 'dch4', 'FREQ=WEEKLY;BYDAY=SA;BYMONTH=10,11,12,1,2,3', '14:00', 'Winter', '10-01', '03-31', 1);

INSERT INTO "ScheduleRule" (
  id, "kennelId", rrule, "startTime", confidence, source, "sourceReference", "lastValidatedAt",
  "isActive", label, "validFrom", "validUntil", "displayOrder", "createdAt", "updatedAt"
)
SELECT
  r.id, k.id, r.rrule, r.start_time, 'HIGH'::"ScheduleConfidence", 'SEED_DATA'::"ScheduleRuleSource",
  'KennelSeed.scheduleRules[' || r.kennel_code || ']', NOW() AT TIME ZONE 'UTC',
  true, r.label, r.valid_from, r.valid_until, r.display_order,
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM r2c_rules r
JOIN "Kennel" k ON k."kennelCode" = r.kennel_code
ON CONFLICT ("kennelId", rrule, source) DO NOTHING;

-- 2. Switch off the rules they replace: eph3 FREQ=WEEKLY;BYDAY=SU (no start time), dwh3
-- CADENCE=MONTHLY;BYDAY=SU (12:00) and dch4 FREQ=WEEKLY;BYDAY=SA (14:00 all year).
UPDATE "ScheduleRule" sr
SET "isActive" = false, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE sr."kennelId" = k.id
  AND sr.source = 'SEED_DATA'
  AND sr."isActive"
  AND (k."kennelCode", sr.rrule) IN (
    ('eph3', 'FREQ=WEEKLY;BYDAY=SU'),
    ('dwh3', 'CADENCE=MONTHLY;BYDAY=SU'),
    ('dch4', 'FREQ=WEEKLY;BYDAY=SA')
  );

-- 3. Boston Moon and EFMH3 keep their rule; Pass 2 gives it the new start time.
UPDATE "ScheduleRule" sr
SET "startTime" = v.start_time, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
JOIN (VALUES ('bos-moon', 'FREQ=LUNAR', '18:30'), ('efmh3', 'CADENCE=MONTHLY;BYDAY=FR', '19:00'))
  AS v(kennel_code, rrule, start_time) ON v.kennel_code = k."kennelCode"
WHERE sr."kennelId" = k.id
  AND sr.rrule = v.rrule
  AND sr.source = 'SEED_DATA'
  AND sr."startTime" IS NULL;

COMMIT;
