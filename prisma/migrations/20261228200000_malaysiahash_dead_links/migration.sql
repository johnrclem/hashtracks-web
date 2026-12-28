-- malaysiahash.com is gone (#3469, Dec 2026). Its data now lives in the Genealogy of the Hash directory
-- (genealogy.gotothehash.net), where Ipoh, Kluang, KK and Kuching each have a page with their run day.
-- Same values as prisma/seed-data. The schedules don't change.
-- Every update is guarded on the old value, so a second run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. The four schedule sources: Ipoh, Kluang, KK, Kuching (4 rows). NULL text: the kennel has a Facebook page.
UPDATE "Source" s
SET url = v.new_url,
    config = jsonb_set(s.config, '{defaultDescription}', to_jsonb(replace(
      s.config->>'defaultDescription',
      'Check the malaysiahash.com directory for contact details.',
      COALESCE(v.text, 'Check the kennel''s Facebook page for trail details.')))),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('https://www.malaysiahash.com/#ipoh',
   'https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Ipoh+H3', NULL),
  ('https://www.malaysiahash.com/#kluang',
   'https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Kluang+H3', 'The kennel has a private Facebook group.'),
  ('https://www.malaysiahash.com/index.php?r=chapters&state=Sabah',
   'https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Kota+Kinabalu+H3', 'The schedule comes from the Genealogy of the Hash directory.'),
  ('https://www.malaysiahash.com/index.php?r=chapters&state=Sarawak',
   'https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Kuching+H3', NULL)
) AS v(old_url, new_url, text)
WHERE s.url = v.old_url;

-- 2. Their events: the link and text of the source, as a scrape writes them (228 rows, 57 per kennel).
-- Each of these kennels has one schedule source, and every one of these events had its old text.
UPDATE "Event" e
SET "sourceUrl" = s.url,
    description = s.config->>'defaultDescription',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
JOIN "Source" s ON s.type = 'STATIC_SCHEDULE' AND s.config->>'kennelTag' = k."kennelCode"
WHERE k.id = e."kennelId" AND e."sourceUrl" LIKE 'https://www.malaysiahash.com/%';

-- 3. Older Butterworth events, whose link is already fixed (61 rows). Some are from its Saturday schedule,
-- so only the last sentence changes.
UPDATE "Event" e
SET description = replace(e.description, 'Check the malaysiahash.com directory for contact details.',
      'Check the kennel''s Facebook page for trail details.'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId" AND k."kennelCode" = 'butterworth-h3'
  AND strpos(e.description, 'malaysiahash.com directory') > 0;

-- 4. What the five kennels' schedule rules cite, replaced ones included (6 rows)
UPDATE "ScheduleRule" r
SET "sourceReference" = s.url, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
JOIN "Source" s ON s.type = 'STATIC_SCHEDULE' AND s.config->>'kennelTag' = k."kennelCode"
WHERE k.id = r."kennelId" AND r."sourceReference" LIKE 'https://www.malaysiahash.com/%';

-- 5. Two kennel profiles: Ipoh's text, Kluang's logo, and the Facebook links the event text now names (2 rows)
UPDATE "Kennel"
SET description = replace(description, 'the malaysiahash.com directory is the most up-to-date public listing.', 'the kennel''s Facebook page has its news.'),
    "facebookUrl" = COALESCE("facebookUrl", 'https://www.facebook.com/profile.php?id=61579346970540'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ipoh-h3' AND strpos(description, 'malaysiahash.com directory') > 0;

UPDATE "Kennel"
SET "logoUrl" = 'https://genealogy.gotothehash.net/logos/17.jpg',
    "facebookUrl" = COALESCE("facebookUrl", 'https://www.facebook.com/groups/Kluangh3'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'kluang-h3' AND "logoUrl" = 'https://www.malaysiahash.com/logos/12.jpg';

COMMIT;
