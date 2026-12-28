-- Point Butterworth H3's existing events at the kennel's own Facebook page.
-- Refs #3469.
--
-- malaysiahash.com no longer exists. 20261227210000_wave1_calendar_settings moved the source, but merge keeps an
-- event's first link, so the events from before that still list the dead address under "Sources": 86 of them, 61 on
-- the site (12 upcoming) and 25 cancelled. The Facebook link that a scrape has added to some of them can stay: the
-- menu shows an address once.
--
-- DATA-ONLY. Guarded on the old address, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Event" e
SET "sourceUrl" = 'https://www.facebook.com/butterworth.hashhouseharriers', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId" AND k."kennelCode" = 'butterworth-h3'
  AND e."sourceUrl" = 'https://www.malaysiahash.com/#butterworth';

COMMIT;
