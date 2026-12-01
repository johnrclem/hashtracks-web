-- SFH3: full descriptions for past runs the old hareline left short (2026-12-01). Refs #3133.
--
-- Before #3197 the SFH3 hareline (trust 9) sent only the run page's Comment as the description,
-- and the SFH3 iCal feed (trust 8) can only fill empty fields. So a run that passed before #3197
-- kept "Comment: …" while the feed's row for it has the Hare, Directions, Prelube and On On On
-- lines. Upcoming runs were rebuilt by the first hareline scrape after #3197; past runs have left
-- the hareline and never are. This gives them the description the run page gives now.
-- The feed is built from the same SFH3 database as the run pages, so its latest row is the
-- newest text the feed showed for a run, minus the Comment. Each new description only adds to
-- the stored one.
-- 1. A Comment-only description, where the feed's text starts with a field label: the feed's
--    text, then the Comment (unless the feed's text already ends with it). Skipped when the feed
--    carries a different Comment.
--    The field labels are the run page's (DESCRIPTION_LABELS in
--    src/adapters/html-scraper/sfh3-detail-enrichment.ts).
-- 2. A description the feed's text extends by whole paragraphs ("Hare: X" vs
--    "Hare: X\n\nOn On On: Y"): the feed's text.
-- Rows where the two differ otherwise (East Bay's own feed, text edited after the run) are left
-- alone: telling which text is newer needs a field-ownership rule in merge, a deferred follow-up
-- (#3197), not a one-shot repair.
-- Every statement is guarded by the value it replaces, so a re-run is a no-op.
BEGIN;
SET LOCAL lock_timeout = '5s';

WITH feed AS (
  SELECT DISTINCT ON (r."eventId") r."eventId", r."rawData"->>'description' AS text
  FROM "RawEvent" r
  JOIN "Source" s ON s.id = r."sourceId"
  WHERE s.id = 'cmlrjz08k002dp9m936fal0nw'
    AND s.name = 'SFH3 MultiHash iCal Feed'
    AND r."eventId" IS NOT NULL
  ORDER BY r."eventId", r."scrapedAt" DESC, r.id DESC
)
UPDATE "Event" AS e
SET description = CASE
      WHEN e.description LIKE 'Comment:%' AND right(f.text, length(e.description)) <> e.description
        THEN f.text || E'\n\n' || e.description
      ELSE f.text
    END,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM feed f
WHERE f."eventId" = e.id
  AND e.status = 'CONFIRMED'
  AND f.text ~ '^(Hares?|Directions|Prelube|On On On):'
  AND e.description IS DISTINCT FROM f.text
  AND (
    (
      e.description LIKE 'Comment:%'
      AND e.description !~ E'\n(Hares?|Directions|Prelube|On On On):'
      AND (right(f.text, length(e.description)) = e.description OR f.text NOT LIKE E'%\nComment:%')
    )
    OR (
      e.description NOT LIKE 'Comment:%'
      AND starts_with(f.text, e.description || E'\n\n')
    )
  );

COMMIT;
