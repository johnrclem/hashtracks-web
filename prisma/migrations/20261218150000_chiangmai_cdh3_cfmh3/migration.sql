-- Onboard Chiang Mai Diamond Hash House Harriettes (cdh3-cm) and Chiang Mai Full Moon Hash House
-- Harriers (cfmh3-cm). Both have harelines on chiangmaih3.com (hid=5, hid=7) and post every run on the
-- kennels' shared Google Calendar, which 20261218120000_chiangmai_hash_calendar_source added for CH4
-- and CGH3. This adds the two kennels, their aliases, CDH3's schedule rule, the calendar's routing for
-- them and their SourceKennel links. CFMH3 runs near the full moon, so it gets no schedule rule.
-- "cfmh3" is Chicago Full Moon's code, hence "-cm" on both.
--
-- DATA-ONLY. Mirrors prisma/seed-data (kennels.ts, aliases.ts, sources.ts). The "Chiang Mai" region
-- already exists. Idempotent.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Kennels.
INSERT INTO "Kennel" (
  id, "kennelCode", "shortName", slug, "fullName", region, "regionId", country, website,
  "scheduleDayOfWeek", "scheduleTime", "scheduleFrequency", "scheduleNotes", description,
  latitude, longitude, "createdAt", "updatedAt"
)
SELECT
  t.id, t.code, t.short, t.code, t.full_name, r.name, r.id, 'Thailand', t.website,
  t.dow, t.time, t.freq, t.notes, t.descr,
  18.79, 98.99, NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Region" r,
     (VALUES
       ('knl_cdh3_cm', 'cdh3-cm', 'CDH3', 'Chiang Mai Diamond Hash House Harriettes',
        'https://www.chiangmaih3.com/hareline.php?hid=5', 'Tuesday', '4:30 PM', 'Monthly',
        'Second Tuesday of the month, 4:30 PM.',
        'Chiang Mai''s monthly Tuesday Harriettes hash, one of the Chiang Mai kennels listed on chiangmaih3.com.'),
       ('knl_cfmh3_cm', 'cfmh3-cm', 'CFMH3', 'Chiang Mai Full Moon Hash House Harriers',
        'https://www.chiangmaih3.com/hareline.php?hid=7', NULL, '6:30 PM', 'Full Moon',
        'Monthly on an evening near the full moon, usually 6:30 PM.',
        'Chiang Mai''s monthly full-moon evening hash, one of the Chiang Mai kennels listed on chiangmaih3.com.')
     ) AS t(id, code, short, full_name, website, dow, time, freq, notes, descr)
WHERE r.name = 'Chiang Mai'
ON CONFLICT ("kennelCode") DO NOTHING;

-- 2. Aliases. No bare "CFMH3": Chicago Full Moon uses it.
INSERT INTO "KennelAlias" (id, "kennelId", alias)
SELECT 'ka_' || replace(k."kennelCode", '-', '_') || '_' || t.n, k.id, t.alias
FROM "Kennel" k
JOIN (VALUES
  ('cdh3-cm', 1, 'CDH3'), ('cdh3-cm', 2, 'CDH3 Chiang Mai'), ('cdh3-cm', 3, 'Chiang Mai Diamond Hash'),
  ('cdh3-cm', 4, 'Chiang Mai Diamond H3'), ('cdh3-cm', 5, 'Chiang Mai Diamond Hash House Harriettes'),
  ('cfmh3-cm', 1, 'CFMH3 Chiang Mai'), ('cfmh3-cm', 2, 'Chiang Mai Full Moon'),
  ('cfmh3-cm', 3, 'Chiang Mai Full Moon Hash'), ('cfmh3-cm', 4, 'Chiang Mai Full Moon H3'),
  ('cfmh3-cm', 5, 'CM Full Moon H3')
) AS t(code, n, alias) ON k."kennelCode" = t.code
ON CONFLICT ("kennelId", alias) DO NOTHING;

-- 3. Schedule rule (seed scheduleRules), CDH3 only.
INSERT INTO "ScheduleRule" (
  id, "kennelId", rrule, "startTime", confidence, source, "sourceReference",
  "lastValidatedAt", "isActive", "displayOrder", "createdAt", "updatedAt"
)
SELECT
  'sr_cdh3_cm_1', k.id, 'FREQ=MONTHLY;BYDAY=2TU', '16:30', 'MEDIUM'::"ScheduleConfidence",
  'SEED_DATA'::"ScheduleRuleSource", 'KennelSeed.scheduleRules[cdh3-cm]',
  NOW() AT TIME ZONE 'UTC', true, 0, NOW() AT TIME ZONE 'UTC', NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k."kennelCode" = 'cdh3-cm'
ON CONFLICT ("kennelId", rrule, source) DO NOTHING;

-- 4. Calendar routing: CDH3 and CFMH3 patterns, a third hare pattern, the title prefix strip.
UPDATE "Source"
SET config = '{"kennelPatterns":[["\\bCH4\\b","ch4-cm"],["\\bCGH3\\b","cgh3"],["\\bCDH3\\b","cdh3-cm"],["\\bCFMH3\\b","cfmh3-cm"]],"strictKennelRouting":true,"timezone":"Asia/Bangkok","skipPatterns":["#\\s*\\d*X{2,}\\b","\\bNO\\s+RUN\\b"],"titleHarePattern":["\\bHares?\\s*:\\s*(\\S.*)$","\\bRun\\s*#\\s*\\d+\\s*-\\s*((?!.*\\b(?:out\\s*station|birthday|run|hash|crawl|party|christmas|new\\s+year)\\b)\\S.*)$","\\bRun\\s*#\\s*\\d+\\s+(?:Hares?\\s+)?((?!.*\\b(?:out\\s*station|birthday|run|hash|crawl|party|christmas|new\\s+year)\\b)[A-Z].*)$"],"alwaysStripTitleHareSpan":true,"titleStripPatterns":["^.*?\\b(?:CH4|CGH3|CDH3|CFMH3)\\b\\s*-?\\s*(?:Run\\s*#\\s*\\d+)?\\s*-?\\s*"],"summaryIsCanonicalTitle":true}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE name = 'Chiang Mai Hash Google Calendar' AND type = 'GOOGLE_CALENDAR'::"SourceType"
  AND config IS DISTINCT FROM '{"kennelPatterns":[["\\bCH4\\b","ch4-cm"],["\\bCGH3\\b","cgh3"],["\\bCDH3\\b","cdh3-cm"],["\\bCFMH3\\b","cfmh3-cm"]],"strictKennelRouting":true,"timezone":"Asia/Bangkok","skipPatterns":["#\\s*\\d*X{2,}\\b","\\bNO\\s+RUN\\b"],"titleHarePattern":["\\bHares?\\s*:\\s*(\\S.*)$","\\bRun\\s*#\\s*\\d+\\s*-\\s*((?!.*\\b(?:out\\s*station|birthday|run|hash|crawl|party|christmas|new\\s+year)\\b)\\S.*)$","\\bRun\\s*#\\s*\\d+\\s+(?:Hares?\\s+)?((?!.*\\b(?:out\\s*station|birthday|run|hash|crawl|party|christmas|new\\s+year)\\b)[A-Z].*)$"],"alwaysStripTitleHareSpan":true,"titleStripPatterns":["^.*?\\b(?:CH4|CGH3|CDH3|CFMH3)\\b\\s*-?\\s*(?:Run\\s*#\\s*\\d+)?\\s*-?\\s*"],"summaryIsCanonicalTitle":true}'::jsonb;

-- 5. SourceKennel links.
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_chiangmai_hash_gcal_' || replace(k."kennelCode", '-', '_'), s.id, k.id
FROM "Source" s, "Kennel" k
WHERE s.name = 'Chiang Mai Hash Google Calendar' AND s.type = 'GOOGLE_CALENDAR'::"SourceType"
  AND k."kennelCode" IN ('cdh3-cm', 'cfmh3-cm')
ON CONFLICT ("sourceId", "kennelId") DO NOTHING;

COMMIT;
