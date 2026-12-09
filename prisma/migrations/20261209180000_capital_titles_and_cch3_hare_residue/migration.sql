-- Capital titles and a Cherry City hare left behind by #3397 (WS-DS, 2026-12-09). Refs #3296 #3288.
--
-- #3397 moved Capital's hare out of the title ("CH - Gerbils", "Run #2421 Sun Bean") into hares, and the
-- adapter now gives these runs no title of their own. A scrape that brings no title keeps the stored one
-- (merge resolveUpdatedTitle), so 14 runs inside the scrape window still show the old hare-bearing title,
-- and #2424 shows just "Run". Set each to the default merge gives a run with no title ("Capital H3 Trail #N",
-- or "Capital H3 Trail" without a run number). The 2025-08-03 Cherry City run is past its source's 365-day
-- window, so its hare (from the stored description, "🎯 Hare: ButtTalez") can only be filled here.
--
-- Event ids come from the prod read. Each row is matched on its exact stored title and hares (or empty
-- hares), so a re-run, an admin edit made since, or any other database changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Event" e
SET title = v.new_title, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmnrlt05r002204l8dmmw0p13', 'CH - Scarlett', 'Scarlett', 'Capital H3 Trail'),
  ('cmnrlt09u002404l86xxaii97', 'CH -Hidden Flagon', 'Hidden Flagon', 'Capital H3 Trail'),
  ('cmnrlt0v9002a04l8ii93yyy0', 'CH - Blue Hawaii', 'Blue Hawaii', 'Capital H3 Trail'),
  ('cmnrlt13k002c04l8mfx09vsy', 'CH - Drunken Tiger', 'Drunken Tiger', 'Capital H3 Trail'),
  ('cmnrlt1ck002e04l8a4yk5ay9', 'CH - Grease Nipple', 'Grease Nipple', 'Capital H3 Trail'),
  ('cmnrlt1eo002g04l89yze66rv', 'CH - Pop Tart', 'Pop Tart', 'Capital H3 Trail'),
  ('cmnrlt1wz002o04l81ovu800d', 'CH - Gerbils', 'Gerbils', 'Capital H3 Trail'),
  ('cmnrlt27p002s04l8r6ileq97', 'CH - AnkleBiter', 'AnkleBiter', 'Capital H3 Trail'),
  ('cmnrlt2xe003204l8shazbni5', 'CH3 - Box', 'Box', 'Capital H3 Trail'),
  ('cmqqcyty2002s04jy6zwefdha', 'Gerbils', 'Gerbils', 'Capital H3 Trail #2419'),
  ('cmqqcytz1002u04jy86usf4j4', 'Poo Shooter', 'Poo Shooter', 'Capital H3 Trail #2420'),
  ('cmqqcytzx002w04jyu3m130nb', 'Run #2421 Sun Bean', 'Sun Bean', 'Capital H3 Trail #2421'),
  ('cmqqcyu2g003104jygkhvwiti', 'Poo Shooter', 'Poo Shooter', 'Capital H3 Trail #2423'),
  ('cmqqcyu3h003304jycvvoiutv', 'Run', 'Scarlet', 'Capital H3 Trail #2424')
) AS v(id, old_title, hares, new_title)
WHERE e.id = v.id AND e.title = v.old_title AND e."haresText" = v.hares;

UPDATE "Event"
SET "haresText" = 'ButtTalez', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn0gfkrw000204jxwgs5eycx' AND "haresText" IS NULL
  AND title = 'Cherry City H3 - CHERRY CITY H3 BOOZE CRUISE';

COMMIT;
