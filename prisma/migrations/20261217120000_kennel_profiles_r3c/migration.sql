-- Kennel profile and schedule facts from the R3-C audit batch (December 2026): #3776 #3775
-- fch3-co, #3751 flour-city, #3740 fh3, #3738 eh3, #3756 fch3, #3430 worthy-h3, #3390 bhhb,
-- #3426 snash-eh3, #3416 bash-eh3, #3394 bkk-h3, #3259 cgh3, #3764 cvilleh3, rule drift #3624
-- (essex-h3, eh3-or, savh3) and the Perth H3 feed's recycling notice (#3634). Sources were read
-- on 2026-12-17. Every column is guarded on its old value, so an admin edit made since then is
-- kept and a re-run is a no-op. The same values are in prisma/seed-data/kennels.ts, aliases.ts
-- and sources.ts.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- #3776 #3775 Fort Collins H3. Kennel site (Facebook, schedule); Half-Mind #157 (year, founder,
-- parent, logo). The site gives 12 PM in winter and 2 PM in summer without naming the months.
UPDATE "Kennel"
SET
    "facebookUrl" = CASE WHEN "facebookUrl" IS NULL THEN 'https://www.facebook.com/groups/148226778671760' ELSE "facebookUrl" END,
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 1988 ELSE "foundedYear" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Wild Thing' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'pph4' ELSE "parentKennelCode" END,
    "logoUrl" = CASE WHEN "logoUrl" IS NULL THEN 'https://half-mind.com/logos/c157.jpg' ELSE "logoUrl" END,
    "scheduleFrequency" = CASE WHEN "scheduleFrequency" = 'Biweekly' THEN 'Monthly' ELSE "scheduleFrequency" END,
    "scheduleTime" = CASE WHEN "scheduleTime" = '12:00 PM' THEN NULL ELSE "scheduleTime" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" = 'Last Saturday of month per Half-Mind, biweekly per calendar' THEN 'Last Saturday of the month: 12 PM in winter, 2 PM in summer.' ELSE "scheduleNotes" END,
    "description" = CASE WHEN "description" = 'Fort Collins biweekly Saturday hash. Trail #305+ and counting.' THEN 'Fort Collins'' monthly hash, usually on the last Saturday of the month. Founded in 1988 and resurrected in April 2002.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'fch3-co'
  AND ("facebookUrl" IS NULL
       OR "foundedYear" IS NULL
       OR "founder" IS NULL
       OR "parentKennelCode" IS NULL
       OR "logoUrl" IS NULL
       OR "scheduleFrequency" = 'Biweekly'
       OR "scheduleTime" = '12:00 PM'
       OR "scheduleNotes" = 'Last Saturday of month per Half-Mind, biweekly per calendar'
       OR "description" = 'Fort Collins biweekly Saturday hash. Trail #305+ and counting.');

-- #3751 Flour City H3. Half-Mind #361. The schedule is left: flourcityhhh.com gives two season
-- boundaries (daylight saving time vs April to September) and two Sunday times.
UPDATE "Kennel"
SET
    "founder" = CASE WHEN "founder" IS NULL THEN 'Charlie ''Ace'' Kellogg (co-founder Todd ''Moon'' Dunn)' ELSE "founder" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'flour-city'
  AND ("founder" IS NULL);

-- #3740 Frankfurt H3. frankfurt-hash.de (logo, Facebook, schedule); Half-Mind #1009 (year,
-- founders). Parent Baghdad H3 is not in HashTracks.
UPDATE "Kennel"
SET
    "logoUrl" = CASE WHEN "logoUrl" IS NULL THEN 'https://frankfurt-hash.de/images/jem/categories/fh3_logo-round_1929773731.jpg' ELSE "logoUrl" END,
    "facebookUrl" = CASE WHEN "facebookUrl" IS NULL THEN 'https://www.facebook.com/groups/FrankfurtH3/' ELSE "facebookUrl" END,
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 1987 ELSE "foundedYear" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Jürgen ''Double D'' Decker (co-founder Alfred-Kurt ''Gutten Tite'' Zuber)' ELSE "founder" END,
    "scheduleFrequency" = CASE WHEN "scheduleFrequency" = 'Biweekly' THEN 'Weekly' ELSE "scheduleFrequency" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" IS NULL THEN 'Thursdays 7:00 PM (May–Aug); Sundays 2:30 PM (Sep–Apr).' ELSE "scheduleNotes" END,
    "description" = CASE WHEN "description" = 'Frankfurt''s biweekly Sunday afternoon hash. Run #2114+ and counting.' THEN 'Frankfurt''s weekly hash: Thursday evenings at 7 PM from May to August, Sunday afternoons at 2:30 PM from September to April.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'fh3'
  AND ("logoUrl" IS NULL
       OR "facebookUrl" IS NULL
       OR "foundedYear" IS NULL
       OR "founder" IS NULL
       OR "scheduleFrequency" = 'Biweekly'
       OR "scheduleNotes" IS NULL
       OR "description" = 'Frankfurt''s biweekly Sunday afternoon hash. Run #2114+ and counting.');

-- #3738 Enfield H3. enfieldhash.org (logo, contact, founders); Half-Mind #1134 (parent).
UPDATE "Kennel"
SET
    "logoUrl" = CASE WHEN "logoUrl" IS NULL THEN 'https://www.enfieldhash.org/eh3_logo.gif' ELSE "logoUrl" END,
    "contactEmail" = CASE WHEN "contactEmail" IS NULL THEN 'webmaster@enfieldhash.org' ELSE "contactEmail" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Tim ''Lunchbox'' Hall (co-founder Adam ''Mouse'' Shepherd)' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'cityh3' ELSE "parentKennelCode" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'eh3'
  AND ("logoUrl" IS NULL
       OR "contactEmail" IS NULL
       OR "founder" IS NULL
       OR "parentKennelCode" IS NULL);

-- #3756 Fog City H3. fogcityh3.com is unregistered; Facebook and parent from Half-Mind #665.
-- The founded year is left (Half-Mind 1989, SFH3 hareline from 2012).
UPDATE "Kennel"
SET
    "website" = CASE WHEN "website" = 'https://www.fogcityh3.com' THEN NULL ELSE "website" END,
    "facebookUrl" = CASE WHEN "facebookUrl" IS NULL THEN 'https://www.facebook.com/groups/328843553833509/' ELSE "facebookUrl" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'sfh3' ELSE "parentKennelCode" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'fch3'
  AND ("website" = 'https://www.fogcityh3.com'
       OR "facebookUrl" IS NULL
       OR "parentKennelCode" IS NULL);

-- #3430 Worthy Winchester H3. worthyh3.com /about and /contact-us; Half-Mind #1221 (founder).
UPDATE "Kennel"
SET
    "facebookUrl" = CASE WHEN "facebookUrl" IS NULL THEN 'https://www.facebook.com/groups/theveryworthywinchesterhhh/' ELSE "facebookUrl" END,
    "contactEmail" = CASE WHEN "contactEmail" IS NULL THEN 'worthyh384@gmail.com' ELSE "contactEmail" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'David Kirkwood' ELSE "founder" END,
    "hashCash" = CASE WHEN "hashCash" IS NULL THEN 'Pay as you go (first run free)' ELSE "hashCash" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'worthy-h3'
  AND ("facebookUrl" IS NULL
       OR "contactEmail" IS NULL
       OR "founder" IS NULL
       OR "hashCash" IS NULL);

-- #3390 Bangkok Hash House Bikers. bangkokbikehash.org and /about_us.
UPDATE "Kennel"
SET
    "website" = CASE WHEN "website" = 'http://www.bangkokbikehash.org' THEN 'https://www.bangkokbikehash.org' ELSE "website" END,
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 1992 ELSE "foundedYear" END,
    "facebookUrl" = CASE WHEN "facebookUrl" IS NULL THEN 'https://www.facebook.com/groups/bangkokbikehash' ELSE "facebookUrl" END,
    "hashCash" = CASE WHEN "hashCash" IS NULL THEN 'Members ฿400 / ฿200 / ฿600, non-members ฿500 / ฿300 / ฿800 (Sat / Sun / both)' ELSE "hashCash" END,
    "scheduleDayOfWeek" = CASE WHEN "scheduleDayOfWeek" = 'Saturday' THEN NULL ELSE "scheduleDayOfWeek" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" = 'Monthly weekend mountain bike rides, 40-50km. Trail laid by hares, circle up with beers afterward.' THEN 'Usually the last weekend of the month, often a two-day trip within 2–3 hours of Bangkok. Rides of 40-50km on trails laid by hares, beers afterward.' ELSE "scheduleNotes" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'bhhb'
  AND ("website" = 'http://www.bangkokbikehash.org'
       OR "foundedYear" IS NULL
       OR "facebookUrl" IS NULL
       OR "hashCash" IS NULL
       OR "scheduleDayOfWeek" = 'Saturday'
       OR "scheduleNotes" = 'Monthly weekend mountain bike rides, 40-50km. Trail laid by hares, circle up with beers afterward.');

-- #3426 SNASH. eh3.org/hashes (year, founder, fee, logo); Half-Mind #1234 (parent). The Facebook
-- group is left: eh3.org links it only as the BASH group.
UPDATE "Kennel"
SET
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 2012 ELSE "foundedYear" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Estelle ''Pitstop''' ELSE "founder" END,
    "hashCash" = CASE WHEN "hashCash" IS NULL THEN 'Free' ELSE "hashCash" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'eh3-ab' ELSE "parentKennelCode" END,
    "logoUrl" = CASE WHEN "logoUrl" IS NULL THEN 'https://www.eh3.org/wp-content/uploads/2017/06/Edmonton-SNASH.jpg' ELSE "logoUrl" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'snash-eh3'
  AND ("foundedYear" IS NULL
       OR "founder" IS NULL
       OR "hashCash" IS NULL
       OR "parentKennelCode" IS NULL
       OR "logoUrl" IS NULL);

-- #3416 BASH. eh3.org/hashes and /bash-fbash; Half-Mind #1232 (founder). Parent Intreadable
-- Walking Hash is not in HashTracks.
UPDATE "Kennel"
SET
    "logoUrl" = CASE WHEN "logoUrl" IS NULL THEN 'https://www.eh3.org/wp-content/uploads/2017/06/Edm_bash-full.jpg' ELSE "logoUrl" END,
    "facebookUrl" = CASE WHEN "facebookUrl" IS NULL THEN 'https://www.facebook.com/groups/2417491059' ELSE "facebookUrl" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Michel ''Kraft Dinner'' Lamontagne' ELSE "founder" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'bash-eh3'
  AND ("logoUrl" IS NULL
       OR "facebookUrl" IS NULL
       OR "founder" IS NULL);

-- #3394 Bangkok H3. bangkokhhh.org: "since 1977", runs "at 1630hrs".
UPDATE "Kennel"
SET
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 1977 ELSE "foundedYear" END,
    "logoUrl" = CASE WHEN "logoUrl" IS NULL THEN 'https://static.wixstatic.com/media/25223b_4c0e8c8eff50496c93f9489973a4d28f~mv2.jpg' ELSE "logoUrl" END,
    "scheduleTime" = CASE WHEN "scheduleTime" = '5:00 PM' THEN '4:30 PM' ELSE "scheduleTime" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'bkk-h3'
  AND ("foundedYear" IS NULL
       OR "logoUrl" IS NULL
       OR "scheduleTime" = '5:00 PM');

-- #3259 CGH3: "Chiangmai Gentleman's Hash (CGH3)" (chiangmaihhh.com, Wayback 2026-02-13).
UPDATE "Kennel"
SET
    "fullName" = 'Chiang Mai Gentleman''s Hash House Harriers',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'cgh3'
  AND "fullName" = 'Chiang Mai Grand Hash House Harriers';

-- Its events carry the default title made from the old full name.
UPDATE "Event" e
SET
    title = 'Chiang Mai Gentleman''s H3 Trail #' || substring(e.title FROM length('Chiang Mai Grand H3 Trail #') + 1),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "EventKennel" ek
JOIN "Kennel" k ON k.id = ek."kennelId"
WHERE ek."eventId" = e.id
  AND ek."isPrimary"
  AND k."kennelCode" = 'cgh3'
  AND e.title LIKE 'Chiang Mai Grand H3 Trail #%';

-- #3764 Charlottesville H3: "First Monday of the month at 6pm And Third Saturday of the month at
-- 1pm" (cvillehash.com, 9 Dec 2026).
UPDATE "Kennel"
SET
    "scheduleDayOfWeek" = CASE WHEN "scheduleDayOfWeek" = 'Thursday' THEN 'Monday' ELSE "scheduleDayOfWeek" END,
    "scheduleFrequency" = CASE WHEN "scheduleFrequency" = 'Biweekly' THEN 'Monthly' ELSE "scheduleFrequency" END,
    "scheduleTime" = CASE WHEN "scheduleTime" = '6:30 PM' THEN '6:00 PM' ELSE "scheduleTime" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" = 'Odd Thursdays 6:30 PM; also 3rd Sunday 1:00 PM.' THEN 'First Monday of the month at 6:00 PM and third Saturday at 1:00 PM.' ELSE "scheduleNotes" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'cvilleh3'
  AND ("scheduleDayOfWeek" = 'Thursday'
       OR "scheduleFrequency" = 'Biweekly'
       OR "scheduleTime" = '6:30 PM'
       OR "scheduleNotes" = 'Odd Thursdays 6:30 PM; also 3rd Sunday 1:00 PM.');

-- Aliases -----------------------------------------------------------------------------------

INSERT INTO "KennelAlias" (id, "kennelId", alias)
SELECT a.id, k.id, a.alias
FROM (VALUES
    ('ka_r3c_cgh3_1', 'cgh3', 'Chiangmai Gentleman''s Hash'),
    ('ka_r3c_cgh3_2', 'cgh3', 'Chiang Mai Gentleman''s Hash')
  ) AS a(id, kennel_code, alias)
JOIN "Kennel" k ON k."kennelCode" = a.kennel_code
ON CONFLICT ("kennelId", alias) DO NOTHING;

-- Schedule rules ----------------------------------------------------------------------------

-- 1. New seed rules. Fort Collins: last Saturday, no start time (season months unknown).
-- Charlottesville: first Monday 6 PM and third Saturday 1 PM. #3624: LOW sentinels for the
-- weekday a kennel also meets on, which tell rule drift that day is expected: Essex Monday
-- evening runs, Eugene's Friday Hashy Hour and Savannah's Thursday drinking practice.
CREATE TEMP TABLE r3c_rules (
  id text, kennel_code text, rrule text, start_time text, confidence text, label text, display_order int
) ON COMMIT DROP;

INSERT INTO r3c_rules VALUES
    ('mig_r3c_fch3_co_0', 'fch3-co', 'FREQ=MONTHLY;BYDAY=-1SA', NULL, 'MEDIUM', 'Last Saturday', 0),
    ('mig_r3c_cvilleh3_0', 'cvilleh3', 'FREQ=MONTHLY;BYDAY=1MO', '18:00', 'HIGH', 'First Monday', 0),
    ('mig_r3c_cvilleh3_1', 'cvilleh3', 'FREQ=MONTHLY;BYDAY=3SA', '13:00', 'HIGH', 'Third Saturday', 1),
    ('mig_r3c_essex_h3_1', 'essex-h3', 'CADENCE=WEEKLY;BYDAY=MO', '19:00', 'LOW', 'Monday evening', 1),
    ('mig_r3c_eh3_or_1', 'eh3-or', 'CADENCE=WEEKLY;BYDAY=FR', NULL, 'LOW', 'Friday Hashy Hour (social)', 1),
    ('mig_r3c_savh3_1', 'savh3', 'CADENCE=WEEKLY;BYDAY=TH', '18:30', 'LOW', 'Thursday drinking practice', 1);

INSERT INTO "ScheduleRule" (
  id, "kennelId", rrule, "startTime", confidence, source, "sourceReference", "lastValidatedAt",
  "isActive", label, "displayOrder", "createdAt", "updatedAt"
)
SELECT
  r.id, k.id, r.rrule, r.start_time, r.confidence::"ScheduleConfidence", 'SEED_DATA'::"ScheduleRuleSource",
  'KennelSeed.scheduleRules[' || r.kennel_code || ']', NOW() AT TIME ZONE 'UTC',
  true, r.label, r.display_order,
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM r3c_rules r
JOIN "Kennel" k ON k."kennelCode" = r.kennel_code
ON CONFLICT ("kennelId", rrule, source) DO NOTHING;

-- 2. Switch off the rules they replace: fch3-co CADENCE=BIWEEKLY;BYDAY=SA and cvilleh3
-- CADENCE=BIWEEKLY;BYDAY=TH.
UPDATE "ScheduleRule" sr
SET "isActive" = false, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE sr."kennelId" = k.id
  AND sr.source = 'SEED_DATA'
  AND sr."isActive"
  AND (k."kennelCode", sr.rrule) IN (
    ('fch3-co', 'CADENCE=BIWEEKLY;BYDAY=SA'),
    ('cvilleh3', 'CADENCE=BIWEEKLY;BYDAY=TH')
  );

-- 3. Start times on kept rules: Frankfurt's summer Thursday (7 PM, #3740) and Bangkok H3's
-- Saturday (4:30 PM, #3394).
UPDATE "ScheduleRule" sr
SET "startTime" = v.new_time, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
JOIN (VALUES ('fh3', 'FREQ=WEEKLY;BYDAY=TH', NULL, '19:00'), ('bkk-h3', 'FREQ=WEEKLY;BYDAY=SA', '17:00', '16:30'))
  AS v(kennel_code, rrule, old_time, new_time) ON v.kennel_code = k."kennelCode"
WHERE sr."kennelId" = k.id
  AND sr.rrule = v.rrule
  AND sr.source = 'SEED_DATA'
  AND sr."startTime" IS NOT DISTINCT FROM v.old_time;

-- Source config -----------------------------------------------------------------------------

-- #3634 Perth H3: skip the all-day "Containers for Change - Horse" recycling notice, which sits
-- beside the real run on its date and took its title and description on alternate scrapes.
UPDATE "Source"
SET
    config = jsonb_set(
      config::jsonb,
      '{silentlySkipPatterns}',
      COALESCE(config::jsonb -> 'silentlySkipPatterns', '[]'::jsonb)
        || '[{"field": "title", "pattern": "^Containers for Change\\b"}]'::jsonb
    ),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmnrkk5ep0019rfhn323y00w3'
  AND NOT (COALESCE(config::jsonb -> 'silentlySkipPatterns', '[]'::jsonb)
           @> '[{"pattern": "^Containers for Change\\b"}]'::jsonb);

COMMIT;
