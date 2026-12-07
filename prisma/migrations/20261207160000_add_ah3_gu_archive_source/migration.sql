-- Archive source for the Agana H3 (ah3-gu) history backfill. Refs #2961, #3269.
--
-- scripts/backfill-ah3-gu-history.ts loads 107 runs (2023-01-07 to 2024-12-28)
-- from the kennel's published Receding Hareline sheet. It binds them to this
-- disabled row instead of the live "Agana H3 Static Schedule". Each backfilled
-- event then has a RawEvent from a source other than the schedule, so the
-- schedule's reconcile never cancels it, whatever `days` a scrape uses
-- (protectedByOtherSources in src/pipeline/reconcile.ts). Disabled, so it is
-- never scraped and never reconciles on its own; upcomingOnly guards the case
-- where it is ever enabled. prisma/seed-data/sources.ts carries the same row.
--
-- archiveOnly stays false, as on the other hand-run archive sources: that flag
-- belongs to the automated backfill (onboarding backfill design 6.5), whose
-- admin locks point at an undo on /admin/backfills that a hand-run apply lacks.
--
-- Inserts only, and idempotent: a re-run is a no-op.
BEGIN;
SET LOCAL lock_timeout = '5s';

INSERT INTO "Source" (
  id, name, url, type, config, "trustLevel", "scrapeFreq", "scrapeDays",
  enabled, "healthStatus", "createdAt", "updatedAt"
)
VALUES (
  'src_ah3_gu_archive', 'Agana H3 Receding Hareline Archive',
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vSyc9o20YSO4VFIrvsJi84Oq13pI7V-KlZxCuHTMiXvKpGs1tjAqy37Bqib4e9B68apAs75j3J-tJ2Q/pubhtml',
  'GOOGLE_SHEETS'::"SourceType",
  '{"upcomingOnly": true}'::jsonb,
  7, 'weekly', 90, false, 'UNKNOWN'::"SourceHealth",
  NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
)
ON CONFLICT (name, type) DO NOTHING;

INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_ah3_gu_archive', s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'Agana H3 Receding Hareline Archive'
  AND s.type = 'GOOGLE_SHEETS'::"SourceType"
  AND k."kennelCode" = 'ah3-gu'
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

COMMIT;
