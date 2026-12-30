-- Three kennels whose only source is a Facebook group that can't be opened: stop projecting their
-- schedule runs and mark them listing-only, on the owner's decision of 30 Dec 2026.
--   cvh3     Chattahoochee Valley H3, Columbus GA (#3566)
--   budh3    Beaufort Ugly Dog H3, Beaufort SC (#3257)
--   fch3-hk  Free China H3, Hong Kong (#3798)
-- No run of theirs has ever been seen; every event they hold was projected by their static schedule.
--
-- For each kennel this:
--   - disables its enabled STATIC_SCHEDULE sources that feed no other kennel, so nothing is
--     projected any more (the seed sets `enabled: false` on the same three sources);
--   - deactivates its active ScheduleRules, which Travel projects runs from (the schedule-rule
--     backfill skips listing-only kennels, so it won't turn them back on);
--   - cancels its upcoming schedule-only runs that nobody has checked in to, been listed as hare
--     on or logged, and that no other kennel co-hosts. That is what reconcile does to a sole-source
--     run its source stops reporting; the cancellation carries no admin lock, so a re-enabled
--     source brings the runs back on its next scrape;
--   - sets Kennel.listingOnly = true: the kennel leaves the Hareline and the sitemap and is listed
--     in Travel under "Other kennels near". The nightly evidence refresh clears it by itself once a
--     real run appears.
-- A kennel is skipped with a NOTICE if it is missing, already listing-only, hidden, or has any
-- non-cancelled event that is not schedule-only or manual.
--
-- To revert a kennel: set listingOnly = false and re-enable its "<NAME> Static Schedule" source
-- (and drop `enabled: false` from the seed). The next scrape projects its runs again and the
-- schedule-rule backfill reactivates its rule.
--
-- Idempotent: a re-run skips every kennel already listing-only. On a database without these
-- kennels (fresh, CI) every row is skipped.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
  v_now       constant timestamp := NOW() AT TIME ZONE 'UTC';
  v_today     constant date := (NOW() AT TIME ZONE 'UTC')::date;
  v_code      text;
  v_kennel    text;
  v_hidden    boolean;
  v_sources   text[];
  v_rules     int;
  v_cancelled int;
  v_done      int := 0;
BEGIN
  FOREACH v_code IN ARRAY ARRAY['cvh3', 'budh3', 'fch3-hk']
  LOOP
    v_kennel := NULL;
    SELECT id, "isHidden" INTO v_kennel, v_hidden
      FROM "Kennel" WHERE "kennelCode" = v_code AND NOT "listingOnly" FOR UPDATE;
    IF v_kennel IS NULL THEN
      RAISE NOTICE 'skip %: not present or already listing-only', v_code;
      CONTINUE;
    END IF;
    IF v_hidden THEN
      RAISE NOTICE 'skip %: hidden', v_code;
      CONTINUE;
    END IF;
    -- Two indexed lookups (primary kennel, then co-host rows) rather than one OR, which scans Event.
    IF EXISTS (
      SELECT 1 FROM "Event" e
      WHERE e."kennelId" = v_kennel
        AND e.status <> 'CANCELLED' AND NOT e."isScheduleOnly" AND NOT e."isManualEntry"
    ) OR EXISTS (
      SELECT 1 FROM "EventKennel" ek JOIN "Event" e ON e.id = ek."eventId"
      WHERE ek."kennelId" = v_kennel
        AND e.status <> 'CANCELLED' AND NOT e."isScheduleOnly" AND NOT e."isManualEntry"
    ) THEN
      RAISE NOTICE 'skip %: has a run', v_code;
      CONTINUE;
    END IF;

    SELECT COALESCE(array_agg(s.id ORDER BY s.id), '{}') INTO v_sources
    FROM "Source" s
    WHERE s.type = 'STATIC_SCHEDULE' AND s.enabled
      AND EXISTS (SELECT 1 FROM "SourceKennel" sk WHERE sk."sourceId" = s.id AND sk."kennelId" = v_kennel)
      AND NOT EXISTS (SELECT 1 FROM "SourceKennel" sk WHERE sk."sourceId" = s.id AND sk."kennelId" <> v_kennel);
    UPDATE "Source" SET enabled = false, "updatedAt" = v_now WHERE id = ANY (v_sources);

    UPDATE "ScheduleRule" SET "isActive" = false, "updatedAt" = v_now
    WHERE "kennelId" = v_kennel AND "isActive";
    GET DIAGNOSTICS v_rules = ROW_COUNT;

    -- Event.date is stored at UTC noon, so the cast keeps today's run in the set to cancel.
    UPDATE "Event" e SET status = 'CANCELLED', "updatedAt" = v_now
    WHERE e."kennelId" = v_kennel AND e."isScheduleOnly" AND NOT e."isManualEntry"
      AND e.status <> 'CANCELLED' AND e.date::date >= v_today
      AND NOT EXISTS (SELECT 1 FROM "EventKennel" ek WHERE ek."eventId" = e.id AND ek."kennelId" <> v_kennel)
      AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
      AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = e.id)
      AND NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = e.id);
    GET DIAGNOSTICS v_cancelled = ROW_COUNT;

    UPDATE "Kennel" SET "listingOnly" = true, "updatedAt" = v_now WHERE id = v_kennel;

    v_done := v_done + 1;
    RAISE NOTICE 'listing-only %: % source(s) disabled, % rule(s) deactivated, % upcoming run(s) cancelled',
      v_code, cardinality(v_sources), v_rules, v_cancelled;
  END LOOP;
  RAISE NOTICE '% kennel(s) marked listing-only', v_done;
END
$$;

COMMIT;
