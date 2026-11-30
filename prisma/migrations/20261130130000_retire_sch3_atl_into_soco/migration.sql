-- Retire Southern Comfort H3 (sch3-atl) into SoCo (soco-h3). Refs #2516.
--
-- sch3-atl has never had a confirmed run: its 32 events are all STATIC_SCHEDULE
-- projections (93 RawEvents, all from "SCH3 Static Schedule"), with no attendance,
-- subscribers, hashers or misman requests. atlantahash.com lists one kennel, "SOCO,
-- Southern Comfort: one Friday a month, 7:00 PM", and soco-h3 already holds its 16
-- real runs. The admin "merge kennels" action can't do this: six sch3-atl dates equal
-- real soco-h3 runs, it would move the 26 phantom events across, and it deletes the
-- source kennel's aliases instead of moving them. `deleteKennel` can't either: it
-- leaves ScheduleRule rows (FK restrict) and would turn AuditSuppression rows into
-- global suppressions (FK set null).
--
-- In order:
--  1. Lock the kennel and its events, and refuse (roll back) if anything human-made or
--     foreign-sourced appeared since the dry run.
--  2. Hard-delete the events the way src/lib/delete-leaked-event.ts does (its TS can't
--     run in a migration): rows locked FOR UPDATE, children first, RawEvents hard-deleted.
--  3. Give soco-h3 the Southern Comfort names and move the Hash Rego link (account
--     "SoCoH3", whose display name is "Southern Comfort H3") and its discovery row to it.
--  4. Disable the "SCH3 Static Schedule" source and unlink it.
--  5. Fill soco-h3's Friday 7:00 PM schedule fields (only where they are empty).
--  6. Delete what still points at sch3-atl, then the kennel row.
--
-- Bare "SCH3" is deliberately NOT added to soco-h3: it stays an alias of Surf City
-- (sch3-ca), and once sch3-atl is gone it resolves to that kennel alone.
-- AuditLog / AuditIssue / AuditFindingDraft rows keep their history: their kennelCode
-- FK is ON DELETE SET NULL by design. PredictionSnapshot and KennelConfirmation rows
-- cascade with the kennel.
--
-- Idempotent: on a database without sch3-atl (fresh, or already retired) every
-- statement matches nothing. prisma/seed-data carries the same end state.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Lock, then guard. The kennel row lock stops a scrape inserting a new Event for it;
--    the Event row locks stop a merge linking a RawEvent past the provenance check.
DO $$
DECLARE
  v_kennel   text;
  v_blockers text;
BEGIN
  SELECT id INTO v_kennel FROM "Kennel" WHERE "kennelCode" = 'sch3-atl' FOR UPDATE;
  IF v_kennel IS NULL THEN
    RAISE NOTICE 'sch3-atl is not present; nothing to retire';
    RETURN;
  END IF;
  PERFORM 1 FROM "Event" WHERE "kennelId" = v_kennel FOR UPDATE;

  SELECT string_agg(c.name || '=' || c.n, ', ' ORDER BY c.name) INTO v_blockers
  FROM (
    SELECT 'Attendance' AS name, count(*) AS n
      FROM "Attendance" x JOIN "Event" e ON e.id = x."eventId" WHERE e."kennelId" = v_kennel
    UNION ALL SELECT 'KennelAttendance', count(*)
      FROM "KennelAttendance" x JOIN "Event" e ON e.id = x."eventId" WHERE e."kennelId" = v_kennel
    UNION ALL SELECT 'EventHare (user or misman)', count(*)
      FROM "EventHare" x JOIN "Event" e ON e.id = x."eventId"
      WHERE e."kennelId" = v_kennel AND (x."userId" IS NOT NULL OR x."sourceType" <> 'SCRAPED')
    UNION ALL SELECT 'RawEvent (not from SCH3 Static Schedule)', count(*)
      FROM "RawEvent" r JOIN "Event" e ON e.id = r."eventId" JOIN "Source" s ON s.id = r."sourceId"
      WHERE e."kennelId" = v_kennel AND s.name <> 'SCH3 Static Schedule'
    UNION ALL SELECT 'Event (series child on another kennel)', count(*)
      FROM "Event" c JOIN "Event" p ON p.id = c."parentEventId"
      WHERE p."kennelId" = v_kennel AND c."kennelId" <> v_kennel
    UNION ALL SELECT 'EventKennel (co-host on another kennel''s event)', count(*)
      FROM "EventKennel" x JOIN "Event" e ON e.id = x."eventId"
      WHERE x."kennelId" = v_kennel AND e."kennelId" <> v_kennel
    UNION ALL SELECT 'UserKennel', count(*) FROM "UserKennel" WHERE "kennelId" = v_kennel
    UNION ALL SELECT 'KennelHasher', count(*) FROM "KennelHasher" WHERE "kennelId" = v_kennel
    UNION ALL SELECT 'MismanRequest', count(*) FROM "MismanRequest" WHERE "kennelId" = v_kennel
    UNION ALL SELECT 'MismanInvite', count(*) FROM "MismanInvite" WHERE "kennelId" = v_kennel
    UNION ALL SELECT 'KennelConfirmation', count(*) FROM "KennelConfirmation" WHERE "kennelId" = v_kennel
    UNION ALL SELECT 'BackfillRun', count(*) FROM "BackfillRun" WHERE "kennelId" = v_kennel
    UNION ALL SELECT 'SourceProposal', count(*) FROM "SourceProposal" WHERE "kennelId" = v_kennel
  ) c
  WHERE c.n > 0;

  IF v_blockers IS NOT NULL THEN
    RAISE EXCEPTION 'Refusing to retire sch3-atl, it now has: %', v_blockers;
  END IF;
END
$$;

-- 2. Delete the schedule-projection events (32 events, 93 RawEvents, 12 EventLinks).
DELETE FROM "EventHare"
WHERE "eventId" IN (
  SELECT e.id FROM "Event" e JOIN "Kennel" k ON k.id = e."kennelId" WHERE k."kennelCode" = 'sch3-atl'
);

DELETE FROM "RawEvent"
WHERE "eventId" IN (
  SELECT e.id FROM "Event" e JOIN "Kennel" k ON k.id = e."kennelId" WHERE k."kennelCode" = 'sch3-atl'
);

DELETE FROM "EventLink"
WHERE "eventId" IN (
  SELECT e.id FROM "Event" e JOIN "Kennel" k ON k.id = e."kennelId" WHERE k."kennelCode" = 'sch3-atl'
);

DELETE FROM "EventKennel" x
USING "Kennel" k
WHERE x."kennelId" = k.id AND k."kennelCode" = 'sch3-atl';

DELETE FROM "Event" e
USING "Kennel" k
WHERE e."kennelId" = k.id AND k."kennelCode" = 'sch3-atl';

-- 3a. The Southern Comfort names, plus the Hash Rego account slug, become aliases of
--     soco-h3. None of these strings is held by any other kennel.
INSERT INTO "KennelAlias" (id, "kennelId", alias)
SELECT 'ka_retire_sch3_atl_' || t.n, k.id, t.alias
FROM (VALUES
  (1, 'Southern Comfort H3'),
  (2, 'Southern Comfort Hash'),
  (3, 'SCH3 ATL'),
  (4, 'SoCoH3')
) AS t(n, alias)
JOIN "Kennel" k ON k."kennelCode" = 'soco-h3'
ON CONFLICT DO NOTHING;

-- 3b. Move the Hash Rego link (account "SoCoH3"). Skipped if soco-h3 already has a
--     link on that source; the leftover link is removed in step 4.
UPDATE "SourceKennel" sk
SET "kennelId" = soco.id
FROM "Source" s, "Kennel" old, "Kennel" soco
WHERE s.type = 'HASHREGO'::"SourceType"
  AND sk."sourceId" = s.id
  AND sk."kennelId" = old.id
  AND old."kennelCode" = 'sch3-atl'
  AND soco."kennelCode" = 'soco-h3'
  AND NOT EXISTS (
    SELECT 1 FROM "SourceKennel" x WHERE x."sourceId" = sk."sourceId" AND x."kennelId" = soco.id
  );

-- 3c. The discovery row for that account follows the link. The dismissed "SCH3" row
--     (Siete Cerveza H3, a wrong fuzzy match) just loses its pointer.
UPDATE "KennelDiscovery" d
SET "matchedKennelId" = soco.id,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" old, "Kennel" soco
WHERE d."externalSource" = 'HASHREGO'
  AND d."externalSlug" = 'SoCoH3'
  AND d."matchedKennelId" = old.id
  AND old."kennelCode" = 'sch3-atl'
  AND soco."kennelCode" = 'soco-h3';

UPDATE "KennelDiscovery" d
SET "matchedKennelId" = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" old
WHERE d."matchedKennelId" = old.id
  AND old."kennelCode" = 'sch3-atl';

-- 4. Disable the static schedule source and drop every remaining source link.
UPDATE "Source"
SET enabled = false,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'SCH3 Static Schedule'
  AND type = 'STATIC_SCHEDULE'::"SourceType"
  AND enabled;

DELETE FROM "SourceKennel" sk
USING "Kennel" k
WHERE sk."kennelId" = k.id AND k."kennelCode" = 'sch3-atl';

-- 5. soco-h3 schedule: atlantahash.com/pages/soco.html says "One Friday a month,
--    7:00 PM". Fill only empty fields; scheduleNotes ("3rd Friday.") is left alone.
UPDATE "Kennel"
SET "scheduleDayOfWeek" = COALESCE(NULLIF(BTRIM("scheduleDayOfWeek"), ''), 'Friday'),
    "scheduleTime" = COALESCE(NULLIF(BTRIM("scheduleTime"), ''), '7:00 PM'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'soco-h3'
  AND (NULLIF(BTRIM("scheduleDayOfWeek"), '') IS NULL OR NULLIF(BTRIM("scheduleTime"), '') IS NULL);

-- 6. Everything else that points at sch3-atl, then the kennel itself.
DELETE FROM "ScheduleRule" x
USING "Kennel" k
WHERE x."kennelId" = k.id AND k."kennelCode" = 'sch3-atl';

DELETE FROM "RosterGroupKennel" x
USING "Kennel" k
WHERE x."kennelId" = k.id AND k."kennelCode" = 'sch3-atl';

-- Explicit, because the FK would set kennelCode NULL and make these GLOBAL suppressions.
DELETE FROM "AuditSuppression" WHERE "kennelCode" = 'sch3-atl';

DELETE FROM "PredictionSnapshot" x
USING "Kennel" k
WHERE x."kennelId" = k.id AND k."kennelCode" = 'sch3-atl';

DELETE FROM "KennelAlias" a
USING "Kennel" k
WHERE a."kennelId" = k.id AND k."kennelCode" = 'sch3-atl';

DELETE FROM "Kennel" WHERE "kennelCode" = 'sch3-atl';

-- Verify. Each assertion holds on every database, including one without either kennel.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Kennel" WHERE "kennelCode" = 'sch3-atl') THEN
    RAISE EXCEPTION 'sch3-atl is still present';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "AuditSuppression"
    WHERE id IN (
      'sup_2514_sch3_dead_source_url', 'sup_2513_sch3_stale_title',
      'sup_2515_sch3_coverage_gap', 'sup_2517_sch3_geodata'
    )
  ) THEN
    RAISE EXCEPTION 'a former sch3-atl audit suppression survived (it would be global)';
  END IF;
  IF EXISTS (SELECT 1 FROM "Kennel" WHERE "kennelCode" = 'soco-h3') AND (
    SELECT count(*) FROM "KennelAlias" a JOIN "Kennel" k ON k.id = a."kennelId"
    WHERE k."kennelCode" = 'soco-h3'
      AND a.alias IN ('Southern Comfort H3', 'Southern Comfort Hash', 'SCH3 ATL', 'SoCoH3')
  ) <> 4 THEN
    RAISE EXCEPTION 'soco-h3 is missing a Southern Comfort alias';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "SourceKennel" sk
    JOIN "Source" s ON s.id = sk."sourceId"
    JOIN "Kennel" k ON k.id = sk."kennelId"
    WHERE s.type = 'HASHREGO'::"SourceType" AND sk."externalSlug" = 'SoCoH3' AND k."kennelCode" <> 'soco-h3'
  ) THEN
    RAISE EXCEPTION 'the SoCoH3 Hash Rego link is not on soco-h3';
  END IF;
END
$$;

COMMIT;
