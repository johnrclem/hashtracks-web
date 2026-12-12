-- Tidewater H3 moved its website from tidewaterh3.org to th3.org (the old domain
-- 301-redirects there). Point the source at the new address, and move the links on
-- current events with it: merge keeps an event's existing sourceUrl and files a
-- differing one as an extra EventLink, so changing only the source would give
-- every upcoming Tidewater event a second link to the same page.
-- "Current" means dated 2026-12-01 or later. Older runs are no longer scraped, so
-- they keep the old host, as do RawEvent rows (immutable).
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET "url" = 'https://th3.org/calendar',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "name" = 'Tidewater H3 Website Calendar'
  AND "type" = 'HTML_SCRAPER'
  AND "url" = 'https://tidewaterh3.org/calendar';

UPDATE "Event"
SET "sourceUrl" = REPLACE("sourceUrl", 'https://tidewaterh3.org/', 'https://th3.org/'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "sourceUrl" LIKE 'https://tidewaterh3.org/%'
  AND "date" >= '2026-12-01';

-- The same for those events' extra links. A link whose new address is already on
-- the event stays put: (eventId, url) is unique.
UPDATE "EventLink" l
SET "url" = REPLACE(l."url", 'https://tidewaterh3.org/', 'https://th3.org/')
FROM "Event" e
WHERE e."id" = l."eventId"
  AND e."date" >= '2026-12-01'
  AND l."url" LIKE 'https://tidewaterh3.org/%'
  AND NOT EXISTS (
    SELECT 1 FROM "EventLink" x
    WHERE x."eventId" = l."eventId"
      AND x."url" = REPLACE(l."url", 'https://tidewaterh3.org/', 'https://th3.org/')
  );

COMMIT;
