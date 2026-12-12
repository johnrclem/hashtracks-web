-- Tidewater H3's website moved from tidewaterh3.org to th3.org (the old domain
-- 301-redirects there). 20261211150000_tidewater_th3_domain moved the source and the
-- links on events dated 2026-12-01 or later; this moves what it left behind, so a
-- lapsed old domain breaks nothing:
--   * the website and logo of the six Tidewater kennels (the logos are now served from
--     public/kennel-logos/, byte-identical to the th3.org files);
--   * Event.sourceUrl and EventLink.url on events dated before 2026-12-01;
--   * the label of the extra links on th3.org, which getLabelForUrl() stored as the
--     host ("tidewaterh3.org") and the event page shows verbatim. That includes the
--     three links the earlier migration moved without relabelling.
-- RawEvent rows (immutable) and the audit / scrape-log history keep the old host.
-- Every statement is guarded on the value it replaces, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Website and logo are guarded separately, so an admin edit to one doesn't block the other.
UPDATE "Kennel"
SET "website" = 'https://th3.org/',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" IN ('twh3', 't3h3-va', 'hoboh3', 'vbfmh3', 'mosh3', 'tkdh3')
  AND "website" = 'https://tidewaterh3.org/';

UPDATE "Kennel" k
SET "logoUrl" = v."newUrl",
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('twh3',    'https://tidewaterh3.org/assets/images/kennels/th3.png',    '/kennel-logos/twh3.png'),
  ('t3h3-va', 'https://tidewaterh3.org/assets/images/kennels/t3h3.png',   '/kennel-logos/t3h3-va.png'),
  ('hoboh3',  'https://tidewaterh3.org/assets/images/kennels/hobo.png',   '/kennel-logos/hoboh3.png'),
  ('vbfmh3',  'https://tidewaterh3.org/assets/images/kennels/vbfmh3.png', '/kennel-logos/vbfmh3.png'),
  ('mosh3',   'https://tidewaterh3.org/assets/images/kennels/MoSH3.png',  '/kennel-logos/mosh3.png'),
  ('tkdh3',   'https://tidewaterh3.org/assets/images/kennels/kdh3.png',   '/kennel-logos/tkdh3.png')
) AS v("kennelCode", "oldUrl", "newUrl")
WHERE k."kennelCode" = v."kennelCode"
  AND k."logoUrl" = v."oldUrl";

-- The 2026-12-01 cut-off below is deliberate: it is the exact complement of the earlier
-- migration's, so together they cover every Tidewater event.
UPDATE "Event"
SET "sourceUrl" = REPLACE("sourceUrl", 'https://tidewaterh3.org/', 'https://th3.org/'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "sourceUrl" LIKE 'https://tidewaterh3.org/%'
  AND "date" < '2026-12-01';

-- An extra link whose th3.org address is already on the event stays put:
-- (eventId, url) is unique.
UPDATE "EventLink" l
SET "url" = REPLACE(l."url", 'https://tidewaterh3.org/', 'https://th3.org/')
FROM "Event" e
WHERE e."id" = l."eventId"
  AND e."date" < '2026-12-01'
  AND l."url" LIKE 'https://tidewaterh3.org/%'
  AND NOT EXISTS (
    SELECT 1 FROM "EventLink" x
    WHERE x."eventId" = l."eventId"
      AND x."url" = REPLACE(l."url", 'https://tidewaterh3.org/', 'https://th3.org/')
  );

-- After the url move: a label names the host of its link, and only links now on
-- th3.org change, so a link left on the old host keeps its old label.
UPDATE "EventLink"
SET "label" = 'th3.org'
WHERE "label" = 'tidewaterh3.org'
  AND "url" LIKE 'https://th3.org/%';

COMMIT;
