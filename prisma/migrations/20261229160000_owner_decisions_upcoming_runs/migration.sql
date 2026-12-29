-- The owner's three decisions of 29 Dec 2026 on upcoming runs (#3026, #3804, #4129).
-- Same settings as prisma/seed-data/sources.ts. Statements 5-7 rely on the code in #4244:
-- merge this after it is live.
-- Guarded on the old values and on fixed ids, so a second run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1-4. Nicosia H4 (#3026): the club's 2000th-run weekend, 19-21 March 2027, is only on its own page.
--      The event carries no run number: counting weekly from #1987 (24 Nov), the regular run #2000
--      falls about 23 Feb. It hangs on a paused source, so reconcile on the club's hareline
--      doesn't cancel it for not listing it (protectedByOtherSources). 1 row each.
INSERT INTO "Source" (
  id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays",
  enabled, "healthStatus", "createdAt", "updatedAt"
)
VALUES (
  'src_nh4_cy_run_2000', 'Nicosia H4 Run 2000 Page', 'https://nh4.com.cy/index.php/hare-line/run-2000',
  'HTML_SCRAPER'::"SourceType", '{"upcomingOnly": true}'::jsonb, 6, 'weekly', 90, false,
  'UNKNOWN'::"SourceHealth", NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT DO NOTHING;

INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_nh4_cy_run_2000', s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'Nicosia H4 Run 2000 Page' AND s.type = 'HTML_SCRAPER'::"SourceType" AND k."kennelCode" = 'nh4-cy'
ON CONFLICT DO NOTHING;

INSERT INTO "Event" (id, "kennelId", date, "dateUtc", timezone, title, description, "locationName", cost,
                     "sourceUrl", "trustLevel", status, "createdAt", "updatedAt")
SELECT 'evt_nh4_cy_run_2000', k.id, '2027-03-20 12:00:00', '2027-03-20 12:00:00', 'Asia/Nicosia', 'Run 2000 Weekend',
       E'Nicosia H4''s 2000th run, with a weekend around it.\n\nFriday 19 March: registration and a pub crawl through the old town.\nSaturday 20 March: the 2000th run, with long, short and walkers'' trails, then the circle, a celebration dinner and live music.\nSunday 21 March: recovery run, farewell circle and a light lunch.\n\nRegister on the club''s website.',
       'Nicosia Old Town', '€100', 'https://nh4.com.cy/index.php/hare-line/run-2000', 6, 'CONFIRMED',
       NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k."kennelCode" = 'nh4-cy'
  AND NOT EXISTS (SELECT 1 FROM "Event" e WHERE e."kennelId" = k.id AND e.date::date = '2027-03-20')
ON CONFLICT DO NOTHING;

INSERT INTO "EventKennel" ("eventId", "kennelId", "isPrimary")
SELECT e.id, e."kennelId", true FROM "Event" e WHERE e.id = 'evt_nh4_cy_run_2000'
ON CONFLICT DO NOTHING;

INSERT INTO "RawEvent" (id, "sourceId", "rawData", fingerprint, processed, "eventId", "scrapedAt")
SELECT 'raw_nh4_cy_run_2000', s.id,
       jsonb_build_object('date', '2027-03-20', 'kennelTags', jsonb_build_array('nh4-cy'), 'title', e.title,
                          'description', e.description, 'location', e."locationName", 'cost', e.cost, 'sourceUrl', e."sourceUrl"),
       '98d0391260277a0f1fff10ad4815e63aa28e8343624c6de5e47836e55cd2da61', true, e.id, NOW() AT TIME ZONE 'UTC'
FROM "Event" e JOIN "Source" s ON s.name = 'Nicosia H4 Run 2000 Page' AND s.type = 'HTML_SCRAPER'::"SourceType"
WHERE e.id = 'evt_nh4_cy_run_2000'
ON CONFLICT DO NOTHING;

-- 5. Foothill (#3804): the calendar lists the August 2027 campout with its full address; read it a
--    year ahead instead of 90 days. The calendar holds one entry past today. 1 row.
UPDATE "Source"
SET "scrapeDays" = 365, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmzblo34002ss9m9ab8j4lbl' AND "scrapeDays" = 90;

-- 6. Phoenix (#3804): two runs whose full address the iCal feed has already given. Merge skips a row
--    that hasn't changed, so the new rule alone would not reach them. The pins and cities stay. 2 rows.
UPDATE "Event" e
SET "locationName" = v.address, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmx3p21u9001y07kzg0y52w9t', 'Dave and Busters Tempe Marketplace',
   'Dave and Busters Tempe Marketplace, 2000 E. Rio Salado Pkwy, Suite 1100, Tempe, AZ, 85281, United States'),
  ('cmy4ho6uj001s08jqvb88rglu', 'Crossed Arrows Park', 'Crossed Arrows Park, 6102 E Acoma Dr, Phoenix, AZ, United States')
) AS v(id, bare, address)
WHERE e.id = v.id AND e."locationName" = v.bare;

-- 7. Memphis Page (#4129): read GyNO's "Trail 12" as its run number too. 1 row.
UPDATE "Source"
SET config = jsonb_set(config, '{titleRunNumberPatterns}', (config->'titleRunNumberPatterns') || $cfg$["\\bGyNO\\b.*\\bTrail (\\d{1,3})\\b"]$cfg$::jsonb),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmoxaqcaf000e5ehnz4trwx6u' AND jsonb_array_length(config->'titleRunNumberPatterns') = 1;

-- 8. GyNO's numbers from June 2026 on (#4129), as the Page gave them. The 21 Dec run is left out: the
--    Page calls both it and the 18 Jan run "Trail 16", and the monthly count makes January the 16th. 7 rows.
UPDATE "Event" e
SET "runNumber" = v.number, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmnfca5yb007i04jy70dp1vd5', 9), ('cmnfca6e4008204jyoaajo18i', 10), ('cmnfca6sm008k04jyox2qmo01', 11),
  ('cmnfca79r009604jyn0uqsfg9', 12), ('cmnfca7p8009o04jycfro1php', 13), ('cmnfca85200a804jydd1wvc9n', 14),
  ('cmnfca8yu00ba04jya91lqfel', 16)
) AS v(id, number)
WHERE e.id = v.id AND e."runNumber" IS NULL;

COMMIT;
