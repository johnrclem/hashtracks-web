-- Kennel profile bundles and schedule text, week 3 (WS-DS, 2026-12-07).
-- Refs #3221 #3258 #3263 #3267 #3275 #3285 #3293 #3300 #3310 #3320 #3327 #3334 #3337 #3344
--      #3347 #3351 #3230 #3260 #3312 #3358.
--
-- Fills the profile fields the Chrome deep-dive found missing or stale, and corrects five
-- schedules. Every value was re-checked on the kennel's own site on 2026-12-07 unless the comment
-- says Half-Mind; Half-Mind-only values are marked, with the listing's verification state.
-- Schedule changes were checked against prod events from 2026-01-01.
--
-- Each Kennel UPDATE writes a field only while it still holds the prod value read on 2026-12-07
-- (NULL or the exact old text), so a re-run, or an admin edit made since, is left alone.
-- Mirrors prisma/seed-data/kennels.ts. Logos are self-hosted under public/kennel-logos/.
--
-- Schedule rules match what the seed would write on its next run:
--   c2h3, choochooh3: explicit KennelSeed.scheduleRules (HIGH, Pass 3).
--   cgh3, cch3-or, bssh3: rows Pass 2 derives from the new flat fields.
-- Each kennel's other active SEED_DATA rules are switched off, as deactivateStaleRules does.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- #3230 Buffalo H3. The kennel calendar has a First Friday hash every month (6 PM Apr-Oct,
-- 5 PM Nov-Mar); no 1st-Tuesday events. Half-Mind #360 (Alive and Verified): 1st Friday 18:00.
UPDATE "Kennel"
SET
    "scheduleNotes" = CASE WHEN "scheduleNotes" = '3rd Saturday monthly. Occasional 1st Tuesday at 6:00 PM.' THEN '3rd Saturday monthly at 1:00 PM, plus a First Friday evening hash (6:00 PM April to October, 5:00 PM November to March).' ELSE "scheduleNotes" END,
    "description" = CASE WHEN "description" = 'Monthly Saturday hash in the Buffalo area, running since 1990.' THEN 'Buffalo-area hash running since 1990, with a 3rd Saturday afternoon trail and a First Friday evening hash each month.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'bh3'
  AND ("scheduleNotes" = '3rd Saturday monthly. Occasional 1st Tuesday at 6:00 PM.'
       OR "description" = 'Monthly Saturday hash in the Buffalo area, running since 1990.');

-- #3221 Bristol H3. bristolhash.org.uk/bh3intro.php: "founded in 1983 by Aza Adlam".
UPDATE "Kennel"
SET
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 1983 ELSE "foundedYear" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Aza Adlam' ELSE "founder" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'bristolh3'
  AND ("foundedYear" IS NULL OR "founder" IS NULL);

-- #3267 BSSH3. bangkoksaturdayhash.com: WhatsApp community link; "meet at CHARM Bistro by
-- 1:45 PM", "the bus leaves at 2:00 PM sharp"; FAQ "500 THB ... 300 THB for return bus ...
-- 200 THB run/walk fee". Prod events start 13:45. The LINE group has no profile field.
UPDATE "Kennel"
SET
    "whatsappUrl" = CASE WHEN "whatsappUrl" IS NULL THEN 'https://chat.whatsapp.com/KJ4cqbfWFj4GdKADyvLDbq' ELSE "whatsappUrl" END,
    "hashCash" = CASE WHEN "hashCash" = '200 THB' THEN '500 THB (200 THB run/walk fee + 300 THB return bus)' ELSE "hashCash" END,
    "scheduleTime" = CASE WHEN "scheduleTime" IS NULL THEN '1:45 PM' ELSE "scheduleTime" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" = 'Monthly Saturday runs. Trail details posted on Meetup (Bangkok Weekend Walk Run Adventure Group).' THEN 'Monthly Saturday runs. Meet by 1:45 PM at CHARM Bistro (On Nut BTS); the bus leaves at 2:00 PM sharp. Trail details posted on Meetup (Bangkok Weekend Walk Run Adventure Group).' ELSE "scheduleNotes" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'bssh3'
  AND ("whatsappUrl" IS NULL OR "hashCash" = '200 THB' OR "scheduleTime" IS NULL
       OR "scheduleNotes" = 'Monthly Saturday runs. Trail details posted on Meetup (Bangkok Weekend Walk Run Adventure Group).');

-- #3258 BUDH3. Half-Mind #413 only (state "Unknown", never verified; no kennel website).
-- The description's "Spawned from Savannah H3" is left for the owner: Half-Mind names
-- Iwakuni White Snake H3 (not in HashTracks) as the parent.
UPDATE "Kennel"
SET
    "founder" = 'Soraja "MoneyShot" Davis',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'budh3'
  AND "founder" IS NULL;

-- #3337 BVDH3. Founder from Half-Mind #180 (verified 2026-10-23). Its first-hash date
-- (1987) is left alone: run #697 at a biweekly pace points to about 1999, the stored year.
-- Times: Half-Mind (16:00 daylight time, 14:00 standard time) and prod events. Drinking
-- practice: bvdh3.net/about.
UPDATE "Kennel"
SET
    "founder" = CASE WHEN "founder" IS NULL THEN 'Nick Green' ELSE "founder" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" IS NULL THEN 'Every other Saturday: 4:00 PM during daylight saving time, 2:00 PM in winter. Drinking practice most Thursdays at various venues.' ELSE "scheduleNotes" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'bvd-h3'
  AND ("founder" IS NULL OR "scheduleNotes" IS NULL);

-- #3358 C2H3. The Corpus Christi H3 calendar's C2H3 series is FREQ=MONTHLY;BYDAY=2SA,
-- 4:00-7:00 PM (19 of 20 Saturday events since May 2026 are 2nd Saturdays at 16:00). The
-- Thursday 6:30 PM series belongs to BALH3 / Bay Area Larrikins.
UPDATE "Kennel"
SET
    "scheduleDayOfWeek" = CASE WHEN "scheduleDayOfWeek" = 'Thursday' THEN 'Saturday' ELSE "scheduleDayOfWeek" END,
    "scheduleTime" = CASE WHEN "scheduleTime" = '6:30 PM' THEN '4:00 PM' ELSE "scheduleTime" END,
    "scheduleFrequency" = CASE WHEN "scheduleFrequency" = 'Biweekly' THEN 'Monthly' ELSE "scheduleFrequency" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" = 'Bi-weekly Thursday evenings, plus occasional second-Saturday-of-the-month runs.' THEN '2nd Saturday of the month, 4:00 to 7:00 PM.' ELSE "scheduleNotes" END,
    "description" = CASE WHEN "description" = 'Bi-weekly Thursday-evening hash in Corpus Christi, with occasional Saturday runs.' THEN 'Monthly second-Saturday afternoon hash in Corpus Christi.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'c2h3'
  AND ("scheduleDayOfWeek" = 'Thursday' OR "scheduleTime" = '6:30 PM' OR "scheduleFrequency" = 'Biweekly'
       OR "scheduleNotes" = 'Bi-weekly Thursday evenings, plus occasional second-Saturday-of-the-month runs.'
       OR "description" = 'Bi-weekly Thursday-evening hash in Corpus Christi, with occasional Saturday runs.');

-- #3300 Capital H3. capitalhash.com: "$15 for a drink stop, food after the circle..."; the
-- history page names the founder "Ewor" (Brian Rowe). Half-Mind's parent (Beijing H3) is
-- not in HashTracks.
UPDATE "Kennel"
SET
    "hashCash" = CASE WHEN "hashCash" = '$10 AUD' THEN '$15 AUD' ELSE "hashCash" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Brian "Ewor" Rowe' ELSE "founder" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'capital-h3-au'
  AND ("hashCash" = '$10 AUD' OR "founder" IS NULL);

-- #3327 Charm City H3. Half-Mind #706 only (verification "Not recorded"); the kennel site
-- has no history page. First hash 2011-05-26; parent Baltimore and Annapolis H3.
UPDATE "Kennel"
SET
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 2011 ELSE "foundedYear" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'ATM (co-founders She Has Small Hands, Regurgasex, Im Tho Thor)' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'bah3' ELSE "parentKennelCode" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'cch3'
  AND ("foundedYear" IS NULL OR "founder" IS NULL OR "parentKennelCode" IS NULL);

-- #3293 Cherry City H3 (Salem, OR). Half-Mind #891 (Alive and Verified 2026-09-30): 1st and
-- 3rd Saturday all year; prod Saturday events since May are 3rd (7) and 1st (3) Saturdays at
-- 12:30. Facebook group: the share link resolves to groups/2434970443548095 ("Cherry City
-- Hash House Harriers - Salem, OR"). Hash cash $5-$7 from event descriptions.
UPDATE "Kennel"
SET
    "scheduleDayOfWeek" = CASE WHEN "scheduleDayOfWeek" IS NULL THEN 'Saturday' ELSE "scheduleDayOfWeek" END,
    "scheduleTime" = CASE WHEN "scheduleTime" IS NULL THEN '12:30 PM' ELSE "scheduleTime" END,
    "scheduleFrequency" = CASE WHEN "scheduleFrequency" = 'Monthly' THEN 'Biweekly' ELSE "scheduleFrequency" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" IS NULL THEN '1st and 3rd Saturdays: meet 12:30 PM, hares away 1:00 PM.' ELSE "scheduleNotes" END,
    "facebookUrl" = CASE WHEN "facebookUrl" IS NULL THEN 'https://www.facebook.com/groups/2434970443548095/' ELSE "facebookUrl" END,
    "hashCash" = CASE WHEN "hashCash" IS NULL THEN '$5–$7' ELSE "hashCash" END,
    "description" = CASE WHEN "description" = 'Salem-area monthly hash. Named for Salem''s cherry blossom heritage. Events held at parks around the Salem-Wilsonville area.' THEN 'Salem-area hash on the 1st and 3rd Saturdays. Named for Salem''s cherry blossom heritage. Events held at parks around the Salem-Wilsonville area.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'cch3-or'
  AND ("scheduleDayOfWeek" IS NULL OR "scheduleTime" IS NULL OR "scheduleFrequency" = 'Monthly'
       OR "scheduleNotes" IS NULL OR "facebookUrl" IS NULL OR "hashCash" IS NULL
       OR "description" = 'Salem-area monthly hash. Named for Salem''s cherry blossom heritage. Events held at parks around the Salem-Wilsonville area.');

-- #3263 + #3260 CGH3. chiangmaihhh.com/contact-us: the shared Chiang Mai Facebook page and
-- the male (Monday) list "chiang-mai-male-hash+subscribe@googlegroups.com". Hash cash is
-- left empty: the site's "350 Baht at most" is site-wide and CGH3 is a BYO hash. The
-- hareline is weekly (Mon 7 Dec #275, Mon 14 Dec #276), as are prod events since Nov 2.
UPDATE "Kennel"
SET
    "facebookUrl" = CASE WHEN "facebookUrl" IS NULL THEN 'https://www.facebook.com/chiangmaihashhouseharriershhh/' ELSE "facebookUrl" END,
    "mailingListUrl" = CASE WHEN "mailingListUrl" IS NULL THEN 'mailto:chiang-mai-male-hash+subscribe@googlegroups.com' ELSE "mailingListUrl" END,
    "scheduleFrequency" = CASE WHEN "scheduleFrequency" = 'Biweekly' THEN 'Weekly' ELSE "scheduleFrequency" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" = 'Biweekly Monday runs (every 2nd Monday). Male only, BYO hash. Bus from Loi Kroh Soi 3.' THEN 'Weekly Monday runs. Male only, BYO hash. Bus from Loi Kroh Soi 3.' ELSE "scheduleNotes" END,
    "description" = CASE WHEN "description" = 'Chiang Mai''s biweekly gentlemen''s hash. BYO beer, water, chair. Bus from Loi Kroh Soi 3, Monta Hotel area.' THEN 'Chiang Mai''s weekly gentlemen''s hash. BYO beer, water, chair. Bus from Loi Kroh Soi 3, Monta Hotel area.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'cgh3'
  AND ("facebookUrl" IS NULL OR "mailingListUrl" IS NULL OR "scheduleFrequency" = 'Biweekly'
       OR "scheduleNotes" = 'Biweekly Monday runs (every 2nd Monday). Male only, BYO hash. Bus from Loi Kroh Soi 3.'
       OR "description" = 'Chiang Mai''s biweekly gentlemen''s hash. BYO beer, water, chair. Bus from Loi Kroh Soi 3, Monta Hotel area.');

-- #3310 + #3312 Chicago H3. chicagohash.org founding page: "put together by Guy Woodford"
-- ("Sir Guy of Guy") on June 19, 1978; its history page: "meet every Sunday afternoon".
-- 2026 May-Sep calendar: 22 Sunday and 2 Monday runs. The parent (Tehran H3) is not in
-- HashTracks. The active rule is already FREQ=WEEKLY;BYDAY=SU 14:00.
UPDATE "Kennel"
SET
    "founder" = CASE WHEN "founder" IS NULL THEN 'Guy "Sir Guy of Guy" Woodford' ELSE "founder" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" = 'Summer: Mondays 7pm. Winter: Sundays 2pm.' THEN 'Every Sunday at 2:00 PM, year-round.' ELSE "scheduleNotes" END,
    "description" = CASE WHEN "description" = 'Chicago''s original kennel (est. 1978). Weekly Sunday afternoon runs (winter) / Monday evening runs (summer).' THEN 'Chicago''s original kennel, founded June 19, 1978. Weekly Sunday afternoon runs.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ch3'
  AND ("founder" IS NULL OR "scheduleNotes" = 'Summer: Mondays 7pm. Winter: Sundays 2pm.'
       OR "description" = 'Chicago''s original kennel (est. 1978). Weekly Sunday afternoon runs (winter) / Monday evening runs (summer).');

-- #3275 Charlotte H3. Founder, parent and the Hornets Nest H3 origin from Half-Mind #323
-- (verification "not recorded"). Website, "no cost for your first visit" and the about text
-- from the Meetup group.
UPDATE "Kennel"
SET
    "website" = CASE WHEN "website" IS NULL THEN 'https://www.meetup.com/charlotte-hash-house-harriers/' ELSE "website" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Paul "Fleet Stryder" Meyer (co-founder Stephenie "Honey Thighs" Meyer)' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'bah3' ELSE "parentKennelCode" END,
    "hashCash" = CASE WHEN "hashCash" = '$10' THEN '$10 (first visit free)' ELSE "hashCash" END,
    "description" = CASE WHEN "description" = 'Biweekly Saturday runs in Charlotte.' THEN 'Charlotte''s chapter of the Hash House Harriers, an adult-humored, non-competitive running group, with biweekly Saturday trails. Founded in 1992 as Hornets Nest H3.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ch3-nc'
  AND ("website" IS NULL OR "founder" IS NULL OR "parentKennelCode" IS NULL OR "hashCash" = '$10'
       OR "description" = 'Biweekly Saturday runs in Charlotte.');

-- #3285 Chain Gang. Website: rh3.run, the Richmond H3 site with a Chain Gang section and the
-- shared RH3/BIB/Titanic/Chain Gang calendar. Founders and parent from Half-Mind #866
-- (Alive and Verified 2026-10-13).
UPDATE "Kennel"
SET
    "website" = CASE WHEN "website" IS NULL THEN 'https://rh3.run/' ELSE "website" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Walter "I-Feel Tower" Moore (co-founders Beth "2nd Cumming" Moore, Ira "Choo Choo" Birch, Serenity "17/18" Rowland)' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'rvah3' ELSE "parentKennelCode" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'chain-gang-hhh'
  AND ("website" IS NULL OR "founder" IS NULL OR "parentKennelCode" IS NULL);

-- #3344 Charleston Heretics H3. Logo: the Meetup group's crest, self-hosted. Founders and
-- parent from Half-Mind #416 (verified 2026-09-24). The page already links the Facebook page.
UPDATE "Kennel"
SET
    "logoUrl" = CASE WHEN "logoUrl" IS NULL THEN '/kennel-logos/chh3.jpg' ELSE "logoUrl" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Chuck "Shit Happens" Magera (co-founders Larry "Melon Molester" Ford, Laurie "Bo Peep" Smith)' ELSE "founder" END,
    "parentKennelCode" = CASE WHEN "parentKennelCode" IS NULL THEN 'ch3-sc' ELSE "parentKennelCode" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'chh3'
  AND ("logoUrl" IS NULL OR "founder" IS NULL OR "parentKennelCode" IS NULL);

-- #3347 Choo-Choo H3. choochooh3.com: "The Hash - second Saturday of the month"; prod events
-- are 2nd Sundays through 2027-01-10 and 2nd Saturdays from 2027-02-13. Founder Ghost Rider
-- (mismanagement page and Half-Mind #64) and the WhatsApp community from the home page.
-- Founded 2004: the site says Ghost Rider "started this shit back in 2004" and Half-Mind's
-- first hash is 2004-06-09; the stored 2024 is the relaunch (owner's call, 2026-12-07).
-- Half-Mind's parent "Okinawa H3" is not oph3 (Okinawa Poofters).
UPDATE "Kennel"
SET
    "scheduleDayOfWeek" = CASE WHEN "scheduleDayOfWeek" = 'Sunday' THEN 'Saturday' ELSE "scheduleDayOfWeek" END,
    "scheduleNotes" = CASE WHEN "scheduleNotes" = 'Monthly hash (usually Sundays) plus a fourth-Tuesday Drinking Practice. Check the events page for the current trail.' THEN 'Second Saturday of the month at 2:00 PM (second Sundays through January 2027), plus a fourth-Tuesday Drinking Practice at 6:00 PM. Check the events page for the current trail.' ELSE "scheduleNotes" END,
    "founder" = CASE WHEN "founder" IS NULL THEN 'Ghost Rider' ELSE "founder" END,
    "whatsappUrl" = CASE WHEN "whatsappUrl" IS NULL THEN 'https://chat.whatsapp.com/BBSj0oza0U10SN32O8SDFx' ELSE "whatsappUrl" END,
    "foundedYear" = CASE WHEN "foundedYear" = 2024 THEN 2004 ELSE "foundedYear" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'choochooh3'
  AND ("scheduleDayOfWeek" = 'Sunday' OR "foundedYear" = 2024
       OR "scheduleNotes" = 'Monthly hash (usually Sundays) plus a fourth-Tuesday Drinking Practice. Check the events page for the current trail.'
       OR "founder" IS NULL OR "whatsappUrl" IS NULL);

-- #3334 City H3. cityhash.org.uk/hashtory: "the CH3 founder Phil 'Myrtle' Mertell"; the
-- Mailchimp signup and the WhatsApp community link are on cityhash.org.uk/faq.
UPDATE "Kennel"
SET
    "founder" = CASE WHEN "founder" IS NULL THEN 'Phil "Myrtle" Mertell' ELSE "founder" END,
    "mailingListUrl" = CASE WHEN "mailingListUrl" IS NULL THEN 'https://mailchi.mp/8389e2a30f2c/signup' ELSE "mailingListUrl" END,
    "whatsappUrl" = CASE WHEN "whatsappUrl" IS NULL THEN 'https://chat.whatsapp.com/IGxObk8EhnkKgbZmUvlen7' ELSE "whatsappUrl" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'cityh3'
  AND ("founder" IS NULL OR "mailingListUrl" IS NULL OR "whatsappUrl" IS NULL);

-- #3351 Cleveland H4. The Meetup photo the issue suggested is a group photo, so the logo is
-- the Facebook page's profile picture ("Cleveland H4 - Make Mistakes on the Lake"),
-- self-hosted.
UPDATE "Kennel"
SET
    "logoUrl" = '/kennel-logos/cleh4.jpg',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'cleh4'
  AND "logoUrl" IS NULL;

-- #3320 Hong Kong Ladies H4. hkladiesh4.wixsite.com: "LH4 was born on Tuesday, 15th June,
-- 1971"; the og:image logo (self-hosted); "Male Visitor Fee: $50 / Female Visitor Fee: $40";
-- adults only, ladies and men, runners and walkers. The logo and footer read "Hong Kong
-- Ladies Hash House Harriers".
UPDATE "Kennel"
SET
    "foundedYear" = CASE WHEN "foundedYear" IS NULL THEN 1971 ELSE "foundedYear" END,
    "logoUrl" = CASE WHEN "logoUrl" IS NULL THEN '/kennel-logos/lh4-hk.jpg' ELSE "logoUrl" END,
    "facebookUrl" = CASE WHEN "facebookUrl" IS NULL THEN 'https://www.facebook.com/groups/ladiesofthehongkonghashhouseharriers/' ELSE "facebookUrl" END,
    "hashCash" = CASE WHEN "hashCash" IS NULL THEN 'Visitors HK$50 (men) / HK$40 (women)' ELSE "hashCash" END,
    "fullName" = CASE WHEN "fullName" = 'Hong Kong Ladies Hash House Harriers & Harriets' THEN 'Hong Kong Ladies Hash House Harriers' ELSE "fullName" END,
    "description" = CASE WHEN "description" = 'Hong Kong''s ladies hash. Weekly Tuesday evening runs with a published hareline showing dates, hares, locations, and on-on venues.' THEN 'Hong Kong''s ladies hash, open to adults (ladies and men), runners and walkers. Weekly Tuesday evening runs of about an hour, with a published hareline showing dates, hares, locations, and on-on venues.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'lh4-hk'
  AND ("foundedYear" IS NULL OR "logoUrl" IS NULL OR "facebookUrl" IS NULL OR "hashCash" IS NULL
       OR "fullName" = 'Hong Kong Ladies Hash House Harriers & Harriets'
       OR "description" = 'Hong Kong''s ladies hash. Weekly Tuesday evening runs with a published hareline showing dates, hares, locations, and on-on venues.');

-- Schedule rules ----------------------------------------------------------------------------

CREATE TEMP TABLE wk3_rules (
  id text, kennel_code text, rrule text, start_time text, confidence text,
  source_reference text, notes text, last_validated boolean
) ON COMMIT DROP;

INSERT INTO wk3_rules VALUES
    -- Explicit seed rules (planSeedRule: HIGH, lastValidatedAt set on create).
    ('mig_wk3_c2h3_0', 'c2h3', 'FREQ=MONTHLY;BYDAY=2SA', '16:00', 'HIGH',
     'KennelSeed.scheduleRules[c2h3]', NULL, true),
    ('mig_wk3_choochooh3_0', 'choochooh3', 'FREQ=MONTHLY;BYDAY=2SA', '14:00', 'HIGH',
     'KennelSeed.scheduleRules[choochooh3]', NULL, true),
    -- Pass 2 rows from the new flat fields (processDisplayKennel: lastValidatedAt NULL).
    ('mig_wk3_cgh3_0', 'cgh3', 'FREQ=WEEKLY;BYDAY=MO', '17:00', 'MEDIUM',
     'Kennel.scheduleDayOfWeek/Frequency', NULL, false),
    ('mig_wk3_cch3-or_0', 'cch3-or', 'CADENCE=BIWEEKLY;BYDAY=SA', '12:30', 'LOW',
     'Kennel.scheduleDayOfWeek/Frequency',
     'Biweekly without anchor — phase alignment unknown, cannot project specific dates', false);

-- 1. Upsert (the UPDATE leaves lastValidatedAt alone, as applyUpserts does).
INSERT INTO "ScheduleRule" (
  id, "kennelId", rrule, "anchorDate", "startTime", confidence, source, "sourceReference",
  "lastValidatedAt", notes, "isActive", label, "validFrom", "validUntil", "displayOrder",
  "createdAt", "updatedAt"
)
SELECT
  r.id, k.id, r.rrule, NULL, r.start_time, r.confidence::"ScheduleConfidence",
  'SEED_DATA'::"ScheduleRuleSource", r.source_reference,
  CASE WHEN r.last_validated THEN NOW() AT TIME ZONE 'UTC' END, r.notes,
  true, NULL, NULL, NULL, 0,
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM wk3_rules r
JOIN "Kennel" k ON k."kennelCode" = r.kennel_code
ON CONFLICT ("kennelId", rrule, source) DO UPDATE SET
  "anchorDate"      = EXCLUDED."anchorDate",
  "startTime"       = EXCLUDED."startTime",
  confidence        = EXCLUDED.confidence,
  "sourceReference" = EXCLUDED."sourceReference",
  notes             = EXCLUDED.notes,
  label             = EXCLUDED.label,
  "validFrom"       = EXCLUDED."validFrom",
  "validUntil"      = EXCLUDED."validUntil",
  "displayOrder"    = EXCLUDED."displayOrder",
  "isActive"        = true,
  "updatedAt"       = NOW() AT TIME ZONE 'UTC';

-- 2. Switch off the other active SEED_DATA rules of these kennels: c2h3
-- CADENCE=BIWEEKLY;BYDAY=TH, choochooh3 CADENCE=MONTHLY;BYDAY=SU, cgh3 CADENCE=BIWEEKLY;BYDAY=MO.
UPDATE "ScheduleRule" sr
SET "isActive" = false, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE sr."kennelId" = k.id
  AND sr.source = 'SEED_DATA'
  AND sr."isActive"
  AND k."kennelCode" IN (SELECT kennel_code FROM wk3_rules)
  AND NOT EXISTS (
    SELECT 1 FROM wk3_rules r WHERE r.kennel_code = k."kennelCode" AND r.rrule = sr.rrule
  );

-- 3. BSSH3 keeps its CADENCE=MONTHLY;BYDAY=SA rule; Pass 2 gives it the new 1:45 PM start.
UPDATE "ScheduleRule" sr
SET "startTime" = '13:45', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE sr."kennelId" = k.id
  AND k."kennelCode" = 'bssh3'
  AND sr.rrule = 'CADENCE=MONTHLY;BYDAY=SA'
  AND sr.source = 'SEED_DATA'
  AND sr."startTime" IS NULL;

COMMIT;
