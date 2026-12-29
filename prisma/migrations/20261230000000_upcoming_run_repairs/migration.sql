-- Upcoming runs (#3949, #3952, #4018, #4227, #4228, #3580, #4197, #3807, #4017): three source
-- settings, and stored rows that a scrape can't correct by itself.
-- The settings are the same as in prisma/seed-data/sources.ts and rely on the code PR of
-- 29 Dec 2026: merge this after it is live.
-- Guarded on the old values and on fixed ids, so a second run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Summit (#3949): read a start time typed into "Pack Size" ("11AM start" on 1 Jan). 1 row.
UPDATE "Source"
SET config = jsonb_set(jsonb_set(config, '{columns,startTime}', '5'), '{columnHeaders,startTime}', '["Pack Size"]')
             || '{"exportTabs": true}',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmlfxsxij000y4jm9yaowmilm' AND NOT config->'columns' ? 'startTime' AND NOT config ? 'exportTabs';

-- 1b. The 1 Jan run itself, in case no scrape lands before it. 11:00 in New York is 16:00 UTC. 1 row.
UPDATE "Event"
SET "startTime" = '11:00', "dateUtc" = '2027-01-01 16:00:00', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmw5057xo002h08jn46f1ww1d' AND "startTime" = '19:00' AND "dateUtc" = '2027-01-02 00:00:00';

-- 2. Stockholm (#3952): read Cost and Comment from the run pages. 1 row.
UPDATE "Source"
SET config = config || '{"readRunPages": true}', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmnev2zlf001zfjhnw7nybf5j' AND NOT config ? 'readRunPages';

-- 3. Hollyweird Page (#4018): read the on-after and the trail type a post states. 1 row.
UPDATE "Source"
SET config = config || $cfg${
      "onAfterPatterns": ["^On-After:[ \\t]*(.*)$"],
      "trailTypePatterns": ["^🏁[ \\t]*(A to [A-Z])\\b", "\\bTrail(?::| will be) (A-[A-Z])\\b"]
    }$cfg$::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmoxaqc4b000c5ehnj6pzpmv9' AND NOT config ? 'onAfterPatterns' AND NOT config ? 'trailTypePatterns';

-- 4. Kowloon (#4228): the retired weekly schedule's stand-in place, pin and text on four runs. The
--    sheet, the kennel's live source, names no place for them. 4 rows.
UPDATE "Event"
SET "locationName" = NULL, "locationCity" = NULL, latitude = NULL, longitude = NULL, description = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id IN ('cmpwnf2l7002h04jxq2lf0yu0', 'cmpwnf2mv002j04jx6ylr22kb', 'cmpwnf2o8002l04jx1i2sze57', 'cmpwnf2pn002n04jx8vu0xgz4')
  AND "locationName" = 'Kowloon, Hong Kong' AND description LIKE 'Weekly Monday evening trail.%';

-- 5. Kowloon (#4227): names from the retired schedule, and two holiday names the sheet has moved to
--    #2952 and #2959. Back to the default name the neighbouring runs have. 4 rows.
UPDATE "Event" e
SET title = 'Kowloon H3 Trail #' || e."runNumber", "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmpwnf2l7002h04jxq2lf0yu0', 2949, 'Kowloon H3 Weekly Run'),
  ('cmpwnf2mv002j04jx6ylr22kb', 2950, 'Family Run - The Third Day of Lunar New Year'),
  ('cmpwnf2o8002l04jx1i2sze57', 2951, 'Kowloon H3 Weekly Run'),
  ('cmpwnf2w3002x04jxtcwrjcwo', 2957, 'Family Run - Easter Mondy')
) AS v(id, number, title)
WHERE e.id = v.id AND e."runNumber" = v.number AND e.title = v.title;

-- 6. North Wilts (#3580): a note stored as the name of the 3 Jan run. The adapter now sends the note
--    as the description, but a scrape never takes a stored name away. 1 row.
UPDATE "Event"
SET title = 'North Wilts H3 Trail #2079', description = COALESCE(description, 'Food and Beers after the run'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmw4fi1m9001v08l293gu9cqo' AND title = 'Food and Beers after the run';

-- 7. The two past runs of the same issue: the run's name was stored as the place. The sheet no longer
--    lists them. 1 row each.
UPDATE "Event"
SET title = 'Xmas Jumper Run', "locationName" = 'Bath', "locationStreet" = NULL,
    description = 'Meet at Swindon station for 11:20 train', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmw4fi1dq001r08l2o4836hvm' AND "locationName" = 'Xmas Jumper Run' AND description IS NULL;

UPDATE "Event"
SET title = 'Boxing Day Run', "locationName" = 'The Brown Jack', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmw4fi1eo001t08l2ixvskb8n' AND "locationName" = 'Boxing Day Run' AND title = 'The Brown Jack';

-- 8. San Diego, 1 Jan (#4197): "Turkey Trail: 4 miles Eagle Trail: 5 miles". The adapter sends no
--    length, so a scrape keeps this. 1 row.
UPDATE "Event"
SET "trailLengthText" = 'Turkey 4 miles / Eagle 5 miles', "trailLengthMinMiles" = 4, "trailLengthMaxMiles" = 5,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmxnglq69000307jwf1cpsbw8' AND "trailLengthText" IS NULL;

-- 9. Brum and Black Country, 3 Jan (#3807): price and lengths from the Meetup post, which the adapter
--    doesn't read either. 1 row.
UPDATE "Event"
SET cost = '£5', "trailLengthText" = 'Run 10.69 km / walk 5.69 km', "trailLengthMinMiles" = 3.54, "trailLengthMaxMiles" = 6.64,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmxqbl5n7001q08lblh7ebg3w' AND cost IS NULL AND "trailLengthText" IS NULL;

-- 10. Hollyweird, 25 Dec (#4017), past: a call for hares stored behind the hare's name. 1 row.
UPDATE "Event"
SET "haresText" = 'Coming or Going?', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmuoeveyf003n04l35b13s24r' AND "haresText" LIKE 'COMING OR GOING? — WE NEED YOU!%';

COMMIT;
