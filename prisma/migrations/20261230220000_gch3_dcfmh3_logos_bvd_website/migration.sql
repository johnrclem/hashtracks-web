-- Self-hosted logos for Gulf Coast H3 (from its Half-Mind listing, #75) and DC Full Moon
-- (from its Google Sites page), whose broken links 20261230010000 cleared. BVD H3's site
-- answers on https. Each update is guarded, so a value set since is left alone.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Kennel" SET "logoUrl" = '/kennel-logos/gch3.jpg', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'gch3' AND NULLIF("logoUrl", '') IS NULL;

UPDATE "Kennel" SET "logoUrl" = '/kennel-logos/dcfmh3.png', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'dcfmh3' AND NULLIF("logoUrl", '') IS NULL;

UPDATE "Kennel" SET "website" = 'https://www.bvdh3.net', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'bvd-h3' AND "website" = 'http://www.bvdh3.net';

COMMIT;
