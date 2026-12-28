-- malaysiahash.com is gone (#3469, Dec 2026). Its data now lives in the Genealogy of the Hash directory
-- (genealogy.gotothehash.net), where Ipoh, Kluang, KK and Kuching each have a page with their run day.
-- Same values as prisma/seed-data. The schedules don't change.
-- Every update is guarded on the old value, so a second run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. The four schedule sources (4 rows)
UPDATE "Source" s
SET url = v.new_url,
    config = jsonb_set(s.config, '{defaultDescription}',
      to_jsonb(replace(s.config->>'defaultDescription', 'Check the malaysiahash.com directory for contact details.', v.text))),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('ipoh-h3', 'https://www.malaysiahash.com/#ipoh',
   'https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Ipoh+H3', 'Check the kennel''s Facebook page for trail details.'),
  ('kluang-h3', 'https://www.malaysiahash.com/#kluang',
   'https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Kluang+H3', 'Check the kennel''s Facebook group for trail details.'),
  ('kk-h3', 'https://www.malaysiahash.com/index.php?r=chapters&state=Sabah',
   'https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Kota+Kinabalu+H3', 'The schedule comes from the Genealogy of the Hash directory.'),
  ('kuching-h3', 'https://www.malaysiahash.com/index.php?r=chapters&state=Sarawak',
   'https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Kuching+H3', 'Check the kennel''s Facebook page for trail details.')
) AS v(code, old_url, new_url, text)
WHERE s.type = 'STATIC_SCHEDULE' AND s.config->>'kennelTag' = v.code AND s.url = v.old_url;

-- 2. Their events, and the text of older Butterworth ones, whose link is already fixed (228 + 61 rows)
UPDATE "Event" e
SET "sourceUrl" = CASE WHEN e."sourceUrl" LIKE 'https://www.malaysiahash.com/%' THEN v.new_url ELSE e."sourceUrl" END,
    description = replace(e.description, 'Check the malaysiahash.com directory for contact details.', v.text),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
JOIN (VALUES
  ('ipoh-h3', 'https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Ipoh+H3', 'Check the kennel''s Facebook page for trail details.'),
  ('kluang-h3', 'https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Kluang+H3', 'Check the kennel''s Facebook group for trail details.'),
  ('kk-h3', 'https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Kota+Kinabalu+H3', 'The schedule comes from the Genealogy of the Hash directory.'),
  ('kuching-h3', 'https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Kuching+H3', 'Check the kennel''s Facebook page for trail details.'),
  ('butterworth-h3', 'https://www.facebook.com/butterworth.hashhouseharriers', 'Check the kennel''s Facebook page for trail details.')
) AS v(code, new_url, text) ON v.code = k."kennelCode"
WHERE k.id = e."kennelId"
  AND (e."sourceUrl" LIKE 'https://www.malaysiahash.com/%' OR e.description LIKE '%malaysiahash.com directory%');

-- 3. What the schedule rules cite, replaced ones included (6 rows)
UPDATE "ScheduleRule" r
SET "sourceReference" = v.new_url, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
JOIN (VALUES
  ('ipoh-h3', 'https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Ipoh+H3'),
  ('kluang-h3', 'https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Kluang+H3'),
  ('kk-h3', 'https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Kota+Kinabalu+H3'),
  ('kuching-h3', 'https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Kuching+H3'),
  ('butterworth-h3', 'https://www.facebook.com/butterworth.hashhouseharriers')
) AS v(code, new_url) ON v.code = k."kennelCode"
WHERE k.id = r."kennelId" AND r."sourceReference" LIKE 'https://www.malaysiahash.com/%';

-- 4. Two kennel profiles: Ipoh's text, Kluang's logo, and the Facebook links the event text now names (2 rows)
UPDATE "Kennel"
SET description = replace(description, 'the malaysiahash.com directory is the most up-to-date public listing.', 'the kennel''s Facebook page has its news.'),
    "facebookUrl" = COALESCE("facebookUrl", 'https://www.facebook.com/profile.php?id=61579346970540'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ipoh-h3' AND description LIKE '%malaysiahash.com directory%';

UPDATE "Kennel"
SET "logoUrl" = 'https://genealogy.gotothehash.net/logos/17.jpg',
    "facebookUrl" = COALESCE("facebookUrl", 'https://www.facebook.com/groups/Kluangh3'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'kluang-h3' AND "logoUrl" = 'https://www.malaysiahash.com/logos/12.jpg';

COMMIT;
