-- Remove another run's details from 178 past BFM events and 2 cancelled DIM events.
--
-- BFM: its Google Calendar has two weekly repeating entries, and one whole series was changed to the
-- text of "#1066: The Super Soaker Trail". The calendar import therefore filed a copy of #1066 (run
-- number, hares, description) on every Thursday from 2021-02-25 to 2024-07-18. The real #1066 is
-- 2024-07-25 and is not touched. Two weeks have an entry that names them, which gives their title
-- (and #892). 2022-07-07 has no entry but the copy, and #892 (2021-03-18) to #1066 is 175 weeks but
-- 174 numbers, so it is the one week without a run: cancelled, by the owner's decision.
--
-- DIM: 2026-10-05 and 2026-10-19 were filled from the #400 entry, which the club emptied before the
-- dates came (#3616). They are cancelled and stay so; #3769 clears upcoming runs only.
--
-- DATA-ONLY. Rows are guarded on id or kennel and date, on still showing the wrong values, on no
-- admin edit and on no attendance, so a re-run changes nothing. RawEvents are not touched. BFM's
-- scrape window is 365 days and the two DIM entries are blank, so no scheduled scrape puts this back.
-- Expected: 177 EventLink rows deleted; 177 + 1 BFM and 2 DIM events updated.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Links to the #1066 copy (2), and links to the week's own entry on the events that get that entry
-- as their source link below (175).
DELETE FROM "EventLink" l
USING "Event" e, "Kennel" k, "RawEvent" r
WHERE l."eventId" = e.id
  AND k.id = e."kennelId" AND k."kennelCode" = 'bfm'
  AND e.date BETWEEN TIMESTAMP '2021-02-25 12:00:00' AND TIMESTAMP '2024-07-18 12:00:00'
  AND e."runNumber" = 1066
  AND e."haresText" = 'Breaddicks and Just Stuart'
  AND r."eventId" = e.id
  AND r."rawData"->>'runNumber' = '1066'
  AND (l.url = r."rawData"->>'sourceUrl' OR e."sourceUrl" = r."rawData"->>'sourceUrl')
  AND e."adminCancelledAt" IS NULL AND e."adminAuditLog" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = e.id);

-- The 177 weeks with an entry of their own. Where there are two, the one that names the week wins.
UPDATE "Event" e
SET "runNumber" = CASE WHEN own.title LIKE 'BFM #892: The Hangover%' THEN 892 END,
    title = CASE
      WHEN own.title LIKE 'BFM #892: The Hangover%' THEN 'BFM #892: The Hangover'
      WHEN own.title = 'BFMH3 Weekly Hash w/ Cunterfeit Bills' THEN own.title
      ELSE e.title
    END,
    "haresText" = NULL,
    description = NULL,
    "sourceUrl" = own.url,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (
  SELECT DISTINCT ON (r."eventId")
    r."eventId", r."rawData"->>'title' AS title, r."rawData"->>'sourceUrl' AS url
  FROM "RawEvent" r
  JOIN "Source" s ON s.id = r."sourceId" AND s.name = 'BFM Google Calendar'
  WHERE r."rawData"->>'runNumber' IS DISTINCT FROM '1066'
    AND r."rawData"->>'sourceUrl' IS NOT NULL
    AND r."rawData"->>'date' BETWEEN '2021-02-25' AND '2024-07-18'
  ORDER BY r."eventId", (r."rawData"->>'title' LIKE 'BFMH3 Weekly Hash (%'), r."scrapedAt"
) own
WHERE own."eventId" = e.id
  AND EXISTS (SELECT 1 FROM "Kennel" k WHERE k.id = e."kennelId" AND k."kennelCode" = 'bfm')
  AND e.date BETWEEN TIMESTAMP '2021-02-25 12:00:00' AND TIMESTAMP '2024-07-18 12:00:00'
  AND e."runNumber" = 1066
  AND e."haresText" = 'Breaddicks and Just Stuart'
  AND e."adminCancelledAt" IS NULL AND e."adminAuditLog" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = e.id);

-- The week without a run.
UPDATE "Event" e
SET status = 'CANCELLED', title = 'BFMH3 Weekly Hash', "runNumber" = NULL, "haresText" = NULL,
    description = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE EXISTS (SELECT 1 FROM "Kennel" k WHERE k.id = e."kennelId" AND k."kennelCode" = 'bfm')
  AND e.date = TIMESTAMP '2022-07-07 12:00:00'
  AND e.status = 'CONFIRMED'
  AND e."runNumber" = 1066
  AND e."haresText" = 'Breaddicks and Just Stuart'
  AND e."adminCancelledAt" IS NULL AND e."adminAuditLog" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = e.id);

-- DIM's two cancelled slots.
UPDATE "Event" e
SET "runNumber" = NULL, description = NULL, "locationName" = NULL, "locationStreet" = NULL,
    "locationCity" = NULL, "locationAddress" = NULL, latitude = NULL, longitude = NULL,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmrk0ajr3002404jstz2ohr70', TIMESTAMP '2026-10-05 12:00:00'),
  ('cmrvftaqt002e04hz69xcnwyz', TIMESTAMP '2026-10-19 12:00:00')
) AS v(id, run_date)
WHERE e.id = v.id
  AND e.date = v.run_date
  AND EXISTS (SELECT 1 FROM "Kennel" k WHERE k.id = e."kennelId" AND k."kennelCode" = 'dim-h3')
  AND e.status = 'CANCELLED'
  AND e."runNumber" = 400
  AND e."adminCancelledAt" IS NULL AND e."adminAuditLog" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = e.id);

COMMIT;
