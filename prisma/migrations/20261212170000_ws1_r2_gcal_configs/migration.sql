-- WS1 round 2, part 1 (2026-12-12): six Google Calendar source configs, and the four event rows a
-- scrape can't put right. Refs #3492 #3493 #3494 #3495 #3500 #3501 #3518 #3519 #3522 #3524 #3525
-- #3527 #3528.
--
-- 1. Merge each source's changed keys into its config (other keys untouched). Mirrors
--    prisma/seed-data/sources.ts. Two keys are new in the same release:
--    `descriptionRunNumberWins` (LBH3) and `titleLocationFillEmpty` (City of Exeter). The scrapes
--    after the deploy then correct the events inside each source's window.
-- 2. Four rows those scrapes leave wrong:
--    * #3524 KAW!H3 2026-12-17 and Aloha H3 2026-10-04: the hare is the end of a title word in
--      brackets ("Did(n’t)", "LAB(ia)"). The adapter now emits no hare, and a field an adapter
--      leaves out keeps its stored value, so clear it.
--    * #3522 LBH3 2027-01-03: Hash Rego owns this row (trust 8), so the calendar's "Run: #2300"
--      can't replace the stored 2299.
--    * #3528 City of Exeter 2026-12-06: the calendar only says "Warren Car Park", which geocodes
--      to a car park near Plymouth, 59 km away. Store the pin the kennel's "Warren Car Park,
--      Woodbury Common" runs have; a scrape keeps it while the venue text is unchanged.
--
-- DATA-ONLY. Every statement is guarded on the values it replaces, so a re-run changes nothing.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Source config ------------------------------------------------------------------------
UPDATE "Source"
SET config = COALESCE("Source".config, '{}'::jsonb) || t.patch,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmleho5fo002o9cm9w64szgr6', '{"kennelPatterns":[["Boston Ball\\s*Buster|\\bBall\\s*Buster\\b|BoBBH3|B3H4|BBH3","bobbh3"],["Beantown","beantown"],["Pink Taco|PT2H3|PTT\\s*H3|\\bTaco\\b","pink-taco"],["\\bZigZag\\b|Zig Zag|ZZH3","zigzag"],["\\bE4B\\b|Eager\\s*4\\s*Beaver","e4b"],["^BH3[\\s#\\d]*:","boh3"],["Boston Moo[mn]|Full Moon|\\bMo{2,}[mn]\\b|Mo{2,}m\\b","bos-moon"],["Boston H3|Boston Hash|BoH3|BH3","boh3"],["^Misman meeting\\b","boh3"]]}'::jsonb),
  ('src_coeh3_calendar', '{"titleHarePattern":["^City of Exeter H3\\s-\\s[^-]+?\\s-\\s(\\S[^-]*)$","^City of Exeter Hash\\s+[^-,]+?\\s(Belltoll|Blobby|Bollards|Brillo|Groucho|Happy Snapper|Hotlips|Mouthful|No Butt|Oddbitz|Paperwork|Sorepoint|Speedy|Spocky|Stix|Tampa|Twin Peaks|Wide(?: Receiver)?|Woodpecker|Zoot)$"],"titleLocationPattern":["^City of Exeter H3\\s-\\s(?!joint\\b|TBC\\b)([^-]+?)(?:\\s-\\s|$)","^City of Exeter Hash,\\s([^,]+?)(?:,|$)","^City of Exeter Hash\\s+([^-,]+)$"],"titleLocationFillEmpty":true}'::jsonb),
  ('cmnev2z5u001vfjhnnd1fzb76', '{"titleHarePattern":["[.]\\s*Hare:\\s*(.+)$","^CH3\\s+\\d+\\s+-\\s+[^-]+\\s+-\\s+(.+)$","^CH3\\s+\\d{3,5}(?:\\s*-\\s*|\\s+)(?![^-]*\\b(?:run|hash|trail|st|station|metro|invasion|memorial|weekend|bbq|birthday|note|summerhouse|prelube|wedding|stop|jyllinge|palindrome|halloween|christmas|xmas|hares?|party(?!\\s+penis))\\b)([A-Za-z0-9ÆØÅæøå][^-]*?)\\s*$","^CH4[\\s#]+\\d{3}\\b\\s*(?:\\(full moon\\))?[\\s-]+[^\\s(-][^-]*\\s-\\s+(?!note\\b|[?])([^-]+)$","^CH4[\\s#-]+(?:full moon)?[\\s#-]*\\d{3}\\b\\s*(?:\\(full moon\\))?\\s*-\\s*(?![^-]*\\b(?:run|hash|trail|st|station|metro|bar|cafe|bodega|kro|plads|birthday|\\d+th|anniversary|memorial|homebrew|full moon|mooning|note|tba|hares?)\\b)([A-Za-z0-9ÆØÅæøå][^-]*)$"],"summaryRunNumberPatterns":["^CH3\\s+(\\d{4})\\b","^CH4\\s+(?:full moon|run)?[\\s-]*(\\d{3})\\b"]}'::jsonb),
  ('cmmzbln7d002is9m9tecnq115', '{"summaryRunNumberPatterns":["^LAH3\\b.*\\bTrail\\s+(\\d{4})\\b"],"runNumberPatterns":["^\\s*LAH3\\s*[-–—]\\s*Trail\\s+(\\d{4})\\b"]}'::jsonb),
  ('cmmzblndx002ks9m9bn84suru', '{"runNumberPatterns":["(?:^|\\n)[ \\t]*Run:[ \\t]*#[ \\t]*(\\d{3,4})\\b","BH3\\s*#\\s*(\\d{3,4})\\b"],"descriptionRunNumberWins":true}'::jsonb),
  ('cmn65fvew001qmfm9cpeekxau', '{"titleHarePattern":["Hare:?\\s+(?!(?:Roulette|Disaster)\\b)(.+?)(?:(?=[-\\u2013\\u2014]\\s*\\S)|\\s*$)","^DST\\s*#?\\s*\\d*\\s*-\\s*(.+)$"],"summaryRunNumberPatterns":["^SH3[\\s#]*(\\d{2,4})[A-Z]?\\b","^DST[\\s#]*(\\d{2,4})\\b"],"titleStripPatterns":["^SH3[\\s#]*\\d+(?!\\d|\\s?[A-Z]\\s*(?:$|[-:]))\\s*[-:]?\\s*","^FM[\\s#]*\\d+\\s*-?\\s*"]}'::jsonb)
) AS t(id, patch)
WHERE "Source".id = t.id AND "Source".type = 'GOOGLE_CALENDAR'::"SourceType"
  AND "Source".config || t.patch <> "Source".config;

-- 2. Event rows -----------------------------------------------------------------------------
-- #3524: hares read from the end of a title word
UPDATE "Event" e
SET "haresText" = NULL, "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM (VALUES
  ('cmmqbfivg00d604l2sg8pqm8y', 'n’t'),
  ('cmup8ynne001n04l2wdx2jxcc', 'ia')
) AS t(id, stored)
WHERE e.id = t.id AND e."haresText" = t.stored;

-- #3522: LBH3's 2300th run
UPDATE "Event"
SET "runNumber" = 2300, "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmpn0if0f01u504jrs3lckc8g' AND "runNumber" = 2299;

-- #3528: Warren Car Park is on Woodbury Common
UPDATE "Event"
SET "locationName" = 'Warren Car Park',
    "locationAddress" = 'https://www.google.com/maps/search/?api=1&query=Warren%20Car%20Park',
    latitude = 50.6852212,
    longitude = -3.3587685,
    "locationCity" = 'Colaton Raleigh, England',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmxitrcj9002008lbtdkrve6w' AND "locationName" IS NULL AND latitude IS NULL;

COMMIT;
