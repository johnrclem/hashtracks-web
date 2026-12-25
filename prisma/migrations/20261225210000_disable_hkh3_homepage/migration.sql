-- Turn off the HK H3 Homepage source. Refs #3966.
-- hkhash.com has shown run #2988 (7 Sep 2026) since 1 Sep and its hareline page is a 404, so the
-- adapter fails every scrape on purpose (page more than 13 weeks behind).
-- hkh3 stays on the calendar through its Static Schedule source; its Facebook source stays on too.
-- replacedById stays null: neither one replaces the homepage's run details, and the null keeps
-- the homepage's RawEvents protecting run #2988.
-- The open failure alerts can't clear by themselves once scraping stops, so they are resolved here.
--
-- DATA-ONLY, idempotent. Mirrors enabled: false in prisma/seed-data/sources.ts.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET enabled = false, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'HK H3 Homepage' AND type = 'HTML_SCRAPER'::"SourceType" AND enabled;

UPDATE "Alert" a
SET status = 'RESOLVED', "resolvedAt" = NOW() AT TIME ZONE 'UTC',
    details = COALESCE(a.details, '') || ' [Resolved: source disabled, #3966]'
FROM "Source" s
WHERE a."sourceId" = s.id
  AND s.name = 'HK H3 Homepage' AND s.type = 'HTML_SCRAPER'::"SourceType"
  AND a.type IN ('SCRAPE_FAILURE', 'CONSECUTIVE_FAILURES')
  AND a.status IN ('OPEN', 'ACKNOWLEDGED');

COMMIT;
