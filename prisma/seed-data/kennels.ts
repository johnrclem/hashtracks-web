/**
 * One structured schedule slot for a kennel — primary input to ScheduleRule rows.
 *
 * Use this for kennels with multi-cadence schedules (Hockessin: Wed/summer ↔
 * Sat/winter; KCH3: Sat + Wed-summer + Full-Moon-winter; Hogtown: biweekly Sat +
 * monthly Thu + monthly Fri) where the single legacy schedule slot on Kennel
 * silently misrepresents reality.
 *
 * MM-DD anchors on validFrom/validUntil wrap across years — "11-01" → "02-29" is
 * the wintertime cadence. Omit a rule for a hiatus period (don't encode hiatus
 * negatively). All fields except `rrule` are optional; only the calendar-rule
 * RRULE shapes the static-schedule adapter parses are accepted here
 * (FREQ=WEEKLY|MONTHLY, BYDAY with optional nth prefix, INTERVAL, BYMONTH).
 * Lunar cadences (`FREQ=LUNAR`) require phase + timezone metadata not
 * representable on this contract — declare those via `Source.config.lunar` on
 * a STATIC_SCHEDULE source row instead. Pass 3 rejects `FREQ=LUNAR` with a
 * clear warning so the mismatch is visible at backfill time.
 */
export interface KennelScheduleRuleSeed {
  rrule: string;             // e.g. "FREQ=WEEKLY;BYDAY=WE", "FREQ=MONTHLY;BYDAY=1SA"
  /**
   * Confidence override. Defaults to HIGH for a parseable RRULE (the seed author
   * wrote it explicitly). Set LOW for a non-projectable CADENCE sentinel
   * (`CADENCE=WEEKLY|BIWEEKLY|MONTHLY;BYDAY=XX`, `FREQ=LUNAR`) — Pass 3 stores it
   * verbatim and the projection engine renders it as "possible activity"
   * (date=null), never a specific date. Lets a kennel carry a dominant dated day
   * PLUS an occasional secondary weekday on the same kennel (e.g. Desert H3:
   * MEDIUM Monday + LOW occasional-Sunday). See docs/prediction-mixed-cadence-proposal.md.
   */
  confidence?: "HIGH" | "MEDIUM" | "LOW";
  startTime?: string;        // "HH:MM" 24h
  label?: string;            // "Summer", "Winter", "Full Moon Special"
  validFrom?: string;        // "MM-DD"
  validUntil?: string;       // "MM-DD"
  displayOrder?: number;     // Render order on kennel page; default 0
  anchorDate?: string;       // YYYY-MM-DD, for INTERVAL > 1 stability
  notes?: string;
}

export interface KennelSeed {
  kennelCode: string;
  shortName: string;
  fullName: string;
  region: string;
  country?: string;
  slug?: string;
  website?: string;
  scheduleDayOfWeek?: string;
  scheduleTime?: string;
  scheduleFrequency?: string;
  scheduleNotes?: string;
  // Multi-cadence schedule slots (#1390). When set, these are authoritative for
  // kennel-page display + Travel Mode projection; the flat scheduleDay/Time/Frequency
  // fields above remain for legacy kennels that haven't been migrated.
  scheduleRules?: KennelScheduleRuleSeed[];
  hashCash?: string;
  paymentLink?: string;        // Venmo/PayPal/CashApp URL
  facebookUrl?: string;
  instagramHandle?: string;
  twitterHandle?: string;
  discordUrl?: string;
  mailingListUrl?: string;
  whatsappUrl?: string;        // WhatsApp group/broadcast-channel URL (#1541)
  contactEmail?: string;
  contactName?: string;        // #1337
  // Profile fields surfaced from chrome-kennel audits (#1415).
  gm?: string;                  // Current GM (e.g., "Titty Kitty")
  hareRaiser?: string;          // Hare raiser (e.g., "Rock Hard")
  signatureEvent?: string;      // Annual event / turnover (e.g., "Humpin campout, June/July")
  founder?: string;             // Founder (e.g., "Wrap It Up")
  parentKennelCode?: string;    // kennelCode of parent/sponsor kennel
  foundedYear?: number;
  description?: string;
  logoUrl?: string;
  latitude?: number;
  longitude?: number;
  walkersWelcome?: boolean; // null/undefined = unknown; surfaces the "walkers welcome" badge
  dogFriendly?: boolean; // null/undefined = unknown; surfaces the "dog-friendly" badge
  // Applied when the seed creates the kennel. An existing kennel's hidden flag
  // is never null, so the seed's null-fill leaves it alone: change it with a
  // data migration.
  isHidden?: boolean;
}

export const KENNELS: KennelSeed[] = [
    // NYC area (hashnyc.com source)
    {
      kennelCode: "nych3", shortName: "NYCH3", fullName: "New York City Hash House Harriers", region: "New York City, NY",
      website: "https://hashnyc.com",
      logoUrl: "/kennel-logos/nych3.png",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      hashCash: "$3",
      foundedYear: 1984,
      contactEmail: "hareraiser@hashnyc.com",
      description:
        "New York City's original hash, hashing every Wednesday since 1984. " +
        "Hotline: +1-212-HASH-NYC (212.427.4692), option 3.",
      facebookUrl: "https://www.facebook.com/groups/nychash",
      instagramHandle: "nychashhouse",
    },
    {
      kennelCode: "brh3", shortName: "Brooklyn H3", fullName: "Brooklyn Hash House Harriers", region: "New York City, NY",
      logoUrl: "/kennel-logos/brh3.png",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Weekly",
      instagramHandle: "nychashhouse",
    },
    {
      // kennelCode stays "nah3" (immutable); slug pinned so the URL doesn't drift
      // when shortName changes. Old "NAH3" is retained as an alias. This kennel
      // stores only NASS-series events — display it as such (#1855 / #1858).
      kennelCode: "nah3", slug: "nah3", shortName: "NASS H3", fullName: "New Amsterdam Summer Sundays H3", region: "New York City, NY",
      website: "https://hashnyc.com",
      logoUrl: "/kennel-logos/hashnyc-umbrella.png",
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:00 PM", scheduleFrequency: "Random",
      scheduleNotes: "Random Saturdays or Sundays; mostly retired, runs occasional holiday and themed hashes (Friendsgiving, Super Bowl, Mardi Gras).",
      foundedYear: 1997,
      founder: "Paul Ashlin, Dogface & Joyce Saltalamachia",
      description:
        "Founded as New Amsterdam Summer Sunday H3 on 27 Apr 1997. Runs the outer " +
        "boroughs of NYC, Westchester, Northern New Jersey and beyond — \"the bits " +
        "the other kennels don't.\" Now mostly retired, running occasional themed " +
        "and holiday hashes on random weekend afternoons. Part of the NYC hash family.",
      contactEmail: "intrepidsquirrel@gmail.com",
      facebookUrl: "https://www.facebook.com/groups/hashnyc/",
      instagramHandle: "nychashhouse",
      gm: "Cheeky Bastard",
      hareRaiser: "What A C*nt",
    },
    { kennelCode: "knick", shortName: "Knick", fullName: "Knickerbocker Hash House Harriers", region: "New York City, NY" },
    {
      kennelCode: "lil", shortName: "LIL", fullName: "Long Island Lunatics Hash House Harriers", region: "Long Island, NY",
      website: "https://hashnyc.com",
      logoUrl: "/kennel-logos/lil.jpg",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Monthly",
      scheduleNotes: "Saturday near the full moon — LIRR-accessible starts. Check schedule for time.",
      foundedYear: 2012,
      hashCash: "$20",
      description: "Long Island's LIRR-friendly hash kennel — part of the HashNYC umbrella. Trails start near a Long Island Rail Road station on full-moon Saturdays. Hash cash is $20.",
    },
    {
      // #2650: `qbk` is Queens Black Knights H3 ONLY. Its "Queens #NNN" sibling
      // series (Queens H3, 1996–) moved to `queens-h3` below. The slug stays
      // "queens" because hashnyc.com itself serves QBK at /kennels/queens and
      // Queens H3 at /kennels/queens-h3 — and it keeps existing URLs working.
      kennelCode: "qbk", shortName: "QBK", slug: "queens", fullName: "Queens Black Knights Hash House Harriers", region: "New York City, NY",
      logoUrl: "/kennel-logos/qbk.png",
      website: "https://hashnyc.com", // #2649: umbrella site (already the tracked source); QBK has no dedicated site
      scheduleNotes: "Sporadic, plus the annual Queen's Birthday run on the second Saturday in June.", // hashnyc.com/kennels
      foundedYear: 2013, // QBK #1 "Inaugural R*n" 2013-04-12
      description: "Queens Black Knights Hash House Harriers — a sporadic Queens kennel in the HashNYC family, founded in April 2013 (the name is a Monty Python joke). Starts near public transit in Queens; best known for the annual Queen's Birthday run on the second Saturday in June.",
    },
    {
      // #2650: the original Queens H3 — split off `qbk`, whose page carried both
      // series. Ran biweekly Mondays in the early 2000s (#169–#242), then went
      // quiet; revival trails since (#244 2023 → #249 Jul 2026). hashnyc.com
      // lists it under "Dearly departed" ("Sporadic · Queens").
      kennelCode: "queens-h3", shortName: "Queens H3", fullName: "Queens Hash House Harriers", region: "New York City, NY",
      website: "https://hashnyc.com",
      logoUrl: "/kennel-logos/hashnyc-umbrella.png",
      scheduleNotes: "Sporadic.",
      foundedYear: 1996, // "Ten Year Anniversary! - Queens #232" on 2006-04-10
      description: "Queens Hash House Harriers — the original Queens kennel of the HashNYC family, founded in 1996. Ran every other Monday in the early 2000s; now sporadic, with occasional revival trails starting near public transit in Queens.",
      latitude: 40.7509, longitude: -73.9411,
    },
    { kennelCode: "si", shortName: "SI", fullName: "Staten Island Hash House Harriers", region: "New York City, NY" },
    { kennelCode: "columbia", shortName: "Columbia", fullName: "Columbia Hash House Harriers", region: "New York City, NY" },
    { kennelCode: "harriettes-nyc", shortName: "Harriettes", fullName: "Harriettes Hash House Harriers", region: "New York City, NY" },
    {
      kennelCode: "ggfm", shortName: "GGFM", fullName: "GGFM Hash House Harriers", region: "New York City, NY",
      logoUrl: "/kennel-logos/ggfm.gif",
      facebookUrl: "https://www.facebook.com/groups/198849596348/",
      scheduleFrequency: "Full Moon",
    },
    {
      kennelCode: "nawwh3", shortName: "NAWWH3", fullName: "New Amsterdam Weekend Wankers", region: "New York City, NY",
      website: "https://hashnyc.com",
      logoUrl: "/kennel-logos/hashnyc-umbrella.png",
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Originally biweekly Wednesdays at 7:00 PM, Oct–Apr (\"Winter Wednesdays\"); resurrected post-COVID as \"Weekend Wankers\" running Sundays at 2:00 PM.",
      foundedYear: 1997,
      founder: "Steamer & Four Wheel Drive",
      description:
        "Founded on 22 Oct 1997 as New Amsterdam Winter Wednesday H3, running " +
        "biweekly Wednesday evenings through the colder months. Resurrected after " +
        "COVID as the New Amsterdam Weekend Wankers, now hashing on Sundays at " +
        "2:00 PM. Part of the NYC hash family.",
      contactEmail: "intrepidsquirrel@gmail.com",
      facebookUrl: "https://www.facebook.com/groups/hashnyc/",
      instagramHandle: "nychashhouse",
      gm: "Howl at the Poon, Rapunzel",
      hareRaiser: "Momentarily Vertical",
    },
    {
      kennelCode: "drinking-practice-nyc", shortName: "Drinking Practice (NYC)", fullName: "NYC Drinking Practice", region: "New York City, NY",
      website: "https://hashnyc.com",
      logoUrl: "/kennel-logos/hashnyc-umbrella.png",
      parentKennelCode: "nych3",
      scheduleFrequency: "Irregular",
      scheduleNotes: "Variable days and times — bars, karaoke, brunch spots, even the occasional stoop party. Mostly weekday evenings.",
      foundedYear: 2025,
      contactEmail: "hareraiser@hashnyc.com",
      facebookUrl: "https://www.facebook.com/groups/hashnyc/",
      instagramHandle: "nychashhouse",
      description:
        "An NYC drinking-only mini-series — no actual hashing required — under the " +
        "NYC hash umbrella. Started February 2025. Locations vary from bars and " +
        "karaoke to brunch spots and stoop parties, typically on weekday evenings.",
    },
    // ===== UPSTATE NEW YORK =====
    // --- Syracuse ---
    {
      kennelCode: "soh4", shortName: "SOH4", fullName: "Syracuse On-On-Dog-A Hash House Harriers & Harriettes", region: "Syracuse, NY",
      website: "https://www.soh4.com/",
      logoUrl: "https://www.soh4.com/wp-content/uploads/2016/07/pint.png",
      facebookUrl: "https://www.facebook.com/soh4onon/",
      instagramHandle: "syrononh4",
      contactEmail: "syracusehashruns@gmail.com",
      scheduleDayOfWeek: "Monday", scheduleFrequency: "Weekly", scheduleTime: "6:09 PM",
      scheduleNotes: "Mondays 6:09 PM (Apr-Sep); Saturdays 2:09 PM (Oct-Mar).",
      hashCash: "$7", foundedYear: 2012,
      // Seasonal: the flat Monday fields became a year-round Monday rule, which mispredicted
      // every winter Saturday (#2837). 2026: Saturdays to Mar 28, Mondays Apr 6 → Oct 5
      // ("Last Regular Monday Trail" Sep 28), Saturdays from Oct 10, all at 2:09 PM.
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=MO", startTime: "18:09", label: "Summer", validFrom: "04-01", validUntil: "09-30", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SA", startTime: "14:09", label: "Winter", validFrom: "10-01", validUntil: "03-31", displayOrder: 1 },
      ],
      description: "Weekly hash in Central New York with seasonal schedule: Monday evenings in summer, Saturday afternoons in winter.",
      latitude: 43.05, longitude: -76.15,
    },
    // --- Capital District ---
    {
      kennelCode: "halvemein", shortName: "Halve Mein", fullName: "Halve Mein Hash House Harriers", region: "Capital District, NY",
      founder: "Dirtbag", mailingListUrl: "https://www.hmhhh.com/index.php?log=list.con",
      website: "https://www.hmhhh.com/",
      logoUrl: "https://www.hmhhh.com/hhlogo.gif",
      contactEmail: "halvemeinhash@gmail.com",
      scheduleFrequency: "Biweekly",
      scheduleNotes: "Every other Wednesday 6 PM (summer); every other Saturday 1 PM (winter); some special weekend events.",
      hashCash: "$5", foundedYear: 2000,
      description: "Albany/Saratoga area hash running every other week in the Capital District.",
      latitude: 42.81, longitude: -73.77,
    },
    // --- Ithaca ---
    {
      kennelCode: "ih3", shortName: "Ithaca H3", fullName: "Ithaca Hash House Harriers", region: "Ithaca, NY",
      logoUrl: "https://ithacah3.org/wp-content/uploads/2022/10/IH3-mug.png", founder: "Hollywood (co-founder Crotchsmear)",
      website: "http://ithacah3.org/hare-line/",
      facebookUrl: "https://www.facebook.com/IthacaH3/",
      contactEmail: "ih3goddess@gmail.com",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Biweekly", scheduleTime: "3:00 PM",
      scheduleNotes: "Every other Sunday. 3:00 PM during DST, 2:00 PM during Standard Time.",
      hashCash: "$7 (first-timers free)", foundedYear: 1988,
      description: "Biweekly Sunday runs in the Finger Lakes region since 1988.",
      latitude: 42.44, longitude: -76.50,
    },
    // --- Rochester ---
    {
      kennelCode: "flour-city", shortName: "Flour City H3", fullName: "Flour City Hash House Harriers", region: "Rochester, NY",
      website: "https://flourcityhhh.com/",
      logoUrl: "https://static1.squarespace.com/static/5159d000e4b0faeba238a2f8/t/5a43b07ae2c483652f03b5de/1514385531224/VerticalStacked-AllWhite-Transparent.png?format=1500w",
      contactEmail: "flourcitymismanagement@gmail.com",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Weekly", scheduleTime: "1:09 PM",
      scheduleNotes: "Thursdays 6:09 PM (Apr-Sep); Sundays 1:09 PM (Oct-Mar).",
      // Travel-prediction fix: seasonal swap (summer Thu / winter Sun) per the note + independent
      // history; the prior flat Sunday rule mis-projected the summer Thursday season.
      scheduleRules: [
        // Thursdays run into mid-October (switch to Sundays Oct 12 2025, ~Oct 18 2026), so the
        // summer window ends Oct 15, not Sep 30 (backtest 81% → 85%; clears a rule-drift flag).
        { rrule: "FREQ=WEEKLY;BYDAY=TH", startTime: "18:09", label: "Summer", validFrom: "04-01", validUntil: "10-15", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SU", startTime: "13:09", label: "Winter", validFrom: "10-16", validUntil: "03-31", displayOrder: 1 },
      ],
      hashCash: "$5", foundedYear: 1988,
      founder: "Ace (co-founder Moon)", // Half-Mind #361 (#3751)
      description: "Weekly hash in Rochester with seasonal schedule: Thursday evenings in summer, Sunday afternoons in winter.",
      latitude: 43.16, longitude: -77.61,
    },
    // --- Buffalo ---
    {
      kennelCode: "bh3", shortName: "Buffalo H3", fullName: "Buffalo Hash House Harriers", region: "Buffalo, NY",
      website: "https://hashinthebuff.com/",
      logoUrl: "/kennel-logos/bh3.gif",
      facebookUrl: "https://www.facebook.com/groups/1692560221019401/",
      contactEmail: "hashinthebuff@gmail.com",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Monthly", scheduleTime: "1:00 PM",
      // #3230: the kennel calendar has a First Friday hash every month (6 PM Apr–Oct, 5 PM Nov–Mar).
      scheduleNotes: "3rd Saturday monthly at 1:00 PM, plus a First Friday evening hash (6:00 PM April to October, 5:00 PM November to March).",
      hashCash: "$10", foundedYear: 1990,
      description: "Buffalo-area hash running since 1990, with a 3rd Saturday afternoon trail and a First Friday evening hash each month.",
      latitude: 42.89, longitude: -78.88,
    },
    // --- Hudson Valley ---
    {
      kennelCode: "hvh3-ny", shortName: "HVH3", fullName: "Hudson Valley Hash House Harriers", region: "New York",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Monthly", scheduleTime: "1:00 PM",
      scheduleNotes: "Monthly when active. Very sporadic -- runs may have months-long gaps.",
      hashCash: "$5", foundedYear: 2015,
      description: "Sporadic monthly runs in the Hudson Valley (Poughkeepsie/Kingston area).",
      latitude: 41.70, longitude: -73.93,
    },
    // Boston area (Google Calendar source)
    {
      kennelCode: "boh3", shortName: "Boston H3", fullName: "Boston Hash House Harriers", region: "Boston, MA",
      website: "https://bostonhash.com",
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:30 PM", scheduleFrequency: "Weekly",
      // Seasonal: summer Wednesdays (May–Oct), winter Sundays 2:30 PM (Nov–Apr) per 2yr history.
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=WE", label: "Summer", validFrom: "05-01", validUntil: "10-31", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SU", startTime: "14:30", label: "Winter", validFrom: "11-01", validUntil: "04-30", displayOrder: 1 },
      ],
      scheduleNotes: "Summer: Wednesdays (May–Oct). Winter: Sundays 2:30 PM (Nov–Apr).",
      logoUrl: "/kennel-logos/boh3.jpg",
      contactEmail: "bostonhash@gmail.com",
    },
    {
      kennelCode: "bobbh3", shortName: "B3H4", fullName: "Boston Ballbuster Hardcore Hash House Harriers", region: "Boston, MA",
      website: "https://bostonhash.com/about/kennels",
      instagramHandle: "bostonh3",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Monthly",
      hashCash: "$5 + 6-pack",
    },
    {
      kennelCode: "beantown", shortName: "Beantown", fullName: "Beantown City Hash House Harriers", region: "Boston, MA", hashCash: "$5", contactEmail: "HashCash@beantown.cityhash.org",
      // Seasonal (corrected — a prior fix wrongly flattened this to year-round Sunday):
      // summer Sundays 2:30 PM, winter Wednesdays 6:30 PM. The switches fall around Oct 20 and
      // Apr 20, not Oct 1 / May 1 (Sundays ran to Oct 12 2025 and Oct 18 2026; Wednesdays to
      // Apr 15 2026) — the month-boundary windows tripped rule-drift (#2837).
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Weekly",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=SU", startTime: "14:30", label: "Summer", validFrom: "04-21", validUntil: "10-20", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=WE", startTime: "18:30", label: "Winter", validFrom: "10-21", validUntil: "04-20", displayOrder: 1 },
      ],
    },
    {
      kennelCode: "bos-moon", shortName: "Boston Moon", fullName: "Boston Moon Hash House Harriers", region: "Boston, MA",
      scheduleFrequency: "Full Moon",
      instagramHandle: "bostonh3",
      twitterHandle: "bostonhash",
      // #3504: year and founder: Half-Mind #283; time and fee: the 2026 calendar entries.
      website: "https://www.bostonhash.com/about/kennels",
      foundedYear: 2002,
      founder: "theJizzMoppa",
      hashCash: "$5",
      scheduleTime: "6:30 PM",
      description: "Boston Moon (BMH3) runs once a month on or around the full moon — or some other time of the month. Wear a cranium cover to avoid moon burn!",
    },
    {
      kennelCode: "pink-taco", shortName: "Pink Taco Trotters", fullName: "Pink Taco Hash House Harriers", region: "Boston, MA",
      // foundedYear from the Boston Hash iCal: first event SUMMARY "PT2H3 (Ladies
      // Only Hash) #1" on DTSTART 20120514. hashCash "$5" from the 2025-04-15
      // event DESCRIPTION ("Hash Cash: $5"). No live website (the old Google Sites
      // page 404s) and no fixed run day (events fall on varied weekdays). (#2108)
      foundedYear: 2012, hashCash: "$5",
    },
    // Massachusetts (non-Boston)
    {
      kennelCode: "hvh3", shortName: "HVH3", fullName: "Happy Valley Hash House Harriers", region: "Pioneer Valley, MA",
      website: "https://happyvalleyh3.org/",
      // No verified fixed schedule (the former "Biweekly Thursday 6:30 PM" had
      // no provenance; see the disabled HVH3 static source in sources.ts).
      scheduleNotes: "No fixed schedule published — trails are announced in the Happy Valley H3 Facebook group.",
      foundedYear: 1999,
      description: "Hash House Harriers in Western Massachusetts since 1999.",
    },
    {
      kennelCode: "413h3", shortName: "413H3", fullName: "413 Hash House Harriers", region: "Pioneer Valley, MA",
      foundedYear: 2008,
      description: "Annual summer hash in Western Massachusetts.",
    },
    {
      kennelCode: "zigzag", shortName: "ZigZag", fullName: "Zig Zag Hash House Harriers", region: "Boston, MA",
      website: "https://www.meetup.com/zig-zag-hash-house-harriers/",
      hashCash: "$5", foundedYear: 2019,
      description: "Boston-area hash kennel.",
    },
    {
      kennelCode: "e4b", shortName: "E4B", fullName: "Eager 4 Beaver Hash House Harriers", region: "Boston, MA",
      description: "Boston-area hash kennel.",
    },
    {
      kennelCode: "nbh3", shortName: "NbH3", fullName: "Northboro Hash House Harriers", region: "Boston, MA",
      website: "https://www.northboroh3.com/",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Monthly", scheduleTime: "12:00 PM",
      scheduleNotes: "Trails usually start between noon and 1pm on weekends.",
      contactEmail: "hareraisernh3@gmail.com",
      foundedYear: 2010, hashCash: "$7",
      logoUrl: "/kennel-logos/nbh3.jpg",
      description: "We usually charge $7 per Trail to offset expenses, which are mostly due to BEER. Pay only for the trails you participate in. We hash in and around Worcester, MA USA. Trails usually start between noon and 1pm on the weekend.",
    },
    {
      kennelCode: "poofh3", shortName: "PooFH3", fullName: "PooFlingers Hash House Harriers", region: "Boston, MA",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Monthly", scheduleTime: "2:00 PM",
      description: "Monthly Saturday hashes throughout New England.",
    },
    // Vermont
    {
      kennelCode: "vth3", shortName: "Von Tramp H3", fullName: "Von Tramp Hash House Harriers", region: "Vermont",
      website: "https://www.vontramph3.com/",
      facebookUrl: "https://www.facebook.com/vontramph3",
      instagramHandle: "vontramph3",
      scheduleDayOfWeek: "Saturday", scheduleTime: "1:00 PM", scheduleFrequency: "Biweekly",
      foundedYear: 2021, hashCash: "$6.90",
      description: "Year-round biweekly Saturday trails in the Burlington, VT area.",
      latitude: 44.4759, longitude: -73.2121,
    },
    {
      kennelCode: "burlyh3", shortName: "BurlyH3", fullName: "Burlington Hash House Harriers", region: "Vermont",
      website: "https://www.burlingtonh3.com/",
      logoUrl: "/kennel-logos/burlyh3.png",
      facebookUrl: "https://www.facebook.com/BurlingtonH3/",
      instagramHandle: "burlingtonh3",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      foundedYear: 2000, hashCash: "$6.90",
      description: "Weekly Wednesday evening trails in Burlington, VT. Seasonal: April through October.",
      latitude: 44.4759, longitude: -73.2121,
    },
    // Connecticut
    {
      kennelCode: "narwhal-h3", shortName: "Narwhal H3", fullName: "Narwhal Hash House Harriers", region: "Connecticut",
      facebookUrl: "https://www.facebook.com/HashNarwhal/",
      contactEmail: "narwhalh3@gmail.com",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Monthly",
      description: "Monthly Sunday hash in the New London, CT area.",
      latitude: 41.356, longitude: -72.101,
    },
    {
      kennelCode: "sbh3-ct", shortName: "Skull & Boners", fullName: "Skull & Boners Hash House Harriers", region: "Connecticut",
      contactEmail: "SkullAndBonersH3@gmail.com",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Monthly",
      scheduleNotes: "21+ only.",
      foundedYear: 2013,
      description: "Monthly Sunday hash in the New Haven, CT area. 21+ only.",
      latitude: 41.308, longitude: -72.928,
    },
    {
      kennelCode: "rgh3", shortName: "Rotten Groton H3", fullName: "Rotten Groton Hash House Harriers", region: "Connecticut",
      facebookUrl: "https://www.facebook.com/rottengrotonh3/",
      contactEmail: "rottengrotonh3@gmail.com",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly",
      description: "Biweekly Saturday hash in southeastern Connecticut.",
      latitude: 41.350, longitude: -72.079,
    },
    // Rhode Island
    {
      kennelCode: "rih3", shortName: "Rhode Island H3", fullName: "Rhode Island Hash House Harriers", region: "Rhode Island",
      website: "https://rih3.com/",
      facebookUrl: "https://www.facebook.com/groups/120140164667510/",
      contactEmail: "basket@rih3.com",
      foundedYear: 1986,
      logoUrl: "/kennel-logos/rih3.gif",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      description: "Weekly Monday evening trails across Rhode Island. Year-round, all weather.",
      latitude: 41.824, longitude: -71.413,
    },
    // New Jersey
    {
      kennelCode: "summit", shortName: "Summit", fullName: "Summit Hash House Harriers", region: "North NJ",
      scheduleDayOfWeek: "Saturday", scheduleTime: "3:00 PM", scheduleFrequency: "Weekly",
      // Seasonal (corrected — a prior fix wrongly flattened this to year-round Saturday):
      // summer Mondays 7 PM (Jun–Aug), winter Saturdays 3 PM (Sep–May). 2yr independent history is
      // Monday-dominant Jun–Aug, Saturday-dominant Sep–May.
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=MO", startTime: "19:00", label: "Summer", validFrom: "06-01", validUntil: "08-31", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SA", startTime: "15:00", label: "Winter", validFrom: "09-01", validUntil: "05-31", displayOrder: 1 },
      ],
      scheduleNotes: "Summer: Mondays 7 PM (Jun–Aug). Winter: Saturdays 3 PM (Sep–May).",
    },
    {
      kennelCode: "sfm", shortName: "Summit Full Moon", fullName: "Summit Full Moon H3", region: "North NJ",
      scheduleFrequency: "Full Moon",
    },
    { kennelCode: "asssh3", shortName: "ASSSH3", fullName: "All Seasons Summit Shiggy H3", region: "North NJ" },
    {
      kennelCode: "nose-h3", shortName: "NOSE H3", fullName: "North Of Seventy Eight Hash House Harriers",
      region: "North NJ",
      scheduleDayOfWeek: "Thursday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Summer (May–Oct): Thursdays 7pm. Winter (Nov–Apr): Wednesdays 7pm.",
      facebookUrl: "https://www.facebook.com/groups/NOSEHash",
      contactEmail: "anallickitall@gmail.com",
      foundedYear: 2014,
      description: "Active weekly kennel in North NJ (north of I-78). Runs flip from Thursdays in summer to Wednesdays in winter. Founded in 2014 by Twatever; parented by Rome H3. Hotline: 973.627.2575.",
    },
    {
      kennelCode: "rumson", shortName: "Rumson", fullName: "Rumson Hash House Harriers", region: "New Jersey",
      scheduleDayOfWeek: "Saturday", scheduleTime: "10:17 AM", scheduleFrequency: "Weekly",
      facebookUrl: "https://www.facebook.com/p/Rumson-H3-100063637060523/",
      description: "Weekly Saturday morning trail in the Rumson area. Email mecovitz@gmail.com for location info.",
    },
    {
      kennelCode: "princeton-h3", shortName: "Princeton H3", fullName: "Princeton Hash House Harriers",
      region: "New Jersey",
      website: "https://princetonol.com/groups/phhh/",
      facebookUrl: "https://www.facebook.com/groups/PrincetonHHH",
      contactEmail: "charlessnellings@gmail.com",
      foundedYear: 1979,
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Biweekly",
      description: "Central New Jersey's hash kennel. Runs on the 2nd Sunday (Regular Hash) and 4th Sunday (MDL Hash) of each month.",
    },
    // Philadelphia
    {
      kennelCode: "bfm", shortName: "BFM", fullName: "Ben Franklin Mob H3", region: "Philadelphia, PA",
      website: "https://benfranklinmob.com",
      scheduleDayOfWeek: "Thursday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      hashCash: "$10",
      foundedYear: 2004,
      logoUrl: "https://benfranklinmob.com/wp-content/uploads/2024/03/cropped-bencircle.png",
      instagramHandle: "benfranklinmob",
      facebookUrl: "https://www.facebook.com/groups/bfmh3",
      contactEmail: "bfmhash@gmail.com",
      description: "The Ben Franklin Mob Hash House Harriers (BFMH3) is a Philadelphia-based chapter of the Hash House Harriers.",
    },
    {
      kennelCode: "philly-h3", shortName: "Philly H3", fullName: "Philly Hash House Harriers", region: "Philadelphia, PA",
      website: "https://hashphilly.com/nexthash/",
      // foundedYear + facebookUrl from the hashphilly.com homepage ("Since 1977";
      // sole social link is the FB group). No card-usable logo (homepage exposes
      // only a low-res favicon) and no standing hashCash ("Hash Cash: TBD"). (#2097)
      foundedYear: 1977,
      facebookUrl: "https://www.facebook.com/groups/4054701031522819",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Weekly",
      // Independent GCal history runs on the 2nd + 4th Saturday only (24/24, Jun–Nov 2026);
      // the flat "Weekly" rule mis-predicted every other Saturday (Travel ledger 0 HIT / 13 MISS).
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=2SA", startTime: "14:00", confidence: "MEDIUM", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=4SA", startTime: "14:00", confidence: "MEDIUM", displayOrder: 1 },
      ],
    },
    // Chicago area (Chicagoland Google Calendar aggregator)
    {
      kennelCode: "ch3", shortName: "Chicago H3", fullName: "Chicago Hash House Harriers", region: "Chicago, IL",
      website: "https://chicagohash.org", foundedYear: 1978,
      logoUrl: "https://chicagohash.org/wp-content/uploads/2017/02/logo.png",
      facebookUrl: "https://www.facebook.com/groups/10638781851/",
      twitterHandle: "chicagoh3",
      contactEmail: "chicagohash@gmail.com",
      hashCash: "$10",
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:00 PM", scheduleFrequency: "Weekly",
      // #3312: chicagohash.org says every Sunday; 2026 summer ran 22 Sundays, 2 Mondays.
      scheduleNotes: "Every Sunday at 2:00 PM, year-round.",
      founder: "Sir Guy of Guy", // #3310: chicagohash.org founding page
      description: "Chicago's original kennel, founded June 19, 1978. Weekly Sunday afternoon runs.",
    },
    {
      kennelCode: "th3", shortName: "Thirstday H3", fullName: "Thirstday Hash House Harriers", region: "Chicago, IL",
      website: "https://chicagoth3.com", foundedYear: 2003,
      logoUrl: "/kennel-logos/th3.png", // self-hosted from chicagoth3.com header (th3-logo.png)
      scheduleDayOfWeek: "Thursday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      description: "Weekly Thursday evening hash. 7 PM meet, 7:30 on-out. Urban trails accessible via public transit.",
    },
    {
      kennelCode: "cfmh3", shortName: "CFMH3", fullName: "Chicago Full Moon Hash House Harriers", region: "Chicago, IL",
      website: "https://www.hhhinchicago.com", foundedYear: 1987,
      facebookUrl: "https://www.facebook.com/groups/570636943051356/",
      contactEmail: "H3HornEH3@aol.com",
      hashCash: "$5",
      scheduleFrequency: "Monthly", scheduleNotes: "Evenings near the full moon",
      // #3576: Half-Mind #251.
      founder: "Downwind (co-founders Horn-E, Cosmo)",
      parentKennelCode: "ch3",
      description: "Monthly hash near the full moon (est. 1987). Day of week varies with the lunar cycle. Prelaid A-to-A trails of about 4–5 miles from local pubs, with a small mixed pack; visitors welcome.",
    },
    {
      kennelCode: "fcmh3", shortName: "FCMH3", fullName: "First Crack of the Moon Hash House Harriers", region: "Chicago, IL",
      foundedYear: 1999, website: "https://hhhinchicago.com/", hashCash: "$5",
      facebookUrl: "https://www.facebook.com/groups/570636943051356/",
      scheduleFrequency: "Monthly", scheduleNotes: "Evenings near the new moon",
      description: "Monthly hash near the new moon. Sister kennel to Chicago Full Moon H3.",
    },
    {
      kennelCode: "bdh3", shortName: "Big Dogs H3", fullName: "Big Dogs Hash House Harriers", region: "Chicago, IL",
      facebookUrl: "https://www.facebook.com/groups/137255643022023/",
      foundedYear: 2005,
      scheduleFrequency: "Monthly", scheduleNotes: "2nd Saturday afternoon",
      description: "Monthly 2nd Saturday afternoon hash. Off-the-beaten-path trails.",
    },
    {
      kennelCode: "bmh3", shortName: "Bushman H3", fullName: "Bushman Hash House Harriers", region: "Chicago, IL",
      website: "https://www.hhhinchicago.com",
      facebookUrl: "https://www.facebook.com/groups/335697166557851/",
      contactEmail: "H3HornEH3@aol.com",
      // #3388: Half-Mind listing #560 (first hash 2005-06-18; parent Chicago Full Moon H3).
      foundedYear: 2005,
      founder: "Horn-E",
      parentKennelCode: "cfmh3",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "3rd Saturday afternoon",
      hashCash: "$5",
      description: "Monthly 3rd Saturday afternoon hash. All-woods trails in Cook County Forest Preserves.",
    },
    {
      kennelCode: "2ch3", shortName: "2CH3", fullName: "Second City Hash House Harriers", region: "Chicago, IL",
      facebookUrl: "https://www.facebook.com/groups/secondcityhhh",
      scheduleFrequency: "Irregular",
      description: "Runs on an as-desired basis. Trails typically further from city center.",
    },
    {
      kennelCode: "wwh3", shortName: "Whiskey Wed H3", fullName: "Whiskey Wednesday Hash House Harriers", region: "Chicago, IL",
      website: "http://www.whiskeywednesdayhash.org",
      facebookUrl: "https://www.facebook.com/groups/wwwhhh",
      scheduleFrequency: "Monthly", scheduleNotes: "Last Wednesday evening, 7:00 PM.",
      hashCash: "Free",
      description: "Monthly last Wednesday evening hash. Free to runners. Features whiskey.",
    },
    {
      kennelCode: "4x2h4", shortName: "4X2H4", fullName: "4x2 Hash House Harriers and Harriettes", region: "Chicago, IL",
      // website: 4x2h4.org is dead (curl exit 28). FB group is the active channel.
      facebookUrl: "https://www.facebook.com/groups/833761823403207",
      scheduleDayOfWeek: "Tuesday", scheduleTime: "6:30 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "1st Tuesday. $2 hash cash, 4 miles, 2 beers.", hashCash: "$2",
      description: "Monthly 1st Tuesday evening hash. $2 hash cash, ~4 mile trail, 2 beers, brief circle.",
      foundedYear: 2015,
      founder: "Snotcho Mama",
      parentKennelCode: "wwh3",
    },
    {
      kennelCode: "rth3", shortName: "Ragtime H3", fullName: "Ragtime Hash House Harriers", region: "Chicago, IL",
      facebookUrl: "https://www.facebook.com/groups/213336255431069/",
      scheduleFrequency: "Irregular", scheduleNotes: "Brunch hash, various Saturdays",
      description: "Brunch hash on various Saturdays, late morning.",
    },
    {
      kennelCode: "dlh3", shortName: "DLH3", fullName: "Duneland Hash House Harriers", region: "South Shore, IN",
      facebookUrl: "https://www.facebook.com/groups/SouthShoreHHH/",
      scheduleFrequency: "Irregular",
      description: "NW Indiana hash considered part of the Chicagoland community. Irregular schedule.",
    },
    {
      kennelCode: "c2b3h4", shortName: "C2B3H4", fullName: "Chicago Ballbuster Hash House Harriers",
      region: "Chicago, IL",
      scheduleDayOfWeek: "Saturday", scheduleTime: "10:30 AM", scheduleFrequency: "Monthly",
      scheduleNotes: "Roughly 4th Saturday morning",
      hashCash: "$5", foundedYear: 2025,
      description: "Chicago's long-distance hash: mostly live-laid trails of at least 6.9 miles. Sister kennel to Boston's B3H4, started by hashers who moved from Boston.",
    },
    // DC / DMV area
    {
      kennelCode: "ewh3", shortName: "EWH3", fullName: "Everyday is Wednesday Hash House Harriers", region: "Washington, DC",
      website: "https://www.ewh3.com", foundedYear: 1999,
      logoUrl: "https://www.ewh3.com/wp-content/uploads/2018/01/EWH3_logo-No-Background.png",
      scheduleDayOfWeek: "Thursday", scheduleTime: "6:45 PM", scheduleFrequency: "Weekly",
      discordUrl: "https://tinyurl.com/ewh3discord",
      // #3695: ewh3.com/join-us, its footer and trail posts; founder and parent: Half-Mind #169.
      contactEmail: "ewh3info@gmail.com",
      mailingListUrl: "https://groups.google.com/g/everydayiswednesday",
      hashCash: "$10",
      founder: "JAGQueen (co-founder Transparent D)",
      parentKennelCode: "wh4",
      signatureEvent: "WIE Weekend (spring)",
      walkersWelcome: true,
      description: "Weekly Thursday evening hash in DC. One of the largest and most active DC kennels (est. 1999).",
    },
    {
      kennelCode: "shith3", shortName: "SHITH3", fullName: "So Happy It's Tuesday Hash House Harriers", region: "Northern Virginia",
      website: "https://shith3.com", foundedYear: 2002,
      logoUrl: "https://shith3.com/img/sohappyits.png",
      facebookUrl: "https://www.facebook.com/groups/756148277731360/",
      scheduleDayOfWeek: "Tuesday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      description: "Weekly Tuesday evening hash in Northern Virginia / DC Metro. All live trails (est. 2002).",
    },
    {
      kennelCode: "cch3", shortName: "Charm City H3", fullName: "Charm City Hash House Harriers", region: "Baltimore, MD",
      website: "https://charmcityh3.com",
      logoUrl: "https://charmcityh3.com/wp-content/uploads/2017/04/cropped-round-seal-192x192.png",
      facebookUrl: "https://www.facebook.com/CharmCityH3",
      hashCash: "$10",
      scheduleFrequency: "Biweekly", scheduleNotes: "Alternating Friday 7:00 PM and Saturday afternoons",
      // #3327: Half-Mind #706 only (verification not recorded).
      foundedYear: 2011, founder: "ATM (co-founders She Has Small Hands, Regurgasex, Im Tho Thor)", parentKennelCode: "bah3",
      description: "Biweekly hash in Baltimore, alternating Friday evenings and Saturday afternoons.",
    },
    {
      kennelCode: "w3h3", shortName: "W3H3", fullName: "Wild and Wonderful Wednesday Hash House Harriers", region: "Jefferson County, WV",
      website: "https://sites.google.com/view/w3h3",
      facebookUrl: "https://www.facebook.com/groups/273947756839837/",
      foundedYear: 2019, // #2610: W3H3 Hareline sheet, Hash #1 "W3H3 Inaugural Hash!!!" 06/12/2019
      contactEmail: "w3h3hareraiser@gmail.com", // #2610: hareraiser contact, W3H3 Hareline sheet header
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:09 PM", scheduleFrequency: "Weekly",
      description: "Weekly Wednesday 6:09 PM hash in Jefferson County, West Virginia (Harpers Ferry area).",
      latitude: 39.32, longitude: -77.87,
    },
    {
      kennelCode: "dch4", shortName: "DCH4", fullName: "DC Harriettes and Harriers Hash House", region: "Washington, DC",
      website: "http://www.dch4.org", foundedYear: 1978, // NOSONAR — HTTPS fails certificate verification; HTTP is the reachable surface (#3545)
      logoUrl: "/kennel-logos/dch4.png",
      facebookUrl: "https://www.facebook.com/groups/dch4hashhouse",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Weekly",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=SA;BYMONTH=4,5,6,7,8,9", startTime: "15:00", label: "Summer", validFrom: "04-01", validUntil: "09-30", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SA;BYMONTH=10,11,12,1,2,3", startTime: "14:00", label: "Winter", validFrom: "10-01", validUntil: "03-31", displayOrder: 1 },
      ],
      scheduleNotes: "About 3:00 PM April to September, 2:00 PM in winter",
      // #3545, #3543: dch4.org posts and history page; email: Hash Rego event page. https://dch4.org serves a certificate for another host.
      contactEmail: "dch4hashhouse@gmail.com",
      hashCash: "$7",
      founder: "Naoe Hiruta",
      description: "Weekly Saturday afternoon hash in the Washington, DC area. Founded in 1978 as a female-only kennel; co-ed since the early 1980s.",
    },
    {
      kennelCode: "wh4", shortName: "White House H3", fullName: "White House Hash House Harriers", region: "Washington, DC",
      website: "https://whitehousehash.com", foundedYear: 1987,
      facebookUrl: "https://www.facebook.com/groups/1719732354904792",
      hashCash: "$10", // regular weekly trail fee (hashrego.com/kennels/WH4); the $160 campout rego is separate
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Weekly",
      scheduleNotes: "3:00 PM Labor Day–Memorial Day, 5:00 PM Memorial Day–Labor Day",
      description: "Weekly Sunday hash in the DC/NoVA area (est. 1987). 2100+ trails.",
    },
    {
      kennelCode: "bah3", shortName: "BAH3", fullName: "Baltimore Annapolis Hash House Harriers", region: "Baltimore, MD",
      website: "https://www.bah3.org",
      logoUrl: "https://lh3.googleusercontent.com/sitesv/APaQ0SSucYaZkcO7GC7BlT8OXRH9YojrWGQqsXTQ0euCA3FIaQisokS_NqUzdXzeCozPE4ERZwS2xTQtpo4ofzFVYJh62L6agOS8aj261HbtJYpS4ng_ekpjln9XrFZBfWypgM-LEynRgLqSSlhP6XesBg_MS9q1hk0lkTiOunVD6A-dsngliBNQh8CzqdM=w16383",
      contactEmail: "bahhh.gm@gmail.com",
      foundedYear: 1994,
      scheduleDayOfWeek: "Sunday", scheduleTime: "3:00 PM", scheduleFrequency: "Weekly",
      description: "Weekly Sunday 3 PM hash in the Baltimore/Annapolis area. Annapolis hash created 1986, Baltimore 1990, merged as BAH3 in 1994.",
    },
    {
      kennelCode: "mvh3", shortName: "MVH3", fullName: "Mount Vernon Hash House Harriers", region: "Washington, DC",
      website: "https://www.dchashing.org/mvh3/", foundedYear: 1985,
      facebookUrl: "https://www.facebook.com/groups/118155668390181",
      scheduleDayOfWeek: "Saturday", scheduleTime: "10:00 AM", scheduleFrequency: "Weekly",
      description: "Weekly Saturday 10 AM hash in the DC metro area (est. 1985).",
    },
    {
      kennelCode: "ofh3", shortName: "OFH3", fullName: "Old Frederick Hash House Harriers", region: "Frederick, MD",
      website: "https://www.ofh3.com", foundedYear: 2000,
      contactEmail: "ichy.h3@gmail.com",
      gm: "Penis Fly Trap, Nightmare on Ohm Street, and Co.",
      hareRaiser: "FUCK, Enterthighs, and Co.",
      hashCash: "$5 (virgins free)",
      scheduleDayOfWeek: "Saturday",
      scheduleFrequency: "Monthly", scheduleNotes: "2nd Saturday, 10:30 AM sign-in, 11:00 AM hares away",
      description: "Monthly 2nd Saturday hash in Frederick, western Maryland (est. ~2000).",
    },
    {
      kennelCode: "dcfmh3", shortName: "DCFMH3", fullName: "DC Full Moon Hash House Harriers", region: "Washington, DC",
      foundedYear: 1989, founder: "Rambo",
      website: "https://sites.google.com/site/dcfmh3/home",
      scheduleFrequency: "Monthly", scheduleNotes: "Friday/Saturday on or near the full moon",
      contactEmail: "dcfullmoonh3@gmail.com",
      signatureEvent: "Tour Duh Hash",
      description: "Monthly hash on or near the full moon — the 'Gathering of the Clans' hosted by rotating DC-area kennels.",
      logoUrl: "/kennel-logos/dcfmh3.png",
    },
    {
      kennelCode: "gfh3", shortName: "GFH3", fullName: "Great Falls Hash House Harriers", region: "Northern Virginia",
      // No website: gfh3.org now belongs to a gambling site.
      facebookUrl: "https://www.facebook.com/groups/233500586739346",
      foundedYear: 1982,
      // The club's group: weekly, Wednesdays "usually at 7 pm" in spring and summer, Saturdays "at
      // different times" in fall and winter. The Apr/Oct switch is an approximation.
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=WE;BYMONTH=4,5,6,7,8,9", startTime: "19:00", label: "Summer", validFrom: "04-01", validUntil: "09-30", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SA;BYMONTH=10,11,12,1,2,3", label: "Winter", validFrom: "10-01", validUntil: "03-31", displayOrder: 1 },
      ],
      scheduleNotes: "Wednesdays, usually 7:00 PM, in spring and summer; Saturdays, at varying times, in fall and winter.",
      description: "Seasonal schedule: Wednesday evenings (spring/summer), Saturday afternoons (fall/winter). Est. 1982, 1400+ runs.",
      // Hash Rego's "GFH3" account is Great Falls, MT, not this kennel
      // (migration 20261119000000_hashrego_link_repair).
    },
    {
      kennelCode: "dch3", shortName: "DCH3", fullName: "DC Hash House Harriers", region: "Washington, DC",
      facebookUrl: "https://www.facebook.com/DCHashHouseHarriers/",
      foundedYear: 1972,
      // Half-Mind's schedule, undated: its Facebook Page has been silent since 31 Jul 2026. The Apr/Oct
      // switch is an approximation.
      scheduleRules: [
        { rrule: "CADENCE=WEEKLY;BYDAY=MO", startTime: "19:00", confidence: "LOW", label: "Summer", validFrom: "04-01", validUntil: "09-30", displayOrder: 0 },
        { rrule: "CADENCE=WEEKLY;BYDAY=SA", startTime: "15:00", confidence: "LOW", label: "Winter", validFrom: "10-01", validUntil: "03-31", displayOrder: 1 },
      ],
      scheduleNotes: "Mondays 7:00 PM in summer; Saturdays 3:00 PM in winter.",
      description: "The original DC kennel (est. 1972). Men only. Monday evenings in summer, Saturday afternoons in winter.",
    },
    {
      kennelCode: "oth4", shortName: "OTH4", fullName: "Over the Hump Hash House Harriers", region: "Washington, DC",
      facebookUrl: "https://www.facebook.com/share/g/6ZoFa1A5jD7Ukiv9/",
      foundedYear: 1991,
      scheduleFrequency: "Biweekly", scheduleNotes: "Sunday 2:00 PM + Wednesday 7:00 PM",
      description: "Biweekly Sunday 2 PM and Wednesday 7 PM hashes (est. 1991).",
    },
    {
      kennelCode: "smuttycrab", shortName: "SMUTTyCrab", fullName: "SMUTTy Crab Hash House Harriers", region: "Southern Maryland",
      website: "http://smuttycrabh3.com", foundedYear: 2007,
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly",
      scheduleNotes: "Every other Saturday, usually 1:00 PM. The next trail is posted on the website.",
      description: "Biweekly Saturday 1 PM hash in Southern Maryland (est. 2007).",
    },
    {
      kennelCode: "hillbillyh3", shortName: "HillbillyH3", fullName: "Hillbilly Hash House Harriers", region: "Washington, DC",
      website: "https://sites.google.com/site/hillbillyh3/home",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Twice monthly", scheduleNotes: "Sundays, ~12:00 PM (3:00 PM in summer).",
      description: "Twice-monthly Sunday hash in the DC metro / western Maryland area.",
    },
    {
      kennelCode: "dcrt", shortName: "DCRT", fullName: "DC Red Tent Harriettes", region: "Washington, DC",
      website: "https://sites.google.com/site/dcredtent/",
      facebookUrl: "https://m.facebook.com/groups/636027323156298/",
      scheduleFrequency: "Monthly", scheduleNotes: "Sunday 10:00 AM. Ladies only.",
      description: "Monthly Sunday 10 AM ladies-only hash in DC.",
    },
    {
      kennelCode: "h4", shortName: "Hangover H3", fullName: "Hangover Hash House Harriers", region: "Washington, DC",
      logoUrl: "https://digitalpress.fra1.cdn.digitaloceanspaces.com/g980uce/2023/01/23031203_116278865807130_134772556467493425_n-2.jpg", hashCash: "$7", founder: "Grinding Nemo (co-founders Pebbles for Pussy, G.T.O.)", parentKennelCode: "mvh3",
      website: "https://hangoverhash.com", foundedYear: 2012,
      facebookUrl: "https://www.facebook.com/groups/shiggy",
      instagramHandle: "hangoverhash",
      twitterHandle: "hangoverhash",
      scheduleFrequency: "Monthly", scheduleNotes: "Sunday 10:00 AM",
      description: "Monthly Sunday 10 AM hash in the DC metro area since 2012, with a Saturday prelube, three trail lengths (Penguin, Turkey, Eagle) and brunch afterwards.",
    },
    {
      kennelCode: "fuh3", shortName: "FUH3", fullName: "Fredericksburg Urban Hash House Harriers", region: "Fredericksburg, VA",
      // fuh3.net is a parked domain since 2026. The schedule is Half-Mind listing 468 ("Alive and
      // Verified"); neither it nor the club's private group says which Saturdays, so nothing is dated.
      facebookUrl: "https://www.facebook.com/groups/fuh3va",
      foundedYear: 2013,
      scheduleDayOfWeek: "Saturday", scheduleTime: "3:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Every other Saturday. Dates and start locations are posted in the Facebook group.",
      description: "Every-other-Saturday hash in Fredericksburg, VA (~50 miles south of DC). First run in 1995; restarted in 2013.",
    },
    {
      kennelCode: "dcph4", shortName: "DCPH4", fullName: "DC Powder/Pedal/Paddle Hounds", region: "Washington, DC",
      facebookUrl: "https://www.facebook.com/groups/DCPH4/",
      scheduleFrequency: "Quarterly", scheduleNotes: "Multi-sport hash (skiing, biking, paddling)",
      description: "Multi-sport hash (skiing, biking, paddling). Quarterly schedule.",
    },
    // San Francisco Bay Area (sfh3.com MultiHash platform)
    {
      kennelCode: "sfh3", shortName: "SF H3", fullName: "San Francisco Hash House Harriers", region: "San Francisco, CA",
      website: "https://www.sfh3.com", foundedYear: 1982,
      facebookUrl: "https://www.facebook.com/sfhash",
      twitterHandle: "sfh3",
      discordUrl: "https://discord.gg/eGRZMFfHtC",
      // #2256: stable, token-free logo from the source header (verified 200 image/png).
      logoUrl: "https://www.sfh3.com/local/images/newlogo-square-172-sharpened.png",
      // #2256: the source's only public contact is the hare-line raiser address
      // (per-run "I want to hare" mailto links). Used as the kennel contact.
      contactEmail: "hareraiser@sfh3.com",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:15 PM", scheduleFrequency: "Weekly",
      description: "The flagship Bay Area kennel (est. 1982). Weekly Monday evening runs in San Francisco. Hosts the sfh3.com Bay Area kennel directory.",
    },
    {
      kennelCode: "gph3", shortName: "GPH3", fullName: "Gypsies in the Palace Hash House Harriers", region: "San Francisco, CA",
      foundedYear: 1993, founder: "Tongueless (co-founders Snakeless, Crab Claws, Fits In Kalal)", parentKennelCode: "sfh3", hashCash: "$5",
      website: "https://www.gypsiesh3.com",
      twitterHandle: "gypsiesh3",
      scheduleDayOfWeek: "Thursday", scheduleTime: "6:15 PM", scheduleFrequency: "Weekly",
      description: "Traditional Thursday night hash in San Francisco, running since 1993.",
    },
    {
      kennelCode: "ebh3", shortName: "East Bay H3", fullName: "East Bay Hash House Harriers", region: "Oakland, CA",
      website: "https://www.ebh3.com",
      logoUrl: "https://www.ebh3.com/local/images/ebh3/apple-touch-icon-ebh3.png",
      facebookUrl: "https://www.facebook.com/groups/Ebhhh/",
      contactEmail: "hareraiser@ebh3.com",
      mailingListUrl: "https://mail.ebh3.com/mailman/listinfo/ebh3-hashers",
      scheduleDayOfWeek: "Sunday", scheduleTime: "1:00 PM", scheduleFrequency: "Biweekly",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SU", anchorDate: "2026-06-07", startTime: "13:00" }],
      hashCash: "$6",
      foundedYear: 1979,
      // #3466: Half-Mind #105 (verified 2026-10-17).
      founder: "Old English (co-founder)",
      parentKennelCode: "motherh3",
      description: "One of the longest-running active hashes in the U.S., founded in 1979 (originally as the Alamo H3). Biweekly Sunday afternoon runs through East Bay open-space and parks, usually live trails, with circle and on-on-on at a nearby pub afterwards.",
    },
    {
      kennelCode: "svh3", shortName: "SVH3", fullName: "Silicone Valley Hash House Harriers", region: "San Jose, CA",
      website: "https://svh3.com",
      logoUrl: "https://svh3.com/local/images/svh3/svh3-color-logo-scaled-trimmed.png",
      facebookUrl: "https://www.facebook.com/SIliconeValleyHash",
      twitterHandle: "SiliconValleyH3",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly",
      hashCash: "$6",
      description: "Biweekly Saturday afternoon runs from South Bay to mid-peninsula. Run #1266+. Note: deliberate 'Silicone' spelling.",
    },
    {
      kennelCode: "fhac-u", shortName: "FHAC-U", fullName: "FHAC-U Hash House Harriers", region: "San Jose, CA",
      website: "https://svh3.com",
      scheduleDayOfWeek: "Thursday", scheduleTime: "6:30 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Alternates Thursdays with Agnews",
      hashCash: "$7",
      description: "Biweekly Thursday evening traditional hash in the South Bay. Shorter trails, more pubs. Alternates with Agnews.",
    },
    {
      kennelCode: "agnews", shortName: "Agnews", fullName: "Agnews State Hash House Harriers", region: "San Jose, CA",
      website: "https://svh3.com",
      facebookUrl: "https://www.facebook.com/SIliconeValleyHash",
      twitterHandle: "SiliconValleyH3",
      contactEmail: "hareraiser@svh3.com",
      hashCash: "$6.00",
      scheduleDayOfWeek: "Thursday", scheduleTime: "6:30 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Alternates Thursdays with FHAC-U",
      description: "Biweekly Thursday evening hash in the South Bay. Longer trails, more family-friendly. Alternates with FHAC-U.",
      foundedYear: 1984,
      founder: "No Hands",
      parentKennelCode: "svh3",
    },
    {
      kennelCode: "barh3", shortName: "BARH3", fullName: "Bay Area Rabble Hash", region: "San Francisco, CA",
      twitterHandle: "BARH3",
      hashCash: "Free",
      foundedYear: 2009,
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Bar-to-bar live hare hash starting at various BART stations.",
      description: "Biweekly Wednesday evening bar-to-bar live hare hash. Starts at BART stations across the Bay Area. Free hash cash.",
    },
    {
      kennelCode: "marinh3", shortName: "MarinH3", fullName: "Marin Hash House Harriers", region: "Marin County, CA",
      scheduleDayOfWeek: "Saturday", scheduleTime: "1:00 PM", scheduleFrequency: "Monthly",
      description: "Monthly Saturday afternoon hash in Marin County. Run #290+. No dedicated website.",
    },
    {
      kennelCode: "fch3", shortName: "Fog City H3", fullName: "Fog City Hash House Harriers", region: "San Francisco, CA",
      foundedYear: 1989,
      // fogcityh3.com is unregistered (#3756). Facebook and parent: Half-Mind #665.
      facebookUrl: "https://www.facebook.com/groups/328843553833509/",
      parentKennelCode: "sfh3",
      scheduleDayOfWeek: "Saturday", scheduleTime: "1:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "LGBTQ-friendly kennel, special events",
      description: "LGBTQ-friendly hash in San Francisco with irregular/monthly events and special weekends.",
    },
    {
      kennelCode: "sffmh3", shortName: "SFFMH3", fullName: "San Francisco Full Moon Hash", region: "San Francisco, CA",
      scheduleFrequency: "Monthly", scheduleTime: "6:30 PM", scheduleNotes: "On the full moon",
      description: "Monthly full-moon hash in San Francisco. Previously known as SF Full Moon Zombies HHH.",
    },
    {
      kennelCode: "vmh3", shortName: "VMH3", fullName: "Vine & Malthouse Hash House Harriers", region: "San Francisco, CA",
      scheduleFrequency: "Irregular",
      description: "Specialty hash in the Bay Area. Occasional events listed on sfh3.com.",
    },
    {
      kennelCode: "mwh3", shortName: "MWH3", fullName: "Muir Woods Hash House Harriers", region: "Marin County, CA",
      website: "http://www.mwh3.com",
      scheduleFrequency: "Annual", scheduleNotes: "Anti-Ranger run in August",
      description: "Annual hash event in the Muir Woods area of Marin County.",
    },
    {
      kennelCode: "262h3", shortName: "26.2H3", fullName: "26.2 Hash House Harriers", region: "San Francisco, CA",
      scheduleFrequency: "Irregular", scheduleNotes: "Marathon-themed specialty events",
      description: "Marathon-themed specialty hash in the Bay Area. Events listed on sfh3.com.",
    },
    // Sacramento
    {
      kennelCode: "sach3", shortName: "SACH3", fullName: "Sacramento Hash House Harriers",
      region: "Sacramento, CA",
      country: "USA",
      website: "https://sach3.beer",
      facebookUrl: "https://www.facebook.com/groups/1678610105727812",
      logoUrl: "https://images.squarespace-cdn.com/content/v1/68af9da8abc7d37ef93a2a5b/7ecac11b-ebf9-4e4a-a2f0-a66eea9ad58b/SacH3+color+logo.png",
      contactEmail: "misman.sach3.beer@gmail.com",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Wednesday 6:30 PM; occasional Saturday noon trails.",
      hashCash: "$5",
      foundedYear: 1980,
      description: "Sacramento's 'drinking club with a running problem,' running since 1980. Weekly Wednesday evening trails (6:30 PM) at rotating Sacramento-area locations, plus occasional Saturday trails. Runners, walkers, and dawdlers all welcome — dog and stroller friendly.",
      latitude: 38.5816, longitude: -121.4944,
    },
    // Santa Cruz
    {
      kennelCode: "sch3-ca", shortName: "Surf City H3", fullName: "Surf City Hash House Harriers",
      region: "Santa Cruz, CA",
      website: "https://www.sch3.net", foundedYear: 2000,
      facebookUrl: "https://www.facebook.com/groups/SurfCityH3/",
      scheduleDayOfWeek: "Thursday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      description: "Santa Cruz's weekly Thursday evening hash. Founded 2000. Trails in and around the Santa Cruz coast, 70 miles south of San Francisco.",
      latitude: 36.97, longitude: -122.03,
    },
    // Los Angeles Area
    {
      kennelCode: "lah3", shortName: "LAH3", fullName: "Los Angeles Hash House Harriers", region: "Los Angeles, CA",
      website: "https://hash.beer",
      instagramHandle: "losangelesh3",
      logoUrl: "https://hash.beer/wp-content/uploads/2026/03/lah3.hare_.gif",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Weekly",
      scheduleNotes: "Saturdays — start time varies, typically 1–3 PM.",
      hashCash: "$5", foundedYear: 1977,
      description: "LA's flagship Saturday afternoon hash, running every Saturday somewhere in LA county since 1977.",
      latitude: 34.05, longitude: -118.24,
    },
    {
      kennelCode: "lbh3", shortName: "Long Beach H3", fullName: "Long Beach Hash House Harriers", region: "Long Beach, CA",
      website: "https://www.lbh3.org",
      // Legacy flat fields kept for fallback only — scheduleRules below are
      // authoritative for display + Travel Mode (Codex review on PR #1684).
      scheduleDayOfWeek: "Sunday", scheduleTime: "10:00 AM", scheduleFrequency: "Weekly",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=TH", label: "Spring/Summer", validFrom: "04-01", validUntil: "09-30", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SU", startTime: "10:00", label: "Fall/Winter", validFrom: "10-01", validUntil: "03-31", displayOrder: 1 },
      ],
      scheduleNotes: "Thursday evening during Spring/Summer & Sunday morning in the Fall/Winter.",
      hashCash: "$5",
      contactEmail: "contact@lbh3.org",
      logoUrl: "/kennel-logos/lbh3.png",
      foundedYear: 1985,
      description: "Founded January 6, 1985 by \"Jock\", \"Eject\" and \"Zapata\". Runs Thursday evening during Spring/Summer and Sunday morning in the Fall/Winter, often with 50+ attendance. Visitors and virgins always welcome. Also hosts the Southern California kennel directory at lbh3.org/socal.",
      latitude: 33.77, longitude: -118.19,
    },
    {
      kennelCode: "tdh3-lb", shortName: "TDH3", fullName: "Throw Down Hash House Harriers", region: "Long Beach, CA",
      // Wednesday per the dedicated TDH3 GCal: every biweekly "Throw Down H3" recurrence since
      // 2015 starts on a Wednesday (latest series DTSTART Wed 2020-02-05), and prod history is
      // Wed-dominant (#2477). Off-cadence specials land on other weekdays.
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Biweekly",
      description: "Long Beach biweekly Wednesday evening hash.",
      latitude: 33.77, longitude: -118.19,
    },
    {
      kennelCode: "gal-h3", shortName: "GAL", fullName: "Get A Life Hash House Harriers", region: "Los Angeles, CA",
      scheduleDayOfWeek: "Monday", scheduleTime: "7:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Roughly weekly Monday evenings, with occasional Tuesday makeups.",
      description: "BYOB Monday-night hash on the LA Westside (Culver City / Mar Vista / Santa Monica). Small, casual, no run fee — bring your own beer.",
      latitude: 34.05, longitude: -118.24,
    },
    {
      kennelCode: "suph3", shortName: "SUPH3", fullName: "Stand Up Paddling Hash House Harriers", region: "Long Beach, CA",
      scheduleFrequency: "Irregular", scheduleNotes: "A few paddle events per year",
      foundedYear: 2023,
      description: "Stand-up paddleboard hash in the Long Beach/Newport Beach area.",
      latitude: 33.77, longitude: -118.19,
    },
    {
      kennelCode: "fth3", shortName: "FtH3", fullName: "Foothill Hash House Harriers", region: "Los Angeles, CA",
      website: "https://foothillflyers.org/FH3.html",
      logoUrl: "https://foothillflyers.org/jpeg%20files/FoothillH3logo.jpg",
      facebookUrl: "https://www.facebook.com/FoothillH3",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Monthly",
      scheduleNotes: "Monthly, typically Sunday afternoons; trails set anywhere in Southern California at the hares' choice.",
      hashCash: "$0 — no run fee (BYO beer, wine, munchies, chair)",
      foundedYear: 1991,
      description: "Foothill H3 is a monthly \"No Frills\" hash — bring your own beer, wine, munchies, and folding chair; there is no run fee. Trails favor shiggy and single-track in the hills and can be set anywhere in Southern California at the hares' choice. Founded August 25, 1991 in Upland, CA by Dog Boner and Deep Stroke.",
      latitude: 34.14, longitude: -117.97,
    },
    {
      kennelCode: "elah3", shortName: "ELAH3", fullName: "East LA Hash House Harriers", region: "Los Angeles, CA",
      scheduleFrequency: "Irregular",
      description: "East Los Angeles hash.",
      latitude: 34.02, longitude: -118.17,
    },
    {
      kennelCode: "sgh3", shortName: "SGH3", fullName: "Signal Hill Hash House Harriers", region: "Long Beach, CA",
      scheduleFrequency: "Irregular",
      description: "Signal Hill area hash near Long Beach.",
      latitude: 33.80, longitude: -118.17,
    },
    // San Diego Area
    {
      kennelCode: "sdh3", shortName: "San Diego H3", fullName: "San Diego Hash House Harriers", region: "San Diego, CA",
      website: "https://sdh3.com",
      facebookUrl: "https://www.facebook.com/SanDiegoHashHouseHarriers",
      contactEmail: "webmaster@sdh3.com",
      scheduleDayOfWeek: "Saturday / Sunday", scheduleFrequency: "Biweekly",
      scheduleNotes: "Weekend trails on Saturday or Sunday (day varies week to week); Sunday runs typically 10:00 AM.",
      foundedYear: 1986,
      hashCash: "$10",
      logoUrl: "https://sdh3.com/site_images/sdh3-logo-thm.gif",
      description: "San Diego's flagship kennel. Hosts the sdh3.com directory covering 15+ San Diego area kennels.",
      latitude: 32.72, longitude: -117.16,
    },
    {
      kennelCode: "clh3-sd", shortName: "CLH3", fullName: "California Larrikins Hash House Harriers", region: "San Diego, CA",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      // #3509: sdh3.com/clh3 and its intro page; year, founder and parent: Half-Mind #103.
      website: "https://sdh3.com/clh3/",
      logoUrl: "/kennel-logos/clh3-sd.png", // #3509: sdh3.com hareline
      foundedYear: 1980,
      contactEmail: "clh3@sdh3.com",
      founder: "Gnog Gnog (co-founder Dogfish)",
      parentKennelCode: "sdh3",
      hashCash: "$5", description: "San Diego's weekly Monday evening hash, with starts all over the city. Meet at 6:15 PM, hares off at 6:30. Trails run 2–5 miles, usually with Turkey and Eagle options and a beer check about halfway, and normally end at a bar.",
      latitude: 32.72, longitude: -117.16,
    },
    {
      kennelCode: "ljh3", shortName: "La Jolla H3", fullName: "La Jolla Hash House Harriers", region: "San Diego, CA",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:00 PM", scheduleFrequency: "Weekly",
      hashCash: "$8", description: "La Jolla weekly Monday evening hash.",
      latitude: 32.84, longitude: -117.28,
    },
    {
      kennelCode: "nch3-sd", shortName: "NCH3", fullName: "North County Hash House Harriers", region: "San Diego, CA",
      website: "https://nch3.com/",
      scheduleDayOfWeek: "Saturday", scheduleTime: "10:00 AM", scheduleFrequency: "Weekly",
      hashCash: "$8", description: "North County (Carlsbad/Sorrento Valley area) weekly Saturday morning hash.",
      logoUrl: "https://sdh3.com/site_images/nch3-thm.gif",
      latitude: 33.16, longitude: -117.35,
    },
    {
      kennelCode: "irh3-sd", shortName: "IRH3", fullName: "Iron Rule Hash House Harriers", region: "San Diego, CA",
      logoUrl: "https://sdh3.com/ironrule/images/IRH3.gif", founder: "Apollo (co-founders Mr. Spock, Van Go)", parentKennelCode: "sdh3", gm: "Rooster Cockburn and Manhandler", hareRaiser: "Rickashaw",
      website: "https://sdh3.com/ironrule/",
      scheduleDayOfWeek: "Friday", scheduleTime: "6:00 PM", scheduleFrequency: "Biweekly",
      hashCash: "$8", foundedYear: 1990,
      description: "San Diego biweekly Friday evening hash.",
      latitude: 32.72, longitude: -117.16,
    },
    {
      kennelCode: "humpin-sd", shortName: "Humpin'", fullName: "Humpin' Hash House Harriers", region: "San Diego, CA",
      logoUrl: "/kennel-logos/humpin-sd.jpg",
      foundedYear: 1994, founder: "Sex Cadet", parentKennelCode: "okinawa-h3",
      contactEmail: "HumpinHashCash@gmail.com",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Weekly",
      hashCash: "$10",
      description: "San Diego Sunday hash.",
      latitude: 32.72, longitude: -117.16,
    },
    {
      kennelCode: "fmh3-sd", shortName: "FMH3", fullName: "San Diego Full Moon Hash", region: "San Diego, CA",
      scheduleFrequency: "Monthly", scheduleNotes: "Full moon evening",
      description: "Monthly full-moon hash in San Diego.",
      latitude: 32.72, longitude: -117.16,
    },
    {
      kennelCode: "hah3-sd", shortName: "HAH3", fullName: "Half-Assed Hash House Harriers", region: "San Diego, CA",
      foundedYear: 2005,
      facebookUrl: "https://www.facebook.com/groups/sdhashers",
      hashCash: "$5 (virgins free)",
      website: "https://sdh3.com/hah3/",
      logoUrl: "https://sdh3.com/hah3/images/hah_logo.jpg",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Monthly",
      scheduleNotes: "Saturdays when no other San Diego hash event is happening — irregular cadence, not a fixed week-of-month.",
      description: "San Diego virgin-friendly hash focused on fun over running. Welcomes virgins (free first run), keeps trails under three miles, and isn't a walking hash — short trails packed with shiggy.",
      latitude: 32.72, longitude: -117.16,
    },
    {
      // #1665: shortName rewritten "Mission H4" → "Mission Harriettes" and description
      // expanded; also UPDATE'd in
      // prisma/migrations/20260526120000_fix_profile_round_13/migration.sql because
      // ensureKennelRecords only fills NULLs. `slug` pinned to preserve the existing
      // /kennels/mission-h4 URL — without this, fresh seeds would derive
      // "mission-harriettes" from the new shortName and diverge from prod.
      kennelCode: "mh4-sd", shortName: "Mission Harriettes", fullName: "Mission Harriettes", region: "San Diego, CA",
      slug: "mission-h4",
      foundedYear: 1990,
      contactName: "Pith Me",
      signatureEvent: "Turnover Hash (June/Late Summer)",
      scheduleFrequency: "Monthly", scheduleNotes: "Monthly Wednesday evening",
      description: "Mission Harriettes — San Diego's women-only monthly hash, founded November 10, 1990 (per sdh3.com history). Wednesdays once a month, 6:30 PM start.",
      latitude: 32.72, longitude: -117.16,
    },
    {
      kennelCode: "drh3-sd", shortName: "DRH3", fullName: "San Diego Diaper Rash Hash", region: "San Diego, CA",
      scheduleDayOfWeek: "Saturday", scheduleTime: "10:00 AM", scheduleFrequency: "Monthly",
      description: "Monthly family-friendly Saturday morning hash in San Diego.",
      latitude: 32.72, longitude: -117.16,
    },
    // Orange County
    {
      kennelCode: "ochhh", shortName: "OCHHH", fullName: "Orange County Hash House Harriers", region: "Orange County, CA",
      scheduleDayOfWeek: "Saturday", scheduleTime: "10:00 AM", scheduleFrequency: "Biweekly",
      description: "Orange County biweekly Saturday morning hash.",
      latitude: 33.72, longitude: -117.83,
    },
    {
      kennelCode: "ochump", shortName: "OC Hump", fullName: "OC Hump Hash House Harriers", region: "Orange County, CA",
      website: "https://hash.beer",
      logoUrl: "https://hashboyh3.com/wp-content/uploads/2018/06/OC-Hump-Logo-150x150.jpg",
      contactEmail: "dgleach2@gmail.com", contactName: "Balls Out for the Boyz",
      founder: "Small Sandpiper", foundedYear: 1995, hashCash: "$6",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Every other Wednesday at 6:30 PM in Orange County, with occasional Friday 6:30 PM trails and special runs.",
      description: "Orange County biweekly Wednesday evening hash.",
      latitude: 33.72, longitude: -117.83,
    },
    // Central Coast
    {
      kennelCode: "sloh3", shortName: "SLOH3", fullName: "San Luis Obispo Hash House Harriers", region: "San Luis Obispo, CA",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:15 PM", scheduleFrequency: "Biweekly",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", anchorDate: "2026-05-30", startTime: "14:15" }],
      logoUrl: "https://sloh3.com/wp-content/uploads/2020/02/sloh3-header-logo-110401b.jpg",
      facebookUrl: "https://www.facebook.com/pages/San-Luis-Obispo-Hash-House-Harriers/147387341995817",
      contactEmail: "webmeister@sloh3.com",
      description: "San Luis Obispo biweekly Saturday afternoon hash.",
      latitude: 35.28, longitude: -120.66,
    },
    // London, UK
    {
      kennelCode: "lh3", shortName: "London H3", fullName: "London Hash House Harriers", region: "London", country: "UK",
      website: "https://www.londonhash.org", foundedYear: 1975,
      scheduleDayOfWeek: "Saturday", scheduleTime: "12:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Meets Saturdays at noon. Occasional summer Monday evening runs.",
      description: "London H3 was the first London hash, still going strong with an average pack size of 33.",
      hashCash: "£2 / £30 annual membership (card preferred, cash accepted)",
      logoUrl: "/kennel-logos/lh3.jpg",
      facebookUrl: "https://www.facebook.com/groups/309871752440044/",
      instagramHandle: "london_hash_house_harriers",
    },
    {
      kennelCode: "cityh3", shortName: "City H3", fullName: "City Hash House Harriers", region: "London", country: "UK",
      website: "https://cityhash.org.uk",
      logoUrl: "https://cityhash.org.uk/wp-content/uploads/2025/04/cropped-Untitled-design-5.png",
      scheduleDayOfWeek: "Tuesday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      instagramHandle: "cityhashhouseharriers",
      hashCash: "£2 / £35 annual",
      contactEmail: "GM@cityhash.org.uk",
      foundedYear: 1989,
      // #3334: cityhash.org.uk/hashtory and /faq.
      founder: "Myrtle",
      mailingListUrl: "https://mailchi.mp/8389e2a30f2c/signup",
      whatsappUrl: "https://chat.whatsapp.com/IGxObk8EhnkKgbZmUvlen7",
    },
    {
      kennelCode: "wlh3", shortName: "West London H3", fullName: "West London Hash House Harriers", region: "London", country: "UK",
      website: "https://westlondonhash.com",
      logoUrl: "https://westlondonhash.com/wp-content/uploads/2013/07/west-london-hash-harriers-logo.png",
      scheduleDayOfWeek: "Thursday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      hashCash: "£2 per run (£35/year membership)", // #2617: westlondonhash.com/about/
      facebookUrl: "https://www.facebook.com/groups/1822849584637512", // #2617: closed FB group
      contactEmail: "westlondonh3@gmail.com", // #2617: weekly runs mailing list
      description: "A highly inclusive group with a diverse and cosmopolitan following, hashing all-year-round every Thursday. Meet at a pub within walking distance of a tube/mainline station for a 4–5 mile, ~1 hour P-trail of chalked Ps from the station.", // #2617
    },
    {
      kennelCode: "barnesh3", shortName: "BarnesH3", fullName: "Barnes Hash House Harriers", region: "London", country: "UK",
      website: "https://www.barnesh3.com",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "7:30 PM", scheduleFrequency: "Weekly",
      hashCash: "£2",
    },
    {
      kennelCode: "och3", shortName: "OCH3", fullName: "Old Coulsdon Hash House Harriers", region: "Surrey", country: "UK",
      website: "http://www.och3.org.uk",
      facebookUrl: "https://www.facebook.com/groups/218044601349",
      twitterHandle: "oldcoulsdonhhh",
      contactEmail: "oldcoulsdonhhh@gmail.com",
      foundedYear: 1984, founder: "Robin Masefield",
      scheduleFrequency: "Weekly", scheduleNotes: "Alternating Sunday 11 AM and Monday 7:30 PM",
      hashCash: "£2",
    },
    {
      kennelCode: "surrey-h3", shortName: "Surrey H3", fullName: "Surrey Hash House Harriers", region: "Surrey", country: "UK",
      website: "https://surreyhashhouseharriers.com",
      foundedYear: 1975, founder: "Jim Raper",
      scheduleDayOfWeek: "Sunday", scheduleTime: "11:00 AM", scheduleFrequency: "Weekly",
      hashCash: "£2 (visitors; first visit free)",
      walkersWelcome: true,
      logoUrl: "/kennel-logos/surrey-h3.jpg", // self-hosted; magic bytes confirmed JPEG
      description:
        "Surrey Hash House Harriers — a non-competitive running and walking club founded in 1975. Every Sunday at 11:00 the pack follows a flour trail of 4–5 miles around the Surrey countryside, with shortcuts and loops so all abilities finish together, then heads 'On On' to a local pub. Visitors welcome — £2, first visit free.",
      // facebook/instagram/twitter: none on the site → unset. dogFriendly: unstated → unset.
    },
    {
      kennelCode: "nh4", shortName: "North Hants H4", fullName: "North Hants Hash House Harriers", region: "Aldershot", country: "UK",
      website: "https://www.nh4.org",
      facebookUrl: "https://www.facebook.com/groups/121837721191777/",
      foundedYear: 1981, // /about/who-we-are: inaugural run Good Friday, 17 April 1981
      scheduleDayOfWeek: "Sunday", scheduleTime: "11:00 AM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Sundays, roughly every other week (run list) — 11:00 AM in winter, 6:00 PM in summer. As of 2026 the club also adds occasional pop-up runs.",
      hashCash: "£1 (first run free); £30/yr membership",
      dogFriendly: true, // /about/who-we-are: "Well behaved dogs are welcome"
      walkersWelcome: true,
      description:
        "North Hants Hash House Harriers (NH4) — a non-competitive trail-running 'drinking club with a running problem' founded on Good Friday 1981 in Aldershot. Trails run within OS Map 186 (Aldershot & Guildford), followed by drinks at a nearby pub.",
      logoUrl: "/kennel-logos/nh4.png", // self-hosted from the tokenized Google Sites og:image; magic bytes confirmed PNG
    },
    {
      kennelCode: "slh3", shortName: "SLH3", fullName: "SLASH (South London Hash House Harriers)", region: "London", country: "UK",
      scheduleDayOfWeek: "Saturday", scheduleTime: "12:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "2nd Saturday of the month",
    },
    {
      kennelCode: "fukfm", shortName: "FUKFM", fullName: "First UK Full Moon Hash House Harriers", region: "London", country: "UK",
      website: "https://fukfmh3.co.uk", foundedYear: 1990,
      scheduleFrequency: "Monthly",
      scheduleDayOfWeek: "Saturday",
      scheduleTime: "12:00 PM",
      scheduleNotes: "Monthly Saturday noon pub-crawl trail (occasional 7pm evening runs); named for its full-moon origins",
      dogFriendly: true,
      description: "A Monthly Social Drinking club with a Running Problem — Saturday-noon pub-crawl trails across Greater North London and the Home Counties.",
      logoUrl: "/kennel-logos/fukfm.png", // self-hosted; magic bytes confirmed PNG
      // hashCash: unverifiable (not published) → leave unset + flag
      // facebook/instagram/twitter/discord: none found → leave unset + flag
    },
    {
      kennelCode: "eh3", shortName: "Enfield H3", fullName: "Enfield Hash House Harriers", region: "London", country: "UK",
      website: "https://enfieldhash.org", foundedYear: 1999, // run 1: 20/05/99
      logoUrl: "https://www.enfieldhash.org/eh3_logo.gif",
      contactEmail: "webmaster@enfieldhash.org", // home page, written "webmaster AT enfieldhash DOT org"
      founder: "Lunchbox (co-founder Mouse)", // /new-runners
      parentKennelCode: "cityh3", // Half-Mind #1134 (#3738)
      scheduleFrequency: "Monthly", scheduleNotes: "3rd Wednesday, 7:30 PM",
      hashCash: "£1 (first run free)",
      description: "Enfield Hash was founded in May 1999 by \"Lunchbox\" and \"Mouse\", because no existing hash club was making use of the excellent hash territory that is the woods and parks of north London. Each Enfield Hash run typically has a group of 12-15 runners.",
    },
    {
      kennelCode: "ch4", shortName: "CH4", fullName: "Catch the Hare Hash House Harriers", region: "London", country: "UK",
      website: "http://www.catchtheharehash.org.uk",
      scheduleDayOfWeek: "Sunday", scheduleTime: "3:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Typically (not always) the 3rd Sunday. Live hare format.",
    },
    {
      kennelCode: "cunth3", shortName: "CUNTH3", fullName: "Currently Unnamed North Thames Hash House Harriers", region: "London", country: "UK",
      facebookUrl: "https://www.facebook.com/groups/1822849584637512",
      scheduleDayOfWeek: "Friday", scheduleTime: "7:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Pub trail format.",
      latitude: 51.5418, longitude: 0.0649,
    },
    // ===== IRELAND =====
    {
      kennelCode: "dh3", shortName: "Dublin H3", fullName: "Dublin Hash House Harriers", region: "Dublin", country: "IE",
      website: "https://dublinhhh.com/",
      logoUrl: "https://dublinhhh.com/assets/images/leprechaun.gif",
      facebookUrl: "https://www.facebook.com/groups/dublinhashhouseharriers/",
      instagramHandle: "dublinhashhouseharriers",
      // #2759: the in-between Mondays are I ♥ Monday's (own kennel below), so
      // Dublin H3 itself runs every other Monday. Anchor = Dublin H3 #1685.
      scheduleDayOfWeek: "Monday", scheduleTime: "19:30", scheduleFrequency: "Biweekly",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO", anchorDate: "2026-11-09", startTime: "19:30" }],
      foundedYear: 1986, hashCash: "€2",
      // #3473: Half-Mind #1023. Parent hash Athlone H3 is not in HashTracks.
      founder: "OGM (co-founder)",
      description: "Ireland's longest-running hash, founded in 1986. Runs every other Monday at 19:30 from a pub in the Dublin area; the Mondays in between belong to its sister series, I ♥ Monday.",
      latitude: 53.3498, longitude: -6.2603,
    },
    {
      // #2759: Dublin HHH's even-week Monday series, on its own run count
      // (#324 Dec 2022 → #429 Dec 2026). Shares the dublinhhh.com hareline with
      // Dublin H3; was an alias of dh3 until the split. Anchor = I ♥ Monday #427.
      kennelCode: "i-love-monday", shortName: "I ♥ Monday", slug: "i-love-monday",
      fullName: "I Love Monday Hash House Harriers", region: "Dublin", country: "IE",
      parentKennelCode: "dh3",
      website: "https://dublinhhh.com/",
      logoUrl: "https://dublinhhh.com/assets/images/leprechaun.gif",
      facebookUrl: "https://www.facebook.com/groups/dublinhashhouseharriers/",
      instagramHandle: "dublinhashhouseharriers",
      scheduleDayOfWeek: "Monday", scheduleTime: "19:30", scheduleFrequency: "Biweekly",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO", anchorDate: "2026-11-16", startTime: "19:30" }],
      description: "Dublin HHH's other Monday series: every other Monday at 19:30, alternating with Dublin H3 and numbered on its own count. Trails start from a pub around Dublin and finish back there.",
      latitude: 53.3498, longitude: -6.2603,
    },
    {
      // #2759: annual August Saturday trail at The Shed, Naas (Co. Kildare), on
      // its own count (#5 2024, #6 2025, #7 2026). Listed on the dublinhhh.com
      // hareline as an "Other" hash, so it is sourced by that hareline.
      kennelCode: "shed-h3", shortName: "Shed Hash", fullName: "Shed Hash House Harriers", region: "Dublin", country: "IE",
      website: "https://dublinhhh.com/",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Annually",
      scheduleNotes: "One Saturday afternoon each August at The Shed, Naas, Co. Kildare: hydration from 14:00, trail around 14:30–15:00, BBQ after.",
      description: "An annual Saturday-afternoon trail at The Shed in Naas, Co. Kildare, every August: long and short trails with a beer stop, a circle at the finish, then a BBQ. Run by Dublin hashers on its own count and listed on the Dublin HHH hareline.",
      latitude: 53.2226, longitude: -6.6521,
    },
    // ===== UK — SCOTLAND =====
    {
      kennelCode: "edinburghh3", shortName: "Edinburgh H3", fullName: "Edinburgh Hash House Harriers", region: "Edinburgh", country: "UK",
      website: "https://www.edinburghh3.com",
      logoUrl: "https://www.edinburghh3.com/uploads/9/2/5/2/9252544/6294829_orig.jpg",
      facebookUrl: "https://www.facebook.com/groups/1343234319067769/",
      foundedYear: 1981,
      scheduleDayOfWeek: "Sunday", scheduleTime: "11:00 AM", scheduleFrequency: "Weekly",
      hashCash: "£2", // the club's newcomer page (#3653)
      // #3653: the club's founders page; parent: Half-Mind #1131. The old address was a former On Sec's.
      founder: "Willie Coupar (co-founders Alan Thomson, Susan Thomson, Sara Vye, Ken McGukin)",
      parentKennelCode: "surrey-h3",
      description: "Non-competitive fun-running club of around 100 members. Different location every Sunday at 11am within roughly a 40-mile radius of Edinburgh; runs are usually around 8km and followed by a pub lunch. Founded February 1981 by Willie Coupar (Surrey H3); hosted the Commonwealth Hash in 1986 and UK Nash Hashes in 1989 and 2009.",
      latitude: 55.95, longitude: -3.19,
    },
    {
      kennelCode: "glasgowh3", shortName: "Glasgow H3", fullName: "Glasgow Hash House Harriers", region: "Glasgow", country: "UK",
      website: "https://glasgowh3.co.uk",
      logoUrl: "https://glasgowh3.co.uk/favicon-32x32.png",
      facebookUrl: "https://www.facebook.com/groups/glasgowh3/",
      instagramHandle: "glasgowh3",
      scheduleDayOfWeek: "Monday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      foundedYear: 1985,
      description: "Founded on 26 August 1985 by 'Big Mac', Glasgow Hash House Harriers (GH3) was the first Scottish hash to have a website. They run every Monday at 7 PM from pubs and locations in and around Glasgow. Notable hosted events include UK Nash Hash 99 and the Commonwealth Hash 2014.",
      latitude: 55.86, longitude: -4.25,
    },
    // HC batch (config-only Harrier Central) — Aberdeen + 3 Edinburgh-area kennels
    { kennelCode: "aberdeen-h3", shortName: "Aberdeen H3", fullName: "Aberdeen Hash House Harriers",
      region: "Aberdeen", country: "UK", website: "https://www.aberdeenhhh.com",
      contactEmail: "aberdeenh3@gmail.com",
      logoUrl: "/kennel-logos/aberdeen-h3.png", scheduleDayOfWeek: "Monday", scheduleTime: "7:00 PM",
      scheduleFrequency: "Weekly", scheduleNotes: "Seasonal: Mondays 7:00 PM in summer, Sundays 11:00 AM in winter.",
      hashCash: "£3", foundedYear: 1983,
      description: "Aberdeen's weekly Monday-evening hash, running since 23 January 1983.",
      latitude: 57.1497, longitude: -2.0943 },
    { kennelCode: "tnth3", shortName: "The New Town Hash", fullName: "The New Town Hash (Big Bang Hash)",
      region: "Edinburgh", country: "UK", logoUrl: "/kennel-logos/tnth3.png",
      foundedYear: 1984, // #2627: edinburghh3.com/tnt-history.html — first trail 11 Apr 1984
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Wednesday-evening Edinburgh trail. Also known as the Big Bang Hash.",
      hashCash: "£1", description: "Edinburgh's weekly Wednesday-evening New Town / Big Bang hash.",
      latitude: 55.9533, longitude: -3.1883 },
    { kennelCode: "dafth3", shortName: "DAFT H3", fullName: "Dunfermline and Fife Tuesday Hash House Harriers",
      region: "Edinburgh", country: "UK", logoUrl: "/kennel-logos/dafth3.png",
      website: "https://www.edinburghh3.com/dunfermline--fife-daft-h3.html",
      founder: "Animal", foundedYear: 1994, // genealogy.gotothehash.net: First Run 08 Nov 1994
      scheduleDayOfWeek: "Tuesday", scheduleTime: "7:00 PM", scheduleFrequency: "Monthly", // first Tuesday monthly, not weekly (#2571)
      scheduleNotes: "Monthly first-Tuesday-evening hash based in Dunfermline / Fife; trails around Fife and West Edinburgh (e.g. South Queensferry).",
      hashCash: "£1", description: "The Dunfermline and Fife Tuesday hash.",
      latitude: 56.0719, longitude: -3.4393 },
    { kennelCode: "beerspoke-h3", shortName: "BeerSpoke H3", fullName: "BeerSpoke Hash House Harriers",
      region: "Edinburgh", country: "UK", logoUrl: "/kennel-logos/beerspoke-h3.png",
      facebookUrl: "https://www.facebook.com/groups/beerspokehashhouseharriers/",
      foundedYear: 2017, // best available: FB group created 18 Nov 2017 (no explicit "since" text)
      scheduleDayOfWeek: "Saturday", scheduleTime: "11:15 AM", scheduleFrequency: "Monthly",
      scheduleNotes: "Edinburgh cycling hash — roughly monthly Saturday-morning bike trails from rail stations around Edinburgh.",
      hashCash: "£2", description: "Edinburgh's BeerSpoke cycling hash — a bike-borne kennel.",
      latitude: 55.9533, longitude: -3.1883 },
    // ===== UK — BRISTOL =====
    {
      kennelCode: "bristolh3", shortName: "Bristol H3", fullName: "Bristol Hash House Harriers", region: "Bristol", country: "UK",
      website: "https://bristolhash.org.uk",
      logoUrl: "/kennel-logos/bristolh3.jpg",
      scheduleDayOfWeek: "Sunday", scheduleTime: "11:00 AM", scheduleFrequency: "Weekly",
      foundedYear: 1983, founder: "Aza Adlam", // #3221: bristolhash.org.uk/bh3intro.php
      description: "Bristol's weekly Sunday morning hash. Part of the West of England hashing scene.",
      latitude: 51.45, longitude: -2.59,
    },
    {
      kennelCode: "bristol-grey", shortName: "GREY", fullName: "Bristol Greyhound Hash House Harriers", region: "Bristol", country: "UK",
      parentKennelCode: "hkh3", contactEmail: "webmaster@bristolhash.org.uk",
      website: "https://bristolhash.org.uk/bghintro.php",
      logoUrl: "https://bristolhash.org.uk/images/bgh/bghTitlebar.jpg",
      scheduleDayOfWeek: "Monday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      foundedYear: 1988,
      description: "Founded in 1988 by engineers working on a shopping mall project, Bristol Greyhound Hash House Harriers (GREY) is named after a pub in central Bristol. Runs take place from carefully-selected pubs within about ten miles of the city centre, every Monday at 7:00 PM, and are designed to last between an hour and an hour and a quarter.",
      latitude: 51.45, longitude: -2.59,
    },
    {
      kennelCode: "bogs-h3", shortName: "BOGS", fullName: "Bogs of Somerset Hash House Harriers", region: "Bristol", country: "UK",
      website: "https://bristolhash.org.uk",
      contactEmail: "bogs@bristolhash.org.uk",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "7:15 PM", scheduleFrequency: "Weekly",
      foundedYear: 2006,
      description: "Bogs of Somerset hash, running Wednesday evenings in north-west Somerset.",
      logoUrl: "https://bristolhash.org.uk/images/BOGSH3home.jpg",
      latitude: 51.35, longitude: -2.97,
    },
    // ===== UK — NORFOLK =====
    {
      kennelCode: "norfolkh3", shortName: "Norfolk H3", fullName: "Norfolk Hash House Harriers", region: "Norfolk", country: "UK",
      website: "https://norfolkh3.co.uk/",
      facebookUrl: "https://www.facebook.com/NorfolkH3/",
      instagramHandle: "norfolkh3",
      mailingListUrl: "https://groups.google.com/g/norfolkhhh",
      contactEmail: "norfolkhhh+subscribe@googlegroups.com",
      scheduleDayOfWeek: "Sunday", scheduleTime: "11:00 AM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Sunday 11am (winter), Wednesday 7pm (summer). Biweekly.",
      hashCash: "£2.50 after first run", foundedYear: 1984,
      gm: "Lobotomy", hareRaiser: "Woolly Jumper",
      logoUrl: "https://norfolkh3.co.uk/wp-content/uploads/2024/07/foot-removebg-preview.png?w=500",
      description: "Norfolk's biweekly hash, running at different pubs across Norfolk. Sunday mornings in winter, Wednesday evenings in summer.",
      latitude: 52.63, longitude: 1.30,
    },
    // ===== UK — LIVERPOOL =====
    {
      kennelCode: "mth3", shortName: "MTH3", fullName: "Mersey Thirstdays Hash House Harriers",
      region: "Liverpool", country: "UK",
      website: "https://www.merseythirstdayshash.com/",
      facebookUrl: "https://www.facebook.com/groups/4739194099/",
      contactEmail: "dij@liverpool.ac.uk",
      scheduleDayOfWeek: "Thursday", scheduleTime: "7:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Every other Thursday at 7pm. Occasional deviations around holidays.",
      hashCash: "£2.50", foundedYear: 2006,
      logoUrl: "/kennel-logos/mth3.png",
      description: "A fortnightly Thursday evening hash across the Liverpool/Merseyside area. Runs start near Merseyrail stations and follow chalk-marked trails through streets, alleyways, and footpaths. All fitness levels welcome.",
      latitude: 53.41, longitude: -2.98,
    },
    // ===== UK — BIRMINGHAM =====
    {
      kennelCode: "bullmoon", shortName: "Bull Moon", fullName: "Bull Moon Hash House Harriers",
      region: "Birmingham", country: "UK",
      website: "https://www.bullmoonh3.co.uk/",
      facebookUrl: "https://www.facebook.com/groups/bullmoonh3/",
      instagramHandle: "bullmoonh3",
      contactEmail: "admin@bullmoonh3.co.uk",
      scheduleDayOfWeek: "Saturday", scheduleTime: "12:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Two event series: (1) Bull Moon — monthly Saturday near full moon at 12pm; (2) T3 (Thirsty This Thursday) — weekly Thursday at 6:45pm. Run fee £2.50, first-timers free.",
      hashCash: "£2.50", foundedYear: 2016,
      description: "Birmingham's Full Moon hash, meeting monthly on a Saturday near the full moon from pubs across the Birmingham area. Also runs T3, a weekly Thursday evening trail from central Birmingham pubs.",
      logoUrl: "https://static.wixstatic.com/media/34cc15_ecd0357636b34c3ca9043967d49cdc50%7Emv2.png/v1/fit/w_2500,h_1330,al_c/34cc15_ecd0357636b34c3ca9043967d49cdc50%7Emv2.png",
      latitude: 52.49, longitude: -1.89,
    },
    // ===== UK — NEWCASTLE / PLYMOUTH (HC batch) =====
    { kennelCode: "newcastle-h3", shortName: "Newcastle H3", fullName: "Newcastle Hash House Harriers",
      region: "Newcastle", country: "UK", website: "https://www.nhhh.co.uk", facebookUrl: "https://www.facebook.com/NewcastleH3",
      logoUrl: "/kennel-logos/newcastle-h3.png", scheduleDayOfWeek: "Wednesday", scheduleTime: "7:00 PM",
      scheduleFrequency: "Weekly", scheduleNotes: "Weekly Wednesday evening trail around Newcastle upon Tyne.",
      hashCash: "£2.50", foundedYear: 1994, // nhhh.co.uk: "every week since 1994"
      description: "Newcastle upon Tyne's weekly Wednesday-evening hash.",
      latitude: 54.9783, longitude: -1.6178 },
    {
      kennelCode: "wfh3",
      shortName: "Wyre Forest H3",
      fullName: "Wyre Forest Hash House Harriers",
      region: "Kidderminster",
      country: "UK",
      website: "https://www.wyreforesthhh.org.uk/",
      scheduleDayOfWeek: "Thursday",
      scheduleTime: "7:00 PM", // 12-hr seed convention; adapter startTime stays 24-hr "19:00"
      scheduleFrequency: "Weekly",
      foundedYear: 2008, // run archive: #1, 1st May 2008, Royal Forester at Callow Hill, Bewdley
      hashCash: "£1", // homepage: "a contribution of £1 per person towards the cost of our insurance policy"
      description:
        "Wyre Forest Hash House Harriers — running in the beautiful countryside around the Wyre Forest " +
        "(Kidderminster, Bewdley and beyond) every Thursday at 7pm. Everyone is welcome; all we ask is a " +
        "£1 contribution towards the club's insurance.",
      logoUrl: "/kennel-logos/wfh3.gif", // self-hosted SmallLogo.gif (via residential proxy); magic bytes confirmed GIF
      latitude: 52.388,
      longitude: -2.2497,
      // dogFriendly / walkersWelcome / socials: not stated on the site — omitted
    },
    { kennelCode: "plympton-h3", shortName: "Plympton H3", fullName: "Plympton Hash House Harriers",
      region: "Plymouth", country: "UK", logoUrl: "/kennel-logos/plympton-h3.png",
      scheduleDayOfWeek: "Sunday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Sunday-evening trail around Plymouth and Dartmoor.",
      hashCash: "£1.50", description: "Plymouth / Dartmoor weekly Sunday-evening hash.",
      latitude: 50.3755, longitude: -4.1427 },
    { kennelCode: "tamar-h3", // bare "tvh3" is Teign Valley H3 — Tamar keeps a distinct code (and no bare "TVH3" alias)
      shortName: "Tamar Valley H3", fullName: "Tamar Valley Hash House Harriers",
      region: "Plymouth", country: "UK",
      website: "https://www.tvh3.co.uk/",
      facebookUrl: "https://www.facebook.com/profile.php?id=100051557537843",
      scheduleDayOfWeek: "Monday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly", // 12-hr; adapter startTime "19:00"
      scheduleNotes: "Weekly Monday 7pm trail across western Dartmoor and the Devon/Cornwall Tamar Valley.",
      foundedYear: 1981, // tvh3.co.uk Hash History: "TVH3's first Hash was in 1981"
      hashCash: "£2", // homepage "The cost is £2.00"; first-timers and children free (Hash History)
      dogFriendly: true, // Hash History: "Keep your dogs on leads"
      walkersWelcome: true, // Hash History: "£2.00 … from everyone - hashers, walkers and virgins"
      description: "Tamar Valley Hash House Harriers (est. 1981) — a weekly Monday-evening (7pm) hash running across western Dartmoor and the Devon/Cornwall Tamar Valley. £2 hash cash; walkers and dogs on leads welcome. Annual Red Dress Run and Brown Gin Run.",
      latitude: 50.5486, longitude: -4.1425 }, // Tavistock (approx); no logo on the site (nav buttons only)
    { kennelCode: "lvh3-gb", // bare "lvh3" = Lehigh Valley (PA), "lvh3-cin" = Licking Valley (OH) → region-suffixed
      shortName: "Lune Valley H3", // slug → lune-valley-h3 (NOT "LVH3", which slugifies to the taken "lvh3")
      fullName: "Lune Valley Hash House Harriers",
      region: "Lancaster", country: "UK", website: "https://www.lvh3.org.uk/", facebookUrl: "https://www.facebook.com/lunevalleyh3/",
      logoUrl: "/kennel-logos/lvh3-gb.png", scheduleDayOfWeek: "Sunday", scheduleTime: "11:00 AM",
      scheduleFrequency: "Twice monthly", // 2nd & 4th Sundays — not a strict 14-day "Biweekly" cadence
      scheduleNotes: "2nd & 4th Sundays at 11:00, plus a Full Moon evening run (~16:00 winter / 18:00 summer). Per-run times flow from Harrier Central.",
      hashCash: "£3 adults (daytime) / £2 full moon / £1 juniors; first run free", // lvh3.org.uk verbatim rates
      foundedYear: 2000, // lvh3.org.uk: "running since October 2000"
      description: "Lune Valley Hash House Harriers (est. October 2000) run in North Lancashire, South Cumbria and the southern Lake District — 2nd & 4th Sundays at 11am plus a Full Moon evening run.",
      latitude: 54.05, longitude: -2.8 },
    {
      kennelCode: "nwh3",
      shortName: "North Wilts H3",
      fullName: "North Wilts Hash House Harriers",
      region: "Swindon",
      country: "UK",
      website: "https://nwh3.net",
      facebookUrl: "https://www.facebook.com/NorthWiltsHHHSwindon/",
      twitterHandle: "NorthWiltsH3",
      scheduleDayOfWeek: "Sunday",
      scheduleTime: "11:00 AM", // 12-hr seed convention; adapter startTime stays 24-hr "11:00"
      scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Sunday 11:00 trail from a country pub around Swindon / North Wiltshire; fortnightly Wednesday 'Moonrakers' evening runs are listed separately (nwh3-moon).",
      walkersWelcome: true, // homepage: "a social running and walking club"
      description:
        "Swindon's friendliest running (and walking) club — a social hash meeting every Sunday for a run or walk " +
        "in the countryside around Swindon. Trails are typically 5 miles, marked in flour, with options for " +
        "keen runners and walkers alike.",
      latitude: 51.5558,
      longitude: -1.7797,
      // foundedYear / hashCash: not published on nwh3.net (2026-11-05) — omitted. No club crest on the site.
      logoUrl: "/kennel-logos/nwh3.png",
      contactEmail: "info@nwh3.net",
    },
    {
      kennelCode: "nwh3-moon",
      shortName: "Moonrakers H3",
      fullName: "North Wilts Hash House Harriers — Moonrakers",
      region: "Swindon",
      country: "UK",
      website: "https://nwh3.net/moonrakers.html",
      facebookUrl: "https://www.facebook.com/NorthWiltsHHHSwindon/",
      twitterHandle: "NorthWiltsH3",
      logoUrl: "/kennel-logos/nwh3-moon.png", // self-hosted Moonrakers masthead (images/MrMoon.png); magic bytes confirmed PNG
      scheduleDayOfWeek: "Wednesday",
      scheduleTime: "7:00 PM", // 12-hr seed convention; adapter startTime stays 24-hr "19:00"
      scheduleFrequency: "Biweekly",
      scheduleNotes: "Fortnightly Wednesday evening run from a Swindon-area pub — bring a torch in winter.",
      // Strictly alternate Wednesdays (all 49 runs on one week-parity); anchor = a recent run.
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=WE", anchorDate: "2026-11-04", startTime: "19:00", confidence: "MEDIUM" }],
      foundedYear: 1996, // moonrakers.html: "The first Moonraker run was held on 7th Feb 1996 from the Crown Inn at Stratton"
      description:
        "North Wilts H3's fortnightly Wednesday-evening series — torch-lit in winter — running from a pub " +
        "around Swindon on alternate Wednesdays since February 1996.",
      latitude: 51.5558,
      longitude: -1.7797,
    },
    // Cornwall (Callington / Tamar valley) — HC config-only
    { kennelCode: "titsh3", shortName: "Try it Thursdays H3", fullName: "Try it Thursdays Hash House Harriers",
      region: "Cornwall", country: "UK", logoUrl: "/kennel-logos/titsh3.png",
      scheduleDayOfWeek: "Thursday", scheduleTime: "7:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Thursday-evening trail around Callington, Cornwall and the Plymouth/Tamar-valley border. Per-run times flow from Harrier Central.",
      // foundedYear / hashCash / website / socials: unverifiable (HC-only kennel) — left unset + flagged in the PR.
      description: "A weekly Thursday-evening Hash House Harriers kennel based around Callington, Cornwall and the Plymouth/Tamar-valley border in south-west England.",
      latitude: 50.503, longitude: -4.313 },
    {
      kennelCode: "sch3-gb", shortName: "Steel City H3", fullName: "Steel City Hash House Harriers",
      region: "Sheffield", country: "UK",
      website: "https://sites.google.com/view/steelcityh3/home",
      logoUrl: "/kennel-logos/sch3-gb.avif",
      scheduleDayOfWeek: "Saturday", scheduleTime: "12:00 PM", scheduleFrequency: "Monthly",
      // Flat fields only — NO structured scheduleRules. The handoff proposed
      // FREQ=MONTHLY;BYDAY=4SA, but the observed runs don't fit a single ordinal:
      // in the two 5-Saturday months seen, 2025-05-24 was the 4th (not last) while
      // 2025-08-30 was the last (5th, not 4th); 06-28 and 07-26 are both. So BYDAY=4SA
      // misses the Aug-30-style runs and BYDAY=-1SA misses the May-24-style ones.
      // A HIGH-confidence rule that's wrong whenever a month has 5 Saturdays is worse
      // than none (the weekday-based rule-drift cron can't catch an ordinal error), so
      // ship flat and let Pass 2 derive a LOW-confidence rule — the Algarve / Lune
      // Valley precedent for ambiguous cadence. Revisit once HC has real history.
      foundedYear: 2025,
      hashCash: "£3",
      walkersWelcome: true,
      // socials: no confirmed URL (press mentions a Facebook group but none verifiable) — left unset.
      description:
        "Steel City H3 is Sheffield's Hash House Harriers, founded in April 2025 — 'the drinking club with a running problem.' " +
        "A friendly weekend hash for all-comers (runners, walkers, and hash virgins especially welcome), typically on the 4th " +
        "Saturday of the month at noon around Sheffield and the Peak District, with at least two pub-stops. £3 per run; free for first-timers.",
      latitude: 53.3811, longitude: -1.4701,
    },
    {
      kennelCode: "mh3-gb", shortName: "Manchester H3", fullName: "Manchester Hash House Harriers",
      region: "Manchester", country: "UK",
      website: "https://www.manchesterh3.co.uk",
      facebookUrl: "https://www.facebook.com/ManchesterH3",
      instagramHandle: "manchesterh3",
      logoUrl: "/kennel-logos/mh3-gb.jpg",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:30 PM", scheduleFrequency: "Biweekly",
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=4SA", startTime: "14:30", label: "4th Saturday countryside trail" },
        { rrule: "FREQ=MONTHLY;BYDAY=2SU", startTime: "14:30", label: "2nd Sunday countryside trail" },
        // INTERVAL=2 needs an anchorDate for projection stability (#1123).
        { rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=TH", startTime: "18:30", anchorDate: "2026-07-16", label: "Alternate Thursday city social (TITs)" },
      ],
      foundedYear: 2012,
      hashCash: "£3 (free on Thursdays)",
      dogFriendly: true,
      walkersWelcome: true,
      description:
        "Manchester Hash House Harriers (MH3) — 'a drinking club with a running problem' — is Greater Manchester's hash, founded around 2012. " +
        "Main ~10K trails run on the 2nd Sunday and 4th Saturday of the month (meet 14:00 for a 14:30 start) in green areas around Greater " +
        "Manchester with good public-transport links; on alternate Thursdays there's a laid-back city-centre social ('TITs' — Try it Thursday) " +
        "at 18:30. Dogs and children are usually welcome (venue dependent). Hash cash is £3 (free on Thursdays) — your first trail earns a free beer.",
      latitude: 53.4808, longitude: -2.2426,
    },
    // ===== GERMANY =====
    // Berlin
    {
      kennelCode: "berlinh3", shortName: "Berlin H3", fullName: "Berlin Hash House Harriers", region: "Berlin", country: "Germany",
      website: "https://www.berlin-h3.eu",
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:45 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Summer meetup 14:45, winter meetup 13:45. Check hareline for exact start and meet point.",
      // Sundays all year (32/36 runs). BYMONTH keeps the two meetup times distinct on the
      // (kennelId, rrule, source) key. Replaces a stale Saturday rule left in prod.
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=SU;BYMONTH=4,5,6,7,8,9,10", startTime: "14:45", confidence: "MEDIUM", label: "Summer", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SU;BYMONTH=1,2,3,11,12", startTime: "13:45", confidence: "MEDIUM", label: "Winter", displayOrder: 1 },
      ],
      hashCash: "€5", foundedYear: 1979,
      facebookUrl: "https://www.facebook.com/BerlinHashHouseHarriers/",
      mailingListUrl: "https://list.berlin-h3.eu/subscription/form",
      logoUrl: "/kennel-logos/berlinh3.png",
      description: "Berlin's flagship weekly hash, running every Sunday afternoon since 1979, plus a monthly Full Moon run on varying weekdays.",
      latitude: 52.52, longitude: 13.41,
    },
    {
      kennelCode: "bh3fm", shortName: "Berlin Full Moon", fullName: "Berlin Full Moon Hash House Harriers", region: "Berlin", country: "Germany",
      website: "https://www.berlin-h3.eu",
      scheduleFrequency: "Monthly", scheduleNotes: "Full moon evening",
      hashCash: "€5", foundedYear: 1979,
      facebookUrl: "https://www.facebook.com/BerlinHashHouseHarriers/",
      mailingListUrl: "https://list.berlin-h3.eu/subscription/form",
      logoUrl: "https://www.berlin-h3.eu/wp-content/uploads/2020/05/bh3Logo.png",
      description: "Berlin's monthly full moon hash. A drinking club with a running problem — since 1979.",
      latitude: 52.52, longitude: 13.41,
    },
    // Stuttgart
    {
      kennelCode: "sh3-de", shortName: "Stuttgart H3", fullName: "Stuttgart Hash House Harriers", region: "Stuttgart", country: "Germany",
      website: "https://www.stuttgarthash.de",
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SU", anchorDate: "2026-05-31", startTime: "14:00" }],
      logoUrl: "https://www.stuttgarthash.de/images/favicon.png",
      description: "Stuttgart's biweekly Sunday afternoon hash.",
      latitude: 48.78, longitude: 9.18,
    },
    {
      kennelCode: "dst-h3", shortName: "DST", fullName: "DST Hash House Harriers", region: "Stuttgart", country: "Germany",
      website: "https://www.stuttgarthash.de",
      scheduleDayOfWeek: "Tuesday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      // #3516: stuttgarthash.de/history.html; fee: dsth3.gotothehash.net; the mailing list serves all Stuttgart kennels.
      foundedYear: 2009,
      founder: "Hazukashii",
      hashCash: "Free (bring your own drinks and snacks)",
      mailingListUrl: "https://groups.io/g/stuttgarthash",
      description: "Stuttgart's weekly Tuesday evening hash: free and no-frills, so bring your own drinks and snacks. Founded in 2009 to run on Wednesdays, it moved to Tuesdays by popular demand.",
      latitude: 48.78, longitude: 9.18,
    },
    {
      kennelCode: "fm-stgt", shortName: "Stuttgart FM", fullName: "Stuttgart Full Moon Hash House Harriers", region: "Stuttgart", country: "Germany",
      website: "https://www.stuttgarthash.de",
      scheduleFrequency: "Monthly", scheduleTime: "7:00 PM",
      logoUrl: "https://www.stuttgarthash.de/images/favicon.png",
      description: "Stuttgart monthly full moon hash.",
      latitude: 48.78, longitude: 9.18,
    },
    {
      kennelCode: "super-h3", shortName: "SUPER", fullName: "SUPER Hash House Harriers", region: "Stuttgart", country: "Germany",
      website: "https://www.stuttgarthash.de",
      scheduleFrequency: "Irregular",
      description: "Stuttgart special occasions hash.",
      latitude: 48.78, longitude: 9.18,
    },
    // Kaiserslautern (HC batch)
    { kennelCode: "sembach-h3", shortName: "Sembach H3", fullName: "Sembach Hash House Harriers",
      region: "Kaiserslautern", country: "Germany", website: "https://www.sembach-hash.de", facebookUrl: "https://www.facebook.com/HashingInTheKMC",
      logoUrl: "/kennel-logos/sembach-h3.png", scheduleDayOfWeek: "Saturday", scheduleTime: "4:20 PM",
      scheduleFrequency: "Biweekly", scheduleNotes: "Roughly biweekly Saturday-afternoon trail serving the Kaiserslautern Military Community (Sembach / Ramstein).",
      hashCash: "€5", foundedYear: 1999,
      description: "A drinking club with a running problem serving the Kaiserslautern Military Community, founded 1999.",
      latitude: 49.4401, longitude: 7.7491 },
    // KRASH H3 — Kaiserslautern Military Community sibling of Sembach H3 (HC config-only)
    { kennelCode: "krashh3", shortName: "KRASH H3", fullName: "Kaiserslautern Ramstein Altenglan Sembach Hash",
      region: "Kaiserslautern", country: "Germany", logoUrl: "/kennel-logos/krashh3.avif",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Roughly biweekly Wednesday-evening trail serving the Kaiserslautern Military Community (Kaiserslautern / Ramstein / Altenglan / Sembach); seasonal, with winter drinking practices.",
      foundedYear: 2024, // inferred from HC inaugural run #1 "Mayday Mayday" (2024-05-01) — flagged unverified
      // hashCash omitted — HC prices are 0 and no kennel site confirms an amount (do NOT assume Sembach's €5). website/socials: HC-only kennel — unset + flagged.
      description: "A drinking club with a running problem serving the Kaiserslautern Military Community (Ramstein / Altenglan / Sembach), founded 2024.",
      latitude: 49.4401, longitude: 7.7491 },
    // ===== SWITZERLAND =====
    {
      kennelCode: "zh3", shortName: "ZH3", fullName: "Zurich Hash House Harriers",
      region: "Zürich", country: "Switzerland",
      website: "https://zh3.ch",
      contactEmail: "zurichh3@gmail.com",
      logoUrl: "/kennel-logos/zh3.png",
      foundedYear: 1990,
      hashCash: "CHF 5 (run & circle; special events priced separately)",
      // Legacy flat fields kept for fallback only — scheduleRules below are
      // authoritative for display + Travel Mode (matches lbh3, PR #1684).
      scheduleDayOfWeek: "Thursday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Every Thursday 7 PM, plus 1st Saturday 2 PM and 3rd Sunday monthly. Location each week via Meetup.",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=TH", startTime: "19:00", label: "Weekly Thursday", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=1SA", startTime: "14:00", label: "1st Saturday", displayOrder: 1 },
        { rrule: "FREQ=MONTHLY;BYDAY=3SU", label: "3rd Sunday", displayOrder: 2 },
      ],
      description: "Zürich's English-speaking hash — 'a drinking club with a running problem.' Reformed in 1990, ZH3 lays a new flour trail around Zürich every Thursday evening, plus the first Saturday and third Sunday of each month, finishing with a beer circle. Walkers and runners of all abilities welcome; ~4–7 km trails.",
      latitude: 47.37, longitude: 8.54,
    },
    {
      // kennelCode is "wsh3-ch", NOT "wsh3" — bare "wsh3" is Wandering Soul H3
      // (Birmingham, AL). Mirrors the swh3 → swh3-or country-suffix precedent.
      kennelCode: "wsh3-ch", shortName: "WSH3", fullName: "Winterthur & Schaffhausen Hash House Harriers",
      region: "Winterthur", country: "Switzerland",
      hashCash: "CHF 5",
      // Legacy flat fields kept for fallback only — scheduleRules below are authoritative.
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Third Saturday of the month; meeting point varies around the Schaffhausen area, usually reachable by public transport. Location each month via Meetup.",
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=3SA", startTime: "14:00", label: "3rd Saturday", displayOrder: 0 },
      ],
      description: "Winterthur & Schaffhausen's English-speaking hash — 'a drinking club with a running problem.' WSH3 lays a flour trail on the third Saturday of each month around the Winterthur and Schaffhausen area of northern Switzerland, usually meeting at a public-transport-accessible point near Schaffhausen, and finishes with an On-After at a local restaurant. Runners and walkers of all abilities welcome.",
      latitude: 47.5, longitude: 8.72,
    },
    {
      // Bare "bsh3" is Black Sheep H3 (Atlanta) → CH-suffixed code; bare "BSH3" alias omitted.
      kennelCode: "bsh3-ch", shortName: "Basel-Stadt H3", fullName: "Basel-Stadt Hash House Harriers",
      region: "Basel", country: "Switzerland",
      website: "https://basel.harrier.eu.org/",
      logoUrl: "/kennel-logos/bsh3-ch.gif", // self-hosted from the site menu's img/bsh3-logo.gif; magic bytes confirmed GIF
      contactEmail: "onsec-bsh3@harrier.eu.org", // On-Sec role alias, the kennel RSS feed's managingEditor
      mailingListUrl: "https://basel.harrier.eu.org/lists/",
      foundedYear: 1996, // contacts page: "GM 1996-2003 (Runs #1 - #94)"; Half-Mind #1073 first hash 1996-01-13
      founder: "Jammies (co-founders Mad Max, Mealticket)", // Half-Mind #1073
      // Parent hash (Half-Mind): Orlando H3 — not in HashTracks, so no parentKennelCode.
      hashCash: "CHF 5",
      walkersWelcome: true,
      // Legacy flat fields kept for fallback only — scheduleRules below are authoritative.
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:00 PM", scheduleFrequency: "Monthly",
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=2SU", startTime: "14:00", label: "2nd Sunday", displayOrder: 0 },
      ],
      description: "Basel's international, English-speaking hash — a social running/walking group in the Basel tri-border area (CH/FR/DE). Monthly trails welcoming runners and walkers of all abilities.",
      latitude: 47.5596, longitude: 7.5886,
    },
    // ===== AUSTRIA =====
    // --- Vienna ---
    {
      kennelCode: "vindobona-h3", shortName: "Vindobona H3", fullName: "Vindobona Hash House Harriers",
      region: "Vienna", country: "Austria",
      website: "https://viennahash.org",
      logoUrl: "/kennel-logos/vindobona-h3.png", // self-hosted; magic bytes confirm PNG
      contactEmail: "webmaster@viennahash.at",
      facebookUrl: "https://www.facebook.com/viennahash/",
      hashCash: "€5",
      // Legacy flat fields kept for fallback only — scheduleRules below are authoritative.
      scheduleDayOfWeek: "Monday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleRules: [
        // Seasonal windows (Nov 2026): the hareline shows Mondays Jun–Sep and weekly Sundays from
        // Oct. Without validFrom/validUntil both rules projected every week, all year.
        { rrule: "FREQ=WEEKLY;BYDAY=MO", startTime: "18:30", confidence: "MEDIUM", label: "Summer (Monday evening)", validFrom: "04-01", validUntil: "09-30", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SU", startTime: "14:30", confidence: "MEDIUM", label: "Winter (Sunday afternoon)", validFrom: "10-01", validUntil: "03-31", displayOrder: 1 },
      ],
      scheduleNotes: "Roughly weekly. Monday 18:30 in summer, Sunday 14:30 in winter; dates shift, so trust the published hareline. The Full Moon Hash (sibling Vienna FMH3) runs Friday ~19:00 nearest the full moon.",
      foundedYear: 1982,
      dogFriendly: true, walkersWelcome: true,
      description: "Founded 25 April 1982, Vindobona H3 is Vienna's original hash — 'the drinking club with a running problem' and self-styled 'World's Wurst Hash.' On Run #2363+ in 2026. Runs roughly weekly: Monday evenings (18:30) in summer, Sunday afternoons (14:30) in winter, plus a Full Moon Hash. Run fee €5; dogs and walkers welcome.",
      latitude: 48.21, longitude: 16.37,
    },
    {
      kennelCode: "vienna-fmh3", shortName: "Vienna FMH3", fullName: "Vienna Full Moon Hash House Harriers",
      region: "Vienna", country: "Austria",
      website: "https://viennahash.org",
      logoUrl: "/kennel-logos/vienna-fmh3.jpg", // self-hosted; magic bytes confirm JPEG
      contactEmail: "webmaster@viennahash.at",
      hashCash: "€5",
      scheduleDayOfWeek: "Friday", scheduleTime: "7:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Full Moon Hash — Friday evening closest to each full moon, 19:00. Sub-chapter of Vindobona H3, sharing facilities.",
      foundedYear: 2000,
      dogFriendly: true, walkersWelcome: true,
      description: "The Full Moon sub-chapter of Vindobona H3 (Vienna), founded 5 November 2000. Runs on the Friday evening closest to each full moon at 19:00, sharing all facilities with VH3.",
      latitude: 48.21, longitude: 16.37,
    },
    // ===== PENNSYLVANIA (outside Philly) =====
    // --- Pittsburgh ---
    {
      kennelCode: "pgh-h3", shortName: "PGH H3", fullName: "Pittsburgh Hash House Harriers", region: "Pittsburgh, PA",
      website: "https://pghh3.com/",
      contactEmail: "pghhashcalendar@gmail.com",
      // Self-hosted because the upstream header logo is on a CDN with
      // unconfirmed long-term durability. (#2006)
      logoUrl: "/kennel-logos/pgh-h3.png",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Weekly", scheduleTime: "2:00 PM",
      scheduleNotes: "Sundays 2 PM (winter); varies in summer. Sub-kennels run other days.",
      // foundedYear 1980 per the kennel's own history page (pghh3.com/a-brief-kennel-
      // history-of-pittsburgh/: "founded in 1980 … Run #1 was June 14, 1980");
      // HashRego also says "Est. 1980". Prod still holds the wrong 1983 — fixed by
      // the one-shot scripts/fix-pgh-h3-prod-profile.ts (seed merge is fill-NULL-only).
      // hashCash already "$5" in prod (the audit "$$5" was a markdown-escape display
      // artifact, same as NSWHHH #1972). (#2006)
      hashCash: "$5", foundedYear: 1980,
      description: "Pittsburgh's main hash kennel with 2,200+ trails.",
      latitude: 40.44, longitude: -79.99,
    },
    {
      kennelCode: "ich3", shortName: "ICH3", fullName: "Iron City Hash House Harriers", region: "Pittsburgh, PA",
      hashCash: "Free", contactEmail: "ironcityh3@gmail.com",
      website: "https://ironcityh3.com/",
      logoUrl: "https://ironcityh3.com/wp-content/uploads/2026/01/logo.jpg",
      facebookUrl: "https://www.facebook.com/groups/243332137219546/",
      instagramHandle: "ironcityh3running",
      foundedYear: 2021,
      scheduleDayOfWeek: "Friday", scheduleFrequency: "Weekly", scheduleTime: "6:30 PM",
      description: "Weekly Friday evening hash in Pittsburgh.",
      latitude: 40.44, longitude: -79.99,
    },
    // --- State College ---
    {
      kennelCode: "nvhhh", shortName: "NVHHH", fullName: "Nittany Valley Hash House Harriers", region: "State College, PA",
      website: "https://www.nvhhh.com/",
      logoUrl: "https://nvhhh.com/images/nvhhh_logo.gif",
      contactEmail: "hareraiser@nvhhh.com", twitterHandle: "nvhhh",
      scheduleDayOfWeek: "Monday", scheduleFrequency: "Weekly", scheduleTime: "6:30 PM",
      scheduleNotes: "Mondays 6:30 PM (summer); Sundays 3 PM (winter).",
      // Seasonal switcher confirmed against event history (#2181): summer is
      // Monday evenings (Jun–Aug; Jun 2026 = Mon), winter is Sunday afternoons
      // (Sep–May; Sep 2025 & May 2026 all Sun). The flat Monday rule the
      // backfill derived projected Monday year-round and mis-fired in winter.
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=MO", startTime: "18:30", label: "Summer", validFrom: "06-01", validUntil: "08-31", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SU", startTime: "15:00", label: "Winter", validFrom: "09-01", validUntil: "05-31", displayOrder: 1 },
      ],
      hashCash: "$5", foundedYear: 1990,
      description: "Weekly hash in Centre County around Penn State.",
      latitude: 40.79, longitude: -77.86,
    },
    // --- Lehigh Valley ---
    {
      kennelCode: "lvh3", shortName: "LVH3", fullName: "Lehigh Valley Hash House Harriers", region: "Lehigh Valley, PA",
      website: "https://www.lvh3.com/",
      facebookUrl: "https://www.facebook.com/groups/lvh3/",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Monthly", scheduleTime: "12:00 PM",
      scheduleNotes: "3rd Saturday monthly. Sub-kennels on other days.",
      hashCash: "$5",
      description: "Monthly hash in the Allentown/Bethlehem/Easton area.",
      latitude: 40.60, longitude: -75.49,
    },
    // --- Reading ---
    {
      kennelCode: "rh3", shortName: "Reading H3", fullName: "Reading Hash House Harriers", region: "Reading, PA",
      website: "https://readinghhh.blogspot.com/",
      scheduleDayOfWeek: "Monday", scheduleFrequency: "Weekly",
      scheduleNotes: "Mondays (summer); Sundays (winter).",
      // Seasonal (matches the note + 2yr history): summer Mondays (Apr–Sep), winter Sundays (Oct–Mar).
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=MO", label: "Summer", validFrom: "04-01", validUntil: "09-30", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SU", label: "Winter", validFrom: "10-01", validUntil: "03-31", displayOrder: 1 },
      ],
      hashCash: "$6", foundedYear: 1990,
      description: "Weekly hash in Reading/Berks County with 1,194+ trails.",
      latitude: 40.34, longitude: -75.93,
    },
    // --- Harrisburg ---
    {
      kennelCode: "h5-hash", shortName: "H5", fullName: "Harrisburg-Hershey Hash House Harriers", region: "Harrisburg, PA",
      website: "https://h5hash.com/",
      facebookUrl: "https://www.facebook.com/groups/h5rocks",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly", scheduleTime: "2:30 PM",
      scheduleNotes: "Biweekly Saturdays. Also runs TMI full moon hashes.",
      foundedYear: 1997,
      description: "Harrisburg/Hershey biweekly hash since March 1997. A drinking club with a running problem.",
      latitude: 40.27, longitude: -76.88,
    },
    // ===== DELAWARE =====
    {
      // #1390: second kennel migrated to structured `scheduleRules` — Hockessin
      // is the proving ground for the seasonal-swap case (Wed/summer ↔
      // Sat/winter). Pass 2 backfill opts out structurally (PR #1405).
      kennelCode: "hockessin", shortName: "Hockessin H3", fullName: "Hockessin Hash House Harriers", region: "Wilmington, DE",
      foundedYear: 1995, founder: "Cribsnatcher",
      website: "https://www.hockessinhash.org/",
      logoUrl: "https://www.hockessinhash.org/logo.GIF",
      scheduleFrequency: "Weekly",
      scheduleRules: [
        {
          // Seasons from 2026 history: Saturdays through Apr 25, Wednesdays May 6 – Sep 9,
          // Saturdays again from Sep 12 (backtest 53% → 94%).
          rrule: "FREQ=WEEKLY;BYDAY=WE",
          startTime: "18:30",
          label: "Summer",
          validFrom: "05-01",
          validUntil: "09-10",
          displayOrder: 0,
        },
        {
          rrule: "FREQ=WEEKLY;BYDAY=SA",
          startTime: "15:00",
          label: "Winter",
          validFrom: "09-11",
          validUntil: "04-30",
          displayOrder: 1,
        },
      ],
      scheduleNotes: "Wednesdays 6:30 PM (summer, ~Mar–Oct); Saturdays 3 PM (winter, ~Nov–Feb). Runs in DE/MD/PA/NJ.",
      hashCash: "$7",
      description: "Weekly hash in northern Delaware and nearby MD, PA and NJ, rain or shine: Wednesdays in summer, Saturdays in winter. Running since 1995.",
      latitude: 39.78, longitude: -75.68,
    },
    // ===== VIRGINIA (outside DC metro) =====
    // --- Richmond ---
    {
      kennelCode: "rvah3", shortName: "RH3", fullName: "Richmond Hash House Harriers", region: "Richmond, VA",
      website: "https://rh3.run/",
      logoUrl: "/kennel-logos/rvah3.png",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Weekly", scheduleTime: "1:00 PM",
      foundedYear: 1992,
      description: "Weekly Sunday runs in Richmond since 1992 with 1,685+ trails.",
      latitude: 37.54, longitude: -77.44,
    },
    {
      kennelCode: "bibh3", shortName: "BIBH3", fullName: "Belle Isle Babes Hash House Harriers", region: "Richmond, VA",
      website: "https://rh3.run/",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Biweekly",
      foundedYear: 2015,
      description: "Richmond's women's hash, running from a rotating set of Richmond-area trailheads since 2015.",
      latitude: 37.54, longitude: -77.44,
    },
    {
      kennelCode: "tmfmh3", shortName: "TMFMH3", fullName: "Titanic Memorial Full Moon Hash House Harriers", region: "Richmond, VA",
      website: "https://www.rh3.run/",
      scheduleDayOfWeek: "Friday", scheduleTime: "6:30 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Monthly full-moon Friday trail.",
      description: "Richmond's full moon hash.",
      latitude: 37.54, longitude: -77.44,
    },
    {
      kennelCode: "chain-gang-hhh", shortName: "Chain Gang", fullName: "Chain Gang Hash House Harriers", region: "Richmond, VA",
      website: "https://rh3.run/",
      facebookUrl: "https://www.facebook.com/groups/2606571919485199",
      // #3285: Half-Mind #866 (Alive and Verified).
      founder: "I-Feel Tower (co-founders 2nd Cumming, Choo Choo, 17/18)",
      parentKennelCode: "rvah3",
      scheduleDayOfWeek: "Saturday", scheduleTime: "1:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Monthly Saturday ride near the new moon.",
      foundedYear: 2023,
      description: "Richmond's bike hash. Monthly Saturday rides near the new moon — meet at breweries, pedal for pilsner, and endure this Life Behind Bars.",
      latitude: 37.54, longitude: -77.44,
    },
    // --- Hampton Roads ---
    {
      kennelCode: "feh3", shortName: "Fort Eustis H3", fullName: "Fort Eustis Hash House Harriers", region: "Hampton Roads, VA",
      contactEmail: "ft.eustish3@gmail.com",
      website: "https://sites.google.com/view/ft-eustis-h3/",
      facebookUrl: "https://www.facebook.com/groups/forteustish3/",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly", scheduleTime: "3:00 PM",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", anchorDate: "2026-06-06", startTime: "15:00" }],
      hashCash: "$5", foundedYear: 1971,
      description: "Oldest continuously running hash in the US, since 1971. Every other Saturday at 3 PM on the Virginia Peninsula, Williamsburg to Hampton. Runners and walkers welcome; many trails suit dogs and strollers. Not recommended for under-18s.",
      latitude: 37.09, longitude: -76.43,
    },
    {
      kennelCode: "bdsmh3", shortName: "BDSMH3", fullName: "Bad Decisions Start Monday Hash House Harriers", region: "Hampton Roads, VA",
      facebookUrl: "https://www.facebook.com/groups/291959117911692/",
      scheduleDayOfWeek: "Monday", scheduleFrequency: "Weekly", scheduleTime: "6:00 PM",
      foundedYear: 2018,
      description: "Weekly Monday evening hash in the Norfolk/Virginia Beach area.",
      latitude: 36.85, longitude: -76.29,
    },
    // --- Charlottesville ---
    {
      kennelCode: "cvilleh3", shortName: "CvilleH3", fullName: "cHARLOTtesville Hash House Harriers", region: "Charlottesville, VA",
      website: "https://cvillehash.com/",
      // cvillehash.com/2026/12/09/here-ye-here-ye-new-trail-days: from December 2026 (#3764).
      scheduleDayOfWeek: "Monday", scheduleFrequency: "Monthly", scheduleTime: "6:00 PM",
      scheduleNotes: "First Monday of the month at 6:00 PM and third Saturday at 1:00 PM.",
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=1MO", startTime: "18:00", label: "First Monday", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=3SA", startTime: "13:00", label: "Third Saturday", displayOrder: 1 },
      ],
      hashCash: "$7", foundedYear: 1994,
      founder: "Rambo and Bushlapper",
      facebookUrl: "https://www.facebook.com/groups/34213862158/",
      contactEmail: "cvilleh3@gmail.com",
      logoUrl: "https://cvillehash.com/wp-content/uploads/2024/07/cropped-img_3161.jpeg?w=200",
      description: "The cHARLOTtesville Hash House Harriers, the \"Harlots\", founded on 24 April 1994. Trails are usually 3 to 6 miles with beverage stops before, during and after; runners and walkers welcome, and virgins run free.",
      latitude: 38.03, longitude: -78.48,
    },
    // --- Hampton Roads (Tidewater) ---
    {
      kennelCode: "twh3", shortName: "Tidewater H3", fullName: "Tidewater Hash House Harriers", region: "Hampton Roads, VA",
      website: "https://th3.org/",
      logoUrl: "/kennel-logos/twh3.png",
      facebookUrl: "https://www.facebook.com/groups/SEVAHHH",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Weekly", scheduleTime: "2:00 PM",
      scheduleNotes: "Sundays year-round. Gather 1:30 PM, start 2:00 PM (spring/fall). Summer 3:30 PM, winter 1:00 PM. 11 sub-kennels run other days.",
      hashCash: "$5", foundedYear: 1991,
      description: "Hampton Roads' main hash kennel with 1,836+ trails and 11 sub-kennels across the Virginia Beach/Norfolk/Chesapeake area.",
      latitude: 36.85, longitude: -76.13,
    },
    // --- Hampton Roads (Tidewater) sub-kennels — fed by th3.org/calendar ---
    {
      kennelCode: "t3h3-va", slug: "t3h3-va", shortName: "T3H3", fullName: "Tuesday Tuesday Tuesday Hash House Harriers", region: "Hampton Roads, VA",
      website: "https://th3.org/", parentKennelCode: "twh3",
      logoUrl: "/kennel-logos/t3h3-va.png",
      scheduleDayOfWeek: "Tuesday", scheduleFrequency: "Biweekly", scheduleTime: "6:30 PM",
      scheduleNotes: "Tuesday-evening Tidewater sub-kennel. Gather 6:00 PM, start 6:30 PM.",
      hashCash: "$5",
      description: "Tuesday-night Tidewater H3 sub-kennel running around Norfolk, VA.",
      latitude: 36.86, longitude: -76.27,
    },
    {
      kennelCode: "hoboh3", shortName: "HOBO H3", fullName: "HOBO Hash House Harriers", region: "Hampton Roads, VA",
      website: "https://th3.org/", parentKennelCode: "twh3",
      logoUrl: "/kennel-logos/hoboh3.png",
      scheduleDayOfWeek: "Thursday", scheduleFrequency: "Biweekly", scheduleTime: "6:30 PM",
      scheduleNotes: "Thursday-evening Tidewater sub-kennel. Gather 6:00 PM, start 6:30 PM.",
      hashCash: "$5",
      description: "Thursday-night Tidewater H3 sub-kennel running around Norfolk, VA.",
      latitude: 36.87, longitude: -76.29,
    },
    {
      kennelCode: "vbfmh3", shortName: "VBFMH3", fullName: "Virginia Beach Full Moon H3", region: "Hampton Roads, VA",
      website: "https://th3.org/", parentKennelCode: "twh3",
      logoUrl: "/kennel-logos/vbfmh3.png",
      scheduleDayOfWeek: "Friday", scheduleFrequency: "Monthly", scheduleTime: "7:00 PM",
      scheduleNotes: "Monthly full-moon trail. Gather 6:30 PM, start 7:00 PM.",
      hashCash: "$5",
      description: "Virginia Beach full-moon Tidewater H3 sub-kennel.",
      latitude: 36.91, longitude: -76.09,
    },
    {
      kennelCode: "mosh3", shortName: "MoSH3", fullName: "Men of Shenanigans H3", region: "Hampton Roads, VA",
      website: "https://th3.org/", parentKennelCode: "twh3",
      logoUrl: "/kennel-logos/mosh3.png",
      scheduleNotes: "Occasional Tidewater special-event sub-kennel (e.g. Lingerie ShiggyFest).",
      description: "Tidewater-area Men of Shenanigans special-event hash.",
      latitude: 36.85, longitude: -76.13,
    },
    {
      kennelCode: "tkdh3", shortName: "TKDH3", fullName: "TKDH3", region: "Hampton Roads, VA",
      website: "https://th3.org/", parentKennelCode: "twh3",
      logoUrl: "/kennel-logos/tkdh3.png",
      scheduleNotes: "Occasional Tidewater special-event sub-kennel (e.g. Dead Elvis).",
      description: "Tidewater-area TKDH3 special-event hash.",
      latitude: 36.85, longitude: -76.13,
    },
    // --- Lynchburg ---
    {
      kennelCode: "7h4", shortName: "7H4", fullName: "Seven Hills Hash House Harriers", region: "Lynchburg, VA",
      website: "https://sites.google.com/view/7h4/home",
      // Google Sites og:image — signed CDN URL.
      logoUrl: "https://lh3.googleusercontent.com/sitesv/APaQ0SRByve9d3YT-Sw3vn93RVKJUM909Mk0BfuVcfTG7gRlU7wUPH3_EdUMB5zfxujssaRdDVm3MC-o0_d9ePAdX-Z_kWi8G_qIyWkYmKg3ZNR7DdoEwiZjtBo4RkqcHyjvcZ5csUeqUIA3WRsXgojEFQznHMNTP2tYkng=w16383",
      facebookUrl: "https://www.facebook.com/groups/41511405734/",
      contactEmail: "7h4hash@googlegroups.com",
      scheduleDayOfWeek: "Wednesday", scheduleFrequency: "Weekly", scheduleTime: "6:30 PM",
      scheduleNotes: "Wednesdays year-round. Also Sundays 3 PM in winter.",
      hashCash: "$5", foundedYear: 1992,
      description: "Weekly Wednesday evening hash in Lynchburg with 2,000+ trails since 1992.",
      latitude: 37.41, longitude: -79.14,
    },
    // ===== NORTH CAROLINA =====
    // --- Raleigh / Triangle ---
    {
      kennelCode: "swh3", shortName: "SWH3", fullName: "Sir Walter's Hash House Harriers", region: "Raleigh, NC",
      website: "https://swh3.wordpress.com/",
      facebookUrl: "https://www.facebook.com/sirwaltersh3/",
      // #2270 re-fire after the #2181 single-Saturday HIGH pin: SWH3 is genuinely a
      // mixed-weekend kennel (18mo non-cancelled Sat 21 / Sun 12; recent 6mo Sat 12 /
      // Sun 9 — runs roughly weekly but the day alternates Sat/Sun with no clean
      // shift). A single HIGH Saturday rule keeps tripping the 42-day drift detector
      // during Sunday clusters, and two HIGH weekly rules would over-project ~2/wk and
      // pollute the prediction ledger. Switch to weekend-varies so backfill Pass-2
      // derives LOW "possible activity" Sat/Sun CADENCE sentinels (empty predictedDays
      // → judgeDrift clears, no over-projection). Frequency bucketed "Biweekly" because
      // that's the only flat-field value that yields LOW sentinels rather than dated
      // weekly rules; the note carries the real ~weekly cadence. No scheduleRules here
      // (declaring them would opt the kennel OUT of Pass-2).
      scheduleDayOfWeek: "Saturday / Sunday", scheduleFrequency: "Biweekly",
      scheduleNotes: "Runs most weekends; the trail day alternates between Saturday and Sunday week to week. Watch swh3.wordpress.com / Facebook for the next trail.",
      hashCash: "$5",
      description: "The Triangle's main hash kennel. Weekend trails (Saturday or Sunday, week to week) in the Raleigh-Durham-Chapel Hill area.",
      latitude: 35.78, longitude: -78.64,
    },
    {
      kennelCode: "larrikins", shortName: "Larrikins", fullName: "Carolina Larrikins Hash House Harriers", region: "Raleigh, NC",
      website: "https://www.carolinalarrikins.com/",
      contactEmail: "Carolina.Larrikins@gmail.com",
      mailingListUrl: "https://groups.google.com/g/carolinalarrikins",
      scheduleDayOfWeek: "Wednesday", scheduleFrequency: "Biweekly", scheduleTime: "6:30 PM",
      scheduleRules: [
        {
          rrule: "FREQ=MONTHLY;BYDAY=1WE",
          startTime: "18:30",
          displayOrder: 0,
        },
        {
          rrule: "FREQ=MONTHLY;BYDAY=3WE",
          startTime: "18:30",
          displayOrder: 1,
        },
      ],
      hashCash: "$1", foundedYear: 2022,
      description: "Debauchery by moonlight done on the fortnight — biweekly Wednesday evening hash in the Triangle area.",
      latitude: 35.78, longitude: -78.64,
    },
    // --- Charlotte ---
    {
      kennelCode: "ch3-nc", shortName: "Charlotte H3", fullName: "Charlotte Hash House Harriers", region: "Charlotte, NC",
      website: "https://www.meetup.com/charlotte-hash-house-harriers/",
      facebookUrl: "https://www.facebook.com/groups/CharlotteH3/",
      // #3275: founder, parent and Hornets Nest origin from Half-Mind #323 (unverified).
      founder: "Fleet Stryder (co-founder Honey Thighs)", parentKennelCode: "bah3",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly", scheduleTime: "2:00 PM",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", anchorDate: "2026-05-30", startTime: "14:00" }],
      hashCash: "$10 (first visit free)", foundedYear: 1992,
      description: "Charlotte's chapter of the Hash House Harriers, an adult-humored, non-competitive running group, with biweekly Saturday trails. Founded in 1992 as Hornets Nest H3.",
      latitude: 35.23, longitude: -80.84,
    },
    // --- Asheville ---
    {
      kennelCode: "avlh3", shortName: "Asheville H3", fullName: "Asheville Hash House Harriers", region: "Asheville, NC",
      website: "https://avlh3.wordpress.com/",
      facebookUrl: "https://www.facebook.com/groups/avlh3/",
      logoUrl: "https://avlh3.wordpress.com/wp-content/uploads/2019/08/avlh3-logo.jpg",
      contactEmail: "avlh3.mm@gmail.com",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Weekly", scheduleTime: "2:00 PM",
      hashCash: "$8", foundedYear: 2008,
      description: "Weekly Saturday runs in the Asheville area with 855+ trails.",
      latitude: 35.60, longitude: -82.55,
    },
    // --- Wilmington ---
    {
      kennelCode: "cfh3", shortName: "Cape Fear H3", fullName: "Cape Fear Hash House Harriers", region: "Wilmington, NC",
      website: "https://capefearh3.com/",
      logoUrl: "/kennel-logos/cfh3.png",
      facebookUrl: "https://www.facebook.com/CapeFearH3/",
      contactEmail: "capefearh3@gmail.com",
      // Legacy flat fields kept for fallback only — scheduleRules below are
      // authoritative for display + Travel Mode (#1438 multi-cadence migration).
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly", scheduleTime: "2:00 PM",
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=1SA", startTime: "14:00", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=3SA", startTime: "14:00", displayOrder: 1 },
        { rrule: "FREQ=MONTHLY;BYDAY=5SA", startTime: "14:00", displayOrder: 2 },
      ],
      scheduleNotes: "1st, 3rd, and 5th Saturdays, 2:00 PM.",
      hashCash: "$5", foundedYear: 2006,
      description: "Runs on the 1st, 3rd, and 5th Saturday of each month in the Wilmington/Cape Fear area.",
      latitude: 34.24, longitude: -77.95,
    },
    // --- Fayetteville ---
    {
      kennelCode: "ctrh3", shortName: "CTrH3", fullName: "Carolina Trash Hash House Harriers", region: "Fayetteville, NC",
      facebookUrl: "https://www.facebook.com/groups/carolinatrashH3/",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Weekly", scheduleTime: "1:00 PM",
      hashCash: "$7", foundedYear: 1984,
      // #3631: ctrh3.com; founders and parent: Half-Mind #322.
      website: "https://www.ctrh3.com",
      logoUrl: "/kennel-logos/ctrh3.png", // #3631: event image on ctrh3.com
      founder: "Hoot & Bush Whacker",
      parentKennelCode: "lrh3",
      description: "Weekly Sunday runs in the Fayetteville area since 1984. The kennel calls itself \"the shiggiest, most rowdy kennel on the Eastern Seaboard\".",
      latitude: 35.05, longitude: -78.88,
    },
    // ===== TEXAS =====
    // --- Austin ---
    {
      kennelCode: "ah3", shortName: "Austin H3", fullName: "Austin Hash House Harriers", region: "Austin, TX",
      website: "https://austinh3.org",
      logoUrl: "https://austinh3.org/wp-content/uploads/2016/11/AustinH3Logo.gif",
      facebookUrl: "https://www.facebook.com/groups/austinh3/",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Weekly",
      description: "Weekly Sunday runs in Austin.",
      latitude: 30.27, longitude: -97.74,
      twitterHandle: "austin_h3",
    },
    {
      kennelCode: "kawh3", shortName: "KAW!H3", fullName: "Keep Austin Weird Hash House Harriers", region: "Austin, TX",
      founder: "YOU'LL GO BLIND!!! (co-founder Crouching Tiger, Hidden Jacob)",
      website: "https://www.kawh3.com",
      logoUrl: "https://www.kawh3.com/uploads/3/1/7/9/31794437/editor/solokaw.png",
      facebookUrl: "https://www.facebook.com/KeepAustinWeirdH3",
      instagramHandle: "kaw.h3",
      twitterHandle: "KAW_H3",
      contactEmail: "keepaustinweirdh3@gmail.com",
      hashCash: "$5",
      foundedYear: 2014,
      scheduleDayOfWeek: "Thursday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      description: "Keep Austin Weird! H3 — Austin's weirdest drinking club with a running problem. Themed Thursday-night trails since 2014.",
      latitude: 30.27, longitude: -97.74,
    },
    // --- Houston ---
    {
      kennelCode: "h4-tx", shortName: "Houston H3", fullName: "Houston Hash House Harriers", region: "Houston, TX",
      scheduleNotes: "Sundays: 2 PM November to early March, 3 PM March to May, 4 PM June to September, 3 PM in October.",
      hashCash: "$7 (virgins free)", paymentLink: "https://linktr.ee/houstonh3", founder: "Captain Lewd", parentKennelCode: "philly-h3",
      website: "https://h4.org",
      logoUrl: "/kennel-logos/h4-tx.jpg",
      // Canonical FB group per h4.org header/footer (numeric-id group, not the
      // older vanity-handle `groups/HoustonHash/` — see #1389).
      facebookUrl: "https://www.facebook.com/groups/567061830081997",
      mailingListUrl: "https://groups.io/g/h4/join",
      foundedYear: 1979,
      scheduleDayOfWeek: "Sunday", scheduleTime: "3:00 PM", scheduleFrequency: "Weekly",
      description: "Houston Hash House Harriers (H4) — running, beer, and friends since 1979. Sunday afternoons on trail through the streets, mud, and shiggy of Houston.",
      latitude: 29.76, longitude: -95.37,
    },
    {
      kennelCode: "bmh3-tx", shortName: "BMH3", fullName: "Brass Monkey Hash House Harriers", region: "Houston, TX",
      website: "https://teambrassmonkey.blogspot.com",
      facebookUrl: "https://www.facebook.com/groups/teambrassmonkey/",
      foundedYear: 2010,
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", anchorDate: "2026-06-06" }],
      description: "Biweekly Saturday runs in the Houston area.",
      latitude: 30.04, longitude: -95.46,
    },
    {
      // #1703: description rewritten with cadence + shiggy detail; also UPDATE'd in
      // prisma/migrations/20260526120000_fix_profile_round_13/migration.sql
      // because ensureKennelRecords only fills NULLs.
      kennelCode: "mosquito-h3", shortName: "Mosquito H3", fullName: "Mosquito Hash House Harriers", region: "Houston, TX",
      facebookUrl: "https://www.facebook.com/groups/MosquitoH3/",
      hashCash: "$5 USD",
      // Legacy flat fields kept for fallback only — scheduleRules below are
      // authoritative for display + Travel Mode (#1438 multi-cadence migration).
      // scheduleFrequency corrected "Bimonthly" → "Biweekly" (1st & 3rd Wed
      // is twice-monthly, not every-other-month).
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Biweekly",
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=1WE", startTime: "18:30", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=3WE", startTime: "18:30", displayOrder: 1 },
      ],
      scheduleNotes: "1st & 3rd Wednesdays, 6:30 PM.",
      description: "Mosquito H3 runs on the first and third Wednesdays of the month on the west side of Houston, with trails outside Beltway 8 typically 3-4 miles in length and including shiggy.",
      latitude: 29.79, longitude: -95.76,
    },
    {
      // #1675: scheduleFrequency Monthly → Weekly and description rewritten with backronym + cadence;
      // also UPDATE'd in prisma/migrations/20260526120000_fix_profile_round_13/migration.sql
      // because ensureKennelRecords only fills NULLs.
      kennelCode: "moooouston-h3", shortName: "Moooouston H3", fullName: "Moooouston Hash House Harriers", region: "Houston, TX",
      foundedYear: 2016,
      scheduleDayOfWeek: "Monday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Mondays, 7:00 PM show / 7:30 PM go from a rotating Houston-area trailhead. Specific location announced per-event on the Houston Hash Calendar.",
      description: "Houston, TX kennel founded 2016. Backronym: Moving On On Over Optimal Urban Speeds ThRU Our Neighborhoods Hash House Harriers. Weekly Monday trails, typically 7:00 PM show / 7:30 PM go from rotating Houston-area trailheads.",
      latitude: 29.76, longitude: -95.37,
    },
    {
      kennelCode: "space-city-h3", shortName: "Space City H3", fullName: "Space City Hash House Harriers", region: "Houston, TX",
      scheduleDayOfWeek: "Tuesday", scheduleFrequency: "Biweekly",
      // Travel-prediction fix: dark kennel (no rule) → biweekly Tuesday from independent history.
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=TU", anchorDate: "2026-06-09" }],
      description: "Houston area Space City hash.",
      latitude: 29.76, longitude: -95.37,
    },
    {
      kennelCode: "galh3", shortName: "Galveston H3", fullName: "Galveston Hash House Harriers", region: "Houston, TX",
      logoUrl: "/kennel-logos/galh3.jpg",
      foundedYear: 2001, website: "https://h4.org/other-kennels", facebookUrl: "https://www.facebook.com/GalvIsleH3", scheduleDayOfWeek: "Saturday", scheduleTime: "3:00 PM", scheduleFrequency: "Monthly", parentKennelCode: "h4-tx",
      description: "Galveston Island and South Houston hash, south of the Beltway. Runs about monthly.",
      latitude: 29.30, longitude: -94.80,
    },
    // --- Dallas-Fort Worth ---
    {
      kennelCode: "dh3-tx", shortName: "Dallas H3", fullName: "Dallas Hash House Harriers", region: "Dallas-Fort Worth, TX",
      website: "http://www.dfwhhh.org",
      facebookUrl: "https://www.facebook.com/groups/1645429635716687",
      contactEmail: "DoubleDribble@att.net",
      hashCash: "$10",
      foundedYear: 1978,
      logoUrl: "/kennel-logos/dh3-tx.png",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly",
      description: "Biweekly Saturday runs in the Dallas area. Founded 1 October 1978 by 'Pockets' as a daughter of Singapore H3 — one of the older active kennels in North America.",
      latitude: 32.78, longitude: -96.80,
    },
    {
      kennelCode: "duhhh", shortName: "DUHHH", fullName: "Dallas Urban Hash House Harriers", region: "Dallas-Fort Worth, TX",
      parentKennelCode: "dh3-tx",
      logoUrl: "/kennel-logos/duhhh.png",
      facebookUrl: "https://www.facebook.com/groups/1645429635716687", founder: "71-1 (co-founder Sucks 4 U)",
      website: "http://www.dfwhhh.org",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Meet 6:30 PM, pack off 7:00 PM. A-to-A trails close to downtown Dallas (inside 635, except inside I-35/Loop 12 on the west).",
      hashCash: "$3, $5, or $7 (variable, pay the hare)",
      foundedYear: 2009,
      description: "Weekly Wednesday-evening hash in downtown Dallas, founded August 4, 2009. Meet 6:30 PM, pack off 7 PM; A-to-A trails ending at a low-key bar with food. 3-5 mile trails with light shiggy.",
      latitude: 32.78, longitude: -96.80,
    },
    {
      kennelCode: "noduhhh", shortName: "NODUHHH", fullName: "North of Dallas Urban Hash House Harriers", region: "Dallas-Fort Worth, TX",
      website: "http://www.dfwhhh.org",
      facebookUrl: "https://www.facebook.com/groups/1645429635716687",
      contactName: "Martha F. Stewart",
      scheduleDayOfWeek: "Monday", scheduleFrequency: "Biweekly",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO", anchorDate: "2026-06-01" }],
      hashCash: "$7.00",
      description: "Biweekly Monday runs north of Dallas.",
      latitude: 33.02, longitude: -96.70,
    },
    {
      kennelCode: "fwh3", shortName: "Fort Worth H3", fullName: "Fort Worth Hash House Harriers", region: "Dallas-Fort Worth, TX",
      logoUrl: "/kennel-logos/fwh3.png",
      facebookUrl: "https://www.facebook.com/groups/1645429635716687", contactEmail: "Ftworthh3@gmail.com", founder: "Tinkerbell (co-founders More Head, Pea Shooter)", parentKennelCode: "dh3-tx",
      website: "http://www.dfwhhh.org",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", anchorDate: "2026-06-06" }],
      scheduleNotes: "Every other Saturday afternoon; 3 PM during DST, 2 PM in winter. A beer stop is provided on trail.",
      hashCash: "$7 drinkers / $5 non-drinkers",
      foundedYear: 1987,
      description: "Biweekly Saturday-afternoon hash in the DFW area, founded March 31, 1987. A-to-B, A-to-A, or A-to-A' trails of 3-5 miles with variable shiggy; a beer stop on trail and a strict \"done is done\" after circle.",
      latitude: 32.75, longitude: -97.33,
    },
    {
      kennelCode: "yakh3", shortName: "YakH3", fullName: "Kayak Hash House Harriers", region: "Dallas-Fort Worth, TX",
      website: "http://www.dfwhhh.org", // NOSONAR — source has expired SSL
      scheduleDayOfWeek: "Sunday", scheduleTime: "12:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Seasonal kayak hash — paddle trails on DFW-area lakes (Grapevine Lake, Campion Trail canals). Roughly biweekly Sundays when in season; start time varies (noon to early afternoon).",
      hashCash: "BYOB",
      description: "Kayak hash on the lakes, rivers and creeks around Dallas-Fort Worth, held occasionally on Thursdays and Sundays: day trips, overnight and multi-day trips. Most trips suit beginners.",
      latitude: 32.97, longitude: -97.07,
      foundedYear: 2018,
    },
    // --- San Antonio ---
    {
      kennelCode: "sah3", shortName: "San Antonio H3", fullName: "San Antonio Hash House Harriers", region: "San Antonio, TX",
      website: "https://sanantonioh3.com/",
      logoUrl: "/kennel-logos/sah3.png", // #3603: gotothehash.net Texas page
      facebookUrl: "https://www.facebook.com/groups/355324508352374",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Seasonal: Fridays 6:30 PM (summer) / Sundays 3:30 PM (winter). $5 trail fee.",
      hashCash: "$5",
      // #3603: Half-Mind #455; gotothehash.net agrees on 1987.
      foundedYear: 1987,
      founder: "Captain Naked (co-founders Puke, Dr. Pocket Rocket)",
      parentKennelCode: "h4-tx",
      description: "Weekly runs in San Antonio. Schedule switches seasonally between Friday evenings and Sunday afternoons.",
      latitude: 29.42, longitude: -98.49,
    },
    // --- El Paso ---
    {
      kennelCode: "eph3", shortName: "El Paso H3", fullName: "El Paso Hash House Harriers", region: "El Paso",
      website: "https://www.elpasohash.com/",
      logoUrl: "https://storage.googleapis.com/wzukusers/user-32922669/images/5acbc8ff2ded2cWgAgB9/STAR_d200.jpg",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Weekly",
      scheduleNotes: "Sundays at 3:00 PM in summer and 2:00 PM in winter. Full moon runs usually start at 7:00 PM on the day of the full moon. Check the hareline, as times and places may change.",
      foundedYear: 1987,
      // #3556: elpasohash.com home page; start times: the 2026 calendar entries.
      contactEmail: "elpasohash@gmail.com",
      hashCash: "$7 (first-timers free)",
      founder: "Little John",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=SU;BYMONTH=3,4,5,6,7,8,9,10", startTime: "15:00", label: "Summer", validFrom: "03-01", validUntil: "10-31", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SU;BYMONTH=11,12,1,2", startTime: "14:00", label: "Winter", validFrom: "11-01", validUntil: "02-29", displayOrder: 1 },
      ],
      description: "El Paso's weekly Sunday hash, on-on since 1987.",
      latitude: 31.76, longitude: -106.49,
    },
    {
      kennelCode: "bjh3", shortName: "BJH3", fullName: "Border Jumpers Hash House Harriers", region: "El Paso, TX",
      website: "https://bjhash.carrd.co",
      logoUrl: "/kennel-logos/bjh3.jpg",
      facebookUrl: "https://www.facebook.com/groups/bjhash",
      contactEmail: "borderjumpersh3@gmail.com",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Two weekly hashes: Wednesday evenings and Saturday afternoons. See Carrd for current trail.",
      // The calendar shows a 3rd-Saturday run most months but almost no Wednesdays, so
      // Wednesday stays an undated "sometimes" sentinel.
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=3SA", confidence: "MEDIUM", label: "Saturday afternoon", displayOrder: 0 },
        { rrule: "CADENCE=WEEKLY;BYDAY=WE", confidence: "LOW", label: "Wednesday evening (occasional)", displayOrder: 1 },
      ],
      description: "A Drinking Club With a Running Problem — Border Jumpers Style!",
      latitude: 31.76, longitude: -106.49,
    },
    // --- Corpus Christi ---
    {
      kennelCode: "c2h3", shortName: "C2H3", fullName: "Corpus Christi Hash House Harriers", region: "Corpus Christi, TX",
      facebookUrl: "https://www.facebook.com/groups/corpuschristih3/",
      scheduleDayOfWeek: "Saturday", scheduleTime: "4:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "2nd Saturday of the month, 4:00 to 7:00 PM.",
      // #3358: the calendar's C2H3 series is FREQ=MONTHLY;BYDAY=2SA, 4-7 PM. The Thursday
      // 6:30 PM series belongs to BALH3 / Bay Area Larrikins.
      scheduleRules: [{ rrule: "FREQ=MONTHLY;BYDAY=2SA", startTime: "16:00" }],
      hashCash: "$5–$7",
      description: "Monthly second-Saturday afternoon hash in Corpus Christi.",
      latitude: 27.80, longitude: -97.40,
    },
    // Bay Area Larrikins + Coastal Bend share the Corpus Christi area calendar
    // (c2h3hash@gmail.com) and are routed off it via kennelPatterns. kennelCode
    // "cbh3" is taken by Miami's Corned Beef Hash, so Coastal Bend uses "cbh3-cc".
    {
      kennelCode: "balh3", shortName: "BALH3", fullName: "Bay Area Larrikins Hash House Harriers", region: "Corpus Christi, TX",
      // scheduleDayOfWeek from the shared c2h3hash@gmail.com calendar (all 369
      // stored BALH3 events use BYDAY=TH). contactEmail is the HashRego "Email MM"
      // address, shared with C2H3/CBH3 (the three co-administer the calendar) but
      // still the right kennel-admin mailbox. Website skipped — HashRego is the
      // only structured profile and a HashRego URL isn't a real kennel site. (#2100)
      scheduleDayOfWeek: "Thursday", scheduleTime: "6:30 PM",
      contactEmail: "c2h3hash@gmail.com",
      // hashCash is the correct single-"$" form. The #2101 audit flagged a
      // double-"$$5" artifact (the 3rd such finding after PGH-H3 #2006 and
      // NSWHHH #1972), but a prod query (2026-06-11) showed prod already holds
      // "$5" — the "$$5" is a markdown-escape display artifact, not stored data.
      hashCash: "$5",
      description: "Bay Area Larrikins hash in the Corpus Christi, TX area.",
      latitude: 27.8, longitude: -97.4,
    },
    {
      kennelCode: "cbh3-cc", shortName: "Coastal Bend H3", fullName: "Coastal Bend Hash House Harriers", region: "Corpus Christi, TX",
      description: "Coastal Bend hash in the Corpus Christi, TX area.",
      latitude: 27.8, longitude: -97.4,
    },
    // --- Killeen / Fort Cavazos / Temple / Belton ---
    // Hill Country H3 + its full-moon sister Heart of Texas H3 share the
    // hch3.net Google Calendar (routed via kennelPatterns, strict routing).
    {
      kennelCode: "hch3", shortName: "Hill Country H3", fullName: "Hill Country Hash House Harriers",
      region: "Killeen, TX", country: "USA",
      website: "https://hch3.net",
      facebookUrl: "https://www.facebook.com/groups/HillCountryH3/", // Half-Mind #448 (the site's own FB link is the Texas-wide group)
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Every other Saturday at 2 PM, year-round, around Killeen / Fort Cavazos / Temple / Belton.",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", anchorDate: "2026-11-14", startTime: "14:00", displayOrder: 0 },
      ],
      foundedYear: 2001, // hch3.net/hashhistory.htm "founded the Hill Country H3 on 02 Feb 01"; Half-Mind #448 agrees
      logoUrl: "/kennel-logos/hch3.png", // self-hosted from hch3.net/images/HCH gunbunny patch.png; magic bytes confirmed PNG
      description: "Every-other-Saturday 2 PM hash around Killeen, Fort Cavazos, Temple and Belton (Bell & Coryell Counties), founded in Temple in February 2001. Sister kennel Heart of Texas H3 runs the full-moon trails.",
    },
    {
      kennelCode: "hoth3", shortName: "Heart of Texas H3", fullName: "Heart of Texas Hash House Harriers",
      region: "Killeen, TX", country: "USA",
      website: "https://hch3.net/heart_of_texas_h3.htm",
      facebookUrl: "https://www.facebook.com/groups/HOTH3/", // Half-Mind #447
      // Friday nearest the full moon: Pass-2 FREQ=LUNAR, no scheduleRules (Bucharest FM precedent).
      scheduleDayOfWeek: "Friday", scheduleTime: "7:30 PM", scheduleFrequency: "Full Moon",
      scheduleNotes: "Friday nearest the full moon, 7:30 PM.",
      foundedYear: 1991, // Half-Mind #447 DOB 1991-06-06; calendar "HOTH3 Analversary" series anchored 1991-06-06
      founder: "Deep Throat (co-founder Rearender)", // Half-Mind #447 (founder field spells it "Deap"; its contact list "Deep")
      // Parent hash: Half-Mind #447 gives both Yongsan Kimchi H3 and Samurai H3 — unresolved, left unset.
      hashCash: "$5", // Hill Country GCal run notes: #501 "Bring $5.00", #503 "five bucks", #504 "Bring: … -$5"
      logoUrl: "/kennel-logos/hoth3.png", // self-hosted from hch3.net/images/HOTc.PNG; magic bytes confirmed PNG
      description: "Full-moon hash for the Killeen / Belton / Harker Heights area, running on the Friday nearest each full moon at 7:30 PM since June 1991. Sister kennel of Hill Country H3.",
    },
    {
      // HOTH3's weekly Wednesday "hump day" hash: 567 runs on the shared
      // hch3.net calendar, Dec 2010 → Oct 2021, none since. Split out of hoth3
      // (WS4, 2026-11-12) so the full-moon kennel's history and schedule stay
      // its own. Sole source: the frozen calendar archive.
      kennelCode: "hoth3-humpin", shortName: "HOTH3 Humpin Hash", fullName: "Heart of Texas H3 Humpin' Hash",
      region: "Killeen, TX", country: "USA",
      website: "https://hch3.net/heart_of_texas_h3.htm",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Wednesdays at 7 PM around Killeen / Harker Heights / Copperas Cove, 2010–2021. No runs listed since October 2021.",
      description: "Heart of Texas H3's weekly Wednesday-evening hash in the Killeen area, run from December 2010 to October 2021. Currently dormant.",
    },
    // ===== FLORIDA =====
    // --- Miami / South Florida ---
    {
      kennelCode: "mia-h3", shortName: "Miami H3", fullName: "Miami Hash House Harriers", region: "Miami, FL",
      website: "https://miamih3.com",
      facebookUrl: "https://www.facebook.com/groups/miami.hash.house.harriers",
      instagramHandle: "miami_h3",
      contactEmail: "miamihashhouseharriers@gmail.com",
      scheduleDayOfWeek: "Thursday", scheduleFrequency: "Weekly", scheduleTime: "6:30 PM",
      scheduleNotes: "Mostly Thursdays, with occasional special weekend events.",
      hashCash: "$5",
      logoUrl: "/kennel-logos/mia-h3.jpg",
      description: "Weekly Thursday runs in the Miami/Dade County area.",
    },
    {
      kennelCode: "wildcard-h3", shortName: "Wildcard H3", fullName: "Fort Lauderdale Wildcard Hash House Harriers", region: "Miami, FL",
      facebookUrl: "https://www.facebook.com/groups/373426549449867/",
      scheduleDayOfWeek: "Monday", scheduleFrequency: "Weekly",
      contactEmail: "wildcardh3@gmail.com",
      description: "Weekly Monday evening runs in the Fort Lauderdale area.",
    },
    {
      kennelCode: "h6", shortName: "Hollyweird", fullName: "Hollyweird Hash House Harriers Happy Hour", region: "Miami, FL",
      foundedYear: 2020, founder: "Facedown Ass Up / Lazy Lay (co-founder Virgin Captain)", parentKennelCode: "wildcard-h3",
      facebookUrl: "https://www.facebook.com/HollyweirdH6/",
      scheduleDayOfWeek: "Friday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      hashCash: "Free",
      description: "Weekly Friday evening runs in the Hollywood/Dania Beach/Hallandale area. BYOB.",
    },
    {
      // website pbh3.org is a dead GoDaddy parking page (#1921) — intentionally
      // omitted. The only run source is the private FB group, so the kennel is
      // limited to the STATIC_SCHEDULE placeholder (no public per-run source
      // exists — #1922/#1923, documented triage). No public logo found; founded
      // year unknown (FB group created 2010 is only a lower bound).
      kennelCode: "pbh3", shortName: "Palm Beach H3", fullName: "Palm Beach Hash House Harriers", region: "Miami, FL",
      facebookUrl: "https://www.facebook.com/groups/pbhhh/",
      scheduleDayOfWeek: "Saturday / Sunday", scheduleTime: "3:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Every other weekend, on a Saturday or a Sunday. Dates and start locations are posted in the Facebook group.",
      description: "Every-other-weekend runs in the Palm Beach County area, on Saturdays or Sundays.",
    },
    {
      kennelCode: "cbh3", shortName: "CBH3", fullName: "Corned Beef Hash House Harriers", region: "Miami, FL",
      description: "Palm Beach County hashing community.",
    },
    {
      kennelCode: "tch3-fl", shortName: "TCH3", fullName: "Treasure Coast Hash House Harriers", region: "Miami, FL",
      contactEmail: "pgakids2001@gmail.com",
      description: "Hashing in the Stuart / Treasure Coast area.",
    },
    // --- Florida Keys ---
    {
      kennelCode: "kwh3", shortName: "Key West H3", fullName: "Key West Hash House Harriers", region: "Florida Keys",
      foundedYear: 1993, founder: "Bridge Bandit (co-founder Slomo)",
      website: "https://keywesthash.com",
      logoUrl: "https://keywesthash.com/uploads/3/5/0/4/35048257/kwh3-happi-coat-logo_orig.jpg",
      contactEmail: "keywesthash@gmail.com",
      hashCash: "$5-$10",
      scheduleDayOfWeek: "Saturday / Wednesday", scheduleFrequency: "Biweekly",
      scheduleNotes: "Every other Wednesday/Saturday; ~6 PM winter, ~7 PM summer",
      description: "Biweekly hashing in Key West with pickup hashes on off-weeks.",
    },
    // --- Tampa Bay ---
    {
      kennelCode: "tbh3-fl", shortName: "Tampa Bay H3", fullName: "Tampa Bay Hash House Harriers", region: "Tampa Bay, FL",
      facebookUrl: "https://www.facebook.com/groups/908538665893063/",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly",
      foundedYear: 1988,
      description: "The original Tampa Bay Hash. Biweekly Saturday/Sunday runs.",
    },
    {
      kennelCode: "jrh3", shortName: "Jolly Roger H3", fullName: "Tampa Bay Jolly Roger Hash House Harriers", region: "Tampa Bay, FL",
      website: "https://www.jollyrogerh3.com",
      facebookUrl: "https://www.facebook.com/groups/139148932829915/",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      hashCash: "$7", foundedYear: 2003,
      contactEmail: "dab@jollyrogerh3.com",
      scheduleNotes: "Show 6 PM, Go 7 PM. Currently on hiatus — looking for new GM.",
      description: "Weekly Wednesday evening runs in the Tampa area.",
    },
    {
      kennelCode: "sph3-fl", shortName: "St Pete H3", fullName: "St Pete Hash House Harriers", region: "Tampa Bay, FL",
      website: "https://sph3.com",
      logoUrl: "https://www.jollyrogerh3.com/St%20Pete%20H3%20Black%20BR.jpg",
      facebookUrl: "https://www.facebook.com/groups/stpetehashhouseharriers/",
      scheduleDayOfWeek: "Friday", scheduleTime: "6:00 PM", scheduleFrequency: "Biweekly",
      description: "Every other Friday evening runs in St. Petersburg.",
    },
    {
      kennelCode: "circus-h3", shortName: "Circus H3", fullName: "Sarasota Circus Hash House Harriers", region: "Tampa Bay, FL",
      logoUrl: "/kennel-logos/circus-h3.png",
      facebookUrl: "https://www.facebook.com/groups/circushash/",
      scheduleDayOfWeek: "Sunday", scheduleTime: "3:00 PM", scheduleFrequency: "Biweekly",
      hashCash: "$5",
      description: "Every other Sunday afternoon runs in the Sarasota area.",
    },
    {
      kennelCode: "nsah3", shortName: "NSAH3", fullName: "No Strings Attached Hash House Harriers", region: "Tampa Bay, FL",
      facebookUrl: "https://www.facebook.com/groups/NSAH3",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Biweekly",
      description: "Every other Sunday afternoon runs in the Tampa Bay area.",
    },
    {
      kennelCode: "lush", shortName: "LUSH", fullName: "Loosely-United Sun-Coast Hashers", region: "Tampa Bay, FL",
      facebookUrl: "https://www.facebook.com/groups/324974571563311/",
      scheduleFrequency: "Monthly",
      scheduleNotes: "As requested; represents all WCF kennels.",
      description: "Pan-West Central Florida kennel for inter-kennel events.",
    },
    {
      kennelCode: "b2b-h3", shortName: "B2BH3", fullName: "Bay 2 Beaches Hash House Harriers", region: "Tampa Bay, FL",
      facebookUrl: "https://www.facebook.com/groups/1387039994854156",
      logoUrl: "https://www.jollyrogerh3.com/B2BH3%20Logo.jpg",
      foundedYear: 2014,
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:00 PM", scheduleFrequency: "Monthly",
      scheduleRules: [{ rrule: "FREQ=MONTHLY;BYDAY=1SU", startTime: "14:00" }],
      scheduleNotes: "1st Sunday afternoon of each month.",
      description: "Monthly multi-activity hash encompassing the Tampa Bay area and Pinellas Beaches. First Sunday of each month — running, paddling, cycling, kegball, and Hash Challenges. BYOB.",
    },
    {
      kennelCode: "lh3-fl", shortName: "Lakeland H3", fullName: "Lakeland Hash House Harriers", region: "Tampa Bay, FL",
      facebookUrl: "https://www.facebook.com/groups/283053549709909",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Monthly",
      scheduleNotes: "1st Sunday afternoon of each month.",
      description: "Monthly Sunday runs in Lakeland.",
    },
    {
      kennelCode: "barf-h3", shortName: "BARFH3", fullName: "Bay Area Frolic Hash House Harriers", region: "Tampa Bay, FL",
      facebookUrl: "https://www.facebook.com/groups/712867073080299",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Monthly",
      scheduleNotes: "Occasional Saturday afternoons as scheduled.",
      description: "Monthly Saturday runs in the Tampa Bay area.",
    },
    {
      kennelCode: "sbh3", shortName: "Spring Brooks H3", fullName: "Spring Brooks Hash House Harriers", region: "Tampa Bay, FL",
      logoUrl: "https://www.jollyrogerh3.com/SpringBooksH3Logo.jpg",
      facebookUrl: "https://www.facebook.com/groups/1704337600123871",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly",
      scheduleNotes: "Saturdays opposite TBH3 or BARFH3.",
      description: "Biweekly Saturday runs in the Tampa Bay area.",
    },
    {
      kennelCode: "tth3-fl", shortName: "Taco Tuesday H3", fullName: "Taco Tuesday Hash House Harriers", region: "Tampa Bay, FL",
      facebookUrl: "https://www.facebook.com/groups/tacotuesdayh3private/",
      scheduleDayOfWeek: "Tuesday", scheduleFrequency: "Monthly",
      scheduleNotes: "4th Tuesday evening of each month.",
      description: "Monthly Tuesday evening runs in the Tampa Bay area.",
    },
    // --- Orlando / Central Florida ---
    {
      kennelCode: "o2h3", shortName: "O2H3", fullName: "Other Orlando Hash House Harriers", region: "Orlando, FL",
      website: "https://www.o2h3.net",
      facebookUrl: "https://www.facebook.com/OtherOrlandoH3/",
      contactEmail: "hashcalendar@gmail.com", hashCash: "$7",
      scheduleDayOfWeek: "Saturday", scheduleTime: "1:25 PM", scheduleFrequency: "Weekly",
      foundedYear: 1986,
      scheduleNotes: "Every Saturday afternoon + full moon evenings.",
      description: "Central Florida's longest-running kennel (est. 1986). Weekly Saturday runs, 2000+ hashes completed.",
    },
    {
      kennelCode: "okissme-h3", shortName: "OKissMe H3", fullName: "OKissMe Hash House Harriers", region: "Orlando, FL",
      website: "https://okissmeh3.com",
      contactEmail: "OKissMeH3@gmail.com",
      scheduleDayOfWeek: "Sunday", scheduleTime: "11:00 AM", scheduleFrequency: "Monthly",
      foundedYear: 2022,
      description: "Monthly Sunday morning trails on the Orlando/Kissimmee border.",
    },
    {
      kennelCode: "bvd-h3", shortName: "BVDH3", fullName: "BVD Hash House Harriers", region: "Orlando, FL",
      website: "https://www.bvdh3.net",
      facebookUrl: "https://www.facebook.com/groups/506635549502193/",
      scheduleDayOfWeek: "Saturday", scheduleTime: "4:00 PM", scheduleFrequency: "Biweekly",
      // #3337: seasonal times from Half-Mind #180; drinking practice from bvdh3.net/about.
      scheduleNotes: "Every other Saturday: 4:00 PM during daylight saving time, 2:00 PM in winter. Drinking practice most Thursdays at various venues.",
      hashCash: "$5", foundedYear: 1999,
      description: "Hashing in the Melbourne / Palm Bay / Brevard County area.",
    },
    {
      kennelCode: "h3sc", shortName: "Space Coast H3", fullName: "Space Coast Hash House Harriers", region: "Orlando, FL",
      // No website: h3sc.com now belongs to an adult site. Hidden in prod: the club's public group
      // has been paused since Nov 2025 and says it meets on "periodic Wednesdays".
      facebookUrl: "https://www.facebook.com/groups/235580875330199/",
      scheduleDayOfWeek: "Wednesday", scheduleFrequency: "Irregular",
      description: "Occasional Wednesday runs in Brevard County (Mims to Malabar). 21+ only.",
    },
    {
      kennelCode: "gatr-h3", shortName: "GATR H3", fullName: "Gainesville Area Thirsty Runners", region: "Gainesville, FL",
      scheduleNotes: "Usually the 2nd Saturday monthly, plus one or two extra trails. Start times vary.",
      foundedYear: 2004, facebookUrl: "https://www.facebook.com/gatrh3", logoUrl: "https://secure.gravatar.com/blavatar/1f45d3bbd84ab88a7db3fe82e911e3016a4670f22c7caf5767ebb4d182c31526?s=200", founder: "Doofus White Boy",
      website: "https://gatrh3.wordpress.com",
      contactEmail: "gatrh3@gmail.com",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Monthly",
      hashCash: "$10 (2nd timers free on some trails)",
      description: "Gainesville-area hash with relatively easy 2-4 mile trails for walkers, joggers and runners. An adults-only, 'no touch' hash: nothing is compulsory.",
    },
    // --- Daytona Beach ---
    {
      kennelCode: "dbh3", shortName: "DBH3", fullName: "Daytona Beach Hash House Harriers", region: "Daytona Beach, FL",
      website: "http://dbh3.us",
      scheduleDayOfWeek: "Wednesday", scheduleFrequency: "Weekly",
      foundedYear: 1989,
      description: "Weekly Wednesday runs in Daytona Beach. Hosts annual Bike Week Hash.",
    },
    // --- Jacksonville ---
    {
      kennelCode: "jax-h3", shortName: "JaxH3", fullName: "Jacksonville Hash House Harriers", region: "Jacksonville, FL",
      website: "https://www.jaxh3.com",
      facebookUrl: "https://www.facebook.com/groups/JaxH3/",
      contactEmail: "Tikiguy0317@gmail.com",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly",
      scheduleTime: "6:30 PM", // 12-hr kennel default; per-trail startTime (11:00-18:20 observed) is authoritative
      walkersWelcome: true, // jaxh3.com/hash-guides: "pack may be made up of both walkers and runners"
      hashCash: "$6", // jaxh3.com/hash-guides: "$6 Hash Cash is typical cost"
      logoUrl: "/kennel-logos/jax-h3.jpg", // self-hosted; magic bytes confirmed JPEG
      latitude: 30.3322, longitude: -81.6557,
      description: "Every other Saturday runs in Jacksonville.",
      // foundedYear / dogFriendly / instagramHandle: unverifiable — omitted (flagged)
    },
    // --- Tallahassee ---
    {
      kennelCode: "tna-h3", shortName: "T&AH3", fullName: "Tallahassee & Area Hash House Harriers", region: "Tallahassee, FL",
      website: "https://tnah3.wordpress.com",
      contactEmail: "gmtallyh3@gmail.com",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly",
      foundedYear: 1993,
      scheduleNotes: "Every other Saturday afternoon. Thursday social dinner/drinks.",
      description: "Biweekly Saturday runs in the Tallahassee area.",
    },
    // --- Florida Panhandle ---
    {
      kennelCode: "pch3", shortName: "PCH3", fullName: "Panama City Hash House Harriers", region: "Florida Panhandle",
      website: "https://www.pch3.com",
      facebookUrl: "https://www.facebook.com/PCH3FL/",
      contactEmail: "pch3gm@gmail.com",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly",
      description: "Every other Saturday runs in Panama City. 501(c) registered.",
      hashCash: "$6",
      logoUrl: "/kennel-logos/pch3.png",
    },
    {
      kennelCode: "survivor-h3", shortName: "Survivor H3", fullName: "Survivor Hash House Harriers", region: "Florida Panhandle",
      logoUrl: "/kennel-logos/survivor-h3.jpg",
      foundedYear: 2001, founder: "Tickle My Twinky (co-founder Turd Bird)", hashCash: "$6",
      facebookUrl: "https://www.facebook.com/SurvivorH3/",
      contactEmail: "mismanagement@survivorh3.com",
      scheduleFrequency: "Irregular", // #4213: two runs listed for 2026
      description: "Occasional trails in the Pensacola area. Hosts annual Red Dress Run.",
    },
    {
      kennelCode: "ech3-fl", shortName: "ECH3", fullName: "Emerald Coast Hash House Harriers", region: "Florida Panhandle",
      facebookUrl: "https://www.facebook.com/FWBAreaHHH",
      description: "Hashing in the Fort Walton Beach / Destin area.",
    },
    // ===== GEORGIA =====
    // --- Atlanta Metro ---
    {
      kennelCode: "ah4", shortName: "Atlanta H4", fullName: "Atlanta Hash House Harriers & Harriettes", region: "Atlanta, GA",
      // #1416: the https://board.atlantahash.com forum subdomain hangs from every
      // network we test (cloud egress + NAS) though it reportedly loads over HTTP on
      // residential connections. Point the public website at the HTTP root, which is
      // the canonical reachable surface for end users (plain <a href> HTTP links carry
      // no mixed-content risk). The board source is tracked separately in #2054.
      website: "http://atlantahash.com", // NOSONAR — see #1416 above: HTTPS hangs from every network tested; HTTP is the reachable surface
      scheduleDayOfWeek: "Saturday", scheduleTime: "1:00 PM", scheduleFrequency: "Weekly",
      // The board lists AH4 on alternate Saturdays (25 runs in 52 weeks, 21 on one week-parity);
      // a weekly rule hit 53%, the anchored biweekly 88%. Anchor = a recent in-phase run.
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", anchorDate: "2026-10-31", startTime: "13:00", confidence: "MEDIUM" },
      ],
      hashCash: "$10", foundedYear: 1978,
      contactEmail: "info@atlantahash.com",
      description: "Atlanta's original hash. Weekly Saturday runs.",
    },
    {
      kennelCode: "ph3-atl", shortName: "Pinelake H3", fullName: "Pinelake Hash House Harriers", region: "Atlanta, GA",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Gather 1:30 PM, on-out 2:00 PM.",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", anchorDate: "2026-06-06", startTime: "14:00" }],
      hashCash: "$10",
      description: "Alternate Saturday runs in the Atlanta metro area.",
    },
    {
      // #1572: scheduleTime 1:30 → 1:00 PM (atlantahash.com pages/black-sheep.html
      // "On-out is every other Sunday, at 1PM"). Hash cash $10 set as structured
      // field (per issue #1572) AND mirrored in the description for kennel-card
      // readability. Old `blacksheephash.com` website has lapsed (HugeDomains
      // parking) — leaving website blank rather than pointing at the umbrella site.
      kennelCode: "bsh3", shortName: "Black Sheep", fullName: "Black Sheep Hash House Harriers", region: "Atlanta, GA",
      scheduleDayOfWeek: "Sunday", scheduleTime: "1:00 PM", scheduleFrequency: "Biweekly",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SU", anchorDate: "2026-05-31", startTime: "13:00" }],
      hashCash: "$10",
      description: "Alternate Sunday high-shiggy trails in Atlanta — also known as Rainbow Sheep, where any color of the rainbow is fine as long as it's black. Come for the shiggy; stay for more shiggy. Hash cash $10.",
    },
    {
      kennelCode: "sobh3", shortName: "SOBH3", fullName: "Slow Old Bastards Hash House Harriers", region: "Atlanta, GA",
      scheduleDayOfWeek: "Sunday", scheduleTime: "1:30 PM", scheduleFrequency: "Biweekly",
      description: "Alternate Sunday runs in Atlanta. Easy-going pace.",
    },
    {
      // #1589: scheduleTime 7:00 → 7:25 PM ("Meet at 7, on-out at 7:25" — consistent
      // across atlantahash.com/pages/moonlite.html, forum tagline, and trail posts).
      // Description sourced from forum tagline at viewforum.php?f=8.
      kennelCode: "mlh4", shortName: "MLH4", fullName: "Atlanta Moonlite Hash House Harriers", region: "Atlanta, GA",
      scheduleDayOfWeek: "Monday", scheduleTime: "7:25 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Meet at 7, on-out at 7:25.",
      description: "Monday evenings under the moonlight in Atlanta. Typically an A-to-A trail of four-ish miles, ending at a bar or restaurant that will put up with us on a Monday.",
    },
    {
      kennelCode: "whh3", shortName: "WHH3", fullName: "Wheelhopper Mountain Bike H3", region: "Atlanta, GA",
      scheduleFrequency: "Monthly", scheduleNotes: "3rd Sunday, 1:00 PM. Mountain bike hash.",
      description: "Monthly mountain bike hashing in the Atlanta area.",
    },
    {
      kennelCode: "sluth3", shortName: "SLUT H3", fullName: "Short Lazy Urban Thursday H3", region: "Atlanta, GA",
      scheduleFrequency: "Monthly", scheduleNotes: "1st Thursday, 7:00 PM.",
      hashCash: "$10", // $10 all-inclusive (beer, food, trail) — consistent across Atlanta Hash Board posts
      // #2512: corrects wrong "Since first known run in 2025" display — Atlanta Hash Board's
      // oldest SLUT topic is #247 (Jun 2023); run numbering implies the kennel predates the
      // forum itself, so 2023 is a verified floor, not the exact founding year.
      foundedYear: 2023,
      description: "Monthly Thursday evening urban trail in Atlanta.",
    },
    {
      kennelCode: "duffh3", shortName: "DUFF H3", fullName: "DUFF Hash House Harriers", region: "Atlanta, GA",
      scheduleFrequency: "Monthly", scheduleNotes: "Monthly Wednesday.",
      description: "Monthly Wednesday hashing in Atlanta.",
    },
    {
      // The former sch3-atl "Southern Comfort H3" was retired into this kennel (#2516,
      // migration 20261130130000_retire_sch3_atl_into_soco): atlantahash.com lists one
      // kennel, "SOCO, Southern Comfort: one Friday a month, 7:00 PM".
      kennelCode: "soco-h3", shortName: "SoCo", fullName: "Southern Coven Hash House Harriers", region: "Atlanta, GA",
      scheduleDayOfWeek: "Friday", scheduleTime: "7:00 PM", scheduleFrequency: "Monthly", scheduleNotes: "3rd Friday.",
      hashCash: "$10 / $15", foundedYear: 2023, // active since Jul 2023 (earlier than the shown first-run year)
      description: "Monthly Friday hashing in Atlanta.",
    },
    {
      // #1585: move schedule out of scheduleNotes into structured fields.
      // Cadence is 1st or occasionally 2nd Sunday (HashRego cross-ref) — anchored
      // on 1st in `Source.config.rrule`, noted here for the kennel card.
      // Hash cash $8 from HashRego ("Average Shiggy: $8").
      kennelCode: "hmh3", shortName: "HMH3", fullName: "Hog Mountain Hash House Harriers", region: "Atlanta, GA",
      scheduleDayOfWeek: "Sunday", scheduleTime: "1:30 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "1st (occasionally 2nd) Sunday of the month.",
      hashCash: "$8",
      description: "Monthly Sunday trails in the north Georgia foothills outside Atlanta.",
    },
    {
      // #1582: move schedule out of scheduleNotes into structured fields.
      // No upstream source for socials/contact/branding (see #1583).
      kennelCode: "cunth3-atl", shortName: "CUNT H3", fullName: "C U Next Tuesday H3", region: "Atlanta, GA",
      scheduleDayOfWeek: "Tuesday", scheduleTime: "7:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "1st Tuesday of the month.",
      description: "Monthly Tuesday evening trail in Atlanta.",
    },
    {
      kennelCode: "dsh3-atl", shortName: "Dark Side H3", fullName: "Dark Side Hash House Harriers", region: "Atlanta, GA",
      scheduleNotes: "New moon schedule — dates posted on Facebook.",
      description: "New moon trail runs in Atlanta. Schedule follows lunar calendar.",
    },
    // --- Savannah (update existing SavH3 — region fix + profile enrichment) ---
    {
      kennelCode: "savh3", shortName: "Savannah H3", fullName: "Savannah Hash House Harriers", region: "Savannah, GA",
      website: "https://www.meetup.com/savannah-hash-house-harriers/",
      facebookUrl: "https://www.facebook.com/groups/savh3",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Weekly",
      hashCash: "$5", foundedYear: 1990,
      // Thursdays are "Thirsty Thursday / Drinking Practice" socials, not trails (#3624).
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=SA", startTime: "14:00", confidence: "MEDIUM", label: "Saturday trail", displayOrder: 0 },
        { rrule: "CADENCE=WEEKLY;BYDAY=TH", startTime: "18:30", confidence: "LOW", label: "Thursday drinking practice", displayOrder: 1 },
      ],
      description: "Weekly Saturday runs in the Savannah area.",
    },
    // --- Augusta ---
    {
      kennelCode: "pfh3", shortName: "Peach Fuzz H3", fullName: "Peach Fuzz Hash House Harriers", region: "Augusta, GA",
      foundedYear: 2000, // "founded on June 9, 2000 in North Augusta, SC" (About page); first run 10 Jun 2000
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Biweekly",
      description: "Alternate Wednesday evening runs in Augusta.",
      hashCash: "$5", // About page trail postings: "5 dollars hash cash"
      signatureEvent: "Green Jacket Run", // About page: "Special Event & Date: Green Jacket Run, Masters Week"
      website: "https://pfh3.blogspot.com/",
      facebookUrl: "https://www.facebook.com/groups/peachfuzzh3",
      // Self-hosted (Blogger CDN URLs are not guaranteed stable): blog header
      // newpeach-header.png mirrored to public/kennel-logos/ (#2042).
      logoUrl: "/kennel-logos/pfh3.png",
    },
    {
      kennelCode: "augh3", shortName: "AUGH3", fullName: "Augusta Underground Hash House Harriers", region: "Augusta, GA",
      facebookUrl: "https://www.facebook.com/augustaundergroundH3",
      contactEmail: "fuzzyundergroundh3@gmail.com",
      hashCash: "$5",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly",
      description: "Alternate Saturday runs in the Augusta area.",
      foundedYear: 2012,
      parentKennelCode: "sech3",
    },
    // --- Macon ---
    {
      kennelCode: "mgh4", shortName: "MGH4", fullName: "Middle Georgia Hash House Harriers", region: "Macon, GA",
      // Legacy flat fields kept for fallback only — scheduleRules below are
      // authoritative for display + Travel Mode (Codex review on PR #1684).
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=WE", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", startTime: "14:00", displayOrder: 1 },
      ],
      scheduleNotes: "Every Wednesday, every other Saturday.",
      hashCash: "$5",
      foundedYear: 2001,
      facebookUrl: "https://www.facebook.com/groups/middlegeorgiahash",
      description: "Middle Georgia's hash kennel, established 2001. Runs every Wednesday plus alternate Saturdays in the Macon area.",
    },
    {
      kennelCode: "w3h3-ga", shortName: "W3H3", fullName: "Wednesday Wednesday Wednesday H3", region: "Macon, GA",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      description: "Weekly Wednesday evening hash in Macon, except on the first Wednesday of the month. Trails are usually 2-5 miles with beer stops. Shares its website and mismanagement with sister kennel MGH4.",
      website: "https://mgh4.com",
      scheduleNotes: "Meet 6:30 PM, hare away 7:00 PM. No trail on the first Wednesday of the month (drinking practice at a local bar).",
    },
    // --- Columbus ---
    {
      kennelCode: "cvh3", shortName: "CVH3", fullName: "Chattahoochee Valley Hash House Harriers", region: "Columbus, GA",
      logoUrl: "/kennel-logos/cvh3.jpg", // #3565: Hash Rego kennel page
      foundedYear: 2000,
      scheduleDayOfWeek: "Saturday", scheduleTime: "11:00 AM", scheduleFrequency: "Biweekly",
      // #3565: founder: Half-Mind #15; email: Hash Rego kennel page. Parent hash Yong-San H3 is not in HashTracks.
      contactEmail: "ChattValleyHash@yahoo.com",
      founder: "Seaman Shower (co-founders Bloody Mary, Astroglide)",
      description: "Alternate Saturday morning runs in the Columbus/Chattahoochee Valley area.",
    },
    // --- Rome ---
    {
      kennelCode: "r2h3", shortName: "R2H3", fullName: "Rumblin' Roman Hash House Harriers", region: "Rome, GA",
      facebookUrl: "https://www.facebook.com/groups/r2h3rome",
      scheduleFrequency: "Monthly", scheduleNotes: "2nd Saturday, 2:30 PM.",
      description: "Monthly Saturday runs in Rome, GA.",
    },
    // ===== SOUTH CAROLINA =====
    // --- Charleston ---
    {
      kennelCode: "ch3-sc", shortName: "Charleston H3", fullName: "Charleston Hash House Harriers", region: "Charleston, SC",
      scheduleDayOfWeek: "Thursday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      foundedYear: 1988,
      description: "Weekly Thursday evening trail runs in Charleston.",
    },
    {
      kennelCode: "chh3", shortName: "CHH3", fullName: "Charleston Happy Heretics Hash House Harriers", region: "Charleston, SC",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "2nd & 4th Saturdays, 2:00 PM winter / 4:00 PM summer.",
      website: "https://www.meetup.com/charlestonheretics/",
      facebookUrl: "https://www.facebook.com/charlestonheretics",
      instagramHandle: "charleston_hereticsh3",
      // #1723: same cadence (2nd & 4th Saturday) but seasonal start time (2 PM winter /
      // 4 PM summer — observed 16:00 in June, 14:00 Sep–May). The naive encoding (same
      // rrule, two startTimes) collides on @@unique([kennelId,rrule,source]); disjoint
      // BYMONTH keeps the four rrules distinct so each carries its own startTime
      // (mirrors Budapest #2096). generateOccurrences filters dates by BYMONTH.
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=2SA;BYMONTH=6,7,8", startTime: "16:00", label: "Summer (Jun–Aug)", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=4SA;BYMONTH=6,7,8", startTime: "16:00", label: "Summer (Jun–Aug)", displayOrder: 1 },
        { rrule: "FREQ=MONTHLY;BYDAY=2SA;BYMONTH=1,2,3,4,5,9,10,11,12", startTime: "14:00", label: "Winter (Sep–May)", displayOrder: 2 },
        { rrule: "FREQ=MONTHLY;BYDAY=4SA;BYMONTH=1,2,3,4,5,9,10,11,12", startTime: "14:00", label: "Winter (Sep–May)", displayOrder: 3 },
      ],
      hashCash: "$5", foundedYear: 1997,
      logoUrl: "/kennel-logos/chh3.jpg", // #3344: Meetup group crest
      // #3344: Half-Mind #416.
      founder: "Shit Happens (co-founders Melon Molester, Bo Peep)",
      parentKennelCode: "ch3-sc",
      description: "Biweekly Saturday runs in Charleston. Free for virgins.",
    },
    {
      kennelCode: "budh3", shortName: "BUDH3", fullName: "Beaufort Ugly Dog Hash House Harriers", region: "Charleston, SC",
      scheduleDayOfWeek: "Saturday", scheduleTime: "3:00 PM", scheduleFrequency: "Biweekly",
      foundedYear: 2008,
      founder: "MoneyShot", // #3258: Half-Mind #413 only (unverified)
      // #3258: lineage per Half-Mind #413
      description: "Alternate Saturday runs in Beaufort and the surrounding area. Parented by Iwakuni White Snake H3; no longer part of Savannah H3.",
    },
    // --- Columbia ---
    {
      kennelCode: "colh3", shortName: "ColH3", fullName: "Columbian Hash House Harriers", region: "Columbia, SC",
      // #3584: Half-Mind #415, 21 Sep 2026: "No set day or time". Listing-only in prod, so no schedule rules.
      scheduleFrequency: "Irregular", scheduleNotes: "No set day or time; at least one trail a quarter. Check the Facebook group.",
      facebookUrl: "https://www.facebook.com/groups/columbianh3/",
      hashCash: "$5", foundedYear: 1986, // cash: Half-Mind #415
      // #3585: the kennel's Google site and pedigree document; parent: Half-Mind #415.
      website: "https://sites.google.com/site/columbianhhh/",
      logoUrl: "/kennel-logos/colh3.jpg", // #3585: Half-Mind #415
      contactEmail: "ch3hashflash@gmail.com",
      founder: "Hash Harlot & Slippery Seaman",
      parentKennelCode: "samurai-h3",
      description: "Oldest kennel in South Carolina (1986). Under-21s need to bring a parent or legal guardian.",
    },
    {
      kennelCode: "sech3", shortName: "SecH3", fullName: "Secession Hash House Harriers", region: "Columbia, SC",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly",
      scheduleNotes: "Every other Saturday, 3:00 PM summer / 1:30 PM winter (monthly in winter).",
      foundedYear: 2009,
      description: "Alternate Saturday runs in the Columbia area. Spawned from Columbian H3.",
    },
    {
      kennelCode: "palh3", shortName: "PalH3", fullName: "Palmetto Hash House Harriers", region: "Columbia, SC",
      website: "https://sites.google.com/view/palmettoh3",
      logoUrl: "/kennel-logos/palh3.jpg",
      facebookUrl: "https://www.facebook.com/PalmettoH3/",
      contactEmail: "palmettoh3@gmail.com",
      hashCash: "$10 (2nd trail free)",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Twice monthly",
      scheduleNotes: "2nd & 4th Saturday",
      foundedYear: 2018,
      description: "Twice-monthly Saturday runs (2nd & 4th Saturday) based in Sumter, SC. Small kennel from Columbia-area hashers.",
    },
    // --- Greenville ---
    {
      kennelCode: "uh3", shortName: "Upstate H3", fullName: "Upstate Hash House Harriers", region: "Greenville, SC",
      scheduleDayOfWeek: "Saturday / Sunday", scheduleFrequency: "Biweekly",
      scheduleNotes: "Roughly every other week, on a Saturday or a Sunday. Dates are posted in the Facebook group.",
      website: "https://www.upstatehashers.com/",
      facebookUrl: "https://www.facebook.com/p/Upstate-Hash-House-Harriers-100087329174970/",
      logoUrl: "https://static1.squarespace.com/static/571ea6bb40261d7789831023/t/6567e6afcef58d79816747c1/1701308079290/UHHH%2BLogo.jpg?format=1500w",
      foundedYear: 1998,
      description: "Most established Greenville kennel (~700 runs). 21+ only.",
    },
    {
      kennelCode: "goth3", shortName: "GOTH3", fullName: "Greenville's Other Hash House Harriers", region: "Greenville, SC",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Monthly",
      scheduleNotes: "Monthly, ~2:30 PM (variable day).",
      foundedYear: 2022,
      description: "Casual walker/runner mix in Greenville.",
    },
    {
      kennelCode: "lth3", shortName: "LTH3", fullName: "Luna Ticks Hash House Harriers", region: "Greenville, SC",
      scheduleNotes: "Every full moon + new moon. Moon-phase schedule.",
      foundedYear: 2020,
      description: "Moon-phase trail runs in the Greenville area.",
    },
    // --- Myrtle Beach ---
    {
      kennelCode: "gsh3", shortName: "GSH3", fullName: "Grand Strand Hash House Harriers", region: "Myrtle Beach, SC",
      logoUrl: "/kennel-logos/gsh3.jpg",
      hashCash: "$5 (virgins free)", founder: "Pink Cosmo (co-founders Gazelleria, Goat Touch Me, Midget Rodeo, Pretty Bi (but No Brown Eye))", parentKennelCode: "savh3",
      scheduleDayOfWeek: "Saturday", scheduleTime: "4:00 PM", scheduleFrequency: "Biweekly",
      facebookUrl: "https://www.facebook.com/GrandStrandHashing/",
      instagramHandle: "grandstrandmyrtlebeachh3",
      contactEmail: "grandstrandhashcash@gmail.com",
      foundedYear: 2018,
      description: "Alternate Saturday runs in the Myrtle Beach area. Also hosts pub crawls.",
    },
    // ===== OREGON =====
    // --- Portland ---
    {
      kennelCode: "n2h3", shortName: "N2H3", fullName: "No Name Hash House Harriers",
      region: "Portland, OR",
      website: "https://beercheck.wixsite.com/nonameh3",
      facebookUrl: "https://www.facebook.com/nonameh3.onon/",
      instagramHandle: "no_name_hash",
      twitterHandle: "NoNameH3_OnOn",
      contactEmail: "NoNameH3.OnOn@gmail.com",
      scheduleDayOfWeek: "Thursday", scheduleTime: "6:45 PM", scheduleFrequency: "Weekly",
      hashCash: "$5",
      description: "Portland's weekly Thursday evening hash. Meet at 6:45, hare off at 7. Headlamp required for night trails.",
      latitude: 45.52, longitude: -122.68,
    },
    {
      kennelCode: "okh3", shortName: "OKH3", fullName: "Oregon Kahuna Hash House Harriers",
      region: "Portland, OR",
      website: "https://oregonkahunah3.pbworks.com/",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:00 PM", scheduleFrequency: "Weekly",
      description: "Portland's Monday evening hash. Also runs as Ka-Three-Na and Katuna for alternating events.",
      latitude: 45.52, longitude: -122.68,
    },
    {
      kennelCode: "ph4", shortName: "PH4", fullName: "Portland Humpin' Hash House Harriers",
      region: "Portland, OR",
      // contactEmail is the HashRego "Email MM" role address (GM), safe to publish.
      // Caveat: portlandhumpinhash.org is parked at GoDaddy, but MX can route
      // independently of web hosting — left as-is, worth a ping before relying. (#2090)
      contactEmail: "gm@portlandhumpinhash.org",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      description: "Portland's Wednesday evening hump day hash. Meets at 6:30, hare off at 7.",
      latitude: 45.52, longitude: -122.68,
    },
    {
      kennelCode: "stumph3", shortName: "StumpH3", fullName: "Stumptown Hash House Harriers",
      region: "Portland, OR",
      website: "https://stumptownh3.wordpress.com/",
      facebookUrl: "https://www.facebook.com/groups/stumptownh3",
      scheduleDayOfWeek: "Tuesday", scheduleTime: "6:30 PM", scheduleFrequency: "Biweekly",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=TU", anchorDate: "2026-06-02", startTime: "18:30" }],
      description: "Portland's bi-weekly Tuesday evening hash. Gather at 6:30, hares away at 7, pack follows at 7:15.",
      latitude: 45.52, longitude: -122.68,
    },
    {
      kennelCode: "dwh3", shortName: "DWH3", fullName: "Dead Whores Hash House Harriers",
      region: "Portland, OR",
      website: "https://www.dwh3portland.com/",
      logoUrl: "https://static.wixstatic.com/media/41b903_88e1a6c8e948448aabd92264ef3add56~mv2.jpg",
      facebookUrl: "https://www.facebook.com/share/g/MQZCtzzVQChFkXSY/",
      instagramHandle: "dwh3_pnw",
      scheduleDayOfWeek: "Sunday", scheduleTime: "1:00 PM", scheduleFrequency: "Monthly",
      foundedYear: 2001,
      // #3563: the kennel calendar (2026 and 2027 entries).
      hashCash: "$5–$10",
      scheduleRules: [{ rrule: "FREQ=MONTHLY;BYDAY=3SU", startTime: "13:00" }],
      scheduleNotes: "Meet from about noon, hares off around 1:00 PM.",
      description: "Portland's monthly Sunday afternoon hash. Founded 2001 in Lake Oswego. Female-oriented kennel, wankers welcome on analversaries.",
      latitude: 45.52, longitude: -122.68,
    },
    {
      kennelCode: "oh3", shortName: "Oregon H3", fullName: "Oregon Hash House Harriers",
      region: "Portland, OR",
      website: "https://www.oregonhhh.org/",
      foundedYear: 1987,
      scheduleDayOfWeek: "Saturday", scheduleTime: "1:00 PM", scheduleFrequency: "Biweekly + Full Moon",
      scheduleNotes: "2nd & 4th Saturdays at 1pm plus Full Moon evening runs. Hotline 866-656-5477 for run info.",
      description: "Founded 17 May 1987 by Wrong Way Corrigan — THE Mother Hash of Oregon. Biweekly Saturday afternoon trails plus Full Moon evening runs in the Portland metro area.",
      latitude: 45.52, longitude: -122.68,
    },
    {
      kennelCode: "swh3-or", shortName: "SWH3", fullName: "SWH3 Hash House Harriers",
      region: "Portland, OR",
      scheduleDayOfWeek: "Saturday", scheduleTime: "12:00 PM", scheduleFrequency: "Monthly",
      hashCash: "$5",
      description: "Monthly Saturday afternoon hash in the Portland-Vancouver metro area. Trails range across Oregon and SW Washington.",
      latitude: 45.52, longitude: -122.68,
    },
    {
      kennelCode: "tgif", shortName: "TGIF", fullName: "TGIF Hash House Harriers",
      region: "Portland, OR",
      scheduleDayOfWeek: "Friday", scheduleTime: "5:30 PM", scheduleFrequency: "Weekly",
      description: "Portland's Friday evening social hash and pubcrawl. A lighter-format end-of-week gathering.",
      latitude: 45.52, longitude: -122.68,
    },
    // --- Salem ---
    {
      kennelCode: "salemh3", shortName: "SalemH3", fullName: "Salem Hash House Harriers",
      region: "Salem, OR",
      facebookUrl: "https://www.facebook.com/groups/106108826725143",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:30 PM", scheduleFrequency: "Biweekly",
      hashCash: "$5",
      scheduleNotes: "Bi-weekly Saturdays plus full moon runs",
      description: "Salem's bi-weekly Saturday afternoon hash with occasional full moon evening runs.",
      latitude: 44.94, longitude: -123.04,
    },
    {
      kennelCode: "cch3-or", shortName: "CCH3", fullName: "Cherry City Hash House Harriers",
      region: "Salem, OR",
      facebookUrl: "https://www.facebook.com/groups/2434970443548095/",
      // #3293: Half-Mind #891 and prod events (1st and 3rd Saturdays, 12:30 PM).
      scheduleDayOfWeek: "Saturday", scheduleTime: "12:30 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "1st and 3rd Saturdays: meet 12:30 PM, hares away 1:00 PM.",
      hashCash: "$5–$7",
      foundedYear: 2025,
      description: "Salem-area hash on the 1st and 3rd Saturdays. Named for Salem's cherry blossom heritage. Events held at parks around the Salem-Wilsonville area.",
      latitude: 44.94, longitude: -123.04,
    },
    // --- Eugene ---
    {
      kennelCode: "eh3-or", shortName: "Eugene H3", fullName: "Eugene Hash House Harriers",
      parentKennelCode: "dch3",
      region: "Eugene, OR",
      foundedYear: 1990, founder: "Questionable Gender (co-founder Hugh Mungus)",
      website: "https://sites.google.com/site/eugenehasher/",
      facebookUrl: "https://www.facebook.com/groups/EugeneH3/",
      logoUrl: "https://lh3.googleusercontent.com/sitesv/AA5AbUDh2cX75TVuiSJd8hIE4rROKSEXUYr60ji12i4QrBu3OT2ORcqVndNMnbm1bHaCpp10WpBFqZJYRNJtcoJ1QpaY8LHD66pziIu2zVx_v9YI_gUuDx72e-8mIHd-P1uYYqZiTEHW1DGbrJ4n_k8A9v05MMg1DCczASkzjkbDEOpdnNN5zSoWbw=w16383",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Weekly",
      hashCash: "$5",
      scheduleNotes: "Sundays, usually 2-5 PM (hare's choice); weekly Friday Hashy Hour social.",
      // Fridays are the Hashy Hour social, not runs (#3624).
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=SU", confidence: "MEDIUM", label: "Sunday run", displayOrder: 0 },
        { rrule: "CADENCE=WEEKLY;BYDAY=FR", confidence: "LOW", label: "Friday Hashy Hour (social)", displayOrder: 1 },
      ],
      description: "A drinking club with a running problem. Eugene's weekly Sunday hash with a 30-strong pack. Trails run 3-6 miles. Also hosts Friday evening Hashy Hours.",
      latitude: 44.05, longitude: -123.09,
    },
    // --- Bend ---
    {
      kennelCode: "coh3", shortName: "COH3", fullName: "Central Oregon Hash House Harriers",
      region: "Bend, OR",
      website: "https://sites.google.com/site/centraloregonhhh",
      facebookUrl: "https://www.facebook.com/groups/527235744035261/",
      mailingListUrl: "https://groups.google.com/g/centraloregonh3",
      scheduleFrequency: "Monthly",
      scheduleNotes: "Monthly, usually Saturdays. Annual themes: Sn(h)ash (Jan/Feb), Easter Beer Hunt (Mar), Red Dress (Jun), Spl(h)ash (Jul), September campout, World Peace through Beer + Halloween (Oct), costume pubcrawl (Dec).",
      hashCash: "$7",
      description: "Central Oregon's monthly hash based in Bend. 3-4 mile trails through high desert terrain with beer checks. Annual campout at Crescent Lake.",
      latitude: 44.06, longitude: -121.32,
    },
    // ===== WASHINGTON =====
    // --- Seattle ---
    {
      kennelCode: "sh3-wa", shortName: "Seattle H3", fullName: "Seattle Hash House Harriers", region: "Seattle, WA",
      website: "https://wh3.org", foundedYear: 1983,
      facebookUrl: "https://www.facebook.com/groups/25456554474/",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "2nd and 4th Saturday",
      description: "Seattle's flagship kennel. Founded 1983. Hosts wh3.org — the regional schedule for Puget Sound area hashes.",
      latitude: 47.61, longitude: -122.33,
    },
    {
      kennelCode: "psh3", shortName: "PSH3", fullName: "Puget Sound Hash House Harriers", region: "Seattle, WA",
      website: "https://wh3.org", foundedYear: 1981,
      scheduleFrequency: "Biweekly",
      scheduleNotes: "Men's hash. 1st/3rd Saturday 10:30am (winter Nov-Mar), 1st/3rd Thursday 6:30pm (summer Apr-Oct)",
      // Seasonal + monthly-ordinal (matches the note + 2yr history: summer Thu 82%, winter Sat 89%).
      // 1st/3rd weekday → two ordinal rules per season; month ordinals self-anchor (no anchorDate).
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=1TH", startTime: "18:30", label: "Summer", validFrom: "04-01", validUntil: "10-31", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=3TH", startTime: "18:30", label: "Summer", validFrom: "04-01", validUntil: "10-31", displayOrder: 1 },
        { rrule: "FREQ=MONTHLY;BYDAY=1SA", startTime: "10:30", label: "Winter", validFrom: "11-01", validUntil: "03-31", displayOrder: 2 },
        { rrule: "FREQ=MONTHLY;BYDAY=3SA", startTime: "10:30", label: "Winter", validFrom: "11-01", validUntil: "03-31", displayOrder: 3 },
      ],
      description: "Men's hash running biweekly across the Puget Sound region. Founded 1981, the oldest kennel in Washington state.",
      latitude: 47.50, longitude: -122.17,
    },
    {
      kennelCode: "nbh3-wa", shortName: "NBH3", fullName: "Puget Sound No Balls Hash House Harriers", region: "Seattle, WA",
      website: "https://wh3.org", foundedYear: 1989,
      contactEmail: "NoBallsH3@gmail.com",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Last Wednesday of the month. Women only.",
      logoUrl: "https://wh3.org/img/icons/NBH3.png",
      description: "All-women's Seattle kennel founded 1989 by Captain Crash and Slo Mo. Low-key hashing on the last Wednesday night of each month — fun, wine, and booze.",
      latitude: 47.61, longitude: -122.33,
    },
    {
      kennelCode: "rch3-wa", shortName: "Rain City H3", fullName: "Rain City Hash House Harriers", region: "Seattle, WA",
      website: "https://wh3.org",
      facebookUrl: "https://www.facebook.com/groups/25456554474/",
      contactEmail: "RCH3MM@googlegroups.com",
      foundedYear: 1995,
      hashCash: "$5–$7",
      paymentLink: "https://www.paypal.me/rch3",
      scheduleDayOfWeek: "Sunday", scheduleTime: "12:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Last Sunday. Shiggy hash.",
      description: "Seattle's shiggy hash. Last Sunday of the month at noon. Known for muddy, off-trail adventures.",
      latitude: 47.61, longitude: -122.26,
    },
    {
      kennelCode: "seamon-h3", shortName: "SeaMon", fullName: "SeaMon Hash House Harriers", region: "Seattle, WA",
      website: "https://wh3.org",
      facebookUrl: "https://www.facebook.com/groups/WaHHH",
      mailingListUrl: "https://groups.google.com/g/WaH3",
      contactEmail: "SeaMonH3@googlegroups.com",
      paymentLink: "https://www.paypal.com/paypalme/seamonh3",
      hashCash: "$5 cash or PayPal to @SeaMonH3",
      scheduleDayOfWeek: "Monday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      foundedYear: 2015,
      logoUrl: "https://wh3.org/img/icons/SeaMonH3.png",
      description: "Seattle's Monday night runner's hash. Weekly trails focused on running.",
      latitude: 47.61, longitude: -122.33,
    },
    {
      kennelCode: "cunth3-wa", shortName: "CUNTh", fullName: "C.U.N.Th Hash House Harriers", region: "Seattle, WA",
      website: "https://wh3.org",
      facebookUrl: "https://www.facebook.com/share/g/T7Ccn7uC2zUwekBj/",
      contactEmail: "cnthh3@gmail.com",
      logoUrl: "https://wh3.org/img/icons/CUNTHH3.png",
      scheduleDayOfWeek: "Thursday", scheduleFrequency: "Biweekly",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=TH", anchorDate: "2026-06-04" }],
      scheduleNotes: "Twice monthly Thursday. Transit-friendly, light shiggy.",
      hashCash: "$7", foundedYear: 2022,
      description: "Seattle-area transit-friendly hash with light shiggy. Runs twice monthly on Thursdays.",
      latitude: 47.61, longitude: -122.33,
    },
    {
      kennelCode: "taint-h3", shortName: "Taint", fullName: "Taint Hash House Harriers", region: "Seattle, WA",
      website: "https://wh3.org",
      hashCash: "$5 (unless otherwise posted)", // wh3.org Taint section: "Trails are all $5 unless otherwise posted."
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Monthly",
      scheduleNotes: "4th Saturday. Between Seattle and Tacoma, along the Hwy 18 corridor.",
      description: "It t'aint Seattle and it t'aint Tacoma. Monthly Saturday hash along the Highway 18 corridor between Seattle and Tacoma.",
      latitude: 47.40, longitude: -122.25,
    },
    {
      kennelCode: "seh3-wa", shortName: "SEH3", fullName: "South End Hash House Harriers", region: "Seattle, WA",
      website: "https://wh3.org",
      scheduleFrequency: "Biweekly",
      description: "South Puget Sound area hash with happy hours and trails.",
      latitude: 47.40, longitude: -122.25,
    },
    {
      kennelCode: "leapyear-h3", shortName: "Leap Year", fullName: "Leap Year Hash House Harriers", region: "Seattle, WA",
      website: "https://wh3.org",
      scheduleFrequency: "Irregular",
      scheduleNotes: "Special events, not on a regular schedule",
      description: "Seattle-area special event hash.",
      latitude: 47.61, longitude: -122.33,
    },
    // --- Tacoma ---
    {
      kennelCode: "th3-wa", shortName: "Tacoma H3", fullName: "Tacoma Hash House Harriers", region: "Tacoma, WA",
      website: "https://wh3.org", foundedYear: 1987,
      facebookUrl: "https://www.facebook.com/groups/468065553263804/",
      scheduleDayOfWeek: "Saturday", scheduleTime: "3:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "1st Saturday",
      description: "Tacoma's monthly Saturday hash. Founded 1987.",
      latitude: 47.24, longitude: -122.44,
    },
    // --- Olympia ---
    {
      kennelCode: "ssh3-wa", shortName: "SSH3", fullName: "South Sound Hash House Harriers", region: "Olympia, WA",
      website: "https://wh3.org", foundedYear: 2008,
      facebookUrl: "https://www.facebook.com/groups/61039539820/",
      scheduleDayOfWeek: "Saturday", scheduleTime: "12:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "3rd Saturday. Olympia/South Puget Sound/JBLM area.",
      description: "South Sound monthly Saturday hash in the Olympia, Lacey, and JBLM area. Founded 2008.",
      latitude: 47.04, longitude: -122.90,
    },
    // --- Bremerton/Kitsap ---
    {
      kennelCode: "giggity-h3", shortName: "Giggity", fullName: "Giggity Hash House Harriers", region: "Bremerton, WA",
      facebookUrl: "https://www.facebook.com/groups/1732480566973132/", hashCash: "$5",
      website: "https://wh3.org", foundedYear: 2015,
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "1st Wednesday. Gig Harbor area.",
      description: "Monthly Wednesday evening hash in the Gig Harbor / Kitsap area. Founded 2015.",
      latitude: 47.33, longitude: -122.59,
    },
    {
      kennelCode: "hswtf-h3", shortName: "HSWTF", fullName: "Holy Sh*t! What the F*ck? Hash House Harriers", region: "Bremerton, WA",
      logoUrl: "/kennel-logos/hswtf-h3.jpg",
      hashCash: "$7 (virgins free)", facebookUrl: "https://www.facebook.com/groups/134715146624569/", contactEmail: "hswtfh3@gmail.com", founder: "Sniff Then Penetrate", parentKennelCode: "twh3",
      website: "https://www.hswtfh3.com", foundedYear: 2011,
      scheduleDayOfWeek: "Sunday", scheduleTime: "12:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Every other Sunday. Bremerton/Silverdale/Kitsap area.",
      description: "Biweekly Sunday hash in the Bremerton/Silverdale/Kitsap area. Founded 2011.",
      latitude: 47.57, longitude: -122.63,
    },
    // ===== IDAHO =====
    {
      kennelCode: "boiseh3", shortName: "BoiseH3", fullName: "Boise Hash House Harriers",
      region: "Boise, ID", country: "USA",
      website: "https://www.boiseh3.org",
      facebookUrl: "https://www.facebook.com/BoiseHash",
      logoUrl: "/kennel-logos/boiseh3.png",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:40 PM", scheduleFrequency: "Weekly",
      hashCash: "$7",
      foundedYear: 1988, // Half-Mind #247 first hash 1988-03-28
      founder: "Dave & Karma", // Half-Mind #247. Parent hash Third Herd H3 is not in HashTracks.
      description: "Weekly Monday-night hash in Boise, Idaho. 'A drinking club with a running problem.' Part of the worldwide Hash House Harriers tradition; meets every Monday for a run and beer.",
      latitude: 43.615, longitude: -116.2023,
    },
    // ===== MONTANA =====
    {
      kennelCode: "hellgate-h3",
      shortName: "Hellgate H3",
      fullName: "Missoula Hellgate Hash House Harriers",
      region: "Missoula, MT",
      country: "USA",
      website: "https://www.missoulahash.org",
      facebookUrl: "https://www.facebook.com/groups/50040467745",
      logoUrl: "/kennel-logos/hellgate-h3.jpg", // self-hosted site icon (cover.jpg); magic bytes confirmed JPEG
      // Flat fields are the fallback; scheduleRules is authoritative.
      scheduleDayOfWeek: "Saturday",
      scheduleTime: "3:30 PM", // most common 2026 pre-lube; real times vary 12:30–3:30 PM
      scheduleFrequency: "Monthly",
      // missoulahash.org: "Organized hashes occur every 4 weeks or so with a casual pickup hash in between."
      scheduleNotes: "Organized hash mostly on the 3rd Saturday of the month (start times vary, roughly 12–4 pm), with a casual pickup hash in between. Informal Wednesday Night Hump Club from 5 PM; location varies.",
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=3SA", confidence: "MEDIUM", label: "3rd Saturday (usual)", displayOrder: 0 },
      ],
      foundedYear: 2002, // HHH Genealogy: "First Run: 30 Sep 2002"; 100th trail 2015-01-17
      founder: "Clark Kunt", // Half-Mind #317: founded Aug 2002 by a former Houston HHH member
      parentKennelCode: "h4-tx", // Half-Mind #317 parent hash: Houston H3
      hashCash: "$5",
      dogFriendly: true, // post "Trail:" lines ("A to A; Dog friendly")
      walkersWelcome: true, // 2021 post: "Walker/Runner/Dog friendly"
      description:
        "Missoula, Montana's Hash House Harriers: a drinking club with a running problem. Hellgate usually meets twice a month: an organized hounds-versus-hares trail every four weeks or so, mostly on the 3rd Saturday, around town or up into the mountains, with a casual pickup hash in between. Locals also gather for an informal Wednesday Night Hump Club. Annual favorites include a Red Dress Run and a summer campout. No running experience needed; virgins and visiting hashers are welcome.",
      latitude: 46.87,
      longitude: -114,
      // contactEmail omitted on purpose: Half-Mind lists individuals' personal details.
    },
    // ===== COLORADO =====
    // Denver Metro
    {
      kennelCode: "dh3-co", shortName: "DH3", fullName: "Denver Hash House Harriers", region: "Denver, CO",
      website: "https://www.denverhash.com",
      facebookUrl: "https://www.facebook.com/groups/278463172274450",
      discordUrl: "https://discord.com/invite/p5mbS8Pj4W",
      contactEmail: "denverkennel@gmail.com",
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Every other Sunday",
      hashCash: "$5 (yellow beer) or $8 (craft); virgins and hares free; Venmo accepted",
      description: "Denver's flagship biweekly Sunday afternoon hash. One of Colorado's oldest kennels.",
      latitude: 39.74, longitude: -104.99,
    },
    {
      kennelCode: "mihi-huha", shortName: "MiHiHuHa", fullName: "Mile High Humpin' Hash House Harriers", region: "Denver, CO",
      foundedYear: 2014,
      hashCash: "$5",
      facebookUrl: "https://www.facebook.com/MileHighH3/",
      contactEmail: "huhahareraiser@gmail.com",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Wednesdays. Meet at 7:00 PM, hares away at 7:15, pack away at 7:30.",
      description: "Denver's weekly Wednesday evening hash.",
      latitude: 39.74, longitude: -104.99,
    },
    // Boulder
    {
      kennelCode: "bh3-co", shortName: "BH3", fullName: "Boulder Hash House Harriers", region: "Boulder, CO",
      website: "https://boulderh3.com",
      logoUrl: "/kennel-logos/bh3-co.png",
      facebookUrl: "https://www.facebook.com/groups/boulderh3/",
      instagramHandle: "boulderh3",
      contactEmail: "onon@boulderh3.com",
      hashCash: "$7",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly",
      description: "Boulder's biweekly Saturday hash. Trails in and around Boulder County.",
      latitude: 40.01, longitude: -105.27,
    },
    // Fort Collins
    {
      kennelCode: "fch3-co", shortName: "Fort Collins H3", fullName: "Fort Collins Hash House Harriers", region: "Fort Collins, CO",
      website: "https://sites.google.com/view/fortcollinsh3",
      contactEmail: "fortcollinshashhouseharriers@gmail.com",
      facebookUrl: "https://www.facebook.com/groups/148226778671760", // linked from the kennel site
      // Half-Mind #157: first hash 1988-12-31, founder, parent; resurrected April 2002 (#3776).
      foundedYear: 1988, founder: "Wild Thing", parentKennelCode: "pph4",
      logoUrl: "https://half-mind.com/logos/c157.jpg",
      // Kennel site: "last Saturday of the month at 12pm ... winter and at 2 PM in Summer" (#3775).
      // It names no season months, so the rule carries no start time.
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Monthly",
      scheduleNotes: "Last Saturday of the month: 12 PM in winter, 2 PM in summer.",
      scheduleRules: [{ rrule: "FREQ=MONTHLY;BYDAY=-1SA", confidence: "MEDIUM", label: "Last Saturday" }],
      hashCash: "$7",
      description: "Fort Collins' monthly hash, usually on the last Saturday of the month. Founded in 1988 and resurrected in April 2002.",
      latitude: 40.59, longitude: -105.08,
    },
    // Colorado Springs (3 sub-kennels on one calendar)
    {
      kennelCode: "pph4", shortName: "PPH4", fullName: "Pikes Peak Hash House Harriers", region: "Colorado Springs, CO",
      // contactEmail is the registered Google Calendar owner (the shared Colorado
      // Springs hash address, also feeding Kimchi/DIM). hashCash "$5" repeated
      // across event descriptions ("Bring: $5 hash cash"). No logo/FB/foundedYear
      // surfaceable from the calendar source. (#2121)
      contactEmail: "cspringsh3@gmail.com", hashCash: "$5",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly",
      description: "Colorado Springs biweekly Saturday afternoon hash.",
      latitude: 38.83, longitude: -104.82,
    },
    {
      kennelCode: "kimchi-h3", shortName: "Kimchi", fullName: "Colorado Kimchi Hash House Harriers", region: "Colorado Springs, CO",
      logoUrl: "https://coloradoh3.com/wp-content/uploads/2023/03/228161.png", hashCash: "$7 (some special runs $10-$12)", founder: "Nuthin' But Net (co-founder Crying Game)",
      website: "https://coloradoh3.com/",
      facebookUrl: "https://www.facebook.com/groups/2147541855493092/",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", anchorDate: "2026-05-30", startTime: "14:00" }],
      scheduleNotes: "Alternating Saturdays with PPH4",
      foundedYear: 2002,
      description: "Colorado Springs biweekly Saturday afternoon hash, alternating weeks with Pikes Peak. Founded in 2002 by Yongsan Kimchi H3 (Korea) alumni to offset PPH4 with a Saturday hash; name lineage from the original Seoul Kimchi kennel.",
      latitude: 38.83, longitude: -104.82,
    },
    {
      kennelCode: "dim-h3", shortName: "DIM", fullName: "Damn It's Monday Hash House Harriers", region: "Colorado Springs, CO",
      facebookUrl: "https://www.facebook.com/groups/2147541855493092/",
      contactEmail: "cspringsh3@gmail.com",
      foundedYear: 1999,
      scheduleDayOfWeek: "Monday", scheduleTime: "6:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Every other Monday during DST; hibernates in winter.",
      // #3621: fee: calendar entries and Half-Mind #154; founders: Half-Mind #154.
      hashCash: "Free (BYOB)",
      founder: "Crack Climber (co-founder Pee Wee)",
      parentKennelCode: "pph4",
      description: "Damn It's Monday — a Colorado Springs hash created in 1999 by P2H4's Crack Climber as a summertime offshoot of Pikes Peak H4. Hibernates each winter and returns annually during Daylight Savings Time, hashing every other Monday at 6:00 PM. Trails tend toward the longer and more challenging end of the P2H4 family.",
      latitude: 38.83, longitude: -104.82,
    },
    // ===== MINNESOTA =====
    {
      kennelCode: "mh3-mn", shortName: "MH3", fullName: "Minneapolis Hash House Harriers", region: "Minneapolis, MN",
      website: "https://www.minneapolish3.com",
      facebookUrl: "https://www.facebook.com/MinneapolisHashHouseHarriers",
      contactEmail: "minneapolishash@gmail.com",
      logoUrl: "/kennel-logos/mh3-mn.jpg",
      scheduleDayOfWeek: "Sunday", scheduleTime: "3:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "3 PM during DST; 2 PM when DST ends (fall).",
      hashCash: "$6", foundedYear: 1990,
      description: "Minneapolis's flagship weekly Sunday hash — \"Drink, R*n, Be Merry.\" Founded May 1990. A drinking club with a running problem: hashers meet roughly once a week and run/jog/walk a short course, then stand around chatting and drinking. Hash cash: visitors and virgins are free; returning visitors and members are $6.",
      latitude: 44.98, longitude: -93.27,
    },
    {
      kennelCode: "t3h3", shortName: "T3H3", fullName: "Twin Titties Thirstday Hash House Harriers", region: "Minneapolis, MN",
      website: "https://www.minneapolish3.com",
      scheduleDayOfWeek: "Thursday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Year-round. Hare off 7:15, pack off 7:30",
      hashCash: "$5", foundedYear: 2017,
      description: "Minneapolis weekly Thursday evening hash. Sister kennel of MH3, founded 2017. All A-to-A, all live trails, 3-4 miles.",
      latitude: 44.98, longitude: -93.27,
    },
    // ===== MICHIGAN =====
    {
      kennelCode: "moa2h3", shortName: "MoA2H3", fullName: "Motown Ann Arbor Hash House Harriers", region: "Detroit, MI",
      website: "https://moa2h3.org",
      facebookUrl: "https://www.facebook.com/MOA2H3",
      // Strava club: https://www.strava.com/clubs/51157 — Kennel model has
      // no `stravaUrl` column today (it's on Attendance only). Tracked as
      // schema gap for a follow-up PR — see #1668 comment thread.
      mailingListUrl: "https://moa2h3.org/join-us/",
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly, Saturday or Sunday early afternoon (2pm/2:30pm)",
      hashCash: "$10", foundedYear: 1987,
      founder: "Dr. Death (Motown H3, 1987); Babe (Ann Arbor H3, 1989). Kennels merged 8 May 2004.",
      description: "Metro Detroit and Ann Arbor's weekly hash, rotating Saturday/Sunday afternoons. Founded as Motown H3 in 1987 and merged with Ann Arbor H3 in 2004 — the largest kennel in Michigan.",
      latitude: 42.33, longitude: -83.05,
    },
    {
      kennelCode: "demon-h3", shortName: "DeMon", fullName: "DeMon Hash House Harriers", region: "Detroit, MI",
      website: "https://demonh3.com",
      contactEmail: "demonhashhouseharriers@gmail.com",
      logoUrl: "https://demonh3.com/assets/icons/apple-touch-icon.png", // #3409: the old /DeMon_files/ logo 404s
      scheduleDayOfWeek: "Monday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      hashCash: "$5", foundedYear: 2025,
      description: "Detroit's Monday evening hash — 'Detroit's Monday Kennel'.",
      latitude: 42.33, longitude: -83.05,
    },
    {
      kennelCode: "glh3", shortName: "GLH3", fullName: "Greater Lansing Hash House Harriers", region: "Lansing, MI",
      website: "https://glh3.net",
      logoUrl: "https://images.squarespace-cdn.com/content/v1/5976305e725e25e03b77f0ca/1587492643561-4KPIMV5IUHP8YR8V561W/GLH3+Logo.png?format=1500w",
      scheduleDayOfWeek: "Saturday", scheduleTime: "3:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "1st Saturday, $10 hash cash",
      hashCash: "$10",
      description: "Greater Lansing biweekly Saturday hash. Trail #1042+ and counting.",
      latitude: 42.73, longitude: -84.56,
    },
    // ===== ARIZONA =====
    // Phoenix
    {
      kennelCode: "lbh-phx", shortName: "LBH", fullName: "Lost Boobs Hash House Harriers", region: "Phoenix, AZ",
      parentKennelCode: "ph3-phx",
      website: "https://www.phoenixhhh.org",
      logoUrl: "/kennel-logos/lbh-phx.png",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      foundedYear: 2011,
      hashCash: "$5",
      description: "Phoenix weekly Monday evening hash. Part of the phoenixhhh.org collective. Hash cash is $5.",
      latitude: 33.45, longitude: -112.07,
    },
    {
      kennelCode: "hump-d", shortName: "Hump D", fullName: "Hump D Hash House Harriers", region: "Phoenix, AZ",
      facebookUrl: "https://www.facebook.com/PhoenixHHH.ORG",
      founder: "Ima Luuuger (co-founders Heiferfearzen, Allofher Fist)",
      parentKennelCode: "ph3-phx",
      website: "https://www.phoenixhhh.org",
      logoUrl: "https://www.phoenixhhh.org/wp-content/uploads/2013/10/Hump_Logo_150x150.jpg",
      hashCash: "$1",
      foundedYear: 2006,
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Biweekly",
      // 1st & 3rd Wednesday (20/21 runs since Oct 2025). An anchored biweekly drifts a week
      // off-phase every month with 5 Wednesdays (backtest 36% → 83%).
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=1WE", startTime: "18:30", confidence: "MEDIUM", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=3WE", startTime: "18:30", confidence: "MEDIUM", displayOrder: 1 },
      ],
      scheduleNotes: "1st & 3rd Wednesdays. Start time varies seasonally (6:36 PM fall/winter, 6:54 PM spring/summer). 21+ only.",
      description: "Phoenix biweekly Wednesday evening hash.",
      latitude: 33.45, longitude: -112.07,
    },
    {
      kennelCode: "wrong-way", shortName: "Wrong Way", fullName: "Phoenix Wrong Way Hash House Harriers", region: "Phoenix, AZ",
      parentKennelCode: "ph3-phx",
      website: "https://www.phoenixhhh.org",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "1st, 3rd, and 5th Saturday. 2 PM most of the year; 5 PM in summer (Jun–Sep).",
      // #1724 — verified vs 12 months of prod: 1st Sat 11/12, 3rd Sat 12/12, 5th Sat 4/4;
      // 17:00 Jun–Sep, 14:00 Oct–May. Fri/Sun/Thu rows are Rising H3 / specials on the shared calendar.
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=1SA;BYMONTH=6,7,8,9", startTime: "17:00", label: "Summer (Jun–Sep)", validFrom: "06-01", validUntil: "09-30", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=3SA;BYMONTH=6,7,8,9", startTime: "17:00", label: "Summer (Jun–Sep)", validFrom: "06-01", validUntil: "09-30", displayOrder: 1 },
        { rrule: "FREQ=MONTHLY;BYDAY=5SA;BYMONTH=6,7,8,9", startTime: "17:00", label: "Summer (Jun–Sep)", validFrom: "06-01", validUntil: "09-30", displayOrder: 2 },
        { rrule: "FREQ=MONTHLY;BYDAY=1SA;BYMONTH=1,2,3,4,5,10,11,12", startTime: "14:00", label: "Oct–May", validFrom: "10-01", validUntil: "05-31", displayOrder: 3 },
        { rrule: "FREQ=MONTHLY;BYDAY=3SA;BYMONTH=1,2,3,4,5,10,11,12", startTime: "14:00", label: "Oct–May", validFrom: "10-01", validUntil: "05-31", displayOrder: 4 },
        { rrule: "FREQ=MONTHLY;BYDAY=5SA;BYMONTH=1,2,3,4,5,10,11,12", startTime: "14:00", label: "Oct–May", validFrom: "10-01", validUntil: "05-31", displayOrder: 5 },
      ],
      description: "Phoenix Saturday afternoon hash. 1st, 3rd, and 5th Saturdays at 2 PM (5 PM in summer).",
      latitude: 33.45, longitude: -112.07,
    },
    {
      kennelCode: "fdtdd", shortName: "FDTDD", fullName: "From Dusk Till Down-Downs Hash", region: "Phoenix, AZ",
      hashCash: "$10",
      parentKennelCode: "ph3-phx",
      website: "https://www.phoenixhhh.org",
      scheduleDayOfWeek: "Friday", scheduleTime: "6:30 PM", scheduleFrequency: "Irregular",
      scheduleNotes: "Friday the 13th only — convenes ~2-3 times per year whenever the calendar permits.",
      description: "Phoenix's Friday-the-13th-only hash. Convenes when the calendar permits — typically two to three times a year. \"The most evil hash in all of Phoenix\" with horror-movie-themed runs.",
      latitude: 33.45, longitude: -112.07,
    },
    // Phoenix H3 (phoenixhhh.org) runs the valley's hashes; the four above and the ones
    // below share its calendar. Its specials (Red Dress Run, campouts, …) sit on the
    // umbrella kennel, which is also both Phoenix sources' default (#3103).
    {
      kennelCode: "ph3-phx", shortName: "Phoenix H3", slug: "phoenix-h3", fullName: "Phoenix Hash House Harriers", region: "Phoenix, AZ",
      facebookUrl: "https://www.facebook.com/PhoenixHHH.ORG",
      website: "https://www.phoenixhhh.org",
      foundedYear: 1988,
      founder: "Wrong Way & Lazarus",
      description: "The Phoenix Hash House Harriers, founded in October 1988 at North Mountain Park. It is the umbrella for the valley's hashes (Wrong Way, Hump D, LBH, Full Moon, JHOT and others); its specials, such as the Red Dress Run, campouts and anniversary hashes, are listed here.",
      latitude: 33.45, longitude: -112.07,
    },
    {
      kennelCode: "fmh3-phx", shortName: "Phoenix Full Moon", slug: "phoenix-full-moon", fullName: "Phoenix Full Moon Hash", region: "Phoenix, AZ",
      parentKennelCode: "ph3-phx",
      website: "https://www.phoenixhhh.org/?page_id=31",
      scheduleFrequency: "Full Moon",
      scheduleNotes: "On the night of the full moon, usually from a park. Hares away about 7 PM Sunday–Thursday. 21+.",
      hashCash: "$8",
      description: "Phoenix's full moon hash: a trail on the night of every full moon, usually starting at a park with hash beer before trail. $8 hash cash; first-time hashers are free.",
      latitude: 33.45, longitude: -112.07,
    },
    {
      kennelCode: "jhot-phx", shortName: "JHOT", slug: "jhot", fullName: "Just a Hash on Tuesday", region: "Phoenix, AZ",
      parentKennelCode: "ph3-phx",
      website: "https://www.phoenixhhh.org/?page_id=1240",
      scheduleDayOfWeek: "Tuesday", scheduleTime: "6:30 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "2nd & 4th Tuesdays. A to A, 2–4 miles with one beer near. 21+.",
      // The calendar lists fewer runs than the schedule (7 in 14 months), so LOW.
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=2TU", startTime: "18:30", confidence: "LOW", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=4TU", startTime: "18:30", confidence: "LOW", displayOrder: 1 },
      ],
      foundedYear: 2013,
      hashCash: "$2",
      walkersWelcome: true,
      description: "Phoenix's Tuesday evening hash, started in September 2013: 2nd and 4th Tuesdays, an A-to-A trail of 2–4 miles with one beer near. $2 goes to the hares.",
      latitude: 33.45, longitude: -112.07,
    },
    {
      kennelCode: "tdt-phx", shortName: "Throw Down Thursday", slug: "throw-down-thursday", fullName: "Throw Down Thursday Hash", region: "Phoenix, AZ",
      parentKennelCode: "ph3-phx",
      website: "https://www.phoenixhhh.org/?page_id=1572",
      scheduleDayOfWeek: "Thursday", scheduleTime: "6:30 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "2nd & 4th Thursdays, except when there is a full moon hash. 21+.",
      // The calendar lists fewer runs than the schedule (6 in 15 months), so LOW.
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=2TH", startTime: "18:30", confidence: "LOW", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=4TH", startTime: "18:30", confidence: "LOW", displayOrder: 1 },
      ],
      foundedYear: 2013,
      founder: "Sidewalk Slap",
      description: "Phoenix's Thursday hash, started in 2013 by Sidewalk Slap: a non-stop trail with one hare, who carries the beer and flour, built to match the mileage of the Hump.",
      latitude: 33.45, longitude: -112.07,
    },
    {
      kennelCode: "pbr-phx", shortName: "Phoenix PBR", slug: "phoenix-pbr", fullName: "Phoenix PBR Hash", region: "Phoenix, AZ",
      parentKennelCode: "ph3-phx",
      website: "https://www.phoenixhhh.org",
      scheduleDayOfWeek: "Friday", scheduleTime: "6:30 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "2nd Friday of the month. Meet 6:30 PM, hares off 6:45, pack away 7:00.",
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=2FR", startTime: "18:30", confidence: "MEDIUM", displayOrder: 0 },
      ],
      hashCash: "$5",
      description: "Phoenix's monthly Friday evening hash on the 2nd Friday, with Pabst Blue Ribbon as the beer. $5 hash cash, the same for virgins.",
      latitude: 33.45, longitude: -112.07,
    },
    {
      kennelCode: "rising-phx", shortName: "Rising H3", slug: "rising-h3", fullName: "Rising Hash House Harriers", region: "Phoenix, AZ",
      parentKennelCode: "ph3-phx",
      website: "https://www.phoenixhhh.org",
      scheduleFrequency: "Irregular",
      scheduleNotes: "Phoenix Rising FC home matches, often after a Wrong Way trail.",
      description: "Phoenix hashers' social at Phoenix Rising FC home matches: they take over the south end of the stadium, often after a Wrong Way trail.",
      latitude: 33.45, longitude: -112.07,
    },
    {
      kennelCode: "bash-phx", shortName: "Crankwankers BASH", slug: "crankwankers-bash", fullName: "Phoenix Crank Wankers Bikes, Beer & Brunch Bike Hash", region: "Phoenix, AZ",
      parentKennelCode: "ph3-phx",
      website: "https://www.phoenixhhh.org/?page_id=131",
      scheduleFrequency: "Monthly",
      scheduleNotes: "2nd Sunday morning (Oct–May); 2nd Saturday evening (Jun–Sep). Bike hash of up to 15 miles. 21+.",
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=2SA;BYMONTH=6,7,8,9", startTime: "17:00", label: "Summer (Jun–Sep)", validFrom: "06-01", validUntil: "09-30", confidence: "MEDIUM", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=2SU;BYMONTH=1,2,3,4,5,10,11,12", startTime: "10:00", label: "Oct–May", validFrom: "10-01", validUntil: "05-31", confidence: "MEDIUM", displayOrder: 1 },
      ],
      hashCash: "Free (BYOB)",
      description: "Phoenix's monthly bike hash: Bikes, Beer & Brunch on a flat route of up to 15 miles, finishing at a local spot for brunch. 2nd Sunday morning in winter, 2nd Saturday evening in summer.",
      latitude: 33.45, longitude: -112.07,
    },
    // Tucson
    {
      kennelCode: "jhav-h3", shortName: "jHav", fullName: "jHavelina Hash House Harriers", region: "Tucson, AZ",
      foundedYear: 1994, founder: "No$cents (co-founders Cowboy Schlize, Two by Four, Callgirl)",
      website: "https://tucsonhash.com",
      logoUrl: "https://tucsonhash.com/sites/default/files/jHavelina.gif",
      scheduleDayOfWeek: "Saturday", scheduleTime: "4:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "3 PM in winter, 4 PM in spring/fall",
      hashCash: "$5",
      description: "Tucson's original weekly Saturday hash. The jHavelina HHH, founded as the original Hash of Tucson. Trail #2070+ and counting.",
      latitude: 32.22, longitude: -110.97,
    },
    {
      kennelCode: "mrhappy", shortName: "Mr. Happy's", fullName: "Mr. Happy's Hash House Harriers", region: "Tucson, AZ",
      website: "https://tucsonhash.com",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Pick-Up Hash — the hare is chosen at the start, not pre-announced. A-A (out-and-back) trails. Bring a vessel for sharing beer on trail.",
      hashCash: "$5",
      description: "Tucson weekly Wednesday evening hash. A-A, 3-5 mile trails.",
      latitude: 32.22, longitude: -110.97,
    },
    {
      kennelCode: "pedalfiles", shortName: "Pedal Files", fullName: "Pedal Files Bash", region: "Tucson, AZ",
      website: "https://tucsonhash.com",
      // contactEmail = the Google Calendar owner inbox (source-derivable). Remaining
      // profile gaps (foundedYear, gm, hashCash, facebook/instagram, logo) need
      // kennel contact — the calendar source doesn't expose them. (#1988)
      contactEmail: "tucsonhhh@gmail.com",
      scheduleDayOfWeek: "Sunday", scheduleTime: "10:00 AM", scheduleFrequency: "Monthly",
      scheduleNotes: "3rd Sunday",
      description: "Tucson monthly Sunday morning bike hash.",
      latitude: 32.22, longitude: -110.97,
    },
    // ===== HAWAII =====
    {
      kennelCode: "ah3-hi", shortName: "AH3", fullName: "Aloha Hash House Harriers", region: "Honolulu, HI", slug: "ah3-hi",
      website: "https://alohah3.com",
      facebookUrl: "https://www.facebook.com/AlohaH3/",
      logoUrl: "https://alohah3.com/wp-content/uploads/2023/10/FB-Link-Sharing-Photo-homepage.png",
      contactEmail: "alohahhh@gmail.com",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Weekly",
      foundedYear: 1991, hashCash: "$5",
      description: "Oahu's flagship weekly Saturday hash. Hashing in paradise since 1991.",
      latitude: 21.31, longitude: -157.86,
      founder: "Hazukashii (co-founders Anal Farmer, DOT)",
    },
    {
      // #644: Fool Moon H3 runs its own full-moon trails (own run numbering, e.g.
      // "Fool Moon H3 #409") that are posted to the shared Aloha H3 Google Calendar.
      // Previously these landed under ah3-hi (the calendar's default kennel); routed
      // here via the Aloha source's `["Fool Moon","fool-moon-h3"]` kennelPattern.
      kennelCode: "fool-moon-h3", shortName: "Fool Moon H3", fullName: "Fool Moon Hash House Harriers",
      region: "Honolulu, HI", slug: "fool-moon-h3",
      scheduleFrequency: "Full Moon",
      scheduleNotes: "Monthly full-moon trail on Oahu. Run details posted on the Aloha H3 community calendar.",
      description: "Oahu's full-moon hash — monthly trails timed to the full moon, with its own run numbering. Events appear on the shared Aloha H3 calendar.",
      latitude: 21.31, longitude: -157.86,
    },
    {
      kennelCode: "h5-hi", shortName: "H5", fullName: "Honolulu Hash House Harriers", region: "Honolulu, HI",
      logoUrl: "https://hawaii.gotothehash.net/i/h5.png", founder: "Castel Myers (co-founders Russ Hoylman, Hutch Hutchinson, Dave Benson, Dick Hoyer)", parentKennelCode: "bkk-h3",
      website: "https://hawaii.gotothehash.net",
      facebookUrl: "https://www.facebook.com/groups/231670710187037/",
      scheduleDayOfWeek: "Tuesday", scheduleTime: "5:45 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Manuwahi (no cost) — bring your own beverages and pupus.",
      hashCash: "Free (BYOB)", foundedYear: 1978,
      description: "Hawaii's first Hash House Harriers kennel, running on Tuesday evenings since March 16, 1978. Manuwahi (no cost) hash — bring your own beverages and pupus. From the Hee Hing Chop Suey shop in Kapahulu to today's Run #2300+, the H5 is the granddaddy of Hawaii hashing.",
      latitude: 21.31, longitude: -157.86,
    },
    {
      // PHH = Pau Hana Hui ("after-work gathering"), the social arm of Aloha H3 —
      // NOT "Pearl Harbor Hash" and not a hash itself. Every PHH event DESCRIPTION
      // self-defines: "PHH is not a hash, but an after-work social for hashers (and
      // the bold uninitiated)." Old name/description corrected in prod via the
      // one-shot scripts/fix-phh-pau-hana-hui-prod.ts (seed merge is fill-NULL-only
      // and won't overwrite the existing values). Slug stays "phh". (#2092)
      kennelCode: "phh-hi", shortName: "PHH", fullName: "Pau Hana Hui", region: "Honolulu, HI",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Monthly",
      description: "Pau Hana Hui (PHH) is the after-work social arm of Aloha H3, Honolulu. Not a hash itself — no trails, no hares — but a regular gathering for hashers and the bold uninitiated. Events range from museum nights and burlesque festivals to monthly MisManagement meetings at local restaurants.",
      latitude: 21.35, longitude: -157.95,
    },
    // ===== OHIO =====
    // --- Dayton ---
    {
      kennelCode: "dh4", shortName: "Dayton H4", fullName: "Dayton Hash House Harriers and Harriettes", region: "Dayton, OH",
      website: "https://daytonhash.com/daytonhash/",
      facebookUrl: "https://www.facebook.com/DaytonHash",
      contactEmail: "mm@daytonhash.com",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly", scheduleTime: "3:00 PM",
      scheduleNotes: "Every other Saturday afternoon plus full moon evenings at 7 PM.",
      hashCash: "$8 for beer drinkers, $4 for non-drinkers, free for first time hashers",
      foundedYear: 2021,
      description: "Dayton's mixed-gender (Harriers and Harriettes) hash kennel, founded September 2021. Biweekly Saturdays plus full moon trails.",
      logoUrl: "https://daytonhash.com/daytonhash/DH4.logo.D8NWhiteOnTransparent.f7564945ff5288be.png",
      latitude: 39.76, longitude: -84.19,
    },
    {
      // Dayton H3 — the parent Dayton kennel (est. 1987), distinct from DH4
      // (daytonhash.com, split off ~2021). Both kennels continue the same
      // shared #16xx run-number series. Bare "dh3" is Dublin; "dh3-oh" follows
      // the dh3-tx / dh3-co / dh3-ae convention.
      kennelCode: "dh3-oh", shortName: "Dayton H3", fullName: "Dayton Hash House Harriers", region: "Dayton, OH",
      website: "https://daytonhhh.org/",
      facebookUrl: "https://www.facebook.com/daytonhhh",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly", scheduleTime: "4:00 PM",
      scheduleNotes: "Every other Saturday (4 PM during Daylight Saving Time, 3 PM in winter) plus full moon evenings at 7 PM.",
      // "Every other Saturday" lands on the 1st + 3rd Saturday (backtest 83%); start time varies
      // with daylight saving, so it is left off the rules.
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=1SA", confidence: "MEDIUM", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=3SA", confidence: "MEDIUM", displayOrder: 1 },
      ],
      hashCash: "$8 ($4 non-drinkers)",
      foundedYear: 1987,
      founder: "Little Tooter", // homepage: "DH3's inaugural run was held on June 28, 1987, when founder, Geoff “Little Tooter” Jumper…"
      parentKennelCode: "lrh3", // Half-Mind #376 parent hash: Little Rock H3
      mailingListUrl: "https://eepurl.com/be8tcf", // homepage "Join The Email List" (Mailchimp)
      logoUrl: "/kennel-logos/dh3-oh.png", // self-hosted WP site icon (cropped-favicon512, resized to 160px); magic bytes confirmed PNG
      description: "Ohio's oldest hash kennel — first run June 28, 1987. Hashes every other Saturday plus full moon evenings, with annual specials like the New Year's Day Hangover Hash, Spring Formal, World Peace Through Beer and a Red Dress run joint with sister kennel Sin City H4. Parent of SWOT, Miami Valley, UnMASKED, ON-IN and DH4.",
      latitude: 39.76, longitude: -84.19,
    },
    {
      kennelCode: "mvh3-day", shortName: "MVH3", fullName: "Miami Valley Hash House Harriers", region: "Dayton, OH",
      facebookUrl: "https://www.facebook.com/groups/1703366143261426",
      description: "Dayton-area kennel spawned from DH3.",
      latitude: 39.76, longitude: -84.19,
    },
    {
      kennelCode: "swot-h3", shortName: "SWOT", fullName: "South West Ohio Traditional Hash House Harriers", region: "Dayton, OH",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Monthly", scheduleTime: "2:00 PM",
      scheduleNotes: "Last Sunday of each month.",
      description: "Traditional hash kennel covering south west Ohio. Monthly last-Sunday runs.",
      latitude: 39.50, longitude: -84.35,
    },
    // --- Cincinnati ---
    {
      kennelCode: "sch4", shortName: "Sin City H4", fullName: "Sin City Hash House Harriers and Harriettes", region: "Cincinnati, OH",
      website: "https://sincityhash.wordpress.com/",
      facebookUrl: "https://www.facebook.com/groups/114560698574609/",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly", scheduleTime: "3:00 PM",
      scheduleNotes: "Every other Saturday 3-4 PM + 3rd Thursday 7 PM.",
      foundedYear: 1995,
      description: "Cincinnati's primary hash kennel with 1,450+ trails.",
      latitude: 39.10, longitude: -84.51,
    },
    {
      kennelCode: "qch4", shortName: "Queen City H4", fullName: "Queen City Hash House Harriers and Harriettes", region: "Cincinnati, OH",
      facebookUrl: "https://www.facebook.com/groups/795791177265728/",
      foundedYear: 2017,
      scheduleDayOfWeek: "Tuesday", scheduleFrequency: "Biweekly", scheduleTime: "7:00 PM",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=TU", anchorDate: "2026-06-02", startTime: "19:00" }],
      description: "Cincinnati secondary kennel. Biweekly Tuesday evening runs.",
      latitude: 39.10, longitude: -84.51,
    },
    {
      kennelCode: "lvh3-cin", shortName: "LVH3", fullName: "Licking Valley Hash House Harriers", region: "Cincinnati, OH",
      facebookUrl: "https://www.facebook.com/Licking-Valley-Hash-House-Harriers-841860922532429/",
      scheduleFrequency: "Monthly",
      hashCash: "$8",
      description: "Monthly hash in Cincinnati and Northern Kentucky. Never cancels for weather.",
      latitude: 39.10, longitude: -84.51,
    },
    {
      // Sister kennel of Sin City H4 (sch4). Sole source is the retrospective
      // HashStats archive (28 events, last run 2020-08-15) — currently dormant.
      kennelCode: "sch4bash", shortName: "Sin City Bike Hash", fullName: "Sin City Bike Hash", region: "Cincinnati, OH",
      description: "Cincinnati bike hash, sister kennel of Sin City H4. Currently dormant.",
      latitude: 39.1, longitude: -84.51,
    },
    // --- Cleveland ---
    {
      kennelCode: "cleh4", shortName: "Cleveland H4", fullName: "Cleveland Hash House Harriers and Harriettes", region: "Cleveland, OH",
      facebookUrl: "https://www.facebook.com/clevelandhash",
      logoUrl: "/kennel-logos/cleh4.jpg", // #3351: Facebook page profile picture
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly", scheduleTime: "3:00 PM",
      scheduleNotes: "1st and 3rd Saturday 3 PM + Full Moon 6:30 PM.",
      hashCash: "$15",
      foundedYear: 2015,
      description: "Cleveland's hash kennel. 1st and 3rd Saturday runs plus full moon trails.",
      latitude: 41.50, longitude: -81.69,
    },
    // --- Akron ---
    {
      kennelCode: "rch3", shortName: "Rubber City H3", fullName: "Rubber City Hash House Harriers", region: "Akron, OH",
      website: "https://akronhash.weebly.com/",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly", scheduleTime: "3:00 PM",
      scheduleNotes: "2nd & 4th Saturday 3 PM + 1st & 3rd Thursday 6:30 PM (summer).",
      // #1724: verified against 12 months of prod events — 2nd & 4th Saturday @ 3 PM
      // run year-round, plus 1st & 3rd Thursday @ 6:30 PM in summer (Thu events seen
      // Jul–Sep). Monthly-ordinal rules self-anchor (no anchorDate). Replaces the LOW
      // CADENCE=BIWEEKLY sentinel Pass-2 derived from the flat fields.
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=2SA", startTime: "15:00", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=4SA", startTime: "15:00", displayOrder: 1 },
        { rrule: "FREQ=MONTHLY;BYDAY=1TH", startTime: "18:30", label: "Summer", validFrom: "05-01", validUntil: "09-30", displayOrder: 2 },
        { rrule: "FREQ=MONTHLY;BYDAY=3TH", startTime: "18:30", label: "Summer", validFrom: "05-01", validUntil: "09-30", displayOrder: 3 },
      ],
      hashCash: "$15", foundedYear: 2004,
      description: "Akron's hash kennel with a 1,000+ member community. Also runs summer Thursday evening trails.",
      latitude: 41.08, longitude: -81.52,
    },
    // --- Columbus ---
    {
      kennelCode: "renh3", shortName: "RH3C", fullName: "Renegade Hash House Harriers Columbus", region: "Columbus, OH",
      website: "https://www.renegadeh3.com/",
      facebookUrl: "https://www.facebook.com/rh3columbus/",
      twitterHandle: "RenegadeH3",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly", scheduleTime: "2:00 PM",
      scheduleNotes: "Every other Saturday + monthly Friday night.",
      hashCash: "$8", foundedYear: 2014,
      description: "Columbus's hash kennel, established 2014. Biweekly Saturday trail runs.",
      latitude: 39.96, longitude: -82.99,
    },
    // ===== GERMANY =====
    // --- Munich ---
    {
      kennelCode: "mh3-de", shortName: "MH3", fullName: "Munich Hash House Harriers", region: "Munich", country: "Germany",
      website: "https://mh3.beer",
      facebookUrl: "https://www.facebook.com/groups/6131679774",
      twitterHandle: "@MunichH3",
      whatsappUrl: "https://whatsapp.com/channel/0029Vb6Lfxb84Om2WtQ9Wo3n",
      logoUrl: "/kennel-logos/mh3-de.png",
      scheduleDayOfWeek: "Saturday", scheduleTime: "3:00 PM", scheduleFrequency: "Biweekly",
      // Travel-prediction fix: promote biweekly LOW sentinel → anchored projectable rule.
      // Anchor = most recent independent Saturday run (prod). See docs/audits/rule-fix-proposals-2026-06-11.
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", anchorDate: "2026-06-06", startTime: "15:00" }],
      hashCash: "€5",
      description: "Munich's biweekly Saturday afternoon hash.",
      latitude: 48.14, longitude: 11.58,
    },
    {
      kennelCode: "mfmh3", shortName: "MFMH3", fullName: "Munich Full Moon Hash House Harriers", region: "Munich", country: "Germany",
      website: "https://mh3.beer",
      scheduleTime: "7:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Meets once a month, on a Friday nearest the full moon.",
      contactEmail: "fullmoon@munich-h3.com",
      description: "Munich's monthly full-moon hash — a drinking club with a running problem that meets in and around the Munich city center on the Friday nearest the full moon. A separate kennel from Munich H3.",
      latitude: 48.14, longitude: 11.58,
    },
    {
      kennelCode: "massh3", shortName: "MASS H3", fullName: "Munich AsiaSammstagsHasch", region: "Munich", country: "Germany",
      website: "https://mh3.beer",
      scheduleFrequency: "Irregular",
      scheduleNotes: "Non-regular hash — trails are announced short-notice via the Munich H3 Facebook group.",
      foundedYear: 2021,
      description: "MASS H3 — Munich's Alternative Sunday Service. A non-regular Munich-area kennel with sporadic trails announced short-notice through the Munich H3 FB group.",
      latitude: 48.14, longitude: 11.58,
    },
    // --- Frankfurt ---
    {
      kennelCode: "fh3", shortName: "FH3", fullName: "Frankfurt Hash House Harriers", region: "Frankfurt", country: "Germany",
      website: "https://frankfurt-hash.de",
      logoUrl: "https://frankfurt-hash.de/images/jem/categories/fh3_logo-round_1929773731.jpg",
      facebookUrl: "https://www.facebook.com/groups/FrankfurtH3/", // /index.php/social-media (private group)
      // Half-Mind #1009: first hash 1987-04-27, founder and co-founder; parent Baghdad H3 is not in HashTracks (#3740).
      foundedYear: 1987, founder: "Double D (co-founder Gutten Tite)",
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Thursdays 7:00 PM (May–Aug); Sundays 2:30 PM (Sep–Apr).",
      // Seasonal (corrected — a prior fix wrongly flattened this to year-round Thursday):
      // summer Thursdays (May–Aug), winter Sundays (Sep–Apr); weekly both seasons per 2yr history.
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=TH", startTime: "19:00", label: "Summer", validFrom: "05-01", validUntil: "08-31", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SU", startTime: "14:30", label: "Winter", validFrom: "09-01", validUntil: "04-30", displayOrder: 1 },
      ],
      hashCash: "€5",
      description: "Frankfurt's weekly hash: Thursday evenings at 7 PM from May to August, Sunday afternoons at 2:30 PM from September to April.",
      latitude: 50.11, longitude: 8.68,
    },
    {
      kennelCode: "ffmh3", shortName: "FFMH3", fullName: "Frankfurt Full Moon Hash", region: "Frankfurt", country: "Germany",
      website: "https://frankfurt-hash.de",
      logoUrl: "https://frankfurt-hash.de/favicon.ico",
      contactEmail: "fullmoon@frankfurt-hash.de",
      scheduleFrequency: "Monthly",
      scheduleNotes: "On or near each full moon, all year. The weekday varies.",
      hashCash: "5€ (includes hash, beer/drinks, snacks)",
      foundedYear: 1999,
      description: "Frankfurt's full moon pub crawl hash, started in August 1999 and reloaded in January 2014. Meets on or near each full moon, year-round.",
      latitude: 50.11, longitude: 8.68,
    },
    {
      kennelCode: "shits-fra", shortName: "SHITS", fullName: "S.H.I.T.S. Hash House Harriers", region: "Frankfurt", country: "Germany",
      website: "https://frankfurt-hash.de",
      scheduleFrequency: "Irregular",
      description: "Frankfurt area special hash.",
      latitude: 50.11, longitude: 8.68,
    },
    {
      kennelCode: "dom-fra", shortName: "DOM", fullName: "D.O.M. Hash House Harriers", region: "Frankfurt", country: "Germany",
      website: "https://frankfurt-hash.de",
      scheduleFrequency: "Irregular",
      description: "Frankfurt area D.O.M. hash.",
      latitude: 50.11, longitude: 8.68,
    },
    {
      kennelCode: "bikeh3-fra", shortName: "Bike Hash", fullName: "Frankfurt BIKE Hash", region: "Frankfurt", country: "Germany",
      website: "https://frankfurt-hash.de",
      scheduleFrequency: "Irregular",
      description: "Frankfurt area bike hash.",
      latitude: 50.11, longitude: 8.68,
    },
    {
      kennelCode: "h7", shortName: "Hamburg H7", fullName: "Hansestadt Hamburg Hash House Harriers Hummel Hummel", region: "Hamburg", country: "Germany",
      website: "https://hamburghash.blogspot.com/",
      facebookUrl: "https://www.facebook.com/groups/280388972016079",
      contactEmail: "hamburghash@gmail.com",
      hashCash: "5€",
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly (1st & 3rd Sundays)",
      scheduleNotes: "1st & 3rd Sunday of the month",
      walkersWelcome: true,
      foundedYear: 1993, // "30th Birthday run" was June 2023 (blog archive)
      description: "We are a drinking club with a running problem, meeting every 1st and 3rd Sunday in Hamburg and surroundings. Join us for a run, for a beer, or both!",
      logoUrl: "/kennel-logos/h7.png",
      latitude: 53.5503, longitude: 9.992,
    },
    {
      kennelCode: "nh3-de", // bare "nh3"/"NH3" ambiguous (Newcastle nh3-gb)
      shortName: "Nuremberg H3",
      fullName: "Nuremberg Hash House Harriers",
      region: "Nuremberg",
      country: "Germany",
      website: "https://nuremberg-h3.de/",
      facebookUrl: "https://www.facebook.com/NurembergHashHouseHarriers", // homepage
      // foundedYear omitted — not stated anywhere on the site.
      scheduleDayOfWeek: "Saturday",
      scheduleTime: "1:00 PM", // run-info detail blocks (12:30–14:00; 13:00 most common, #3030)
      scheduleFrequency: "Monthly",
      scheduleNotes: "Roughly monthly, on varying Saturdays; starts between 12:30 and 2:00 PM. Roves across Franconia (Nürnberg, Bamberg, Bayreuth, Würzburg, Regensburg …).",
      scheduleRules: [{ rrule: "CADENCE=MONTHLY;BYDAY=SA", startTime: "13:00", confidence: "LOW" }],
      hashCash: "€5", // run-info: "Bring €5 and a vessel"
      dogFriendly: true, // run-info: "The trail is dog friendly"
      walkersWelcome: true, // run-info: walkers' trail + runners' trail
      logoUrl: "/kennel-logos/nh3-de.png", // self-hosted Harrier Central blob "Nuremberg H3.png" (PNG 400x400; magic bytes confirmed)
      description:
        "A roving hash in Nuremberg and across Franconia: non-competitive walker and runner trails roughly " +
        "once a month on Saturdays, usually near public transport, followed by a good Franconian beer. " +
        "Dogs and walkers welcome.",
      latitude: 49.4521, // Nürnberg centroid (trails rove across Franconia)
      longitude: 11.0767,
    },

    // ── Portugal: Lisbon ──
    {
      kennelCode: "lh3-pt", shortName: "Lisbon H3", fullName: "Lisbon Hash House Harriers", region: "Lisbon", country: "Portugal",
      foundedYear: 1987, // First run 06 Jun 1987 (genealogy.gotothehash.net; founders Kevin & Anne O'Neill, Jeff van Etten)
      scheduleDayOfWeek: "Saturday", scheduleTime: "1:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Biweekly Saturday runs (~1:00 PM). Meeting point traditionally the semicircular car park behind the Estoril Casino, Praça de Almeida Garrett, Estoril. Per-run venues announced day-of by the hares. (Older sources list 2pm / Sunday — superseded by the live Harrier Central schedule.)",
      description: "Lisbon Hash House Harriers (LH3) is a family hash founded in 1987, running fortnightly on Saturdays year-round around Lisbon and the Estoril coast. Rambos run, wimps walk, dogs run free — followed by the usual beer. On On!",
      hashCash: "€5 (adults) / €2 (kids) / €12 (family); dogs free",
      dogFriendly: true,
      walkersWelcome: true,
      logoUrl: "/kennel-logos/lh3-pt.png",
      facebookUrl: "https://www.facebook.com/groups/lisbonh3/",
      instagramHandle: "lisbon_hash_house_harriers",
      latitude: 38.7223, longitude: -9.1393,
    },

    // ── Portugal: Porto ──
    {
      kennelCode: "pih3", shortName: "Porto Invicta H3", fullName: "Porto Invicta Hash House Harriers", region: "Porto", country: "Portugal",
      // contactEmail from the ononinvicta.club footer ("ADVENTURE / invictahash@gmail.com"). (#2114/#2118)
      contactEmail: "invictahash@gmail.com",
      foundedYear: 2025, // ononinvicta.club: "Serving Porto's running and social community since 2025" (a few 2024 soft-launch photos noted)
      scheduleDayOfWeek: "Saturday", scheduleTime: "3:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Alternate (biweekly) Saturday afternoons around Porto and Northern Portugal, reachable by metro/urban rail. 5–10km trails (60–90 min) for runners and walkers, with a mid-run refreshment 'Pitstop'. Exact start time varies and is announced per-run via Harrier Central / Facebook (seeded ~3:00 PM from photo timestamps; HC per-event times are authoritative). Per-run venues announced day-of by the hares.",
      description: "Porto Invicta Hash House Harriers (PIH3) is Porto's social running and walking club, founded in 2025 and part of the global Hash House Harriers network. It hashes on alternate Saturday afternoons around Porto and Northern Portugal — 5–10km trails for runners and walkers, easily reached by metro or urban rail, followed by beer, food and the usual circle. On On!",
      hashCash: "€5",
      dogFriendly: true,
      walkersWelcome: true,
      logoUrl: "/kennel-logos/pih3.png",
      facebookUrl: "https://www.facebook.com/groups/1237115737373498",
      instagramHandle: "portoinvictah3",
      website: "https://www.ononinvicta.club/",
      latitude: 41.15, longitude: -8.62,
    },

    // ── Portugal: Algarve ──
    {
      kennelCode: "a3h", shortName: "Algarve H3", fullName: "Algarve Hash House Harriers", region: "Algarve", country: "Portugal",
      foundedYear: 1984, // 40th anniversary Feb 2024 → started Almancil 1984; renamed Algarve ~2014 (theportugalnews.com 2024-02-03)
      // Flat schedule fields only — the day/time genuinely varies seasonally (Sun afternoon Oct–Apr;
      // summer Mon evening Jul–Sep), so a single RRULE would misrepresent it. Per-run times come
      // from the live Harrier Central feed regardless, so the adapter is correct either way.
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Fortnightly. Sunday afternoon (~2 PM) Oct–Apr; shifts to Monday evening (~5:30 PM) in summer (Jul–Sep). Per-run villages around the central Algarve (Faro district) announced day-of by the hares.",
      description: "Algarve Hash House Harriers (A3H) is a 'drinking club with a running problem' founded in 1984 (originally the Almancil Hash House Harriers, renamed to represent the wider Algarve ~2014). It runs fortnightly across the hills and villages of the central Algarve — a ~12 km runners' loop and ~8 km walkers' trail marked in flour by a volunteer hare, followed by a beer stop and social circle. Largely an expat community; runners run, walkers walk, everyone's warmly welcomed. On On!",
      hashCash: "€5", // HC EventPriceForMembers=5; currency not in feed → EUR (Portugal)
      walkersWelcome: true,
      // dogFriendly intentionally omitted (unverified)
      logoUrl: "/kennel-logos/a3h.png", // self-hosted from HC blob; extension verified by magic bytes
      website: "https://www.algarvehashhouseharriers.com/",
      facebookUrl: "https://www.facebook.com/groups/algarvehashhouseharriers",
      latitude: 37.1, longitude: -8,
    },

    // ── Japan: Tokyo ──
    {
      kennelCode: "tokyo-h3", shortName: "Tokyo H3", fullName: "Tokyo Hash House Harriers", region: "Tokyo", country: "Japan",
      website: "https://jayr023.wixsite.com/tokyohash",
      facebookUrl: "https://www.facebook.com/groups/896005733756352",
      scheduleDayOfWeek: "Monday", scheduleTime: "7:15 PM", scheduleFrequency: "Weekly",
      hashCash: "¥500", foundedYear: 1976,
      description: "Tokyo's original hash kennel, running weekly Monday evening trails through central Tokyo since 1976. 50th anniversary in July 2026.",
      latitude: 35.68, longitude: 139.77,
    },
    {
      kennelCode: "f3h3", shortName: "F3H3*", fullName: "Finally Friday Fukov Hash House Harriers", region: "Tokyo", country: "Japan",
      website: "https://www.f3h3.net",
      logoUrl: "https://www.f3h3.net/bh_mex50.gif",
      facebookUrl: "https://www.facebook.com/groups/f3hash",
      contactEmail: "f3hash@gmail.com",
      scheduleDayOfWeek: "Friday", scheduleTime: "7:30 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "2nd and 4th Fridays",
      hashCash: "¥1,000", foundedYear: 2004,
      // #3678: f3h3.net (founder, GM); gotothehash.net (founder, parent).
      founder: "Old Sock",
      gm: "Grand Canyon",
      parentKennelCode: "tokyo-h3",
      description: "Tokyo biweekly Friday evening hash running on the 2nd and 4th Fridays. A-to-A trails, 7-8 km, starting near central Tokyo train stations.",
      latitude: 35.68, longitude: 139.77,
    },
    {
      kennelCode: "sumo-h3", shortName: "Sumo H3", fullName: "Sumo Hash House Harriers", region: "Tokyo", country: "Japan",
      website: "https://sumoh3.gotothehash.net",
      logoUrl: "https://sumoh3.gotothehash.net/wp-content/uploads/2015/08/Sumo_71x100.jpg",
      facebookUrl: "https://www.facebook.com/groups/397839143619015",
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:00 PM", scheduleFrequency: "Weekly",
      hashCash: "¥500", foundedYear: 2002,
      description: "Weekly Sunday afternoon hash in the greater Tokyo/Kanagawa area. BYO drinks, all weather conditions.",
      latitude: 35.66, longitude: 139.34,
    },
    {
      kennelCode: "samurai-h3", shortName: "Samurai H3", fullName: "Samurai Hash House Harriers", region: "Tokyo", country: "Japan",
      website: "https://samuraihash2017.wixsite.com/samurai",
      facebookUrl: "https://www.facebook.com/groups/105343206188684",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Weekly",
      foundedYear: 1984,
      logoUrl: "https://static.wixstatic.com/media/b14dad_a13aa9ca097c464e8ea06c7a843d4172~mv2.png",
      description: "Weekly Saturday afternoon hash in western Tokyo/Kanagawa. One of Tokyo's oldest kennels, running since 1984.",
      latitude: 35.59, longitude: 139.44,
    },
    {
      kennelCode: "yoko-yoko-h3", shortName: "Y2H3", fullName: "Yoko Yoko Hash House Harriers", region: "Tokyo", country: "Japan",
      website: "https://y2h3.net",
      facebookUrl: "https://www.facebook.com/groups/655500274478375",
      scheduleDayOfWeek: "Friday", scheduleFrequency: "Monthly",
      foundedYear: 2013,
      description: "Monthly Friday evening hash in the Yokohama/Yokosuka area. 91 events since 2013 with varying venues across the Kanagawa coast.",
      latitude: 35.44, longitude: 139.64,
    },
    {
      kennelCode: "new-tokyo-katch", shortName: "NTKH4", fullName: "New Tokyo Katch the Hare Hash House Harriers", region: "Tokyo", country: "Japan",
      website: "https://newtokyohash.wixsite.com/newtokyokatchhash",
      logoUrl: "https://static.wixstatic.com/media/74a0f6_85a0a91b884944e3a02710a8363dfeb8~mv2_d_1350_1435_s_2.jpeg/v1/fill/w_113,h_116,al_c,q_80,usm_0.66_1.00_0.01,enc_avif,quality_auto/NTKH4_design.jpeg",
      scheduleFrequency: "Monthly",
      foundedYear: 1995,
      description: "Monthly Tokyo hash with a catch-the-hare format. Mix of regular runs, onsen runs, and annual overseas events.",
      latitude: 35.68, longitude: 139.77,
    },
    {
      kennelCode: "hayama-4h", shortName: "Hayama 4H", fullName: "Hayama Hash House Harriers", region: "Tokyo", country: "Japan",
      founder: "Fullerair and Sweetie",
      website: "https://sites.google.com/site/hayama4h",
      facebookUrl: "https://www.facebook.com/groups/166489046749822",
      contactEmail: "run4h@yahoo.com",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Monthly",
      scheduleNotes: "Once a month, typically on a Sunday — occasionally on a Saturday.",
      hashCash: "¥1,000", foundedYear: 2008,
      description: "Monthly Sunday hash along the Shonan coast of Kanagawa. Bilingual (Japanese/English) with 200+ runs since 2008.",
      latitude: 35.27, longitude: 139.58,
    },

    // ── Japan: Kansai ──
    {
      kennelCode: "kfmh3", shortName: "KFMH3", fullName: "Kinky Fully Mooned Hash House Harriers", region: "Kansai", country: "Japan",
      website: "https://kfmh3.github.io/Home/",
      logoUrl: "https://kfmh3.github.io/Home/KFMH3.GIF",
      scheduleFrequency: "Monthly",
      scheduleNotes: "Sunday nearest full moon",
      hashCash: "¥1,000", foundedYear: 1994,
      description: "Monthly full-moon hash in the Kansai (Kinki) region around Osaka. Meets on the Sunday nearest the full moon at 3:00 PM.",
      latitude: 34.69, longitude: 135.50,
    },
    {
      kennelCode: "kyoto-h3", shortName: "Kyoto H3", fullName: "Kyoto Hash House Harriers", region: "Kansai", country: "Japan",
      gm: "Dances with Sheep",
      website: "https://kfmh3.github.io/Home/Kyoto_H3.html",
      facebookUrl: "https://www.facebook.com/groups/kyoh3",
      scheduleDayOfWeek: "Sunday", scheduleTime: "3:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Watch the kennel's Facebook group or the run notice on the website for the meet spot.",
      foundedYear: 1996,
      description: "Kyoto hash kennel running in and around Japan's ancient capital city.",
      latitude: 35.01, longitude: 135.77,
    },
    {
      kennelCode: "osaka-h3", shortName: "Osaka H3", fullName: "Osaka Hash House Harriers", region: "Kansai", country: "Japan",
      website: "https://kfmh3.github.io/Home/Osaka_H3.html",
      facebookUrl: "https://www.facebook.com/groups/550003685094291",
      foundedYear: 1997,
      description: "Osaka hash kennel running in Japan's second-largest city and the Kansai region.",
      latitude: 34.69, longitude: 135.50,
      // #1872 profile bundle (fields published on the kennel's site).
      logoUrl: "https://kfmh3.github.io/Home/OsakaH3_Logo.png",
      gm: "Ero Massage",
      hareRaiser: "Blue Cherry Boy",
      hashCash: "¥1,000",
      scheduleFrequency: "Irregular",
      scheduleNotes: "Runs are scheduled ad-hoc rather than on a fixed weekly slot; recent trails cluster on weekends. Check the kennel's site for the next run.",
    },

    // ── Taiwan: Taipei ──
    {
      kennelCode: "twh3-tw", shortName: "Taiwan H3", fullName: "Taiwan Hash House Harriers",
      region: "Taipei", country: "Taiwan",
      foundedYear: 1975,
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Sunday around the Taipei / New Taipei area. Hares off at 14:30 (pack off ~3:00pm). Per-run venues announced day-of by the hares via Harrier Central / Facebook; HC per-event start times are authoritative. Run #2664 as of June 2026 (running since 1975). Hash cash is gender-tiered and varies per run (typically ~NT$250 men / NT$200 women; special/joint runs differ — see Event.cost).",
      description: "Taiwan Hash House Harriers (台灣健龍捷兔, 'TwH³') is one of Asia's oldest hashes — a mixed, English-and-Chinese-speaking 'drinking club with a running problem' that has run every Sunday afternoon around the Taipei / New Taipei area since 1975 (run #2664 as of June 2026). Founded out of the 1973 Taipei Hash, it ran as the China Hash House Harriers until December 2020, when it was renamed to reflect its Taiwanese identity. Hares off at 14:30; trails are followed by down-downs and the usual circle. On On!",
      hashCash: "Approx. NT$250 (men) / NT$200 (women) per run (gender-tiered; varies per run)",
      logoUrl: "/kennel-logos/twh3-tw.png",
      facebookUrl: "https://www.facebook.com/groups/taiwanhash/",
      twitterHandle: "hashtaiwan",
      website: "https://taiwanhash.com/",
      latitude: 25.0375, longitude: 121.5637,
    },
    {
      kennelCode: "taipei-h3", shortName: "Taipei H3", fullName: "Taipei Hash House Harriers",
      region: "Taipei", country: "Taiwan",
      foundedYear: 1973,
      scheduleDayOfWeek: "Saturday", scheduleTime: "3:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Saturday 3:00 PM on mountain trails around greater Taipei. NT$200 per run (beer included, no membership fee). Per-run venue + hares announced on the kennel's run_site.php hareline; meeting points are Google Maps pins. Run #2779 as of June 2026 (running since 1973). NOTE: some editorial directories list Sunday, but the kennel's own current hareline and live run dates are Saturday — Saturday is authoritative.",
      description: "Taipei Hash House Harriers (台北捷兔) is Taiwan's oldest hash — founded 13 March 1973, the pioneering kennel from which every other Taiwanese hash descends (including the sibling Taiwan H3, the former China Hash). A mixed 'drinking club with a running problem' that runs every Saturday afternoon at 3:00pm on mountain trails around greater Taipei, rain, hail, snow or typhoon. NT$200 a run, beer included; trails end with down-downs and the circle. Run #2779 as of June 2026. On On!",
      hashCash: "NT$200 (beer included; no membership fee)",
      logoUrl: "/kennel-logos/taipei-h3.jpg",
      facebookUrl: "https://www.facebook.com/groups/TaipeiHash/",
      website: "https://www.taipeihash.com.tw",
      latitude: 25.0375, longitude: 121.5637,
    },
    {
      kennelCode: "nth3-tw", shortName: "New Taipei H3", fullName: "New Taipei Hash House Harriers",
      region: "Taipei", country: "Taiwan",
      foundedYear: 2013,
      // Legacy flat fields kept as fallback; scheduleRules below are authoritative for display.
      scheduleDayOfWeek: "Sunday", scheduleTime: "3:00 PM", scheduleFrequency: "Weekly",
      scheduleRules: [
        // Same weekday both seasons → BYMONTH MUST stay disjoint on each rule so the two
        // rrules don't collide on the (kennelId, rrule, source) upsert key (mirror shh3-cn).
        // Boundaries verified from the page's season-marker rows: summer from run #680 (04/05),
        // winter from run #706 (10/04) → Apr–Sep vs Oct–Mar.
        { rrule: "FREQ=WEEKLY;BYDAY=SU;BYMONTH=4,5,6,7,8,9", startTime: "15:00", label: "Summer (Apr–Sep)", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SU;BYMONTH=1,2,3,10,11,12", startTime: "14:30", label: "Winter (Oct–Mar)", displayOrder: 1 },
      ],
      scheduleNotes: "Weekly Sunday afternoon around greater Taipei / New Taipei. Summer (≈Apr–Sep) 15:00 start, winter (≈Oct–Mar) 14:30 start. Family-friendly; per-run venue + hares are pre-assigned for the year on run_site_YYYY.htm, with route detail on the kennel's Facebook group. Hash cash NT$200 men / NT$150 women / NT$50 youth (6–17); women bringing a man free. Run #690 as of June 2026 (running since run #1 on 6 Jan 2013).",
      description: "New Taipei Hash House Harriers (新北捷兔) is a family-friendly New Taipei City kennel, founded 2013 (its 14th year in 2026), that runs every Sunday afternoon on trails around greater Taipei and New Taipei. A 'drinking club with a running problem' — youth-priced and welcoming to families (NT$200 men / NT$150 women / NT$50 youth; women bringing a man go free). Hares are pre-assigned for the whole year; per-run meeting points and route detail are posted on the kennel's Facebook group. Run #690 as of June 2026 (running weekly since run #1 on 6 January 2013). On On!",
      hashCash: "NT$200 men / NT$150 women / NT$50 youth (6–17); women bringing a man free",
      logoUrl: "/kennel-logos/nth3-tw.jpg",
      facebookUrl: "https://www.facebook.com/groups/NewTaipeiHash/",
      website: "https://nth3.taipeihash.com.tw/",
      // latitude/longitude omitted — Taipei METRO centroid drives the map.
    },
    {
      kennelCode: "kaohsiung-h3", shortName: "Kaohsiung H3", fullName: "Kaohsiung Hash House Harriers",
      region: "Kaohsiung", country: "Taiwan",
      foundedYear: 1973,
      scheduleDayOfWeek: "Saturday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      // The run-information page shows a run every other Saturday (afternoon or night, so no
      // fixed startTime); weekly hit 48%, anchored biweekly 82%.
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", anchorDate: "2026-10-31", confidence: "MEDIUM" },
      ],
      scheduleNotes: "Mixed run types around Kaohsiung. Per the kennel: Saturday afternoon runs meet ~1:00pm, Saturday night runs ~7:00pm, and Sunday family runs ~9:00am (runner, walker, and stroller trails). Per-run venue/time/hares posted on the Wix /run-information page; meeting points are Google Maps pins. Run #2732 as of June 2026 (running since 1973). Standard hash cash not published online (a NT$300 cost appeared only on a special 7/11 joint run).",
      description: "Kaohsiung Hash House Harriers (高雄捷兔) is southern Taiwan's oldest hash — the Kaohsiung chapter of the Hash House Harriers, founded 16 September 1973. A self-described 'drinking club with a running problem' running trails around the island and the city: Saturday afternoon runs (~1:00pm), Saturday night runs (~7:00pm), and Sunday family runs (~9:00am) with runner, walker, and stroller trails. Run #2732 as of June 2026. On On!",
      // hashCash omitted — standard per-run price not published (follow up); NT$300 seen only on a special joint run.
      walkersWelcome: true,
      logoUrl: "/kennel-logos/kaohsiung-h3.png",
      facebookUrl: "https://www.facebook.com/KaohsiungH3",
      instagramHandle: "kaohsiunghash",
      website: "https://www.kaohsiunghash.com",
      latitude: 22.6273, longitude: 120.3014,
    },
    {
      kennelCode: "fishhh", shortName: "Fengyuan H3", fullName: "Fengyuan Irregular Sunday Hash House Harriers",
      // No explicit slug — toSlug("Fengyuan H3") = "fengyuan-h3". The HC acronym "FISHHH" is
      // kept as an alias (Bandung "BHHH2" → "Bandung H3" precedent). Taiwan's 5th metro (Taichung).
      region: "Taichung", country: "Taiwan",
      facebookUrl: "https://www.facebook.com/TWFISH3", // #2578: active FB Page, confirmed live
      foundedYear: 2022, // verified: HC run #1 = 2022-08-07
      scheduleDayOfWeek: "Sunday", // nominal ("Irregular Sunday"); actual days/times genuinely vary
      scheduleFrequency: "Irregular",
      scheduleNotes: "Irregular cadence — nominally Sunday but actual run days and times vary (roughly monthly, with gaps of 1–6 months). Per-run details flow from Harrier Central.",
      hashCash: "NT$300", // HC fee field 300/300; currency inferred TWD (Taiwan). Occasional FREE specials.
      // website/socials: none found (Harrier Central-only kennel). The older Taichung H3
      // (taichunghash.com, Saturdays, est. 1998) is a DIFFERENT kennel — do not attribute here.
      logoUrl: "/kennel-logos/fishhh.png", // self-hosted from HC blob; ext confirmed by magic bytes (PNG)
      description: "An irregular-cadence Hash House Harriers kennel in Fengyuan, Taichung, Taiwan — running roughly monthly on Sundays (times vary) since 2022.",
      latitude: 24.2545, longitude: 120.7188,
    },
    // Taoyuan Metro H3 — Taiwan's 6th metro; Boom Calendar (Wix) live source
    {
      kennelCode: "tymh3-tw", shortName: "Taoyuan Metro H3", fullName: "Taoyuan Metro Hash House Harriers",
      // slug → toSlug("Taoyuan Metro H3") = "taoyuan-metro-h3"; site shortcode "TyMH3" kept as alias.
      region: "Taoyuan", country: "Taiwan",
      foundedYear: 2019, // founded 27 Dec 2019, inaugural run 3 Jan 2020 (tymh3.com/about-tymh3)
      scheduleDayOfWeek: "Friday", scheduleTime: "7:15 PM", scheduleFrequency: "Biweekly",
      // Ordinal 1st/3rd/(occasional 5th) Friday — explicit rules so Travel Mode
      // projects date-specific runs beyond the 90-day live-source window (a flat
      // "Biweekly" would only yield a LOW-confidence CADENCE sentinel). Live data
      // confirms the pattern: #181 Jul 3 (1st Fri), #182 Jul 17 (3rd Fri),
      // #183 Jul 31 (5th Fri), all 19:15.
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=1FR", startTime: "19:15", label: "1st Friday", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=3FR", startTime: "19:15", label: "3rd Friday", displayOrder: 1 },
        { rrule: "FREQ=MONTHLY;BYDAY=5FR", startTime: "19:15", label: "5th Friday (occasional)", displayOrder: 2 },
      ],
      scheduleNotes: "Alternating Friday evenings (1st, 3rd & 5th Friday of the month); gather ~7:15 PM, hares off ~7:30 PM. Holiday Fridays may move to an afternoon start. Venues cluster around the Taoyuan / Guishan area near MRT / TRA stations. Hash cash not published online. Contact: tymh3beer@gmail.com.",
      logoUrl: "/kennel-logos/tymh3-tw.png",
      facebookUrl: "https://www.facebook.com/groups/TyMH3", website: "https://www.tymh3.com",
      description: "Taoyuan Metro Hash House Harriers (桃園捷運兔, TyMH3) is Taoyuan's hash — a 'drinking club with a running problem' founded 27 December 2019, with its inaugural run on 3 January 2020. TyMH3 meets on alternating Friday evenings, gathering near Taoyuan's MRT / TRA stations and running trails through mountain paths, open fields and around the area's ponds. On On!",
      latitude: 24.9937, longitude: 121.2969,
      // hashCash omitted — not published online.
    },
    {
      kennelCode: "douliu-h3", shortName: "Douliu H3", fullName: "Douliu Hash House Harriers",
      // slug → toSlug("Douliu H3") = "douliu-h3" (ASCII). HC shortcode "DH3" is NOT used as an alias
      // (global collision: Dublin dh3 / Dallas dh3-tx / Denver dh3-co / Dayton dh4 / Desert dh3-ae).
      region: "Douliu", country: "Taiwan",
      foundedYear: 2009, // china.hash.cn/taiwan/ — founded 27 June 2009; corroborated by HC #200 in Dec 2025
      facebookUrl: "https://www.facebook.com/groups/DouliuHHH/", // FB group (not a Page) — social link only
      scheduleDayOfWeek: "Saturday", scheduleTime: "1:00 PM", scheduleFrequency: "Monthly",
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=-1SA", startTime: "13:00", label: "Primary (last Saturday)" },
      ],
      hashCash: "NT$300", // HC fee 300/300; currency inferred TWD (Taiwan)
      logoUrl: "/kennel-logos/douliu-h3.png",
      description: "A monthly Hash House Harriers kennel in Douliu, Yunlin County, Taiwan (斗六捷兔) — running the last Saturday of every month (13:00, Douliu Baseball Stadium) since 2009. Trails range across the Yunlin / Chiayi / Changhua area of central-west Taiwan.",
      latitude: 23.7075, longitude: 120.5439,
    },

    // ── China: Shanghai (HashTracks' first mainland-China kennel) ──
    {
      kennelCode: "shh3-cn", shortName: "Shanghai H3", fullName: "Shanghai Hash House Harriers",
      region: "Shanghai", country: "China",
      foundedYear: 1986,
      // Legacy flat fields kept as fallback; scheduleRules below are authoritative for display.
      scheduleDayOfWeek: "Sunday", scheduleTime: "3:00 PM", scheduleFrequency: "Weekly",
      scheduleRules: [
        // Same weekday both seasons → BYMONTH MUST stay disjoint on each rule so the two
        // rrules don't collide on the (kennelId, rrule, source) upsert key, and so Pass-2 of
        // backfill-schedule-rules is structurally skipped (Budapest #2096).
        { rrule: "FREQ=WEEKLY;BYDAY=SU;BYMONTH=6,7,8", startTime: "16:00", label: "Summer", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SU;BYMONTH=1,2,3,4,5,9,10,11,12", startTime: "15:00", label: "Autumn/Winter/Spring", displayOrder: 1 },
      ],
      scheduleNotes: "Weekly Sunday afternoon around Shanghai. ~3:00pm autumn/winter/spring, ~4:00pm summer (summer months approximate — refine). Weekly runs are organised via shanghai-h3.com / WeChat, not Harrier Central; HC currently lists only the Oct 2026 anniversary / 26th All China Nash Hash. Weekly hash cash not published.",
      description: "Shanghai Hash House Harriers (SHH3) is mainland China's original hash — a 'drinking club with a running problem' founded on 4 October 1986. It runs every Sunday afternoon around Shanghai (3pm autumn-spring, 4pm summer) and anchors a large local kennel network. In October 2026 it hosts the 26th All China Nash Hash alongside its 40th Anniversary. On On!",
      // hashCash intentionally omitted — weekly price unverified (homepage shows only ACNH 2026 event fees).
      logoUrl: "/kennel-logos/shh3-cn.png",
      facebookUrl: "https://www.facebook.com/shanghaih3/",
      website: "https://shanghai-h3.com/",
      latitude: 31.2304, longitude: 121.4737,
    },

    // ── Belgium: Brussels ──
    {
      kennelCode: "divahhh", shortName: "Divahhh", fullName: "Divahhh — Brussels Women's Hash House Harriers",
      // Edmonton's diva kennel is divah3-eh3 (distinct) — bare "DivaH3"/"Diva HHH" aliases OMITTED.
      region: "Brussels", country: "Belgium",
      website: "https://divahhh.webnode.page/",
      logoUrl: "/kennel-logos/divahhh.avif",
      // No scheduleDayOfWeek/scheduleTime: day and time vary (#2959), and a NULL would be refilled by the seed.
      scheduleFrequency: "Monthly",
      scheduleNotes: "Brussels women's hash — 'Hash House Harriers who prefer the finer things in life.' Roughly monthly trails (day and time vary), often around the Forêt de Soignes, plus an annual 'bubbly weekend' away trip (2026: Carcassonne; past: Bairrada, Penina, Sekt, Cava, Prosecco, Champagne).",
      hashCash: "€10 members / €20 non-members", // HC prices on home runs; away/ski events were free
      walkersWelcome: true, // evidenced by run #39 "…- Walkers" split
      foundedYear: 2009, // earliest documented 'bubbly weekend' (divahhh.webnode.page/events) — may predate; see PR caveat
      description: "Divahhh — a Brussels-based women's Hash House Harriers 'who prefer the finer things in life.' Roughly monthly trails around Brussels with a champagne-and-fizz theme, plus a long-running annual 'bubbly weekend' that travels across Europe (Carcassonne, Bairrada, Kaprun, and more).",
      latitude: 50.8503, longitude: 4.3517,
    },
    {
      kennelCode: "bmph3-be", shortName: "BMPH3", fullName: "Brussels Manneke Piss Hash House Harriers", region: "Brussels", country: "Belgium",
      website: "https://www.bmph3.com",
      logoUrl: "/kennel-logos/bmph3.jpg",
      facebookUrl: "https://www.facebook.com/groups/BMPH3",
      contactEmail: "bmph3.onon@gmail.com",
      scheduleDayOfWeek: "Sunday", scheduleTime: "3:00 PM", scheduleFrequency: "Weekly",
      // #3176: the trails are on Sundays; the calendar's Fridays are "Friday Night Drinks".
      scheduleRules: [{ rrule: "FREQ=WEEKLY;BYDAY=SU", confidence: "MEDIUM" }],
      scheduleNotes: "14:00 winter / 15:00 summer",
      foundedYear: 1980,
      description: "Brussels' weekly Sunday hash. Meets year-round at 14:00 (winter) or 15:00 (summer) for pre-laid trails in and around Brussels.",
      latitude: 50.85, longitude: 4.35,
    },
    {
      kennelCode: "bbmh3", shortName: "BBMH3", fullName: "Brussels Blue Moon Hash House Harriers", region: "Brussels", country: "Belgium",
      website: "https://sites.google.com/site/brusselsbluemoonh3",
      scheduleFrequency: "Monthly",
      description: "Brussels monthly running hash — the 'proper running arm' of BMPH3 with longer distances.",
      latitude: 50.85, longitude: 4.35,
    },
    {
      kennelCode: "bruh3", shortName: "BruH3", fullName: "Brussels Hash House Harriers", region: "Brussels", country: "Belgium",
      website: "http://www.bruh3.eu",
      scheduleDayOfWeek: "Saturday", scheduleTime: "3:00 PM", scheduleFrequency: "Weekly",
      foundedYear: 1980,
      logoUrl: "/kennel-logos/bruh3.jpg",
      description: "Brussels' original Saturday hash, running weekly at 15:00 from different locations in and around Brussels since 1980.",
      latitude: 50.85, longitude: 4.35,
    },

    // ── Louisiana: New Orleans ──
    {
      kennelCode: "noh3", shortName: "NOH3", fullName: "New Orleans Hash House Harriers", region: "New Orleans, LA",
      website: "https://www.noh3.com",
      facebookUrl: "https://www.facebook.com/groups/NewOrleansHash",
      contactEmail: "nolahash@gmail.com",
      contactName: "Lefty Loosey",
      logoUrl: "/kennel-logos/noh3.png",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Monday/Tuesday evenings at 6pm",
      hashCash: "$8",
      description: "New Orleans' original hash kennel. Weekly 3-5 mile trails through the city's streets, alleys, and parks. Home of the annual Red Dress Run.",
      latitude: 29.95, longitude: -90.07,
    },
    {
      kennelCode: "voodoo-h3", shortName: "Voodoo H3", fullName: "Voodoo Hash House Harriers", region: "New Orleans, LA",
      website: "https://www.voodoohash.com",
      logoUrl: "https://www.voodoohash.com/wp-content/uploads/2021/01/137578367_224746102522330_3582023749093073621_n.png",
      facebookUrl: "https://www.facebook.com/groups/95805992682",
      instagramHandle: "voodooh3",
      contactEmail: "voodoohash@gmail.com",
      scheduleDayOfWeek: "Thursday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      description: "New Orleans' Thursday evening hash. Rain or shine through the city and surrounding areas.",
      latitude: 29.95, longitude: -90.07,
    },

    // ── Tennessee: Memphis ──
    {
      kennelCode: "mh3-tn", shortName: "Memphis H3", fullName: "Memphis Hash House Harriers", region: "Memphis, TN",
      website: "https://memphish3.com",
      facebookUrl: "https://www.facebook.com/MemphisH3",
      logoUrl: "/kennel-logos/mh3-tn.png",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Saturday trails + Thursday drinking practice + monthly Moonlight trail",
      hashCash: "$5",
      foundedYear: 1982,
      founder: "Barnacle Bill & Flip Flop",
      description: "Memphis' primary hash kennel since 1982. Saturday afternoon trails, Thursday drinking practice, and first-Friday moonlight trails. Home of the annual Dead Elvis celebration (since 1993). Hotline: 901-818-9732 option 3.",
      latitude: 35.15, longitude: -90.05,
    },
    {
      kennelCode: "gynoh3", shortName: "GyNO H3", fullName: "Gyrls Night Out Hash House Harriettes", region: "Memphis, TN",
      instagramHandle: "gynoh3", facebookUrl: "https://www.facebook.com/MemphisH3", contactEmail: "MemphisH3@gmail.com",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "3rd Monday of each month. Plus 1st Thursday Harriette Happy Hour at 6:00 PM.",
      foundedYear: 2025,
      founder: "Wrap It Up",
      parentKennelCode: "mh3-tn",
      description: "Women-only kennel in Memphis, TN, supported by Memphis Hash House Harriers. Founded October 20, 2025. Monthly trail on 3rd Mondays at 6:00 PM, with a Harriette Happy Hour the 1st Thursday of each month.",
      latitude: 35.15, longitude: -90.05,
    },

    // ── Tennessee: Nashville ──
    {
      kennelCode: "bushwhackersh3", shortName: "Bushwhackers H3", fullName: "Bushwhackers Hash House Harriers", region: "Nashville, TN",
      website: "https://bushwhackersh3.com",
      scheduleDayOfWeek: "Wednesday", scheduleFrequency: "Biweekly",
      foundedYear: 2021,
      description: "Nashville's biweekly Wednesday evening hash. Founded 2021.",
      latitude: 36.16, longitude: -86.78,
    },
    {
      kennelCode: "mch3-tn", shortName: "Music City H3", fullName: "Music City Hash House Harriers", region: "Nashville, TN",
      website: "https://musiccityhash.com",
      logoUrl: "https://musiccityhash.com/wp-content/uploads/2024/11/cropped-OGLogoTran-1.png",
      // scheduleDayOfWeek/scheduleTime kept as fallback; scheduleRules is authoritative.
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "1st, 3rd & 5th Saturdays (usually 2 PM), plus full moons and specials. Annual DELIVERANCE campout the 3rd weekend in July.",
      // One rule per ordinal: parseRRule rejects a multi-ordinal BYDAY list.
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=1SA", startTime: "14:00", label: "1st Saturday", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=3SA", startTime: "14:00", label: "3rd Saturday", displayOrder: 1 },
        { rrule: "FREQ=MONTHLY;BYDAY=5SA", startTime: "14:00", label: "5th Saturday", displayOrder: 2 },
      ],
      hashCash: "$5", foundedYear: 1991,
      description: "Nashville's original hash, running since June 1991. Saturday-afternoon trails on the 1st, 3rd and 5th Saturdays, plus full moons and the annual Deliverance campout in July. Adults 21+ only.",
      latitude: 36.16, longitude: -86.78,
    },

    // ── Tennessee: Chattanooga ──
    {
      kennelCode: "choochooh3", shortName: "Choo-Choo H3", fullName: "Chattanooga Choo Choo Hash House Harriers",
      region: "Chattanooga, TN",
      website: "https://choochooh3.com",
      facebookUrl: "https://www.facebook.com/groups/choochooh3",
      instagramHandle: "choochooh3",
      contactEmail: "choochooh3@gmail.com",
      whatsappUrl: "https://chat.whatsapp.com/BBSj0oza0U10SN32O8SDFx",
      founder: "Ghost Rider", // #3347: choochooh3.com/mismanagement
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM",
      scheduleFrequency: "Monthly",
      scheduleNotes: "Second Saturday of the month at 2:00 PM (second Sundays through January 2027), plus a fourth-Tuesday Drinking Practice at 6:00 PM. Check the events page for the current trail.",
      // #3347: the site says "second Saturday of the month"; events moved there from 2027-02-13.
      scheduleRules: [{ rrule: "FREQ=MONTHLY;BYDAY=2SA", startTime: "14:00" }],
      hashCash: "Free",
      foundedYear: 2004, // #3347: Ghost Rider started it in 2004 (site + Half-Mind); relaunched 2024
      description: "The Scenic City's favorite drinking club with a running (and walking) problem.",
      logoUrl: "https://choochooh3.com/wp-content/uploads/2025/12/ChooChoo-H3.png",
      latitude: 35.05, longitude: -85.31,
    },

    // ── Missouri: Kansas City ──
    {
      kennelCode: "kch3", shortName: "KCH3", fullName: "Kansas City Hash House Harriers", region: "Kansas City, MO",
      founder: "Fast Chug (co-founder Chihuahua)", parentKennelCode: "sdh3",
      website: "https://kansascityh3.com",
      logoUrl: "https://kansascityh3.com/wp-content/uploads/2017/02/cropped-feet.jpg",
      facebookUrl: "https://www.facebook.com/KansasCityH3",
      hashCash: "$5",
      // Half-Mind listing #266; the kennel's own site states no year.
      foundedYear: 1986,
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Saturdays 2 PM (regular); Wednesdays 6 PM in summer; Full Moon hashes 6 PM in winter. Mature adults only.",
      description: "Kansas City's primary hash kennel. Trails in and around KC.",
      latitude: 39.10, longitude: -94.58,
    },
    {
      kennelCode: "pnh3", shortName: "PNH3", fullName: "Pearl Necklace Hash House Harriettes", region: "Kansas City, MO",
      website: "https://kansascityh3.com/pnh3/",
      // All sourced from kansascityh3.com/pnh3/ + HashRego "PNH3 (Est. 2016)":
      // logo is the PNH3-specific banner (og:image), FB group from page body,
      // "$10" confirmed three ways, "one Sunday a month at 10 a.m. (usually the
      // 4th Sunday)", contact pearlnh3@gmail.com (HashRego "Email MM"). (#2109)
      foundedYear: 2016,
      logoUrl: "https://kansascityh3.com/wp-content/uploads/2018/05/PNH3Banner.jpg",
      facebookUrl: "https://www.facebook.com/groups/kcpnh3",
      contactEmail: "pearlnh3@gmail.com",
      hashCash: "$10",
      scheduleDayOfWeek: "Sunday", scheduleTime: "10:00 AM", scheduleFrequency: "Monthly",
      description: "Kansas City's femme-only sister kennel of KCH3. Events appear on the KCH3 hareline.",
      latitude: 39.10, longitude: -94.58,
    },

    // ── Missouri: St. Louis ──
    {
      kennelCode: "bh4", shortName: "BH4", fullName: "Big Hump Hash House Harriers", region: "St. Louis, MO",
      website: "http://www.big-hump.com",
      logoUrl: "/kennel-logos/bh4.gif",
      contactEmail: "bh4hareraiser@big-hump.com",
      scheduleDayOfWeek: "Wednesday", scheduleFrequency: "Weekly",
      scheduleNotes: "Wednesdays weekly + 2nd & 4th Saturday of each month",
      foundedYear: 1999,
      description: "St. Louis' primary hash kennel since 1999. Weekly Wednesday + biweekly Saturday trails. ~1,990 runs and counting.",
      latitude: 38.63, longitude: -90.20,
      facebookUrl: "https://www.facebook.com/groups/BigHump",
    },
    {
      kennelCode: "stlh3", shortName: "STLH3", fullName: "St. Louis Hash House Harriers", region: "St. Louis, MO",
      website: "https://www.stlh3.com",
      logoUrl: "https://substackcdn.com/image/fetch/$s_!40rR!,f_auto,q_auto:good,fl_progressive:steep/https%3A%2F%2Fsubstack-post-media.s3.amazonaws.com%2Fpublic%2Fimages%2F15a0fce8-e997-43ff-a213-1dd9c50bc650%2Fapple-touch-icon-57x57.png",
      facebookUrl: "https://www.facebook.com/groups/1665303950422211",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Weekly",
      scheduleNotes: "3 PM winter, 5 PM summer",
      hashCash: "$5",
      foundedYear: 1983,
      description: "St. Louis' original hash kennel since 1983. Weekly Sunday trails, 3-7 miles. Seasonal time switching.",
      latitude: 38.63, longitude: -90.20,
    },

    // ── Kansas: Wichita ──
    {
      kennelCode: "tah3", shortName: "TAH3", fullName: "Tornado Alley Hash House Harriers", region: "Wichita, KS",
      website: "https://www.tah3.com",
      logoUrl: "https://www.tah3.com/uploads/8/6/6/9/86698234/published/pngwing-com.png?1659321440",
      facebookUrl: "https://facebook.com/TornadoAlleyHashHouseHarriers",
      contactEmail: "tornadoalleyhashers@gmail.com",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Wednesdays and Saturdays",
      foundedYear: 1997,
      description: "Wichita's hash kennel since 1997. Trail #2277+.",
      latitude: 37.69, longitude: -97.34,
    },

    // ── Kansas: Lawrence ──
    {
      kennelCode: "lh3-ks", shortName: "Larryville H3", fullName: "Larryville Hash House Harriers", region: "Lawrence, KS",
      website: "https://lh3.run/",
      facebookUrl: "https://www.facebook.com/LarryvilleH3",
      contactEmail: "larryvilleh3@gmail.com",
      scheduleDayOfWeek: "Thursday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Every Thursday 6:30pm year-round. Last Friday of month 6:30pm. 2nd Saturday of month 2:00pm during winter (per CST).",
      foundedYear: 2012,
      description: "Lawrence, Kansas' drinking club with a running problem. Weekly Thursday evening trails since 2012. Virgin-friendly, A-to-A hash.",
      latitude: 38.97, longitude: -95.24,
    },

    // ── Netherlands: Amsterdam ──
    {
      kennelCode: "ah3-nl", shortName: "AH3", fullName: "Amsterdam Hash House Harriers", region: "Amsterdam", country: "Netherlands", slug: "ah3-nl",
      website: "https://ah3.nl",
      facebookUrl: "https://www.facebook.com/groups/AmsterdamH3",
      logoUrl: "https://ah3.nl/wp-content/uploads/2022/03/cropped-Amsterdam-original-192x192.png",
      // ah3.nl/nextrun: "every first and third weekend of the Month, on the Saturday- or Sunday afternoon" (#3209).
      scheduleTime: "3:00 PM", scheduleFrequency: "Twice monthly",
      scheduleNotes: "First and third weekend of the month, on Saturday or Sunday afternoon.",
      scheduleRules: [
        { rrule: "CADENCE=BIWEEKLY;BYDAY=SA", startTime: "15:00", confidence: "LOW", displayOrder: 0 },
        { rrule: "CADENCE=BIWEEKLY;BYDAY=SU", startTime: "15:00", confidence: "LOW", displayOrder: 1 },
      ],
      hashCash: "€7.50",
      description: "Amsterdam's hash, running on the first and third weekend of each month (Saturday or Sunday afternoon, usually 15:00). Trails through parks, streets, and hidden gems, 6-10 km. Annual Canal Hash on boats through UNESCO canals.",
      latitude: 52.37, longitude: 4.90,
    },
    // FILTH H3 (Haarlem / Heemstede — greater-Amsterdam commuter belt) — HC batch
    { kennelCode: "filth-h3", shortName: "FILTH H3", fullName: "FILTH Hash House Harriers",
      region: "Amsterdam", country: "Netherlands", logoUrl: "/kennel-logos/filth-h3.png",
      scheduleFrequency: "Monthly", scheduleTime: "7:30 PM",
      scheduleNotes: "Monthly evening trail in the Haarlem / Heemstede area west of Amsterdam (day varies).",
      hashCash: "€7", description: "A monthly hash in the Haarlem / Heemstede area of the Netherlands.",
      latitude: 52.3593, longitude: 4.6059 },

    // ── Netherlands: The Hague ──
    {
      kennelCode: "hagueh3", shortName: "Hague H3", fullName: "The Hague Hash House Harriers", region: "The Hague", country: "Netherlands",
      foundedYear: 1982, founder: "MacDrunken", parentKennelCode: "ph3-my",
      website: "https://haguehash.nl",
      logoUrl: "https://haguehash.nl/wp-content/uploads/2023/05/HagueLogoGreen.png",
      contactEmail: "mismanagement@haguehash.nl",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Winter: Sunday 14:00, Summer: Wednesday 19:00",
      // Travel-prediction fix: previously dark (no rule). Seasonal swap per the note + independent
      // history (summer Wed / winter Sun).
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=WE", startTime: "19:00", label: "Summer", validFrom: "04-01", validUntil: "09-30", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SU", startTime: "14:00", label: "Winter", validFrom: "10-01", validUntil: "03-31", displayOrder: 1 },
      ],
      hashCash: "€7",
      description: "The Hague's weekly hash — Sundays at 14:00 in winter, Wednesdays at 19:00 in summer. Run fee includes beer and snacks.",
      latitude: 52.08, longitude: 4.30,
    },

    // ── Denmark: Copenhagen ──
    {
      kennelCode: "ch3-dk", shortName: "CH3", fullName: "Copenhagen Hash House Harriers", region: "Copenhagen", country: "Denmark",
      website: "https://ch3.dk",
      facebookUrl: "https://www.facebook.com/groups/500981696677688/",
      instagramHandle: "copenhagenh3",
      contactEmail: "misman@ch3.dk",
      hashCash: "50 DKK / run, 299 DKK / quarter (first run free)",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Monday evenings (Apr-Sep), Saturday afternoons (Oct-Mar)",
      // Seasonal (matches the note + 2yr history): summer Mondays (Apr–Sep), winter Saturdays (Oct–Mar).
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=MO", label: "Summer", validFrom: "04-01", validUntil: "09-30", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SA", label: "Winter", validFrom: "10-01", validUntil: "03-31", displayOrder: 1 },
      ],
      foundedYear: 1980,
      description: "Copenhagen's weekly hash — Monday evenings in summer, Saturday afternoons in winter. Runs from S-Tog stations around the city.",
      latitude: 55.68, longitude: 12.57,
    },
    {
      kennelCode: "ch4-dk", shortName: "CH4", fullName: "Copenhagen Howling Hash House Harriers", region: "Copenhagen", country: "Denmark",
      website: "https://ch4.dk",
      logoUrl: "https://ch4.dk/pix/ch4-black.gif",
      facebookUrl: "https://www.facebook.com/groups/500981696677688/",
      instagramHandle: "copenhagenh3",
      scheduleFrequency: "Monthly",
      scheduleNotes: "Friday closest to the full moon",
      foundedYear: 1995,
      // #3499: ch4.dk and ch4.dk/wtf; founder and parent: Half-Mind #989.
      contactEmail: "codpiece@ch4.dk",
      founder: "Pretty Boy",
      parentKennelCode: "ch3-dk",
      scheduleTime: "8:00 PM",
      description: "Copenhagen's full-moon hash: Friday evening pub crawls in the Copenhagen area.",
      latitude: 55.68, longitude: 12.57,
    },
    {
      kennelCode: "rdh3", shortName: "RDH3", fullName: "Rabid Danes Hash House Harriers", region: "Copenhagen", country: "Denmark",
      scheduleFrequency: "Monthly",
      scheduleNotes: "Sunday mornings, 15+ km",
      description: "Long-distance monthly Sunday hash from the Copenhagen area. 15+ km trails for those who want more.",
      latitude: 55.68, longitude: 12.57,
    },

    // ── Sweden: Stockholm ──
    {
      kennelCode: "suh3", shortName: "SUH3", fullName: "Stockholm Underground Hash House Harriers", region: "Stockholm", country: "Sweden",
      website: "https://www.hash.se",
      logoUrl: "https://hash.se/local/images/apple-touch-icon-sxh3.png",
      contactEmail: "gms@hash.se",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      foundedYear: 1994,
      description: "Stockholm's weekly Wednesday evening hash. 6-8 km trails with shorter walker option.",
      latitude: 59.33, longitude: 18.07,
    },
    {
      kennelCode: "sah3-se", shortName: "SAH3", fullName: "Stockholm Absolut Hash House Harriers", region: "Stockholm", country: "Sweden",
      website: "https://www.hash.se",
      contactEmail: "gms@hash.se",
      logoUrl: "https://www.hash.se/images/common/app-icon-round-100.png",
      scheduleDayOfWeek: "Saturday", scheduleTime: "3:00 PM", scheduleFrequency: "Biweekly",
      foundedYear: 1986,
      description: "Stockholm's biweekly Saturday afternoon hash — the original Stockholm kennel.",
      latitude: 59.33, longitude: 18.07,
    },

    // ── Wisconsin: Madison ──
    {
      kennelCode: "madisonh3", shortName: "Madison H3", fullName: "Madison Hash House Harriers", region: "Madison, WI",
      website: "https://madisonh3.com",
      logoUrl: "https://madisonh3.com/wp-content/uploads/2015/01/madisonh3.jpg",
      facebookUrl: "https://www.facebook.com/madisonHHH",
      contactEmail: "hare@madisonh3.com",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Weekly",
      scheduleNotes: "5 PM summer (DST), 3 PM winter",
      foundedYear: 1977,
      hashCash: "$5",
      description: "Madison's weekly Saturday hash since 1977. Run #2540+. Hash cash is $5.",
      latitude: 43.07, longitude: -89.40,
    },
    // ── Wisconsin: Milwaukee ──
    {
      kennelCode: "bch3", shortName: "BCH3", fullName: "Brew City Hash House Harriers", region: "Milwaukee, WI",
      website: "https://www.brewcityh3.com",
      facebookUrl: "https://www.facebook.com/groups/BrewCityH3/",
      scheduleDayOfWeek: "Thursday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      // Thursdays at 7 PM all year. The old "summer Thursday / winter Friday" split
      // was an artifact: Wix renders BCH3's headings in UTC, so a Thursday 7 PM
      // winter run read as "Friday 1 AM" (#2720).
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=TH", startTime: "19:00", displayOrder: 0 },
      ],
      hashCash: "$7-8",
      contactEmail: "Fido@BrewCityH3.com",
      logoUrl: "https://static.wixstatic.com/media/5b98c7_0b8ba7cdd4114a479765ea7e0d64d4ea~mv2.png/v1/fill/w_657,h_534,al_c/5b98c7_0b8ba7cdd4114a479765ea7e0d64d4ea~mv2.png",
      description: "Milwaukee's weekly Thursday evening hash.",
      latitude: 43.04, longitude: -87.91,
    },

    // ── Canada: Quebec — Montreal ──
    {
      kennelCode: "mh3-ca", shortName: "MH3", fullName: "Montreal Hash House Harriers", region: "Montreal, QC", country: "Canada",
      website: "https://www.mhhh.ca",
      contactEmail: "montrealhhh@gmail.com",
      scheduleDayOfWeek: "Sunday", scheduleTime: "1:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Sunday 1pm runs year-round, with occasional Saturday and weeknight trails.",
      hashCash: "$13",
      foundedYear: 1995,
      description: "The Montreal Hash House Harriers (MH3) has been running weekly Sunday trails since 1995. Casual, easy-going vibe; visitors and virgins always welcome. Occasional Saturday and weeknight runs throughout the year.",
      latitude: 45.50, longitude: -73.57,
    },

    // ── Canada: Ontario — Ottawa ──
    {
      kennelCode: "oh3-ca", shortName: "OH3", fullName: "Ottawa Hash House Harriers", region: "Ottawa, ON", country: "Canada",
      // oh3.info root is a dead redirect notice; the v1 site is the live home (#1834).
      website: "https://www.oh3.info/v1/home.xhtml",
      contactEmail: "oh3hareraiser@gmail.com",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:45 PM", scheduleFrequency: "Weekly",
      hashCash: "$5",
      description: "Ottawa's weekly Monday evening hash. Runs year-round in rain, snow, sun, or the dark of night.",
      latitude: 45.42, longitude: -75.70,
    },

    // ── Canada: Ontario — Toronto ──
    {
      kennelCode: "hogtownh3", shortName: "Hogtown H3", fullName: "Hogtown Hash House Harriers", region: "Toronto, ON", country: "Canada",
      founder: "Plunger",
      website: "https://www.hogtownh3.com",
      logoUrl: "/kennel-logos/hogtownh3.png",
      facebookUrl: "https://www.facebook.com/groups/236214779728465",
      instagramHandle: "hogtownhashes",
      contactEmail: "hogtownhashes@gmail.com",
      foundedYear: 1987,
      scheduleFrequency: "Biweekly",
      scheduleNotes: "Biweekly Saturday + TWAT Thursday + Hogans Friday. Walkers and non-drinkers welcome.",
      hashCash: "$10",
      description: "Toronto's hash kennel. Biweekly Saturday trails plus Thursday (TWAT) and Friday (Hogans) events.",
      latitude: 43.65, longitude: -79.38,
    },

    // ── Canada: Alberta — Calgary ──
    {
      kennelCode: "ch3-ab", shortName: "Calgary H3", fullName: "Calgary Hash House Harriers", region: "Calgary, AB", country: "Canada",
      website: "https://home.onon.org",
      logoUrl: "/kennel-logos/ch3-ab.png",
      facebookUrl: "https://www.facebook.com/groups/CalgaryHHH",
      instagramHandle: "calgary.hhh",
      contactEmail: "calgaryH3@gmail.com",
      hashCash: "$5",
      scheduleDayOfWeek: "Monday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      foundedYear: 1983,
      description: "Canada's oldest hash. Weekly Monday evening trails in Calgary since 1983.",
      latitude: 51.04, longitude: -114.07,
    },

    // ── Canada: British Columbia — Victoria (3 kennels, vh3.ca) ──
    {
      kennelCode: "vh3", shortName: "VH3", fullName: "Victoria Hash House Harriers", region: "Victoria, BC", country: "Canada",
      website: "https://vh3.ca",
      logoUrl: "/kennel-logos/vh3.webp",
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:30 PM", scheduleFrequency: "Biweekly",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", startTime: "14:30", anchorDate: "2026-01-17", label: "Primary" },
      ],
      hashCash: "$10 CAD (first timers free)",
      foundedYear: 1990,
      facebookUrl: "https://www.facebook.com/groups/VictoriaH3/",
      contactEmail: "contactusvh3@atomicmail.io",
      dogFriendly: true, walkersWelcome: true,
      description:
        "Victoria BC's hash — \"a drinking club with a running (or walking) problem.\" " +
        "Bi-weekly Saturday trails since ~1990, all fitness levels and ages welcome, " +
        "dog-friendly, drinks and snacks included.",
      latitude: 48.43, longitude: -123.37,
    },
    {
      kennelCode: "dsmh3", shortName: "DSMH3", fullName: "Dark Side of the Moon Hash House Harriers", region: "Victoria, BC", country: "Canada",
      website: "https://vh3.ca",
      logoUrl: "/kennel-logos/dsmh3.jpg",
      facebookUrl: "https://www.facebook.com/groups/VictoriaH3/",
      foundedYear: 1994,
      scheduleDayOfWeek: "Friday", scheduleTime: "7:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Monthly Friday near the new moon.",
      hashCash: "$7 CAD",
      parentKennelCode: "vh3",
      walkersWelcome: true,
      description: "Victoria's monthly new-moon night hash — Friday trails under the dark side of the moon.",
      latitude: 48.43, longitude: -123.37,
    },
    {
      kennelCode: "vk9h3", shortName: "Victoria K9 H3", fullName: "Victoria K9 Hash House Harriers", region: "Victoria, BC", country: "Canada",
      website: "https://vh3.ca",
      logoUrl: "/kennel-logos/vk9h3.png",
      scheduleFrequency: "Irregular",
      scheduleNotes: "Runs on BC / Canadian statutory holidays (weekday varies), 2:30 PM.",
      hashCash: "$5 CAD (dogs free)",
      parentKennelCode: "vh3",
      dogFriendly: true, walkersWelcome: true,
      description: "Victoria's dog-friendly hash — trails with the hounds on statutory holidays.",
      latitude: 48.43, longitude: -123.37,
    },

    // ── Canada: Alberta — Edmonton (9 kennels) ──
    {
      kennelCode: "eh3-ab", shortName: "EH3", fullName: "Edmonton Hash House Harriers", region: "Edmonton, AB", country: "Canada",
      facebookUrl: "https://www.facebook.com/groups/1868795496725512/", contactEmail: "edmontoneh3@gmail.com", founder: "Splash N Dash (co-founder Love Canal)",
      website: "https://www.eh3.org",
      logoUrl: "https://www.eh3.org/wp-content/uploads/2017/08/EH3_icon.jpg",
      hashCash: "$5",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Monday 6:30pm (Apr-Sep), Saturday 2:00pm (Oct-Mar)",
      foundedYear: 1991,
      description: "Edmonton's flagship hash. Seasonal schedule: Monday evenings in summer, Saturday afternoons in winter.",
      latitude: 53.55, longitude: -113.49,
    },
    {
      kennelCode: "osh3-ab", shortName: "OSH3", fullName: "Old Strathcona Hash House Harriers", region: "Edmonton, AB", country: "Canada",
      website: "https://www.eh3.org/osh3/",
      logoUrl: "/kennel-logos/osh3-ab.jpg",
      contactEmail: "marg.golberg@gmail.com",
      hashCash: "Free (no run fee)",
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:00 PM", scheduleFrequency: "Monthly",
      foundedYear: 1994,
      description: "Monthly Sunday afternoon hash in the Edmonton area.",
      latitude: 53.52, longitude: -113.50,
    },
    {
      kennelCode: "efmh3", shortName: "EFMH3", fullName: "Edmonton Full Moon Hash House Harriers", region: "Edmonton, AB", country: "Canada",
      website: "https://www.eh3.org/efmh3/",
      logoUrl: "/kennel-logos/efmh3.gif", // #3489: first image on eh3.org/efmh3
      scheduleDayOfWeek: "Friday", scheduleFrequency: "Monthly",
      scheduleNotes: "Friday closest to full moon",
      foundedYear: 1993,
      // #3489: founder, parent and fee: Half-Mind #1233; time, sporadic runs, hare contact: eh3.org/efmh3.
      founder: "Meatless (co-founder Splash & Dash)",
      parentKennelCode: "eh3-ab",
      hashCash: "Free (pay as you go)",
      hareRaiser: "Dr. Diddle",
      scheduleTime: "7:00 PM",
      description: "Edmonton's full-moon hash, on the Friday closest to the full moon at 7pm. Runs are sporadic: one only happens when a hare steps up. Also runs during eclipses.",
      latitude: 53.55, longitude: -113.49,
    },
    {
      kennelCode: "bash-eh3", shortName: "BASH", fullName: "Edmonton Bicycle Hash House Harriers", region: "Edmonton, AB", country: "Canada",
      website: "https://www.eh3.org/bash/",
      logoUrl: "https://www.eh3.org/wp-content/uploads/2017/06/Edm_bash-full.jpg", // eh3.org/hashes (#3416)
      facebookUrl: "https://www.facebook.com/groups/2417491059", // eh3.org/bash-fbash
      founder: "Kraft Dinner", // Half-Mind #1232; parent Intreadable Walking Hash is not in HashTracks
      scheduleDayOfWeek: "Tuesday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Summer only (approx May-Oct)",
      foundedYear: 1999, // Half-Mind #1232 (#3417)
      description: "Edmonton's bicycle hash. Tuesday evenings in summer. Started in 1999, after an earlier Edmonton Bicycle H3 that ran from 1993 to about 1997.",
      latitude: 53.55, longitude: -113.49,
    },
    {
      kennelCode: "snash-eh3", shortName: "SNASH", fullName: "Edmonton Snowshoe & Fat Bike Hash House Harriers", region: "Edmonton, AB", country: "Canada",
      website: "https://www.eh3.org/snash/",
      facebookUrl: "https://www.facebook.com/groups/2417491059", // the "EH3 Bash and Snash Group" (#3426)
      // eh3.org/hashes: first snowshoe hash Tue 13 Nov 2012, founded by "Pitstop", no fee (#3426).
      foundedYear: 2012, founder: "Pitstop", hashCash: "Free", parentKennelCode: "eh3-ab",
      logoUrl: "https://www.eh3.org/wp-content/uploads/2017/06/Edmonton-SNASH.jpg",
      scheduleDayOfWeek: "Tuesday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Winter only (approx Nov-Apr)",
      description: "Edmonton's winter hash — snowshoe and fat bike. Tuesday evenings.",
      latitude: 53.55, longitude: -113.49,
    },
    {
      kennelCode: "divah3-eh3", shortName: "DivaH3", fullName: "Diva Hash House Harriers", region: "Edmonton, AB", country: "Canada",
      website: "https://www.eh3.org/divah3/",
      logoUrl: "https://www.eh3.org/wp-content/uploads/2017/06/divalogo.jpg",
      contactEmail: "al.klassen@outlook.com",
      scheduleFrequency: "Irregular",
      scheduleNotes: "Friday the 13th + whenever",
      hashCash: "$5 run fee (virgins free); $2 extra beverages; $10 ON-ON beer fee",
      description: "Edmonton women-only hash. Friday the 13th events and whenever they feel like it.",
      latitude: 53.55, longitude: -113.49,
    },
    {
      kennelCode: "rash-eh3", shortName: "RASH", fullName: "Edmonton Road Bike Hash House Harriers", region: "Edmonton, AB", country: "Canada",
      website: "https://www.eh3.org/rash/",
      scheduleDayOfWeek: "Sunday", scheduleTime: "1:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Seasonal — Sundays at 1pm",
      description: "Edmonton's road bike hash. Sundays at 1pm (seasonal).",
      latitude: 53.55, longitude: -113.49,
    },
    {
      kennelCode: "saintlyh3", shortName: "SaintlyH3", fullName: "Saintly Hash House Harriers", region: "Edmonton, AB", country: "Canada",
      facebookUrl: "https://www.facebook.com/groups/444202485756219",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:30 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Every other Wednesday. Dates and start locations are posted in the Facebook group.",
      foundedYear: 2015,
      description: "Walking hash in St. Albert, AB. Every other Wednesday at 6:30pm.",
      latitude: 53.63, longitude: -113.63,
    },
    {
      kennelCode: "tth3-ab", shortName: "TTH3", fullName: "True Trail Hash House Harriers", region: "Edmonton, AB", country: "Canada",
      website: "https://truetrailh3.com",
      facebookUrl: "https://www.facebook.com/groups/TrueTrailH3",
      contactEmail: "truetrailh3@gmail.com", // e-transfer address per the hareline
      paymentLink: "https://www.paypal.me/truetrailh3",
      logoUrl: "/kennel-logos/tth3-ab.jpg", // self-hosted from truetrailh3.com (logobetterborder-1024x1024.jpg)
      foundedYear: 2019, // truetrailh3.com/about: "kicked off the Kennel with Sexy Earth Day in April of 2019"
      scheduleDayOfWeek: "Thursday", scheduleTime: "6:30 PM", scheduleFrequency: "Biweekly",
      hashCash: "$8",
      description: "Edmonton's biweekly Thursday hash. Pack gathers 6:30, hare off 6:45, on out 7:00.",
      latitude: 53.55, longitude: -113.49,
    },

    // ── Norway: Oslo ──
    {
      kennelCode: "oh3-no", shortName: "OH3", fullName: "Oslo Hash House Harriers", region: "Oslo", country: "Norway",
      website: "https://www.oh3.no",
      foundedYear: 1989, founder: "Ahluetta and His Excellency",
      logoUrl: "https://www.oh3.no/local/images/oh3/oh3-logo-2024-troll-color-d.png",
      contactEmail: "onsec@oh3.no",
      hashCash: "kr. 40 (without food) / kr. 70 (with food)",
      gm: "Kaya Kwanga", hareRaiser: "Buzz Lightyear",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Monday (summer) 18:30; Saturday (winter) 14:30",
      // From the iCal history: Mondays Apr 6 – Sep 28, Saturdays Oct – Mar, plus a 12:00 run on
      // the last Wednesday of every month (backtest 57% → 95%). Was a single all-year Monday rule.
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=MO", startTime: "18:30", confidence: "MEDIUM", label: "Summer", validFrom: "04-01", validUntil: "09-30", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SA", startTime: "14:30", confidence: "MEDIUM", label: "Winter", validFrom: "10-01", validUntil: "03-31", displayOrder: 1 },
        { rrule: "FREQ=MONTHLY;BYDAY=-1WE", startTime: "12:00", confidence: "MEDIUM", label: "Last-Wednesday lunch run", displayOrder: 2 },
      ],
      description: "Oslo's weekly Monday evening hash. Run #1992+.",
      latitude: 59.91, longitude: 10.75,
    },

    // ── New Mexico: Albuquerque ──
    {
      kennelCode: "abqh3", shortName: "ABQ H3", fullName: "Albuquerque Hash House Harriers", region: "Albuquerque, NM",
      website: "https://www.abqh3.com",
      facebookUrl: "https://www.facebook.com/groups/abqhhh",
      contactEmail: "abqh3misman@gmail.com",
      // Google Sites og:image from abqh3.com.
      logoUrl: "https://lh3.googleusercontent.com/sitesv/APaQ0SSjKwv9mC3ob6B7mYIrUIwvBcfgbcTnjs2H_OULVsQODFJgoy1zQ5v5bVZenvwBALsnG59DLUcK2T6oZKIHxoN-xssA0NATeoZF4OALdhbuVlBYZKoDkzP8-l4LgjOmm8-2uh3tde4vdSTBFJvnyEJ2bdWhntJZXs3evluFi3cw-tsBOqLKEnYT=w16383",
      scheduleDayOfWeek: "Saturday",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Saturdays at 2pm (1pm in winter). Tuesdays at 6pm year-round (CLiT). Full Moon trails on Wednesdays March-October at 6pm.",
      description: "Albuquerque's hash kennel. Saturday trails + Tuesday CLiT + monthly Full Moon Wednesdays.",
      latitude: 35.08, longitude: -106.65,
      foundedYear: 1983,
      founder: "Vegemite (co-founder Penile Anchor)",
    },

    // ── Alabama ──
    {
      kennelCode: "mrh3", shortName: "Mutha Rucker H3", fullName: "Mutha Rucker Hash House Harriers", region: "Enterprise, AL",
      website: "https://mutharuckerh3.org",
      contactEmail: "buttler@mutharuckerh3.org",
      scheduleDayOfWeek: "Saturday",
      scheduleFrequency: "Biweekly",
      scheduleNotes: "Approximately 2 Saturday afternoons per month, plus a full-moon nighttime hash",
      hashCash: "$5", foundedYear: 2010,
      logoUrl: "/kennel-logos/mrh3.png",
      description: "Wiregrass-area hash based out of Enterprise, AL serving the Fort Rucker / southeast Alabama community.",
      latitude: 31.32, longitude: -85.86,
    },
    {
      kennelCode: "gch3", shortName: "Gulf Coast H3", fullName: "Gulf Coast Hash House Harriers", region: "Mobile, AL",
      founder: "P.M. Wes",
      website: "https://gch3.com",
      facebookUrl: "https://www.facebook.com/GulfCoastHashHouseHarriers/",
      scheduleDayOfWeek: "Saturday",
      scheduleFrequency: "Monthly",
      scheduleNotes: "Approximately monthly, typically the 3rd Saturday",
      hashCash: "$6", foundedYear: 1990,
      description: "Mobile, Alabama's hash kennel — monthly Saturday trails along the Gulf Coast.",
      latitude: 30.69, longitude: -88.04,
      logoUrl: "/kennel-logos/gch3.jpg",
    },
    {
      kennelCode: "wsh3", shortName: "Wandering Soul H3", fullName: "Wandering Soul Hash House Harriers", region: "Birmingham, AL",
      scheduleFrequency: "Annually",
      scheduleNotes: "Annual hash campout (SOEX) held each June. No regular weekly trail schedule.",
      contactEmail: "wileyzachary2@gmail.com", // #2633: organizer-tied, rotates yearly (2025 SOEX contact) — lower confidence
      description: "Birmingham, Alabama hash kennel. Best known for hosting the annual SOEX (Southern Excursion) hash campout.",
      latitude: 33.52, longitude: -86.81,
    },

    // ── Maine: Portland ──
    {
      kennelCode: "pormeh3", shortName: "PorMEH3", fullName: "Portland Maine Hash House Harriers",
      facebookUrl: "https://www.facebook.com/groups/PorMeH3/",
      region: "Portland, ME",
      // scheduleTime "5:30 PM" is the modal regular-hash DTSTART (special-event
      // times vary). hashCash "$5" is the base value across event DESCRIPTIONs
      // (theme/special events run higher). foundedYear left NULL — the iCal only
      // enumerates events from 2025; an inferred ~2009 founding is too speculative
      // to store without a kennel-historian confirmation. (#2111)
      scheduleDayOfWeek: "Saturday",
      scheduleTime: "5:30 PM",
      hashCash: "$5",
      scheduleFrequency: "Biweekly",
      scheduleNotes: "Saturday trails — usually around noon, sometimes later. Check the calendar, show up thirsty.",
      description: "Portland, Maine's flagship hash. Beer, trail, and a whole lot of bad decisions along the rocky coast.",
      latitude: 43.66, longitude: -70.26,
    },
    {
      kennelCode: "knightvillian", shortName: "Knightvillian", fullName: "Knightvillian Hash House Harriers",
      facebookUrl: "https://www.facebook.com/groups/PorMeH3/",
      logoUrl: "/kennel-logos/knightvillian.jpg",
      region: "Portland, ME",
      foundedYear: 2016, founder: "Mouth Finger Dick", parentKennelCode: "pormeh3", hashCash: "$5",
      scheduleDayOfWeek: "Thursday",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Thursdays at 6:30 PM. Rain, shine, or nor'easter.",
      description: "Portland's weekly Thursday-night hash out of the Knightville neighborhood in South Portland. If the night's long enough and the beer's cold enough, the name starts looking like 'Knightvillain' — and nobody's arguing.",
      latitude: 43.64, longitude: -70.24,
    },

    // ── Indiana ──
    {
      kennelCode: "bfh3", shortName: "Blooming Fools H3", fullName: "Blooming Fools Hash House Harriers",
      region: "Bloomington, IN",
      website: "https://bfh3.com",
      facebookUrl: "https://www.facebook.com/groups/bloomingfools/",
      discordUrl: "https://discord.gg/29rdpY9c7F",
      contactEmail: "info@bfh3.com",
      scheduleDayOfWeek: "Saturday",
      scheduleFrequency: "Biweekly",
      scheduleNotes: "Every other Saturday at 4 PM in summer / 3 PM in winter, plus full moon evenings at 7 PM. First hash is free; $7 after (or $20 for 3).",
      hashCash: "$7 per hash (or $20 for 3); first hash free",
      foundedYear: 1997,
      description: "Bloomington, Indiana's walker-and-runner friendly kennel. 2-to-5 mile trails with beer at the end. Adults 21+ only.",
      logoUrl: "https://bfh3.com/bfh3-logo.svg",
      latitude: 39.17, longitude: -86.53,
    },
    {
      kennelCode: "indyh3", shortName: "IndyScent H3", fullName: "IndyScent Hash House Harriers",
      parentKennelCode: "ochhh",
      region: "Indianapolis, IN",
      hashCash: "$6", contactEmail: "mom@indyhhh.com", founder: "Trojan Whore",
      website: "https://indyhhh.com",
      logoUrl: "https://indyhhh.com/2_0/wp-content/uploads/2015/08/Indyscentfoot.png",
      facebookUrl: "https://www.facebook.com/groups/123463087681602/",
      twitterHandle: "indyhhh",
      foundedYear: 1999,
      scheduleFrequency: "Multiple",
      scheduleNotes: "1st Wednesday 7 PM, 2nd Friday 7 PM, 4th Saturday 3 PM. Watch the Upcumming Hashes page for the current trail.",
      description: "Indianapolis' main hash kennel. Multiple trails a month across the city, plus the annual IndyScent Camp Out.",
      latitude: 39.77, longitude: -86.15,
    },
    {
      kennelCode: "thicch3", shortName: "THICC H3", fullName: "THICC Hash House Harriers",
      region: "Indianapolis, IN",
      scheduleDayOfWeek: "Tuesday",
      scheduleFrequency: "Monthly",
      scheduleNotes: "3rd Tuesday at 7 PM. Monthly full-moon-adjacent trails, often co-listed on the IndyScent Upcumming Hashes page.",
      description: "Indianapolis' cheeky monthly hash. Shares the Indy scene's late-night energy and occasionally crosses trails with IndyScent.",
      latitude: 39.77, longitude: -86.15,
    },

    // ── West Virginia: Morgantown ──
    {
      kennelCode: "mh3-wv", shortName: "Morgantown H3", fullName: "Morgantown Hash House Harriers",
      region: "Morgantown, WV",
      website: "https://morgantownh3.wordpress.com",
      hashCash: "$5 USD",
      scheduleDayOfWeek: "Saturday / Sunday",
      scheduleFrequency: "Biweekly",
      scheduleNotes: "Weekend trails on Saturday or Sunday (day varies week to week), plus weeknight full-moon and themed runs. Watch the calendar for what's next.",
      description: "Mountaineer country's main hash. Trails run year-round through Morgantown, the New River Gorge, and any patch of West Virginia woods that needs a beer-soaked visit.",
      latitude: 39.63, longitude: -79.96,
    },

    // ── Arkansas: Little Rock ──
    {
      kennelCode: "lrh3", shortName: "Little Rock H3", fullName: "Little Rock Hash House Harriers",
      region: "Little Rock, AR",
      website: "https://lrhash.com",
      facebookUrl: "https://www.facebook.com/littlerockhashhouseharriers",
      contactEmail: "info@lrhash.com",
      scheduleDayOfWeek: "Sunday",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Sunday afternoons around 3–4 PM and weekly Wednesday evenings at 7 PM. Trail locations are posted on Facebook the day of each run — or call the hotline 501-666-HASH at noon on Sundays.",
      foundedYear: 1974,
      description: "One of the oldest hashes in the United States — the 3rd US kennel, founded August 1974 by 'Hazardous Waste' out of the Seoul H3 lineage. Still running twice a week, every week, 50+ years later.",
      latitude: 34.75, longitude: -92.29,
    },

    // ── Guam ──
    {
      // Bare "ah3" = Austin H3; ah3-hi/-nl/-au/-nz taken → GU suffix. Bare "AH3" alias omitted.
      kennelCode: "ah3-gu",
      slug: "agana-h3",
      shortName: "Agana H3",
      fullName: "Agana Hash House Harriers",
      region: "Guam",
      country: "Guam",
      website: "https://www.guamhash.com",
      logoUrl: "/kennel-logos/ah3-gu.png", // self-hosted Wix og:image (resized to 512px); magic bytes confirmed PNG
      foundedYear: 1981, // guamhash.com: "Since its founding in 1981 … the original Guam hash and Mother Hash of Micronesia"
      hashCash: "$10", // current home-page block ("$10 for beer & snacks, $1 for gloves"); an older duplicated block still says $8
      dogFriendly: false, // "Do NOT bring: Kids, dogs, or kids"
      // walkersWelcome: unstated (A-to-B jungle "live" trails).
      scheduleDayOfWeek: "Saturday",
      scheduleTime: "4:00 PM", // 12-hour Kennel.scheduleTime: "3:45pm SHOW, Map is posted @ 4:00pm"
      scheduleFrequency: "Weekly",
      scheduleNotes: "Show at 3:45 PM; the trail map is posted at 4:00 PM.",
      contactEmail: "guamhash@gmail.com", // homepage WHEN/WHERE "Email:" block — the kennel's general address
      description:
        "The original Guam hash and Mother Hash of Micronesia, founded 1981 — Guam's Worst Drinking Club, drinkers with a running problem. A-to-B 'live' trails through jungle, swamp, mountain, river and coastline every Saturday.",
      latitude: 13.4732, // PDN building meeting point, Hagåtña
      longitude: 144.7528,
    },

    // ── Singapore ──
    {
      kennelCode: "hhhs", shortName: "HHHS", fullName: "Hash House Harriers Singapore",
      region: "Singapore", country: "Singapore",
      website: "https://www.hhhs.org.sg",
      logoUrl: "https://static.wixstatic.com/media/e9a490_7d00ccf591844caa9e003aa937ca438b~mv2.png",
      scheduleDayOfWeek: "Monday",
      scheduleFrequency: "Weekly",
      scheduleTime: "6:00 PM",
      scheduleNotes: "Weekly Monday evenings at 6 PM, men only. Hareline with run number, hares, and location is published on the HHHS website.",
      foundedYear: 1962,
      description: "The 'Father Hash' of Singapore — founded in 1962, the second hash kennel in the world after Mother Hash in Kuala Lumpur (1938). Men-only chapter that has spawned generations of Singapore hashes. Still meeting weekly more than 60 years later.",
      latitude: 1.31, longitude: 103.83,
    },
    {
      kennelCode: "sgharriets", shortName: "SG Harriets", fullName: "Singapore Hash House Harriets",
      region: "Singapore", country: "Singapore",
      logoUrl: "https://www.singaporeharriets.com/wp-content/uploads/2026/05/Harriets-Logo-without-background.png",
      facebookUrl: "https://www.facebook.com/groups/49667691372/",
      scheduleDayOfWeek: "Wednesday",
      scheduleFrequency: "Weekly",
      scheduleTime: "6:00 PM",
      scheduleNotes: "Weekly Wednesday evenings at 6 PM. Women's hash with men welcomed. Trail locations posted in the public Facebook group the day of each run.",
      foundedYear: 1973,
      description: "Singapore's women's hash, founded in 1973. The longest-running Harriets chapter in Asia and one of the oldest mixed-welcome women's hashes in the world. Active 374-member public Facebook group, weekly Wednesdays year-round.",
      latitude: 1.35, longitude: 103.82,
    },
    {
      kennelCode: "lch3", shortName: "Lion City H3", fullName: "Lion City Hash House Harriers",
      region: "Singapore", country: "Singapore",
      website: "https://lioncityhhh.com",
      logoUrl: "/kennel-logos/lch3.jpg",
      facebookUrl: "https://www.facebook.com/groups/lioncityhash/",
      contactEmail: "lch3.sec@gmail.com",
      scheduleDayOfWeek: "Friday",
      scheduleFrequency: "Weekly",
      scheduleTime: "6:00 PM",
      scheduleNotes: "Weekly Friday evenings at 6 PM, mixed.",
      foundedYear: 1982,
      hashCash: "$15 ladies / $20 men",
      description: "Singapore's Friday hash, running every Friday since 1982. Mixed kennel that runs 50+ weeks a year, with weekly trail announcements on lioncityhhh.com — including hare, run location, nearest MRT, bus routes, and the on-on venue. Hash cash is $15 for ladies, $20 for men.",
      latitude: 1.3, longitude: 103.83,
    },
    {
      kennelCode: "kampong-h3", shortName: "Kampong H3", fullName: "Kampong Hash House Harriers",
      region: "Singapore", country: "Singapore",
      website: "https://kampong.hash.org.sg",
      logoUrl: "https://kampong.hash.org.sg/khhhlogo.jpg",
      facebookUrl: "https://www.facebook.com/groups/96654980525/",
      hashCash: "S$20",
      foundedYear: 1999,
      scheduleDayOfWeek: "Saturday",
      scheduleFrequency: "Monthly",
      scheduleTime: "5:30 PM",
      scheduleNotes: "Once a month — typically the 3rd Saturday at 5:30 PM. Mixed kennel, 18+. Hash cash S$20. Next run details posted on the website front page.",
      description: "Singapore's monthly mixed hash. Smaller, more relaxed pace than the weekly chapters — one Saturday a month with a hash dinner often built around it.",
      latitude: 1.36, longitude: 103.85,
    },
    {
      kennelCode: "sh3-sg", shortName: "Singapore Sunday H3", fullName: "Singapore Sunday Hash House Harriers",
      region: "Singapore", country: "Singapore",
      website: "https://sundayhash.com",
      logoUrl: "https://www.sundayhash.com/wp-content/uploads/2019/08/cropped-S2H3-Logo-New-1-e1565763457227-1.png",
      facebookUrl: "https://www.facebook.com/groups/singaporesundayhash/",
      scheduleDayOfWeek: "Sunday",
      scheduleFrequency: "Biweekly",
      scheduleTime: "5:00 PM",
      scheduleNotes: "Alternate Sundays at 5 PM, mixed. Founded February 1994. Trail registration and details posted on hashruns.org.",
      foundedYear: 1994,
      description: "Singapore's alternate-Sunday mixed hash, running since February 1994. The newest of Singapore's foot-hash chapters.",
      latitude: 1.3, longitude: 103.83,
    },
    {
      kennelCode: "seletar-h3", shortName: "Seletar H3", fullName: "Seletar Hash House Harriers",
      region: "Singapore", country: "Singapore",
      website: "https://seletar.hash.org.sg",
      scheduleDayOfWeek: "Tuesday",
      scheduleFrequency: "Weekly",
      scheduleTime: "6:00 PM",
      scheduleNotes: "Weekly Tuesday evenings at 6 PM, men only. Run details (number, hares, run site, GPS) come from the SH3 PWA at sh3app.hash.org.sg.",
      foundedYear: 1980,
      description: "Singapore's Tuesday hash since June 1980 — 45+ years and 2,300+ trails of weekly men-only running. Run sites stretch across the island and beyond, all catalogued in the kennel's PWA hareline.",
      latitude: 1.4, longitude: 103.87,
    },
    {
      kennelCode: "hhhorrors", shortName: "Hash House Horrors", fullName: "Singapore Hash House Horrors",
      region: "Singapore", country: "Singapore",
      instagramHandle: "hashhousehorrors", contactEmail: "hhhorrors@gmail.com",
      website: "https://hashhousehorrors.com",
      logoUrl: "https://hashhousehorrors.com/wp-content/uploads/2014/10/hashlogo.png",
      facebookUrl: "https://www.facebook.com/groups/688904981144056/",
      scheduleDayOfWeek: "Sunday",
      scheduleFrequency: "Biweekly",
      scheduleTime: "4:30 PM",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SU", anchorDate: "2026-05-31", startTime: "16:30" }],
      scheduleNotes: "Alternate Sundays at 4:30 PM. The kids' hash — families run together with the children leading the pack. Schedule maintained on the hareline page at hashhousehorrors.com/hareline-2/.",
      foundedYear: 1993,
      description: "Singapore's children's hash. Families bring their kids out to chase flour around Singapore parks and forests every other Sunday afternoon. Founded in the early 1990s; celebrated its 1000th hash on September 21, 2025.",
      latitude: 1.32, longitude: 103.81,
    },

    // ===== MALAYSIA (Phase 1 — KL + Penang founder pack) =====
    // Malaysia is the birthplace of hashing. Mother Hash (1938) is the first
    // hash kennel in the world — 24 years older than HHHS (Singapore, 1962).
    {
      kennelCode: "motherh3", shortName: "Mother Hash", fullName: "Kuala Lumpur Hash House Harriers",
      region: "Kuala Lumpur, MY", country: "Malaysia",
      website: "https://www.motherhash.org",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Monday 6pm. Male-only hash, male guests welcome. Continuous weekly runs since 30 November 1938 (the very first hash kennel in the world).",
      foundedYear: 1938,
      hashCash: "RM 50 (RM 80 gazetted runs)",
      logoUrl: "/kennel-logos/motherh3.png",
      description: "The first hash kennel in the world. Founded 30 November 1938 in Kuala Lumpur by Cecil Lee, A.S. Gispert, 'Horse' Thomson, and 'Torch' Bennett at the Royal Selangor Club. Every other hash kennel on earth is descended from Mother Hash. Now on Run #4250+. Male-only chapter, male guests welcome.",
      latitude: 3.139, longitude: 101.687,
    },
    {
      kennelCode: "ph3-my", shortName: "PH3", fullName: "Petaling Hash House Harriers",
      region: "Kuala Lumpur, MY", country: "Malaysia",
      website: "https://ph3.org",
      // logoUrl intentionally left NULL (#2086): the only image asset on ph3.org is
      // a 16x16 favicon.ico (verified 2026-06-11) — too low-res to render as a card
      // logo, same call as Philly #2097. The navbar is text-only ("Petaling HHH").
      scheduleDayOfWeek: "Saturday", scheduleTime: "4:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Saturday afternoon hash. Klang Valley's largest Saturday hash with 200+ active members. Hareline at ph3.org/index.php?r=site/hareline.",
      foundedYear: 1977,
      description: "Founded 5 March 1977 in Petaling Jaya, PH3 is the largest Saturday hash in the Klang Valley with 200+ active members and 2,480+ runs since founding. Mixed kennel — everyone welcome.",
      latitude: 3.107, longitude: 101.606,
    },
    {
      kennelCode: "klfmh3", shortName: "KL Full Moon", fullName: "KL Full Moon Hash House Harriers",
      region: "Kuala Lumpur, MY", country: "Malaysia",
      website: "https://klfullmoonhash.com",
      logoUrl: "https://klfullmoonhash.com/klfm_images/icon-klfm.png",
      founder: "Titanic",
      scheduleDayOfWeek: "Sunday", scheduleTime: "6:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Runs once per lunar month on the Sunday closest to the full moon. Hareline at klfullmoonhash.com/index.php?r=site/hareline.",
      foundedYear: 1992,
      description: "Founded 11 September 1992 in Kuala Lumpur by 'Titanic'. A monthly full-moon hash — runs are scheduled on the Sunday closest to the full moon rather than a fixed weekday. Approximately 144 runs since founding.",
      latitude: 3.139, longitude: 101.687,
    },
    {
      kennelCode: "kljhhh", shortName: "KLJ H3", fullName: "KL Junior Hash House Harriers",
      region: "Kuala Lumpur, MY", country: "Malaysia",
      facebookUrl: "https://facebook.com/kljhhh", instagramHandle: "kljuniorhash", hashCash: "RM10 per guest child", contactEmail: "onsec.kljhhh@gmail.com", mailingListUrl: "https://KLJHHH.us12.list-manage.com/subscribe?u=32d99278630c2a9569858ab8c&id=e2d3c6bdc6",
      website: "https://www.kljhhh.org",
      logoUrl: "https://kljhhh.org/wp/wp-content/uploads/2016/03/cropped-bunnyclr-192x192.gif",
      scheduleDayOfWeek: "Sunday", scheduleTime: "2:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "First Sunday of every month. Family-oriented hash — kids lead the pack.",
      foundedYear: 1982,
      description: "Founded 2 January 1982 in Kuala Lumpur. Malaysia's family hash: parents and children run together on the first Sunday of every month at 2pm. Now on Run #530+.",
      latitude: 3.139, longitude: 101.687,
    },
    {
      kennelCode: "penangh3", shortName: "Penang H3", fullName: "Penang Hash House Harriers",
      region: "Penang Island, MY", country: "Malaysia",
      website: "https://www.penanghash3.org",
      // Self-hosted from goHash assets — the upstream assets.gohash.app URL is
      // tokenized/expiring (#2070, self-host-unstable-logos convention).
      logoUrl: "/kennel-logos/penangh3.webp",
      hashCash: "MYR 30",
      scheduleDayOfWeek: "Monday", scheduleTime: "5:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Monday evening hash. Men-only kennel with 100+ active members.",
      foundedYear: 1965,
      // Founding date: goHash structured `foundedDate` (1965-04-10) and the Run #1
      // archive date (1965-04-10) both indicate 10 April 1965; some prose sources
      // say May. April is the better-sourced date (two structured fields agree). (#2070)
      description: "Founded 10 April 1965 in Penang — the 7th-oldest hash kennel in the world. Men-only kennel, 100+ active members, 3,000+ runs since founding. Celebrated the 60th anniversary (Diamond Jubilee) in 2025.",
      latitude: 5.4164, longitude: 100.3327,
    },
    {
      kennelCode: "hhhpenang", shortName: "HHH Penang", fullName: "Hash House Harriets Penang",
      region: "Penang Island, MY", country: "Malaysia",
      website: "https://www.hashhouseharrietspenang.com",
      logoUrl: "https://assets.gohash.app/kennels/7/site/logo-1770815488676-601f7272-1385-4dcd-99e5-7005a6e3e933.png",
      contactEmail: "onsec@hashhouseharrietspenang.com",
      scheduleDayOfWeek: "Thursday", scheduleTime: "5:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Thursday evening mixed hash, run by women.",
      foundedYear: 1972,
      description: "Founded in early February 1972 in Penang as a women-only hash; now a mixed hash but still proudly run by women. One of the oldest Harriets kennels in the world and the senior women-founded kennel in Penang. 2,700+ runs since founding.",
      latitude: 5.4164, longitude: 100.3327,
    },
    {
      kennelCode: "kj-harimau", shortName: "KJ Harimau", fullName: "Kelab Hash House Harimau Kelana Jaya",
      region: "Kuala Lumpur, MY", country: "Malaysia",
      website: "https://khhhkj.blogspot.com",
      scheduleDayOfWeek: "Tuesday", scheduleTime: "6:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Men-only (batang) chapter based in Kelana Jaya. Run details (runsite, hare, guest fee, RSVP cutoff) are posted on the kennel blog the weekend before each run.",
      foundedYear: 1996,
      description: "Founded 20 August 1996 in Kelana Jaya, Selangor. A men-only (batang) hash kennel that runs every Tuesday evening. Now on Run #1548+. 'Harimau' means tiger in Malay.",
      latitude: 3.105, longitude: 101.596,
    },
    // ─── Australia Phase 1a: Perth + Darwin + Canberra ───
    {
      kennelCode: "perth-h3", shortName: "Perth H3", fullName: "Perth Hash House Harriers",
      region: "Perth, WA", country: "Australia",
      website: "https://www.perthhash.com",
      // #2002: homepage tagline "Established 1970 runs Monday 6.00pm" — the
      // stored 6:30 PM was an onboarding typo (28/29 ICS events are T180000).
      scheduleDayOfWeek: "Monday", scheduleTime: "6:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Monday hash around Perth metro.",
      description: "Perth's senior mixed hash kennel in Western Australia. Runs every Monday evening around the greater Perth metro area.",
      foundedYear: 1970,
      gm: "Pitt",
      contactEmail: "gm@perthhash.com",
      hashCash: "$3 token system, $200/yr membership",
      facebookUrl: "https://www.facebook.com/groups/PerthHashHouseHarriers",
      logoUrl: "/kennel-logos/perth-h3.jpg",
      latitude: -31.9523, longitude: 115.8613,
    },
    {
      kennelCode: "top-end-h3", shortName: "Top End H3", fullName: "Top End Hash House Harriers (Darwin)",
      region: "Darwin, NT", country: "Australia",
      website: "https://topendhash.com",
      logoUrl: "https://topendhash.com/wp-content/uploads/2019/05/ononfoot.png",
      scheduleDayOfWeek: "Friday", scheduleTime: "5:45 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Friday hash in the Top End (Darwin, NT).",
      description: "Darwin's mixed hash kennel covering the Top End of the Northern Territory. Weekly Friday runs.",
      latitude: -12.4634, longitude: 130.8456,
    },
    {
      kennelCode: "capital-h3-au", shortName: "Capital H3", fullName: "Capital Hash House Harriers (Canberra)",
      region: "Australian Capital Territory", country: "Australia",
      website: "https://www.capitalhash.com",
      logoUrl: "https://www.capitalhash.com/images/cap_head.jpg",
      contactEmail: "capitalhash82@gmail.com",
      hashCash: "$15 AUD", // #3300: capitalhash.com
      founder: "Ewor",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Mondays 6 PM most of the year; Sundays in the austral winter (May–Aug).",
      // Seasonal (southern hemisphere): austral-winter Sundays (May–Aug), Mondays 6 PM otherwise (Sep–Apr).
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=SU", label: "Austral winter", validFrom: "05-01", validUntil: "08-31", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=MO", startTime: "18:00", label: "Austral summer", validFrom: "09-01", validUntil: "04-30", displayOrder: 1 },
      ],
      foundedYear: 1982,
      description: "Canberra's senior hash kennel, meeting in and around the national capital and the Australian Capital Territory. Mixed kennel with weekly Monday evening runs.",
      latitude: -35.2809, longitude: 149.1300,
    },
    // ─── Australia Phase 1b: Sydney + Adelaide + Gold Coast ───
    {
      kennelCode: "sh3-au", shortName: "Sydney H3", fullName: "Sydney Hash House Harriers (Posh Hash)",
      region: "Sydney, NSW", country: "Australia",
      website: "https://www.sh3.link",
      logoUrl: "https://sh3.link/wp-content/uploads/2010/06/cropped-2500.png",
      facebookUrl: "https://www.facebook.com/pages/Sydney-Hash-House-Harriers-SH3-The-POSH-Hash/416144158445",
      contactEmail: "onsecposh@gmail.com",
      // #2270: live source (sh3.link) states "every Monday … 6:30pm" and prod events
      // are Monday-dominant (recent Mon 6 / Tue 3). The previous "Tuesday" was stale;
      // the occasional Tuesday is a holiday shift, not a second cadence.
      scheduleDayOfWeek: "Monday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Monday hash around the Sydney metro. Often called 'Posh Hash' — Sydney's senior mixed kennel, founded 1967. Trail list posted at sh3.link.",
      foundedYear: 1967,
      description: "Sydney's senior mixed hash kennel, founded in 1967. Runs every Monday evening across the Sydney metro and northern beaches. Known affectionately as 'Posh Hash'.",
      latitude: -33.8688, longitude: 151.2093,
    },
    {
      kennelCode: "ah3-au", shortName: "Adelaide H3", fullName: "Adelaide Hash House Harriers",
      region: "Adelaide, SA", country: "Australia",
      website: "https://ah3.com.au",
      facebookUrl: "https://www.facebook.com/adelaidehash",
      logoUrl: "https://ah3.com.au/wp-content/uploads/2014/11/ah3lgo_2.gif",
      contactEmail: "moped@ah3.com.au",
      foundedYear: 1978,
      hashCash: "$25 drinkers / $15 non-drinkers",
      scheduleDayOfWeek: "Monday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Monday hash around Adelaide.",
      description: "Adelaide's main mixed hash kennel in South Australia. Weekly Monday evening runs.",
      latitude: -34.9285, longitude: 138.6007,
    },
    {
      kennelCode: "gch3-au", shortName: "Gold Coast H3", fullName: "Gold Coast Hash House Harriers",
      region: "Gold Coast, QLD", country: "Australia",
      founder: "Elusive Illusion (co-founder Geoff Lewis)",
      website: "https://www.goldcoasthash.org",
      facebookUrl: "https://www.facebook.com/groups/gch3thegourmehash",
      logoUrl: "https://www.goldcoasthash.org/wp-content/uploads/The-Royal-Header1.png",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly hash around the Gold Coast. Trail list posted on goldcoasthash.org/hareline.",
      foundedYear: 1978,
      description: "The Gourmet Hash — Gold Coast's men-only Hash kennel in Queensland, established 1978. Runs every Monday night, wet or fine, starting at 6:00 pm.",
      latitude: -28.0167, longitude: 153.4000,
    },
    {
      kennelCode: "larrikins-au", shortName: "Sydney Larrikins", fullName: "Sydney South Harbour HHH (Larrikins / Tuesday Beers)",
      region: "Sydney, NSW", country: "Australia",
      website: "https://sydney.larrikins.org",
      logoUrl: "https://sydney.larrikins.org/wp-content/uploads/2022/09/Larrikins-S2H4-Logo-transparent.gif",
      facebookUrl: "https://www.facebook.com/groups/sydneylarrikins",
      contactEmail: "scribe@larrikins.org",
      hashCash: "$10",
      scheduleDayOfWeek: "Tuesday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Tuesday Larrikin Run. Trail list posted on sydney.larrikins.org.",
      description: "Sydney South Harbour HHH 'Larrikins' — the Tuesday Beers chapter. Weekly Tuesday runs around southern Sydney, currently around Run #2492+.",
      latitude: -33.8688, longitude: 151.2093,
    },
    {
      kennelCode: "sth3-au", shortName: "Sydney Thirsty H3", fullName: "Sydney Thirsty Hash House Harriers",
      region: "Sydney, NSW", country: "Australia",
      website: "https://www.sth3.org",
      facebookUrl: "https://www.facebook.com/groups/sydneythirsty",
      instagramHandle: "sydneythirsty",
      scheduleDayOfWeek: "Thursday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Thursday hash around inner Sydney. Trail list posted on sth3.org/upcoming-runs.",
      description: "Sydney Thirsty H3 — the Thursday inner-city kennel. Weekly Thursday evening runs around Redfern, Camperdown, and the inner suburbs. Currently around Run #1842+.",
      latitude: -33.8688, longitude: 151.2093,
    },
    {
      kennelCode: "nswhhh", shortName: "North Shore Wanderers H3", fullName: "North Shore Wanderers Hash House Harriers",
      region: "Sydney, NSW", country: "Australia",
      website: "https://www.nswhhh.info/",
      facebookUrl: "https://www.facebook.com/nswhash.flash",
      logoUrl: "/kennel-logos/nswhhh.png",
      // gm + contactEmail per nswhhh.info homepage/about-us ("Call the Grand
      // Master: Lost Jewels (Darren)"; about-us mailto). (#1972)
      gm: "Lost Jewels",
      contactEmail: "darrenkelly1@hotmail.com",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Monday 6:30pm hash around Sydney's North Shore & surrounds. ~4–5 km walk / 6 km run, ~1 hour; non-competitive, walkers & runners welcome. First run free, then $5. Run details posted on nswhhh.info each week.",
      foundedYear: 2004,
      // hashCash is the correct single-"$" form. The #1972 audit flagged a
      // double-"$$5" artifact, but a prod query (2026-06-04) showed prod already
      // holds "$5 (first run free)" — the one-shot override carries a
      // drift-guarded no-op rewrite as a safety net. (#1972)
      hashCash: "$5 (first run free)",
      walkersWelcome: true,
      description: "North Shore Wanderers H3 (NSWHHH) is a non-competitive Sydney hash kennel founded in 2004, running every Monday at 6:30pm across Sydney's North Shore and surrounds. Walkers and runners welcome; first run free, then $5.",
      latitude: -33.8375, longitude: 151.1969,
    },
    // ===== AUSTRALIA — Victoria =====
    {
      // bare "DH3" OMITTED everywhere — Dublin H3 owns it (plus dh3-tx / dh3-co / dh3-oh).
      kennelCode: "devonport-h3",
      shortName: "Devonport H3",
      fullName: "Devonport Hash House Harriers",
      region: "Devonport, TAS",
      country: "Australia",
      website: "https://www.dhash.com/",
      facebookUrl: "https://www.facebook.com/devonporthash",
      scheduleDayOfWeek: "Monday",
      scheduleTime: "6:45 PM", // 12-hr seed convention; "6.30pm for 6.45pm Sharp START" → adapter startTime "18:45"
      scheduleFrequency: "Weekly",
      hashCash: "$20", // run posts #2324-#2331 (was $15 in 2024-early 2026)
      description:
        "Devonport Hash House Harriers — 'The Odd Sock Hash' — a weekly Monday-evening hash on Tasmania's " +
        "north-west coast, running around Devonport, Ulverstone, Latrobe, Port Sorell and the surrounding area. " +
        "6:30pm for a 6:45pm sharp start; bring a torch.",
      foundedYear: 1980, // Half-Mind #1539 first hash 1980-11-01; run #2341 on 2026-11-09 fits a weekly ~1980 start
      founder: "Black Traka (co-founder Beast of Bahai)", // Half-Mind #1539; spelling per dhash.com
      // Parent hash (Half-Mind): Burnie H3 — not in HashTracks. contactEmail omitted: the only address is an individual's.
      logoUrl: "/kennel-logos/devonport-h3.jpg", // self-hosted Half-Mind c1539 footprints (same motif as the FB avatar); magic bytes confirmed JPEG
      latitude: -41.1789,
      longitude: 146.351,
      // dogFriendly / walkersWelcome: unverified — omitted.
    },
    {
      kennelCode: "mel-new-moon", shortName: "Melbourne New Moon", fullName: "Melbourne New Moon Hash House Harriers",
      region: "Melbourne, VIC", country: "Australia",
      website: "https://www.meetup.com/melbourne-new-moon-running-group/",
      scheduleDayOfWeek: "Saturday", scheduleTime: "3:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Saturday nearest the new moon.",
      contactName: "John 0411 143744",
      hashCash: "$5",
      description: "Melbourne New Moon HHH — Melbourne's city-runners new-moon kennel. A drinking club with a running problem: each run is a mystery fun run, with a known start but trail marks leading you somewhere unknown (beware false trails). Hash cash is $5 to cover the circle beers.",
      latitude: -37.8136, longitude: 144.9631,
    },
    // #1617 — Melbourne sibling kennels that publish through the Mel-NM
    // Meetup aggregator (melbourne-new-moon-running-group). Stubs with
    // minimal data; full enrichment (founded year, schedule cadence,
    // socials) belongs to a follow-up AU research pass. See
    // `reference_hhh_asn_au_directory` memory for the discovery surface.
    {
      kennelCode: "melbourne-full-moon", shortName: "Melbourne Full Moon", fullName: "Melbourne Full Moon Hash House Harriers",
      region: "Melbourne, VIC", country: "Australia",
      website: "https://sites.google.com/view/melbournefullmoonhash",
      facebookUrl: "https://www.facebook.com/groups/201723250489804",
      // Run #1: 25 June 2000 per the site's origin page (18 June in the run #300 write-up). #3449.
      foundedYear: 2000,
      founder: "Father",
      parentKennelCode: "klfmh3", // Kuala Lumpur Full Moon H3 (Half-Mind #1584)
      hashCash: "Free",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Full Moon",
      scheduleNotes: "Sunday nearest the full moon: 3:00 PM in winter, 4:00 PM during daylight saving.",
      description: "The Melbourne Howlers Full Moon Hash House Harriers run and walk bush trails within about an hour's drive of the Melbourne CBD. Families welcome; no fees.",
      latitude: -37.8136, longitude: 144.9631,
    },
    {
      kennelCode: "delinquents-hhh", shortName: "Delinquents HHH", fullName: "Delinquents Hash House Harriers",
      region: "Melbourne, VIC", country: "Australia",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Posted via Melbourne New Moon Meetup aggregator — full schedule TBD (stub).",
      description: "Delinquents HHH — Melbourne sibling kennel that publishes via the melbourne-new-moon-running-group Meetup aggregator. Profile is a stub pending full research.",
      latitude: -37.8136, longitude: 144.9631,
    },
    {
      kennelCode: "melbourne-city-h3", shortName: "Melbourne City H3", fullName: "Melbourne City Hash House Harriers",
      region: "Melbourne, VIC", country: "Australia",
      website: "https://melctyhhh.org",
      facebookUrl: "https://www.facebook.com/melctyhhh",
      instagramHandle: "melctyhhh",
      twitterHandle: "MelCtyHHH",
      contactEmail: "MELCTYHHH@hotmail.com",
      scheduleDayOfWeek: "Thursday", scheduleTime: "6:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "6pm every Thursday — 1st and 3rd Thursdays are hash trails, other Thursdays are 5km beer runs.",
      logoUrl: "/kennel-logos/melbourne-city-h3.jpg",
      description: "Melbourne City Hash House Harriers run for fun and post-run socialising, with public-transport-friendly trails within 10km of the Melbourne CBD.",
      latitude: -37.8136, longitude: 144.9631,
    },
    {
      kennelCode: "melbourne-bike-hash", shortName: "Melbourne Bike Hash", fullName: "Melbourne Bike Hash",
      region: "Melbourne, VIC", country: "Australia",
      website: "https://sites.google.com/view/melbournebikehhh/home",
      facebookUrl: "https://www.facebook.com/groups/Melbournebikehash/",
      contactEmail: "melbournebikehhh@gmail.com",
      scheduleFrequency: "Monthly",
      scheduleNotes: "Monthly cycle rides around greater Melbourne; ride details posted on the Facebook group.",
      hashCash: "$5",
      logoUrl: "/kennel-logos/melbourne-bike-hash.jpg",
      description: "Melbourne's bike hash — a drinking group with a cycling problem, running monthly social bike-hash rides around greater Melbourne. Hash cash is $5 for the ride and drinks.",
      latitude: -37.8136, longitude: 144.9631,
    },
    // ===== MALAYSIA Phase 2 — Historic Regional kennels =====
    {
      // #1535: schedule strings, description, founder, and facebookUrl are
      // mirrored in prisma/migrations/20260521020000_fix_se_asia_static_schedules/migration.sql
      // so seed and prod stay in sync. Edits here must update the migration
      // (or author a follow-up) — `ensureKennelRecords` only fills NULLs.
      kennelCode: "kuching-h3", shortName: "Kuching H3", fullName: "Kuching Hash House Harriers",
      region: "Kuching, MY", country: "Malaysia",
      scheduleDayOfWeek: "Tuesday", scheduleTime: "5:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Tuesday runs around Kuching in Sarawak (East Malaysia). Founded 21 May 1963 by God Knows.",
      foundedYear: 1963,
      founder: "God Knows",
      facebookUrl: "https://www.facebook.com/kuchinghashhouseharrier/",
      description: "Founded 21 May 1963 in Sarawak (East Malaysia), Kuching H3 is one of the oldest hash kennels in Borneo and among the earliest in Malaysia outside the peninsula. Weekly Tuesday evening trails around Kuching (men's chapter).",
      latitude: 1.5497, longitude: 110.3444,
    },
    {
      // #1537: schedule strings and description were first set in
      // prisma/migrations/20260521020000_fix_se_asia_static_schedules/migration.sql
      // so seed and prod stay in sync. Three sibling Kota Kinabalu kennels
      // share name prefixes; this row tracks the men-only KKHHH founder kennel.
      kennelCode: "kk-h3", shortName: "KK H3", fullName: "Kota Kinabalu Hash House Harriers",
      region: "Kota Kinabalu, MY", country: "Malaysia",
      scheduleDayOfWeek: "Monday", scheduleTime: "4:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Monday runs through the hills and trails around Kota Kinabalu. Founded 22 June 1964.",
      foundedYear: 1964,
      description: "Founded 22 June 1964 in Sabah (East Malaysia), KK H3 is one of the earliest hash kennels in Borneo. Weekly Monday afternoon trails through the hills and trails around Kota Kinabalu (men's chapter).",
      latitude: 5.9804, longitude: 116.0735,
    },
    {
      // #1478: schedule strings + description are mirrored byte-for-byte in
      // prisma/migrations/20260521000000_fix_ipoh_h3_profile_1478/migration.sql
      // so seed and prod stay in sync. Edits here must update the migration
      // (or author a follow-up) — `ensureKennelRecords` only fills NULLs.
      kennelCode: "ipoh-h3", shortName: "Ipoh H3", fullName: "Ipoh Hash House Harriers",
      region: "Ipoh, MY", country: "Malaysia",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Monday evening trails (men's chapter). Founded 31 Jan 1965.",
      foundedYear: 1965,
      description: "Founded in 1965 in Perak, Ipoh H3 is one of Malaysia's oldest hash kennels — a men-only chapter exploring the limestone hills and jungle trails around Ipoh. Trail details are typically shared by phone or WhatsApp the day of the run; the kennel's Facebook page has its news.",
      founder: "Mad Dog",
      parentKennelCode: "motherh3",
      contactEmail: "ipohhhh@yahoo.com",
      facebookUrl: "https://www.facebook.com/profile.php?id=61579346970540",
      logoUrl: "/kennel-logos/ipoh-h3.jpg",
      latitude: 4.5975, longitude: 101.0901,
    },
    {
      kennelCode: "jb-h3", shortName: "JB H3", fullName: "Johor Bahru Hash House Harriers",
      region: "Johor Bahru, MY", country: "Malaysia",
      facebookUrl: "https://www.facebook.com/tjbhhh",
      // #1942 / #2651: Wednesday, verified from facebook.com/tjbhhh run dates
      // (29-Oct-2025, 12-Nov-2025, 13-May-2026, all Wednesdays). This is the
      // original JBHHH. Matches the static source and migration
      // 20261120130000_seed_drift_repair, which moved prod off the old Saturday.
      scheduleDayOfWeek: "Wednesday", scheduleTime: "5:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Wednesday evening runs around Johor Bahru, just across the causeway from Singapore. Founded 1969 (the original JBHHH).",
      foundedYear: 1969,
      description: "Founded in 1969 in Johor Bahru, JB H3 is the oldest hash kennel in Johor state. Located at the southern tip of peninsular Malaysia, just across the causeway from Singapore.",
      latitude: 1.4927, longitude: 103.7414,
    },
    {
      kennelCode: "butterworth-h3", shortName: "Butterworth H3", fullName: "Penang Butterworth Hash House Harriers",
      region: "Butterworth, MY", country: "Malaysia",
      facebookUrl: "https://www.facebook.com/butterworth.hashhouseharriers",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Wednesday evening trails through Seberang Perai and the mainland Penang hinterland. Founded 1980 as a daughter kennel of Penang H3.",
      foundedYear: 1980,
      description: "Founded 29 May 1980 by 'Jonsi' as a daughter kennel of Penang H3, Butterworth H3 is the men-only mainland-Penang hash. Weekly Wednesday-evening trails through Seberang Perai and the mainland Penang hinterland.",
      latitude: 5.3987, longitude: 100.3649,
    },
    {
      // #1431: schedule strings + description are mirrored in
      // prisma/migrations/20260521020000_fix_se_asia_static_schedules/migration.sql
      // so seed and prod stay in sync. Edits here must update the migration
      // (or author a follow-up) — `ensureKennelRecords` only fills NULLs.
      kennelCode: "kluang-h3", shortName: "Kluang H3", fullName: "Kluang Hash House Harriers",
      region: "Johor", country: "Malaysia",
      facebookUrl: "https://www.facebook.com/groups/Kluangh3",
      logoUrl: "https://genealogy.gotothehash.net/logos/17.jpg",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "6:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Wednesday runs through the palm oil plantations and jungle trails around Kluang. Founded 23 Feb 1967 by Mountain Rescue.",
      foundedYear: 1967,
      founder: "Mountain Rescue",
      description: "Founded 23 Feb 1967 in the Johor interior, Kluang H3 predates the larger Johor Bahru kennel by two years. Weekly Wednesday evening runs through the palm oil plantations and jungle trails around Kluang.",
      latitude: 2.0251, longitude: 103.3328,
    },
    // ===== HONG KONG =====
    {
      // Founder kennel of the entire Hong Kong scene — "Most Royal and
      // Ancient Hash in Hong Kong". Founded 23 Feb 1970. Run #2969 as of
      // Apr 2026. Men only. Weekly Monday evenings 18:00.
      kennelCode: "hkh3", shortName: "HK H3", fullName: "Hong Kong Hash House Harriers",
      region: "Hong Kong", country: "Hong Kong",
      hashCash: "HK$400/month (first visit free, second HK$150)",
      website: "https://hkhash.com",
      logoUrl: "https://hkhash.com/wp-content/uploads/2019/08/Hashlogov3.png",
      facebookUrl: "https://www.facebook.com/h4hongkonghash",
      contactEmail: "h4hashit@gmail.com",
      foundedYear: 1970,
      scheduleDayOfWeek: "Monday", scheduleTime: "6:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Men only. Most Royal and Ancient Hash in Hong Kong. Trails ~6-9km, 45-90 minutes. First-time visitors free.",
      description: "Founded 23 February 1970, the original Hong Kong hash kennel and founder of Hong Kong's hashing scene. Weekly Monday evening runs across Hong Kong. Men-only. Run announcements are posted on the homepage with location, format, and bus details ahead of each Monday.",
      latitude: 22.28, longitude: 114.15,
    },
    {
      kennelCode: "n2th3", shortName: "N2TH3", fullName: "Northern New Territories Hash House Harriers",
      region: "Hong Kong", country: "Hong Kong",
      website: "https://n2th3.org",
      contactEmail: "gunpowderplod@gmail.com", contactName: "Gunpowder Plod",
      scheduleDayOfWeek: "Wednesday", scheduleTime: "7:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Also a Saturday afternoon run every couple of months.",
      hashCash: "HK$60", foundedYear: 1974,
      logoUrl: "https://n2th3.org/wp-content/uploads/2020/02/cropped-pacman-icon.jpg?w=200",
      description: "Hong Kong's Northern New Territories hash. Weekly Wednesday evening runs with 2200+ trails since founding. Blog-based trail announcements with full run details. Hash cash is HK$60 per run (HK$40 for the fairer sex); first run free.",
      latitude: 22.4500, longitude: 114.1700,
    },
    {
      kennelCode: "rs2h3", shortName: "RS2H3", fullName: "Royal Southside Hash House Harriers",
      region: "Hong Kong", country: "Hong Kong",
      website: "https://www.rs2h3.hk",
      logoUrl: "/kennel-logos/rs2h3.jpg",
      scheduleDayOfWeek: "Thursday", scheduleFrequency: "Weekly", scheduleTime: "6:45 PM",
      description: "Hong Kong's Royal Southside hash, running trails on Hong Kong Island and Kowloon.",
      latitude: 22.2700, longitude: 114.1500,
    },
    {
      kennelCode: "wanchai-h3", shortName: "Wanchai H3", fullName: "Wanchai Hash House Harriers",
      region: "Hong Kong", country: "Hong Kong",
      foundedYear: 1988,
      scheduleDayOfWeek: "Sunday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      description: "One of Hong Kong's longest-running hash kennels, based in the Wan Chai district. Weekly Sunday evening runs.",
      latitude: 22.2783, longitude: 114.1747,
    },
    {
      kennelCode: "sekkong-h3", shortName: "Sek Kong H3", fullName: "Sek Kong Hash House Harriers",
      region: "Hong Kong", country: "Hong Kong",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Weekly",
      scheduleNotes: "",
      description: "Hong Kong's Sek Kong hash, running trails in the New Territories. Extensive run history dating back decades.",
      latitude: 22.4350, longitude: 114.0850,
    },
    {
      kennelCode: "lsw-h3", shortName: "LSW", fullName: "Little Sai Wan Hash House Harriers",
      region: "Hong Kong", country: "Hong Kong",
      website: "https://www.datadesignfactory.com/lsw/hareline.htm",
      foundedYear: 1979,
      scheduleDayOfWeek: "Wednesday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Meets every Wednesday. Start 6:45 for 7pm.",
      hashCash: "HK$10 run, $10 beer, $5 soft drink",
      description: "Little Sai Wan H3 — one of Hong Kong's established weekly hash kennels. Wednesday evening runs with a well-maintained online hareline.",
      latitude: 22.2700, longitude: 114.2400,
    },
    {
      kennelCode: "lh4-hk", shortName: "Ladies H4", fullName: "Hong Kong Ladies Hash House Harriers",
      region: "Hong Kong", country: "Hong Kong",
      website: "https://hkladiesh4.wixsite.com/hklh4",
      // #3320: hkladiesh4.wixsite.com history and about pages.
      logoUrl: "/kennel-logos/lh4-hk.jpg",
      facebookUrl: "https://www.facebook.com/groups/ladiesofthehongkonghashhouseharriers/",
      hashCash: "Visitors HK$50 (men) / HK$40 (women)",
      foundedYear: 1971,
      scheduleDayOfWeek: "Tuesday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Walkers start at 6:45 PM.", // #3321
      description: "Hong Kong's ladies hash, open to adults (ladies and men), runners and walkers. Weekly Tuesday evening runs of about an hour, with a published hareline showing dates, hares, locations, and on-on venues.",
      latitude: 22.2800, longitude: 114.1600,
    },
    {
      kennelCode: "kowloon-h3", shortName: "Kowloon H3", fullName: "Kowloon Hash House Harriers",
      region: "Hong Kong", country: "Hong Kong",
      website: "https://www.kowloonhash.com",
      facebookUrl: "https://www.facebook.com/kowloonhash",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:00 PM", scheduleFrequency: "Weekly",
      foundedYear: 1970,
      description: "One of Hong Kong's oldest hash kennels, running since the 1970s. Weekly Monday evening runs in Kowloon.",
      latitude: 22.3200, longitude: 114.1700,
    },
    {
      // #1374: "HKFH3" = Hong Kong Friday Hash (not "Full House"). This is the
      // canonical name for fresh DBs (seed CREATE uses it); the existing prod
      // row is renamed by the companion migration, since seed never updates
      // fullName on existing rows. Profile fields below were NULL in prod and
      // are filled by the migration (Vercel skips db seed).
      kennelCode: "hkfh3", shortName: "HKFH3", fullName: "Hong Kong Friday Hash House Harriers",
      region: "Hong Kong", country: "Hong Kong",
      facebookUrl: "https://www.facebook.com/groups/197105523127/",
      contactEmail: "HKFridayHash@gmail.com",
      founder: "Stash & Hopeless",
      scheduleDayOfWeek: "Friday", scheduleTime: "7:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "At least monthly Friday evening trails around Hong Kong.",
      description: "Hong Kong's Friday hash. Runs at least monthly around Hong Kong.",
      latitude: 22.2800, longitude: 114.1700,
    },
    {
      kennelCode: "fch3-hk", shortName: "Free China H3", fullName: "Free China Hash House Harriers",
      region: "Hong Kong", country: "Hong Kong",
      scheduleDayOfWeek: "Saturday", scheduleTime: "1:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Monthly Saturday afternoon trails around Hong Kong. Founded 1994.",
      foundedYear: 1994,
      description: "Founded in 1994, Free China H3 runs monthly Saturday afternoon trails in Hong Kong.",
      latitude: 22.3000, longitude: 114.1700,
    },
    {
      // #1388 / #1390: first kennel migrated to structured `scheduleRules`.
      kennelCode: "hebe-h3", shortName: "Hebe H3", fullName: "Hebe Hash House Harriers",
      region: "Hong Kong", country: "Hong Kong",
      logoUrl: "https://hashruns.org/api/media/harrier/Hebe%20H3.png", hashCash: "HK$70 Harriers, HK$30 Harriettes", website: "https://hashruns.org/hebeh3",
      facebookUrl: "https://www.facebook.com/groups/HebeH3",
      contactEmail: "jamesahk@gmail.com",
      scheduleDayOfWeek: "Saturday", scheduleTime: "3:00 PM", scheduleFrequency: "Monthly",
      scheduleRules: [
        {
          // #2651: 3rd Saturday (the original BYSETPOS=3 intent; 1SA came from a
          // parser bug). Migration 20261120130000_seed_drift_repair moved prod.
          rrule: "FREQ=MONTHLY;BYDAY=3SA",
          startTime: "15:00",
          label: "Monthly",
          displayOrder: 0,
        },
      ],
      scheduleNotes: "3rd Saturday of the month at 3:00 PM in the Sai Kung area. Founded 2019.",
      foundedYear: 2019,
      description: "Hong Kong's Sai Kung-area hash, founded in 2019. Monthly Saturday afternoon trails in the scenic eastern New Territories.",
      latitude: 22.3813, longitude: 114.2707,
    },

    // ── Thailand ──
    {
      kennelCode: "bssh3", shortName: "BSSH3", fullName: "Bangkok Sabai Saturday Hash House Harriers",
      region: "Bangkok", country: "Thailand",
      website: "https://bangkoksaturdayhash.com",
      logoUrl: "/kennel-logos/bssh3.jpg",
      contactEmail: "info@bangkoksaturdayhash.com",
      whatsappUrl: "https://chat.whatsapp.com/KJ4cqbfWFj4GdKADyvLDbq",
      foundedYear: 2024,
      // #3267: bangkoksaturdayhash.com FAQ and next-run page.
      hashCash: "500 THB (200 THB run/walk fee + 300 THB return bus)",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Monthly", scheduleTime: "1:45 PM",
      scheduleNotes: "Monthly Saturday runs. Meet by 1:45 PM at CHARM Bistro (On Nut BTS); the bus leaves at 2:00 PM sharp. Trail details posted on Meetup (Bangkok Weekend Walk Run Adventure Group).",
      description: "Bangkok's monthly Saturday hash — easy-paced run or walk, family-friendly, on countryside trails outside the city.",
      latitude: 13.76, longitude: 100.5,
    },
    {
      kennelCode: "cah3", shortName: "H2H3 / Cha-Am H3", fullName: "Hua Hin H3 & Cha-Am Hash House Harriers",
      facebookUrl: "https://www.facebook.com/profile.php?id=61560447161375",
      // Explicit slug — `shortName` contains "/" which Next.js treats as a path
      // separator and 404s. Helper fixes alone don't repair the persisted row;
      // pair this with the slug-repair migration. (#1422)
      slug: "h2h3-cha-am-h3",
      region: "Hua Hin", country: "Thailand",
      website: "https://cah3.net",
      logoUrl: "https://cah3.net/wp-content/uploads/2025/08/CAH3-Anchor-Logo.png",
      contactEmail: "chaamhash@gmail.com",
      scheduleDayOfWeek: "Saturday", scheduleTime: "4:30 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Alternating Saturdays between Hua Hin (H2H3, founded 8 Jul 2000) and Cha-Am (CAH3, founded 13 Aug 2005).",
      hashCash: "฿100 adults / ฿50 children (+฿100 for free-flow beer)",
      foundedYear: 2000,
      description: "Two sister organizations that alternate Saturdays in Thailand's Prachuap Khiri Khan coastal region.",
      latitude: 12.8, longitude: 99.97,
    },
    {
      kennelCode: "h2fmh3", shortName: "Hua Hin Full Moon H3", fullName: "Hua Hin Full Moon Hash House Harriers",
      // No explicit slug — toSlug("Hua Hin Full Moon H3") = "hua-hin-full-moon-h3".
      region: "Hua Hin", country: "Thailand",
      // Own site + socials verified via #2579 (h2fm.site.pro links back to the FB page / IG handle).
      // The day kennel cah3.net is a DIFFERENT kennel; do not attribute it here.
      website: "https://h2fm.site.pro/",
      facebookUrl: "https://www.facebook.com/HHFMHHH",
      instagramHandle: "hua_hin_full_moon_hash",
      contactEmail: "huahin.fullmoon@gmail.com",
      logoUrl: "/kennel-logos/h2fmh3.avif", // self-hosted from HC blob; ext confirmed by magic bytes
      scheduleDayOfWeek: "Saturday", scheduleTime: "4:30 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Monthly full-moon trail — the Saturday nearest each full moon, ~16:30. Full-moon sibling of the daytime Hua Hin & Cha-Am H3 (cah3).",
      hashCash: "฿200", // from the HC anniversary event; standard fee may differ (sibling cah3 is ฿100 adults)
      foundedYear: 2022, // inferred from the "4th Anniversary" run (Jul 2026)
      description: "Hua Hin Full Moon Hash House Harriers runs monthly on the Saturday nearest each full moon along Thailand's Prachuap Khiri Khan / Phetchaburi coast (Hua Hin / Cha-Am area). The full-moon sibling of the daytime Hua Hin & Cha-Am H3.",
      latitude: 12.59, longitude: 99.93,
    },
    {
      kennelCode: "psh3-th", shortName: "Pranburi H3", fullName: "Pranburi Hash House Harriers",
      // No explicit slug — toSlug("Pranburi H3") = "pranburi-h3". Bare "psh3" is Puget Sound H3
      // (Seattle) — this is region-suffixed to avoid it; do NOT set shortName to HC's "PSH3".
      region: "Hua Hin", country: "Thailand", // Pranburi ~25km south of Hua Hin — grouped under the Hua Hin metro (as h2fmh3).
      // website intentionally omitted — no verified dynamic own-site (Harrier Central-only).
      instagramHandle: "pranburihash", // "Pranburi Sunday Hash House Harriers" — og:title verified 2026-11-05 (#2602)
      logoUrl: "/kennel-logos/psh3-th.avif", // self-hosted from HC blob; ext confirmed by magic bytes (ftypavif)
      scheduleDayOfWeek: "Sunday", scheduleTime: "4:30 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Monthly Sunday afternoon trail (~16:15 gather for 16:30 start) in Pranburi, just south of Hua Hin.",
      hashCash: "฿200 members / ฿100 non-members", // HC #4 & #5 (members>non-members is unusual — flagged, sibling cah3 is ฿100)
      foundedYear: 2026, // inferred from run #5 (Jun 2026) on a monthly cadence — new kennel
      description: "Pranburi Hash House Harriers runs monthly on Sunday afternoons in Pranburi, just south of Hua Hin on Thailand's Prachuap Khiri Khan coast — bamboo trails, pineapple fields and sea-view viewpoints, with an on-after at a local lakeside restaurant. A new kennel started in 2026 by the same full-moon 'Moonies' crew behind the area's other trails.",
      latitude: 12.36, longitude: 99.97,
    },
    {
      kennelCode: "crh3", shortName: "Chiang Rai H3", fullName: "Chiang Rai Hash House Harriers",
      region: "Chiang Rai", country: "Thailand",
      website: "https://chiangraihhh.blogspot.com",
      hashCash: "Usually 100 baht; 250 baht when food and drinks are included",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Monthly",
      scheduleNotes: "Monthly 3rd Saturday runs. Trail announcements on chiangraihhh.blogspot.com with run number and details.",
      // #3687: the blog: /p/our-history.html, the "When and Where" box, and the 2026 run posts.
      facebookUrl: "https://www.facebook.com/ChiangRaiHHH/",
      foundedYear: 2003,
      founder: "Brain Health",
      description: "Chiang Rai's monthly hash in northern Thailand. Blog posts chronicle each run with emojis, freeform details, and run number in titles like 'CRH3#220'.",
      latitude: 19.91, longitude: 99.83,
    },
    {
      kennelCode: "bkk-harriettes", shortName: "BKK Harriettes", fullName: "Bangkok Harriettes Hash House Harriers",
      region: "Bangkok", country: "Thailand",
      logoUrl: "https://secure.gravatar.com/blavatar/954d72d32f20b6754cdf35da23b0987fd53ec900d2743b39c2f737ae605109df?s=200", hashCash: "Visiting Harriettes ฿200; visiting Harriers ฿300",
      website: "https://bangkokharriettes.wordpress.com",
      foundedYear: 1982,
      scheduleDayOfWeek: "Wednesday", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Wednesday runs.",
      description: "Bangkok's women's hash, running weekly Wednesday trails. One of the longest-running Harriettes chapters in Southeast Asia.",
      latitude: 13.76, longitude: 100.5,
    },
    // ── Thailand Phase 1b ──
    {
      kennelCode: "bth3", shortName: "BTH3", fullName: "Bangkok Thursday Hash House Harriers",
      region: "Bangkok", country: "Thailand",
      website: "https://bangkokhash.com/thursday/",
      facebookUrl: "https://www.facebook.com/groups/bangkokthursdayhash",
      contactEmail: "bkkth3@gmail.com",
      scheduleDayOfWeek: "Thursday", scheduleFrequency: "Weekly",
      scheduleTime: "6:30 PM",
      scheduleNotes: "Weekly Thursday runs near BTS/MRT stations. Bring a torch. Run fee 50 baht. No BTH3 run on Fullmoon weeks.",
      foundedYear: 2012,
      description: "Bangkok's Thursday evening hash, starting near BTS or MRT stations. BYO beer from the nearest 7-11. Part of the bangkokhash.com network.",
      logoUrl: "https://www.bangkokhash.com/thursday/images/headers/BH3_Header.png",
      latitude: 13.76, longitude: 100.5,
    },
    {
      kennelCode: "bmh3-bkk", shortName: "Bangkok Monday H3",
      fullName: "Bangkok Monday Hash House Harriers",
      region: "Bangkok", country: "Thailand",
      website: "https://bangkokmondayhhh.com",
      logoUrl: "/kennel-logos/bmh3-bkk.gif",
      facebookUrl: "https://www.facebook.com/groups/376239262431489",
      foundedYear: 1982,
      scheduleDayOfWeek: "Monday", scheduleTime: "5:30 PM", scheduleFrequency: "Weekly",
      hashCash: "฿250 men / ฿200 women (+฿50 non-members); ฿300 life membership",
      description:
        "Bangkok's Monday-night hash since 1982 — 7–8 km runs in a different spot around the city each week (usually the outskirts), followed by beers and a circle. Informal and visitor-friendly; Thai, foreign, resident, or visiting, all welcome.",
      latitude: 13.7563, longitude: 100.5018,
    },
    {
      kennelCode: "bfmh3", shortName: "BFMH3", fullName: "Bangkok Full Moon Hash House Harriers",
      region: "Bangkok", country: "Thailand",
      website: "https://bangkokhash.com/fullmoon/",
      scheduleDayOfWeek: "Friday", scheduleFrequency: "Monthly",
      scheduleTime: "6:30 PM",
      scheduleNotes: "Monthly Friday closest to full moon. Bring a torch. Run fee 60 baht. Near BTS/MRT stations, BYO beer.",
      foundedYear: 2004,
      logoUrl: "/kennel-logos/bfmh3.png",
      description: "Bangkok's monthly full moon hash, running on the Friday nearest to each full moon since Run #1 on 31 May 2004. BYO beer. Part of the bangkokhash.com network.",
      latitude: 13.76, longitude: 100.5,
      facebookUrl: "https://www.facebook.com/bfmh3/",
    },
    {
      kennelCode: "s2h3", shortName: "S2H3", fullName: "Siam Sunday Hash House Harriers",
      region: "Bangkok", country: "Thailand",
      website: "https://bangkokhash.com/siamsunday/",
      logoUrl: "/kennel-logos/s2h3.jpg",
      facebookUrl: "https://www.facebook.com/SiamSundayHashHouseHarriers",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Biweekly",
      scheduleTime: "4:30 PM",
      scheduleNotes: "2nd and 4th Sundays of each month. Bus pickup details announced weekly on the Bangkok Hash website.",
      hashCash: "250฿ members (120฿ non-drinkers), 300฿ visitors (170฿ non-drinkers)",
      foundedYear: 1997,
      description: "Bangkok's biweekly Sunday hash, running on the 2nd and 4th Sundays. Part of the bangkokhash.com network.",
      latitude: 13.76, longitude: 100.5,
    },
    {
      kennelCode: "phhh", shortName: "PHHH", fullName: "Phuket Hash House Harriers",
      region: "Phuket", country: "Thailand",
      website: "https://www.phuket-hhh.com",
      // logoUrl + facebookUrl are the shared phuket-hhh.com umbrella assets (the
      // header-logo.gif is a stable same-domain file, not a CDN/session URL; the
      // sub-kennels Tinmen/Pooying reuse the same pair). foundedYear 1986 and the
      // 900-baht registration fee are PHHH-specific (history.php / hareline.php). (#2095)
      logoUrl: "https://www.phuket-hhh.com/images/header-logo.gif",
      facebookUrl: "https://www.facebook.com/PhuketHashHouseHarriers/",
      foundedYear: 1986,
      hashCash: "900 baht",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Weekly",
      scheduleTime: "4:00 PM",
      scheduleNotes: "Weekly Saturday runs. Shared hareline at phuket-hhh.com covers PHHH, Pooying, Tinmen, Iron Pussy, Bike Hash, and Kamala Koma.",
      description: "Phuket's main Saturday hash, founded in the 1980s. The phuket-hhh.com website hosts a shared hareline for all Phuket-area hash kennels.",
      latitude: 7.88, longitude: 98.39,
    },
    {
      kennelCode: "phuket-tinmen", shortName: "Phuket Tin Men", fullName: "Phuket Tin Men Hash House Harriers",
      region: "Phuket", country: "Thailand",
      website: "https://www.phuket-hhh.com",
      // logoUrl + facebookUrl shared with parent PHHH (#2095). foundedYear 1991 is
      // the Tin Men chapter's own founding ("21 May 1991 saw the first run of the
      // Tinmen", history.php) — distinct from parent PHHH's 1986. (#2106)
      logoUrl: "https://www.phuket-hhh.com/images/header-logo.gif",
      facebookUrl: "https://www.facebook.com/PhuketHashHouseHarriers/",
      foundedYear: 1991,
      scheduleDayOfWeek: "Wednesday", scheduleFrequency: "Monthly",
      scheduleTime: "3:00 PM",
      scheduleNotes: "1st Wednesday monthly. Listed on the shared phuket-hhh.com hareline.",
      description: "Phuket's monthly Wednesday hash for the Tin Men chapter. Part of the Phuket hash community.",
      latitude: 7.88, longitude: 98.39,
    },
    {
      kennelCode: "iron-pussy", shortName: "Iron Pussy", fullName: "Iron Pussy Hash House Harriers",
      region: "Phuket", country: "Thailand",
      foundedYear: 2003, founder: "Mud Pie and Fishballs", logoUrl: "https://www.phuket-hhh.com/images/ironpussy-logo.png", hashCash: "500 THB (includes bus and food)", facebookUrl: "https://www.facebook.com/PhuketHashHouseHarriers/", gm: "Open Plug",
      website: "https://www.phuket-hhh.com/ironpussy-hhh.php",
      scheduleDayOfWeek: "Wednesday", scheduleFrequency: "Monthly",
      scheduleTime: "4:00 PM",
      scheduleNotes: "2nd Wednesday monthly. Listed on the shared phuket-hhh.com hareline.",
      description: "Phuket's women-only hash (no men, no kids), second Wednesday monthly. A-to-B trails with bus pick-ups in Kamala, Patong and Kathu; 4 PM start, bus back around 9 PM.",
      latitude: 7.88, longitude: 98.39,
    },
    {
      kennelCode: "phuket-pooying", shortName: "Phuket Pooying", fullName: "Phuket Pooying Picnic Hash",
      region: "Phuket", country: "Thailand",
      website: "https://www.phuket-hhh.com",
      // logoUrl + facebookUrl shared with parent PHHH (#2095). hashCash 900 baht is
      // Pooying-specific (information.php run #416: "Registration on the day: 900
      // baht"). No Pooying-specific founding date published. (#2103)
      logoUrl: "https://www.phuket-hhh.com/images/header-logo.gif",
      facebookUrl: "https://www.facebook.com/PhuketHashHouseHarriers/",
      hashCash: "900 baht",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Monthly",
      scheduleTime: "3:00 PM",
      scheduleNotes: "2nd/3rd Sunday monthly. 'The most dangerous hash on the island.' Listed on shared phuket-hhh.com hareline.",
      description: "Phuket's monthly Sunday picnic hash. Known for adventurous trails on the island.",
      latitude: 7.88, longitude: 98.39,
    },
    {
      kennelCode: "ch3-cm", shortName: "CH3", fullName: "Chiang Mai Hash House Harriers",
      region: "Chiang Mai", country: "Thailand",
      website: "http://www.chiangmaihhh.com/ch3-hareline/",
      contactEmail: "cmhashing@gmail.com",
      facebookUrl: "https://www.facebook.com/chiangmaihashhouseharriershhh/",
      mailingListUrl: "mailto:chiang-mai-male-hash+subscribe@googlegroups.com",
      hashCash: "350 Baht (plus 50 Baht for the bus)",
      foundedYear: 1981,
      scheduleDayOfWeek: "Monday", scheduleFrequency: "Weekly",
      scheduleTime: "5:00 PM",
      scheduleNotes: "Weekly Monday runs. Men only hash. Bus pickup 3:50 PM from McDonalds Thapae Gate.",
      description: "Chiang Mai's main Monday hash, one of northern Thailand's most established kennels. Men only. Bus from Thapae Gate.",
      latitude: 18.79, longitude: 98.99,
    },
    {
      kennelCode: "cgh3", shortName: "CGH3", fullName: "Chiang Mai Gentleman's Hash House Harriers", // "Chiangmai Gentleman's Hash (CGH3)" (#3259)
      region: "Chiang Mai", country: "Thailand",
      website: "http://www.chiangmaihhh.com/cgh3-hareline/",
      contactEmail: "cmhashing@gmail.com",
      facebookUrl: "https://www.facebook.com/chiangmaihashhouseharriershhh/",
      mailingListUrl: "mailto:chiang-mai-male-hash+subscribe@googlegroups.com",
      foundedYear: 2020,
      // #3260: the hareline went weekly in late 2026 (Mondays 7 and 14 Dec, runs #275-#276).
      scheduleDayOfWeek: "Monday", scheduleFrequency: "Weekly",
      scheduleTime: "5:00 PM",
      scheduleNotes: "Weekly Monday runs. Male only, BYO hash. Bus from Loi Kroh Soi 3.",
      description: "Chiang Mai's weekly gentlemen's hash. BYO beer, water, chair. Bus from Loi Kroh Soi 3, Monta Hotel area.",
      latitude: 18.79, longitude: 98.99,
    },
    {
      kennelCode: "ch4-cm", shortName: "CH4", fullName: "Chiang Mai Happy Hash House Harriers",
      region: "Chiang Mai", country: "Thailand",
      website: "http://www.chiangmaihhh.com/ch4-hareline/",
      contactEmail: "cmhashing@gmail.com",
      facebookUrl: "https://www.facebook.com/chiangmaihashhouseharriershhh/",
      mailingListUrl: "mailto:cmhashing+subscribe@googlegroups.com",
      hashCash: "350 Baht (plus 50 Baht for the bus)",
      scheduleDayOfWeek: "Thursday", scheduleFrequency: "Weekly",
      scheduleTime: "5:00 PM",
      scheduleNotes: "Weekly Thursday runs. Bus pickup 3:50 PM from McDonalds Thapae Gate. Twinned with Scarborough Happy Hash (SH4).",
      description: "Chiang Mai's Thursday 'Happy Hash' — mixed, named for its emphasis on keeping spirits high and the relaxed feel of the circle.",
      latitude: 18.79, longitude: 98.99,
    },
    {
      kennelCode: "csh3", shortName: "CSH3", fullName: "Chiang Mai Saturday Hash House Harriers",
      region: "Chiang Mai", country: "Thailand",
      website: "http://www.chiangmaihhh.com/csh3-hareline/",
      contactEmail: "cmhashing@gmail.com",
      facebookUrl: "https://www.facebook.com/chiangmaihashhouseharriershhh/",
      mailingListUrl: "mailto:cmhashing+subscribe@googlegroups.com",
      hashCash: "350 Baht (plus 50 Baht for the bus)",
      foundedYear: 1991,
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Weekly",
      scheduleTime: "5:00 PM",
      scheduleNotes: "Weekly Saturday runs. Bus pickup 3:50 PM from McDonalds Thapae Gate.",
      description: "Chiang Mai's Saturday hash. Mixed, regularly attracting 30-40 runners, walkers and short cutters.",
      latitude: 18.79, longitude: 98.99,
    },
    {
      kennelCode: "cbh3-cm", shortName: "CBH3", fullName: "Chiang Mai Bunny Hash House Harriers",
      region: "Chiang Mai", country: "Thailand",
      website: "http://www.chiangmaihhh.com/cbh3-hareline/",
      contactEmail: "cmhashing@gmail.com",
      facebookUrl: "https://www.facebook.com/chiangmaihashhouseharriershhh/",
      hashCash: "350 Baht max",
      foundedYear: 2001,
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Monthly",
      scheduleTime: "5:00 PM",
      scheduleNotes: "Last Sunday of the month. Ladies hash founded 2001 by Snowflake. Visitors welcome, men too.",
      description: "Chiang Mai's monthly women's hash, founded in 2001. Amazing Bunny camaraderie, delicious food, fun raffle prizes.",
      latitude: 18.79, longitude: 98.99,
    },
    {
      // Hareline chiangmaih3.com/hareline.php?hid=5; runs come from the Chiang Mai Hash Google Calendar.
      kennelCode: "cdh3-cm", shortName: "CDH3", fullName: "Chiang Mai Diamond Hash House Harriettes",
      region: "Chiang Mai", country: "Thailand",
      website: "https://www.chiangmaih3.com/hareline.php?hid=5",
      // Calendar runs #87-#91 (Sep 2026 - Jan 2027) all fall on the second Tuesday at 4:30 PM.
      scheduleDayOfWeek: "Tuesday", scheduleFrequency: "Monthly",
      scheduleTime: "4:30 PM",
      scheduleNotes: "Second Tuesday of the month, 4:30 PM.",
      scheduleRules: [{ rrule: "FREQ=MONTHLY;BYDAY=2TU", startTime: "16:30", confidence: "MEDIUM" }],
      description: "Chiang Mai's monthly Tuesday Harriettes hash, one of the Chiang Mai kennels listed on chiangmaih3.com.",
      latitude: 18.79, longitude: 98.99,
    },
    {
      // Hareline chiangmaih3.com/hareline.php?hid=7; runs come from the Chiang Mai Hash Google Calendar.
      // kennelCode not "cfmh3": Chicago Full Moon has it.
      kennelCode: "cfmh3-cm", shortName: "CFMH3", fullName: "Chiang Mai Full Moon Hash House Harriers",
      region: "Chiang Mai", country: "Thailand",
      website: "https://www.chiangmaih3.com/hareline.php?hid=7",
      // Day varies with the moon: no scheduleRules (Heart of Texas / Bucharest FM precedent).
      scheduleFrequency: "Full Moon",
      scheduleTime: "6:30 PM",
      scheduleNotes: "Monthly on an evening near the full moon, usually 6:30 PM.",
      description: "Chiang Mai's monthly full-moon evening hash, one of the Chiang Mai kennels listed on chiangmaih3.com.",
      latitude: 18.79, longitude: 98.99,
    },
    {
      kennelCode: "bkk-h3", shortName: "BKK H3", fullName: "Bangkok Hash House Harriers",
      region: "Bangkok", country: "Thailand",
      website: "https://www.bangkokhhh.org",
      foundedYear: 1977, // "Hashing in Bangkok since 1977" (#3394)
      logoUrl: "https://static.wixstatic.com/media/25223b_4c0e8c8eff50496c93f9489973a4d28f~mv2.jpg",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Weekly",
      scheduleTime: "4:30 PM", // runs posted "at 1630hrs"
      scheduleRules: [{ rrule: "FREQ=WEEKLY;BYDAY=SA", startTime: "16:30", confidence: "MEDIUM" }],
      scheduleNotes: "Weekly Saturday runs. Men only.",
      description: "Bangkok's Saturday hash, men only. Runs on the outskirts of the city or nearby countryside.",
      latitude: 13.76, longitude: 100.5,
    },
    {
      kennelCode: "pattaya-h3", shortName: "Pattaya H3", fullName: "Pattaya Hash House Harriers",
      region: "Pattaya", country: "Thailand",
      website: "https://www.pattayah3.com",
      facebookUrl: "https://www.facebook.com/groups/308747049238960",
      contactEmail: "ph3.webmaster@gmail.com",
      scheduleDayOfWeek: "Monday", scheduleFrequency: "Weekly",
      scheduleTime: "3:00 PM",
      scheduleNotes: "Weekly Monday runs since 1984. Meet at Buffalo Bar, 3rd Road. Buses depart 15:00 sharp. 400 baht male / 150 baht female.",
      description: "Pattaya's original hash, founded January 7, 1984. Mixed hash running every Monday with buses to A-sites around Pattaya.",
      foundedYear: 1984,
      hashCash: "400 baht male / 150 baht female",
      logoUrl: "/kennel-logos/pattaya-h3.png",
      latitude: 12.93, longitude: 100.89,
    },
    {
      kennelCode: "bhhb", shortName: "BHHB", fullName: "Bangkok Hash House Bikers",
      region: "Bangkok", country: "Thailand",
      website: "https://www.bangkokbikehash.org",
      foundedYear: 1992, // footer: "Riding bikes and drinking beer since 1992" (#3390)
      facebookUrl: "https://www.facebook.com/groups/bangkokbikehash",
      // /about_us fee table (Saturday / Sunday / both days)
      hashCash: "Members ฿400 / ฿200 / ฿600, non-members ฿500 / ฿300 / ฿800 (Sat / Sun / both)",
      scheduleFrequency: "Monthly",
      scheduleNotes: "Usually the last weekend of the month, often a two-day trip within 2–3 hours of Bangkok. Rides of 40-50km on trails laid by hares, beers afterward.",
      description: "Bangkok's mountain bike hash. Monthly rides of 40-50km on trails laid by hares, followed by a beer circle.",
      latitude: 13.76, longitude: 100.5,
    },
    // ── Philippines (first 🇵🇭 kennel) ──
    {
      // Monday men's hash, "since 1972" (first NUMBERED trail 28 Apr 1975 —
      // run-number anchor). Bare "MH3" omitted (global collision with Miami/
      // Minneapolis/Montreal/Munich/Memphis); slug pinned to dodge the `mh3`
      // slug collision. toSlug("Manila H3") = "manila-h3".
      kennelCode: "mh3-ph", shortName: "Manila H3", fullName: "Manila Hash House Harriers",
      slug: "manila-h3",
      region: "Manila", country: "Philippines",
      website: "https://sites.google.com/site/manilah3/manila-hash-house-harriers",
      scheduleDayOfWeek: "Monday", scheduleFrequency: "Weekly",
      scheduleNotes:
        "Men's Monday hash. Time not published on the current site (inaugural numbered trail 28 Apr 1975 was 6pm Mon). Run numbers anchored on the 28 Apr 1975 first numbered trail; the pack also dates 'since 1972' (Ratcatcher's first un-numbered trail, 21 May 1972).",
      foundedYear: 1972,
      logoUrl: "/kennel-logos/mh3-ph.png",
      latitude: 14.5995, longitude: 120.9842,
      description:
        "The drinking club with a running problem — Manila's original Monday men's hash, trailing throughout Metro Manila and beyond since 1972 (first numbered trail 28 Apr 1975). Founded out of Jakarta H3 by 'Ratcatcher' from the Manila Nomad Sports Club.",
    },
    {
      kennelCode: "cebu-h3", // bare "ch3"/"CH3" is Chicago H3
      shortName: "Cebu H3",
      fullName: "Cebu Hash House Harriers",
      region: "Cebu",
      country: "Philippines",
      website: "https://cebuhash.wordpress.com/",
      facebookUrl: "https://www.facebook.com/groups/1111927273013754",
      instagramHandle: "cebu_hash_house_harriers",
      foundedYear: 1997, // /about/a-brief-history-of-cebu-hhh/: "Cebu Hash started in July 1997"
      founder: "Pothole, Stubbles & Mrs. Stubbles", // same history page; hash names only
      scheduleDayOfWeek: "Sunday",
      scheduleTime: "2:00 PM", // home: "we often meet around 2pm or sometimes earlier"
      scheduleFrequency: "Weekly",
      hashCash: "₱100 (kids free)", // home: "Registration is P100; kids are free"
      walkersWelcome: true, // home: "easy walking trails … We normally walk"
      logoUrl: "/kennel-logos/cebu-h3.jpg", // self-hosted WP site icon (JPEG 100x100; magic bytes confirmed)
      description:
        "Cebu Hash House Harriers, founded July 1997 (first run 9 August 1997) — easy, mostly walked Sunday " +
        "afternoon trails in and around Metro Cebu, its mountains and nearby islands, with an active social side. " +
        "Registration ₱100, kids free; bring your own drinks.",
      latitude: 10.3157, // Cebu City
      longitude: 123.8854,
    },
    {
      kennelCode: "sbh3-ph", // bare "sbh3" is taken
      shortName: "Subic Bay H3",
      fullName: "Subic Bay Hash House Harriers",
      region: "Subic Bay",
      country: "Philippines",
      website: "https://subicbayhash.blogspot.com",
      foundedYear: 1993, // blog header: "Subic Bay Hash House Harriers were founded on 26 July, 1993"
      scheduleDayOfWeek: "Monday",
      scheduleTime: "2:00 PM", // blog header: "Runs every Monday at 2:00 sharp!"
      scheduleFrequency: "Weekly",
      scheduleNotes: "Adult (18+) hash.",
      // logoUrl omitted — the only image is a tokenized Blogger header banner.
      description:
        "Subic Bay Hash House Harriers — an adult (18+) hash founded 26 July 1993, running every Monday at " +
        "2:00 sharp from Barrio Barretto, Olongapo City / Subic Bay. 'The Hash with a view — IT'S NICE ON ICE.'",
      latitude: 14.8639, // Barrio Barretto (cluster of run-recap start coords)
      longitude: 120.2586,
    },
    {
      kennelCode: "pgh3",
      shortName: "Puerto Galera H3",
      fullName: "Puerto Galera Hash House Harriers",
      region: "Puerto Galera",
      country: "Philippines",
      website: "https://www.pgh3.org",
      facebookUrl: "https://www.facebook.com/PuertoGaleraHash", // general-info.html
      foundedYear: 1990, // general-info.html: "Founded in October 1990 by Dave 'Moby Dick' Austin"
      // No scheduleTime: departure moves with the season (2:30–3:30 PM) and is posted per run.
      scheduleDayOfWeek: "Saturday",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Saturday afternoons from Capt'n Greggs Dive Resort, Sabang Beach; departure 2:30–3:30 PM depending on season (posted per run).",
      hashCash: "₱500 drinkers / ₱300 non-drinkers (kids under 14 free)", // upcoming-runs.html fee table
      walkersWelcome: true, // general-info.html: "two courses, one for runners and the other for walkers"
      // logoUrl omitted — the site header is a rotating banner photo, not a logo.
      description:
        "Puerto Galera Hash House Harriers — a mixed hash founded in October 1990 by 'Moby Dick', running " +
        "every Saturday afternoon from Capt'n Greggs Dive Resort on Sabang Beach. A-to-B trails of 4–6 km for" +
        " runners and walkers around Puerto Galera, Oriental Mindoro.",
      latitude: 13.5167, // Puerto Galera / Sabang Beach
      longitude: 120.9667,
    },
    // ── South Korea (first 🇰🇷 kennel: Seoul H3) ──
    {
      // "Korea's Mother Hash", men-only, est. 1972 (~run #2897 Jun 2026). Bare
      // "SH3" alias omitted (taken by summit/salemh3/sh3-wa); slug pinned to
      // dodge the `sh3` slug collision. toSlug("Seoul H3") = "seoul-h3".
      kennelCode: "sh3-kr", shortName: "Seoul H3", fullName: "Seoul Hash House Harriers",
      slug: "seoul-h3",
      region: "Seoul", country: "South Korea",
      website: "https://seoulhash.com",
      scheduleDayOfWeek: "Saturday", scheduleTime: "4:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes:
        "Korea's Mother Hash, men-only. Historically a Wednesday-evening hash (1979 Arirang article); current runs are Saturday afternoon (~16:00) with a seasonally-shifting start time. Run #2898 as of Jun 2026.",
      foundedYear: 1972,
      hashCash: "₩10,000",
      logoUrl: "https://seoulhash.com/images/shhh_logo_120.png",
      latitude: 37.5665, longitude: 126.978,
      description:
        "Korea's Mother Hash — the original Seoul men's hash, \"Only Half A Mind\" on Freedom's Frontier, trailing the hills and rice paddies around Seoul since 1972. A drinking club with a running problem.",
    },
    // ── Nepal (first 🇳🇵 kennel: Himalayan H3, Kathmandu) ──
    {
      // "Nepal's only hash" (ECS Nepal feature), est. 1979 (~run #2521 Jun 2026).
      // Bare "HHHH" alias OMITTED (taken by h6 Hollyweird) and bare "H4" OMITTED
      // (collides with kennelCode h4 Hangover + hockessin/h4-tx aliases); used the
      // qualified "HHHH Nepal" instead. toSlug("Himalayan H3") = "himalayan-h3".
      kennelCode: "himalayan-h3", shortName: "Himalayan H3", fullName: "Himalayan Hash House Harriers",
      slug: "himalayan-h3",
      region: "Kathmandu", country: "Nepal",
      website: "https://himalayanhash.run/",
      facebookUrl: "https://www.facebook.com/groups/337430216422725/",
      scheduleDayOfWeek: "Saturday", scheduleTime: "3:00 PM", scheduleFrequency: "Weekly",
      foundedYear: 1979,
      // 2010 ECS Nepal figure (Rs 250 beer / Rs 100 soft) — current site publishes
      // no fee; may be dated.
      hashCash: "NPR 250 (beer drinkers) / NPR 100 (soft drinkers)",
      dogFriendly: true,
      walkersWelcome: true,
      logoUrl: "/kennel-logos/himalayan-h3.png",
      latitude: 27.7172, longitude: 85.324,
      description:
        "Nepal's original (and, per local press, only) hash — \"a drinking club with a running problem\" founded in Kathmandu in 1979. The Himalayan Hash House Harriers (HHHH / H4) run every Saturday afternoon at outlying venues around the Kathmandu Valley, walkers and dogs welcome.",
    },
    // ── Cambodia (first 🇰🇭 kennel) ──
    {
      // First Cambodia kennel. kennelCode == slug == "phnom-penh-h3" (descriptive
      // city slug; toSlug("P2H3") would be the ambiguous "p2h3"). "PPH3" alias
      // OMITTED — already a pph4 (Pikes Peak) alias. foundedYear left blank
      // (unverifiable; do not infer from run #1841). dogFriendly not stated.
      kennelCode: "phnom-penh-h3", shortName: "P2H3", fullName: "Phnom Penh Hash House Harriers",
      slug: "phnom-penh-h3",
      region: "Phnom Penh", country: "Cambodia",
      website: "https://www.p2h3.com/",
      facebookUrl: "https://www.facebook.com/groups/p2h3cambodia/",
      twitterHandle: "phnompenhh3",
      scheduleDayOfWeek: "Sunday", scheduleTime: "1:30 PM", scheduleFrequency: "Weekly",
      hashCash: "USD10 (expats) / USD7 (Khmer) — includes transport & beverages",
      walkersWelcome: true,
      logoUrl: "/kennel-logos/phnom-penh-h3.png",
      latitude: 11.5564, longitude: 104.9282,
      description:
        "The Phnom Penh Hash House Harriers (P2H3) are a \"drinking club with a running problem\" that runs and walks the countryside around Phnom Penh every Sunday — a country bus departs Villa Grange (~1:30 pm) to rural trails (run ~6-10 km / walk ~4-6 km), then a circle and the On-On. Family-friendly; walkers and non-drinkers welcome.",
    },
    // ── Laos (first 🇱🇦 kennels: VH3 est. 1981 + its Saturday bush and monthly bike hashes) ──
    {
      kennelCode: "vh3-la", // bare "vh3" is Victoria H3 (BC)
      shortName: "VH3 Vientiane",
      fullName: "Vientiane Hash House Harriers",
      region: "Vientiane",
      country: "Laos", // canonical NAME — code "LA" lives in region.ts
      website: "https://hashlaos.com",
      facebookUrl: "https://www.facebook.com/groups/Laoshhh", // FB group "Laos Hash House Harriers" (handoff-cited)
      foundedYear: 1981, // home: "held its first run on Monday, 13th April 1981"
      scheduleDayOfWeek: "Monday",
      scheduleTime: "5:30 PM", // /monday-map/: "A2B 5:30 departure"
      scheduleFrequency: "Weekly",
      hashCash: "Pay as you go", // /monday-map/: "pay as you go"
      description:
        "The Vientiane Hash House Harriers, founded by Doug Stewart & Tom Holbrook with a first run on " +
        "13 April 1981 — the flagship Lao hash, with a weekly Monday-evening A-to-B town run in and around Vientiane.",
      latitude: 17.9757, // Vientiane centroid
      longitude: 102.6331,
    },
    {
      kennelCode: "vbh3-la",
      shortName: "VBH3 Vientiane",
      fullName: "Vientiane Bush Hash House Harriers",
      region: "Vientiane",
      country: "Laos",
      website: "https://hashlaos.com/saturday-bush-hash/",
      foundedYear: 1998, // /saturday-bush-hash/: "The first run was held on 14th June 1998"
      scheduleDayOfWeek: "Saturday",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Late-afternoon countryside run (time posted weekly, e.g. 4:30 PM).",
      hashCash: "Falang 70,000 Kip (80,000 first-timers) / Lao 30,000 Kip", // /saturday-bush-hash/
      description:
        "Vientiane's Saturday countryside 'bush' hash, formed in 1998 by six VH3 members who wanted a weekend " +
        "run in the countryside rather than the suburbs; the first run was held on 14 June 1998.",
      latitude: 17.9757,
      longitude: 102.6331,
    },
    {
      kennelCode: "vbikeh3-la",
      shortName: "Vientiane Bike Hash",
      fullName: "Vientiane Bike Hash",
      region: "Vientiane",
      country: "Laos",
      website: "https://hashlaos.com/monthly-bicycle-hash/",
      foundedYear: 2010, // /monthly-bicycle-hash/: "inaugural Bike Hash Run # 1 was held on 30th May 2010"
      scheduleDayOfWeek: "Sunday",
      scheduleTime: "9:30 AM", // /monthly-bicycle-hash/: "we start at the JOMA Cafe … at 9:30 am"
      scheduleFrequency: "Monthly",
      scheduleNotes: "Last Sunday of the month (sometimes moved); starts at JOMA Cafe near the Nam Phu Fountain.",
      scheduleRules: [{ rrule: "FREQ=MONTHLY;BYDAY=-1SU", startTime: "09:30", confidence: "MEDIUM" }],
      hashCash: "250,000 Kip", // /monthly-bicycle-hash/: includes drinks at the beer stops and lunch
      description:
        "The VH3 Monthly Bicycle Hash — an out-of-town bike hash founded by 'Mother Trucker', with Run #1 on " +
        "30 May 2010; held on the last Sunday of the month.",
      latitude: 17.9757,
      longitude: 102.6331,
    },
    {
      // First Vietnam kennel. kennelCode == slug == "saigon-h3" (descriptive city
      // slug; bare "SH3" is globally taken by summit / sh3-wa / salemh3, so it is
      // OMITTED from the aliases too). Founded 26 Aug 1990 (history page +
      // corroborated by run #1844 = "Saigon H3 36th Birthday Run" on 2026-08-30).
      // dogFriendly not stated.
      kennelCode: "saigon-h3", shortName: "Saigon H3", fullName: "Saigon Hash House Harriers",
      region: "Ho Chi Minh City", country: "Vietnam",
      website: "https://saigonhashers.com/",
      facebookUrl: "https://www.facebook.com/groups/saigonhash/",
      scheduleDayOfWeek: "Sunday", scheduleTime: "1:30 PM", scheduleFrequency: "Weekly",
      foundedYear: 1990,
      hashCash: "VND 300,000 (bus trip) / VND 150,000 (city run); Vietnamese VND 200,000 - includes transport, beverages & snack",
      walkersWelcome: true,
      logoUrl: "/kennel-logos/saigon-h3.png",
      latitude: 10.7769, longitude: 106.7009,
      description:
        "The Saigon Hash House Harriers (est. 1990) are a \"drinking club with a running problem\" welcoming Vietnamese, expats and tourists of all abilities. Most Sundays a Hash bus departs the Caravelle Hotel in District 1 at 1:30 pm sharp for running (6-10 km) and walking (4-5 km) trails in the countryside around Ho Chi Minh City, then a circle and the On-On. Family-friendly; non-drinkers and walkers welcome.",
    },
    {
      // Vietnam's second kennel (sibling of Saigon H3). The "Traditional" Hanoi
      // H3 (est. 1991) — a breakaway from the original Hanoi Hash (hanoihash.com,
      // not yet onboarded). kennelCode == slug == "hanoi-h3" (descriptive city
      // slug; bare "HH3"/"HHH" omitted as collision-prone). dogFriendly not stated.
      // Day is constant (Saturday); only the bus time shifts seasonally, so the
      // two scheduleRules MUST keep disjoint BYMONTH to stay distinct on the
      // (kennelId, rrule, source) upsert key (same-weekday seasonal precedent).
      kennelCode: "hanoi-h3", shortName: "Hanoi H3", fullName: "Traditional Hanoi Hash House Harriers",
      region: "Hanoi", country: "Vietnam",
      website: "https://hanoih3.com/",
      facebookUrl: "https://www.facebook.com/share/g/15MXBsKKkM/",
      scheduleDayOfWeek: "Saturday",
      scheduleTime: "2:00 PM", // 12-hr seed fallback (summer); scheduleRules is authoritative
      scheduleFrequency: "Weekly",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=SA;BYMONTH=4,5,6,7,8,9,10", startTime: "14:00", label: "Summer", validFrom: "04-01", validUntil: "10-31", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SA;BYMONTH=11,12,1,2,3", startTime: "13:30", label: "Winter", validFrom: "11-01", validUntil: "03-31", displayOrder: 1 },
      ],
      foundedYear: 1991,
      hashCash: "200,000 VND (first-timer's patch included; covers transport, beers, water, soft drinks & finger food; children under 5 free)",
      walkersWelcome: true,
      logoUrl: "/kennel-logos/hanoi-h3.png", // self-hosted from hanoih3.com/wp-content/uploads/2024/08/header-for-web-1-1.png; ext confirmed by magic bytes
      contactEmail: "truongnhungr1981@yahoo.com",
      latitude: 21.0278, longitude: 105.8342,
      description:
        "The Traditional Hanoi Hash House Harriers (est. 1991) are a \"drinking club with a running problem\" meeting every Saturday afternoon in Hanoi. A bus departs central pickup points (Hoan Kiem old quarter + Ba Dinh) - 14:00 in summer, 13:30 in winter - for running (~8 km) and walking (~6 km) trails in the green countryside around Hanoi, then a participatory circle, hash songs and the On-On. Family-friendly; walkers and non-drinkers welcome.",
    },
    // ── Nevada + Utah (US gap fill) ──
    {
      kennelCode: "lv-h3", shortName: "Las Vegas H3", fullName: "Las Vegas Hash House Harriers",
      region: "Las Vegas, NV",
      website: "https://lvh3.org",
      logoUrl: "/kennel-logos/lvh3.jpg",
      // The kennel describes itself as "running since the 1990s" without a
      // precise year. 1990 is the earliest year that copy supports — picking
      // it over leaving the column null avoids the misleading "1 YEAR ACTIVE"
      // UI stat (issue #1481). Revise if a more precise founding is found.
      foundedYear: 1990,
      hashCash: "$5",
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly",
      // Start time alternates seasonally: summer-half (Onniversary→RDR, ~Apr–Oct)
      // is 5:00 PM show / 5:30 PM go; winter-half (RDR→Onniversary, ~Oct–Apr)
      // is 3:00 PM show / 3:30 PM go. Leave scheduleTime unset to avoid asserting
      // one value year-round.
      scheduleNotes: "1st, 3rd, and 5th Saturdays. Start times shift seasonally: 5:00 PM in summer, 3:00 PM in winter.",
      description: "Las Vegas's main hash kennel, running since the 1990s. Biweekly trails through Vegas-area desert and shiggy.",
      latitude: 36.17, longitude: -115.14,
    },
    {
      kennelCode: "ass-h3", shortName: "ASS H3", fullName: "Atomic Shit Show Hash House Harriers",
      region: "Las Vegas, NV",
      website: "https://lvh3.org/vegas-hashes/atomic-shit-show-hash-house-harriers/",
      facebookUrl: "https://www.facebook.com/groups/ASSH3",
      logoUrl: "https://lvh3.org/wp-content/uploads/2019/03/assh3.jpg",
      scheduleDayOfWeek: "Friday", scheduleFrequency: "Biweekly",
      scheduleTime: "7:30 PM",
      scheduleNotes: "2nd/4th Fridays at 7:30 PM. Events at lvh3.org.",
      hashCash: "$7",
      foundedYear: 2018,
      description: "Las Vegas's Friday hash — the Atomic Shit Show. Biweekly trails on 2nd and 4th Fridays.",
      latitude: 36.17, longitude: -115.14,
    },
    {
      kennelCode: "reno-h3", shortName: "Reno H3", fullName: "Reno Hash House Harriers",
      region: "Reno, NV",
      website: "https://www.renoh3.com",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Schedule varies — check renoh3.com for upcoming trails. Mix of Saturday and weekday runs.",
      description: "Reno's hash kennel in northern Nevada. Trail details and run schedule posted on renoh3.com.",
      latitude: 39.53, longitude: -119.81,
    },
    {
      kennelCode: "wasatch-h3", shortName: "Wasatch H3", fullName: "Wasatch Hash House Harriers",
      region: "Salt Lake City, UT",
      website: "https://www.whoremanh3.com",
      facebookUrl: "https://facebook.com/groups/UtahH3", // #2644: Utah H3 umbrella group, linked from whoremanh3.com/utah-kennels/
      scheduleDayOfWeek: "Saturday", scheduleFrequency: "Biweekly",
      scheduleTime: "10:45 AM",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", anchorDate: "2026-05-30", startTime: "10:45" }],
      scheduleNotes: "Every other Saturday at 10:45 AM. Part of the Whoreman H3 umbrella in SLC.",
      description: "Salt Lake City's biweekly Saturday hash. Part of the Whoreman H3 network covering all SLC hashing.",
      latitude: 40.76, longitude: -111.89,
    },
    {
      kennelCode: "lds-h3", shortName: "LDS H3", fullName: "Lotsa Damn Shiggy Hash House Harriers",
      region: "Salt Lake City, UT",
      website: "https://www.whoremanh3.com",
      logoUrl: "/kennel-logos/lds-h3.jpg",
      scheduleDayOfWeek: "Thursday", scheduleFrequency: "Weekly",
      scheduleTime: "6:00 PM",
      scheduleNotes: "Weekly Thursday evenings at 6 PM. Part of the Whoreman H3 umbrella.",
      foundedYear: 2011,
      hashCash: "$5",
      description: "LDS H3 (Lotsa Damn Shiggy) — Salt Lake City's weekly Thursday evening hash. NOT a religious organization. Hash cash is $5.",
      latitude: 40.76, longitude: -111.89,
    },
    {
      kennelCode: "slosh-h3", shortName: "SLOSH H3", fullName: "Salt Lake Old School Hash House Harriers",
      region: "Salt Lake City, UT",
      website: "https://www.whoremanh3.com",
      logoUrl: "https://www.whoremanh3.com/wp-content/uploads/2024/02/SLOSH-300x286.jpg",
      facebookUrl: "https://facebook.com/groups/UtahH3",
      hashCash: "$7 cash or $6.90 Venmo (virgins free)",
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Monthly",
      scheduleTime: "10:00 AM",
      scheduleNotes: "Monthly Sunday runs at 10 AM. Part of the Whoreman H3 umbrella.",
      description: "SLOSH — Salt Lake Old School Hash. Monthly Sunday morning trails.",
      latitude: 40.76, longitude: -111.89,
    },
    {
      kennelCode: "slut-h3", shortName: "SL,UT Discovery", fullName: "SL,UT Discovery Hash House Harriers",
      // #2308: explicit slug — toSlug("SL,UT Discovery") now correctly strips the comma to
      // "sl-ut-discovery", but the stored row predates that fix and needs a one-time correction
      // (see companion data migration). Pin it explicitly so it can never drift back.
      slug: "sl-ut-discovery",
      region: "Salt Lake City, UT",
      website: "https://www.whoremanh3.com",
      scheduleFrequency: "Monthly",
      scheduleNotes: "Full moon runs — dates vary. Part of the Whoreman H3 umbrella.",
      description: "SL,UT Discovery H3 — Salt Lake City's full-moon hash. Trails on or near each full moon.",
      latitude: 40.76, longitude: -111.89,
    },
    // ── New Zealand (Phase 1: Auckland + Christchurch + Hamilton/Waikato + Wellington founders) ──
    {
      kennelCode: "christchurch-h3", shortName: "CHH3", fullName: "Christchurch Hash House Harriers",
      region: "Christchurch, NZ", country: "New Zealand",
      website: "https://christchurchhash.net.nz",
      facebookUrl: "https://www.facebook.com/groups/155409764478320/",
      foundedYear: 1979,
      scheduleDayOfWeek: "Monday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      hashCash: "$7 (includes food)",
      scheduleNotes: "Weekly Monday evening runs at 6:30 PM. Camps and weekend-away events posted at christchurchhash.net.nz/events.",
      description: "Founded 12 November 1979, Christchurch's first hash kennel and the oldest South Island hash. Weekly Monday evening runs across the Canterbury region with periodic weekend-away camps.",
      latitude: -43.5321, longitude: 172.6362,
    },
    {
      kennelCode: "garden-city-h3", shortName: "GCH3", fullName: "Garden City Hash House Harriers",
      region: "Christchurch, NZ", country: "New Zealand",
      website: "https://gardencityhash.co.nz",
      foundedYear: 1984,
      hashCash: "$7 (at hare's home)",
      scheduleDayOfWeek: "Tuesday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Tuesday evenings at 6:30 PM. Hareline (Receding Hareline) maintained on the homepage with run number, date, hares, and location.",
      description: "Founded 1984 when Christchurch H3 outgrew its single weekly slot. Garden City takes the Tuesday evening slot with a continuously maintained hareline and ~2,300+ runs to date.",
      latitude: -43.5321, longitude: 172.6362,
    },
    {
      kennelCode: "hibiscus-h3", shortName: "Hibiscus H3", fullName: "Hibiscus Hash House Harriers",
      region: "Auckland, NZ", country: "New Zealand",
      website: "https://www.edmondsfamily.co.nz/community/hibiscus-hhh",
      foundedYear: 1987,
      hashCash: "Free",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Monday evenings at 6:30 PM on Auckland's Hibiscus Coast (Orewa). Trail list posted as a public schedule.",
      description: "Hibiscus Coast hash kennel covering Orewa, Whangaparaoa, and the northern Auckland coast. Weekly Monday evening trails since 1987. No fees, no committee — an optional post-run meal and drinks are pay-as-you-go.",
      latitude: -36.5868, longitude: 174.6968,
    },
    {
      kennelCode: "tokoroa-h3", shortName: "Tokoroa H3", fullName: "Tokoroa Hash House Harriers",
      region: "Hamilton, NZ", country: "New Zealand",
      facebookUrl: "https://www.facebook.com/TokoroaHHH",
      foundedYear: 1983,
      scheduleFrequency: "Weekly",
      scheduleNotes: "Dual schedule: Wednesday 6pm during NZ daylight savings (Oct–Mar), Sunday 4pm in winter (Apr–Sep). Trail start locations posted on Facebook each week.",
      description: "Founded 1983, restarted 2009 — Waikato's Tokoroa hash. Seasonal schedule: Wednesday evenings in summer, Sunday afternoons in winter. Trail announcements posted on Facebook.",
      latitude: -38.223, longitude: 175.8627,
    },
    {
      kennelCode: "t3h3-nz", shortName: "T3H3", fullName: "Thirsty Thursday Taniwha Hash House Harriers",
      region: "Wellington, NZ", country: "New Zealand",
      facebookUrl: "https://www.facebook.com/ThirstyThursdayTaniwhaH3",
      foundedYear: 2016,
      scheduleDayOfWeek: "Thursday", scheduleTime: "6:30 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "2nd Thursday of every month at 6:30 PM. ~5km trails near public transport. Founded 26 May 2016.",
      description: "Wellington's monthly Thursday hash. Short urban trails (~5km) accessible by public transport, focused on inclusivity and post-run drinks.",
      latitude: -41.2866, longitude: 174.7756,
    },
    {
      kennelCode: "auckland-hussies", shortName: "Auckland Hussies", fullName: "Auckland Hash House Hussies",
      region: "Auckland, NZ", country: "New Zealand",
      website: "https://aucklandhussies.co.nz",
      facebookUrl: "https://www.facebook.com/AK.HASH.HARRIETS",
      contactEmail: "trailmaster@aucklandhussies.co.nz",
      foundedYear: 1978,
      hashCash: "$15",
      scheduleDayOfWeek: "Tuesday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Tuesday evenings at 6:30 PM. Run list posted on aucklandhussies.co.nz.",
      description: "Auckland's women-founded hash, established 1978. Weekly Tuesday evening trails across Auckland with a published run list. Mixed attendance though women-led. Hash cash is $15 when starting from home or a park (pay-as-you-go at restaurants and pubs), plus $5 for drinks.",
      latitude: -36.8485, longitude: 174.7633,
    },
    {
      kennelCode: "ah3-nz", shortName: "Auckland H3", fullName: "Auckland Hash House Harriers",
      region: "Auckland, NZ", country: "New Zealand", slug: "ah3-nz",
      website: "http://www.aucklandhashhouseharriers.co.nz/",
      logoUrl: "/kennel-logos/ah3-nz.webp",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Monday evenings at 6:30 PM (occasional stated overrides, e.g. public-holiday 4pm starts). Separate runners' and walkers' trails. Upcoming runs posted on the homepage.",
      hashCash: "$20",
      foundedYear: 1970,
      contactName: "Demon",
      contactEmail: "djronson@gmail.com",
      description:
        "New Zealand's oldest hash kennel, founded 25 August 1970. Weekly Monday evening trails " +
        "(6:30 PM) across Auckland with separate runners' and walkers' trails. Hash cash $20 covers " +
        "drinks, food, and the raffle. Visitors always welcome.",
      latitude: -36.8485, longitude: 174.7633,
    },
    // ── sporty.co.nz CMS subsites — Wellington + Hamilton ──
    {
      // #1520: these fields are also UPDATE'd in
      // prisma/migrations/20260521210000_fix_nz_quick_win_profiles/migration.sql
      // because `ensureKennelRecords` only fills NULLs. Edits here must
      // update that migration (or author a follow-up) to reach prod.
      // #1571 (round 15): hashCash null-fill is in the follow-up migration
      // prisma/migrations/*_fix_profile_round_15_hashcash/migration.sql.
      kennelCode: "capital-h3-nz", shortName: "Capital H3", fullName: "Capital Hash House Harriers",
      region: "Wellington, NZ", country: "New Zealand",
      website: "https://www.sporty.co.nz/capitalh3",
      facebookUrl: "https://www.facebook.com/Capitalhhh/",
      logoUrl: "https://prodcdn.sporty.co.nz/cms/3076/logo.png",
      foundedYear: 1981,
      hashCash: "$2",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Monday evenings at 6:30 PM unless otherwise noted. Run list maintained on the homepage notices panel with run number, date, location, and hare.",
      description: "Founded 2 February 1981 by Mad Max with an inaugural run from the Thorndon Tavern (briefly in recess Nov 1981 until re-erected Sept 1983). Weekly Monday evening trails across Wellington and the wider Hutt Valley. Hash cash is $2 per run; food and drinks at the on-on are BYO.",
      latitude: -41.2866, longitude: 174.7756,
    },
    {
      // #1672: description rewritten to drop "men's" qualifier (source lede is inclusive);
      // also UPDATE'd in prisma/migrations/20260526120000_fix_profile_round_13/migration.sql
      // because ensureKennelRecords only fills NULLs.
      kennelCode: "mooloo-h3", shortName: "Mooloo H3", fullName: "Mooloo Hash House Harriers",
      region: "Hamilton, NZ", country: "New Zealand",
      website: "https://www.sporty.co.nz/mooloohhh",
      facebookUrl: "https://www.facebook.com/MoolooHHH",
      contactEmail: "c.thomsen@hotmail.co.nz",
      hashCash: "$10 NZD (covers home meal + 1 drink; pay online or cash to ShakesBeer)",
      logoUrl: "/kennel-logos/mooloo-h3.jpg",
      scheduleDayOfWeek: "Monday", scheduleTime: "6:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Roughly every 2nd Monday at 6:00 PM (year-round per the kennel's UpCumming Runs newsletter). Trails alternate setters; specific runs announced on the website.",
      description: "Fun and friendly Monday run or walk at 6 pm from Hamilton locations (roughly every 2nd Monday). Follow a trail at your own pace with us, then enjoy a meal and a free beer or wine! Plus much more — all for $10!",
      latitude: -37.787, longitude: 175.2793,
    },
    {
      // #1507: these fields are also UPDATE'd in
      // prisma/migrations/20260521210000_fix_nz_quick_win_profiles/migration.sql
      // because `ensureKennelRecords` only fills NULLs. Edits here must
      // update that migration (or author a follow-up) to reach prod.
      // #1571 (round 15): hashCash null-fill is in the follow-up migration
      // prisma/migrations/*_fix_profile_round_15_hashcash/migration.sql.
      kennelCode: "geriatrix-h3", shortName: "Geriatrix H3", fullName: "Port Nicholson Geriatrix Hash House Harriers",
      region: "Wellington, NZ", country: "New Zealand",
      website: "https://www.sporty.co.nz/geriatrixhhh",
      logoUrl: "https://prodcdn.sporty.co.nz/cms/5181/logo.gif",
      foundedYear: 1985,
      hashCash: "$2 / $4",
      scheduleDayOfWeek: "Tuesday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Tuesday evenings at 6:30 PM. Each run lists venue, hare, and a map link.",
      description: "Wellington's relaxed-pace Tuesday hash — \"the drinking club with a running problem,\" founded 24 September 1985. Shorter, accessible trails around Wellington and Lower Hutt. Hash cash is $2 (non piss-stop) or $4 (piss-stop) per run; home runs are $15–$20 (cashless, direct credit preferred).",
      latitude: -41.2866, longitude: 174.7756,
    },
    // First Africa kennel — Nairobi, Kenya. No latitude/longitude: ONH3 runs from a
    // different venue every week, so the Nairobi region centroid handles map placement.
    {
      kennelCode: "onh3", shortName: "ONH3", fullName: "Original Nairobi Hash House Harriers",
      region: "Nairobi", country: "Kenya",
      website: "https://onh3.wordpress.com/",
      facebookUrl: "https://www.facebook.com/groups/onhhh/",
      contactEmail: "onh3mismanagement@gmail.com",
      logoUrl: "/kennel-logos/onh3.jpg",
      foundedYear: 2000,
      scheduleDayOfWeek: "Monday", scheduleTime: "5:45 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Monday 5:45 PM start (registration from 5:00 PM); occasional weekend specials. Walker-friendly short route (~4 km).",
      hashCash: "KSh 900",
      description: "Founded 2000 in Nairobi, Kenya — a weekly Monday evening hash preserving the spirit of the early-1970s Nairobi Hash. Trails 4–8 km, followed by down-downs and a sit-down social dinner. 1,300+ runs since founding (1000th run in 2019), 200+ active members. KSh 900 hash cash includes dinner.",
    },
    // ===== INDONESIA =====
    // First Indonesia kennel — Bali. latitude/longitude is the Bali region
    // centroid; per-run GPS coords come from the adapter's detail-page parse.
    {
      kennelCode: "bali-hash-2", shortName: "Bali Hash 2", fullName: "Bali Hash House Harriers 2",
      region: "Bali", country: "Indonesia",
      website: "https://balihash2.com",
      facebookUrl: "https://www.facebook.com/groups/balihash2/",
      twitterHandle: "balihash2",
      logoUrl: "/kennel-logos/bali-hash-2.png",
      gm: "Gritty Balls", hareRaiser: "Skanky Toe",
      scheduleDayOfWeek: "Saturday", scheduleTime: "4:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Saturdays — arrive 30 min early to pay the run fee; runs start promptly at 4:00 PM (occasionally 3:00 PM).",
      hashCash: "Members Rp.100,000 / Non-drinkers Rp.50,000 / Visitors Rp.150,000 / Kids <15 Rp.10,000",
      description: "World-famous Bali kennel — 'a drinking club with a running problem.' Weekly Saturday-afternoon trails through rice paddies, temples and villages across Bali. Runs start promptly at 4:00 PM; run number ~1,747 as of mid-2026.",
      latitude: -8.41, longitude: 115.19,
    },
    // Second Indonesia kennel — Bandung (BHHH2). kennelCode/slug `bandung-h3`
    // per the onboarding queue; the kennel's own shortcode BHHH2 is preserved
    // as an alias. latitude/longitude is the Bandung city centroid; per-run GPS
    // comes from the Harrier Central feed (venues cluster ~ -6.81, 107.62 around
    // Lembang, north of the city).
    {
      kennelCode: "bandung-h3",
      shortName: "Bandung H3",
      fullName: "Bandung Hash House Harriers 2",
      region: "Bandung",
      country: "Indonesia",
      // No website: the handoff's bandung-hash.com is NXDOMAIN (dead), and HC
      // kennels use their own real site or none — never hashruns.org as a stand-
      // in. The live external presence is the Facebook page below; HC run data
      // already flows in via the Harrier Central source.
      facebookUrl: "https://www.facebook.com/bhhh2/",
      scheduleDayOfWeek: "Friday",
      scheduleTime: "2:30 PM",
      scheduleFrequency: "Weekly",
      foundedYear: 1984,
      hashCash: "Rp25,000",
      walkersWelcome: true,
      logoUrl: "/kennel-logos/bandung-h3.png",
      description:
        "One of Bandung's largest hashes (est. 1984). Runs every Friday afternoon on mountain trails around Lembang, Dago, Cikole, Tangkuban Perahu and Maribaya, with Short (4km), Medium (6km) and Long (10km) courses, followed by a karaoke-and-beer On-In.",
      latitude: -6.9175,
      longitude: 107.6191,
    },
    // Spain — first Spain kennel
    {
      kennelCode: "mijash3",
      shortName: "Mijas H3",
      fullName: "Mijas Hash House Harriers",
      region: "Costa del Sol",
      country: "Spain",
      website: "https://www.mijash3.com",
      scheduleDayOfWeek: "Sunday",
      scheduleFrequency: "Weekly",
      scheduleNotes:
        "Time varies seasonally (summer 'Short n Sweet' runs ~15:00; winter earlier). Originally Mondays at founding (1989), now Sundays.",
      facebookUrl: "https://www.facebook.com/groups/MijasHHH",
      contactEmail: "info@mijash3.com",
      foundedYear: 1989,
      description:
        "The Costa del Sol 'Burro Hash' — a drinking club with a running problem. Founded in 1989 by 'Flakey' (ex-Pattaya H3), Mijas HHH runs every Sunday across the hills and coast of Andalucía. 30+ years and 2000+ runs on.",
      logoUrl: "/kennel-logos/mijash3.gif",
      latitude: 36.5959,
      longitude: -4.6377,
    },
    // Spain — Madrid (2nd Spain kennel; bare "MH3" omitted — global collision)
    {
      kennelCode: "madrid-h3",
      shortName: "Madrid H3",
      fullName: "Madrid Hash House Harriers",
      region: "Madrid",
      country: "Spain",
      website: "https://madridhhh.com",
      facebookUrl: "https://www.facebook.com/MadridH3/",
      instagramHandle: "madridh3",
      foundedYear: 1984,
      hashCash: "5€ (+2€ for a lift)",
      // scheduleRules is authoritative; flat fields kept as legacy fallback.
      scheduleDayOfWeek: "Sunday",
      scheduleTime: "1:00 PM",
      scheduleFrequency: "Weekly",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=SU", startTime: "13:00", label: "Sunday run", displayOrder: 0 },
        { rrule: "FREQ=MONTHLY;BYDAY=1FR", startTime: "20:00", label: "Monthly Friday city run", displayOrder: 1 },
      ],
      logoUrl: "/kennel-logos/madrid-h3.png",
      latitude: 40.4168,
      longitude: -3.7038,
      description:
        "The drinking club with a running problem — Madrid's hash since 1984, running every Sunday at 13:00 in the countryside around Madrid plus a monthly Friday city run.",
    },
    // France — first France kennels (Paris H3 + sister Sans Clue H3, one shared Meetup)
    {
      kennelCode: "paris-h3",
      shortName: "Paris H3",
      fullName: "Paris Hash House Harriers",
      region: "Paris",
      country: "France",
      website: "https://sanscluehash.fr/",
      facebookUrl: "https://www.facebook.com/groups/sanscluehhh",
      scheduleDayOfWeek: "Saturday",
      scheduleTime: "2:00 PM",
      scheduleFrequency: "Biweekly",
      foundedYear: 1981,
      // Jointly-held Grand Master per the 2026 sanscluehash.fr Misman page
      // ("Grand Masters - Paris H3: Bearded Clam and Gasbag"). Joint Master
      // (The Anarchist) and Hare Raisers ("Open!") are separate/vacant roles. (#1974)
      gm: "Bearded Clam and Gasbag",
      hashCash: "5 €",
      walkersWelcome: true,
      description:
        "Paris's original hash, founded 1981 — France's first recorded H3. A drinking club with a running problem exploring Paris and its surroundings on alternating Saturdays, with at least one beer stop along the way. Most trails walker-friendly.",
      logoUrl: "/kennel-logos/paris-h3.jpg",
      latitude: 48.8566,
      longitude: 2.3522,
    },
    {
      kennelCode: "sans-clue-h3",
      shortName: "Sans Clue H3",
      fullName: "Sans Clue Hash House Harriers",
      region: "Paris",
      country: "France",
      website: "https://sanscluehash.fr/",
      facebookUrl: "https://www.facebook.com/groups/sanscluehhh",
      scheduleDayOfWeek: "Sunday",
      scheduleTime: "2:00 PM",
      scheduleFrequency: "Biweekly",
      // foundedYear unset: only a medium-confidence inference (~1993, from a 25th-birthday-Apr-2018
      // mention, no primary club source). Add it once a milestone post or club source confirms it,
      // rather than seeding an unverified year as canonical user-facing metadata.
      hashCash: "5 €",
      walkersWelcome: true,
      // #1974: the "~1993" inference is Sans Clue's OWN founding year (25th
      // birthday Apr 2018), not Paris H3's. The prior wording "Paris H3 (est.
      // ~1993)" cross-wired it onto Paris H3 — which is the 1981 original.
      // Reattributed here so the two records no longer contradict.
      description:
        "Sister hash to Paris H3 (France's original 1981 kennel), itself running alternating Sundays around central Paris since around 1993. A-to-B trails set by a hare, beer stops along the way, most trails walker-friendly. 'Sans Clue' = without a clue.",
      // Shared club image (parish3-schhh Meetup group) — no distinct Sans Clue logo found on sanscluehash.fr.
      logoUrl: "/kennel-logos/sans-clue-h3.jpg",
      latitude: 48.8566,
      longitude: 2.3522,
    },
    // Toulouse (first Toulouse kennel) — HC batch
    { kennelCode: "toulouse-h3", shortName: "Toulouse H3", fullName: "Toulouse Hash House Harriers",
      region: "Toulouse", country: "France", website: "https://toulousehash.com", facebookUrl: "https://www.facebook.com/ToulouseHHH",
      contactEmail: "contact@toulousehash.com", // #2608: toulousehash.com/hash-contacts/
      logoUrl: "/kennel-logos/toulouse-h3.avif", scheduleDayOfWeek: "Sunday", scheduleFrequency: "Monthly",
      scheduleNotes: "Monthly, second Sunday (date can shift). Family-oriented — runners and walkers of all ages.",
      hashCash: "€5", foundedYear: 2002,
      description: "Toulouse's family-oriented monthly hash, founded October 2002.",
      latitude: 43.6047, longitude: 1.4442 },
    // Lyon (Rhône valley) — HC config-only
    { kennelCode: "lh3-fr", // bare "lh3" = London H3, "lh3-fl" = Lakeland, "lh3-cin" = Licking Valley → region-suffixed
      shortName: "Lyon H3", // slug → lyon-h3 (NOT "LH3", which slugifies to the taken "lh3")
      fullName: "Lyon Hash House Harriers",
      region: "Lyon", country: "France", website: "https://lyonh3.blogspot.com/",
      logoUrl: "/kennel-logos/lh3-fr.png", scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM",
      scheduleFrequency: "Biweekly", scheduleNotes: "Weekend afternoons, roughly biweekly (irregular). Per-run times flow from Harrier Central.",
      hashCash: "5€", foundedYear: 2024, // HC run #1 "Inaugural run in Confluence" (2024-11-02)
      description: "A drinking club with a running problem, running in and around Lyon, France.",
      latitude: 45.764, longitude: 4.8357 },
    // Montpellier / Hérault (Agde / Sète) — HC config-only
    { kennelCode: "heraultics", shortName: "Heraultics H3", fullName: "Heraultics Hash House Harriers",
      region: "Montpellier", country: "France", website: "https://heraulticsh3.blogspot.com/", facebookUrl: "https://www.facebook.com/HeraulticsH3/",
      logoUrl: "/kennel-logos/heraultics.png", scheduleDayOfWeek: "Saturday", scheduleTime: "2:00 PM",
      scheduleFrequency: "Sporadic", scheduleNotes: "Runs sporadically (roughly quarterly) across the Hérault — Montpellier, Agde and Sète. Per-run times flow from Harrier Central.",
      hashCash: "5€", foundedYear: 2020, // blog Run #1 report (Jan 2020)
      description: "We are a drinking club with a running problem, running sporadically in the south of France Hérault region, through mountains, vineyards, valleys, to the beach!",
      latitude: 43.6108, longitude: 3.8767 },
    // ===== SOUTH AMERICA =====
    // First South American kennel — Asunción, Paraguay. latitude/longitude is the
    // Asunción city centroid; per-run start coords come from the adapter's embed-map parse.
    {
      kennelCode: "asu-h3", shortName: "Asunción H3", fullName: "Asunción Hash House Harriers",
      slug: "asuncion-h3", // explicit: toSlug("Asunción H3") mangles the accented ó → "asunci-n-h3"
      region: "Asunción", country: "Paraguay",
      website: "https://asuncionh3.wordpress.com/",
      facebookUrl: "https://www.facebook.com/groups/1254316384994089", // footer "Facebook" link (#1959)
      instagramHandle: "asuncionh3",
      logoUrl: "/kennel-logos/asu-h3.png",
      foundedYear: 2021,
      gm: "Ban The Cock (Eric)", // contact page header (#1959)
      scheduleDayOfWeek: "Saturday", scheduleTime: "4:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Biweekly Saturday run/walk; start time shifts seasonally (~13:30–17:30 meet, southern-hemisphere winter/summer). Each post lists the exact meet and trail-start time.",
      hashCash: "₲10,000 (PYG, cash only)",
      walkersWelcome: true,
      description: "Third iteration of the Asunción Hash House Harriers (founded 5 Dec 2021), a biweekly run/walk hash exploring the parks and streets in and around Paraguay's capital. \"Running, walking and socializing.\"",
      latitude: -25.2637,
      longitude: -57.5759,
    },
    // ===== BRAZIL =====
    // First Brazil kennel — Brasília H3, hashing since 1989. shortName is the
    // ASCII "Brasilia H3" (the kennel writes it without the accent) → toSlug =
    // "brasilia-h3", clean, no accent-mangling, so no explicit slug override.
    // scheduleTime/hashCash/logoUrl intentionally omitted — unverified, do not invent.
    // latitude/longitude is the Brasília city centroid; runs carry no per-event coords.
    {
      kennelCode: "brasilia-h3", shortName: "Brasilia H3", fullName: "Brasilia Hash House Harriers",
      region: "Brasília, Brazil", country: "Brazil",
      website: "https://brasiliah3.blogspot.com",
      // Sidebar "Brasilia H3 Facebook Page" link points to the groups URL, not
      // the page URL HT previously had (#1980). Seed merge is fill-null only, so
      // the existing prod value is corrected by the one-shot in the backfill.
      facebookUrl: "https://www.facebook.com/groups/BrasiliaH3",
      foundedYear: 1989,
      scheduleDayOfWeek: "Sunday", scheduleFrequency: "Biweekly",
      walkersWelcome: true,
      description: "Brasília's hash kennel — running and walking 5–7 km trails around Brazil's capital since 1989, with biweekly Sunday runs that always end at the beer stop.",
      latitude: -15.793,
      longitude: -47.882,
    },
    // Brazil's 2nd kennel — São Paulo (HC batch)
    { kennelCode: "bnh3", shortName: "Brazil Nuts H3", fullName: "Brazil Nuts Hash House Harriers",
      region: "São Paulo", country: "Brazil", logoUrl: "/kennel-logos/bnh3.avif",
      website: "https://sites.google.com/site/bnhhhsp", // kennel-owned Google Site (points at the FB group)
      facebookUrl: "https://www.facebook.com/groups/bnhhh/",
      foundedYear: 2000, // hashrego.com/kennels/BrazilNuts: "BrazilNuts (Est. 2000)"
      scheduleFrequency: "Monthly", scheduleTime: "11:00 AM",
      scheduleNotes: "Monthly São Paulo trail (gotothehash: ~3rd Saturday; observed run days vary). Details on Harrier Central.",
      hashCash: "R$35", description: "São Paulo's monthly English-speaking hash — the second Brazilian kennel after Brasília.",
      latitude: -23.5558, longitude: -46.6396 },
    // Brazil's 3rd kennel / first Rio de Janeiro (HC batch-6)
    {
      kennelCode: "rioh3", shortName: "Rio H3", fullName: "Rio Hash House Harriers",
      region: "Rio de Janeiro", country: "Brazil",
      // No website: the only historical site (riohhh.multiply.com) is on defunct multiply.com;
      // rioh3.com/riohhh.com don't resolve. The live external presence is the Facebook group.
      facebookUrl: "https://www.facebook.com/groups/riohash/",
      instagramHandle: "rioh3_official",
      logoUrl: "/kennel-logos/rioh3.avif",
      scheduleDayOfWeek: "Saturday", scheduleTime: "3:00 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "Monthly Saturday-afternoon trail (~3:00 PM) through Rio de Janeiro, often starting from a metro station (Leblon / São Conrado / Copacabana). See the Rio Full Moon H3 sibling for the full-moon runs.",
      hashCash: "R$30", // HC price 30; currency inferred BRL
      foundedYear: 2000, // Half-Mind #35: first run 1993, dormant from 1995, re-founded 2000 (#3058)
      description: "The Rio de Janeiro Hash House Harriers — 'a drinking club with a running problem.' Monthly Saturday-afternoon trails around Rio, frequently starting from a metro station, with beer stops along the way. First run in 1993, and re-founded in 2000 after a five-year break.",
      latitude: -22.9068, longitude: -43.1729,
    },
    // ===== MEXICO =====
    // First Mexico kennel — Mexico City H3 ("CDMX H3"), hashing since Oct 1983.
    // foundedYear 1983 is the kennel founding (Mexico News Daily + Half-Mind), NOT the
    // Meetup group's 2022 creation date. latitude/longitude is the CDMX centroid; per-run
    // start coords come from the Meetup venue.lat/lng on each event.
    // #1970: the Meetup About blurb says "since 1980"; reviewed and NOT adopted —
    // the dual-sourced 1983 (Mexico News Daily + Half-Mind) is better-attributed,
    // and foundedYear + description already agree at 1983 (no internal conflict).
    {
      kennelCode: "mch3",
      shortName: "Mexico City H3",
      fullName: "Mexico City Hash House Harriers",
      region: "Mexico City",
      country: "Mexico",
      website: "https://www.meetup.com/mexico-city-hash-house-harriers/",
      foundedYear: 1983,
      hashCash: "MXN 100",
      walkersWelcome: true,
      scheduleDayOfWeek: "Saturday",
      scheduleTime: "1:30 PM", // consistent Meetup start time (Mexico News Daily rounds it to "~2 p.m.")
      scheduleFrequency: "Biweekly", // kennel's stated cadence; observed ~monthly 2025–2026
      scheduleNotes:
        "Self-described as \"every other Saturday\", though the observed Meetup cadence in 2025–2026 ran roughly monthly. Start time occasionally shifts earlier (~11:30 AM) for away-trip runs.",
      latitude: 19.4326,
      longitude: -99.1332,
      logoUrl: "/kennel-logos/mch3.jpg", // self-hosted from the Meetup cover (tokenized CDN rotates)
      description:
        "Mexico City's Hash House Harriers — a non-competitive social running club (\"the drinking club with a running problem\") that has hashed in and around CDMX since 1983. Trails run ~5–7 km with a beer stop along the way; runners and walkers both welcome. The pack meets roughly every other Saturday at a rotating venue (Polanco, Roma, Coyoacán and beyond), gathering at 2 p.m. before the Grand Master calls \"On On!\".",
    },

    // ===== HUNGARY ===== (first Hungary kennel; bare "BH3"/"BHHH" omitted — globally taken)
    {
      kennelCode: "budapest-h3",
      shortName: "Budapest H3",
      fullName: "The Budapest Hash House Harriers",
      region: "Budapest", // matches the new Budapest METRO region (mirrors Lisbon)
      country: "Hungary",
      // Canonical site was NXDOMAIN as of 2026-06-10 (live <24h earlier, fully in
      // search index + Wayback) — most likely a renewal-grace lapse; kept as the
      // canonical URL since the schedule/metadata are otherwise corroborated.
      website: "https://www.budapesthashhouseharriers.org",
      facebookUrl: "https://www.facebook.com/groups/1014178591932185",
      // Legacy flat fields kept for fallback only — scheduleRules below are
      // authoritative for display + Travel Mode (mirrors LBH3; Codex on PR #2096).
      // Without scheduleRules, backfill Pass 2 would emit a stale all-year
      // FREQ=WEEKLY;BYDAY=SU @11:30 rule that mis-projects 11:30 in winter.
      scheduleDayOfWeek: "Sunday",
      scheduleTime: "11:30 AM",
      scheduleFrequency: "Weekly",
      // Both seasons run Sunday, so (unlike LBH3's TH/SU split) the rrules must
      // retain BYMONTH to stay distinct on the (kennelId, rrule, source) upsert
      // key — and these match the two STATIC_SCHEDULE source rrules exactly, so
      // backfill Pass 3 absorbs the Pass 1 rows cleanly (no duplicate projection).
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=SU;BYMONTH=4,5,6,7,8,9,10", startTime: "11:30", label: "Summer", validFrom: "04-01", validUntil: "10-31", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SU;BYMONTH=11,12,1,2,3", startTime: "10:30", label: "Winter", validFrom: "11-01", validUntil: "03-31", displayOrder: 1 },
      ],
      scheduleNotes: "Sundays year-round; meet 11:30am in summer (Apr–Oct), 10:30am in winter (Nov–Mar).",
      foundedYear: 1982, // confirmed from the kennel's own copy ("founded in 1982 … almost 1,700 runs")
      hashCash: "HUF 1,000",
      walkersWelcome: true,
      latitude: 47.4979,
      longitude: 19.0402,
      logoUrl: "/kennel-logos/budapest-h3.png", // self-hosted from the Wayback-archived Astra-theme logo
      description:
        "The Budapest chapter of the Hash House Harriers (est. 1982), a non-competitive running/hiking and social club. Runs every Sunday — usually meeting at Batthyány tér on the Buda side — followed by drinks at the Ganz Bar. Run fee HUF 1,000; trails ~12–15 km. Per-run details are posted to the members' Facebook group.",
    },
    // ── Romania (first 🇷🇴 kennels: Bucharest H3 est. 1986 + its Full Moon sister) ──
    {
      kennelCode: "bh3-ro", // bare "bh3" is Buffalo/Boulder/Berlin
      shortName: "Bucharest H3",
      fullName: "Bucharest Hash House Harriers",
      region: "Bucharest",
      country: "Romania", // canonical NAME — code "RO" lives in region.ts
      website: "https://bucharesthash.carrd.co/",
      facebookUrl: "https://www.facebook.com/BucharestHashHouseHarriersandHarrierettes",
      instagramHandle: "bucharest_hash",
      foundedYear: 1986, // carrd: "a drinking/running/walking club that was established in 1986"
      scheduleDayOfWeek: "Sunday",
      scheduleTime: "2:00 PM", // carrd: "Usually meets weekly on Sunday afternoon at 14:00"
      scheduleFrequency: "Weekly",
      hashCash: "50 Lei", // carrd: "Cost: 50 Lei"
      walkersWelcome: true, // carrd: "drinking/running/walking club"
      whatsappUrl: "https://chat.whatsapp.com/FqSN2eIcR2U9UoxpM6Tha0", // carrd: "We use WhatsApp as our primary source for trail information"
      parentKennelCode: "warsaw-h3", // Half-Mind #1051 parent hash: Warsaw
      // logoUrl omitted — the Carrd site has photos only; Half-Mind's c1051 "logo" is a 2025 Brewfest graphic.
      description:
        "The Bucharest Hash House Harriers — a drinking/running/walking club established in 1986. " +
        "A mixed group of expats and locals exploring the city on Sunday afternoon trails that end " +
        "with a circle, food and beverages.",
      latitude: 44.4268, // Bucharest centroid
      longitude: 26.1025,
    },
    {
      kennelCode: "bfmh3-ro", // bare "bfmh3" is Bangkok Full Moon
      shortName: "Bucharest Full Moon H3",
      fullName: "Bucharest Full Moon Hash House Harriers",
      region: "Bucharest",
      country: "Romania",
      website: "https://bucharesthash.carrd.co/",
      facebookUrl: "https://www.facebook.com/groups/526499763230605", // "Bucharest Full Moon H3" group (Half-Mind #1052)
      instagramHandle: "bucharest_hash", // shared with BH3; carrd Contact section
      whatsappUrl: "https://chat.whatsapp.com/FqSN2eIcR2U9UoxpM6Tha0", // shared BH3/BFMH3 trail-info group on the carrd
      logoUrl: "/kennel-logos/bfmh3-ro.jpg", // self-hosted carrd image07 (BFMH3 badge, cropped and resized to 256px); magic bytes confirmed JPEG
      foundedYear: 2025, // first Full Moon run (FM #1) on the shared hareline: 14 Feb 2025
      scheduleDayOfWeek: "Friday",
      scheduleTime: "7:00 PM", // carrd: "Meets monthly on the Friday closest to the full moon at 19:00"
      scheduleFrequency: "Full Moon",
      walkersWelcome: true,
      description:
        "The Bucharest Full Moon Hash House Harriers, sister hash to Bucharest H3, meets monthly on the " +
        "Friday closest to the full moon at 19:00.",
      latitude: 44.4268,
      longitude: 26.1025,
    },

    // ===== POLAND ===== (first Poland kennel; bare "WH3" omitted — globally taken)
    {
      kennelCode: "warsaw-h3",
      shortName: "Warsaw H3",
      fullName: "Warsaw Hash House Harriers",
      region: "Warsaw",
      country: "Poland",
      website: "https://warsawh3.com/",
      facebookUrl: "https://www.facebook.com/WarsawH3",
      contactEmail: "WarsawH3@gmail.com", // #2613: mailto in site footer
      foundedYear: 1983,
      hashCash: "PLN20", // first run free
      walkersWelcome: true,
      scheduleDayOfWeek: "Saturday",
      scheduleTime: "2:00 PM", // 12-hr seed format; scheduleRules.startTime stays "14:00"
      scheduleFrequency: "Biweekly",
      scheduleRules: [
        {
          rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA",
          anchorDate: "2026-06-20", // run #1643 — phases the INTERVAL=2 cadence
          startTime: "14:00",
          label: "Primary",
        },
      ],
      description:
        "Warsaw Hash House Harriers (WH3), established 1983 — 'the drinking club with a running problem.' A relaxed, sociable hash that meets every second Saturday for a run or a stroll along a flour trail, followed by beers. Runners and walkers equally welcome.",
      logoUrl: "/kennel-logos/warsaw-h3.jpg", // self-hosted; ext confirmed by magic bytes
      latitude: 52.2297,
      longitude: 21.0122,
    },
    // Poland's 2nd kennel / first Poznań (HC batch-6). bare "PH3" alias OMITTED
    // (collides with Petaling ph3-my / Pattaya / Pinelake ph3-atl).
    {
      kennelCode: "ph3-pl",
      shortName: "Poznan H3",
      fullName: "Poznan Hash House Harriers",
      region: "Poznan",
      country: "Poland",
      // No website/socials found — HC is the only confirmed live presence.
      logoUrl: "/kennel-logos/ph3-pl.avif",
      scheduleDayOfWeek: "Saturday",
      scheduleTime: "2:00 PM", // 12-hr seed format; RawEventData.startTime stays "14:00"
      scheduleFrequency: "Monthly",
      scheduleNotes: "Monthly Saturday-afternoon trail (~2:00 PM, beer hour from 1:00 PM) around Poznań, often starting near the main train station (Poznań Główny). A-to-B trails with beer stops en route; hound-friendly.",
      hashCash: "20 zł", // from HC EventDescription (#11/#12); HC numeric price fields unreliable here
      dogFriendly: true, // #12 description: "Hound friendly"
      // foundedYear intentionally omitted — unverifiable (HC-only; run #13 Jun 2026).
      description:
        "The Poznań Hash House Harriers — 'a drinking club with a running problem.' Monthly Saturday-afternoon trails around Poznań, frequently starting near the train station, with beer stops along the way. Hound-friendly.",
      latitude: 52.4064,
      longitude: 16.9252,
    },
    // HashTracks' first Sri Lanka kennel — Colombo Hash House Harriettes,
    // mixed-gender, est. 20 June 1984. Weekly Saturday; custom Next.js site.
    {
      kennelCode: "colombo-harriettes",
      shortName: "Colombo Harriettes",
      fullName: "Colombo Hash House Harriettes",
      region: "Colombo",
      country: "Sri Lanka",
      website: "https://hashcolombo.com/",
      facebookUrl: "https://www.facebook.com/p/Colombo-Hash-House-Harriettes-61563456704517/",
      twitterHandle: "CHHHarriettes",
      foundedYear: 1984, // 20 June 1984 — hashcolombo.com/about + colomboharriettes.com agree
      scheduleDayOfWeek: "Saturday",
      scheduleTime: "5:00 PM", // 12-hr seed format; RawEventData.startTime stays 24-hr "17:00"
      scheduleFrequency: "Weekly",
      // hashCash omitted — unverifiable (no published amount); enrich later.
      description:
        "Colombo Hash House Harriettes (est. 20 June 1984) — Sri Lanka's mixed-gender hash, 'a drinking club with a running problem.' Saturday hare-and-hound trails across Colombo and beyond, ending in a circle of beer, snacks and song. All adults welcome.",
      logoUrl: "/kennel-logos/colombo-harriettes.png", // self-hosted; ext confirmed by magic bytes (PNG)
      latitude: 6.9271,
      longitude: 79.8612,
    },
    // ===== INDIA ===== (first 🇮🇳 kennel; bare "BH3"/"BHHH" omitted — globally taken)
    // HashTracks' first India kennel — Bombay Hash House Harriers, Mumbai,
    // est. 6 Feb 1983. Monthly Sunday 9:30 AM; fresh WordPress site (bombayhash.org).
    {
      kennelCode: "bombay-h3",
      shortName: "Bombay H3", // >4 chars → friendlyKennelName short-circuits to "Bombay H3 Trail #N"
      fullName: "Bombay Hash House Harriers",
      region: "Mumbai, India",
      country: "India",
      website: "https://bombayhash.org/",
      instagramHandle: "bombayhash",
      scheduleDayOfWeek: "Sunday",
      scheduleTime: "9:30 AM", // 12-hr seed format; RawEventData.startTime stays 24-hr "09:30"
      scheduleFrequency: "Monthly",
      hashCash: "₹250 (advance) / ₹400 (late)", // anniversary runs (e.g. #630 ₹2100) are per-event specials
      foundedYear: 1983, // 6 Feb 1983 — bombayhash.org About; corroborated by "Over 43 years…" (2026−43)
      walkersWelcome: true, // "Runners, joggers, walkers — everyone is a hasher"
      logoUrl: "/kennel-logos/bombay-h3.png", // self-hosted; ext confirmed by magic bytes (PNG 590×591)
      description:
        "A drinking club with a running problem. Bombay Hash House Harriers, est. 1983 — monthly Sunday-morning trails across Mumbai, from the city's beaches to the Western Ghats.",
      latitude: 19.076, // Mumbai centroid (no per-event coords published)
      longitude: 72.8777,
    },
    // ── United Arab Emirates (first 🇦🇪 kennel: Desert H3, Dubai's oldest hash) ──
    {
      kennelCode: "dh3-ae", // bare "dh3" is taken (Dublin kennelCode; Denver slug); also dh3-tx / dh3-co
      shortName: "Desert H3",
      fullName: "Desert Hash House Harriers",
      region: "Dubai",
      country: "United Arab Emirates", // canonical NAME (convention) — code "AE" lives in region.ts
      website: "https://www.deserthash.org/",
      foundedYear: 1979, // March 1979 — gotothehash "In the Spotlight UAE" + run-# corroboration; medium-high confidence, flag
      // Mixed per-weekday cadence (docs/prediction-mixed-cadence-proposal.md): the
      // run is weekly but the DAY alternates Monday-evening ⇄ Sunday-afternoon by
      // season/daylight (Hare Line: 29 Mondays / 20 Sundays over 12 months, no clean
      // season boundary). Modeled as a dominant MEDIUM dated Monday + an occasional
      // LOW Sunday CADENCE sentinel: the Monday projects specific (verify-closer) dates;
      // the Sunday renders as "possible activity" (date=null) and is NEVER snapshotted,
      // so it can't pollute prediction precision. Flat fields below remain for legacy
      // kennel-page display fallback.
      scheduleDayOfWeek: "Monday",
      scheduleTime: "7:00 PM", // 12-hr seed format; RawEventData.startTime stays 24-hr "19:00"
      scheduleFrequency: "Weekly",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=MO", startTime: "19:00", confidence: "MEDIUM", label: "Monday evening (most weeks)", displayOrder: 0 },
        // Occasional cooler-months Sunday — start varies 14:00–18:00 by daylight, so no
        // startTime. LOW sentinel → possible-activity, never a dated/snapshotted prediction.
        { rrule: "CADENCE=WEEKLY;BYDAY=SU", confidence: "LOW", label: "Sunday afternoon (cooler months)", displayOrder: 1 },
      ],
      scheduleNotes:
        "Mondays at 7:00 PM (arrive 6:45). Switches to the occasional Sunday afternoon in the cooler months, with the start time shifting earlier by daylight (≈2:00–6:00 PM). Walks ~3km year-round.",
      hashCash:
        "50 AED (villa/desert — includes all beer, wine, cocktails, soft drinks & food) / 10 AED (pub/bar — pay-as-you-go)",
      walkersWelcome: true, // home page: "The Monday run AND walk start at 19:00"; "Walks are about 3km all year round"
      logoUrl: "/kennel-logos/dh3-ae.jpg", // self-hosted; ext confirmed by magic bytes (JPEG/JFIF, 512x512)
      description:
        "Dubai's family-friendly hash, established 1979 — the emirate's oldest Hash House Harriers. Meets most Monday evenings (19:00, arrive 18:45) and shifts to the occasional Sunday afternoon in the cooler months, at changing locations across Dubai. Runs are under 5km (summer) / 7km (winter); walks ~3km. Villa/desert runs 50 AED (all food & drink included), pub runs 10 AED pay-as-you-go.",
      latitude: 25.2048, // Dubai centroid (no per-event coords published)
      longitude: 55.2708,
    },
    // ── United Arab Emirates (second 🇦🇪 kennel: Creek H3, Desert H3's sister) ──
    {
      kennelCode: "ch3-ae", // bare "ch3" is taken (Chicago); also ch3-dk (Copenhagen) / ch3-nc / ch3-sc / ch3-cm
      shortName: "Creek H3",
      fullName: "Creek Hash House Harriers",
      region: "Dubai",
      country: "United Arab Emirates", // canonical NAME; code "AE" lives in region.ts (already seeded via Desert H3)
      website: "https://www.creekhash.org/",
      facebookUrl: "https://www.facebook.com/creekhash/",
      foundedYear: 1983, // 31 Jan 1983 (Phil 'Noballs' Knoble) — gotothehash "In the Spotlight UAE" + run-# corroboration; medium-high confidence, flag
      scheduleDayOfWeek: "Thursday",
      scheduleTime: "7:00 PM", // 12-hr seed format; RawEventData.startTime stays 24-hr "19:00"
      scheduleFrequency: "Weekly", // single Thursday pattern → flat fields (no scheduleRules, unlike Desert's mixed cadence)
      hashCash: "60 AED (drinkers) / 40 AED (non-drinking)",
      walkersWelcome: true, // home page: "We welcome all new runners/walkers/sitters and visitors"
      logoUrl: "/kennel-logos/ch3-ae.png", // self-hosted from creekhash.org header banner; ext confirmed by magic bytes (PNG, 2186x336)
      description:
        "Dubai's men-only hash, established 1983 — a sister kennel to Desert H3. Meets every Thursday evening (19:00) at changing locations across Dubai. Runs are under 5km in summer / under 7km in winter; walks ~3km. 'A drinking club with a running problem.' Hash cash 60 AED (drinkers) / 40 AED (non-drinkers), food provided.",
      latitude: 25.2048, // Dubai centroid (no per-event coords published)
      longitude: 55.2708,
    },
    // ── United Arab Emirates (third 🇦🇪 kennel: Moonshine H3, Desert H3's monthly full-moon offshoot) ──
    {
      kennelCode: "mh3-dxb", // bare "mh3"/"MH3" globally taken (Munich/Montreal/Minneapolis/Miami/Madrid/Memphis/Morgantown/Manila) → -dxb (Dubai)
      shortName: "Moonshine H3 Dubai",
      fullName: "Moonshine Hash House Harriers Dubai",
      region: "Dubai",
      country: "United Arab Emirates", // canonical NAME; code "AE" lives in region.ts (already seeded via Desert H3)
      website: "https://www.deserthash.org/?page_id=50", // Moonshine page on the parent DH3 site
      // foundedYear OMITTED — unverifiable (no founding date on-site or in HC; run-# soft-signals ~1990s, not committed)
      // Lunar full-moon cadence: run DAY varies (sampled Mon/Wed/Fri), so no scheduleDayOfWeek and no
      // scheduleRules — the dated Harrier Central feed is authoritative; a fixed-weekday RRULE would mis-project.
      scheduleTime: "8:00 PM", // 12-hr seed format; RawEventData.startTime stays 24-hr "20:00"
      scheduleFrequency: "Monthly",
      scheduleNotes:
        "Every full moon: meet at a Dubai pub around 7:00 PM for drinks, run sets off around 8:00 PM. Locations rotate monthly. Moonshine is the Desert Hash House Harriers (DH3) full-moon hash.",
      hashCash: "10 AED", // HC EventPriceForMembers across all in-person runs (the online run was free)
      logoUrl: "/kennel-logos/mh3-dxb.jpg", // self-hosted; ext confirmed by magic bytes
      description:
        "Dubai's full-moon hash, run by the Desert Hash House Harriers (DH3). Meets every full moon at a rotating Dubai pub — drinks around 7:00 PM, run sets off around 8:00 PM, hash cash 10 AED. A relaxed monthly evening trail under the full moon.",
      latitude: 25.2048, // Dubai centroid (venues rotate; per-event coords come from HC)
      longitude: 55.2708,
    },
    // ── Oman (first 🇴🇲 kennel: Muscateers H3, first meet 1 Sep 2023) ──
    {
      kennelCode: "mush3",
      shortName: "Muscateers H3",
      fullName: "Muscateers Hash House Harriers",
      region: "Muscat",
      country: "Oman", // canonical NAME — code "OM" lives in region.ts
      website: "https://muscateersh3.com/",
      instagramHandle: "muscateers_hash_house_harriers",
      foundedYear: 2023, // /about-2/: resurrected April 2023; "The first MusH3 Meet took place on 1st September 2023"
      // No clock time published ("every second Friday, late in the afternoon"; details on request).
      scheduleDayOfWeek: "Friday",
      scheduleFrequency: "Biweekly",
      scheduleNotes: "Every second Friday, late afternoon. All meets require prior registration.",
      scheduleRules: [
        // anchorDate = meet #77 (28 Aug 2026); the Diary's 25 Sep … 20 Nov dates follow this phase.
        { rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=FR", anchorDate: "2026-08-28" },
      ],
      hashCash: "BYOB", // /mush3-meets/: "Meets are BYOB … Food may be provided occasionally at a nominal cost"
      dogFriendly: true, // /mush3-meets/: "Dogs are also usually welcome, however please check in advance …"
      walkersWelcome: true, // /mush3-meets/: "Walkers, runners, crawlers and inbetweeners all begin at the same point"
      logoUrl: "/kennel-logos/mush3.png", // self-hosted WP site icon (PNG 640x640; magic bytes confirmed)
      description:
        "A small, family-friendly hash in Muscat, Oman, meeting every second Friday late in the afternoon " +
        "with the emphasis on Fun, Friendship and Fitness. Non-competitive urban, beach and wadi trails for " +
        "walkers and runners; BYOB, prior registration required. Revived in 2023 from Muscat Streetstalkers H3.",
      latitude: 23.588, // Muscat centroid (venues vary; no per-meet coords published)
      longitude: 58.3829,
    },
    // ── Saudi Arabia (first 🇸🇦 kennel: Riyadh H3 / R3H4) ──
    {
      kennelCode: "riyadh-h3", // bare "r3h4" also free; "riyadh-h3" reads cleaner as a slug
      shortName: "R3H4",
      fullName: "Riyadh Hash House Harriers",
      region: "Riyadh",
      country: "Saudi Arabia", // canonical NAME (convention) — code "SA" lives in region.ts
      website: "https://riyadhhash.com/",
      // foundedYear: omitted — no citable founding year (run #2492 is a large cumulative
      //   counter but not a citable founding date; the SPA About/FAQ + bundle carry none).
      // hashCash: omitted — registration-based ("50 spots"), no fee published in the API or shell.
      // Schedule is data-driven: the live `hikes` table shows 58/59 Fridays (1 Saturday outlier),
      // NOT the Thursday the onboarding queue assumed. Friday is the Saudi weekend day. Gathering
      // time varies seasonally (early morning in summer heat → late afternoon in winter); 16:30 is
      // the current-season value (runs #2491–#2493).
      scheduleDayOfWeek: "Friday",
      scheduleTime: "4:30 PM", // 12-hr seed format; RawEventData.startTime stays 24-hr "16:30"
      scheduleFrequency: "Weekly",
      scheduleNotes:
        "Weekly Friday desert hikes with online registration. Gathering time shifts with the season (earlier in the summer heat, late afternoon — ~4:30 PM — in cooler months); the circle follows ~1 hour later.",
      logoUrl: "/kennel-logos/riyadh-h3.jpg", // self-hosted; ext confirmed by magic bytes (JPEG/JFIF, 610x517) despite the .png source URL
      contactEmail: "info@riyadhhash.com",
      whatsappUrl: "https://wa.me/966549222200",
      description:
        "Riyadh Hash House Harriers (R3H4) — a hiking-focused hash in Riyadh, Saudi Arabia. Weekly Friday desert hikes across varied desert landscapes, with online hike registration.",
      latitude: 24.7136, // Riyadh centroid (per-event GPS published on ~half of trails)
      longitude: 46.6753,
    },
    // ── Barbados (first 🇧🇧 / first Caribbean kennel: Barbados H3, est. 1985) ──
    {
      kennelCode: "barbados-h3", // bare "bh3" is taken (Boulder/Buffalo) — descriptive code
      shortName: "Barbados H3",
      fullName: "Barbados Hash House Harriers",
      region: "Bridgetown",
      country: "Barbados", // canonical NAME — code "BB" lives in region.ts
      website: "https://www.barbadoshash.com",
      facebookUrl: "https://www.facebook.com/BarbadosHash/",
      instagramHandle: "barbadosh3",
      foundedYear: 1985, // Nov 1985 — barbadoshash.com "BH3 40th Anniversary" (15 Nov 2025) + run-# corroboration; high confidence
      // Same-day seasonal start-time shift (both seasons run Saturday, only the time
      // differs). Kept as two structured rules made distinct by disjoint BYMONTH — this
      // avoids the (kennelId, rrule, source) upsert collapse (a bare BYDAY=SA on both
      // would collide; the schedule-rule backfill now fails loud on that) while letting
      // both seasons project with their real time (generateOccurrences filters by BYMONTH
      // AND validFrom/validUntil gates the season). Season boundaries approximate
      // (Caribbean summer ≈ May–Oct, winter ≈ Nov–Apr). Public-holiday 10 AM starts
      // aren't representable as a weekly rrule → scheduleNotes. HC supplies the real
      // per-event start regardless.
      scheduleDayOfWeek: "Saturday",
      scheduleTime: "4:00 PM", // 12-hr seed format (current summer start); scheduleRules.startTime stays 24-hr
      scheduleFrequency: "Weekly",
      scheduleNotes: "10:00 AM starts on public holidays.",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=SA;BYMONTH=5,6,7,8,9,10", startTime: "16:00", label: "Summer", validFrom: "05-01", validUntil: "10-31", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SA;BYMONTH=11,12,1,2,3,4", startTime: "15:30", label: "Winter", validFrom: "11-01", validUntil: "04-30", displayOrder: 1 },
      ],
      hashCash: "BDS $4",
      walkersWelcome: true, // home page: "open to all – runners, hikers, walkers, young, and old"
      logoUrl: "/kennel-logos/barbados-h3.png", // self-hosted from Harrier Central blob; ext confirmed by magic bytes (PNG, 400x400)
      description:
        "The Barbados Hash House Harriers — 'a drinking club with a running (or hiking) problem.' " +
        "Open to all: runners, hikers and walkers follow flour trails all over the island, then gather " +
        "for down-downs and a proper Bajan lime. Weekly Saturday runs island-wide. Founded 1985.",
      latitude: 13.0975, // Bridgetown / capital anchor (runs are island-wide; no per-event coords published)
      longitude: -59.6167,
    },
    // ── Jamaica (first 🇯🇲 kennel: Jamaica H3, est. 13 Feb 1998) ──
    {
      kennelCode: "jah3",
      shortName: "Jamaica H3",
      fullName: "Jamaica Hash House Harriers",
      region: "Kingston",
      country: "Jamaica", // canonical NAME — code "JM" lives in region.ts
      website: "https://jah3.com/",
      facebookUrl: "https://www.facebook.com/groups/1611425852447494/",
      foundedYear: 1998, // jah3.com/who-we-are: "Friday, February 13, 1998" (= archive run #001)
      // No fixed start time: "The starting time is up to the hare(s)" (kbean/nextrun.php).
      scheduleDayOfWeek: "Sunday",
      scheduleFrequency: "Biweekly",
      scheduleNotes: "Almost every 2nd Sunday afternoon, sometimes on other days; start time is up to the hares.",
      hashCash: "J$1000", // kbean/nextrun.php: "Usually J$ 1000: Hash Registration & down downs"
      walkersWelcome: true, // "walk/run", family hash "from one year old"
      logoUrl: "/kennel-logos/jah3.gif", // self-hosted site icon (cropped-jah3 GIF, 512x512; magic bytes confirmed)
      description:
        "Jamaica's islandwide hash, based in Kingston — a drinking club with a running problem. Co-founded 13" +
        " Feb 1998 by 'Nutcase' and 'Bags'. A family hash laying trails across central and eastern Jamaica, " +
        "usually every other Sunday afternoon.",
      latitude: 18.0179, // Kingston anchor (runs are islandwide; no per-event coords published)
      longitude: -76.8099,
    },
    // ── Grenada (first 🇬🇩 kennel: Grenada H3, est. 1985) ──
    {
      kennelCode: "gh3-gd", // bare "gh3"/"GH3" is Glasgow H3
      shortName: "Grenada H3",
      fullName: "Grenada Hash House Harriers",
      region: "St George's",
      country: "Grenada", // canonical NAME — code "GD" lives in region.ts
      website: "https://grenadahash.com/",
      facebookUrl: "https://www.facebook.com/groups/grenadahash", // gotothehash.net/caribbean.html (Feb 2026)
      foundedYear: 1985, // /about-us/: founded in 1985
      founder: "Rigor Mortis", // /about-us/
      // Parent hash (Half-Mind #48): Port of Spain H3 — not in HashTracks. Half-Mind's club email is not
      // published on grenadahash.com (contact form only), so contactEmail stays unset.
      // No scheduleTime: the On On moves with the season (4:00 PM in Aug, 3:30 PM in Nov).
      scheduleDayOfWeek: "Saturday",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Saturday afternoons; arrive 30 minutes before the On On (3:30–4:00 PM, posted weekly on Next Hash).",
      hashCash: "EC$3 (voluntary)", // /next-hash/: "a voluntary three dollar (EC$3) hash cash fee"
      dogFriendly: true, // /next-hash/ rules: "DO keep your dog on a leash!"
      walkersWelcome: true, // /next-hash/: "2 Trails: Walkers & Runners"
      logoUrl: "/kennel-logos/gh3-gd.png", // self-hosted GH3-GaryLogoSmall (PNG 260x282; magic bytes confirmed)
      description:
        "Grenada Hash House Harriers, founded in 1985 by 'Rigor Mortis'. Every Saturday afternoon runners and" +
        " walkers follow two trails at rotating locations around the Spice Isle (and Carriacou), then share " +
        "Stag, Carib and local food. Dogs on a leash welcome; voluntary EC$3 hash cash.",
      latitude: 12.0561, // St George's (runs rotate island-wide)
      longitude: -61.7488,
    },
    {
      kennelCode: "beerh3", // bare code clear; only unrelated beerspoke-h3 exists
      shortName: "BEER H3", // >4 chars → toSlug("BEER H3") = "beer-h3"; a backronym (Belgrade Eastern European Revival)
      fullName: "Belgrade Eastern European Revival Hash House Harriers",
      region: "Belgrade",
      country: "Serbia", // canonical NAME — code "RS" lives in region.ts
      // FB group + founder + founding year verified via #2568 (linked from pivoslavija.com;
      // genealogy.gotothehash.net: First Run 02 Oct 2004, Father John 'Overdrive' Miller).
      facebookUrl: "https://www.facebook.com/groups/1765268473729733", // "Belgrade Hash House Harriers" group
      founder: "Overdrive",
      foundedYear: 2004,
      // Schedule varies per run (Sat/Fri/Sun across the sampled runs) — flat fields omitted;
      // per-run times flow from the Harrier Central feed.
      scheduleNotes: "Day and time vary per run; announced by the hares via Harrier Central.",
      hashCash: "RSD 350 (members) / RSD 500 (non-members)", // HC EventPrice fields; currency inferred RSD — flagged
      logoUrl: "/kennel-logos/beerh3.avif", // self-hosted from HC blob; ext confirmed by magic bytes (ftypavif)
      description:
        "Belgrade's English-speaking hash — a drinking club with a running problem. " +
        "Trails run roughly every second Sunday with a couple of drink stops and an on-after.",
      latitude: 44.8125,
      longitude: 20.4612,
    },
    // ===== CROATIA ===== (first 🇭🇷 kennel)
    {
      kennelCode: "zh4", // clear; "zh3" is Zürich
      shortName: "Zagreb H4", // not "ZH4": ≤4 chars → friendlyKennelName would fall back to fullName
      fullName: "Zagreb Hash House Harriers & Harriettes",
      region: "Zagreb",
      country: "Croatia",
      website: "https://www.zagrebhash.com/",
      facebookUrl: "https://www.facebook.com/groups/1057978007592892/",
      logoUrl: "/kennel-logos/zh4.png", // self-hosted from genealogy.gotothehash.net/logos/79.png; magic bytes PNG
      foundedYear: 1975, // first run 2 Jan 1975 (genealogy, Half-Mind #980, site tagline agree)
      signatureEvent: "Anniversary run every 2 January (Šumski prečac, top of Pantovčak)",
      // Flat fields are the fallback; scheduleRules is authoritative.
      scheduleDayOfWeek: "Saturday",
      scheduleTime: "11:00 AM",
      scheduleFrequency: "Biweekly",
      scheduleNotes: "Fortnightly Saturday 11:00 from autumn to spring; Monday 18:00 evenings in summer; anniversary run every 2 January. Start point per run on the ZH4 run-schedule sheet.",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", startTime: "11:00", label: "Autumn–spring Saturdays", anchorDate: "2026-11-14", validFrom: "09-15", validUntil: "04-30", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO", confidence: "MEDIUM", startTime: "18:00", label: "Summer Monday evenings", anchorDate: "2026-06-01", validFrom: "05-01", validUntil: "09-14", displayOrder: 1 },
      ],
      // hashCash / gm / hareRaiser left blank: unverifiable or stale (2019 election post).
      description:
        "Zagreb's hash, founded on 2 January 1975 by a Washington DC H3 hasher, and one of the oldest kennels" +
        " in Europe. Trails run fortnightly on Saturday mornings from autumn to spring and on Monday evenings" +
        " in summer, mostly in the Medvednica hills above the city, with an anniversary run every 2 January " +
        "from the top of Pantovčak.",
      latitude: 45.81,
      longitude: 15.98,
    },
    // ===== HC BATCH-11 ===== (4 config-only Harrier Central kennels)
    {
      // bare "PH3" taken by ph3-my (Petaling) / pattaya-h3 → country-suffixed, matching HC's own slug PH3-CZ
      kennelCode: "ph3-cz",
      shortName: "Prague H3", // deliberately NOT "PH3" (3 chars ≤4 → friendlyKennelName would fall back to fullName)
      fullName: "Prague Hash House Harriers",
      region: "Prague",
      country: "Czech Republic",
      foundedYear: 1984, // first hash club in then-Czechoslovakia (p2h3.com "In the Spotlight — Czech Republic")
      hashCash: "100 CZK", // HC-inferred modal EventPriceForMembers; currency inferred — flagged
      facebookUrl: "https://www.facebook.com/Prague-Hash-House-Harriers-136967876395579/",
      instagramHandle: "praguehashhouse",
      // website OMITTED — praguehhh.com is hijacked to a spam/affiliate redirect
      logoUrl: "/kennel-logos/ph3-cz.png", // self-hosted from HC blob; magic bytes confirmed PNG
      latitude: 50.0755,
      longitude: 14.4378,
      // Cadence uncertain from a sparse HC feed — flat fallback only, low-confidence, no scheduleRules.
      scheduleDayOfWeek: "Saturday",
      scheduleTime: "2:00 PM",
    },
    {
      kennelCode: "eels-h3", // grep-clean; bare "EELS"/"EELS H3" unused globally
      shortName: "EELS H3",
      fullName: "East End of London Something Hash House Harriers",
      region: "London", // reuses the existing London METRO — no region.ts edits
      country: "UK",
      facebookUrl: "https://www.facebook.com/groups/381336404144042/",
      scheduleDayOfWeek: "Thursday",
      scheduleTime: "7:00 PM", // 12-hr profile field; on-out ~19:00, HC meet time 18:45
      scheduleFrequency: "Monthly", // 1st Thursday
      description:
        "East London branch of the Hash House Harriers — a monthly first-Thursday pub hash meeting 'somewhere with an E in the postcode'.",
      logoUrl: "/kennel-logos/eels-h3.png", // self-hosted from HC blob; magic bytes confirmed PNG
      // foundedYear / hashCash / dogFriendly / walkersWelcome: unverified — omitted per source-onboarding-playbook
    },
    {
      kennelCode: "sh2b", // grep-clean; distinct from sh3-wa / ssh3 / ssh3-wa (South Sound, already live)
      shortName: "SH2B",
      fullName: "Seattle Hash House Bikers",
      region: "Seattle, WA", // reuses the existing Seattle METRO — no region.ts edits
      country: "USA",
      facebookUrl: "https://www.facebook.com/HashBikersWA/",
      scheduleDayOfWeek: "Sunday",
      scheduleTime: "12:00 PM", // 12-hr profile field; HC run times 10:00-14:00, typically noon
      scheduleFrequency: "Monthly",
      scheduleNotes:
        "Seasonal bike hash — one Sunday per month, roughly noon, April through October; dormant in winter.",
      description:
        "Seattle's bike hash — a 'drinking club with a cycling problem'. Monthly Sunday bike-bashes around the Puget Sound area through the April-October season.",
      latitude: 47.61,
      longitude: -122.33,
      // logoUrl OMITTED — HC returns a bundle:// app asset, not a fetchable URL; no logo available
      // website / foundedYear / hashCash: unverified — omitted
    },
    // ── Cyprus (first 🇨🇾 kennel: Larnaca H3, est. late May 1987) ──
    {
      kennelCode: "lh3-cy", // bare "lh3" is London H3
      shortName: "Larnaca H3",
      fullName: "Larnaca Hash House Harriers",
      region: "Larnaca",
      country: "Cyprus", // canonical NAME — code "CY" lives in region.ts
      website: "https://sites.google.com/view/larnaca-hash-house-harriers/the-larnaca-hash",
      foundedYear: 1987, // /the-larnaca-hash: "Larnaca beating Amathus to it by a short head in late May, 1987"
      // Seasonal start times (/the-larnaca-hash): "Winter runs begin at 4pm, spring and
      // autumn runs at 5pm, summer runs at 6pm." Disjoint BYMONTH keeps the three
      // same-BYDAY rules distinct on the (kennelId, rrule, source) upsert key.
      scheduleDayOfWeek: "Monday",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Winter runs start at 4 PM, spring and autumn at 5 PM, summer at 6 PM.",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=MO;BYMONTH=6,7,8", startTime: "18:00", label: "Summer", validFrom: "06-01", validUntil: "08-31", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=MO;BYMONTH=3,4,5,9,10", startTime: "17:00", label: "Spring/Autumn", validFrom: "03-01", validUntil: "10-31", displayOrder: 1 },
        { rrule: "FREQ=WEEKLY;BYDAY=MO;BYMONTH=11,12,1,2", startTime: "16:00", label: "Winter", validFrom: "11-01", validUntil: "02-28", displayOrder: 2 },
      ],
      hashCash: "€4", // /the-larnaca-hash: "Hash fees are 4€ per person"
      walkersWelcome: true, // "welcomes both runners and walkers and trails are laid for both"
      // logoUrl omitted — the only site image is an 822x184 header banner, not a logo.
      description:
        "Larnaca Hash House Harriers, founded in late May 1987 — a very family-oriented hash ('clean names') " +
        "that runs every Monday evening on the eastern side of Cyprus. Runners and walkers both welcome; " +
        "trails last around an hour and regularly muster 40+.",
      latitude: 34.9167, // Larnaca centroid (runs spread across the east of the island)
      longitude: 33.6333,
    },
    {
      kennelCode: "dh3-cy", // bare "dh3" is Dublin H3
      shortName: "Dhekelia H3",
      fullName: "Dhekelia Hash House Harriers",
      region: "Larnaca",
      country: "Cyprus",
      website: "https://dhekelia-h3.com/",
      foundedYear: 1967, // home page: "January 30th 1967 founded by Ray Thornton"
      scheduleDayOfWeek: "Wednesday",
      scheduleFrequency: "Weekly",
      scheduleNotes: "Every Wednesday regardless of the weather; 4 PM in winter, 6 PM in summer.",
      hashCash: "€3", // home page: "Current Hash fees/subs are €3,- per person"
      walkersWelcome: true, // "You can walk or run … approx 4K for walkers and 8K for runners"
      logoUrl: "/kennel-logos/dh3-cy.png", // self-hosted WP upload (PNG 293x300; magic bytes confirmed)
      description:
        "Dhekelia Hash House Harriers, founded 30 January 1967 at Dhekelia Garrison — the first hash in Cyprus " +
        "and self-styled 'Europe's oldest hash'. Meets every Wednesday around the Larnaca district for about an " +
        "hour (~4K walkers / 8K runners), followed by a beer and nibbles.",
      latitude: 34.982, // Dhekelia Garrison
      longitude: 33.758,
    },
    {
      kennelCode: "nh4-cy", // bare "nh4" left free (North Hants H4 pending)
      shortName: "Nicosia H4",
      fullName: "Nicosia Hash House Harriers",
      region: "Nicosia",
      country: "Cyprus",
      website: "https://nh4.com.cy/",
      facebookUrl: "https://www.facebook.com/nh4cy/",
      foundedYear: 1989, // home page: "Founding (April 1989): NH4 was established by Duncan (Dingbat Chubby) Kirby …"
      scheduleDayOfWeek: "Tuesday",
      scheduleTime: "7:15 PM", // home page: "Tue 19:15 Every Week"
      scheduleFrequency: "Weekly",
      hashCash: "€3 run / €3–5 food", // home page: "€3 Run / €3-5 Food"
      walkersWelcome: true, // "A shorter option of 4–5km is always set for walkers"
      logoUrl: "/kennel-logos/nh4-cy.png", // self-hosted nh4.com.cy/images/images.png (PNG 447x447; magic bytes confirmed)
      description:
        "Nicosia Hash House Harriers, founded April 1989 — meets every Tuesday evening, rain or shine, for a " +
        "6–8 km run (4–5 km walkers' option) around Nicosia, then cold beer, circle ceremonies and local food. " +
        "About 95 core members; 20–30 out each week.",
      latitude: 35.1856, // Nicosia centroid (venues vary weekly)
      longitude: 33.3823,
    },
    {
      kennelCode: "sierra-h4", // grep-clean; first Sierra Leone kennel
      shortName: "Sierra H4",
      fullName: "Sierra Hash House Harriers and Harriettes",
      region: "Freetown",
      country: "Sierra Leone",
      website: "https://sierrah4.com",
      facebookUrl: "https://facebook.com/sierrah4",
      instagramHandle: "sierra_h4",
      twitterHandle: "sierra_h4",
      foundedYear: 2024,
      hashCash: "NLe 30 (members) / NLe 250 (visitors)",
      // scheduleDayOfWeek/scheduleTime are the flat fallback; scheduleRules is authoritative.
      scheduleDayOfWeek: "Wednesday",
      scheduleTime: "6:00 PM", // 12-hr fallback (kennel site). scheduleRules.startTime stays 24-hr.
      scheduleFrequency: "Weekly",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=WE", startTime: "18:00", label: "Weekly Wednesday" },
        { rrule: "FREQ=MONTHLY;BYDAY=1SA", startTime: "18:00", label: "1st Saturday" },
      ],
      latitude: 8.484,
      longitude: -13.2299,
      logoUrl: "/kennel-logos/sierra-h4.png", // self-hosted from HC blob; magic bytes confirmed PNG
      description:
        "Freetown's favourite drinking club with a running problem — the 'Duo Kennel' of Sierra Hash House Harriers & Harriettes. Weekly Wednesday-evening trails plus a monthly 1st-Saturday run, with a seasonal pause during the May-August rains. Founded 2024; host of Pan Africa Hash 2027.",
    },
    // ===== HC BATCH (Nov 2026) — 13 config-only HARRIER_CENTRAL kennels =====
    // Handoffs 2026-09-11 → 2026-10-30, re-verified live against hashruns.org on
    // 2026-11-05. Profile values come only from the handoffs or the live HC feed.
    {
      kennelCode: "yh3", shortName: "YH3", fullName: "Yorkshire Hash House Harriers",
      region: "Leeds", country: "UK",
      website: "https://www.yorkshirehash.net/",
      facebookUrl: "https://www.facebook.com/groups/YH3HashHouseHarriers/",
      logoUrl: "/kennel-logos/yh3.avif", // self-hosted from HC blob; magic bytes confirmed AVIF
      scheduleDayOfWeek: "Sunday", scheduleTime: "11:00 AM", scheduleFrequency: "Biweekly",
      scheduleRules: [
        // anchorDate 2026-09-20 = run #2209 (a confirmed fortnightly Sunday); INTERVAL=2 needs a phase anchor.
        { rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SU", startTime: "11:00", anchorDate: "2026-09-20" },
      ],
      foundedYear: 1981, // run #1500 = 30th anniversary, 22 Jan 2011 (kennel blog)
      hashCash: "£1.50 (visitors; members free)", // HC EventPriceForMembers 0 / NonMembers 1.5
      walkersWelcome: true,
      description:
        "Yorkshire Hash House Harriers (YH3) is a long-running West Yorkshire kennel — 'the drinking club " +
        "with a running problem' — founded in 1981. It hashes on alternate Sunday mornings around Leeds, " +
        "Bradford, Saltaire, Halifax and the wider West Yorkshire area, with separate trails for runners and " +
        "walkers followed by the usual down-downs in the pub. Its annual highlight is the AGPU (Annual General " +
        "Piss Up) weekend. Newcomers welcome. On On!",
      // latitude/longitude omitted — the kennel roves across West Yorkshire; the Leeds metro centroid drives the map.
    },
    {
      kennelCode: "okinawa-h3", shortName: "Okinawa H3", fullName: "Okinawa Hash House Harriers",
      // Not "OH3", the kennel's own abbreviation: Oregon, Oslo and Ottawa already share it.
      region: "Okinawa", country: "Japan",
      website: "https://okinawah3.wixsite.com/okih3",
      logoUrl: "/kennel-logos/okinawa-h3.png", // #3665: site header patch
      facebookUrl: "https://www.facebook.com/OkinawaH3",
      instagramHandle: "okinawah3",
      foundedYear: 1980, // okinawah3.wixsite.com/okih3/history: February 1980
      founder: "Jock", // same history page
      scheduleDayOfWeek: "Saturday", scheduleTime: "1:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Saturdays at 1pm (2pm in summer), 18 and over. Also a monthly Family Trail at noon and a monthly Full Moon Trail at 7pm on the Friday nearest the full moon.",
      scheduleRules: [{ rrule: "FREQ=WEEKLY;BYDAY=SA", startTime: "13:00" }],
      walkersWelcome: true,
      // #3665: site footer (email) and /calendar-and-events.
      contactEmail: "okinawah3.webmaster@gmail.com",
      description:
        "Okinawa Hash House Harriers has been laying trail on Okinawa Island, Japan, since February 1980. " +
        "The main hash runs every Saturday afternoon, with trails of 2–5 miles for runners and walkers. First trail free.",
      latitude: 26.34, longitude: 127.77,
    },
    {
      kennelCode: "oph3", shortName: "OPH3", fullName: "Okinawa Poofters Hash House Harriers",
      region: "Okinawa", country: "Japan",
      website: "https://okinawah3.wixsite.com/okih3",
      facebookUrl: "https://www.facebook.com/OkinawaH3",
      instagramHandle: "okinawah3",
      logoUrl: "/kennel-logos/oph3.png", // self-hosted from HC blob; magic bytes confirmed PNG
      scheduleTime: "7:00 PM", scheduleFrequency: "Biweekly",
      scheduleNotes: "Poofter Trail — weekday evenings, day varies (~19:00)",
      // scheduleDayOfWeek unset — HC runs fell on Wed (#382) and Thu (#383).
      hashCash: "¥800", // HC #382/#383 price, ¥ currency symbol
      walkersWelcome: true,
      description:
        "The Okinawa Poofters (OPH3) is the mid-week 'Poofter Trail' series of the Okinawa Hash House Harriers on " +
        "Okinawa Island, Japan — a drinking club with a running problem. Biweekly weekday-evening trails (~19:00) " +
        "across Okinawa; 2–5 mile run/walk trails through the Ryukyus. First trail free.",
      latitude: 26.34, longitude: 127.77,
    },
    {
      kennelCode: "bdh3-uk", shortName: "Black Death H3", fullName: "Black Death Hash House Harriers",
      region: "London", country: "UK",
      // Fortnightly Sunday noon — consistent across the 15 HC runs (2024-09 → 2026-09) re-pulled 2026-11-05.
      scheduleDayOfWeek: "Sunday", scheduleTime: "12:00 PM", scheduleFrequency: "Biweekly",
      // website / socials / foundedYear / hashCash / logo: none found (HC has only a generic logo) — left unset.
    },
    {
      kennelCode: "da2b", shortName: "DA2B", fullName: "Devon A to B Hash House Harriers",
      region: "Plymouth", country: "UK",
      website: "https://devonatobh3.blogspot.com/",
      facebookUrl: "https://www.facebook.com/groups/268975896556665/", // "Devon A To B Hash" group (Half-Mind #1121)
      foundedYear: 2007, // Half-Mind #1121 first hash 2007-06-02; blog "Archived words and photos 2007-2010"
      founder: "Cathusalem", // Half-Mind #1121
      parentKennelCode: "isca-h3", // Half-Mind #1121 parent hash: Isca H3
      // contactEmail omitted: the blog Contacts page (archive ends 2018) can't confirm the Hare Raiser box is still read.
      logoUrl: "/kennel-logos/da2b.png", // self-hosted from HC blob; magic bytes confirmed PNG
      scheduleDayOfWeek: "Saturday", scheduleTime: "12:30 PM", scheduleFrequency: "Monthly",
      scheduleNotes: "First Saturday of the month — A-to-B 'mystery tour', 8+ miles, beer stops, transport back to start.",
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=1SA", startTime: "12:30", label: "First Saturday" },
      ],
      hashCash: "£5",
      description:
        "Devon's monthly A-to-B 'mystery tour' hash — first Saturday of the month, at least 8 miles from Point A to " +
        "a secret Point B known only to the Hares and the Beermaster, with beer stops en route and transport back to the start.",
      latitude: 50.3, longitude: -3.8, // approximate (Kingsbridge / South Hams)
    },
    {
      kennelCode: "bbch3", shortName: "BBCH3", fullName: "Brum and Black Country Hash House Harriers",
      region: "Birmingham", country: "UK",
      logoUrl: "/kennel-logos/bbch3.avif", // self-hosted from HC blob; magic bytes confirmed AVIF
      // schedule unset: Meetup says the first Sunday afternoon of every month (4 runs so far, one on a 2nd Sunday).
      hashCash: "£5", foundedYear: 2026,
      walkersWelcome: true,
      description:
        "Birmingham / Black Country hash, founded September 2026. A-A trails (start & finish at the same spot), " +
        "8-12km for runners and 5-6km for walkers, with an Indian-restaurant On After.",
      latitude: 52.4577, longitude: -1.9981,
    },
    {
      kennelCode: "cernh3", shortName: "CERN H3", fullName: "CERN Hash House Harriers",
      region: "Geneva", country: "Switzerland",
      logoUrl: "/kennel-logos/cernh3.avif", // self-hosted from HC blob; magic bytes confirmed AVIF
      // schedule + hashCash unset — cadence unconfirmed; HC price "69" is a joke default.
      foundedYear: 2026, // inferred (HC run #5 in Oct 2026, no earlier history)
      description:
        "A new Hash House Harriers kennel at CERN, on the Geneva/France border, hashing since 2026. Trails start at " +
        "CERN (Meyrin), with the odd hangover run in downtown Geneva.",
      latitude: 46.23372, longitude: 6.05639,
    },
    {
      kennelCode: "ph3-sr", shortName: "Paramaribo H3", fullName: "Paramaribo Hash House Harriers",
      region: "Paramaribo", country: "Suriname",
      // logo omitted — HC only has a generic placeholder; hashCash omitted — HC 75/50 is inverted + unlabeled.
      scheduleDayOfWeek: "Monday", scheduleTime: "5:30 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly Monday evening run/walk; meets at a member's house or a bar.",
      foundedYear: 1989,
      description:
        "The Hash House Harriers of Paramaribo, Suriname — founded in 1989 by members of the Dutch embassy. A weekly " +
        "Monday-evening run/walk that meets at a member's house or a bar, finishing with the usual circle. On-on!",
      latitude: 5.83503, longitude: -55.16703,
    },
    {
      kennelCode: "abujah3", shortName: "Abuja H3", fullName: "Abuja Hash House Harriers",
      region: "Abuja", country: "Nigeria",
      logoUrl: "/kennel-logos/abujah3.png", // self-hosted from HC blob; magic bytes confirmed PNG
      scheduleDayOfWeek: "Saturday", scheduleTime: "2:30 PM", // HC: Saturday 14:30 across the 2024 + 2026 runs
      scheduleRules: [
        // LOW "possible activity", not dated: runs are on Saturdays but skip many weeks
        // (#758 Nov 2024 → #814 Oct 2026 is ~56 runs in ~100 weeks), so a weekly RRULE would over-predict.
        { rrule: "CADENCE=WEEKLY;BYDAY=SA", confidence: "LOW", startTime: "14:30", label: "Saturday afternoon" },
      ],
      hashCash: "₦3,000", // HC price 3000, currency NGN
      // First run 15 Nov 1997 (HHH Genealogy + Half-Mind #930); HC run #700 on 2022-11-25 is the "Silver Jubilee".
      foundedYear: 1997,
      founder: "Hash Mouth", // HHH Genealogy + Half-Mind #930
      latitude: 9.0765, longitude: 7.3986,
      description:
        "Abuja Hash House Harriers — the Hash House Harriers kennel of Nigeria's Federal Capital Territory. 'A drinking " +
        "club with a running problem,' trailing around Abuja (Wuse and beyond). Run #816 as of October 2026.",
    },
    {
      kennelCode: "blhhh", shortName: "Big Lik H3", fullName: "Big Lik Hash House Harriers",
      region: "Adana", country: "Turkey",
      logoUrl: "/kennel-logos/blhhh.avif", // self-hosted from HC blob; magic bytes confirmed AVIF
      // Fortnightly Saturday — 9 of the 12 counted runs 2026-05 → 2026-11 fell on alternate Saturdays.
      scheduleDayOfWeek: "Saturday", scheduleTime: "5:00 PM", scheduleFrequency: "Biweekly",
      scheduleRules: [
        // MEDIUM: fortnightly since 2026-10-17 (10-17, 10-31, 11-14), but the phase shifted in Sep 2026.
        // anchorDate 2026-10-31 = a confirmed run; INTERVAL=2 needs a phase anchor.
        { rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA", confidence: "MEDIUM", startTime: "17:00", anchorDate: "2026-10-31" },
      ],
      // hashCash omitted — HC "5 TL" is implausible for a run fee; foundedYear unverifiable.
      facebookUrl: "https://www.facebook.com/IncirlikH3/", // FB page "Incirlik Hash House Harriers"
      description:
        "Big Lik Hash House Harriers (Incirlik H3) — the İncirlik hash near Adana, Turkey. A social club that " +
        "runs, sings and drinks beer on fortnightly Saturday trails, always welcoming new members.",
      latitude: 37.0017, longitude: 35.4259, // Incirlik Air Base
    },
    {
      kennelCode: "hannover-h3", shortName: "Hannover H3", fullName: "Hannover Hash House Harriers",
      region: "Hannover", country: "Germany",
      website: "https://www.hannoverhash.de/",
      logoUrl: "/kennel-logos/hannover-h3.png", // self-hosted from HC blob; magic bytes confirmed PNG
      // Sunday noon — both HC runs (#1088 2026-10-25, #1089 2026-11-29) are Sundays (the handoff said Saturday).
      // hannoverhash.de/hareline: "We run every second Sunday and every last Sunday of the month".
      scheduleDayOfWeek: "Sunday", scheduleTime: "12:00 PM", scheduleFrequency: "Twice monthly",
      scheduleNotes: "Second and last Sunday of the month; per-event dates and times come from Harrier Central.",
      foundedYear: 1984, // Half-Mind #1011 first hash 1984-12-27; run #1091 in Dec 2026 fits
      founder: "Old Rock", // Half-Mind #1011. Parent hash Yangon H3 is not in HashTracks.
      description:
        "Hannover Hash House Harriers — 'a drinking club with a running problem', hashing in and around " +
        "Hannover since 1984 on the second and last Sunday of each month.",
      hashCash: "€5", // HC price 5, € currency symbol
      latitude: 52.3759, longitude: 9.732,
    },
    {
      kennelCode: "mobh3", shortName: "Moon Over Barbados H3", fullName: "Moon Over Barbados H3",
      region: "Bridgetown", country: "Barbados",
      logoUrl: "/kennel-logos/mobh3.png", // self-hosted from HC blob; magic bytes confirmed PNG
      scheduleFrequency: "Full Moon", scheduleTime: "7:00 PM", // full-moon cadence → Pass-2 FREQ=LUNAR LOW rule; no weekday
      description: "Moon Over Barbados H3 — the Barbados full-moon hash, running monthly on or near the full moon.",
      foundedYear: 2001,
      founder: "China Brush (co-founder Bandana)",
      parentKennelCode: "barbados-h3",
      facebookUrl: "https://www.facebook.com/groups/256241394710860/",
    },
    {
      kennelCode: "bbh3", shortName: "Barbados Bike H3", fullName: "Barbados Bike H3",
      region: "Bridgetown", country: "Barbados",
      logoUrl: "/kennel-logos/bbh3.png", // self-hosted from HC blob; magic bytes confirmed PNG
      scheduleDayOfWeek: "Sunday", scheduleTime: "6:00 AM", // every HC run is a Sunday 06:00–06:30
      // Half-Mind #765: "Bash is the last Sunday of each month"; the 2026-27 hareline (#106-#118) agrees,
      // except a pre-Christmas ride on Dec 20. Half-Mind's 08:00 loses to HC's 06:00.
      scheduleFrequency: "Monthly",
      scheduleNotes: "Last Sunday of the month (the occasional exception, such as a pre-Christmas ride).",
      website: "https://hashcruise2020.simplesite.com/313623591", // BBH3 hareline page (Half-Mind #765)
      facebookUrl: "https://www.facebook.com/groups/776267715843858/", // "Barbados Bike Hash House Harriers" group
      foundedYear: 2016, // Half-Mind #765 first hash 2016-03-27 (the last Sunday of March 2016)
      founder: "China Brush", // Half-Mind #765; admin of the FB group
      parentKennelCode: "barbados-h3", // Half-Mind #765 parent hash: Barbados H3
      description:
        "Barbados Bike H3 — the Barbados bike hash ('bike bash'), a mountain-bike sibling of the " +
        "Barbados Hash House Harriers, riding around Christ Church / Bridgetown, Barbados, on the last " +
        "Sunday of each month. Helmet and mountain bike required.",
    },
    {
      kennelCode: "sunh3", shortName: "SUNH3", fullName: "Shenanagains Under Nightfall",
      region: "Raleigh, NC", country: "USA",
      logoUrl: "/kennel-logos/sunh3.avif", // self-hosted from HC blob; magic bytes confirmed AVIF
      scheduleFrequency: "Full Moon", // → Pass-2 FREQ=LUNAR LOW rule (2026 runs track the full moon)
      scheduleNotes:
        "Monthly full-moon evening/night hash around the Raleigh/Triangle area (venues rotate — Raleigh, Cary, " +
        "Burlington). Meet ~6:30 PM, circle ~7:00 PM. Run day tracks the full moon.",
      hashCash: "$5",
      dogFriendly: true,
      latitude: 35.78, longitude: -78.64,
      description:
        "Shenanagains Under Nightfall (SUNH3) is a Raleigh/Triangle full-moon night hash — a drinking club with a " +
        "running problem that meets once a lunar month after dark.",
    },
    // ===== CONFIG BATCH C ===== (2 GOOGLE_CALENDAR, 1 GOOGLE_SHEETS, 1 ICAL_FEED source-add)
    {
      // bare "dlh3" taken by Duneland H3 (South Shore, IN) → region-suffixed
      kennelCode: "dlh3-gb",
      shortName: "Devon Lunatics H3",
      fullName: "Devon Lunatics Hash House Harriers",
      region: "Exeter",
      country: "UK",
      website: "https://dlh3.org.uk",
      facebookUrl: "https://www.facebook.com/groups/153125188050687",
      contactEmail: "devonlunaticshashhouseharriers@gmail.com", // dlh3.org.uk mailto (email list + hare sign-up)
      scheduleFrequency: "Full Moon", // dlh3.org.uk: "Running throughout Devon every full moon"
      scheduleTime: "7:30 PM", // 12-hr profile field; full-moon date drifts across weekdays — no fixed scheduleDayOfWeek
      // Kennel GCal: "10th Birthday Hash" 2020-10-31 and "100th Hash" 2018-11-23 → 2010. Half-Mind #1122's
      // 1996-11-27 first-hash date conflicts with the kennel's own calendar, which wins.
      foundedYear: 2010,
      founder: "Rambo", // Half-Mind #1122; the GCal has "Rambo's Full Moon Memorial Hash" (2022-10-09)
      parentKennelCode: "tvh3", // Half-Mind #1122 parent hash: Teign Valley H3 [GB 1984]
      description:
        "Devon Lunatics Hash House Harriers — a full-moon hash running throughout Devon (Exeter and the surrounding East/South Devon area). 'A drinking club with a running problem.'",
      logoUrl: "/kennel-logos/dlh3-gb.png", // self-hosted from dlh3.org.uk; magic bytes confirmed PNG
      // hashCash / dogFriendly / walkersWelcome: unverifiable — omitted (flagged)
    },
    {
      kennelCode: "sh4",
      shortName: "SH4",
      fullName: "South Hams Hash House Harriers",
      region: "South Hams",
      country: "UK",
      website: "https://www.sh4.org.uk/",
      facebookUrl: "https://www.facebook.com/groups/southhamsh3/",
      contactEmail: "thewords@sh4.org.uk",
      foundedYear: 1998, // historical-hashes page: Hash 0001, Kingsbridge Leisure Centre, 06/05/98
      logoUrl: "/kennel-logos/sh4.png", // self-hosted from sh4.org.uk (#logo); magic bytes confirmed PNG
      scheduleDayOfWeek: "Wednesday",
      scheduleTime: "7:30 PM", // 12-hr seed convention; adapter startTime stays 24-hr "19:30"
      scheduleFrequency: "Weekly",
      hashCash: "£2 (first run free; £40/calendar year)",
      walkersWelcome: true, // homepage: "from fast walkers to dedicated runners", long/short splits
      description:
        "The South Hams Hash House Harriers (SH4) run every Wednesday, rain or shine, all year — meeting at " +
        "7:30pm, normally at a South Hams pub in Devon. A very social, all-abilities group with long/short " +
        "splits; new members, visitors and holidaymakers always welcome. First run free.",
      latitude: 50.283,
      longitude: -3.777,
    },
    {
      kennelCode: "isca-h3", // grep-clean; bare "IH3" OMITTED — Ithaca H3 (ih3), live
      shortName: "Isca H3",
      fullName: "Isca Hash House Harriers",
      region: "Exeter",
      country: "UK",
      website: "https://iscah3.uk",
      scheduleDayOfWeek: "Wednesday",
      scheduleTime: "7:30 PM", // 12-hr seed convention; adapter startTime stays 24-hr "19:30"
      scheduleFrequency: "Weekly",
      facebookUrl: "https://www.facebook.com/groups/458558960939413",
      contactEmail: "iscahareraiser@gmail.com",
      foundedYear: 1998,
      dogFriendly: true,
      description:
        "Isca Hash House Harriers — founded 13 May 1998, running every permitted Wednesday since. " +
        "Named after Isca Dumnoniorum, the Roman name for Exeter. A friendly, social group meeting at " +
        "varied (often rural) locations within ~30 minutes of Exeter city centre; a gentle ~1-hour run " +
        "then on-down to a pub. Well-behaved dogs on leads welcome.",
      logoUrl: "/kennel-logos/isca-h3.gif", // self-hosted from iscah3.uk; magic bytes confirmed GIF
      latitude: 50.7184,
      longitude: -3.5339,
      // hashCash / instagramHandle / twitterHandle / walkersWelcome: unverified — omitted (flagged)
    },
    {
      // bare "tvh3" is clear (Burlington VT's "BTVH3" alias is unrelated). shortName kept >4 chars so
      // the synthesized title reads "Teign Valley H3 Trail #N".
      kennelCode: "tvh3",
      shortName: "Teign Valley H3",
      fullName: "Teign Valley Hash House Harriers",
      region: "Torbay",
      country: "UK",
      website: "https://www.teignvalleyh3.com",
      facebookUrl: "https://www.facebook.com/groups/11332464730",
      scheduleDayOfWeek: "Monday",
      scheduleTime: "7:15 PM", // 12-hr seed convention; adapter startTime stays 24-hr "19:15"
      scheduleFrequency: "Weekly",
      walkersWelcome: true,
      description:
        "The 'Party Hash' of South Devon — runs from pubs all over Torbay, Dartmoor and the Teign Valley " +
        "every Monday evening at 7:15pm. Trails marked with flour, chalk or sawdust; typically 3-6 miles " +
        "with short/long options or a leisurely walk; all abilities welcome. First run free.",
      latitude: 50.4619,
      longitude: -3.5253,
      // foundedYear / hashCash / logoUrl / dogFriendly: unverified on the live site (2026-11-05) — omitted
    },
    {
      // bare "EH3" OMITTED — Eugene (eh3-or) / Enfield (eh3) / Edmonton (eh3-ab) collide; code matches IG "coe.h3".
      kennelCode: "coeh3",
      shortName: "City of Exeter H3",
      fullName: "City of Exeter Hash House Harriers",
      region: "Exeter",
      country: "UK",
      website: "https://cityofexeterhhh.blogspot.com/",
      facebookUrl: "https://www.facebook.com/groups/cityofexeterh3",
      instagramHandle: "coe.h3",
      whatsappUrl: "https://chat.whatsapp.com/FJSBEQQ7eHA29uhwELBlVS", // blog header "join our WhatsApp group"
      contactEmail: "info@cityofexeterh3.org.uk", // intro page: "please contact us … info@CityofExeterH3.org.uk"
      founder: "Groucho", // Half-Mind #1114. Parent hash Laarbruch H3 is not in HashTracks.
      // GM omitted: the blog sidebar's "Wide Receiver" is headed "2024/25 mismanagement" (stale).
      scheduleDayOfWeek: "Sunday",
      scheduleTime: "11:00 AM", // 12-hr seed convention; adapter startTime stays 24-hr "11:00"
      scheduleFrequency: "Weekly",
      foundedYear: 2001, // run #1274 "25th Anniversary Hash" on 6 Sep 2026
      dogFriendly: true, // "welcomes all abilities, dogs and families" (All About Us)
      walkersWelcome: true, // "there should always be a walkers option of no more than 2.5 miles"
      description:
        "A non-competitive running/jogging/walking club meeting on Sunday mornings at 11am, usually within " +
        "15 miles of Exeter. Welcomes all abilities, dogs and families, with a walkers option of no more " +
        "than 2.5 miles and longs of up to 6 miles. No need to sign up — just turn up.",
      logoUrl: "/kennel-logos/coeh3.gif", // self-hosted from the blog header; magic bytes confirmed GIF
      latitude: 50.7184,
      longitude: -3.5339,
      // hashCash: no set run fee published — omitted
    },
    {
      // bare "mh3" globally taken (Munich/Montreal/Minneapolis/Memphis/Manila/Dubai); mh3-gb
      // reserved by Manchester H3 (shipped) → city-based
      kennelCode: "mickleover-h3",
      shortName: "Mickleover H3",
      fullName: "Mickleover Hash House Harriers",
      region: "East Midlands",
      country: "UK",
      website: "https://sites.google.com/site/mickleoverh3",
      facebookUrl: "https://www.facebook.com/MickleoverH3/",
      foundedYear: 1993,
      hashCash: "£2 per run (visitors & virgins free; no annual sub)",
      walkersWelcome: true,
      scheduleDayOfWeek: "Monday",
      scheduleTime: "7:15 PM", // 12-hr in Kennel.scheduleTime; adapter/RawEventData startTime stays 24-hr "19:15"
      scheduleFrequency: "Monthly", // 2nd Monday; winter "socials" are non-trail (skipped by the source)
      description:
        "A sociable, mixed running club that starts and finishes at a pub — runners and walkers both welcome. Monthly Monday-evening trails at a different pub within ~30 minutes of Derby.",
      logoUrl: "/kennel-logos/mickleover-h3.jpg", // self-hosted from the Google Sites og:image; magic bytes confirmed JPEG
      latitude: 52.923,
      longitude: -1.526,
      // dogFriendly / instagramHandle / twitterHandle: unstated — omitted (flagged)
    },
    {
      kennelCode: "quorn-h3", shortName: "Quorn H3", fullName: "Quorn Hash House Harriers", region: "East Midlands", country: "UK",
      website: "http://www.quornh3.org.uk/", // NOSONAR — site is HTTP-only (no TLS)
      facebookUrl: "https://www.facebook.com/groups/quornh3",
      foundedYear: 1987, // AboutUs.html: Run 1 on 29 March 1987 from the Free Trade, Sileby
      walkersWelcome: true, // WhoAreWe.html: "walkers or runners"
      // From January 2026 regular trails are the 1st Sunday of each month (events.html);
      // the older About page's "1st and 3rd Sunday" is the pre-2026 pattern.
      scheduleDayOfWeek: "Sunday", scheduleTime: "11:00 AM", scheduleFrequency: "Monthly",
      scheduleRules: [
        { rrule: "FREQ=MONTHLY;BYDAY=1SU", startTime: "11:00", label: "1st Sunday" },
      ],
      logoUrl: "/kennel-logos/quorn-h3.png", // self-hosted (origin is HTTP-only); magic bytes confirmed PNG
      latitude: 52.741,
      longitude: -1.174,
      description:
        "A drinking club with a running problem — Quorn H3 runs for fun in the countryside between Nottingham, Derby and Leicester. Founded 1987; flour-marked trails of about an hour, followed by a circle and a pint.",
      // hashCash: unpublished. dogFriendly: unstated. twitter: unverified (not linked on site).
    },
    {
      kennelCode: "h5-gb", // bare "h5" taken — h5-hash (Harrisburg) / h5-hi (Honolulu)
      shortName: "H5 Hare & Hounds",
      fullName: "Hare and Hounds Hash House Harriers",
      region: "Bedford",
      country: "UK",
      website: "https://www.h5hashers.org.uk/",
      logoUrl: "/kennel-logos/h5-gb.png", // self-hosted site header images/h5logo2021_small.png; magic bytes confirmed PNG
      contactEmail: "info@h5hashers.org.uk", // site footer "Contact us"
      mailingListUrl: "https://www.h5hashers.org.uk/news.shtml", // nav "Join Our Mailing List" (eNews)
      foundedYear: 1991, // homepage: "Hashing since 1991"
      scheduleDayOfWeek: "Sunday",
      scheduleTime: "11:00 AM", // 12-hr; Bank Holiday Mondays 4pm (adapter startTime "16:00")
      scheduleFrequency: "Weekly",
      dogFriendly: true, // homepage: "H5 welcomes dogs to the Hash"
      description:
        "The Hare & Hounds Hash House Harriers (H5) — 'the drinking club with a running problem', hashing " +
        "since 1991. Weekly trails from a different pub across Bedfordshire & North Hertfordshire, Sundays " +
        "at 11am (Bank Holiday Mondays at 4pm). New runners and drinkers always welcome.",
      latitude: 52.1364,
      longitude: -0.4667,
      // hashCash / socials / logo / walkersWelcome: not published on the site (2026-11-05) — omitted
    },
    // ===== CLUSTER 1 ===== (Herts H3 + Bicester H3 full onboard; FUKFM source-add + field fixes below)
    {
      kennelCode: "herts-h3",
      shortName: "Herts H3",
      fullName: "Herts Hash House Harriers",
      region: "Hertfordshire",
      country: "UK",
      website: "https://www.hertshash.co.uk/",
      facebookUrl: "https://www.facebook.com/groups/1896723760468831/",
      foundedYear: 1985,
      dogFriendly: true,
      walkersWelcome: true,
      // hashCash intentionally omitted — not published on the site (unverifiable; do not invent).
      description:
        "The Hash in Hertfordshire — a drinking club with a running problem, founded 10 June 1985. " +
        "Weekly non-competitive trails (3–5 miles) across Hertfordshire, usually starting and finishing " +
        "at a pub. Sunday winter trails at 11:00; Monday summer trails at 19:00. New runners, walkers " +
        "and well-behaved dogs welcome.",
      logoUrl: "/kennel-logos/herts-h3.png", // self-hosted; magic bytes confirmed PNG
      // scheduleDayOfWeek/scheduleTime kept as fallback; scheduleRules is authoritative.
      scheduleDayOfWeek: "Sunday",
      scheduleTime: "11:00 AM", // 12-hr on Kennel.scheduleTime; scheduleRules.startTime stays 24-hr "11:00"/"19:00"
      scheduleRules: [
        // Seasonal same-cadence day/time shift. BYMONTH boundaries are best-effort from the site copy
        // (summer = Monday evenings, winter = Sunday late-morning); the adapter's real dates are authoritative.
        { rrule: "FREQ=WEEKLY;BYDAY=MO;BYMONTH=5,6,7,8", startTime: "19:00", label: "Summer (Mon evening)" },
        { rrule: "FREQ=WEEKLY;BYDAY=SU;BYMONTH=1,2,3,4,9,10,11,12", startTime: "11:00", label: "Winter (Sun morning)" },
      ],
      latitude: 51.8098,
      longitude: -0.2377,
    },
    {
      kennelCode: "essex-h3", shortName: "Essex H3", fullName: "Essex Hash House Harriers", region: "Essex", country: "UK",
      website: "https://essexhhh.co.uk",
      facebookUrl: "https://www.facebook.com/groups/255786294522554/",
      foundedYear: 1984, // about page: emerged at the Dec 1984 AGPU from Danbury HHH (June 1984)
      scheduleDayOfWeek: "Sunday", scheduleTime: "11:00 AM", scheduleFrequency: "Weekly",
      scheduleNotes: "Weekly — a mix of Sunday 11:00 AM runs and weekday (usually Monday) 7:00 PM evening runs.",
      // Runs alternate between Monday 7 PM and Sunday 11 AM with no fixed pattern (hareline, #3624).
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=SU", startTime: "11:00", confidence: "MEDIUM", label: "Sunday morning", displayOrder: 0 },
        { rrule: "CADENCE=WEEKLY;BYDAY=MO", startTime: "19:00", confidence: "LOW", label: "Monday evening", displayOrder: 1 },
      ],
      dogFriendly: true, // home page: "Dogs are welcome at events"
      walkersWelcome: true, // home page: "run, walk or crawl"
      description:
        "Essex Hash House Harriers meet at a different pub in Essex each week for a run following a trail of flour, then a few drinks back at the pub. New faces always welcome — run, walk or crawl!",
      logoUrl: "/kennel-logos/essex-h3.jpg", // self-hosted from the tokenized wsimg og:image; magic bytes confirmed JPEG
      // hashCash: unpublished. instagram/twitter: none on site.
    },
    {
      kennelCode: "donnington-h3", shortName: "Donnington H3", fullName: "Donnington Hash House Harriers", region: "Shropshire", country: "UK",
      website: "https://www.donningtonh3.co.uk/",
      facebookUrl: "https://www.facebook.com/Dh3running/",
      foundedYear: 1976, founder: "Ray Thornton",
      hashCash: "£2",
      // Flat fields are the fallback; scheduleRules (seasonal) is authoritative.
      scheduleDayOfWeek: "Monday", scheduleTime: "6:30 PM", scheduleFrequency: "Weekly",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=MO", startTime: "18:30", label: "Summer", validFrom: "04-01", validUntil: "09-30", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SU", startTime: "11:00", label: "Winter", validFrom: "10-01", validUntil: "03-31", displayOrder: 1 },
      ],
      description:
        "A Drinking Club with a Running Problem. Donnington Hash House Harriers (DH3), founded 1976 at the Army Ordnance Depot in Donnington, Telford — the third Hash founded in the UK. Weekly trails across Shropshire: Monday evenings in summer, Sunday mornings in winter.",
      logoUrl: "/kennel-logos/donnington-h3.jpg", // self-hosted; magic bytes confirmed JPEG
      latitude: 52.6784,
      longitude: -2.4453,
      // instagram/twitter: none on site. dogFriendly/walkersWelcome: unstated.
    },
    {
      kennelCode: "cambridge-h3", shortName: "Cambridge H3", fullName: "Cambridge Hash House Harriers", region: "Cambridge", country: "UK",
      website: "https://www.ch3.co.uk/",
      foundedYear: 1978, // Hashtory: started from a Cambridge Evening News personal ad, 11 Sep 1978
      founder: "Howard Taylor", // Hashtory: placed the ad; "an inaugural runner with the Bankok Hash in Thailand in 1977"
      parentKennelCode: "bkk-h3", // Half-Mind #1104 parent hash: Bangkok H3
      contactEmail: "enquiries@ch3.co.uk", // /contacts: "Use this for general enquiries"
      scheduleDayOfWeek: "Sunday", scheduleTime: "11:00 AM", scheduleFrequency: "Weekly",
      hashCash: "£3 (first run free)",
      description:
        "A drinking club with a running problem — a non-competitive Sunday-morning run around the Cambridgeshire countryside at 11am, followed by a beer in a local pub. First run free.",
      logoUrl: "/kennel-logos/cambridge-h3.gif", // self-hosted; magic bytes confirmed GIF89a
      latitude: 52.2053,
      longitude: 0.1218,
      // Contacts are email + a Google group only — no social links. dogFriendly/walkersWelcome: unstated.
    },
    {
      kennelCode: "mkh3", shortName: "MKH3", fullName: "Milton Keynes Hash House Harriers", region: "Milton Keynes", country: "UK",
      website: "https://mkh3.co.uk",
      facebookUrl: "https://www.facebook.com/MiltonKeynesH3/",
      foundedYear: 1990, // history page: started Monday 28 May 1990
      scheduleDayOfWeek: "Monday", scheduleTime: "7:00 PM", scheduleFrequency: "Fortnightly",
      scheduleNotes: "Monday evenings, currently about fortnightly — meet in the pub from ~6:50pm, run ~7pm. Weekly from 1990; occasional daytime bank-holiday and special runs.",
      // "Fortnightly" without a phase → undated LOW sentinel (backfill Pass 2 can't parse "Fortnightly").
      scheduleRules: [{ rrule: "CADENCE=BIWEEKLY;BYDAY=MO", startTime: "19:00", confidence: "LOW" }],
      walkersWelcome: true, // about-us: "walk round at the back with the knitting circle"
      description:
        "A drinking club with a running problem — hashing in and around Milton Keynes since 1990. Monday-evening trails of 3–4 miles with checks, holds and fish hooks so walkers, joggers and runners of all abilities can join, then beer and the hash circle.",
      logoUrl: "/kennel-logos/mkh3.gif", // self-hosted from a concrete5 application/files path; magic bytes confirmed GIF89a
      // hashCash / dogFriendly: unpublished.
    },
    {
      kennelCode: "warwick-h3", shortName: "Warwick H3", fullName: "Warwick Hash House Harriers", region: "Warwick", country: "UK",
      website: "https://www.warwickhash.org.uk/",
      facebookUrl: "https://www.facebook.com/WarwickHHH",
      scheduleDayOfWeek: "Monday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Monday evenings at 7:00 PM (very occasionally Tuesday when Monday is a public holiday).",
      walkersWelcome: true, // homepage "Who": social jogging, "Hashing is not a race"
      description:
        "Warwick Hash House Harriers — a 'drinking club with a running problem' — meet on Monday evenings for 3–4 mile flour-laid trails starting and finishing at a pub within about 10 miles of Warwick (Warwick, Leamington Spa, Kenilworth, Wellesbourne, Rugby). Runs are social, not races; walkers welcome.",
      logoUrl: "/kennel-logos/warwick-h3.png", // self-hosted og:image (resized to 512px); magic bytes confirmed PNG
      latitude: 52.2823,
      longitude: -1.5849,
      // foundedYear / hashCash / dogFriendly: not published. Strava club exists (no Kennel field).
    },
    {
      kennelCode: "bicester-h3",
      shortName: "Bicester H3",
      fullName: "Bicester Hash House Harriers",
      region: "Bicester",
      country: "UK",
      website: "http://bicesterh3.com", // NOSONAR — HTTP-only: HTTPS fails TLS verification (self-signed cert, checked 2026-11-05)
      facebookUrl: "https://www.facebook.com/groups/187643361712005/",
      instagramHandle: "Bicester_Hash_House_Harriers",
      foundedYear: 1974,
      hashCash: "£3 (first 2 runs free)",
      walkersWelcome: true,
      scheduleFrequency: "Weekly",
      scheduleDayOfWeek: "Monday",
      scheduleTime: "7:00 PM", // 12-hour Kennel.scheduleTime; seasonal — see scheduleNotes
      scheduleNotes: "Weekly. Summer: Monday 7:00 PM. Winter: Sunday 11:00 AM (seasonal switch).",
      // Seasonal same-cadence shift. Boundaries from the 2023-2026 archive: Mondays
      // late April -> mid September (2025: Mon from 04-28, Sun again from 09-14),
      // Sundays otherwise. BYMONTH is month-granular, so April/September are
      // best-effort (both are split months); the feed's real dates are authoritative.
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=MO;BYMONTH=4,5,6,7,8", startTime: "19:00", label: "Summer (Mon evening)" },
        { rrule: "FREQ=WEEKLY;BYDAY=SU;BYMONTH=1,2,3,9,10,11,12", startTime: "11:00", label: "Winter (Sun morning)" },
      ],
      description:
        "Bicester H3 — 'a drinking club with a running problem'. Founded 1 April 1974 by Ray Thornton " +
        "(ex-Singapore H3), Bicester is the oldest weekly running hash in the UK. Trails of 3–6 miles " +
        "across Oxfordshire, Buckinghamshire and the borders, laid from country pubs; summer runs are " +
        "Monday evenings, winter runs Sunday mornings. First two runs free, then £3.",
      logoUrl: "/kennel-logos/bicester-h3.png", // self-hosted; white-on-transparent, magic bytes confirmed PNG
      latitude: 51.9007,
      longitude: -1.1522,
      // dogFriendly: unstated — omitted (flagged)
    },
    {
      kennelCode: "oxford-h3", shortName: "Oxford H3", fullName: "Oxford Hash House Harriers", region: "Oxford", country: "UK",
      website: "https://www.oxfordh3.org.uk",
      facebookUrl: "https://www.facebook.com/groups/oxfordh3/",
      instagramHandle: "oxfordh3",
      twitterHandle: "oxfordh3",
      foundedYear: 1999, // /about/: first run 6 Oct 1999, The Royal Oak, Woodstock Road
      hashCash: "£4 (first 3 runs free); food and beer provided",
      walkersWelcome: true, // /about/: short-cuts let "slower runners and walkers" catch up
      // Flat fields are the fallback; scheduleRules (seasonal) is authoritative.
      scheduleDayOfWeek: "Wednesday", scheduleTime: "7:00 PM", scheduleFrequency: "Weekly",
      scheduleNotes: "Wednesday 7:00 PM. Weekly from April to mid-October; fortnightly over the winter.",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=WE", startTime: "19:00", label: "Summer (weekly)", validFrom: "04-01", validUntil: "10-15", displayOrder: 0 },
        // Winter fortnightly phase anchored on a real run (#1370, 4 Nov 2026).
        { rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=WE", anchorDate: "2026-11-04", startTime: "19:00", label: "Winter (fortnightly)", validFrom: "10-16", validUntil: "03-31", displayOrder: 1 },
      ],
      description:
        "Oxford Hash House Harriers — 'a drinking club with a running problem', founded 6 October 1999 as a Bicester H3 offshoot. The self-styled 'Odd Sock Hash' (motto Poto Ergo Curro) runs on Wednesday evenings at 7 p.m. on flour trails across Oxford and the Oxfordshire countryside — weekly in summer, fortnightly in winter — finishing with a beer stop, food and a circle. Newcomers welcome; first three runs free, then £4.",
      logoUrl: "/kennel-logos/oxford-h3.gif", // self-hosted; magic bytes confirmed GIF89a
      latitude: 51.752,
      longitude: -1.2577,
      // dogFriendly: unstated.
    },
    {
      // Site brands itself "HWH3", but a <=4-char shortName makes friendlyKennelName fall
      // back to fullName, so the longer form is the shortName and "HWH3" is an alias.
      kennelCode: "hwh3",
      shortName: "High Wycombe H3",
      fullName: "High Wycombe Hash House Harriers",
      region: "High Wycombe",
      country: "UK",
      website: "https://www.hwh3.co.uk/",
      // twitterHandle "_hwh3" omitted: the home page says the Twitter hashbot "isn't going to be resurrected".
      logoUrl: "https://www.hwh3.co.uk/site/assets/images/logo.svg", // stable theme asset (not tokenized); rendered unoptimized
      foundedYear: 1991, // /about/: first run Tue 5 March 1991, The Stag and Huntsmen, Hambleden (Half-Mind #1153 agrees)
      dogFriendly: true, // home page: "You and your dog are welcome"
      walkersWelcome: true, // /about/join-us/: long (~5 mi) and short (~3.4 mi) trails; walkers welcomed
      scheduleFrequency: "Weekly",
      // Flat fields are the fallback; scheduleRules is authoritative.
      scheduleDayOfWeek: "Tuesday",
      scheduleTime: "7:45 PM", // 12-hour Kennel.scheduleTime; scheduleRules.startTime stays 24-hour
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=TU", startTime: "19:45", label: "Weekly Tuesday" },
      ],
      description:
        "Weekly Tuesday-evening hash through the Chilterns countryside, starting from a pub within about 10 miles of High Wycombe. Long (~5 mi) and short (~3.4 mi) trails; dogs and walkers welcome. Running since 1991.",
      // hashCash: unpublished. lat/lng: omitted — the kennel roams between pubs.
      founder: "Mouth & Gill Gilby (co-founder Robin Higgons)",
    },
    {
      kennelCode: "worthy-h3",
      shortName: "Worthy Winchester H3",
      fullName: "Worthy Winchester Hash House Harriers",
      region: "Winchester",
      country: "UK",
      website: "https://worthyh3.com/",
      // kennelCode `wwh3` is Whiskey Wednesday (Chicago); bare "WWH3" is deliberately not an alias.
      logoUrl: "/kennel-logos/worthy-h3.webp", // self-hosted from worthyh3.com/wp-content/uploads/2023/03/Hash-Sym-1.webp (RIFF/WEBP magic bytes)
      foundedYear: 1984, // /about: "founded at Worthy Down, Hampshire on 18th January 1984" (Half-Mind #1221 says 17 Jan)
      facebookUrl: "https://www.facebook.com/groups/theveryworthywinchesterhhh/", // /about (#3430)
      contactEmail: "worthyh384@gmail.com", // /contact-us
      hashCash: "Pay as you go (first run free)", // /about and home page; no amount published
      dogFriendly: true, // /about: "Dogs are welcome too!"
      walkersWelcome: true, // /about: walkers' route 2-2.5 mi
      scheduleFrequency: "Weekly",
      scheduleDayOfWeek: "Monday",
      scheduleTime: "6:45 PM", // 12-hour Kennel.scheduleTime; scheduleRules.startTime stays 24-hour
      scheduleNotes:
        "Every Monday evening (not over Christmas): meet 6:30 PM, off at 6:45 PM. Winter 'Wibbly Wobbly' live-hare hash on alternate Wednesdays, 7:00 PM.",
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=MO", startTime: "18:45", label: "Weekly Monday" },
      ],
      description:
        "Founded at Worthy Down, Hampshire, in January 1984, this friendly Winchester hash meets at a pub every Monday evening for a runners' trail of 4\u20135 miles and a walkers' trail of 2\u20132.5 miles, ending back at the pub for down-downs. Runners, walkers, families and dogs are welcome.",
      // The Wibbly Wobbly series (own numbering) is not in the Tribe feed.
    },
    {
      kennelCode: "newch3",
      slug: "new-cotswold-h3", // pinned — toSlug("N.E.W. Cotswold H3") would give "n-e-w-cotswold-h3"
      shortName: "N.E.W. Cotswold H3",
      fullName: "N.E.W. Cotswold Hash House Harriers",
      region: "Cotswolds",
      country: "UK",
      website: "https://www.newch3.org.uk",
      contactEmail: "4humansponge@gmail.com", // homepage contact line
      logoUrl: "/kennel-logos/newch3.png", // self-hosted from newch3.org.uk/images/hare.png; magic bytes confirmed PNG
      scheduleDayOfWeek: "Sunday",
      scheduleTime: "11:00 AM", // 12-hr seed convention; adapter startTime stays 24-hr "11:00"
      scheduleFrequency: "Biweekly",
      // Strictly alternate Sundays (51 of 52 runs on one week-parity); anchor = a recent run.
      scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SU", anchorDate: "2026-10-25", startTime: "11:00", confidence: "MEDIUM" }],
      foundedYear: 2019, // /past/: run #1, 13 January 2019
      description:
        "N.E.W. Cotswold Hash House Harriers — out on trail in the North, East or West Cotswolds every other " +
        "Sunday at 11:00am, across Gloucestershire, Worcestershire, Oxfordshire and Warwickshire.",
      latitude: 51.8875,
      longitude: -1.7594,
      // facebookUrl: the handoff's FB group is no longer linked from the site (2026-11-05) — omitted.
    },
    {
      // Bare "MH3"/"MVH3" are taken globally (Munich, Montreal…; Mount Vernon) → city code.
      kennelCode: "malvern-h3",
      shortName: "Malvern H3",
      fullName: "Malvern Hash House Harriers",
      region: "Malvern",
      country: "UK",
      website: "https://www.malvernhash.co.uk",
      facebookUrl: "https://www.facebook.com/groups/61731295743/",
      foundedYear: 1981,
      dogFriendly: true,
      walkersWelcome: true,
      scheduleFrequency: "Weekly",
      scheduleDayOfWeek: "Tuesday",
      scheduleTime: "7:00 PM",
      scheduleNotes: "Weekly Tuesday, year-round. ON at 7:00 PM; runs last ~1–1½ h.",
      description:
        "Malvern H3 — a friendly, dog- and walker-friendly hash meeting every Tuesday evening at a pub " +
        "within ~10 miles of Malvern, Worcestershire. Founded 31 March 1981 as a Bicester H3 offshoot. " +
        "Trails are usually a Long (~4–5 mi) and a Short (~2–3 mi); runs last about 1–1½ hours.",
      latitude: 52.1101,
      longitude: -2.3265,
      // hashCash unpublished; logo: the only homepage image is a weekly-rotating banner photo — omitted.
    },
    {
      // Bare "c2h3" + bare "C2H3" alias belong to Corpus Christi H3 → UK-suffixed code,
      // descriptive shortName so the slug doesn't collide.
      kennelCode: "c2h3-gb",
      slug: "cheltenham-cotswold-h3",
      shortName: "Cheltenham & Cotswold H3",
      fullName: "Cheltenham & Cotswold Hash House Harriers",
      region: "Cotswolds",
      country: "UK",
      website: "https://c2h3.co.uk",
      logoUrl: "/kennel-logos/c2h3-gb.png", // self-hosted from c2h3.co.uk; magic bytes confirm PNG
      foundedYear: 1981, // History page: "established on 25th January 1981" (the 1984 meta tag is boilerplate)
      // New to Hashing: "established on 25th January 1981 by PMW and Basil" (Half-Mind #1110;
      // its co-founder list names others — the kennel's own site wins).
      founder: "PMW & Basil",
      parentKennelCode: "lsw-h3", // Half-Mind #1110 parent hash: Little Sai Wan H3
      walkersWelcome: true,
      // Fallback only — the iCal carries the real per-run day/time (Sunday daytimes in winter).
      scheduleFrequency: "Weekly",
      scheduleDayOfWeek: "Monday",
      scheduleTime: "7:00 PM",
      // Seasonal (UK clocks): Monday 19:00 evenings until BST ends, then Sunday 14:30 runs
      // (iCal: Mondays Jul 13 – Oct 19 2026, Sundays from Oct 25). Spring switch assumed Apr 1.
      scheduleRules: [
        { rrule: "FREQ=WEEKLY;BYDAY=MO", startTime: "19:00", confidence: "MEDIUM", label: "Summer", validFrom: "04-01", validUntil: "10-24", displayOrder: 0 },
        { rrule: "FREQ=WEEKLY;BYDAY=SU", startTime: "14:30", confidence: "MEDIUM", label: "Winter", validFrom: "10-25", validUntil: "03-31", displayOrder: 1 },
      ],
      description:
        "A family-orientated, non-competitive social running club — 'a drinking club with a running problem' — " +
        "established 25 January 1981, running weekly through the towns, villages and countryside of Cheltenham " +
        "and the Cotswolds (Gloucestershire, Worcestershire and Herefordshire). Monday evenings in summer, moving " +
        "to Sunday daytimes in autumn/winter; first run free.",
      latitude: 51.9,
      longitude: -2.08,
      // hashCash: amount unpublished ("first run free, small fee"); dogFriendly unstated.
    },
    {
      // Bare "ch3" + bare "CH3" alias belong to Chicago H3 → UK-suffixed code.
      kennelCode: "ch3-gb",
      shortName: "Chichester H3",
      fullName: "Chichester Hash House Harriers",
      region: "Chichester",
      country: "UK",
      website: "https://www.chihhh.org.uk",
      facebookUrl: "https://www.facebook.com/chichesterhhh",
      logoUrl: "/kennel-logos/ch3-gb.avif", // self-hosted from the kennel's Harrier Central upload; magic bytes confirm AVIF
      foundedYear: 1983,
      founder: "Phil Spooner", // Half-Mind #1112 (first hash 1983-09-11)
      parentKennelCode: "motherh3", // Half-Mind #1112 parent hash: Kuala Lumpur H3
      gm: "Cock Burns & Bika", // contacts.php "Joint Masters" (page updated 10 Nov 2026)
      hareRaiser: "Bambi", // contacts.php "Hare Razor"
      mailingListUrl: "https://www.chihhh.org.uk/latest.php", // "Subscribe to get 'ChichesterHashNotes' delivered by email"
      hashCash: "Free",
      dogFriendly: true,
      walkersWelcome: true,
      // Legacy flat fields kept for fallback only — scheduleRules below are authoritative.
      scheduleDayOfWeek: "Sunday",
      scheduleTime: "11:00 AM",
      scheduleFrequency: "Biweekly",
      scheduleRules: [
        // INTERVAL=2 needs an anchor for phase: 2026-10-18 is Run 1096.
        { rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SU", startTime: "11:00", anchorDate: "2026-10-18", displayOrder: 0 },
      ],
      description:
        "Chichester Hash House Harriers — a small group of runners and walkers hashing the South West Sussex " +
        "and South East Hampshire countryside on alternate Sundays. Flour trails, a loose set of rules, a pub " +
        "afterwards. Visitors, walkers and dogs welcome; it's free.",
      latitude: 50.8365,
      longitude: -0.7792,
    },
  ];

