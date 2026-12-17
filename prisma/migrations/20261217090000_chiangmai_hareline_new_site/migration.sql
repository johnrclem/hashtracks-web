-- Chiang Mai harelines moved: every chiangmaihhh.com/<kennel>-hareline/ page now
-- redirects to the chiangmaih3.com home page, so all five sources have failed with
-- "zero events parsed from hareline" since 9 Dec 2026. CH3, CSH3 and CBH3 have
-- hareline pages on the new site (hareline.php?hid=N); CH4 and CGH3 have none, so
-- those two sources are paused (replacedById stays null: paused, not replaced).
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source" SET url = 'http://www.chiangmaih3.com/hareline.php?hid=2'
WHERE id = 'cmnw2rcdc002vsxhndbe36emj' AND url = 'http://www.chiangmaihhh.com/ch3-hareline/';

UPDATE "Source" SET url = 'http://www.chiangmaih3.com/hareline.php?hid=1'
WHERE id = 'cmnw2rcz60031sxhnvi4zxi8o' AND url = 'http://www.chiangmaihhh.com/csh3-hareline/';

UPDATE "Source" SET url = 'http://www.chiangmaih3.com/hareline.php?hid=3'
WHERE id = 'cmnw2rd6o0033sxhne50jc0bn' AND url = 'http://www.chiangmaihhh.com/cbh3-hareline/';

UPDATE "Source" SET enabled = false
WHERE id IN ('cmnw2rcrh002zsxhnmu7dip1v', 'cmnw2rcke002xsxhn1cr8cd7p') AND enabled = true;

COMMIT;
