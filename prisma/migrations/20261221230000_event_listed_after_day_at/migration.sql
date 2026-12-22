-- Reconcile stamps a run it still finds listed after its day, and keeps a
-- stamped run when its source drops it later (deleting a repeating calendar
-- entry deletes the runs already held with it). Nullable, no backfill: the next
-- scrape of each source stamps the runs it lists.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "Event" ADD COLUMN "listedAfterDayAt" TIMESTAMP(3);

COMMIT;
