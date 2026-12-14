-- Takes apart 40 "multi-day events" the same-title linker made out of ordinary
-- consecutive runs ("Glasgow H3 #2216", "Dead Whores", "HOBO H3 Presents"), so
-- each run gets its own Hareline card again. The linker never unlinks, so a
-- re-scrape can't. Picked by hand from the 55 linker series live on two days
-- (2026-12-14); the real event weekends stay linked. No source states any of
-- these series (no RawEvent with a seriesId), and the guards re-check that.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Detach the later runs: (run, the run it was filed under).
UPDATE "Event" AS c
SET "parentEventId" = NULL, "updatedAt" = now() AT TIME ZONE 'utc'
FROM (
  VALUES
    ('cmvn4ftze002904l2dp7ronfz', 'cmvn4ftsq002104l27tmuq0jx'), -- Barbados H3: 2026-11-30 under 2026-11-28
    ('cmnoorxw2001404jywk6fp6em', 'cmnoorxv6001204jy527s3ami'), -- Blooming Fools H3: 2026-05-31 under 2026-05-30
    ('cmnoorxy9001804jyybhvibti', 'cmnoorxx8001604jyf00hjz83'), -- Blooming Fools H3: 2026-06-07 under 2026-06-06
    ('cmnoory2t001g04jyoazh8rzt', 'cmnoory1o001e04jy77qsxrnm'), -- Blooming Fools H3: 2026-06-29 under 2026-06-27
    ('cmvv1lqh0002f04ii97x78dfl', 'cmnooryfa002604jymym76hr0'), -- Blooming Fools H3: 2026-11-01 under 2026-10-31
    ('cmnooryl6002i04jy33qk2644', 'cmnooryk0002g04jy9mearlwx'), -- Blooming Fools H3: 2026-12-26 under 2026-12-24
    ('cmvlebyuj000q04l3qjjqlwgr', 'cmwec18vd002m08jrxq82bcuf'), -- BruH3: 2026-12-13 under 2026-12-12
    ('cmqqcyu2g003104jygkhvwiti', 'cmqqcyu1f002z04jyrzwutrj8'), -- Capital H3: 2026-11-30 under 2026-11-28
    ('cmu9j2g2i001a04l947eaop7q', 'cmu9j2g1s001804l930adswo8'), -- DWH3: 2027-05-17 under 2027-05-16
    ('cmu9j2g5z001i04l9z68ugyaq', 'cmu9j2g53001g04l9r6yxdy4v'), -- DWH3: 2027-07-18 under 2027-07-17
    ('cmu9j2g80001m04l9evyxvmin', 'cmu9j2g72001k04l97kyyti4v'), -- DWH3: 2027-08-17 under 2027-08-15
    ('cmu9j2g9d001q04l9yexivd66', 'cmu9j2g8n001o04l94903g2ln'), -- DWH3: 2027-09-19 under 2027-09-17
    ('cmv9ysqqk000e04icmbdrikj8', 'cmv9ysqgj000c04icouf8kyw2'), -- Edinburgh H3: 2026-11-01 under 2026-10-31
    ('cmwjow39t000o07jq1jbvyivk', 'cmw9osxaw002c08jn0xry7ah9'), -- Edinburgh H3: 2026-12-01 under 2026-11-29
    ('cmme23bk7004u04la32inb8no', 'cmme23bjo004s04lav28fk70k'), -- El Paso H3: 2026-08-25 under 2026-08-23
    ('cmwz8bgqb001s08lcy9x0bdsg', 'cmwz8bgo4001q08lcpt44mg9z'), -- FH3: 2026-12-06 under 2026-12-05
    ('cmpbc0guc000704jpux8af963', 'cmp2rdlqj006q04l86iihm07n'), -- Glasgow H3: 2026-05-31 under 2026-05-30
    ('cmpe6wcsq000b04l8waie1s2z', 'cmp2rdlqj006q04l86iihm07n'), -- Glasgow H3: 2026-06-01 under 2026-05-30
    ('cms4uf8eo001404lcs3d3dh95', 'cmqi78n0x001h04js9k7o8422'), -- Glasgow H3: 2026-08-24 under 2026-08-22
    ('cms4uf8jk001604lcxc0esc80', 'cmqpcfuz1001904la9ltcntom'), -- Glasgow H3: 2026-08-31 under 2026-08-29
    ('cmuyaoocz001i04l5vth9n5h0', 'cmu75bi4e001804las19f7wo1'), -- Glasgow H3: 2026-11-02 under 2026-10-31
    ('cmwtgdg3b001a08i9gh637er8', 'cmuyaop88001s04l5secxst6a'), -- Glasgow H3: 2026-12-14 under 2026-12-13
    ('cmwlasts9001k07jkezlk4z8q', 'cms6e8n68002q04liyup63vjf'), -- HOBO H3: 2026-11-28 under 2026-11-26
    ('cmp325xb5003h04k1q54ku8rv', 'cmmgfkmtx002804l5bo46blr9'), -- Hollyweird: 2026-05-31 under 2026-05-29
    ('cmpo2shhc000u04ibubjjeqhu', 'cmpo2shgo000s04ibectsjuv4'), -- Kowloon H3: 2026-11-22 under 2026-11-21
    ('cmpo2shhy000w04ibi9sgmilw', 'cmpo2shgo000s04ibectsjuv4'), -- Kowloon H3: 2026-11-23 under 2026-11-21
    ('cmtqh8xtv001m04lconb63ciw', 'cmtqh8xs2001i04lc9o723w61'), -- Lune Valley H3: 2026-10-26 under 2026-10-25
    ('cmn1zq4mr008e04l6hq2kx3ed', 'cmsiav6wy001z04l1plou42ht'), -- MH3: 2026-08-09 under 2026-08-07
    ('cmpd4e501003a04iif3y1yjnw', 'cmplp14dc003004jubmq6fcq1'), -- Samurai H3: 2026-06-14 under 2026-06-13
    ('cmnqj7zkf000404jsnj3gjvz8', 'cmplp14q5003204juw9ihf2wi'), -- Samurai H3: 2026-07-05 under 2026-07-04
    ('cmtgaoegj009c04l2y49zlbq1', 'cmria3ohn005a04juaiqddzsy'), -- Samurai H3: 2026-09-20 under 2026-09-19
    ('cmtgaof59009g04l2waidc1dt', 'cmtrq75uf003h04l4rqbokm0d'), -- Samurai H3: 2026-10-25 under 2026-10-24
    ('cmw6w1nba002v08icevjthzvn', 'cmw8bhh1n002v08jy42wkxw4p'), -- Samurai H3: 2026-11-22 under 2026-11-21
    ('cmx0wazuo005508k0f099xubz', 'cmx0wazik005308k0374oabqf'), -- Samurai H3: 2026-12-13 under 2026-12-12
    ('cmprftgzh000gdghny3vvuzy9', 'cmprftgue000edghn2xjljevt'), -- ZH3: 2026-07-04 under 2026-07-02
    ('cmprfthtn000sdghn87m2m0uq', 'cmprfthoe000qdghn9r0a069m'), -- ZH3: 2026-08-01 under 2026-07-30
    ('cmq4bv9dx004f04lbv6eant1w', 'cmq1gzkjx000504l53ljdlcoy'), -- ZH3: 2026-09-05 under 2026-09-03
    ('cmuhiayvd004f04l5r8wq0zzy', 'cmuhiayqq004d04l5gok7sa55'), -- ZH3: 2026-10-03 under 2026-10-01
    ('cmuhib0mt005504l5ivo2s14h', 'cmuhib0lt005304l5161gnakq'), -- ZH3: 2026-12-05 under 2026-12-03
    ('cmuhib1a5005h04l5ybgda348', 'cmuhib195005f04l548ses52j'), -- ZH3: 2027-01-02 under 2026-12-31
    ('cmuhib1rt005v04l5tfdxkvww', 'cmuhib1qv005t04l5fvywi8vk'), -- ZH3: 2027-02-06 under 2027-02-04
    ('cmvk373ov005n04leuqfektaf', 'cmvedfnwf008n04l624f2ybna') -- ZH3: 2027-03-06 under 2027-03-04
) AS v(child_id, parent_id)
WHERE c.id = v.child_id
  AND c."parentEventId" = v.parent_id
  AND NOT EXISTS (
    SELECT 1 FROM "RawEvent" r
    WHERE r."eventId" = v.parent_id AND r."rawData" ->> 'seriesId' IS NOT NULL
  );

-- The first runs are ordinary runs again: no range, no series badge. A run that
-- still has something under it is left alone. HOBO's Thursday trail keeps the
-- end date its own source states (it runs past midnight).
UPDATE "Event" AS p
SET "isSeriesParent" = false,
    "endDate" = CASE WHEN p.id = 'cms6e8n68002q04liyup63vjf' THEN TIMESTAMP '2026-11-27 12:00:00' END,
    "updatedAt" = now() AT TIME ZONE 'utc'
WHERE p."isSeriesParent"
  AND p.id IN (
    'cmvn4ftsq002104l27tmuq0jx',
    'cmnoorxv6001204jy527s3ami',
    'cmnoorxx8001604jyf00hjz83',
    'cmnoory1o001e04jy77qsxrnm',
    'cmnooryfa002604jymym76hr0',
    'cmnooryk0002g04jy9mearlwx',
    'cmwec18vd002m08jrxq82bcuf',
    'cmqqcyu1f002z04jyrzwutrj8',
    'cmu9j2g1s001804l930adswo8',
    'cmu9j2g53001g04l9r6yxdy4v',
    'cmu9j2g72001k04l97kyyti4v',
    'cmu9j2g8n001o04l94903g2ln',
    'cmv9ysqgj000c04icouf8kyw2',
    'cmw9osxaw002c08jn0xry7ah9',
    'cmme23bjo004s04lav28fk70k',
    'cmwz8bgo4001q08lcpt44mg9z',
    'cmp2rdlqj006q04l86iihm07n',
    'cmqi78n0x001h04js9k7o8422',
    'cmqpcfuz1001904la9ltcntom',
    'cmu75bi4e001804las19f7wo1',
    'cmuyaop88001s04l5secxst6a',
    'cms6e8n68002q04liyup63vjf',
    'cmmgfkmtx002804l5bo46blr9',
    'cmpo2shgo000s04ibectsjuv4',
    'cmtqh8xs2001i04lc9o723w61',
    'cmsiav6wy001z04l1plou42ht',
    'cmplp14dc003004jubmq6fcq1',
    'cmplp14q5003204juw9ihf2wi',
    'cmria3ohn005a04juaiqddzsy',
    'cmtrq75uf003h04l4rqbokm0d',
    'cmw8bhh1n002v08jy42wkxw4p',
    'cmx0wazik005308k0374oabqf',
    'cmprftgue000edghn2xjljevt',
    'cmprfthoe000qdghn9r0a069m',
    'cmq1gzkjx000504l53ljdlcoy',
    'cmuhiayqq004d04l5gok7sa55',
    'cmuhib0lt005304l5161gnakq',
    'cmuhib195005f04l548ses52j',
    'cmuhib1qv005t04l5fvywi8vk',
    'cmvedfnwf008n04l624f2ybna'
  )
  AND NOT EXISTS (SELECT 1 FROM "Event" c WHERE c."parentEventId" = p.id);

-- Newcastle H3's 2000th weekend is real, but Wednesday's weekly run #2007 was
-- made its parent, so the weekend showed as "Newcastle H3 #2007". Friday's pre
-- lube takes over as parent.
UPDATE "Event"
SET "parentEventId" = NULL,
    "isSeriesParent" = true,
    "endDate" = TIMESTAMP '2027-04-04 12:00:00',
    "updatedAt" = now() AT TIME ZONE 'utc'
WHERE id = 'cmw4aglqv001k07l4kykgpzkj' AND "parentEventId" = 'cmw4aglpt001i07l42mppxk12';

UPDATE "Event"
SET "parentEventId" = 'cmw4aglqv001k07l4kykgpzkj', "updatedAt" = now() AT TIME ZONE 'utc'
WHERE "parentEventId" = 'cmw4aglpt001i07l42mppxk12'
  AND EXISTS (SELECT 1 FROM "Event" p WHERE p.id = 'cmw4aglqv001k07l4kykgpzkj' AND p."isSeriesParent");

UPDATE "Event" AS p
SET "isSeriesParent" = false, "endDate" = NULL, "updatedAt" = now() AT TIME ZONE 'utc'
WHERE p.id = 'cmw4aglpt001i07l42mppxk12' AND p."isSeriesParent"
  AND NOT EXISTS (SELECT 1 FROM "Event" c WHERE c."parentEventId" = p.id);

COMMIT;
