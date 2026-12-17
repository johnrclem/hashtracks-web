-- Correct past rows that the R3-B scraper fixes (#3814, #3815) can no longer reach: each run has
-- left its source's page or scrape window, so a re-scrape won't rewrite it.
--
--   Sydney Thirsty #1888, #1889: the "Location:" line was stored as the title (#3368, #3635);
--     #1888's location was the "Google Map Link" text.
--   Enfield 2026-05-20 and 2026-06-17: run numbers 320 and 321 from their titles (#3734); 05-20's
--     venue kept the P-trail directions (#3735).
--   Larnaca #2096: the event prose was stored as the location (#3439).
--   Boise #2022: hare names left in the title, notes in the location (#3366, #3367).
--   Frankfurt "Fullmoon Hash re-reloaded #4" (2025-04-12) was filed under FH3 (#3744).
--   Berlin Full Moon #144 (2025-12-05) was filed under Berlin H3 (#3186).
--   BOGS 2026-12-23 ("No hash this week.") kept run number 1081 from an earlier page (#3376).
--
-- DATA-ONLY. Each update is guarded on the row's id and its current wrong value, so a re-run changes
-- nothing. RawEvents are not touched. Expected (dry run, 17 Dec 2026): 9 Event and 2 EventKennel
-- rows updated.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Sydney Thirsty: the default title merge would have built ("Sydney Thirsty H3 Trail #N").
UPDATE "Event"
SET title = 'Sydney Thirsty H3 Trail #1888', "locationName" = 'Dulwich Hill Skate Park',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmwppc8t8003j07lafak8knsi' AND title = 'Location: Dulwich Hill Skate Park';

UPDATE "Event"
SET title = 'Sydney Thirsty H3 Trail #1889', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmwppc9bd003l07laoq7yjis4' AND title = 'Location: Observatory Hill Rotunda';

-- Enfield.
UPDATE "Event"
SET "runNumber" = 320, "locationName" = 'The Drayton Park Arms, Enfield, London',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmp2rcg8t006f04l8g5lsci00' AND "runNumber" IS NULL AND title = 'Run 320 - Wed 20 May';

UPDATE "Event"
SET "runNumber" = 321, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmqi775k4000x04jsdorvjqvk' AND "runNumber" IS NULL AND title = 'Run 321 - Wed 17 June';

-- Larnaca: the place stays as the venue, the whole text becomes the description.
UPDATE "Event"
SET "locationName" = 'Larnaca', description = "locationName" || '.', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmw4fe2un000c08jss23nfj72' AND "locationName" LIKE 'Larnaca - Carols around the town.%'
  AND description IS NULL;

-- Boise: the hares are already in haresText.
UPDATE "Event"
SET title = 'Chanukah Hash', "locationName" = 'McClearys 9155 W.State St. Garden City ID',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmx6upa8f002c08jyasb95uo3' AND title = 'Chanukah Hash-Hares: CockonCall,&Lou Gags Me Disease';

-- Frankfurt Full Moon #4: fh3 -> ffmh3, and Berlin Full Moon #144: berlinh3 -> bh3fm.
-- Neither target kennel has an event on that date.
UPDATE "EventKennel" ek
SET "kennelId" = v.to_id
FROM (VALUES
  ('cmn667hn5006d04lagr3ea3qw', 'cmn65csrf000emfm96uzjp6dj', 'cmn65cstu000fmfm9ajev1iaq'),
  ('cmwataino002l07l2xqmnyrka', 'cmn65cnjo0005mfm92xnp9fiu', 'cmn65cnmg0006mfm9u6y67osb')
) AS v(event_id, from_id, to_id)
WHERE ek."eventId" = v.event_id AND ek."kennelId" = v.from_id
  AND NOT EXISTS (SELECT 1 FROM "EventKennel" x WHERE x."eventId" = v.event_id AND x."kennelId" = v.to_id);

UPDATE "Event" e
SET "kennelId" = v.to_id, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmn667hn5006d04lagr3ea3qw', 'cmn65csrf000emfm96uzjp6dj', 'cmn65cstu000fmfm9ajev1iaq'),
  ('cmwataino002l07l2xqmnyrka', 'cmn65cnjo0005mfm92xnp9fiu', 'cmn65cnmg0006mfm9u6y67osb')
) AS v(event_id, from_id, to_id)
WHERE e.id = v.event_id AND e."kennelId" = v.from_id;

-- BOGS 2026-12-23: the page lists no run that week. The adapter sends no run number, which merge
-- reads as "keep", so 1081 (now 30 Dec's) stays until cleared here.
UPDATE "Event"
SET "runNumber" = NULL, title = 'Bogs of Somerset H3 Trail', "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmuht14d8001t04jyqaqk3xm6' AND "runNumber" = 1081;

COMMIT;
