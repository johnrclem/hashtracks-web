-- Enable the Ladies H4 Hareline source (Hong Kong Ladies H4, lh4-hk). The row was created disabled
-- on 11 Apr 2026. Commit fa883903 then set it enabled in the seed, but `db seed` leaves an existing
-- row's `enabled` alone, so the change never reached prod and the source has never run. A live run
-- on 2 Dec 2026 returned 18 upcoming runs (#2895 on 1 Dec 2026 to #2912 on 6 Apr 2027).
-- WS5 dark-kennel sweep: docs/ops/dark-kennels-2026-11.md.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET "enabled" = true, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "id" = 'cmnufw5vq0028kfhneopmc4pq'
  AND "name" = 'Ladies H4 Hareline'
  AND "enabled" = false;

COMMIT;
