-- Adds the alert for numbered all-day calendar runs a source doesn't read
-- (No Name H3 looked dead for two months this way). Schema only; no rows change.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TYPE "AlertType" ADD VALUE IF NOT EXISTS 'ALL_DAY_RUNS_SKIPPED';

COMMIT;
