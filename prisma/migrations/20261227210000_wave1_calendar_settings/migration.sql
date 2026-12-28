-- Settings of twelve sources, mirrored from prisma/seed-data/sources.ts.
-- Refs #3097 #3469 #3786 #3787 #3898 #3915 #3934 #4075 #4076 #4092 #4119 #4145 #4155.
--
-- Each update names only the keys that change and is guarded on their old value, so a re-run changes nothing
-- and a setting edited meanwhile is left alone.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- 1. Settings (12 rows) -----------------------------------------------------------------------------------
-- #3898: all-day entries are its runs without a start time yet.
UPDATE "Source"
SET config = config || '{
  "includeAllDayEvents": true,
  "skipPatterns": [
    "\\bbirthday$"
  ]
}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn3d9ggl000s13m9916tzscg'
  AND NOT config ? 'includeAllDayEvents'
  AND NOT config ? 'skipPatterns';

-- #3934: most of its runs are all-day entries.
UPDATE "Source"
SET config = config || '{
  "includeAllDayEvents": true,
  "skipPatterns": [
    "^Low key \\(Ocean Springs\\) & Survivor"
  ],
  "suppressICalUids": [
    "35pt0nk9gvksv4s5nfdjga8ofb@google.com"
  ]
}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmno3zvom001cdshnvclhh0qh'
  AND NOT config ? 'includeAllDayEvents'
  AND NOT config ? 'skipPatterns'
  AND NOT config ? 'suppressICalUids';

-- #4092: all-day entries, without birthdays and trips abroad.
UPDATE "Source"
SET config = config || '{
  "skipPatterns": [
    "\\bfamily\\s+in\\s+(?:unit\\s+|#\\s*)?\\d+\\b",
    "\\bbirthday$",
    "\\b(?:Phuket|Suriname|PanSoAm|Greece (?:Hash Cat|Sunsail)|Alaska Interhash|Tour through the Balkans|Eurohash|Croatia Sunsail|Pan Asia|Maldives)\\b"
  ],
  "includeAllDayEvents": true
}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmgfh1v40050unm9lh14zxyf'
  AND config->'skipPatterns' = '["\\bfamily\\s+in\\s+(?:unit\\s+|#\\s*)?\\d+\\b"]'::jsonb
  AND NOT config ? 'includeAllDayEvents';

-- #4075, #4076: the calendar gives CH3 and CSH3 the venue their hareline pages leave out.
UPDATE "Source"
SET config = config || '{
  "kennelPatterns": [
    [
      "\\bCH4\\b",
      "ch4-cm"
    ],
    [
      "\\bCGH3\\b",
      "cgh3"
    ],
    [
      "\\bCDH3\\b",
      "cdh3-cm"
    ],
    [
      "\\bCFMH3\\b",
      "cfmh3-cm"
    ],
    [
      "\\bCSH3\\b",
      "csh3"
    ],
    [
      "\\bCH3\\b",
      "ch3-cm"
    ]
  ],
  "locationPatterns": [
    "^Location\\s?[-,:]\\s*([^\\n]+)"
  ],
  "titleHarePattern": [
    "\\bHares?\\s*:\\s*(\\S.*)$",
    "\\bRun\\s*#\\s*\\d+\\s*-\\s*((?!.*\\b(?:out\\s*station|birthday|run|hash|crawl|party|christmas|new\\s+year)\\b)\\S.*)$",
    "\\bRun\\s*#\\s*\\d+\\s+(?:Hares?\\s+)?((?!.*\\b(?:out\\s*station|birthday|run|hash|crawl|party|christmas|new\\s+year)\\b)[A-Z].*)$",
    "#\\s*Run\\s*\\d+\\s+((?!.*\\b(?:birthday|run|hash|crawl|party|christmas)\\b)[A-Z].*)$"
  ],
  "titleStripPatterns": [
    "^.*?\\b(?:CH4|CGH3|CDH3|CFMH3|CSH3|CH3)\\b\\s*-?\\s*(?:Run\\s*#\\s*\\d+|#\\s*Run\\s*\\d+)?\\s*-?\\s*",
    "^Run\\s*#\\s*\\d+\\s*$"
  ],
  "summaryRunNumberPatterns": [
    "#\\s*Run\\s+(\\d+)"
  ],
  "suppressICalUids": [
    "114h5d5jrmnosn6khq3jkqonjk@google.com",
    "2026-10-19-28@chiangmaihhh-export",
    "2026-10-24-31@chiangmaihhh-export",
    "tok6fpflbt7etsc0qnn1tqlvmo@google.com"
  ]
}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'src_chiangmai_hash_gcal'
  AND config->'kennelPatterns' = '[["\\bCH4\\b","ch4-cm"],["\\bCGH3\\b","cgh3"],["\\bCDH3\\b","cdh3-cm"],["\\bCFMH3\\b","cfmh3-cm"]]'::jsonb
  AND config->'locationPatterns' = '["^Location\\s?[-,]\\s*([^\\n]+)"]'::jsonb
  AND config->'titleHarePattern' = '["\\bHares?\\s*:\\s*(\\S.*)$","\\bRun\\s*#\\s*\\d+\\s*-\\s*((?!.*\\b(?:out\\s*station|birthday|run|hash|crawl|party|christmas|new\\s+year)\\b)\\S.*)$","\\bRun\\s*#\\s*\\d+\\s+(?:Hares?\\s+)?((?!.*\\b(?:out\\s*station|birthday|run|hash|crawl|party|christmas|new\\s+year)\\b)[A-Z].*)$"]'::jsonb
  AND config->'titleStripPatterns' = '["^.*?\\b(?:CH4|CGH3|CDH3|CFMH3)\\b\\s*-?\\s*(?:Run\\s*#\\s*\\d+)?\\s*-?\\s*"]'::jsonb
  AND NOT config ? 'summaryRunNumberPatterns'
  AND NOT config ? 'suppressICalUids';

-- #4119: "… - KIMCHI #618" names Kimchi mid-title.
UPDATE "Source"
SET config = config || '{
  "kennelPatterns": [
    [
      "^PPH4|Pikes Peak",
      "pph4"
    ],
    [
      "\\bKimchi\\b",
      "kimchi-h3"
    ],
    [
      "^DIM",
      "dim-h3"
    ]
  ]
}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn0w1bce0019k0m97wdy69nu'
  AND config->'kennelPatterns' = '[["^PPH4|Pikes Peak","pph4"],["^Kimchi","kimchi-h3"],["^DIM","dim-h3"]]'::jsonb;

-- #4155: "HS!WTF? #120".
UPDATE "Source"
SET config = config || '{
  "kennelPatterns": [
    [
      "^SH3\\b|Seattle H3",
      "sh3-wa"
    ],
    [
      "^PSH3\\b|Puget Sound",
      "psh3"
    ],
    [
      "^NBH3\\b|No Balls",
      "nbh3-wa"
    ],
    [
      "^RCH3\\b|Rain City",
      "rch3-wa"
    ],
    [
      "SeaMon",
      "seamon-h3"
    ],
    [
      "^TH3\\b|Tacoma H3|^Tacoma",
      "th3-wa"
    ],
    [
      "^SSH3\\b|South Sound",
      "ssh3-wa"
    ],
    [
      "CUNTh",
      "cunth3-wa"
    ],
    [
      "Taint",
      "taint-h3"
    ],
    [
      "Giggity",
      "giggity-h3"
    ],
    [
      "South End|^SEH3|^SEH5",
      "seh3-wa"
    ],
    [
      "HS!?WTF",
      "hswtf-h3"
    ],
    [
      "Leap Year",
      "leapyear-h3"
    ]
  ]
}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn0t6067001jkym979ej6vnr'
  AND config->'kennelPatterns' = '[["^SH3\\b|Seattle H3","sh3-wa"],["^PSH3\\b|Puget Sound","psh3"],["^NBH3\\b|No Balls","nbh3-wa"],["^RCH3\\b|Rain City","rch3-wa"],["SeaMon","seamon-h3"],["^TH3\\b|Tacoma H3|^Tacoma","th3-wa"],["^SSH3\\b|South Sound","ssh3-wa"],["CUNTh","cunth3-wa"],["Taint","taint-h3"],["Giggity","giggity-h3"],["South End|^SEH3|^SEH5","seh3-wa"],["HSWTF","hswtf-h3"],["Leap Year","leapyear-h3"]]'::jsonb;

-- #3915: sibling kennels' runs go to them, as on the Aloha calendar.
UPDATE "Source"
SET config = config || '{
  "kennelPatterns": [
    [
      "\\bPHH\\b|Pau Hana Hui\\b",
      "phh-hi"
    ],
    [
      "\\bH5\\b|Honolulu H[345]",
      "h5-hi"
    ],
    [
      "Fool Moon|H?FMH3|Hawai.i Full Moon|Full Moon (?:H[34]|Hash|Run|#\\s*\\d)",
      "fool-moon-h3"
    ],
    [
      "^AH3\\b",
      "ah3-hi"
    ]
  ]
}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmn6k23ae000oggm95qj37qth'
  AND NOT config ? 'kennelPatterns';

-- #3786, #3787: neighbours' runs and three personal entries stay out.
UPDATE "Source"
SET config = config || '{
  "silentlySkipPatterns": [
    {
      "pattern": "^(?!.*\\b(?:FEH3|Fort Eustis)\\b)[^#\\d]*\\b(?:TH3|T3H3|RH3|TMFMH3|VBFMH3|BDSM|BDSMH3|STFU|STFUH3|Clam ?H3|HOBO|Fool Moon)\\b"
    },
    {
      "pattern": "^(?!.*\\b(?:FEH3|Fort Eustis)\\b).*\\bTuesday,? Tuesday\\b"
    },
    {
      "pattern": "^\\s*Nearby Event\\s*$",
      "field": "description"
    }
  ],
  "suppressICalUids": [
    "cpi30e1kchi66b9j6oo34b9k75h68bb161j66bb269h36c1pchijcc9kco@google.com",
    "ccqj8p31c5i3gbb16gr3gb9kclhj4bb1cgpjabb16ss32phm6os62d9p70@google.com",
    "cko30dhmccs64b9icoqjab9k70ojab9o6opm4b9m6ssj4c1kc4o62chlc4@google.com"
  ]
}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmse556u001uvkm9ejfaanm5'
  AND NOT config ? 'silentlySkipPatterns'
  AND NOT config ? 'suppressICalUids';

-- #3786: neighbours' runs stay out.
UPDATE "Source"
SET config = config || '{
  "silentlySkipPatterns": [
    {
      "pattern": "^(?!.*\\b(?:FEH3|Fort Eustis)\\b)[^#\\d]*\\b(?:TH3|T3H3|RH3|TMFMH3|VBFMH3|BDSM|BDSMH3|STFU|STFUH3|Clam ?H3|HOBO|Fool Moon)\\b"
    },
    {
      "pattern": "^(?!.*\\b(?:FEH3|Fort Eustis)\\b).*\\bTuesday,? Tuesday\\b"
    }
  ]
}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmse55bl001wvkm911nrfew8'
  AND NOT config ? 'silentlySkipPatterns';

-- #4145: "Isca H3 - No trail" is not a run.
UPDATE "Source"
SET config = config || '{
  "skipPatterns": [
    "^Isca H3\\s*-\\s*No trail$"
  ]
}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmss26p0k000h3ehnakowkvsa'
  AND NOT config ? 'skipPatterns';

-- #3097: no run on the first Wednesday of the month.
UPDATE "Source"
SET config = config || '{
  "rrule": "FREQ=WEEKLY;BYDAY=WE;X-SKIP-NTH=1",
  "defaultDescription": "Wednesday evening trail, except the first Wednesday of the month (drinking practice). Check Facebook for start location."
}'::jsonb,
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmmgfh6pq006aunm97ml2qm5c'
  AND config->'rrule' = '"FREQ=WEEKLY;BYDAY=WE"'::jsonb
  AND config->'defaultDescription' = '"Weekly Wednesday evening trail. Check Facebook for start location."'::jsonb;

-- #3469: malaysiahash.com is gone; the kennel's own page replaces it.
UPDATE "Source"
SET config = config || '{
  "defaultDescription": "Weekly Wednesday evening trail on mainland Penang. Founded 1980. Check the kennel''s Facebook page for trail details."
}'::jsonb,
    url = 'https://www.facebook.com/butterworth.hashhouseharriers',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
WHERE id = 'cmntn2kc1002293hn41q3xc16'
  AND config->'defaultDescription' = '"Weekly Wednesday evening trail on mainland Penang. Founded 1980. Check the malaysiahash.com directory for contact details."'::jsonb
  AND url = 'https://www.malaysiahash.com/#butterworth';

-- 2. The kennels those calendars now feed (5 links) ------------------------------------------------------------
INSERT INTO "SourceKennel" (id, "sourceId", "kennelId")
SELECT 'sk_wave1_' || md5(v.source_id || v.code), s.id, k.id
FROM (VALUES
  ('src_chiangmai_hash_gcal', 'csh3'),
  ('src_chiangmai_hash_gcal', 'ch3-cm'),
  ('cmn6k23ae000oggm95qj37qth', 'fool-moon-h3'),
  ('cmn6k23ae000oggm95qj37qth', 'phh-hi'),
  ('cmn6k23ae000oggm95qj37qth', 'ah3-hi')
) AS v(source_id, code)
JOIN "Source" s ON s.id = v.source_id
JOIN "Kennel" k ON k."kennelCode" = v.code
ON CONFLICT DO NOTHING;

-- 3. The schedule rules behind the kennel pages and Travel ---------------------------------------------------
-- W3H3 (1 row)
UPDATE "ScheduleRule" r
SET rrule = 'FREQ=WEEKLY;BYDAY=WE;X-SKIP-NTH=1',
    notes = 'No run on the first Wednesday of the month (drinking practice)',
    "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = r."kennelId" AND k."kennelCode" = 'w3h3-ga' AND r.source = 'STATIC_SCHEDULE' AND r."isActive"
  AND r.rrule = 'FREQ=WEEKLY;BYDAY=WE';

-- Butterworth (1 row): the rule's source, not the schedule
UPDATE "ScheduleRule" r
SET "sourceReference" = 'https://www.facebook.com/butterworth.hashhouseharriers', "updatedAt" = NOW() AT TIME ZONE 'UTC'
FROM "Kennel" k
WHERE k.id = r."kennelId" AND k."kennelCode" = 'butterworth-h3' AND r.source = 'STATIC_SCHEDULE' AND r."isActive"
  AND r."sourceReference" = 'https://www.malaysiahash.com/#butterworth';

COMMIT;
