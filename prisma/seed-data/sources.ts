/**
 * Source seed data — one row per ingest pipeline (HTML_SCRAPER, GOOGLE_CALENDAR,
 * GOOGLE_SHEETS, ICAL_FEED, HASHREGO, HARRIER_CENTRAL, MEETUP, STATIC_SCHEDULE,
 * FACEBOOK_HOSTED_EVENTS). Each row's `config: Json` carries per-adapter knobs.
 *
 * ── Adapter config keys (cross-cutting) ──
 *
 *   futureHorizonDays?: number  (GOOGLE_CALENDAR + STATIC_SCHEDULE)
 *     Forward-window cap for RRULE / lunar / recurring-event expansion, in
 *     days. Default **365** in both adapters. Bounds the worst case when an
 *     audit-driven wide-window scrape (e.g. `options.days = 1500`) reaches
 *     an unbounded RRULE — without this cap a single dormant `FREQ=WEEKLY`
 *     materializes ~8 years of placeholder rows that persist past the
 *     reconciler's pruning window (chicago-h3 `lastEventDate=2034` was the
 *     original incident, #939). The historical back-window is *not* capped
 *     so deep backfills still reach as far as the caller asks.
 *
 *     Override on aggregator calendars that legitimately publish annual
 *     campouts > 12 months out. Don't override on RRULE-heavy umbrella
 *     calendars — that's how the dormant-RRULE pathology re-enters. See
 *     issues #1419 (policy), #1692, #1676, #1704, #1663, #1673 for the
 *     systemic fix that established this policy.
 *
 *   kennelPatterns?: Array<[regex, kennelCode | kennelCode[]]>
 *     For GOOGLE_CALENDAR / iCal / HTML_SCRAPER sources that feed multiple
 *     kennels off one feed. First-match-wins for string tuples; array
 *     tuples are co-host emissions (see adapter-patterns.md §D15).
 *
 *   defaultKennelTag?: string
 *     Fallback kennelCode when no `kennelPatterns` entry matches. Omit on
 *     shared umbrella calendars where unmatched titles should surface as
 *     UNMATCHED_TAGS alerts rather than silently contaminate one kennel.
 *
 * Adapter-specific keys (rrule/lunar/anchorDate/startTime, columns/groupFilter,
 * titleStripPatterns, staleTitleAliases, etc.) are documented next to their
 * adapter implementations and admin validators — search the adapter source.
 */

// ── SHARED SFH3 CONFIG (used by both iCal and HTML sources) ──

const sfh3KennelPatterns: Array<[string, string]> = [
    ["^SFH3", "sfh3"],
    ["^GPH3", "gph3"],
    ["^EBH3", "ebh3"],
    ["^SVH3", "svh3"],
    ["^FHAgnews", "fhac-u"],
    ["^FHAC-U", "fhac-u"],
    ["^Agnews", "agnews"],
    ["^Marin H3", "marinh3"],
    ["^FCH3", "fch3"],
    ["^FMH3", "sffmh3"],
    ["^BARH3", "barh3"],
    ["^VMH3", "vmh3"],
    ["^MWH3", "mwh3"],
    ["^26\\.2H3", "262h3"],
];

const sfh3Config = {
  kennelPatterns: sfh3KennelPatterns,
  defaultKennelTag: "sfh3",
  skipPatterns: ["^Hand Pump", "^Workday"],
};

// The iCal feed omits "Run" from SUMMARY and has no Comment field. Fetch
// /runs/{id} detail pages so the iCal RawEvents land in the merge pipeline
// with the same enriched title + Comment as the HTML_SCRAPER RawEvents
// (the HTML adapter enriches unconditionally).
const sfh3IcalConfig = {
  ...sfh3Config,
  enrichSFH3Details: true,
  // The iCal feed is a rolling window (~3 months back); reconcile must not cancel
  // past runs that age out of it (118 wrongly cancelled by Nov 2026).
  upcomingOnly: true,
  // DTEND is always DTSTART + 3h, a generator default: run pages give only a
  // start time. It went stale when Agnews moved from 17:00 to 18:30 (#3131).
  ignoreEndTime: true,
};

const sfh3KennelCodes = [
  "sfh3", "gph3", "ebh3", "svh3", "fhac-u", "agnews",
  "barh3", "marinh3", "fch3", "sffmh3", "vmh3", "mwh3", "262h3",
];

// ── SHARED PHOENIX CONFIG ──
// Phoenix H3 (phoenixhhh.org): one calendar, served as an iCal feed and as the
// Big Ass Calendar, lists every hash in the valley. First match wins (#3103):
// Wrong Way before Hump, so a "Wrong Way #N: Hump …" theme stays Wrong Way, and
// Hump before Throw Down, so "Hump D'Throwdown" stays Hump D. \bHump\b catches
// "Hump Hash – Saltfire" / "One Last Hump for ’25"; FDTDD is the Friday-the-13th
// hash; BASH titles are "<Month> Bash …". Everything else is a Phoenix H3 special.
const phoenixKennelPatterns: Array<[string, string]> = [
  [String.raw`^LBH\b|Lost Boobs`, "lbh-phx"],
  ["Wrong Way", "wrong-way"],
  [String.raw`Hump D|\bHump\b`, "hump-d"],
  ["Dusk.*Down|FDTDD|Friday the 13th", "fdtdd"],
  [String.raw`\bFull\b.*\bMoon\b`, "fmh3-phx"],
  [String.raw`\bJHOT\b`, "jhot-phx"],
  ["Throw ?down", "tdt-phx"],
  [String.raw`\bPBR\b`, "pbr-phx"],
  [String.raw`\bRising H3\b`, "rising-phx"],
  [String.raw`(?:January|February|March|April|May|June|July|August|September|October|November|December)\b[^#]*\bBash\b|Free Beer Bash|Crank ?wank`, "bash-phx"],
];
const phoenixKennelCodes = [
  "lbh-phx", "hump-d", "wrong-way", "fdtdd",
  "ph3-phx", "fmh3-phx", "jhot-phx", "tdt-phx", "pbr-phx", "rising-phx", "bash-phx",
];

// ── SHARED BRISTOL CONFIG (bristolhash.org.uk hosts three kennels) ──
//
// Same UK locale, same postcode-truncated location parsing across all three;
// the per-source overrides are only the rowSelector, columns, and
// defaultKennelTag. Keeping the base separate avoids per-source duplication
// (and stays under SonarCloud's new-line dup-density gate).

const bristolBase = {
  type: "HTML_SCRAPER" as const,
  trustLevel: 7,
  scrapeFreq: "daily",
  scrapeDays: 90,
};

const bristolConfigBase = {
  containerSelector: "table",
  dateLocale: "en-GB",
  locationTruncateAfter: "uk-postcode",
};

// A Location cell that says the run is off ("No hash this week.", #3376).
const BRISTOL_CANCELLED = [String.raw`^no\s+(?:hash|run)\b`];

// Shared placeholder/CTA strings the Bristol pages emit when no venue is set
// — drop these so the UI shows a true "venue TBD" state instead of leaking
// editorial copy into the location field.
const BRISTOL_LOCATION_OMIT = [
  String.raw`^contact\s+\S.*\s+to\s+set\s+this\s+run\.?$`,
  String.raw`^t\.?b\.?[ad]\.?$`,
  String.raw`^hare\s+(?:wanted|needed)\.?!?$`,
  String.raw`^sign\s+up\s+to\s+hare!?$`,
  String.raw`^hare\s+needed!\s*contact\s+\S.*\.?$`,
];

// Choo-Choo H3 iCal source uses these base fields; spreading them keeps the
// new entry from structurally duplicating other ICAL_FEED rows.
const icalBaseChooChoo = {
  type: "ICAL_FEED" as const,
  trustLevel: 7,
  scrapeFreq: "daily",
  scrapeDays: 365,
};

// ── SHARED SOURCE BUILDERS ──

/**
 * Build a STATIC_SCHEDULE source row from the recurring-slot params. Reduces
 * boilerplate for the dozens of FB-coordinated kennels where the only
 * source is a known weekly/monthly cadence + a Facebook page link.
 *
 * Defaults: trustLevel=3 (FB-only), weekly scrape, 90-day window. Override
 * any of these by passing them in `extra`.
 */
function staticScheduleSource(params: {
  name: string;
  url: string;
  kennelTag: string;
  rrule: string;
  /** Optional anchor for INTERVAL>1 RRULEs (e.g. biweekly) so the
   *  expansion picks the correct week-of. Format: "YYYY-MM-DD". */
  anchorDate?: string;
  startTime?: string;
  defaultTitle: string;
  defaultLocation: string;
  defaultDescription: string;
  extra?: Partial<{ trustLevel: number; scrapeFreq: string; scrapeDays: number }>;
}) {
  const { name, url, kennelTag, rrule, anchorDate, startTime, defaultTitle, defaultLocation, defaultDescription, extra } = params;
  return {
    name,
    url,
    type: "STATIC_SCHEDULE" as const,
    trustLevel: extra?.trustLevel ?? 3,
    scrapeFreq: extra?.scrapeFreq ?? "weekly",
    scrapeDays: extra?.scrapeDays ?? 90,
    config: {
      kennelTag,
      rrule,
      ...(anchorDate ? { anchorDate } : {}),
      ...(startTime ? { startTime } : {}),
      defaultTitle,
      defaultLocation,
      defaultDescription,
    },
    kennelCodes: [kennelTag],
  };
}

// ── SOURCE DATA (PRD Section 8) ──

/**
 * #3786: runs of the kennels around Fort Eustis, by title: "TH3 - Turkey Bowl", "Carpool To
 * RH3 Green Dress", "Tuesday Tuesday Tuesday Trail #979". They have their own sources, or no
 * page here. A run Fort Eustis shares stays: its title names FEH3, or has a number before the
 * other kennel's name ("Trail #2599 with T3H3").
 */
const FEH3_NEIGHBOUR_RUNS = [
  { pattern: String.raw`^(?!.*\b(?:FEH3|Fort Eustis)\b)[^#\d]*\b(?:TH3|T3H3|RH3|TMFMH3|VBFMH3|BDSM|BDSMH3|STFU|STFUH3|Clam ?H3|HOBO|Fool Moon)\b` },
  { pattern: String.raw`^(?!.*\b(?:FEH3|Fort Eustis)\b).*\bTuesday,? Tuesday\b` },
];

export const SOURCES = [
    {
      // hashnyc.com relaunched (2026) on a new "hash-attendance" app; the old
      // `table.past_hashes` / `table.future_hashes` layout the bespoke Cheerio
      // HashNYCAdapter scraped is GONE (verified 2026-08-10 — neither table is in
      // the homepage HTML any more), so that scraper can no longer see any events.
      // The relaunched site publishes a structured iCal feed, so this source moves
      // HTML_SCRAPER → ICAL_FEED on the shared ICalAdapter. Kennel is a reliable
      // SUMMARY prefix ("NYC #2154", "Brooklyn #1185", "GGFM #441: Cold Moon");
      // hares + hash cash live in DESCRIPTION; venue is LOCATION; map pins arrive
      // as maps.app.goo.gl links. The legacy HTML_SCRAPER row is retired (disabled
      // entry below + companion migration `cutover_hashnyc_html_to_ical`, which
      // ALSO provisions THIS row + its SourceKennel links in prod — Vercel runs
      // migrate deploy, not db seed, so a deploy must never leave hashnyc.com with
      // no enabled source). See docs/hashnyc-ical-cutover.md.
      name: "HashNYC Website",
      url: "https://hashnyc.com/public/hareline.ics",
      type: "ICAL_FEED" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Forward hareline — events fall off once they pass, so the reconciler
        // must not read that as a cancellation. (#1263)
        upcomingOnly: true,
        // Ported from the old adapter's KENNEL_PATTERNS, anchored to the start of
        // SUMMARY and ordered most-specific-first (first match wins). Verified
        // against the live feed 2026-08-10 (62 events, 0 unrouted):
        //   * "Queens Black Knights"/"QBK" MUST precede the generic "Queens" —
        //     the feed carries both "QBK #73" and "Queens #249", which are two
        //     separate kennels: QBK → `qbk`, Queens H3 → `queens-h3` (#2650;
        //     hashnyc.com/kennels lists them separately).
        //   * "NAWW" MUST precede "New Amsterdam"/"NAH3"/"NASS" — they are
        //     DISTINCT kennels (nawwh3 runs #387-393, nah3 runs "NASS" #298-304
        //     in prod). The relaunched feed labels the monthly series "NAWW",
        //     matching prod's existing attribution.
        //   * The optional H3 suffixes matter: the relaunch dropped them
        //     ("NYCH3 #2150" → "NYC #2154", "Brooklyn H3" → "Brooklyn"), so the
        //     patterns deliberately match both spellings.
        kennelPatterns: [
          ["^Knickerbocker\\b|^Knick\\b", "knick"],
          ["^Queens Black Knights\\b|^QBK\\b", "qbk"],
          // #3237: the feed now titles NAWW's runs "New Amsterdamn #NNN";
          // "New Amsterdam\b" below can't match the trailing "n".
          [String.raw`^New Amsterdamn\b`, "nawwh3"],
          ["^NAWW(?:H3)?\\b", "nawwh3"],
          ["^New Amsterdam\\b|^NAH3\\b|^NASS\\b", "nah3"],
          ["^Long Island(?:\\s+Lunatics)?\\b|^LIL\\b", "lil"],
          ["^Staten Island\\b|^SI\\b", "si"],
          ["^Drinking Practice\\b", "drinking-practice-nyc"],
          ["^Brooklyn(?:\\s+H3)?\\b|^BrH3\\b|^BKH3\\b", "brh3"],
          ["^Harriettes\\b", "harriettes-nyc"],
          ["^Columbia\\b", "columbia"],
          ["^GGFM\\b", "ggfm"],
          [String.raw`^Queens\b`, "queens-h3"],
          ["^NYC(?:H3)?\\b", "nych3"],
        ],
        defaultKennelTag: "nych3",
        // #3184: special events carry "Fees: members $5 / non-members $5
        // (special event)" instead of a "Hash Cash:" line. costPatterns replaces
        // the adapter's default, so the Hash Cash pattern comes first.
        costPatterns: [
          String.raw`(?:^|\n)\s*Hash\s*Cash:\s*([^\n]+)`,
          String.raw`Fees:\s*(members \$[\d.]+\s*/\s*non-members \$[\d.]+)`,
        ],
      },
      // All 13 kennels the patterns route to stay linked even when a series is
      // dormant in the current feed window (knick / si / columbia / harriettes /
      // drinking-practice / queens-h3 publish sporadically) — the merge guard
      // blocks events for unlinked kennels as SOURCE_KENNEL_MISMATCH. (#1793 / Codex review)
      kennelCodes: ["nych3", "brh3", "nah3", "knick", "lil", "qbk", "queens-h3", "si", "columbia", "harriettes-nyc", "ggfm", "nawwh3", "drinking-practice-nyc"],
    },
    {
      // Retired legacy HTML scraper for hashnyc.com — superseded by the ICAL_FEED
      // row above after the 2026 site relaunch removed the tables it parsed. Kept
      // as a disabled entry so re-seeds hold it disabled (seed identity is
      // (name, type), so this is a distinct row) and it isn't flagged as a stale
      // source. Prod is disabled by the companion migration.
      name: "HashNYC Website",
      url: "https://hashnyc.com",
      type: "HTML_SCRAPER" as const,
      enabled: false,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: { upcomingOnly: true },
      kennelCodes: ["nych3", "brh3", "nah3", "knick", "lil", "qbk", "queens-h3", "si", "columbia", "harriettes-nyc", "ggfm", "nawwh3", "drinking-practice-nyc"],
    },
    {
      name: "Boston Hash Calendar",
      url: "bostonhash@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      // Shared Boston-area calendar — order matters, first match wins.
      // NB: no defaultKennelTag — unmatched titles surface as UNMATCHED_TAGS alerts
      // instead of silently contaminating boh3 (issue #789).
      config: {
        kennelPatterns: [
          ["Boston Ball\\s*Buster|\\bBall\\s*Buster\\b|BoBBH3|B3H4|BBH3", "bobbh3"],
          ["Beantown", "beantown"],
          [String.raw`Pink Taco|PT2H3|PTT\s*H3|\bTaco\b`, "pink-taco"],
          ["\\bZigZag\\b|Zig Zag|ZZH3", "zigzag"],
          ["\\bE4B\\b|Eager\\s*4\\s*Beaver", "e4b"],
          // "BH3: No Man on the Moon" is BH3's run; the Moon is in the hare's name (#3501).
          [String.raw`^BH3[\s#\d]*:`, "boh3"],
          // "MOOOOOOM TRAIL" / "MoooooooooM": any run of o's (Nov 2026 alert triage). The last
          // branch also takes "Hallowmoom trail" (#3500): no other word ends in "moom".
          [String.raw`Boston Moo[mn]|Full Moon|\bMo{2,}[mn]\b|Mo{2,}m\b`, "bos-moon"],
          ["Boston H3|Boston Hash|BoH3|BH3", "boh3"],
          // Bare "Misman meeting(location tbd)" — BH3's, like the "BH3 Misman meeting" rows above.
          [String.raw`^Misman meeting\b`, "boh3"],
        ],
        // #1891: BH3 events carry a "BH3:" title prefix and stash the run
        // number in the description ("BH #2805"). Strip the prefix; pull the
        // run number from the description. (Same precedent as Morgantown #1726.)
        // #3155: Ballbuster H4 (B3H4) titles carry the kennel name ("Ballbuster H4 : no snow trail",
        // "The Taco BellBuster (Ballbuster H4)"); the kennel is already shown.
        titleStripPatterns: [
          String.raw`^BH3:\s*`,
          String.raw`^Ball\s*Buster\s+H4(?!\s*Trail\b)\s*[-:]?\s*`, // "Ballbuster H4 Trail[ #N]" stays whole
          String.raw`\s*\(Ball\s*Buster\s+H4\)$`,
        ],
        runNumberPatterns: [String.raw`BH\s*#\s*(\d+)`],
      },
      kennelCodes: ["boh3", "bobbh3", "beantown", "bos-moon", "pink-taco", "zigzag", "e4b"],
    },
    {
      name: "Summit H3 Spreadsheet",
      url: "https://docs.google.com/spreadsheets/d/1wG-BNb5ekMHM5euiPJT1nxQXZ3UxNqFZMdQtCBbYaMk",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 9999,
      config: {
        sheetId: "1wG-BNb5ekMHM5euiPJT1nxQXZ3UxNqFZMdQtCBbYaMk",
        // onAfter (col 7) is the "On-After" / "On-On" venue; moonName (col 6, Notes)
        // becomes the full-moon kennel's event title (#2334, #2336, #2711).
        // Season tabs are not laid out alike (2009-10 has Photos at col 7), so
        // columnHeaders drops each column from any tab whose header disagrees.
        // startTime (col 5) is "Pack Size": a head count, or the start of a run that differs
        // from the usual one ("11AM start" for New Year's Day, #3949). Only a time is read.
        columns: { runNumber: 0, specialRun: 1, date: 2, hares: 3, location: 4, description: 9, onAfter: 7, moonName: 6, startTime: 5 },
        columnHeaders: { onAfter: ["On-After", "On-On"], moonName: ["Notes"], startTime: ["Pack Size"] },
        // The other export blanks text in a mostly numeric column, "11AM start" included.
        exportTabs: true,
        defaultTitle: "Summit",
        kennelTagRules: { default: "summit", specialRunMap: { "ASSSH3": "asssh3" }, numericSpecialTag: "sfm" },
        startTimeRules: { byDayOfWeek: { "Mon": "19:00", "Sat": "15:00", "Fri": "19:00" }, default: "15:00" },
      },
      kennelCodes: ["summit", "sfm", "asssh3"],
    },
    // --- Summit Full Moon archive (#2335) — provenance-only, NEVER scraped ---
    // The live "Summit H3 Spreadsheet" source above only parses the modern,
    // consistently-laid-out season tabs, so it never returns FM #1–#157 (the
    // shifted pre-2013 tabs). Those runs were recovered by
    // scripts/backfill-sfm-history.ts. Because the live Summit source runs with
    // scrapeDays:9999 and no upcomingOnly, its reconcile window reaches back to
    // 1999 and would CANCEL those sole-source historical events on the next daily
    // scrape. Binding the backfill's RawEvents to THIS separate source instead
    // gives those events an "other source" so reconcile spares them
    // (reconcile.ts other-source guard). `enabled: false` so it's never scraped
    // (no reconcile of its own); `upcomingOnly: true` is belt-and-suspenders if
    // it were ever enabled. Seeder identity is name+type — provision it via a
    // targeted prod upsert alongside the backfill, do not delete it.
    {
      name: "Summit Full Moon H3 Archive",
      url: "https://docs.google.com/spreadsheets/d/1wG-BNb5ekMHM5euiPJT1nxQXZ3UxNqFZMdQtCBbYaMk",
      type: "GOOGLE_SHEETS" as const,
      enabled: false,
      trustLevel: 7,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        // Provenance-only: the historical rows are inserted by the one-shot
        // backfill script, not by scraping this source. upcomingOnly keeps
        // reconcile future-only in the event this is ever enabled.
        upcomingOnly: true,
        sheetId: "1wG-BNb5ekMHM5euiPJT1nxQXZ3UxNqFZMdQtCBbYaMk",
      },
      kennelCodes: ["sfm"],
    },
    {
      name: "Rumson H3 Static Schedule",
      url: "https://www.facebook.com/p/Rumson-H3-100063637060523/",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "rumson",
        rrule: "FREQ=WEEKLY;BYDAY=SA",
        anchorDate: "2026-01-03",
        startTime: "10:17",
        defaultTitle: "Rumson H3 Weekly Run",
        defaultLocation: "Rumson, NJ",
        defaultDescription: "Weekly Saturday morning trail. Check Facebook for start location and hare details.",
      },
      kennelCodes: ["rumson"],
    },
    {
      name: "NOSE Hash Static Schedule (Summer Thursdays)",
      url: "https://www.facebook.com/groups/NOSEHash",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "nose-h3",
        rrule: "FREQ=WEEKLY;BYDAY=TH;BYMONTH=5,6,7,8,9,10",
        startTime: "19:00",
        defaultTitle: "NOSE H3 Weekly Run",
        defaultLocation: "North NJ",
        defaultDescription: "Summer schedule: Thursdays 7pm in North NJ. Check the Facebook group at https://www.facebook.com/groups/NOSEHash for start location.",
      },
      kennelCodes: ["nose-h3"],
    },
    {
      name: "NOSE Hash Static Schedule (Winter Wednesdays)",
      url: "https://www.facebook.com/groups/NOSEHash#winter-wed",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "nose-h3",
        rrule: "FREQ=WEEKLY;BYDAY=WE;BYMONTH=1,2,3,4,11,12",
        startTime: "19:00",
        defaultTitle: "NOSE H3 Weekly Run",
        defaultLocation: "North NJ",
        defaultDescription: "Winter schedule: Wednesdays 7pm in North NJ. Check the Facebook group at https://www.facebook.com/groups/NOSEHash for start location.",
      },
      kennelCodes: ["nose-h3"],
    },
    {
      name: "Princeton NJ Hash Calendar",
      url: "ciqlrdt0v691q1hhp79lidoh24@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        // Shared NJ calendar also has Summit + Rumson placeholder events
        // that don't get updated — only match Princeton's actual runs.
        kennelPatterns: [["^Regular Hash", "princeton-h3"], ["^MDL Hash", "princeton-h3"]],
        // A null default does NOT drop the rest: an unmatched title becomes its own
        // tag and fuzzy-resolves to rumson / summit, raising SOURCE_KENNEL_MISMATCH
        // every scrape (open since May 2026). Skip the recurring sister-kennel
        // reminders explicitly (both kennels have their own sources); any other
        // new title still surfaces as UNMATCHED_TAGS.
        defaultKennelTag: null,
        skipPatterns: [String.raw`^Rumson Hash House Harriers\b`, String.raw`^Summit HHH\b`, String.raw`^SHHH\b`],
        // #2125: the 2nd-Sunday SUMMARY "Regular Hash Day, 2nd Sunday, detail
        // cuming" IS the intended run title (reverses #1934, which had treated
        // it as a placeholder blurb and substituted a default). Prefer the real
        // GCal SUMMARY (cf. #2046 C2H3). `defaultTitle` is retained only as a
        // genuine-empty fallback; a non-empty SUMMARY no longer triggers it.
        defaultTitle: "Princeton H3 Hash",
      },
      kennelCodes: ["princeton-h3"],
    },
    {
      name: "BFM Google Calendar",
      url: "bfmhash@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        kennelPatterns: [
          ["BFM|Ben Franklin|BFMH3", "bfm"],
        ],
        defaultKennelTag: "bfm",
        // Philly H3 Saturday events bleed into BFM's calendar as organizer-level
        // pollution; filter them so BFM's hareline isn't swamped with non-BFM trails.
        skipPatterns: [String.raw`^Philly Hash\b`, String.raw`^Philly H3\b`],
      },
      kennelCodes: ["bfm"],
    },
    {
      name: "Philly H3 Google Calendar",
      url: "36ed6654c946ca632f71f400c1236c45d1bdd4e38c88c7c4da57619a72bfd7f8@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        kennelPatterns: [
          ["Philly Hash|hashphilly|Philly H3", "philly-h3"],
        ],
        defaultKennelTag: "philly-h3",
        // Drop BFM-only events that leak into this shared calendar. BFM has
        // its own BFM Google Calendar + BFM Website sources (trust 8), so
        // skipping rather than re-routing avoids cross-kennel duplicates on
        // the Philly hareline. Anchored to start-of-title so a hypothetical
        // joint trail like "Philly H3 & BFM co-host" is still kept here.
        // Closes #582.
        //
        // #2099 follow-up: the Green Dress weekend is posted as the all-day
        // "PHILLY GREEN DRESS RUN" umbrella event PLUS a string of timed agenda
        // segments on the same date ("Event Check In", "Chalk Talk", "Trail",
        // "Circle", "Dinner", "Dancing with DJ …", "Ruba After Hours"). Each of
        // those segment titles occurs EXACTLY ONCE in the whole calendar (verified
        // 2024–2027), so anchored whole-title skips drop the agenda noise without
        // touching the recurring "Philly Hash" run (22×). With the segments gone,
        // the all-day umbrella is the sole raw for that (kennel, date) so its real
        // title + Ruba location surface instead of a null-title "Event Check In"
        // collapse. Exact anchors (`^…$`) stop generic words like "Trail"/"Circle"
        // from shadowing real run titles elsewhere.
        skipPatterns: [
          String.raw`^Ben Franklin Mob H3\b`,
          String.raw`^BFM\b`,
          "^Event Check In$",
          "^Chalk Talk$",
          "^Trail$",
          "^Circle$",
          "^Dinner$",
          "^Dancing with DJ Trishylicious$",
          "^Ruba After Hours$",
        ],
        // #2099: the kennel posts marquee weekend runs (Green Dress Run, etc.)
        // as all-day VEVENTs (DTSTART;VALUE=DATE). The adapter skips all-day
        // events by default; opt in so their SUMMARY/LOCATION/DESCRIPTION are
        // ingested instead of dropped. Single-kennel curated calendar — the
        // imported-holiday filter already screens junk all-day rows.
        includeAllDayEvents: true,
      },
      kennelCodes: ["philly-h3"],
    },
    {
      name: "BFM Website",
      url: "https://benfranklinmob.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      kennelCodes: ["bfm"],
    },
    {
      // BFM's marquee annual events (Train Hash, Mayor's Cup, Fearadelphia
      // campout, Marathon Beer Check, AGM) live on a separate WordPress.com page,
      // NOT the weekly-Thursday-runs scraper above (#765). Routed to
      // BfmSpecialEventsAdapter via the more-specific /bfm-special-events/ URL
      // pattern (registry). `upcomingOnly` — the page shows just-passed events
      // until the kennel resets them, so reconcile must stay future-clamped. Wide
      // scrapeDays so a recently-past special (e.g. the June Train Hash) still
      // ingests without the far-future AGM being clipped.
      name: "BFM Special Events",
      url: "https://benfranklinmob.com/bfm-special-events/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: { upcomingOnly: true },
      kennelCodes: ["bfm"],
    },
    {
      name: "Philly H3 Website",
      url: "https://hashphilly.com/nexthash/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      kennelCodes: ["philly-h3"],
    },
    {
      name: "Chicagoland Hash Calendar",
      url: "30c33n8c8s46icrd334mm5p3vc@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        // GCal drops past events from its `singleEvents=true` window as time
        // marches forward; without this flag reconcile interprets the
        // disappearance as a cancellation signal and CANCELLEDs every past
        // CONFIRMED event in the kennel — the storm root cause for #1233.
        upcomingOnly: true,
        kennelPatterns: [
          // C2B3H4 must come before generic CH3 so it doesn't accidentally
          // match. Chicago Ballbusters H3 — sister to Boston B3H4 (#938).
          ["C2B3H4|C2B3", "c2b3h4"],
          ["CH3|Chicago Hash|Chicago H3", "ch3"],
          ["TH3|Thirstday|Thursday Hash", "th3"],
          // "Full Moon" alone is a whole title (#3569).
          ["CFMH3|Chicago Full Moon|Full Moon Hash|Full Moon H3|Moon Hash|^Full Moon$", "cfmh3"],
          ["FCMH3|First Crack", "fcmh3"],
          ["BDH3|Big Dogs", "bdh3"],
          ["BMH3|Bushman", "bmh3"],
          ["2CH3|Second City", "2ch3"],
          ["WWH3|Whiskey Wednesday", "wwh3"],
          ["4X2|4x2", "4x2h4"],
          ["RTH3|Ragtime", "rth3"],
          ["DLH3|Duneland|South Shore", "dlh3"],
        ],
        // Default unmatched events to chicago-h3 — calendar-wide social/special
        // events ("Hash Ball 2026", "Chitown Drinking Practice") are CH3-hosted.
        // The C2B3H4 leak (#938) is fixed by the explicit kennelPattern above,
        // not by strict routing.
        defaultKennelTag: "ch3",
        // Every kennel on this calendar writes its run number on the "What:"
        // line, as "No. N" or "#N": "What: 4x2 H4 No. 124", "What: Big Dogs HHH
        // No. 258" (#861), "<b>What:</b> Bushman HHH No. 251" (#1009, a newline
        // after the label once tags are stripped), "What: Chicago HHH No. 2623"
        // (#3307), "What: Chicago Full Moon Hash #454", "What: WWH3 No. 142".
        // One pattern for all of them, instead of one per kennel; checked against
        // the calendar's full archive (no number changed or lost).
        // #3574: "What: Chicago Full Moon Hash 456" leaves the sign out.
        runNumberPatterns: [
          String.raw`What:\s*[^\n]{0,60}?(?:\bNo\b\.?|#)\s*(\d+)`,
          String.raw`What:\s*Chicago Full Moon Hash\s+(\d+)`,
        ],
        // #3573: First Crack of the Moon runs are sometimes titled "Full Moon H3" or
        // "Moon Hash"; their description names the kennel.
        descriptionKennelPatterns: { cfmh3: [["First Crack", "fcmh3"]] },
        // #3571: the moon kennels name the hare in a sentence that opens the
        // description: "Lower hares again", "Bert and Meat hare a moon", "Horne says
        // the day and will hare". "The moonies will hare" and "Cum meet the hare"
        // name nobody. Nor do calls for one: C2B3H4's open dates say "Interested in haring
        // a future ballbuster/running?".
        proseHarePatterns: [
          String.raw`^(?!(?:The|Our|Your|My|These|Those|All|Any|Anyone|No|Need|Want|Interested|Looking|Willing|Would|If|Contact|Ask|Meet|Thank|Join|Who|More|Virgin|Moonies)\b|[^\n]{0,40}\b(?:our|the|virgin) hares?\b)([A-Z][\w'’ -]{0,30}?)(?: sa(?:ve|y)s the day and)?(?: is| are)?(?: [Ww]ill)?(?: be)?(?: set)?(?: to)? har(?:es?|ing)\b`,
        ],
        // Only the soonest-upcoming 4X2H4 event has a populated description; it
        // carries an inline hareline block listing future dates → hares.
        // Back-fill matching events at scrape-post-pass time so each event
        // ends up with its own hare name.
        inlineHarelinePattern: { kennelTag: "4x2h4", blockHeader: "4x2 H4 Hareline:" },
        // #3309: the summary is often only the kennel's name ("Chicago H3"); the
        // trail's name is the description's "Event:" line ("Event: Snow Hash 18").
        descriptionTitleLabel: "Event",
        // A few runs are all-day entries (C2B3H4 #6), beside an unnumbered
        // all-day Hash Ball: admit only the numbered ones.
        includeNumberedAllDayEvents: true,
      },
      kennelCodes: ["ch3", "th3", "cfmh3", "fcmh3", "bdh3", "bmh3", "2ch3", "wwh3", "4x2h4", "rth3", "dlh3", "c2b3h4"],
    },
    {
      name: "Chicago Hash Website",
      url: "https://chicagohash.org/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      kennelCodes: ["ch3"],
    },
    {
      name: "Thirstday Hash Website",
      url: "https://chicagoth3.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      kennelCodes: ["th3"],
    },
    {
      name: "EWH3 Google Calendar",
      url: "ewh3harerazor@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "ewh3",
        includeAllDayEvents: true,
        defaultTitle: "EWH3 Trail",
        defaultStartTime: "18:45",
        // #1892: summaries are "{theme} - {location}" (e.g. "Autism Speaks for
        // Deities & Friends! - Dupont Circle"). Capture the post-dash location
        // into locationName and strip it from the title. The pre-dash text is
        // a run theme, not hares.
        // "… - Location TBD" is rejected by the adapter's placeholder-token
        // guard (the "TBD" token), so it never becomes a location.
        //
        // #2598: the calendar also uses "{theme} - {hares}" ("4th Anal Fallout
        // Trail - PhD, S2B2, VagLaw"). Heuristic, checked against every stored
        // EWH3 summary (2026-11-05): a comma-bearing LAST " - " segment was
        // always a hare list, never a station. So:
        //  - a comma-bearing LAST " - " segment is hares (titleHarePattern);
        //  - the location is only the LAST " - " segment, and only when it
        //    has no comma.
        // Not covered: "{theme} - {hares} - {station}" keeps the middle hare
        // span in the title (station still extracted), and a single-name
        // "{theme} - {hare}" still reads as a location. The GCal item's own
        // location field, when set, always wins over the title capture.
        titleHarePattern: String.raw`\s-\s+((?:(?!\s-\s).)+,(?:(?!\s-\s).)+)$`,
        titleLocationPattern: String.raw`\s-\s+((?:(?!\s-\s)[^,])+)$`,
      },
      kennelCodes: ["ewh3"],
    },
    {
      name: "SHITH3 Google Calendar",
      url: "jackschitt.shit@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "shith3",
      },
      kennelCodes: ["shith3"],
    },
    {
      name: "SHITH3 Website",
      url: "https://shith3.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      kennelCodes: ["shith3"],
    },
    {
      name: "W3H3 Hareline Spreadsheet",
      url: "https://docs.google.com/spreadsheets/d/19mNka1u64ZNOHS7z_EoqRIrAOdqg5HkY9Uk8u6LwAsI",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 9999,
      config: {
        sheetId: "19mNka1u64ZNOHS7z_EoqRIrAOdqg5HkY9Uk8u6LwAsI",
        tabs: ["W3H3 Hareline"],
        columns: { runNumber: 0, date: 1, hares: 2, location: 3, title: 4 },
        kennelTagRules: { default: "w3h3" },
        startTimeRules: { byDayOfWeek: { "Wed": "18:09" }, default: "18:09" },
        defaultTitle: "Wild & Wonderful Wednesday Trail",
      },
      kennelCodes: ["w3h3"],
    },
    // London, UK
    {
      name: "City Hash Makesweat",
      url: "https://makesweat.com/cityhash#hashes",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      // Makesweat is a booking SaaS — past hashes drop off the public listing
      // once the date passes. Reconciler must skip past events. (#1263)
      config: { upcomingOnly: true },
      kennelCodes: ["cityh3"],
    },
    {
      name: "West London Hash Website",
      url: "https://westlondonhash.com/runs/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["wlh3"],
    },
    {
      // Backfill-only provenance (#2676 / #2618): the historical rows are
      // inserted once by scripts/backfill-wlh3-history.ts, never by scraping this row. A
      // separate disabled row keeps the backfilled events out of any live
      // source's reconcile window (archive-source safety pattern);
      // upcomingOnly is belt-and-suspenders should it ever be enabled.
      // Provisioned in prod by migration 20261105160000_add_2676_archive_sources.
      name: "West London Hash Previous-Runs Archive",
      url: "https://westlondonhash.com/previous-runs/",
      type: "HTML_SCRAPER" as const,
      enabled: false,
      trustLevel: 7,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["wlh3"],
    },
    {
      name: "London Hash Run List",
      url: "https://www.londonhash.org/runlist.php",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["lh3"],
    },
    {
      name: "Barnes Hash Hare Line",
      // Nov 2026: the site moved to GitHub Pages and HareLine.htm is gone. The
      // adapter reads the club's published Google Sheet named in /config.js.
      url: "https://barnesh3.com/hareline/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      kennelCodes: ["barnesh3"],
    },
    {
      name: "Old Coulsdon Hash Run List",
      url: "http://www.och3.org.uk/upcoming-run-list.html",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["och3"],
    },
    {
      name: "Surrey H3 Website Hareline",
      url: "https://surreyhashhouseharriers.com/receding-hareline/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 120,
      // Rolling forward hareline — past runs drop off; history is a frozen backfill.
      config: { upcomingOnly: true },
      kennelCodes: ["surrey-h3"],
    },
    {
      name: "North Hants H4 Run List Sheet",
      url: "https://www.nh4.org/run-list-data/run-list",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 120,
      config: {
        sheetId: "anonymous",
        // Published CSV behind the nh4.org (Google Sites) run-list embed.
        // Header row 0: Run No(0) Date ISO(1) Time(2) Hare(s)(3) Location(4)
        // Post code(5) what3words(6) On Inn(7) Notes(8) Notice(9) Site Shows(10).
        csvUrl: "https://docs.google.com/spreadsheets/d/e/2PACX-1vTHqOFTR_N3_rOVblYaZAilWMnDij-TUWKh6JI0VI_XNde_hmgRjSUx62R1EFjR68n7vUYi_Z5HdRcx/pub?gid=0&single=true&output=csv",
        columns: { runNumber: 0, date: 1, startTime: 2, hares: 3, location: 4, address: 5, description: 8 },
        kennelTagRules: { default: "nh4" },
        // Forward list — past runs move to a separate "past runs" tab.
        upcomingOnly: true,
      },
      kennelCodes: ["nh4"],
    },
    {
      name: "SLASH Run List",
      url: "https://www.londonhash.org/slah3/runlist/slash3list.html",
      type: "HTML_SCRAPER" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 365,
      kennelCodes: ["slh3"],
    },
    {
      name: "Enfield Hash Blog",
      url: "https://enfieldhash.org/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 365,
      kennelCodes: ["eh3"],
    },
    // Ireland
    {
      name: "Dublin H3 Website Hareline",
      url: "https://dublinhhh.com/archive",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // #2759: the hareline carries three kennels. DublinHashAdapter routes each
      // row by its Hash label (the site's own hash / other_hash field). Labels
      // matching no pattern — Wren Boys, Nash Hash, pick-ups, guest runs Dublin
      // HHH hosts — are Dublin H3 specials. Never route on a bare "Dublin":
      // Dayton has a Dublin Pub that DH4 / Dayton H3 trails use.
      config: {
        // The archive keeps past runs, so a past row vanishing is the site
        // tidying up, not a cancellation: the admin deleted Nash Hash 2026's
        // row on the day and reconcile cancelled a real event. Only future
        // rows are reconciled.
        upcomingOnly: true,
        kennelPatterns: [
          [String.raw`^I\s*(?:♥|Love|Heart)\s*Monday\b`, "i-love-monday"],
          [String.raw`^Dublin\s*H3\b`, "dh3"],
          [String.raw`^Shed\b`, "shed-h3"],
        ],
        defaultKennelTag: "dh3",
        // Not Dublin HHH trails: marathon water-station volunteer shifts and
        // another club's trail (Cork H3) listed for information. Anchored, so a
        // themed numbered run ("Dublin H3 #… Water …") is never dropped. Single
        // spaces are safe (the adapter collapses whitespace in titles) and keep
        // the rule inside safe-regex2, which drops `(?:Other\s+)?`-style rules.
        silentlySkipPatterns: [
          { pattern: String.raw`^(?:Other )?Marathon Water\b`, field: "title" },
          { pattern: String.raw`^Cork\s+H3\b`, field: "title" },
        ],
      },
      kennelCodes: ["dh3", "i-love-monday", "shed-h3"],
    },
    // ===== UK — SCOTLAND =====
    {
      name: "Glasgow H3 Hareline",
      url: "https://glasgowh3.co.uk/hareline.php",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        containerSelector: "table",
        rowSelector: "tr",
        columns: {
          runNumber: "td:nth-child(1)",
          date: "td:nth-child(2)",
          location: "td:nth-child(3)",
          hares: "td:nth-child(4)",
        },
        defaultKennelTag: "glasgowh3",
        dateLocale: "en-GB",
        upcomingOnly: true,
      },
      kennelCodes: ["glasgowh3"],
    },
    {
      name: "Edinburgh H3 Hareline",
      url: "https://www.edinburghh3.com/eh3-hareline.html",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["edinburghh3"],
    },
    // ===== UK — NORFOLK =====
    {
      name: "Norfolk H3 Trails Page",
      url: "https://norfolkh3.co.uk/trails/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["norfolkh3"],
    },
    // ===== UK — LIVERPOOL =====
    {
      name: "Mersey Thirstdays Website",
      url: "https://www.merseythirstdayshash.com/next-run-s/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 7300,
      config: {
        pastRunsUrl: "https://www.merseythirstdayshash.com/past-runs/",
      },
      kennelCodes: ["mth3"],
    },
    // ===== UK — BIRMINGHAM =====
    {
      name: "Bull Moon Upcoming Runs",
      url: "https://www.bullmoonh3.co.uk/upcoming-runs",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 3650,
      config: {
        // The browser-rendered receding hareline loads non-deterministically
        // (two back-to-back live runs on 2026-11-05 differed: one dropped
        // T3 #106/#110/#111), so reconcile cancelled ~10 random past runs a
        // day and merge restored them on the next complete render. A past run
        // missing from this archive is never a cancellation signal; future
        // reschedules (e.g. T3 #232 11-19 → 11-26) are still reconciled.
        upcomingOnly: true,
        browserRender: true,
        recedingHarelineUrl: "https://www.bullmoonh3.co.uk/receding-hareline",
        upcomingCompId: "comp-ksnfhbg7",
        // #4310: courtesy rows for Brum & Black Country H3, which has its own sources.
        silentlySkipPatterns: [{ pattern: String.raw`^This is not at Bull Moon Hash\b`, field: "title" }],
        recedingCompId: "comp-kuzuw71n5",
      },
      kennelCodes: ["bullmoon"],
    },
    // ===== UK — BRISTOL =====
    {
      ...bristolBase,
      name: "West of England Hash Run List",
      url: "https://bristolhash.org.uk/allprint.php",
      config: {
        ...bristolConfigBase,
        // allprint.php is the live "future runs" view — past rows drop off
        // once the date passes. Reconciler must skip past events. (#1263)
        upcomingOnly: true,
        rowSelector: "tr",
        columns: {
          kennelTag: "td:nth-child(1)",
          date: "td:nth-child(2)",
          location: "td:nth-child(3)",
          hares: "td:nth-child(5)",
        },
        defaultKennelTag: "bristolh3",
        // Page legend declares per-kennel default times since the table has no
        // time column: "BRIS=Sundays 11:00am, GREY=Mondays 7:00pm, BOGS=Wednesday
        // 7:15pm". Keys are the source-page codes (column 1, "BRIS"/"GREY"/"BOGS"),
        // not kennelCodes — the adapter looks them up pre-resolution.
        defaultStartTimeByKennel: {
          BRIS: "11:00",
          GREY: "19:00",
          BOGS: "19:15",
        },
        // BOGS rows are covered by the bogsruns.php source below; here they
        // only raised SOURCE_KENNEL_MISMATCH on every scrape (May 2026).
        skipKennelTags: ["BOGS"],
        locationOmitIfMatches: BRISTOL_LOCATION_OMIT,
        // "Noon start at The Knights Templar" overrides the legend time (#3478).
        startTimeFromLocation: true,
        cancelledIfMatches: BRISTOL_CANCELLED,
        // #3867: directions follow an `<!--hpageEND-->` marker in the venue cell;
        // the blue and grey spans there are "National X Day" themes and CTAs.
        directions: {
          afterComment: "hpageEND",
          skipSelector: 'span[style*="color:blue"], span[style*="#c0c0c0"]',
          gridRefSelector: "td:nth-child(4)",
        },
      },
      // Issue #1004: bogs-h3 split off into its own bogsruns.php source below
      // so we capture run numbers + start times allprint.php drops.
      kennelCodes: ["bristolh3", "bristol-grey"],
    },
    {
      ...bristolBase,
      // Issue #1004 — BOGS-only source pointing at the kennel-specific page.
      // bogsruns.php columns (verified live 2026-04-26):
      //   col 1: run number, col 2: date "DD/MM/YY",
      //   col 3: location + theme, col 4: OS-map link (skipped),
      //   col 5: hare(s).
      // Page header asserts "Runs start on Wednesdays at 7:15pm sharp" —
      // bogsruns.php has no per-event time column, so apply 19:15 as the
      // source-wide default (single-kennel page, so unambiguous unlike
      // allprint.php). Data rows nest inside an outer wrapper table, so we
      // filter by bgcolor="#FFFFAA" (the run-row highlight) to skip page
      // chrome and status banners. Verified live: 9 clean events.
      name: "BOGS H3 Run List",
      url: "https://bristolhash.org.uk/bogsruns.php",
      config: {
        ...bristolConfigBase,
        // Run rows are yellow, specials another colour (#1085 "The Haggis Hash" is
        // #e0e0ff); both carry vertical-align on the <tr>, the banner rows don't.
        rowSelector: "tr[style*=\"vertical-align:top\"]",
        columns: {
          runNumber: "td:nth-child(1)",
          date: "td:nth-child(2)",
          location: "td:nth-child(3)",
          hares: "td:nth-child(5)",
          // The theme day in blue Comic Sans ("National Bacon Day", #3377).
          title: "td:nth-child(3) span[style*=\"comic\"]",
        },
        defaultKennelTag: "bogs-h3",
        defaultStartTime: "19:15",
        locationOmitIfMatches: BRISTOL_LOCATION_OMIT,
        // Col 3 is "location + theme" — BOGS appends a day-name/theme to the
        // venue ("T.B.A. World Orienteering Day", "World Brain Day Hare
        // wanted"). Real venues always carry a UK postcode, so when none is
        // present the cell is theme/CTA text, not a geocodable venue — clear it
        // rather than letting it leak into locationName (#1259).
        locationRequiresPostcode: true,
        titleStripPatterns: [String.raw`\bhare\s+(?:wanted|needed)\.?`],
        // "7:00pm start — Short hash at 7:00pm …" overrides 19:15 (#3377).
        startTimeFromLocation: true,
        cancelledIfMatches: BRISTOL_CANCELLED,
      },
      kennelCodes: ["bogs-h3"],
    },
    // ===== GERMANY =====
    // Berlin (wordpress-hash-event-api JSON — 2 kennels, full archive since 2021)
    {
      name: "Berlin H3 Run API",
      url: "https://www.berlin-h3.eu/api/v1/runs/all",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      // Specials (Neuglobsow, H.A.L.T.) are posted months ahead.
      scrapeDays: 365,
      config: {},
      kennelCodes: ["berlinh3", "bh3fm"],
    },
    // RETIRED 2026-11-10: the plugin's calendar route drops any run whose post
    // wasn't edited in the last few weeks, so the bulk-created upcoming runs
    // (#2362–#2370) all left the feed on ~11-09 and reconcile tried to cancel
    // them. "Berlin H3 Run API" above reads the same records unfiltered.
    {
      name: "Berlin H3 iCal Feed",
      url: "https://www.berlin-h3.eu/events.ics",
      type: "ICAL_FEED" as const,
      enabled: false,
      trustLevel: 6,
      scrapeFreq: "daily",
      // #837: Neuglobsow and other annual specials land ~5mo out, past the
      // 90-day window. Bump to a full year to cover them.
      scrapeDays: 365,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        kennelPatterns: [["Full Moon Run", "bh3fm"]],
        defaultKennelTag: "berlinh3",
        enrichBerlinH3Details: true,
        // #838: Berlin H3 descriptions use a "Who: Trail laid by <hares>" row
        // inside a multi-line "Location/When/Who/What to bring" block. The
        // default HARE_PATTERNS miss this phrasing.
        harePatterns: [String.raw`(?:^|\n)\s*Who:\s*Trail\s+laid\s+by\s+([^,\n]+)`],
      },
      kennelCodes: ["berlinh3", "bh3fm"],
    },
    // Stuttgart (Google Calendar — 4 sub-kennels)
    {
      name: "Stuttgart H3 Google Calendar",
      url: "1op2o8a7q9k5gif7m7b4n2ft7g@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      config: {
        kennelPatterns: [
          ["^DST\\b", "dst-h3"],
          ["^FM\\b|Full Moon", "fm-stgt"],
          ["^SUPER\\b", "super-h3"],
        ],
        defaultKennelTag: "sh3-de",
        // #4360: "Raiba anrufen" is a reminder to call the bank.
        skipPatterns: [String.raw`\banrufen\b`],
        // SH3 titles embed hare + (optional) neighborhood: "SH3 #880 Hare:
        // Kiss Me- Degerloch" or "SH3 # 874 Hare: Kiss Me". Capture the hare
        // name after "Hare:" up to the neighborhood delimiter or end of
        // string. Middle-match: the full `Hare: X-` span is stripped from
        // the title so it reads "SH3 #880 - Degerloch". #807.
        // DST sub-kennel uses a different title shape: "DST # - Lucky
        // Testigel" (placeholder) or "DST #814 - Full of Spunk" (assigned).
        // The hare follows the dash with no `Hare:` label (#1208).
        // "Hare Roulette" and "Hare Disaster" are what DST calls those runs' hares, not a
        // label and a name (#3518); SH3 and "DST #679 - Hare LLSD - …" do use "Hare" as a label.
        titleHarePattern: [
          String.raw`Hare:?\s+(?!(?:Roulette|Disaster)\b)(.+?)(?:(?=[-\u2013\u2014]\s*\S)|\s*$)`,
          String.raw`^DST\s*#?\s*\d*\s*-\s*(.+)$`,
        ],
        // #2652: when the description already carries the hare ("Hare: Ditch
        // Bitch with Co-hare: Just Denis") the title-hare pattern was skipped,
        // leaving "Hare: Ditch Bitch" as the whole title. Always strip the
        // title's hare span; the description hare stays canonical.
        alwaysStripTitleHareSpan: true,
        // #2349: SH3 frequently omits the "#" ("SH3 871 Anni Tua", "SH3 879
        // Lone Thrills") so the shared #-parser misses the run number. Pull it
        // from the summary (anchored to the SH3 prefix so a digit in a theme
        // can't false-match). Events that DO carry "#" ("SH3 #859") are already
        // handled by the shared parser before this runs.
        // #3525: SH3 is lettering its runs after 899 ("899 B" … "899 E") until it gets to 900.
        // They all carry 899, as "# 899 B" already does, and keep the letter in the title.
        // #3519: "DST 651" too, but not DST's lettered runs of 2021 ("DST 599k").
        summaryRunNumberPatterns: [
          String.raw`^SH3[\s#]*(\d{2,4})[A-Z]?\b`,
          String.raw`^DST[\s#]*(\d{2,4})\b`,
        ],
        // #2349 / #2351: strip the redundant "SH3 [#] NNN" / "FM #NNN -" run
        // prefix that leaks into the title (the run number is already in its own
        // field). Leaves the theme ("Fit Squirter", "Photo Bleibt") or an empty
        // title that the default/merge synthesis fills. DST is intentionally
        // omitted \u2014 its post-dash text is the hare (titleHarePattern handles it).
        titleStripPatterns: [
          String.raw`^SH3[\s#]*\d+(?!\d|\s?[A-Z]\s*(?:$|[-:]))\s*[-:]?\s*`,
          String.raw`^FM[\s#]*\d+\s*-?\s*`,
        ],
      },
      kennelCodes: ["sh3-de", "dst-h3", "fm-stgt", "super-h3"],
    },
    // Backstop for the Stuttgart H3 GCal source: the CTA filter in
    // google-calendar/adapter.ts strips "DST # - Hare Needed" placeholder rows,
    // leaving only weeks where a hare is named. This static source fills the
    // resulting Tuesday gaps. trustLevel 2 < GCal's 7 so real-titled GCal rows
    // still win the canonical event for any Tuesday they cover.
    {
      name: "DST H3 Static Schedule",
      url: "https://calendar.google.com/calendar/u/0/embed?src=1op2o8a7q9k5gif7m7b4n2ft7g@group.calendar.google.com",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 2,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "dst-h3",
        rrule: "FREQ=WEEKLY;BYDAY=TU",
        startTime: "18:30",
        titleTemplate: "DST — {date} Hash (hare TBD)",
        defaultLocation: "Stuttgart, Germany",
        defaultDescription: "Stuttgart's weekly DST Tuesday-evening hash. Hare often listed on the Stuttgart H3 calendar — placeholder until a specific hare is named.",
      },
      kennelCodes: ["dst-h3"],
    },
    // Bay Area iCal feed (sfh3.com aggregator — ~11 kennels)
    {
      name: "SFH3 MultiHash iCal Feed",
      url: "https://www.sfh3.com/calendar.ics?kennels=all",
      type: "ICAL_FEED" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: sfh3IcalConfig,
      kennelCodes: sfh3KennelCodes,
    },
    // Bay Area HTML scraper (sfh3.com hareline).
    // trustLevel 9 (> the iCal feed's 8) so its richer "What"-column trail
    // names win the canonical title. The kennels=all .ics SUMMARY strips trail
    // names to a bare "GPH3 #1711" (no subsite exists for GPH3 — NXDOMAIN), so
    // the hareline is the only source carrying e.g. "Just What You'd Expect From
    // a Moron". This is the broader Option B of #1031 (the EBH3 fix used a
    // kennel-owned subsite at trust 9; GPH3 has none) — see #1291.
    {
      name: "SFH3 MultiHash HTML Hareline",
      url: "https://www.sfh3.com/runs?kennels=all",
      type: "HTML_SCRAPER" as const,
      trustLevel: 9,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: sfh3Config,
      kennelCodes: sfh3KennelCodes,
    },
    // East Bay H3 dedicated subsite (#1031): the kennels=all aggregator strips
    // trail names from SUMMARY ("EBH3 #1163"), but the kennel-owned ebh3.com
    // subsite ICS keeps them ("EBH3 #1163: Feast of Our Lady of Good Council").
    // Higher trust than the multihash feed so its richer title wins on merge.
    {
      name: "East Bay H3 iCal Feed",
      url: "https://www.ebh3.com/calendar.ics",
      type: "ICAL_FEED" as const,
      trustLevel: 9,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        kennelPatterns: [["^EBH3", "ebh3"]],
        defaultKennelTag: "ebh3",
      },
      kennelCodes: ["ebh3"],
    },
    // SF Full Moon Hash — lunar STATIC_SCHEDULE.
    // Lunar dates are deterministic so scrapeDays:365 costs nothing.
    // The SFH3 multihash feed maps `^FMH3` → sffmh3 but doesn't publish FMH3
    // events on its calendar; this is the primary coverage path for sffmh3.
    {
      name: "SFFMH3 Static Schedule (Lunar)",
      // facebook.com/sffmh now resolves to an unrelated personal profile (#2297); the kennel's
      // live run listing is the SFH3 multihash "Fully Mooned H3 Crawls" filter.
      url: "https://www.sfh3.com/runs?kennels=7",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 5,
      scrapeFreq: "weekly",
      scrapeDays: 365,
      config: {
        kennelTag: "sffmh3",
        lunar: {
          phase: "full",
          timezone: "America/Los_Angeles",
        },
        startTime: "18:30",
        defaultTitle: "SFFMH3 Full Moon Run",
        defaultLocation: "San Francisco, CA",
        defaultDescription: "Monthly full-moon hash. Check sfh3.com for start location and hare details.",
      },
      kennelCodes: ["sffmh3"],
    },
    {
      // Backfill-only provenance (#2676 / #2260): the historical rows are
      // inserted once by scripts/backfill-sffmh3-history.ts, never by scraping this row. A
      // separate disabled row keeps the backfilled events out of any live
      // source's reconcile window (archive-source safety pattern);
      // upcomingOnly is belt-and-suspenders should it ever be enabled.
      // Provisioned in prod by migration 20261105160000_add_2676_archive_sources.
      name: "SFFMH3 Runs Archive",
      url: "https://www.sfh3.com/runs?kennel=7&kennels=7&period=all",
      type: "HTML_SCRAPER" as const,
      enabled: false,
      trustLevel: 7,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["sffmh3"],
    },
    // DC / DMV area — iCal feeds (ai1ec WordPress plugin)
    {
      name: "Charm City H3 iCal Feed",
      url: "https://charmcityh3.com/?plugin=all-in-one-event-calendar&controller=ai1ec_exporter_controller&action=export_events&no_html=true",
      type: "ICAL_FEED" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        kennelPatterns: [
          ["^CCH3", "cch3"],
          ["^Trail\\s*#", "cch3"],
        ],
        defaultKennelTag: "cch3",
        titleHarePattern: "~\\s*(.+)$",
        // #2159: hares + venue live in the DESCRIPTION body, not structured
        // fields. The ai1ec WordPress export labels hares "Hares:" / "Hares~"
        // / "Hare:" and the venue "Where:" / "Start:" / "Location:" (inline) or
        // a "Location\n<value>" heading (the #340 form). #2941: newer posts put an
        // emoji before the label ("🐇 HARES:", "📍 WHERE:"), so allow a short
        // non-word prefix.
        // #3324: "Hares – Dickoupage, 80 Lays, and Gerbil." uses a dash, and
        // #349's lost line breaks run the label into its neighbours:
        // "…200 on outHares: haystack, snatch, muffin manTheme: pod people".
        harePatterns: [
          String.raw`(?:^|\n)[^\n\w]{0,8}Hares?\s*[:~–—]\s*([^\n]+)`,
          String.raw`\bout\s*Hares?\s*:\s*([^\n]+?)(?=\s*Theme:|$)`,
        ],
        locationPatterns: [
          String.raw`(?:^|\n)[^\n\w]{0,8}Where:\s*([^\n]+)`,
          String.raw`(?:^|\n)[^\n\w]{0,8}Start:\s*([^\n]+)`,
          String.raw`(?:^|\n)[^\n\w]{0,8}Location:\s*([^\n]+)`,
          String.raw`(?:^|\n)\s*Location\s*\n\s*([^\n]+)`,
        ],
        cleanDescriptionLocation: true,
        // #2175: a `#TBD` placeholder run with a junk 03:02 DTSTART trips the
        // event-improbable-time audit — clear the throwaway time.
        dropImprobablePlaceholderTime: true,
        // #2216: titleHarePattern extracts the "~ <hares>" suffix into haresText
        // but left it in the title too. Strip the matched suffix from the title.
        stripTitleHareSuffix: true,
      },
      kennelCodes: ["cch3"],
    },
    // BAH3 iCal Feed — REMOVED: all-in-one-event-calendar plugin gone, endpoint
    // returns HTML. BAH3 is now fed by the kennel's public Google Calendar.
    {
      name: "Baltimore Annapolis GCal",
      url: "cee16fd6817286546f6b8e999e4b473d33aa1fd42f14f0d71969e994c05c22c1@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "bah3",
        // #2534: the kennel puts the HARE names in the event SUMMARY
        // ("BAH3 #2034 - Dud, G-Spotify, Chia Head") — the real run name lives
        // in the description body. Extract the post-dash span and strip it from
        // the title (the hares themselves come from the description "Hares:"
        // line), leaving a clean "BAH3 [Trail] #N" instead of a hare list.
        // Mirrors the MH3-Mpls alwaysStripTitleHareSpan fix.
        titleHarePattern: String.raw`[-–—]\s*(.+)$`,
        alwaysStripTitleHareSpan: true,
      },
      kennelCodes: ["bah3"],
    },
    // DC / DMV area — HTML scraper sources
    {
      name: "EWH3 WordPress Trail News",
      url: "https://www.ewh3.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      kennelCodes: ["ewh3"],
    },
    {
      name: "DCH4 WordPress Trail Posts",
      url: "https://dch4.org/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
      config: { upcomingOnly: true },
      kennelCodes: ["dch4"],
    },
    {
      name: "OFH3 Blogspot Trail Posts",
      url: "https://www.ofh3.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      kennelCodes: ["ofh3"],
    },
    {
      name: "Hangover H3 DigitalPress Blog",
      url: "https://hangoverhash.digitalpress.blog/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      kennelCodes: ["h4"],
    },
    // DC Full Moon Hash — Google Sites published annual schedule.
    // DCFMH3 is a rotating umbrella: a different DC-area kennel hosts each
    // monthly full-moon trail, and the source page publishes the moon name +
    // host per date. The former STATIC_SCHEDULE (lunar) source only produced a
    // generic "DCFMH3 Full Moon Run" placeholder title and drifted 1–3 days off
    // the real dates (#1399); the DCFMH3Adapter parses the published schedule so
    // titles + dates are source-faithful. A run whose host has a public page here
    // is filed under that host, with DCFMH3 as the co-host (#3331). kennelCodes
    // must include every host the parser can emit (HOST_KENNEL_PATTERNS in
    // dcfmh3.ts), or the merge source-kennel guard blocks the host's rows.
    {
      name: "DCFMH3 Google Sites Calendar",
      url: "https://sites.google.com/site/dcfmh3/home/dc-kennel-calendar",
      type: "HTML_SCRAPER" as const,
      trustLevel: 5,
      scrapeFreq: "weekly",
      scrapeDays: 365,
      config: {
        kennelTag: "dcfmh3",
        // No startTime or defaultLocation: the page gives neither (#4137).
        defaultDescription: "Monthly full-moon hash hosted by a rotating DC-area kennel. Check Hash Rego or the kennel website for hare and start details.",
      },
      kennelCodes: ["dcfmh3", "ewh3", "bah3", "dch3", "dch4", "cch3", "mvh3", "fuh3", "h4", "wh4"],
    },
    // Retired predecessor of the row above. Source identity in the seeder is
    // (name, type), so the HTML_SCRAPER row above is a NEW source rather than an
    // in-place migration of this STATIC_SCHEDULE one. Keep this row with
    // `enabled: false` so a normal `prisma db seed` deterministically disables
    // the old lunar generator (otherwise it stays enabled and keeps
    // re-creating the "DCFMH3 Full Moon Run" placeholders the new scraper +
    // cleanup script remove — Codex adversarial review). RawEvents/ScrapeLogs
    // survive (soft-disable, not delete). Safe to remove once prod confirms it
    // is disabled.
    {
      name: "DCFMH3 Static Schedule (Lunar Anchor)",
      url: "https://sites.google.com/site/dcfmh3/home",
      type: "STATIC_SCHEDULE" as const,
      enabled: false,
      trustLevel: 5,
      scrapeFreq: "weekly",
      scrapeDays: 365,
      config: {
        kennelTag: "dcfmh3",
        lunar: { phase: "full", timezone: "America/New_York", anchorWeekday: "SA", anchorRule: "nearest" },
        startTime: "18:30",
        defaultTitle: "DCFMH3 Full Moon Run",
        defaultLocation: "Washington, DC",
      },
      kennelCodes: ["dcfmh3"],
    },
    // Hash Rego (hashrego.com — multi-kennel registration platform)
    {
      name: "Hash Rego",
      url: "https://hashrego.com/events",
      type: "HASHREGO" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      // Hash Rego is mostly used to announce big events (campouts, weekends,
      // Party Gras), often 6+ months out; a 90-day window missed them.
      scrapeDays: 365,
      // #1578 follow-up — added moa2h3 so MoA2H3 events (e.g. Red Dress Run)
      // on the Hash Rego index get scraped instead of being filtered out by
      // the source-kennel guard. The detail page hostKennelName is
      // "Motown/Ann Arbor H3" — added as an alias in `aliases.ts` so the
      // kennel resolver maps it to moa2h3.
      //
      // #1560 PR D — added `nych3` + `ggfm` for the NYC H3 5-Boro Pub Crawl
      // (Jun 26-28). NYCH3 hosts the umbrella event + Sat/Sun trails; GGFM
      // hosts the Friday "Strawberry Moon" trail referenced in the
      // umbrella's `**FRIDAY 6/26 —**` section header. Per-day kennel
      // attribution from section text routes Friday to ggfm while
      // Sat/Sun stay at nych3 (the host kennel for the umbrella).
      //
      // The Hash Rego "FCH3" account is Rochester's **Flour City** H3
      // (host display name "Flour City Hash House Harriers", location ", NY"),
      // NOT San Francisco's Fog City H3 (kennelCode `fch3`). The original
      // `fch3: "FCH3"` mapping mis-routed Flour City's weekend trail onto the
      // Fog City page (verified in prod: 2026-06-12 "Year of the Whorse").
      // `FCH3` is an overloaded code (Fog City / Flour City / Fort Collins) —
      // route it to `flour-city`. Fog City has no real Hash Rego presence (it's
      // fed by the SFH3 feeds), so dropping its Hash Rego link is correct.
      // #2439 / #2434 — MoSH3 + TKDH3 (Tidewater sub-kennels) register their
      // campout/special events on Hash Rego (e.g. mosh3-lingerie-shiggyfest-2026,
      // tkdh3-presents-dead-elvis-18). Their only other source is the Tidewater
      // HTML scraper; Hash Rego carries structured rego data these events need.
      // Alert fixes 2026-11-10 — T3H3 (Tidewater's Tuesday kennel) posts Party
      // Gras on Hash Rego as "Tuesday, Tuesday, Tuesday" (alias on t3h3-va).
      // #2501 — Pinelake has no Hash Rego account; its joint trails with AH4 come
      // from the shared "AH4_PLH3" account, filed under ph3-atl like the Atlanta
      // Hash Board does (host-name alias in aliases.ts).
      //
      // Hash Rego link repair (docs/kennel-directory-mapping-review.md, R1):
      // this map is THE list of scraped Hash Rego accounts. The discovery page
      // records identity only and never adds or changes a link, and the seed
      // prunes any link not listed here, so every scraped account belongs here.
      // - ch3 is "ChiH3": Hash Rego's "CH3" is Charlotte, NC.
      // - gfh3 is gone: Hash Rego's "GFH3" is Great Falls, MT, not Virginia
      //   (kennel hidden by migration 20261119000000_hashrego_link_repair).
      // - philly-h3 is "PhillyH3" (Philadelphia Hash House Harriers), not the
      //   "Philly Events" account.
      // - The rest of the second block were linked in prod by discovery
      //   auto-matches and verified 2026-11-18; listing them here keeps a
      //   reseed from deleting them.
      // Routing (R4): each event is filed under the kennel its account maps to
      // here, not the detail page's host display name. The display name is only
      // a cross-check: if it resolves to a different kennel, the event is held
      // and reported in a SOURCE_KENNEL_MISMATCH alert.
      kennelCodes: [
        "bfm", "ewh3", "wh4", "ch3", "dch4", "dcfmh3", "flour-city", "oh3", "wsh3", "mrh3", "bfh3", "moa2h3", "nych3", "ggfm", "mosh3", "tkdh3", "ph3-atl", "t3h3-va",
        "noh3", "soco-h3", "mh3-wv", "chh3", "philly-h3", "gh3-gd", "hch3", "hellgate-h3", "hoboh3", "hoth3", "mobh3", "oxford-h3", "sembach-h3", "sgh3", "ssh3-wa", "sbh3-ph", "blhhh", "dsmh3", "vbfmh3",
        "bh4", "clh3-sd", "ctrh3", "eph3", "fth3", "gatr-h3", "gsh3", "ih3", "jhav-h3", "lbh3", "mh3-tn", "pch3", "pfh3", "rch3", "rumson", "rvah3", "savh3", "sdh3", "summit", "tbh3-fl", "twh3",
      ],
      kennelSlugMap: {
        bfm: "BFMH3", ewh3: "EWH3", wh4: "WH4",
        ch3: "ChiH3", dch4: "DCH4", dcfmh3: "DCFMH3", "flour-city": "FCH3", oh3: "OregonH3",
        wsh3: "WSH3", mrh3: "MRH3", bfh3: "BFH3", moa2h3: "MoA2H3",
        nych3: "NYCH3", ggfm: "GGFMH3", mosh3: "MoSH3", tkdh3: "TKDH3",
        "ph3-atl": "AH4_PLH3", "t3h3-va": "T3H3",
        noh3: "NOH3", "soco-h3": "SoCoH3", "mh3-wv": "MOTOWNH3", chh3: "CHH3", "philly-h3": "PhillyH3",
        "gh3-gd": "GndH3", hch3: "HCH3", "hellgate-h3": "HellgateH3", hoboh3: "HOBO", hoth3: "HOTH3",
        mobh3: "MOBH3", "oxford-h3": "OxfordH3", "sembach-h3": "SembachH3", sgh3: "SHH3", "ssh3-wa": "SouthH3",
        "sbh3-ph": "SubicH3", blhhh: "TBLH3", dsmh3: "DSMH3", vbfmh3: "VBFMH3",
        // Special events (docs/kennel-external-ids-plan.md section 5, PR C):
        // accounts that post weekends, campouts and dress runs we didn't
        // scrape. Each was confirmed against its kennel; lbh3 is "LBH3" and
        // rvah3 is "RH3", the accounts that post. twh3's "TH3" is Tidewater.
        // Held back: mh3-mn (No Wimps is 01-15 on the calendar, 01-16 on Hash
        // Rego) and soh4 (its Holiday Party would overwrite the same-day trail).
        bh4: "BigHumpH3", "clh3-sd": "CLH3", ctrh3: "CTrH3", eph3: "EPH3", fth3: "Foothill",
        "gatr-h3": "GATRH3", gsh3: "GStrH3", ih3: "IH3", "jhav-h3": "jHavH3", lbh3: "LBH3",
        "mh3-tn": "MemphisH3", pch3: "PCH3", pfh3: "PFH3", rch3: "RCH3-OH", rumson: "Rumson",
        rvah3: "RH3", savh3: "SavH3", sdh3: "SDH3", summit: "SummitH3", "tbh3-fl": "TBH3",
        twh3: "TH3",
      },
      // Per-day kennel attribution config (PR D.5). Patterns matched
      // against each day's section text in a multi-day event's
      // description. First-match-wins; falls back to host kennel when
      // no pattern matches. Patterns are stored as `[regexSource, code]`
      // tuples (case-insensitive). Lands on `Source.config.kennelPatterns`.
      //
      // upcomingOnly: the index lists upcoming events but can keep a recently
      // started row, which would make a finished run after it look removed.
      config: {
        upcomingOnly: true,
        kennelPatterns: [
          ["Greater Gotham", "ggfm"],
          ["GGFM", "ggfm"],
          // `\s*` allows zero spaces so this also covers the no-space form
          // "NYCH3" — no separate entry needed (Claude bot review).
          [String.raw`NYC\s*H3`, "nych3"],
          // R6: the resolver no longer has a global regex list, so it reads
          // these patterns for tags no code/name/alias settles. BFM's Hash
          // Rego host name "Ben Franklin Mob H3" relied on the old global
          // `ben franklin|bfm` rule. Anchored so a per-day section that only
          // mentions BFM in passing isn't re-attributed.
          [String.raw`^Ben Franklin Mob\b`, "bfm"],
        ],
      },
    },
    // --- White House H3 weekly hareline (#2481) ---
    // whitehousehash.com embeds a published Google Sheet ("Upcoming Trails" tab)
    // that Hash Rego (registration-only) doesn't cover — so regular weekly Sunday
    // trails, incl. the next trail, were missing. Anonymous CSV export, no API key.
    {
      name: "White House H3 Hareline",
      url: "https://whitehousehash.com/hareline",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      // Upcoming tab lists weekly Sunday trails #2224 (Mar 2026) → #2268 (Dec
      // 2026). 180d symmetric window captures the full 2026 season as canonical.
      // Historical tab (gid=377767908, 2023-back) is a separate one-shot (#2481).
      scrapeDays: 180,
      config: {
        sheetId: "anonymous",
        csvUrl:
          "https://docs.google.com/spreadsheets/d/e/2PACX-1vSydTV1S3AL9iUCrZKfzd7r9PCXSjx8wep3GWwuRAaA4THOpHrSgP-VGb87ICMWPe3iFM9WdNIyGh4K/pub?gid=163010917&single=true&output=csv",
        // Header row 0: #(0) Date(1) Theme/Notes→title(2) Start→location(3) Hares(4).
        // Run time is seasonal (3pm winter / 5pm summer, see kennel scheduleNotes)
        // with no per-row column, so startTime is intentionally omitted.
        columns: { runNumber: 0, date: 1, title: 2, location: 3, hares: 4 },
        kennelTagRules: { default: "wh4" },
      },
      kennelCodes: ["wh4"],
    },
    // ===== TEXAS =====
    // --- Austin (2 Google Calendars) ---
    {
      name: "Austin H3 Calendar",
      url: "austin.ah3@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "ah3",
        // #1466 — no titleHarePattern. Kennel admins use the prefix slot
        // ambiguously for both hare lists ("Alice & Bob - AH3 #N") and
        // trail titles ("VSP Red Dress Run Hangover - AH3 #N"), and no
        // regex shape distinguishes them safely. Letting the lazy
        // `^(.+?) - AH3 #` capture run silently routed trail titles into
        // `haresText` and truncated the user-visible title to a stub
        // ("- AH3 #493"). With no titleHarePattern, all summaries pass
        // through verbatim; hares come from the description path only
        // (which already handles the common formats Austin uses).
        // Numbered runs without a time yet are all-day entries. The rest are
        // campouts and "may happen" dates, so only the numbered ones.
        includeNumberedAllDayEvents: true,
      },
      kennelCodes: ["ah3"],
    },
    {
      name: "Keep Austin Weird H3 Calendar",
      url: "o2v8lpb3bs3kpohpi6hd0g426k@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "kawh3",
      },
      kennelCodes: ["kawh3"],
    },
    // --- Houston (1 Google Calendar + 1 Blogger + 2 Static Schedules) ---
    {
      name: "Houston Hash Calendar",
      url: "hashvoice@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        kennelPatterns: [
          ["Brass Monkey H3|Brass Monkey", "bmh3-tx"],
          // #4313: "Space City H3 #334 - Joint Trail with Galveston H3" is the first kennel's run.
          [String.raw`^(?:Space City H3|SCH3)\b.*\bJoint\b.*\bGalveston H3\b`, ["space-city-h3", "galh3"]],
          [String.raw`^Galveston H3\b.*\bJoint\b.*\b(?:Space City H3|SCH3)\b`, ["galh3", "space-city-h3"]],
          [String.raw`^(?:Space City H3|SCH3)\b`, "space-city-h3"],
          ["GALVESTON H3|Galveston H3|GH3\\s*#|#\\d+\\s*Galveston", "galh3"],
          ["Space City H3|Space City Hash|SCH3", "space-city-h3"],
          ["Moooouston H3|Moooo?uston", "moooouston-h3"],
          ["Mosquito H3|Mosquito", "mosquito-h3"],
        ],
        defaultKennelTag: "h4-tx",
        // #3704: the calendar also holds private one-to-one appointments ("Chat with <name>").
        skipPatterns: ["^VOICE:", "^Platterpuss", "^\\s*chat\\s+with\\b"],
        defaultTitles: {
          "moooouston-h3": "Moooouston H3 Trail",
          // #1060: GCal SUMMARY is the trailing-colon placeholder
          // "Space City Hash:" — adapter strips the trailing ":" then we
          // surface the friendly default title across all 24 events.
          "space-city-h3": "Space City H3 Trail",
          // #1705: Mosquito events on the umbrella calendar carry bare
          // "Mosquito H3" SUMMARYs. Mirror the moooouston defaultTitle so
          // bare-SUMMARY VEVENTs land on a kennel-name default rather than
          // leaking a description first line.
          "mosquito-h3": "Mosquito H3 Trail",
        },
        staleTitleAliases: {
          // #1060: "Space City Hash" doesn't normalize to "space-city-h3"
          // (different suffix words) so titleMatchesKennelTag misses. Opt in
          // explicitly so the colon-stripped title triggers defaultTitles.
          "space-city-h3": ["Space City Hash"],
        },
        // #1677 / #1705: umbrella calendar admins use the description as
        // scratch space (`**update**` markers, freeform sentences). Skip
        // the description-first-line fallback when the SUMMARY collapses
        // to a bare kennel tag — the per-kennel `defaultTitles` above is
        // the source of truth for those placeholder events.
        preferDefaultTitleOverDescription: true,
        // A few runs are all-day entries (Galveston #303), among birthdays,
        // campout weekends and jokes: admit only the numbered ones.
        includeNumberedAllDayEvents: true,
        // #4099: an H4 Sunday slot that has no number yet names its hare after the dash
        // ("H4 Run #25XX— Sticky Knickers"). Numbered runs put themes there, so only "XX" slots.
        titleHarePattern: String.raw`(?<=^H4 Run #\d+XX)\s*[—–-]\s*(.+?)(?=\s+-\s|$)`,
        // #3837 hares and #3838 fees that Galveston and its sister kennels write in sentences.
        proseHarePatterns: [
          String.raw`\b[Hh]ared by ([A-Z][^.!?\n]{1,60})`,
          String.raw`\b[Yy](?:our|er) [Hh]ares?,?\s+([A-Z][^.!?,\n]{1,50}?)(?= will\b|, aka\b|$)`,
        ],
        costPatterns: [
          String.raw`^(Free) (?:trail|hash)\b`,
          String.raw`\bBYOB (\$0)(?!\d)`,
          String.raw`\bcost for the hash is (free)\b`,
          String.raw`\bit's only (\$\d+)`,
        ],
      },
      kennelCodes: ["h4-tx", "bmh3-tx", "mosquito-h3", "moooouston-h3", "space-city-h3", "galh3"],
    },
    {
      name: "Brass Monkey H3 Blog",
      url: "https://teambrassmonkey.blogspot.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180,
      kennelCodes: ["bmh3-tx"],
    },
    {
      name: "Mosquito H3 Static Schedule (1st Wed)",
      url: "https://www.facebook.com/groups/MosquitoH3/",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "mosquito-h3",
        rrule: "FREQ=MONTHLY;BYDAY=1WE",
        startTime: "18:30",
        defaultTitle: "Mosquito H3 Bimonthly Run",
        defaultLocation: "Houston, TX",
        defaultDescription: "Check the Facebook page at https://www.facebook.com/groups/MosquitoH3/ for updates on locations.",
      },
      kennelCodes: ["mosquito-h3"],
    },
    {
      name: "Mosquito H3 Static Schedule (3rd Wed)",
      url: "https://www.facebook.com/groups/MosquitoH3/#3rd-wed",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "mosquito-h3",
        rrule: "FREQ=MONTHLY;BYDAY=3WE",
        startTime: "18:30",
        defaultTitle: "Mosquito H3 Bimonthly Run",
        defaultLocation: "Houston, TX",
        defaultDescription: "Check the Facebook page at https://www.facebook.com/groups/MosquitoH3/ for updates on locations.",
      },
      kennelCodes: ["mosquito-h3"],
    },
    // --- DFW (1 HTML scraper — PHP calendar covering 5 kennels) ---
    {
      name: "DFW Hash Calendar",
      url: "http://www.dfwhhh.org/calendar/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      // Wide forward window: the DFW kennels publish biweekly runs ~7 months
      // ahead, but a 90-day window dropped everything past ~3 months (#1767).
      // The adapter sizes its monthly-page fan-out from this value (capped at
      // ~13 months). Past months are never refetched and `upcomingOnly` keeps
      // the reconciler from cancelling historical events on month rollover.
      scrapeDays: 365,
      // Adapter scrapes a forward window of monthly calendar pages — past
      // months are not refetched, so a previously-visible event is "missing"
      // on the next month rollover. Reconciler must skip past events. (#1263)
      config: { upcomingOnly: true },
      kennelCodes: ["dh3-tx", "duhhh", "noduhhh", "fwh3", "yakh3"],
    },
    // --- El Paso (2 Google Calendars) ---
    // El Paso H3 calendar: added in prod through the admin UI (2026-03-05) and
    // never seeded. Copied from prod 2026-11-20 so a reseed or fresh DB keeps it.
    {
      name: "El Paso Hash House Harriers GCal",
      url: "elpasohash@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 9,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      config: {
        calendarId: "elpasohash@gmail.com",
        harePatterns: [String.raw`(?:^|\n)\s*WHO ARE THE HARES:\s*(.+)`],
        defaultKennelTag: "EPH4",
        // #3549: most 2024 runs, and every campout, are all-day entries. The calendar
        // holds nothing but the kennel's own runs.
        includeAllDayEvents: true,
      },
      kennelCodes: ["eph3"],
    },
    {
      name: "BJH3 Google Calendar",
      url: "borderjumpersh3@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "bjh3",
        // #775 — BJH3 is El Paso, TX (Mountain Time). Pin the IANA zone so any
        // timed event whose source DTSTART was authored in another zone is
        // normalized to El Paso wall-clock at extraction (the "EPH3 Turkey Puke"
        // event was created in Eastern and surfaced "2:00 PM EST"). All-day
        // events carry no dateTime, so this is a no-op for them.
        timezone: "America/Denver",
        // BJH3 publishes every run as an all-day event (no start times), so the
        // adapter must opt in or it drops all of them by default (adapter.ts:1349).
        includeAllDayEvents: true,
        // The owner also bulk-added US holidays as plain all-day events (no Google
        // holiday-calendar organizer, so the adapter's organizer-email filter at
        // adapter.ts:1376 can't catch them). These title patterns strip the holidays.
        // CAUTION: patterns must not match real runs — the calendar has runs named
        // "Halloween Hash" and "Easter Hash"/"Easter Wookie", so the Halloween/Easter
        // patterns are anchored to the exact holiday titles, not a bare ^prefix.
        skipPatterns: [
          String.raw`^Thanksgiving\b`,
          String.raw`^Veterans\s+Day\b`,
          String.raw`^Halloween$`,
          String.raw`^Indigenous\s+Peoples?'?s?\s+Day\b`,
          String.raw`Daylight\s+Saving`,
          String.raw`^Independence\s+Day\b`,
          String.raw`^Memorial\s+Day\b`,
          String.raw`^Labor\s+Day\b`,
          String.raw`^Christmas\b`,
          String.raw`^New\s+Year`,
          String.raw`^Martin\s+Luther\s+King`,
          String.raw`^Columbus\s+Day\b`,
          String.raw`^Presidents?'?s?\s+Day\b`,
          String.raw`^Easter\s+(?:Sunday|Monday)$`,
          String.raw`^Juneteenth\b`,
          String.raw`^St\.?\s+Patrick'?s\s+Day$`,
          String.raw`^Tax\s+Day$`,
          String.raw`^Cinco\s+de\s+Mayo$`,
          String.raw`^Mother'?s\s+Day$`,
          String.raw`^Father'?s\s+Day$`,
          String.raw`^Flag\s+Day$`,
        ],
      },
      kennelCodes: ["bjh3"],
    },
    // --- San Antonio H3 (#3249) ---
    // The public JSON feed behind sanantonioh3.com's event list. It keeps past runs.
    // sah3.com is a parked domain and sah3.org an unfinished site with made-up events.
    {
      name: "San Antonio H3 Website Events",
      url: "https://mc8qc7mip3.execute-api.us-east-1.amazonaws.com/events",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      kennelCodes: ["sah3"],
    },
    // --- Corpus Christi (1 Google Calendar) ---
    {
      name: "Corpus Christi H3 Calendar",
      url: "c2h3hash@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        // This is the shared Corpus Christi-area calendar: ~70% of its events
        // are Bay Area Larrikins (BALH3) or Coastal Bend (CBH3) runs, not C2H3.
        // Route each prefix to its own kennel; prefix-less themed trails fall to
        // the C2H3 default (the calendar owner). Specific patterns precede
        // generic. NOT strictKennelRouting: legit C2H3 trails are frequently
        // posted without a kennel prefix ("Cinco de Mayo May Trail").
        kennelPatterns: [
          [String.raw`^BALH3\b|^Bay Area Larrikin`, "balh3"],
          [String.raw`^CBH3\b`, "cbh3-cc"],
          [String.raw`^C2H3\b|^Corpus Christi`, "c2h3"],
        ],
        defaultKennelTag: "c2h3",
        // Coastal Bend (CBH3) posts ~all of its runs as all-day entries, so
        // they're invisible without this. Trades in a handful of all-day
        // personal/admin one-offs (routed to the C2H3 default), which is an
        // acceptable cost for capturing the CBH3 kennel.
        includeAllDayEvents: true,
        // Calendar feed publishes dateTime as UTC; without this the wall-clock
        // slice misreads the UTC hour as local and trips event-improbable-time
        // on every Thursday run (#964 + 15 daily duplicates).
        timezone: "America/Chicago",
        // #2046 — the SUMMARY is the title. Some C2H3 events pair a bare-code
        // SUMMARY ("C2H3") with boilerplate marketing prose in DESCRIPTION;
        // without this the generic description fallback surfaced that prose as
        // the title.
        summaryIsCanonicalTitle: true,
        // #3361: social entries with no run number or hare, not trails. The last is "Teal dress 👗 TYT’S".
        skipPatterns: [
          String.raw`^(?:Crafting and singing|Barefoot Mardi Gras|Icbinm|Teal dress .*TYT['’]?S)$`,
        ],
      },
      kennelCodes: ["c2h3", "balh3", "cbh3-cc"],
    },
    // --- Killeen, TX (Google Calendar) ---
    {
      // Hill Country H3 (hch3.net) public Google Calendar. Also carries the
      // sister full-moon kennel Heart of Texas H3, plus Wako H3 (Waco, not
      // onboarded), an Austin H3 cross-post, Thursty Thursday rows and the
      // owner's personal/holiday entries, so strict routing keeps only the
      // anchored prefixes. HOTH3 before HCH3 so "HOT Humpin" never falls to HCH3.
      // All-day entries ("HOTH3 Analversary", novelty days) stay dropped
      // (includeAllDayEvents off).
      // futureHorizonDays: the kennel edits instances of a biweekly template
      // series in place; un-edited instances past ~3 months carry a stale
      // "#760" run number. Real curated instances reach ~91 days ahead. Inside
      // that window the adapter clears the template's number from un-edited
      // ("Hares: ???") instances (#2994, clearTemplateRunNumbers).
      name: "Hill Country H3 Google Calendar",
      url: "i98lot5sfibirmdp9kjp8jn604@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        kennelPatterns: [
          // The weekly Wednesday Humpin Hash (dormant since 2021) is its own kennel.
          [String.raw`^(?:HOTH3|HOT)\s+Humpin`, "hoth3-humpin"],
          [String.raw`^Heart of Texas\b|^HOTH3\b`, "hoth3"],
          [String.raw`^Hill Country\b|^HCH3\b`, "hch3"],
        ],
        strictKennelRouting: true,
        skipPatterns: ["Miss Management", "Pub Call"],
        futureHorizonDays: 100,
        // #2993: most titles omit the "#" ("Hill Country H3 Trail 650 WARNO").
        // A sub-run ("Trail 399.1") is not run 399.
        summaryRunNumberPatterns: [String.raw`^Hill Country H3 Trail\s+(\d{3,4})\b(?!\.\d)`],
      },
      kennelCodes: ["hch3", "hoth3", "hoth3-humpin"],
    },
    {
      // Backfill-only provenance: 2010→2025 history is inserted once by
      // scripts/backfill-hch3-history.ts, never by scraping this row. A
      // separate disabled row keeps the backfilled events out of the live
      // source's reconcile window (archive-source safety pattern);
      // upcomingOnly is belt-and-suspenders should it ever be enabled.
      name: "Hill Country H3 Calendar Archive",
      url: "i98lot5sfibirmdp9kjp8jn604@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      enabled: false,
      trustLevel: 7,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["hch3", "hoth3", "hoth3-humpin"],
    },
    // ===== UPSTATE NEW YORK =====
    // --- Rochester (Google Calendar) ---
    {
      name: "Flour City H3 Google Calendar",
      url: "flourcitymismanagement@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "flour-city",
        // #3748: "Trail is Thursday" notices repeat a run posted on its own day.
        skipPatterns: [String.raw`\bTrail is (?:mon|tues|wednes|thurs|fri|satur|sun)day\b`],
        // #3746: "Join your undead hares Swayze & Home Blown", "X and Y will be setting".
        proseHarePatterns: [
          String.raw`\bhares ([A-Z][\w'’]*(?: [A-Z][\w'’]*)*(?: (?:&|and) [A-Z][\w'’]*(?: [A-Z][\w'’]*)*)?)`,
          String.raw`^([A-Z][\w'’]*(?: [A-Z][\w'’]*)*(?: (?:&|and) [A-Z][\w'’]*(?: [A-Z][\w'’]*)*)?) will be setting\b`,
        ],
      },
      kennelCodes: ["flour-city"],
    },
    // --- Syracuse (HTML scraper) ---
    {
      name: "SOH4 Website",
      url: "https://www.soh4.com/trails/feed/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 180,
      // RSS feed at /trails/feed/ is a rolling window — past trail posts scroll
      // off as new ones are added. Reconciler must skip past events. (#1263)
      config: { defaultKennelTag: "soh4", upcomingOnly: true },
      kennelCodes: ["soh4"],
    },
    // --- Capital District (HTML scraper) ---
    {
      name: "Halve Mein Website",
      url: "https://www.hmhhh.com/index.php?log=upcoming.con",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 180,
      // ?log=upcoming.con is explicitly the "upcoming events" view — past trails
      // fall off once they pass. Reconciler must skip past events. (#1263)
      config: { defaultKennelTag: "halvemein", upcomingOnly: true },
      kennelCodes: ["halvemein"],
    },
    // --- Ithaca (HTML scraper) ---
    {
      name: "IH3 Website Hareline",
      url: "http://ithacah3.org/hare-line/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: { defaultKennelTag: "ih3", upcomingOnly: true },
      kennelCodes: ["ih3"],
    },
    // --- Buffalo (Google Calendar) ---
    {
      name: "Buffalo H3 Google Calendar",
      url: "hashinthebuff@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "bh3",
      },
      kennelCodes: ["bh3"],
    },
    {
      // #3231: the kennel's own events page. Its runs after Jan 2026 are only here; the
      // calendar holds blank repeating entries on those dates.
      name: "Buffalo H3 Squarespace Events",
      // The site root: event links are built from it. The page is `collectionPath`.
      url: "https://www.hashinthebuff.com",
      type: "HTML_SCRAPER" as const,
      // Above the calendar's 7, so a posted run's title and venue replace a blank entry's.
      trustLevel: 8,
      scrapeFreq: "daily",
      // The page keeps every run since 2017.
      scrapeDays: 3650,
      // No upcomingOnly: the month walk reads every past run, and with it reconcile
      // could not cancel the past runs whose title says CANCELLED.
      config: {
        kennelTag: "bh3",
        collectionPath: "/new-events",
        readBodyLines: true,
        minRunNumber: 100,
        // Flour City's own events, and a committee meeting.
        silentlySkipPatterns: [
          { pattern: String.raw`^FCH3\b`, field: "title" },
          { pattern: "^Mismanagement Meeting", field: "title" },
        ],
      },
      kennelCodes: ["bh3"],
    },
    // --- Hudson Valley (Meetup) ---
    {
      name: "Hudson Valley H3 Meetup",
      url: "https://www.meetup.com/Hudson-Valley-Hash-House-Harriers/",
      type: "MEETUP" as const,
      // Disabled 2026-11-05 (silent-zero triage): Meetup group shows no events of its own; last hvh3-ny event 2024-11-02.
      enabled: false,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        groupUrlname: "Hudson-Valley-Hash-House-Harriers",
        kennelTag: "hvh3-ny",
      },
      kennelCodes: ["hvh3-ny"],
    },
    // ===== PENNSYLVANIA (outside Philly) =====
    // --- Pittsburgh (Google Calendar aggregator) ---
    {
      name: "Pittsburgh Hash Calendar",
      url: "pghhashcalendar@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      // #2009 — kept at 365 (NOT a backfill size): scrapeDays also bounds
      // reconcile's cancellation window, which must match the adapter's 365-day
      // future-fetch cap. The 2008→present archive (~900 events) is pulled
      // out-of-band by scripts/backfill-gcal-history.ts — see its header.
      scrapeDays: 365,
      config: {
        defaultKennelTag: "pgh-h3",
        // Some runs are posted as all-day entries until the details are set.
        includeAllDayEvents: true,
        // #3637: "SAC #2" numbers the Speedy Ass Chuggers series, not PGH H3 runs.
        notRunNumberPatterns: [String.raw`\bSAC(?:-H3)?\s*#\s*\d+`],
      },
      kennelCodes: ["pgh-h3"],
    },
    // --- Pittsburgh (Iron City iCal feed) ---
    {
      name: "Iron City H3 iCal Feed",
      url: "https://ironcityh3.com/?post_type=tribe_events&ical=1&eventDisplay=list",
      type: "ICAL_FEED" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      // #1339: feed carries ~40+ past events; widened from 180 to 1500 to recover
      // the historical archive. Paired with the iCal adapter's lookback derivation
      // (lookbackDays = source.scrapeDays ?? 90) so this also expands the past window.
      //
      // Known upstream quirk (observed 2026-05-26): when the kennel has zero
      // upcoming events, this URL returns HTTP 200 + Content-Length: 0 (the WP
      // plugin's "list" template throws on empty result rather than rendering
      // an empty VCALENDAR). When upcoming events resume being scheduled, the
      // feed returns proper content. The historical backfill went through the
      // `events/list/?eventDisplay=past&ical=1` variant via a script-side URL
      // override in scripts/backfill-ich3-history.ts — kept out of seed because
      // the past-tab URL doesn't surface upcoming events for the live cron.
      scrapeDays: 1500,
      config: {
        defaultKennelTag: "ich3",
        // upcomingOnly:true — REQUIRED so reconcile won't cancel the
        // backfilled past events (#1339) once the kennel starts publishing
        // new upcoming runs again. The seeded URL is `?eventDisplay=list`
        // (upcoming-only), so an upcoming-only scrape returning N events
        // would otherwise reconcile against ALL ich3 canonical events in
        // the ±1500d window — flipping every backfilled past row to
        // CANCELLED on the next successful cron tick.
        upcomingOnly: true,
        // allowEmptyBody:true — the WP plugin returns HTTP 200 + 0-byte body
        // when there are no upcoming events (#1753). Treat that as an
        // empty-success rather than 3 consecutive "not valid ICS" failures.
        // Safe because upcomingOnly:true stops reconcile from cancelling the
        // backfilled past events on an empty scrape.
        allowEmptyBody: true,
        // #2160: ICH3 bakes the redundant "ICH3# {N}" kennel+run prefix into the
        // SUMMARY title (e.g. "ICH3# 60 Plea Barkin", "ICH3#45 Dancin' the Night
        // Away"). Strip just that prefix — the remainder is the kennel's chosen
        // title, usually a THEME (and sometimes a hare name). The original
        // titleHarePattern was reverted (cycle follow-up): the real archive shows
        // most remainders are themes, not hares, so extracting them into
        // haresText corrupted the data; the title field is the right home.
        titleStripPrefixAliases: ["ICH3"],
        // Real hares come from the DESCRIPTION's "Hared by:" label (ICH3's
        // phrasing, which the default Hare:/Hares: parser misses), not the title.
        // Unanchored so it matches mid-line ("ICH3 #60 Hared by: Plea Barkin");
        // the standard "Hares:" form is kept as a fallback.
        harePatterns: [String.raw`Hared\s+by:\s*([^\n]+)`, String.raw`(?:^|\n)\s*Hares?:\s*([^\n]+)`],
      },
      kennelCodes: ["ich3"],
    },
    // --- State College (Nittany Valley Google Calendar) ---
    {
      name: "Nittany Valley H3 Calendar",
      url: "55k6rnam11akkav5vljqlsc6lo@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "nvhhh",
      },
      kennelCodes: ["nvhhh"],
    },
    // LVH3 Hareline Calendar — REMOVED: calendar ID returns 404, has never successfully scraped. FB is primary for LVH3.
    // --- Reading (Localendar iCal feed) ---
    {
      name: "Reading H3 Localendar",
      url: "https://localendar.com/public/readinghhh?style=X2",
      type: "ICAL_FEED" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        defaultKennelTag: "rh3",
        // #2148: the Localendar SUMMARY bakes the kennel label + run marker into
        // the title ("RH3: #1203: Deja FuckYou Hash", "RH3 #1201 …", "RH3 Pigs'
        // Head Social"). The run number is already extracted, so strip the
        // redundant prefix. Non-RH3 rows on this regional feed ("Philadelphia
        // HHH") match no alias and are left untouched.
        titleStripPrefixAliases: ["RH3", "ReadingH3"],
        // #3808: DESCRIPTION loses the line breaks between hares, venue and fee; the HTML copy has them.
        htmlDescription: true,
        // "Hash Cash $4" has no colon. These replace the built-in pattern, so it is repeated first.
        costPatterns: [
          String.raw`(?:^|\n)\s*Hash\s*Cash:\s*([^\n]+)`,
          String.raw`(?:^|\n)\s*Hash\s*Cash\s+(\$[^\n]+)`,
        ],
      },
      kennelCodes: ["rh3"],
    },
    // --- Harrisburg-Hershey (Google Calendar) ---
    {
      name: "H5 Google Calendar",
      url: "harrisburghersheyh3@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "h5-hash",
        // #3896: "H5#???" is an open run number, not a title.
        titleStripPatterns: [
          String.raw`^H5#\?+\s*[—–-]\s*`,
        ],
      },
      kennelCodes: ["h5-hash"],
    },
    // ===== DELAWARE =====
    // --- Hockessin (HTML scraper) ---
    {
      name: "Hockessin H3 Website",
      url: "https://www.hockessinhash.org/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { defaultKennelTag: "hockessin", upcomingOnly: true },
      kennelCodes: ["hockessin"],
    },
    // ===== VIRGINIA (outside DC metro) =====
    // --- Richmond (Calendar + Meetup) ---
    {
      name: "Richmond H3 Google Calendar",
      url: "979d12b454f944e14bd00e8d0d0c30b1109d6e5f37ec4817542ae35f86f90ae8@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      // Disabled 2026-11-05 (silent-zero triage): calendar abandoned (0 items); rvah3 is fed by Richmond H3 Meetup.
      enabled: false,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      // #2180 — this is the shared "Richmond, BIB, Titanic, Chain Gang H3"
      // calendar. Without kennelPatterns every event routed to RH3, leaking
      // sister-kennel runs (BIBH3, Chain Gang, TMFMH3) and a test entry
      // ("FAKE HASH #12673") onto the RH3 page. RH3's own events consistently
      // carry the "RH3" token; whitelist it and drop everything else via
      // strictKennelRouting (returns null before kennelTag assignment, so no
      // source-kennel-guard alerts). The sisters are served by the Meetup source.
      config: {
        defaultKennelTag: "rvah3",
        kennelPatterns: [[String.raw`\b(?:RH3|RVAH3)\b`, "rvah3"]],
        strictKennelRouting: true,
      },
      kennelCodes: ["rvah3"],
    },
    {
      name: "Richmond H3 Meetup",
      url: "https://www.meetup.com/richmond-hash-house-harriers/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        groupUrlname: "richmond-hash-house-harriers",
        kennelTag: "rvah3",
        // RH3 + its sisters title their trails "RH3 # 1704", "BIBH3 Trail #251",
        // "Chain Gang Trail #42" — opt into run-number extraction so the kennel
        // "Latest Run" stat populates. This is an aggregate feed that also carries
        // non-trail socials ("Inter-Kennel Drinking Practice #15"), so anchor the
        // extractor to trail context (leading kennel-code token before "#", or
        // "Trail #") — the generic first-`#` parser would otherwise mint run #15
        // from the social, and runNumber feeds same-day merge identity, not just
        // the stat. TMFMH3's "Trail 299" form (no `#`) stays null either way.
        extractRunNumber: true,
        anchorTrailRunNumber: true,
        // #3284: Chain Gang's own titles name the kennel in full, which the
        // trail anchor rejects: "Chain Gang Hash House Harriers #2 - …",
        // "… Ride #6!", "Chain Gang H3 #21" and "…: Our 8th Ride!". Anchored to
        // the title start, so "Inter-Kennel Drinking Practice #5 hosted by
        // Chain Gang" stays unnumbered.
        titleRunNumberPatterns: [
          String.raw`^Chain Gang (?:Hash House Harriers|H3)\b[^#]{0,8}#\s*(\d{1,4})\b`,
          String.raw`^Chain Gang Hash House Harriers: Our (\d{1,3})(?:st|nd|rd|th) Ride\b`,
          String.raw`\bRH3\s?#(\d{4}), BIB(?:H3)?\s?#`,
        ],
        // Word-boundary patterns (not anchored) so prefixed Meetup titles like
        // "ANNUAL GENERAL MEEING: Chain Gang ... Trail #40" route correctly.
        // Closes #992. Alt names (Belle Isle, Titanic) included since the same
        // prefix-blindness affects sister kennels.
        // #2413: the full gql2 archive also titles the sisters "TMFM #124", "TFMH3 #142"
        // and "BIB # 48", which fell through to rvah3 — route those short forms too.
        kennelPatterns: [
          // #4315: the New Year's Day run all four kennels host, "HAPPY NEW BEERS! RH3 #1727, BIBH3 #??, …".
          [String.raw`\bRH3\s?#\d+, BIB(?:H3)?\s?#.*, (?:TMFMH3|TITANIC)\s?#.*, CH(?:GH3|AIN)\s?#`, ["rvah3", "bibh3", "tmfmh3", "chain-gang-hhh"]],
          // #3213: a leading TMFMH3 prefix wins over a sister's name later in the
          // title ("TMFMH3 Trail 303: The Haunting of Belle Isle").
          [String.raw`^(?:TMFMH3|TMFM|TFMH3?)\b`, "tmfmh3"],
          [String.raw`\b(?:BIBH3|BIB|Belle Isle)\b`, "bibh3"],
          [String.raw`\b(?:TMFMH3|TMFM|TFMH3?|Titanic)\b`, "tmfmh3"],
          [String.raw`\bChain Gang\b`, "chain-gang-hhh"],
        ],
        // The group also posts POHO H3 and Sassy H3 trails (kennels HashTracks doesn't
        // track); without this they'd land on RH3's page.
        skipTitlePatterns: [String.raw`\bPOHO`, String.raw`\bSassy\b`],
      },
      kennelCodes: ["rvah3", "bibh3", "tmfmh3", "chain-gang-hhh"],
    },
    // --- Fort Eustis (Calendar + Meetup) ---
    // Both also post neighbouring kennels' runs (see FEH3_NEIGHBOUR_RUNS).
    {
      name: "Fort Eustis H3 Google Calendar",
      url: "ft.eustish3@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "feh3",
        silentlySkipPatterns: [
          ...FEH3_NEIGHBOUR_RUNS,
          { pattern: String.raw`^\s*Nearby Event\s*$`, field: "description" },
        ],
        // #3787: three personal appointments, not runs.
        suppressICalUids: [
          "cpi30e1kchi66b9j6oo34b9k75h68bb161j66bb269h36c1pchijcc9kco@google.com",
          "ccqj8p31c5i3gbb16gr3gb9kclhj4bb1cgpjabb16ss32phm6os62d9p70@google.com",
          "cko30dhmccs64b9icoqjab9k70ojab9o6opm4b9m6ssj4c1kc4o62chlc4@google.com",
        ],
      },
      kennelCodes: ["feh3"],
    },
    {
      name: "Fort Eustis H3 Meetup",
      url: "https://www.meetup.com/FEH3-Hash/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        groupUrlname: "FEH3-Hash", kennelTag: "feh3", upcomingOnly: true,
        // Titles carry the run: "Trail #2591 - …", "FEH3 Trail # 2587".
        extractRunNumber: true,
        // #3784: "Length: 3~5 mi", "Shiggy: 2.69", "De-Trails : A - A trail", "On After: …".
        // #3783: "Trail 2578" has no "#".
        readTemplateFields: true,
        silentlySkipPatterns: FEH3_NEIGHBOUR_RUNS,
        titleRunNumberPatterns: [
          String.raw`^Trail\s+(\d{4})\b`,
        ],
      },
      kennelCodes: ["feh3"],
    },
    // --- BDSM H3 (Meetup) ---
    {
      name: "BDSM H3 Meetup",
      url: "https://www.meetup.com/BDSM-Hash-House-Harriers/",
      type: "MEETUP" as const,
      // Disabled 2026-11-05 (silent-zero triage): Meetup group shows no events of its own; last bdsmh3 event 2022-12-19.
      // It advertised every Hampton Roads club's runs. Route them by title before turning it on again.
      enabled: false,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { groupUrlname: "BDSM-Hash-House-Harriers", kennelTag: "bdsmh3" },
      kennelCodes: ["bdsmh3"],
    },
    // --- cHARLOTtesville (Meetup) ---
    {
      name: "cHARLOTtesville H3 Meetup",
      url: "https://www.meetup.com/meetup-group-xxcniptw/",
      type: "MEETUP" as const,
      // Retired (#3248, migration 20261208150000): the group lists no events; replaced by
      // "cHARLOTtesville H3 Website" (replacedById set in the migration).
      enabled: false,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: { groupUrlname: "meetup-group-xxcniptw", kennelTag: "cvilleh3", upcomingOnly: true },
      kennelCodes: ["cvilleh3"],
    },
    // --- cHARLOTtesville (kennel website, #3248) ---
    {
      // cvillehash.com (WordPress.com): trail posts with labelled Date/Time/Hare/Where
      // lines via the WordPress.com API (newest 100 reach back to Apr 2024), plus
      // upcoming rows of the home page's "2026 Hareline" widget that have real content.
      // "Need Hare" rows are skipped: a third of 2026's had no trail.
      name: "cHARLOTtesville H3 Website",
      url: "https://cvillehash.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 1095,
      config: { upcomingOnly: true },
      kennelCodes: ["cvilleh3"],
    },
    // --- Fredericksburg (Static Schedule — kennel already exists, adding source) ---
    // Clubs that post runs only in a private Facebook group: dates from the schedule they state
    // there, checked against Half-Mind ("Alive and Verified", Dec 2026).
    {
      name: "Mount Vernon H3 Static Schedule",
      url: "https://www.facebook.com/groups/118155668390181",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "mvh3",
        rrule: "FREQ=WEEKLY;BYDAY=SA",
        startTime: "10:00",
        defaultTitle: "Mount Vernon H3 Weekly Run",
        defaultLocation: "Alexandria, VA",
        defaultDescription: "Every Saturday morning at 10 AM in Alexandria and the surrounding area. Start locations are posted in the Facebook group: https://www.facebook.com/groups/118155668390181",
      },
      kennelCodes: ["mvh3"],
    },
    {
      name: "Great Falls H3 Static Schedule (Summer Wednesdays)",
      url: "https://www.facebook.com/groups/233500586739346",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "gfh3",
        rrule: "FREQ=WEEKLY;BYDAY=WE;BYMONTH=4,5,6,7,8,9",
        startTime: "19:00",
        defaultTitle: "Great Falls H3 Weekly Run",
        defaultLocation: "Great Falls, VA",
        defaultDescription: "Wednesday evenings in spring and summer, usually at 7 PM. The season changes around April and October. Start locations are posted in the Facebook group: https://www.facebook.com/groups/233500586739346",
      },
      kennelCodes: ["gfh3"],
    },
    {
      name: "Great Falls H3 Static Schedule (Winter Saturdays)",
      url: "https://www.facebook.com/groups/233500586739346",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "gfh3",
        rrule: "FREQ=WEEKLY;BYDAY=SA;BYMONTH=10,11,12,1,2,3",
        defaultTitle: "Great Falls H3 Weekly Run",
        defaultLocation: "Great Falls, VA",
        defaultDescription: "Saturdays in fall and winter; the start time varies. The season changes around April and October. Times and start locations are posted in the Facebook group: https://www.facebook.com/groups/233500586739346",
      },
      kennelCodes: ["gfh3"],
    },
    {
      name: "Bay 2 Beaches H3 Static Schedule",
      url: "https://www.facebook.com/groups/1387039994854156",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "b2b-h3",
        rrule: "FREQ=MONTHLY;BYDAY=1SU",
        startTime: "14:00",
        defaultTitle: "Bay 2 Beaches H3 Monthly Run",
        defaultLocation: "Tampa, FL",
        defaultDescription: "First Sunday of each month, around Tampa Bay and the Pinellas beaches. Start locations are posted in the Facebook group: https://www.facebook.com/groups/1387039994854156",
      },
      kennelCodes: ["b2b-h3"],
    },
    {
      name: "FUH3 Static Schedule",
      url: "https://www.facebook.com/groups/fuh3va/",
      type: "STATIC_SCHEDULE" as const,
      // Disabled Dec 2026: the club runs every other Saturday and no source says which, so its dates were guesses.
      enabled: false,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "fuh3",
        rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA",
        anchorDate: "2026-03-08",
        startTime: "15:00",
        defaultTitle: "FUH3 Biweekly Run",
        defaultLocation: "Fredericksburg, VA",
        defaultDescription: "Check the Facebook page at https://www.facebook.com/groups/fuh3va/ for updates on locations.",
      },
      kennelCodes: ["fuh3"],
    },
    // --- Tidewater H3 family — official website calendar (th3.org) ---
    // The /calendar page inlines a FullCalendar feed (trailCalendarEvents) with
    // real run numbers, hares, locations, and themed titles, plus a forward
    // placeholder skeleton for the weekly kennels. The adapter also pulls
    // /upcoming-events for multi-day campouts/Dining-Ins (endDate + HashRego
    // registration links). One source feeds the whole Tidewater family (host +
    // 5 sub-kennels). Replaces the retired STATIC_SCHEDULE source below (#2416).
    {
      name: "Tidewater H3 Website Calendar",
      url: "https://th3.org/calendar",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 120,
      config: {
        upcomingOnly: true,
      },
      kennelCodes: ["twh3", "t3h3-va", "hoboh3", "vbfmh3", "mosh3", "tkdh3"],
    },
    // --- Tidewater (Static Schedule) — RETIRED, superseded by the website
    // calendar above (#2416). Kept with `enabled: false` (seeder identity is
    // name+type; deleting orphans it). Disabled atomically by the same manual
    // prod `db seed` that creates the calendar source + sub-kennels — so the
    // old source stays live until its replacement exists (no blackout gap).
    // No companion migration: a migrate-deploy-only disable would retire the
    // old feed before `db seed` provisions the new one. ---
    {
      name: "Tidewater H3 Static Schedule",
      url: "https://www.facebook.com/groups/SEVAHHH",
      type: "STATIC_SCHEDULE" as const,
      enabled: false,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "twh3",
        rrule: "FREQ=WEEKLY;BYDAY=SU",
        startTime: "14:00",
        defaultTitle: "Tidewater H3 Weekly Run",
        defaultLocation: "Virginia Beach, VA",
        defaultDescription: "Check the Facebook page at https://www.facebook.com/groups/SEVAHHH for updates on locations and times. Times vary seasonally.",
      },
      kennelCodes: ["twh3"],
    },
    // --- Lynchburg (Static Schedule — Wednesday only) ---
    {
      name: "Seven Hills H3 Static Schedule",
      url: "https://www.facebook.com/groups/41511405734/",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "7h4",
        rrule: "FREQ=WEEKLY;BYDAY=WE",
        startTime: "18:30",
        defaultTitle: "Seven Hills H3 Weekly Run",
        defaultLocation: "Lynchburg, VA",
        defaultDescription: "Check the Facebook page at https://www.facebook.com/groups/41511405734/ for updates on locations.",
      },
      kennelCodes: ["7h4"],
    },
    // Per-trail enrichment from the kennel's Google Sites homepage. Emits one
    // event per scrape (the current/upcoming trail) with real title, hares,
    // start address, and time — overrides the synthetic static-schedule values.
    {
      name: "Seven Hills H3 Google Sites",
      url: "https://sites.google.com/view/7h4/home",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 30,
      kennelCodes: ["7h4"],
    },
    // ===== NORTH CAROLINA =====
    // --- Raleigh / Triangle ---
    {
      name: "SWH3 Google Calendar",
      url: "sirwaltersh3@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "swh3",
        // #2394: ~200 SWH3 runs (Bike Hash, Geezer trails, Hare Raising Party,
        // XXXMas Market, etc.) are published as all-day (VALUE=DATE) events,
        // which the default filter dropped. Admit them so upcoming specials
        // ingest. (~440 older-than-365d historical events are recovered by a
        // one-shot wide re-scrape, not a permanent scrapeDays bump.)
        includeAllDayEvents: true,
        // #1881: hare follows the LAST dash, with or without a run number:
        // "SWH3 #1794 -Pukey", "SWH3- I Do Greek and Frau Farter",
        // "SWH3- Bad Beer Hash- PITA" (→ PITA). Single-kennel source, so the
        // un-anchored last-dash capture is safe; the looksLikeHareName gate
        // rejects placeholder/kennel-code captures.
        titleHarePattern: String.raw`-\s*([^-]+)$`,
        defaultTitle: "SWH3 Trail",
      },
      kennelCodes: ["swh3"],
    },
    {
      name: "SWH3 Trail Announcements",
      url: "https://swh3.wordpress.com/category/trail-announcements/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      kennelCodes: ["swh3"],
    },
    {
      name: "Carolina Larrikins Google Calendar",
      url: "3p2vupffo2qukm6ee8gg9clo3o@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: { defaultKennelTag: "larrikins" },
      kennelCodes: ["larrikins"],
    },
    // #4297: the "Next Trail" page, overwritten for each run. Trust 8: it is where the kennel posts
    // the start, so it goes over the static schedule's "Raleigh, NC".
    {
      name: "Carolina Larrikins Next Trail",
      url: "https://www.carolinalarrikins.com/next-hash/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["larrikins"],
    },
    // #4298: the calendar has been empty since December 2026. The contact page says "1st & 3rd
    // Wednesday of each month".
    staticScheduleSource({
      name: "Carolina Larrikins Static Schedule",
      url: "https://www.carolinalarrikins.com/contact/",
      kennelTag: "larrikins",
      rrule: "FREQ=MONTHLY;BYDAY=1WE",
      startTime: "18:30",
      defaultTitle: "Carolina Larrikins Trail",
      defaultLocation: "Raleigh, NC",
      defaultDescription: "1st and 3rd Wednesday of every month, 6:30 PM, in the Raleigh-Durham area. Check https://www.carolinalarrikins.com/next-hash/ for the start.",
    }),
    staticScheduleSource({
      name: "Carolina Larrikins Static Schedule (3rd Wednesday)",
      url: "https://www.carolinalarrikins.com/contact/#3rd-wednesday",
      kennelTag: "larrikins",
      rrule: "FREQ=MONTHLY;BYDAY=3WE",
      startTime: "18:30",
      defaultTitle: "Carolina Larrikins Trail",
      defaultLocation: "Raleigh, NC",
      defaultDescription: "1st and 3rd Wednesday of every month, 6:30 PM, in the Raleigh-Durham area. Check https://www.carolinalarrikins.com/next-hash/ for the start.",
    }),
    // --- Charlotte (Meetup) ---
    {
      name: "Charlotte H3 Meetup",
      url: "https://www.meetup.com/charlotte-hash-house-harriers/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true, groupUrlname: "charlotte-hash-house-harriers", kennelTag: "ch3-nc",
        // #3273: trails are titled "Charlotte H3 Trail #1246", "Trail# 1215" or
        // "Trail 1192"; the socials ("Thirsty Thursday", "Drinking Practice")
        // carry no number. Anchored to the trail context, as Richmond is.
        extractRunNumber: true,
        anchorTrailRunNumber: true,
        // #3276: "Shiggy: 2.69", "Turds (dogs): No", "Pre-lube: …", "On After: …".
        readTemplateFields: true,
      },
      kennelCodes: ["ch3-nc"],
    },
    // --- Asheville (Meetup) ---
    {
      name: "Asheville H3 Meetup",
      url: "https://www.meetup.com/AVLH3-On-On/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        groupUrlname: "AVLH3-On-On", kennelTag: "avlh3", upcomingOnly: true,
        // Titles carry the run: "AVLH3 #873 - …", "#874 …", "AH3 Trail #875 - …".
        // Placeholders ("#86?", "#8??", "#???") stay unnumbered.
        extractRunNumber: true,
      },
      kennelCodes: ["avlh3"],
    },
    // --- Wilmington / Cape Fear (WordPress.com blog API) ---
    {
      name: "Cape Fear H3 Website",
      url: "https://capefearh3.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: { defaultKennelTag: "cfh3", upcomingOnly: true },
      kennelCodes: ["cfh3"],
    },
    // --- Fayetteville (Meetup) ---
    {
      name: "Carolina Trash H3 Meetup",
      url: "https://www.meetup.com/fayetteville-running-training-meetup-group/",
      type: "MEETUP" as const,
      enabled: false, // #3628: Meetup closed the group
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: { groupUrlname: "fayetteville-running-training-meetup-group", kennelTag: "ctrh3", upcomingOnly: true },
      kennelCodes: ["ctrh3"],
    },
    // ===== FLORIDA =====
    // BVD H3 calendar: added in prod through the admin UI (2026-03-10) and never
    // seeded. Copied from prod 2026-11-20 so a reseed or fresh DB keeps it.
    {
      name: "BVD H3 (Melbourne, FL)",
      url: "bvdhashhouseharriers@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 8,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      config: { defaultKennelTag: "BVDH3" },
      kennelCodes: ["bvd-h3"],
    },
    // --- API-based sources ---
    {
      name: "Miami H3 Meetup",
      url: "https://www.meetup.com/miami-hash-house-harriers/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        groupUrlname: "miami-hash-house-harriers",
        kennelTag: "mia-h3",
        // #1562 — Miami's title convention is unambiguously "Miami H3 Trail
        // #NNNN ..." / "MIAMI H3 #NNNN ..." / "TRAIL #NNNN ...". Opting in
        // lets the Meetup adapter promote the embedded `#NNNN` into the
        // canonical `runNumber` column. Gated per-source because most Meetup
        // sources have looser title conventions and the shared
        // extractHashRunNumber helper isn't tight enough to use globally.
        extractRunNumber: true,
      },
      kennelCodes: ["mia-h3"],
    },
    {
      // #1563 — Meetup source goes dark 2026-05-31. STATIC_SCHEDULE keeps Miami
      // emitting weekly Thursday placeholders post-deadline. Trust 3 lets the
      // higher-trust Meetup source win title/location enrichment until 5/31;
      // afterwards this becomes the sole source of placeholder events. Flip
      // Miami Meetup `enabled: false` post-deadline as a manual follow-up.
      name: "Miami H3 Static Schedule",
      url: "https://www.facebook.com/groups/miami.hash.house.harriers",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "mia-h3",
        rrule: "FREQ=WEEKLY;BYDAY=TH",
        anchorDate: "2026-05-21",
        startTime: "18:30",
        timezone: "America/New_York",
        defaultTitle: "Miami H3 Weekly Run",
        defaultLocation: "Miami, FL",
        defaultDescription: "Weekly Thursday trail. Check Facebook for location and hare details.",
      },
      kennelCodes: ["mia-h3"],
    },
    {
      name: "Key West H3 Google Calendar",
      url: "264vvpn7002rqbm1f82489fl8c@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "kwh3",
        // #4092: Fantasy Fest, Conch Republic Days and the like are all-day entries.
        includeAllDayEvents: true,
        skipPatterns: [
          // #3705: the calendar also holds private guest stays ("<Name> family in <unit>").
          String.raw`\bfamily\s+in\s+(?:unit\s+|#\s*)?\d+\b`,
          String.raw`\bbirthday$`,
          // Members' trips and other kennels' events abroad, not Key West runs.
          String.raw`\b(?:Phuket|Suriname|PanSoAm|Greece (?:Hash Cat|Sunsail)|Alaska Interhash|Tour through the Balkans|Eurohash|Croatia Sunsail|Pan Asia|Maldives)\b`,
          // The same for timed entries: the stops of a Balkan trip, then other trips, cruises and a booking reminder.
          String.raw`\b(?:Balkan Hash Tour|Sofia, Bulgaria|Serbia Hash|N\. Macedonia|Lefkas)\b`,
          String.raw`\b(?:Vancouver PreLube|Dubrovnik|IAH \d{4}|Airbnb|Babe's Hash Cruise|Pan-Asia)\b`,
          // #4090: the town's own events, not kennel runs. "Hash Fantasy Fest" and the Fantasy Fest 5K stay.
          String.raw`\b(?:Christmas Lights Parade|Seafood Festival)\b`,
          String.raw`^(?:King Mango Strut|Movie|Fantasy Fest|Conch Republic Days|Hemingway Days)$`,
          String.raw`^(?:Brunch at|Reef Relief)\b`,
        ],
      },
      kennelCodes: ["kwh3"],
    },
    {
      name: "O2H3 Google Calendar",
      url: "hashcalendar@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "o2h3",
        // #1796: O2H3 packs run number + a literal "Title:" label into the
        // summary ("O2H3 #: 2340 Title: Grand Hash Ocoee 6: Hood Hustle",
        // "O2H3# 2336 Green dress"). The `#:` colon form is parsed for the run
        // number by the shared extractHashRunNumber; these patterns strip the
        // leading kennel+number+label noise so the display title is just the
        // theme. Char-class gaps ([\s#:]*) keep each pattern ReDoS-safe.
        titleStripPatterns: [
          String.raw`^O2H3[\s#:]*\d+[\s:]*`,
          String.raw`^Title:\s*`,
          String.raw`^[-\s]+`,
        ],
      },
      kennelCodes: ["o2h3"],
    },
    {
      // Previously DB-only; seeded here to fix seed/prod drift (#1846). Config
      // mirrors prod exactly — kennelTagRules.default stays the "OKissMe H3"
      // shortName (resolved via the kennel resolver) so RawEvent fingerprints
      // don't churn. `description: 8` wires the "Trail Notes" column so future
      // events get a real blurb instead of the city name the old config leaked.
      name: "OKissMe H3 Hareline",
      url: "https://docs.google.com/spreadsheets/d/1MMS96JayUN3TBITvmLyc-TQH9RvjzcHcPwjn2cGHoVs/edit?gid=223708191#gid=223708191",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 9,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        sheetId: "1MMS96JayUN3TBITvmLyc-TQH9RvjzcHcPwjn2cGHoVs",
        tabs: ["OKissMeH3 Hareline"],
        // Number,Date,Time,Location,Address,Primary Hare,Other Hare,Theme,Trail Notes,...
        // (Time col 2 is repurposed as attendance count on past rows — not mapped.)
        columns: { runNumber: 0, date: 1, location: 3, address: 4, hares: 5, title: 7, description: 8 },
        kennelTagRules: { default: "OKissMe H3" },
        startTimeRules: { byDayOfWeek: { Sun: "11:00" } },
      },
      kennelCodes: ["okissme-h3"],
    },
    // --- WCFH Calendar (11 Tampa Bay kennels) ---
    {
      name: "West Central FL Hash Calendar",
      url: "https://www.jollyrogerh3.com/WCFH_Calendar.htm",
      type: "HTML_SCRAPER" as const,
      // Disabled Nov 2026: the page states the calendar "has been discontinued
      // until further notice" (last modified 2026-05-15; every cell empty).
      enabled: false,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      kennelCodes: ["barf-h3", "b2b-h3", "jrh3", "lh3-fl", "sbh3", "lush", "nsah3", "circus-h3", "sph3-fl", "tth3-fl", "tbh3-fl"],
    },
    // --- Static schedule sources ---
    {
      name: "Wildcard H3 Static Schedule",
      url: "https://www.facebook.com/groups/373426549449867/",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "wildcard-h3",
        rrule: "FREQ=WEEKLY;BYDAY=MO",
        anchorDate: "2026-03-02",
        startTime: "18:30",
        defaultTitle: "Wildcard H3 Weekly Run",
        defaultLocation: "Fort Lauderdale, FL",
        defaultDescription: "Weekly Monday evening trail. Check Facebook for start location.",
      },
      kennelCodes: ["wildcard-h3"],
    },
    {
      name: "H6 Static Schedule",
      url: "https://www.facebook.com/HollyweirdH6/",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "h6",
        rrule: "FREQ=WEEKLY;BYDAY=FR",
        anchorDate: "2026-03-06",
        startTime: "18:30",
        defaultTitle: "H6 Weekly Run",
        defaultLocation: "Hollywood, FL",
        defaultDescription: "Weekly Friday evening trail. BYOB. Check Facebook for start location.",
      },
      kennelCodes: ["h6"],
    },
    {
      name: "PBH3 Static Schedule",
      url: "https://www.facebook.com/groups/pbhhh/",
      type: "STATIC_SCHEDULE" as const,
      // Disabled Dec 2026: it projected weekly Wednesdays; the club runs every other weekend and no source says which.
      enabled: false,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "pbh3",
        rrule: "FREQ=WEEKLY;BYDAY=WE",
        anchorDate: "2026-03-04",
        startTime: "18:30",
        defaultTitle: "Palm Beach H3 Weekly Run",
        defaultLocation: "Wellington, FL",
        defaultDescription: "Weekly Wednesday trail. Check Facebook for start location.",
      },
      kennelCodes: ["pbh3"],
    },
    {
      // DISABLED in favour of the WordPress source below (#static-only-audit).
      // GATR's real cadence is ~monthly on VARYING Saturdays, so this fixed
      // "3rd Saturday" RRULE rarely lands on a real trail date — the merge
      // pipeline only replaces same-kennel/same-date rows, so keeping it enabled
      // would leave a phantom 3rd-Saturday placeholder alongside every real
      // trail. No fixed RRULE can safely fall back for this kennel; the blog is
      // authoritative. Kept (disabled) so the row isn't resurrected.
      name: "GATR H3 Static Schedule",
      url: "https://gatrh3.wordpress.com",
      type: "STATIC_SCHEDULE" as const,
      enabled: false,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "gatr-h3",
        rrule: "FREQ=MONTHLY;BYDAY=3SA",
        anchorDate: "2026-03-21",
        startTime: "14:00",
        defaultTitle: "GATR H3 Monthly Trail",
        defaultLocation: "Gainesville, FL",
        defaultDescription: "Monthly Saturday trail run. Check WordPress blog for start location and details.",
      },
      kennelCodes: ["gatr-h3"],
    },
    {
      // Real GATR schedule (#static-only-audit): per-trail WordPress.com posts
      // carry run number/date/time/location/cost. Replaces the disabled static
      // placeholder above — real cadence is ~monthly on varying Saturdays.
      name: "GATR H3 WordPress Trail Posts",
      url: "https://gatrh3.wordpress.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      kennelCodes: ["gatr-h3"],
    },
    // ===== GEORGIA =====
    // --- SavH3 Meetup (already in DB — ensure kennel link + bump trustLevel) ---
    {
      name: "Savannah H3 Meetup",
      url: "https://www.meetup.com/savannah-hash-house-harriers/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        groupUrlname: "savannah-hash-house-harriers",
        kennelTag: "savh3",
        // Forward-only fetch (HC getEvents / logged-out Meetup's ~10 past) — keep reconcile off past runs.
        upcomingOnly: true,
      },
      kennelCodes: ["savh3"],
    },
    // --- Atlanta Hash Board (phpBB Atom feed — 9 kennels) ---
    {
      name: "Atlanta Hash Board",
      url: "https://board.atlantahash.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        // phpBB Atom feeds are a rolling window of recent topics — past run
        // posts scroll off as new posts arrive. Reconciler must skip past
        // events. (#1263)
        upcomingOnly: true,
        // board.atlantahash.com sits behind OVH's anti-DDoS firewall, which
        // always drops Vercel (datacenter) and has, at different times, dropped
        // the home residential range (mid-2026, #2054) and the rotating VPN
        // exit (2026-11-05: 185.198.240.147 timed out while residential was
        // accepted again). Try residential first and retry each feed via the
        // VPN-relay (VPN_PROXY_URL/KEY → NAS proxy-relay-vpn → gluetun).
        egress: "residential",
        fallbackEgress: "vpn",
        forums: {
          "2": { kennelTag: "ah4", hashDay: "Saturday" },
          "4": { kennelTag: "ph3-atl", hashDay: "Saturday" },
          "5": { kennelTag: "bsh3", hashDay: "Sunday" },
          "6": { kennelTag: "sobh3", hashDay: "Sunday" },
          "7": { kennelTag: "whh3", hashDay: "Sunday" },
          "8": { kennelTag: "mlh4", hashDay: "Monday" },
          "9": { kennelTag: "duffh3", hashDay: "Wednesday" },
          "10": { kennelTag: "sluth3", hashDay: "Thursday" },
          "11": { kennelTag: "soco-h3", hashDay: "Friday" },
        },
      },
      kennelCodes: ["ah4", "ph3-atl", "bsh3", "sobh3", "whh3", "mlh4", "duffh3", "sluth3", "soco-h3"],
    },
    // --- Georgia Static Schedule sources ---
    // Southern Comfort H3 (sch3-atl) was retired into SoCo (soco-h3), which the Atlanta
    // Hash Board source above already covers (#2516, migration
    // 20261130130000_retire_sch3_atl_into_soco): it never had a confirmed run, only
    // STATIC_SCHEDULE projections. Its "SCH3 Static Schedule" source stays in prod as a
    // disabled row and is no longer seeded; do not re-add it.
    // HMH3 + CUNT H3 ATL static-schedule sources: prior URLs were dead anchors
    // (`board.atlantahash.com#hmh3` / `#cunth3` — neither kennel has a dedicated
    // sub-forum on the phpBB board, verified by site-wide search returning
    // 0 matches; #1583, #1586). No real upstream source exists for either
    // kennel today — both run as STATIC_SCHEDULE generators. URL points at the
    // regional umbrella (atlantahash.com) so the health-check signal is
    // honest rather than misleading. If a real source surfaces (FB group,
    // mailing list, dedicated page), swap the URL here.
    {
      name: "HMH3 Static Schedule",
      url: "https://atlantahash.com",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "hmh3",
        // Cadence varies between 1st and 2nd Sunday (#1585); 1st Sunday is the
        // canonical anchor — misses on 2nd-Sunday months are documented in the
        // kennel profile rather than expressed as parallel RRULEs.
        rrule: "FREQ=MONTHLY;BYDAY=1SU",
        anchorDate: "2026-03-01",
        startTime: "13:30",
        defaultTitle: "HMH3 Monthly Run",
        defaultLocation: "North Georgia",
        defaultDescription: "First Sunday monthly trail in the north Georgia foothills.",
      },
      kennelCodes: ["hmh3"],
    },
    {
      name: "CUNT H3 ATL Static Schedule",
      url: "https://atlantahash.com",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "cunth3-atl",
        rrule: "FREQ=MONTHLY;BYDAY=1TU",
        anchorDate: "2026-03-03",
        startTime: "19:00",
        defaultTitle: "CUNT H3 Monthly Run",
        defaultLocation: "Atlanta, GA",
        defaultDescription: "First Tuesday monthly evening trail in Atlanta.",
      },
      kennelCodes: ["cunth3-atl"],
    },
    {
      name: "PFH3 Static Schedule",
      url: "https://www.facebook.com/groups/peachfuzzh3",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "pfh3",
        rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=WE",
        // Trail #1184 ran 2019-11-20 (per the kennel blog). It is congruent
        // mod-14 with the prior anchor 2026-03-04, so the generated dates are
        // unchanged — but pairing it with startRunNumber lets the adapter
        // compute each occurrence's run number (#2043).
        anchorDate: "2019-11-20",
        startRunNumber: 1184,
        startTime: "18:30",
        defaultTitle: "PFH3 Biweekly Run",
        defaultLocation: "Augusta, GA",
        defaultDescription: "Alternate Wednesday evening trail. Check Facebook for start location.",
      },
      kennelCodes: ["pfh3"],
    },
    {
      name: "AUGH3 Static Schedule",
      url: "https://www.facebook.com/augustaundergroundH3",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "augh3",
        rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA",
        anchorDate: "2026-03-07",
        startTime: "14:00",
        defaultTitle: "AUGH3 Biweekly Run",
        defaultLocation: "Augusta, GA",
        defaultDescription: "Alternate Saturday trail. Check Facebook for start location.",
      },
      kennelCodes: ["augh3"],
    },
    {
      name: "MGH4 Static Schedule (Biweekly Saturday)",
      url: "https://www.facebook.com/groups/middlegeorgiahash",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "mgh4",
        rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA",
        anchorDate: "2026-03-07",
        startTime: "14:00",
        defaultTitle: "MGH4 Alternate Saturday Run",
        defaultLocation: "Macon, GA",
        defaultDescription: "Alternate Saturday trail. Check Facebook for start location.",
      },
      kennelCodes: ["mgh4"],
    },
    {
      // #1620: MGH4 advertises "Every Wednesday, every other Saturday" on
      // HashRego but only the Saturday cadence was previously seeded — the
      // entire Wednesday stream was missing from production. Split-row pattern
      // mirrors Mosquito H3 Static Schedule (1st Wed) / (3rd Wed).
      name: "MGH4 Static Schedule (Weekly Wednesday)",
      url: "https://www.facebook.com/groups/middlegeorgiahash",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "mgh4",
        rrule: "FREQ=WEEKLY;BYDAY=WE",
        anchorDate: "2026-03-04",
        startTime: "18:30",
        defaultTitle: "MGH4 Weekly Wednesday Run",
        defaultLocation: "Macon, GA",
        defaultDescription: "Weekly Wednesday evening trail. Check Facebook for start location.",
      },
      kennelCodes: ["mgh4"],
    },
    {
      name: "W3H3 GA Static Schedule",
      url: "https://www.facebook.com/groups/w3h3macon",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "w3h3-ga",
        // #3097: "every Wednesday except for the first Wednesday of the month" (mgh4.com/page/kennels).
        rrule: "FREQ=WEEKLY;BYDAY=WE;X-SKIP-NTH=1",
        anchorDate: "2026-03-04",
        startTime: "18:30",
        defaultTitle: "W3H3 Weekly Run",
        defaultLocation: "Macon, GA",
        defaultDescription: "Wednesday evening trail, except the first Wednesday of the month (drinking practice). Check Facebook for start location.",
      },
      kennelCodes: ["w3h3-ga"],
    },
    {
      // One HTML page (mgh4.com/page/next-hash) carries the current/next run for
      // BOTH Macon kennels (#static-only-audit): real date/location/time/hares.
      // Enrichment above the two STATIC_SCHEDULE rows above — trust 7 so real
      // runs win on merge. The page is low-activity (often stale) and has no
      // future events today, so it can't phantom against the static placeholders;
      // both static rows stay enabled as the forward-looking backbone.
      name: "MGH4 & W3H3 Next Hash",
      url: "https://mgh4.com/page/next-hash",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      // Single current/next-hash page: once the site advances from run A to B,
      // A stops appearing. upcomingOnly clamps reconcile to the future so a
      // recently-past off-cadence Macon trail (only carried here) isn't cancelled.
      config: { upcomingOnly: true },
      kennelCodes: ["mgh4", "w3h3-ga"],
    },
    {
      name: "CVH3 Static Schedule",
      url: "https://www.facebook.com/groups/cvh3columbus",
      type: "STATIC_SCHEDULE" as const,
      // Off since 30 Dec 2026 (#3566): its only source can't be opened, so the kennel is listing-only.
      enabled: false,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "cvh3",
        rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA",
        anchorDate: "2026-03-07",
        startTime: "11:00",
        titleTemplate: "CVH3 — {date} Hash",
        defaultLocation: "Columbus, GA",
        defaultDescription: "Alternate Saturday morning trail. Check Facebook for start location.",
      },
      kennelCodes: ["cvh3"],
    },
    {
      name: "R2H3 Static Schedule",
      url: "https://www.facebook.com/groups/r2h3rome",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "r2h3",
        rrule: "FREQ=MONTHLY;BYDAY=2SA",
        anchorDate: "2026-03-14",
        startTime: "14:30",
        defaultTitle: "R2H3 Monthly Run",
        defaultLocation: "Rome, GA",
        defaultDescription: "Second Saturday monthly trail. Check Facebook for start location.",
      },
      kennelCodes: ["r2h3"],
    },
    // ===== SOUTH CAROLINA =====
    {
      name: "Charleston Heretics Meetup",
      url: "https://www.meetup.com/charlestonheretics/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        groupUrlname: "charlestonheretics",
        kennelTag: "chh3",
        // Forward-only fetch (HC getEvents / logged-out Meetup's ~10 past) — keep reconcile off past runs.
        upcomingOnly: true,
      },
      kennelCodes: ["chh3"],
    },
    {
      name: "Charleston H3 Static Schedule",
      url: "https://www.facebook.com/groups/charlestonhash/",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "ch3-sc",
        rrule: "FREQ=WEEKLY;BYDAY=TH",
        anchorDate: "2026-03-05",
        startTime: "18:30",
        defaultTitle: "CH3 Weekly Run",
        defaultLocation: "Charleston, SC",
        defaultDescription: "Weekly Thursday evening trail. Check Facebook for start location.",
      },
      kennelCodes: ["ch3-sc"],
    },
    {
      name: "BUDH3 Static Schedule",
      url: "https://www.facebook.com/groups/beaufortuglydog/",
      type: "STATIC_SCHEDULE" as const,
      // Off since 30 Dec 2026 (#3257): its only source can't be opened, so the kennel is listing-only.
      enabled: false,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "budh3",
        rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA",
        anchorDate: "2026-03-07",
        startTime: "15:00",
        defaultTitle: "BUDH3 Biweekly Run",
        defaultLocation: "Beaufort, SC",
        defaultDescription: "Alternate Saturday trail. Check Facebook for start location.",
      },
      kennelCodes: ["budh3"],
    },
    // #1723: ColH3 runs 1st & 3rd Sunday year-round but at 3 PM in winter / 5 PM in
    // summer. STATIC_SCHEDULE sources carry a single startTime each, so the seasonal
    // time is expressed as four sources — winter (Oct–Mar @ 15:00) + summer (Apr–Sep @
    // 17:00) for each ordinal — disjoint via BYMONTH so a date generates from exactly
    // one. The four rrules match the kennel's seed scheduleRules exactly, so the
    // schedule-rule backfill's Pass-3 absorbs these Pass-1 rows cleanly (no dup
    // projection). The two original (un-suffixed) sources are the WINTER pair.
    {
      name: "Columbian H3 Static Schedule (1st Sunday)",
      url: "https://www.facebook.com/groups/columbianh3/#1st-sunday",
      type: "STATIC_SCHEDULE" as const,
      enabled: false, // #3584: no set day or time, so the kennel is listing-only
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "colh3",
        rrule: "FREQ=MONTHLY;BYDAY=1SU;BYMONTH=1,2,3,10,11,12",
        anchorDate: "2026-03-01",
        startTime: "15:00",
        titleTemplate: "ColH3 — 1st Sunday Hash",
        defaultLocation: "Columbia, SC",
        defaultDescription: "1st & 3rd Sunday trail. Check Facebook for start location.",
      },
      kennelCodes: ["colh3"],
    },
    {
      name: "Columbian H3 Static Schedule (3rd Sunday)",
      url: "https://www.facebook.com/groups/columbianh3/#3rd-sunday",
      type: "STATIC_SCHEDULE" as const,
      enabled: false, // #3584: no set day or time, so the kennel is listing-only
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "colh3",
        rrule: "FREQ=MONTHLY;BYDAY=3SU;BYMONTH=1,2,3,10,11,12",
        anchorDate: "2026-03-15",
        startTime: "15:00",
        titleTemplate: "ColH3 — 3rd Sunday Hash",
        defaultLocation: "Columbia, SC",
        defaultDescription: "1st & 3rd Sunday trail. Check Facebook for start location.",
      },
      kennelCodes: ["colh3"],
    },
    {
      name: "Columbian H3 Static Schedule (1st Sunday, Summer)",
      url: "https://www.facebook.com/groups/columbianh3/#1st-sunday-summer",
      type: "STATIC_SCHEDULE" as const,
      enabled: false, // #3584: no set day or time, so the kennel is listing-only
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "colh3",
        rrule: "FREQ=MONTHLY;BYDAY=1SU;BYMONTH=4,5,6,7,8,9",
        anchorDate: "2026-04-05",
        startTime: "17:00",
        titleTemplate: "ColH3 — 1st Sunday Hash",
        defaultLocation: "Columbia, SC",
        defaultDescription: "1st & 3rd Sunday trail. Check Facebook for start location.",
      },
      kennelCodes: ["colh3"],
    },
    {
      name: "Columbian H3 Static Schedule (3rd Sunday, Summer)",
      url: "https://www.facebook.com/groups/columbianh3/#3rd-sunday-summer",
      type: "STATIC_SCHEDULE" as const,
      enabled: false, // #3584: no set day or time, so the kennel is listing-only
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "colh3",
        rrule: "FREQ=MONTHLY;BYDAY=3SU;BYMONTH=4,5,6,7,8,9",
        anchorDate: "2026-04-19",
        startTime: "17:00",
        titleTemplate: "ColH3 — 3rd Sunday Hash",
        defaultLocation: "Columbia, SC",
        defaultDescription: "1st & 3rd Sunday trail. Check Facebook for start location.",
      },
      kennelCodes: ["colh3"],
    },
    {
      name: "Secession H3 Static Schedule",
      url: "https://secessionh3.wordpress.com",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "sech3",
        rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA",
        anchorDate: "2026-03-14",
        startTime: "15:00",
        defaultTitle: "SecH3 Biweekly Run",
        defaultLocation: "Columbia, SC",
        defaultDescription: "Alternate Saturday trail. Check Facebook for start location.",
      },
      kennelCodes: ["sech3"],
    },
    {
      // PalH3 runs the 2nd & 4th Saturday (#1903). RRULE can't express
      // "2SA,4SA" in one rule, so the schedule is split across two STATIC
      // rows. This row keeps the original name to update the existing prod
      // source in place (seeder identity = name + type); the 4th-Saturday
      // companion is a separate row below. Low-trust fallback only — the
      // "Sumter Hasher Trail Info" Google Calendar (trust 7) supersedes it
      // on any date it actually carries a trail.
      name: "Palmetto H3 Static Schedule",
      url: "https://www.facebook.com/PalmettoH3/",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "palh3",
        rrule: "FREQ=MONTHLY;BYDAY=2SA",
        anchorDate: "2026-03-14",
        startTime: "14:00",
        defaultTitle: "Palmetto H3 Trail",
        defaultLocation: "Sumter, SC",
        defaultDescription: "2nd & 4th Saturday trail at 2pm. Check the Sumter Hasher Trail calendar or Facebook for the start location.",
      },
      kennelCodes: ["palh3"],
    },
    {
      name: "Palmetto H3 Static Schedule (4th Saturday)",
      url: "https://www.facebook.com/PalmettoH3/",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "palh3",
        rrule: "FREQ=MONTHLY;BYDAY=4SA",
        anchorDate: "2026-03-28",
        startTime: "14:00",
        defaultTitle: "Palmetto H3 Trail",
        defaultLocation: "Sumter, SC",
        defaultDescription: "2nd & 4th Saturday trail at 2pm. Check the Sumter Hasher Trail calendar or Facebook for the start location.",
      },
      kennelCodes: ["palh3"],
    },
    {
      // "Sumter Hasher Trail Info" — the kennel's authoritative trail calendar
      // (per-run titles/locations/hares, e.g. Trail #99-#120). Primary source
      // when it carries near-term trails; currently it only holds an annual
      // "G Day" placeholder upcoming, so the STATIC rows above remain the
      // fallback until the kennel posts real upcoming trails (#1905).
      name: "Sumter Hasher Trail Info Calendar",
      url: "palmettoh3@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "palh3",
        // Drop non-trail noise that lives on this calendar: the annual cross-
        // kennel "G Day" placeholder, drinking practices, misman meetings,
        // other kennels' events, and festival cross-posts. (No bare `5k`
        // pattern — it would also drop a legitimately-named "...5K" trail; the
        // Oktoberfest entry that carried "5k" is already covered below.)
        skipPatterns: [
          // The placeholder renders as `"G" Day` (literal quotes); tolerate the
          // unquoted form too in case the kennel edits the title.
          String.raw`\bG\b[\s"“”]*Day\b`,
          "Drinking [Pp]ractice",
          "MisMan",
          "Beer mile",
          "Grand Strand",
          "Oktoberfest",
        ],
        runNumberPatterns: [String.raw`Trail\s*#?\s*(\d+)`],
      },
      kennelCodes: ["palh3"],
    },
    {
      name: "Upstate H3 Static Schedule",
      url: "https://www.upstatehashers.com/",
      type: "STATIC_SCHEDULE" as const,
      // Disabled Dec 2026: the club runs every other weekend and no source says which, so its dates were guesses.
      enabled: false,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "uh3",
        rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SU",
        anchorDate: "2026-03-08",
        startTime: "14:00",
        defaultTitle: "UH3 Biweekly Run",
        defaultLocation: "Greenville, SC",
        defaultDescription: "Alternate Sunday trail. Check website or Facebook for start location.",
      },
      kennelCodes: ["uh3"],
    },
    {
      // Themed special events (multi-day campouts, dress-run weekends) live in
      // the /new-events-1 Squarespace events collection — richer than the
      // recurring STATIC_SCHEDULE placeholders above. The shared
      // SquarespaceEventsAdapter reads both `upcoming` and `past`; `upcomingOnly`
      // keeps reconcile future-clamped so a recently-past special isn't cancelled
      // when Squarespace rotates it out of `past`. This source is FORWARD-ONLY:
      // ALL historical data — the two known Sep-2024 specials AND the static
      // /receding-hareline archive (#122–#334, 2008–2016) — is loaded by the
      // one-shot backfill, so the live window stays a normal forward horizon
      // rather than reaching years back. (#2420)
      name: "Upstate H3 Website",
      url: "https://www.upstatehashers.com",
      type: "HTML_SCRAPER" as const,
      // Disabled 2026-11-05 (silent-zero triage): Squarespace events collection last used Sep 2024; uh3 is fed by its static schedule.
      enabled: false,
      trustLevel: 6,
      scrapeFreq: "weekly",
      scrapeDays: 365,
      config: {
        kennelTag: "uh3",
        collectionPath: "/new-events-1",
        upcomingOnly: true,
      },
      kennelCodes: ["uh3"],
    },
    {
      name: "GOTH3 Static Schedule",
      url: "https://gothh3.com/",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      // gothh3.com is NXDOMAIN (DNS Status 3) and no replacement source has
      // been found (no FB/IG/Hash Rego presence). STATIC_SCHEDULE generates
      // events from the rrule without ever fetching the URL, so health
      // appears HEALTHY despite the dead domain — disable until a human can
      // re-onboard the kennel against a real channel. (#1231)
      enabled: false,
      config: {
        kennelTag: "goth3",
        rrule: "FREQ=MONTHLY;BYDAY=3SA",
        anchorDate: "2026-03-21",
        startTime: "14:30",
        defaultTitle: "GOTH3 Monthly Run",
        defaultLocation: "Greenville, SC",
        defaultDescription: "Third Saturday monthly trail. Casual walker/runner mix.",
      },
      kennelCodes: ["goth3"],
    },
    {
      name: "Grand Strand H3 Static Schedule",
      url: "https://www.facebook.com/GrandStrandHashing/",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "gsh3",
        rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA",
        // Phase from the Facebook events (Feb 28, Mar 14 … Nov 7 2026). The old 03-07 anchor
        // generated the in-between Saturdays — 0 HIT / 13 MISS in the Travel ledger.
        anchorDate: "2026-03-14",
        startTime: "16:00",
        defaultTitle: "GSH3 Biweekly Run",
        defaultLocation: "Myrtle Beach, SC",
        defaultDescription: "Alternate Saturday trail. Check Facebook for start location.",
      },
      kennelCodes: ["gsh3"],
    },
    // GSH3 Facebook Page hosted_events — primary coverage path (T2c canary).
    // Logged-out scrape of /upcoming_hosted_events returns SSR'd GraphQL with
    // real event titles, locations, and lat/lng. Higher trust than the
    // STATIC_SCHEDULE fallback (above) so its richer data wins on merge.
    // upcomingOnly=true: events drop off the upcoming tab once they pass —
    // the reconciler must not interpret that as a cancellation signal.
    {
      name: "Grand Strand H3 Facebook Hosted Events",
      url: "https://www.facebook.com/GrandStrandHashing/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "gsh3",
        pageHandle: "GrandStrandHashing",
        timezone: "America/New_York",
        // #1939/#2561: FB serves a datacenter-IP checkpoint wall to this Page from
        // Vercel — fetch via residential proxy first (skips the wasted direct hit).
        useResidentialProxy: true,
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["gsh3"],
    },
    // Massachusetts
    {
      name: "Happy Valley H3 Static Schedule",
      url: "https://happyvalleyh3.org/",
      type: "STATIC_SCHEDULE" as const,
      // DISABLED 2026-11-05: the biweekly-Thursday rule had no recorded
      // provenance. The kennel's own site (last edited 2023-05-02) listed
      // ~monthly weekend-afternoon trails (#401 Sat May 6 2PM), and its only
      // live channel is a private Facebook group. With no anchorDate the rule
      // also flip-flopped parity every scrape (reconcile churn). Re-enable only
      // with a verified cadence + anchorDate.
      enabled: false,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "hvh3",
        rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=TH",
        startTime: "18:30",
        timezone: "America/New_York",
        defaultTitle: "HVH3 Biweekly Run",
        defaultLocation: "Western Massachusetts",
        defaultDescription: "Biweekly Thursday hash in the Pioneer Valley.",
      },
      kennelCodes: ["hvh3"],
    },
    {
      name: "PooFlingers H3 Static Schedule",
      url: "https://www.facebook.com/groups/pooflingers/",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "poofh3",
        // #1390: canonical nth-prefix BYDAY (was BYSETPOS=3, silently ignored).
        rrule: "FREQ=MONTHLY;BYDAY=3SA",
        startTime: "14:00",
        timezone: "America/New_York",
        defaultTitle: "PooFH3 Monthly Run",
        defaultLocation: "New England",
        defaultDescription: "Monthly 3rd Saturday hash throughout New England.",
      },
      kennelCodes: ["poofh3"],
    },
    {
      name: "Northboro H3 Website",
      url: "https://www.northboroh3.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 90,
      kennelCodes: ["nbh3"],
    },
    // ===== VERMONT =====
    {
      name: "Von Tramp H3 Meetup",
      url: "https://www.meetup.com/vontramph3/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180,
      // #1144 / #1459: Meetup group migrated off the platform — the URL returns
      // "Group not found" and the adapter only ever ingested a recurring
      // "Future VTH3 Run" placeholder slot. Disabled; the FB Hosted Events
      // source (below) carries real events. Existing placeholder Events are
      // cleaned up post-merge via scripts/cleanup-vth3-meetup-placeholders.ts.
      enabled: false,
      config: {
        groupUrlname: "vontramph3",
        kennelTag: "vth3",
      },
      kennelCodes: ["vth3"],
    },
    // #1941: VTH3's rich primary source. The Meetup source (above) is dead and
    // the FB Hosted Events source is blocked by the datacenter-IP checkpoint
    // (#1939), so the kennel's own Squarespace hareline carries real events.
    // Parsed by the shared SquarespaceEventsAdapter via `?format=json`. The
    // Events collection lives at `/hareline` — `collectionPath` overrides the
    // adapter's default `/events` (a base URL of vontramph3.com + default would
    // resolve to the wrong `/events` collection). trustLevel 9 makes this the
    // authoritative source: its structured run#/title/street/coords/times/
    // description win over the sparser FB source when FB unblocks (merge
    // field-fill is trust-gated). The wide window walks every month back to
    // 2016 (~122 `?month=` requests), which covers the full 122-run archive
    // from Jan 2022. The old publishOn offset walk missed 4 Aug/Sep 2024 runs.
    {
      name: "Von Tramp H3 Squarespace Events",
      url: "https://www.vontramph3.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 9,
      scrapeFreq: "daily",
      scrapeDays: 3650,
      // Disabled Dec 2026: the site expired (404 since 29 Dec) and the kennel has stopped.
      enabled: false,
      config: { kennelTag: "vth3", collectionPath: "/hareline" },
      kennelCodes: ["vth3"],
    },
    {
      name: "Burlington H3 Website Hareline",
      url: "https://www.burlingtonh3.com/hareline",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Disabled Nov 2026: the hareline dropped its per-event "Add to Google
      // Calendar" links (0 events every scrape). Replaced by the public GCal below.
      enabled: false,
      config: { upcomingOnly: true },
      kennelCodes: ["burlyh3"],
    },
    {
      // The public Google Calendar linked from burlingtonh3.com/hareline. It also
      // carries other Vermont kennels' events (Leaf Peeper, Nightmare Bimbo,
      // Slopey Seconds, Non Tramp) — strict routing keeps only BTVH3.
      name: "Burlington H3 Google Calendar",
      url: "87d11c51005016fd7372d0fe76609bd0c3367183c3d7d944e5ca4b55bc5af87c@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 8,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "87d11c51005016fd7372d0fe76609bd0c3367183c3d7d944e5ca4b55bc5af87c@group.calendar.google.com",
        // BTVH3's own specials (and "BTV #846") carry no "BTVH3" in the title (#3229). A title
        // naming a sibling kennel is never claimed by the event words alone.
        kennelPatterns: [["\\bBTVH3\\b|\\bBurlington H3\\b|\\bBTV #\\d+", "burlyh3"], ["^(?!.*(?:Von Tramp|Non Tramp|Leaf Peeper|Nightmare Bimbo|Slopey Seconds|Soup H3|Oops All Bars|Bougie)).*\\b(?:Invihash|Red Dress|Bonus Pizza)\\b", "burlyh3"]],
        defaultKennelTag: "burlyh3",
        strictKennelRouting: true,
        // Descriptions carry a "Length:" line.
        readTemplateFields: true,
      },
      kennelCodes: ["burlyh3"],
    },
    // ===== RHODE ISLAND =====
    {
      name: "RIH3 Static Schedule",
      url: "https://rih3.com/",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "rih3",
        rrule: "FREQ=WEEKLY;BYDAY=MO",
        anchorDate: "2026-03-09",
        startTime: "18:30",
        timezone: "America/New_York",
        defaultTitle: "RIH3 Monday Trail",
        defaultLocation: "Rhode Island",
        defaultDescription: "Weekly Monday evening hash. 6:30 PM sharp.",
      },
      kennelCodes: ["rih3"],
    },
    {
      name: "RIH3 Website Hareline",
      url: "https://rih3.com/hareline.html",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      kennelCodes: ["rih3"],
    },
    // ===== CONNECTICUT =====
    {
      // #1689 — Narwhal H3 fully migrated off Meetup; the group
      // `meetup-group-cwrnpwpc` returns "Group not found" (deleted by
      // the kennel after the cthashing.com migration on 2026-03-10).
      // Disabling per the SWH3 / RH3 Columbus precedent in PR #1527.
      // A future cthashing.com adapter will reattach the kennel.
      name: "Narwhal H3 Meetup (CTH3)",
      url: "https://www.meetup.com/meetup-group-cwrnpwpc/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180,
      enabled: false,
      config: {
        groupUrlname: "meetup-group-cwrnpwpc",
        kennelTag: "narwhal-h3",
      },
      kennelCodes: ["narwhal-h3"],
    },
    // ===== OREGON =====
    // --- Oregon Hashing Calendar aggregator (OH3, TGIF, Cherry City events) ---
    {
      name: "Oregon Hashing Calendar",
      url: "cae3r4u2uhucmmi9rvq5eu6obg@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "cae3r4u2uhucmmi9rvq5eu6obg@group.calendar.google.com",
        // Multi-kennel pattern (#1023 step 4): titles mentioning BOTH Cherry
        // City and OH3 (e.g. "Cherry City H3 #1 / OH3 # 1340" — the inaugural
        // joint trail surfaced in #991) emit both kennels as co-hosts so the
        // event lands on both kennel pages. The array form takes precedence
        // over the single-tag patterns below per spec §2 D15, so single-kennel
        // titles still route correctly.
        kennelPatterns: [
          ["(?:Cherry City.*OH3)|(?:OH3.*Cherry City)", ["cch3-or", "oh3"]],
          // Leading emoji/punctuation is common ("🍀OH3 #1185", "🌕 OH3 #1187").
          ["^[^A-Za-z0-9]*OH3\\b|OH3 Full Moon", "oh3"],
          ["TGIF|Friday.*Pubcrawl", "tgif"],
          // Numbered OH3 runs whose summary starts with a weekday/date
          // ("Saturday Oct 9th OH3 # 1207 …", "#1157 OH3 …"). The anchored OH3
          // pattern above misses them and strict routing dropped ~40 real runs.
          // Placed after TGIF so TGIF/OH3 joint pub crawls stay tgif, and before
          // the siblings (a full-archive diff showed no routed event changes).
          [String.raw`\bOH3\s*#\s*\d|#\s*\d+\s+OH3\b`, "oh3"],
          ["Cherry City|Cherry Cherry City", "cch3-or"],
          // Sibling Oregon kennels cross-posted here. Each has its own calendar
          // (trust 8) that only reaches back to 2024-2025; this aggregator holds
          // their 2018+ history. OH3 stays first so OH3-led joint trails
          // ("OH3 #1336 / Kahuna combo") remain on oh3. Bare "SH3" is NOT routed:
          // Stumptown ("SH3 #407") and Salem ("SH3 1st Analversary") both use it.
          ["^[^A-Za-z0-9]*(?:EH3|EH2)\\b|Eugene (?:H3|Hash|Tutu)", "eh3-or"],
          ["^[^A-Za-z0-9]*(?:Stumptown|Stumptowm|StumpH3)\\b", "stumph3"],
          // Also "DeadWhores H3", "Dead Whore 20th", "The DWH turns 21" (#3560) and the
          // typo "Dead shores with Log Jammer".
          [String.raw`Dead\s*[SW]hores?\b|^[^A-Za-z0-9]*(?:The )?DWH(?:3|ash)?\b`, "dwh3"],
          ["Central Oregon|^[^A-Za-z0-9]*COH3\\b", "coh3"],
          ["^[^A-Za-z0-9]*SWH3\\b", "swh3-or"],
          ["^[^A-Za-z0-9]*(?:OKH3|Oregon Kahuna|Kahuna|Ka3na|Katuna|Kah-Two-Na|Ka-Three-Na)\\b", "okh3"],
          ["^[^A-Za-z0-9]*(?:PH4|Portland Humpin)", "ph4"],
          ["^[^A-Za-z0-9]*(?:N2H3|NNH3|No Name)\\b", "n2h3"],
          ["^[^A-Za-z0-9]*SalemH3\\b|Salem H3", "salemh3"],
        ],
        defaultKennelTag: "oh3",
        // Drop anything matching no pattern. This is a regional aggregator:
        // without strict routing every sibling kennel's run (Eugene EH3,
        // Stumptown, Dead Whores, Central Oregon, SWH3, OBGYN, Beaver, Morning
        // Wood, MWH3, …) plus template junk ("start comment- choose your
        // preferred fields") fell into the oh3 default bucket. The skipPatterns
        // below were whack-a-mole for the same leak; the 2026-11-05 wide
        // backfill surfaced ~1,090 misrouted rows back to 2018. Each sibling
        // has (or should get) its own source.
        strictKennelRouting: true,
        // Some runs are all-day entries (OH3 #1379); strict routing keeps the
        // parties and weekends that name no kennel out.
        includeAllDayEvents: true,
        // N2H3 and Kahuna used to be skipPatterns (#584, #1867); they are now
        // routed to n2h3 / okh3 above, and merge dedupes against their own
        // calendars by (kennel, date).
        // SWH3's 2018-2024 entries here are mostly undated-detail placeholders
        // ("SWH3#  - More Detrails to Follow", 61 of 74 in the wide backfill
        // preview). SWH3 has its own calendar, so drop the placeholders here.
        skipPatterns: [String.raw`^[^A-Za-z0-9]*SWH3\b.*More Detrails to Follow`],
        // #1868: hares appear in the title suffix ("OH3 #1370 Boner Spur!",
        // "OH3 #1366 w/ Mouthful") for events whose description has no "Who:"
        // line (which DEFAULT_HARE_PATTERNS already handles). First pattern:
        // "w/|with|featuring <hare>"; second: "OH3 #N <hare>". Char-class
        // captures exclude "/" and "#" so co-host titles ("OH3 #1340 / Cherry
        // City H3 #1") don't leak the sibling into hares; trailing "!" is
        // absorbed by the span so the title cleans to "OH3 #N".
        titleHarePattern: [
          String.raw`(?:w/|with|featuring)\s+([^/#!]+)!*\s*$`,
          String.raw`^OH3(?:\s+Full Moon)?\s*#\s*\d+\s+([^/#!]+)!*\s*$`,
        ],
      },
      kennelCodes: ["oh3", "tgif", "cch3-or", "eh3-or", "stumph3", "dwh3", "coh3", "swh3-or", "okh3", "ph4", "n2h3", "salemh3"],
    },
    // --- Individual kennel calendars ---
    {
      name: "No Name H3 Calendar",
      url: "63h32shgrk48ci0li17lmoijeg@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 8,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "63h32shgrk48ci0li17lmoijeg@group.calendar.google.com",
        defaultKennelTag: "n2h3",
        // Runs are all-day entries from #793 (8 Oct 2026) on. They keep the 18:45 gathering
        // time the timed entries had, unless the details name another.
        includeAllDayEvents: true,
        defaultStartTime: "18:45",
        // "(B-day trail!)" and "(Squirt's Analversay Hash!)" name the occasion, not the hare.
        // The "!" is required, so a hare called "(Snail Trail)" is still read; no "." inside, so
        // #789's "(Also..Cockjaw's B-Day Trail!)" stays in its title.
        titleStripPatterns: [String.raw`\([^().]*\b(?:trail|hash)!+\)$`],
      },
      kennelCodes: ["n2h3"],
    },
    {
      name: "Kahuna H3 Calendar",
      url: "e63ac95062e8cb80b4c470e316701cfba3046903bc6662c456efe87d52250e9e@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 8,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "e63ac95062e8cb80b4c470e316701cfba3046903bc6662c456efe87d52250e9e@group.calendar.google.com",
        defaultKennelTag: "okh3",
      },
      kennelCodes: ["okh3"],
    },
    {
      name: "Portland Humpin' Hash Calendar",
      url: "e42428cbbecf52a48618c36aa1654ec0186aa307eb6d608641ef3a9e5c243128@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 8,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "e42428cbbecf52a48618c36aa1654ec0186aa307eb6d608641ef3a9e5c243128@group.calendar.google.com",
        defaultKennelTag: "ph4",
        // PH4 publishes ~half its runs as all-day events (55 of 101 VEVENTs:
        // "PH4 #1291 - Bottom Dollar", "PH4 #1305 & OH3 Full Moon Combo", …).
        // The GCal adapter drops all-day events by default, so without this the
        // timed half is the only thing fetched — the root cause of #2088's gap.
        includeAllDayEvents: true,
      },
      kennelCodes: ["ph4"],
    },
    {
      name: "Stumptown H3 Calendar",
      url: "5e6c1e6bdcb70c74eb924aee3d74f63e13a65c91f86844f50b37f412a768e82c@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 8,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "5e6c1e6bdcb70c74eb924aee3d74f63e13a65c91f86844f50b37f412a768e82c@group.calendar.google.com",
        defaultKennelTag: "stumph3",
      },
      kennelCodes: ["stumph3"],
    },
    {
      name: "Dead Whores H3 Calendar",
      url: "e435782c94f98136bde0957e4f791bdd3a0ac0d13970bbfe1ff34f5ddc676990@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 8,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "e435782c94f98136bde0957e4f791bdd3a0ac0d13970bbfe1ff34f5ddc676990@group.calendar.google.com",
        defaultKennelTag: "dwh3",
        // #3558: the calendar is shared with personal entries, so an entry has to name
        // the kennel.
        kennelPatterns: [[String.raw`Dead\s*Whores?\b|\bDWH(?:3|ash)?\b`, "dwh3"]],
        strictKennelRouting: true,
        // #3559: a few runs are all-day entries. The yearly Adopt-A-Family one is a stub
        // ("Details cumming!!!!") that would replace the full post on the Oregon calendar.
        includeAllDayEvents: true,
        skipPatterns: [String.raw`^Adopt[- ]A[- ]Family\b`],
        // #1091 DWH3 (Portland) titles encode the hare(s) inline with the
        // kennel name. Variants:
        //   "Dead Whores H3/Tripod. And I'm Gonna Cum"
        //   "Dead Whores hash-Log Jammer and Ditch Bitch"
        //   "Dead Whores Hash-hare Mouthful"
        //   "Dead Whores-Tripod and Shitty Kitty hare"
        //   "Dead Whores Hare-Goo Swallow"
        //   "Dead Whores-Haré-Kerstan"
        //   "Dead Whores H3- CommandHo & Drool Sargent"
        //   "DWH- Jaba the Slut & Stop, Drop, and Puke"
        // The hares follow a "-" or "/", with an optional Hare/Hares/Haré label. A space
        // alone is no separator (#3557): it made hares of "H3" and of the theme in
        // "Dead Whores Analversary-Open to all!".
        titleHarePattern: [
          String.raw`^(?:Dead\s+Whores(?: H3| hash)?|DWH)\s*[-/]\s*(?:har(?:es|e|é)[-/ ])?(.+?)(?: hares| hare)?\s*$`,
          String.raw`^Dead\s+Whores hares?\s*[-/]\s*(.+)$`,
        ],
        // The label left once the hares are out: "Dead Whores-hares".
        titleStripPatterns: [String.raw`\s*[-/ ]har(?:es|e|é)$`],
        // #3557: "Cherry Come Lately hares this lovely lady prelube".
        proseHarePatterns: [String.raw`^(?!(?:The|Our|Your|My|These|Those|All|Any|No|Need|Want|Contact|Ask|Meet|Thank|Join|Who|More|Virgin)\b)([A-Z][\w'’ -]{0,30}?) hares\b`],
      },
      kennelCodes: ["dwh3"],
    },
    {
      name: "SWH3 Calendar",
      url: "898ddb527b83d7944c788bfbdb4074be5ee3c5ddf380acbdb206abd2861d6dc2@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 8,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "898ddb527b83d7944c788bfbdb4074be5ee3c5ddf380acbdb206abd2861d6dc2@group.calendar.google.com",
        defaultKennelTag: "swh3-or",
        // #2344: run #140 "Pick Up Hash" is published as an all-day event and
        // was dropped by the default filter. Admit all-day events. (Run #130
        // sits >365d back and is recovered by a bounded one-shot re-scrape that
        // stops short of the bogus 2018-04-07 placeholder rows.)
        includeAllDayEvents: true,
      },
      kennelCodes: ["swh3-or"],
    },
    {
      name: "Salem H3 Calendar",
      url: "0f125fcba18bfeca585fe7d3592c70159df9c97d620dfd68fd65a73fcd063d8c@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 8,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "0f125fcba18bfeca585fe7d3592c70159df9c97d620dfd68fd65a73fcd063d8c@group.calendar.google.com",
        defaultKennelTag: "salemh3",
        // #2209: every future SalemH3 trail is published as an all-day
        // (VALUE=DATE) event, so the default all-day filter dropped all of them
        // (0 upcoming vs 39 in source). Admit all-day events, but drop the
        // recurring "SalemH3 Placeholder (1st & 3rd Saturdays)" stubs.
        includeAllDayEvents: true,
        skipPatterns: ["SalemH3 Placeholder"],
      },
      kennelCodes: ["salemh3"],
    },
    {
      name: "Cherry City H3 Calendar",
      url: "711a1cfbec0cfbcc26ba28c79d943700e6b7c33c8c11896a86da701fc96291b6@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 8,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "711a1cfbec0cfbcc26ba28c79d943700e6b7c33c8c11896a86da701fc96291b6@group.calendar.google.com",
        defaultKennelTag: "cch3-or",
        // Every C2H3 calendar entry is all-day — without this the adapter
        // dropped all of them (0 events on every scrape, Nov 2026 triage).
        includeAllDayEvents: true,
      },
      kennelCodes: ["cch3-or"],
    },
    {
      name: "Eugene H3 Calendar",
      url: "8b593752049f42f9aca8fb04197bfb25d7f4148db8c314991e842bbf6b4ea303@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 8,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "8b593752049f42f9aca8fb04197bfb25d7f4148db8c314991e842bbf6b4ea303@group.calendar.google.com",
        defaultKennelTag: "eh3-or",
        // #1188: every Eugene event is all-day; without this they all get dropped.
        includeAllDayEvents: true,
        // #1189: emoji-delimited titles. 🌲 prefix, 👣 = hare delimiter (with
        // optional `-`), 🍺 = time/location tail. Strip 👣 + tail aggressively
        // so cards stay clean when the description carries the authoritative
        // hare and the title-tail is theme prose. Capture is greedy + adapter
        // trims — avoids the lazy + trailing-`\s*$` ReDoS shape.
        // #3872: a Hashy Hour names its venue after the time ("🍺 6:69 pm- Wetlands").
        // #3873: an event name after 👣 ("TCB's Birthday Hashtravaganza!") stays in the title, not the hares.
        // #3874: "Where:" ends at the ZIP code.
        titleHarePattern: String.raw`👣[\s:\-–—]*(?![^🍺]*\b(?:Exchange|Invihashional|Tutu|Memorial|Hashtravaganza)\b)(\S*[A-Za-z].*)`,
        titleStripPatterns: [
          String.raw`^🌲\s*`,
          String.raw`🍺.*`,
          String.raw`👣(?![^🍺]*\b(?:Exchange|Invihashional|Tutu|Memorial|Hashtravaganza)\b).*`,
          String.raw`👣\s*`,
        ],
        titleLocationPattern: String.raw`🍺\s*\d{1,2}:\d{2}\s*[ap]m\s*-\s*(\S.*)`,
        locationPatterns: [
          String.raw`^Where:\s*([^\n]*?,\s*OR\s+\d{5})\b`,
        ],
      },
      kennelCodes: ["eh3-or"],
    },
    {
      name: "Central Oregon H3 Calendar",
      url: "6ureum96qhgf13kj820i61ovq8@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 8,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "6ureum96qhgf13kj820i61ovq8@group.calendar.google.com",
        defaultKennelTag: "coh3",
        // #981: hares are encoded in the summary as `COH3 #NNN with <Hare>` /
        // `COH3 <Theme> with <Hare1> & <Hare2>`. Capture is greedy + adapter
        // trims — avoids the lazy + trailing-`\s*$` ReDoS shape.
        titleHarePattern: String.raw`\bwith\s+(\S.*)`,
        // #3353: the yearly campout ("COH3 Campout! (Trail #130-131 )") is an
        // all-day, multi-day entry.
        includeAllDayEvents: true,
      },
      kennelCodes: ["coh3"],
    },
    // ===== WASHINGTON =====
    // --- WA Hash Google Calendar (multi-kennel aggregator) ---
    {
      name: "WA Hash Google Calendar",
      url: "8d65om7lrdq538ksqednh2n648@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      // #1601: Leap Year #6-#8 (2008/2012/2016) sit far outside the default
      // 90d window. Bumped to 1500 to recover them plus historical context for
      // the other 12 WA kennels on this calendar (audit bonus).
      scrapeDays: 1500,
      config: {
        kennelPatterns: [
          ["^SH3\\b|Seattle H3", "sh3-wa"],
          ["^PSH3\\b|Puget Sound", "psh3"],
          ["^NBH3\\b|No Balls", "nbh3-wa"],
          ["^RCH3\\b|Rain City", "rch3-wa"],
          ["SeaMon", "seamon-h3"],
          ["^TH3\\b|Tacoma H3|^Tacoma", "th3-wa"],
          ["^SSH3\\b|South Sound", "ssh3-wa"],
          ["CUNTh", "cunth3-wa"],
          ["Taint", "taint-h3"],
          ["Giggity", "giggity-h3"],
          ["South End|^SEH3|^SEH5", "seh3-wa"],
          // #4155: also "HS!WTF? #120", "HS!WTF?H3 #225".
          ["HS!?WTF", "hswtf-h3"],
          ["Leap Year", "leapyear-h3"],
        ],
        defaultKennelTag: "sh3-wa",
        strictKennelRouting: true,
        // CUNTh stores many of its trail events as all-day RECURRENCE-ID overrides
        // (DTSTART;VALUE=DATE). Without this opt-in, those events are dropped by
        // the all-day filter (#1021). strictKennelRouting bounds the blast radius —
        // anything not matching kennelPatterns is still discarded.
        includeAllDayEvents: true,
        // #1406: HSWTF events whose summary is just the bare kennel code
        // "HSWTFH3" fall through to a placeholder title. Map them to a real
        // default and treat the bare code as a stale alias so the fallback
        // fires. (#1407 — the "(2011)" year suffix on Analversary events is NOT
        // a run number: extractHashRunNumber requires a "#", so it is already
        // ignored; covered by a regression test.)
        defaultTitles: { "hswtf-h3": "HSWTF Trail" },
        staleTitleAliases: { "hswtf-h3": ["HSWTFH3"] },
        // #3400: CUNTh writes the run number on the description's first line when
        // the title has none: "CUNTh #86: Kenmore…", "CunTH #87 - Goose Poop Loop".
        // The ":" / "-" is required: a bare "CUNTH #89" line (Sep 4 2025) repeats
        // the next run's number. This replaces the default description patterns for
        // every kennel on the calendar; a 1,500-day replay lost no run number.
        runNumberPatterns: [String.raw`^[ \t]*CUNTh[ \t]*#[ \t]*(\d{2,4})[ \t]*[:–—-]`],
      },
      kennelCodes: ["sh3-wa", "psh3", "nbh3-wa", "rch3-wa", "seamon-h3", "th3-wa", "ssh3-wa", "cunth3-wa", "taint-h3", "giggity-h3", "seh3-wa", "hswtf-h3", "leapyear-h3"],
    },
    // --- Per-kennel Google Sheets (secondary enrichment) ---
    {
      name: "Seattle H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/1rTa69Z12V4EAdlRGToOiMIIiFiTbqZFN653hs5DwALk",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // `gid: 0` used to work via /export?format=csv, but the endpoint began returning
        // 400 "Sorry, unable to open the file" on 2026-04-03. The gviz/tq endpoint (used
        // when gid is absent and tabs are named) still works, so we drop gid here.
        sheetId: "1rTa69Z12V4EAdlRGToOiMIIiFiTbqZFN653hs5DwALk",
        skipRows: 0,
        tabs: ["Sheet1"],
        columns: { runNumber: 0, date: 1, hares: 2, title: 3, location: 4, description: 5 },
        kennelTagRules: { default: "sh3-wa" },
      },
      kennelCodes: ["sh3-wa"],
    },
    {
      name: "Puget Sound H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/1XTN-ivc5NClSt4Z1HVYf0ddEzF3aXcnd1ZH0JFpLXm4",
      type: "GOOGLE_SHEETS" as const,
      // #2214: trust 7 (= WA Hash GCal) so the dedicated hareline is authoritative
      // for its own kennel. At trust 5 the aggregator GCal out-trusted the sheet,
      // forcing the sheet through the merge enrich branch (fill-NULL-only) — so a
      // stale `haresText` (the col-3 "Thursday" left by a pre-#2130 mapping) could
      // never be overwritten by the sheet's real col-4 hares.
      // #3636: trust 8 (like SeaMon's sheet). At 7 the calendar's "PSH3 #? (NAGPU)"
      // placeholders, scraped later, blanked the sheet's run numbers and put the theme
      // in as hares. The calendar still fills the venue and time the sheet lacks.
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        sheetId: "1XTN-ivc5NClSt4Z1HVYf0ddEzF3aXcnd1ZH0JFpLXm4",
        gid: 237970172,
        // #2130: sheet layout is Run#(0) Year(1) Date(2) Day(3) Hare(s)(4) Theme?(5).
        // The old mapping pointed `hares` at the Day column and `title` at the
        // Hare(s) column, so run #/hares/theme never reached the canonical event.
        // skipRows is 1, not 2 — there is exactly one banner row above the header;
        // processRows already treats the post-splice row 0 as the header, so
        // skipRows:2 silently dropped the first data row (run 1221).
        skipRows: 1,
        columns: { runNumber: 0, date: 2, hares: 4, title: 5 },
        kennelTagRules: { default: "psh3" },
      },
      kennelCodes: ["psh3"],
    },
    // No Balls H3 Hareline Sheet — DISABLED: sheet is private (401), no 2025/2026 data entered.
    // NBH3 events come through via the shared WA Hash Google Calendar instead.
    // Re-enable if sheet owner makes it publicly viewable.
    {
      name: "Rain City H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/1UOzHLGytOdlzjet7VE25gXAMcuU4oc8fi8gY-4cQUkA",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        sheetId: "1UOzHLGytOdlzjet7VE25gXAMcuU4oc8fi8gY-4cQUkA",
        gid: 0,
        // #2145: layout is Run#(0) Date(1) Hare(s)(2) Theme?(3); columns are correct
        // and Theme already maps to `title`. The theme→title only surfaces once the
        // merge enrichment branch backfills placeholder/default titles (the WA Hash
        // GCal out-trusts this sheet). skipRows:1 — one banner row above the header;
        // skipRows:2 dropped the first data row (run 368).
        skipRows: 1,
        columns: { runNumber: 0, date: 1, hares: 2, title: 3 },
        kennelTagRules: { default: "rch3-wa" },
      },
      kennelCodes: ["rch3-wa"],
    },
    {
      name: "SeaMon H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/12Ajped8oyheVayDmHs0d8glLVo23VOg8gRKCe4yQP-g",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        sheetId: "12Ajped8oyheVayDmHs0d8glLVo23VOg8gRKCe4yQP-g",
        gid: 0,
        // Layout: banner "SeaMon H3 Hareline"(0) → header(1) → data(2+), so
        // skipRows:1 (one banner above the header) is correct. Columns are
        // Run#(0) Date(1) Hare(s)(2) Theme/Name(3); no location column.
        skipRows: 1,
        columns: { runNumber: 0, date: 1, hares: 2, title: 3 },
        kennelTagRules: { default: "seamon-h3" },
      },
      kennelCodes: ["seamon-h3"],
    },
    {
      name: "Leap Year H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/e/2PACX-1vQ_z30ZkQNOwcAka4qU22bAGYIVjJFc5NyICst9OeUWPvi27lNK8ICkZllzLI0gjLwQDjVvlt3mMlDM/pub",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      // #1601 (partial): past runs #6-#8 (2008/2012/2016) ship via the WA Hash
      // Google Calendar's widened window above. The 2 future placeholders
      // #15-#16 (2044/2048) on this sheet are deferred — GoogleSheetsAdapter
      // applies `days` symmetrically, so bumping scrapeDays past 22yr would
      // surface every interstitial "??" placeholder row through 2048 as
      // canonical data (Codex review pushback).
      scrapeDays: 800,
      config: {
        sheetId: "anonymous",
        csvUrl: "https://docs.google.com/spreadsheets/d/e/2PACX-1vQ_z30ZkQNOwcAka4qU22bAGYIVjJFc5NyICst9OeUWPvi27lNK8ICkZllzLI0gjLwQDjVvlt3mMlDM/pub?output=csv",
        // skipRows:2 is correct here (verified live): TWO banner rows sit above
        // the header — "Leap Year H3 - Hareline"(0) + a "Leap years occur on…"
        // description(1) → header(2) → data(3+). Unlike PSH3/Rain City (#2202),
        // this is NOT the first-data-row-drop bug; do not lower it to 1.
        // Columns: Run#(0) Date (Day)(1) Hare(s)(2) Theme?(3); no location column.
        skipRows: 2,
        columns: { runNumber: 0, date: 1, hares: 2, title: 3 },
        kennelTagRules: { default: "leapyear-h3" },
      },
      kennelCodes: ["leapyear-h3"],
    },
    // ===== IDAHO =====
    {
      name: "BoiseH3 Website",
      url: "https://www.boiseh3.org",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      // The home page shows only the next hash; each run drops off once the
      // following one is posted.
      config: { upcomingOnly: true },
      kennelCodes: ["boiseh3"],
    },
    // ===== MONTANA =====
    {
      name: "Hellgate H3 Website",
      url: "https://www.missoulahash.org",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // WordPress REST posts (latest 30). Past runs come from the one-shot backfill;
      // upcomingOnly clamps reconcile to the future so they're never cancelled.
      config: { upcomingOnly: true },
      kennelCodes: ["hellgate-h3"],
    },
    // ===== COLORADO =====
    // --- Denver H3 (Google Calendar) ---
    // #1649 — Boulder Hash cross-posts BH3/Toga events to the Denver kennel
    // calendar; without kennelPatterns every event blindly tagged as dh3-co
    // (e.g. "BH3 #969 12th Anal Toga Hash" routed to Denver H3). Mirrors the
    // Colorado H3 Aggregator pattern set below so BH3 / MiHiHuHa cross-posts
    // route to their actual kennel; unmatched titles still fall back to
    // defaultKennelTag = "dh3-co" (the host kennel's own runs).
    {
      name: "Denver H3 Google Calendar",
      url: "denverkennel@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      config: {
        defaultKennelTag: "dh3-co",
        // Patterns are start-anchored so a Denver event whose summary
        // mentions "Boulder H3" mid-text (e.g. "DH3 #1110 visiting Boulder
        // H3 area for joint trail") doesn't mis-route to bh3-co. `(?!\w)`
        // (negative lookahead) excludes compound tokens like "BH3FM".
        kennelPatterns: [
          [String.raw`^(?:Boulder H3|BH3)(?!\w)`, "bh3-co"],
          [String.raw`^(?:MiHiHuHa|MiHiHUHa|Mile High Humpin)\b`, "mihi-huha"],
        ],
        // #3396: "DH3 1134: Hash of Lights 2026!" carries the run number without a "#".
        // The separator is required so "DH3 2027 Kickoff" never reads a year as a run.
        summaryRunNumberPatterns: [String.raw`^DH3\s+(\d{3,5})(?=\s*[:\-–—])`],
      },
      kennelCodes: ["dh3-co", "bh3-co", "mihi-huha"],
    },
    // --- Mile High Humpin' Hash (Google Calendar) ---
    {
      name: "Mile High Humpin Hash Calendar",
      url: "huhahareraiser@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      config: { defaultKennelTag: "mihi-huha" },
      kennelCodes: ["mihi-huha"],
    },
    // --- Colorado H3 Aggregator (Google Calendar — covers Boulder H3 + others) ---
    {
      name: "Colorado H3 Aggregator Calendar",
      url: "v94tqngukqr5cdffg9q7rruvl0@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      // NB: no defaultKennelTag — unmatched titles (CUM/BASH/Steamboat/DP/etc.) surface as
      // UNMATCHED_TAGS alerts for admin triage instead of silently attributing to bh3-co (issue #850).
      config: {
        kennelPatterns: [
          ["Boulder H3|^BH3\\b", "bh3-co"],
          ["MiHiHuHa|MiHiHUHa|Mile High Humpin", "mihi-huha"],
          ["Denver H3|^DH3\\b", "dh3-co"],
        ],
      },
      kennelCodes: ["bh3-co", "mihi-huha", "dh3-co"],
    },
    // --- Boulder H3 Website (Divi/WordPress blog) ---
    // Primary feed for BH3 Boulder. Reads recent + upcoming runs from
    // boulderh3.com/hashes/ (page 1). Historical archive (pages 2–20)
    // is filled by scripts/backfill-bh3-co-history.ts.
    {
      name: "Boulder H3 Website",
      url: "https://boulderh3.com/hashes/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      kennelCodes: ["bh3-co"],
    },
    // --- Fort Collins H3 (Google Calendar) ---
    {
      name: "Fort Collins H3 Google Calendar",
      url: "fc8df0937002479306c3fed0055fb7273cb62a46abe5c7f652e3e318310f9143@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      config: {
        defaultKennelTag: "fch3-co",
        // #1149: kennel uses occasional all-day entries for non-trail events
        // (Rex Manning Day, anniversaries). Trail events are timed and
        // unaffected.
        includeAllDayEvents: true,
        // #3780: "TRAIL: A to A", "DOG FRIENDLY: yes" template lines.
        readTemplateFields: true,
      },
      kennelCodes: ["fch3-co"],
    },
    // --- Fort Collins H3 hareline (Google Sheets, #3249) ---
    // The sheet on the kennel site's HareLine page lists runs the calendar never gets.
    // Below the calendar's trust: its "Location (general)" is often a joke or a town.
    // Every Saturday is dated up front, hence skipUnplannedRows. A new year's tab is
    // picked up by its name; the 330-day window stops short of the differently laid out 2025 tab.
    {
      name: "Fort Collins H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/1lDv2urqmetpPbRTd9-mIF6JotJYQ_60PNxl4fSyC4kI",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 330,
      config: {
        sheetId: "1lDv2urqmetpPbRTd9-mIF6JotJYQ_60PNxl4fSyC4kI",
        exportTabs: true,
        skipUnplannedRows: true,
        // "Trail Number" holds the number or the name of an unnumbered run.
        // #3762 #3779: Trail Type, Special Event? (a theme) and Hash Cash.
        columns: { date: 0, runNumber: 1, title: 1, hares: 2, location: 4, trailType: 5, theme: 6, cost: 8, description: 9 },
        columnHeaders: {
          location: ["Location (general)"],
          description: ["Special Notes"],
          trailType: ["Trail Type (ex A-A)"],
          theme: ["Special Event?"],
          cost: ["Hash Cash"],
        },
        kennelTagRules: { default: "fch3-co" },
        // "cancelled due to no interest" (17 Oct 2026), typed over the number.
        silentlySkipPatterns: [{ pattern: String.raw`^cance?l+e?d\b`, field: "title" }],
      },
      kennelCodes: ["fch3-co"],
    },
    // --- Colorado Springs H3 (Google Calendar — multi-kennel) ---
    {
      name: "Colorado Springs H3 Calendar",
      url: "cspringsh3@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      config: {
        kennelPatterns: [
          ["^PPH4|Pikes Peak", "pph4"],
          // #4119: also mid-title ("OLYMPICKS 2026 - PE Class! - KIMCHI #618").
          [String.raw`\bKimchi\b`, "kimchi-h3"],
          ["^DIM", "dim-h3"],
        ],
        defaultKennelTag: "pph4",
        // #2218: Kimchi's active recurring master is the bare placeholder
        // "Kimchi #" (no run number / hares / location until the kennel fills in
        // a per-week override). Substitute a readable trail name for the bare
        // kennel-code/placeholder forms. Per-kennel keys leave dim-h3 alone.
        defaultTitles: { "kimchi-h3": "Kimchi H3 Trail", pph4: "PPH4 Trail" },
        staleTitleAliases: { "kimchi-h3": ["Kimchi #", "Kimchi"] },
        // #3059: a bare "PPH4" SUMMARY took the description's first sentence as
        // its title ("Our great hare Vibrator will take you down…"); use the
        // default title instead, and read the hare from that sentence.
        preferDefaultTitleOverDescription: true,
        harePatterns: [
          String.raw`(?:^|\n)[^\n\w]{0,8}Hares?\s*:\s*(.+)`,
          String.raw`\bour\s+(?:great\s+|fearless\s+)?hares?\s+([A-Z][\w'’-]*(?:\s+(?:&|and)\s+[A-Z][\w'’-]*)?)\s+will\b`,
        ],
        // #3620: "An awesome trail laid by GTA and just Penny Lane.", "the next epic
        // trail in the DIM half-series with your hares Saran Crap and Trail Face."
        proseHarePatterns: [
          String.raw`\btrail laid by ([A-Z][^.\n]{0,60})\.`,
          String.raw`\bwith your hares ([A-Z][^.\n]{0,60})\.`,
        ],
        // #3619: "DIM #406/pre-DOM" opens the description of a run titled "DIM:  Pre-DOM".
        runNumberPatterns: [String.raw`^\s*DIM\s*#\s*(\d+)`],
        // #3618: "Iron Girth #2" is the trail's place in the week's Iron Girth series,
        // and "DIM #398 1/2" is a half run beside #398.
        notRunNumberPatterns: [
          String.raw`\bGirth\s+(?:trail )?#\s*\d+`,
          String.raw`#\s*\d+\s*-?\s*1/2`,
        ],
      },
      kennelCodes: ["pph4", "kimchi-h3", "dim-h3"],
    },
    // ===== MINNESOTA =====
    {
      name: "Minneapolis H3 Calendar",
      url: "minneapolishash@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      // #1633: calendar carries ~120 MH3 numbered trails spanning the kennel's
      // history. 90d window indexed only 60 numbered runs. Wide window
      // (matches LBH3 / Madison) so full archive is reachable.
      scrapeDays: 9999,
      config: {
        kennelPatterns: [
          ["\\bT3H3\\b|Twin Titties", "t3h3"],
          ["\\bMH3\\b", "mh3-mn"]
        ],
        defaultKennelTag: "mh3-mn",
        // #2384: T3H3 off-cadence specials (Pink Dress weekends, Hot Mess) are
        // published as multi-day all-day events and were dropped. Admit all-day
        // events; skip the all-day "Travel Hash: <city>" trip announcements that
        // would otherwise flood the mh3-mn default.
        includeAllDayEvents: true,
        skipPatterns: ["^Travel [Hh]ash"],
        // #1884: title embeds the hare ("MH3 #1984 - B Knuckles") AND the
        // description carries the canonical "Hare : Butt Knuckles" line. The
        // description hare wins; alwaysStripTitleHareSpan still strips the
        // "- B Knuckles" suffix off the title. Anchored to MH3+run so the
        // shared T3H3 rows are untouched.
        titleHarePattern: String.raw`^MH3\s*#?\s*\d+\s*-\s*(.+)$`,
        alwaysStripTitleHareSpan: true,
        defaultTitles: { "mh3-mn": "Minneapolis H3 Trail" },
      },
      kennelCodes: ["mh3-mn", "t3h3"],
    },
    // ===== MICHIGAN =====
    {
      name: "MoA2H3 Google Calendar",
      url: "ea729ba97f0f3cd030c9e8edab00b19b6b9173f3c582cdfcd240dc461b7cc54e@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      // #1671 — bumped 90 → 800 to backfill ~45 historical events spanning
      // Sep 2024 → Nov 2025 that landed on this calendar before MoA2H3 was
      // onboarded to HashTracks. From today (early 2026), 800 days reaches
      // back into mid-2024 with headroom; the originally proposed 600 only
      // reached Oct 2024 and would have missed the start of the gap (Codex
      // adversarial review on the PR). GCal is API-backed and safe for
      // wide-window scrapes; triggered post-merge via the per-source admin
      // scrape route.
      scrapeDays: 800,
      config: {
        defaultKennelTag: "moa2h3",
        // #1458 — kennel admins double-paste "MoA2H3" into event titles on
        // the source side. Opt in to the doubled-prefix strip so titles
        // like "MoA2H3 MoA2H3 Red Dress Run" surface as a single prefix.
        stripDoubledKennelPrefix: true,
        // #1739 / #1738 (reverted from #2152's Option B) — the MoA2H3 calendar
        // carries a handful of sister-kennel events (DeMon H3 inaugural Nov 2025;
        // GLH3 HashMas Jan 2025). DeMon H3 and GLH3 each have their OWN Google
        // Calendar source whose archive DOES contain these events (verified:
        // demonhashhouseharriers@gmail.com → 82 events to 2027, GLH3 → 169 events
        // 2020→2027), so they're pure pollution here. Routing them through MoA2H3
        // (Option B) made MoA2H3's reconcile own demon-h3/glh3 and cancel their
        // own legitimate runs every 6h. Drop them silently instead; the sisters
        // are surfaced by their OWN sources (scrapeDays bumped to 365 below).
        silentlySkipPatterns: [
          { pattern: String.raw`^DeMon\s*H?3?\b`, field: "title" },
          { pattern: String.raw`^GLH3\b|^Greater\s+Lansing`, field: "title" },
        ],
      },
      kennelCodes: ["moa2h3"],
    },
    {
      name: "DeMon H3 Google Calendar",
      url: "demonhashhouseharriers@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      // #1738 — 90 → 365 so the recurring scrape covers DeMon's full calendar
      // (2025-11 inaugural → 2027-06), letting demon-h3 own its events from its
      // OWN source rather than relying on MoA2H3 routing. 365 keeps reconcile's
      // window aligned with the adapter's futureHorizonDays cap (no future gap).
      scrapeDays: 365,
      config: {
        defaultKennelTag: "demon-h3",
        // #3120: besides "WHO (hares):", posts use "HARES:" / "🐰 Hares:" and,
        // on moon hashes, "Wolves - <names>".
        // #3407: before a run has a theme its title names the hares: "DeMon H3 #58 -
        // A Girl Named Steve Haring", "#62 - Never Forget Haring (Tentative)".
        titleHarePattern: String.raw`\s[-–]\s+(\S[^()]*?)\s+Haring\b(?:\s*\([^)]*\))?$`,
        // #3883: "WHO: Welp, my cohare Got Off the Bucket, … aka Hard to Blow".
        harePatterns: [
          String.raw`(?:^|\n)\s*WHO(?: \(hares\))?:[^\n,]*,[^\n]*\baka\s+([^\n]+)`,
          String.raw`(?:^|\n)\s*WHO\s*\(?(?:hares?)?\)?\s*:?\s*(.+)`,
          String.raw`(?:^|\n)[^\n\w]{0,8}(?:Hares?|Wolves)\s*[-–:]\s*(.+)`,
        ],
      },
      kennelCodes: ["demon-h3"],
    },
    {
      // #3407: the kennel's own hareline ("Full Receding Hareline" on demonh3.com) lists hares
      // and theme in separate columns, so it fills what the calendar holds only in a title or
      // not at all. Trust 5, below the calendar's 7: on runs both list the sheet only fills
      // gaps (empty hares, a missing run number, a generic title), and the calendar keeps its
      // venues, times, fuller hare lists and titles. A trust above 7 rewrote all 64 runs on a
      // prod copy. No start time: the sheet has none and the calendar carries the real ones.
      name: "DeMon H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/e/2PACX-1vQrLhTjqkqKLdPLY4hXcxR9EhfPqE77283Kz_-upICYIUACzIZqeWyXSDapPGAmJLNv2Z7v6B0C9sQg/pubhtml?gid=0&single=true",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 800, // the whole sheet: run #1 was 2025-11-17
      config: {
        sheetId: "anonymous",
        csvUrl: "https://docs.google.com/spreadsheets/d/e/2PACX-1vQrLhTjqkqKLdPLY4hXcxR9EhfPqE77283Kz_-upICYIUACzIZqeWyXSDapPGAmJLNv2Z7v6B0C9sQg/pub?gid=0&single=true&output=csv",
        // Row 0 is "0,,,," above the header ",Date,Run #,Hare(s),Theme / Name"; column 0 is empty.
        skipRows: 1,
        columns: { date: 1, runNumber: 2, hares: 3, title: 4 },
        columnHeaders: { runNumber: ["Run #"], title: ["Theme / Name"] },
        kennelTagRules: { default: "demon-h3" },
        // Dates are year-less "11/17", "1/4"; every run is on a Monday.
        yearlessWeekday: 1,
        // "12/22 | | No Trail" is a week off.
        requireRunNumber: true,
        // Weeks numbered ahead with no hare or theme yet are projected slots, not runs.
        skipUnplannedRows: ["hares", "title"],
      },
      kennelCodes: ["demon-h3"],
    },
    {
      name: "GLH3 Google Calendar",
      url: "fejshhk8grbkhp9cc3s5blub9o@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      // #1738 — 90 → 365 so the recurring scrape covers GLH3's ongoing calendar
      // from its own source (deep 2020→2024 history backfilled out-of-band).
      scrapeDays: 365,
      config: {
        defaultKennelTag: "glh3",
        // #3898: runs without a start time yet are all-day entries ("Trail #1079 - TBA",
        // "Red Dress Run 2027"). The calendar's other all-day entries are members' birthdays.
        includeAllDayEvents: true,
        skipPatterns: [String.raw`\bbirthday$`],
      },
      kennelCodes: ["glh3"],
    },
    // ===== ARIZONA =====
    // --- Phoenix (iCal Feed — multi-kennel) ---
    {
      name: "Phoenix H3 Events",
      url: "https://www.phoenixhhh.org/?plugin=events-manager&page=events.ics",
      type: "ICAL_FEED" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelPatterns: phoenixKennelPatterns,
        defaultKennelTag: "ph3-phx",
        // #3886, #3887: FDTDD writes "With your Hare: …" and "Bring: $10, …". These replace the built-in
        // patterns, so those are repeated first.
        harePatterns: [
          String.raw`(?:^|\n)\s*Hares?:\s*([^\n]+)`,
          String.raw`(?:^|\n)\s*Hare\(s\):\s*([^\n]+)`,
          String.raw`(?:^|\n)\s*With your Hares?(?:\(s\))?:\s*([^\n]+)`,
        ],
        costPatterns: [
          String.raw`(?:^|\n)\s*Hash\s*Cash:\s*([^\n]+)`,
          String.raw`(?:^|\n)\s*Bring:\s*(\$\d+)\s*,`,
        ],
      },
      kennelCodes: phoenixKennelCodes,
    },
    // --- Phoenix (HTML Scraper — Big Ass Calendar) ---
    {
      name: "Phoenix H3 Big Ass Calendar",
      url: "https://www.phoenixhhh.org/?page_id=21",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      // #2242: each month page is an ~30s AJAX POST; the old ±365d window meant
      // ~25 sequential month fetches that blew the 120s cron budget and timed
      // out. The adapter now fetches forward-only (capped at maxForwardMonths,
      // default 3); 90d keeps the event-retention window aligned with that. The
      // iCal feed source remains primary — this calendar is enrichment.
      scrapeDays: 90,
      config: {
        // The adapter fetches forward-only (current month onward, #2242), so a
        // prior-month event is simply never returned again. Without this flag
        // reconcile's window is now−scrapeDays…now+scrapeDays and every
        // already-run event in the trailing 90 days looked "removed from the
        // source" and was cancelled (89 in one scrape on 2026-11-05).
        // upcomingOnly clamps reconcile to future dates (reconcile.ts).
        upcomingOnly: true,
        kennelPatterns: phoenixKennelPatterns,
        defaultKennelTag: "ph3-phx",
        // Two-Tier Hash Cash (#1349): detail pages carry a `Hash Cash:` line on
        // every event; promote it to Event.cost ONLY when it differs from these
        // kennel standards, which match each kennel's profile hashCash, so their
        // per-event cost stays null. Kennels without a seeded standard surface
        // any cost on their pages verbatim.
        kennelHashCash: { "hump-d": "$1", "lbh-phx": "$5", "fmh3-phx": "$8", "jhot-phx": "$2", "pbr-phx": "$5" },
      },
      kennelCodes: phoenixKennelCodes,
    },
    // --- Tucson (Google Calendar — per-kennel) ---
    {
      name: "jHavelina H3 Google Calendar",
      url: "jhavelinahhh@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      config: {
        defaultKennelTag: "jhav-h3",
        // #1429: jHav summaries trail with `-Jhav Trail #NNNN`, `--Jhav Trail
        // #NNNN`, or `: JHav Trail #NNNN`. The run number is already extracted
        // upstream from the unmodified summary; the suffix duplicates it on
        // the displayed title. Strip after the dash/colon delimiter.
        //
        // The trailing `\.?$` (no `\s*$`) is intentional — `title` is already
        // trimmed multiple times before titleStripPatterns runs, so trailing
        // whitespace can't be present, and adjacent `\.?\s*$` is the shape
        // SonarCloud S5852 flags as a potential ReDoS.
        titleStripPatterns: [String.raw`[\s\-:]+jhav\s+trail\s+#?\d+\.?$`],
        // #4220: "Bitch (Dog) Friendly: No", "Trail Type: A-A", "Pre Lube: …", "On Afters: …".
        readTemplateFields: true,
      },
      kennelCodes: ["jhav-h3"],
    },
    {
      name: "Mr. Happy's H3 Google Calendar",
      url: "mrhappyshhh@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      config: {
        defaultKennelTag: "mrhappy",
        // #1708 suppressed the 2021 weekly RRULE (iCalUID 20qb7gao…_R20210304T020000)
        // as dormant. The kennel revived it in 2026 and edits each Wednesday
        // occurrence in place (same iCalUID), so the suppression dropped every
        // real run — removed Nov 2026.
      },
      kennelCodes: ["mrhappy"],
    },
    {
      name: "Pedal Files Bash Google Calendar",
      url: "tucsonhhh@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      // #1989 — bumped 90 → 365 (the safe max — reconcile-window alignment, see
      // the PGH H3 note above), which also surfaces the source's up-to-a-year-out
      // recurring runs each scrape. Deeper 2018→present history is pulled
      // out-of-band by scripts/backfill-gcal-history.ts.
      scrapeDays: 365,
      config: { defaultKennelTag: "pedalfiles" },
      kennelCodes: ["pedalfiles"],
    },
    // ===== HAWAII =====
    {
      name: "Aloha H3 Google Calendar",
      url: "alohahhh@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        kennelPatterns: [
          // PHH must come before H5 (kennelPatterns resolve first-match-wins).
          // PHH (Pau Hana Hui) is the after-work social arm of Aloha H3. Its
          // events carry EITHER the literal "PHH" token OR the full "Pau Hana
          // Hui" name (the historical 2011→ archive titles are bare "Pau Hana
          // Hui" with no PHH token — #2093). Match both; deliberately NOT bare
          // "Pau Hana", which legit AH3 socials use generically ("Cinco de Mayo
          // Pau Hana", "Karaoke … Pau Hana"). Also not "Pearl Harbor" as a
          // location — an AH3 run at Pearl Harbor must not misroute here.
          // Trailing \b only on the "Pau Hana Hui" arm: it blocks suffix
          // partial-matches (e.g. "Pau Hana Huipil") per review, but a LEADING
          // \b is omitted on purpose — a real PHH title has a missing-space
          // typo ("…ChristmasPau Hana Hui") that a leading boundary would drop.
          [String.raw`\bPHH\b|Pau Hana Hui\b`, "phh-hi"],
          ["\\bH5\\b|Honolulu H[45]", "h5-hi"],
          // #644 / #2281: Fool Moon H3 (aka Hawaii Full Moon H3 / HFMH3) full-moon
          // trails have their own run numbering + kennel page. Titles are wildly
          // inconsistent across years — "Fool Moon H3 #409", "Hawaii Full Moon H3
          // Run #380", "Hawai'i Full Moon H3", "HFMH3 Run #300", "Full Moon Hash",
          // "Full Moon #410" — so match the kennel signatures, NOT bare "Full
          // Moon" (which AH3 socials use as a theme word). Ordered AFTER PHH/H5 so
          // their co-hosted full-moon events ("PHH - Full Moon H3", "Pau Hana Hui
          // Frisky Full Moon") keep first-match priority.
          [String.raw`Fool Moon|HFMH3|Hawai.i Full Moon|Full Moon (?:H[34]|Hash|Run|#\s*\d)`, "fool-moon-h3"],
        ],
        defaultKennelTag: "ah3-hi",
        // #3139: "<names> in Hawaii" visitor notices span a week and are not runs.
        skipPatterns: [String.raw`^[^#]*\bin Hawai.?i\s*$`],
        // Upcoming AH3 events encode hares in the title as the last
        // dash-separated segment: "AH3 #1833 - Location - Hare Name".
        // The greedy .* before the last ` - ` handles titles with extra
        // dashes (e.g. "AH3 #1828 - **EARLY START** - Location - Hare").
        // Only fires when the description body has no hares yet (upcoming
        // events before the organizer fills in the full description).
        // Closes #575.
        titleHarePattern: "^AH3\\s*#\\d+.*-\\s+(.+)$",
        // #4366: "your NYE Hares Parentis Interruptis and International Dicklomat have lined up …".
        proseHarePatterns: [
          String.raw`\b[Yy]our (?:[A-Z]+ )?[Hh]ares?,? ([A-Z][^.!?,\n]{1,70}?),? (?:has|have|will)\b`,
        ],
        // Campout runs are all-day entries (AH3 #1838), beside open "#18nn"
        // slots and the kennel's birthday: admit only the numbered ones.
        includeNumberedAllDayEvents: true,
        // #3916: H5's length, shiggy, dogs and "manuwahi (no cost)", all in sentences.
        readTrailProse: ["h5-hi"],
        costPatterns: [
          String.raw`\bmanuwahi \((no (?:cost|charge))\)`,
        ],
      },
      kennelCodes: ["ah3-hi", "h5-hi", "phh-hi", "fool-moon-h3"],
    },
    {
      name: "Honolulu H5 Google Calendar",
      url: "jhhk1bllbl4thqk9in5qtffb68@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        // #3915: the calendar also carries its sibling kennels' runs. As on the Aloha
        // calendar, "Full Moon" alone can be the theme of an H5 run, and H5 comes first:
        // "Honolulu (H5) Run #1802 - The AH3 25th…", "H5 Hash Run#2308 - The DHL Birthday/Full Moon Hash".
        kennelPatterns: [
          [String.raw`\bPHH\b|Pau Hana Hui\b`, "phh-hi"],
          [String.raw`\bH5\b|Honolulu H[345]`, "h5-hi"],
          [String.raw`Fool Moon|H?FMH3|Hawai.i Full Moon|Full Moon (?:H[34]|Hash|Run|#\s*\d)`, "fool-moon-h3"],
          [String.raw`^AH3\b`, "ah3-hi"],
        ],
        defaultKennelTag: "h5-hi",
        // #3916: length, shiggy, dogs and "manuwahi (no cost)", all in sentences.
        readTrailProse: ["h5-hi"],
        costPatterns: [
          String.raw`\bmanuwahi \((no (?:cost|charge))\)`,
        ],
      },
      kennelCodes: ["h5-hi", "fool-moon-h3", "phh-hi", "ah3-hi"],
    },
    // ===== CALIFORNIA =====
    // --- Santa Cruz (Google Calendar) ---
    {
      name: "Surf City H3 Google Calendar",
      url: "SCH3Calendar@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      // #2388: the Wharf-to-Barf weekend (#1424–#1426, multi-day) is published as
      // all-day events, which the adapter drops by default. Surf City publishes
      // regular weekly trails with explicit times, so these all-day rows are
      // genuine special events to admit, not noise.
      config: {
        defaultKennelTag: "sch3-ca",
        includeAllDayEvents: true,
        // #3282: "Surf City Hash 1445 - Krampuslauf" carries the run number without a "#".
        summaryRunNumberPatterns: [String.raw`^Surf City Hash\s+(\d{3,5})\b`],
      },
      kennelCodes: ["sch3-ca"],
    },
    // --- Sacramento (HTML_SCRAPER, Squarespace events ?format=json) ---
    // The site's collection-level `?format=ical` export is disabled at the
    // tenant — it silently 200s with HTML instead of an ICS body. The JSON
    // endpoint is always on and exposes the full upcoming + past arrays
    // (title, startDate epoch-ms, location, body) in one call. See
    // src/adapters/html-scraper/squarespace-events.ts.
    {
      name: "Sacramento H3 Squarespace Events",
      url: "https://sach3.beer",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // upcomingOnly: Squarespace pages past events by publishOn but sorts them
      // by startDate, so runs published out of order fell between pages
      // (#1719–#1730 vanished from the walk on 2026-11-05 and were cancelled).
      // The adapter now walks past events month by month (`?month=MM-YYYY`),
      // which closes that gap; upcomingOnly stays as a second guard. Every run
      // is first seen on the complete upcoming list.
      config: { kennelTag: "sach3", upcomingOnly: true },
      kennelCodes: ["sach3"],
    },
    // --- Los Angeles Area (Google Calendar) ---
    {
      name: "LAH3 Google Calendar",
      url: "hash.org_8er4h3q5qct5apu9nl2v7ic4c0@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      config: {
        defaultKennelTag: "lah3",
        // #3527: "LAH3 - EARLY START – Trail 2422 Wankler & …", or the same words on the
        // description's first line. No "#", so the shared parser misses them.
        summaryRunNumberPatterns: [String.raw`^LAH3\b.*\bTrail\s+(\d{4})\b`],
        runNumberPatterns: [String.raw`^\s*LAH3\s*[-–—]\s*Trail\s+(\d{4})\b`],
        // #4307: with no hare line, the title names the hares: "LAH3 - Naughty Ice and Dandy Man Cam",
        // "LAH3 - EARLY START! Cell Yor Ass & …". Not a theme ("Superhero Hash 2027") or an open date.
        titleHarePattern: String.raw`^LAH3 - (?:EARLY START! |EARLY START - )?(?!.*(?:[\d:!]| - |\b(?:hash|trail|run|march|campout|contact|open|hares?|birthday|annalversary|memorial|dress|beer|return|rsvp|party|start|marathon|meeting|TMATC|TB[ACD])\b))(\S.*)$`,
        keepTitleHareSpan: true,
      },
      kennelCodes: ["lah3"],
    },
    {
      name: "LBH3 Google Calendar",
      url: "hash.org_apdt0s7aam1mdl1ckc4n1rcc4k@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      // #1609: calendar archive spans 2006-2027 (1,172 VEVENTs). 90d window
      // indexed only 35 events. Wide window to recover the full LBH3 history.
      scrapeDays: 9999,
      config: {
        defaultKennelTag: "lbh3",
        // #3522: the description's "Run: #2298" is the run number; a "#2" in the title can
        // count something else ("Furry Run #2").
        runNumberPatterns: [
          String.raw`^[ \t]*Run:[ \t]*#[ \t]*(\d{3,4})\b`,
          String.raw`BH3\s*#\s*(\d{3,4})\b`, // the adapter's default, which a custom list replaces
        ],
        descriptionRunNumberWins: true,
      },
      kennelCodes: ["lbh3"],
    },
    {
      name: "TDH3 Google Calendar",
      url: "hash.org_efk2ibem9h2lonqgignpcp8uoo@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      config: { defaultKennelTag: "tdh3-lb" },
      kennelCodes: ["tdh3-lb"],
    },
    {
      name: "GAL Google Calendar",
      url: "hash.org_vca9alu5cu5q2hkvip31fma6so@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      config: { defaultKennelTag: "gal-h3" },
      kennelCodes: ["gal-h3"],
    },
    {
      name: "SUPH3 Google Calendar",
      url: "c_95c7557021b96e1c88a6df5a9132ac59082e1bfc2c2ba3eb4dc7f70b84155caa@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      // #2382: the GCal future window is min(scrapeDays, futureHorizonDays), so
      // scrapeDays:90 silently capped the FORWARD horizon at 90 days and dropped
      // SUPH3's late-2026 trails (the calendar carries events out to Dec 2026).
      // 365 restores the full forward window (and ~1yr of recent history); deeper
      // 2023–2024 backfill is tracked separately.
      scrapeDays: 365,
      config: { defaultKennelTag: "suph3" },
      kennelCodes: ["suph3"],
    },
    {
      name: "Foothill H3 Google Calendar",
      url: "hash.org_6ocimc04ghdh7652dlvnjs5060@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365, // #3804: the August campout is posted most of a year ahead
      config: {
        defaultKennelTag: "fth3",
        // #3801 hares and #3802 fee / on-after, written in sentences.
        proseHarePatterns: [
          String.raw`^[Hh]ares are ([a-z][^.!?\n]{2,60})$`,
          String.raw`\bhared by ([A-Z][^.!?\n]{1,60})`,
        ],
        costPatterns: [
          String.raw`\bhash cash of (\$\d+)`,
          String.raw`\b(no fee) hash\b`,
        ],
        onAfterPatterns: [
          String.raw`^On[- ]after will be ([^.!\n]+?)(?= they have\b|[.!\n]|$)`,
        ],
      },
      kennelCodes: ["fth3"],
    },
    {
      name: "East LA H3 Google Calendar",
      url: "hash.org_t92ud36ad0jbao70f22d2eptuc@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      // #1130: kennel is defunct/mis-registered — the only "source" is one
      // ex-member's personal calendar (Wisconsin travel notes, no real trails)
      // and no third-party trace of ELAH3 exists. Kennel hidden via migration;
      // source disabled so we stop pulling personal-travel events.
      enabled: false,
      config: { defaultKennelTag: "elah3" },
      kennelCodes: ["elah3"],
    },
    {
      name: "Signal Hill H3 Google Calendar",
      url: "hash.org_t8of6q45k4cki650d97m0b80dc@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      config: { defaultKennelTag: "sgh3" },
      kennelCodes: ["sgh3"],
    },
    // --- Orange County (Google Calendar) ---
    {
      name: "OCHHH Google Calendar",
      url: "hash.org_gr8mpprvpgpiihhkfj0dd0ic4k@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      config: { defaultKennelTag: "ochhh" },
      kennelCodes: ["ochhh"],
    },
    {
      name: "OC Hump Google Calendar",
      url: "hash.org_8jis0j5k0hanmgq2c6inrf93ho@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      config: { defaultKennelTag: "ochump", defaultTitle: "OC Hump" },
      kennelCodes: ["ochump"],
    },
    // --- Central Coast (Google Calendar) ---
    {
      name: "SLOH3 Google Calendar",
      url: "blj7esp5ns5sbirko1p7amr4ig@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 90,
      config: { defaultKennelTag: "sloh3" },
      kennelCodes: ["sloh3"],
    },
    // --- San Diego (HTML Scraper) ---
    {
      name: "SDH3 Hareline",
      url: "https://sdh3.com/hareline.shtml",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelCodeMap: {
          "SDH3": "sdh3", "CLH3": "clh3-sd", "LJH3": "ljh3",
          "NCH3": "nch3-sd", "IRH3": "irh3-sd", "H4": "humpin-sd",
          "FMH3": "fmh3-sd", "HAH3": "hah3-sd", "MH4": "mh4-sd",
          "DRH3": "drh3-sd",
        },
        kennelNameMap: {
          "San Diego": "sdh3", "Larrikins": "clh3-sd", "La Jolla": "ljh3",
          "North County": "nch3-sd", "Iron Rule": "irh3-sd", "Humpin": "humpin-sd",
          "Full Moon": "fmh3-sd", "Half-Assed": "hah3-sd", "Mission Harriettes": "mh4-sd",
          "Diaper Rash": "drh3-sd",
        },
        includeHistory: true,
        // The hareline drops each run the day after it happens and history.shtml lists it ~a
        // month later; without this, reconcile cancelled every past SD run in that gap.
        upcomingOnly: true,
      },
      kennelCodes: ["sdh3", "clh3-sd", "ljh3", "nch3-sd", "irh3-sd", "humpin-sd", "fmh3-sd", "hah3-sd", "mh4-sd", "drh3-sd"],
    },
    // NCH3 official microsite — a single "current run" page (#1765). Richer
    // than the SDH3 hareline for the live run (hares/location/cost/trail type)
    // but it enumerates only ONE event, so `upcomingOnly: true` keeps reconcile
    // from cancelling the many SDH3-sourced NCH3 events it can't see. NCH3 stays
    // primarily tracked via "SDH3 Hareline"; this is a supplemental enrichment.
    {
      name: "NCH3 Official Microsite",
      url: "https://nch3.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "weekly",
      scrapeDays: 30,
      config: { upcomingOnly: true },
      kennelCodes: ["nch3-sd"],
    },
    // ===== OHIO =====
    // --- Cleveland (Meetup) ---
    {
      name: "Cleveland H4 Meetup",
      url: "https://www.meetup.com/cleveland-hash-house-harriers-and-harriettes/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        groupUrlname: "cleveland-hash-house-harriers-and-harriettes",
        kennelTag: "cleh4",
        // Forward-only fetch (HC getEvents / logged-out Meetup's ~10 past) — keep reconcile off past runs.
        upcomingOnly: true,
      },
      kennelCodes: ["cleh4"],
    },
    // --- Akron (Meetup) ---
    {
      name: "Rubber City H3 Meetup",
      url: "https://www.meetup.com/rubber-city-hash-house-harriers-and-harriettes/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        groupUrlname: "rubber-city-hash-house-harriers-and-harriettes",
        kennelTag: "rch3",
      },
      kennelCodes: ["rch3"],
    },
    // --- Dayton (Google Calendar) ---
    {
      name: "DH4 Google Calendar",
      // Issue #1018: source previously pointed at dh3calendar@gmail.com (the
      // older Dayton H3 men-only kennel), so every DH4 event was actually a
      // DH3 event. Switched to dh4calendar@gmail.com — the calendar embedded
      // by daytonhash.com/daytonhash/schedule, which is DH4's authoritative
      // trail series.
      url: "dh4calendar@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "dh4calendar@gmail.com",
        defaultKennelTag: "dh4",
        // #800: calendar emits legacy "DH3 #N" titles despite the kennel
        // having been recoded to dh4. Adapter substitutes this fallback when
        // the summary is a bare {kennel-code} #N pattern.
        defaultTitle: "Dayton H4 Trail",
        // A run still being planned is posted as an all-day entry (#1685).
        includeAllDayEvents: true,
      },
      kennelCodes: ["dh4"],
    },
    {
      // Dayton H3 (daytonhhh.org) — WordPress + The Events Calendar (Tribe).
      // Config-routed to the shared TribeEventsAdapter. Hares are filed as Tribe
      // organizers; titles carry the run number ("Dayton H3 #1686 – …", joint
      // trails list DH3 first: "Dayton H3 #1670/ SCH4 #1456"). Forward-only feed
      // → upcomingOnly so reconcile never cancels runs that age off the list.
      // History (2014→) via scripts/backfill-dayton-h3-history.ts.
      name: "Dayton H3 Events Calendar",
      url: "https://daytonhhh.org",
      type: "HTML_SCRAPER" as const,
      // Retired (WS4, migration 20261125200000): the site dropped The Events Calendar;
      // replaced by "Dayton H3 HashStats iCal" (replacedById set in the migration).
      enabled: false,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        tribeEvents: true,
        kennelTag: "dh3-oh",
        upcomingOnly: true,
        haresFromOrganizers: true,
        runNumberFromTitle: true,
      },
      kennelCodes: ["dh3-oh"],
    },
    {
      // Dayton H3 publishes its runs through hashstats.org since the 2026 site rebuild
      // (daytonhhh.org /calendar/ links this feed). The feed writes UTC DTSTARTs with no
      // TZID, so `timezone` reads them in Dayton's zone. Rolling window (#1681 → next
      // few runs): the reconcile coverage guard protects runs that age off it.
      name: "Dayton H3 HashStats iCal",
      url: "https://hashstats.org/calendar.ics?k=dh3",
      type: "ICAL_FEED" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        defaultKennelTag: "dh3-oh",
        // hashstats.org answers Vercel's datacenter IPs with Cloudflare's
        // "Just a moment…" 403; a residential IP gets the feed.
        useResidentialProxy: true,
        timezone: "America/New_York",
        titleStripPrefixAliases: ["Dayton H3"],
        harePatterns: ["^Hares?:\\s*(.+)$"],
        costPatterns: ["^Cost:\\s*(.+)$"],
        shiggyFromDescription: true,
      },
      kennelCodes: ["dh3-oh"],
    },
    {
      name: "MVH3 Google Calendar",
      url: "mvh3calendar@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      // Disabled 2026-11-05 (silent-zero triage): 0 calendar items and mvh3-day has never had an event.
      enabled: false,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "mvh3-day",
      },
      kennelCodes: ["mvh3-day"],
    },
    {
      name: "SWOT Google Calendar",
      url: "swoth3@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "swot-h3",
      },
      kennelCodes: ["swot-h3"],
    },
    // --- Cincinnati (Google Calendar) ---
    {
      name: "SCH4 Google Calendar",
      url: "sch4calendar@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "sch4",
      },
      kennelCodes: ["sch4"],
    },
    {
      name: "QCH4 Google Calendar",
      url: "jjfn26n873ro3qi1ckobikroso@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "qch4",
      },
      kennelCodes: ["qch4"],
    },
    {
      name: "LVH3 Google Calendar",
      url: "lickingvalleyh3@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      // Disabled 2026-11-05 (silent-zero triage): 0 calendar items; last lvh3-cin event 2021-09-25 (FB Hosted Events still feeds the kennel).
      enabled: false,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "lvh3-cin",
      },
      kennelCodes: ["lvh3-cin"],
    },
    // HashStats historical archive (proof kennel, #1771). Retrospective stats
    // platform — completed hashes only, no upcoming events; supplemental to the
    // GCal source above. Public hashingstats.com JSON: POST /SCH4/listhashes2
    // returns the full 1995→present archive. Routed via the registry URL-matcher
    // (HashStatsAdapter); kennelSlugMap maps kennelCode → external slug, so the
    // same adapter can drive QCH4/SWOT/LVH3/SCH4BASH once those are onboarded.
    {
      name: "SCH4 HashStats",
      url: "https://hashingstats.com/SCH4",
      type: "HTML_SCRAPER" as const,
      // Paused (WS4, migration 20261125200000): host down, D2 pause
      enabled: false,
      trustLevel: 6,
      scrapeFreq: "weekly",
      scrapeDays: 20000,
      config: {
        pausedReason: "hashingstats.com unreachable since 2026-11-04; hashstats.org has no listhashes2 API (D2). Recheck weekly.",
        pausedAt: "2026-11-25",
        kennelSlugMap: { sch4: "SCH4" },
      },
      kennelCodes: ["sch4"],
    },
    // Remaining public hashingstats.com kennels (#1901). Per-kennel rows (not a
    // single bundled multi-slug row) so a capped/failed fetch on one archive can't
    // block reconcile for the others, and name↔url↔kennel provenance stays aligned.
    // All trust 6 — historical-backfill secondaries behind each kennel's primary
    // (QCH4/SWOT/LVH3 have GCal trust-7 primaries; SCH4BASH is sole-source/dormant).
    // For every row kennelSlugMap keys === kennelCodes (reconcile fail-closed guard).
    {
      name: "QCH4 HashStats",
      url: "https://hashingstats.com/QCH4",
      type: "HTML_SCRAPER" as const,
      // Paused (WS4, migration 20261125200000): host down, D2 pause
      enabled: false,
      trustLevel: 6,
      scrapeFreq: "weekly",
      scrapeDays: 20000,
      config: {
        pausedReason: "hashingstats.com unreachable since 2026-11-04; hashstats.org has no listhashes2 API (D2). Recheck weekly.",
        pausedAt: "2026-11-25",
        kennelSlugMap: { qch4: "QCH4" },
      },
      kennelCodes: ["qch4"],
    },
    {
      name: "SWOT HashStats",
      url: "https://hashingstats.com/SWOT",
      type: "HTML_SCRAPER" as const,
      // Paused (WS4, migration 20261125200000): host down, D2 pause
      enabled: false,
      trustLevel: 6,
      scrapeFreq: "weekly",
      scrapeDays: 20000,
      config: {
        pausedReason: "hashingstats.com unreachable since 2026-11-04; hashstats.org has no listhashes2 API (D2). Recheck weekly.",
        pausedAt: "2026-11-25",
        kennelSlugMap: { "swot-h3": "SWOT" },
      },
      kennelCodes: ["swot-h3"],
    },
    {
      name: "LVH3 HashStats",
      url: "https://hashingstats.com/LVH3",
      type: "HTML_SCRAPER" as const,
      // Paused (WS4, migration 20261125200000): host down, D2 pause
      enabled: false,
      trustLevel: 6,
      scrapeFreq: "weekly",
      scrapeDays: 20000,
      config: {
        pausedReason: "hashingstats.com unreachable since 2026-11-04; hashstats.org has no listhashes2 API (D2). Recheck weekly.",
        pausedAt: "2026-11-25",
        kennelSlugMap: { "lvh3-cin": "LVH3" },
      },
      kennelCodes: ["lvh3-cin"],
    },
    {
      // sch4bash (Sin City Bike Hash) is dormant and HashStats is its SOLE
      // source. Reconcile is still safe: HashStats returns the COMPLETE archive
      // every scrape, so its own canonical events are never missing/orphaned,
      // and the adapter's capped-page guard blocks reconcile on any partial
      // fetch. HashStats never emits future-dated rows, so if this kennel ever
      // reactivates, add a live primary source (GCal/FB) — that restores
      // another-source protection for upcoming events. (#1901 / Codex review)
      name: "SCH4BASH HashStats",
      url: "https://hashingstats.com/SCH4BASH",
      type: "HTML_SCRAPER" as const,
      // Paused (WS4, migration 20261125200000): host down, D2 pause
      enabled: false,
      trustLevel: 6,
      scrapeFreq: "weekly",
      scrapeDays: 20000,
      config: {
        pausedReason: "hashingstats.com unreachable since 2026-11-04; hashstats.org has no listhashes2 API (D2). Recheck weekly.",
        pausedAt: "2026-11-25",
        kennelSlugMap: { sch4bash: "SCH4BASH" },
      },
      kennelCodes: ["sch4bash"],
    },
    // --- Columbus (Renegade H3 website) ---
    {
      name: "Renegade H3 Website",
      url: "https://www.renegadeh3.com/events",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      kennelCodes: ["renh3"],
    },
    // ===== GERMANY =====
    // Munich (Google Sheets — multi-kennel)
    {
      name: "Munich H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/e/2PACX-1vTtbizBGgic04azrTshlhcpRolA73yaiIijIFUSV0Gq7gU7KKchGWl0JRPHeIYspoq1PAx5XlyLTBfr/pub",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        sheetId: "anonymous",
        csvUrl: "https://docs.google.com/spreadsheets/d/e/2PACX-1vTtbizBGgic04azrTshlhcpRolA73yaiIijIFUSV0Gq7gU7KKchGWl0JRPHeIYspoq1PAx5XlyLTBfr/pub?output=csv&gid=2100367947",
        // #923: source has 7 cols (#, Date, Group, Start time, Hared by,
        // Location, Notes — col index 0..6). Wire startTime to col 3 so
        // Munich H3 events surface their actual start (15:00 / 17:00 /
        // 19:00 vary per event). Drop the dead `title: 7` mapping.
        //
        // #1542: Sheet is shared with MFMH3 + MASS H3 + BNH rows. Filter on the
        // `Group` column so only Group="MH3" rows land on mh3-de. Sibling
        // kennels will be onboarded as separate Source rows reading the same
        // sheet with their own groupFilter.
        columns: { runNumber: 0, date: 1, hares: 4, location: 5, description: 6, startTime: 3, group: 2 },
        groupFilter: "MH3",
        kennelTagRules: { default: "mh3-de" },
      },
      kennelCodes: ["mh3-de"],
    },
    // Munich Full Moon (Path B sibling — same shared sheet, groupFilter routes
    // Group="MFMH3" rows to mfmh3). #1591 follow-up to #1542/#1576: previous
    // cycle blocked MFMH3 rows off mh3-de via `groupFilter: "MH3"`; this row
    // gives the displaced kennel a real source. #1657: `columns.runNumber: 0`
    // is now safe — `resolveKennelTagFromSheetRow` falls through to
    // `runNumber: undefined` when the cell is empty (#1625), so the 12
    // unnumbered MFMH3 rows still ingest and the one explicit number
    // (#264 Pink Moon) is no longer silently lost.
    {
      name: "Munich Full Moon H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/e/2PACX-1vTtbizBGgic04azrTshlhcpRolA73yaiIijIFUSV0Gq7gU7KKchGWl0JRPHeIYspoq1PAx5XlyLTBfr/pub",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        sheetId: "anonymous",
        csvUrl: "https://docs.google.com/spreadsheets/d/e/2PACX-1vTtbizBGgic04azrTshlhcpRolA73yaiIijIFUSV0Gq7gU7KKchGWl0JRPHeIYspoq1PAx5XlyLTBfr/pub?output=csv&gid=2100367947",
        columns: { runNumber: 0, date: 1, hares: 4, location: 5, description: 6, startTime: 3, group: 2 },
        groupFilter: "MFMH3",
        kennelTagRules: { default: "mfmh3" },
      },
      kennelCodes: ["mfmh3"],
    },
    // MASS H3 (Path B sibling — same shared sheet, groupFilter routes
    // Group="MASS H3" rows to massh3). Run numbers track an independent #27+
    // sequence in column 0.
    {
      name: "MASS H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/e/2PACX-1vTtbizBGgic04azrTshlhcpRolA73yaiIijIFUSV0Gq7gU7KKchGWl0JRPHeIYspoq1PAx5XlyLTBfr/pub",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        sheetId: "anonymous",
        csvUrl: "https://docs.google.com/spreadsheets/d/e/2PACX-1vTtbizBGgic04azrTshlhcpRolA73yaiIijIFUSV0Gq7gU7KKchGWl0JRPHeIYspoq1PAx5XlyLTBfr/pub?output=csv&gid=2100367947",
        columns: { runNumber: 0, date: 1, hares: 4, location: 5, description: 6, startTime: 3, group: 2 },
        groupFilter: "MASS H3",
        kennelTagRules: { default: "massh3" },
      },
      kennelCodes: ["massh3"],
    },
    // Frankfurt (HTML Scraper — JEM archive, 1098 events)
    {
      name: "Frankfurt H3 Hareline",
      url: "https://frankfurt-hash.de/index.php/coming-runs/category/3:next-fh3-run",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        archiveUrl: "https://frankfurt-hash.de/index.php/coming-runs/category/3?id=3&task=archive&filter_reset=1&limit=0",
        kennelPatterns: [
          ["SHITS|Shits", "shits-fra"],
          ["^FM |Full Moon|Frankfurt Full Moon", "ffmh3"],
          ["^DOM Run", "dom-fra"],
          ["Bike Hash|Bike Bash", "bikeh3-fra"],
        ],
        defaultKennelTag: "fh3",
      },
      kennelCodes: ["fh3", "ffmh3", "shits-fra", "dom-fra", "bikeh3-fra"],
    },
    // FFMH3-specific JEM category (#1201) — cat/3 aggregator captures FFMH3
    // historical entries but cat/3 upcoming carries no future FFMH3 events.
    // This dedicated source pulls cat/8 ("next Frankfurt Full Moon Hash
    // re-reloaded") so future FFMH3 runs land as soon as they're posted.
    {
      name: "FFMH3 Hareline",
      url: "https://frankfurt-hash.de/index.php/coming-runs/category/8:next-frankfurt-full-moon-hash-re-reloaded",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        archiveUrl: "https://frankfurt-hash.de/index.php/coming-runs/category/8?id=8&task=archive&filter_reset=1&limit=0",
        kennelPatterns: [],
        defaultKennelTag: "ffmh3",
      },
      kennelCodes: ["ffmh3"],
    },
    // Hamburg H7 — Harrier Central public API
    {
      name: "Hamburg H7 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        // GUID is the most stable filter; cityNames:"Hamburg" and
        // kennelUniqueShortName:"H7" both return the same H7 events (verified).
        publicKennelId: "cfcbb91a-6a58-438e-a814-979e9ca6f024",
        defaultKennelTag: "h7",
        // #709 ("Hare needed") + #713-716 ("Placeholder event for H7") aren't
        // real trail names → synthesize "Hamburg H7 Trail #N" (mirrors Tokyo #1166).
        defaultTitle: "Hamburg H7 Trail",
        staleTitleAliases: ["Placeholder event for H7", "Hare needed", "H7 run"],
      },
      kennelCodes: ["h7"],
    },
    // Nuremberg H3 — bespoke NurembergHashAdapter over the WordPress /run-info/
    // page via WP REST (run detail blocks + yearly hareline tables, Feb 2025 →).
    // Blocks/years get moved or dropped, so upcomingOnly keeps reconcile off them.
    {
      name: "Nuremberg H3 Run Info",
      url: "https://nuremberg-h3.de/wp-json/wp/v2/pages?slug=run-info",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 730, // the page reaches back to Feb 2025
      config: { upcomingOnly: true },
      kennelCodes: ["nh3-de"],
    },
    {
      name: "Lisbon H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        // GUID is the most stable filter; kennelUniqueShortName "LH3-PT" returns
        // the identical 27-event set (both verified 2026-06-07).
        publicKennelId: "102bca91-1821-402d-a852-c64a51a1a2a1",
        defaultKennelTag: "lh3-pt",
        // LH3 pre-creates biweekly slots as "Placeholder event for LH3" and
        // renames them as hares sign up → synthesize "Lisbon H3 #N" (mirrors Hamburg H7 #1166).
        defaultTitle: "Lisbon H3",
        staleTitleAliases: ["Placeholder event for LH3"],
      },
      kennelCodes: ["lh3-pt"],
    },
    {
      name: "Porto Invicta H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        // GUID is the most stable filter; cityNames:"Porto" and
        // kennelUniqueShortName:"PIH3" both returned the identical single-event
        // set (all three verified 2026-06-09).
        publicKennelId: "c4a3b093-3e4b-4add-91c0-21ed3fa76322",
        defaultKennelTag: "pih3",
        // Young kennel that pre-creates slots — synthesize "Porto Invicta H3 #N"
        // if a "Placeholder event for PIH3" row appears (mirrors Lisbon H3 / Hamburg H7 #1166).
        defaultTitle: "Porto Invicta H3",
        staleTitleAliases: ["Placeholder event for PIH3"],
      },
      kennelCodes: ["pih3"],
    },
    {
      name: "Algarve H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID verified live 2026-06-30 via hashruns.org/api/global-runs (run #2178, biweekly Sun 14:00).
        publicKennelId: "0d70e48a-1bd5-42ba-996f-2654a35bc3f6",
        defaultKennelTag: "a3h",
        // A3H names events "Run NNNN - <hare/theme> - <village>" (real names, kept verbatim).
        // defaultTitle synthesizes "Algarve H3 #N" only for empty/placeholder names (mirrors Bandung/Taiwan).
        defaultTitle: "Algarve H3",
        staleTitleAliases: ["Placeholder event for A3H"],
        // upcomingOnly:true — REQUIRED because this source ships a one-shot historical backfill
        // (scripts/backfill-a3h-history.ts). HC getEvents is future-only, so without this guard
        // reconcile.ts false-CANCELs the backfilled past rows as they age off the 365-day window
        // (same contract as Bandung #2340 / Asunción / nth3-tw).
        upcomingOnly: true,
      },
      kennelCodes: ["a3h"],
    },
    {
      name: "Taiwan H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        // GUID is the most stable filter; cityNames:"Taipei" and
        // kennelUniqueShortName:"TwH3" both returned the identical 3-event set
        // (all three verified 2026-06-10).
        publicKennelId: "f1330d14-e3b4-427a-9bea-639f18218804",
        defaultKennelTag: "twh3-tw",
        // The kennel names events "TwH³ <N>" (real names, kept). defaultTitle
        // synthesizes "Taiwan H3 #N" only if an event name is empty or a known
        // placeholder appears (mirrors Lisbon H3 / Porto Invicta H3 #1166).
        defaultTitle: "Taiwan H3",
        staleTitleAliases: ["Placeholder event for TwH3"],
        // #2757: a "- SIGN UP FOR THE … BUS!!!" call to action rode in the event
        // name; strip it so the run reads "TwH³ 2682" like other untitled runs.
        titleStripPatterns: [String.raw`\s*-\s*sign up\b.*$`],
      },
      kennelCodes: ["twh3-tw"],
    },
    // --- Fengyuan (FISHHH) — Harrier Central public API (Taichung) ---
    {
      name: "Fengyuan H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter (verified live via the HC adapter +
        // hashruns.org/api/global-runs 2026-07-03 — last run #22 2026-06-19,
        // irregular cadence, first run #1 2022-08-07).
        publicKennelId: "b66324a8-80a1-41b6-8c78-3a86111a4de0",
        defaultKennelTag: "fishhh",
        // FISHHH names events "FISHHH #N - <theme>" (real names, kept verbatim).
        // defaultTitle synthesizes "Fengyuan H3 #N" only when an event name is
        // empty or a known placeholder appears (mirrors Bandung / Taiwan H3).
        defaultTitle: "Fengyuan H3",
        staleTitleAliases: ["Placeholder event for FISHHH"],
        // upcomingOnly:true — this source owns a one-shot 20-run historical backfill
        // (scripts/backfill-fishhh-history.ts). The HC getEvents API is future-only,
        // so without this guard reconcile.ts would false-CANCEL the aged past runs as
        // they age off the 365-day window (timeMin guard — same contract as Bandung).
        upcomingOnly: true,
      },
      kennelCodes: ["fishhh"],
    },
    {
      name: "Douliu H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter (verified live 2026-07-15 via
        // hashruns.org/api/global-runs — last run #205 2026-05-30, 0 upcoming,
        // monthly last-Saturday cadence, first HC run 2023-02-25).
        // HC KennelIANATimezone = Asia/Taipei (correct, no quirk).
        publicKennelId: "2b09b8c1-f236-4cce-8fcb-39114fd4f790",
        defaultKennelTag: "douliu-h3",
        // EventNames drift badly (bare numbers "194"/"#159", "DH3 #N -" prefixes,
        // numbers that disagree with EventNumber). defaultTitle synthesizes
        // "Douliu H3 #N" for empty names (mirrors Fengyuan / Bandung).
        // 🔴 staleTitleAliases can't fix the bare-number drift — it matches literals,
        // and every future run number is a new literal. So the frozen backfill cleans
        // its 31 past titles, but a future live run named "206" is stored verbatim.
        // The durable fix is a `titleStripPatterns` regex knob on HarrierCentralConfig
        // (as gcal / facebook-hosted-events already have) — deferred, see
        // docs/kennel-onboarding/handoffs/retros/2026-07-15-hc-batch-6-retro.md §E.
        defaultTitle: "Douliu H3",
        // upcomingOnly:true — this source owns a one-shot ~25-run historical backfill
        // (scripts/backfill-douliu-h3-history.ts). HC getEvents is future-only, so
        // without this guard reconcile.ts would false-CANCEL aged past runs (Bandung contract).
        upcomingOnly: true,
      },
      kennelCodes: ["douliu-h3"],
    },
    {
      name: "Taipei Hash Run List",
      url: "https://www.taipeihash.com.tw/runs",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // /runs (Nov 2026 rebuild; run_site.php 301s here) shows this week, the
      // next few runs and this year's past runs, so January drops last year's.
      // upcomingOnly keeps reconcile.ts from false-CANCELLing runs as they age off.
      config: { upcomingOnly: true },
      kennelCodes: ["taipei-h3"],
    },
    {
      name: "New Taipei Hash Run List",
      // Nov 2026: newtaipeihash.com 301s to this rebuilt site; the adapter reads
      // its JSON API (/api/runs + /api/runs/this-week).
      url: "https://nth3.taipeihash.com.tw/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // The adapter pages back only to the scrape window and the one-shot
      // backfill loads 2013–2025; upcomingOnly keeps reconcile.ts from
      // false-CANCELLing past rows.
      config: { upcomingOnly: true },
      kennelCodes: ["nth3-tw"],
    },
    {
      name: "Kaohsiung H3 Run Information",
      url: "https://www.kaohsiunghash.com/run-information",
      type: "HTML_SCRAPER" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 90, // narrow rolling forward window (next ~2–3 runs)
      // The Wix page shows only the next few numbered runs (full schedule is an
      // image, no archive). upcomingOnly keeps reconcile.ts from false-CANCELLing
      // runs as they age off the page.
      config: { upcomingOnly: true },
      kennelCodes: ["kaohsiung-h3"],
    },
    {
      name: "Taoyuan Metro H3 Website",
      url: "https://www.tymh3.com/upcoming-run",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      // The "upcoming runs" calendar is a third-party Boom Calendar widget (Wix
      // app 13b4a028-…, NOT Wix Events). BoomCalendarAdapter mints a fresh Boom
      // `instance` from tymh3.com/_api/v1/access-tokens each scrape, then reads
      // calendar.apiboomtech.com/api/calendar?comp_id=<compId>&instance=<jwt> —
      // one GET returning all upcoming events with venue coords. The widget shows
      // a recent-past + upcoming window; upcomingOnly keeps reconcile.ts from
      // false-CANCELLing runs as they age off the feed.
      config: {
        boomCompId: "comp-mcofr70d",
        kennelTag: "tymh3-tw",
        upcomingOnly: true,
      },
      kennelCodes: ["tymh3-tw"],
    },
    {
      name: "Shanghai H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter; cityNames:"Shanghai" returned the identical
        // single-event set (verified 2026-06-11 via HC getEvents).
        publicKennelId: "63e3cccd-3c0a-46a3-bf52-03d31dd41be1",
        defaultKennelTag: "shh3-cn",
        // Events carry real names (e.g. "26th All China Nash Hash + 40th … Anniversary");
        // defaultTitle synthesizes "Shanghai H3 #N" only when an event name is empty or a
        // known placeholder appears (mirrors Taiwan H3 / Lisbon H3 #1166).
        defaultTitle: "Shanghai H3",
        staleTitleAliases: ["Placeholder event for SHH3"],
        // getEvents is future-only, so the past-run guard below is required (Nov 2026).
        // Forward-only fetch (HC getEvents / logged-out Meetup's ~10 past) — keep reconcile off past runs.
        upcomingOnly: true,
      },
      kennelCodes: ["shh3-cn"],
    },
    {
      // Backfill-only provenance for the pre-HC archive (runs #≤706, 2021-2026).
      // Disabled: the kennel moved to Harrier Central, so there is no ongoing
      // Blogspot scrape. Historical events were one-shot loaded via
      // scripts/backfill-h7-history.ts (parser: scripts/lib/h7-blog-parser.ts).
      name: "Hamburg H7 Blogspot Archive",
      url: "https://hamburghash.blogspot.com/",
      type: "HTML_SCRAPER" as const,
      enabled: false,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        note: "Backfill-only Blogger archive; loaded once via scripts/backfill-h7-history.ts. Not scraped live (kennel is on Harrier Central).",
      },
      kennelCodes: ["h7"],
    },

    // ===== JAPAN =====
    // Tokyo H3 — Harrier Central public API
    {
      name: "Tokyo H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        cityNames: "Tokyo",
        defaultKennelTag: "tokyo-h3",
        // Tokyo H3 enters trail names in HC's eventName field as the
        // neighborhood/station nearest the meeting point — not a real trail
        // name. Substitute the synthesized "Tokyo H3 Trail #N" for the
        // observed placeholder strings. Extend this list when new
        // neighborhood-only titles surface in scrapes. (#1166)
        defaultTitle: "Tokyo H3 Trail",
        staleTitleAliases: [
          "Akabane",
          "Akihabara",
          "Asakusa",
          "Ebisu",
          "Ginza",
          "Ikebukuro",
          "Iidabashi",
          "Kanda",
          "Meguro",
          "Nakameguro",
          "Nishiogikubo",
          "Roppongi",
          "Shibuya",
          "Shimbashi",
          "Shinagawa",
          "Shinjuku",
          "Suidobashi",
          "Takadanobaba",
          "Takadanobanba",
          "Tokyo",
          "Ueno",
          "Yotsuya",
        ],
      },
      kennelCodes: ["tokyo-h3"],
    },
    // KFMH3 — Kinky Fully Mooned Google Calendar (Osaka)
    {
      name: "KFMH3 Google Calendar",
      url: "595aa2ab39c504c22d8636bb4e99590a2ecfc51c4aadb752ad15bc16e6e40dcf@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "595aa2ab39c504c22d8636bb4e99590a2ecfc51c4aadb752ad15bc16e6e40dcf@group.calendar.google.com",
        defaultKennelTag: "kfmh3",
      },
      kennelCodes: ["kfmh3"],
    },
    // Kyoto H3 Google Calendar
    {
      name: "Kyoto H3 Google Calendar",
      url: "8f856affa4ba7fedce78561cd2553a2ee3deb306fcf8319db7b2ca112b468ca5@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "8f856affa4ba7fedce78561cd2553a2ee3deb306fcf8319db7b2ca112b468ca5@group.calendar.google.com",
        defaultKennelTag: "kyoto-h3",
        // #4232: a tech meet-up somebody added to the hash calendar ("あつまろ！CDLE in 関西 #1").
        skipPatterns: [String.raw`\bCDLE\b`],
      },
      kennelCodes: ["kyoto-h3"],
    },
    // Osaka H3 Google Calendar
    {
      name: "Osaka H3 Google Calendar",
      url: "7675c3154cb07e0769e722e4d95fd69707353d74941b69be0480fc65c0a97fd1@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "7675c3154cb07e0769e722e4d95fd69707353d74941b69be0480fc65c0a97fd1@group.calendar.google.com",
        defaultKennelTag: "osaka-h3",
        // Some runs (#279, #281) are all-day entries. No defaultStartTime: starts vary, 14:00 to 15:30.
        includeAllDayEvents: true,
      },
      kennelCodes: ["osaka-h3"],
    },
    // F3H3* Website (Tokyo)
    {
      name: "F3H3 Website",
      url: "https://www.f3h3.net/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
      config: { upcomingOnly: true },
      kennelCodes: ["f3h3"],
    },
    // Sumo H3 Website (Kanagawa)
    {
      name: "Sumo H3 Website",
      url: "https://sumoh3.gotothehash.net/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
      config: { upcomingOnly: true },
      kennelCodes: ["sumo-h3"],
    },
    // Yoko Yoko H3 Website (Yokohama/Yokosuka)
    {
      name: "Yoko Yoko H3 Website",
      url: "https://y2h3.net/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      kennelCodes: ["yoko-yoko-h3"],
    },
    // Hayama 4H Website (Hayama/Zushi)
    {
      name: "Hayama 4H Website",
      url: "https://sites.google.com/site/hayama4h/hashes",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      // Low-change Google Sites page; weekly cadence avoids sharing a browser-render 429 timeslot with New Tokyo Katch.
      scrapeFreq: "weekly",
      scrapeDays: 365,
      kennelCodes: ["hayama-4h"],
    },
    // Samurai H3 Website (Tokyo — Wix + Table Master)
    {
      name: "Samurai H3 Website",
      url: "https://samuraihash2017.wixsite.com/samurai/hare-line",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        browserRender: true,
      },
      kennelCodes: ["samurai-h3"],
    },
    // New Tokyo Katch Website (Tokyo — Wix + Table Master)
    {
      name: "New Tokyo Katch Website",
      url: "https://newtokyohash.wixsite.com/newtokyokatchhash/hareline",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        browserRender: true,
      },
      kennelCodes: ["new-tokyo-katch"],
    },
    // ===== BELGIUM =====
    {
      name: "BMPH3 Google Calendar",
      url: "bmph3.onon@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "bmph3.onon@gmail.com",
        defaultKennelTag: "bmph3-be",
        // #3433: besides "Hares:" lines, a post can open with "Hare Rack of Lamb is
        // here to help…" or "Hare Chorizo Lover reminds you…". The name ends before
        // the verb or at the sentence's end; a name that runs past 40 characters
        // (an unknown verb) gives no hares. These replace the default hare patterns;
        // the calendar uses no other shape ("Who:" and the like).
        harePatterns: [
          String.raw`(?:^|\n)[ \t]*Hares?[ \t]*:[ \t]*(.*)`,
          String.raw`(?:^|\n)[ \t]*Hares?[ \t]+(?!(?:is|are|says?|will)\b)([A-Z*][^\n.!?,:]{0,40}?)(?=\s+(?:is|are|reminds?|says?|will|wants?|invites?|has|have)\b|[.!?](?:\s|$)|\n|$)`,
        ],
      },
      kennelCodes: ["bmph3-be"],
    },
    {
      name: "Brussels Blue Moon Google Calendar",
      url: "go81bpr3vj0v4n60dnotpkbo3c@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "go81bpr3vj0v4n60dnotpkbo3c@group.calendar.google.com",
        defaultKennelTag: "bbmh3",
      },
      kennelCodes: ["bbmh3"],
    },
    // BruH3 Website (Brussels — upcoming + write-ups)
    {
      name: "BruH3 Website",
      url: "http://www.bruh3.eu/blog/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        writeUpsUrl: "http://www.bruh3.eu/blog-2/",
      },
      kennelCodes: ["bruh3"],
    },

    // ===== SWITZERLAND =====
    {
      name: "Zurich H3 Meetup",
      url: "https://www.meetup.com/the-zurich-hash-house-harriers/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        groupUrlname: "the-zurich-hash-house-harriers",
        kennelTag: "zh3",
        extractRunNumber: true, // titles are "ZH3 Hash # 1731: <theme>"
      },
      kennelCodes: ["zh3"],
    },
    {
      // The queue originally proposed this Meetup; an onboarding handoff claimed
      // it was dead and tried to pivot to a swisshash.ch Google Calendar — but
      // swisshash.ch (and the kennel's stated schaffhausen-h3.com) are both
      // NXDOMAIN, while this group is live (950 members, monthly hareline).
      name: "Winterthur & Schaffhausen H3 Meetup",
      url: "https://www.meetup.com/winterthur_schaffhausenhhh/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365, // monthly hareline runs ~12 events out; 90d would truncate
      config: {
        groupUrlname: "winterthur_schaffhausenhhh",
        kennelTag: "wsh3-ch",
        // extractRunNumber OFF — titles are free-form prose ("WSH3 Summer
        // Solstice Trail", "WSH3 tbd"), no "#NNN" run numbers to extract.
        // Forward-only fetch (HC getEvents / logged-out Meetup's ~10 past) — keep reconcile off past runs.
        upcomingOnly: true,
      },
      kennelCodes: ["wsh3-ch"],
    },
    {
      name: "Basel-Stadt H3 Meetup",
      url: "https://www.meetup.com/basel-stadt-hash-house-harriers-bsh3/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 120,
      config: {
        // Fetch drops past runs; reconcile must not cancel them.
        upcomingOnly: true,
        groupUrlname: "basel-stadt-hash-house-harriers-bsh3",
        kennelTag: "bsh3-ch",
        // "BSH3 #394 - Gorgeous Run", "BSH3 # 392 Run : …" and mid-title "…Hash: BSH3 #393".
        // Not anchored: anchoring only accepts a leading code, so it loses #393. Socials
        // ("October Hash in Olten") carry no "#", so they stay unnumbered.
        extractRunNumber: true,
      },
      kennelCodes: ["bsh3-ch"],
    },
    {
      name: "Basel-Stadt H3 Hareline",
      url: "https://basel.harrier.eu.org/hareline.php",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6, // kennel's own site; Meetup (7) keeps title/venue precedence, this fills run numbers/times
      scrapeFreq: "daily",
      scrapeDays: 365, // recent + forward window only; 1996–2025 history is the one-shot backfill
      config: {
        // Past rows age out of the adapter's window; reconcile must not cancel them or the backfilled history.
        upcomingOnly: true,
        kennelTag: "bsh3-ch",
      },
      kennelCodes: ["bsh3-ch"],
    },

    // ===== AUSTRIA =====
    {
      // One source feeds BOTH Vienna kennels: `Hash #` rows → vindobona-h3,
      // `FMH #` rows → vienna-fmh3 (routed by the VindobonaH3Adapter line prefix).
      // Apex host only — www.viennahash.org returns an empty body.
      name: "Vindobona H3 Hareline",
      url: "https://viennahash.org/plans/futureruns.html",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Rolling forward hareline prunes past runs → suppress reconcile false-cancels.
        upcomingOnly: true,
        // Next-run enrichment page (GPS, start time, venue) merged by run number.
        scheduleUrl: "https://viennahash.org/schedule.html",
      },
      kennelCodes: ["vindobona-h3", "vienna-fmh3"],
    },

    // ===== NETHERLANDS =====
    {
      name: "Amsterdam H3 Website",
      // Site renamed the upcoming page /nextruns/ → /nextrun/ (#2564: old path 404s).
      url: "https://ah3.nl/nextrun/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        previousUrl: "https://ah3.nl/previous/",
        // On/after run-day the site flips both pages to a "NO RUN TODAY"
        // placeholder. The adapter mis-dates it onto the day's real run, so it
        // merges into that canonical and (equal trust → last-write-wins) stomps
        // the title/location. Drop the placeholder at ingest. Prod showed two
        // variants: the bare "NO RUN TODAY" and the run-day "AH3 #1478 — NO RUN
        // TODAY" (the adapter prefixes "AH3 #N — " when the page still carries a
        // run id) — kept as two anchored rules rather than one optional-prefix
        // regex because nesting `\s*` inside a `(?:…)?` group trips safe-regex2
        // (star height 2) and compileSilentSkipRules would silently drop it.
        // Unconditional — the placeholder is never a real trail, so a run number
        // must NOT rehabilitate it (#1799-followup; cf. Hibiscus no-run rule).
        silentlySkipPatterns: [
          { pattern: String.raw`^NO RUN TODAY$`, field: "title" },
          { pattern: String.raw`^AH3\s*#\s*\d+\s*[—–-]\s*NO RUN TODAY$`, field: "title" },
        ],
      },
      kennelCodes: ["ah3-nl"],
    },
    {
      name: "The Hague H3 Website",
      url: "https://haguehash.nl/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // "Next Run(s)" homepage block — older runs are removed when a new run
      // is added. Reconciler must skip past events. (#1263)
      config: { upcomingOnly: true },
      kennelCodes: ["hagueh3"],
    },

    // ===== DENMARK =====
    {
      name: "Copenhagen H3 Google Calendar",
      url: "ch3.archive@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "ch3.archive@gmail.com",
        kennelPatterns: [
          ["^CH3\\b|Copenhagen", "ch3-dk"],
          ["^CH4\\b|Howling|Full Moon", "ch4-dk"],
          ["RDH3|Rabid", "rdh3"],
        ],
        defaultKennelTag: "ch3-dk",
        // Hares embedded in title — two formats coexist on this calendar:
        // 1. RDH3: "RDH3 134 Walkers. Hare: Lust Jucie" — period + label.
        // 2. CH3:  "CH3 2730 - Nørreport St - Mr Petit" — third dash segment
        //    is the hare (#1209/#1221). The kennel slug `^CH3\b` constraint
        //    keeps this pattern from misfiring on CH4/RDH3 titles.
        // 3. CH3:  "CH3 2765 - Oh My Dog!" / "CH3 2714 Biggles" — one segment
        //    after the run number is the hare (#3301). The lookaheads skip the
        //    themes and venues this calendar also puts there ("Gispert Memorial
        //    Run", "Scottish Invasion!!!", "Måløv Station"; checked against all
        //    845 CH3 titles since 2012), keeping "Party Penis" as a name.
        // 4. CH4:  "CH4 365 - Rådhupladsen Metro - Oeuf", "CH4 371 Stengården St - Stand Up
        //    Bob" and "CH4 #337 - Little Sperm Maid" (#3493): the last dash segment, unless it
        //    is a note ("NOTE START TIME", "???") or, with no venue before it, a theme or venue
        //    ("30th Anniversary", "Live Hares"). Checked against ch4.dk's hares, 2013-2026.
        // Patterns fire only when description has no hares. The first
        // capture-group hit wins.
        titleHarePattern: [
          String.raw`[.]\s*Hare:\s*(.+)$`,
          String.raw`^CH3\s+\d+\s+-\s+[^-]+\s+-\s+(.+)$`,
          String.raw`^CH3\s+\d{3,5}(?:\s*-\s*|\s+)(?![^-]*\b(?:run|hash|trail|st|station|metro|invasion|memorial|weekend|bbq|birthday|note|summerhouse|prelube|wedding|stop|jyllinge|palindrome|halloween|christmas|xmas|hares?|party(?!\s+penis))\b)([A-Za-z0-9ÆØÅæøå][^-]*?)\s*$`,
          String.raw`^CH4[\s#]+\d{3}\b(?:\(full moon\)|[\s-])+[^\s(-][^-]*\s-\s+(?![\s?]|note\b)([^-]+)$`,
          String.raw`^CH4(?:full moon|[\s#-])+\d{3}\b(?:\(full moon\)|\s)*-\s*(?![^-]*\b(?:run|hash|trail|st|station|metro|bar|cafe|bodega|kro|plads|birthday|\d+th|anniversary|memorial|homebrew|full moon|mooning|note|tba|hares?)\b)([A-Za-z0-9ÆØÅæøå][^-]*)$`,
        ],
        // #3301: CH3 titles carry the run number with no "#" ("CH3 2765 - …"). CH4's too, with
        // "CH4 Full Moon 318" and "CH4 run258" among them (#3495).
        summaryRunNumberPatterns: [
          String.raw`^CH3\s+(\d{4})\b`,
          String.raw`^CH4\s+(?:full moon|run)?[\s-]*(\d{3})\b`,
        ],
        // #2146 — RDH3 TBA rows ("RDH3 XX Walkers. Hare: ") carry an empty hare,
        // so titleHarePattern (which needs a non-empty capture) never fires and
        // the dangling ". Hare:" label stays on the title. Strip it when no hare
        // was extracted.
        stripDanglingHareLabel: true,
      },
      kennelCodes: ["ch3-dk", "ch4-dk", "rdh3"],
    },
    {
      // Kennel website runlist (#3303). Trust 6, below the GCal feed at 7: it only fills blanks
      // (mostly hares) and adds CH3 runs the calendar skipped. The calendar keeps the fuller
      // venues and later changes. CH4 and RDH3 entries on the page are skipped on purpose.
      name: "Copenhagen H3 Runlist",
      url: "https://ch3.dk/?Runlist",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // The page lists only today onward, so past runs age off it.
      config: { upcomingOnly: true },
      kennelCodes: ["ch3-dk"],
    },
    {
      // Enrichment source: trustLevel 6 (below the GCal feed at 7) so this
      // scraper only fills NULL fields (location, hares, startTime) on events
      // the calendar source already created. Avoids overwriting calendar
      // titles/descriptions with the runsheet's generic "Full Moon Hash"
      // notes. See merge.ts L1110+ for the enrichment path.
      name: "Copenhagen Howling H3 Runsheet",
      url: "https://ch4.dk/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      kennelCodes: ["ch4-dk"],
    },

    // ===== SWEDEN =====
    {
      name: "Stockholm HHH iCal Feed",
      url: "https://www.hash.se/calendar.ics",
      type: "ICAL_FEED" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        // #2355: hash.se publishes one shared feed for the whole Stockholm scene
        // (SUH3 Sunday, SAH3 Saturday, plus BASH, SPOR&DIC, LYH3, SMH3,
        // Cocktails@3, Absolut, Harriettes specials…). We only track SUH3 + SAH3;
        // every real run of those two is prefix-tagged ("SUH3 #1667", "SAH3
        // #1017: …"), so anchor the patterns and drop the defaultKennelTag.
        // strictKennelRouting then SKIPS the untracked series instead of welding
        // them onto SUH3. Reconcile-safe: all real SUH3/SAH3 events still match.
        kennelPatterns: [
          ["^SUH3\\b", "suh3"],
          ["^SAH3\\b", "sah3-se"],
        ],
        strictKennelRouting: true,
        // #3953: the feed's text names the on-after as "On-Inn: Fyrishov, Belgoträffen".
        onAfterPatterns: [String.raw`^On-Inn:[ \t]*(.*)$`],
        // #3952: the price and the Comment are only on the run pages the feed links.
        readRunPages: true,
      },
      kennelCodes: ["suh3", "sah3-se"],
    },

    // ===== LOUISIANA =====
    {
      name: "NOH3 Google Calendar",
      url: "nolahash@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "nolahash@gmail.com",
        defaultKennelTag: "noh3",
        includeAllDayEvents: true,
        // NOH3 publishes all-day rows with "6pm show, 6:30pm go" in the body;
        // the "go" time is the start (#1775). Scoped per-source — the show/go
        // convention is NOH3-specific.
        goTimeWins: true,
        // NOH3 names hares in description prose, not a "Hares:" label (#1774).
        // Scoped here (not GCal-wide) to avoid false positives across the ~200
        // other calendars. The four prose shapes: "Join X as we…", "X are
        // leading", "X are your trusty hares", "X are taking us…".
        //
        // The name capture uses an explicit char class (letters/digits/space/
        // comma/apostrophe/ampersand) that EXCLUDES hyphens and `#`. NOH3 often
        // prefixes the hare line with "💦Monday, June 8- Hash #1961- " — the
        // hyphens and `#` in that prefix break the character run, so the only
        // capture that reaches the verb starts at the actual names. This also
        // keeps the patterns ReDoS-safe (safe-regex2) — no overlapping
        // unbounded quantifiers.
        harePatterns: [
          String.raw`Join\s+([A-Za-z0-9][A-Za-z0-9 ,'’&]+?)\s+as\s+(?:we|you)\b`,
          String.raw`([A-Za-z0-9][A-Za-z0-9 ,'’&]+?)\s+are\s+leading\b`,
          String.raw`([A-Za-z0-9][A-Za-z0-9 ,'’&]+?)\s+are\s+(?:your |the |trusty )*hares\b`,
          String.raw`([A-Za-z0-9][A-Za-z0-9 ,'’&]+?)\s+are\s+taking\s+us\b`,
          // #2849: "Join X, Y and Z for this hash!" / "… for a fun Labor Day hash".
          // Not "join us/her for…"; an " at <place>" before "for" is skipped.
          String.raw`Join\s+(?!(?:us|her|him|them|me)\b)([A-Za-z0-9][A-Za-z0-9 ,'’&]+?)(?:\s+at\s+[A-Za-z0-9 ,'’&]+?)?\s+for\b`,
          // #4203: names with a role letter each, for trail, food and beer: "Join A(t), B(f), C(b) for …",
          // "… with A(t), B(f), and C(b).", "A (t), B (b) and C (f) are helping us …".
          String.raw`(?:[Jj]oin|with)\s+([A-Z0-9][A-Za-z0-9 ,'’&()]*?\((?:t|f|b)\))(?=[!.]|\s+(?:for|as)\b)`,
          String.raw`(?:^|- )([A-Z0-9][A-Za-z0-9 ,'’&()]*?\((?:t|f|b)\))\s+are\b`,
        ],
        // NOH3 packs the start location into the title: "Hash #1961, Start @
        // Metairie Ave and Hesper Ave." with an empty GCal LOCATION field
        // (#2022). Capture the address after "Start @" into locationName and
        // strip the span (incl. the leading comma) so the title is "Hash #1961".
        titleLocationPattern: String.raw`,?\s*Start\s*@\s*(.+?)\.?\s*$`,
      },
      kennelCodes: ["noh3"],
    },
    {
      name: "Voodoo H3 Google Calendar",
      url: "voodoohash@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "voodoohash@gmail.com",
        defaultKennelTag: "voodoo-h3",
        // #2442: titles arrive as "Voodoo Trail #NNNN hared by <hares>" (stripped
        // by the global TITLE_HARED_BY_RE) OR the bare "Voodoo Trail #1044 by
        // <hares>" variant the global strip misses. Hares already come from the
        // description body, so strip the trailing " by <hares>" span off the
        // title. Runs after the global "hared by" strip; scoped to Voodoo, whose
        // titles reliably end in the hare attribution. Deliberately strips
        // everything after " by " (no "by (?!the|a)" lookahead): Voodoo hare
        // names can start with an article — e.g. "The Iceman" — so excluding
        // "the/a/an" would leak those. Live-verified: 0 over-strips across 36
        // events.
        titleStripPatterns: [String.raw`\s+by\s+.+$`],
      },
      kennelCodes: ["voodoo-h3"],
    },

    // ===== TENNESSEE =====
    {
      name: "Memphis H3 Google Calendar",
      url: "memphish3@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "memphish3@gmail.com",
        kennelPatterns: [
          ["GyNO", "gynoh3"],
          ["^MH3\\b|Memphis", "mh3-tn"],
        ],
        defaultKennelTag: "mh3-tn",
      },
      kennelCodes: ["mh3-tn", "gynoh3"],
    },
    {
      name: "Bushwhackers H3 Google Calendar",
      url: "bushwhackersh3@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "bushwhackersh3@gmail.com",
        defaultKennelTag: "bushwhackersh3",
      },
      kennelCodes: ["bushwhackersh3"],
    },
    {
      // Music City H3 (musiccityhash.com) — WordPress + The Events Calendar (Tribe).
      // Config-routed to the shared TribeEventsAdapter. Organizers are the kennel
      // ("MCH3"), not hares, so no haresFromOrganizers. Titles carry the run number
      // ("MCH3 #1051 – …", sometimes "MCH3# 1042 – …"). Forward-only feed, so
      // upcomingOnly. History (2015→) via scripts/backfill-mch3-tn-history.ts.
      name: "Music City H3 Events Calendar",
      url: "https://musiccityhash.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        tribeEvents: true,
        kennelTag: "mch3-tn",
        upcomingOnly: true,
        runNumberFromTitle: true,
        defaultStartTime: "14:00",
      },
      kennelCodes: ["mch3-tn"],
    },
    {
      ...icalBaseChooChoo,
      // Issue #966: HTML scraper missed 3 of 16 published events. The site
      // is a WordPress install with The Events Calendar plugin, which exposes
      // a clean iCal feed at /events/?ical=1. Renamed source so the seed
      // identity (name, type) is distinct from the legacy HTML_SCRAPER row;
      // ops should disable the old row post-merge (or set
      // SEED_RECONCILE_DISABLE=true on next deploy).
      name: "Choo-Choo H3 iCal Feed",
      url: "https://choochooh3.com/events/?ical=1",
      config: {
        // Without it every row resolved to "UNKNOWN": this feed created no
        // events from its April switch until the 2026-11-10 alert fixes.
        defaultKennelTag: "choochooh3",
        // #3349: the 4th-Tuesday "Monthly Drinking Practice" socials are listed on
        // purpose (owner decision, 16 Dec 2026), so there is no skip rule for them.
        // #3346: the feed sets LOCATION:TN until the real venue is published.
        locationOmitIfMatches: ["^TN$"],
      },
      kennelCodes: ["choochooh3"],
    },

    // ===== WEST VIRGINIA =====
    {
      name: "Morgantown H3 Google Calendar",
      url: "morgantownh3@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "morgantownh3@gmail.com",
        defaultKennelTag: "mh3-wv",
        // #1735: the GCal source re-emits a verbatim "MH3:" title prefix on a
        // subset of events (the kennel stripped it at source from 2026-04-15
        // onward but left older entries prefixed). Strip at parse-time so the
        // one-shot cleanup (scripts/cleanup-morgantown-mh3-prefix.ts) isn't
        // re-leaked on the next scrape. Harrier Central source ships clean
        // titles, so this is GCal-only.
        titleStripPatterns: [String.raw`^MH3:\s*`],
      },
      kennelCodes: ["mh3-wv"],
    },
    {
      name: "Morgantown H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        kennelUniqueShortName: "MH3-US",
        defaultKennelTag: "mh3-wv",
        // Forward-only fetch (HC getEvents / logged-out Meetup's ~10 past) — keep reconcile off past runs.
        upcomingOnly: true,
      },
      kennelCodes: ["mh3-wv"],
    },

    // ===== ARKANSAS =====
    // Little Rock H3 — historic kennel (3rd US kennel, founded 1974), FB-only for
    // weekly trails. Shipped via STATIC_SCHEDULE per the historic-kennel exception
    // in feedback_sourceless_kennels memory. Description fields link to their FB
    // page so users can check the actual trail location day-of.
    //
    // The `url` fields point at the kennel's own contact page (publicly readable,
    // no login wall) rather than the Facebook page, so an audit / manual cross-
    // check / future-Claude verification pass can actually load the source (#1553).
    // The two records below are kept as separate seed rows by their distinct
    // `name` values — the seed upsert identity is `(name, type)` per
    // `prisma/schema.prisma:221` and `prisma/seed.ts:364`. The `#sunday` /
    // `#wednesday` URL fragments are only for human readability; identical names
    // with different URLs would collapse to a single row on seed.
    {
      name: "Little Rock H3 Static Schedule (Sunday)",
      url: "https://lrhash.com/contact#sunday",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "lrh3",
        rrule: "FREQ=WEEKLY;BYDAY=SU",
        startTime: "15:00",
        defaultTitle: "Little Rock H3 Sunday Run",
        defaultLocation: "Little Rock, AR",
        defaultDescription: "Weekly Sunday afternoon trail, ~3-4 PM. Trail location is posted on the Little Rock H3 Facebook page (https://www.facebook.com/littlerockhashhouseharriers) the day of each run, or call the hotline 501-666-HASH at noon on Sundays.",
      },
      kennelCodes: ["lrh3"],
    },
    {
      name: "Little Rock H3 Static Schedule (Wednesday)",
      url: "https://lrhash.com/contact#wednesday",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "lrh3",
        rrule: "FREQ=WEEKLY;BYDAY=WE",
        startTime: "19:00",
        defaultTitle: "Little Rock H3 Wednesday Run",
        defaultLocation: "Little Rock, AR",
        defaultDescription: "Weekly Wednesday evening trail, 7 PM. Trail location is posted on the Little Rock H3 Facebook page (https://www.facebook.com/littlerockhashhouseharriers) the day of each run.",
      },
      kennelCodes: ["lrh3"],
    },

    // ===== GUAM =====
    // Agana H3 runs every Saturday (3:45pm show, map posted 4:00pm) from the PDN
    // building in Hagåtña. The kennel's run list is a Wix "Table Master" widget that
    // lazy-loads in an iframe (no src until scrolled into view), so it isn't scraped
    // yet; this fixed weekly schedule ships forward runs. Run numbers come from the
    // anchor: the live table (checked 2026-11-10) numbers every Saturday in sequence,
    // #2300 on 2026-07-11 → #2317 on 2026-11-07 → #2324 on 2026-12-26.
    {
      name: "Agana H3 Static Schedule",
      url: "https://www.guamhash.com",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 120,
      config: {
        kennelTag: "ah3-gu",
        rrule: "FREQ=WEEKLY;BYDAY=SA",
        anchorDate: "2026-11-07",
        startRunNumber: 2317,
        startTime: "16:00",
        defaultLocation: "PDN building, Hagåtña",
        defaultDescription:
          "Every Saturday: 3:45pm show, map posted at 4:00pm, at the PDN (Pacific Daily News) building in Hagåtña. $10 for beer & snacks, $1 for gloves. Hares and run themes are on https://www.guamhash.com/recedinghareline",
      },
      kennelCodes: ["ah3-gu"],
    },
    {
      // Backfill-only provenance (#2961 / #3269): the 2023–2024 runs are inserted
      // once by scripts/backfill-ah3-gu-history.ts, never by scraping this row.
      // A separate disabled row keeps them out of the static schedule's
      // reconcile window (archive-source safety pattern); upcomingOnly is
      // belt-and-suspenders should it ever be enabled.
      // Provisioned in prod by migration 20261207160000_add_ah3_gu_archive_source.
      name: "Agana H3 Receding Hareline Archive",
      url: "https://docs.google.com/spreadsheets/d/e/2PACX-1vSyc9o20YSO4VFIrvsJi84Oq13pI7V-KlZxCuHTMiXvKpGs1tjAqy37Bqib4e9B68apAs75j3J-tJ2Q/pubhtml",
      type: "GOOGLE_SHEETS" as const,
      enabled: false,
      trustLevel: 7,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["ah3-gu"],
    },

    // ===== SINGAPORE =====
    // Singapore is the second-oldest hash scene in the world (after Mother Hash KL).
    // Five active kennels shipped here across four source patterns.

    // 1. Singapore Sunday H3 — Harrier Central (zero new code)
    {
      name: "Singapore Sunday H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        kennelUniqueShortName: "SH3-SG",
        defaultKennelTag: "sh3-sg",
      },
      kennelCodes: ["sh3-sg"],
    },

    // 2. Lion City H3 — WordPress posts (custom adapter, reuses fetchWordPressPosts)
    {
      name: "Lion City H3 Website",
      url: "https://lioncityhhh.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
      config: { upcomingOnly: true },
      kennelCodes: ["lch3"],
    },

    // 3. Kampong H3 — simple HTML "Next Run" block scraper
    {
      name: "Kampong H3 Website",
      url: "https://kampong.hash.org.sg",
      type: "HTML_SCRAPER" as const,
      // Paused (WS4, migration 20261125200000): hash.org.sg DNS outage
      enabled: false,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
      config: { upcomingOnly: true, pausedReason: "hash.org.sg nameservers (ns*.temasek.net) do not resolve since 2026-11-19. Re-enable when DNS returns; recheck weekly.", pausedAt: "2026-11-25" },
      kennelCodes: ["kampong-h3"],
    },

    // 4. HHHS (Father Hash) — STATIC_SCHEDULE low-trust fallback.
    // Founded 1962, the 2nd hash kennel in the world ever. The Wix Table Master
    // hareline iframe (HHHS Hareline source below) is the primary, trust-8 source
    // and fills run number, hares, and street address per-event. This static row
    // remains enabled at trust 3 so a Wix outage doesn't black out coverage for
    // a founder kennel — GSH3 (Grand Strand) is the canonical precedent (#1474).
    {
      name: "HHHS Father Hash Static Schedule",
      url: "https://www.hhhs.org.sg/hareline",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "hhhs",
        rrule: "FREQ=WEEKLY;BYDAY=MO",
        startTime: "18:00",
        defaultTitle: "HHHS Monday Run",
        defaultLocation: "Singapore",
        defaultDescription: "Weekly Monday evening run for the Father Hash, founded 1962 — the 2nd hash kennel in the world. Men only.",
      },
      kennelCodes: ["hhhs"],
    },
    // 4b. HHHS Hareline — primary trust-8 HTML scraper for the Wix Table Master
    // iframe at /hareline. Provides run#, hares, street address, and theme
    // (Notes column) per event. Browser-render is required because the table
    // lives in a cross-origin Wix iframe.
    {
      name: "HHHS Hareline",
      url: "https://www.hhhs.org.sg/hareline",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      kennelCodes: ["hhhs"],
    },

    // 5. Singapore Hash House Harriets — STATIC_SCHEDULE under historic-kennel
    // exception. Founded 1973, oldest women's hash in Asia. Website
    // (singaporeharriets.com) is DNS-dead; the public 374-member FB group is
    // their actual coordination channel.
    {
      name: "Singapore Harriets Static Schedule",
      url: "https://www.facebook.com/groups/49667691372/",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "sgharriets",
        rrule: "FREQ=WEEKLY;BYDAY=WE",
        startTime: "18:00",
        defaultTitle: "Singapore Harriets Wednesday Run",
        defaultLocation: "Singapore",
        defaultDescription: "Weekly Wednesday evening run for Singapore Hash House Harriets (founded 1973, oldest women's hash in Asia). Trail location is posted in the public Facebook group (https://www.facebook.com/groups/49667691372/) the day of each run. Mixed welcome.",
      },
      kennelCodes: ["sgharriets"],
    },
    // --- SG Harriets official hareline (#2299) ---
    // singaporeharriets.com/hareline exposes per-run number + hares the FB
    // STATIC_SCHEDULE above can't. Higher trust so the real run#/hares/title
    // enrich the generic Wednesday placeholders; the static schedule stays for
    // forward Wednesday coverage beyond the (short) hareline window.
    {
      name: "SG Harriets Hareline",
      url: "https://www.singaporeharriets.com/hareline/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        // Clean semantic rows: .shhh-hareline-run-row > run-date/number/hares.
        containerSelector: "body",
        rowSelector: ".shhh-hareline-run-row",
        columns: {
          date: ".shhh-hareline-run-date", // "1 July 2026"
          runNumber: ".shhh-hareline-run-number", // "Run #2663" -> 2663
          hares: ".shhh-hareline-run-hares", // "Zipp, Big Head & Gypsy"
        },
        defaultKennelTag: "sgharriets",
        dateLocale: "en-GB", // D Month YYYY
        defaultStartTime: "18:00", // Wed 6pm, matches the static schedule
        maxPastDays: 7,
        maxFutureDays: 120,
        // Forward-only rolling hareline — past runs fall off the page, so the
        // reconciler must not cancel them when they disappear from the scrape.
        upcomingOnly: true,
      },
      kennelCodes: ["sgharriets"],
    },

    // 6. Hash House Horrors — children's hash, WordPress.com Public API hareline page
    {
      name: "Hash House Horrors Hareline",
      url: "https://hashhousehorrors.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      kennelCodes: ["hhhorrors"],
    },

    // ===== MALAYSIA (Phase 1 — KL + Penang founder pack) =====
    // Malaysia is the birthplace of hashing. Mother Hash (1938) is the first
    // hash kennel in the world, 24 years older than HHHS. Seven kennels
    // shipped here across six adapters (Yii + goHash are shared).
    // KL Harriettes was researched but the Strapi API requires auth — defer
    // to Phase 2 when the kennel can expose a public feed.

    // 1. Mother Hash (Kuala Lumpur H3) — goHash.app (moved off Google Sites Nov 2026)
    {
      name: "Mother Hash (KL H3) Website",
      url: "https://www.motherhash.org",
      type: "HTML_SCRAPER" as const,
      trustLevel: 9,
      scrapeFreq: "daily",
      scrapeDays: 180,
      // /hareline/upcoming lists future runs only → upcomingOnly so reconcile
      // never cancels a run the day after it happens.
      config: {
        kennelTag: "motherh3",
        startTime: "18:00",
        harelinePath: "/hareline/upcoming",
        upcomingOnly: true,
      },
      kennelCodes: ["motherh3"],
    },

    // 2. Petaling H3 — Yii Framework hareline, 1,160+ runs back to 2003
    {
      name: "Petaling H3 Hareline",
      url: "https://ph3.org/index.php?r=site/hareline",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        kennelTag: "ph3-my",
        startTime: "16:00",
      },
      kennelCodes: ["ph3-my"],
    },

    // 3. KL Full Moon H3 — migrated off Yii to the goHash.app platform (#2241).
    // The old /index.php?r=site/hareline route now 404s; the relaunched site
    // SSRs window.__INITIAL_STATE__ at /hareline/upcoming (shared GoHash adapter,
    // same platform as Penang H3 / Harriets Penang).
    {
      name: "KL Full Moon H3 Hareline",
      url: "https://www.klfullmoonhash.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        kennelTag: "klfmh3",
        startTime: "18:00",
        harelinePath: "/hareline/upcoming",
        // Forward-only goHash view — see Mother Hash. Prevents reconcile from
        // cancelling each run the day after it happens.
        upcomingOnly: true,
      },
      kennelCodes: ["klfmh3"],
    },

    // 4. KL Junior H3 — self-hosted WordPress REST API
    {
      name: "KL Junior H3 Website",
      url: "https://www.kljhhh.org",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      kennelCodes: ["kljhhh"],
    },

    // 5. Penang H3 — goHash.app SSR with __INITIAL_STATE__
    {
      name: "Penang H3 Hareline",
      url: "https://www.penanghash3.org",
      type: "HTML_SCRAPER" as const,
      trustLevel: 9,
      scrapeFreq: "daily",
      // Hareline publishes runs ~6 months out plus the year-end celebration;
      // 180 clipped the two December runs. 365 captures the full upcoming set.
      scrapeDays: 365,
      config: {
        kennelTag: "penangh3",
        startTime: "17:30",
        harelinePath: "/hareline/upcoming",
        // /hareline/upcoming is the future-runs view — past rows drop off once
        // the date passes. Reconciler must skip past events so the backfilled
        // historical archive (#2072) isn't false-CANCELed. (#1263)
        upcomingOnly: true,
      },
      kennelCodes: ["penangh3"],
    },

    // 6. Hash House Harriets Penang — shared goHash adapter
    {
      name: "Hash House Harriets Penang Hareline",
      url: "https://www.hashhouseharrietspenang.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 9,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        kennelTag: "hhhpenang",
        startTime: "17:30",
        harelinePath: "/hareline/upcoming",
        // /hareline/upcoming is the future-runs view — past rows drop off once
        // the date passes. Reconciler must skip past events. (#1263)
        upcomingOnly: true,
      },
      kennelCodes: ["hhhpenang"],
    },

    // 7. Kelana Jaya Harimau H3 — Blogger/Blogspot with Run#:NNNN title filter
    {
      name: "KJ Harimau H3 Blog",
      url: "https://khhhkj.blogspot.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180,
      // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
      config: { upcomingOnly: true },
      kennelCodes: ["kj-harimau"],
    },
    // The club's hareline sheet (#4294) names hares months ahead; the blog posts one run at a time
    // and skips weeks. Trust 5, below the blog's 7: on a run both list, it only fills empty fields.
    // Until a hare signs up a week holds only its number and date, and "MCO" / "No Run" weeks had no run.
    {
      name: "KJ Harimau H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/e/2PACX-1vRLBosYTOy4b2HVgQYZxJeN20yLUWSha42xwdQ4ED-PrdvOG1fo2Gth34itlvBzn4YvDccm5J3qJ-PN/pubhtml?gid=739245200&single=true",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        sheetId: "anonymous",
        csvUrl: "https://docs.google.com/spreadsheets/d/e/2PACX-1vRLBosYTOy4b2HVgQYZxJeN20yLUWSha42xwdQ4ED-PrdvOG1fo2Gth34itlvBzn4YvDccm5J3qJ-PN/pub?gid=739245200&single=true&output=csv",
        skipRows: 4,
        dayFirst: true,
        columns: { runNumber: 1, date: 2, hares: 4, location: 7, title: 8, locationFallback: 9 },
        // The blog names the stand-in on a "Replaced by" week, and the hare who signed up on a "Contracted to" one.
        standInHare: { column: 6, unlessRemark: { column: 5, startsWith: "Contracted" }, clubName: "KHHHKJ" },
        kennelTagRules: { default: "kj-harimau" },
        requireRunNumber: true,
        skipUnplannedRows: ["hares", "title"],
        startTimeRules: { default: "18:00" },
        silentlySkipPatterns: [{ pattern: "^(?:MCO|No Run)$", field: "hares" }],
      },
      kennelCodes: ["kj-harimau"],
    },

    // 7. Seletar H3 — PWA backend JSON API at HashController.php.
    // The url is the actual fetch target (the PHP endpoint), not the PWA
    // homepage, so logs/errors/audits and the adapter all agree on the URL.
    {
      name: "Seletar H3 PWA",
      url: "https://sh3app.hash.org.sg/php/util/HashController.php",
      type: "HTML_SCRAPER" as const,
      // Paused (WS4, migration 20261125200000): hash.org.sg DNS outage
      enabled: false,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        pausedReason: "hash.org.sg nameservers (ns*.temasek.net) do not resolve since 2026-11-19. Re-enable when DNS returns; recheck weekly.",
        pausedAt: "2026-11-25",
        // The adapter fetches UPCOMING_SQL (hl_datetime >= CURDATE()), so it is
        // future-only. Without upcomingOnly the reconciler would cancel
        // sole-source CONFIRMED past events inside the now±90d window that the
        // live scrape never re-emits — including the ~13 recent rows from the
        // 1980→present historical backfill (#2238). Restrict cancellation to
        // FUTURE dates, the correct posture for a future-only adapter.
        upcomingOnly: true,
      },
      kennelCodes: ["seletar-h3"],
    },

    // ===== MISSOURI =====

    // ===== KANSAS =====
    {
      name: "Tornado Alley H3 Google Calendar",
      url: "tornadoalleyhashers@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "tornadoalleyhashers@gmail.com",
        defaultKennelTag: "tah3",
      },
      kennelCodes: ["tah3"],
    },

    // --- Lawrence ---
    {
      name: "Larryville H3 Google Calendar",
      url: "larryvilleh3@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "lh3-ks",
        // #4282: the yearly campout is the calendar's one all-day entry.
        includeAllDayEvents: true,
        // Drop KCH3 events that leak into this calendar. KCH3 has its own
        // source via HashRego (trust 8). Anchored so joint titles stay put.
        // Closes #608. #4280: committee meetings.
        skipPatterns: ["^KCH3\\b", "^(?:LH3 )?Misman"],
        // #4280: parties the calendar calls "Private Event" or "Private-ish party".
        silentlySkipPatterns: [
          { pattern: String.raw`\bprivate(?:-ish)? (?:event|party)\b`, field: "description", unlessHashSignal: true },
        ],
        // #4279: "Join your hares Pussy Patrol and Just Zack for the 698th running", "Dip your
        // bill with hares X for the 711th running", "Join X and an undetermined number of cohares".
        proseHarePatterns: [
          String.raw`\b[Jj]oin (?:your [a-z -]{0,25}hares?,? +)?(?!The |Larryville|Us\b)([A-Z][^.!?\n]{1,80}?),? (?:for the|and an undetermined)\b`,
          String.raw`\bwith hares ([A-Z][^.!?\n]{1,80}?),? for the\b`,
        ],
      },
      kennelCodes: ["lh3-ks"],
    },

    // ===== NORWAY =====
    {
      name: "Oslo H3 iCal Feed",
      url: "https://www.oh3.no/calendar.ics",
      type: "ICAL_FEED" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        defaultKennelTag: "oh3-no",
        // oh3.no publishes each run twice in calendar.ics — a timed /runs/{m}
        // VEVENT and an all-day /events/{n} listing. Collapse the duplicate so
        // the hareline shows one event with the time + richer hares (#1828).
        coalesceEndpointDuplicates: true,
      },
      kennelCodes: ["oh3-no"],
    },

    // ===== MISSOURI =====
    // --- Kansas City ---
    {
      name: "Kansas City H3 Website",
      url: "https://kansascityh3.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      kennelCodes: ["kch3", "pnh3"],
    },
    // --- St. Louis ---
    {
      name: "Big Hump H3 Hareline",
      url: "https://big-hump.com/hareline.html",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: { includeHistory: true },
      kennelCodes: ["bh4"],
    },
    {
      name: "STL H3 Substack",
      url: "https://www.stlh3.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Substack's archive is a post feed, not a schedule: older posts page out
      // of what one scrape reads. Without upcomingOnly, reconcile cancelled 21
      // past runs (Jan–May 2026) as they aged off page 1.
      config: { upcomingOnly: true },
      kennelCodes: ["stlh3"],
    },

    // ===== WISCONSIN =====
    // --- Madison ---
    {
      name: "Madison H3 Google Calendar",
      url: "q206h4gbp4cfg5m13ip95vch88@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      // #1559: kennel founded 1977 with weekly runs (#2503+ as of 2026).
      // 365d window indexed only recent events. Wide window to reach the
      // full history exposed by the calendar.
      scrapeDays: 9999,
      config: {
        calendarId: "q206h4gbp4cfg5m13ip95vch88@group.calendar.google.com",
        defaultKennelTag: "madisonh3",
        // Some runs are all-day entries (campouts, #2127), beside "No Hare"
        // full moons and marathons: admit only the numbered ones.
        includeNumberedAllDayEvents: true,
      },
      kennelCodes: ["madisonh3"],
    },
    // --- Milwaukee ---
    {
      name: "Brew City H3 Website",
      url: "https://www.brewcityh3.com/calendar",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Wix server-renders the date heading in UTC ("Friday … AT 1 AM" = a
      // Thursday 7 PM Milwaukee run); the adapter converts it to Chicago time,
      // so the old Friday→Thursday weekdayShift is gone (#2658/#2678).
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
      },
      kennelCodes: ["bch3"],
    },

    // ===== CANADA =====
    // --- Montreal ---
    {
      name: "Montreal H3 Meetup",
      url: "https://www.meetup.com/montreal-hash-house-harriers/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        groupUrlname: "montreal-hash-house-harriers",
        kennelTag: "mh3-ca",
      },
      kennelCodes: ["mh3-ca"],
    },
    {
      // #1660: mhhh.ca exposes per-event hares + neighborhood that Meetup
      // hides ("Location not specified yet"). Trust 9 (above Meetup's 7) so
      // the website wins on conflicting fields. Hareline-only — historical
      // /trash/YYYY/ archive is handled by scripts/backfill-mh3-ca-history.ts.
      name: "MH3 Montreal Website Hareline",
      url: "https://mhhh.ca/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 9,
      scrapeFreq: "daily",
      scrapeDays: 60,
      config: {
        kennelTag: "mh3-ca",
      },
      kennelCodes: ["mh3-ca"],
    },
    // --- Toronto ---
    {
      name: "Hogtown H3 Meetup",
      url: "https://www.meetup.com/meetup-group-pyrddkbc/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        groupUrlname: "meetup-group-pyrddkbc",
        kennelTag: "hogtownh3",
      },
      kennelCodes: ["hogtownh3"],
    },
    {
      // Closes #1331 — Google Sites SPA, browser-rendered. Carries per-event
      // hash names + hares + costs that the Meetup adapter loses behind
      // recycled template titles. Three sub-series (HOGTOWN / TWAT / HOGANS)
      // share one kennel; the series prefix lives in the title.
      name: "Hogtown H3 Website",
      url: "https://www.hogtownh3.com/upcoming-trails",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 120,
      config: {
        kennelTag: "hogtownh3",
      },
      kennelCodes: ["hogtownh3"],
    },
    // --- Edmonton: EH3 multi-kennel (7 kennels) ---
    {
      name: "EH3 Edmonton Area Harelines",
      url: "https://www.eh3.org/wp-json/wp/v2/pages/437",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Each per-kennel WordPress page is hand-edited by the kennel — when
        // they post the next run, the previous one is overwritten. Reconciler
        // must skip past events. (#1263)
        upcomingOnly: true,
        pageIds: {
          "423": { kennelTag: "eh3-ab", defaultStartTime: "18:30" },
          "425": { kennelTag: "osh3-ab", defaultStartTime: "14:00" },
          "429": { kennelTag: "efmh3", defaultStartTime: "19:00" },
          "431": { kennelTag: "bash-eh3", defaultStartTime: "18:30" },
          "433": { kennelTag: "snash-eh3", defaultStartTime: "18:30" },
          "437": { kennelTag: "divah3-eh3", defaultStartTime: "19:00" },
          "439": { kennelTag: "rash-eh3", defaultStartTime: "13:00" },
        },
      },
      kennelCodes: ["eh3-ab", "osh3-ab", "efmh3", "bash-eh3", "snash-eh3", "divah3-eh3", "rash-eh3"],
    },
    // --- Edmonton: True Trail H3 ---
    {
      name: "True Trail H3 Hareline",
      url: "https://truetrailh3.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // The published sheet the site reads starts at #177 (Jul 2026); older
      // runs stay in the DB, so reconcile must not treat them as removed.
      config: { upcomingOnly: true },
      kennelCodes: ["tth3-ab"],
    },
    // --- Edmonton: Saintly H3 ---
    {
      name: "Saintly H3 Static Schedule",
      url: "https://www.facebook.com/groups/444202485756219/",
      type: "STATIC_SCHEDULE" as const,
      // Disabled Dec 2026: it projected every Wednesday; the club runs every other one and no source says which.
      enabled: false,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 365,
      config: {
        rrule: "FREQ=WEEKLY;BYDAY=WE",
        kennelTag: "saintlyh3",
        defaultTitle: "Saintly H3 Weekly Walk",
        startTime: "18:30",
        defaultLocation: "St. Albert, AB — check Facebook group",
      },
      kennelCodes: ["saintlyh3"],
    },
    // --- Ottawa: OH3 ---
    {
      name: "OH3 Ottawa Receding Hare Line",
      url: "https://docs.google.com/document/d/1jGyBUKxOYkxrZg8WVfpBYDP84fbacanoX_TJuyCmtAI/pub",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
      config: { upcomingOnly: true },
      kennelCodes: ["oh3-ca"],
    },
    // --- Calgary: CH3 Upcoming Runs ---
    // Source URL is the unfiltered /events listing (not /upcumming-runs, which
    // returns only the "Hash" category and drops TGIF / social events). /events
    // is a superset, so reconcile never loses a previously-returned run (#895).
    {
      name: "Calgary H3 Upcoming Runs",
      url: "https://home.onon.org/events",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
      config: { upcomingOnly: true },
      kennelCodes: ["ch3-ab"],
    },
    // --- Calgary: CH3 Scribe ---
    {
      name: "Calgary H3 Scribe",
      url: "https://scribe.onon.org/",
      type: "HTML_SCRAPER" as const,
      // Trust 7 (below the Home adapter's 8): the merge pipeline's null-field
      // enrichment path lets the Scribe fill description + hares on canonical
      // events created by the Home adapter without being able to overwrite
      // the Home's title, location, or other non-null fields. Closes #585.
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      kennelCodes: ["ch3-ab"],
    },

    // --- Victoria, BC: VH3 + Dark Side of the Moon H3 + Victoria K9 H3 ---
    {
      // #1980: one Gamma-platform SSR page (vh3.ca) hosts all three Victoria
      // kennels. The VictoriaH3Adapter routes runs to vh3/dsmh3/vk9h3 by their
      // schedule-list prefixes and enriches near-term VH3 runs from the cards.
      name: "Victoria H3 Gamma Site",
      url: "https://vh3.ca/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      // Full-season page (past + future). Wide window so completed 2026 runs
      // ingest on the first scrape; upcomingOnly keeps reconcile from cancelling
      // them once the page rolls to the next season.
      scrapeDays: 365,
      config: { upcomingOnly: true },
      kennelCodes: ["vh3", "dsmh3", "vk9h3"],
    },

    // ===== NEW MEXICO =====
    {
      name: "ABQ H3 Google Calendar",
      url: "j19gg5vekabk94i8sn3pe892gk@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "j19gg5vekabk94i8sn3pe892gk@group.calendar.google.com",
        defaultKennelTag: "abqh3",
        // ABQ enters their Tuesday "CLiT" events as all-day calendar entries,
        // not as 6pm timed events. Opt into all-day ingestion AND set a
        // defaultStartTime so those events render as 6pm runs instead of
        // all-day/noon blocks. Saturday + Full Moon Wed events already carry
        // a proper `dateTime` and bypass this fallback. See #536.
        includeAllDayEvents: true,
        defaultStartTime: "18:00",
        // #1783 — `includeAllDayEvents` (above) also admits the kennel admin's
        // personal all-day OOO blocks. "LYNNE OFF" surfaced on /hareline as a
        // phantom Friday run (ABQ doesn't run Fridays). Drop it silently
        // (#1739). Anchored exact-title match so it can never shadow a real
        // trail; broaden only if other OOO variants appear in prod.
        silentlySkipPatterns: [{ pattern: String.raw`^LYNNE\s+OFF$`, field: "title" }],
        // #3126 — the Saturday descriptions are a Hares / What / Type / Length / Beer Stops /
        // Friendliness / What to Bring / On After template; read Type, Length, Friendliness
        // and On After into the event columns (the description stays whole).
        readTemplateFields: true,
      },
      kennelCodes: ["abqh3"],
    },

    // ===== ALABAMA =====
    {
      name: "Mutha Rucker H3 Google Calendar",
      url: "mutharuckerh3@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        calendarId: "mutharuckerh3@gmail.com",
        defaultKennelTag: "mrh3",
        // #3191: quarterly management meetings ("MRH3 Quarterly MisMan Meeting",
        // "Quarterly MisManagement Meeting", "MM Quarterly meeting") are not runs.
        skipPatterns: [String.raw`\b(?:MisMan(?:agement)?|MM)\b(?: Quarterly)? Meeting\b`],
      },
      kennelCodes: ["mrh3"],
    },
    {
      name: "Gulf Coast H3 Google Calendar",
      url: "gch3hash@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        calendarId: "gch3hash@gmail.com",
        defaultKennelTag: "gch3",
        // #3934: most runs are all-day entries ("Joe Cain Day", "Scavenger hunt").
        includeAllDayEvents: true,
        // The calendar also lists Survivor H3 (Pensacola), whose own Facebook source is off.
        kennelPatterns: [[String.raw`\bSurvivor\b`, "survivor-h3"]],
        // The first of two entries for the Red Dress water stop on 12 Jan 2025.
        suppressICalUids: ["35pt0nk9gvksv4s5nfdjga8ofb@google.com"],
        // #3937: "Where this shitty trail lurks: 9835 East Way Drive".
        locationPatterns: [
          String.raw`^Where this [^:\n]{0,30}trail lurks:\s*([^\n]+)`,
        ],
      },
      kennelCodes: ["gch3", "survivor-h3"],
    },

    // ===== INDIANA =====
    {
      name: "Blooming Fools H3 Website",
      url: "https://bfh3.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      kennelCodes: ["bfh3"],
    },
    // IndyScent's Upcumming Hashes page aggregates both IndyScent and THICC
    // events. Route titles containing "THICC" to thicch3; everything else
    // defaults to indyh3.
    {
      name: "IndyScent H3 Upcumming Hashes",
      url: "https://indyhhh.com/upcumming-hashes/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        baseUrl: "https://indyhhh.com",
        pageId: 1792,
        defaultKennelTag: "indyh3",
        kennelPatterns: [
          ["THICC", "thicch3"],
        ],
      },
      kennelCodes: ["indyh3", "thicch3"],
    },

    // ===== MAINE =====
    // Aggregator calendar for both Portland, ME kennels. Events titled
    // "Knightvillain"/"KV" route to knightvillian; everything else defaults to pormeh3.
    {
      name: "PorMe H3 Google Calendar",
      url: "pormeh3hashcash@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        calendarId: "pormeh3hashcash@gmail.com",
        defaultKennelTag: "pormeh3",
        kennelPatterns: [
          // Handles both spellings: the club's "Knightvillain" (ain) and "Knightvillian" (ian)
          ["Knightvill(ian|ain)", "knightvillian"],
          // #2112: the kennel-code form "KVH3" (e.g. "KVH3 - Space Team
          // Episode 2"). The generic "\bKV(?![A-Za-z])" below rejects it (the
          // trailing "H" trips the negative lookahead), so it leaked to the
          // default pormeh3. Most-specific-first.
          [String.raw`\bKVH3\b`, "knightvillian"],
          // Matches "KV", "KV484", "KV 478" but NOT "KVR", "Kevin", etc.
          // (\bKV not followed by another letter)
          ["\\bKV(?![A-Za-z])", "knightvillian"],
        ],
        // #2112: "Kink and Pickle Falmouth Hash" is a sibling kennel with no
        // HashTracks record (no sourceless kennels). Drop its events rather
        // than letting them fall through to the default pormeh3 kennel.
        skipPatterns: ["Kink and Pickle"],
      },
      kennelCodes: ["pormeh3", "knightvillian"],
    },

    // ─── Australia Phase 1a: Perth + Darwin + Canberra (zero new code) ───

    // 1. Perth H3 — WordPress + The Events Calendar (Tribe) plugin.
    // Tribe exposes iCal at /?post_type=tribe_events&ical=1&eventDisplay=list.
    // Feed has 30+ VEVENTs with structured SUMMARY "Run NNNN - Hare".
    {
      name: "Perth H3 Hareline",
      url: "https://www.perthhash.com/?post_type=tribe_events&ical=1&eventDisplay=list",
      type: "ICAL_FEED" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        defaultKennelTag: "perth-h3",
        // #1955: Perth publishes special events as "Hash Lunch: Friday 5th
        // June" — keep the event-type prefix instead of stripping it down to a
        // bare date. Perth uses no kennel-code title prefixes, so this only
        // affects the colon-prefixed specials.
        keepNonKennelTitlePrefix: true,
        // #2003/#2004: SUMMARYs are "Run NNNN - Hare" (no `#`, run number +
        // hare both in the title). runNumberPatterns scans the SUMMARY for the
        // bare "Run NNNN" prefix (whitespace-tolerant before the dash — "Run
        // 2931- …"); titleHarePattern captures the hare after the dash, routing
        // any trailing "@ location" out of the capture. Both tolerate an
        // optional "#". rejectTitleHareThemeSuffix drops theme captures like
        // "West Coast 4 seasons run".
        runNumberPatterns: [String.raw`^Run\s*(?:#\s*)?(\d+)\b`],
        // #3028: "Run 2950 - Horse and Pitt : 4 seasons summer run with WCH3"
        // puts the theme after " : " (and a venue after "@"); stop the hares there.
        titleHarePattern: String.raw`^Run\s*(?:#\s*)?\d+\s*[-–]\s*([^@:]+?)\s*(?:[@:].*)?$`,
        rejectTitleHareThemeSuffix: true,
        // Alert fixes 2026-11-10: holiday gaps are posted as Monday rows titled
        // "NO RUN TODAY- see you on 24th for the Breakfast run!". (The 8
        // no-location rows, Runs 2957–2964, are real runs with hares and no
        // venue yet, so they stay.)
        // #3634: the all-day "Containers for Change - Horse" entry (a recycling
        // reminder, CATEGORIES "Other Event") sits beside the real run that day.
        silentlySkipPatterns: [
          { pattern: String.raw`^NO RUN TODAY\b`, field: "title" },
          { pattern: String.raw`^Containers for Change\b`, field: "title" },
        ],
      },
      kennelCodes: ["perth-h3"],
    },

    // 2. Top End Hash (Darwin) — DISABLED (#2662): topendhash.com's WordPress +
    // Events Manager site is gone. Every URL under the domain (root and the
    // iCal export path) now resolves to a GoDaddy "Great things are coming
    // soon" domain-parking page (verified live 2026-08-12), not a 404 or a
    // plugin-removed error — the whole site was torn down, not just the
    // calendar. The club is still listed as active on the official HHH
    // directory (hhh.asn.au, Thursdays 1800) with a private Facebook GROUP
    // (facebook.com/groups/TopEndHash) as its only other online presence —
    // Groups require login and aren't reachable by the FACEBOOK_HOSTED_EVENTS
    // adapter (public Pages' /upcoming_hosted_events only). No parser fix is
    // possible against a parked domain; re-enable if the club relaunches a
    // public feed.
    {
      name: "Top End Hash Hareline",
      url: "https://topendhash.com/?post_type=event&ical=1&limit=50",
      type: "ICAL_FEED" as const,
      enabled: false,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        defaultKennelTag: "top-end-h3",
      },
      kennelCodes: ["top-end-h3"],
    },

    // 3. Capital Hash (Canberra) — Google Calendar embed on the Joomla
    // homepage at capitalhash.com. The iframe src= param is
    // base64-encoded; decoded ID verified via Chrome in round-2. The
    // GOOGLE_CALENDAR adapter reads the calendar ID from `url`, NOT
    // from `config.calendarId`.
    {
      name: "Capital Hash Calendar",
      url: "i5joq71itadqf41njhm1iv0vec@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "capital-h3-au",
        // Capital H3 packs hares + address into the title with no item.location:
        // "Kwine & Mitzi 68 Macleay Street Turner." → hares "Kwine & Mitzi",
        // location "68 Macleay Street Turner" (#1222). The hare pattern stops
        // at the first run of digits (street number); the location pattern
        // captures from that digit run to end-of-string.
        // #3296/#3295: the hare before a street number never crosses a dash or
        // "#" ("Blue Hawaii - No. 8 Thai on Griffith." kept "Blue Hawaii - No."), and
        // is never "Run" (the archive's "Run 1810 McTaff" / "Run No 2054 …").
        // The calendar also writes "CH3 - <hare>" / "CH - <hare>" and, since
        // Nov 2026, "Run #N <hare>". Those slots also carry themes ("Founders
        // run", "AGPU", "Back to Monday nights"), which the lookaheads skip. The
        // location's street number must follow a space or the start, so a run
        // number ("Run #2424 Scarlet") is never read as an address.
        titleHarePattern: [
          String.raw`^(?!Run\b)([^-#]+?)\s+\d+\s+[A-Z]`,
          String.raw`^CH3?\s*-\s*(?![^-.(]*\b(?:run|weekend|away|agpu|father|christmas|xmas|founders|hash|restaurant|potluck)\b)([A-Za-z][^-.(]*?)\s*(?:[-.(]|$)`,
          String.raw`^Run\s*#\s*\d+\s+(?![^-.(]*\b(?:run|monday|nights?|public|holiday|vacant|agpu|restaurant|founders|christmas|xmas|weekend|away|start)\b)([A-Za-z][^-.(]*?)\s*$`,
        ],
        titleLocationPattern: String.raw`(?:^|\s)(\d+\s+.+?)\.?\s*$`,
        // A "CH3 - <hare>" or "Run #N <hare>" title is left as the bare code or
        // run number once the hare is taken; drop it so the default title shows.
        titleStripPatterns: ["^CH3?$", String.raw`^Run\s*#\s*\d+$`],
        // #1787: run number + theme live on an all-day "Run #2397 …"
        // descriptor; start time + hare live on a same-date timed event
        // ("3pm Scarlet"). Merge the pair into one event.
        mergeAllDayRunDescriptor: true,
        // #2023: the kennel's shared Google Calendar carries personal/admin
        // entries that aren't hash runs — a "Me Bank Interest 5.35%" banking
        // reminder and the annual "Daylight savings starts" marker. Drop them
        // at the ingest boundary (scrape.ts applies + logs the skips) so they
        // never surface in the hareline. Whole-phrase titles, never a run.
        silentlySkipPatterns: [
          { pattern: String.raw`\bMe Bank Interest\b`, field: "title" },
          { pattern: String.raw`\bDaylight savings\b`, field: "title" },
          // #3299: the Canberra Sunday Bike Hash is a club of its own.
          { field: "title", pattern: String.raw`\bbike hash\b` },
        ],
      },
      kennelCodes: ["capital-h3-au"],
    },

    // ─── Australia Phase 1b: Sydney + Adelaide + Gold Coast ───
    {
      name: "Sydney H3 Hareline",
      url: "https://www.sh3.link/upcoming-runs/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        upcomingOnly: true,
      },
      kennelCodes: ["sh3-au"],
    },
    {
      name: "Adelaide H3 admin-ajax",
      url: "https://ah3.com.au/wp-admin/admin-ajax.php",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 180,
      kennelCodes: ["ah3-au"],
    },
    {
      name: "Gold Coast H3 Hareline",
      url: "https://www.goldcoasthash.org/hareline/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180,
      // TablePress hareline strips past rows automatically (see comment in
      // src/adapters/html-scraper/gold-coast-h3.ts:14-16). Without
      // upcomingOnly, the reconcile step cancels live past events the
      // moment they age out of the future-only table. (#1229)
      config: { upcomingOnly: true },
      kennelCodes: ["gch3-au"],
    },
    {
      name: "Sydney Larrikins Upcoming Runs",
      url: "https://sydney.larrikins.org/sydney-south-habour-hhh-tuesday-beers/upcoming-larrikin-runs/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180,
      // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
      config: { upcomingOnly: true },
      kennelCodes: ["larrikins-au"],
    },
    {
      // The kennel's special / milestone events (Larrikin Long Lunch,
      // Friday-the-13th runs, milestone #2500, interstate campouts) live in a
      // "The Events Calendar" (Tribe) install on the same site — separate from
      // the weekly numbered-trail table the URL-routed LarrikinsAdapter reads
      // (#2391). Config-routed to the shared TribeEventsAdapter (registry.ts)
      // so both sources coexist on sydney.larrikins.org. The Tribe REST API is a
      // complete-window feed, so a wide pull is safe. Forward-only (start_date
      // defaults to today) → `upcomingOnly` so a passed one-off freezes instead
      // of being cancelled by reconcile when it drops off the upcoming list.
      name: "Sydney Larrikins Special Events",
      url: "https://sydney.larrikins.org",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 400,
      config: {
        tribeEvents: true,
        kennelTag: "larrikins-au",
        upcomingOnly: true,
      },
      kennelCodes: ["larrikins-au"],
    },
    {
      name: "Sydney Thirsty H3 Upcoming Runs",
      url: "https://www.sth3.org/upcoming-runs",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180,
      // The page lists only this week's and upcoming runs; a run drops off once
      // it has happened. Without upcomingOnly, reconcile cancelled every past
      // run as it rolled off (27 by 2026-11-05). Clamp reconcile to the future.
      config: { upcomingOnly: true },
      kennelCodes: ["sth3-au"],
    },
    {
      // Forward hareline tab (gid=0) of the NSWHHH Google Sheet — full
      // upcoming season (run #, date, hare). The sheet has no venue/coords
      // column; the website source below carries those for the current run.
      // Trust 7 < the website's 8 (see below) so the website owns the
      // current-run venue/coords. Both dedup on (kennel, date) at merge.
      name: "North Shore Wanderers H3 Hareline Sheet",
      // Club folded: last run Mon 21 Sep 2026 (#2585). Kept for history.
      enabled: false,
      url: "https://docs.google.com/spreadsheets/d/14vp2bq4MYMLDGlxuIfZS8MeJpenzpBTOV2nWicrphSE/export?format=csv&gid=0",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        sheetId: "14vp2bq4MYMLDGlxuIfZS8MeJpenzpBTOV2nWicrphSE",
        // Direct CSV export (anonymously fetchable) — bypasses the Sheets API
        // tab-discovery path, so no GOOGLE_CALENDAR_API_KEY is required.
        csvUrl: "https://docs.google.com/spreadsheets/d/14vp2bq4MYMLDGlxuIfZS8MeJpenzpBTOV2nWicrphSE/export?format=csv&gid=0",
        // Forward-only hareline: past runs move to a separate archive tab, so
        // they age out of this feed. Without upcomingOnly the reconciler would
        // false-CANCEL them the moment they drop off.
        upcomingOnly: true,
        columns: { date: 0, runNumber: 1, hares: 2 },
        // "Start" column is empty; the kennel runs Monday 6:30pm every week.
        startTimeRules: { default: "18:30" },
        kennelTagRules: { default: "nswhhh" },
        // Holiday rows carry a real date but an empty run # and a "No Run …"
        // note in the Hare column (e.g. "No Run - Kings Birthday public
        // holiday"). They'd otherwise ingest as phantom runs. A hare is never
        // literally "no run", so this is false-positive-safe (#1739).
        silentlySkipPatterns: [{ pattern: String.raw`\bno\s+run\b`, field: "hares" }],
        // The sheet carries only date + run # + hare (no title column), so
        // synthesize a source-anchored "Run #<N> w/ <hare>" title from the data
        // we already capture, instead of a bare "… Trail #N" (#1973).
        runHareTitle: true,
      },
      kennelCodes: ["nswhhh"],
    },
    {
      // Google Sites home page — server-renders only the current week's run,
      // but with the venue + Google Maps coords the hareline sheet lacks.
      // Daily scrape + fingerprint dedup accumulates each week's trail.
      //
      // Trust 8 — ABOVE the hareline sheet's 7. This is deliberate: the website
      // is the authoritative source for the current run's full detail (venue,
      // map URL, lat/lng), while the sheet only supplies forward-schedule
      // breadth (run #/date/hare, no location). The merge pipeline's lower-trust
      // enrichment path backfills locationName but NOT locationAddress/lat/lng
      // (merge.ts ~L1668), so if the website were *lower* trust than the sheet
      // and the sheet's raw merged first, the website's coordinates would be
      // silently dropped. Out-trusting the sheet makes the website take the
      // full-update path, writing coords deterministically regardless of scrape
      // order. Website and sheet never conflict on run #/hares (website = current
      // week, sheet = forward weeks).
      name: "North Shore Wanderers H3 Website",
      // Club folded: last run Mon 21 Sep 2026 (#2585). Kept for history.
      enabled: false,
      url: "https://www.nswhhh.info/home",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      // Home page shows only the current run → ages out weekly; protect reconcile.
      config: { upcomingOnly: true },
      kennelCodes: ["nswhhh"],
    },

    // ===== AUSTRALIA — Victoria =====
    // Melbourne New Moon H3 — Meetup source (aggregator hosting 5 sibling
    // kennels per #1617). Patterns route per the title-prefix breakdown in
    // the issue body. Order is most-specific-first (mel-new-moon's
    // explicit "Melbourne New Moon" prefix wins over a bare "Run No."
    // catch-all). Anything that doesn't match falls back to `kennelTag`.
    {
      name: "Devonport H3 Blogger Feed",
      url: "https://www.dhash.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6, // bespoke blog scrape (labelled run posts + receding hareline)
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Reads the latest ~15 posts + the newest post's hareline; older runs age
      // out of the fetch and must not be reconciled as removed.
      config: { upcomingOnly: true },
      kennelCodes: ["devonport-h3"],
    },
    {
      name: "Melbourne New Moon Meetup",
      url: "https://www.meetup.com/melbourne-new-moon-running-group/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,
        groupUrlname: "melbourne-new-moon-running-group",
        kennelTag: "mel-new-moon",
        // Each kennel numbers its own titles: "Melbourne New Moon #182- …",
        // "City Hash Beer Run #151 …", "Bike hash ride #137 …".
        extractRunNumber: true,
        kennelPatterns: [
          // Mel-NM's own runs — anchor "Melbourne New Moon" so a bare
          // "New Moon" prefix elsewhere doesn't shadow it.
          [String.raw`^\s*Melbourne\s+New\s+Moon\b`, "mel-new-moon"],
          // Melbourne City H3 — match both "City Hash" prefix variants.
          [String.raw`^\s*(?:Melbourne\s+)?City\s+Hash\b`, "melbourne-city-h3"],
          // Bike Hash — "Bike hash ride #N" / "Ride #N" patterns. The
          // anchored "Bike Hash" form is unambiguous; a bare "Ride #N"
          // is left to the default to avoid eating legit run names.
          [String.raw`^\s*Bike\s+hash\b`, "melbourne-bike-hash"],
          // Delinquents HHH — "Delinquents HHH No.N" form.
          [String.raw`^\s*Delinquents\s+HHH\b`, "delinquents-hhh"],
          // Melbourne Full Moon — "Full Moon Run No.N" form. Routed
          // after Mel-NM so the more-specific "Melbourne New Moon"
          // pattern wins on collision.
          [String.raw`^\s*Full\s+Moon\s+Run\b`, "melbourne-full-moon"],
        ],
      },
      kennelCodes: [
        "mel-new-moon",
        "melbourne-full-moon",
        "delinquents-hhh",
        "melbourne-city-h3",
        "melbourne-bike-hash",
      ],
    },
    {
      // Melbourne City H3's own calendar, embedded on melctyhhh.net/next-run (#3247);
      // the Meetup above stopped carrying its runs after 23 Jul 2026. The calendar
      // also lists other Melbourne groups and run clubs, hence the strict routing.
      // The 5km beer runs and the themed runs share the City Hash run sequence.
      name: "Melbourne City H3 Google Calendar",
      url: "melctyhhh@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 6, // below the Meetup (7): fill gaps on runs it also listed, whose titles and write-ups are richer
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        kennelPatterns: [
          [String.raw`\bCity\s+Hash\b|^Run\s+\d+,\s*5km\s+beer\s+run\b`, "melbourne-city-h3"],
          [String.raw`^(?:12\s+Pubs\b|Race\s+the\s+Tram\b|Run\s+Like\s+a\s+Pirate\b|Mid-?Winter\s+Run\b|Beer\s+Mile\b)`, "melbourne-city-h3"],
        ],
        strictKennelRouting: true,
        futureHorizonDays: 90, // recurring "Run xxx … T.B.D." placeholders start about 4 months out
        timezone: "Australia/Melbourne",
        summaryRunNumberPatterns: [String.raw`^(?:City\s+Hash\s+)?Run\s+(\d{2,4})\b`, String.raw`\(Run\s+(\d{2,4})\)`],
        titleStripPatterns: [
          String.raw`^Run\s+(?:\d{2,4}|x+),\s*`,
          String.raw`\s*\(Melbourne\)$`,
          String.raw`\s*\(Run\s+\d{2,4}\)$`,
          "^City Hash House Harriers$", // only the kennel's name: let merge write "… Trail #N"
        ],
      },
      kennelCodes: ["melbourne-city-h3"],
    },
    {
      // Melbourne Full Moon H3's own Google Site (#3247); the Meetup above never
      // carried its runs. The home page has the next run; "Write Up of Recent
      // Runs" (/last-run) has every run back to Apr 2019, hence the wide window.
      // upcomingOnly: the write-up page is edited by hand, so a run missing
      // from it is no sign the run was cancelled.
      name: "Melbourne Full Moon H3 Website",
      url: "https://sites.google.com/view/melbournefullmoonhash",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 3650,
      config: { upcomingOnly: true },
      kennelCodes: ["melbourne-full-moon"],
    },

    // ===== MALAYSIA Phase 2 — Historic Regional STATIC_SCHEDULE kennels =====
    // Six historically significant Malaysian kennels (1960s-1970s founding dates)
    // verified active per the malaysiahash.com directory but with zero scrapeable
    // web sources (Facebook/phone-only). Historic-kennel STATIC_SCHEDULE exception
    // applies per feedback_sourceless_kennels memory.
    // malaysiahash.com is gone (Dec 2026). Its data, with each club's run day, now lives in the
    // Genealogy of the Hash directory, so Kuching, KK, Ipoh and Kluang link to their page there.
    {
      name: "Kuching H3 Static Schedule",
      url: "https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Kuching+H3",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "kuching-h3",
        // #1535: malaysiahash.com Sarawak listing — Tuesdays evening, first
        // run 21 May 1963. gthhh.com (2011) and
        // gotothehash.net (2020) both confirm Tuesday. The earlier SA/17:00
        // config was a placeholder cut-and-paste from neighboring sources.
        rrule: "FREQ=WEEKLY;BYDAY=TU",
        startTime: "17:30",
        defaultTitle: "Kuching H3 Weekly Run",
        defaultLocation: "Kuching, Sarawak, Malaysia",
        defaultDescription: "Weekly Tuesday evening trail (men's chapter). Founded 21 May 1963 by God Knows — one of Malaysia's oldest hash kennels. Check the kennel's Facebook page for trail details.",
      },
      kennelCodes: ["kuching-h3"],
    },
    {
      name: "KK H3 Static Schedule",
      url: "https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Kota+Kinabalu+H3",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "kk-h3",
        // #1537: malaysiahash.com Sabah listing — Mondays @ 4:30pm, first
        // run 22 Jun 1964. Three sibling Kota Kinabalu kennels share name
        // prefixes; this row tracks the men-only KKHHH founder kennel.
        rrule: "FREQ=WEEKLY;BYDAY=MO",
        startTime: "16:30",
        defaultTitle: "KK H3 Weekly Run",
        defaultLocation: "Kota Kinabalu, Sabah, Malaysia",
        defaultDescription: "Weekly Monday afternoon trail (men's chapter). Founded 22 June 1964 — one of Sabah's earliest hash kennels. The schedule comes from the Genealogy of the Hash directory.",
      },
      kennelCodes: ["kk-h3"],
    },
    {
      name: "Ipoh H3 Static Schedule",
      url: "https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Ipoh+H3",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "ipoh-h3",
        // #1477: malaysiahash.com directory entry — "Men: Mondays @6:00pm".
        // The original SA/17:00 was a placeholder cut-and-paste from the
        // JB/Penang neighbors; every emitted event was on the wrong day AND
        // wrong time. startTime is HH:MM local; the kennel's Region
        // ("Ipoh, MY" → Asia/Kuala_Lumpur in src/lib/region.ts) supplies the
        // timezone at display time — matches the JB/Penang pattern below.
        rrule: "FREQ=WEEKLY;BYDAY=MO",
        startTime: "18:00",
        defaultTitle: "Ipoh H3 Weekly Run",
        defaultLocation: "Ipoh, Perak, Malaysia",
        defaultDescription: "Weekly Monday evening trail (men's chapter). Founded 31 Jan 1965, one of Malaysia's oldest hash kennels. Check the kennel's Facebook page for trail details.",
      },
      kennelCodes: ["ipoh-h3"],
    },
    {
      // #static-only-audit: corrected to WEDNESDAY, confirming the Wednesday
      // suspicion #1942/#1512 flagged. facebook.com/tjbhhh run dates 29-Oct-2025,
      // 12-Nov-2025 and 13-May-2026 all fall on Wednesdays (this is the original
      // JBHHH, Johor's oldest kennel — not a Saturday "JB City Hash"). Evening
      // start time kept as a placeholder pending a precise time from a member.
      name: "JB H3 Static Schedule",
      url: "https://www.facebook.com/tjbhhh",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "jb-h3",
        rrule: "FREQ=WEEKLY;BYDAY=WE",
        startTime: "17:00",
        defaultTitle: "JB H3 Weekly Run",
        defaultLocation: "Johor Bahru, Johor, Malaysia",
        defaultDescription: "Weekly Wednesday evening trail. Founded 1969, the oldest hash kennel in Johor (original JBHHH). See Facebook page at facebook.com/tjbhhh for trail details.",
      },
      kennelCodes: ["jb-h3"],
    },
    {
      name: "Butterworth H3 Static Schedule",
      // #3469: malaysiahash.com, where the schedule came from, is gone (NXDOMAIN, Dec 2026).
      // The kennel's own page replaces it; the Wednesday 6 pm schedule can't be re-checked there without an account.
      url: "https://www.facebook.com/butterworth.hashhouseharriers",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      // malaysiahash.com directory: Wednesdays @ 6:00pm. The earlier Saturday
      // 17:00 was a data-entry mistake (likely confused with Butterworth
      // Hashettes/Hazards, both Mondays).
      config: {
        kennelTag: "butterworth-h3",
        rrule: "FREQ=WEEKLY;BYDAY=WE",
        startTime: "18:00",
        defaultTitle: "Butterworth H3 Weekly Hash",
        defaultLocation: "Butterworth, Penang, Malaysia",
        defaultDescription: "Weekly Wednesday evening trail on mainland Penang. Founded 1980. Check the kennel's Facebook page for trail details.",
      },
      kennelCodes: ["butterworth-h3"],
    },
    {
      name: "Kluang H3 Static Schedule",
      url: "https://genealogy.gotothehash.net/index.php?r=chapters/tree&target=Kluang+H3",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "kluang-h3",
        // #1431: malaysiahash.com Johor listing — Wednesdays @ 6:00pm, first
        // run 23 Feb 1967. The earlier
        // SA/17:00 was a placeholder cut-and-paste from neighboring sources;
        // every emitted event was on the wrong day AND wrong time.
        rrule: "FREQ=WEEKLY;BYDAY=WE",
        startTime: "18:00",
        defaultTitle: "Kluang H3 Weekly Run",
        defaultLocation: "Kluang, Johor, Malaysia",
        defaultDescription: "Weekly Wednesday evening trail. Founded 23 Feb 1967, one of Malaysia's oldest hash kennels. The kennel has a private Facebook group.",
      },
      kennelCodes: ["kluang-h3"],
    },
    // ===== HONG KONG =====
    // --- HK H3 / H4 (homepage scraper — Next H4 Run block) ---
    // The 1970 founder kennel. The dedicated Hareline page (?page_id=44)
    // returns 404 and the WordPress REST API is iThemes-locked (401), so the
    // adapter scrapes the homepage's "Next H4 Run" block (run #, location,
    // map URL, format) and emits a single RawEvent for next Monday. The
    // STATIC_SCHEDULE source below provides multi-week visibility — merge
    // pipeline trust ordering lets homepage detail overwrite the template.
    {
      name: "HK H3 Homepage",
      url: "https://hkhash.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 30,
      // The "Next H4 Run" block has no date and often stays up for weeks after
      // its run; a run number behind the one this anchor predicts for the coming
      // Monday means the page is stale, so nothing is emitted (Nov 2026).
      // #2979 = 2026-07-06 and #2988 = 2026-09-07 confirm one run per Monday.
      // RE-BASELINE this anchor (to any current run # and its Monday) if the club
      // ever skips or doubles a number: the check is exact, so a lagging anchor
      // would suppress every page. A page >13 weeks behind fails the scrape loudly.
      // dormantRunNumber (#3966): the page has been stuck on #2988 since 1 Sep 2026. The
      // source stays quiet while it shows that run and fails loudly if it moves on to another
      // run behind the anchor; then re-baseline the anchor and remove dormantRunNumber.
      config: { runNumberAnchor: { runNumber: 2988, date: "2026-09-07" }, dormantRunNumber: 2988 },
      kennelCodes: ["hkh3"],
    },
    // --- HK H3 (STATIC_SCHEDULE — recurring slot for advance visibility) ---
    staticScheduleSource({
      name: "HK H3 Static Schedule",
      url: "https://hkhash.com/",
      kennelTag: "hkh3",
      rrule: "FREQ=WEEKLY;BYDAY=MO",
      startTime: "18:00",
      defaultTitle: "HK H3 Weekly Run",
      defaultLocation: "Hong Kong",
      defaultDescription: "Weekly Monday evening trail (men only). Run number, hare, and exact location are posted on https://hkhash.com/ ahead of each Monday.",
    }),
    // --- N2TH3 (WordPress.com Public API — day-of detail) ---
    // Posts are run announcements published ~1 day before each run, so this
    // source provides rich detail (hare, location, map URL) but no future
    // visibility. Pair it with the STATIC_SCHEDULE source below to keep
    // upcoming runs on the hareline.
    {
      name: "N2TH3 WordPress Blog",
      url: "https://n2th3.org",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
      config: { upcomingOnly: true },
      kennelCodes: ["n2th3"],
    },
    // --- N2TH3 (STATIC_SCHEDULE — recurring slot for advance visibility) ---
    staticScheduleSource({
      name: "N2TH3 Static Schedule",
      url: "https://n2th3.org",
      kennelTag: "n2th3",
      rrule: "FREQ=WEEKLY;BYDAY=WE",
      // 19:30 per n2th3.org About ("Runs start at 7:30pm"); see #1732 +
      // prisma/migrations/20260529120000_fix_profile_round_14 which converges the
      // existing ScheduleRule + future Event rows so events match the 7:30 PM profile.
      startTime: "19:30",
      defaultTitle: "N2TH3 Weekly Run",
      defaultLocation: "Hong Kong New Territories",
      defaultDescription: "Weekly Wednesday evening trail in Hong Kong's Northern New Territories. Trail location, hare, and on-on details are posted ~1 day before each run at https://n2th3.org/.",
    }),
    // --- RS2H3 (Google Sheets) ---
    {
      name: "RS2H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/1ActKq1DoLoUA2WfUM7Q4JF3SASG7SEG-lGjy4byIf_Q",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        sheetId: "1ActKq1DoLoUA2WfUM7Q4JF3SASG7SEG-lGjy4byIf_Q",
        gid: 425141890,
        // #2191: layout is Date(0) Run#(1) Hare(2) Headline(3). The Headline is the
        // event's run name, so map it to `title` (was mapped to `description`, which
        // left the generic "RS2H3 Trail #N" default winning). Blank headline → title
        // undefined → merge synthesizes the default. RS2H3 is single-source, so the
        // sheet title surfaces directly (no GCal to out-trust it).
        columns: { date: 0, runNumber: 1, hares: 2, title: 3 },
        kennelTagRules: { default: "rs2h3" },
        // #4362: a run leaves that tab a week ahead, when it becomes the first tab's "Next run".
        nextRunCell: true,
      },
      kennelCodes: ["rs2h3"],
    },
    // --- Wanchai H3 (Google Sheets) ---
    {
      name: "Wanchai H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/11XWd6UBa0bX176z6AvvnCiduhnlkFmvgzgmn57qOB2Q",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        sheetId: "11XWd6UBa0bX176z6AvvnCiduhnlkFmvgzgmn57qOB2Q",
        gid: 81026820,
        // onAfter (col 7) is the "Bash" venue: where the pack drinks after the run (#2446, #2711).
        columns: { runNumber: 2, date: 4, hares: 5, location: 6, description: 8, onAfter: 7 },
        columnHeaders: { onAfter: ["Bash"] },
        kennelTagRules: { default: "wanchai-h3" },
        startTimeRules: { default: "18:30" },
      },
      kennelCodes: ["wanchai-h3"],
    },
    // --- Sek Kong H3 (Google Sheets) ---
    {
      name: "Sek Kong H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/1x2bYuq0S68oBbxynEfuiXqdeyCX_GqJ6upudlqNLrvg",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        sheetId: "1x2bYuq0S68oBbxynEfuiXqdeyCX_GqJ6upudlqNLrvg",
        gid: 1625878211,
        columns: { runNumber: 0, date: 2, hares: 3, location: 4, description: 5 },
        kennelTagRules: { default: "sekkong-h3" },
      },
      kennelCodes: ["sekkong-h3"],
    },
    // --- LSW (HTML table scraper) ---
    {
      name: "LSW Hareline",
      url: "https://www.datadesignfactory.com/lsw/hareline.htm",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
      config: { upcomingOnly: true },
      kennelCodes: ["lsw-h3"],
    },
    // --- Ladies H4 (Wix browser-render via Table Master iframe) ---
    // The hareline lives inside a Wix "Table Master" widget at the
    // comp-jvuzl97c iframe — top-level page has zero <table> elements.
    // Adapter targets the iframe via NAS browser-render's frameUrl path
    // (same pattern as samuraihash2017 / newtokyohash). Live-verified
    // 18 upcoming events (#2864–#2881).
    {
      name: "Ladies H4 Hareline",
      url: "https://hkladiesh4.wixsite.com/hklh4/hareline",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      kennelCodes: ["lh4-hk"],
    },
    // --- Kowloon H3 (Google Sheets — published KH3Hareline) ---
    // Upgraded from STATIC_SCHEDULE: the club publishes a
    // Google Sheet with weekly run details (run #, hares, location, headline).
    // Layout: row 0/1 are notes, row 2 is the header, data rows expose
    //   col 0: blank/run-tag prefix (e.g. "LH13")
    //   col 1: Date (DD-MMM-YY)
    //   col 2: Run no.
    //   col 3: Hare1
    //   col 4: Hare2 (sometimes blank)
    //   col 5: Scribles (skipped — those are scribes, not hares)
    //   col 6: Headline (often blank, sometimes special-run titles)
    //   col 7: Location
    {
      name: "Kowloon H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/e/2PACX-1vRBZeDVCHJWXqLg4n1iL3RIbO2mPE4tZE5KSPe9lzSRUzE6smhcee9LNNT6I3usaKfnvjDRUNWST-OF/pub",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        sheetId: "e/2PACX-1vRBZeDVCHJWXqLg4n1iL3RIbO2mPE4tZE5KSPe9lzSRUzE6smhcee9LNNT6I3usaKfnvjDRUNWST-OF",
        csvUrl: "https://docs.google.com/spreadsheets/d/e/2PACX-1vRBZeDVCHJWXqLg4n1iL3RIbO2mPE4tZE5KSPe9lzSRUzE6smhcee9LNNT6I3usaKfnvjDRUNWST-OF/pub?output=csv&gid=1578340354",
        columns: {
          date: 1,
          runNumber: 2,
          hares: 3,
          extraHares: [4],
          location: 7,
          title: 6,
        },
        kennelTagRules: { default: "kowloon-h3" },
        startTimeRules: { default: "18:00" },
      },
      kennelCodes: ["kowloon-h3"],
    },
    // --- HKFH3 (STATIC_SCHEDULE) ---
    {
      name: "HKFH3 Static Schedule",
      // #1374: kennel is "Hong Kong Friday Hash" (HKFH3), not "Full House"; the
      // old hkfullhousehash handle 404s. Working FB group ("HK Friday Hash").
      url: "https://www.facebook.com/groups/197105523127/",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "hkfh3",
        // #1390: canonical nth-prefix BYDAY (was BYSETPOS=1, redundant).
        rrule: "FREQ=MONTHLY;BYDAY=1FR",
        startTime: "19:00",
        defaultTitle: "HKFH3 Monthly Run",
        defaultLocation: "Hong Kong",
        defaultDescription: "Monthly Friday evening trail. Check the HK Friday Hash Facebook group for run details and start location.",
      },
      kennelCodes: ["hkfh3"],
    },
    // --- Free China H3 (STATIC_SCHEDULE) ---
    {
      name: "Free China H3 Static Schedule",
      url: "https://www.facebook.com/groups/freechinah3",
      type: "STATIC_SCHEDULE" as const,
      // Off since 30 Dec 2026 (#3798): its only source can't be opened, so the kennel is listing-only.
      enabled: false,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "fch3-hk",
        // #1390: canonical nth-prefix BYDAY (was BYSETPOS=1, redundant).
        rrule: "FREQ=MONTHLY;BYDAY=1SA",
        startTime: "13:00",
        defaultTitle: "Free China H3 Monthly Run",
        defaultLocation: "Jaffe Rd & Fenwick St junction, Wan Chai, Hong Kong",
        defaultDescription: "Monthly Saturday afternoon trail. Founded 1994. Meet at Jaffe Rd & Fenwick St junction. Check Facebook for run details.",
      },
      kennelCodes: ["fch3-hk"],
    },
    // --- Hebe H3 (STATIC_SCHEDULE) ---
    {
      name: "Hebe H3 Static Schedule",
      // #1358: old hebehash Page handle 404s; real presence is the FB group.
      url: "https://www.facebook.com/groups/HebeH3",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "hebe-h3",
        // #static-only-audit: restore the 3rd-Saturday intent. The original config
        // was BYSETPOS=3 (3rd Sat); a parser bug ignored it and #1388/#1390
        // "canonicalized" to 1SA to match the buggy 1st-Sat emission (not because
        // 1st was verified). The china.hash.cn/hkmacao directory and the 2026 FB
        // Activity check both confirm a live monthly Saturday at 15:00, and 3rd-Sat
        // matches the original author intent.
        rrule: "FREQ=MONTHLY;BYDAY=3SA",
        startTime: "15:00",
        defaultTitle: "Hebe H3 Monthly Run",
        defaultLocation: "Sai Kung, Hong Kong",
        defaultDescription: "Monthly Saturday afternoon trail in the Sai Kung area. Founded 2019. Check Facebook for run details.",
      },
      kennelCodes: ["hebe-h3"],
    },

    // ── Thailand ──
    // --- BSSH3 (Meetup) ---
    {
      name: "BSSH3 Meetup",
      url: "https://www.meetup.com/bangkok-weekend-walk-run-adventure-group/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        groupUrlname: "bangkok-weekend-walk-run-adventure-group",
        kennelTag: "bssh3",
        // Forward-only fetch (HC getEvents / logged-out Meetup's ~10 past) — keep reconcile off past runs.
        upcomingOnly: true,
        // #3266: "The 28th Bangkok Weekend Trail Walk & Run (BSSH3)" — an ordinal, no "#".
        // "The 22th & 23rd" (one event, two runs) takes the first.
        titleRunNumberPatterns: [String.raw`^The\s+(\d{1,3})(?:st|nd|rd|th)\b`],
      },
      kennelCodes: ["bssh3"],
    },
    // --- BSSH3 (kennel website JSON: schedule ~8 months ahead, run locations) ---
    {
      name: "BSSH3 Website",
      url: "https://bangkoksaturdayhash.com/api/get_runs.php",
      type: "HTML_SCRAPER" as const,
      // Below "BSSH3 Meetup" (7): Meetup has the meeting point, this has the trail site (#3264).
      trustLevel: 6,
      scrapeFreq: "daily",
      // Not wider: the feed's run 8 (2025-03-26) is a typo for 2025-03-29 and would fork a duplicate.
      scrapeDays: 365,
      config: { upcomingOnly: true },
      kennelCodes: ["bssh3"],
    },
    // --- Cha-Am H3 (WordPress REST API — day-of detail when title carries date) ---
    // Posts announce upcoming biweekly Saturday runs but most titles only
    // contain "Run NNN: <event name>" with no date in title or body. The
    // adapter parses the ~20% of posts whose titles do carry dates (e.g.
    // "Songkran Outstation APR 10 & 11") and rejects the rest. Pair with
    // the STATIC_SCHEDULE source below so the recurring biweekly Saturday
    // slot still shows on the hareline.
    //
    // scrapeDays is intentionally < the historical 365 default (#2668 PR
    // review): the adapter always fetches a FIXED 20 most-recent posts
    // (fetchWordPressPosts(baseUrl, 20)), ignoring `options.days` entirely,
    // so its true ground-truth horizon is however far back those 20 posts
    // reach — NOT the configured scrapeDays. reconcile.ts uses the SAME
    // scrapeDays as its cancellation window (there's no adapter->reconcile
    // channel for "I only covered N days"), so a scrapeDays wider than what
    // was actually fetched risks false-cancelling a genuine event that's
    // still live on the site but fell outside the 20-post batch. Live
    // evidence 2026-08-14: only 2 of the 20 fetched posts had a parseable
    // date at all, and the older of the two (#529) was already dated
    // 2026-01-19 — ~207 days back. 150 stays safely under that observed
    // floor while still giving reconcile a meaningful window.
    {
      name: "Cha-Am H3 Website",
      url: "https://cah3.net",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      // The hareline page lists dated runs about eight months ahead (#4187).
      scrapeDays: 240,
      config: {},
      kennelCodes: ["cah3"],
    },
    // --- Cha-Am H3 (STATIC_SCHEDULE — biweekly recurring slot) ---
    // Retired Dec 2026 (#4186): the club moved a week in April 2026 (the Songkran
    // outstation), so every projected Saturday was the other club's week. The
    // website now lists dated runs eight months ahead and replaces this source
    // (replacedById set in the migration). anchorDate is run #553.
    {
      ...staticScheduleSource({
        name: "Cha-Am H3 Static Schedule",
        url: "https://cah3.net",
        kennelTag: "cah3",
        rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA",
        anchorDate: "2027-01-02",
        startTime: "16:00",
        defaultTitle: "Cha-Am H3 Biweekly Run",
        defaultLocation: "Hua Hin / Cha-Am, Thailand",
        defaultDescription: "Biweekly Saturday afternoon trail in the Hua Hin / Cha-Am area. Trail location, hare, and exact start time are posted at https://cah3.net/ ahead of each run.",
        extra: { trustLevel: 4 },
      }),
      enabled: false,
    },
    // --- Chiang Rai H3 (Blogger API) ---
    {
      name: "Chiang Rai H3 Blog",
      url: "https://chiangraihhh.blogspot.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {},
      kennelCodes: ["crh3"],
    },
    // --- Bangkok Harriettes (WordPress.com Public API) ---
    {
      name: "Bangkok Harriettes Blog",
      url: "https://bangkokharriettes.wordpress.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,},
      kennelCodes: ["bkk-harriettes"],
    },
    // --- Bangkok Monday Hash (static HTML hareline) ---
    {
      name: "Bangkok Monday H3 Hareline",
      url: "https://bangkokmondayhhh.com/FutureHares.html",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: { upcomingOnly: true },
      kennelCodes: ["bmh3-bkk"],
    },
    // --- Bangkok Thursday Hash (HashWebApp hareline + next-run API) ---
    {
      name: "Bangkok Thursday Hash",
      url: "https://bangkokhash.com/thursday/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: { subSite: "thursday", upcomingOnly: true }, // browser-rendered view is future-only (Nov 2026)
      kennelCodes: ["bth3", "bfmh3"],
    },
    // --- Bangkok Full Moon Hash (HashWebApp hareline + next-run API) ---
    {
      name: "Bangkok Full Moon Hash",
      url: "https://bangkokhash.com/fullmoon/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: { subSite: "fullmoon", upcomingOnly: true }, // browser-rendered view is future-only (Nov 2026)
      kennelCodes: ["bfmh3"],
    },
    // --- Siam Sunday Hash (HashWebApp hareline + next-run API) ---
    {
      name: "Siam Sunday Hash",
      url: "https://bangkokhash.com/siamsunday/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: { subSite: "siamsunday", upcomingOnly: true }, // browser-rendered view is future-only (Nov 2026)
      kennelCodes: ["s2h3"],
    },
    // --- Phuket HHH Shared Hareline ---
    {
      name: "Phuket HHH Hareline",
      url: "https://www.phuket-hhh.com/hareline.php",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true,},
      kennelCodes: ["phhh", "phuket-tinmen", "iron-pussy", "phuket-pooying"],
    },
    // --- Chiang Mai CH3 Hareline ---
    {
      name: "Chiang Mai CH3 Hareline",
      // chiangmaihhh.com/ch3-hareline/ redirects here since Dec 2026.
      url: "https://www.chiangmaih3.com/hareline.php?hid=2",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // The adapter fetches from the 1st of this month on, so past months'
      // runs drop out. Reconciler must skip past events. (#1263)
      config: { harelineKey: "ch3", upcomingOnly: true },
      kennelCodes: ["ch3-cm"],
    },
    // --- Chiang Mai CGH3 Hareline ---
    {
      name: "Chiang Mai CGH3 Hareline",
      url: "http://www.chiangmaihhh.com/cgh3-hareline/",
      type: "HTML_SCRAPER" as const,
      // Paused Dec 2026: the old page redirects to chiangmaih3.com, which has
      // no CGH3 hareline. Replaced by "Chiang Mai Hash Google Calendar"
      // (replacedById set in the migration).
      enabled: false,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true, harelineKey: "cgh3" },
      kennelCodes: ["cgh3"],
    },
    // --- Chiang Mai CH4 Hareline ---
    {
      name: "Chiang Mai CH4 Hareline",
      url: "http://www.chiangmaihhh.com/ch4-hareline/",
      type: "HTML_SCRAPER" as const,
      // Paused Dec 2026: the old page redirects to chiangmaih3.com, which has
      // no CH4 hareline (its CH4 menu links a finance spreadsheet). The
      // "Chiang Mai Hash Google Calendar" replaces it (replacedById set in the migration).
      enabled: false,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Per-month rolling hareline — see Chiang Mai CH3 above. (#1263)
      config: { harelineKey: "ch4", upcomingOnly: true },
      kennelCodes: ["ch4-cm"],
    },
    // --- Chiang Mai CSH3 Hareline ---
    {
      name: "Chiang Mai CSH3 Hareline",
      url: "https://www.chiangmaih3.com/hareline.php?hid=1",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Per-month rolling hareline — see Chiang Mai CH3 above. (#1263)
      config: { harelineKey: "csh3", upcomingOnly: true },
      kennelCodes: ["csh3"],
    },
    // --- Chiang Mai CBH3 Hareline ---
    {
      name: "Chiang Mai CBH3 Hareline",
      url: "https://www.chiangmaih3.com/hareline.php?hid=3",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true, harelineKey: "cbh3" },
      kennelCodes: ["cbh3-cm"],
    },
    // --- Chiang Mai Hash Google Calendar (CH4, CGH3, CDH3, CFMH3) ---
    {
      // The kennels' shared calendar, embedded on the chiangmaih3.com home page.
      // It replaces the CH4 and CGH3 harelines above, which the new site dropped.
      // CH3 and CSH3 have their own hareline sources; the calendar adds the venue to
      // those runs. CBH3 has a hareline too and isn't routed, so its entries are
      // dropped (strictKennelRouting).
      // Titles: "CH4 Run #1137 Hare:Wanksgiving", "CGH3 Run #266 - Cartoon",
      // "Thursday 5th Nov - CH4 Run # 1129 - Pussy Whisperer & Tequila Slammer".
      name: "Chiang Mai Hash Google Calendar",
      url: "chiangmaih3@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        kennelPatterns: [
          [String.raw`\bCH4\b`, "ch4-cm"],
          [String.raw`\bCGH3\b`, "cgh3"],
          [String.raw`\bCDH3\b`, "cdh3-cm"],
          [String.raw`\bCFMH3\b`, "cfmh3-cm"],
          // #4075, #4076: the venue and map link their hareline pages leave out.
          [String.raw`\bCSH3\b`, "csh3"],
          [String.raw`\bCH3\b`, "ch3-cm"],
        ],
        strictKennelRouting: true,
        timezone: "Asia/Bangkok",
        // "#18XX" / "# 16XX": runs pencilled in before they get a number.
        // "CH4 - NEW YEARS EVE - NO RUN" (all-day today, so dropped anyway).
        skipPatterns: [String.raw`#\s*\d*X{2,}\b`, String.raw`\bNO\s+RUN\b`],
        titleHarePattern: [
          String.raw`\bHares?\s*:\s*(\S.*)$`,
          // "- <hares>" after the run number, unless it names a theme instead.
          String.raw`\bRun\s*#\s*\d+\s*-\s*((?!.*\b(?:out\s*station|birthday|run|hash|crawl|party|christmas|new\s+year)\b)\S.*)$`,
          // CFMH3: "Run #12 Hare HRA", "Run #11 Wanksgiving and Thalidoskid".
          String.raw`\bRun\s*#\s*\d+\s+(?:Hares?\s+)?((?!.*\b(?:out\s*station|birthday|run|hash|crawl|party|christmas|new\s+year)\b)[A-Z].*)$`,
          // "CH3 # Run 1662 Dog Shit"
          String.raw`#\s*Run\s*\d+\s+((?!.*\b(?:birthday|run|hash|crawl|party|christmas)\b)[A-Z].*)$`,
        ],
        // The description repeats the hare ("Hare: Wanksgiving"): drop it from the title anyway.
        alwaysStripTitleHareSpan: true,
        // Keep only a theme ("ABB Birthday Run"); a bare "CH4 Run #1137" becomes
        // empty and merge writes "Chiang Mai Happy H3 Trail #1137".
        titleStripPatterns: [
          String.raw`^.*?\b(?:CH4|CGH3|CDH3|CFMH3|CSH3|CH3)\b\s*-?\s*(?:Run\s*#\s*\d+|#\s*Run\s*\d+)?\s*-?\s*`,
          String.raw`^Run\s*#\s*\d+\s*$`,
        ],
        // "CSH3 # Run 1846".
        summaryRunNumberPatterns: [String.raw`#\s*Run\s+(\d+)`],
        suppressICalUids: [
          // CSH3 on 17 Jan 2027 says #1850; the hareline has #1849 that day.
          "114h5d5jrmnosn6khq3jkqonjk@google.com",
          // Imported copies with a midnight start.
          "2026-10-19-28@chiangmaihhh-export", "2026-10-24-31@chiangmaihhh-export",
          // The hare's name is cut short in the title.
          "tok6fpflbt7etsc0qnn1tqlvmo@google.com",
        ],
        // The description's first line is a date ("Thursday 24th Dec"), not a title.
        summaryIsCanonicalTitle: true,
        // #3858: "Location - near Pong Horse Park" and a pasted map link. #3863: "There is no run fee".
        locationPatterns: [
          String.raw`^Location\s?[-,:]\s*([^\n]+)`,
        ],
        costPatterns: [
          String.raw`\b(no run fee)\b`,
        ],
        descriptionMapLink: true,
      },
      kennelCodes: ["ch4-cm", "cgh3", "cdh3-cm", "cfmh3-cm", "csh3", "ch3-cm"],
    },
    // --- Pattaya H3 Hareline ---
    {
      name: "Pattaya H3 Hareline",
      url: "https://www.pattayah3.com/PH3/php/HareLine/HareLine.php",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Hareline shows only future runs — past trails are not retained on the
      // page. Reconciler must skip past events. (#1263)
      config: { upcomingOnly: true },
      kennelCodes: ["pattaya-h3"],
    },
    // --- Bangkok H3 (Wix home page + /future-events, #3240) ---
    // Wix server-renders the run text, so a plain fetch reads it (browser
    // render is the adapter's fallback). The home page shows only the next
    // one or two runs, so reconcile must leave aged-off runs alone.
    {
      name: "Bangkok H3 Website",
      url: "https://www.bangkokhhh.org",
      type: "HTML_SCRAPER" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: { upcomingOnly: true },
      kennelCodes: ["bkk-h3"],
    },
    // --- Bangkok Bikers (Rails: upcoming + yearly archive cards, #3240) ---
    // Each weekend's ride days come from its detail page; the archive goes
    // back to 1992, read only as far as the window reaches. A past weekend
    // whose detail page fails to parse is only a parse error, so reconcile
    // must not cancel it.
    {
      name: "Bangkok Bikers Website",
      url: "https://www.bangkokbikehash.org",
      type: "HTML_SCRAPER" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Pages rarely state the ride-off; it is 12:30 "as always" (#3391).
      config: { upcomingOnly: true, defaultStartTime: "12:30" },
      kennelCodes: ["bhhb"],
    },

    // ── Philippines ──
    // --- Manila H3 (Google Sites SSR home page — NEW ManilaH3Adapter) ---
    // Bespoke joke-laden Google Site that renders only the current Monday run
    // (no archive, no pagination). upcomingOnly protects reconcile as the run
    // ages off; the adapter fails loud on parse drift.
    {
      name: "Manila H3 Website",
      url: "https://sites.google.com/site/manilah3/manila-hash-house-harriers",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["mh3-ph"],
    },
    // Cebu H3 — Jetpack "Upcoming Events" widget on cebuhash.wordpress.com
    // (bespoke CebuHashAdapter; "Hash #N" items only). Rolling window → upcomingOnly.
    {
      name: "Cebu H3 Upcoming Events Widget",
      url: "https://cebuhash.wordpress.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["cebu-h3"],
    },
    // Subic Bay H3 — Blogspot read through the Blogger API (bespoke
    // SubicBayHashAdapter: newest "Hareline" table row per run + "Run N" recap
    // enrichment). Rows age out of newer Hareline posts → upcomingOnly. Archive
    // back to #1622 (Oct 2024) via scripts/backfill-sbh3-ph-history.ts.
    {
      name: "Subic Bay H3 Blogger Hareline",
      url: "https://subicbayhash.blogspot.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 120,
      config: { upcomingOnly: true },
      kennelCodes: ["sbh3-ph"],
    },
    // Puerto Galera H3 — bespoke PuertoGaleraHashAdapter: upcoming-runs.html
    // accordion + recent rows of the Run List JSON (assets/php/runList.php).
    // Runs age off the upcoming page → upcomingOnly. Archive back to #940
    // (Aug 2008) via scripts/backfill-pgh3-history.ts.
    {
      name: "Puerto Galera H3 Upcoming Runs",
      url: "https://www.pgh3.org/upcoming-runs.html",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["pgh3"],
    },

    // Seoul H3 — seoulhash.com renders one current run on index.php (no
    // pagination); archive.php carries deep history (backfilled separately).
    // upcomingOnly protects reconcile as the run ages off; the adapter fails
    // loud on parse drift.
    {
      name: "Seoul H3 Website",
      url: "https://seoulhash.com/index.php",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["sh3-kr"],
    },

    // ── Nepal ──
    // --- Himalayan H3 (himalayanhash.run TablePress "Receding Hareline" — NEW
    // HimalayanHashAdapter) --- WordPress 6.5.8 SSR home page renders a rolling
    // 3-row table (current + next ~2) plus a single featured-run detail block
    // (Google Map link + venue coords + directions). No archive/pagination.
    // upcomingOnly protects reconcile as runs age off; the adapter fails loud on
    // parse drift.
    {
      name: "Himalayan H3 Website",
      url: "https://himalayanhash.run/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["himalayan-h3"],
    },

    // ── Cambodia (first 🇰🇭 kennel) ──

    // Phnom Penh H3 (p2h3.com — NEW PhnomPenhH3Adapter) --- Grav CMS SSR home
    // page renders two pipe-tables ("This week's Hash" + "Upcoming Hashes", the
    // next ~6 runs) plus per-run /news/<n> detail pages (venue + Maps + distances
    // + departure time), merged by run number. Shallow archive (no pagination).
    // upcomingOnly protects reconcile as the forward feed ages off; the adapter
    // fails loud on zero rows + per-run parse drift.
    {
      name: "Phnom Penh H3 Website",
      url: "https://www.p2h3.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["phnom-penh-h3"],
    },
    // Laos — VH3 + VBH3 + Vientiane Bike Hash, one current run per hashlaos.com
    // WordPress page (read via WP REST by the bespoke LaosHashAdapter). Pages are
    // overwritten weekly → upcomingOnly.
    {
      name: "Laos HHH Website (hashlaos.com)",
      url: "https://hashlaos.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["vh3-la", "vbh3-la", "vbikeh3-la"],
    },

    // ── Vietnam (first 🇻🇳 kennel) ──

    // Saigon H3 (saigonhashers.com — NEW SaigonH3Adapter) --- bespoke SSR site
    // whose "Receding Hairline" (/hareline) renders a markdown pipe-table of all
    // ~24 forward runs (numbers | Date(ISO) | Name/Occasion | Hares | A-Site |
    // On-On). ISO year-bearing dates (no inference); run-type "Bus Trip/City Run"
    // titles dropped to the synthesized default; "Hares Needed!" placeholder
    // cleared. scrapeDays 365 since the feed reaches ~5 months ahead. upcomingOnly
    // protects reconcile as the hareline recedes; the adapter fails loud on zero
    // rows + per-run parse drift.
    {
      name: "Saigon H3 Website",
      url: "https://saigonhashers.com/hareline",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: { upcomingOnly: true },
      kennelCodes: ["saigon-h3"],
    },

    // Hanoi H3 (hanoih3.com — NEW HanoiH3Adapter) --- WordPress.com club home page
    // that SSRs a single hand-maintained "Upcoming runs" block (current run only:
    // run #NNNN heading + 📌 Location / 📍 pickups / 🐇 Hares paragraphs). Parsing
    // is scoped to the Upcoming-runs column (a stray "No. 1763" gallery caption
    // lives in the slideshow column). Year-bearing irregular date → normalize-then-
    // chrono, no inference; run-type "(A-B Run)" dropped to the synthesized default.
    // upcomingOnly protects reconcile as the committee overwrites the block weekly;
    // the adapter fails loud on a missing heading / unparseable date.
    {
      name: "Hanoi H3 Website",
      url: "https://hanoih3.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["hanoi-h3"],
    },

    // ── Nevada + Utah (US gap fill) ──

    // Las Vegas H3 — Tribe Events Calendar REST API at lvh3.org
    // Covers LVH3 + ASS H3 via WordPress category routing.
    // `sharedCalendarCategory: "lvhhh"` marks LVHHH as a co-tag that's also
    // applied to cross-kennel events (Rat Pack #27, joint Green Mess). The
    // adapter routes to `lv-h3` only when no other configured kennel pattern
    // and none of `otherKennelCategories` are present (issue #1479).
    {
      name: "Las Vegas H3 Events",
      url: "https://lvh3.org",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        kennelPatterns: [["lvhhh", "lv-h3"], ["assh3", "ass-h3"]],
        sharedCalendarCategory: "lvhhh",
        otherKennelCategories: ["rphhh", "bashhh", "lvrdr"],
        defaultKennelTag: null,
      },
      kennelCodes: ["lv-h3", "ass-h3"],
    },

    // Reno H3 — Google Calendar
    {
      name: "Reno H3 Calendar",
      url: "renoh3misman@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        defaultKennelTag: "reno-h3",
      },
      kennelCodes: ["reno-h3"],
    },

    // Whoreman H3 (SLC umbrella) — Google Calendar covers 4 Utah kennels
    {
      name: "Whoreman H3 Calendar",
      url: "4c78e8fc64a9536fa1f839765faf0eb6169e19aaa485fa40cb423795ebdfe7cb@group.calendar.google.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      // #1600: LDS H3 #579-#627 (Feb-Jul 2024) sit ~22 months back, outside
      // the 365d window. Widened to 1500 to recover those events plus extra
      // history for wasatch-h3 / slosh-h3 / slut-h3 (4 kennels share calendar).
      scrapeDays: 1500,
      config: {
        kennelPatterns: [
          ["^wasatch", "wasatch-h3"],
          ["^LDS", "lds-h3"],
          ["^SLOSH", "slosh-h3"],
          // Match both "SL, UT" and escaped "SL\\, UT" from Google Calendar
          ["^SL[,\\\\]+\\s*UT", "slut-h3"],
          // Whoreman umbrella events (campouts, RDRs, specials). Unanchored so
          // mid-title mentions ("… a Whoreman Campout", "CC Celebration Of Life
          // WH3 #1096") route explicitly rather than falling to the default.
          [String.raw`\bWH3\b`, "wasatch-h3"],
          ["[Ww]horeman", "wasatch-h3"],
        ],
        // #2461: Whoreman is the SLC umbrella hosted by Wasatch H3. Community
        // specials on this calendar (campouts, dress runs, Missionary Position
        // Bashes, "easter trail", "World Peace Through Beer") match no kennel
        // prefix; with a null default each leaked as its own UNMATCHED_TAG.
        // Route unmatched events to the host kennel instead.
        defaultKennelTag: "wasatch-h3",
        // #796: Wasatch titles arrive as bare "wasatch #1144" — substitute a
        // readable trail name when the adapter matches the kennel-code-only
        // pattern. Per-kennel keys so lds/slosh/slut keep pattern routing.
        defaultTitles: {
          "wasatch-h3": "Wasatch H3 Trail",
        },
        // #3710: "Trail Type:", "Dog friendly:", "On After:" description lines.
        readTemplateFields: true,
      },
      kennelCodes: ["wasatch-h3", "lds-h3", "slosh-h3", "slut-h3"],
    },
    // ────────────────────────────────────────────────────────────────────
    // FACEBOOK_HOSTED_EVENTS scaling targets (PR #1294 audit, PR #1309 backfill)
    //
    // Every Page-shape facebookUrl in our seed that returned ≥1 event on
    // the audit's `/upcoming_hosted_events` OR `/past_hosted_events` tab
    // gets a FACEBOOK_HOSTED_EVENTS source row here. These are required
    // before `scripts/import-fb-historical-backfill.ts` can run — the
    // script fail-louds without them.
    //
    // GSH3 (Grand Strand H3) is intentionally NOT in this block — it
    // already has its own row up in the South Carolina region, kept as
    // the canary kennel from PR #1292.
    //
    // Multi-kennel Pages (Berlin H3 + Berlin Full Moon share
    // BerlinHashHouseHarriers; four Chiang Mai kennels share one Page)
    // emit ONE source with `kennelCodes` listing every linked kennel.
    // The backfill script's `loadSourceLookup` walks SourceKennel links
    // (not just config.kennelTag) so all kennels resolve cleanly.
    //
    // ────────────────────────────────────────────────────────────────────

    // Tier 1 — Pages with upcoming events at audit time
    {
      name: "Hollyweird H6 Facebook Hosted Events",
      url: "https://www.facebook.com/HollyweirdH6/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "h6",
        pageHandle: "HollyweirdH6",
        timezone: "America/New_York",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
        // #2158: the Page prefixes every event name with its full kennel name
        // and appends a redundant trailing run marker ("~ aka: H6#311" in the
        // current form; bare "~ H6#308" / "~ H6 #308" in older captures). Strip
        // both from the stored title — the run number is still parsed from the
        // pre-strip name, so the trailing strip never costs the runNumber.
        titleStripPatterns: [
          String.raw`^Hollyweird Hash House Harriers,?\s*`,
          String.raw`\s*~\s*(?:aka:\s*)?H6\s*#\s*\d+\b.*$`,
        ],
        // #4018: "On-After: Drink & Food @ the party", "🏁 A to A Trail", "Trail will be A-B ending near …".
        onAfterPatterns: [String.raw`^On-After:[ \t]*(.*)$`],
        trailTypePatterns: [String.raw`^🏁[ \t]*(A to [A-Z])\b`, String.raw`\bTrail(?::| will be) (A-[A-Z])\b`],
      },
      kennelCodes: ["h6"],
    },
    {
      name: "Memphis H3 Facebook Hosted Events",
      url: "https://www.facebook.com/MemphisH3/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "mh3-tn",
        pageHandle: "MemphisH3",
        timezone: "America/Chicago",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
        // #1996: the Memphis FB page hosts sister-kennel GyNO H3 events. Route
        // them to `gynoh3` (they dedup against GyNO's own GCal source by
        // kennel+date in the merge pipeline) and everything else to `mh3-tn`.
        // Replaces the #1954 silentlySkipPatterns drop-it workaround. Mirrors
        // the Memphis GCal config's kennelPatterns.
        kennelPatterns: [
          [String.raw`\bGyNO\b`, "gynoh3"],
          [String.raw`^MH3\b|Memphis`, "mh3-tn"],
        ],
        defaultKennelTag: "mh3-tn",
        // #4078: Memphis numbers its runs "MH3 Trail 1405" / "(MH3 Trail 1404)", without a "#".
        // #4129: GyNO's "Trail 12" too. A number the Page gives to two runs ("Trail 16") is read for neither.
        titleRunNumberPatterns: [
          String.raw`(?:MH3 |\()Trail (\d{4})\b`,
          String.raw`\bGyNO\b.*\bTrail (\d{1,3})\b`,
        ],
      },
      kennelCodes: ["mh3-tn", "gynoh3"],
    },
    {
      name: "SOH4 Facebook Hosted Events",
      url: "https://www.facebook.com/soh4onon/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      // Disabled 2026-11-06 (WS4 E2): soft-blocked by FB since 2026-07; the SOH4 Website source covers soh4.
      enabled: false,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "soh4",
        pageHandle: "soh4onon",
        timezone: "America/New_York",
        // #1939/#2556: FB serves a datacenter-IP checkpoint wall to this Page from
        // Vercel — fetch via residential proxy first (skips the wasted direct hit).
        useResidentialProxy: true,
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["soh4"],
    },
    {
      name: "PCH3 Facebook Hosted Events",
      url: "https://www.facebook.com/PCH3FL/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "pch3",
        pageHandle: "PCH3FL",
        timezone: "America/Chicago",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["pch3"],
    },
    {
      name: "Dayton H4 Facebook Hosted Events",
      url: "https://www.facebook.com/DaytonHash/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "dh4",
        pageHandle: "DaytonHash",
        timezone: "America/New_York",
        // #1939/#2559: FB serves a datacenter-IP checkpoint wall to this Page from
        // Vercel — fetch via residential proxy first (skips the wasted direct hit).
        useResidentialProxy: true,
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["dh4"],
    },
    // Tier 2 — Pages with past events only at audit time (re-audit candidates)
    {
      name: "Adelaide H3 Facebook Hosted Events",
      url: "https://www.facebook.com/adelaidehash/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "ah3-au",
        pageHandle: "adelaidehash",
        timezone: "Australia/Adelaide",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["ah3-au"],
    },
    {
      name: "Aloha H3 Facebook Hosted Events",
      url: "https://www.facebook.com/AlohaH3/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "ah3-hi",
        pageHandle: "AlohaH3",
        timezone: "Pacific/Honolulu",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["ah3-hi"],
    },
    {
      name: "AUGH3 Facebook Hosted Events",
      url: "https://www.facebook.com/augustaundergroundH3/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "augh3",
        pageHandle: "augustaundergroundH3",
        timezone: "America/New_York",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["augh3"],
    },
    {
      // Berlin H3 + Berlin Full Moon share one FB Page. The cron adapter
      // emits events tagged with `kennelTag: "berlinh3"` (single primary).
      // Listing `bh3fm` in `kennelCodes` records the relationship in the
      // SourceKennel link table — useful for documentation and ready for
      // when the FB adapter gains `kennelPatterns` routing — but events
      // ARE NOT currently attributed to `bh3fm` by cron or by the
      // backfill script. Avoiding that attribution today keeps the
      // backfill behaviorally symmetric with cron (Gemini finding on
      // PR #1310). When kennelPatterns lands, the SourceKennel link is
      // already in place and a re-run of both will start writing
      // bh3fm-attributed events automatically.
      name: "Berlin H3 Facebook Hosted Events",
      url: "https://www.facebook.com/BerlinHashHouseHarriers/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "berlinh3",
        pageHandle: "BerlinHashHouseHarriers",
        timezone: "Europe/Berlin",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["berlinh3", "bh3fm"],
    },
    {
      name: "Burlington H3 Facebook Hosted Events",
      url: "https://www.facebook.com/BurlingtonH3/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "burlyh3",
        pageHandle: "BurlingtonH3",
        timezone: "America/New_York",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["burlyh3"],
    },
    {
      name: "Cape Fear H3 Facebook Hosted Events",
      url: "https://www.facebook.com/CapeFearH3/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "cfh3",
        pageHandle: "CapeFearH3",
        timezone: "America/New_York",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["cfh3"],
    },
    {
      // Four Chiang Mai kennels share one chiangmaihashhouseharriershhh
      // Page. As with Berlin H3 above: the SourceKennel link table
      // records the relationship for all four kennels, but cron + backfill
      // currently attribute events only to the primary `ch3-cm` until the
      // FB adapter gains `kennelPatterns` routing.
      name: "Chiang Mai Hash Facebook Hosted Events",
      url: "https://www.facebook.com/chiangmaihashhouseharriershhh/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "ch3-cm",
        pageHandle: "chiangmaihashhouseharriershhh",
        timezone: "Asia/Bangkok",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["ch3-cm", "ch4-cm", "csh3", "cbh3-cm"],
    },
    {
      name: "Charm City H3 Facebook Hosted Events",
      url: "https://www.facebook.com/CharmCityH3/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "cch3",
        pageHandle: "CharmCityH3",
        timezone: "America/New_York",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["cch3"],
    },
    {
      name: "Charleston Heretics Facebook Hosted Events",
      url: "https://www.facebook.com/charlestonheretics/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "chh3",
        pageHandle: "charlestonheretics",
        timezone: "America/New_York",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["chh3"],
    },
    {
      name: "Cleveland H4 Facebook Hosted Events",
      url: "https://www.facebook.com/clevelandhash/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "cleh4",
        pageHandle: "clevelandhash",
        timezone: "America/New_York",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["cleh4"],
    },
    {
      name: "ECH3 Facebook Hosted Events",
      url: "https://www.facebook.com/FWBAreaHHH/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "ech3-fl",
        pageHandle: "FWBAreaHHH",
        timezone: "America/Chicago",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["ech3-fl"],
    },
    {
      name: "Foothill H3 Facebook Hosted Events",
      url: "https://www.facebook.com/FoothillH3/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "fth3",
        pageHandle: "FoothillH3",
        timezone: "America/Los_Angeles",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["fth3"],
    },
    {
      name: "HK H3 Facebook Hosted Events",
      url: "https://www.facebook.com/h4hongkonghash/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "hkh3",
        pageHandle: "h4hongkonghash",
        timezone: "Asia/Hong_Kong",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["hkh3"],
    },
    {
      name: "Licking Valley H3 Facebook Hosted Events",
      url: "https://www.facebook.com/Licking-Valley-Hash-House-Harriers-841860922532429/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "lvh3-cin",
        pageHandle: "Licking-Valley-Hash-House-Harriers-841860922532429",
        timezone: "America/New_York",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["lvh3-cin"],
    },
    {
      name: "Madison H3 Facebook Hosted Events",
      url: "https://www.facebook.com/madisonHHH/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "madisonh3",
        pageHandle: "madisonHHH",
        timezone: "America/Chicago",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["madisonh3"],
    },
    {
      name: "MiHi-HuHa Facebook Hosted Events",
      url: "https://www.facebook.com/MileHighH3/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      // FB page exposes zero events; kennel's About text directs users to
      // coloradoh3.com + private FB group. GCal is the canonical feed. (#1391)
      enabled: false,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "mihi-huha",
        pageHandle: "MileHighH3",
        timezone: "America/Denver",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["mihi-huha"],
    },
    {
      name: "MoA2H3 Facebook Hosted Events",
      url: "https://www.facebook.com/MOA2H3/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "moa2h3",
        pageHandle: "MOA2H3",
        timezone: "America/Detroit",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["moa2h3"],
    },
    {
      name: "Narwhal H3 Facebook Hosted Events",
      url: "https://www.facebook.com/HashNarwhal/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      // FB Page shows "No events to show" and an admin post announcing
      // departure from Meetup. Kennel does not use FB Hosted Events. (#1500)
      enabled: false,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "narwhal-h3",
        pageHandle: "HashNarwhal",
        timezone: "America/New_York",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["narwhal-h3"],
    },
    {
      // Norfolk H3 lives in Norfolk, UK — disambiguate from Norfolk, VA.
      name: "Norfolk H3 Facebook Hosted Events",
      url: "https://www.facebook.com/NorfolkH3/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "norfolkh3",
        pageHandle: "NorfolkH3",
        timezone: "Europe/London",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["norfolkh3"],
    },
    {
      name: "RH3 Columbus Facebook Hosted Events",
      url: "https://www.facebook.com/rh3columbus/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      // FB Page shows "No events to show". Kennel does not use FB Hosted
      // Events; their canonical site is renegadeh3.com — follow-up to
      // onboard an HTML_SCRAPER source for it. (#1499)
      enabled: false,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "renh3",
        pageHandle: "rh3columbus",
        timezone: "America/New_York",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["renh3"],
    },
    {
      name: "Survivor H3 Facebook Hosted Events",
      url: "https://www.facebook.com/SurvivorH3/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      // Disabled 2026-11-06 (WS4 E2): soft-blocked by FB since 2026-07 and never produced an event. Survivor's runs come from Gulf Coast's calendar.
      enabled: false,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "survivor-h3",
        pageHandle: "SurvivorH3",
        timezone: "America/Chicago",
        // #1939: checkpoint-blocked from datacenter IPs — fetch via residential proxy first.
        useResidentialProxy: true,
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["survivor-h3"],
    },
    {
      name: "Sir Walters H3 Facebook Hosted Events",
      url: "https://www.facebook.com/sirwaltersh3/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      // FB Page shows "No events to show". SWH3 announces runs via posts on
      // their WordPress blog (already wired as the swh3.wordpress.com source
      // above) rather than Hosted Events. (#1496)
      enabled: false,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "swh3",
        pageHandle: "sirwaltersh3",
        timezone: "America/New_York",
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["swh3"],
    },
    {
      name: "Von Tramp H3 Facebook Hosted Events",
      url: "https://www.facebook.com/vontramph3/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      // Disabled 2026-11-06 (WS4 E2): soft-blocked by FB since 2026-09; the Von Tramp Squarespace source covers vth3.
      enabled: false,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "vth3",
        pageHandle: "vontramph3",
        timezone: "America/New_York",
        // #1939: checkpoint-blocked from datacenter IPs — fetch via residential proxy first.
        useResidentialProxy: true,
        upcomingOnly: true,
        includePastEvents: true, // #1940: backfill rich title/venue from /past_hosted_events (reconcile-safe under upcomingOnly)
      },
      kennelCodes: ["vth3"],
    },
    // ── New Zealand (Phase 1) ──
    // Garden City + Christchurch: shared Miteri-theme adapter on the WordPress
    // homepage hareline section. Christchurch's hareline is currently empty so
    // the STATIC_SCHEDULE row below provides the weekly Monday baseline.
    {
      name: "Garden City H3 Website",
      url: "https://gardencityhash.co.nz/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true, kennelTag: "garden-city-h3" },
      kennelCodes: ["garden-city-h3"],
    },
    // CHH3 publishes a populated "Receding Hareline (Upcumming Runs)" <table>
    // on the homepage (Run # / Date / Hare / Address columns) — the single
    // table on the page, so a flat GenericHtmlAdapter config (no bespoke code,
    // no registry change) ingests real run numbers + hare names for the next
    // ~5 weeks. The current-run free-text <p> block above it (full street
    // address + exact time) and the /events/ camp <ul>/<li> are intentionally
    // out of scope (free-text parse would be flaky; #1533). The STATIC weekly
    // Monday baseline below is RETAINED as the far-future fallback for weeks
    // the hareline hasn't reached yet (mirrors the RIH3 STATIC+HTML pattern).
    {
      name: "Christchurch H3 Website Hareline",
      url: "https://christchurchhash.net.nz/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6, // > STATIC's 4 → real run#/hare enrich the canonical
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        containerSelector: "table", // exactly one table on the page
        rowSelector: "tr",
        columns: {
          runNumber: "td:nth-child(1)",
          date: "td:nth-child(2)",
          hares: "td:nth-child(3)",
          location: "td:nth-child(4)",
        },
        defaultKennelTag: "christchurch-h3",
        dateLocale: "en-GB", // DD/MM (e.g. "15/06") → resolves to current year
        // NO forwardDate: this is a short (~5-week) rolling hareline. With
        // forwardDate, once a listed row's date passes, a stale (un-updated)
        // site would roll it ~11 months forward into next year — a perpetual
        // phantom future event upcomingOnly can't suppress (it gates
        // cancellation, not insertion). Without it, passed rows resolve to a
        // current-year past date and are dropped by maxPastDays/upcomingOnly.
        // The STATIC schedule below is the year-boundary fallback, so the only
        // cost is a few real January rows showing as STATIC placeholders for
        // ~3 weeks each December. Mirrors the Glasgow H3 generic config.
        maxPastDays: 7, // bound passed rows at the adapter layer (defense-in-depth)
        // Bound the future side too: the hareline only runs ~5-8 weeks out, so
        // anything beyond 70 days is a stale-source artifact (e.g. last year's
        // December table still served in June, which year-less parsing resolves
        // to this December) — drop it before it becomes a phantom run (#1533).
        maxFutureDays: 70,
        defaultStartTime: "18:30",
        // "^Winter Camp" is start-anchored so it catches the camp label and its
        // "Winter Camp 2026" variants without nuking a venue that merely
        // contains the words mid-string. "^TBA$" is fully anchored.
        locationOmitIfMatches: ["^TBA$", "^Winter Camp"],
        upcomingOnly: true, // receding hareline is future-only → no false reconcile cancels
      },
      kennelCodes: ["christchurch-h3"],
    },
    staticScheduleSource({
      name: "Christchurch H3 Static Schedule",
      url: "https://christchurchhash.net.nz/",
      kennelTag: "christchurch-h3",
      rrule: "FREQ=WEEKLY;BYDAY=MO",
      startTime: "18:30",
      defaultTitle: "Christchurch H3 Weekly Run",
      defaultLocation: "Christchurch, NZ",
      defaultDescription: "Weekly Monday evening trail in the Canterbury region. $7 hash cash includes food. Run details posted at https://christchurchhash.net.nz/.",
      extra: { trustLevel: 4 },
    }),
    // Hibiscus Coast: hareline lives on a published-to-web Google Sheet.
    // The /export?format=csv path returns a sign-in wall, but the published
    // /pub?output=csv variant works. Columns: 1=When ("May-18"), 2=Where,
    // 3=Who. Column 0 is a sequential row counter (1, 2, 3, ...) that
    // shifts when the kennel adds/removes rows — feeding it into
    // `runNumber` would re-fingerprint events on every sheet edit, so it's
    // omitted. Empty-date rows ("No run yet") are filtered upstream by
    // processRows(). 3 banner rows precede the column-header row.
    {
      name: "Hibiscus H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/1NcX991wiqvH0RmRzngaeFReeBKCTkJPxE1aoWIXYot8/pubhtml?gid=1&single=true",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        sheetId: "1NcX991wiqvH0RmRzngaeFReeBKCTkJPxE1aoWIXYot8",
        csvUrl: "https://docs.google.com/spreadsheets/d/1NcX991wiqvH0RmRzngaeFReeBKCTkJPxE1aoWIXYot8/pub?output=csv&gid=1&single=true",
        skipRows: 3,
        columns: { date: 1, location: 2, hares: 3 },
        kennelTagRules: { default: "hibiscus-h3" },
        startTimeRules: { default: "18:30" },
        // #1786 — holiday rows carry a real date but a "no run" note in the
        // Where column (e.g. "Kings B'day, no run , Yours"). These ingested as
        // phantom runs with a map + weather. Drop any row whose location says
        // "no run" (#1739). A venue is never literally "no run", so this is
        // false-positive-safe; `\b` + `\s+` won't match "Norun St".
        silentlySkipPatterns: [{ pattern: String.raw`\bno\s+run\b`, field: "location" }],
      },
      kennelCodes: ["hibiscus-h3"],
    },
    // Tokoroa H3: dual seasonal STATIC_SCHEDULE. NZ daylight savings runs
    // roughly Oct → early Apr, so Wed evenings cover Oct–Mar and Sun
    // afternoons cover Apr–Sep. FB page surfaced in description for users
    // to look up each week's start location.
    staticScheduleSource({
      name: "Tokoroa H3 Static Schedule (Summer Wednesdays)",
      url: "https://www.facebook.com/TokoroaHHH",
      kennelTag: "tokoroa-h3",
      rrule: "FREQ=WEEKLY;BYDAY=WE;BYMONTH=10,11,12,1,2,3",
      startTime: "18:00",
      defaultTitle: "Tokoroa H3 Weekly Run",
      defaultLocation: "Tokoroa, NZ",
      defaultDescription: "Daylight-savings schedule: Wednesday 6pm. Start location posted each week on https://www.facebook.com/TokoroaHHH/.",
    }),
    staticScheduleSource({
      name: "Tokoroa H3 Static Schedule (Winter Sundays)",
      url: "https://www.facebook.com/TokoroaHHH#winter-sun",
      kennelTag: "tokoroa-h3",
      rrule: "FREQ=WEEKLY;BYDAY=SU;BYMONTH=4,5,6,7,8,9",
      startTime: "16:00",
      defaultTitle: "Tokoroa H3 Weekly Run",
      defaultLocation: "Tokoroa, NZ",
      defaultDescription: "Winter schedule: Sunday 4pm. Start location posted each week on https://www.facebook.com/TokoroaHHH/.",
    }),
    // T3H3 (Wellington Thirsty Thursday Taniwha): 1st + 3rd Thursday.
    // #2374: the FB Events page shows runs on the 1st and 3rd Thursdays
    // (#538 Jul 16, #539 Aug 6, #540 Aug 20 … #545 Nov 5 2026), not the
    // "2nd Thursday monthly" the original rule assumed. RRULE BYDAY can't take
    // two ordinals, so split into two rules (Columbian H3 pattern). The FB
    // hosted-events source below supplies real titles/venues (trust 8).
    staticScheduleSource({
      name: "T3H3 Wellington Static Schedule",
      url: "https://www.facebook.com/ThirstyThursdayTaniwhaH3",
      kennelTag: "t3h3-nz",
      rrule: "FREQ=MONTHLY;BYDAY=1TH",
      startTime: "18:30",
      defaultTitle: "T3H3 Run",
      defaultLocation: "Wellington, NZ",
      defaultDescription: "1st and 3rd Thursday of every month, 6:30 PM. ~5km urban trails accessible by public transport. Check https://www.facebook.com/ThirstyThursdayTaniwhaH3 for each run's start location.",
    }),
    staticScheduleSource({
      name: "T3H3 Wellington Static Schedule (3rd Thursday)",
      url: "https://www.facebook.com/ThirstyThursdayTaniwhaH3#3rd-thursday",
      kennelTag: "t3h3-nz",
      rrule: "FREQ=MONTHLY;BYDAY=3TH",
      startTime: "18:30",
      defaultTitle: "T3H3 Run",
      defaultLocation: "Wellington, NZ",
      defaultDescription: "1st and 3rd Thursday of every month, 6:30 PM. ~5km urban trails accessible by public transport. Check https://www.facebook.com/ThirstyThursdayTaniwhaH3 for each run's start location.",
    }),
    {
      name: "T3H3 Wellington Facebook Hosted Events",
      url: "https://www.facebook.com/ThirstyThursdayTaniwhaH3/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "t3h3-nz",
        pageHandle: "ThirstyThursdayTaniwhaH3",
        timezone: "Pacific/Auckland",
        upcomingOnly: true,
        includePastEvents: true,
      },
      kennelCodes: ["t3h3-nz"],
    },
    // Auckland Hussies: Excel-exported static HTML run list.
    {
      name: "Auckland Hussies Run List",
      url: "https://aucklandhussies.co.nz/Run%20List.html",
      type: "HTML_SCRAPER" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true, kennelTag: "auckland-hussies" },
      kennelCodes: ["auckland-hussies"],
    },
    // Auckland H3: Rocketspark homepage, rolling "Upcoming Runs" Draft.js block.
    {
      name: "Auckland H3 Website",
      url: "http://www.aucklandhashhouseharriers.co.nz/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Rolling upcoming-runs list — events fall off once they pass, so the
      // reconciler must restrict its window to future dates (no false-CANCEL).
      config: { upcomingOnly: true },
      kennelCodes: ["ah3-nz"],
    },
    // ── New Zealand — sporty.co.nz CMS subsites (Wellington + Hamilton) ──
    // All three live behind Cloudflare Bot Fight Mode and are scraped via the
    // stealth-upgraded NAS browser-render service. Capital + Geriatrix expose
    // structured run rows; Mooloo is a freeform newsletter, so its HTML
    // scraper covers explicit "DD Mon YYYY RUN# NNNN ..." lines and a
    // STATIC_SCHEDULE row guarantees the biweekly Monday baseline when the
    // newsletter is silent.
    {
      name: "Capital H3 Website",
      url: "https://www.sporty.co.nz/capitalh3",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true, kennelTag: "capital-h3-nz" },
      kennelCodes: ["capital-h3-nz"],
    },
    {
      name: "Mooloo HHH UpCumming Runs",
      url: "https://www.sporty.co.nz/mooloohhh/UpCumming-Runs",
      type: "HTML_SCRAPER" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: { kennelTag: "mooloo-h3" },
      kennelCodes: ["mooloo-h3"],
    },
    staticScheduleSource({
      name: "Mooloo H3 Static Schedule",
      url: "https://www.sporty.co.nz/mooloohhh",
      kennelTag: "mooloo-h3",
      rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO",
      // RUN# 1886 = 2026-05-25 (Mon), verified live against
      // sporty.co.nz/mooloohhh/UpCumming-Runs. Anchors the biweekly parity
      // so the fallback schedule doesn't drift as the scrape window moves
      // (without an anchor, INTERVAL=2 derives from the current window
      // start and can flip to the wrong Monday series).
      anchorDate: "2026-05-25",
      startTime: "18:00",
      defaultTitle: "Mooloo H3 Run",
      defaultLocation: "Hamilton, NZ",
      defaultDescription: "Biweekly Monday trail at 6:00 PM. Specific start location and hare details posted at https://www.sporty.co.nz/mooloohhh/UpCumming-Runs.",
      extra: { trustLevel: 3 },
    }),
    {
      name: "Geriatrix H3 Receding Hareline",
      url: "https://www.sporty.co.nz/geriatrixhhh/Receding-Hareline/NewTab1",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        // Fetch drops past runs; reconcile must not cancel them (Nov 2026 sweep).
        upcomingOnly: true, kennelTag: "geriatrix-h3" },
      kennelCodes: ["geriatrix-h3"],
    },

    // ===== AFRICA =====
    // --- Nairobi, Kenya (first Africa kennel) ---
    {
      name: "ONH3 WordPress Trail Posts",
      url: "https://onh3.wordpress.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // This source carries deep history (per-post archive + the one-shot
      // scripts/backfill-onh3-history.ts insert). upcomingOnly restricts
      // reconciliation to future dates so past events are never false-cancelled
      // when they age off the blog's first page (reconcile.ts timeMin guard).
      config: { upcomingOnly: true },
      kennelCodes: ["onh3"],
    },
    {
      // Secondary feed: public "ONH3 Monday Runs, Social Events and Race Calendar".
      // Filtered to "Run NNN" titles so non-run socials (e.g. resource-centre
      // visits) don't leak into the hareline; runs are timed (17:45 EAT) so the
      // adapter's default all-day filter is fine. Complements the WP posts —
      // merge dedupes by kennel + date.
      name: "ONH3 Google Calendar",
      url: "onh3mismanagement@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "every_6h",
      scrapeDays: 365,
      config: {
        // ONH3's calendar titles runs inconsistently: "Run 1334 …", "ONH3 1328 …",
        // and bare "1324 …". Anchor on a leading 3-4 digit run number with an
        // optional "ONH3"/"Run" prefix so every run matches while non-run socials
        // ("Pia visit …", "Year 3 trip meeting") stay unmatched and drop out.
        // Single \s (not \s+) keeps it safe-regex2-clean — see kennel-patterns.ts.
        kennelPatterns: [[String.raw`^(?:ONH3\s)?(?:Run\s)?#?\d{3,4}\b`, "onh3"]],
        defaultKennelTag: null,
        // The calendar is a member's personal calendar too (appointments,
        // birthdays, school dates). Drop unmatched entries silently instead of
        // surfacing them as UNMATCHED_TAGS samples (Nov 2026 alert triage).
        strictKennelRouting: true,
      },
      kennelCodes: ["onh3"],
    },
    // ===== INDONESIA =====
    // --- Bali (first Indonesia kennel) ---
    {
      name: "Bali Hash 2 Website",
      url: "https://balihash2.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      // The adapter only emits the home page's ~12–22 most-recent posts (the
      // backfill owns the deep archive). upcomingOnly restricts reconciliation
      // to future dates so a past run that ages off the listing while still in
      // the 90-day window isn't false-CANCELLED — this is the sole source for
      // the kennel. Same guard as ONH3 above (reconcile.ts timeMin).
      config: { upcomingOnly: true },
      kennelCodes: ["bali-hash-2"],
    },
    // --- Bandung (BHHH2) — Harrier Central public API ---
    {
      name: "Bandung H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter (verified live via the HC adapter +
        // hashruns.org/api/global-runs 2026-06-25 — run #2309, weekly Fri 14:30).
        publicKennelId: "05907d91-8972-4447-8f33-fdf11f948a2e",
        defaultKennelTag: "bandung-h3",
        // BHHH2 names events "BHHH2 Run <N>: <venue>" (real names, kept verbatim).
        // defaultTitle synthesizes "Bandung H3 #N" only when an event name is
        // empty or a known placeholder appears (mirrors Taiwan H3 / Shanghai H3).
        defaultTitle: "Bandung H3",
        staleTitleAliases: ["Placeholder event for BHHH2"],
        // upcomingOnly:true — UNLIKE the no-backfill HC convention. The HC
        // getEvents API is future-only and this source owns a 56-run historical
        // backfill (scripts/backfill-bandung-h3-history.ts); without this guard
        // reconcile.ts would false-CANCEL those past runs as they age off the
        // 365-day window (timeMin guard — same contract as Asunción / nth3-tw).
        upcomingOnly: true,
      },
      kennelCodes: ["bandung-h3"],
    },
    // --- Hua Hin Full Moon (H2FMH3) — Harrier Central public API ---
    {
      name: "Hua Hin Full Moon H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter (verified live via the HC adapter +
        // hashruns.org/api/global-runs 2026-07-01 — run #45, monthly full-moon Sat 16:30).
        publicKennelId: "8f7cac29-e669-452d-8d19-218d9491567d",
        defaultKennelTag: "h2fmh3",
        // HC names events with real themes (e.g. "Hua Hin Full Moon 4th Anniversary run"),
        // kept verbatim. defaultTitle synthesizes "Hua Hin Full Moon H3 #N" only when an
        // event name is empty or a known placeholder appears (mirrors Bandung H3).
        defaultTitle: "Hua Hin Full Moon H3",
        staleTitleAliases: ["Placeholder event for H2FMH3"],
        // upcomingOnly:true — this source owns a one-shot historical backfill
        // (scripts/backfill-h2fmh3-history.ts). The HC getEvents API is future-only,
        // so without this guard reconcile.ts would false-CANCEL the aged past runs as
        // they age off the 365-day window (timeMin guard — same contract as Bandung).
        upcomingOnly: true,
      },
      kennelCodes: ["h2fmh3"],
    },
    // --- Pranburi (PSH3-TH) — Harrier Central public API (Hua Hin cluster) ---
    {
      name: "Pranburi H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter (verified live via the HC adapter +
        // hashruns.org/api/global-runs 2026-07-02 — #5 Sun 2026-06-07 16:30, monthly).
        publicKennelId: "e717ca00-fdc4-4e3f-a90d-7faab04adbe9",
        defaultKennelTag: "psh3-th",
        // HC names events "Pranburi hash #N" (kennel-name + run-number, inconsistent case),
        // kept verbatim. defaultTitle synthesizes "Pranburi H3 #N" only when an event name
        // is empty or a known placeholder appears (mirrors Bandung/h2fmh3).
        defaultTitle: "Pranburi H3",
        staleTitleAliases: ["Placeholder event for PSH3-TH"],
        // upcomingOnly:true — this source owns a one-shot historical backfill
        // (scripts/backfill-psh3-th-history.ts). The HC getEvents API is future-only,
        // so without this guard reconcile.ts would false-CANCEL the aged past runs as
        // they age off the 365-day window (timeMin guard — same contract as Bandung).
        upcomingOnly: true,
      },
      kennelCodes: ["psh3-th"],
    },
    // ─── HC config-only batch (10 kennels) — mirror Bandung/h2fmh3 ───
    // All carry upcomingOnly:true: the HC getEvents API is future-only, so without
    // it reconcile.ts false-CANCELs each kennel's past runs as they age off the
    // future feed (reconcile.ts timeMin guard). Every source owns a historical
    // backfill (scripts/backfill-<code>-history.ts). GUID is the stable filter.
    {
      name: "Brazil Nuts H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8, scrapeFreq: "daily", scrapeDays: 365,
      config: {
        publicKennelId: "10b3befa-4b38-49b5-b68b-95ad07d4b087",
        defaultKennelTag: "bnh3",
        defaultTitle: "Brazil Nuts H3",
        staleTitleAliases: ["Placeholder event for BNH3"],
        upcomingOnly: true,
      },
      kennelCodes: ["bnh3"],
    },
    {
      name: "Newcastle H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8, scrapeFreq: "daily", scrapeDays: 365,
      config: {
        publicKennelId: "f1266de7-9bdc-4cb7-95ca-4846fd7aa01c",
        defaultKennelTag: "newcastle-h3",
        defaultTitle: "Newcastle H3",
        // HC's placeholder string uses the short name "NH3", not the unique
        // short name "NH3-GB" (#2590) — keep both.
        staleTitleAliases: ["Placeholder event for NH3", "Placeholder event for NH3-GB"],
        upcomingOnly: true,
      },
      kennelCodes: ["newcastle-h3"],
    },
    {
      name: "Newcastle H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/1qnLx61q1rYYagsZuWoAToBYi3ENY0E6Wt2OnJEXeFj4/edit", // hareline.nhhh.co.uk redirects here
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 7, // below HC (8): the sheet fills NULLs, HC keeps winning conflicts
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        sheetId: "1qnLx61q1rYYagsZuWoAToBYi3ENY0E6Wt2OnJEXeFj4",
        // Tab names are not year-prefixed, so auto-discovery finds none → explicit names (gviz by name).
        // Add "The Hareline - 2027" once the kennel fills in real venues (it's a pre-filled template today).
        tabs: ["The Hareline - 2026"],
        // gviz CSV drops the blank rows above the header → skipRows 0. Col 3 is a stale second "Date": unmapped.
        columns: { runNumber: 0, date: 2, location: 4, address: 5, hares: 7, description: 8 },
        dayFirst: true, // "04/01/2026" = 4 Jan
        requireRunNumber: true,
        kennelTagRules: { default: "newcastle-h3" },
        // No time column. Weekly Wednesday 19:00; first-Sunday 11:30 (matches HC prod Sundays).
        // No default: weekend away runs (Fri/Sat) get no guessed time.
        startTimeRules: { byDayOfWeek: { Wed: "19:00", Sun: "11:30" } },
        // Reconcile only cancels future runs. A run listed by both HC and the sheet stays
        // CONFIRMED until both drop it: each source's RawEvent shields it from the other's reconcile.
        upcomingOnly: true,
      },
      kennelCodes: ["newcastle-h3"],
    },
    {
      name: "Wyre Forest HHH Website",
      url: "https://www.wyreforesthhh.org.uk/index.php",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6, // bespoke HTML scraper
      scrapeFreq: "daily",
      scrapeDays: 90,
      // The site answers HTTP 406 to datacenter fetches → residential proxy (owner-approved 2026-11-05).
      // Forward-only hareline; completed runs move to Page_on-back.php → upcomingOnly.
      config: { useResidentialProxy: true, upcomingOnly: true },
      kennelCodes: ["wfh3"],
    },
    {
      name: "Lune Valley H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8, scrapeFreq: "daily", scrapeDays: 365,
      config: {
        // GUID verified live 2026-07-05 via hashruns.org/api/global-runs —
        // upcoming #944 "LVH3 #944: Ings" 2026-07-12 11:00, Watermill Inn, Ings.
        publicKennelId: "400f5862-2279-416e-970f-96143165e924",
        defaultKennelTag: "lvh3-gb",
        // HC event names are shortcode-form ("LVH3 #944: Ings") kept verbatim;
        // defaultTitle synthesizes "Lune Valley H3 #N" only for empty/placeholder names.
        defaultTitle: "Lune Valley H3",
        staleTitleAliases: ["Placeholder event for LVH3"],
        // upcomingOnly:true — this source owns a deep historical backfill
        // (scripts/backfill-lvh3-gb-history.ts). The HC getEvents API is future-only,
        // so without this guard reconcile.ts would false-CANCEL the aged past runs.
        upcomingOnly: true,
      },
      kennelCodes: ["lvh3-gb"],
    },
    {
      name: "Aberdeen H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8, scrapeFreq: "daily", scrapeDays: 365,
      config: {
        publicKennelId: "79557c23-c531-4499-b5c2-36fe19af484c",
        defaultKennelTag: "aberdeen-h3",
        defaultTitle: "Aberdeen H3",
        // #2583: HC names are "AH3 Run 2244 - Brathens - Hares: Redstripe", repeating the run #,
        // venue and hares that already render in their own fields. Strip the run prefix and the
        // hares suffix; a remainder equal to the venue (or "TBA") falls back to "Aberdeen H3 #N",
        // while a real theme ("Burns Night Special") survives.
        titleStripPatterns: [String.raw`^AH3\s+Run\s+\d+[\s-]*`, String.raw`[\s-]*\bHares?:.*$`],
        staleTitleAliases: ["Placeholder event for AH3", "TBA"],
        upcomingOnly: true,
      },
      kennelCodes: ["aberdeen-h3"],
    },
    {
      name: "Plympton H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8, scrapeFreq: "daily", scrapeDays: 365,
      config: {
        publicKennelId: "901daedc-2ce5-47d8-9e63-e4c3cd9135da",
        defaultKennelTag: "plympton-h3",
        defaultTitle: "Plympton H3",
        staleTitleAliases: ["Placeholder event for PH3"],
        upcomingOnly: true,
      },
      kennelCodes: ["plympton-h3"],
    },
    {
      name: "Tamar Valley H3 Website",
      url: "https://www.tvh3.co.uk/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6, // bespoke HTML scraper
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true }, // homepage lists only the next run + ~5 forward rows
      kennelCodes: ["tamar-h3"],
    },
    {
      // #2594: the kennel's own public calendar (plymptonh3.org "Sunday diary" embed). It also
      // carries the sister Try it Thursdays ("TIT's …") runs, so both prefixes are routed and
      // everything else is dropped. Reaches back to 2022 (HC only to Apr 2024) and further
      // forward than HC. Live-verified 2026-11-05: 539 events (294 plympton-h3, 245 titsh3).
      // Titles are free text (venue + O/D pub + hare jammed together, like Devon Lunatics);
      // HC (trust 8) keeps the title wherever both sources have the run.
      // Prod dry-run 2026-11-06: 508 events (263 plympton-h3 / 245 titsh3), 0 unrouted;
      // enabled by 20261106041000.
      name: "Plympton H3 Google Calendar",
      url: "ph3hareraising@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 1500, // full-archive calendar back to 2022 (no upcomingOnly needed)
      config: {
        calendarId: "ph3hareraising@gmail.com",
        defaultKennelTag: "plympton-h3",
        kennelPatterns: [
          [String.raw`^Plympton Hash House Harriers\b`, "plympton-h3"],
          [String.raw`^TIT'?s\b`, "titsh3"],
        ],
        strictKennelRouting: true,
        // `^TBC$`: bare placeholder slots → empty title, like the untitled ones.
        titleStripPatterns: [String.raw`^Plympton Hash House Harriers\s*(?:#\d+)?\s*-?\s*`, String.raw`^TIT'?s\s*`, "^TBC$"],
      },
      kennelCodes: ["plympton-h3", "titsh3"],
    },
    {
      name: "Toulouse H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8, scrapeFreq: "daily", scrapeDays: 365,
      config: {
        publicKennelId: "9fa2eab8-a905-490a-a509-23b5c98e6061",
        defaultKennelTag: "toulouse-h3",
        defaultTitle: "Toulouse H3",
        staleTitleAliases: ["Placeholder event for TH3-FR"],
        upcomingOnly: true,
      },
      kennelCodes: ["toulouse-h3"],
    },
    {
      name: "The New Town Hash Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8, scrapeFreq: "daily", scrapeDays: 365,
      config: {
        publicKennelId: "594bea0c-35fb-4259-9207-a59de10e6935",
        defaultKennelTag: "tnth3",
        defaultTitle: "The New Town Hash",
        staleTitleAliases: ["Placeholder event for TNTH3"],
        upcomingOnly: true,
      },
      kennelCodes: ["tnth3"],
    },
    {
      name: "DAFT H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8, scrapeFreq: "daily", scrapeDays: 365,
      config: {
        publicKennelId: "9100fc6d-859a-4e8b-ba74-54c11a908939",
        defaultKennelTag: "dafth3",
        defaultTitle: "DAFT H3",
        staleTitleAliases: ["Placeholder event for DAFTH3"],
        upcomingOnly: true,
      },
      kennelCodes: ["dafth3"],
    },
    {
      name: "FILTH H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8, scrapeFreq: "daily", scrapeDays: 365,
      config: {
        publicKennelId: "4483b884-e862-44ca-b52a-d95c9e876d4b",
        defaultKennelTag: "filth-h3",
        defaultTitle: "FILTH H3",
        staleTitleAliases: ["Placeholder event for FILTH"],
        upcomingOnly: true,
      },
      kennelCodes: ["filth-h3"],
    },
    {
      name: "Sembach H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8, scrapeFreq: "daily", scrapeDays: 365,
      config: {
        publicKennelId: "b19170aa-1cad-4c14-bee6-232d3061779d",
        defaultKennelTag: "sembach-h3",
        defaultTitle: "Sembach H3",
        staleTitleAliases: ["Placeholder event for SH3-DE"],
        upcomingOnly: true,
      },
      kennelCodes: ["sembach-h3"],
    },
    {
      // #2603: the Google Sheet behind sembach-hash.de/hare-line-2026 (the page renders it via
      // gviz). Carries the full-moon runs and late-season trails HC doesn't list. Run numbers
      // are inconsistent at the source (duplicates, e.g. 1290 twice) and disagree with HC, so
      // runNumber is NOT mapped. Trail Type (col 7) goes to description; HC's titles win.
      // A season sheet that rolls over each January, hence upcomingOnly.
      // Live-verified 2026-11-05: 45 rows 2026-01-10 → 2026-12-26; enabled by 20261106041000.
      name: "Sembach H3 Hare Line Sheet",
      url: "https://docs.google.com/spreadsheets/d/1tC2GdrJJU2WNJYyIsuBbjuyQPUO1IDTaaYZGr9j_Zzg/export?format=csv",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        sheetId: "1tC2GdrJJU2WNJYyIsuBbjuyQPUO1IDTaaYZGr9j_Zzg",
        csvUrl: "https://docs.google.com/spreadsheets/d/1tC2GdrJJU2WNJYyIsuBbjuyQPUO1IDTaaYZGr9j_Zzg/export?format=csv",
        // Header: Run # | Subject | Start Date | Start Time | End Date | End Time | Day | Trail Type | Hare | Co-Hare
        skipRows: 1,
        columns: { date: 2, startTime: 3, hares: 8, extraHares: [9], description: 7 },
        kennelTagRules: { default: "sembach-h3" },
        upcomingOnly: true,
      },
      kennelCodes: ["sembach-h3"],
    },
    {
      // Backfill-only provenance (#2676 / #2604): the historical rows are
      // inserted once by scripts/backfill-sembach-h3-website-history.ts, never by scraping this row. A
      // separate disabled row keeps the backfilled events out of any live
      // source's reconcile window (archive-source safety pattern);
      // upcomingOnly is belt-and-suspenders should it ever be enabled.
      // Provisioned in prod by migration 20261105160000_add_2676_archive_sources.
      name: "Sembach H3 Website Archive",
      url: "https://sembach-hash.de/",
      type: "HTML_SCRAPER" as const,
      enabled: false,
      trustLevel: 7,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["sembach-h3"],
    },
    {
      name: "BeerSpoke H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8, scrapeFreq: "daily", scrapeDays: 365,
      config: {
        publicKennelId: "2e2c1cd6-9c66-4e95-819d-91aeddf1fef1",
        defaultKennelTag: "beerspoke-h3",
        defaultTitle: "BeerSpoke H3",
        staleTitleAliases: ["Placeholder event for BSH3"],
        upcomingOnly: true,
      },
      kennelCodes: ["beerspoke-h3"],
    },
    // Spain — first Spain kennel
    {
      name: "Mijas H3 Hareline",
      url: "https://www.mijash3.com/hareline",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Rolling current-year Squarespace hareline — past months drop off over
      // time, so upcomingOnly keeps reconcile.ts from false-CANCELLING future
      // rows once old months age off. Sole source for the kennel.
      config: { upcomingOnly: true },
      kennelCodes: ["mijash3"],
    },
    // Spain — Madrid (2nd Spain kennel). Self-hosted WordPress REST: one run per
    // post under "Run Directions", every datum labeled in the body. The forward
    // adapter pulls the latest ~30 posts; the full ~550–600-run archive back to
    // 2014 is owned by scripts/backfill-madrid-h3-history.ts. upcomingOnly keeps
    // reconcile.ts from false-CANCELLING the aged backfilled archive.
    {
      name: "Madrid HHH WordPress Trail Directions",
      url: "https://madridhhh.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: { upcomingOnly: true },
      kennelCodes: ["madrid-h3"],
    },
    // France — first France source: one Meetup group feeds both Paris H3 (Sat)
    // and its sister Sans Clue H3 (Sun). Routed by title prefix via
    // kennelPatterns; the group's weekly non-hash "Thursday Night Drinking Club"
    // socials (18 of 30 upcoming) are dropped pipeline-side before RawEvent
    // creation via silentlySkipPatterns (no SOURCE_KENNEL_MISMATCH alert).
    //
    // Umbrella structure (#1977 — documented, intentionally unmapped): the
    // sanscluehash.fr site also lists (a) Paris Full Moon H3 — currently in
    // hibernation per the Misman page, so no source until it announces a return
    // (no-sourceless-kennels rule); and (b) the Thursday Night Drinking Club
    // (TNDC) socials, which are NOT hash runs — they're dropped by the
    // silentlySkipPatterns below and await a future social-event schema column.
    {
      name: "Paris & Sans Clue H3 Meetup",
      url: "https://www.meetup.com/parish3-schhh/events/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        groupUrlname: "parish3-schhh",
        kennelTag: "paris-h3", // required fallback; rarely hit once skip + patterns apply
        upcomingOnly: true, // Meetup ages past events off its window — protects reconcile
        // Both kennels stylize "Run" as "R*n" in every title (self-censorship),
        // e.g. "Paris H3 R*n 1136 | TBD" (#1975). runNumberPrefix rewrites the
        // literal "R*n" → "#" so the shared extractHashRunNumber helper parses it.
        extractRunNumber: true,
        runNumberPrefix: "R*n",
        // Both kennels publish the same emoji-structured run template
        // ("🐰 Hares: TBD / 👣 Trail / 💶 Hash Cash: 5 €") verbatim on every
        // event; the default boilerplate-block stripper would treat it as a
        // standing club template and leave only a title-echo (#2228). Keep the
        // full description body for these sibling kennels.
        keepRepeatedDescription: true,
        kennelPatterns: [
          ["^Paris H3", "paris-h3"],
          ["^Sans Clue H3", "sans-clue-h3"],
        ],
        silentlySkipPatterns: [
          { pattern: "Thursday Night Drinking", field: "title" },
        ],
      },
      kennelCodes: ["paris-h3", "sans-clue-h3"],
    },

    // ===== SOUTH AMERICA =====
    // --- Asunción, Paraguay (first South American kennel) ---
    {
      name: "Asunción H3 WordPress Run Posts",
      url: "https://asuncionh3.wordpress.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // The adapter reads run posts inside scrapeDays (posts usually go up
      // after the run) plus the homepage's NextRun block, the only place the
      // upcoming run is announced. The 120-run archive loaded via the one-shot
      // scripts/backfill-asu-h3-history.ts insert. upcomingOnly restricts
      // reconciliation to future dates so past events are never false-cancelled
      // when they age out of the window (reconcile.ts timeMin guard).
      config: { upcomingOnly: true },
      kennelCodes: ["asu-h3"],
    },
    // --- Brasília, Brazil (first Brazil kennel) ---
    {
      name: "Brasilia H3 Blogspot Trail Posts",
      url: "https://brasiliah3.blogspot.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      // Future-only adapter (fetches a recent ~25-post window via the Blogger
      // API); the ~186-post archive back to Apr 2019 loads via the one-shot
      // scripts/backfill-brasilia-h3-history.ts insert. upcomingOnly restricts
      // reconciliation to future dates so the aged archive is never
      // false-cancelled as posts roll off the recent window (reconcile.ts guard).
      config: { upcomingOnly: true },
      kennelCodes: ["brasilia-h3"],
    },

    // ===== MEXICO =====
    // --- Mexico City, Mexico (first Mexico kennel) ---
    {
      name: "Mexico City H3 Meetup",
      url: "https://www.meetup.com/mexico-city-hash-house-harriers/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        groupUrlname: "mexico-city-hash-house-harriers",
        kennelTag: "mch3",
        extractRunNumber: true, // titles reliably carry "#NNN" (HASH #756 / Run #749 / …-Run #748)
        // Meetup events page is a rolling upcoming-only window; upcomingOnly keeps
        // reconcile.ts from CANCELling the backfilled past runs (#746–#756) as they age off.
        upcomingOnly: true,
      },
      kennelCodes: ["mch3"],
    },

    // ===== HUNGARY =====
    // --- Budapest, Hungary (first Hungary kennel) ---
    // Per-run start point + hares live only on the membership-gated FB group; the
    // kennel publishes a fixed weekly-Sunday cadence (summer 11:30 / winter 10:30),
    // so STATIC_SCHEDULE is the right config-only path (mirrors the NOSE Hash split).
    // Disjoint BYMONTH on the two rows means no Sunday is double-generated.
    //
    // Run-number anchor (#2105, same mechanism as PFH3 #2043): Run #1883 ran
    // Sun 2026-05-17 per the public Budapest H3 Google Group
    // (groups.google.com/g/budapesthhh). Runs #1859 (2025-11-30) → #1883 are
    // exactly weekly-consecutive, so the anchor extrapolates across the active
    // window. Both rows share the SAME anchor so numbering stays continuous
    // across the Apr/Nov season boundary (each Sunday is generated by exactly one
    // row; computeRunNumber is purely date-based). WEEKLY INTERVAL=1 → date
    // generation ignores anchorDate, so this only adds run numbers.
    //
    // URL note (#2104): budapesthashhouseharriers.org is NXDOMAIN. STATIC_SCHEDULE
    // never fetches the url (cosmetic only), so events still generate — repointed
    // to the live (private) FB group. The kennel's only public presence is that
    // private group, so no scrapable FB source is possible. Kennel.website still
    // carries the dead .org URL (kennels.ts) — left for the profile owner.
    // Romania — Bucharest H3 + Full Moon sister share one public Google Sheet
    // hareline (#N = BH3, FM#N = BFMH3), read as CSV by the bespoke
    // BucharestHashAdapter. The sheet keeps every run since Feb 2023, so the wide
    // window loads the archive; upcomingOnly keeps reconcile off past rows.
    {
      name: "Bucharest H3 Hareline Sheet",
      url: "https://docs.google.com/spreadsheets/d/17NUJ3M9Th9fPi9oYkK8cLGhydW7nNq6yFMyD0x34fkQ/export?format=csv&gid=0",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 1500,
      config: { upcomingOnly: true },
      kennelCodes: ["bh3-ro", "bfmh3-ro"],
    },
    {
      name: "Budapest H3 Static Schedule (Summer Sundays)",
      url: "https://www.facebook.com/groups/1014178591932185",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "budapest-h3",
        rrule: "FREQ=WEEKLY;BYDAY=SU;BYMONTH=4,5,6,7,8,9,10",
        anchorDate: "2026-05-17",
        startRunNumber: 1883,
        startTime: "11:30",
        defaultTitle: "Budapest H3 Weekly Run",
        defaultLocation: "Batthyány tér, Budapest",
        defaultDescription:
          "Summer schedule: Sundays 11:30am, usually meeting at Batthyány tér (Bem rakpart, Buda side). HUF 1,000 run fee. Per-run start point and hares are posted to the members' Facebook group: https://www.facebook.com/groups/1014178591932185",
      },
      kennelCodes: ["budapest-h3"],
    },
    {
      name: "Budapest H3 Static Schedule (Winter Sundays)",
      url: "https://www.facebook.com/groups/1014178591932185",
      type: "STATIC_SCHEDULE" as const,
      trustLevel: 3,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: {
        kennelTag: "budapest-h3",
        rrule: "FREQ=WEEKLY;BYDAY=SU;BYMONTH=11,12,1,2,3",
        // Same anchor as the Summer row — keeps run numbers continuous across
        // the season boundary (see the Summer row's note above).
        anchorDate: "2026-05-17",
        startRunNumber: 1883,
        startTime: "10:30",
        defaultTitle: "Budapest H3 Weekly Run",
        defaultLocation: "Batthyány tér, Budapest",
        defaultDescription:
          "Winter schedule: Sundays 10:30am, usually meeting at Batthyány tér (Bem rakpart, Buda side). HUF 1,000 run fee. Per-run start point and hares are posted to the members' Facebook group: https://www.facebook.com/groups/1014178591932185",
      },
      kennelCodes: ["budapest-h3"],
    },

    // ── Poland ──

    // Warsaw H3 (first Poland kennel, est. 1983) — static Mobirise home page that
    // SSRs the next run (full detail) + an upcoming-runs list. WarsawH3Adapter
    // merges the two shapes by run number; `upcomingOnly` protects reconcile as
    // the rolling forward feed ages runs off (no on-site archive).
    {
      name: "Warsaw H3 Website",
      url: "https://warsawh3.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["warsaw-h3"],
    },

    // ── Sri Lanka ──

    // Colombo Harriettes (first Sri Lanka kennel, est. 1984) — custom Next.js home
    // page that SSRs a single "Next run" block (placeholder or the current Saturday
    // run). ColomboHarriettesAdapter; `upcomingOnly` protects reconcile as the
    // single current-run feed ages off (no on-site archive).
    {
      name: "Colombo Harriettes Website",
      url: "https://hashcolombo.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["colombo-harriettes"],
    },

    // ── India (first 🇮🇳 kennel) ──

    // Bombay H3 (first India kennel, Mumbai, est. 1983) — NEW BombayHashAdapter.
    // WordPress 6.9.4 (Astra/Spectra) home page that SSRs all current run blocks
    // ("RUN #NNN" heading + emoji-anchored 📅 date / 🕘 time / 📍 venue jammed into
    // run-together paragraph text), ~5 runs (#627–#631), no archive. Year-bearing
    // ordinal dates (no inference). Heavy emoji prose + PII (phone/payee) in the rego
    // lines — the adapter reads only the dated fields, never the prose, so PII never
    // enters a field; it fails loud per-run on date drift + on zero rows. `upcomingOnly`
    // protects the already-run blocks (#627–#630) from reconcile as they age off.
    // scrapeDays 365: the page is a tiny rolling set spanning several months, so a wide
    // window keeps every currently-posted run in-scope (the symmetric ±days filter would
    // otherwise clip the oldest still on the page).
    {
      name: "Bombay H3 Website",
      url: "https://bombayhash.org/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: { upcomingOnly: true },
      kennelCodes: ["bombay-h3"],
    },
    // Desert H3 (first UAE kennel, Dubai's oldest hash, est. 1979) — deserthash.org
    // WordPress/Elementor + Modern Events Calendar, fully SSR'd; wp-json + MEC/Tribe
    // REST all disabled → DesertHashAdapter (static Cheerio) reads the home MEC card
    // (upcoming) + the Hare Line agenda (last ~50 runs). Title-filter keeps Moonshine /
    // Interhash out. `upcomingOnly`: both surfaces are rolling windows, so reconcile
    // must not cancel aged-off runs. scrapeDays 365 keeps the ~1yr Hare Line in-window.
    {
      name: "Desert H3 Website",
      url: "https://www.deserthash.org/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: { upcomingOnly: true },
      kennelCodes: ["dh3-ae"],
    },
    // Creek H3 (second UAE kennel, Desert H3's sister, est. 1983) — creekhash.org is a
    // self-hosted WordPress site with WP REST disabled (404) → CreekHashAdapter (static
    // Cheerio) reads the home "This Week's Meet Point" flexslider (the current run) and its
    // per-run detail page (Time/Location/Hares/Maps labeled fields). The date is parsed from
    // the year-bearing post title (the body Date: line carries weekday typos); the contact-hare
    // phone PII is never scraped. `upcomingOnly`: the home block carries only the current run
    // (rolls weekly), so reconcile must not cancel the backfilled archive once it ages off.
    // The "Creek Runs" category (~601 posts, 2001→present) yields 545 main-series
    // "Run N" runs (Run 1000 @ 2001 → present) once Spit Roast / virtual-Creek
    // specials are filtered; those are one-shot backfilled by
    // scripts/backfill-ch3-ae-history.ts. scrapeDays 365 kept generous.
    {
      name: "Creek H3 Website",
      url: "https://www.creekhash.org/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: { upcomingOnly: true },
      kennelCodes: ["ch3-ae"],
    },
    // Moonshine H3 Dubai (third UAE kennel, Desert H3's monthly full-moon offshoot) — Harrier
    // Central public API. Config-only (the HARRIER_CENTRAL adapter already exists). Lunar cadence:
    // the run DAY varies with the full moon (sampled Mon/Wed/Fri), so the dated HC feed is
    // authoritative — no scheduleRules on the kennel. Verified live 2026-06-29 via
    // hashruns.org/api/global-runs (upcoming #364 2026-07-03 20:00; monthly full-moon cadence).
    {
      name: "Moonshine H3 Dubai Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter (verified live via hashruns.org/api/global-runs 2026-06-29).
        publicKennelId: "d5f74649-a19c-4ffb-b55c-bcbc7caeb09e",
        defaultKennelTag: "mh3-dxb",
        // HC names events "Moonshine Run <N>" / "MH3D Run <N>" (real names, kept verbatim).
        // defaultTitle synthesizes "Moonshine H3 Dubai #N" only when an event name is empty or a
        // known placeholder appears (mirrors Bandung H3 / Taiwan H3 / Shanghai H3).
        defaultTitle: "Moonshine H3 Dubai",
        staleTitleAliases: ["Placeholder event for MH3D"],
        // upcomingOnly:true — REQUIRED (NOT the no-backfill HC convention): the HC getEvents API is
        // future-only and this source owns a 17-run historical backfill
        // (scripts/backfill-mh3-dxb-history.ts); without this guard reconcile.ts would false-CANCEL
        // those past runs as they age off the 365-day window (Bandung #2340 contract).
        upcomingOnly: true,
      },
      kennelCodes: ["mh3-dxb"],
    },
    // Oman — Muscateers H3: receding hareline (full archive since #1, 1 Sep 2023)
    // + the Diary page's forward dates, read by the bespoke MuscateersHashAdapter.
    // Both pages rewrite/drop rows, so upcomingOnly keeps reconcile off past meets.
    {
      name: "Muscateers H3 Website Hareline",
      url: "https://muscateersh3.com/mush3-meets/receding-hareline/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 1200, // reaches #1 (2023-09-01)
      config: { upcomingOnly: true },
      kennelCodes: ["mush3"],
    },
    // ── Saudi Arabia ──
    // Riyadh H3 / R3H4 (first Saudi Arabia kennel) — riyadhhash.com is a Lovable React/Vite
    // SPA (empty HTML shell), so run data must come from its public Supabase (PostgREST) `anon`
    // JSON API, not a DOM scrape. RiyadhH3Adapter (lightweight JSON client) fetches the forward
    // window (`date >= today`) from the `hikes` table; the ~58-row 2025+ history is one-shot
    // backfilled from the same table by scripts/backfill-riyadh-h3-history.ts. `upcomingOnly`:
    // the table holds 2025+ history on every scrape, so reconcile must clamp to the future or it
    // would false-cancel the backfilled past rows. The anon JWT is publishable (role:anon,
    // RLS-gated) but lives in the RIYADH_H3_SUPABASE_ANON_KEY env var, not in committed code,
    // so it stays out of git history and the secret-scanners; the adapter reads it (or an
    // optional config.supabaseAnonKey override). Re-extract from /assets/*.js if it rotates.
    {
      name: "Riyadh H3 Supabase API",
      url: "https://uleyjftvdnpniabomdpi.supabase.co/rest/v1/hikes",
      type: "HTML_SCRAPER" as const,
      trustLevel: 7, // first-party JSON API (Meetup/Sheets-class), cleaner than an HTML scrape
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        upcomingOnly: true,
        supabaseProjectRef: "uleyjftvdnpniabomdpi",
        supabaseTable: "hikes",
      },
      kennelCodes: ["riyadh-h3"],
    },
    // Barbados — first Caribbean kennel; Harrier Central public API (config-only).
    {
      name: "Barbados H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter (KennelSlug/ShortName "BH3" resolves the
        // same set). Verified live 2026-06-28 via hashruns.org/api/global-runs —
        // 4 upcoming weekly Saturday runs (16:00 local), run #2342.
        publicKennelId: "78da30cc-66f5-4c9f-bd7b-ec3b0f54f8d0",
        defaultKennelTag: "barbados-h3",
        // Events are named generically "Barbados H3 Run#NNNN" (kept verbatim) and
        // one is the malformed "Barbados H3 Run#" (no number) — defaultTitle
        // synthesizes "Barbados H3 #N" for that placeholder/malformed case.
        defaultTitle: "Barbados H3",
        staleTitleAliases: ["Placeholder event for BH3", "Barbados H3 Run#"],
        // upcomingOnly:true — UNLIKE the no-backfill HC convention. The HC getEvents
        // API is future-only and this source owns a historical backfill
        // (scripts/backfill-barbados-h3-history.ts); without this guard reconcile.ts
        // would false-CANCEL those past runs as they age off the 365-day window
        // (same contract as Bandung / Asunción).
        upcomingOnly: true,
      },
      kennelCodes: ["barbados-h3"],
    },
    // Jamaica — first 🇯🇲 kennel; bespoke JamaicaHashAdapter over the PHP hareline
    // (forward "Hare Line" + "Receding Hare Line" tables, fetched via browserRender
    // because jah3.com sits behind a Cloudflare challenge). Deep archive comes from
    // scripts/backfill-jah3-history.ts; upcomingOnly keeps reconcile off past runs.
    {
      name: "Jamaica H3 Website Hareline",
      url: "https://www.jah3.com/kbean/hareline.php",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["jah3"],
    },
    // Grenada — first 🇬🇩 kennel; bespoke GrenadaHashAdapter over the TablePress
    // /schedule/ table (~6 months ahead) + the /next-hash/ confirmed detail. The
    // table rolls forward, so upcomingOnly keeps reconcile off past runs.
    {
      name: "Grenada H3 Hash Schedule",
      url: "https://grenadahash.com/schedule/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: { upcomingOnly: true },
      kennelCodes: ["gh3-gd"],
    },
    // Serbia — first 🇷🇸 kennel; Harrier Central public API (config-only).
    {
      name: "BEER H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter (verified live 2026-07-04 via
        // hashruns.org/api/global-runs — upcoming #571 "Libeerators of Belgrade",
        // 2026-07-04 15:00 Belgrade). HC's KennelIANATimezone is Europe/Warsaw for
        // this kennel — a data quirk; the seeded Belgrade metro is Europe/Belgrade.
        publicKennelId: "3dc748a7-1d2a-4b7f-9478-8bab10817477",
        defaultKennelTag: "beerh3",
        // BEER H3 names events with real themes ("Libeerators of Belgrade",
        // "Pan Jugo Hash 2026") kept verbatim; defaultTitle synthesizes "BEER H3 #N"
        // only for empty/placeholder names (mirrors Bandung / Barbados).
        defaultTitle: "BEER H3",
        staleTitleAliases: ["Placeholder event for BEER H3"],
        // upcomingOnly:true — this source owns a one-shot 2-run historical backfill
        // (scripts/backfill-beerh3-history.ts). The HC getEvents API is future-only,
        // so without this guard reconcile.ts would false-CANCEL the aged past runs as
        // they age off the 365-day window (timeMin guard — same contract as Bandung).
        upcomingOnly: true,
      },
      kennelCodes: ["beerh3"],
    },
    // Cornwall — Try it Thursdays H3 (TITs); Harrier Central public API (config-only).
    {
      name: "Try it Thursdays H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter (verified live 2026-07-06 via
        // hashruns.org/api/global-runs — 3 upcoming #1611–#1613, weekly Thursday 19:30).
        publicKennelId: "2cc90a71-62e8-40ea-b26e-c79aed6fc417",
        defaultKennelTag: "titsh3",
        // TITs names events "#N <hare>" (kept verbatim); defaultTitle synthesizes
        // "Try it Thursdays H3 #N" only for empty-name rows (mirrors Bandung).
        defaultTitle: "Try it Thursdays H3",
        staleTitleAliases: ["Placeholder event for TITs"],
        // upcomingOnly:true — this source owns a ~115-run historical backfill
        // (scripts/backfill-titsh3-history.ts). The HC getEvents API is future-only,
        // so without this guard reconcile.ts would false-CANCEL the aged past runs as
        // they age off the 365-day window (timeMin guard — same contract as Bandung).
        upcomingOnly: true,
      },
      kennelCodes: ["titsh3"],
    },
    // Lyon — Harrier Central public API (config-only).
    {
      name: "Lyon H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter (verified live 2026-07-07 via
        // hashruns.org/api/global-runs — upcoming #26 "ArdèHash - Lyon H3 away weekend").
        publicKennelId: "8b8aca36-a3c1-4867-adff-3ee24cac6822",
        defaultKennelTag: "lh3-fr",
        // Lyon H3 names events with real themes ("Run #N - <theme>"), kept verbatim;
        // defaultTitle synthesizes "Lyon H3 #N" only for empty/placeholder names.
        defaultTitle: "Lyon H3",
        staleTitleAliases: ["Placeholder event for LH3-FR"],
        // upcomingOnly:true — this source owns a 25-run historical backfill
        // (scripts/backfill-lh3-fr-history.ts). The HC getEvents API is future-only,
        // so without this guard reconcile.ts would false-CANCEL the aged past runs as
        // they age off the 365-day window (timeMin guard — same contract as Bandung).
        upcomingOnly: true,
      },
      kennelCodes: ["lh3-fr"],
    },
    // Montpellier / Hérault — Heraultics H3; Harrier Central public API (config-only).
    {
      name: "Heraultics H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter (verified live 2026-07-08 via
        // hashruns.org/api/global-runs — upcoming #12 "Return to Agde", 2026-09-26).
        // HC's KennelIANATimezone is Europe/Berlin for this kennel — a data quirk;
        // the seeded Montpellier metro is Europe/Paris.
        publicKennelId: "dc7dc54b-422b-4c5b-b9fd-b29f265cef8a",
        defaultKennelTag: "heraultics",
        // Heraultics names events with real themes ("Run #N - <theme>"), kept verbatim;
        // defaultTitle synthesizes "Heraultics H3 #N" only for empty/placeholder names.
        defaultTitle: "Heraultics H3",
        staleTitleAliases: ["Placeholder event for Heraultics"],
        // upcomingOnly:true — this source owns a 6-run historical backfill
        // (scripts/backfill-heraultics-history.ts). The HC getEvents API is future-only,
        // so without this guard reconcile.ts would false-CANCEL the aged past runs as
        // they age off the 365-day window (timeMin guard — same contract as Bandung).
        upcomingOnly: true,
      },
      kennelCodes: ["heraultics"],
    },
    // Kaiserslautern — KRASH H3; Harrier Central public API (config-only).
    {
      name: "KRASH H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter (verified live 2026-07-09 via the adapter's
        // exact getEvents POST — returned #32 "K.R.A.S.H. #32" 2026-07-08; recently-active,
        // 0 future runs posted yet). HC's KennelIANATimezone is Europe/Warsaw for this
        // kennel — a data quirk; the Kaiserslautern metro is (correctly) Europe/Berlin.
        publicKennelId: "c2a2b7ed-7717-49eb-9e0f-294086e15ef1",
        defaultKennelTag: "krashh3",
        // KRASH names events with real themes ("Mayday Mayday", "Season Start"), kept
        // verbatim; defaultTitle synthesizes "KRASH H3 #N" only for empty/placeholder names.
        defaultTitle: "KRASH H3",
        staleTitleAliases: ["Placeholder event for KRASHH3"],
        // upcomingOnly:true — this source owns a ~36-run historical backfill
        // (scripts/backfill-krashh3-history.ts). The HC getEvents API is future-only,
        // so without this guard reconcile.ts would false-CANCEL the aged past runs as
        // they age off the 365-day window (timeMin guard — same contract as Bandung).
        upcomingOnly: true,
      },
      kennelCodes: ["krashh3"],
    },

    // ===== HC batch-6 (2026-07-15) — config-only HARRIER_CENTRAL onboards =====
    // Rio H3, Poznan H3, Divahhh, Steel City H3, Manchester H3. (Douliu H3 lives in
    // the Taiwan block above.) Backfilled kennels carry upcomingOnly:true; the two
    // live-only UK rows omit it (Lisbon/Taiwan contract).
    {
      name: "Rio H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter (verified live 2026-07-10 via the adapter's exact
        // getEvents POST [0 future runs posted] + hashruns.org/api/global-runs [3 past #444–#446]).
        // HC tz America/Sao_Paulo is correct — no quirk override (unlike Belgrade/KRASH).
        publicKennelId: "8d230b92-a6e6-4d8b-8c13-fe004a260d25",
        defaultKennelTag: "rioh3",
        // Rio names events with real themes ("The Rites of Infertility Hash") kept verbatim;
        // defaultTitle synthesizes "Rio H3 #N" only for empty/placeholder names.
        defaultTitle: "Rio H3",
        staleTitleAliases: ["Placeholder event for RIOH3"],
        // upcomingOnly:true — REQUIRED (HC getEvents is future-only + this source owns a 3-run
        // backfill; without it reconcile.ts false-CANCELs the past rows — Bandung #2340 contract).
        upcomingOnly: true,
      },
      kennelCodes: ["rioh3"],
    },
    {
      name: "Poznan H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter (verified live 2026-07-11: future feed = 0,
        // global-runs?isFuture=0 = 3 past runs #11–#13, monthly Sat 14:00).
        // HC tz Europe/Warsaw is correct here (unlike Belgrade/KRASH, where it was wrong).
        publicKennelId: "b193f2ad-a2b2-4f48-b8be-b7145423faaf",
        defaultKennelTag: "ph3-pl",
        // Poznan's HC EventNames are garbled placeholders ("POZH3 *UN #11", "PZNH3 ", "*un #13")
        // — NOT themes. defaultTitle synthesizes "Poznan H3 #N"; staleTitleAliases catch them.
        defaultTitle: "Poznan H3",
        staleTitleAliases: ["POZH3 *UN #11", "PZNH3", "*un #13", "Placeholder event for PH3-PL"],
        // upcomingOnly:true — REQUIRED (3-run backfill; Bandung #2340 contract).
        upcomingOnly: true,
      },
      kennelCodes: ["ph3-pl"],
    },
    {
      name: "Divahhh Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter (verified live 2026-07-12 via the HC future feed [0 posted]
        // + hashruns.org/api/global-runs [9 past runs #36–#44]). HC's KennelIANATimezone is
        // Europe/Berlin for this kennel — a data quirk; the Brussels metro is (correctly)
        // Europe/Brussels (same offset, so times are unaffected — no source override needed).
        publicKennelId: "0ed7a8e6-3371-41cf-a539-753f3c07e944",
        defaultKennelTag: "divahhh",
        // Divahhh names events with real themes ("Bold Divas!", "Wine-a-thon!") kept verbatim;
        // defaultTitle synthesizes "Divahhh #N" only for empty/placeholder names.
        defaultTitle: "Divahhh",
        staleTitleAliases: ["Placeholder event for Divahhh"],
        // 🔴 LIVE EXPOSURE — Walkers/Runners splits. This kennel splits one trail into two
        // separately-numbered HC events at the SAME date+time (past: #39/#40, 2026-04-18 09:30).
        // merge.ts `upsertCanonicalEvent` (~L1518) collapses same-date rows that share
        // startTime OR runNumber, so a future split will silently lose one canonical — the
        // frozen backfill worked around it by clearing the Walkers row's startTime, which
        // only protects the PAST rows. The real fix is in merge.ts: treat two present-and-
        // different runNumbers as a veto on the "same event" test. Until then, if a Divahhh
        // trail goes missing around a "- Walkers"/"- Runners" pair, this is why.
        // upcomingOnly:true — REQUIRED (9-run backfill; Bandung/KRASH contract).
        upcomingOnly: true,
      },
      kennelCodes: ["divahhh"],
    },
    {
      name: "Steel City H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID is the most stable filter (verified live 2026-07-13 via HC getEvents [1 upcoming #22]
        // + hashruns.org/api/global-runs [0 past rows — kennel joined HC ~June 2026]).
        // HC KennelIANATimezone = Europe/London (correct, no quirk).
        publicKennelId: "dd9bdb87-bbf7-4b16-b458-fd0cb3059d8e",
        defaultKennelTag: "sch3-gb",
        // HC names events "Steel City H3 Run#N" (real name) → kept verbatim.
        defaultTitle: "Steel City H3",
        staleTitleAliases: ["Placeholder event for Steel City H3"],
        // (Until Nov 2026 the past-run guard was left off here on a "live-only" theory; reconcile
        // then cancelled 4 past Steel City runs after their dates — every HC source needs it.)
        // Forward-only fetch (HC getEvents / logged-out Meetup's ~10 past) — keep reconcile off past runs.
        upcomingOnly: true,
      },
      kennelCodes: ["sch3-gb"],
    },
    {
      name: "Manchester H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // HC getEvents is future-only; reconcile must not cancel past runs (Nov 2026 sweep).
        upcomingOnly: true,
        // GUID is the most stable filter (verified live 2026-07-14 via HC getEvents [3 upcoming]
        // + hashruns.org/api/global-runs [0 past rows — kennel joined HC ~July 2026]).
        // HC KennelIANATimezone = Europe/London (correct, no quirk).
        // 🔴 Quirk: the future feed returns the kennel's CURRENT run number (289) on EVERY row
        // (Manchester hasn't set per-event numbers in HC), so all 3 upcoming trails carry
        // eventNumber 289. Titles are real and unaffected, but runNumber would render a wrong
        // "Run #289" on 2 of 3 cards and accumulate on every scrape (#2654 Codex review) →
        // suppressRunNumber drops the mapping for this source.
        publicKennelId: "3e87bc76-a1cc-4b04-82ce-e893a3dad797",
        defaultKennelTag: "mh3-gb",
        // HC names events with real themes ("Try it Thursday", "R*n 289 - How do you do?") → kept verbatim.
        defaultTitle: "Manchester H3",
        staleTitleAliases: ["Placeholder event for Manchester H3"],
        suppressRunNumber: true,
        // upcomingOnly: true is set above (Nov 2026 sweep); it also shields the mh3-gb history backfill.
      },
      kennelCodes: ["mh3-gb"],
    },
    // ===== HC BATCH-11 ===== (4 config-only Harrier Central sources)
    {
      name: "Prague H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID verified live via hashruns.org/api/global-runs — 26 past runs 2023-06-03 to
        // 2026-07-12, 0 upcoming (HC posts sporadically for this kennel).
        publicKennelId: "e7a4700c-beb3-4a5f-a05e-9ce019e5a610",
        defaultKennelTag: "ph3-cz",
        // HC EventNames mix real themes with bare "PH3 #N" placeholders → synth "Prague H3 #N".
        defaultTitle: "Prague H3",
        staleTitleAliases: ["PH3 # 1485", "PH3 1498", "PH3#1506", "PH3 #1507", "PH3 #1509", "PH3# 1517"],
        // upcomingOnly:true — this source owns a one-shot 26-run historical backfill
        // (scripts/backfill-ph3-cz-history.ts). HC getEvents is future-only, so without this
        // guard reconcile.ts false-CANCELs the backfilled past rows as they age off the
        // 365-day window (same contract as Bandung / Douliu).
        upcomingOnly: true,
      },
      kennelCodes: ["ph3-cz"],
    },
    {
      name: "EELS H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID verified live via hashruns.org/api/global-runs — 37 counted past runs
        // #24 (2023-07-13) to #60 (2026-08-06), 0 upcoming (monthly first-Thursday,
        // recently active).
        publicKennelId: "15940f8a-517e-4a13-b289-6709aaa259e9",
        defaultKennelTag: "eels-h3",
        defaultTitle: "EELS H3", // merge fallback only — HC EventNames are all real, kept verbatim
        // upcomingOnly:true — this source owns a one-shot 37-run historical backfill
        // (scripts/backfill-eels-h3-history.ts). HC getEvents is future-only, so without this
        // guard reconcile.ts false-CANCELs the backfilled past rows.
        upcomingOnly: true,
      },
      kennelCodes: ["eels-h3"],
    },
    {
      name: "Seattle Hash House Bikers Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID verified live via hashruns.org/api/global-runs — 19 past runs #43
        // (2023-06-11) to #61 (2026-07-19). Seasonal bike hash (Apr-Oct); the 2026
        // season resumed and run #62 (2026-08-16) is live on the future feed.
        publicKennelId: "72a5b2f7-0942-4157-b301-557701eb242e",
        defaultKennelTag: "sh2b",
        defaultTitle: "Seattle Hash House Bikers", // merge fallback — HC EventNames are all real
        // upcomingOnly:true — this source owns a one-shot 19-run historical backfill
        // (scripts/backfill-sh2b-history.ts). HC getEvents is future-only, so without this
        // guard reconcile.ts false-CANCELs the backfilled past rows. Seasonal winter dormancy
        // is expected, not staleness.
        upcomingOnly: true,
      },
      kennelCodes: ["sh2b"],
    },
    // Cyprus — first 🇨🇾 kennel; bespoke LarnacaHashAdapter over the Google Sites
    // NEXT RUN page ("Future Hares" list + current-run block). The list rolls
    // forward ~4 months, so upcomingOnly keeps reconcile off aged-off runs.
    {
      name: "Larnaca H3 Website (Next Run + Future Hares)",
      url: "https://sites.google.com/view/larnaca-hash-house-harriers/next-run",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 180, // the list reaches ~18 weeks ahead
      config: { upcomingOnly: true },
      kennelCodes: ["lh3-cy"],
    },
    // Dhekelia H3 — single weekly "Next Run" block on the WP /info/ page, read via
    // WP REST. Overwritten weekly, so upcomingOnly keeps reconcile off past runs.
    {
      name: "Dhekelia H3 Website Next Run",
      url: "https://dhekelia-h3.com/wp-json/wp/v2/pages?slug=info",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["dh3-cy"],
    },
    // Nicosia H4 — Joomla "Upcoming Hares" table (year-less DD-Mon rows a few
    // months ahead). Rows age off, so upcomingOnly keeps reconcile off past runs.
    {
      name: "Nicosia H4 Upcoming Hares",
      url: "https://nh4.com.cy/index.php/hare-line/upcoming-hares",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 120,
      config: { upcomingOnly: true },
      kennelCodes: ["nh4-cy"],
    },
    {
      // Never scraped (#3026): the club announces its 2000th-run weekend (19-21 Mar 2027) only on this
      // page. Migration 20261229160000 made the event by hand and hangs it on this row, so reconcile on
      // the hareline above doesn't cancel it.
      name: "Nicosia H4 Run 2000 Page",
      url: "https://nh4.com.cy/index.php/hare-line/run-2000",
      type: "HTML_SCRAPER" as const,
      enabled: false,
      trustLevel: 6,
      scrapeFreq: "weekly",
      scrapeDays: 90,
      config: { upcomingOnly: true },
      kennelCodes: ["nh4-cy"],
    },
    {
      name: "Sierra H4 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // GUID verified live via hashruns.org/api/global-runs — 53 counted past runs
        // #15 (2024-08-21) to #130 (2026-06-03), 0 upcoming (documented annual
        // May-August rainy-season pause; the 2025 season shows an identical ~84-day gap).
        publicKennelId: "8f01a559-5c86-46de-8efa-18722dd7b7d0",
        defaultKennelTag: "sierra-h4",
        defaultTitle: "Sierra H4",
        staleTitleAliases: ["Placeholder event for Sierra H4"],
        // upcomingOnly:true — this source owns a one-shot 53-run historical backfill
        // (scripts/backfill-sierra-h4-history.ts). HC getEvents is future-only, so without
        // this guard reconcile.ts false-CANCELs the backfilled past rows (same contract
        // as Bandung / Algarve / Fengyuan). The multi-month seasonal gap is expected.
        upcomingOnly: true,
      },
      kennelCodes: ["sierra-h4"],
    },
    // ===== HC BATCH (Nov 2026) — 13 config-only HARRIER_CENTRAL sources =====
    // Every row sets upcomingOnly:true: HC getEvents is future-only, and each source
    // owns a one-shot history backfill (scripts/backfill-hc-batch-nov-history.ts), so
    // without it reconcile.ts would false-CANCEL runs as they age out of the feed.
    // GUIDs re-verified live via hashruns.org/api/global-runs on 2026-11-05.
    {
      name: "Yorkshire H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        publicKennelId: "5ee2d8ec-57a4-4461-ae5c-bcf0de3f4ce0",
        defaultKennelTag: "yh3",
        // Run numbers are genuine per-event (#2208–#2212), so suppressRunNumber stays off.
        defaultTitle: "Yorkshire H3",
        staleTitleAliases: ["Placeholder event for YH3", "Yorkshire H3 Sunday"],
        upcomingOnly: true,
      },
      kennelCodes: ["yh3"],
    },
    {
      name: "Okinawa H3 Facebook Hosted Events",
      url: "https://www.facebook.com/OkinawaH3/upcoming_hosted_events",
      type: "FACEBOOK_HOSTED_EVENTS" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: {
        kennelTag: "okinawa-h3",
        pageHandle: "OkinawaH3",
        timezone: "Asia/Tokyo",
        upcomingOnly: true,
        includePastEvents: true,
        // The Page is shared with the Okinawa Poofters (oph3), whose runs come from their own
        // Harrier Central source. Skip them here so they are never filed under the main hash.
        silentlySkipPatterns: [{ pattern: String.raw`^\s*(?:OPH3\b|Okinawa Poofter|Poofter)`, field: "title" }],
      },
      kennelCodes: ["okinawa-h3"],
    },
    {
      name: "Okinawa Poofters Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        publicKennelId: "c4a54536-aa57-41b1-b487-f94db0fd2e71",
        defaultKennelTag: "oph3",
        // EventNames ("OPH3 - 383 (DHP)") are kept verbatim.
        defaultTitle: "Okinawa Poofters",
        upcomingOnly: true,
      },
      kennelCodes: ["oph3"],
    },
    {
      name: "Black Death H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        publicKennelId: "92c77191-e7e4-47f6-99ac-b2b33dd80952",
        defaultKennelTag: "bdh3-uk",
        defaultTitle: "Black Death H3",
        staleTitleAliases: ["Placeholder event for BD H3"],
        upcomingOnly: true,
      },
      kennelCodes: ["bdh3-uk"],
    },
    {
      name: "Devon A2B Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        publicKennelId: "a3844c71-7a31-4ef7-a6e0-2444023182ac",
        defaultKennelTag: "da2b",
        // Bare "Hash 197" / "Devon A2B Run 202" names strip to a bare number → "Devon A2B #N".
        defaultTitle: "Devon A2B",
        staleTitleAliases: ["Devon A2B", "Devon A2B.", "Placeholder event for DA2B"],
        titleStripPatterns: [String.raw`^(?:devon a2b )?(?:hash|run) \d+!?$`],
        upcomingOnly: true,
      },
      kennelCodes: ["da2b"],
    },
    {
      name: "Brum and Black Country H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        publicKennelId: "e369f74d-a523-4857-a03f-83112edc7e29",
        defaultKennelTag: "bbch3",
        defaultTitle: "Brum & Black Country H3",
        staleTitleAliases: ["Placeholder event for BBCH3"],
        upcomingOnly: true,
      },
      kennelCodes: ["bbch3"],
    },
    {
      // Where the kennel posts its runs now: Harrier Central only ever had #1 (6 Sep 2026).
      name: "Brum and Black Country H3 Meetup",
      url: "https://www.meetup.com/brum-and-black-country-hash-house-harriers/",
      type: "MEETUP" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // The logged-out page lists only recent past runs; reconcile must not cancel older ones.
        upcomingOnly: true,
        groupUrlname: "brum-and-black-country-hash-house-harriers",
        kennelTag: "bbch3",
        extractRunNumber: true,
      },
      kennelCodes: ["bbch3"],
    },
    {
      name: "CERN H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        publicKennelId: "80886b52-cd7f-4a19-9285-1a94e2ce35d7",
        defaultKennelTag: "cernh3",
        defaultTitle: "CERN H3",
        staleTitleAliases: ["Placeholder event for CERN H3"],
        upcomingOnly: true,
      },
      kennelCodes: ["cernh3"],
    },
    {
      name: "Paramaribo H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        publicKennelId: "84d28394-1a47-42fb-828d-af322e22a497",
        defaultKennelTag: "ph3-sr",
        // Generic "Hash" / "Run 1809" names → "Paramaribo H3 #N".
        defaultTitle: "Paramaribo H3",
        staleTitleAliases: ["Hash", "Placeholder event for PH3"],
        titleStripPatterns: [String.raw`^run \d+$`],
        upcomingOnly: true,
      },
      kennelCodes: ["ph3-sr"],
    },
    {
      name: "Abuja H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        publicKennelId: "fa948a7e-c51f-4024-8e81-fb09c30977c1",
        defaultKennelTag: "abujah3",
        // EventNames carry real themes ("Miscreant Run"); only a leading "Run#680:" is stripped, and a bare "Run#684" → "Abuja H3 Trail #684".
        defaultTitle: "Abuja H3 Trail",
        staleTitleAliases: ["Placeholder event for Abuja H3"],
        titleStripPatterns: [String.raw`^run\s*#?\s*\d+\s*[:\-–]?\s*`],
        upcomingOnly: true,
      },
      kennelCodes: ["abujah3"],
    },
    {
      name: "Big Lik H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        publicKennelId: "cdd3638f-b7e4-4759-84c8-d56552938176",
        defaultKennelTag: "blhhh",
        // Strip the "UN #738 -" prefix (the number is already runNumber); a bare "Un #740" → "Big Lik H3 Trail #740".
        defaultTitle: "Big Lik H3 Trail",
        staleTitleAliases: ["Description", "Placeholder event for BLHHH"],
        titleStripPatterns: [String.raw`^un\s*#\s*\d+[\s-]*`],
        upcomingOnly: true,
      },
      kennelCodes: ["blhhh"],
    },
    {
      name: "Hannover H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        publicKennelId: "254b7c83-06c8-4c27-ada4-13b3a1581ce2",
        defaultKennelTag: "hannover-h3",
        // EventName is often the bare kennel name → "Hannover H3 #N"; "Isenbüttel Placeholder" → "Isenbüttel".
        defaultTitle: "Hannover H3",
        staleTitleAliases: ["Hannover H3"],
        titleStripPatterns: [String.raw`\s+placeholder$`],
        upcomingOnly: true,
      },
      kennelCodes: ["hannover-h3"],
    },
    {
      name: "Moon Over Barbados H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        publicKennelId: "e035b47d-efcb-46da-bb2e-9d306f4c1102",
        defaultKennelTag: "mobh3",
        // Generic "MOBH3 335" names strip to a bare number → "Moon Over Barbados H3 #335".
        defaultTitle: "Moon Over Barbados H3",
        staleTitleAliases: ["Placeholder event for MOBH3"],
        titleStripPatterns: ["^mobh3 "],
        upcomingOnly: true,
      },
      kennelCodes: ["mobh3"],
    },
    {
      name: "Barbados Bike H3 Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        publicKennelId: "1651097d-3b01-46af-9008-e641e9d4d4b4",
        defaultKennelTag: "bbh3",
        // Generic "Bash 105" names strip to a bare number → "Barbados Bike H3 #105".
        defaultTitle: "Barbados Bike H3",
        staleTitleAliases: ["Placeholder event for BBH3"],
        titleStripPatterns: ["^bash "],
        upcomingOnly: true,
      },
      kennelCodes: ["bbh3"],
    },
    {
      // Forward hareline from the kennel's own page (#2795). Trust 5 < Harrier Central (8): HC
      // wins venue/time/run number once a run is posted there. Run numbers are deliberately not
      // emitted (the page prints 13 numbers for 14 dates; the mapping is ambiguous).
      name: "Barbados Bike H3 Hareline (website)",
      url: "https://hashcruise2020.simplesite.com/313623591",
      type: "HTML_SCRAPER" as const,
      trustLevel: 5,
      scrapeFreq: "daily",
      scrapeDays: 450, // list reaches ~13 months ahead; 400 would drop the final row,
      config: {
        upcomingOnly: true,
        defaultStartTime: "06:00", // HC shows every run Sun 06:00 (one 06:30)
      },
      kennelCodes: ["bbh3"],
    },
    {
      name: "Shenanagains Under Nightfall Harrier Central",
      url: "https://harriercentralpublicapi.azurewebsites.net/api/PortalApi/",
      type: "HARRIER_CENTRAL" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        publicKennelId: "d9d1e89a-f340-4ce8-83f2-43e43d7beba0",
        defaultKennelTag: "sunh3",
        // EventNames carry real themes ("Hunter's Moon Trail") and are kept verbatim.
        defaultTitle: "Shenanagains Under Nightfall",
        upcomingOnly: true,
      },
      kennelCodes: ["sunh3"],
    },
    // ===== CONFIG BATCH C =====
    {
      name: "Devon Lunatics H3 Google Calendar",
      url: "devonlunaticshashhouseharriers@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 3300, // ~9 years -> reaches the 2018 floor; a full-archive calendar (no upcomingOnly needed)
      config: {
        defaultKennelTag: "dlh3-gb",
        defaultTitle: "Devon Lunatics H3",
        futureHorizonDays: 200, // upcoming events reach ~Dec (default cap 180 would just barely include them)
        // Summaries jam venue + hare after "Devon Lunatics H3 - "; strip the
        // prefix, then the "vytbc" (venue-yet-to-be-confirmed) placeholder, so
        // "vytbc - AGPU" keeps "AGPU" (the AGM run) and a bare "vytbc" falls
        // back to the default title. "vytbc - <name> & <name>" is the hare pair.
        titleStripPatterns: [String.raw`^Devon Lunatics H3\s*-\s*`, String.raw`^vytbc\b\s*-?\s*`],
        titleHarePattern: String.raw`\bvytbc\s*-\s*([^-]+?\s(?:&|and)\s[^-]+)$`,
        staleTitleAliases: { "dlh3-gb": ["vytbc"] },
        // No titleHarePattern — the post-strip venue/hare split is unreliable
        // (silent-corruption caution); location/coords come from the GCal
        // LOCATION field (full postal addresses), not the title.
      },
      kennelCodes: ["dlh3-gb"],
    },
    {
      name: "South Hams H3 (SH4) Website Hash Diary",
      url: "https://www.sh4.org.uk/auto-draft/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6, // bespoke HTML scraper (Events Manager list + detail pages)
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: { upcomingOnly: true }, // rolling list (~50 past rows); aged-off runs must not be cancelled
      kennelCodes: ["sh4"],
    },
    {
      name: "Isca H3 Google Calendar",
      url: "iscahareraiser@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 3600, // reach the 2017-07 floor; full-archive calendar (no upcomingOnly needed)
      config: {
        defaultKennelTag: "isca-h3",
        includeAllDayEvents: true, // captures the multi-day "Roman Away Day" signature annual event
        defaultTitle: "Isca H3 Trail",
        defaultStartTime: "19:30",
        // Summaries are "Isca H3 - {venue}[. {hare(s)}][. {note}]" (since ~2024;
        // older rows use "- Hare X" / ": X"). #2910: take hares from a
        // "Hare(s)[:] X" tail, a " - X & Y" tail, else from the sentence after
        // the venue unless it reads as a theme ("Christmas party!", "Drop Off's
        // 30th"). The title keeps the venue; the trailing period is trimmed.
        titleHarePattern: [
          String.raw`\bHares?\b(?!\s+(?:&|and)\s+Hounds\b):?\s+((?:(?!\s-\s)[^.:()])+?)[.!]*$`,
          String.raw`^Isca H3\s*-\s*\S.*?\s-\s+(?!OD\b|[^-.]*\b(?:party|birthdays?|picnic|bbq|swim|trail|run|hash)\b)([^-.:()]+?\s(?:&|and)\s[^-.:()]+?)[.!]*$`,
          String.raw`\.\s+(?!OD\b|[^.!]*\b(?:party|birthdays?|fancy|dress|christmas|xmas|awards?|night|byob?|joint|trail|run|hash|theme|\d+(?:st|nd|rd|th))\b)([^.!?]+?)(?=[.!?](?:\s|$)|$)`,
        ],
        titleStripPatterns: [String.raw`^Isca H3\s*-\s*`, String.raw`\.\s*$`],
        // LOCATION is sometimes only a maps.app.goo.gl shortlink: keep it as the
        // locationUrl and show the title's venue sentence as the location.
        titleLocationPattern: String.raw`^Isca H3\s*-\s*(?:AGPU\s*-\s*)?([^.]+?)(?:\.\s|\.?$)`,
        titleLocationFillOnly: true,
        // "Isca H3 - " placeholder rows carry only "Website: www.iscah3.uk" in
        // DESCRIPTION; never promote it to the title.
        summaryIsCanonicalTitle: true,
        // #4145: two weeks without a run, March and April 2020.
        skipPatterns: [String.raw`^Isca H3\s*-\s*No trail$`],
      },
      kennelCodes: ["isca-h3"],
    },
    {
      name: "Teign Valley H3 Blogger Feed",
      url: "https://www.teignvalleyh3.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6, // bespoke blog scrape (run-announcement posts)
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Adapter reads only the latest ~30 posts; older announcements age out of
      // the fetch, so reconcile must not treat them as removed.
      config: { upcomingOnly: true },
      kennelCodes: ["tvh3"],
    },
    {
      name: "City of Exeter H3 Blogspot Recaps",
      url: "https://cityofexeterhhh.blogspot.com/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6, // bespoke blog scrape (run # / venue / hares / date from recap titles)
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Recap blog: the adapter reads the latest ~25 posts, so older runs age
      // out of the fetch and must not be reconciled as removed.
      config: { upcomingOnly: true },
      kennelCodes: ["coeh3"],
    },
    {
      name: "City of Exeter H3 Hash Diary Calendar",
      // Public calendar id (base64 `src=` of the iframe on /p/hash-diary.html), same convention as Isca H3.
      url: "cityofexeterh3@gmail.com",
      type: "GOOGLE_CALENDAR" as const,
      // 7: above the recap blog (6) so the advance schedule wins on upcoming rows, below GCal-primary kennels (8).
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365, // recurring window; deep history comes from the one-shot backfill script
      config: {
        defaultKennelTag: "coeh3",
        timezone: "Europe/London", // feed is UTC (Z); summer runs are 10:00Z = 11:00 BST
        defaultTitle: "City of Exeter H3 Trail",
        // Shape A: "City of Exeter H3 - <venue> - <hares>".
        // Shape D (#3528), since Dec 2026: "City of Exeter Hash <venue> <hare>" with nothing
        // between the two. Only the kennel's regular hares are split off, so a venue-only title
        // ("City of Exeter Hash Four Firs Woodbury") stays whole.
        titleHarePattern: [
          String.raw`^City of Exeter H3\s-\s[^-]+?\s-\s(\S[^-]*)$`,
          String.raw`^City of Exeter Hash\s+[^-,]+?\s(Belltoll|Blobby|Bollards|Brillo|Groucho|Happy Snapper|Hotlips|Mouthful|No Butt|Oddbitz|Paperwork|Sorepoint|Speedy|Spocky|Stix|Tampa|Twin Peaks|Wide(?: Receiver)?|Woodpecker|Zoot)$`,
        ],
        // Venue fill for shapes A, C and D when LOCATION is empty or a bare maps link.
        titleLocationPattern: [
          String.raw`^City of Exeter H3\s-\s(?!joint\b|TBC\b)([^-]+?)(?:\s-\s|$)`,
          String.raw`^City of Exeter Hash,\s([^,]+?)(?:,|$)`,
          String.raw`^City of Exeter Hash\s+([^-,]+)$`,
        ],
        // The venue is read from the title, so the hare comes off it even when the description has one.
        alwaysStripTitleHareSpan: true,
        titleLocationFillOnly: true,
        titleLocationFillEmpty: true,
        // Remove the repeated kennel prefix ("City of Exeter H3 - ", "City Of Exeter Hash, ", "City of Exeter Hash ").
        titleStripPatterns: [String.raw`^City of Exeter(?:\s+H3|\s+Hash)?\s*[-,]?\s*`],
        skipPatterns: [String.raw`^No City of Exeter`], // 2022-10-09 non-run
      },
      kennelCodes: ["coeh3"],
    },
    {
      name: "Mickleover H3 Run Log Sheet",
      url: "https://docs.google.com/spreadsheets/d/1oZFMbkKFQp2rBM3x4LUt9vGOImCbsFOnyriQdO6xSCg/export?format=csv&gid=0",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 12500, // full-archive pull (1993-present); buildDateWindow is symmetric -> no upcomingOnly
      config: {
        sheetId: "1oZFMbkKFQp2rBM3x4LUt9vGOImCbsFOnyriQdO6xSCg",
        // Direct CSV export of the "MH3 Full Run log" tab (gid=0) — anonymously
        // fetchable. NOTE the gid inversion: gid=0 is the full log (this tab);
        // gid=1624247485 is a single-cell "Next run" form, not a data source.
        csvUrl: "https://docs.google.com/spreadsheets/d/1oZFMbkKFQp2rBM3x4LUt9vGOImCbsFOnyriQdO6xSCg/export?format=csv&gid=0",
        // Header: Run # | Date | Pub Name | GoogleMaps | street | town/village | PostCode | Hares | Info | Pack Size | Pubs
        columns: {
          runNumber: 0,
          date: 1, // "DD-MMM-YY" — natively parsed by parseDMonDate (2-digit pivot: 26->2026, 94->1994)
          location: 2,
          address: 6, // PostCode — best UK geocode key (street col 4 / town col 5 are partial)
          hares: 7,
          description: 8, // Info notes only, not a title
        },
        startTimeRules: { default: "19:15" }, // no time column; Monday 7:15pm confirmed on-site
        kennelTagRules: { default: "mickleover-h3" },
        // Winter "social only" rows carry a blank Run # cell (their "social"
        // marker sits inconsistently in Info or the unmapped Pack Size column).
        // requireRunNumber uniformly drops every blank-run# row regardless of
        // where the marker lives, which a silentlySkipPatterns text match can't.
        requireRunNumber: true,
      },
      kennelCodes: ["mickleover-h3"],
    },
    {
      name: "Zagreb H4 Run Schedule Sheet",
      url: "https://docs.google.com/spreadsheets/d/1lYHbq66X4aPfirLQR0jBtVsYIX3qLTwgEpOQo1FgM-M",
      type: "GOOGLE_SHEETS" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        // Past runs come from scripts/backfill-zh4-history.ts; keep reconcile future-only.
        upcomingOnly: true,
        sheetId: "1lYHbq66X4aPfirLQR0jBtVsYIX3qLTwgEpOQo1FgM-M",
        // No gid/tabs: one tab per year ("2026", "2025", …) auto-discovered newest-first,
        // so the kennel's new January tab is picked up without a config change.
        // Header: Run No | Day | Date | Time | Hare | Run Start from | MAP. The Day column
        // contradicts the dates and is left unmapped.
        columns: { runNumber: 0, date: 2, startTime: 3, hares: 4, location: 5 },
        dayFirst: true, // "2.1.2026" / "11.10.2025." (D.M.YYYY, optional trailing dot)
        requireRunNumber: true, // drop un-numbered placeholder slot rows
        kennelTagRules: { default: "zh4" },
        startTimeRules: { byDayOfWeek: { Sat: "11:00", Mon: "18:00" }, default: "11:00" },
        // #3035 (owner decision 2026-12-11): a run number repeated on a later row is a typo.
        dropRepeatedRunNumbers: true,
      },
      kennelCodes: ["zh4"],
    },
    {
      name: "Quorn H3 Runlog XML",
      url: "http://www.quornh3.org.uk/runlog.html", // NOSONAR — site is HTTP-only; adapter reads runlog<YYYY>.xml
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Per-year file ages out at the year boundary; history is a frozen backfill.
      config: { upcomingOnly: true },
      kennelCodes: ["quorn-h3"],
    },
    {
      name: "North Wilts H3 Run Sheet",
      url: "https://nwh3.net/runsheet.html",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6, // bespoke HTML scraper (shared NorthWiltsHashAdapter)
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: { kennelTag: "nwh3", upcomingOnly: true }, // rolling ~9-week forward sheet
      kennelCodes: ["nwh3"],
    },
    {
      name: "North Wilts Moonrakers Run Sheet",
      url: "https://nwh3.net/moonrakers.html",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6, // bespoke HTML scraper (shared NorthWiltsHashAdapter)
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: { kennelTag: "nwh3-moon", upcomingOnly: true }, // rolling forward sheet
      kennelCodes: ["nwh3-moon"],
    },
    {
      name: "Jacksonville H3 Timely iCal",
      url: "https://events.timely.fun/api/calendars/54747312/export?format=ics",
      type: "ICAL_FEED" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 400, // reach the ~9-month past archive; feed is full-archive (no upcomingOnly)
      config: {
        defaultKennelTag: "jax-h3",
        // Titles are "Jax H3 - #NNNN Theme" / "Jax Urban H3 - #NNNN Theme"
        // (hyphen, not colon); strip the kennel-label + run marker off the
        // title, leaving just the theme. Longest-first ordering (the helper
        // also sorts) so "Jax Urban H3 -" isn't half-stripped to "Urban H3 -".
        titleStripPrefixAliases: ["Jax Urban H3", "Jax H3"],
        // NO upcomingOnly — full-archive feed (returns the ~9-month past
        // window on every scrape; nothing ages out for reconcile to false-cancel).
        // #3884: "EXPECTATIONS: A to A".
        trailTypePatterns: [
          String.raw`^EXPECTATIONS:[^\n]*?\b(A to [AB])\b`,
        ],
      },
      kennelCodes: ["jax-h3"],
    },
    // ===== CLUSTER 1 =====
    {
      name: "Herts H3 Website Hareline",
      url: "https://www.hertshash.co.uk/hare_line.htm",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6, // bespoke HTML scraper
      scrapeFreq: "daily",
      scrapeDays: 365, // forward hareline reaches ~7 months ahead
      config: { upcomingOnly: true }, // rolling forward hareline; past runs age off -> reconcile would false-cancel
      kennelCodes: ["herts-h3"],
    },
    {
      name: "H5 Hare & Hounds Website Hareline",
      url: "https://www.h5hashers.org.uk/hareline.php",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6, // bespoke scraper (inline runData JSON island)
      scrapeFreq: "daily",
      scrapeDays: 120, // forward hareline reaches ~3 months
      config: { upcomingOnly: true }, // forward-only hareline; past runs drop off
      kennelCodes: ["h5-gb"],
    },
    {
      name: "F.U.K Full Moon H3 Hareline",
      url: "https://fukfmh3.co.uk/hareline.htm",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6, // bespoke HTML scraper
      scrapeFreq: "daily",
      scrapeDays: 365, // forward hareline reaches ~16 months out (#495->#511)
      config: { upcomingOnly: true }, // rolling forward hareline; past runs age off -> reconcile would false-cancel
      kennelCodes: ["fukfm"],
    },
    {
      name: "Essex H3 Website Hareline",
      url: "https://essexhhh.co.uk/hareline",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      // Rolling forward hareline (next ~5 runs) — past runs drop off.
      config: { upcomingOnly: true },
      kennelCodes: ["essex-h3"],
    },
    {
      name: "Donnington H3 Website",
      url: "https://www.donningtonh3.co.uk/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      // Rolling forward table — past runs age off; history is a frozen backfill.
      config: { upcomingOnly: true },
      kennelCodes: ["donnington-h3"],
    },
    {
      name: "N.E.W. Cotswold H3 Website",
      url: "https://www.newch3.org.uk/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6, // bespoke HTML scraper (hand-maintained run table)
      scrapeFreq: "daily",
      scrapeDays: 90,
      config: { upcomingOnly: true }, // homepage lists upcoming runs only; done runs move to /past/
      kennelCodes: ["newch3"],
    },
    {
      name: "Cambridge H3 Website",
      url: "https://www.ch3.co.uk/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      // Blazor SPA rendered via browserRender; rolling ~7-run window → upcomingOnly.
      config: { upcomingOnly: true },
      kennelCodes: ["cambridge-h3"],
    },
    {
      name: "MKH3 Website",
      url: "https://mkh3.co.uk/runs-events",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      // Rolling near-term "Forthcoming Runs/Events" widgets — past runs drop off.
      config: { upcomingOnly: true },
      kennelCodes: ["mkh3"],
    },
    {
      name: "Warwick H3 Website",
      url: "https://www.warwickhash.org.uk/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 90,
      // Single "Next Run" block that keeps showing the last run until the next
      // is posted — REQUIRED so reconcile never cancels it as it ages out.
      config: { upcomingOnly: true },
      kennelCodes: ["warwick-h3"],
    },
    {
      name: "Bicester H3 Events (The Events Calendar iCal)",
      url: "http://bicesterh3.com/?post_type=tribe_events&ical=1&eventDisplay=list", // NOSONAR — HTTP-only: HTTPS fails TLS verification (self-signed cert, checked 2026-11-05)
      type: "ICAL_FEED" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      // Wide window so reconcile's range covers the backfilled 2018-> archive (mirrors ICH3);
      // upcomingOnly gates reconcile to future dates so the archive is never cancelled regardless.
      scrapeDays: 3300,
      config: {
        defaultKennelTag: "bicester-h3",
        upcomingOnly: true, // REQUIRED — feed is ?eventDisplay=list (upcoming-only); protects the backfilled archive from reconcile
        allowEmptyBody: true, // TEC returns HTTP 200 + 0-byte body when no upcoming events (ICH3 #1753)
        // "Trail # NNNN - <hare> - <venue>": hares from the SUMMARY, title synthesized like the backfilled archive.
        dashedTrailSummary: true,
      },
      kennelCodes: ["bicester-h3"],
    },
    {
      name: "Oxford H3 Website",
      url: "https://www.oxfordh3.org.uk/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 180,
      // Rolling "Hash Diary" table — past runs move to the archive page.
      config: { upcomingOnly: true },
      kennelCodes: ["oxford-h3"],
    },
    {
      name: "High Wycombe H3 Website",
      url: "https://www.hwh3.co.uk/",
      type: "HTML_SCRAPER" as const,
      trustLevel: 6,
      scrapeFreq: "daily",
      scrapeDays: 365,
      config: {
        upcomingOnly: true, // REQUIRED — the home-page Runs list shows ~7 weeks ahead and past runs drop off it
        icsUrl: "https://www.hwh3.co.uk/hash-cal.ics", // run numbers from VEVENT UIDs (HASHID<run>), joined by date
      },
      kennelCodes: ["hwh3"],
    },
    {
      name: "Worthy Winchester H3 Events Calendar",
      url: "https://worthyh3.com",
      type: "HTML_SCRAPER" as const,
      trustLevel: 8,
      scrapeFreq: "daily",
      scrapeDays: 180,
      config: {
        tribeEvents: true,
        kennelTag: "worthy-h3",
        upcomingOnly: true, // REQUIRED — the Tribe feed is forward-only; the adapter refuses to run without it
        haresFromOrganizers: true,
        runNumberFromRunTitle: true, // titles read "Run 2159 – <venue>"
        titleVenueSegment: true, // the title segment is a venue, not a title
      },
      kennelCodes: ["worthy-h3"],
    },
    {
      name: "Malvern H3 iCal Feed",
      url: "https://www.malvernhash.co.uk/hash-cal.ics",
      type: "ICAL_FEED" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 90, // rolling ~5-week forward feed
      config: {
        defaultKennelTag: "malvern-h3",
        upcomingOnly: true, // REQUIRED — rolling window ages runs off; reconcile would false-cancel them
        malvernH3RunNumbers: true, // #3002: the feed has none; read them from the site's runs log
      },
      kennelCodes: ["malvern-h3"],
    },
    {
      // Bare URL 301s to ".../c2h3-calendar.ics/"; safeFetch follows it.
      name: "Cheltenham & Cotswold H3 iCal Feed",
      url: "https://c2h3.co.uk/c2h3-calendar.ics",
      type: "ICAL_FEED" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 180, // rolling window reaches ~4 months back and ~3 months forward
      config: {
        defaultKennelTag: "c2h3-gb",
        upcomingOnly: true, // REQUIRED — rolling window ages runs off; reconcile would false-cancel them
        // "TORCHLIT" (winter torch-lit runs, venue TBC) is geocoded by the site into a
        // pin in mid-Wales; drop it. "TORCHLIT <real venue>, <address>" is kept.
        locationOmitIfMatches: ["^TORCHLIT(?:-[^,]*)?$"],
        // #2890: DESCRIPTION is a template that repeats the hares, an Apple Maps
        // link and the event URL; keep only the run notes ("Torchlit").
        descriptionStripPatterns: [String.raw`^Hare\(s\):`, String.raw`^Map:\s*https?://`, String.raw`^https?://c2h3\.co\.uk/\S*$`],
        // #2891: every DTEND is DTSTART + 2h, a generator default.
        ignoreEndTime: true,
        // #2892: /runs/ and /events/ pages redirect logged-out visitors to a login form.
        sourceUrlOverride: "https://c2h3.co.uk/upcoming-runs/",
      },
      kennelCodes: ["c2h3-gb"],
    },
    {
      // The kennel's own "subscribe" feed (redirects to /diary/). Harrier Central
      // mirrors this kennel too, but carries ~1 run — the site feed is authoritative.
      name: "Chichester H3 iCal Feed",
      url: "https://www.chihhh.org.uk/diary",
      type: "ICAL_FEED" as const,
      trustLevel: 7,
      scrapeFreq: "daily",
      scrapeDays: 1095, // rolling ~2-year window (back to Jan 2024) plus ~2 months forward
      config: {
        defaultKennelTag: "ch3-gb",
        upcomingOnly: true, // REQUIRED — rolling window ages runs off; reconcile would false-cancel them
        // Run number lives in the DESCRIPTION ("…/trashRun 1094 <br>…"); \b keeps "Run 1081a" unnumbered.
        // #2896: also accept the source's "Rin 1102" typo.
        runNumberPatterns: ["R[ui]n (\\d+)\\b"],
        // SUMMARY = "<hares/theme>  <OS grid ref> <venue>"; DESCRIPTION is links only.
        summaryGridRefVenue: true,
      },
      kennelCodes: ["ch3-gb"],
    },
  ];

