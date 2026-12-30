-- #3867: read the venue-cell directions and OS grid ref on the West of England run list.
BEGIN;
SET LOCAL lock_timeout = '5s';

UPDATE "Source"
SET config = jsonb_set(
      config::jsonb,
      '{directions}',
      '{"afterComment": "hpageEND", "skipSelector": "span[style*=\"color:blue\"], span[style*=\"#c0c0c0\"]", "gridRefSelector": "td:nth-child(4)"}'::jsonb
    ),
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'West of England Hash Run List'
  AND url = 'https://bristolhash.org.uk/allprint.php'
  AND config IS NOT NULL
  AND NOT (config::jsonb ? 'directions');

COMMIT;
