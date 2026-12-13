-- The Tidewater calendar titles TH3's schedule stub "TH3 Regular Trail". merge
-- read that as a real name, so a run kept it after its trail page published
-- "TH3 Trail #N" (which merge treats as a generated default, TH3 being a kennel
-- alias). The adapter now sends "TH3 Trail". Rename the stored rows to the titles
-- merge builds from that: a scrape alone would keep the old ones.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Event" e
SET "title" = CASE
      WHEN e."runNumber" > 0 THEN 'Tidewater H3 Trail #' || e."runNumber"
      ELSE 'Tidewater H3 Trail'
    END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k."id" = e."kennelId"
  AND k."kennelCode" = 'twh3'
  AND e."title" = 'TH3 Regular Trail';

COMMIT;
