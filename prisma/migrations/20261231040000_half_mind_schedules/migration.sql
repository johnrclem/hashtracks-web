-- Schedules of clubs whose runs we can't see (private Facebook groups), set to what Half-Mind lists for an
-- "Alive and Verified" kennel, on the owner's decision of 31 Dec 2026. A club's own page wins where it says more.
--
--  1. fuh3, saintlyh3, pbh3, uh3 run every other week and no source says which week, so their projected dates were
--     guesses (fuh3's fell on Sundays; it runs on Saturdays). Their static schedules go off, their upcoming
--     projected runs are cancelled (fuh3's past ones too), and an undated rule says "every other <day>" instead.
--  2. mvh3, gfh3, dch3 (hidden until now) and b2b-h3 have a schedule that gives dates: they get a static schedule.
--     gfh3 and dch3 change day with the season; April and October are an approximation.
--  3. fuh3, mvh3, gfh3 and dch3 are shown. hillbillyh3, smuttycrab, ch4 and cunth3 are shown as listing-only: we
--     have no run of theirs and no dates, the case Kennel.listingOnly exists for.
--  4. Website links that no longer belong to the club go: fuh3.net is parked, gfh3.org is a gambling site and
--     h3sc.com an adult site. h3sc stays hidden: its group has been paused since Nov 2025.
--  5. Each kennel gets its Half-Mind listing and the latest dated sign that it is running, so the directory's "active"
--     view and Travel show it. hillbillyh3 has no dated sign and stays "No runs seen".
--  6. cunth3's map pin was in New York; the club is in London. circus-h3 and sph3-fl get a start time.
--
-- The cancellations carry no admin lock. To bring a kennel's projected dates back, set `anchorDate` in its static
-- schedule to a real run date and enable it. Idempotent: every statement is guarded on the old value.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Undated: static schedules off, rules off, upcoming projected runs cancelled.
UPDATE "Source" SET enabled = false, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE type = 'STATIC_SCHEDULE'::"SourceType" AND enabled
  AND name IN ('FUH3 Static Schedule', 'Saintly H3 Static Schedule', 'PBH3 Static Schedule', 'Upstate H3 Static Schedule');

UPDATE "ScheduleRule" r SET "isActive" = false, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = r."kennelId" AND r."isActive"
  AND ((k."kennelCode" IN ('saintlyh3', 'pbh3', 'uh3') AND r.source = 'STATIC_SCHEDULE'::"ScheduleRuleSource")
    OR (k."kennelCode" = 'b2b-h3' AND r.rrule = 'CADENCE=MONTHLY;BYDAY=SU'));

-- Never a run someone checked in to, hared or logged, or one another kennel co-hosts.
UPDATE "Event" e SET status = 'CANCELLED'::"EventStatus", "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId" AND k."kennelCode" IN ('fuh3', 'saintlyh3', 'pbh3', 'uh3')
  AND e."isScheduleOnly" AND NOT e."isManualEntry" AND e.status = 'CONFIRMED'::"EventStatus"
  -- fuh3's past ones go too: all Sundays, and never public while the kennel was hidden.
  AND (e.date::date >= (NOW() AT TIME ZONE 'UTC')::date OR k."kennelCode" = 'fuh3')
  AND NOT EXISTS (SELECT 1 FROM "EventKennel" ek WHERE ek."eventId" = e.id AND ek."kennelId" <> k.id)
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = e.id);

-- 2. Static schedules for the kennels whose schedule gives dates.
INSERT INTO "Source" (id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays", enabled, "healthStatus", "createdAt", "updatedAt")
VALUES
  ('src_mvh3_static', 'Mount Vernon H3 Static Schedule', 'https://www.facebook.com/groups/118155668390181', 'STATIC_SCHEDULE'::"SourceType",
   '{"kennelTag": "mvh3", "rrule": "FREQ=WEEKLY;BYDAY=SA", "startTime": "10:00", "defaultTitle": "Mount Vernon H3 Weekly Run", "defaultLocation": "Alexandria, VA", "defaultDescription": "Every Saturday morning at 10 AM in Alexandria and the surrounding area. Start locations are posted in the Facebook group: https://www.facebook.com/groups/118155668390181"}'::jsonb,
   3, 'weekly', 90, true, 'UNKNOWN'::"SourceHealth", NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'),
  ('src_gfh3_static_summer', 'Great Falls H3 Static Schedule (Summer Wednesdays)', 'https://www.facebook.com/groups/233500586739346', 'STATIC_SCHEDULE'::"SourceType",
   '{"kennelTag": "gfh3", "rrule": "FREQ=WEEKLY;BYDAY=WE;BYMONTH=4,5,6,7,8,9", "startTime": "19:00", "defaultTitle": "Great Falls H3 Weekly Run", "defaultLocation": "Great Falls, VA", "defaultDescription": "Wednesday evenings in spring and summer, usually at 7 PM. Start locations are posted in the Facebook group: https://www.facebook.com/groups/233500586739346"}'::jsonb,
   3, 'weekly', 90, true, 'UNKNOWN'::"SourceHealth", NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'),
  ('src_gfh3_static_winter', 'Great Falls H3 Static Schedule (Winter Saturdays)', 'https://www.facebook.com/groups/233500586739346', 'STATIC_SCHEDULE'::"SourceType",
   '{"kennelTag": "gfh3", "rrule": "FREQ=WEEKLY;BYDAY=SA;BYMONTH=10,11,12,1,2,3", "defaultTitle": "Great Falls H3 Weekly Run", "defaultLocation": "Great Falls, VA", "defaultDescription": "Saturdays in fall and winter; the start time varies. Times and start locations are posted in the Facebook group: https://www.facebook.com/groups/233500586739346"}'::jsonb,
   3, 'weekly', 90, true, 'UNKNOWN'::"SourceHealth", NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'),
  ('src_dch3_static_summer', 'DCH3 Static Schedule (Summer Mondays)', 'https://www.facebook.com/DCHashHouseHarriers/', 'STATIC_SCHEDULE'::"SourceType",
   '{"kennelTag": "dch3", "rrule": "FREQ=WEEKLY;BYDAY=MO;BYMONTH=4,5,6,7,8,9", "startTime": "19:00", "defaultTitle": "DCH3 Weekly Run", "defaultLocation": "Washington, DC", "defaultDescription": "Monday evenings in summer. Men only. Check with the kennel for the start location: https://www.facebook.com/DCHashHouseHarriers/"}'::jsonb,
   3, 'weekly', 90, true, 'UNKNOWN'::"SourceHealth", NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'),
  ('src_dch3_static_winter', 'DCH3 Static Schedule (Winter Saturdays)', 'https://www.facebook.com/DCHashHouseHarriers/', 'STATIC_SCHEDULE'::"SourceType",
   '{"kennelTag": "dch3", "rrule": "FREQ=WEEKLY;BYDAY=SA;BYMONTH=10,11,12,1,2,3", "startTime": "15:00", "defaultTitle": "DCH3 Weekly Run", "defaultLocation": "Washington, DC", "defaultDescription": "Saturday afternoons in winter. Men only. Check with the kennel for the start location: https://www.facebook.com/DCHashHouseHarriers/"}'::jsonb,
   3, 'weekly', 90, true, 'UNKNOWN'::"SourceHealth", NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'),
  ('src_b2b_h3_static', 'Bay 2 Beaches H3 Static Schedule', 'https://www.facebook.com/groups/1387039994854156', 'STATIC_SCHEDULE'::"SourceType",
   '{"kennelTag": "b2b-h3", "rrule": "FREQ=MONTHLY;BYDAY=1SU", "startTime": "14:00", "defaultTitle": "Bay 2 Beaches H3 Monthly Run", "defaultLocation": "Tampa, FL", "defaultDescription": "First Sunday of each month, around Tampa Bay and the Pinellas beaches. Start locations are posted in the Facebook group: https://www.facebook.com/groups/1387039994854156"}'::jsonb,
   3, 'weekly', 90, true, 'UNKNOWN'::"SourceHealth", NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC')
ON CONFLICT (name, type) DO NOTHING;

INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT v.id, s.id, k.id
FROM (VALUES
  ('sk_mvh3_static', 'Mount Vernon H3 Static Schedule', 'mvh3'),
  ('sk_gfh3_static_summer', 'Great Falls H3 Static Schedule (Summer Wednesdays)', 'gfh3'),
  ('sk_gfh3_static_winter', 'Great Falls H3 Static Schedule (Winter Saturdays)', 'gfh3'),
  ('sk_dch3_static_summer', 'DCH3 Static Schedule (Summer Mondays)', 'dch3'),
  ('sk_dch3_static_winter', 'DCH3 Static Schedule (Winter Saturdays)', 'dch3'),
  ('sk_b2b_h3_static', 'Bay 2 Beaches H3 Static Schedule', 'b2b-h3')
) AS v(id, name, code)
JOIN "Source" s ON s.name = v.name AND s.type = 'STATIC_SCHEDULE'::"SourceType"
JOIN "Kennel" k ON k."kennelCode" = v.code
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

-- The rules Travel and the directory read. An undated rule is LOW confidence: "possible", never a date.
INSERT INTO "ScheduleRule" (id, "kennelId", rrule, "startTime", confidence, source, label, "validFrom", "validUntil", "displayOrder", notes, "lastValidatedAt", "isActive", "createdAt", "updatedAt")
SELECT v.id, k.id, v.rrule, v.start, v.conf::"ScheduleConfidence", v.source::"ScheduleRuleSource", v.label, v.vfrom, v.vuntil, v.ord, v.notes,
       NOW() AT TIME ZONE 'UTC', true, NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('mig_hm_fuh3_0', 'fuh3', 'CADENCE=BIWEEKLY;BYDAY=SA', '15:00', 'LOW', 'SEED_DATA', NULL, NULL, NULL, 0, 'Biweekly without anchor — phase alignment unknown, cannot project specific dates'),
  ('mig_hm_saintlyh3_1', 'saintlyh3', 'CADENCE=BIWEEKLY;BYDAY=WE', '18:30', 'LOW', 'SEED_DATA', NULL, NULL, NULL, 0, 'Biweekly without anchor — phase alignment unknown, cannot project specific dates'),
  ('mig_hm_pbh3_2', 'pbh3', 'CADENCE=BIWEEKLY;BYDAY=SA', '15:00', 'LOW', 'SEED_DATA', NULL, NULL, NULL, 0, 'Biweekly without anchor — phase alignment unknown, cannot project specific dates'),
  ('mig_hm_pbh3_3', 'pbh3', 'CADENCE=BIWEEKLY;BYDAY=SU', '15:00', 'LOW', 'SEED_DATA', NULL, NULL, NULL, 0, 'Biweekly without anchor — phase alignment unknown, cannot project specific dates'),
  ('mig_hm_uh3_4', 'uh3', 'CADENCE=BIWEEKLY;BYDAY=SA', NULL, 'LOW', 'SEED_DATA', NULL, NULL, NULL, 0, 'Biweekly without anchor — phase alignment unknown, cannot project specific dates'),
  ('mig_hm_uh3_5', 'uh3', 'CADENCE=BIWEEKLY;BYDAY=SU', NULL, 'LOW', 'SEED_DATA', NULL, NULL, NULL, 0, 'Biweekly without anchor — phase alignment unknown, cannot project specific dates'),
  ('mig_hm_mvh3_6', 'mvh3', 'FREQ=WEEKLY;BYDAY=SA', '10:00', 'HIGH', 'STATIC_SCHEDULE', NULL, NULL, NULL, 0, NULL),
  ('mig_hm_gfh3_7', 'gfh3', 'FREQ=WEEKLY;BYDAY=WE;BYMONTH=4,5,6,7,8,9', '19:00', 'HIGH', 'SEED_DATA', 'Summer', '04-01', '09-30', 0, NULL),
  ('mig_hm_gfh3_8', 'gfh3', 'FREQ=WEEKLY;BYDAY=SA;BYMONTH=10,11,12,1,2,3', NULL, 'HIGH', 'SEED_DATA', 'Winter', '10-01', '03-31', 1, NULL),
  ('mig_hm_dch3_9', 'dch3', 'FREQ=WEEKLY;BYDAY=MO;BYMONTH=4,5,6,7,8,9', '19:00', 'HIGH', 'SEED_DATA', 'Summer', '04-01', '09-30', 0, NULL),
  ('mig_hm_dch3_10', 'dch3', 'FREQ=WEEKLY;BYDAY=SA;BYMONTH=10,11,12,1,2,3', '15:00', 'HIGH', 'SEED_DATA', 'Winter', '10-01', '03-31', 1, NULL),
  ('mig_hm_b2b-h3_11', 'b2b-h3', 'FREQ=MONTHLY;BYDAY=1SU', '14:00', 'HIGH', 'SEED_DATA', NULL, NULL, NULL, 0, NULL)
) AS v(id, code, rrule, start, conf, source, label, vfrom, vuntil, ord, notes)
JOIN "Kennel" k ON k."kennelCode" = v.code
ON CONFLICT ("kennelId", rrule, source) DO NOTHING;

-- 3, 4 and 6. Profiles.
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/groups/fuh3va', "scheduleDayOfWeek" = 'Saturday', "scheduleTime" = '3:00 PM', "scheduleNotes" = 'Every other Saturday. Dates and start locations are posted in the Facebook group.', "description" = 'Every-other-Saturday hash in Fredericksburg, VA (~50 miles south of DC). First run in 1995; restarted in 2013.', website = NULL, "foundedYear" = 2013, "isHidden" = false,
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'fuh3' AND website = 'https://fuh3.net';

UPDATE "Kennel" SET "scheduleFrequency" = 'Biweekly', "scheduleNotes" = 'Every other Wednesday. Dates and start locations are posted in the Facebook group.', "description" = 'Walking hash in St. Albert, AB. Every other Wednesday at 6:30pm.',
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'saintlyh3' AND "scheduleFrequency" = 'Weekly';

UPDATE "Kennel" SET "scheduleDayOfWeek" = 'Saturday / Sunday', "scheduleTime" = '3:00 PM', "scheduleFrequency" = 'Biweekly', "scheduleNotes" = 'Every other weekend, on a Saturday or a Sunday. Dates and start locations are posted in the Facebook group.', "description" = 'Every-other-weekend runs in the Palm Beach County area, on Saturdays or Sundays.',
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'pbh3' AND "scheduleFrequency" = 'Weekly';

UPDATE "Kennel" SET "scheduleDayOfWeek" = 'Saturday / Sunday', "scheduleNotes" = 'Roughly every other week, on a Saturday or a Sunday. Dates are posted in the Facebook group.',
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'uh3' AND "scheduleNotes" = 'Alternating Sundays & Saturdays (~4x/month).';

UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/groups/233500586739346', "scheduleNotes" = 'Wednesdays, usually 7:00 PM, in spring and summer; Saturdays, at varying times, in fall and winter.', website = NULL, "isHidden" = false,
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'gfh3' AND website = 'http://www.gfh3.org';

UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/DCHashHouseHarriers/', "scheduleNotes" = 'Mondays 7:00 PM in summer; Saturdays 3:00 PM in winter.', "description" = 'The original DC kennel (est. 1972). Men only. Monday evenings in summer, Saturday afternoons in winter.', "isHidden" = false,
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'dch3' AND "isHidden";

UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/groups/118155668390181', "isHidden" = false,
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'mvh3' AND "isHidden";

UPDATE "Kennel" SET "scheduleDayOfWeek" = 'Sunday', "scheduleFrequency" = 'Twice monthly', "scheduleNotes" = 'Sundays, ~12:00 PM (3:00 PM in summer).', "isHidden" = false, "listingOnly" = true,
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'hillbillyh3' AND "isHidden";

UPDATE "Kennel" SET "scheduleDayOfWeek" = 'Saturday', "scheduleNotes" = 'Every other Saturday, usually 1:00 PM. The next trail is posted on the website.', "isHidden" = false, "listingOnly" = true,
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'smuttycrab' AND "isHidden";

UPDATE "Kennel" SET "scheduleDayOfWeek" = 'Sunday', "scheduleTime" = '3:00 PM', "scheduleNotes" = 'Typically (not always) the 3rd Sunday. Live hare format.', "isHidden" = false, "listingOnly" = true,
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ch4' AND "isHidden";

UPDATE "Kennel" SET "scheduleDayOfWeek" = 'Friday', "scheduleTime" = '7:00 PM', "scheduleNotes" = 'Pub trail format.', latitude = 51.5418, longitude = 0.0649, "isHidden" = false, "listingOnly" = true,
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'cunth3' AND "isHidden";

UPDATE "Kennel" SET "scheduleFrequency" = 'Irregular', "description" = 'Occasional Wednesday runs in Brevard County (Mims to Malabar). 21+ only.', website = NULL,
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'h3sc' AND website = 'http://h3sc.com';

UPDATE "Kennel" SET "scheduleTime" = '2:00 PM',
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'b2b-h3' AND "scheduleTime" IS NULL;

UPDATE "Kennel" SET "scheduleTime" = '3:00 PM',
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'circus-h3' AND "scheduleTime" IS NULL;

UPDATE "Kennel" SET "scheduleTime" = '6:00 PM',
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'sph3-fl' AND "scheduleTime" IS NULL;

UPDATE "ScheduleRule" r SET "startTime" = v.start, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES ('circus-h3', 'CADENCE=BIWEEKLY;BYDAY=SU', '15:00'), ('sph3-fl', 'CADENCE=BIWEEKLY;BYDAY=FR', '18:00')) AS v(code, rrule, start)
JOIN "Kennel" k ON k."kennelCode" = v.code
WHERE r."kennelId" = k.id AND r.rrule = v.rrule AND r."isActive" AND r."startTime" IS NULL;

-- 5. Listings and signs of life. The nightly evidence refresh turns these into the cached dates.
UPDATE "Kennel" k SET "halfMindListingId" = v.listing, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('fuh3', '468'), ('saintlyh3', '1239'), ('pbh3', '207'), ('uh3', '418'), ('gfh3', '471'), ('mvh3', '170'),
  ('dch3', '168'), ('hillbillyh3', '513'), ('smuttycrab', '564'), ('ch4', '1108'), ('cunth3', '1119')
) AS v(code, listing)
WHERE k."kennelCode" = v.code AND k."halfMindListingId" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Kennel" o WHERE o."halfMindListingId" = v.listing);

INSERT INTO "KennelConfirmation" (id, "kennelId", kind, via, "observedAt", note, url, "createdById", "createdAt")
SELECT 'kc_hm_' || v.code, k.id, 'RUNNING'::"KennelConfirmationKind", v.via::"ConfirmationVia", v.observed::timestamp, v.note, v.url,
       u.id, NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('saintlyh3', 'HALF_MIND', '2026-11-09 12:00', 'Half-Mind listing checked Nov 9, 2026', 'https://half-mind.com/regionalwebsite/p_list1.php?ID=1239'),
  ('pbh3', 'HALF_MIND', '2026-10-19 12:00', 'Half-Mind listing checked Oct 19, 2026', 'https://half-mind.com/regionalwebsite/p_list1.php?ID=207'),
  ('uh3', 'HALF_MIND', '2026-10-19 12:00', 'Half-Mind listing checked Oct 19, 2026', 'https://half-mind.com/regionalwebsite/p_list1.php?ID=418'),
  ('gfh3', 'HALF_MIND', '2026-10-19 12:00', 'Half-Mind listing checked Oct 19, 2026', 'https://half-mind.com/regionalwebsite/p_list1.php?ID=471'),
  ('ch4', 'HALF_MIND', '2026-10-17 12:00', 'Half-Mind listing checked Oct 17, 2026', 'https://half-mind.com/regionalwebsite/p_list1.php?ID=1108'),
  ('cunth3', 'HALF_MIND', '2026-10-15 12:00', 'Half-Mind listing checked Oct 15, 2026', 'https://half-mind.com/regionalwebsite/p_list1.php?ID=1119'),
  ('fuh3', 'ADMIN', '2026-12-31 12:00', 'Private Facebook group: 13 posts in the last month. Half-Mind: Alive and Verified, undated.', 'https://www.facebook.com/groups/fuh3va'),
  ('mvh3', 'ADMIN', '2026-12-31 12:00', 'Facebook group: 54 posts in the last month. Half-Mind: Alive and Verified, undated.', 'https://www.facebook.com/groups/118155668390181'),
  ('dch3', 'ADMIN', '2026-07-31 12:00', 'Last event on its Facebook Page, 31 Jul 2026. Half-Mind: Alive and Verified, undated.', 'https://www.facebook.com/DCHashHouseHarriers/'),
  ('smuttycrab', 'ADMIN', '2026-06-20 12:00', 'Last trail posted on its website, 20 Jun 2026. Half-Mind: Alive and Verified, undated.', NULL)
) AS v(code, via, observed, note, url)
JOIN "Kennel" k ON k."kennelCode" = v.code
JOIN "User" u ON u.id = 'cmleicrt5000004lazq9u0bly' -- the owner; no row on a database without them
ON CONFLICT (id) DO NOTHING;

COMMIT;
