-- Point Harrier Central events at their own run page. Refs the adapter change in the same PR.
--
-- A hashruns.org /<kennel>/<runNumber> page names a number, not a run: a kennel that inserts a
-- run renumbers the later ones, and the stored link then shows another run. Upcoming events pick
-- up the permanent /<kennel>/<shortCode> link on their next scrape; past runs are no longer
-- scraped, and the old numbered EventLinks aren't removed by a scrape.
--
-- Short codes read from hashruns.org's global-runs feed on 2026-12-14, and each page's title
-- checked against the event. They never change, so literals are safe at any deploy time.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Main links that show another run. Guarded on the old value.
UPDATE "Event" AS e
SET "sourceUrl" = v.new_url, "updatedAt" = (now() AT TIME ZONE 'UTC')
FROM (VALUES
    ('cmvn4fu0s002b04l2xn58rgpw', 'https://www.hashruns.org/BH3/2358', 'https://www.hashruns.org/BH3/GPNMCZ'), -- barbados-h3 2026-11-14 #2359
    ('cmvn4ftvu002304l2z16zav3u', 'https://www.hashruns.org/BH3/2359', 'https://www.hashruns.org/BH3/FBRKDW'), -- barbados-h3 2026-11-21 #2361
    ('cmvn4ftsq002104l27tmuq0jx', 'https://www.hashruns.org/BH3/2360', 'https://www.hashruns.org/BH3/SDMXJK'), -- barbados-h3 2026-11-28 #2362
    ('cmvn4ftze002904l2dp7ronfz', 'https://www.hashruns.org/BH3/2361', 'https://www.hashruns.org/BH3/UZQXYR'), -- barbados-h3 2026-11-30 #2363
    ('cmvn4fty3002704l2aiij3lmn', 'https://www.hashruns.org/BH3/2362', 'https://www.hashruns.org/BH3/RVEGCA'), -- barbados-h3 2026-12-05 #2364
    ('cmuvk6wje002d04jsdaajrval', 'https://www.hashruns.org/SH3-DE/1295', 'https://www.hashruns.org/SH3-DE/YXQTAA'), -- sembach-h3 2026-11-14 #1294
    ('cmuvk6wks002f04jsjsyhqwp0', 'https://www.hashruns.org/SH3-DE/1296', 'https://www.hashruns.org/SH3-DE/JJLDKL'), -- sembach-h3 2026-11-28 #1295
    ('cmvrcqnm3002104jnsmqwrzxj', 'https://www.hashruns.org/SierraH4/159', 'https://www.hashruns.org/SierraH4/CEZKLT'), -- sierra-h4 2026-11-07 #160
    ('cmur7ppxx001m04jsd3ynh65n', 'https://www.hashruns.org/TH3/2609', 'https://www.hashruns.org/TH3/ZRPSNX'), -- tokyo-h3 2026-12-07 #2610
    ('cmvgxnclu001t04l8ylsnf6gn', 'https://www.hashruns.org/TH3/2610', 'https://www.hashruns.org/TH3/MQLAXN'), -- tokyo-h3 2026-12-14 #2611
    ('cmw2d94j4001j04l0ab8jlw1l', 'https://www.hashruns.org/TH3/2611', 'https://www.hashruns.org/TH3/CEBLYJ'), -- tokyo-h3 2026-12-21 #2612
    ('cmt8wzm1i006u04jr4sd51sky', 'https://www.hashruns.org/TH3/2612', 'https://www.hashruns.org/TH3/NZGTWR'), -- tokyo-h3 2026-12-28 #2613
    ('cmwcdc04c001508lbfq115zz1', 'https://www.hashruns.org/TH3/2613', 'https://www.hashruns.org/TH3/FRDBRT'), -- tokyo-h3 2027-01-11 #2615
    ('cmx506t7q003z08lbsiv0c60z', 'https://www.hashruns.org/TH3/2615', 'https://www.hashruns.org/TH3/FFPAGN'), -- tokyo-h3 2027-01-18 #2616
    ('cmx506t4a003r08lb4vthgc8w', 'https://www.hashruns.org/TH3/2616', 'https://www.hashruns.org/TH3/KLCLXY'), -- tokyo-h3 2027-01-25 #2617
    ('cmx506t6k003w08lbshhtb02x', 'https://www.hashruns.org/TH3/2617', 'https://www.hashruns.org/TH3/GLFQDE'), -- tokyo-h3 2027-03-01 #2619
    ('cmwwdhr2a002m08l4r4kq88vk', 'https://www.hashruns.org/TH3/2615', 'https://www.hashruns.org/TH3/HHKNZZ'), -- tokyo-h3 2027-03-08 #2620
    ('cmwcdc05u001708lb1ubbk0f9', 'https://www.hashruns.org/TH3/2614', 'https://www.hashruns.org/TH3/ZQJHVE') -- tokyo-h3 2027-03-22 #2621
) AS v(id, old_url, new_url)
WHERE e.id = v.id AND e."sourceUrl" = v.old_url;

-- 2. Numbered run links of the same kennel on an event whose main link is already its own
-- hashruns.org page: each one repeats the main link or opens another run. A second run that
-- really is on the event comes back, by short code, on its next scrape.
DELETE FROM "EventLink" AS l
USING "Event" AS e, "Source" AS s
WHERE l."eventId" = e.id
  AND l."sourceId" = s.id
  AND s.type = 'HARRIER_CENTRAL'
  AND l.url ~ '^https://www\.hashruns\.org/[^/]+/[0-9]+$'
  AND e."sourceUrl" LIKE 'https://www.hashruns.org/%'
  AND split_part(l.url, '/', 4) = split_part(e."sourceUrl", '/', 4);

-- 3. Where another source owns the main link: a numbered run link that doesn't match the event's
-- run number, when the event also has one that does (Morgantown H3).
DELETE FROM "EventLink" AS l
USING "Event" AS e, "Source" AS s
WHERE l."eventId" = e.id
  AND l."sourceId" = s.id
  AND s.type = 'HARRIER_CENTRAL'
  AND l.url ~ '^https://www\.hashruns\.org/[^/]+/[0-9]+$'
  AND split_part(l.url, '/', 5) <> e."runNumber"::text
  AND EXISTS (
    SELECT 1 FROM "EventLink" AS good
    WHERE good."eventId" = l."eventId"
      AND good."sourceId" = l."sourceId"
      AND good.url ~ '^https://www\.hashruns\.org/[^/]+/[0-9]+$'
      AND split_part(good.url, '/', 5) = e."runNumber"::text
  );

COMMIT;
