-- Correct kennel profile values the owner asked to fix (kennel's own site first,
-- then Half-Mind), use hash names for founders, and add the approved logos.
-- Every update is guarded on the value it replaces. Refs #4184.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Kennel" SET "hashCash" = '$10 (2nd timers free on some trails)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gatr-h3' AND "hashCash" = '$5';
UPDATE "Kennel" SET "scheduleTime" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gatr-h3' AND "scheduleTime" = '2:00 PM';
UPDATE "Kennel" SET "scheduleNotes" = 'Usually the 2nd Saturday monthly, plus one or two extra trails. Start times vary.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gatr-h3' AND "scheduleNotes" IS NULL;
UPDATE "Kennel" SET "description" = 'Gainesville-area hash with relatively easy 2-4 mile trails for walkers, joggers and runners. An adults-only, ''no touch'' hash: nothing is compulsory.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gatr-h3' AND "description" = 'Monthly Saturday trail runs in the Gainesville area.';
UPDATE "Kennel" SET "hashCash" = '$7', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hockessin' AND "hashCash" = '$5';
UPDATE "Kennel" SET "description" = 'Weekly hash in northern Delaware and nearby MD, PA and NJ, rain or shine: Wednesdays in summer, Saturdays in winter. Running since 1995.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hockessin' AND "description" = 'Delaware''s most active hash with 1,656+ trails across the tri-state area.';
UPDATE "Kennel" SET "hashCash" = '$7 (first-timers free)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ih3' AND "hashCash" = '$5';
UPDATE "Kennel" SET "hashCash" = '$10', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'humpin-sd' AND "hashCash" = '$8';
UPDATE "Kennel" SET "logoUrl" = '/kennel-logos/humpin-sd.jpg', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'humpin-sd' AND "logoUrl" IS NULL;
UPDATE "Kennel" SET "hashCash" = '$5', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'c2b3h4' AND "hashCash" = '$3';
UPDATE "Kennel" SET "description" = 'Chicago''s long-distance hash: mostly live-laid trails of at least 6.9 miles. Sister kennel to Boston''s B3H4, started by hashers who moved from Boston.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'c2b3h4' AND "description" = 'Chicago Ballbusters Hash House Harriers — sister kennel to Boston B3H4, founded by hashers who relocated from Boston.';
UPDATE "Kennel" SET "foundedYear" = 2011, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hswtf-h3' AND "foundedYear" = 2012;
UPDATE "Kennel" SET "description" = 'Biweekly Sunday hash in the Bremerton/Silverdale/Kitsap area. Founded 2011.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hswtf-h3' AND "description" = 'Biweekly Sunday hash in the Bremerton/Silverdale/Kitsap area. Founded 2012.';
UPDATE "Kennel" SET "logoUrl" = '/kennel-logos/hswtf-h3.jpg', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hswtf-h3' AND "logoUrl" IS NULL;
UPDATE "Kennel" SET "foundedYear" = 2021, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ich3' AND "foundedYear" = 1980;
UPDATE "Kennel" SET "foundedYear" = 1986, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kch3' AND "foundedYear" = 1992;
UPDATE "Kennel" SET "scheduleNotes" = 'On or near each full moon, all year. The weekday varies.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ffmh3' AND "scheduleNotes" = 'Friday closest to the full moon, all year long.';
UPDATE "Kennel" SET "scheduleNotes" = 'Sundays: 2 PM November to early March, 3 PM March to May, 4 PM June to September, 3 PM in October.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h4-tx' AND "scheduleNotes" IS NULL;
UPDATE "Kennel" SET "founder" = 'Captain Lewd', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h4-tx' AND "founder" = 'Jay ''Captain Lewd'' Gore';
UPDATE "Kennel" SET "scheduleNotes" = 'Every other Wednesday 6 PM (summer); every other Saturday 1 PM (winter); some special weekend events.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'halvemein' AND "scheduleNotes" = 'Every other Wednesday 6 PM (summer), 1 PM (winter), with special events on weekends.';
UPDATE "Kennel" SET "scheduleDayOfWeek" = 'Saturday / Wednesday', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kwh3' AND "scheduleDayOfWeek" = 'Wednesday';
UPDATE "Kennel" SET "scheduleNotes" = 'Sundays, usually 2-5 PM (hare''s choice); weekly Friday Hashy Hour social.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'eh3-or' AND "scheduleNotes" = 'Sundays plus weekly Friday Hashy Hour social';
UPDATE "Kennel" SET "description" = 'Traditional Thursday night hash in San Francisco, running since 1993.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gph3' AND "description" = 'Traditional Thursday night hash in San Francisco. Run #1696+.';
UPDATE "Kennel" SET "founder" = 'Tongueless (co-founders Snakeless, Crab Claws, Fits In Kalal)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gph3' AND "founder" = 'Burt ''Tongueless'' Greenspan (co-founders Snakeless, Crab Claws, Fits In Kalal)';
UPDATE "Kennel" SET "description" = 'Galveston Island and South Houston hash, south of the Beltway. Runs about monthly.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'galh3' AND "description" = 'Galveston Island hash.';
UPDATE "Kennel" SET "founder" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'galh3' AND "founder" = 'Jason Elkins';
UPDATE "Kennel" SET "logoUrl" = '/kennel-logos/galh3.jpg', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'galh3' AND "logoUrl" IS NULL;
UPDATE "Kennel" SET "description" = 'Phuket''s women-only hash (no men, no kids), second Wednesday monthly. A-to-B trails with bus pick-ups in Kamala, Patong and Kathu; 4 PM start, bus back around 9 PM.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'iron-pussy' AND "description" = 'Phuket''s monthly women''s hash chapter. Part of the Phuket hash community shared hareline.';
UPDATE "Kennel" SET "website" = 'https://www.phuket-hhh.com/ironpussy-hhh.php', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'iron-pussy' AND "website" IN ('http://www.phuket-hhh.com', 'https://www.phuket-hhh.com');
UPDATE "Kennel" SET "description" = 'Oldest continuously running hash in the US, since 1971. Every other Saturday at 3 PM on the Virginia Peninsula, Williamsburg to Hampton. Runners and walkers welcome; many trails suit dogs and strollers. Not recommended for under-18s.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'feh3' AND "description" = 'Oldest continuously running hash in the US, est. 1971. Biweekly Saturdays in the Hampton Roads area.';
UPDATE "Kennel" SET "founder" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'feh3' AND "founder" = 'Frank Arnold';
UPDATE "Kennel" SET "description" = 'Monthly Sunday 10 AM hash in the DC metro area since 2012, with a Saturday prelube, three trail lengths (Penguin, Turkey, Eagle) and brunch afterwards.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'h4' AND "description" = 'Monthly Sunday 10 AM hash. Hashing the DC area since 2012.';
UPDATE "Kennel" SET "scheduleNotes" = 'Weekly Wednesday runs.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'bkk-harriettes' AND "scheduleNotes" = 'Weekly Wednesday runs. Blog has only 3 posts (they reuse/overwrite a single ''Next Run'' post with updated details).';
UPDATE "Kennel" SET "scheduleNotes" = 'Alternate Sundays at 4:30 PM. The kids'' hash — families run together with the children leading the pack. Schedule maintained on the hareline page at hashhousehorrors.com/hareline-2/.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hhhorrors' AND "scheduleNotes" = 'Alternate Sundays at 4:30 PM. The kids'' hash — families run together with the children leading the pack. Schedule maintained on the hareline page at hashhousehorrors.com/hareline.';
UPDATE "Kennel" SET "website" = 'https://coloradoh3.com/', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'kimchi-h3' AND "website" = 'http://www.cspringsh3.com';
UPDATE "Kennel" SET "website" = 'https://sdh3.com/ironrule/', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'irh3-sd' AND "website" = 'https://sdh3.com/';
UPDATE "Kennel" SET "founder" = 'Apollo (co-founders Mr. Spock, Van Go)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'irh3-sd' AND "founder" = 'Terry ''Apollo'' Ede (co-founders Mr. Spock, Van Go)';
UPDATE "Kennel" SET "logoUrl" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gch3' AND "logoUrl" = 'https://gch3.com/wp-content/uploads/2025/01/onon.png';
UPDATE "Kennel" SET "logoUrl" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'dcfmh3' AND "logoUrl" = 'https://lh3.googleusercontent.com/sitesv/AA5AbUAJFK5ePxlucWAWPzBZSZdG9Bi8IsU7wTnuVqu9MHmQ1moC-Gx9-XwEnbisyI7B8FO2lkdgoaIe0ccboIjpSDvUBvt09DNjEHkg7s3SCzhx3X3Gnb_E2Ho7FBlwi6hxTjeQX2cPQeH588oUBRcXONsQwFIb3_dUf8RgImslXuYDlLRXWSzJmbgiRc10nDGmU-haIiQJbUpqGNiEmr1vzcO5RYvJieMT-cQI=w1280';
UPDATE "Kennel" SET "founder" = 'Rambo', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'dcfmh3' AND "founder" = 'Ray ''Rambo'' Edwards';
UPDATE "Kennel" SET "founder" = 'No$cents (co-founders Cowboy Schlize, Two by Four, Callgirl)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'jhav-h3' AND "founder" = 'Patrick ''No$cents'' Cash (co-founders Tim ''Cowboy Schlize'' Minnehan, Joseph ''Two by Four'' Beam, Cindy ''Callgirl'' Castro-Minnehan)';
UPDATE "Kennel" SET "founder" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'bristol-grey' AND "founder" = 'Malcolm Sargent';
UPDATE "Kennel" SET "founder" = 'Splash N Dash (co-founder Love Canal)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'eh3-ab' AND "founder" = 'John ''Splash N Dash'' Cosco (co-founder Mike ''Love Canal'' Rust)';
UPDATE "Kennel" SET "founder" = 'Elusive Illusion (co-founder Geoff Lewis)', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gch3-au' AND "founder" = 'Terry Morrow (co-founder Geoff Lewis)';
UPDATE "Kennel" SET "founder" = 'MacDrunken', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hagueh3' AND "founder" = 'Duncan ''MacDrunken'' McGregor';
UPDATE "Kennel" SET "founder" = 'Plunger', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hogtownh3' AND "founder" = 'Duncan ''Plunger'' Plastow';
UPDATE "Kennel" SET "logoUrl" = '/kennel-logos/knightvillian.jpg', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'knightvillian' AND "logoUrl" IS NULL;
UPDATE "Kennel" SET "logoUrl" = '/kennel-logos/survivor-h3.jpg', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'survivor-h3' AND "logoUrl" IS NULL;
UPDATE "Kennel" SET "logoUrl" = '/kennel-logos/gsh3.jpg', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'gsh3' AND "logoUrl" IS NULL;
UPDATE "Kennel" SET "logoUrl" = '/kennel-logos/duhhh.png', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'duhhh' AND "logoUrl" IS NULL;
UPDATE "Kennel" SET "logoUrl" = '/kennel-logos/fwh3.png', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'fwh3' AND "logoUrl" IS NULL;
UPDATE "Kennel" SET "description" = 'Frankfurt''s full moon pub crawl hash, started in August 1999 and reloaded in January 2014. Meets on or near each full moon, year-round.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ffmh3' AND "description" = 'Frankfurt''s full moon pub crawl hash, started in August 1999 and reloaded in January 2014. Meets the Friday closest to each full moon, year-round.';
-- Founding years, parent kennels and shared Facebook pages (owner approved the suggestions).
UPDATE "Kennel" SET "foundedYear" = 1989, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'fch3' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "foundedYear" = 2005, "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hah3-sd' AND "foundedYear" IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/groups/sdhashers', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hah3-sd' AND "facebookUrl" IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'dh3-tx', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'duhhh' AND "parentKennelCode" IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'dch3', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'eh3-or' AND "parentKennelCode" IS NULL;
UPDATE "Kennel" SET "parentKennelCode" = 'ochhh', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'indyh3' AND "parentKennelCode" IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/groups/PorMeH3/', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'knightvillian' AND "facebookUrl" IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/groups/PorMeH3/', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'pormeh3' AND "facebookUrl" IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/PhoenixHHH.ORG', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'hump-d' AND "facebookUrl" IS NULL;
UPDATE "Kennel" SET "facebookUrl" = 'https://www.facebook.com/PhoenixHHH.ORG', "updatedAt" = NOW() AT TIME ZONE 'UTC'
 WHERE "kennelCode" = 'ph3-phx' AND "facebookUrl" IS NULL;

-- Travel Mode rules that follow from the schedule fixes, as the seed backfill derives them.
INSERT INTO "ScheduleRule" (id, "kennelId", rrule, "startTime", "anchorDate", confidence, source, "sourceReference", "lastValidatedAt", "isActive", notes, label, "displayOrder", "createdAt", "updatedAt")
SELECT 'sr_kp4184_kwh3_sa', k.id, 'CADENCE=BIWEEKLY;BYDAY=SA', NULL, NULL, 'LOW'::"ScheduleConfidence", 'SEED_DATA'::"ScheduleRuleSource", 'Kennel.scheduleDayOfWeek/Frequency', NULL, true, 'Biweekly without anchor — phase alignment unknown, cannot project specific dates', NULL, 0, NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k."kennelCode" = 'kwh3' AND k."scheduleDayOfWeek" = 'Saturday / Wednesday' AND NOT k."listingOnly"
ON CONFLICT ("kennelId", rrule, source) DO NOTHING;

UPDATE "ScheduleRule" r SET "startTime" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE r."kennelId" = k.id AND k."kennelCode" = 'gatr-h3' AND k."scheduleTime" IS NULL AND r.source = 'SEED_DATA' AND r."startTime" = '14:00';

COMMIT;
