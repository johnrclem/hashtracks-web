-- Keep the HK H3 Homepage source quiet until its run number changes. Refs #3966.
-- hkhash.com has shown run #2988 (7 Sep 2026) since 1 Sep, so every scrape fails (page more than
-- 13 weeks behind). dormantRunNumber tells the adapter that #2988 is the known old run: no runs
-- and no failure while the page shows it, and a failure once a different, out-of-step run appears.
-- The two open failure alerts clear by themselves on the next successful scrape.
--
-- DATA-ONLY, idempotent. Mirrors prisma/seed-data/sources.ts.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET config = config || '{"dormantRunNumber": 2988}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'HK H3 Homepage' AND type = 'HTML_SCRAPER'::"SourceType"
  AND jsonb_typeof(config) = 'object'
  AND config->'dormantRunNumber' IS DISTINCT FROM '2988'::jsonb;

COMMIT;
