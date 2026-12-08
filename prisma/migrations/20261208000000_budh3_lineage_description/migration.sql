-- BUDH3 description: lineage from Half-Mind (WS-DS, 2026-12-07). Closes #3258.
--
-- Half-Mind #413 (state "Unknown", never verified; the only source) names Iwakuni White Snake
-- H3 as the parent hash and says "Beaufort is no longer part of Savannah H3". The stored
-- description said "Spawned from Savannah H3"; the owner chose Half-Mind. Iwakuni White Snake
-- H3 is not in HashTracks, so it is named in the text and parentKennelCode stays NULL.
--
-- Writes only while the row still holds the text read from prod on 2026-12-07, so a re-run,
-- or an admin edit made since, is left alone. Mirrors prisma/seed-data/kennels.ts.

BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Kennel"
SET
    "description" = 'Alternate Saturday runs in Beaufort and the surrounding area. Parented by Iwakuni White Snake H3; no longer part of Savannah H3.',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'budh3'
  AND "description" = 'Alternate Saturday runs in the Beaufort area. Spawned from Savannah H3.';

COMMIT;
