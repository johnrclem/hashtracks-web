-- Add Event.onAfter: the post-run on-after venue/time ("On-After:", "On On:",
-- "On-Inn:", "Bash"), which about 91 kennels already publish inside event
-- descriptions. One nullable text column; null = unknown / source didn't say.
-- Additive and rewrite-free: Postgres adds a nullable column with no default
-- as a catalog-only change, so no existing row is touched. Refs #2711.
--
-- Hand-authored in the Prisma-generated shape: `migrate dev` can't run its
-- shadow-DB pass because historical data migrations RAISE on kennels that
-- don't exist in an empty shadow DB (P3006). The ALTER matches
-- `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "Event" ADD COLUMN     "onAfter" TEXT;

COMMIT;
