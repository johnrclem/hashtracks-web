-- Malvern H3 run numbers. Refs #3002.
-- 1. Turn on the step that reads run numbers from the site's runs log; the feed has none.
-- 2. Number the nine runs stored without one, 27 Oct - 22 Dec 2026. Most have left the feed, so no
--    scrape can reach them. Read on 16 Dec 2026 from each run's page and the runs log, which agree.
-- Expected on prod: 1 Source row, 9 Event rows (fewer if a scrape numbered some first).
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET config = config || '{"malvernH3RunNumbers": true}'::jsonb, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Malvern H3 iCal Feed' AND type = 'ICAL_FEED'
  AND NOT (config @> '{"malvernH3RunNumbers": true}'::jsonb);

UPDATE "Event" e
SET "runNumber" = v.run, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmw4a0ksp000208jqfqqujrux', DATE '2026-10-27', 4783, 2094),
  ('cmw4a0kyq000408jqpjlt29qr', DATE '2026-11-03', 4788, 2095),
  ('cmw4a0l4l000608jq5prx1y00', DATE '2026-11-10', 4789, 2096),
  ('cmw4a0l5k000808jqldi6vrmm', DATE '2026-11-17', 4792, 2097),
  ('cmw4a0lbq000a08jq2fetmxl4', DATE '2026-11-24', 4790, 2098),
  ('cmw4a0lh5000c08jqibqbbbj3', DATE '2026-12-01', 4791, 2099),
  ('cmx9217gv001j08layk3pc8j0', DATE '2026-12-08', 4793, 2100),
  ('cmxersofm002d08l09ax60smm', DATE '2026-12-15', 4794, 2101),
  ('cmxlwzqza002j08l5gmzeug8p', DATE '2026-12-22', 4795, 2102)
) AS v(id, day, page, run)
WHERE e.id = v.id
  AND e.date::date = v.day
  AND e."sourceUrl" = 'https://malvernhash.co.uk/hashes/' || v.page || '/'
  AND e."runNumber" IS NULL;

COMMIT;
