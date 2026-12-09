-- Summit and Wanchai Google Sheets: read the on-after venue (and Summit's moon name).
-- Refs #2711 #2334 #2336 #2446.
--
-- The Sheets adapter gains columns.onAfter (the venue → Event.onAfter) and, for Summit's
-- full-moon rows, columns.moonName (a Notes cell's traditional moon name → the event title), plus
-- columnHeaders: header labels that vouch for each column per season tab, so a tab laid out
-- differently never fills the field from the wrong cell. The columns keys are added with
-- jsonb_set, so the existing columns object keeps its keys; columnHeaders is appended with ||.
-- prisma/seed-data/sources.ts carries the same config. Each statement is guarded on the key it adds, so a re-run is a no-op.
-- The next scrape of each source re-merges the rows whose on-after (or moon title) it now emits.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Summit H3 Spreadsheet (Summit, Summit Full Moon, ASSSH3): On-After / On-On is column 7, Notes column 6.
UPDATE "Source"
SET config = jsonb_set(
      jsonb_set(config, '{columns,onAfter}', '7'::jsonb, true),
      '{columns,moonName}', '6'::jsonb, true
    ) || '{"columnHeaders": {"onAfter": ["On-After", "On-On"], "moonName": ["Notes"]}}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Summit H3 Spreadsheet'
  AND type = 'GOOGLE_SHEETS'::"SourceType"
  AND config -> 'columns' -> 'onAfter' IS NULL;

-- Wanchai H3 Hareline Sheet: the Bash column (7) is where the pack drinks after the run.
UPDATE "Source"
SET config = jsonb_set(config, '{columns,onAfter}', '7'::jsonb, true)
      || '{"columnHeaders": {"onAfter": ["Bash"]}}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Wanchai H3 Hareline Sheet'
  AND type = 'GOOGLE_SHEETS'::"SourceType"
  AND config -> 'columns' -> 'onAfter' IS NULL;

COMMIT;
