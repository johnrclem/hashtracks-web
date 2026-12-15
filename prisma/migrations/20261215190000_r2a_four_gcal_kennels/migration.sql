-- Four kennels on Google Calendar (2026-12-15): Chicago Full Moon, Dead Whores, DIM (Colorado
-- Springs) and El Paso. Refs #3549 #3551 #3557 #3558 #3559 #3560 #3562 #3569 #3571 #3573 #3574
-- #3616 #3618 #3619 #3620.
--
-- 1. Merge each source's changed keys into its config (other keys untouched). Mirrors
--    prisma/seed-data/sources.ts. proseHarePatterns, notRunNumberPatterns and
--    descriptionKennelPatterns need the adapter from #3713. The scrapes after the deploy then
--    correct the events inside each source's window.
-- 2. Refile 6 events under the kennel their calendar entry names. Chicagoland is upcomingOnly, so
--    a scrape would add a second event and leave the misfiled one.
-- 3. Repair the fields those scrapes can't reach: events older than the window, and values the
--    entry no longer has (a field an adapter leaves out keeps its stored value).
-- 4. Cancel 4 Dead Whores dates the calendar says were off.
-- 5. Delete 12 events that are personal entries from the shared Dead Whores calendar (#3558), with
--    their RawEvents, which hold the private text. 7 are cancelled already, but a cancelled event's
--    page still shows its title. Same exception to "RawEvents are never changed" as
--    20261210200000_ws1_gcal_config_and_event_fixes. None has attendance.
--
-- DATA-ONLY. Every statement is guarded on the values it replaces, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Source config ------------------------------------------------------------------------
UPDATE "Source"
SET config = "Source".config || t.patch,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmlrffh64004hucm9uji4yzl8', '{"kennelPatterns":[["C2B3H4|C2B3","c2b3h4"],["CH3|Chicago Hash|Chicago H3","ch3"],["TH3|Thirstday|Thursday Hash","th3"],["CFMH3|Chicago Full Moon|Full Moon Hash|Full Moon H3|Moon Hash|^Full Moon$","cfmh3"],["FCMH3|First Crack","fcmh3"],["BDH3|Big Dogs","bdh3"],["BMH3|Bushman","bmh3"],["2CH3|Second City","2ch3"],["WWH3|Whiskey Wednesday","wwh3"],["4X2|4x2","4x2h4"],["RTH3|Ragtime","rth3"],["DLH3|Duneland|South Shore","dlh3"]],"runNumberPatterns":["What:\\s*[^\\n]{0,60}?(?:\\bNo\\b\\.?|#)\\s*(\\d+)","What:\\s*Chicago Full Moon Hash\\s+(\\d+)"],"descriptionKennelPatterns":{"cfmh3":[["First Crack","fcmh3"]]},"proseHarePatterns":["^(?!(?:The|Our|Your|My|These|Those|All|Any|No|Need|Want|Contact|Ask|Meet|Thank|Join|Who|More|Virgin|Moonies)\\b|[^\\n]{0,40}\\b(?:our|the|virgin) hares?\\b)([A-Z][\\w''’ -]{0,30}?)(?: sa(?:ve|y)s the day and)?(?: is| are)?(?: [Ww]ill)?(?: be)?(?: set)?(?: to)? har(?:es?|ing)\\b"]}'::jsonb),
  ('cmmdyfnys000204gnm7004b8u', '{"includeAllDayEvents":true}'::jsonb),
  ('cmmz0co2j001uzzm9cy16am8m', '{"kennelPatterns":[["(?:Cherry City.*OH3)|(?:OH3.*Cherry City)",["cch3-or","oh3"]],["^[^A-Za-z0-9]*OH3\\b|OH3 Full Moon","oh3"],["TGIF|Friday.*Pubcrawl","tgif"],["\\bOH3\\s*#\\s*\\d|#\\s*\\d+\\s+OH3\\b","oh3"],["Cherry City|Cherry Cherry City","cch3-or"],["^[^A-Za-z0-9]*(?:EH3|EH2)\\b|Eugene (?:H3|Hash|Tutu)","eh3-or"],["^[^A-Za-z0-9]*(?:Stumptown|Stumptowm|StumpH3)\\b","stumph3"],["Dead\\s*[SW]hores?\\b|^[^A-Za-z0-9]*(?:The )?DWH(?:3|ash)?\\b","dwh3"],["Central Oregon|^[^A-Za-z0-9]*COH3\\b","coh3"],["^[^A-Za-z0-9]*SWH3\\b","swh3-or"],["^[^A-Za-z0-9]*(?:OKH3|Oregon Kahuna|Kahuna|Ka3na|Katuna|Kah-Two-Na|Ka-Three-Na)\\b","okh3"],["^[^A-Za-z0-9]*(?:PH4|Portland Humpin)","ph4"],["^[^A-Za-z0-9]*(?:N2H3|NNH3|No Name)\\b","n2h3"],["^[^A-Za-z0-9]*SalemH3\\b|Salem H3","salemh3"]]}'::jsonb),
  ('cmmz0cozm0026zzm9ldh8o6vr', '{"kennelPatterns":[["Dead\\s*Whores?\\b|\\bDWH(?:3|ash)?\\b","dwh3"]],"strictKennelRouting":true,"includeAllDayEvents":true,"skipPatterns":["^Adopt[- ]A[- ]Family\\b"],"titleHarePattern":["^(?:Dead\\s+Whores(?: H3| hash)?|DWH)\\s*[-/]\\s*(?:har(?:es|e|é)[-/ ])?(.+?)(?: hares| hare)?\\s*$","^Dead\\s+Whores hares?\\s*[-/]\\s*(.+)$"],"titleStripPatterns":["\\s*[-/ ]har(?:es|e|é)$"],"proseHarePatterns":["^(?!(?:The|Our|Your|My|These|Those|All|Any|No|Need|Want|Contact|Ask|Meet|Thank|Join|Who|More|Virgin)\\b)([A-Z][\\w''’ -]{0,30}?) hares\\b"]}'::jsonb),
  ('cmn0w1bce0019k0m97wdy69nu', '{"proseHarePatterns":["\\btrail laid by ([A-Z][^.\\n]{0,60})\\.","\\bwith your hares ([A-Z][^.\\n]{0,60})\\."],"runNumberPatterns":["^\\s*DIM\\s*#\\s*(\\d+)"],"notRunNumberPatterns":["\\bGirth\\s+(?:trail )?#\\s*\\d+","#\\s*\\d+\\s*-?\\s*1/2"]}'::jsonb)
) AS t(id, patch)
WHERE "Source".id = t.id AND "Source".type = 'GOOGLE_CALENDAR'::"SourceType"
  AND "Source".config || t.patch <> "Source".config;

-- 2. Kennel -------------------------------------------------------------------------------
-- #3569 "Full Moon" (2026-05-30) is Chicago Full Moon's. #3573: the other five descriptions say
-- "First Crack of the Moon". Skipped if the right kennel already has an event that day.
CREATE TEMP TABLE r2a_refile ON COMMIT DROP AS
SELECT e.id, old_k.id AS old_kennel, new_k.id AS new_kennel
FROM (VALUES
  ('cmn3o6fbn004l04l43jshd41i', 'ch3', 'cfmh3'),
  ('cmogl29tz000z46hnversqjd6', 'cfmh3', 'fcmh3'),
  ('cmmmit3vu00bm04jxoloxh5fp', 'cfmh3', 'fcmh3'),
  ('cmmmits2i00n604jx8urrm7pi', 'cfmh3', 'fcmh3'),
  ('cmmmiwa5701tc04jximqspatw', 'cfmh3', 'fcmh3'),
  ('cmls8kwjf000k04l7ioo7n1r7', 'cfmh3', 'fcmh3')
) AS t(id, old_code, new_code)
JOIN "Kennel" old_k ON old_k."kennelCode" = t.old_code
JOIN "Kennel" new_k ON new_k."kennelCode" = t.new_code
JOIN "Event" e ON e.id = t.id AND e."kennelId" = old_k.id
WHERE NOT EXISTS (SELECT 1 FROM "EventKennel" ek JOIN "Event" o ON o.id = ek."eventId"
                  WHERE ek."kennelId" = new_k.id AND o.date = e.date)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" a WHERE a."eventId" = e.id);

UPDATE "EventKennel" ek
SET "kennelId" = r.new_kennel
FROM r2a_refile r
WHERE ek."eventId" = r.id AND ek."kennelId" = r.old_kennel AND ek."isPrimary";

UPDATE "Event" e
SET "kennelId" = r.new_kennel, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM r2a_refile r
WHERE e.id = r.id;

-- 3. Fields ------------------------------------------------------------------------------
-- Hares. #3557: the 2026-10-18 theme was stored as its hares. #3562: so was the 2025-08-17
-- notice. #3620: DIM 2026-06-01 and 2026-07-20 name theirs in a sentence.
UPDATE "Event" e
SET "haresText" = t.hares, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmo08l0o3000804jvaijr326q', 'Analversary-Open to all!', NULL),
  ('cmn0gfl1c000a04l734gpjjg0', 'cancelled.  Go to Kiva Divas on Tuesday!', NULL),
  ('cmpn2aaj4002l04lbozxoqe5k', NULL, 'GTA and just Penny Lane'),
  ('cmrr5huyk001k04ky2b6ruvlu', NULL, 'Saran Crap and Trail Face')
) AS t(id, stored, hares)
WHERE e.id = t.id AND e."haresText" IS NOT DISTINCT FROM t.stored;

-- Titles that kept the "Hare" label after the hares were read from them. The scrape restores
-- 2026-06-21 from the Oregon calendar, whose lower trust can't change the title.
UPDATE "Event" e
SET title = t.title, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmo08l0jc000204jvqa3frceb', 'Dead Whores hash-Hare', 'Dead Whores hash'),
  ('cmn0gfkyt000604l7ifp9pd15', 'Dead Whores Hare', 'Dead Whores'),
  ('cmn0gfli6000c04l7x0djk50i', 'Dead Whores-Haré', 'Dead Whores')
) AS t(id, stored, title)
WHERE e.id = t.id AND e.title = t.stored;

-- #3618: the Iron Girth week's own count, and a half run, stored as kennel run numbers. The
-- three PPH4 rows have the same cause.
UPDATE "Event" e
SET "runNumber" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmn0wbpum004704l2eawgavoj', 2),
  ('cmqokm6fx002s04jn9yophy9f', 398),
  ('cmnot29zr000904l86nuta0nx', 3),
  ('cmnot2a9t000b04l8of6olhnt', 4),
  ('cmn0wbpvn004904l223r76fpm', 5)
) AS t(id, stored)
WHERE e.id = t.id AND e."runNumber" = t.stored;

-- #3616: DIM 2026-09-21 kept the number, venue and text of run #400 after the entry was emptied.
UPDATE "Event"
SET "runNumber" = NULL, description = NULL, "locationName" = NULL, "locationStreet" = NULL,
    "locationCity" = NULL, "locationAddress" = NULL, latitude = NULL, longitude = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmrk0ajni002204jsnjfiqswi' AND "runNumber" = 400;

-- #3551: Clicks Billiards. The BJH3 row has the name already, with no pin.
UPDATE "Event"
SET "locationName" = 'Clicks Billiards, 1201 Airway Blvd, El Paso, TX 79925, USA',
    "locationAddress" = 'https://www.google.com/maps/search/?api=1&query=Clicks%20Billiards%2C%201201%20Airway%20Blvd%2C%20El%20Paso%2C%20TX%2079925%2C%20USA',
    latitude = 31.7812478, longitude = -106.3939052, "locationCity" = 'El Paso, TX',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmoiqfvnj001s04jxd7m81b2f', 'cmoiqgbaz006g04jxvwu62mog', 'cmoiqgdgr007204jxlguvyo7y',
             'cmmdzatke001c04kw5bvanmap')
  AND latitude IS NULL
  AND ("locationName" IS NULL OR "locationName" LIKE 'Clicks Billiards,%');

-- 4. Runs that were off (#3562): "cancelled", "dark today". All are outside the scrape window.
UPDATE "Event"
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmn0gfl1c000a04l734gpjjg0', 'cmw44x34z00x8s2hnmwix621q', 'cmw44wrsd00urs2hnl0x4wvts',
             'cmw44w48t00pbs2hn5nctzvg0')
  AND status = 'CONFIRMED';

-- 5. Personal entries (#3558) --------------------------------------------------------------
CREATE TEMP TABLE r2a_not_runs ON COMMIT DROP AS
SELECT e.id
FROM "Event" e
WHERE e.id IN ('cmn0gfl09000804l7cl2bpycj', 'cmr4na4bg001d04ju4m2dtxny', 'cmucdy58o001004l8zj0fd6ng',
               'cmudgisey001k04jpr8tj6rgy', 'cmr2uz6nx001w04l89f6snb01', 'cmo3c1d82000204jxyq9cpyq0',
               'cmo3c1d9a000404jxkvjq3z9q', 'cmuevyr6j001404l644aszejk', 'cmwfejgro001308jm4zatgy5w',
               'cmwimamow001d08lb9q4517ve', 'cmwdz3mrw002a07jylwnrbgtr', 'cmwdz3mte002c07jy9zilf9y0')
  AND e."kennelId" = (SELECT id FROM "Kennel" WHERE "kennelCode" = 'dwh3')
  AND NOT EXISTS (SELECT 1 FROM "RawEvent" r
                  WHERE r."eventId" = e.id AND r."sourceId" <> 'cmmz0cozm0026zzm9ldh8o6vr')
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" a WHERE a."eventId" = e.id);

DELETE FROM "RawEvent" WHERE "eventId" IN (SELECT id FROM r2a_not_runs);
DELETE FROM "EventHare" WHERE "eventId" IN (SELECT id FROM r2a_not_runs);
DELETE FROM "Event" WHERE id IN (SELECT id FROM r2a_not_runs);

COMMIT;
