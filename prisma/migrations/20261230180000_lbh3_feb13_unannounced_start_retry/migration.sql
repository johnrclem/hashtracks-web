-- Retry of 20261230120000_lbh3_feb13_unannounced_start, which matched no row.
-- That one required "locationStreet" to hold the text, but the event stores it in
-- "locationName" and "locationAddress" with "locationStreet" NULL. Same event, same
-- intent: Long Beach H3's Feb 13 start is unannounced, and the location shown is the
-- payment mailing address from the Hash Rego description, not where the event starts.
--
-- DATA-ONLY. Guarded on the id, on name and address still being the same text, on that
-- text appearing in the Hash Rego description it was taken from, and on no admin edit,
-- so a re-run or a later correction changes nothing. RawEvents are not touched.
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
  AND e."locationAddress" IS NOT NULL
  AND e."locationName" = e."locationAddress"
  AND e."adminAuditLog" IS NULL
  AND EXISTS (
    SELECT 1
    FROM "RawEvent" r
    JOIN "Source" s ON s.id = r."sourceId" AND s.type = 'HASHREGO'
    WHERE r."eventId" = e.id
      AND strpos(r."rawData"->>'description', e."locationAddress") > 0
  );

COMMIT;
