-- Club profile facts the site shows wrongly: founded years, schedules, one name, and internal notes or run counts
-- typed into public text. Mirrors prisma/seed-data (kennels, aliases).
-- Refs #4179 #4189 #4224 #4229 #4293 #4296 #4303 #4304 #4336 #4347 #4348 #4349 #3936.
--
-- DATA-ONLY. Every UPDATE is guarded on the old value and every INSERT skips an existing row, so a re-run changes nothing. Expected rows are in brackets.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Founded years ---------------------------------------------------------------------------------------------
-- #4296: the club's calendar has its 13th birthday in May 2013 and its 19th in May 2019. [1]
UPDATE "Kennel" SET "foundedYear" = 2000, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'larrikins' AND "foundedYear" = 2022;

-- #4304: the club's calendar has its 35th anniversary in December 2015 and its 40th in December 2020. [1]
UPDATE "Kennel" SET "foundedYear" = 1980, description = 'LA''s flagship Saturday afternoon hash, out somewhere in LA county every week. Running since December 1980.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'lah3' AND "foundedYear" = 1977
  AND description = 'LA''s flagship Saturday afternoon hash, running every Saturday somewhere in LA county since 1977.';

-- #4348, #4347: the club's history page starts today's club on 2 Apr 2002, when four hashes merged; its club page
-- gives the start times ("Onniversary is Easter weekend; RDR is usually mid-October"). [1]
UPDATE "Kennel" SET "foundedYear" = 2002,
  "scheduleNotes" = '1st, 3rd, and 5th Saturdays. From Easter to mid-October, 5:00 PM show and 5:30 PM go; the rest of the year, 3:00 PM show and 3:30 PM go.',
  description = 'Las Vegas''s main hash kennel, formed in April 2002 when four local hashes merged. Hashing in the city goes back to 1990. Biweekly trails through Vegas-area desert and shiggy.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'lv-h3' AND "foundedYear" = 1990
  AND "scheduleNotes" = '1st/3rd/5th Saturdays. Events at lvh3.org via The Events Calendar REST API.'
  AND description = 'Las Vegas''s main hash kennel, running since the 1990s. Part of the lvh3.org hub covering multiple LV kennels.';

-- 2. Schedules -------------------------------------------------------------------------------------------------
-- #4349: "the La Jolla Hash changes from every week to every other week" (the club, on its 16 Nov 2026 run). [1]
UPDATE "Kennel" SET "scheduleFrequency" = 'Biweekly', description = 'La Jolla''s Monday evening hash, running every other week.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ljh3' AND "scheduleFrequency" = 'Weekly'
  AND description = 'La Jolla weekly Monday evening hash.';

-- #4224: start times on the club's calendar, 2024-2026. [1]
UPDATE "Kennel" SET "scheduleTime" = NULL, "scheduleNotes" = '3 PM in winter, 4 PM in spring, 5 PM in summer. In October it varies between 3 and 5 PM.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'jhav-h3' AND "scheduleTime" = '4:00 PM'
  AND "scheduleNotes" = '3 PM in winter, 4 PM in spring/fall';

-- #3936: 27 Saturdays on the club's calendar in 2025 and 23 in 2026. [1]
UPDATE "Kennel" SET "scheduleFrequency" = 'Biweekly', "scheduleNotes" = 'About every other Saturday; dates and start times vary.',
  description = 'Mobile, Alabama''s hash kennel — Saturday trails along the Gulf Coast, about every other week.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'gch3' AND "scheduleFrequency" = 'Monthly'
  AND "scheduleNotes" = 'Approximately monthly, typically the 3rd Saturday'
  AND description = 'Mobile, Alabama''s hash kennel — monthly Saturday trails along the Gulf Coast.';

-- #4336: the note only. The projected dates still ignore holidays. [1]
UPDATE "Kennel" SET "scheduleNotes" = 'Weekly Monday evening trails (men''s chapter). When Monday is a public holiday, the run usually moves to Tuesday. Founded 31 Jan 1965.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ipoh-h3' AND "scheduleNotes" = 'Weekly Monday evening trails (men''s chapter). Founded 31 Jan 1965.';

-- The rules behind those schedules: the old ones off [3], the new ones in [6].
UPDATE "ScheduleRule" r SET "isActive" = false, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = r."kennelId" AND r."isActive" AND r.source = 'SEED_DATA'::"ScheduleRuleSource"
  AND (k."kennelCode", r.rrule) IN (('ljh3', 'FREQ=WEEKLY;BYDAY=MO'), ('jhav-h3', 'FREQ=WEEKLY;BYDAY=SA'), ('gch3', 'CADENCE=MONTHLY;BYDAY=SA'));

INSERT INTO "ScheduleRule" (id, "kennelId", rrule, "anchorDate", "startTime", confidence, source, "sourceReference", label, "validFrom", "validUntil", "displayOrder", notes, "lastValidatedAt", "isActive", "createdAt", "updatedAt")
SELECT 'mig_dec31_' || v.code || '_' || v.ord, k.id, v.rrule, v.anchor, v.start, v.conf::"ScheduleConfidence", 'SEED_DATA'::"ScheduleRuleSource",
       CASE WHEN v.conf = 'LOW' THEN 'Kennel.scheduleDayOfWeek/Frequency' ELSE 'KennelSeed.scheduleRules[' || v.code || ']' END,
       v.label, v.vfrom, v.vuntil, v.ord,
       CASE WHEN v.conf = 'LOW' THEN 'Biweekly without anchor — phase alignment unknown, cannot project specific dates' END,
       NOW() AT TIME ZONE 'UTC', true, NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('ljh3', 0, 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO', '2026-11-16', '18:00', 'HIGH', NULL, NULL, NULL),
  ('jhav-h3', 0, 'FREQ=WEEKLY;BYDAY=SA;BYMONTH=11,12,1,2', NULL, '15:00', 'HIGH', 'Winter', '11-01', '02-29'),
  ('jhav-h3', 1, 'FREQ=WEEKLY;BYDAY=SA;BYMONTH=3,4', NULL, '16:00', 'HIGH', 'Spring', '03-01', '04-30'),
  ('jhav-h3', 2, 'FREQ=WEEKLY;BYDAY=SA;BYMONTH=5,6,7,8,9', NULL, '17:00', 'HIGH', 'Summer', '05-01', '09-30'),
  ('jhav-h3', 3, 'FREQ=WEEKLY;BYDAY=SA;BYMONTH=10', NULL, NULL, 'HIGH', 'October', NULL, NULL),
  ('gch3', 0, 'CADENCE=BIWEEKLY;BYDAY=SA', NULL, NULL, 'LOW', NULL, NULL, NULL)
) AS v(code, ord, rrule, anchor, start, conf, label, vfrom, vuntil)
JOIN "Kennel" k ON k."kennelCode" = v.code
ON CONFLICT ("kennelId", rrule, source) DO NOTHING;

-- 3. #4179: the club spells it "Knightvillain". The code and slug stay; the old spelling stays as an alias. [1, 1]
UPDATE "Kennel" SET "shortName" = 'Knightvillain', "fullName" = 'Knightvillain Hash House Harriers',
  description = 'Portland''s weekly Thursday-night hash out of the Knightville neighborhood in South Portland, with a villain or two added to the name.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'knightvillian' AND "shortName" = 'Knightvillian'
  AND description = 'Portland''s weekly Thursday-night hash out of the Knightville neighborhood in South Portland. If the night''s long enough and the beer''s cold enough, the name starts looking like ''Knightvillain'' — and nobody''s arguing.';

INSERT INTO "KennelAlias" (id, "kennelId", alias)
SELECT 'mig_dec31_knightvillian_' || v.ord, k.id, v.alias
FROM (VALUES (0, 'Knightvillian'), (1, 'Knightvillian Hash House Harriers')) AS v(ord, alias)
JOIN "Kennel" k ON k."kennelCode" = 'knightvillian'
ON CONFLICT ("kennelId", alias) DO NOTHING;

-- 4. Kowloon ---------------------------------------------------------------------------------------------------
-- #4229: kowloonhash.com is no longer registered. [1]
UPDATE "Kennel" SET website = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'kowloon-h3' AND website = 'https://www.kowloonhash.com';

-- #4303: a false finding. The runs have no description because the club's sheet has no such column; the text the
-- audit compares with belongs to a retired schedule. [1]
INSERT INTO "AuditSuppression" (id, "kennelCode", rule, reason, "createdBy", "createdAt")
SELECT 'sup_4303_kowloon_description', k."kennelCode", 'description-dropped',
  'The live hareline sheet has no description column. The rule compares with text from the retired static schedule (#4303).',
  'migration:20261231200000', NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k WHERE k."kennelCode" = 'kowloon-h3'
ON CONFLICT ("kennelCode", rule) DO NOTHING;

-- 5. Text that isn't for visitors -------------------------------------------------------------------------------
-- #4293, #4229 and the same fault elsewhere: run counts typed into descriptions, out of date within a week. [19]
UPDATE "Kennel" k SET description = replace(k.description, v.old, ''), "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('marinh3', ' Run #290+.'),
  ('sth3-au', ' Currently around Run #1842+.'),
  ('motherh3', ' Now on Run #4250+.'),
  ('madisonh3', ' Run #2540+.'),
  ('taipei-h3', ' Run #2779 as of June 2026.'),
  ('twh3-tw', ' (run #2664 as of June 2026)'),
  ('kaohsiung-h3', ' Run #2732 as of June 2026.'),
  ('oh3-no', ' Run #1992+.'),
  ('kljhhh', ' Now on Run #530+.'),
  ('kj-harimau', ' Now on Run #1548+.'),
  ('glh3', ' Trail #1042+ and counting.'),
  ('jhav-h3', ' Trail #2070+ and counting.'),
  ('tah3', ' Trail #2277+.'),
  ('abujah3', ' Run #816 as of October 2026.'),
  ('larrikins-au', ', currently around Run #2492+'),
  ('vindobona-h3', ' On Run #2363+ in 2026.'),
  ('bali-hash-2', '; run number ~1,747 as of mid-2026'),
  ('bh4', ' ~1,990 runs and counting.'),
  ('kowloon-h3', ' Run #2891+ visible in Google snippets.')
) AS v(code, old)
WHERE k."kennelCode" = v.code AND strpos(k.description, v.old) > 0;

-- #4189 and the same fault elsewhere: notes about how the site was read, reworded or dropped. Descriptions [7].
UPDATE "Kennel" k SET description = replace(k.description, v.old, v.new), "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('nth3-tw', ' Run #690 as of June 2026 (running weekly since run #1 on 6 January 2013).', ' Running weekly since 6 January 2013.'),
  ('h5-hi', 'to today''s Run #2300+, the H5', 'to today, the H5'),
  ('svh3', ' Run #1266+. Note: deliberate ''Silicone'' spelling.', ' The ''Silicone'' spelling is deliberate.'),
  ('cah3', 'Combined Hua Hin and Cha-Am hash kennel — two sister organizations that alternate Saturdays in Thailand''s Prachuap Khiri Khan coastal region. Modeled as one kennel because the WordPress source at cah3.net publishes both without distinguishing titles. Split into separate kennels requires Chrome-verified title-pattern analysis.', 'Two sister organizations that alternate Saturdays in Thailand''s Prachuap Khiri Khan coastal region.'),
  ('crh3', ' Blog posts chronicle each run with emojis, freeform details, and run number in titles like ''CRH3#220''.', ' Each run is written up on the kennel''s blog.'),
  ('delinquents-hhh', 'Delinquents HHH — Melbourne sibling kennel that publishes via the melbourne-new-moon-running-group Meetup aggregator. Profile is a stub pending full research.', 'Delinquents HHH — a Melbourne hash that posts its runs in the Melbourne New Moon Meetup group.'),
  ('seletar-h3', 'all catalogued in the kennel''s PWA hareline', 'all listed in the kennel''s own app')
) AS v(code, old, new)
WHERE k."kennelCode" = v.code AND strpos(k.description, v.old) > 0;

-- Schedule notes [25].
UPDATE "Kennel" k SET "scheduleNotes" = NULLIF(replace(k."scheduleNotes", v.old, v.new), ''), "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('sh3-kr', ' (1979 Arirang article); current runs are Saturday afternoon (~16:00) with a seasonally-shifting start time. Run #2898 as of Jun 2026.', '; current runs are Saturday afternoon (~16:00) with a seasonally-shifting start time.'),
  ('mh3-ph', 'Time not published on the current site (inaugural numbered trail 28 Apr 1975 was 6pm Mon). Run numbers anchored on the 28 Apr 1975 first numbered trail; the pack', 'The first numbered trail was on Monday 28 Apr 1975 at 6 PM; the pack'),
  ('delinquents-hhh', 'Posted via Melbourne New Moon Meetup aggregator — full schedule TBD (stub).', 'Runs are posted in the Melbourne New Moon Meetup group.'),
  ('seletar-h3', 'come from the SH3 PWA at', 'are in the kennel''s app at'),
  ('lch3', ' Run details (hare, location, MRT, on-on venue) posted as a ''Hash Run #N'' WordPress post each week.', ''),
  ('penangh3', ' Hareline at penanghash3.org/hareline/upcoming (goHash.app platform).', ''),
  ('perth-h3', ' Events published via The Events Calendar (Tribe) plugin at perthhash.com. 30+ upcoming runs visible.', ''),
  ('top-end-h3', ' Events managed via WordPress Events Manager plugin at topendhash.com. 50+ runs in the archive.', ''),
  ('ah3-au', ' Events published via WordPress FullCalendar (admin-ajax JSON endpoint).', ''),
  ('sekkong-h3', 'Multiple archive tabs with decades of run history.', ''),
  ('taipei-h3', 'kennel''s run_site.php hareline; meeting points are Google Maps pins. Run #2779 as of June 2026 (running since 1973). NOTE: some editorial directories list Sunday, but the kennel''s own current hareline and live run dates are Saturday — Saturday is authoritative.', 'kennel''s online hareline, with Google Maps pins for the meeting points.'),
  ('nth3-tw', 'run_site_YYYY.htm, with route detail on the kennel''s Facebook group. Hash cash NT$200 men / NT$150 women / NT$50 youth (6–17); women bringing a man free. Run #690 as of June 2026 (running since run #1 on 6 Jan 2013).', 'the kennel''s website, with route detail on its Facebook group. Hash cash NT$200 men / NT$150 women / NT$50 youth (6–17); women bringing a man free.'),
  ('twh3-tw', '; HC per-event start times are authoritative. Run #2664 as of June 2026 (running since 1975). Hash cash is gender-tiered and varies per run (typically ~NT$250 men / NT$200 women; special/joint runs differ — see Event.cost).', ', with the start time. Hash cash varies per run (typically ~NT$250 men / NT$200 women; special and joint runs differ).'),
  ('kaohsiung-h3', 'the Wix /run-information page; meeting points are Google Maps pins. Run #2732 as of June 2026 (running since 1973). Standard hash cash not published online (a NT$300 cost appeared only on a special 7/11 joint run).', 'the run information page of the kennel''s website, with Google Maps pins for the meeting points.'),
  ('lh3-pt', ' (Older sources list 2pm / Sunday — superseded by the live Harrier Central schedule.)', ''),
  ('pih3', ' (seeded ~3:00 PM from photo timestamps; HC per-event times are authoritative)', ''),
  ('shh3-cn', ' (summer months approximate — refine). Weekly runs are organised via shanghai-h3.com / WeChat, not Harrier Central; HC currently lists only the Oct 2026 anniversary / 26th All China Nash Hash. Weekly hash cash not published.', '. Weekly runs are organised via shanghai-h3.com / WeChat.'),
  ('bnh3', '(gotothehash: ~3rd Saturday; observed run days vary)', '(usually around the 3rd Saturday, though the day varies)'),
  ('mch3', 'though the observed Meetup cadence in 2025–2026 ran roughly monthly', 'though runs in 2025–2026 were roughly monthly'),
  ('hannover-h3', '; per-event dates and times come from Harrier Central', '; dates and times are posted on Harrier Central'),
  ('fishhh', 'Per-run details flow from', 'Run details are posted on'),
  ('titsh3', 'Per-run times flow from', 'Start times are posted on'),
  ('lvh3-gb', 'Per-run times flow from', 'Start times are posted on'),
  ('heraultics', 'Per-run times flow from', 'Start times are posted on'),
  ('lh3-fr', 'Per-run times flow from', 'Start times are posted on')
) AS v(code, old, new)
WHERE k."kennelCode" = v.code AND strpos(k."scheduleNotes", v.old) > 0;

COMMIT;
