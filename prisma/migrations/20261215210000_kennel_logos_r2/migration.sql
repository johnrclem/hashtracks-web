-- Self-hosted logos for seven kennels, the last open items of their profile-bundle issues. The
-- files are in public/kennel-logos/ and the same paths are in prisma/seed-data/kennels.ts. Each
-- update runs only while the kennel has no logo.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- #3489 EFMH3: first image on eh3.org/efmh3.
UPDATE "Kennel"
SET "logoUrl" = '/kennel-logos/efmh3.gif', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'efmh3' AND "logoUrl" IS NULL;

-- #3509 CLH3: sdh3.com hareline.
UPDATE "Kennel"
SET "logoUrl" = '/kennel-logos/clh3-sd.png', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'clh3-sd' AND "logoUrl" IS NULL;

-- #3565 CVH3: Hash Rego kennel page.
UPDATE "Kennel"
SET "logoUrl" = '/kennel-logos/cvh3.jpg', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'cvh3' AND "logoUrl" IS NULL;

-- #3585 ColH3: Half-Mind #415.
UPDATE "Kennel"
SET "logoUrl" = '/kennel-logos/colh3.jpg', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'colh3' AND "logoUrl" IS NULL;

-- #3603 San Antonio H3: gotothehash.net Texas page.
UPDATE "Kennel"
SET "logoUrl" = '/kennel-logos/sah3.png', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'sah3' AND "logoUrl" IS NULL;

-- #3631 CTrH3: event image on ctrh3.com.
UPDATE "Kennel"
SET "logoUrl" = '/kennel-logos/ctrh3.png', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'ctrh3' AND "logoUrl" IS NULL;

-- #3665 Okinawa H3: site header patch.
UPDATE "Kennel"
SET "logoUrl" = '/kennel-logos/okinawa-h3.png', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'okinawa-h3' AND "logoUrl" IS NULL;

COMMIT;
