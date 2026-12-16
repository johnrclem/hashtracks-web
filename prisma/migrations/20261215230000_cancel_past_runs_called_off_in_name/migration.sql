-- Cancel 18 past runs that their kennels called off in the run's name but that still show as on.
-- Follows #3723, which makes the pipeline cancel such runs while the source still lists them; reconcile
-- never touches past runs, so these stay CONFIRMED unless a migration fixes them.
--
-- DATA-ONLY. Each row is guarded on id, kennel, date and status = 'CONFIRMED', skips admin-locked rows
-- (adminCancelledAt / adminAuditLog), and skips any event with a user check-in (Attendance) or a misman
-- record (KennelAttendance). None had either on 2026-12-15, so a re-run changes nothing.
-- Only status and updatedAt change: the RawEvents (immutable) and the titles stay as scraped.
-- Expected: 18 rows (1 Calgary, 2 Grand Strand, 1 Hogtown, 2 NoDUH, 1 Sembach, 11 Tokyo).
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Event" e
SET status = 'CANCELLED', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmt93d0mh001004l4nts6mlu5', 'ch3-ab',     TIMESTAMP '2026-08-30 12:00:00'),
  ('cmqmgsan8000505jvymnv8ky0', 'gsh3',       TIMESTAMP '2026-04-25 12:00:00'),
  ('cmqgpqkkp004c04law9fffzf1', 'gsh3',       TIMESTAMP '2026-06-20 12:00:00'),
  ('cmp4b522k000z04l23oar9221', 'hogtownh3',  TIMESTAMP '2026-06-06 12:00:00'),
  ('cmoq005g6001nsmhnuumlg5f1', 'noduhhh',    TIMESTAMP '2024-07-29 12:00:00'),
  ('cmoq0216c00cismhno8yh6em1', 'noduhhh',    TIMESTAMP '2026-01-26 12:00:00'),
  ('cmr3rvaye00192phnz17ufkrn', 'sembach-h3', TIMESTAMP '2025-11-01 12:00:00'),
  ('cmqzl3ge100014lhndw6oypo1', 'tokyo-h3',   TIMESTAMP '2021-09-27 12:00:00'),
  ('cmqzl3ife000x4lhnhhoh8qtu', 'tokyo-h3',   TIMESTAMP '2022-01-17 12:00:00'),
  ('cmqzl3ile000z4lhns9p0q0es', 'tokyo-h3',   TIMESTAMP '2022-01-24 12:00:00'),
  ('cmqzl3ipv00114lhnfyr1d1ox', 'tokyo-h3',   TIMESTAMP '2022-01-31 12:00:00'),
  ('cmqzl3iw100134lhn9108v2du', 'tokyo-h3',   TIMESTAMP '2022-02-07 12:00:00'),
  ('cmqzl3j0o00154lhn32frz393', 'tokyo-h3',   TIMESTAMP '2022-02-14 12:00:00'),
  ('cmqzl3j6f00174lhnbpetcdl3', 'tokyo-h3',   TIMESTAMP '2022-02-21 12:00:00'),
  ('cmqzl3jdv00194lhn9kw5d12m', 'tokyo-h3',   TIMESTAMP '2022-02-28 12:00:00'),
  ('cmqzl3jiq001b4lhn3w4ljl6l', 'tokyo-h3',   TIMESTAMP '2022-03-07 12:00:00'),
  ('cmqzl3jnr001d4lhnbpclv6zk', 'tokyo-h3',   TIMESTAMP '2022-03-14 12:00:00'),
  ('cmqzl3jsd001f4lhnafaaa4x8', 'tokyo-h3',   TIMESTAMP '2022-03-21 12:00:00')
) AS v(id, kennel_code, run_date)
WHERE e.id = v.id
  AND e.date = v.run_date
  AND e.status = 'CONFIRMED'
  AND e."adminCancelledAt" IS NULL
  AND e."adminAuditLog" IS NULL
  AND EXISTS (SELECT 1 FROM "Kennel" k WHERE k.id = e."kennelId" AND k."kennelCode" = v.kennel_code)
  AND NOT EXISTS (SELECT 1 FROM "Attendance" a WHERE a."eventId" = e.id)
  AND NOT EXISTS (SELECT 1 FROM "KennelAttendance" ka WHERE ka."eventId" = e.id);

COMMIT;
