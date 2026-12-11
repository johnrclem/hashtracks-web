-- WS1 follow-up (2026-12-11): titles and hares a re-scrape can't fix after #3481.
--
-- 1. #3460 stripped any trailing title parenthetical holding "#N", themes included. The first
--    WA Hash and Kyoto H3 scrapes after its deploy stored 18 titles without their theme. #3481
--    keeps such themes again, but for 15 of them the restored row matches a RawEvent stored
--    before #3460, so the scrape treats it as unchanged and the canonical title stays stripped.
--    Each title is restored from that RawEvent.
-- 2. Before #3460 a numbered theme with no hares in the description was stored as the hares
--    ("AGPU #42", "Lump of Coal #12"). Since #3481 the adapter sends no hares for these runs,
--    and no hares means "keep what is there", so the theme stays. Clear it on the 4 runs whose
--    title already carries it in parentheses.
--
-- DATA-ONLY. Every statement is guarded on the value it replaces, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Restore numbered themes to their titles (id, stored title, title the calendar has).
UPDATE "Event" e
SET title = v.new_title, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmvdavhuc000t04ji5jnrdcqm', '#172 Halloween Birthday Run for Chemical Smile', '#172 Halloween Birthday Run for Chemical Smile (Joint Run with KFMH3 #505)'),
  ('cmn0tn21f027804k4nmv8pmvn', 'PSH3 #1141', 'PSH3 #1141 (IRS Run #10 - We''re BAAACCCKKKK!!!)'),
  ('cmn0tnw5902lg04k4nc2hj82e', 'PSH3 #1166', 'PSH3 #1166 (AGPU #43)'),
  ('cmohq8ueo00l7fahn73291z5g', 'PSH3 #1186', 'PSH3 #1186 (NAGPU #44)'),
  ('cmohq9ds300ozfahnzewm0rlc', 'PSH3 #1194', 'PSH3 #1194 (New JGMs, Year #45)'),
  ('cmn0taz82005204i6jp0gkfkr', 'PSH3 #1220', 'PSH3 #1220 (AGPU #45)'),
  ('cmn0tb0uc008604i6fdyl6n28', 'PSH3 #1225', 'PSH3 #1225 (Small Town USA - Black Diamond #1)'),
  ('cmnamy5mi000806l79d4tr0vc', 'PSH3 #1241', 'PSH3 #1241 (Small Town USA - Issaquah #1)'),
  ('cmn0tmsj7022a04k4hpxjfq4y', 'SeaMon H3 #377', 'SeaMon H3 #377 (Brewery Tour - District #1)'),
  ('cmn0tmss9022i04k4g04i9k71', 'SeaMon H3 #378', 'SeaMon H3 #378 (Brewery Tour - District #5)'),
  ('cmn0tmtj9022u04k4rhrsc4tm', 'SeaMon H3 #379', 'SeaMon H3 #379 (Brewery Tour - District #6)'),
  ('cmn0tnqoz02im04k498j8vhx5', 'SeaMon H3 #434', 'SeaMon H3 #434 (Brewery Tour - District #7)'),
  ('cmn0tnrhg02iu04k4cf8qqmy0', 'SeaMon H3 #435', 'SeaMon H3 #435 (Brewery Tour - District #4)'),
  ('cmohq8wp100lqfahnxeo1i3gg', 'SeaMon H3 #485', 'SeaMon H3 #485 (Brewery Tour - District #5)'),
  ('cmohq911f00mhfahndwpq4toa', 'SeaMon H3 #488', 'SeaMon H3 #488 (Brewery Tour - District #1)')
) AS v(id, old_title, new_title)
WHERE e.id = v.id AND e.title = v.old_title;

-- 2. Clear a numbered theme stored as hares where the title already carries it.
UPDATE "Event" e
SET "haresText" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmn0tn0f7026i04k4pc0ctwjv', 'AGPU #42'),
  ('cmn0tmvvl023u04k4ko0wkyve', 'Brewery Tour - District #7'),
  ('cmohq92kl00mqfahnq2xjeeqe', 'Brewery Tour - District #4'),
  ('cmohq8tgk00l1fahn6r7r508v', 'Lump of Coal #12')
) AS v(id, theme)
WHERE e.id = v.id AND e."haresText" = v.theme AND e.title LIKE '%(' || v.theme || ')';

COMMIT;
