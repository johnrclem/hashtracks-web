import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  parseDashedTrailSummary, ICalAdapter, parseICalSummary, extractHaresFromDescription, extractLocationFromDescription, extractOnOnVenueFromDescription, extractCostFromDescription, extractMapsUrlFromDescription, coalesceEndpointDuplicates, stripTitleKennelRunPrefix, paramValue, normalizeLocMapUrl, splitGridRefSummary, gridRefPreambleHares } from "./adapter";
import type { RawEventData } from "../types";
import type { Source } from "@/generated/prisma/client";
import type { ParameterValue } from "node-ical";
import { SOURCES } from "../../../prisma/seed-data/sources";
import { compilePatterns } from "../utils";

// Minimal ICS content for testing
const SAMPLE_ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//Test//EN
CALSCALE:GREGORIAN
X-WR-CALNAME:Test Calendar
BEGIN:VEVENT
UID:com.test.run-1
DTSTART;TZID=America/Los_Angeles:20260301T181500
DTEND;TZID=America/Los_Angeles:20260301T211500
SUMMARY:SFH3 #2300: Test Trail
DESCRIPTION:Hare: Test Hasher\\n\\nOn On On: Test Bar
LOCATION:Golden Gate Park
GEO:37.7694;-122.4862
URL:https://www.sfh3.com/runs/1
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:com.test.run-2
DTSTART;TZID=America/Los_Angeles:20260305T181500
DTEND;TZID=America/Los_Angeles:20260305T211500
SUMMARY:GPH3 #1700
LOCATION:Alamo Square
URL:https://www.sfh3.com/runs/2
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:com.test.run-3
DTSTART;TZID=America/Los_Angeles:20260310T183000
DTEND;TZID=America/Los_Angeles:20260310T213000
SUMMARY:FHAC-U: BAWC 5
DESCRIPTION:Hares: Alpha & Omega\\n\\nDirections: Take 101 South
LOCATION:San Jose
URL:https://www.sfh3.com/runs/3
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:com.test.run-4
DTSTART;TZID=America/Los_Angeles:20260315T140000
DTEND;TZID=America/Los_Angeles:20260315T170000
SUMMARY:Marin H3 #290
DESCRIPTION:Hare: Trail Blazer
LOCATION:Mill Valley
URL:https://www.sfh3.com/runs/4
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:com.test.run-5
DTSTART;TZID=America/Los_Angeles:20260307T093000
DTEND;TZID=America/Los_Angeles:20260307T123000
SUMMARY:Hand Pump Workday
LOCATION:McLaren Park
URL:https://www.sfh3.com/runs/5
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:com.test.run-6
DTSTART;VALUE=DATE:20260620
DTEND;VALUE=DATE:20260622
SUMMARY:Bay 2 Blackout 2026
LOCATION:Somewhere in NorCal
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:com.test.run-7
DTSTART;TZID=America/Los_Angeles:20260312T183000
DTEND;TZID=America/Los_Angeles:20260312T213000
SUMMARY:Agnews #1510
LOCATION:Sunnyvale
DTSTAMP:20260201T000000Z
STATUS:CANCELLED
END:VEVENT
BEGIN:VEVENT
UID:com.test.run-8
DTSTART;TZID=America/New_York:20260308T140000
DTEND;TZID=America/New_York:20260308T170000
SUMMARY:SFH3 #2301: Location In Desc
DESCRIPTION:Where: The Brass Tap\\nhttps://www.google.com/maps/place/The+Brass+Tap\\nHare: Test Runner
DTSTAMP:20260201T000000Z
END:VEVENT
END:VCALENDAR`;

function buildMockSource(overrides: Partial<Source> = {}): Source {
  return {
    id: "test-source-id",
    name: "SFH3 iCal Feed",
    url: "https://www.sfh3.com/calendar.ics?kennels=all",
    type: "ICAL_FEED",
    trustLevel: 8,
    scrapeFreq: "daily",
    scrapeDays: 90,
    isActive: true,
    config: {
      kennelPatterns: [
        ["^SFH3", "SFH3"],
        ["^GPH3", "GPH3"],
        ["^EBH3", "EBH3"],
        ["^SVH3", "SVH3"],
        ["^FHAC-U", "FHAC-U"],
        ["^Agnews", "AGNEWS"],
        ["^Marin H3", "MARINH3"],
        ["^FCH3", "FCH3"],
        ["^FMH3", "FMH3"],
        ["^BARH3", "BARH3"],
        ["^VMH3", "VMH3"],
      ],
      defaultKennelTag: "SFH3",
      skipPatterns: ["^Hand Pump"],
    },
    lastScrapedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Source;
}

// ---------- Unit tests for pure functions ----------

describe("paramValue", () => {
  it("returns string directly", () => {
    expect(paramValue("Hello")).toBe("Hello");
  });

  it("extracts val from ParameterValue object", () => {
    expect(paramValue({ val: "Hello", params: { LANGUAGE: "en" } })).toBe("Hello");
  });

  it("returns undefined for null/undefined", () => {
    expect(paramValue(undefined)).toBeUndefined();
    expect(paramValue(null as unknown as ParameterValue)).toBeUndefined();
  });
});

describe("parseICalSummary", () => {
  const patterns: [string, string][] = [
    ["^SFH3", "SFH3"],
    ["^GPH3", "GPH3"],
    ["^FHAC-U", "FHAC-U"],
    ["^Agnews", "AGNEWS"],
    ["^Marin H3", "MARINH3"],
  ];

  it("parses kennel + run number + title", () => {
    const result = parseICalSummary("SFH3 #2285: A Very Heated Rivalry", patterns);
    expect(result.kennelTag).toBe("SFH3");
    expect(result.runNumber).toBe(2285);
    expect(result.title).toBe("A Very Heated Rivalry");
  });

  it("parses kennel + run number without title", () => {
    const result = parseICalSummary("GPH3 #1696", patterns);
    expect(result.kennelTag).toBe("GPH3");
    expect(result.runNumber).toBe(1696);
    expect(result.title).toBeUndefined();
  });

  it("parses kennel + title without run number", () => {
    const result = parseICalSummary("FHAC-U: BAWC 5", patterns);
    expect(result.kennelTag).toBe("FHAC-U");
    expect(result.runNumber).toBeUndefined();
    expect(result.title).toBe("BAWC 5");
  });

  it("parses kennel with space in name", () => {
    const result = parseICalSummary("Marin H3 #288", patterns);
    expect(result.kennelTag).toBe("MARINH3");
    expect(result.runNumber).toBe(288);
  });

  it("parses Agnews with case-insensitive match", () => {
    const result = parseICalSummary("Agnews #1508", patterns);
    expect(result.kennelTag).toBe("AGNEWS");
    expect(result.runNumber).toBe(1508);
  });

  it("uses defaultKennelTag for unmatched events", () => {
    const result = parseICalSummary("Bay 2 Blackout 2026", patterns, "SFH3");
    expect(result.kennelTag).toBe("SFH3");
    expect(result.runNumber).toBeUndefined();
  });

  it("returns UNKNOWN when no patterns and no default", () => {
    const result = parseICalSummary("Unknown Event");
    expect(result.kennelTag).toBe("UNKNOWN");
  });

  it("handles decimal run numbers", () => {
    const result = parseICalSummary("SFH3 #2274.69: Nice Trail", patterns);
    expect(result.runNumber).toBe(2274);
    expect(result.title).toBe("Nice Trail");
  });

  // Reading H3 (#1785)
  it("keeps the theme after the run number (Reading #1202)", () => {
    const result = parseICalSummary("RH3 #1202: Clowning Around Hash", [], "rh3");
    expect(result.kennelTag).toBe("rh3");
    expect(result.runNumber).toBe(1202);
    expect(result.title).toBe("Clowning Around Hash");
  });

  it("rejects an unconfirmed-run placeholder and drops the bare marker title", () => {
    const result = parseICalSummary("RH3: #120?", [], "rh3");
    expect(result.runNumber).toBeUndefined();
    expect(result.title).toBeUndefined();
  });

  it("strips a leading placeholder marker but keeps the theme", () => {
    const result = parseICalSummary("RH3: #120? Kegs & Eggs", [], "rh3");
    expect(result.runNumber).toBeUndefined();
    expect(result.title).toBe("Kegs & Eggs");
  });

  // #1955: with keepNonKennelTitlePrefix on, an event-type prefix is NOT a
  // kennel prefix — it must not be stripped. "Hash Lunch" matches neither a
  // run marker nor the resolved kennel tag, so parseICalSummary leaves `title`
  // undefined and the caller keeps the full summary (asserted in the
  // ICalAdapter integration test).
  it("keeps an event-type prefix when keepNonKennelTitlePrefix is set (Perth Hash Lunch)", () => {
    const result = parseICalSummary("Hash Lunch: Friday 5th June", [], "perth-h3", true);
    expect(result.kennelTag).toBe("perth-h3");
    expect(result.runNumber).toBeUndefined();
    expect(result.title).toBeUndefined();
  });

  it("still strips a kennel prefix that matches the default tag when the flag is set", () => {
    // Guard the boundary: a real kennel prefix on a default-tag source must
    // keep stripping. "Perth H3" normalizes to the tag "perth-h3".
    const result = parseICalSummary("Perth H3: Mismanagement Mingle", [], "perth-h3", true);
    expect(result.title).toBe("Mismanagement Mingle");
  });

  it("strips ANY prefix by default (flag off) — preserves legacy multi-kennel feed behavior", () => {
    // The Reading regional Localendar tags everything `rh3` but carries full
    // kennel-name prefixes ("Lehigh Valley HHH: Mayfair Hash"). With the flag
    // off these must keep stripping to a clean event title.
    const result = parseICalSummary("Lehigh Valley HHH: Mayfair Hash", [], "rh3");
    expect(result.title).toBe("Mayfair Hash");
    // And the same summary is KEPT once the flag is on (kennel name ≠ tag).
    const kept = parseICalSummary("Lehigh Valley HHH: Mayfair Hash", [], "rh3", true);
    expect(kept.title).toBeUndefined();
  });

  // #2355 — matchedPattern signals an explicit pattern hit (vs a default fallback)
  // so strictKennelRouting can drop untracked series on a shared feed.
  it("reports matchedPattern true on an explicit kennelPattern hit", () => {
    expect(parseICalSummary("SFH3 #2285: X", patterns).matchedPattern).toBe(true);
  });

  it("reports matchedPattern false when falling back to defaultKennelTag", () => {
    expect(parseICalSummary("BASH #38: Malibog's Beerthday", patterns, "suh3").matchedPattern).toBe(false);
  });
});

describe("stripTitleKennelRunPrefix (#2148 Reading / #2160 ICH3)", () => {
  const READING = ["RH3", "ReadingH3"];

  it("strips a double-colon run marker left after the kennel label (#1203)", () => {
    // parseICalSummary already consumed "RH3:"; the residual "#1203: …" leaks.
    expect(stripTitleKennelRunPrefix("#1203: Deja FuckYou Hash", READING)).toBe("Deja FuckYou Hash");
  });

  it("strips kennel + space-separated run marker (no colon)", () => {
    expect(stripTitleKennelRunPrefix("RH3 #1201 Some Bitches Be Getting Married Hash", READING))
      .toBe("Some Bitches Be Getting Married Hash");
  });

  it("strips a kennel-only prefix (no run number)", () => {
    expect(stripTitleKennelRunPrefix("RH3 Pigs' Head Social", READING)).toBe("Pigs' Head Social");
  });

  it("strips kennel + run + slash connector", () => {
    expect(stripTitleKennelRunPrefix("RH3 #1197 / Rogue North H3 Joint Trail", READING))
      .toBe("Rogue North H3 Joint Trail");
  });

  it("keeps a letter-suffix run marker out of the title (#1191A)", () => {
    expect(stripTitleKennelRunPrefix("RH3 #1191A: Groundhog Day Hash AGAIN", READING))
      .toBe("Groundhog Day Hash AGAIN");
  });

  it("strips the ICH3 spaced '# 60' prefix (#2160)", () => {
    expect(stripTitleKennelRunPrefix("ICH3# 60 Plea Barkin", ["ICH3"])).toBe("Plea Barkin");
  });

  it("leaves a non-matching kennel row untouched (Philadelphia HHH)", () => {
    expect(stripTitleKennelRunPrefix("Philadelphia HHH", READING)).toBe("Philadelphia HHH");
  });

  it("does not eat a sibling code that merely starts with the alias (boundary guard)", () => {
    expect(stripTitleKennelRunPrefix("RH3FM Full Moon", READING)).toBe("RH3FM Full Moon");
  });

  it("returns undefined when nothing real remains", () => {
    expect(stripTitleKennelRunPrefix("RH3 #1203", READING)).toBeUndefined();
  });
});

describe("extractHaresFromDescription", () => {
  it("extracts single hare", () => {
    expect(extractHaresFromDescription("Hare: Trail Blazer")).toBe("Trail Blazer");
  });

  it("extracts multiple hares with &", () => {
    expect(extractHaresFromDescription("Hares: Alpha & Omega")).toBe("Alpha & Omega");
  });

  // Reading H3 (#1785) — clip hares at a standing "More details to cum"
  // notice OR at the next inline field label (On-On / Hash Cash) when the
  // kennel packs everything onto one DESCRIPTION line with no newline.
  it.each<[string, string]>([
    ["Hare: Sex Toys for Everyone More details to cum", "Sex Toys for Everyone"],
    ["Hares: Dances with Whores More details to cum", "Dances with Whores"],
    ["Hares: Decoy & More details to cum", "Decoy"],
    ["Hare: Decoy More to come", "Decoy"],
    // Live #1202: hares run straight into On-On: and Hash Cash: on one line.
    [
      "Hares: Sex Toys & Silence of the Goats On-On: Reading Regional Airport Hash Cash: $5 Note on out at 12pm",
      "Sex Toys & Silence of the Goats",
    ],
  ])("clips the description trailer/fields from %j", (desc, expected) => {
    expect(extractHaresFromDescription(desc)).toBe(expected);
  });

  it("handles ICS escaped newlines", () => {
    expect(
      extractHaresFromDescription("Hare: Lost in Fourskin\\n\\nOn On On: Cozy Car"),
    ).toBe("Lost in Fourskin");
  });

  it("handles ICS escaped commas", () => {
    expect(
      extractHaresFromDescription("Hares: Hash\\, Slinger\\, Jr"),
    ).toBe("Hash, Slinger, Jr");
  });

  it("returns undefined when no hare info", () => {
    expect(extractHaresFromDescription("Directions: Take 101 South")).toBeUndefined();
  });

  it("handles multiline description", () => {
    const desc = "Some intro text\\n\\nHare: Captain Hash\\n\\nMore info here";
    expect(extractHaresFromDescription(desc)).toBe("Captain Hash");
  });

  // Custom hare patterns (configurable via source config)
  it("uses custom patterns when provided", () => {
    expect(
      extractHaresFromDescription("WHO ARE THE HARES:  Used Rubber & Leeroy", [
        String.raw`(?:^|\n)\s*WHO ARE THE HARES:\s*(.+)`,
      ]),
    ).toBe("Used Rubber & Leeroy");
  });

  it("falls back to defaults when customPatterns is empty", () => {
    expect(extractHaresFromDescription("Hare: Trail Blazer", [])).toBe("Trail Blazer");
  });

  it("custom patterns replace defaults", () => {
    expect(
      extractHaresFromDescription("Hare: Mudflap", [String.raw`(?:^|\n)\s*Laid by:\s*(.+)`]),
    ).toBeUndefined();
  });

  it("skips malformed custom patterns gracefully", () => {
    expect(
      extractHaresFromDescription("Laid by: Speedy", ["[invalid(", String.raw`(?:^|\n)\s*Laid by:\s*(.+)`]),
    ).toBe("Speedy");
  });

  it("extracts Berlin H3 'Who: Trail laid by X' hares with custom pattern (#838)", () => {
    // Berlin H3 iCal descriptions have a multi-line Location/When/Who block.
    // Runs #2331 and #2332 verbatim shape:
    const desc2331 =
      "Location: Bellevueallee 1\nWhen: 15:30\nWho: Trail laid by Silent P\nWhat to bring: beer";
    const desc2332 =
      "Location: Invalidenpark\nWhen: 15:30\nWho: Trail laid by Love Balls\nWhat to bring: headtorch";
    const berlinPattern = [
      String.raw`(?:^|\n)\s*Who:\s*Trail\s+laid\s+by\s+([^,\n]+)`,
    ];
    expect(extractHaresFromDescription(desc2331, berlinPattern)).toBe("Silent P");
    expect(extractHaresFromDescription(desc2332, berlinPattern)).toBe("Love Balls");
  });
});

describe("extractLocationFromDescription", () => {
  it("extracts 'Where:' pattern", () => {
    expect(extractLocationFromDescription("Where: The Brass Tap")).toBe("The Brass Tap");
  });

  it("extracts 'Location:' pattern", () => {
    expect(extractLocationFromDescription("Location: Central Park")).toBe("Central Park");
  });

  it("extracts 'Start:' pattern", () => {
    expect(extractLocationFromDescription("Start: Brooklyn Bridge Park")).toBe("Brooklyn Bridge Park");
  });

  it("extracts 'Starting Location:' pattern", () => {
    expect(extractLocationFromDescription("Starting Location: Union Square")).toBe("Union Square");
  });

  it("handles ICS escaped newlines", () => {
    expect(
      extractLocationFromDescription(String.raw`Where: The Brass Tap\nMore info here`),
    ).toBe("The Brass Tap");
  });

  it("strips embedded Maps URLs from location text", () => {
    expect(
      extractLocationFromDescription("Where: The Brass Tap https://www.google.com/maps/place/The+Brass+Tap"),
    ).toBe("The Brass Tap");
  });

  it("handles ICS escaped commas", () => {
    expect(
      extractLocationFromDescription(String.raw`Where: 123 Main St\, Suite 4`),
    ).toBe("123 Main St, Suite 4");
  });

  it("returns undefined when no location pattern found", () => {
    expect(extractLocationFromDescription(String.raw`Hare: Trail Blazer\nOn On On: Cozy Car`)).toBeUndefined();
  });

  it("handles multiline description with location in the middle", () => {
    const desc = String.raw`Hare: Captain Hash\n\nWhere: Fells Point\n\nBring $5`;
    expect(extractLocationFromDescription(desc)).toBe("Fells Point");
  });
});

describe("extractOnOnVenueFromDescription (#801 Reading H3)", () => {
  it("captures venue after 'On On: {time} …' before 'Hares:'", () => {
    // Fixture from Reading H3 Localendar feed (#801 issue body).
    const desc = "Run #1234 On On: 6:15p Lower Access lot at Monocacy Hill Hares: Cowboy";
    expect(extractOnOnVenueFromDescription(desc)).toBe("Lower Access lot at Monocacy Hill");
  });

  it("handles ICS-escaped commas and semicolons", () => {
    const desc = String.raw`Run #1234 On On: 6:15pm 404 New London Road\, Newark\, DE Hares: Cowboy`;
    expect(extractOnOnVenueFromDescription(desc)).toBe("404 New London Road, Newark, DE");
  });

  it("stops at 'Hash Cash:' sibling label", () => {
    const desc = String.raw`On On: Main Park Hash Cash: $5`;
    expect(extractOnOnVenueFromDescription(desc)).toBe("Main Park");
  });

  it("returns undefined when no 'On On:' label", () => {
    expect(extractOnOnVenueFromDescription("Hares: Cowboy")).toBeUndefined();
  });

  it("rejects captures that are just a time fragment", () => {
    const desc = "On On: 6:15p";
    expect(extractOnOnVenueFromDescription(desc)).toBeUndefined();
  });

  it("rejects captures shorter than 3 chars", () => {
    const desc = "On On: X";
    expect(extractOnOnVenueFromDescription(desc)).toBeUndefined();
  });

  it("stops at 'Hares:' even when no whitespace precedes it", () => {
    // Guards against typo'd feeds where 'Hares:' is adjacent to the venue.
    const desc = "On On: Lower Access lotHares: Cowboy";
    expect(extractOnOnVenueFromDescription(desc)).toBe("Lower Access lot");
  });

  it("ignores 'On On On:' after-run shorthand", () => {
    // "On On On:" names the *after-run* pub, not the trail start — skip it.
    const desc = "Hares: Cowboy On On On: Cozy Car";
    expect(extractOnOnVenueFromDescription(desc)).toBeUndefined();
  });

  it("strips 24-hour leading time too", () => {
    const desc = "On On: 18:30 Main Park Hares: Cowboy";
    expect(extractOnOnVenueFromDescription(desc)).toBe("Main Park");
  });
});

describe("extractCostFromDescription", () => {
  it("extracts 'Hash Cash: 5€' (wordpress-hash-event-api format)", () => {
    expect(extractCostFromDescription("Hash Cash: 5€")).toBe("5€");
  });

  it("extracts from multi-line description with ICS newlines", () => {
    const desc = String.raw`Bring a torch\n\nHash Cash: 5€\n\nOn On On: Pub`;
    expect(extractCostFromDescription(desc)).toBe("5€");
  });

  it("handles dollar-sign costs", () => {
    expect(extractCostFromDescription("Hash Cash: $7")).toBe("$7");
  });

  it("returns undefined when no cost pattern", () => {
    expect(extractCostFromDescription("Hares: Symphomaniac")).toBeUndefined();
  });

  it("allows custom patterns to replace defaults", () => {
    expect(
      extractCostFromDescription("Cost: £4", [/Cost:\s*(.+)/i]),
    ).toBe("£4");
  });

  it("drops matches exceeding maxLength (100 chars)", () => {
    const longValue = "a".repeat(150);
    expect(extractCostFromDescription(`Hash Cash: ${longValue}`)).toBeUndefined();
  });
});

describe("extractMapsUrlFromDescription", () => {
  it("extracts google.com/maps URL", () => {
    expect(
      extractMapsUrlFromDescription("Meet here: https://www.google.com/maps/place/The+Brass+Tap"),
    ).toBe("https://www.google.com/maps/place/The+Brass+Tap");
  });

  it("extracts maps.google.com URL", () => {
    expect(
      extractMapsUrlFromDescription("Start: https://maps.google.com/maps?q=Central+Park"),
    ).toBe("https://maps.google.com/maps?q=Central+Park");
  });

  it("extracts goo.gl/maps short URL", () => {
    expect(
      extractMapsUrlFromDescription("Location: https://goo.gl/maps/abc123"),
    ).toBe("https://goo.gl/maps/abc123");
  });

  it("returns undefined when no Maps URL", () => {
    expect(extractMapsUrlFromDescription("Where: The Brass Tap")).toBeUndefined();
  });

  it("handles iCal escaping in URLs", () => {
    expect(
      extractMapsUrlFromDescription(String.raw`https://www.google.com/maps/place/Foo\;Bar`),
    ).toBe("https://www.google.com/maps/place/FooBar");
  });

  it("strips trailing punctuation", () => {
    expect(
      extractMapsUrlFromDescription("https://www.google.com/maps/place/Foo)"),
    ).toBe("https://www.google.com/maps/place/Foo");
  });

  it("handles ICS escaped newlines before URL", () => {
    expect(
      extractMapsUrlFromDescription(String.raw`Where: The Brass Tap\nhttps://www.google.com/maps/place/The+Brass+Tap`),
    ).toBe("https://www.google.com/maps/place/The+Brass+Tap");
  });
});

// ---------- Integration tests for ICalAdapter ----------

describe("ICalAdapter", () => {
  let adapter: ICalAdapter;

  beforeEach(() => {
    adapter = new ICalAdapter();
    vi.restoreAllMocks();
  });

  // Safety net: several tests in this describe install fake timers inline
  // (vi.useFakeTimers/setSystemTime) and restore at the end of the test body.
  // Restore here too so a throwing assertion can't leak a frozen clock into
  // subsequent tests (#2066).
  afterEach(() => {
    vi.useRealTimers();
  });

  it("has correct type", () => {
    expect(adapter.type).toBe("ICAL_FEED");
  });

  describe("cancelled VEVENTs", () => {
    const feed = (...extra: string[]) => [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN",
      "BEGIN:VEVENT", "UID:run-1510@example.org", "DTSTAMP:20260201T000000Z",
      "DTSTART;TZID=America/Los_Angeles:20260312T183000", "SUMMARY:Agnews #1510",
      "URL:https://www.example.org/runs/1510", "STATUS:CANCELLED", ...extra, "END:VEVENT", "END:VCALENDAR",
    ].join("\r\n");
    const fetchFeed = (ics: string, config: object = {}) => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(ics, { status: 200 }));
      return adapter.fetch(
        buildMockSource({ config: { kennelPatterns: [["^Agnews", "AGNEWS"]], defaultKennelTag: "SFH3", ...config } } as Partial<Source>),
        { days: 9999 },
      );
    };

    it("reports the run when it was the only one in the feed, without an error", async () => {
      const result = await fetchFeed(feed());
      expect(result.events).toEqual([]);
      expect(result.errors).toEqual([]);
      expect(result.cancelledRuns).toEqual([
        expect.objectContaining({
          date: "2026-03-12", kennelTags: ["AGNEWS"], startTime: "18:30", runNumber: 1510,
          sourceUrl: "https://www.example.org/runs/1510",
        }),
      ]);
    });

    it("does not report a live series whose later date is cancelled", async () => {
      // With the exception first, node-ical puts its STATUS on the series' own entry.
      const entry = (...lines: string[]) =>
        ["BEGIN:VEVENT", "UID:weekly@example.org", "DTSTAMP:20260201T000000Z", "SUMMARY:Agnews", ...lines, "END:VEVENT"];
      const result = await fetchFeed([
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN",
        ...entry("RECURRENCE-ID:20260319T183000Z", "DTSTART:20260319T183000Z", "STATUS:CANCELLED"),
        ...entry("DTSTART:20260312T183000Z", "RRULE:FREQ=WEEKLY"),
        "END:VCALENDAR",
      ].join("\r\n"));
      expect(result.cancelledRuns).toEqual([]);
    });

    it("leaves out a URL every run in the feed shares", async () => {
      const result = await fetchFeed(feed(), { sourceUrlOverride: "https://www.example.org/runs" });
      expect(result.cancelledRuns).toHaveLength(1);
      expect(result.cancelledRuns![0]).not.toHaveProperty("sourceUrl");
    });

    it("doesn't report an entry the source's filters drop", async () => {
      const result = await fetchFeed(feed(), { skipPatterns: ["^Agnews"] });
      expect(result.cancelledRuns).toEqual([]);
    });
  });

  it("reads UTC times in config.timezone when the feed has no TZID (hashstats.org, Dayton H3)", async () => {
    const ics = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//hashstats//events//EN
BEGIN:VEVENT
UID:hashstats-1@hashstats.org
DTSTAMP:20261125T174227Z
DTSTART:20261205T190000Z
DTEND:20261205T220000Z
SUMMARY:Dayton H3 #1687 - Winter Trail
DESCRIPTION:Hare: Test Hare
END:VEVENT
BEGIN:VEVENT
UID:hashstats-2@hashstats.org
DTSTAMP:20261125T174227Z
DTSTART:20261231T030000Z
SUMMARY:Dayton H3 #1690 - Late Trail
END:VEVENT
END:VCALENDAR`;
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(ics, { status: 200 }));
    const source = buildMockSource({
      config: { defaultKennelTag: "dh3-oh", timezone: "America/New_York" },
    } as Partial<Source>);
    const result = await adapter.fetch(source, { days: 9999 });
    expect(result.errors).toHaveLength(0);
    const day = result.events.find((e) => e.runNumber === 1687)!;
    expect(day.date).toBe("2026-12-05");
    expect(day.startTime).toBe("14:00");
    expect(day.endTime).toBe("17:00");
    // 03:00Z on the 31st is 22:00 on the 30th in Dayton.
    const late = result.events.find((e) => e.runNumber === 1690)!;
    expect(late.date).toBe("2026-12-30");
    expect(late.startTime).toBe("22:00");
  });

  it("parses ICS content and extracts events", async () => {
    // Mock fetch to return our sample ICS
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(SAMPLE_ICS, { status: 200 }),
    );

    const source = buildMockSource();
    const result = await adapter.fetch(source, { days: 9999 });

    // Should not have errors
    expect(result.errors).toHaveLength(0);

    // Should skip Hand Pump Workday (skipPatterns), cancelled Agnews, and filter by date range
    // With days=9999, all non-skipped, non-cancelled events should be included
    // SFH3 #2300
    const sfh3 = result.events.find((e) => e.kennelTags[0] === "SFH3" && e.runNumber === 2300);
    expect(sfh3).toBeDefined();
    expect(sfh3!.title).toBe("Test Trail");
    expect(sfh3!.date).toBe("2026-03-01");
    expect(sfh3!.startTime).toBe("18:15");
    expect(sfh3!.endTime).toBe("21:15");
    expect(sfh3!.hares).toBe("Test Hasher");
    expect(sfh3!.location).toBe("Golden Gate Park");
    expect(sfh3!.locationUrl).toContain("37.7694");
    expect(sfh3!.sourceUrl).toBe("https://www.sfh3.com/runs/1");

    // GPH3 #1700
    const gph3 = result.events.find((e) => e.kennelTags[0] === "GPH3");
    expect(gph3).toBeDefined();
    expect(gph3!.runNumber).toBe(1700);
    expect(gph3!.location).toBe("Alamo Square");

    // FHAC-U: BAWC 5 (no run number, has title)
    const fhacu = result.events.find((e) => e.kennelTags[0] === "FHAC-U");
    expect(fhacu).toBeDefined();
    expect(fhacu!.title).toBe("BAWC 5");
    expect(fhacu!.runNumber).toBeUndefined();
    expect(fhacu!.hares).toBe("Alpha & Omega");

    // Marin H3 #290
    const marin = result.events.find((e) => e.kennelTags[0] === "MARINH3");
    expect(marin).toBeDefined();
    expect(marin!.runNumber).toBe(290);
    expect(marin!.startTime).toBe("14:00");

    // Hand Pump Workday should be skipped
    const handpump = result.events.find((e) =>
      e.title?.includes("Hand Pump"),
    );
    expect(handpump).toBeUndefined();

    // Cancelled Agnews should be skipped, and reported as cancelled
    expect(result.cancelledRuns?.map((r) => r.runNumber)).toEqual([1510]);
    const agnews = result.events.find((e) => e.kennelTags[0] === "AGNEWS");
    expect(agnews).toBeUndefined();

    // Bay 2 Blackout (all-day event) should use defaultKennelTag
    const b2b = result.events.find((e) => e.title?.includes("Bay 2 Blackout"));
    expect(b2b).toBeDefined();
    expect(b2b!.kennelTags[0]).toBe("SFH3");
    expect(b2b!.date).toBe("2026-06-20");
    expect(b2b!.startTime).toBeUndefined();

    // Event with location in description (no LOCATION field)
    const descLoc = result.events.find((e) => e.title === "Location In Desc");
    expect(descLoc).toBeDefined();
    expect(descLoc!.location).toBe("The Brass Tap");
    expect(descLoc!.locationUrl).toBe("https://www.google.com/maps/place/The+Brass+Tap");
    expect(descLoc!.hares).toBe("Test Runner");
  });

  // #1955 — Perth H3 (The Events Calendar iCal). A special event whose
  // SUMMARY is "Hash Lunch: Friday 5th June" must keep its full title; the
  // "Hash Lunch:" prefix is an event type, not a kennel prefix to strip.
  it("keeps an event-type SUMMARY prefix as the full title (Perth Hash Lunch)", async () => {
    const perthIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Test//EN",
      "BEGIN:VEVENT",
      "UID:perth-lunch-1",
      "DTSTART;TZID=Australia/Perth:20260605T123000",
      "DTEND;TZID=Australia/Perth:20260605T143000",
      "SUMMARY:Hash Lunch: Friday 5th June",
      "LOCATION:Quello Cafe, Subiaco",
      "DTSTAMP:20260201T000000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(perthIcs, { status: 200 }),
    );

    const source = buildMockSource({
      name: "Perth H3 Hareline",
      url: "https://www.perthhash.com/?post_type=tribe_events&ical=1&eventDisplay=list",
      config: { defaultKennelTag: "perth-h3", keepNonKennelTitlePrefix: true },
    });
    const result = await adapter.fetch(source, { days: 9999 });

    const lunch = result.events.find((e) => e.date === "2026-06-05");
    expect(lunch).toBeDefined();
    expect(lunch!.kennelTags[0]).toBe("perth-h3");
    expect(lunch!.title).toBe("Hash Lunch: Friday 5th June");
  });

  // #1242 — regression guard for the dedicated "East Bay H3 iCal Feed"
  // (ebh3.com). The aggregator strips trail names from SUMMARY, but the
  // kennel-owned subsite ICS carries LOCATION + a leading "Hares:" line +
  // escaped commas. This is the exact #1164 VEVENT shape; assert the adapter
  // extracts location/hares/description so a regression can't silently empty
  // them again. (The original empty canonical was a transient — the run was
  // scraped before the kennel filled in details; it self-healed on re-scrape.)
  it("extracts location/hares/description from a dedicated EBH3 VEVENT (#1242)", async () => {
    // String.raw so the RFC 5545 escapes (\, and \n) are written as single
    // backslashes without TS double-escaping; node-ical unescapes them.
    const EBH3_ICS = String.raw`BEGIN:VCALENDAR
VERSION:2.0
PRODID:icalendar-ruby
CALSCALE:GREGORIAN
BEGIN:VEVENT
UID:com.sfh3.calendar.run-6493-2
DTSTART;TZID=America/Los_Angeles:20260510T130000
DTEND;TZID=America/Los_Angeles:20260510T160000
DESCRIPTION:Hares: Butt Plug FRED\, Worst Bottom Ever\, Cosmic Pussy\, Litt
 le Johnson\n\nDirections: Use your phone!\n\nPrelube: Triple Rock Brewery
GEO:37.873416;-122.2687553
LOCATION:Triple Rock Brewery
SUMMARY:EBH3 #1164: Motherless Child Hash
URL;VALUE=URI:https://www.ebh3.com/runs/6493
END:VEVENT
END:VCALENDAR`;
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(EBH3_ICS, { status: 200 }),
    );
    const source = buildMockSource({
      name: "East Bay H3 iCal Feed",
      url: "https://www.ebh3.com/calendar.ics",
      config: { kennelPatterns: [["^EBH3", "ebh3"]], defaultKennelTag: "ebh3" },
    });
    const result = await adapter.fetch(source, { days: 9999 });

    const ebh3 = result.events.find((e) => e.runNumber === 1164);
    expect(ebh3).toBeDefined();
    expect(ebh3!.kennelTags[0]).toBe("ebh3");
    expect(ebh3!.title).toBe("Motherless Child Hash");
    expect(ebh3!.location).toBe("Triple Rock Brewery");
    expect(ebh3!.hares).toBe("Butt Plug FRED, Worst Bottom Ever, Cosmic Pussy, Little Johnson");
    expect(ebh3!.description).toContain("Directions: Use your phone!");
  });

  it("returns diagnostic context", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(SAMPLE_ICS, { status: 200 }),
    );

    const source = buildMockSource();
    const result = await adapter.fetch(source, { days: 9999 });

    expect(result.diagnosticContext).toBeDefined();
    expect(result.diagnosticContext!.totalVEvents).toBe(8); // 8 VEVENTs in sample
    expect(result.diagnosticContext!.skippedPattern).toBe(1); // Hand Pump
    expect(result.diagnosticContext!.icsBytes).toBeGreaterThan(0);
    expect(result.diagnosticContext!.fetchDurationMs).toBeGreaterThanOrEqual(0);
  });

  it("handles fetch errors gracefully", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Not Found", {
        status: 404,
        headers: { "Content-Type": "text/html" },
      }),
    );

    const source = buildMockSource();
    const result = await adapter.fetch(source);

    expect(result.events).toHaveLength(0);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("404");
    expect(result.errorDetails?.fetch).toHaveLength(1);
    expect(result.diagnosticContext).toBeDefined();
    expect(result.diagnosticContext!.url).toBe(source.url);
    expect(result.diagnosticContext!.totalVEvents).toBe(0);
    expect(result.diagnosticContext!.icsBytes).toBe(0);
    expect(result.diagnosticContext!.contentType).toBe("text/html");
    expect(result.diagnosticContext!.fetchDurationMs).toBeGreaterThanOrEqual(0);
  });

  it("handles network errors gracefully", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("ECONNREFUSED"));

    const source = buildMockSource();
    const result = await adapter.fetch(source);

    expect(result.events).toHaveLength(0);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("ECONNREFUSED");
    expect(result.errorDetails?.fetch).toHaveLength(1);
    expect(result.diagnosticContext).toBeDefined();
    expect(result.diagnosticContext!.url).toBe(source.url);
    expect(result.diagnosticContext!.totalVEvents).toBe(0);
    expect(result.diagnosticContext!.icsBytes).toBe(0);
    expect(result.diagnosticContext!.fetchDurationMs).toBeGreaterThanOrEqual(0);
    expect(result.diagnosticContext!.contentType).toBeUndefined();
  });

  it("includes diagnosticContext on ICS parse error", async () => {
    // Valid-looking ICS header but corrupt content that triggers a parse error
    const corruptIcs = "BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\n";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(corruptIcs, {
        status: 200,
        headers: { "Content-Type": "text/calendar" },
      }),
    );

    // Force parseICS to throw
    const ical = await import("node-ical");
    vi.spyOn(ical.sync, "parseICS").mockImplementationOnce(() => {
      throw new Error("Unexpected end of input");
    });

    const source = buildMockSource();
    const result = await adapter.fetch(source);

    expect(result.events).toHaveLength(0);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("iCal parse error");
    expect(result.errorDetails?.parse).toHaveLength(1);
    expect(result.diagnosticContext).toBeDefined();
    expect(result.diagnosticContext!.url).toBe(source.url);
    expect(result.diagnosticContext!.totalVEvents).toBe(0);
    expect(result.diagnosticContext!.icsBytes).toBe(corruptIcs.length);
    expect(result.diagnosticContext!.contentType).toBe("text/calendar");
    expect(result.diagnosticContext!.fetchDurationMs).toBeGreaterThanOrEqual(0);
  });

  it("filters events by date range", async () => {
    // Create ICS with events far in the past and far in the future (outside any window)
    const farPastFutureIcs = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:far-past
DTSTART:20200101T190000Z
SUMMARY:Ancient Trail
END:VEVENT
BEGIN:VEVENT
UID:far-future
DTSTART:20290101T190000Z
SUMMARY:Far Future Trail
END:VEVENT
END:VCALENDAR`;
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(farPastFutureIcs, { status: 200 }),
    );

    const source = buildMockSource({ scrapeDays: 90 });
    const result = await adapter.fetch(source);

    // Both events should be filtered out (2020 is >90 days back, 2029 is >90 days forward)
    expect(result.events).toHaveLength(0);
    expect(result.diagnosticContext!.skippedDateRange).toBe(2);
  });

  it("honors options.days for fetch window (matches reconcile window)", async () => {
    // Regression: scrapeSource() passes the same `days` to both adapter.fetch
    // and reconcileStaleEvents. If fetch capped narrower than reconcile, the
    // reconciler would cancel everything in the gap as "missing from scrape"
    // — a critical data-loss risk during admin one-shot wide-window scrapes
    // (e.g. #1339 ICH3 historical recovery).
    // Freeze the clock at the fixtures' era (2023 = ~3yr back, 2028 = ~2yr
    // forward) so the ±1500-day window keeps both events inside it forever
    // and the "3 years back" row never ages out of the past edge (#2066).
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-01T12:00:00Z"));
    const wideWindowIcs = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:past-3-years
DTSTART:20230601T190000Z
SUMMARY:Three Years Back Trail
END:VEVENT
BEGIN:VEVENT
UID:future-2-years
DTSTART:20280601T190000Z
SUMMARY:Two Years Forward Trail
END:VEVENT
END:VCALENDAR`;
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(wideWindowIcs, { status: 200 }),
    );

    // Source.scrapeDays=90 would filter both events out; admin passes
    // options.days=1500 (~4 years), which must widen the fetch window.
    const source = buildMockSource({ scrapeDays: 90 });
    const result = await adapter.fetch(source, { days: 1500 });

    expect(result.errors).toHaveLength(0);
    expect(result.events).toHaveLength(2);
    expect(result.diagnosticContext!.skippedDateRange).toBe(0);
  });

  it("detects HTML response (deactivated calendar plugin)", async () => {
    const html = `<!DOCTYPE html>
<html lang="en-US">
<head><title>BAH3 - Baltimore Annapolis Hash House Harriers</title></head>
<body><h1>Events</h1><p>Check back soon!</p></body>
</html>`;
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(html, {
        status: 200,
        headers: { "Content-Type": "text/html; charset=UTF-8" },
      }),
    );

    const source = buildMockSource();
    const result = await adapter.fetch(source);

    expect(result.events).toHaveLength(0);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("not valid ICS");
    expect(result.errors[0]).toContain("text/html");
    expect(result.diagnosticContext).toBeDefined();
    expect(result.diagnosticContext!.totalVEvents).toBe(0);
    expect(result.diagnosticContext!.contentType).toBe("text/html; charset=UTF-8");
    expect(result.diagnosticContext!.bodyPreview).toBeDefined();
  });

  it("detects non-ICS response with no content-type", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("This is not an ICS file", { status: 200 }),
    );

    const source = buildMockSource();
    const result = await adapter.fetch(source);

    expect(result.events).toHaveLength(0);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("not valid ICS");
  });

  it("treats an empty 200 body as empty-success when allowEmptyBody is set (#1753 Iron City)", async () => {
    // The Events Calendar's ?ical=1 export returns HTTP 200 + 0-byte body when
    // a kennel has no upcoming events. With allowEmptyBody, that's a clean scrape.
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("", { status: 200, headers: { "Content-Type": "text/calendar" } }),
    );

    const source = buildMockSource({
      config: { defaultKennelTag: "ich3", upcomingOnly: true, allowEmptyBody: true },
    });
    const result = await adapter.fetch(source);

    expect(result.errors).toHaveLength(0);
    expect(result.events).toHaveLength(0);
    expect(result.diagnosticContext).toBeDefined();
    expect(result.diagnosticContext!.totalVEvents).toBe(0);
  });

  it("fetches through the residential proxy when useResidentialProxy is set (Dayton H3 hashstats.org)", async () => {
    vi.stubEnv("RESIDENTIAL_PROXY_URL", "https://proxy.test");
    vi.stubEnv("RESIDENTIAL_PROXY_KEY", "k");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(SAMPLE_ICS, { status: 200, headers: { "Content-Type": "text/calendar" } }),
    );
    try {
      const source = buildMockSource({
        config: { defaultKennelTag: "sfh3", useResidentialProxy: true },
      });
      const result = await adapter.fetch(source, { days: 3650 });

      expect(result.errors).toHaveLength(0);
      expect(result.events.length).toBeGreaterThan(0);
      const [calledUrl, init] = fetchSpy.mock.calls[0];
      expect(calledUrl).toBe("https://proxy.test/proxy");
      expect(JSON.parse(String(init?.body)).url).toBe(source.url);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("still rejects an empty body when allowEmptyBody is not set", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("", { status: 200, headers: { "Content-Type": "text/calendar" } }),
    );

    const source = buildMockSource({ config: { defaultKennelTag: "ich3" } });
    const result = await adapter.fetch(source);

    expect(result.events).toHaveLength(0);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("not valid ICS");
  });

  it("handles BOM prefix in valid ICS", async () => {
    const icsWithBom = "\uFEFF" + SAMPLE_ICS;
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(icsWithBom, { status: 200 }),
    );

    const source = buildMockSource();
    const result = await adapter.fetch(source, { days: 9999 });

    // Should still parse successfully despite BOM
    expect(result.errors).toHaveLength(0);
    expect(result.events.length).toBeGreaterThan(0);
  });

  it("includes contentType in success diagnostics", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(SAMPLE_ICS, {
        status: 200,
        headers: { "Content-Type": "text/calendar; charset=utf-8" },
      }),
    );

    const source = buildMockSource();
    const result = await adapter.fetch(source, { days: 9999 });

    expect(result.diagnosticContext).toBeDefined();
    expect(result.diagnosticContext!.contentType).toBe("text/calendar; charset=utf-8");
  });

  it("extracts hares from title via titleHarePattern when description has none", async () => {
    const icsWithTitleHares = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//Test//EN
BEGIN:VEVENT
UID:com.test.cch3-1
DTSTART;TZID=America/New_York:20260314T140000
DTEND;TZID=America/New_York:20260314T170000
SUMMARY:CCH3 #TBD ~ Captain Hash
LOCATION:Federal Hill
DTSTAMP:20260201T000000Z
END:VEVENT
END:VCALENDAR`;

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(icsWithTitleHares, { status: 200 }),
    );

    const source = buildMockSource({
      config: {
        kennelPatterns: [["^CCH3", "CCH3"]],
        defaultKennelTag: "CCH3",
        titleHarePattern: "~\\s*(.+)$",
      },
    });
    const result = await adapter.fetch(source, { days: 9999 });

    expect(result.events).toHaveLength(1);
    expect(result.events[0].hares).toBe("Captain Hash");
    expect(result.events[0].kennelTags[0]).toBe("CCH3");
  });

  // #2003 / #2004 Perth H3 — "Run NNNN - <Hare>" SUMMARYs carry the run number
  // (no `#`, summary-only) and the hare after the dash. runNumberPatterns now
  // scans the SUMMARY; titleHarePattern captures the hare; a bare event-type
  // theme ("…seasons run") is rejected.
  it("extracts Perth H3 runNumber + hares from 'Run NNNN - Hare' summaries", async () => {
    const perthIcs = String.raw`BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//Test//EN
BEGIN:VEVENT
UID:perth-1
DTSTART;TZID=Australia/Perth:20260608T180000
SUMMARY:Run 2927 - Phantom
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:perth-2
DTSTART;TZID=Australia/Perth:20260615T180000
SUMMARY:Run 2931- Deeply Boring and Notso Boring
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:perth-3
DTSTART;TZID=Australia/Perth:20260622T180000
SUMMARY:Run 2951 - Moses co-hare Prairie Dog @ Breckler Park\, Dianella
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:perth-4
DTSTART;TZID=Australia/Perth:20260629T180000
SUMMARY:Run 2937 - West Coast 4 seasons run
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:perth-5
DTSTART;TZID=Australia/Perth:20260614T100000
SUMMARY:RockyCity HHH- Morning tea and raising money for Ovarian cancer
DTSTAMP:20260201T000000Z
END:VEVENT
END:VCALENDAR`;

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(perthIcs, { status: 200 }));

    const source = buildMockSource({
      config: {
        defaultKennelTag: "perth-h3",
        keepNonKennelTitlePrefix: true,
        runNumberPatterns: [String.raw`^Run\s*(?:#\s*)?(\d+)\b`],
        titleHarePattern: String.raw`^Run\s*(?:#\s*)?\d+\s*-\s*([^@]+?)\s*(?:@.*)?$`,
        rejectTitleHareThemeSuffix: true,
      },
    });
    const result = await adapter.fetch(source, { days: 9999 });

    const phantom = result.events.find((e) => e.runNumber === 2927);
    expect(phantom).toBeDefined();
    expect(phantom!.hares).toBe("Phantom");
    // #2216 regression guard: Perth's titleHarePattern is a FULL-LINE match, so
    // stripping it would blank the whole title. Perth does NOT opt into
    // stripTitleHareSuffix, so the title is left intact (the strip never runs).
    expect(phantom!.title).toBeTruthy();

    const noSpaceDash = result.events.find((e) => e.runNumber === 2931);
    expect(noSpaceDash).toBeDefined();
    expect(noSpaceDash!.hares).toBe("Deeply Boring and Notso Boring");

    const atLocation = result.events.find((e) => e.runNumber === 2951);
    expect(atLocation).toBeDefined();
    expect(atLocation!.hares).toBe("Moses co-hare Prairie Dog");

    // Theme, not a hare — rejected by the event-type suffix guard.
    const theme = result.events.find((e) => e.runNumber === 2937);
    expect(theme).toBeDefined();
    expect(theme!.hares).toBeUndefined();

    // Guest kennel without a "Run NNNN" prefix — no run number, no hares.
    const guest = result.events.find((e) => e.title?.startsWith("RockyCity"));
    expect(guest).toBeDefined();
    expect(guest!.runNumber == null).toBe(true);
    expect(guest!.hares).toBeUndefined();
  });

  // Codex review — a placeholder-shaped summary must clear (null) rather than
  // letting the loose "^Run #?(\d+)" custom pattern parse "20" out of "20xx".
  it("clears runNumber (null) on a placeholder summary despite a loose run pattern", async () => {
    const placeholderIcs = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//Test//EN
BEGIN:VEVENT
UID:perth-placeholder
DTSTART;TZID=Australia/Perth:20260706T180000
SUMMARY:Run #20xx - TBD
DTSTAMP:20260201T000000Z
END:VEVENT
END:VCALENDAR`;
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(placeholderIcs, { status: 200 }));
    const source = buildMockSource({
      config: {
        defaultKennelTag: "perth-h3",
        keepNonKennelTitlePrefix: true,
        runNumberPatterns: [String.raw`^Run\s*(?:#\s*)?(\d+)\b`],
      },
    });
    const result = await adapter.fetch(source, { days: 9999 });
    expect(result.events).toHaveLength(1);
    expect(result.events[0].runNumber).toBeNull();
  });

  it("suppresses endTime when DTEND is on a different calendar day (overnight run)", async () => {
    const icsOvernight = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//Test//EN
BEGIN:VEVENT
UID:com.test.overnight-1
DTSTART;TZID=America/New_York:20260314T220000
DTEND;TZID=America/New_York:20260315T020000
SUMMARY:OVNH3 Full Moon Trail
DTSTAMP:20260201T000000Z
END:VEVENT
END:VCALENDAR`;

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(icsOvernight, { status: 200 }),
    );

    const source = buildMockSource({
      config: { defaultKennelTag: "OVNH3" },
    });
    const result = await adapter.fetch(source, { days: 9999 });

    expect(result.events).toHaveLength(1);
    expect(result.events[0].startTime).toBe("22:00");
    expect(result.events[0].endTime).toBeUndefined();
  });

  it("treats literal 'None' location as empty and falls back to description", async () => {
    const icsWithNoneLocation = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//Test//EN
BEGIN:VEVENT
UID:com.test.bh3fm-1
DTSTART;TZID=Europe/Berlin:20260403T184500
DTEND;TZID=Europe/Berlin:20260403T214500
SUMMARY:BH3FM Full Moon Run 148
DESCRIPTION:Hares: Symphomaniac\\nStart: S Julius Leber Brücke
LOCATION:None
DTSTAMP:20260201T000000Z
END:VEVENT
END:VCALENDAR`;

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(icsWithNoneLocation, { status: 200 }),
    );

    const source = buildMockSource({
      config: {
        kennelPatterns: [["Full Moon Run", "bh3fm"]],
        defaultKennelTag: "berlinh3",
        locationPatterns: ["Start:\\s*(.+)"],
      },
    });
    const result = await adapter.fetch(source, { days: 9999 });

    expect(result.events).toHaveLength(1);
    // "None" should be filtered out, falling back to description extraction
    expect(result.events[0].location).not.toBe("None");
    expect(result.events[0].location).toBe("S Julius Leber Brücke");
    expect(result.events[0].date).toBe("2026-04-03");
  });

  it("populates cost from 'Hash Cash:' in description (Berlin H3 format)", async () => {
    const icsWithCost = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//Test//EN
BEGIN:VEVENT
UID:com.test.bh3-1
DTSTART;TZID=Europe/Berlin:20260321T145000
DTEND;TZID=Europe/Berlin:20260321T174500
SUMMARY:Berlin H3 Run 2329
DESCRIPTION:Hash Cash: 5€\\nOn On On: The Pub
LOCATION:S Schönhauser Allee
DTSTAMP:20260201T000000Z
END:VEVENT
END:VCALENDAR`;

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(icsWithCost, { status: 200 }),
    );

    const source = buildMockSource({
      config: {
        kennelPatterns: [["Full Moon Run", "bh3fm"]],
        defaultKennelTag: "berlinh3",
      },
    });
    const result = await adapter.fetch(source, { days: 9999 });

    expect(result.events).toHaveLength(1);
    expect(result.events[0].cost).toBe("5€");
    expect(result.events[0].kennelTags[0]).toBe("berlinh3");
  });

  it("enriches Berlin H3 events with Hares from wp-event-manager detail page", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-01T00:00:00Z"));
    const icsBerlin = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//Test//EN
BEGIN:VEVENT
UID:com.test.bh3fm-enrich
DTSTART;TZID=Europe/Berlin:20260403T184500
DTEND;TZID=Europe/Berlin:20260403T214500
SUMMARY:Full Moon Run 148
DESCRIPTION:Hash Cash: 5€
LOCATION:None
URL:https://www.berlin-h3.eu/event/full-moon-run-148/
DTSTAMP:20260201T000000Z
END:VEVENT
END:VCALENDAR`;

    const detailHtml = `<html><body>
      <p class="wpem-additional-info-block-title"><strong>Hares -</strong> Symphomaniac</p>
      <p class="wpem-additional-info-block-title"><strong>Cost -</strong> 5 EUR</p>
    </body></html>`;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/event/full-moon-run-148")) {
        return new Response(detailHtml, { status: 200 });
      }
      return new Response(icsBerlin, { status: 200 });
    });

    const source = buildMockSource({
      config: {
        kennelPatterns: [["Full Moon Run", "bh3fm"]],
        defaultKennelTag: "berlinh3",
        enrichBerlinH3Details: true,
      },
    });
    const result = await adapter.fetch(source, { days: 9999 });

    expect(result.events).toHaveLength(1);
    expect(result.events[0].kennelTags[0]).toBe("bh3fm");
    expect(result.events[0].hares).toBe("Symphomaniac");
    expect(result.events[0].cost).toBe("5€");
    expect(result.diagnosticContext!.enrichmentEnriched).toBe(1);
    vi.useRealTimers();
  });

  it("skips Berlin H3 enrichment when flag is off", async () => {
    const icsBerlin = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//Test//EN
BEGIN:VEVENT
UID:com.test.bh3fm-off
DTSTART;TZID=Europe/Berlin:20260403T184500
SUMMARY:Full Moon Run 148
URL:https://www.berlin-h3.eu/event/full-moon-run-148/
DTSTAMP:20260201T000000Z
END:VEVENT
END:VCALENDAR`;

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(icsBerlin, { status: 200 }),
    );

    const source = buildMockSource({
      config: {
        kennelPatterns: [["Full Moon Run", "bh3fm"]],
        defaultKennelTag: "berlinh3",
      },
    });
    await adapter.fetch(source, { days: 9999 });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it.each([
    { log: "answers", status: 200, runNumber: 2102, enriched: 1, failures: 0 },
    { log: "fails", status: 503, runNumber: undefined, enriched: 0, failures: 1 },
  ])("Malvern H3 run numbers: no scrape error when the runs log $log (#3002)", async ({ status, runNumber, enriched, failures }) => {
    const ics = `BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:hash-4795
DTSTART;TZID=Europe/London:20261222T190000
SUMMARY:MH3 Hash @ Fox Inn
URL:https://malvernhash.co.uk/hashes/4795/
END:VEVENT
END:VCALENDAR`;
    const runsLog = `<table><tr><td><span class="badge badge-number">2102</span></td>
      <td class="hash-date"><a href="/hashes/4795/">22 Dec 2026</a></td></tr></table>`;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = input instanceof Request ? input.url : input.toString();
      return url.includes("?year=2026") ? new Response(runsLog, { status }) : new Response(ics, { status: 200 });
    });

    const result = await adapter.fetch(
      buildMockSource({ config: { defaultKennelTag: "malvern-h3", malvernH3RunNumbers: true } }),
      { days: 9999 },
    );

    expect(result.events.map((e) => e.runNumber)).toEqual([runNumber]);
    expect(result.errors).toEqual([]);
    expect(result.errorDetails?.fetch ?? []).toHaveLength(failures);
    expect(result.diagnosticContext).toMatchObject({ enrichmentEnriched: enriched, enrichmentFailures: failures });
  });

  it("enriches SFH3 events: preserves descriptive titles, appends Comment when enrichSFH3Details=true", async () => {
    // Pin before SAMPLE_ICS event dates so the enrichment "future-only" filter
    // doesn't drop them.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-01T00:00:00Z"));
    const detailHtml = `
      <html><head>
        <title>SFH3 - SFH3 Run #2300</title>
        <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"Event","name":"SFH3 Run #2300","startDate":"2026-03-01T18:15:00-08:00"}
        </script>
      </head><body>
        <div class="run_title">SFH3 Run #2300</div>
        <div class="run-key run_label"><label for="run_comment">Comment</label>:</div>
        <div class="run_content">You do not want to miss this event.</div>
      </body></html>
    `;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (/\/runs\/\d+/.test(url)) {
        return new Response(detailHtml, { status: 200 });
      }
      return new Response(SAMPLE_ICS, { status: 200 });
    });

    const source = buildMockSource({
      config: {
        kennelPatterns: [
          ["^SFH3", "SFH3"],
          ["^GPH3", "GPH3"],
          ["^FHAC-U", "FHAC-U"],
          ["^Marin H3", "MARINH3"],
        ],
        defaultKennelTag: "SFH3",
        skipPatterns: ["^Hand Pump"],
        enrichSFH3Details: true,
      },
    });
    const result = await adapter.fetch(source, { days: 9999 });

    const sfh3 = result.events.find((e) => e.sourceUrl === "https://www.sfh3.com/runs/1");
    expect(sfh3).toBeDefined();
    // The descriptive iCal-extracted title "Test Trail" must NOT be overridden
    // by the detail page's generic "SFH3 Run #2300" — see #545.
    expect(sfh3!.title).toBe("Test Trail");
    // …but the Comment field still gets appended to description regardless.
    expect(sfh3!.description).toContain("Comment: You do not want to miss this event.");
    vi.useRealTimers();
  });

  // #3159 — BARH3 (and every SFH3-family kennel) lists a "Prelube:" and an "On On On:" bar.
  // The dates are months in the past, so run-page enrichment (upcoming runs only) stays
  // out of it: this is the feed-description path.
  it("reads Prelube and On On On from an SFH3 feed description into their own fields (#3159)", async () => {
    // String.raw so the RFC 5545 escapes (\n) are single backslashes; node-ical unescapes them.
    const BARH3_ICS = String.raw`BEGIN:VCALENDAR
VERSION:2.0
PRODID:icalendar-ruby
BEGIN:VEVENT
UID:com.sfh3.calendar.run-6696
DTSTART;TZID=America/Los_Angeles:20260506T183000
DTEND;TZID=America/Los_Angeles:20260506T213000
DESCRIPTION:Hare: Pick-Up Hash!\n\nDirections: Follow trail from BART to the start!\n\nPrelube: Triple Rock Brewing\n\nOn On On: Rosamunde
SUMMARY:BARH3 #466
URL;VALUE=URI:https://www.sfh3.com/runs/6696
END:VEVENT
BEGIN:VEVENT
UID:com.sfh3.calendar.run-6697
DTSTART;TZID=America/Los_Angeles:20260513T183000
DTEND;TZID=America/Los_Angeles:20260513T213000
DESCRIPTION:Hare: Pick-Up Hash!
SUMMARY:BARH3 #467
URL;VALUE=URI:https://www.sfh3.com/runs/6697
END:VEVENT
END:VCALENDAR`;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(BARH3_ICS, { status: 200 }));
    const source = buildMockSource({
      name: "SFH3 MultiHash iCal Feed",
      url: "https://www.sfh3.com/calendar.ics?kennels=all",
      config: {
        kennelPatterns: [["^BARH3", "barh3"]],
        defaultKennelTag: "sfh3",
        enrichSFH3Details: true,
      },
    });
    const result = await adapter.fetch(source, { days: 9999 });

    expect(fetchSpy).toHaveBeenCalledTimes(1); // the .ics only: no run page
    const withVenues = result.events.find((e) => e.runNumber === 466);
    expect(withVenues).toMatchObject({
      prelube: "Triple Rock Brewing",
      onAfter: "Rosamunde",
      hares: "Pick-Up Hash!", // still read from the full description
      description: "Hare: Pick-Up Hash!\n\nDirections: Follow trail from BART to the start!",
    });
    // A run with neither line says null, so a venue the hares delete clears the stored one.
    const without = result.events.find((e) => e.runNumber === 467);
    expect(without?.prelube).toBeNull();
    expect(without?.onAfter).toBeNull();
    expect(without?.description).toBe("Hare: Pick-Up Hash!");
  });

  describe("SFH3 Prelube / On On On against the 2000-character description cap (#3159)", () => {
    const sfh3Source = () => buildMockSource({
      name: "SFH3 MultiHash iCal Feed",
      url: "https://www.sfh3.com/calendar.ics?kennels=all",
      config: { kennelPatterns: [["^BARH3", "barh3"]], defaultKennelTag: "sfh3", enrichSFH3Details: true },
    });
    const feed = (url: string, description: string | null) => String.raw`BEGIN:VCALENDAR
VERSION:2.0
PRODID:icalendar-ruby
BEGIN:VEVENT
UID:com.sfh3.calendar.run-6696
DTSTART;TZID=America/Los_Angeles:20260506T183000
${description === null ? "" : `DESCRIPTION:${description}`}
SUMMARY:BARH3 #466
URL;VALUE=URI:${url}
END:VEVENT
END:VCALENDAR`;
    const NL = String.raw`\n\n`;
    const fetchOne = async (ics: string) => {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(ics, { status: 200 }));
      return (await adapter.fetch(sfh3Source(), { days: 9999 })).events[0];
    };

    it("reads venues that sit past character 2000 of a long description", async () => {
      const event = await fetchOne(feed("https://www.sfh3.com/runs/6696", `Hare: A${NL}Directions: ${"x".repeat(2100)}${NL}Prelube: Crafty Fox${NL}On On On: Rosamunde`));
      expect(event).toMatchObject({ prelube: "Crafty Fox", onAfter: "Rosamunde" });
      expect(event.description).not.toContain("Prelube");
      expect(event.description?.length).toBeLessThanOrEqual(2000);
    });

    it("rejects a pasted paragraph that crosses the cap instead of reading its first fragment", async () => {
      const paragraph = "y".repeat(161);
      const event = await fetchOne(feed("https://www.sfh3.com/runs/6696", `Directions: ${"x".repeat(1938)}${NL}Prelube: ${paragraph}`));
      expect(event.prelube).toBeNull();
      expect(event.description).toContain("Prelube: y");
    });

    it("says null for both on a run row with no description, and leaves its description absent", async () => {
      const event = await fetchOne(feed("https://www.sfh3.com/runs/6696", null));
      expect(event.prelube).toBeNull();
      expect(event.onAfter).toBeNull();
      expect(event.description).toBeUndefined();
    });

    it("clears a description that held only the two venues", async () => {
      const event = await fetchOne(feed("https://www.sfh3.com/runs/6696", `Prelube: Crafty Fox${NL}On On On: Crafty Fox`));
      expect(event).toMatchObject({ prelube: "Crafty Fox", onAfter: "Crafty Fox", description: null });
    });

    it("leaves an /events/ umbrella alone", async () => {
      const event = await fetchOne(feed("https://www.sfh3.com/events/312", `Weekend theme.${NL}Prelube: Friday at the lodge`));
      expect(event.description).toContain("Prelube: Friday at the lodge");
      expect(event.prelube).toBeUndefined();
      expect(event.onAfter).toBeUndefined();
    });
  });

  it("leaves Prelube and On On On in the description of a feed that is not SFH3's (#3159)", async () => {
    const EBH3_ICS = String.raw`BEGIN:VCALENDAR
VERSION:2.0
PRODID:icalendar-ruby
BEGIN:VEVENT
UID:com.sfh3.calendar.run-6493-2
DTSTART;TZID=America/Los_Angeles:20260510T130000
DESCRIPTION:Hares: A\n\nPrelube: Triple Rock Brewery
SUMMARY:EBH3 #1164: Motherless Child Hash
URL;VALUE=URI:https://www.ebh3.com/runs/6493
END:VEVENT
END:VCALENDAR`;
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(EBH3_ICS, { status: 200 }));
    const source = buildMockSource({
      name: "East Bay H3 iCal Feed",
      url: "https://www.ebh3.com/calendar.ics",
      config: { kennelPatterns: [["^EBH3", "ebh3"]], defaultKennelTag: "ebh3" },
    });
    const result = await adapter.fetch(source, { days: 9999 });

    const ebh3 = result.events.find((e) => e.runNumber === 1164);
    expect(ebh3?.description).toContain("Prelube: Triple Rock Brewery");
    expect(ebh3?.prelube).toBeUndefined();
    expect(ebh3?.onAfter).toBeUndefined();
  });

  it("skips SFH3 enrichment when flag is off", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(SAMPLE_ICS, { status: 200 }),
    );

    const source = buildMockSource();
    await adapter.fetch(source, { days: 9999 });

    // Only the initial .ics fetch — no detail-page enrichment requests
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("models SFH3 umbrella + trail as a series with shared seriesId, even with enrichSFH3Details off (#1560)", async () => {
    const dupIcs = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//Test//EN
BEGIN:VEVENT
UID:run-9999
DTSTAMP:20260101T000000Z
DTSTART;TZID=America/Los_Angeles:20260515T180000
DTEND;TZID=America/Los_Angeles:20260515T210000
SUMMARY:SFH3 Friday Trail
LOCATION:Trailhead
URL;VALUE=URI:https://www.sfh3.com/runs/9999
END:VEVENT
BEGIN:VEVENT
UID:event-999
DTSTAMP:20260101T000000Z
DTSTART;VALUE=DATE:20260514
DTEND;VALUE=DATE:20260518
SUMMARY:SFH3 Campout Umbrella
DESCRIPTION:Weekend campout — full schedule + registration
LOCATION:San Francisco
URL;VALUE=URI:https://www.sfh3.com/events/999
END:VEVENT
END:VCALENDAR`;
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(dupIcs, { status: 200 }))
      // The run page names the event: that link is what joins the two.
      .mockResolvedValueOnce(new Response(
        '<div class="run_event"><a href="/events/999">SFH3 Campout</a></div><div class="run_title">SFH3</div>',
        { status: 200 },
      ));
    const source = buildMockSource(); // no enrichSFH3Details
    const result = await adapter.fetch(source, { days: 9999 });

    // Both the umbrella and the trail are preserved — series modeling
    // replaces the pre-#1560 suppression.
    expect(result.events).toHaveLength(2);
    const umbrella = result.events.find((e) => e.sourceUrl === "https://www.sfh3.com/events/999");
    const trail = result.events.find((e) => e.sourceUrl === "https://www.sfh3.com/runs/9999");
    expect(umbrella).toBeDefined();
    expect(trail).toBeDefined();

    // Shared seriesId derived from the umbrella URL's numeric ID.
    expect(umbrella!.seriesId).toBe("sfh3-event-999");
    expect(trail!.seriesId).toBe("sfh3-event-999");

    // Umbrella carries the explicit-parent flag + the inclusive endDate
    // (DTEND May 18 → May 17 inclusive).
    expect(umbrella!.seriesParent).toBe(true);
    expect(umbrella!.endDate).toBe("2026-05-17");

    // Trails do NOT carry seriesParent; they're children.
    expect(trail!.seriesParent).toBeFalsy();
  });

  it("works without config (defaultKennelTag fallback)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(SAMPLE_ICS, { status: 200 }),
    );

    const source = buildMockSource({ config: null });
    const result = await adapter.fetch(source, { days: 9999 });

    // Without patterns, all events get UNKNOWN tag
    expect(result.events.length).toBeGreaterThan(0);
    result.events.forEach((e) => {
      expect(e.kennelTags[0]).toBe("UNKNOWN");
    });
  });
});

const OH3_ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Oslo H3//EN
BEGIN:VEVENT
UID:oh3.run-28368
DTSTART;TZID=Europe/Oslo:20260615T183000
SUMMARY:OH3 #2001: OH3 Run 2001- A Hash Odyssey
DESCRIPTION:Hare: Mismanagement
URL:https://www.oh3.no/runs/28368
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:oh3.event-24
DTSTART;VALUE=DATE:20260615
SUMMARY:OH3 run 2001: A Hash Odyssey
DESCRIPTION:Hares: Altar Boy & Hot Shit\\n\\nMeet at the dock. Cost 250 NOK. Swim stop.
URL:https://www.oh3.no/events/24
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:oh3.run-28409
DTSTART;TZID=Europe/Oslo:20270116T143000
SUMMARY:OH3 #20xx: Vicar Birthday Run
URL:https://www.oh3.no/runs/28409
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:oh3.event-23
DTSTART;VALUE=DATE:20260703
SUMMARY:Hot Fun In The Summertime
URL:https://www.oh3.no/events/23
DTSTAMP:20260201T000000Z
END:VEVENT
END:VCALENDAR`;

function buildOh3Source(): Source {
  return buildMockSource({
    name: "Oslo H3 iCal Feed",
    url: "https://www.oh3.no/calendar.ics",
    config: {
      defaultKennelTag: "oh3-no",
      coalesceEndpointDuplicates: true,
    },
  });
}

// hashnyc.com relaunched on a new "hash-attendance" app publishing a structured
// iCal feed (https://hashnyc.com/public/hareline.ics); the source was cut over
// from the bespoke HTML scraper to the shared ICalAdapter (config-only — see
// prisma/seed-data/sources.ts and docs/hashnyc-ical-cutover.md).
//
// Fixture mirrors SUMMARY shapes captured from the live feed on 2026-08-10.
// The relaunch DROPPED the "H3" suffixes ("NYCH3 #2150" → "NYC #2154",
// "Brooklyn H3" → "Brooklyn"), so both spellings are covered here — the patterns
// must keep matching the legacy form for the historical rows already in the DB.
const HASHNYC_ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//hashnyc.com//hash-attendance//EN",
  "CALSCALE:GREGORIAN",
  "X-WR-TIMEZONE:America/New_York",
  // NYC #2154 (post-relaunch spelling, no "H3") — full field set: hares, hash
  // cash, escaped-comma venue, and a maps.app.goo.gl pin on the "Map:" line.
  "BEGIN:VEVENT",
  "UID:ab8995b7#2154@hashnyc.com",
  "DTSTART;TZID=America/New_York:20260610T190000",
  "DURATION:PT2H",
  "SUMMARY:NYC #2154",
  "LOCATION:Malt & Mold\\, 362 Second Ave",
  "DESCRIPTION:Hares: Cheeky Bastard\\, Just Elizabeth\\nHash Cash: $3\\nMap: https://maps.app.goo.gl/nyc2154",
  "DTSTAMP:20260601T000000Z",
  "END:VEVENT",
  // NYCH3 #2153 — legacy spelling WITH the "H3" suffix must still route.
  "BEGIN:VEVENT",
  "UID:ab8995b7#2153@hashnyc.com",
  "DTSTART;TZID=America/New_York:20260603T190000",
  "DURATION:PT2H",
  "SUMMARY:NYCH3 #2153",
  "DTSTAMP:20260601T000000Z",
  "END:VEVENT",
  // Brooklyn #1185 — post-relaunch spelling (the " H3" suffix is now optional).
  "BEGIN:VEVENT",
  "UID:817c90a6#1185@hashnyc.com",
  "DTSTART;TZID=America/New_York:20260622T190000",
  "DURATION:PT2H",
  "SUMMARY:Brooklyn #1185",
  "LOCATION:Hinterlands Bar\\, 739 Church Ave",
  "DESCRIPTION:Hash Cash: $3",
  "DTSTAMP:20260601T000000Z",
  "END:VEVENT",
  // GGFM #441: Cold Moon — run number + colon title
  "BEGIN:VEVENT",
  "UID:ggfm#441@hashnyc.com",
  "DTSTART;TZID=America/New_York:20261221T190000",
  "DURATION:PT2H",
  "SUMMARY:GGFM #441: Cold Moon",
  "DESCRIPTION:Hash Cash: $3",
  "DTSTAMP:20260601T000000Z",
  "END:VEVENT",
  // LIL #149 — apostrophe in colon title
  "BEGIN:VEVENT",
  "UID:lil#149@hashnyc.com",
  "DTSTART;TZID=America/New_York:20260620T140000",
  "DURATION:PT2H",
  "SUMMARY:LIL #149: Fluffy's Long Beach Adventure",
  "LOCATION:Long Beach train station",
  "DTSTAMP:20260601T000000Z",
  "END:VEVENT",
  // NAWW #391 → nawwh3. Real live shape: the monthly New Amsterdam series the
  // feed labels "NAWW" (prod holds #387-393 on nawwh3). Its map pin comes from
  // the URL property, not a DESCRIPTION "Map:" line.
  "BEGIN:VEVENT",
  "UID:naww#391@hashnyc.com",
  "DTSTART;TZID=America/New_York:20260614T140000",
  "DURATION:PT2H",
  "SUMMARY:NAWW #391",
  "URL:https://maps.app.goo.gl/naww391",
  "DTSTAMP:20260601T000000Z",
  "END:VEVENT",
  // NASS #304 → nah3. The SEPARATE New Amsterdam series (prod holds "NASS"
  // #298-304 on nah3). Guards the ordering: "NAWW" must not swallow "NASS".
  "BEGIN:VEVENT",
  "UID:nass#304@hashnyc.com",
  "DTSTART;TZID=America/New_York:20261114T140000",
  "DURATION:PT2H",
  "SUMMARY:NASS #304: Friendsgiving 2026",
  "DTSTAMP:20260601T000000Z",
  "END:VEVENT",
  // Queens #249 — generic "Queens" routes to Queens H3 (queens-h3, #2650): not
  // shadowed by the QBK pattern, not the default.
  "BEGIN:VEVENT",
  "UID:queens#249@hashnyc.com",
  "DTSTART;TZID=America/New_York:20260702T190000",
  "DURATION:PT2H",
  "SUMMARY:Queens #249: 7-11 C*ms to Queens!",
  "DTSTAMP:20260601T000000Z",
  "END:VEVENT",
  // QBK #73 — Queens Black Knights (qbk), a separate kennel with its own run sequence.
  "BEGIN:VEVENT",
  "UID:qbk#73@hashnyc.com",
  "DTSTART;TZID=America/New_York:20260815T150000",
  "DURATION:PT2H",
  "SUMMARY:QBK #73",
  "DESCRIPTION:Hares: Shorts Story\\nHash Cash: $0",
  "DTSTAMP:20260601T000000Z",
  "END:VEVENT",
  // NYC Beer Mile — special event, no run #, no colon → full SUMMARY kept as title
  "BEGIN:VEVENT",
  "UID:nyc-beermile@hashnyc.com",
  "DTSTART;TZID=America/New_York:20261024T170000",
  "DURATION:PT2H",
  "SUMMARY:NYC Beer Mile",
  "DTSTAMP:20260601T000000Z",
  "END:VEVENT",
  // ── Dormant kennels ────────────────────────────────────────────────────────
  // These five publish sporadically and had no event in the feed window when the
  // cutover shipped, but they stay linked to the source and keep their patterns.
  // Without a fixture row their routes could regress silently, so each gets one
  // VEVENT here. Both the spelled-out and abbreviated spellings are exercised.
  "BEGIN:VEVENT",
  "UID:knick#175@hashnyc.com",
  "DTSTART;TZID=America/New_York:20260905T140000",
  "DURATION:PT2H",
  "SUMMARY:Knickerbocker #175",
  "DTSTAMP:20260601T000000Z",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:si#2@hashnyc.com",
  "DTSTART;TZID=America/New_York:20260912T140000",
  "DURATION:PT2H",
  "SUMMARY:Staten Island #2: Ferry Tale",
  "DTSTAMP:20260601T000000Z",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:columbia#130@hashnyc.com",
  "DTSTART;TZID=America/New_York:20260919T140000",
  "DURATION:PT2H",
  "SUMMARY:Columbia #130",
  "DTSTAMP:20260601T000000Z",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:harriettes#1335@hashnyc.com",
  "DTSTART;TZID=America/New_York:20260926T140000",
  "DURATION:PT2H",
  "SUMMARY:Harriettes #1335",
  "DTSTAMP:20260601T000000Z",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:dp#10@hashnyc.com",
  "DTSTART;TZID=America/New_York:20261003T190000",
  "DURATION:PT2H",
  "SUMMARY:Drinking Practice #10",
  "DTSTAMP:20260601T000000Z",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

// Build the source straight from the seed so this suite tests exactly the
// routing that ships (a hand-copied pattern list could silently drift).
function findHashNycSeed() {
  const seed = SOURCES.find((s) => s.name === "HashNYC Website" && s.type === "ICAL_FEED");
  if (!seed?.config) throw new Error("HashNYC Website ICAL_FEED seed config missing");
  return seed;
}
const HASHNYC_SEED = findHashNycSeed();

function buildHashNycSource(): Source {
  return buildMockSource({ name: HASHNYC_SEED.name, url: HASHNYC_SEED.url, config: HASHNYC_SEED.config });
}

describe("ICalAdapter — HashNYC (relaunch iCal migration)", () => {
  let adapter: ICalAdapter;
  beforeEach(() => {
    adapter = new ICalAdapter();
    vi.restoreAllMocks();
  });

  it("routes every SUMMARY prefix to the correct kennel code", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(HASHNYC_ICS, { status: 200 }));
    const result = await adapter.fetch(buildHashNycSource(), { days: 9999 });

    expect(result.errors).toHaveLength(0);
    const byTag = (tag: string) =>
      result.events.filter((e) => e.kennelTags[0] === tag).map((e) => e.runNumber);

    // Both spellings of the NYC prefix land on nych3 (2154 post-relaunch, 2153
    // legacy "NYCH3", plus the run-less Beer Mile special).
    expect(byTag("nych3").sort()).toEqual([2153, 2154, undefined]);
    expect(byTag("brh3")).toEqual([1185]);
    expect(byTag("ggfm")).toEqual([441]);
    expect(byTag("lil")).toEqual([149]);
    // The two New Amsterdam series stay separate — "NAWW" must be matched before
    // the "NASS"/"NAH3"/"New Amsterdam" pattern or NASS would swallow both.
    expect(byTag("nawwh3")).toEqual([391]);
    expect(byTag("nah3")).toEqual([304]);
    // "QBK" → Queens Black Knights; bare "Queens" → Queens H3 (#2650).
    expect(byTag("qbk")).toEqual([73]);
    expect(byTag("queens-h3")).toEqual([249]);
    // Dormant kennels: no events in the feed window at cutover, but still linked
    // to the source — assert their routes so they can't regress unnoticed.
    expect(byTag("knick")).toEqual([175]);
    expect(byTag("si")).toEqual([2]);
    expect(byTag("columbia")).toEqual([130]);
    expect(byTag("harriettes-nyc")).toEqual([1335]);
    expect(byTag("drinking-practice-nyc")).toEqual([10]);
    // Nothing falls through to the UNKNOWN sentinel or the default kennel.
    expect(result.events.every((e) => e.kennelTags[0] !== "UNKNOWN")).toBe(true);
    // 3 nych3 + 1 each qbk/queens-h3/brh3/ggfm/lil/nawwh3/nah3 + 5 dormant — every
    // fixture VEVENT is accounted for above, so nothing silently routed to the
    // default kennel (which is nych3, and would otherwise absorb a miss).
    expect(result.events).toHaveLength(15);
  });

  it("extracts hares, hash cash, and venue from a full NYC VEVENT", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(HASHNYC_ICS, { status: 200 }));
    const result = await adapter.fetch(buildHashNycSource(), { days: 9999 });

    const nyc = result.events.find((e) => e.runNumber === 2154);
    expect(nyc).toBeDefined();
    expect(nyc!.kennelTags[0]).toBe("nych3");
    expect(nyc!.date).toBe("2026-06-10");
    expect(nyc!.startTime).toBe("19:00");
    expect(nyc!.hares).toBe("Cheeky Bastard, Just Elizabeth");
    expect(nyc!.cost).toBe("$3");
    expect(nyc!.location).toBe("Malt & Mold, 362 Second Ave");
    // The DESCRIPTION "Map:" line (a maps.app.goo.gl share link) → locationUrl
    expect(nyc!.locationUrl).toBe("https://maps.app.goo.gl/nyc2154");
  });

  it("routes a maps-shaped URL property to locationUrl, not sourceUrl", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(HASHNYC_ICS, { status: 200 }));
    const result = await adapter.fetch(buildHashNycSource(), { days: 9999 });

    // NAWW #391 has no DESCRIPTION Map: line — the map pin comes from the
    // maps.app.goo.gl URL property, which must NOT leak into sourceUrl.
    const naww = result.events.find((e) => e.runNumber === 391);
    expect(naww!.locationUrl).toBe("https://maps.app.goo.gl/naww391");
    expect(naww!.sourceUrl).toBeUndefined();
  });

  it("keeps colon titles but never leaks the kennel prefix", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(HASHNYC_ICS, { status: 200 }));
    const result = await adapter.fetch(buildHashNycSource(), { days: 9999 });

    expect(result.events.find((e) => e.runNumber === 441)!.title).toBe("Cold Moon");
    expect(result.events.find((e) => e.runNumber === 149)!.title).toBe("Fluffy's Long Beach Adventure");
    expect(result.events.find((e) => e.runNumber === 249)!.title).toBe("7-11 C*ms to Queens!");
    expect(result.events.find((e) => e.runNumber === 304)!.title).toBe("Friendsgiving 2026");
    // Colon-less, run-less special event: kennel resolves and the full SUMMARY
    // is kept as the title (same behavior as the all-day "Bay 2 Blackout 2026"
    // case) — there is no run number for the merge synthesizer to build from.
    const beerMile = result.events.find((e) => e.date === "2026-10-24");
    expect(beerMile!.kennelTags[0]).toBe("nych3");
    expect(beerMile!.runNumber).toBeUndefined();
    expect(beerMile!.title).toBe("NYC Beer Mile");
  });
});

describe("ICalAdapter — Oslo H3 (#1824 placeholder, #1828 endpoint coalesce)", () => {
  let adapter: ICalAdapter;
  beforeEach(() => {
    adapter = new ICalAdapter();
    vi.restoreAllMocks();
  });

  it("collapses the /events/ all-day duplicate into its timed /runs/ twin", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(OH3_ICS, { status: 200 }));
    const result = await adapter.fetch(buildOh3Source(), { days: 9999 });

    const jun15 = result.events.filter((e) => e.date === "2026-06-15");
    expect(jun15).toHaveLength(1);
    const run = jun15[0];
    // Time + run number survive from /runs/; hares + description win from /events/.
    expect(run.runNumber).toBe(2001);
    expect(run.startTime).toBe("18:30");
    expect(run.hares).toBe("Altar Boy & Hot Shit");
    expect(run.description).toContain("Swim stop");
    expect(run.sourceUrl).toBe("https://www.oh3.no/runs/28368");
  });

  it("keeps a standalone /events/ entry with no /runs/ twin", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(OH3_ICS, { status: 200 }));
    const result = await adapter.fetch(buildOh3Source(), { days: 9999 });

    const summertime = result.events.find((e) => e.date === "2026-07-03");
    expect(summertime).toBeDefined();
    expect(summertime!.sourceUrl).toBe("https://www.oh3.no/events/23");
  });

  it("clears a stale runNumber for a '#20xx' placeholder (#1824)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(OH3_ICS, { status: 200 }));
    const result = await adapter.fetch(buildOh3Source(), { days: 9999 });

    const vicar = result.events.find((e) => e.date === "2027-01-16");
    expect(vicar).toBeDefined();
    // Explicit null (not undefined) so the merge tri-state wipes the stale 20.
    expect(vicar!.runNumber).toBeNull();
    expect(vicar!.title).toBe("Vicar Birthday Run");
  });
});

describe("coalesceEndpointDuplicates (unit, #1828)", () => {
  const runEvent = (): RawEventData => ({
    date: "2026-06-15",
    kennelTags: ["oh3-no"],
    runNumber: 2001,
    title: "OH3 Run 2001",
    hares: "Mismanagement",
    startTime: "18:30",
    sourceUrl: "https://www.oh3.no/runs/28368",
  });
  const eventsEvent = (): RawEventData => ({
    date: "2026-06-15",
    kennelTags: ["oh3-no"],
    title: "A Hash Odyssey",
    hares: "Altar Boy & Hot Shit",
    description: "Meet at the dock",
    sourceUrl: "https://www.oh3.no/events/24",
  });

  it("merges events/ hares+description into the runs/ twin and drops events/", () => {
    const out = coalesceEndpointDuplicates([runEvent(), eventsEvent()]);
    expect(out).toHaveLength(1);
    expect(out[0].sourceUrl).toContain("/runs/");
    expect(out[0].hares).toBe("Altar Boy & Hot Shit");
    expect(out[0].description).toBe("Meet at the dock");
    expect(out[0].startTime).toBe("18:30");
    expect(out[0].runNumber).toBe(2001);
  });

  it("is a no-op when there is no /runs/ event", () => {
    const only = [eventsEvent()];
    expect(coalesceEndpointDuplicates(only)).toHaveLength(1);
  });
});

// VEVENTs verbatim from the live Reading H3 Localendar feed
// (localendar.com/public/readinghhh?style=X2). The upcoming runs are all the
// "RH3: #120?" placeholder (run number not yet assigned); only past/numbered
// runs carry a real "#NNNN".
const READING_ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//iCal4j 1.0//EN
BEGIN:VEVENT
UID:reading-1202@localendar.com
DTSTART;TZID=America/New_York:20260531T120000
SUMMARY:RH3 #1202: Clowning Around Hash
DESCRIPTION:Hares: Sex Toys & Silence of the Goats On-On: Reading Regional Airport Hash Cash: $5 Note on out at 12pm Pre-lube at Klinger's by the Airport
DTSTAMP:20260528T180347Z
END:VEVENT
BEGIN:VEVENT
UID:reading-120a@localendar.com
DTSTART;TZID=America/New_York:20260608T181500
SUMMARY:RH3: #120?
DESCRIPTION:Hare: Sex Toys for Everyone More details to cum
DTSTAMP:20260516T003011Z
END:VEVENT
BEGIN:VEVENT
UID:reading-120b@localendar.com
DTSTART;TZID=America/New_York:20260920T120000
SUMMARY:RH3: #120? Kegs & Eggs
DESCRIPTION:Hares: Foot Fairy & Schmamazon Prime More details to cum
DTSTAMP:20260516T004448Z
END:VEVENT
END:VCALENDAR`;

function buildReadingSource(): Source {
  return buildMockSource({
    name: "Reading H3 Localendar",
    url: "https://localendar.com/public/readinghhh?style=X2",
    config: { defaultKennelTag: "rh3" },
  });
}

describe("ICalAdapter — Reading H3 Localendar (#1883 placeholder run number)", () => {
  let adapter: ICalAdapter;
  beforeEach(() => {
    adapter = new ICalAdapter();
    vi.restoreAllMocks();
  });

  it("clears the run number for the 'RH3: #120?' placeholder (no stale 120)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(READING_ICS, { status: 200 }));
    const result = await adapter.fetch(buildReadingSource(), { days: 9999 });

    const jun8 = result.events.find((e) => e.date === "2026-06-08");
    expect(jun8).toBeDefined();
    // Explicit null (not 120, not undefined) so the merge tri-state wipes the
    // stale run number from a prior scrape.
    expect(jun8!.runNumber).toBeNull();
    // No theme + no venue in the source → both left for the merge synthesizer.
    expect(jun8!.title).toBeUndefined();
    expect(jun8!.location).toBeUndefined();
  });

  it("keeps the theme after a placeholder marker while still clearing the number", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(READING_ICS, { status: 200 }));
    const result = await adapter.fetch(buildReadingSource(), { days: 9999 });

    const sep20 = result.events.find((e) => e.date === "2026-09-20");
    expect(sep20).toBeDefined();
    expect(sep20!.runNumber).toBeNull();
    expect(sep20!.title).toBe("Kegs & Eggs");
  });

  it("parses a real numbered run with its theme and On-On venue", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(READING_ICS, { status: 200 }));
    const result = await adapter.fetch(buildReadingSource(), { days: 9999 });

    const numbered = result.events.find((e) => e.runNumber === 1202);
    expect(numbered).toBeDefined();
    expect(numbered!.title).toBe("Clowning Around Hash");
    expect(numbered!.location).toBe("Reading Regional Airport");
  });
});

// VEVENTs verbatim from the live Reading H3 Localendar feed — the run-number
// prefix shapes the title parser must strip (#2148).
const READING_PREFIX_ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//iCal4j 1.0//EN
BEGIN:VEVENT
UID:reading-1203@localendar.com
DTSTART;TZID=America/New_York:20260608T181500
SUMMARY:RH3: #1203: Deja FuckYou Hash
DTSTAMP:20260528T180347Z
END:VEVENT
BEGIN:VEVENT
UID:reading-1201@localendar.com
DTSTART;TZID=America/New_York:20260517T140000
SUMMARY:RH3 #1201 Some Bitches Be Getting Married Hash
DTSTAMP:20260516T003011Z
END:VEVENT
BEGIN:VEVENT
UID:reading-social@localendar.com
DTSTART;TZID=America/New_York:20260601T180000
SUMMARY:RH3 Pigs' Head Social
DTSTAMP:20260516T004448Z
END:VEVENT
BEGIN:VEVENT
UID:reading-phl@localendar.com
DTSTART;TZID=America/New_York:20260615T183000
SUMMARY:Philadelphia HHH
DTSTAMP:20260516T004448Z
END:VEVENT
END:VCALENDAR`;

function buildReadingPrefixSource(): Source {
  return buildMockSource({
    name: "Reading H3 Localendar",
    url: "https://localendar.com/public/readinghhh?style=X2",
    config: { defaultKennelTag: "rh3", titleStripPrefixAliases: ["RH3", "ReadingH3"] },
  });
}

describe("ICalAdapter — Reading H3 title prefix strip (#2148)", () => {
  let adapter: ICalAdapter;
  beforeEach(() => {
    adapter = new ICalAdapter();
    vi.restoreAllMocks();
  });

  it("strips the double-colon 'RH3: #1203:' prefix from the title", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(READING_PREFIX_ICS, { status: 200 }));
    const result = await adapter.fetch(buildReadingPrefixSource(), { days: 9999 });

    const e = result.events.find((x) => x.runNumber === 1203);
    expect(e).toBeDefined();
    expect(e!.title).toBe("Deja FuckYou Hash");
  });

  it("strips the no-colon 'RH3 #1201 …' prefix from the title", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(READING_PREFIX_ICS, { status: 200 }));
    const result = await adapter.fetch(buildReadingPrefixSource(), { days: 9999 });

    const e = result.events.find((x) => x.runNumber === 1201);
    expect(e).toBeDefined();
    expect(e!.title).toBe("Some Bitches Be Getting Married Hash");
  });

  it("strips a kennel-only prefix (no run number)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(READING_PREFIX_ICS, { status: 200 }));
    const result = await adapter.fetch(buildReadingPrefixSource(), { days: 9999 });

    const e = result.events.find((x) => x.date === "2026-06-01");
    expect(e).toBeDefined();
    expect(e!.title).toBe("Pigs' Head Social");
  });

  it("leaves a non-RH3 row on the same feed untouched (negative)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(READING_PREFIX_ICS, { status: 200 }));
    const result = await adapter.fetch(buildReadingPrefixSource(), { days: 9999 });

    const e = result.events.find((x) => x.date === "2026-06-15");
    expect(e).toBeDefined();
    expect(e!.title).toBe("Philadelphia HHH");
  });
});

// VEVENTs verbatim from the live Charm City ai1ec WordPress export
// (charmcityh3.com/?plugin=all-in-one-event-calendar…). Hares + venue live in
// the DESCRIPTION body; a #TBD placeholder carries a junk 03:02 DTSTART (#2175).
const CHARM_CITY_ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//ai1ec//EN
BEGIN:VEVENT
UID:ai1ec-1216@charmcityh3.com
DTSTART;TZID=America/New_York:20260617T160000
DTEND;TZID=America/New_York:20260617T220000
SUMMARY:CCH3 Trail #340 Luau Trail
DESCRIPTION:Hash cash: $11\\nHares: G-Spotify\\, Facial Profiling\\, MoreMen Pukes Tonight\\, and Cum Scene Investigator\\nLocation\\nCanton Waterfront Park\\nhttps://maps.app.goo.gl/xCR6VhwnfNHUJi4h8
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:ai1ec-1542@charmcityh3.com
DTSTART;VALUE=DATE:20260907
DTEND;VALUE=DATE:20260908
SUMMARY:CCH3 Brewery Bike Tour
DESCRIPTION:Bike to your favorite local breweries on Labor Day! Details to cum.\\nHares~ Facial Profiling and Just Mike
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:ai1ec-1205@charmcityh3.com
DTSTART;TZID=America/New_York:20260623T190000
DTEND;TZID=America/New_York:20260624T000000
SUMMARY:CCH3 Trail #341 Pride Prelube
DESCRIPTION:Hare: My Big Fat Greek Orgy\\nStart: Baltimore Eagle (2022 N Charles St\\, Baltimore\\, MD 21218)\\nWhen: June 23rd @ 7pm
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:ai1ec-1504@charmcityh3.com
DTSTART;TZID=America/New_York:20260911T030200
SUMMARY:CCH3 #TBD- A phone Gerbile  and. around the world in 80 lays
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:ai1ec-1601@charmcityh3.com
DTSTART;TZID=America/New_York:20260822T160000
SUMMARY:CCH3# TBD~ MoreMen Pukes Tonight
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:ai1ec-1602@charmcityh3.com
DTSTART;TZID=America/New_York:20260808T160000
SUMMARY:CCH3 Trail TBD ~ Paint the Goat and Spewart Little
DTSTAMP:20260201T000000Z
END:VEVENT
END:VCALENDAR`;

function buildCharmCitySource(): Source {
  return buildMockSource({
    name: "Charm City H3 iCal Feed",
    url: "https://charmcityh3.com/?plugin=all-in-one-event-calendar",
    config: {
      kennelPatterns: [["^CCH3", "cch3"], ["^Trail\\s*#", "cch3"]],
      defaultKennelTag: "cch3",
      titleHarePattern: "~\\s*(.+)$",
      harePatterns: ["(?:^|\\n)\\s*Hares?\\s*[:~]\\s*([^\\n]+)"],
      locationPatterns: [
        "(?:^|\\n)\\s*Where:\\s*([^\\n]+)",
        "(?:^|\\n)\\s*Start:\\s*([^\\n]+)",
        "(?:^|\\n)\\s*Location:\\s*([^\\n]+)",
        "(?:^|\\n)\\s*Location\\s*\\n\\s*([^\\n]+)",
      ],
      cleanDescriptionLocation: true,
      dropImprobablePlaceholderTime: true,
      stripTitleHareSuffix: true,
    },
  });
}

describe("ICalAdapter — Charm City H3 description parsing (#2159 / #2175)", () => {
  let adapter: ICalAdapter;
  beforeEach(() => {
    adapter = new ICalAdapter();
    vi.restoreAllMocks();
  });

  it("parses hares and the next-line Location heading (#340)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(CHARM_CITY_ICS, { status: 200 }));
    const result = await adapter.fetch(buildCharmCitySource(), { days: 9999 });

    const e = result.events.find((x) => x.runNumber === 340);
    expect(e).toBeDefined();
    expect(e!.hares).toBe("G-Spotify, Facial Profiling, MoreMen Pukes Tonight, and Cum Scene Investigator");
    // Next-line "Location\n<value>" form, URL on the following line stripped.
    expect(e!.location).toBe("Canton Waterfront Park");
  });

  it("parses the 'Hares~' tilde label", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(CHARM_CITY_ICS, { status: 200 }));
    const result = await adapter.fetch(buildCharmCitySource(), { days: 9999 });

    const e = result.events.find((x) => x.date === "2026-09-07");
    expect(e).toBeDefined();
    expect(e!.hares).toBe("Facial Profiling and Just Mike");
  });

  it("parses 'Hare:' and 'Start:' venue with a parenthetical address", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(CHARM_CITY_ICS, { status: 200 }));
    const result = await adapter.fetch(buildCharmCitySource(), { days: 9999 });

    const e = result.events.find((x) => x.runNumber === 341);
    expect(e).toBeDefined();
    expect(e!.hares).toBe("My Big Fat Greek Orgy");
    expect(e!.location).toBe("Baltimore Eagle (2022 N Charles St, Baltimore, MD 21218)");
  });

  it("clears the junk 03:02 time + run number on the #TBD placeholder (#2175)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(CHARM_CITY_ICS, { status: 200 }));
    const result = await adapter.fetch(buildCharmCitySource(), { days: 9999 });

    const e = result.events.find((x) => x.date === "2026-09-11");
    expect(e).toBeDefined();
    // null (explicit clear), not undefined — so merge wipes a junk time already
    // persisted on an existing row rather than preserving it.
    expect(e!.startTime).toBeNull();
    expect(e!.endTime).toBeNull();
    expect(e!.runNumber).toBeNull();
  });

  it("keeps a real daytime start time on a confirmed-run event (negative)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(CHARM_CITY_ICS, { status: 200 }));
    const result = await adapter.fetch(buildCharmCitySource(), { days: 9999 });

    const e = result.events.find((x) => x.runNumber === 340);
    expect(e!.startTime).toBe("16:00");
  });

  it("does NOT clear a placeholder late-night time without the opt-in flag (negative)", async () => {
    // Same TBD/03:02 event, but a source that did not opt into the cleanup must
    // keep the time — guards the #2175 gate against affecting other iCal feeds.
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(CHARM_CITY_ICS, { status: 200 }));
    const source = buildCharmCitySource();
    (source.config as Record<string, unknown>).dropImprobablePlaceholderTime = false;
    const result = await adapter.fetch(source, { days: 9999 });

    const e = result.events.find((x) => x.date === "2026-09-11");
    expect(e!.startTime).toBe("03:02");
  });

  it("emits location: null (explicit clear) when a matched venue cleans to a placeholder", async () => {
    const ics = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//ai1ec//EN
BEGIN:VEVENT
UID:ai1ec-tbd-loc@charmcityh3.com
DTSTART;TZID=America/New_York:20260704T160000
SUMMARY:CCH3 Trail #342 Placeholder Venue
DESCRIPTION:Hares: Just Someone\\nLocation\\nTBD
DTSTAMP:20260201T000000Z
END:VEVENT
END:VCALENDAR`;
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(ics, { status: 200 }));
    const result = await adapter.fetch(buildCharmCitySource(), { days: 9999 });

    const e = result.events.find((x) => x.runNumber === 342);
    expect(e).toBeDefined();
    // Matched "Location\nTBD" → cleanLocationName rejects it → null clears stale
    // venue (tri-state), NOT undefined (which would preserve a prior venue).
    expect(e!.location).toBeNull();
    expect(e!.hares).toBe("Just Someone");
  });

  // #2216 — titleHarePattern pulls the "~ <hares>" suffix into haresText, but
  // it was left embedded in the title too. stripTitleHareSuffix removes it.
  it("strips the '~ <hares>' suffix from the title (#2216, kennel-prefixed)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(CHARM_CITY_ICS, { status: 200 }));
    const result = await adapter.fetch(buildCharmCitySource(), { days: 9999 });

    const e = result.events.find((x) => x.date === "2026-08-22");
    expect(e).toBeDefined();
    expect(e!.hares).toBe("MoreMen Pukes Tonight");
    // The hares must NOT also appear in the title, and the "~" separator is gone.
    expect(e!.title).toBe("CCH3# TBD");
  });

  it("strips the '~ <hares>' suffix from a 'Trail #' kennel title (#2216, live shape)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(CHARM_CITY_ICS, { status: 200 }));
    const result = await adapter.fetch(buildCharmCitySource(), { days: 9999 });

    const e = result.events.find((x) => x.date === "2026-08-08");
    expect(e).toBeDefined();
    expect(e!.hares).toBe("Paint the Goat and Spewart Little");
    expect(e!.title).toBe("CCH3 Trail TBD");
  });

  it("does NOT strip the title when hares come from the DESCRIPTION, not the summary (negative)", async () => {
    // The Brewery Bike Tour event's hares live in the DESCRIPTION ("Hares~ …"),
    // so hareFromTitle is false and the SUMMARY title is left untouched even
    // though stripTitleHareSuffix is on.
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(CHARM_CITY_ICS, { status: 200 }));
    const result = await adapter.fetch(buildCharmCitySource(), { days: 9999 });

    const e = result.events.find((x) => x.date === "2026-09-07");
    expect(e!.hares).toBe("Facial Profiling and Just Mike");
    expect(e!.title).toBe("CCH3 Brewery Bike Tour");
  });

  it("leaves the '~ <hares>' suffix in the title when stripTitleHareSuffix is off (opt-in guard)", async () => {
    // Other titleHarePattern feeds must be untouched: without the opt-in flag the
    // suffix stays in the title (the pre-#2216 behaviour), while hares are still
    // extracted.
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(CHARM_CITY_ICS, { status: 200 }));
    const source = buildCharmCitySource();
    (source.config as Record<string, unknown>).stripTitleHareSuffix = false;
    const result = await adapter.fetch(source, { days: 9999 });

    const e = result.events.find((x) => x.date === "2026-08-22");
    expect(e!.hares).toBe("MoreMen Pukes Tonight");
    expect(e!.title).toContain("MoreMen Pukes Tonight");
  });
});

// Verbatim from the live Iron City feed (ironcityh3.com/?post_type=tribe_events).
// The archive shows the SUMMARY remainder is usually a THEME, sometimes a hare —
// so the kennel+run prefix is stripped but the remainder is kept as the title,
// never extracted into haresText (#2160 follow-up: titleHarePattern reverted).
const ICH3_ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//The Events Calendar//EN
BEGIN:VEVENT
UID:ich3-60@ironcityh3.com
DTSTART;TZID=America/New_York:20260612T183000
DTEND;TZID=America/New_York:20260612T213000
SUMMARY:ICH3# 60 Plea Barkin
DESCRIPTION: ICH3 #60 Hared by: Plea Barkin\\nGet ready to stretch those legs.
LOCATION:Hitchhiker Brewing\\, 1500 S Canal St #2541\\, Sharpsburg\\, PA\\, 15215\\, United States
URL:https://ironcityh3.com/event/ich3-60-plea-barkin/
DTSTAMP:20260201T000000Z
END:VEVENT
BEGIN:VEVENT
UID:ich3-45@ironcityh3.com
DTSTART;TZID=America/New_York:20250425T183000
SUMMARY:ICH3#45 Dancin' the Night Away
DTSTAMP:20250201T000000Z
END:VEVENT
END:VCALENDAR`;

function buildICH3Source(): Source {
  return buildMockSource({
    name: "Iron City H3 iCal Feed",
    url: "https://ironcityh3.com/?post_type=tribe_events&ical=1&eventDisplay=list",
    config: {
      defaultKennelTag: "ich3",
      upcomingOnly: true,
      allowEmptyBody: true,
      titleStripPrefixAliases: ["ICH3"],
      harePatterns: [String.raw`Hared\s+by:\s*([^\n]+)`, String.raw`(?:^|\n)\s*Hares?:\s*([^\n]+)`],
    },
  });
}

describe("ICalAdapter — Iron City (ICH3) title prefix strip (#2160)", () => {
  let adapter: ICalAdapter;
  beforeEach(() => {
    adapter = new ICalAdapter();
    vi.restoreAllMocks();
  });

  it("strips the 'ICH3# 60' prefix into the title and reads the hare from 'Hared by:'", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(ICH3_ICS, { status: 200 }));
    const result = await adapter.fetch(buildICH3Source(), { days: 9999 });

    const e = result.events.find((x) => x.runNumber === 60);
    expect(e).toBeDefined();
    // Remainder kept as the title (it's the kennel's chosen name), NOT derived
    // from the hare. The hare comes from the DESCRIPTION's "Hared by:" label.
    expect(e!.title).toBe("Plea Barkin");
    expect(e!.hares).toBe("Plea Barkin");
    // LOCATION field still wins for the venue.
    expect(e!.location).toContain("Hitchhiker Brewing");
  });

  it("keeps a theme remainder as the title and extracts no hare when the description lacks one", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(ICH3_ICS, { status: 200 }));
    const result = await adapter.fetch(buildICH3Source(), { days: 9999 });

    const e = result.events.find((x) => x.runNumber === 45);
    expect(e).toBeDefined();
    expect(e!.title).toBe("Dancin' the Night Away");
    expect(e!.hares).toBeUndefined();
  });

  it("does not strip prefixes or blank titles for a source without the new config (negative)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(ICH3_ICS, { status: 200 }));
    const plainSource = buildMockSource({
      url: "https://ironcityh3.com/?post_type=tribe_events&ical=1&eventDisplay=list",
      config: { defaultKennelTag: "ich3" },
    });
    const result = await adapter.fetch(plainSource, { days: 9999 });

    const e = result.events.find((x) => x.runNumber === 60);
    // No aliases → verbatim summary title, no hare extracted.
    expect(e!.title).toBe("ICH3# 60 Plea Barkin");
    expect(e!.hares).toBeUndefined();
  });

  // #2355 Stockholm HHH — strictKennelRouting drops untracked series instead of
  // welding them onto the (now removed) defaultKennelTag.
  it("skips events matching no kennelPattern when strictKennelRouting is set", async () => {
    const stockholmIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Test//EN",
      "BEGIN:VEVENT",
      "UID:suh3-1667",
      "DTSTART;TZID=Europe/Stockholm:20260705T140000",
      "SUMMARY:SUH3 #1667",
      "DTSTAMP:20260201T000000Z",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:sah3-1017",
      "DTSTART;TZID=Europe/Stockholm:20260711T140000",
      "SUMMARY:SAH3 #1017",
      "DTSTAMP:20260201T000000Z",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:bash-38",
      "DTSTART;TZID=Europe/Stockholm:20260708T180000",
      "SUMMARY:BASH #38: Malibog's Beerthday",
      "DTSTAMP:20260201T000000Z",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:spordic-100",
      "DTSTART;TZID=Europe/Stockholm:20260709T180000",
      "SUMMARY:SPOR&DIC #100",
      "DTSTAMP:20260201T000000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(stockholmIcs, { status: 200 }));

    const source = buildMockSource({
      name: "Stockholm HHH iCal Feed",
      url: "https://www.hash.se/calendar.ics",
      config: {
        kennelPatterns: [
          ["^SUH3\\b", "suh3"],
          ["^SAH3\\b", "sah3-se"],
        ],
        strictKennelRouting: true,
      },
    });
    const result = await adapter.fetch(source, { days: 9999 });

    expect(result.events.map((e) => e.kennelTags[0]).sort()).toEqual(["sah3-se", "suh3"]);
    // The untracked series must NOT be welded onto suh3.
    expect(result.events.some((e) => e.runNumber === 38)).toBe(false);
    expect(result.events.some((e) => e.runNumber === 100)).toBe(false);
  });

  // #2312 Phoenix LBH — an empty "Where:" label in the DESCRIPTION must not bleed
  // the next field's line ("Why: Monday is a hashing day") into the location.
  it("does not capture the next field line when the Where: label is empty", async () => {
    const lbhIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Test//EN",
      "BEGIN:VEVENT",
      "UID:lbh-751",
      "DTSTART;TZID=America/Phoenix:20260706T183000",
      "SUMMARY:LBH #751",
      String.raw`DESCRIPTION:Hare(s): You?\n\nWho: 21+\n\nWhere:\n\n\nWhy: Monday is a hashing day\n\nWhen: Monday\, 7/6/2026`,
      "DTSTAMP:20260201T000000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(lbhIcs, { status: 200 }));

    const source = buildMockSource({
      name: "Phoenix H3 Events",
      url: "https://www.phoenixhhh.org/?plugin=events-manager&page=events.ics",
      config: { defaultKennelTag: "lbh-phx" },
    });
    const result = await adapter.fetch(source, { days: 9999 });

    const lbh = result.events.find((e) => e.runNumber === 751);
    expect(lbh).toBeDefined();
    expect(lbh!.location).toBeFalsy();
  });

  // #2316 Oslo — the title must never be the venue. "OH3: Ommen" + LOCATION "Ommen"
  // drops the title so merge synthesizes "<Kennel> Trail".
  it("drops a title that byte-equals the location", async () => {
    const osloIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Test//EN",
      "BEGIN:VEVENT",
      "UID:run-28373",
      "DTSTART;TZID=Europe/Stockholm:20260704T143000",
      "DESCRIPTION:Hare: Altar Boy",
      "LOCATION:Ommen",
      "SUMMARY:OH3: Ommen",
      "DTSTAMP:20260201T000000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(osloIcs, { status: 200 }));

    const source = buildMockSource({
      name: "Oslo H3 iCal Feed",
      url: "https://www.oh3.no/calendar.ics",
      config: { defaultKennelTag: "oh3-no" },
    });
    const result = await adapter.fetch(source, { days: 9999 });

    const e = result.events.find((x) => x.kennelTags[0] === "oh3-no");
    expect(e).toBeDefined();
    expect(e!.location).toBe("Ommen");
    expect(e!.title).toBeUndefined();
  });
});

// Malvern H3 double-escapes its newlines (`\\n` in the raw feed), which node-ical
// decodes to a dangling backslash + newline. Fixture is a verbatim live VEVENT.
const MALVERN_ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//Malvern Hash House Harriers//Hash Calendar//EN",
  "BEGIN:VEVENT",
  "UID:mh3-hash-4783@malvernhash.co.uk",
  "DTSTART;TZID=Europe/London:20261027T190000",
  "DTEND;TZID=Europe/London:20261027T210000",
  String.raw`SUMMARY:MH3 Hash @ Viaduct\, Kidderminster`,
  String.raw`DESCRIPTION:Hare(s): I don't do hills\, Lassie\\nBirthday hash    Viaduct I`,
  " nn  Postcode DY10 1XL",
  String.raw`LOCATION:Viaduct\, Kidderminster\, DY10 1XL`,
  "URL:https://malvernhash.co.uk/hashes/4783/",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

// Cheltenham & Cotswold H3 geocodes its "TORCHLIT" placeholder LOCATION into a
// pin in mid-Wales. Fixture: two placeholder rows + one real Torchlit venue.
const C2H3_ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//C2H3//Cheltenham & Cotswold HHH//EN",
  "BEGIN:VEVENT",
  "UID:run-1@c2h3.co.uk",
  "DTSTART:20261210T190000",
  "DTEND:20261210T210000",
  "SUMMARY:Run #2854 — TORCHLIT-Joint run with GGS",
  "LOCATION:TORCHLIT-Joint run with GGS",
  "GEO:52.4907092;-3.2557682",
  String.raw`DESCRIPTION:Hare(s): Stirfry\, Pied piper\, Thong`,
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:run-2@c2h3.co.uk",
  "DTSTART:20270202T190000",
  "DTEND:20270202T210000",
  "SUMMARY:Run #2862 — TORCHLIT",
  "LOCATION:TORCHLIT",
  "GEO:52.4907092;-3.2557682",
  "DESCRIPTION:Hare(s): Condom",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:run-3@c2h3.co.uk",
  "DTSTART:20270119T190000",
  "DTEND:20270119T210000",
  String.raw`SUMMARY:Run #2861 — TORCHLIT The Gurkhas \, Gardeners Arms`,
  String.raw`LOCATION:TORCHLIT The Gurkhas \, Gardeners Arms\, Alderton\, Beckford Road\, GL20 8NL`,
  "GEO:51.99872;-2.002623",
  String.raw`DESCRIPTION:Hare(s): Magpie\, Cripplecock`,
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("ICalAdapter — dangling backslashes + locationOmitIfMatches", () => {
  let adapter: ICalAdapter;
  beforeEach(() => {
    adapter = new ICalAdapter();
    vi.restoreAllMocks();
  });

  it("strips a backslash left at the end of a line (Malvern double-escaped newlines)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(MALVERN_ICS, { status: 200 }));
    const source = buildMockSource({
      name: "Malvern H3 iCal Feed",
      url: "https://www.malvernhash.co.uk/hash-cal.ics",
      config: { defaultKennelTag: "malvern-h3", upcomingOnly: true },
    });
    const result = await adapter.fetch(source, { days: 9999 });
    expect(result.events).toHaveLength(1);
    const e = result.events[0];
    expect(e.hares).toBe("I don't do hills, Lassie");
    expect(e.description).not.toContain("\\");
    expect(e.description).toContain("Lassie\nBirthday hash");
    expect(e.startTime).toBe("19:00");
    expect(e.endTime).toBe("21:00");
    expect(e.location).toBe("Viaduct, Kidderminster, DY10 1XL");
  });

  it("drops a placeholder LOCATION and its bogus GEO pin, but keeps real venues", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(C2H3_ICS, { status: 200 }));
    const source = buildMockSource({
      name: "Cheltenham & Cotswold H3 iCal Feed",
      url: "https://c2h3.co.uk/c2h3-calendar.ics",
      config: { defaultKennelTag: "c2h3-gb", locationOmitIfMatches: ["^TORCHLIT(?:-[^,]*)?$"] },
    });
    const result = await adapter.fetch(source, { days: 9999 });
    const byRun = new Map(result.events.map((e) => [e.runNumber, e]));
    for (const run of [2854, 2862]) {
      expect(byRun.get(run)?.location).toBeNull();
      expect(byRun.get(run)?.locationUrl).toBeUndefined();
    }
    const real = byRun.get(2861);
    expect(real?.location).toBe("TORCHLIT The Gurkhas , Gardeners Arms, Alderton, Beckford Road, GL20 8NL");
    expect(real?.locationUrl).toBe("https://www.google.com/maps/search/?api=1&query=51.99872,-2.002623");
  });

  it("keeps the GEO pin when locationOmitIfMatches is not configured", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(C2H3_ICS, { status: 200 }));
    const source = buildMockSource({ config: { defaultKennelTag: "c2h3-gb" } });
    const result = await adapter.fetch(source, { days: 9999 });
    const e = result.events.find((x) => x.runNumber === 2862);
    expect(e?.location).toBe("TORCHLIT");
    expect(e?.locationUrl).toBe("https://www.google.com/maps/search/?api=1&query=52.4907092,-3.2557682");
  });
});

// Cheltenham & Cotswold H3 — verbatim live VEVENTs (2026-11-12). DESCRIPTION is a
// generated template (hares, Apple Maps link, the login-walled event URL) and
// DTEND is always DTSTART + 2h (#2890, #2891, #2892).
const C2H3_TEMPLATE_ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//C2H3//Cheltenham & Cotswold HHH//EN",
  "BEGIN:VEVENT",
  "UID:run-12519@c2h3.co.uk",
  "DTSTART:20261115T143000",
  "DTEND:20261115T163000",
  "SUMMARY:Run #2849 — Farmers Arms",
  String.raw`LOCATION:Farmers Arms\, Lower Apperley GL19 4DR`,
  String.raw`DESCRIPTION:Hare(s): Instant whip\, Herr Flash\nMap: https://maps.apple.com/?q=Farmers+Arms%2C+Lower+Apperley+GL19+4DR\nhttps://c2h3.co.uk/runs/run-2849/`,
  "URL:https://c2h3.co.uk/runs/run-2849/",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:run-12545@c2h3.co.uk",
  "DTSTART:20261118T190000",
  "DTEND:20261118T210000",
  "SUMMARY:Run #2850 — The Five Alls",
  String.raw`LOCATION:The Five Alls\, Bath Rd\, Cheltenham\, GL53 7ND`,
  String.raw`DESCRIPTION:Hare(s): Randiflora\, Horney\nTorchlit\nMap: https://maps.apple.com/?q=The+Five+Alls%2C+Bath+Rd%2C+Cheltenham%2C+GL53+7ND\nhttps://c2h3.co.uk/runs/run-2850/`,
  "URL:https://c2h3.co.uk/runs/run-2850/",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("ICalAdapter — descriptionStripPatterns, ignoreEndTime, sourceUrlOverride (C2H3)", () => {
  const C2H3_CONFIG = {
    defaultKennelTag: "c2h3-gb",
    descriptionStripPatterns: [String.raw`^Hare\(s\):`, String.raw`^Map:\s*https?://`, String.raw`^https?://c2h3\.co\.uk/\S*$`],
    ignoreEndTime: true,
    sourceUrlOverride: "https://c2h3.co.uk/upcoming-runs/",
  };
  beforeEach(() => vi.restoreAllMocks());

  it("keeps only the run notes, clears a boilerplate-only description, drops DTEND and the login link", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(C2H3_TEMPLATE_ICS, { status: 200 }));
    const result = await new ICalAdapter().fetch(buildMockSource({ config: C2H3_CONFIG }), { days: 9999 });
    const byRun = new Map(result.events.map((e) => [e.runNumber, e]));
    // Hares are still read from the full DESCRIPTION.
    expect(byRun.get(2850)?.hares).toBe("Randiflora, Horney");
    expect(byRun.get(2850)?.description).toBe("Torchlit");
    expect(byRun.get(2849)?.description).toBeNull();
    for (const e of result.events) {
      expect(e.endTime).toBeNull();
      expect(e.sourceUrl).toBe("https://c2h3.co.uk/upcoming-runs/");
    }
  });

  it("leaves description, end time and link alone without the knobs", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(C2H3_TEMPLATE_ICS, { status: 200 }));
    const result = await new ICalAdapter().fetch(buildMockSource({ config: { defaultKennelTag: "c2h3-gb" } }), { days: 9999 });
    const e = result.events.find((x) => x.runNumber === 2850);
    expect(e?.description).toContain("Map: https://maps.apple.com/");
    expect(e?.endTime).toBeDefined();
    expect(e?.endTime).not.toBeNull();
    expect(e?.sourceUrl).toBe("https://c2h3.co.uk/runs/run-2850/");
  });
});

// Jacksonville H3's Timely feed sends DESCRIPTION as HTML (avatar image,
// <h2> heading, <div>/<br> body). Shape copied from the live feed.
const TIMELY_HTML_ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//Timely//EN",
  "BEGIN:VEVENT",
  "UID:timely-1@example.com",
  "DTSTART:20261121T140000",
  "SUMMARY:JaxH3 Trail #1234",
  String.raw`DESCRIPTION:<div class='ai1ec-event-avatar alignleft timely'><img src='https://example.com/a.jpg' /></div><h2>Event Description</h2>\n<div>Hares: Snatch Shot &amp; Bambi<br>Bring a flashlight</div>`,
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("ICalAdapter — HTML DESCRIPTION (Jacksonville Timely)", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("stores the text and reads hares from it", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(TIMELY_HTML_ICS, { status: 200 }));
    const result = await new ICalAdapter().fetch(buildMockSource({ config: { defaultKennelTag: "jax-h3" } }), { days: 9999 });
    const e = result.events[0];
    expect(e.description).toBe("Event Description\n\nHares: Snatch Shot & Bambi\nBring a flashlight");
    expect(e.hares).toBe("Snatch Shot & Bambi");
  });

  it("keeps a maps URL that only appears in an <a href>", async () => {
    const ics = TIMELY_HTML_ICS.replace("Bring a flashlight", `<a href='https://maps.google.com/?q=Riverside+Park'>Map</a>`);
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(ics, { status: 200 }));
    const result = await new ICalAdapter().fetch(buildMockSource({ config: { defaultKennelTag: "jax-h3" } }), { days: 9999 });
    expect(result.events[0].locationUrl).toBe("https://maps.google.com/?q=Riverside+Park");
  });
});

// Chichester H3 (chihhh.org.uk/diary) — verbatim live VEVENTs. SUMMARY is
// "<hares / theme>  <OS grid ref> <venue>"; coords live in a maps.google.co.uk
// `?q=loc:` URL; venue-TBA runs carry a 0,0 placeholder; one special has a
// malformed DTSTART that node-ical leaves as a raw string.
const CHICHESTER_ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//Chichester HHH 2026-11-05//NONSGML v1.0//EN",
  "BEGIN:VEVENT",
  "UID:Run 1094",
  "DTSTART:20260920T110000",
  "DTEND:20260920T130000",
  "SUMMARY:Sirs Old Faithful & Bambi  SU752074 Westbourne Ems Valley Memorial Arboretum",
  "DESCRIPTION:DETAIL=https://www.chihhh.org.uk/trashRun 1094 <br>MAPS=https://dupee.xyz/maps.php?p=SU752074",
  "URL:https://maps.google.co.uk/maps?q=loc:50.861524,-0.932663",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:Run 1088",
  "DTSTART:20260621T110000",
  "DTEND:20260621T130000",
  "SUMMARY:Visit: Deepcut Hash. Hares: Yorkie & Yellow Peril  SU807378 Bordon Hogmoor Inclosure",
  "DESCRIPTION:DETAIL=https://www.chihhh.org.uk/trashRun 1088 <br>MAPS=https://dupee.xyz/maps.php?p=SU807378",
  "URL:https://maps.google.co.uk/maps?q=loc:51.111908,-0.878378",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:Run 1095",
  "DTSTART:20261004T101500",
  "DTEND:20261004T121500",
  "SUMMARY:West London Hash Visit  SU860046 Chichester_Naggs_Head",
  "DESCRIPTION:DETAIL=https://www.chihhh.org.uk/trashRun 1095 <br>MAPS=https://dupee.xyz/maps.php?p=SU860046",
  "URL:https://maps.google.co.uk/maps?q=loc:50.836706,-0.773646",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:Run 1100",
  "DTSTART:20261213T110000",
  "DTEND:20261213T130000",
  "SUMMARY:Pink Flamingo and Dr Blood (One dot trail)  TBA  see <a href=latest.php>latest</a>",
  "DESCRIPTION:DETAIL=https://www.chihhh.org.uk/trashRun 1100 <br>MAPS=https://dupee.xyz/maps.php?p=TBA",
  "URL:https://maps.google.co.uk/maps?q=loc:00.000000,-0.000000",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:Run 1081a",
  "DTSTART:20260315T110000",
  "DTEND:20260315T130000",
  "SUMMARY:IOW HHH Beer Pump & Proppy  SZ634898 IOW Nodes Point",
  "DESCRIPTION:DETAIL=https://www.chihhh.org.uk/trashRun 1081a <br>MAPS=https://dupee.xyz/maps.php?p=SZ634898",
  "URL:https://maps.google.co.uk/maps?q=loc:50.704608,-1.1025265",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:WWH3",
  "DTSTART:20250307to10T110000",
  "DTEND:20250307to10T130000",
  'SUMMARY:Caravan Weekend - see <a href="wwh3_cwe_11.pdf">Flyer</a>  SU874032 Chichester Lakeside',
  "DESCRIPTION:DETAIL=https://www.chihhh.org.uk/trashWWH3 <br>MAPS=https://dupee.xyz/maps.php?p=SU874032",
  "URL:https://maps.google.co.uk/maps?q=loc:50.822293,-0.759429",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("ICalAdapter — Chichester H3 grid-ref SUMMARY (summaryGridRefVenue)", () => {
  let adapter: ICalAdapter;
  beforeEach(() => {
    adapter = new ICalAdapter();
    vi.restoreAllMocks();
  });

  const chichesterSource = () =>
    buildMockSource({
      name: "Chichester H3 iCal Feed",
      url: "https://www.chihhh.org.uk/diary",
      config: {
        defaultKennelTag: "ch3-gb",
        upcomingOnly: true,
        runNumberPatterns: [String.raw`Run (\d+)\b`],
        summaryGridRefVenue: true,
      },
    });

  it("splits hares, venue and coords out of the SUMMARY and leaves the title for merge", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(CHICHESTER_ICS, { status: 200 }));
    const result = await adapter.fetch(chichesterSource(), { days: 9999 });
    expect(result.errors).toEqual([]);
    const e = result.events.find((x) => x.runNumber === 1094);
    expect(e).toMatchObject({
      date: "2026-09-20",
      kennelTags: ["ch3-gb"],
      hares: "Sirs Old Faithful & Bambi",
      location: "Westbourne Ems Valley Memorial Arboretum",
      locationUrl: "https://www.google.com/maps/search/?api=1&query=50.861524,-0.932663",
      description: "Sirs Old Faithful & Bambi",
    });
    // DTSTART/DTEND are floating (no TZID), so the HH:MM depends on the process TZ
    // (UTC in CI and on Vercel); only assert that a same-day end time is present.
    expect(e?.endTime).toMatch(/^\d{2}:\d{2}$/);
    expect(e?.title).toBeUndefined();
    expect(e?.sourceUrl).toBeUndefined();
  });

  it("reads an explicit Hares label and rejects theme-only preambles", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(CHICHESTER_ICS, { status: 200 }));
    const result = await adapter.fetch(chichesterSource(), { days: 9999 });
    const byRun = new Map(result.events.map((x) => [x.runNumber, x]));
    expect(byRun.get(1088)?.hares).toBe("Yorkie & Yellow Peril");
    const visit = byRun.get(1095);
    expect(visit?.hares).toBeUndefined();
    expect(visit?.description).toBe("West London Hash Visit");
    expect(visit?.location).toBe("Chichester Naggs Head");
  });

  it("rejects the 0,0 placeholder pin on venue-TBA runs and strips the HTML tail", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(CHICHESTER_ICS, { status: 200 }));
    const result = await adapter.fetch(chichesterSource(), { days: 9999 });
    const tba = result.events.find((x) => x.runNumber === 1100);
    expect(tba?.locationUrl).toBeUndefined();
    // Explicit clear, so merge wipes a venue + pin stored before the run went TBA.
    expect(tba?.location).toBeNull();
    expect(tba?.hares).toBe("Pink Flamingo and Dr Blood");
    expect(tba?.description).toBe("Pink Flamingo and Dr Blood (One dot trail)");
  });

  it("skips a malformed DTSTART without failing the scrape, and leaves '1081a' unnumbered", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(CHICHESTER_ICS, { status: 200 }));
    const result = await adapter.fetch(chichesterSource(), { days: 9999 });
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(5);
    expect(result.diagnosticContext?.skippedInvalidDate).toBe(1);
    const iow = result.events.find((x) => x.date === "2026-03-15");
    expect(iow?.runNumber).toBeUndefined();
    expect(iow?.hares).toBe("Beer Pump & Proppy"); // #2894: leading "IOW HHH" is the visit, not a hare
  });
});

describe("Chichester grid-ref helpers", () => {
  it("normalizeLocMapUrl rewrites loc: coords, rejects 0,0, passes other URLs through", () => {
    expect(normalizeLocMapUrl("https://maps.google.co.uk/maps?q=loc:50.861524,-0.932663")).toBe(
      "https://www.google.com/maps/search/?api=1&query=50.861524,-0.932663",
    );
    expect(normalizeLocMapUrl("https://maps.google.co.uk/maps?q=loc:00.000000,-0.000000")).toBeNull();
    expect(normalizeLocMapUrl("https://maps.app.goo.gl/abc")).toBe("https://maps.app.goo.gl/abc");
  });

  it("splitGridRefSummary handles grid-ref and TBA rows", () => {
    expect(splitGridRefSummary("Bika & Dead Cowboy  SU706131 Horndean - Ship & Bell")).toEqual({
      preamble: "Bika & Dead Cowboy",
      venue: "Horndean - Ship & Bell",
    });
    expect(splitGridRefSummary("Bika and ?? ON-IN at Hunston  TBA  see <a href=latest.php>latest</a>")).toEqual({
      preamble: "Bika and ?? ON-IN at Hunston",
    });
  });

  it.each([
    ["Bambi & Old Faithful - SUMMER BBQ CHEZ SPIDERS", "Bambi & Old Faithful"],
    ["Prancer and crew  (Vixen's birthday) - Clocks go forward", "Prancer and crew"],
    ["Joint H4 and CH3 run - Hare Ravinous Curls", "Ravinous Curls"],
    ["Hare: Nutcracker - Joint run with H4 & neighbours", "Nutcracker"],
    // #2894: a theme word or "??" no longer throws away the names before it.
    ["Hangover - Old Faithful and Bambi - chez Old Faithful & Pru", "Old Faithful and Bambi"],
    ["Worthy Winchester and IOW Weekend", undefined],
    ["Cock Burn & ?? Chichester Architectural Highlights trail", "Cock Burn"],
    ["Bika and ?? ON-IN at Hunston Community Club", "Bika"],
    ["Cock Burns & Linsey Hangover Hash", "Cock Burns & Linsey"],
    ["IOW HHH Beer Pump & Proppy", "Beer Pump & Proppy"],
    [
      "Olive Oyl and Sausage Lottery Christmas Hash & Seasonal Garb - around Chichester with a treasure trail!",
      "Olive Oyl and Sausage Lottery",
    ],
    ["Summer BBQ at the Pub", undefined],
    // A later " - " segment is a fallback only when it is a theme-free list.
    ["Christmas Party - Joint with H4 & neighbours", undefined],
    // #2896: the labelled hares stop at "venue".
    ["Hangover Hash Hares Not The Messiah and Bambi venue Chez Cock Burns. Awards, Raffle", "Not The Messiah and Bambi"],
    // #2895: "Hash Flash" is a hasher, not the word "hash".
    ["Hash Flash & Panda", "Hash Flash & Panda"],
    ["The Mikulas Run - Hash Flash & Amanda the Panda", "Hash Flash & Amanda the Panda"],
    [undefined, undefined],
  ])("gridRefPreambleHares(%j) → %j", (preamble, expected) => {
    expect(gridRefPreambleHares(preamble)).toBe(expected);
  });
});

describe("extractCostFromDescription — long values (#3638)", () => {
  it("keeps the first sentence of a long hash cash line", () => {
    const desc = "HASH CASH: $6 for shitty beer; $2 if you bring your own beverage. Consider bringing your own cooler if you don't want to share.\nSHIGGY METER: TBD";
    expect(extractCostFromDescription(desc)).toBe("$6 for shitty beer; $2 if you bring your own beverage.");
  });
  it("drops a long line with no short first sentence", () => {
    expect(extractCostFromDescription(`Hash Cash: ${"x".repeat(120)}`)).toBeUndefined();
  });
  it("keeps a short value as it is", () => {
    expect(extractCostFromDescription("HASH CASH: This one is on the house.")).toBe("This one is on the house.");
  });
});

describe("parseDashedTrailSummary (Bicester, #2802, #2803)", () => {
  it("takes the hare and leaves the title to merge", () => {
    expect(parseDashedTrailSummary("Trail # 2709 - Clippety Cloggs - The Rose & Crown, Charlton")).toEqual({ title: undefined, hares: "Clippety Cloggs" });
    expect(parseDashedTrailSummary("Trail # 2710 - Runner Bean - TBC")).toEqual({ title: undefined, hares: "Runner Bean" });
  });
  it("reads a themed special's title and final-segment hares", () => {
    expect(parseDashedTrailSummary("Trail # 2713 - 🎅 BH3 CHRISTMAS PARTY 🎅The Nightingale, Bicester - PP & Praying Mantis")).toEqual({
      title: "BH3 CHRISTMAS PARTY",
      hares: "PP & Praying Mantis",
    });
  });
  it("splits on a dash with no space before it (#3706)", () => {
    expect(parseDashedTrailSummary("Trail # 2716 - Mivvi- The Ben Jonson, Weston-on-The-Green")).toEqual({ title: undefined, hares: "Mivvi" });
  });
  it("skips a first segment that names the LOCATION's venue (#3706)", () => {
    const summary = "Trail # 2715 - The Bull, Launton - Smiling Oyster (Dormobile) - TBC";
    expect(parseDashedTrailSummary(summary, "The Bull Inn, Launton, OX26 5DQ, United Kingdom")?.hares).toBe("Smiling Oyster (Dormobile)");
    expect(parseDashedTrailSummary("Trail # 2714 - Richard D'Turd - The Masons Arms, North Leigh", "The Masons Arms, 5 Park Road, Witney")?.hares).toBe("Richard D'Turd");
    expect(parseDashedTrailSummary("Trail # 2717 - Unrequited - TBC", "tbc")?.hares).toBe("Unrequited");
  });
  it("treats a TBC hare as none", () => {
    expect(parseDashedTrailSummary("Trail # 2720 - TBC - TBC")?.hares).toBeUndefined();
  });
  it("ignores other shapes", () => {
    expect(parseDashedTrailSummary('Trail # 2707 & Trail # 2708 - "AWAY WEEKEND DEVON CLIFFS"')).toBeNull();
  });
});

// ── Seed hare patterns for #2941 (Charm City) and #3028 (Perth) ──

describe("seed hare patterns: Charm City emoji labels (#2941) and Perth title themes (#3028)", () => {
  const seedConfig = (name: string) => {
    const source = SOURCES.find((s) => s.name === name && s.type === "ICAL_FEED");
    if (!source?.config) throw new Error(`${name} seed config missing`);
    return source.config as { harePatterns: string[]; locationPatterns: string[]; titleHarePattern: string };
  };

  it("reads Charm City's hares and venue after an emoji label", () => {
    const { harePatterns, locationPatterns } = seedConfig("Charm City H3 iCal Feed");
    const description = "📍 WHERE: Druid Hill Park\n⏰ WHEN: Friday 7pm\n🐇 HARES: I Kock A Lot, Adidas, and Screaming Pussy\n🏃 RUNNERS: 4ish";
    expect(extractHaresFromDescription(description, harePatterns)).toBe("I Kock A Lot, Adidas, and Screaming Pussy");
    expect(extractLocationFromDescription(description, compilePatterns(locationPatterns))).toBe("Druid Hill Park");
  });

  it.each([
    // #347: the label takes a dash.
    ["Be prepared to blend in.\nHares – Dickoupage, 80 Lays, and Gerbil.\nTime 7pm.", "Dickoupage, 80 Lays, and Gerbil."],
    // #349: lost line breaks run the label into its neighbours; the names stop at "Theme:".
    ["Time: 130 start, 200 on outHares: haystack, snatch, ms nuttersworth, muffin manTheme: pod people\nPrelube: guilford",
      "haystack, snatch, ms nuttersworth, muffin man"],
    // Without a following "Theme:", the names run to the end of the line.
    ["Time: 2pm on outHares: haystack, snatch\nStart: Penn Station", "haystack, snatch"],
  ])("reads Charm City's hares from %j (#3324)", (description, hares) => {
    expect(extractHaresFromDescription(description, seedConfig("Charm City H3 iCal Feed").harePatterns)).toBe(hares);
  });

  it("doesn't read a hares mention inside prose as Charm City's hares", () => {
    const description = "Be prepared to blend in, or you may be punished by the hares.\nBring ID and $10.";
    expect(extractHaresFromDescription(description, seedConfig("Charm City H3 iCal Feed").harePatterns)).toBeUndefined();
  });

  it.each([
    ["Run 2950 - Horse and Pitt : 4 seasons summer run with WCH3", "Horse and Pitt"],
    ["Run 2950 – Horse and Pitt : 4 seasons summer run with WCH3", "Horse and Pitt"],
    ["Run 2954 - Ringburner", "Ringburner"],
    ["Run 2957- Chunda @ The Pub", "Chunda"],
  ])("Perth's title pattern reads the hares from %j", (title, hares) => {
    const re = new RegExp(seedConfig("Perth H3 Hareline").titleHarePattern, "i");
    expect(re.exec(title)?.[1]).toBe(hares);
  });
});

// Dayton H3 HashStats feed: a labelled "Shiggy:" line per run (#2949). The
// values are copied from live runs #1682-#1686.
describe("ICalAdapter — shiggyFromDescription (Dayton H3, #2949)", () => {
  const SHIGGY_ROWS: [string, number | null | undefined][] = [
    ["Shiggy: 2 - Lite adventure (lots of pavement with a smidgen of shiggy)", 2],
    ["Shiggy: 3 - Shiggylicious (mostly shiggy, you might get cuts or bruises)", 3],
    ["Shiggy: 1.69-2.69 - Mostly pavement may go into areas slightly off sidewalk", null],
    ["Shiggy: .69 to possible 2.69", null],
    ["Shiggy: We won't know until we discover where the hare is taking us.", null],
    ["Shiggy: 2 - 3", null],
    ["Shiggy: 2 -  3", null],
    ["Shiggy: 2-3", null],
    ["Shiggy: 2- Lite adventure", 2],
    ["Shiggy: 3 -Shiggylicious", 3],
    ["Shiggy: 7", null],
    ["Shiggy: 4", 4],
    [String.raw`Shiggy Scale:\n1 - Pavement only`, undefined],
    ["Cost: $8", undefined],
  ];
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//hashstats//events//EN",
    ...SHIGGY_ROWS.flatMap(([line], i) => [
      "BEGIN:VEVENT",
      `UID:shiggy-${i}@hashstats.org`,
      "DTSTART:20261121T190000Z",
      `SUMMARY:Dayton H3 #${1700 + i} - Trail`,
      String.raw`DESCRIPTION:Hare: Test Hare\n` + line,
      "END:VEVENT",
    ]),
    "END:VCALENDAR",
  ].join("\r\n");

  const fetchDifficulty = async (config: Record<string, string | boolean>) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(ics, { status: 200 }));
    const result = await new ICalAdapter().fetch(buildMockSource({ config }), { days: 9999 });
    return new Map(result.events.map((e) => [e.runNumber, e.difficulty]));
  };

  beforeEach(() => vi.restoreAllMocks());

  it("reads a whole 1-5 level, clears other values, and ignores a missing label", async () => {
    const byRun = await fetchDifficulty({ defaultKennelTag: "dh3-oh", shiggyFromDescription: true });
    expect(SHIGGY_ROWS.map((_, i) => byRun.get(1700 + i))).toEqual(SHIGGY_ROWS.map(([, level]) => level));
  });

  it("emits no difficulty without the knob", async () => {
    const byRun = await fetchDifficulty({ defaultKennelTag: "dh3-oh" });
    expect([...byRun.values()].every((v) => v === undefined)).toBe(true);
  });
});

// Phoenix H3 (#3181), Charm City H3 (#3325) and Reading H3 (#3437) shapes from
// the live feeds (10 Dec 2026).
const FEED_DEFECTS_ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//test//EN",
  "BEGIN:VEVENT",
  "UID:lbh-773",
  "DTSTART:20261207T183000Z",
  "DTEND:20261207T213000Z",
  "SUMMARY:LBH #773 - Hares needed!",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:cch3-350",
  "DTSTART:20261113T190000Z",
  "DTEND:20261113T190000Z",
  "SUMMARY:CCH3 # 350~ Friday the 13th",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:rh3-1219",
  "DTSTART:20261212T140000Z",
  "DTEND:20261212T170000Z",
  "SUMMARY:RH3: #1219: Santa F*cks the Hash",
  String.raw`DESCRIPTION:On-on: 2pm\, Tobias Frogg\, aka Frog Barn\, lower lot\nHares: Santa`,
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

describe("ICalAdapter — trailing CTA titles, zero-length DTEND, time before an On-On venue", () => {
  beforeEach(() => vi.restoreAllMocks());

  const fetchAll = async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(FEED_DEFECTS_ICS, { status: 200 }));
    const result = await new ICalAdapter().fetch(buildMockSource({ config: { defaultKennelTag: "x" } }), { days: 9999 });
    return new Map(result.events.map((e) => [e.date, e]));
  };

  it("keeps a title without its trailing CTA (#3181)", async () => {
    expect((await fetchAll()).get("2026-12-07")?.title).toBe("LBH #773");
  });

  it("clears an end time equal to the start time, keeps a real one (#3325)", async () => {
    const byDate = await fetchAll();
    expect(byDate.get("2026-11-13")).toMatchObject({ startTime: "19:00", endTime: null });
    expect(byDate.get("2026-12-12")?.endTime).toBe("17:00");
  });

  it("drops a leading time and comma from an On-On venue (#3437)", async () => {
    expect((await fetchAll()).get("2026-12-12")?.location).toBe("Tobias Frogg, aka Frog Barn, lower lot");
  });
});

describe("extractOnOnVenueFromDescription — comma after the time (#3437)", () => {
  it("drops '2pm,' but keeps a comma that follows a venue word", () => {
    expect(extractOnOnVenueFromDescription("On-on: 2pm, Tobias Frogg, lower lot")).toBe("Tobias Frogg, lower lot");
    expect(extractOnOnVenueFromDescription("On-on: Frog Barn, lower lot")).toBe("Frog Barn, lower lot");
  });
});

describe("ICalAdapter — readRunPages (Stockholm, #3952)", () => {
  const event = (id: number, date: string, description = "") => `BEGIN:VEVENT
UID:run-${id}
DTSTART;TZID=Europe/Stockholm:${date}T130000
SUMMARY:SAH3 #${id}
${description}URL;VALUE=URI:https://www.hash.se/runs/${id}
END:VEVENT`;
  const ICS = ["BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:x",
    event(1, "20261201"), event(2, "20270102", "DESCRIPTION:Hare: Laid Bird\n"), event(3, "20270130", "DESCRIPTION:Hare: B\n"), event(4, "20270213"),
    "END:VCALENDAR"].join("\n");
  const PAGE = `<div class="run_title">SAH3 Run #2</div><table>
    <tr><th><label for="run_day_date">When</label></th><td>Saturday</td></tr>
    <tr><th><label for="run_cost">Cost</label>:</th><td>40 kr</td></tr></table>
    <div class="run_label"><label for="run_comment">Comment</label>:</div>
    <div class="run_content"><p>Hash will start <b>11:11</b></p></div>`;
  const NO_COST = `<div class="run_title">SAH3 Run #4</div>`;

  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it("adds cost and comment to every row and holds back the text of one it can't read", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-29T12:00:00Z"));
    const pages: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.includes("/runs/")) return new Response(ICS, { status: 200 });
      pages.push(url.slice(-1));
      if (url.endsWith("/3")) return new Response("down", { status: 500 });
      return new Response(url.endsWith("/2") ? PAGE : NO_COST, { status: 200 });
    });
    const source = {
      id: "s", name: "Stockholm HHH iCal Feed", url: "https://www.hash.se/calendar.ics", type: "ICAL_FEED", scrapeDays: 365,
      config: { kennelPatterns: [["^SAH3", "sah3-se"]], strictKennelRouting: true, readRunPages: true },
    } as unknown as Source;
    const result = await new ICalAdapter().fetch(source, { days: 365 });
    const run = (n: number) => result.events.find((e) => e.runNumber === n)!;

    expect(pages.toSorted()).toEqual(["1", "2", "3", "4"]); // the past run too, or its Comment would be lost
    expect(run(2)).toMatchObject({ cost: "40 kr", description: "Hare: Laid Bird\n\nComment: Hash will start 11:11" });
    expect(run(3).description).toBeUndefined();
    expect(run(3).cost).toBeUndefined();
    expect(run(4)).toMatchObject({ cost: null, description: null });
    expect(result.errors).toEqual([]);
    expect(result.diagnosticContext).toMatchObject({ enrichmentEnriched: 3, enrichmentFailures: 1 });
  });
});
