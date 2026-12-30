-- Runs filed under the wrong kennel, hares named only in a title, a neighbour's runs on Bull Moon's
-- page, and the Carolina Larrikins' third Wednesday. Refs #4298, #4307, #4310, #4312, #4313, #4315.
--
-- DATA-ONLY. Settings mirror prisma/seed-data/sources.ts. Every row is guarded on its id and old
-- value, so running it twice changes nothing more.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Houston calendar (#4313): in a joint title the kennel named first hosts the run. 1 row.
UPDATE "Source"
SET config = config || $cfg${
  "kennelPatterns": [
    [
      "Brass Monkey H3|Brass Monkey",
      "bmh3-tx"
    ],
    [
      "^(?:Space City H3|SCH3)\\b.*\\bJoint\\b.*\\bGalveston H3\\b",
      [
        "space-city-h3",
        "galh3"
      ]
    ],
    [
      "^Galveston H3\\b.*\\bJoint\\b.*\\b(?:Space City H3|SCH3)\\b",
      [
        "galh3",
        "space-city-h3"
      ]
    ],
    [
      "^(?:Space City H3|SCH3)\\b",
      "space-city-h3"
    ],
    [
      "GALVESTON H3|Galveston H3|GH3\\s*#|#\\d+\\s*Galveston",
      "galh3"
    ],
    [
      "Space City H3|Space City Hash|SCH3",
      "space-city-h3"
    ],
    [
      "Moooouston H3|Moooo?uston",
      "moooouston-h3"
    ],
    [
      "Mosquito H3|Mosquito",
      "mosquito-h3"
    ]
  ]
}$cfg$::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmqb6787001suom93w04xtmg' AND jsonb_array_length(config->'kennelPatterns') = 5;

-- 2. Richmond Meetup (#4315): the New Year's Day run all four kennels host. 1 row.
UPDATE "Source"
SET config = config || $cfg${
  "kennelPatterns": [
    [
      "\\bRH3\\s?#\\d+, BIB(?:H3)?\\s?#.*, (?:TMFMH3|TITANIC)\\s?#.*, CH(?:GH3|AIN)\\s?#",
      [
        "rvah3",
        "bibh3",
        "tmfmh3",
        "chain-gang-hhh"
      ]
    ],
    [
      "^(?:TMFMH3|TMFM|TFMH3?)\\b",
      "tmfmh3"
    ],
    [
      "\\b(?:BIBH3|BIB|Belle Isle)\\b",
      "bibh3"
    ],
    [
      "\\b(?:TMFMH3|TMFM|TFMH3?|Titanic)\\b",
      "tmfmh3"
    ],
    [
      "\\bChain Gang\\b",
      "chain-gang-hhh"
    ]
  ],
  "titleRunNumberPatterns": [
    "^Chain Gang (?:Hash House Harriers|H3)\\b[^#]{0,8}#\\s*(\\d{1,4})\\b",
    "^Chain Gang Hash House Harriers: Our (\\d{1,3})(?:st|nd|rd|th) Ride\\b",
    "\\bRH3\\s?#(\\d{4}), BIB(?:H3)?\\s?#"
  ]
}$cfg$::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmse551u001svkm9kczsxfcl' AND jsonb_array_length(config->'kennelPatterns') = 4
  AND jsonb_array_length(config->'titleRunNumberPatterns') = 2;

-- 3. LAH3 (#4307): hares named only in the title. 1 row.
UPDATE "Source"
SET config = config || $cfg${
  "titleHarePattern": "^LAH3 - (?:EARLY START! |EARLY START - )?(?!.*(?:[\\d:!]| - |\\b(?:hash|trail|run|march|campout|contact|open|hares?|birthday|annalversary|memorial|dress|beer|return|rsvp|party|start|marathon|meeting|TMATC|TB[ACD])\\b))(\\S.*)$",
  "keepTitleHareSpan": true
}$cfg$::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmzbln7d002is9m9tecnq115' AND NOT config ? 'titleHarePattern';

-- 4. Bull Moon (#4310): skip the page's courtesy rows for Brum & Black Country H3. 1 row.
UPDATE "Source"
SET config = config || $cfg${
  "silentlySkipPatterns": [
    {
      "pattern": "^This is not at Bull Moon Hash\\b",
      "field": "title"
    }
  ]
}$cfg$::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmncmy4of000g22m9921ziyp2' AND NOT config ? 'silentlySkipPatterns';

-- 5. The courtesy rows already listed. Brum & Black Country H3 has its own sources. Eleven at once
--    would trip reconcile's mass-cancel breaker. 11 rows.
UPDATE "Event" e
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE e.id IN (
  'cmy9hpqvu000f07i40ehrayeb',
  'cmy9hpqyh000h07i4d7kd6o87',
  'cmy9hpqzm000j07i42vk4d2vm',
  'cmy9hpr0i000l07i4yiaebyqc',
  'cmy9hpr1m000o07i4n0yk86i9',
  'cmy9hpr2q000q07i488hms6gm',
  'cmy9hpr3t000s07i4wk0c6ftl',
  'cmy9hpr5g000u07i40ozan7za',
  'cmy9hpr6p000w07i472y0p3bu',
  'cmy9hpr83000y07i43ycbkcdc',
  'cmy9hpr8z001007i4vbrzjaae'
)
  AND e.title LIKE 'This is not at Bull Moon Hash,%' AND e.status = 'CONFIRMED'
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id);

-- 6. The joint runs themselves (#4313, #4315): file each under its first-named kennel, with the
--    others as co-hosts. The 2026 New Year's run is the same case. 3 rows.
UPDATE "Event" e
SET "kennelId" = host.id, "runNumber" = v.number, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmy4dccws000508jyz7dzoxfw', 'Space City H3 #334 - Joint Trail%', 'galh3', 'space-city-h3', 334),
  ('cmxm3bilv000907l03hlb2y19', 'HAPPY NEW BEERS! RH3 #1727,%', 'bibh3', 'rvah3', 1727),
  ('cmw4ahzua024bfohn32lh4t95', 'HAPPY NEW BEERS! RH3#1674,%', 'bibh3', 'rvah3', 1674)
) AS v(id, title, old_code, new_code, number)
JOIN "Kennel" was ON was."kennelCode" = v.old_code
JOIN "Kennel" host ON host."kennelCode" = v.new_code
WHERE e.id = v.id AND e.title LIKE v.title AND e."kennelId" = was.id
  AND NOT EXISTS (
    SELECT 1 FROM "Event" o WHERE o."kennelId" = host.id AND o.date = e.date AND o.status <> 'CANCELLED'
  );

-- 6b. Their old host becomes a co-host. 3 rows.
UPDATE "EventKennel" ek
SET "isPrimary" = false
FROM "Event" e
WHERE e.id = ek."eventId" AND ek."isPrimary" AND ek."kennelId" <> e."kennelId"
  AND e.id IN ('cmy4dccws000508jyz7dzoxfw', 'cmxm3bilv000907l03hlb2y19', 'cmw4ahzua024bfohn32lh4t95');

-- 6c. The new hosts and the other co-hosts. 7 rows.
INSERT INTO "EventKennel" ("eventId", "kennelId", "isPrimary")
SELECT e.id, k.id, k.id = e."kennelId"
FROM (VALUES
  ('cmy4dccws000508jyz7dzoxfw', 'space-city-h3', 'space-city-h3'),
  ('cmxm3bilv000907l03hlb2y19', 'rvah3', 'rvah3'),
  ('cmxm3bilv000907l03hlb2y19', 'rvah3', 'tmfmh3'),
  ('cmxm3bilv000907l03hlb2y19', 'rvah3', 'chain-gang-hhh'),
  ('cmw4ahzua024bfohn32lh4t95', 'rvah3', 'rvah3'),
  ('cmw4ahzua024bfohn32lh4t95', 'rvah3', 'tmfmh3'),
  ('cmw4ahzua024bfohn32lh4t95', 'rvah3', 'chain-gang-hhh')
) AS v(id, host_code, code)
JOIN "Kennel" host ON host."kennelCode" = v.host_code
JOIN "Event" e ON e.id = v.id AND e."kennelId" = host.id
JOIN "Kennel" k ON k."kennelCode" = v.code
ON CONFLICT ("eventId", "kennelId") DO NOTHING;

-- 7. SWH3 #1826, 1 Jan (#4312): the end of the calendar's 08:00 entry under the blog's 12:30 start. 1 row.
UPDATE "Event"
SET "endTime" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmxtexp28001008jveqxhogfr' AND "startTime" = '12:30' AND "endTime" = '09:00';

-- 8. LAH3 runs older than the scrape window whose title is only the hares' names (#4307). 9 rows.
UPDATE "Event" e
SET "haresText" = substr(e.title, 8), "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmmzbpn6h001204jynfytjddu', 'LAH3 - Motormouth & Bloody Red Rocket'),
  ('cmmzbpn7k001404jyymgyqpd8', 'LAH3 - Ching Ching & Vladimir Puta'),
  ('cmmzbpn8r001604jy46wevv68', 'LAH3 - Puts A Finger In It'),
  ('cmn6bx5nh00ft04jr6sqf0rza', 'LAH3 - Dickey Leaks'),
  ('cmoz4nkfx001y04kvyk8upses', 'LAH3 - Cervix-a-Lot'),
  ('cmqx583c4000z04ju4qg2qlrm', 'LAH3 - Dingle and Porno Queen'),
  ('cmqn557ns000y04i8rcouh3kq', 'LAH3 - Dandy Man Cam'),
  ('cmsc86x5i001b04l3q03rlacf', 'LAH3 - Dandy Man Cam'),
  ('cmsqilg5p002304jtuh5vzo8g', 'LAH3 - Bone Jugz n'' Harmony')
) AS v(id, title)
WHERE e.id = v.id AND e.title = v.title AND e."haresText" IS NULL;

-- 9. Carolina Larrikins (#4298): "1st & 3rd Wednesday of each month" on the kennel's contact page. Its
--    calendar has been empty since December 2026 and only ever held first Wednesdays. 1 row each.
INSERT INTO "Source" (
  id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays", enabled, "healthStatus", "createdAt", "updatedAt"
)
VALUES (
  'mig_20261230_larrikins_static_1we', 'Carolina Larrikins Static Schedule', 'https://www.carolinalarrikins.com/contact/', 'STATIC_SCHEDULE'::"SourceType",
  $cfg${
  "kennelTag": "larrikins",
  "rrule": "FREQ=MONTHLY;BYDAY=1WE",
  "startTime": "18:30",
  "defaultTitle": "Carolina Larrikins Trail",
  "defaultLocation": "Raleigh, NC",
  "defaultDescription": "1st and 3rd Wednesday of every month, 6:30 PM, in the Raleigh-Durham area. Check https://www.carolinalarrikins.com/next-hash/ for the start."
}$cfg$::jsonb,
  3, 'weekly', 90, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT DO NOTHING;

INSERT INTO "Source" (
  id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays", enabled, "healthStatus", "createdAt", "updatedAt"
)
VALUES (
  'mig_20261230_larrikins_static_3we', 'Carolina Larrikins Static Schedule (3rd Wednesday)', 'https://www.carolinalarrikins.com/contact/#3rd-wednesday', 'STATIC_SCHEDULE'::"SourceType",
  $cfg${
  "kennelTag": "larrikins",
  "rrule": "FREQ=MONTHLY;BYDAY=3WE",
  "startTime": "18:30",
  "defaultTitle": "Carolina Larrikins Trail",
  "defaultLocation": "Raleigh, NC",
  "defaultDescription": "1st and 3rd Wednesday of every month, 6:30 PM, in the Raleigh-Durham area. Check https://www.carolinalarrikins.com/next-hash/ for the start."
}$cfg$::jsonb,
  3, 'weekly', 90, true, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT DO NOTHING;

-- 9b. Their kennel links. 2 rows.
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_' || s.id, s.id, k.id
FROM "Source" s
JOIN "Kennel" k ON k."kennelCode" = 'larrikins'
WHERE s.id IN ('mig_20261230_larrikins_static_1we', 'mig_20261230_larrikins_static_3we')
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

COMMIT;
