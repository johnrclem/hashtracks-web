-- WS2 feed fixes: four source configs, then the stored rows those configs (and the adapter PRs) can't
-- repair on their own. Refs #3237 #3213 #3184 #3324 #3346 #3277 #3325 #3342 #3090 #3180 #3449.
--
-- Why rows need repairing here: merge lets a lower-trust source fill only empty fields, and no
-- scrape revisits runs that have left a source's fetch window. So a fixed adapter or config
-- doesn't reach a row that a higher-trust source owns, or a run that is already past.
--
-- Every statement is guarded on the value it replaces, so a re-run, or a row an admin has edited
-- since, changes nothing. The re-homing block skips with a NOTICE (never an error) whenever a
-- copy it would delete carries attendance or an admin cancellation.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Source configs (prisma/seed-data/sources.ts carries the same values). Each array key is
--    replaced only while it still holds the value main's seed gave it.

-- #3237: the feed now titles NAWW's runs "New Amsterdamn #NNN"; "^New Amsterdam\b" can't match the
-- trailing "n", so they fell through to the default kennel, nych3. #3184: special events carry
-- "Fees: members $X / non-members $Y" instead of a "Hash Cash:" line.
UPDATE "Source"
SET config = config || jsonb_build_object(
      'kennelPatterns', '[["^Knickerbocker\\b|^Knick\\b", "knick"], ["^Queens Black Knights\\b|^QBK\\b", "qbk"], ["^New Amsterdamn\\b", "nawwh3"], ["^NAWW(?:H3)?\\b", "nawwh3"], ["^New Amsterdam\\b|^NAH3\\b|^NASS\\b", "nah3"], ["^Long Island(?:\\s+Lunatics)?\\b|^LIL\\b", "lil"], ["^Staten Island\\b|^SI\\b", "si"], ["^Drinking Practice\\b", "drinking-practice-nyc"], ["^Brooklyn(?:\\s+H3)?\\b|^BrH3\\b|^BKH3\\b", "brh3"], ["^Harriettes\\b", "harriettes-nyc"], ["^Columbia\\b", "columbia"], ["^GGFM\\b", "ggfm"], ["^Queens\\b", "queens-h3"], ["^NYC(?:H3)?\\b", "nych3"]]'::jsonb,
      'costPatterns', '["(?:^|\\n)\\s*Hash\\s*Cash:\\s*([^\\n]+)", "Fees:\\s*(members \\$[\\d.]+\\s*/\\s*non-members \\$[\\d.]+)"]'::jsonb),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'HashNYC Website' AND type = 'ICAL_FEED'::"SourceType"
  AND config -> 'kennelPatterns' = '[["^Knickerbocker\\b|^Knick\\b", "knick"], ["^Queens Black Knights\\b|^QBK\\b", "qbk"], ["^NAWW(?:H3)?\\b", "nawwh3"], ["^New Amsterdam\\b|^NAH3\\b|^NASS\\b", "nah3"], ["^Long Island(?:\\s+Lunatics)?\\b|^LIL\\b", "lil"], ["^Staten Island\\b|^SI\\b", "si"], ["^Drinking Practice\\b", "drinking-practice-nyc"], ["^Brooklyn(?:\\s+H3)?\\b|^BrH3\\b|^BKH3\\b", "brh3"], ["^Harriettes\\b", "harriettes-nyc"], ["^Columbia\\b", "columbia"], ["^GGFM\\b", "ggfm"], ["^Queens\\b", "queens-h3"], ["^NYC(?:H3)?\\b", "nych3"]]'::jsonb
  AND config -> 'costPatterns' IS NULL;

-- #3213: "TMFMH3 Trail 303: The Haunting of Belle Isle" matched BIBH3's "Belle Isle" first. A
-- leading TMFMH3 prefix now wins.
UPDATE "Source"
SET config = config || jsonb_build_object(
      'kennelPatterns', '[["^(?:TMFMH3|TMFM|TFMH3?)\\b", "tmfmh3"], ["\\b(?:BIBH3|BIB|Belle Isle)\\b", "bibh3"], ["\\b(?:TMFMH3|TMFM|TFMH3?|Titanic)\\b", "tmfmh3"], ["\\bChain Gang\\b", "chain-gang-hhh"]]'::jsonb),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Richmond H3 Meetup' AND type = 'MEETUP'::"SourceType"
  AND config -> 'kennelPatterns' = '[["\\b(?:BIBH3|BIB|Belle Isle)\\b", "bibh3"], ["\\b(?:TMFMH3|TMFM|TFMH3?|Titanic)\\b", "tmfmh3"], ["\\bChain Gang\\b", "chain-gang-hhh"]]'::jsonb;

-- #3346: the feed sets LOCATION:TN until the real venue is published. The omit clears the stored
-- "TN" on the next scrape (the adapter then emits an explicit null).
UPDATE "Source"
SET config = config || '{"locationOmitIfMatches": ["^TN$"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Choo-Choo H3 iCal Feed' AND type = 'ICAL_FEED'::"SourceType"
  AND config -> 'locationOmitIfMatches' IS NULL;

-- #3324: "Hares – Dickoupage, …" uses a dash, and #349 ran its label into its neighbours
-- ("…200 on outHares: haystack, … muffin manTheme: …").
UPDATE "Source"
SET config = config || jsonb_build_object(
      'harePatterns', '["(?:^|\\n)[^\\n\\w]{0,8}Hares?\\s*[:~–—]\\s*([^\\n]+)", "\\bout\\s*Hares?\\s*:\\s*([^\\n]+?)(?=\\s*Theme:|$)"]'::jsonb),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Charm City H3 iCal Feed' AND type = 'ICAL_FEED'::"SourceType"
  AND config -> 'harePatterns' = '["(?:^|\\n)[^\\n\\w]{0,8}Hares?\\s*[:~]\\s*([^\\n]+)"]'::jsonb;

-- 2. Re-home runs filed under the wrong kennel (#3237, #3213), by provenance and run number rather
--    than by id: the feed moved NAWW #397-#407 a week later after 2026-12-08, so prod's rows may sit
--    on different dates than a copy shows.
--
--    For each misfiled row c and its target kennel T:
--    * T has no run that day: move c to T (Event.kennelId and its primary EventKennel row).
--    * T already lists the run (live), or both copies are cancelled, or c is a cancelled copy left
--      behind when the feed moved the run's date: c is a duplicate. Detach its RawEvents with
--      processed = true (false would re-queue them and re-create the row) and delete it.
--    * c is live and T's copy that day is cancelled (left by reconcile when the routing changed):
--      delete T's cancelled copy the same way, then move c.
--    A copy carrying attendance, check-ins or an admin cancellation is never deleted: that case
--    skips with a NOTICE.
DO $$
DECLARE
  c          record;
  v_twin     record;
  v_moved    int := 0;
  v_deleted  int := 0;
  v_skipped  int := 0;
  v_victim   text;
BEGIN
  FOR c IN
    -- NAWW runs ("New Amsterdamn #NNN") the HashNYC feed filed under nych3. NYCH3's own runs are
    -- numbered 2,000+, so a 390-499 run number since October 2026 is a NAWW run.
    SELECT e.id, e.date, e."runNumber", e.status::text AS status, e."kennelId" AS from_kennel, t.id AS target
    FROM "Event" e
    JOIN "Kennel" f ON f.id = e."kennelId" AND f."kennelCode" = 'nych3'
    JOIN "Kennel" t ON t."kennelCode" = 'nawwh3'
    WHERE e.date >= TIMESTAMP '2026-10-01' AND e."runNumber" BETWEEN 390 AND 499 AND NOT e."isManualEntry"
      AND EXISTS (SELECT 1 FROM "RawEvent" r JOIN "Source" s ON s.id = r."sourceId"  -- NOSONAR plsql:S1138
                  WHERE r."eventId" = e.id AND s.name = 'HashNYC Website' AND s.type::text = 'ICAL_FEED')
      AND NOT EXISTS (SELECT 1 FROM "RawEvent" r JOIN "Source" s ON s.id = r."sourceId"  -- NOSONAR plsql:S1138
                      WHERE r."eventId" = e.id AND NOT (s.name = 'HashNYC Website' AND s.type::text = 'ICAL_FEED'))
    UNION ALL
    -- TMFMH3 trails the Richmond Meetup filed under bibh3 for a "Belle Isle" later in the title.
    SELECT e.id, e.date, e."runNumber", e.status::text, e."kennelId", t.id
    FROM "Event" e
    JOIN "Kennel" f ON f.id = e."kennelId" AND f."kennelCode" = 'bibh3'
    JOIN "Kennel" t ON t."kennelCode" = 'tmfmh3'
    WHERE e.title ~* '^(TMFMH3|TMFM|TFMH3?)\y' AND NOT e."isManualEntry"
      AND EXISTS (SELECT 1 FROM "RawEvent" r JOIN "Source" s ON s.id = r."sourceId"  -- NOSONAR plsql:S1138
                  WHERE r."eventId" = e.id AND s.name = 'Richmond H3 Meetup' AND s.type::text = 'MEETUP')
      AND NOT EXISTS (SELECT 1 FROM "RawEvent" r JOIN "Source" s ON s.id = r."sourceId"  -- NOSONAR plsql:S1138
                      WHERE r."eventId" = e.id AND NOT (s.name = 'Richmond H3 Meetup' AND s.type::text = 'MEETUP'))
    ORDER BY 2
  LOOP
    SELECT x.id, x.status::text AS status, x."isManualEntry" AS manual,
           (x."adminCancelledAt" IS NOT NULL
            OR EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = x.id)           -- NOSONAR plsql:S1138
            OR EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = x.id)) AS keep
      INTO v_twin
    FROM "Event" x
    WHERE x."kennelId" = c.target AND x.date::date = c.date::date
    ORDER BY (x.status::text <> 'CANCELLED') DESC, x."createdAt"
    LIMIT 1;

    v_victim := NULL;
    IF v_twin.id IS NOT NULL AND (v_twin.status <> 'CANCELLED' OR c.status = 'CANCELLED') THEN
      v_victim := c.id;
    ELSIF v_twin.id IS NULL AND c.status = 'CANCELLED' AND EXISTS (                       -- NOSONAR plsql:S1138
      SELECT 1 FROM "Event" y
      WHERE y."kennelId" IN (c.from_kennel, c.target) AND y."runNumber" = c."runNumber"
        AND y.status::text <> 'CANCELLED' AND y.id <> c.id) THEN
      v_victim := c.id;
    ELSIF v_twin.id IS NOT NULL THEN
      v_victim := v_twin.id;
    END IF;

    IF v_victim IS NOT NULL AND (
         (v_victim = c.id AND EXISTS (SELECT 1 FROM "Event" z WHERE z.id = c.id               -- NOSONAR plsql:S1138
            AND (z."adminCancelledAt" IS NOT NULL
                 OR EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = z.id)              -- NOSONAR plsql:S1138
                 OR EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = z.id))))   -- NOSONAR plsql:S1138
      OR (v_victim = v_twin.id AND (v_twin.keep OR v_twin.manual))) THEN
      RAISE NOTICE 'Re-home skipped for event % (% %): the copy to delete carries user data, a manual entry or an admin cancellation', c.id, c.date::date, c."runNumber";
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    IF v_victim IS NOT NULL THEN
      UPDATE "RawEvent" SET "eventId" = NULL, processed = true WHERE "eventId" = v_victim;
      UPDATE "Event" SET "parentEventId" = NULL WHERE "parentEventId" = v_victim;
      DELETE FROM "EventHare" WHERE "eventId" = v_victim;
      DELETE FROM "Event" WHERE id = v_victim;  -- EventKennel and EventLink rows cascade
      v_deleted := v_deleted + 1;
    END IF;

    IF v_victim IS DISTINCT FROM c.id THEN
      DELETE FROM "EventKennel" WHERE "eventId" = c.id AND "kennelId" = c.target AND NOT "isPrimary";
      UPDATE "EventKennel" SET "kennelId" = c.target WHERE "eventId" = c.id AND "kennelId" = c.from_kennel;
      UPDATE "Event" SET "kennelId" = c.target, "updatedAt" = NOW() AT TIME ZONE 'UTC' WHERE id = c.id;
      v_moved := v_moved + 1;
    END IF;
  END LOOP;
  RAISE NOTICE 'Re-homed % events, deleted % duplicate copies, skipped %', v_moved, v_deleted, v_skipped;
END $$;

-- Recompute the cached lastEventDate of the four kennels touched above. Mirrors
-- backfillLastEventDates() in src/pipeline/backfill-last-event.ts, so the daily audit agrees.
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
  WHERE k2."kennelCode" IN ('nych3', 'nawwh3', 'bibh3', 'tmfmh3')
) sub
WHERE k.id = sub."kennelId"
  AND k."lastEventDate" IS DISTINCT FROM sub."maxDate";

-- 3. #3184: a HashNYC run's cost came from an older copy of the feed ("Hash Cash: $3"); later copies
--    carry "Fees: members $X / non-members $Y" and no Hash Cash line, which the adapter didn't read,
--    so merge kept "$3". Set the cost from the latest copy's Fees line. The scrape fixes runs still
--    in the feed; this also reaches the September runs that have left it. The latest copy comes
--    from the feed itself (ICAL_FEED), never the retired HTML scraper.
WITH latest AS (
  SELECT DISTINCT ON (r."eventId") r."eventId", r."rawData" ->> 'description' AS description
  FROM "RawEvent" r
  JOIN "Source" s ON s.id = r."sourceId"
  WHERE s.name = 'HashNYC Website' AND s.type = 'ICAL_FEED'::"SourceType" AND r."eventId" IS NOT NULL
  ORDER BY r."eventId", r."scrapedAt" DESC
), fee AS (
  SELECT "eventId", substring(description FROM 'Fees:\s*(members \$[0-9.]+\s*/\s*non-members \$[0-9.]+)') AS cost
  FROM latest
  WHERE description NOT LIKE '%Hash Cash:%'
)
UPDATE "Event" e
SET cost = fee.cost, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM fee
WHERE e.id = fee."eventId" AND fee.cost IS NOT NULL AND e.cost IS DISTINCT FROM fee.cost
  AND e."adminAuditLog" IS NULL  -- never overwrite an admin's edit
  -- Only HashNYC feeds the row: the feed, or the retired HTML scraper of the same name that set "$3".
  AND NOT EXISTS (SELECT 1 FROM "RawEvent" r JOIN "Source" s ON s.id = r."sourceId"  -- NOSONAR plsql:S1138
                  WHERE r."eventId" = e.id AND s.name <> 'HashNYC Website');

-- 4. #3324: Charm City #347's hares are in its description ("Hares – Dickoupage, 80 Lays, and
--    Gerbil."), but the title's theme was stored as hares. The Facebook source owns the row, so the
--    iCal feed can't overwrite it. #349 is iCal-only and the scrape would fix it; set it here too.
UPDATE "Event" e
SET "haresText" = v.hares, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmst95voz000604jtwqa3ib53', 'PPPPPPP Pirate Ghosts, Zoinks!!!!', 'Dickoupage, 80 Lays, and Gerbil'),
  ('cmtsz6bey000904jy946vzfsc', 'They Came From Another Kennel!!!', 'haystack, snatch, ms nuttersworth, muffin man')
) AS v(id, old_hares, hares)
WHERE e.id = v.id AND e."haresText" = v.old_hares;

-- 5. #3277: Meetup's "Location not specified yet" placeholder, stored as a venue by the history
--    imports. Clear it so the run shows no venue.
UPDATE "Event"
SET "locationName" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE lower(btrim("locationName")) = 'location not specified yet';

-- 6. #3325: Charm City's feed gives a DTEND equal to DTSTART ("7:00 PM – 7:00 PM"). The iCal adapter
--    now reads that as no end time, but the feed is lower trust than the Facebook source on most of
--    these rows, so it can't clear the value it set.
UPDATE "Event" e
SET "endTime" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = e."kennelId" AND k."kennelCode" = 'cch3' AND e."endTime" = e."startTime"
  AND EXISTS (SELECT 1 FROM "RawEvent" r JOIN "Source" s ON s.id = r."sourceId"  -- NOSONAR plsql:S1138
              WHERE r."eventId" = e.id AND s.name = 'Charm City H3 iCal Feed'
                AND r."rawData" ->> 'endTime' = r."rawData" ->> 'startTime');

-- 7. #3342: the kennel's Facebook event for Charleston Heretics' 2026-05-09 run gave 02:00; the run
--    started at 14:00 (EDT, UTC-4, so 18:00 UTC). That event has left the Facebook past tab.
UPDATE "Event"
SET "startTime" = '14:00', "dateUtc" = TIMESTAMP '2026-05-09 18:00:00', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmox5uzv7000a04jm63dhl49b' AND "startTime" = '02:00' AND "dateUtc" = TIMESTAMP '2026-05-09 06:00:00';

-- 8. #3090: Montreal's 2026-11-22 run kept the title "Run #1714 - …" after Meetup corrected it to
--    #1715; the trust-9 hareline gives no title, and merge doesn't let the trust-7 Meetup source
--    replace one.
UPDATE "Event"
SET title = 'Run #1715 - Sunday Afternoon Fun Run/Walk!', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmv493k2b003704l37qmnlx0c' AND title = 'Run #1714 - Sunday Afternoon Fun Run/Walk!' AND "runNumber" = 1715;

-- 9. #3180: Phoenix Full Moon's 2026-08-27 run. Merge dropped the source title "Full Sturgeon Moon
--    Hash - NEED HARES" for its hares-needed wording and used the default. The adapters now strip
--    the trailing call to action; this run has left both sources' windows.
UPDATE "Event"
SET title = 'Full Sturgeon Moon Hash', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmrtanrpv002j04l6tioiotx8' AND title = 'Phoenix Full Moon Trail';

-- 10. Text stored as hares on runs that have left their Meetup source's window: Melbourne Bike Hash
--     #138 (2026-09-19) kept a date note, and two Sans Clue runs (#1201 on 2026-10-25, #1203 on
--     2026-12-06) kept the trail line below an empty "🐰 Hares :" label (#3271).
UPDATE "Event" e
SET "haresText" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmtq025dp001c04l47c7zdgvg', 'It’s on SATURDAY (not Sunday) 19th September'),
  ('cmtlydi8i002u04l7srdfzjvs', '👣 Trail: A-to-B trail, no bag drop'),
  ('cmtlydil7003004l74g1j792q', '👣 Trail: A-to-B trail, no bag drop')
) AS v(id, old_hares)
WHERE e.id = v.id AND e."haresText" = v.old_hares;

-- 11. #3449: Melbourne Full Moon profile, from the kennel site's origin page and Half-Mind #1584.
--     Each field is filled only while empty. The Grand Mistress's personal email is not stored.
UPDATE "Kennel"
SET founder = COALESCE(founder, 'Mike ''Father'' Lyons'),
    "parentKennelCode" = COALESCE("parentKennelCode", 'klfmh3'),
    "hashCash" = COALESCE("hashCash", 'Free'),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'melbourne-full-moon'
  AND (founder IS NULL OR "parentKennelCode" IS NULL OR "hashCash" IS NULL);

COMMIT;
