-- Self-hosted logos for seven kennels, the last open items of their profile-bundle issues. The
-- files are in public/kennel-logos/ and the same paths are in prisma/seed-data/kennels.ts. A
-- kennel that already has a logo is left alone.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Kennel" k
SET "logoUrl" = '/kennel-logos/' || v.file, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    ('efmh3', 'efmh3.gif'),           -- #3489: first image on eh3.org/efmh3
    ('clh3-sd', 'clh3-sd.png'),       -- #3509: sdh3.com hareline
    ('cvh3', 'cvh3.jpg'),             -- #3565: Hash Rego kennel page
    ('colh3', 'colh3.jpg'),           -- #3585: Half-Mind #415
    ('sah3', 'sah3.png'),             -- #3603: gotothehash.net Texas page
    ('ctrh3', 'ctrh3.png'),           -- #3631: event image on ctrh3.com
    ('okinawa-h3', 'okinawa-h3.png')  -- #3665: site header patch
  ) AS v(kennel_code, file)
WHERE k."kennelCode" = v.kennel_code
  AND k."logoUrl" IS NULL;

COMMIT;
