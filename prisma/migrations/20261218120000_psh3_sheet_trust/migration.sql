-- PSH3 (#3636): the Puget Sound H3 hareline sheet is the kennel's own record of run numbers and
-- hares, but the WA Hash calendar had the same trust (7). Its "PSH3 #? (NAGPU)" placeholders send
-- an explicit blank run number (and the theme in brackets as hares), and their newer copies
-- overwrote the sheet's values. SeaMon's sheet is already trust 8 over the same calendar.
--
-- 1. Raise the sheet to trust 8, mirroring prisma/seed-data/sources.ts.
-- 2. Restore the run numbers the calendar blanked on upcoming runs, and the hares it replaced with
--    a theme name on 2026-12-30 (NAGPU #46) and 2027-03-26 (AGPU #46), from the sheet's latest
--    copy of each row. The repaired events move to trust 8 so the calendar only fills their empty
--    fields from now on. Each statement is guarded on the row's current values, so a re-run
--    changes nothing.
--
-- DATA-ONLY.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET "trustLevel" = 8,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn0t61h9001zkym9wy1zdqmt' AND name = 'Puget Sound H3 Hareline Sheet' AND "trustLevel" = 7;

-- Run numbers (and, on two theme nights, hares).
UPDATE "Event" e
SET "runNumber" = v.run,
    "haresText" = COALESCE(v.new_hares, e."haresText"),
    "trustLevel" = 8,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmn7s2gpb001308jyagjv5w74', DATE '2026-12-30', 1240, 'NAGPU', 'Jolly Green Knob'::text),
  ('cmnamy5nj000a06l7lewn1o9r', DATE '2027-01-16', 1242, 'Pus Sucker', NULL::text),
  ('cmnamy5of000c06l7nhyq65o1', DATE '2027-02-06', 1243, 'A$$hole', NULL::text),
  ('cmnamy5rv000k06l73u5mch3t', DATE '2027-03-26', 1247, 'AGPU', 'Gallopin'' & MRJ'::text),
  ('cmngcpj99000604l0fhar1tsf', DATE '2027-04-01', 1248, NULL, NULL::text),
  ('cmo0cvdsq000604jsx5ll5fsi', DATE '2027-04-15', 1249, NULL, NULL::text),
  ('cmoud8uwd003m04joslpx9k12', DATE '2027-05-06', 1250, NULL, NULL::text),
  ('cmpedepje003904jsjqnvls59', DATE '2027-05-20', 1251, NULL, NULL::text),
  ('cmpxpvo4d000404l7du95ggrw', DATE '2027-06-03', 1252, NULL, NULL::text),
  ('cmr1sfy64001w04jvsloerxpp', DATE '2027-07-01', 1254, NULL, NULL::text),
  ('cmrlslof2001f04jrrdzje9qt', DATE '2027-07-15', 1255, NULL, NULL::text),
  ('cmsfsujr5001i04jooytkf1cj', DATE '2027-08-05', 1256, NULL, NULL::text),
  ('cmszt0hl8001c04i8x8fqat2c', DATE '2027-08-19', 1257, 'Midget Molester & Gallopin''', NULL::text),
  ('cmtjt6iki001g04ks6ldu4r3a', DATE '2027-09-02', 1258, NULL, NULL::text),
  ('cmu3tcf19001g04jh67u16t0z', DATE '2027-09-16', 1259, NULL, NULL::text),
  ('cmuxtlbjs000u04kzmzggo1wz', DATE '2027-10-07', 1260, NULL, NULL::text),
  ('cmvhtrca1001j04l79hkwptos', DATE '2027-10-21', 1261, NULL, NULL::text),
  ('cmw4osmwf001b08jv743sk1j5', DATE '2027-11-06', 1262, NULL, NULL::text)
) AS v(id, day, run, old_hares, new_hares)
WHERE e.id = v.id
  AND e.date::date = v.day
  AND e."trustLevel" = 7
  AND e.status = 'CONFIRMED'
  AND (e."runNumber" IS NULL OR e."runNumber" = v.run)
  AND e."haresText" IS NOT DISTINCT FROM v.old_hares
  AND (v.new_hares IS NULL OR NOT EXISTS (SELECT 1 FROM "EventHare" h WHERE h."eventId" = e.id))
  AND NOT EXISTS (SELECT 1 FROM "Event" o
                  WHERE o."kennelId" = e."kennelId" AND o."runNumber" = v.run AND o.id <> e.id);

COMMIT;
