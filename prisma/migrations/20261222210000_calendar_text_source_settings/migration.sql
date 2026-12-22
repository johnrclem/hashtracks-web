-- Turn on the calendar text settings added with the readers in src/adapters (Dec 2026): hash cash,
-- hares, venues and trail facts that 13 sources write in sentences or under labels of their own.
-- Refs #3783 #3784 #3801 #3802 #3808 #3837 #3838 #3858 #3863 #3872 #3873 #3874 #3883 #3884 #3886
-- #3887 #3896 #3916 #3937.
--
-- DATA-ONLY. Mirrors prisma/seed-data/sources.ts. Idempotent: each update skips a row that already
-- has the settings, and one that replaces a setting runs only while the old value is still there.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Eugene H3 Calendar
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || '{"titleHarePattern": "👣[\\s:\\-–—]*(?![^🍺]*\\b(?:Exchange|Invihashional|Tutu|Memorial|Hashtravaganza)\\b)(\\S*[A-Za-z].*)", "titleStripPatterns": ["^🌲\\s*", "🍺.*", "👣(?![^🍺]*\\b(?:Exchange|Invihashional|Tutu|Memorial|Hashtravaganza)\\b).*", "👣\\s*"], "titleLocationPattern": "🍺\\s*\\d{1,2}:\\d{2}\\s*[ap]m\\s*-\\s*(\\S.*)", "locationPatterns": ["^Where:\\s*([^\\n]*?,\\s*OR\\s+\\d{5})\\b"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmz0cpke002ezzm9i4km9xvq'
  AND config->'titleHarePattern' = '"👣[\\s:\\-–—]*(\\S.*)"'::jsonb
  AND config->'titleStripPatterns' = '["^🌲\\s*", "🍺.*", "👣.*"]'::jsonb;

-- H5 Google Calendar
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || '{"titleStripPatterns": ["^H5#\\?+\\s*[—–-]\\s*"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmrt6gpq001h4um9v9zr9br5'
  AND NOT COALESCE(config, '{}'::jsonb) @> '{"titleStripPatterns": ["^H5#\\?+\\s*[—–-]\\s*"]}'::jsonb;

-- Foothill H3 Google Calendar
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || '{"proseHarePatterns": ["^[Hh]ares are ([a-z][^.!?\\n]{2,60})$", "\\bhared by ([A-Z][^.!?\\n]{1,60})"], "costPatterns": ["\\bhash cash of (\\$\\d+)", "\\b(no fee) hash\\b"], "onAfterPatterns": ["^On[- ]after will be ([^.!\\n]+?)(?= they have\\b|[.!\\n]|$)"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmzblo34002ss9m9ab8j4lbl'
  AND NOT COALESCE(config, '{}'::jsonb) @> '{"proseHarePatterns": ["^[Hh]ares are ([a-z][^.!?\\n]{2,60})$", "\\bhared by ([A-Z][^.!?\\n]{1,60})"], "costPatterns": ["\\bhash cash of (\\$\\d+)", "\\b(no fee) hash\\b"], "onAfterPatterns": ["^On[- ]after will be ([^.!\\n]+?)(?= they have\\b|[.!\\n]|$)"]}'::jsonb;

-- Houston Hash Calendar
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || '{"proseHarePatterns": ["\\b[Hh]ared by ([A-Z][^.!?\\n]{1,60})", "\\b[Yy](?:our|er) [Hh]ares?,?\\s+([A-Z][^.!?,\\n]{1,50}?)(?= will\\b|, aka\\b|$)"], "costPatterns": ["^(Free) (?:trail|hash)\\b", "\\bBYOB (\\$0)(?!\\d)", "\\bcost for the hash is (free)\\b", "\\bit''s only (\\$\\d+)"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmqb6787001suom93w04xtmg'
  AND NOT COALESCE(config, '{}'::jsonb) @> '{"proseHarePatterns": ["\\b[Hh]ared by ([A-Z][^.!?\\n]{1,60})", "\\b[Yy](?:our|er) [Hh]ares?,?\\s+([A-Z][^.!?,\\n]{1,50}?)(?= will\\b|, aka\\b|$)"], "costPatterns": ["^(Free) (?:trail|hash)\\b", "\\bBYOB (\\$0)(?!\\d)", "\\bcost for the hash is (free)\\b", "\\bit''s only (\\$\\d+)"]}'::jsonb;

-- Gulf Coast H3 Google Calendar
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || '{"locationPatterns": ["^Where this [^:\\n]{0,30}trail lurks:\\s*([^\\n]+)"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmno3zvom001cdshnvclhh0qh'
  AND NOT COALESCE(config, '{}'::jsonb) @> '{"locationPatterns": ["^Where this [^:\\n]{0,30}trail lurks:\\s*([^\\n]+)"]}'::jsonb;

-- Chiang Mai Hash Google Calendar
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || '{"locationPatterns": ["^Location\\s?[-,]\\s*([^\\n]+)"], "costPatterns": ["\\b(no run fee)\\b"], "descriptionMapLink": true}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'src_chiangmai_hash_gcal'
  AND NOT COALESCE(config, '{}'::jsonb) @> '{"locationPatterns": ["^Location\\s?[-,]\\s*([^\\n]+)"], "costPatterns": ["\\b(no run fee)\\b"], "descriptionMapLink": true}'::jsonb;

-- Honolulu H5 Google Calendar
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || '{"readTrailProse": ["h5-hi"], "costPatterns": ["\\bmanuwahi \\((no (?:cost|charge))\\)"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn6k23ae000oggm95qj37qth'
  AND NOT COALESCE(config, '{}'::jsonb) @> '{"readTrailProse": ["h5-hi"], "costPatterns": ["\\bmanuwahi \\((no (?:cost|charge))\\)"]}'::jsonb;

-- Aloha H3 Google Calendar
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || '{"readTrailProse": ["h5-hi"], "costPatterns": ["\\bmanuwahi \\((no (?:cost|charge))\\)"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn6k231a000lggm9uwrx814b'
  AND NOT COALESCE(config, '{}'::jsonb) @> '{"readTrailProse": ["h5-hi"], "costPatterns": ["\\bmanuwahi \\((no (?:cost|charge))\\)"]}'::jsonb;

-- Reading H3 Localendar
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || '{"htmlDescription": true}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmrt6gkx001f4um985z5awif'
  AND NOT COALESCE(config, '{}'::jsonb) @> '{"htmlDescription": true}'::jsonb;

-- Jacksonville H3 Timely iCal
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || '{"trailTypePatterns": ["^EXPECTATIONS:[^\\n]*?\\b(A to [AB])\\b"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmss26pas000l3ehnndvs01zc'
  AND NOT COALESCE(config, '{}'::jsonb) @> '{"trailTypePatterns": ["^EXPECTATIONS:[^\\n]*?\\b(A to [AB])\\b"]}'::jsonb;

-- Phoenix H3 Events
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || '{"harePatterns": ["(?:^|\\n)\\s*Hares?:\\s*([^\\n]+)", "(?:^|\\n)\\s*Hare\\(s\\):\\s*([^\\n]+)", "(?:^|\\n)\\s*With your Hares?(?:\\(s\\))?:\\s*([^\\n]+)"], "costPatterns": ["(?:^|\\n)\\s*Hash\\s*Cash:\\s*([^\\n]+)", "(?:^|\\n)\\s*Bring:\\s*(\\$\\d+)\\s*,"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn2cuzyj000xldm9z956j11k'
  AND NOT COALESCE(config, '{}'::jsonb) @> '{"harePatterns": ["(?:^|\\n)\\s*Hares?:\\s*([^\\n]+)", "(?:^|\\n)\\s*Hare\\(s\\):\\s*([^\\n]+)", "(?:^|\\n)\\s*With your Hares?(?:\\(s\\))?:\\s*([^\\n]+)"], "costPatterns": ["(?:^|\\n)\\s*Hash\\s*Cash:\\s*([^\\n]+)", "(?:^|\\n)\\s*Bring:\\s*(\\$\\d+)\\s*,"]}'::jsonb;

-- Fort Eustis H3 Meetup
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || '{"readTemplateFields": true, "titleRunNumberPatterns": ["^Trail\\s+(\\d{4})\\b"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmse55bl001wvkm911nrfew8'
  AND NOT COALESCE(config, '{}'::jsonb) @> '{"readTemplateFields": true, "titleRunNumberPatterns": ["^Trail\\s+(\\d{4})\\b"]}'::jsonb;

-- DeMon H3 Google Calendar
UPDATE "Source"
SET config = COALESCE(config, '{}'::jsonb) || '{"harePatterns": ["(?:^|\\n)\\s*WHO(?: \\(hares\\))?:[^\\n,]*,[^\\n]*\\baka\\s+([^\\n]+)", "(?:^|\\n)\\s*WHO\\s*\\(?(?:hares?)?\\)?\\s*:?\\s*(.+)", "(?:^|\\n)[^\\n\\w]{0,8}(?:Hares?|Wolves)\\s*[-–:]\\s*(.+)"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn3d9gbt000q13m9z88puxyv'
  AND config->'harePatterns' = '["(?:^|\\n)\\s*WHO\\s*\\(?(?:hares?)?\\)?\\s*:?\\s*(.+)", "(?:^|\\n)[^\\n\\w]{0,8}(?:Hares?|Wolves)\\s*[-–:]\\s*(.+)"]'::jsonb;

COMMIT;
