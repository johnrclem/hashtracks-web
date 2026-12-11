-- Fold NYCH3's copy of the 2026-11-14 Friendsgiving trail into NAWW's, and list NYCH3 as co-host.
-- Refs #3237.
--
-- The HashNYC feed titles this run "New Amsterdamn #395: Friendsgiving 2026!". Before #3464 the
-- "New Amsterdamn" label matched no pattern, so the feed filed it under the default kennel, nych3,
-- next to the NYCH3 copy Hash Rego created ("NYCH3 Friendsgiving 2026"). #3464 added a
-- `^New Amsterdamn\b` -> nawwh3 pattern, and the next scrape re-confirmed NAWW's cancelled copy of
-- the day. Since then the same trail shows as two live runs, one on each kennel page.
--
-- Fix: keep NAWW's copy (the feed's own label and run number), add NYCH3 to it as a secondary
-- kennel (Hash Rego lists the run under NYCH3, so it stays on that page too, as one card), move the
-- Hash Rego link across, and delete NYCH3's copy. Its RawEvents are detached with
-- `processed = true`, not false, which would re-queue them and re-create the row. Hash Rego only
-- looks back 7 days, so it won't list this run again; the feed now files it under nawwh3.
--
-- The block skips with a NOTICE (never an error) unless NAWW's copy is live, and NYCH3's copy is a
-- non-manual row with no attendance, check-ins, hare links or admin history, fed only by the
-- HashNYC feed and Hash Rego. Re-running matches nothing and changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
  v_nych3  text;
  v_nawwh3 text;
  v_keep   text;
  v_dup    text;
BEGIN
  SELECT id INTO v_nych3  FROM "Kennel" WHERE "kennelCode" = 'nych3';
  SELECT id INTO v_nawwh3 FROM "Kennel" WHERE "kennelCode" = 'nawwh3';
  IF v_nych3 IS NULL OR v_nawwh3 IS NULL THEN
    RAISE NOTICE 'nych3/nawwh3 missing (pre-seed or shadow DB): skipping the Friendsgiving fold';
    RETURN;
  END IF;

  SELECT id INTO v_keep
  FROM "Event"
  WHERE "kennelId" = v_nawwh3 AND date = TIMESTAMP '2026-11-14 12:00:00' AND "runNumber" = 395
    AND status = 'CONFIRMED' AND NOT "isManualEntry"
  ORDER BY id
  LIMIT 1;

  SELECT e.id INTO v_dup
  FROM "Event" e
  WHERE e."kennelId" = v_nych3 AND e.date = TIMESTAMP '2026-11-14 12:00:00' AND e."runNumber" = 395
    AND NOT e."isManualEntry" AND e."adminAuditLog" IS NULL
    AND NOT EXISTS (SELECT 1 FROM "Attendance" a        WHERE a."eventId"  = e.id)  -- NOSONAR plsql:S1138
    AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = e.id)  -- NOSONAR plsql:S1138
    AND NOT EXISTS (SELECT 1 FROM "EventHare" h         WHERE h."eventId"  = e.id)  -- NOSONAR plsql:S1138
    AND NOT EXISTS (                                                                -- NOSONAR plsql:S1138
      SELECT 1 FROM "RawEvent" r JOIN "Source" s ON s.id = r."sourceId"
      WHERE r."eventId" = e.id AND s.name NOT IN ('HashNYC Website', 'Hash Rego')
    );

  IF v_keep IS NULL OR v_dup IS NULL THEN
    RAISE NOTICE 'NAWW copy not live, or NYCH3 copy absent / manual / carrying user data: skipping the Friendsgiving fold';
    RETURN;
  END IF;

  -- NYCH3 co-hosts the kept run.
  INSERT INTO "EventKennel" ("eventId", "kennelId", "isPrimary")
  VALUES (v_keep, v_nych3, false)
  ON CONFLICT ("eventId", "kennelId") DO NOTHING;

  -- Move the Hash Rego link (and any other) unless the kept run already has that URL.
  UPDATE "EventLink" l
  SET "eventId" = v_keep
  WHERE l."eventId" = v_dup
    AND NOT EXISTS (SELECT 1 FROM "EventLink" k WHERE k."eventId" = v_keep AND k.url = l.url);  -- NOSONAR plsql:S1138

  UPDATE "RawEvent" SET "eventId" = NULL, processed = true WHERE "eventId" = v_dup;
  UPDATE "Event" SET "parentEventId" = NULL WHERE "parentEventId" = v_dup;
  DELETE FROM "EventLink"   WHERE "eventId" = v_dup;
  DELETE FROM "EventKennel" WHERE "eventId" = v_dup;
  DELETE FROM "Event"       WHERE id = v_dup;

  RAISE NOTICE 'Folded NYCH3 Friendsgiving copy % into NAWW run %', v_dup, v_keep;
END $$;

-- Recompute the cached lastEventDate of both kennels. Mirrors backfillLastEventDates() in
-- src/pipeline/backfill-last-event.ts (primary and co-host attachments, the three display filters),
-- so the daily audit agrees. It runs whether or not the fold above went ahead, and is idempotent:
-- it writes only a value that differs from the recomputed one. A 2026-11-14 run is older than both
-- kennels' latest, so it is expected to change nothing.
UPDATE "Kennel" k
SET "lastEventDate" = sub."maxDate",
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (
  SELECT k2.id AS "kennelId", attachment_maxes."maxDate"
  FROM "Kennel" k2
  LEFT JOIN (
    SELECT "kennelId", MAX(date) AS "maxDate"
    FROM (
      SELECT e."kennelId", e.date
      FROM "Event" e
      WHERE e.status != 'CANCELLED' AND e."isManualEntry" != true AND e."isCanonical" = true
      UNION ALL
      SELECT ek."kennelId", e.date
      FROM "EventKennel" ek
      JOIN "Event" e ON e.id = ek."eventId"
      WHERE e.status != 'CANCELLED' AND e."isManualEntry" != true AND e."isCanonical" = true
    ) attachments
    GROUP BY "kennelId"
  ) attachment_maxes ON attachment_maxes."kennelId" = k2.id
  WHERE k2."kennelCode" IN ('nych3', 'nawwh3')
) sub
WHERE k.id = sub."kennelId"
  AND k."lastEventDate" IS DISTINCT FROM sub."maxDate";

COMMIT;
