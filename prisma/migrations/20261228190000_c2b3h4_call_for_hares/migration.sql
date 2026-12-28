-- C2B3H4's open dates say "Interested in haring a future ballbuster/running?". The Chicagoland calendar's
-- proseHarePatterns read that as a hare named "Interested in", so 11 dates nobody has signed up for also
-- looked like posted runs. Same value as prisma/seed-data/sources.ts.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. A call for hares names nobody (1 row). Guarded on the old value.
UPDATE "Source"
SET config = jsonb_set(config, '{proseHarePatterns}', '["^(?!(?:The|Our|Your|My|These|Those|All|Any|Anyone|No|Need|Want|Interested|Looking|Willing|Would|If|Contact|Ask|Meet|Thank|Join|Who|More|Virgin|Moonies)\\b|[^\\n]{0,40}\\b(?:our|the|virgin) hares?\\b)([A-Z][\\w''’ -]{0,30}?)(?: sa(?:ve|y)s the day and)?(?: is| are)?(?: [Ww]ill)?(?: be)?(?: set)?(?: to)? har(?:es?|ing)\\b"]'::jsonb),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmlrffh64004hucm9uji4yzl8'
  AND config->'proseHarePatterns' = '["^(?!(?:The|Our|Your|My|These|Those|All|Any|No|Need|Want|Contact|Ask|Meet|Thank|Join|Who|More|Virgin|Moonies)\\b|[^\\n]{0,40}\\b(?:our|the|virgin) hares?\\b)([A-Z][\\w''’ -]{0,30}?)(?: sa(?:ve|y)s the day and)?(?: is| are)?(?: [Ww]ill)?(?: be)?(?: set)?(?: to)? har(?:es?|ing)\\b"]'::jsonb;

-- 2. Take the misread name off (11 rows). A scrape keeps it, because the entry's text still has the words.
UPDATE "Event" e
SET "haresText" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId" AND k."kennelCode" = 'c2b3h4'
  AND e."haresText" = 'Interested in';

COMMIT;
