-- Turn on the calendar text settings added with the readers in src/adapters (Dec 2026): hash cash,
-- hares, venues and trail facts that 13 sources write in sentences or under labels of their own.
-- Refs #3783 #3784 #3801 #3802 #3808 #3837 #3838 #3858 #3863 #3872 #3873 #3874 #3883 #3884 #3886
-- #3887 #3896 #3916 #3937.
--
-- DATA-ONLY. Mirrors prisma/seed-data/sources.ts. Idempotent: a source that already has its settings
-- is skipped, and one whose settings are replaced is changed only while the old values are there.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source" s
SET config = COALESCE(s.config, '{}'::jsonb) || v.settings::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  -- Eugene H3 Calendar
  ('cmmz0cpke002ezzm9i4km9xvq', '{"titleHarePattern": "👣[\\s:\\-–—]*(\\S.*)", "titleStripPatterns": ["^🌲\\s*", "🍺.*", "👣.*"]}', '{"titleHarePattern": "👣[\\s:\\-–—]*(?![^🍺]*\\b(?:Exchange|Invihashional|Tutu|Memorial|Hashtravaganza)\\b)(\\S*[A-Za-z].*)", "titleStripPatterns": ["^🌲\\s*", "🍺.*", "👣(?![^🍺]*\\b(?:Exchange|Invihashional|Tutu|Memorial|Hashtravaganza)\\b).*", "👣\\s*"], "titleLocationPattern": "🍺\\s*\\d{1,2}:\\d{2}\\s*[ap]m\\s*-\\s*(\\S.*)", "locationPatterns": ["^Where:\\s*([^\\n]*?,\\s*OR\\s+\\d{5})\\b"]}'),
  -- H5 Google Calendar
  ('cmmrt6gpq001h4um9v9zr9br5', '{}', '{"titleStripPatterns": ["^H5#\\?+\\s*[—–-]\\s*"]}'),
  -- Foothill H3 Google Calendar
  ('cmmzblo34002ss9m9ab8j4lbl', '{}', '{"proseHarePatterns": ["^[Hh]ares are ([a-z][^.!?\\n]{2,60})$", "\\bhared by ([A-Z][^.!?\\n]{1,60})"], "costPatterns": ["\\bhash cash of (\\$\\d+)", "\\b(no fee) hash\\b"], "onAfterPatterns": ["^On[- ]after will be ([^.!\\n]+?)(?= they have\\b|[.!\\n]|$)"]}'),
  -- Houston Hash Calendar
  ('cmmqb6787001suom93w04xtmg', '{}', '{"proseHarePatterns": ["\\b[Hh]ared by ([A-Z][^.!?\\n]{1,60})", "\\b[Yy](?:our|er) [Hh]ares?,?\\s+([A-Z][^.!?,\\n]{1,50}?)(?= will\\b|, aka\\b|$)"], "costPatterns": ["^(Free) (?:trail|hash)\\b", "\\bBYOB (\\$0)(?!\\d)", "\\bcost for the hash is (free)\\b", "\\bit''s only (\\$\\d+)"]}'),
  -- Gulf Coast H3 Google Calendar
  ('cmno3zvom001cdshnvclhh0qh', '{}', '{"locationPatterns": ["^Where this [^:\\n]{0,30}trail lurks:\\s*([^\\n]+)"]}'),
  -- Chiang Mai Hash Google Calendar
  ('src_chiangmai_hash_gcal', '{}', '{"locationPatterns": ["^Location\\s?[-,]\\s*([^\\n]+)"], "costPatterns": ["\\b(no run fee)\\b"], "descriptionMapLink": true}'),
  -- Honolulu H5 Google Calendar
  ('cmn6k23ae000oggm95qj37qth', '{}', '{"readTrailProse": ["h5-hi"], "costPatterns": ["\\bmanuwahi \\((no (?:cost|charge))\\)"]}'),
  -- Aloha H3 Google Calendar
  ('cmn6k231a000lggm9uwrx814b', '{}', '{"readTrailProse": ["h5-hi"], "costPatterns": ["\\bmanuwahi \\((no (?:cost|charge))\\)"]}'),
  -- Reading H3 Localendar
  ('cmmrt6gkx001f4um985z5awif', '{}', '{"htmlDescription": true, "costPatterns": ["(?:^|\\n)\\s*Hash\\s*Cash:\\s*([^\\n]+)", "(?:^|\\n)\\s*Hash\\s*Cash\\s+(\\$[^\\n]+)"]}'),
  -- Jacksonville H3 Timely iCal
  ('cmss26pas000l3ehnndvs01zc', '{}', '{"trailTypePatterns": ["^EXPECTATIONS:[^\\n]*?\\b(A to [AB])\\b"]}'),
  -- Phoenix H3 Events
  ('cmn2cuzyj000xldm9z956j11k', '{}', '{"harePatterns": ["(?:^|\\n)\\s*Hares?:\\s*([^\\n]+)", "(?:^|\\n)\\s*Hare\\(s\\):\\s*([^\\n]+)", "(?:^|\\n)\\s*With your Hares?(?:\\(s\\))?:\\s*([^\\n]+)"], "costPatterns": ["(?:^|\\n)\\s*Hash\\s*Cash:\\s*([^\\n]+)", "(?:^|\\n)\\s*Bring:\\s*(\\$\\d+)\\s*,"]}'),
  -- Fort Eustis H3 Meetup
  ('cmmse55bl001wvkm911nrfew8', '{}', '{"readTemplateFields": true, "titleRunNumberPatterns": ["^Trail\\s+(\\d{4})\\b"]}'),
  -- DeMon H3 Google Calendar
  ('cmn3d9gbt000q13m9z88puxyv', '{"harePatterns": ["(?:^|\\n)\\s*WHO\\s*\\(?(?:hares?)?\\)?\\s*:?\\s*(.+)", "(?:^|\\n)[^\\n\\w]{0,8}(?:Hares?|Wolves)\\s*[-–:]\\s*(.+)"]}', '{"harePatterns": ["(?:^|\\n)\\s*WHO(?: \\(hares\\))?:[^\\n,]*,[^\\n]*\\baka\\s+([^\\n]+)", "(?:^|\\n)\\s*WHO\\s*\\(?(?:hares?)?\\)?\\s*:?\\s*(.+)", "(?:^|\\n)[^\\n\\w]{0,8}(?:Hares?|Wolves)\\s*[-–:]\\s*(.+)"]}')
) AS v(id, replaces, settings)
WHERE s.id = v.id
  AND COALESCE(s.config, '{}'::jsonb) @> v.replaces::jsonb
  AND NOT COALESCE(s.config, '{}'::jsonb) @> v.settings::jsonb;

COMMIT;
