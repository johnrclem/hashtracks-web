-- Show the contacts SFH3 run pages share as text, not as base64 (#3465).
--
-- MultiHash serves a hare's email or phone as base64 of the link, and the page's script decodes it
-- for every visitor. The run-page parser stored the base64 in Event.description. It decodes it now,
-- but a scrape only re-reads upcoming runs and some from the last 14 days, so the archive needs this.
--
-- The contacts are decoded here, in the database: this repository is public, so none are written
-- into the file. "PGEg" is base64 for "<a ", which every one of these links starts with. The visible
-- text of each link is the email address or phone number itself.
--
-- Matches nothing on a second run. RawEvents stay as scraped. Expected: 27 rows (marinh3 10, svh3 9,
-- ebh3 7, fch3 1).

BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Event" e
SET description = readable.description,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (
  -- The text around the links, with the nth link put back after the nth piece.
  SELECT ev.id, string_agg(piece.txt || COALESCE(link.txt, ''), '' ORDER BY piece.n) AS description
  FROM "Event" ev
  CROSS JOIN LATERAL regexp_split_to_table(ev.description, 'PGEg[A-Za-z0-9+/]{20,}=*')  -- NOSONAR plsql:S1192
    WITH ORDINALITY AS piece(txt, n)
  LEFT JOIN LATERAL (
    SELECT btrim(regexp_replace(
      regexp_replace(convert_from(decode(code.m[1], 'base64'), 'UTF8'), '<[^>]+>', '', 'g'),
      '\s+', ' ', 'g')) AS txt
    FROM regexp_matches(ev.description, 'PGEg[A-Za-z0-9+/]{20,}=*', 'g') WITH ORDINALITY AS code(m, n)
    WHERE code.n = piece.n
  ) link ON TRUE
  WHERE ev.description ~ 'PGEg[A-Za-z0-9+/]{20,}'
  GROUP BY ev.id
) readable
WHERE e.id = readable.id;

COMMIT;
