-- Kennel profiles for cHARLOTtesville H3 and Dallas H3 (WS3 cleanup, 2026-12-10).
-- Refs #3424 #3444.
--
-- cvilleh3: cvillehash.com/about-us/ (read 2026-12-10) gives the founders, the Facebook group,
-- the kennel's contact address and the text the description is built from; the logo is the
-- site's og:image. No column exists for the Meetup group or the first-run date (the cvilleh3
-- Meetup source already covers the group; foundedYear 1994 is set).
-- dh3-tx: the seed's description (founded 1 October 1978 by Dewey 'Pockets' Dethrow) never reached
-- prod, which still shows the first short line. The logo is the DFW calendar's Dallas icon,
-- padded to a square and self-hosted: its URL has the year in the path (calendar/2026/).
--
-- Each field is written only while it still holds the prod value read on 2026-12-10 (NULL or
-- the exact old text), so a re-run, or an admin edit made since, is left alone.
-- Mirrors prisma/seed-data/kennels.ts.

BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Kennel"
SET
    "founder" = COALESCE(NULLIF(BTRIM("founder"), ''), 'Rambo and Bushlapper'),
    "facebookUrl" = COALESCE(NULLIF(BTRIM("facebookUrl"), ''), 'https://www.facebook.com/groups/34213862158/'),
    "contactEmail" = COALESCE(NULLIF(BTRIM("contactEmail"), ''), 'cvilleh3@gmail.com'),
    "logoUrl" = COALESCE(NULLIF(BTRIM("logoUrl"), ''), 'https://cvillehash.com/wp-content/uploads/2024/07/cropped-img_3161.jpeg?w=200'),
    "description" = CASE WHEN "description" = 'Biweekly hash in Charlottesville, known as ''the Harlots''.' THEN 'The cHARLOTtesville Hash House Harriers, the "Harlots", founded on 24 April 1994. Trails are usually 3 to 6 miles with beverage stops before, during and after; runners and walkers welcome, and virgins run free.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'cvilleh3'
  AND (NULLIF(BTRIM("founder"), '') IS NULL
       OR NULLIF(BTRIM("facebookUrl"), '') IS NULL
       OR NULLIF(BTRIM("contactEmail"), '') IS NULL
       OR NULLIF(BTRIM("logoUrl"), '') IS NULL
       OR "description" = 'Biweekly hash in Charlottesville, known as ''the Harlots''.');

UPDATE "Kennel"
SET
    "logoUrl" = COALESCE(NULLIF(BTRIM("logoUrl"), ''), '/kennel-logos/dh3-tx.png'),
    "description" = CASE WHEN "description" = 'Biweekly Saturday runs in the Dallas area.' THEN 'Biweekly Saturday runs in the Dallas area. Founded 1 October 1978 by Dewey ''Pockets'' Dethrow as a daughter of Singapore H3 — one of the older active kennels in North America.' ELSE "description" END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE "kennelCode" = 'dh3-tx'
  AND (NULLIF(BTRIM("logoUrl"), '') IS NULL OR "description" = 'Biweekly Saturday runs in the Dallas area.');

COMMIT;
