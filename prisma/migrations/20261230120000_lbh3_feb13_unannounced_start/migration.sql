-- Clear the start location of Long Beach H3's 2027-02-13 event (cmwwe9x5s003m08l40fk6dbpp).
--
-- Its Hash Rego page says "Start Location TBA". The adapter took the only street address in the
-- page's description instead, which is where to mail payment, not where the event starts, and the
-- event page showed it as the venue with a map pin. The parser fix in this PR stops that; this
-- clears the stored values, which a scrape that returns no address would keep.
--
-- DATA-ONLY. Guarded on the id, on the name and street still being the same text, on that text
-- appearing in the Hash Rego description it was taken from, and on no admin edit, so a re-run or a
-- later correction changes nothing. RawEvents are not touched.
-- Expected: 1 Event updated.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Event" e
SET "locationName" = NULL,
    "locationStreet" = NULL,
    "locationCity" = NULL,
    "locationAddress" = NULL,
    latitude = NULL,
    longitude = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE e.id = 'cmwwe9x5s003m08l40fk6dbpp'
  AND e."locationStreet" IS NOT NULL
  AND e."locationName" = e."locationStreet"
  AND e."adminAuditLog" IS NULL
  AND EXISTS (
    SELECT 1
    FROM "RawEvent" r
    JOIN "Source" s ON s.id = r."sourceId" AND s.type = 'HASHREGO'
    WHERE r."eventId" = e.id
      AND strpos(r."rawData"->>'description', e."locationStreet") > 0
  );

COMMIT;
