-- Hares read from titles and descriptions (WS-DS, 2026-12-08).
-- Closes #3301 #3296 #3295; also fills past runs for #2966 #3102 #3336.
--
-- Seed changes reach prod only through a migration; the two source configs mirror
-- prisma/seed-data/sources.ts. Every statement is guarded by the value it replaces, so a re-run
-- is a no-op and an admin edit made since is left alone. The configs let the next scheduled
-- scrape fill the runs it still reaches. The two data fixes cover rows no scrape will change:
-- a scrape never clears a stored hare, and the filled runs have left their sources' feeds.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Copenhagen H3 Google Calendar: #3301: "CH3 2765 - Oh My Dog!" and "CH3 2714 Biggles" carry the
-- hare after the run number, and the run number has no "#".
UPDATE "Source"
SET config = config || '{"titleHarePattern":["[.]\\s*Hare:\\s*(.+)$","^CH3\\s+\\d+\\s+-\\s+[^-]+\\s+-\\s+(.+)$","^CH3\\s+\\d{3,5}(?:\\s*-\\s*|\\s+)(?![^-]*\\b(?:run|hash|trail|st|station|metro|invasion|memorial|weekend|bbq|birthday|note|summerhouse|prelube|wedding|stop|jyllinge|palindrome|halloween|christmas|xmas|hares?|party(?!\\s+penis))\\b)([A-Za-z0-9ÆØÅæøå][^-]*?)\\s*$"],"summaryRunNumberPatterns":["^CH3\\s+(\\d{4})\\b"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Copenhagen H3 Google Calendar' AND type = 'GOOGLE_CALENDAR'::"SourceType"
  AND config->'titleHarePattern' = '["[.]\\s*Hare:\\s*(.+)$","^CH3\\s+\\d+\\s+-\\s+[^-]+\\s+-\\s+(.+)$"]'::jsonb
  AND config->'summaryRunNumberPatterns' IS NULL;

-- Capital Hash Calendar: #3296: "CH3 - <hare>" and "Run #N <hare>" titles; #3295: the hare before a
-- street number never crosses a dash or "#", and a run number is never read as an address.
UPDATE "Source"
SET config = config || '{"titleHarePattern":["^(?!Run\\b)([^-#]+?)\\s+\\d+\\s+[A-Z]","^CH3?\\s*-\\s*(?![^-.(]*\\b(?:run|weekend|away|agpu|father|christmas|xmas|founders|hash|restaurant|potluck)\\b)([A-Za-z][^-.(]*?)\\s*(?:[-.(]|$)","^Run\\s*#\\s*\\d+\\s+(?![^-.(]*\\b(?:run|monday|nights?|public|holiday|vacant|agpu|restaurant|founders|christmas|xmas|weekend|away|start)\\b)([A-Za-z][^-.(]*?)\\s*$"],"titleLocationPattern":"(?:^|\\s)(\\d+\\s+.+?)\\.?\\s*$","titleStripPatterns":["^CH3?$","^Run\\s*#\\s*\\d+$"]}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Capital Hash Calendar' AND type = 'GOOGLE_CALENDAR'::"SourceType"
  AND config->'titleHarePattern' = '"^(.+?)\\s+\\d+\\s+[A-Z]"'::jsonb
  AND config->'titleLocationPattern' = '"(\\d+\\s+.+?)\\.?\\s*$"'::jsonb
  AND config->'titleStripPatterns' IS NULL;

-- #3295: text stored as hares that is a theme, a venue note or a bracketed aside (19 Capital runs,
-- 2015-2026), and Copenhagen's "30Kr" (hash cash). Re-read with the new code, none of these titles
-- names a hare, and a scrape never clears a stored hare. Event ids come from the prod dry run; each row
-- is also matched on its exact stored haresText, so on any other database these statements change nothing.
UPDATE "Event" e
SET "haresText" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmof6u4d900530qhnioljgdiv', 'AGAIN'),
  ('cmof6uxmg00b70qhnwu1eo9zg', 'ish'),
  ('cmof6v9fj00dp0qhndd7jl3v3', 'Labour Day Public Holiday'),
  ('cmof6wkev00nx0qhnlh4mlcbp', 'usual spot'),
  ('cmof6wql500q50qhnqwdv0ns3', 'PP’s'),
  ('cmof6wqpo00q70qhn0pxycnne', 'note special time'),
  ('cmof6wr8300qf0qhn9b3fzrus', 'watch  the run'),
  ('cmof6ws0000qp0qhn8mnvq81b', 'and an ugly sight it will be'),
  ('cmof6wssd00qz0qhnncc95obl', 'who is April?'),
  ('cmof6wtrc00rb0qhn3lhq3r42', 'Forde'),
  ('cmof6wtvv00rd0qhnzqkhfsa7', 'for sacrifice?'),
  ('cmof6wu5t00rh0qhnddbjgiqo', 'the Flagon in a safari suit?'),
  ('cmof6wuoi00rp0qhnqsmios2g', 'and doesn’t he love it'),
  ('cmof6wusu00rr0qhnwv28fa82', 'bucket'),
  ('cmof6wyah00t90qhnh9iymdwc', 'PT'),
  ('cmomzhc62004004joo1ohuo52', 'who has been volunteered by HF'),
  ('cmqqcytt2002i04jyzgrvrp4l', 'Joint run with Belconnen Hash.'),
  ('cmomzhciq004i04jo5jjh3mhr', 'Pink Pussy run'),
  ('cmp94t190001004lbb46jmtg4', 'Christmas run'),
  ('cmof6f92t01jdfdhnqe60gpxw', '30Kr')
) AS v(id, hares)
WHERE e.id = v.id AND e."haresText" = v.hares;

-- Hares the source lists for runs now past its upcoming-only feed: Essex #2170-#2173 (#2966,
-- #3102; "Hare - Basil" on essexhhh.co.uk/hareline) and BVDH3 #680 (#3336, "Hares Happy
-- Meal/Little Fin").
UPDATE "Event" e
SET "haresText" = v.hares, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmw51w0nk000407jpnpx8q1gi', 'Benny the Lost Duff Diver'),
  ('cmw51w0qp000607jp5zrlx0bz', 'Compressed Fart'),
  ('cmw51w0tw000807jplrctfssm', 'Basil'),
  ('cmw51w0x8000a07jpm8kdvo1k', 'Sir Casey & Blowdry'),
  ('cmmksvtbn006e04joz8pmlne4', 'Happy Meal/Little Fin')
) AS v(id, hares)
WHERE e.id = v.id AND e."haresText" IS NULL;

COMMIT;
