-- Move 8 Hanoi H3 pins from the bus pick-up (8 Hai Ba Trung Street) to the trail area the run names.
--
-- Merge geocoded the venue and the pick-up street as one query, and the street won. Each new point is what
-- Google returns for the stored venue text alone, the same query merge now makes; the town label follows it.
--
-- Left as they are: "outside of Hanoi city" (no place named), Hung Yen (Google only offers the whole province)
-- and Lao Cai (an away weekend about 240 km off, with no venue given).
--
-- DATA-ONLY. Each row is guarded on its date, venue name and old pin, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Event" e
SET latitude = v.lat, longitude = v.lng, "locationCity" = v.city,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
    ('cms1zmxv1002704ljia3cgr0t', DATE '2026-08-01', 'Soc Son outside of Hanoi city', 21.0238434::float8, 105.8560678::float8, 21.251791::float8, 105.8407722::float8, 'Soc Son, Ha Noi'),
    ('cmsbzpv10002c04jiwau80ce8', DATE '2026-08-08', 'Bat Trang outside of Hanoi city', 21.0238434::float8, 105.8560678::float8, 20.9837321::float8, 105.9171161::float8, 'Bat Trang, Ha Noi'),
    ('cmtkad90j001304kywnpnvj9i', DATE '2026-09-26', 'Dong Anh town outside of Hanoi city', 21.0238434::float8, 105.8560678::float8, 21.1104525::float8, 105.8642593::float8, 'Dong Anh, Ha Noi'),
    ('cmulfthts002504gxjr5vgfyc', DATE '2026-10-03', 'Thach That town outside of Hanoi city', 21.0238434::float8, 105.8560678::float8, 21.0749441::float8, 105.5650239::float8, 'Thach That, Ha Noi'),
    ('cmw8nrjka000208jn9ciydab5', DATE '2026-11-14', 'Soc son, Ha Noi', 21.0237732::float8, 105.8560018::float8, 21.251791::float8, 105.8407722::float8, 'Soc Son, Ha Noi'),
    ('cmwoe79rm000c08jpfqwcbmas', DATE '2026-11-21', 'Thach That, Ha Noi', 21.0237732::float8, 105.8560018::float8, 21.0749441::float8, 105.5650239::float8, 'Thach That, Ha Noi'),
    ('cmx6yymfd000o08id5pc4e25s', DATE '2026-12-05', 'Soc Son, Ha Noi', 21.0237732::float8, 105.8560018::float8, 21.251791::float8, 105.8407722::float8, 'Soc Son, Ha Noi'),
    ('cmxl9dfgn000k08jshyo4njxj', DATE '2026-12-12', 'Yen Xuan, Ha Noi', 21.0237732::float8, 105.8560018::float8, 20.9855777::float8, 105.4653897::float8, 'Yen Xuan, Ha Noi')
) AS v(id, run_date, venue, old_lat, old_lng, lat, lng, city)
WHERE e.id = v.id
  AND e.date::date = v.run_date
  AND e."locationName" = v.venue
  AND abs(e.latitude - v.old_lat) < 0.00001
  AND abs(e.longitude - v.old_lng) < 0.00001;

COMMIT;
