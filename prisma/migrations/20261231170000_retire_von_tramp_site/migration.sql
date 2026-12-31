-- Von Tramp H3's website expired ("Website Expired", HTTP 404 since 29 Dec 2026), and the kennel is marked stopped
-- since 2 Dec 2026. Its Squarespace source goes off, so it no longer fails every day, and its open alerts close.
--
-- `replacedById` stays null: nothing replaces it, and its RawEvents are the kennel's history. If Von Tramp starts
-- again with a site, enable the source. Idempotent.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source" s SET enabled = false, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE s.name = 'Von Tramp H3 Squarespace Events' AND s.type = 'HTML_SCRAPER'::"SourceType" AND s.enabled
  AND EXISTS (SELECT 1 FROM "Kennel" k WHERE k."kennelCode" = 'vth3' AND k."stoppedAt" IS NOT NULL);

UPDATE "Alert" a SET status = 'RESOLVED', "resolvedAt" = NOW() AT TIME ZONE 'UTC',
  details = COALESCE(a.details, '') || ' [Resolved: source switched off, website expired, 2026-12-31]',
  "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Source" s
WHERE a."sourceId" = s.id AND s.name = 'Von Tramp H3 Squarespace Events' AND s.type = 'HTML_SCRAPER'::"SourceType"
  AND NOT s.enabled AND a.status <> 'RESOLVED';

COMMIT;
