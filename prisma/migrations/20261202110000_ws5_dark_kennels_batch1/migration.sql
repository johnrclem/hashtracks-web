-- WS5 dark-kennel sweep, batch 1: stop 16 kennels and mark 20 listing-only.
-- Each row and its evidence: docs/ops/dark-kennels-2026-11.md (src/lib/scorecard/dark-kennels-2026-11.ts).
--
-- 1. STOPPED (15 dark kennels plus AUGH3, #3153). Each kennel gets the writes the admin
--    "Mark stopped" action makes (stopKennelFor in src/lib/kennel-confirmations.ts), which can't
--    run in a migration:
--      - one STOPPED KennelConfirmation, observed 2 Dec 2026, by the owner;
--      - its enabled STATIC_SCHEDULE sources that feed no other kennel are disabled;
--      - its active ScheduleRules are deactivated;
--      - both id lists are kept on the confirmation, so "Restart" on the admin page restores them;
--      - Kennel.stoppedAt is set the way refreshKennelEvidence derives it.
--    A kennel is skipped with a NOTICE if it is missing, already stopped, or has evidence dated
--    after 2 Dec 2026: its cached lastRunSeenAt, lastConfirmedAt or nextRunPostedAt, or any
--    non-cancelled event that is not schedule-only or manual.
--    Expected on prod: 16 confirmations, 1 source (AUGH3 Static Schedule) and 8 rules
--    (augh3 2, vth3 2, bdsmh3, hvh3-ny, nswhhh, slh3 1 each).
--
-- 2. LISTING-ONLY (20 kennels, none with a run ever seen). Kennel.listingOnly = true takes the
--    kennel out of the Hareline and the sitemap and lists it in Travel only under "Other kennels
--    near". No admin action sets it on an existing kennel. Their active ScheduleRules (9) are
--    deactivated too: a listing-only kennel has no schedule by design, and Travel projects runs
--    from active rules. The nightly evidence refresh clears listingOnly by itself once a real run
--    appears. A kennel is skipped with a NOTICE if it is missing, hidden, or has any non-cancelled
--    event that is not schedule-only or manual.
--    To revert a kennel: set listingOnly = false and reactivate its rule from this list:
--      dbh3 cmo38hvn6002rtwhnt5b26uzl, drh3-sd cmo38hy01005btwhnsjqccw7q,
--      goth3 cmo38hwcr003ktwhn1vgm1330, lh3-fl cmo38hvbu002ftwhntivd37mv,
--      lvh3 cmo38hwqe003ytwhnjgs9wcm5, nsah3 cmo38hvxe0033twhnkeh0h2n3,
--      rgh3 cmo38hx000049twhnpb59i0kh, tna-h3 cmo38hvp2002ttwhn9cb6zmq5,
--      top-end-h3 cmo38i0nh008ftwhnf60n5l9s.
--
-- Idempotent: a re-run skips every kennel already stopped or listing-only. On a database without
-- these kennels (fresh, CI) every row is skipped.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. STOPPED
DO $$
DECLARE
  v_owner    constant text := 'cmleicrt5000004lazq9u0bly';
  v_observed constant timestamp := '2026-12-02 12:00:00';
  v_next_day constant timestamp := '2026-12-03 00:00:00';
  v_now      constant timestamp := NOW() AT TIME ZONE 'UTC';
  r          record;
  v_kennel   text;
  v_latest   timestamp;
  v_sources  text[];
  v_rules    text[];
  v_done     int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE id = v_owner) THEN
    RAISE NOTICE 'owner % is not present; no kennel stopped', v_owner;
    RETURN;
  END IF;

  FOR r IN
    SELECT * FROM (VALUES
      ('nswhhh', 'Folded: its site said the last run was Mon 21 Sep 2026 (#2585); sources retired 6 Nov 2026; nswhhh.info no longer resolves.', 'https://github.com/johnrclem/hashtracks-web/issues/2585'),
      ('sch4bash', 'No run since 15 Aug 2020 in its HashStats archive, its only source (paused 25 Nov 2026).', NULL),
      ('bdsmh3', 'No run since 19 Dec 2022; its Meetup source listed nothing and was disabled 5 Nov 2026; Half-Mind: Dead.', 'https://www.meetup.com/BDSM-Hash-House-Harriers/'),
      ('nah3', 'NASS is under ''Dearly departed'' on hashnyc.com/kennels; last run NASS #303, 22 Feb 2026; Half-Mind: Dead. New Amsterdamn runs belong to nawwh3 (#3237).', 'https://hashnyc.com/kennels'),
      ('harriettes-nyc', 'Listed under ''Dearly departed'' on hashnyc.com/kennels; last run 1 Oct 2024.', 'https://hashnyc.com/kennels'),
      ('knick', 'Listed under ''Dearly departed'' on hashnyc.com/kennels; last run 27 Dec 2023.', 'https://hashnyc.com/kennels'),
      ('columbia', 'Listed under ''Dearly departed'' on hashnyc.com/kennels; last run 15 Feb 2023.', 'https://hashnyc.com/kennels'),
      ('dlh3', 'No run on the Chicagoland Hash Calendar since 23 Apr 2016.', NULL),
      ('2ch3', 'No run on the Chicagoland Hash Calendar since 22 Apr 2023.', NULL),
      ('lvh3-cin', 'No run since 25 Sep 2021: its Facebook Page lists no events, its Google Calendar was disabled 5 Nov 2026 and its HashStats archive is paused.', NULL),
      ('cbh3-cc', 'One run ever on the shared Corpus Christi calendar (29 May 2022) and none in the 4.5 years since.', NULL),
      ('hoth3-humpin', 'No Humpin'' run on the shared Heart of Texas calendar since 6 Oct 2021; the main HOT H3 kennel is unaffected.', NULL),
      ('vth3', 'Its own post (19 Jul 2026) announced an ''indefinite nap'' after Trail #100 (Sep 2026) as the kennel relocates; Half-Mind: Dead (6 Nov 2026).', 'https://www.vontramph3.com'),
      ('slh3', 'Its run list ends at #329, 8 Oct 2022; no run since.', 'https://www.londonhash.org/slah3/runlist/slash3list.html'),
      ('hvh3-ny', 'No run since 2 Nov 2024; its Meetup group, the only source, listed nothing and was disabled 5 Nov 2026.', 'https://www.meetup.com/Hudson-Valley-Hash-House-Harriers/'),
      ('augh3', 'No run ever seen; Half-Mind: Dead; its Facebook Page shows no dated posts or events (#3153). Stopping ends the static-schedule runs it projects.', 'https://github.com/johnrclem/hashtracks-web/issues/3153')
    ) AS t(code, note, url)
  LOOP
    SELECT id, GREATEST("lastRunSeenAt", "lastConfirmedAt", "nextRunPostedAt")
      INTO v_kennel, v_latest
      FROM "Kennel" WHERE "kennelCode" = r.code FOR UPDATE;
    IF v_kennel IS NULL THEN
      RAISE NOTICE 'skip %: not present', r.code;
      CONTINUE;
    END IF;
    IF EXISTS (
      SELECT 1 FROM "KennelConfirmation"
      WHERE "kennelId" = v_kennel AND kind = 'STOPPED' AND "revertedAt" IS NULL
    ) THEN
      RAISE NOTICE 'skip %: already stopped', r.code;
      CONTINUE;
    END IF;
    -- Two indexed lookups (primary kennel, then co-host rows) rather than one OR, which scans Event.
    IF v_latest::date > v_observed::date OR EXISTS (
      SELECT 1 FROM "Event" e
      WHERE e."kennelId" = v_kennel AND e.date >= v_next_day
        AND e.status <> 'CANCELLED' AND NOT e."isScheduleOnly" AND NOT e."isManualEntry"
    ) OR EXISTS (
      SELECT 1 FROM "EventKennel" ek JOIN "Event" e ON e.id = ek."eventId"
      WHERE ek."kennelId" = v_kennel AND e.date >= v_next_day
        AND e.status <> 'CANCELLED' AND NOT e."isScheduleOnly" AND NOT e."isManualEntry"
    ) THEN
      RAISE NOTICE 'skip %: evidence dated after 2 Dec 2026', r.code;
      CONTINUE;
    END IF;

    SELECT COALESCE(array_agg(s.id ORDER BY s.id), '{}') INTO v_sources
    FROM "Source" s
    WHERE s.type = 'STATIC_SCHEDULE' AND s.enabled
      AND EXISTS (SELECT 1 FROM "SourceKennel" sk WHERE sk."sourceId" = s.id AND sk."kennelId" = v_kennel)
      AND NOT EXISTS (SELECT 1 FROM "SourceKennel" sk WHERE sk."sourceId" = s.id AND sk."kennelId" <> v_kennel);
    SELECT COALESCE(array_agg(id ORDER BY id), '{}') INTO v_rules
    FROM "ScheduleRule" WHERE "kennelId" = v_kennel AND "isActive";

    UPDATE "Source" SET enabled = false, "updatedAt" = v_now WHERE id = ANY (v_sources);
    UPDATE "ScheduleRule" SET "isActive" = false, "updatedAt" = v_now WHERE id = ANY (v_rules);
    INSERT INTO "KennelConfirmation"
      (id, "kennelId", kind, via, "observedAt", note, url, "createdById", "disabledSourceIds", "deactivatedRuleIds", "createdAt")
    VALUES
      ('kc_ws5_b1_' || r.code, v_kennel, 'STOPPED', 'ADMIN', v_observed, r.note, r.url, v_owner, v_sources, v_rules, v_now);
    UPDATE "Kennel" SET "stoppedAt" = v_observed, "updatedAt" = v_now WHERE id = v_kennel;

    v_done := v_done + 1;
    RAISE NOTICE 'stopped %: % source(s) disabled, % rule(s) deactivated',
      r.code, cardinality(v_sources), cardinality(v_rules);
  END LOOP;
  RAISE NOTICE 'batch 1: % kennel(s) stopped', v_done;
END
$$;

-- 2. LISTING-ONLY
DO $$
DECLARE
  v_now    constant timestamp := NOW() AT TIME ZONE 'UTC';
  v_code   text;
  v_kennel text;
  v_hidden boolean;
  v_rules  int;
  v_done   int := 0;
BEGIN
  FOREACH v_code IN ARRAY ARRAY[
    'top-end-h3', 'dsh3-atl', 'rgh3', 'dbh3', 'mvh3-day', 'goth3', 'lvh3', 'tch3-fl', '413h3', 'tna-h3',
    'lh3-fl', 'lush', 'nsah3', 'delinquents-hhh', 'bikeh3-fra', 'dom-fra', 'shits-fra', 'ech3-fl', 'mwh3', 'drh3-sd'
  ]
  LOOP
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

    UPDATE "ScheduleRule" SET "isActive" = false, "updatedAt" = v_now
    WHERE "kennelId" = v_kennel AND "isActive";
    GET DIAGNOSTICS v_rules = ROW_COUNT;
    UPDATE "Kennel" SET "listingOnly" = true, "updatedAt" = v_now WHERE id = v_kennel;

    v_done := v_done + 1;
    RAISE NOTICE 'listing-only %: % rule(s) deactivated', v_code, v_rules;
  END LOOP;
  RAISE NOTICE 'batch 1: % kennel(s) marked listing-only', v_done;
END
$$;

COMMIT;
