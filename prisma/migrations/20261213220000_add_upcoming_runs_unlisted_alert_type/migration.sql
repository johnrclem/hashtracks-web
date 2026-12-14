-- Adds the alert for upcoming runs reconcile kept because the source listed none
-- for their kennel (follow-up to #3594). Schema only; no rows change. Refs #3134.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TYPE "AlertType" ADD VALUE IF NOT EXISTS 'UPCOMING_RUNS_UNLISTED';

COMMIT;
