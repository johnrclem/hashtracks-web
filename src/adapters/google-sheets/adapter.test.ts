import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Source } from "@/generated/prisma/client";
import { parseDate, inferStartTime, parseCSV, buildEventFromSheetRow, parseSheetStartTimeCell, GoogleSheetsAdapter, normalizeGroupFilter, tokenizeGroupCell, cellMatchesFilter, extractEventLabelFromCell, dropRepeatedRunNumbers, resolveYearlessDates } from "./adapter";
import type { GoogleSheetsConfig } from "./adapter";
import type { RawEventData } from "../types";

// Mock safeFetch
vi.mock("@/adapters/safe-fetch", () => ({
  safeFetch: vi.fn(),
}));

const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

// ── parseDate ──

describe("parseDate", () => {
  it("reads D/M/YYYY day-first when opts.dayFirst is set (#2591 Newcastle)", () => {
    expect(parseDate("04/01/2026", undefined, { dayFirst: true })).toBe("2026-01-04");
    expect(parseDate("30/12/2026", undefined, { dayFirst: true })).toBe("2026-12-30");
    expect(parseDate("04/01/2026")).toBe("2026-04-01"); // default stays month-first
    expect(parseDate("2026-03-29", undefined, { dayFirst: true })).toBe("2026-03-29"); // ISO unaffected
  });

  it("does not read a range of days with no year as a date", () => {
    expect(parseDate("6/23 - 25")).toBeNull();
    expect(parseDate("6/23/25")).toBe("2025-06-23");
    expect(parseDate("6-23-25")).toBe("2025-06-23");
  });

  it("reads dotted D.M.YYYY with an optional trailing dot when dayFirst (Zagreb H4)", () => {
    expect(parseDate("2.1.2026", undefined, { dayFirst: true })).toBe("2026-01-02");
    expect(parseDate("19.12.2026", undefined, { dayFirst: true })).toBe("2026-12-19");
    expect(parseDate("11.10.2025.", undefined, { dayFirst: true })).toBe("2025-10-11");
    expect(parseDate("11.11.17", undefined, { dayFirst: true })).toBe("2017-11-11"); // 2-digit year
    expect(parseDate("31.2.2026", undefined, { dayFirst: true })).toBeNull(); // invalid day
    expect(parseDate("2.1.", undefined, { dayFirst: true })).toBeNull(); // year missing
  });

  it("keeps dotted dates unsupported without dayFirst (month-first sheets unchanged)", () => {
    expect(parseDate("2.1.2026")).toBeNull();
    expect(parseDate("11.10.2025.")).toBeNull();
  });

  it("parses weekday-prefixed YY-MM-DD (Summit 2026-2027 tab, #2333)", () => {
    expect(parseDate("Mon 26-06-22")).toBe("2026-06-22");
    expect(parseDate("Sat 26-06-27")).toBe("2026-06-27");
    expect(parseDate("Fri 27-01-01")).toBe("2027-01-01");
  });

  it("uses the weekday prefix to disambiguate two-digit triples", () => {
    // 06-22-26 is not a valid YY-MM-DD; M-D-YY 2026-06-22 is a Monday.
    expect(parseDate("Mon 06-22-26")).toBe("2026-06-22");
    // Weekday that matches no interpretation → rejected, not guessed.
    expect(parseDate("Tue 26-06-22")).toBeNull();
  });

  it("parses M-D-YY with hyphens", () => {
    expect(parseDate("6-15-25")).toBe("2025-06-15");
  });

  it("parses M/D/YYYY with slashes", () => {
    expect(parseDate("7/1/2024")).toBe("2024-07-01");
  });

  it("parses M/DD/YY with slashes", () => {
    expect(parseDate("6/13/22")).toBe("2022-06-13");
  });

  it("handles 2-digit year boundary: 49 → 2049", () => {
    expect(parseDate("1/1/49")).toBe("2049-01-01");
  });

  it("handles 2-digit year boundary: 50 → 1950", () => {
    expect(parseDate("1/1/50")).toBe("1950-01-01");
  });

  it("returns null for empty string", () => {
    expect(parseDate("")).toBeNull();
  });

  it("returns null for invalid input", () => {
    expect(parseDate("abc")).toBeNull();
  });

  it("returns null for month > 12", () => {
    expect(parseDate("13/1/25")).toBeNull();
  });

  it("returns null for day > 31", () => {
    expect(parseDate("1/32/25")).toBeNull();
  });

  it("pads single-digit month and day", () => {
    expect(parseDate("1/5/25")).toBe("2025-01-05");
  });

  it("parses YYYY-MM-DD (ISO 8601)", () => {
    expect(parseDate("2026-03-29")).toBe("2026-03-29");
  });

  it("parses YYYY/MM/DD", () => {
    expect(parseDate("2026/03/07")).toBe("2026-03-07");
  });

  it("strips day-name suffix: YYYY/MM/DD (DayName)", () => {
    expect(parseDate("2026/03/07 (Sat)")).toBe("2026-03-07");
  });

  it("strips day-name suffix for leap year date", () => {
    expect(parseDate("2028/02/29 (Tue)")).toBe("2028-02-29");
  });

  it("returns null for impossible date Feb 30", () => {
    expect(parseDate("2/30/26")).toBeNull();
  });

  it("returns null for impossible date Apr 31", () => {
    expect(parseDate("4/31/26")).toBeNull();
  });

  it("accepts valid leap day Feb 29 2028", () => {
    expect(parseDate("2/29/28")).toBe("2028-02-29");
  });

  it("returns null for non-leap Feb 29", () => {
    expect(parseDate("2/29/26")).toBeNull();
  });

  it("parses D-Mon-YY format (Munich hareline)", () => {
    expect(parseDate("3-Jan-26")).toBe("2026-01-03");
  });

  it("parses DD-Mon-YY format", () => {
    expect(parseDate("20-Dec-25")).toBe("2025-12-20");
  });

  it("parses DD-Mon-YYYY format", () => {
    expect(parseDate("15-Mar-2026")).toBe("2026-03-15");
  });

  it("returns null for invalid D-Mon-YY", () => {
    expect(parseDate("32-Jan-26")).toBeNull();
  });

  // ── "Day-name DD MonthName" (no year) — RS2H3 format ──

  describe("Day-name DD MonthName (no year)", () => {
    // Each row: [today (Y, M-0idx, D), input, expected]. `null` expected = parse failure.
    type Case = readonly [Date, string, string | null];
    const cases: Record<string, Case> = {
      "Thu 7 May → current year": [new Date(Date.UTC(2026, 4, 1)), "Thu 7 May", "2026-05-07"],
      "Mon 14 Sep → end of year, no rollover": [new Date(Date.UTC(2026, 4, 1)), "Mon 14 Sep", "2026-09-14"],
      "Mon 14 Sep → rolls forward when month past": [new Date(Date.UTC(2026, 11, 15)), "Mon 14 Sep", "2027-09-14"],
      "Thu 25 Dec on Jan 1 → previous year (grace)": [new Date(Date.UTC(2026, 0, 1)), "Thu 25 Dec", "2025-12-25"],
      "Mon 25 Dec on Feb 1 → current year (past grace)": [new Date(Date.UTC(2026, 1, 1)), "Mon 25 Dec", "2026-12-25"],
      "Thu 7 May on May 15 → keep current year (in grace)": [new Date(Date.UTC(2026, 4, 15)), "Thu 7 May", "2026-05-07"],
      "trailing whitespace 'Thu 7 May '": [new Date(Date.UTC(2026, 4, 1)), "Thu 7 May ", "2026-05-07"],
      "full month name 'Tuesday 14 September'": [new Date(Date.UTC(2026, 4, 1)), "Tuesday 14 September", "2026-09-14"],
      "impossible day 'Thu 32 May'": [new Date(Date.UTC(2026, 4, 1)), "Thu 32 May", null],
      "unknown month 'Thu 7 Xyz'": [new Date(Date.UTC(2026, 4, 1)), "Thu 7 Xyz", null],
    };

    it.each(Object.entries(cases))("%s", (_label, [today, input, expected]) => {
      expect(parseDate(input, today)).toBe(expected);
    });
  });

  // ── "Mon-DD" (no year) — Hibiscus H3 format ──

  describe("Mon-DD (no year)", () => {
    type Case = readonly [Date, string, string | null];
    const cases: Record<string, Case> = {
      "May-18 on May 15 → current year (in grace)": [new Date(Date.UTC(2026, 4, 15)), "May-18", "2026-05-18"],
      "Dec-5 on Jan 1 → previous year (grace)": [new Date(Date.UTC(2026, 0, 1)), "Dec-5", "2025-12-05"],
      "Jan-5 on Dec 15 → next year (rolls forward)": [new Date(Date.UTC(2026, 11, 15)), "Jan-5", "2027-01-05"],
      "May-1 on May 15 → current year": [new Date(Date.UTC(2026, 4, 15)), "May-1", "2026-05-01"],
      "Jun-30 → current year": [new Date(Date.UTC(2026, 4, 15)), "Jun-30", "2026-06-30"],
      "unknown month 'Xyz-5'": [new Date(Date.UTC(2026, 4, 15)), "Xyz-5", null],
      "impossible day 'Feb-30'": [new Date(Date.UTC(2026, 4, 15)), "Feb-30", null],
    };

    it.each(Object.entries(cases))("%s", (_label, [today, input, expected]) => {
      expect(parseDate(input, today)).toBe(expected);
    });
  });
});

// ── inferStartTime ──

describe("inferStartTime", () => {
  const rules = {
    byDayOfWeek: { Mon: "19:00", Sat: "15:00" },
    default: "14:00",
  };

  it("returns time for matching day of week", () => {
    // 2026-02-16 is a Monday
    expect(inferStartTime("2026-02-16", rules)).toBe("19:00");
  });

  it("returns time for Saturday", () => {
    // 2026-02-14 is a Saturday
    expect(inferStartTime("2026-02-14", rules)).toBe("15:00");
  });

  it("returns default for unmatched day", () => {
    // 2026-02-15 is a Sunday
    expect(inferStartTime("2026-02-15", rules)).toBe("14:00");
  });

  it("returns undefined when no rules", () => {
    expect(inferStartTime("2026-02-14")).toBeUndefined();
  });
});

// ── parseCSV ──

describe("parseCSV", () => {
  it("parses simple unquoted fields", () => {
    expect(parseCSV("a,b,c\n1,2,3")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  it("handles quoted fields with commas", () => {
    expect(parseCSV('"a,b",c,d')).toEqual([["a,b", "c", "d"]]);
  });

  it("handles escaped double-quotes inside quotes", () => {
    expect(parseCSV('"He said ""hello""",b')).toEqual([['He said "hello"', "b"]]);
  });

  it("handles CRLF line endings", () => {
    expect(parseCSV("a,b\r\nc,d")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("handles LF-only line endings", () => {
    expect(parseCSV("a,b\nc,d")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("filters empty rows", () => {
    expect(parseCSV("a,b\n\nc,d")).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("handles trailing comma", () => {
    expect(parseCSV("a,b,")).toEqual([["a", "b"]]);
  });

  it("returns empty array for empty input", () => {
    expect(parseCSV("")).toEqual([]);
  });

  it("handles unquoted empty fields", () => {
    expect(parseCSV("a,,c")).toEqual([["a", "", "c"]]);
  });
});

// ── buildEventFromSheetRow (placeholder stripping + defaultTitle) ──
// Note: PLACEHOLDER_PATTERN tests moved to src/adapters/utils.test.ts (isPlaceholder/stripPlaceholder)

describe("Fort Collins columns: trail type, hash cash, theme (#3762, #3779)", () => {
  // 2026 tab: Date | Trail Number | Hare(s) | Co-Hare Needed | Location | Trail Type | Special Event? | Terrain | Hash Cash | Special Notes
  const config = {
    sheetId: "fch3",
    columns: { date: 0, runNumber: 1, title: 1, hares: 2, location: 4, description: 9, trailType: 5, theme: 6, cost: 8 },
    kennelTagRules: { default: "fch3-co" },
  } as GoogleSheetsConfig;
  const build = (row: string[]) => buildEventFromSheetRow(row, config, "https://example.com", "2026-10-31")!;

  it("reads the 10/31 row: theme as title, trail type, no hash cash", () => {
    const ev = build(["10/31/26", "314", "CP", "", "Centerra-Loveland", "A-B", "Halloween ", "", "", "Costumes!"]);
    expect(ev).toMatchObject({ runNumber: 314, title: "Halloween", trailType: "A-B", cost: null });
  });

  it.each([
    ["no.", "A-A prime ", "7", "A-A prime", "$7"],
    ["no, god no. ", "Expect shots", "$7", null, "$7"],
    ["Yes.", "611 South Loomis", "", null, null],
    ["no", "A-Aish", "5 is fine", "A-Aish", null],
    ["nope", "A-A", "put 5 on it", "A-A", null],
  ])("ignores the yes/no answer %j", (theme, type, cash, trailType, cost) => {
    const ev = build(["5/16/26", "308", "Squeeze", "", "Laporte", type, theme, "", cash, ""]);
    expect(ev.title).toBeUndefined();
    expect(ev.trailType).toBe(trailType);
    expect(ev.cost).toBe(cost);
  });

  it("keeps a named row's own title over its theme", () => {
    expect(build(["6/13/26", "Float day", "Consolation prize", "", "Windsor", "float", "Annual unofficial hash float", "", "", ""]).title).toBe("Float day");
  });

  it("leaves the keys out when the columns are not configured", () => {
    const ev = buildEventFromSheetRow(["10/31/26", "314", "CP"], { ...config, columns: { date: 0, runNumber: 1, hares: 2 } }, "u", "2026-10-31")!;
    expect("trailType" in ev).toBe(false);
    expect("cost" in ev).toBe(false);
  });
});

describe("dropRepeatedRunNumbers (#3035)", () => {
  it("clears a run number an earlier-dated row of the same kennel already has", () => {
    const ev = (date: string, runNumber: number, kennel = "zh4") => ({ date, runNumber, kennelTags: [kennel] }) as RawEventData;
    const events = [ev("2027-01-02", 2512), ev("2026-09-19", 2512), ev("2027-01-16", 2513), ev("2026-10-03", 2513), ev("2026-12-19", 2519), ev("2027-01-02", 2512, "other")];
    dropRepeatedRunNumbers(events);
    expect(events.map((e) => e.runNumber)).toEqual([undefined, 2512, undefined, 2513, 2519, 2512]);
  });
});

describe("buildEventFromSheetRow GPS label (#3950)", () => {
  const config = { sheetId: "x", columns: { date: 0, location: 1, hares: 2 }, kennelTagRules: { default: "summit" } };
  const at = (cell: string) =>
    buildEventFromSheetRow(["2026-12-23", cell], config, "https://example.com", "2026-12-23")!.location;

  it.each([
    ["Inman Park, 299 Leupp Lane, Somerset, NJ 08873 GPS: 40.500000, -74.500000", "Inman Park, 299 Leupp Lane, Somerset, NJ 08873 40.500000, -74.500000"],
    ["Millburn Train Station\nGPS:  40.725825, -74.302621", "Millburn Train Station\n40.725825, -74.302621"],
    ["Johnson Park, Piscataway GPS 40.505746, -74.444379", "Johnson Park, Piscataway 40.505746, -74.444379"],
  ])("drops the label and leaves the coordinates for the pipeline: %j", (cell, expected) => {
    expect(at(cell)).toBe(expected);
  });

  it("keeps GPS text that labels no coordinate pair", () => {
    expect(at("GPS Adventure Park, Lot 3")).toBe("GPS Adventure Park, Lot 3");
  });
});

describe("buildEventFromSheetRow", () => {
  const baseConfig = {
    sheetId: "test",
    columns: { runNumber: 0, date: 1, hares: 2, location: 3, title: 4 },
    kennelTagRules: { default: "W3H3" },
  };

  it("strips TBD title to undefined", () => {
    const row = ["100", "3/11/26", "Alice", "Some Park", "TBD"];
    const event = buildEventFromSheetRow(row, baseConfig, "https://example.com", "2026-03-11");
    expect(event).not.toBeNull();
    expect(event!.title).toBeUndefined();
  });

  it("strips TBD hares and location to null (configured cols → explicit clear, #2237)", () => {
    const row = ["100", "3/11/26", "tbd", "TBA", "Real Title"];
    const event = buildEventFromSheetRow(row, baseConfig, "https://example.com", "2026-03-11");
    expect(event).not.toBeNull();
    // #2237: a blank/placeholder cell in a CONFIGURED column emits `null`
    // (explicit clear) so the merge pipeline scrubs a stale value rather than
    // preserving it. (`undefined` is reserved for unconfigured columns.)
    expect(event!.hares).toBeNull();
    expect(event!.location).toBeNull();
    expect(event!.title).toBe("Real Title");
  });

  it("emits null for a blank configured description column (#2237)", () => {
    // Sek Kong #2501 scenario: a present row whose Hares/Location/Notes cells
    // are blank must clear those fields, not inherit the neighbouring row's.
    const config = {
      sheetId: "sekkong",
      columns: { runNumber: 0, date: 2, hares: 3, location: 4, description: 5 },
      kennelTagRules: { default: "sekkong-h3" },
    } as GoogleSheetsConfig;
    const row = ["2501", "Sun.", "20-Dec-2026", "", "", ""];
    const event = buildEventFromSheetRow(row, config, "https://example.com", "2026-12-20")!;
    expect(event.runNumber).toBe(2501);
    expect(event.hares).toBeNull();
    expect(event.location).toBeNull();
    expect(event.description).toBeNull();
  });

  it("emits runNumber: undefined when columns.runNumber is not configured (Hibiscus pattern)", () => {
    // Hibiscus's sheet has a sequential row counter (1, 2, 3, ...) in col 0
    // that shifts when the kennel adds/removes rows above. Feeding that
    // into runNumber would re-fingerprint events on every sheet edit, so
    // we omit the column entirely and rely on the date column to gate
    // row validity (already filtered upstream by processRows).
    const config = {
      sheetId: "test",
      columns: { date: 1, location: 2, hares: 3 },
      kennelTagRules: { default: "hibiscus-h3" },
    };
    const row = ["1", "May-18", "The Mercant, Albany", "Nature&Teddy"];
    const event = buildEventFromSheetRow(row, config, "https://example.com", "2026-05-18");
    expect(event).not.toBeNull();
    expect(event!.runNumber).toBeUndefined();
    expect(event!.kennelTags).toEqual(["hibiscus-h3"]);
    expect(event!.hares).toBe("Nature&Teddy");
    expect(event!.location).toBe("The Mercant, Albany");
  });

  it("#1625 falls through to default kennelTag when columns.runNumber is configured but cell is empty", () => {
    // PR #1695 landed the resolver-level fix (adapter.ts:509-522). This locks
    // it in as a direct unit test so a future regression of the empty-#-cell
    // branch surfaces here instead of silently dropping rows like the
    // MASS H3 5th-Birthday (#1639) and MFMH3 12-of-13 unnumbered rows (#1657)
    // it originally affected.
    const config = {
      sheetId: "munich",
      columns: { runNumber: 0, date: 1, hares: 2, location: 3, title: 4 },
      kennelTagRules: { default: "mh3-de" },
    };
    // Empty runNumber cell; everything else valid.
    const row = ["", "3/11/26", "Alice", "Some Park", "5th Birthday"];
    const event = buildEventFromSheetRow(row, config, "https://example.com", "2026-03-11");
    expect(event).not.toBeNull();
    expect(event!.kennelTags).toEqual(["mh3-de"]);
    expect(event!.runNumber).toBeUndefined();
    expect(event!.title).toBe("5th Birthday");
  });

  it("#1625 falls through to default kennelTag when columns.runNumber cell is non-numeric", () => {
    // Same relaxation: a non-numeric cell ("TBD", whitespace) is treated as
    // "no run number known" rather than "this row doesn't belong to us".
    const config = {
      sheetId: "munich",
      columns: { runNumber: 0, date: 1, hares: 2, location: 3, title: 4 },
      kennelTagRules: { default: "mh3-de" },
    };
    const row = ["TBD", "3/11/26", "Alice", "Some Park", "Pink Moon"];
    const event = buildEventFromSheetRow(row, config, "https://example.com", "2026-03-11");
    expect(event).not.toBeNull();
    expect(event!.kennelTags).toEqual(["mh3-de"]);
    expect(event!.runNumber).toBeUndefined();
  });

  it("requireRunNumber: drops a blank-run# row instead of the #1625 default fallthrough (Mickleover winter socials)", () => {
    // Opt-in flag for sheets that mix numbered trails with un-numbered
    // social/pub-meet rows — the numbered-runs-only kennel wants those
    // dropped, not ingested as blank events (contrast the #1625 tests above,
    // whose sheets legitimately mix numbered and unnumbered rows).
    const config = {
      sheetId: "mickleover",
      columns: { runNumber: 0, date: 1, hares: 2, location: 3 },
      kennelTagRules: { default: "mickleover-h3" },
      requireRunNumber: true,
    };
    const row = ["", "12-Jan-26", "", "The Malt Shovel", ""];
    const event = buildEventFromSheetRow(row, config, "https://example.com", "2026-01-12");
    expect(event).toBeNull();
  });

  it("requireRunNumber: still keeps a numbered row", () => {
    const config = {
      sheetId: "mickleover",
      columns: { runNumber: 0, date: 1, hares: 2, location: 3 },
      kennelTagRules: { default: "mickleover-h3" },
      requireRunNumber: true,
    };
    const row = ["362", "10-Aug-26", "Captain Oats", "White Lion Inn"];
    const event = buildEventFromSheetRow(row, config, "https://example.com", "2026-08-10");
    expect(event).not.toBeNull();
    expect(event!.runNumber).toBe(362);
    expect(event!.kennelTags).toEqual(["mickleover-h3"]);
  });

  it("requireRunNumber: drops a specialRunMap-matched row with a blank run# cell too", () => {
    // The specialRunMap branch resolves and returns before the general
    // fallthrough check — without its own requireRunNumber guard, a mapped
    // special-run row (e.g. an anniversary/social label) with no run number
    // would slip through as runNumber: undefined even with the flag set.
    const config = {
      sheetId: "mickleover",
      columns: { runNumber: 0, date: 1, hares: 2, location: 3, specialRun: 4 },
      kennelTagRules: { default: "mickleover-h3", specialRunMap: { "social": "mickleover-h3" } },
      requireRunNumber: true,
    };
    const row = ["", "12-Jan-26", "", "The Malt Shovel", "social"];
    const event = buildEventFromSheetRow(row, config, "https://example.com", "2026-01-12");
    expect(event).toBeNull();
  });

  it("drops all-lowercase single-token city shorthands like 'sheperdstown' (#893)", () => {
    // W3H3 sheet row 17 (run #359) has "sheperdstown" in column D — a typo'd
    // city name used as a venue placeholder. Without this fix the geocoder
    // appends the resolved city → "sheperdstown, Shepherdstown, WV" double-render.
    const row = ["359", "3/11/26", "Alice", "sheperdstown", "Trail Title"];
    const event = buildEventFromSheetRow(row, baseConfig, "https://example.com", "2026-03-11");
    expect(event).not.toBeNull();
    expect(event!.location).toBeUndefined();
    // locationUrl is gated on location, so it also drops.
    expect(event!.locationUrl).toBeUndefined();
  });

  it("omits location/locationUrl when columns.location is unconfigured (NSWHHH forward sheet)", () => {
    // Some forward-schedule harelines list only date + run # + hare; the venue
    // lives on a sibling source. columns.location is optional — leave it unset
    // and location/locationStreet/locationUrl all drop without crashing.
    const config = {
      sheetId: "nswhhh",
      columns: { date: 0, runNumber: 1, hares: 2 },
      kennelTagRules: { default: "nswhhh" },
    };
    const row = ["1-Jun-2026", "1065", "Lost Jewels"];
    const event = buildEventFromSheetRow(row, config, "https://example.com", "2026-06-01");
    expect(event).not.toBeNull();
    expect(event!.runNumber).toBe(1065);
    expect(event!.hares).toBe("Lost Jewels");
    expect(event!.location).toBeUndefined();
    expect(event!.locationStreet).toBeUndefined();
    expect(event!.locationUrl).toBeUndefined();
  });

  // #1973 NSWHHH: opt-in runHareTitle synthesizes "Run #<N> w/ <hares>" from
  // the data we already capture, instead of merge.ts's bare "… Trail #N".
  describe("runHareTitle (#1973)", () => {
    const config = {
      sheetId: "nswhhh",
      columns: { date: 0, runNumber: 1, hares: 2 },
      kennelTagRules: { default: "nswhhh" },
      runHareTitle: true,
    };

    it("builds 'Run #<N> w/ <hare>' when hares present", () => {
      const row = ["1-Jun-2026", "1066", "He'll Do"];
      const event = buildEventFromSheetRow(row, config, "https://example.com", "2026-06-01");
      expect(event!.title).toBe("Run #1066 w/ He'll Do");
    });

    it("falls back to 'Run #<N>' when the hare cell is empty", () => {
      const row = ["1-Jun-2026", "933", ""];
      const event = buildEventFromSheetRow(row, config, "https://example.com", "2026-06-01");
      expect(event!.title).toBe("Run #933");
    });

    it("leaves title undefined (merge synthesizes default) when there's no run number", () => {
      const noRunConfig = {
        sheetId: "nswhhh",
        columns: { date: 0, hares: 2 },
        kennelTagRules: { default: "nswhhh" },
        runHareTitle: true,
      };
      const row = ["1-Jun-2026", "", "He'll Do"];
      const event = buildEventFromSheetRow(row, noRunConfig, "https://example.com", "2026-06-01");
      expect(event!.title).toBeUndefined();
    });

    it("does not synthesize a title when runHareTitle is off (default)", () => {
      const offConfig = {
        sheetId: "nswhhh",
        columns: { date: 0, runNumber: 1, hares: 2 },
        kennelTagRules: { default: "nswhhh" },
      };
      const row = ["1-Jun-2026", "1066", "He'll Do"];
      const event = buildEventFromSheetRow(row, offConfig, "https://example.com", "2026-06-01");
      expect(event!.title).toBeUndefined();
    });
  });

  // #923 Munich H3: explicit startTime column overrides startTimeRules
  // inference. Empty / placeholder cells fall through to rules.
  describe("startTime column (#923)", () => {
    const munichConfig = {
      sheetId: "munich",
      columns: { runNumber: 0, date: 1, hares: 4, location: 5, description: 6, startTime: 3 },
      kennelTagRules: { default: "mh3-de" },
    };
    // [#, Date, Group, Start time, Hared by, Location, Notes]
    const buildRow = (cell3: string, run = "999", date = "25-Apr-26") =>
      [run, date, "MH3", cell3, "Hare1", "Treffpunkt", ""];

    it.each([
      ["24-hour 'HH:MM' verbatim", "15:00", "15:00"],
      ["single-digit hour normalized to zero-padded", "9:30", "09:30"],
      ["12-hour 'H:MM pm' format converted", "7:00 pm", "19:00"],
    ])("extracts startTime from column: %s", (_label, cell, expected) => {
      const event = buildEventFromSheetRow(buildRow(cell), munichConfig, "https://example.com", "2026-04-25");
      expect(event!.startTime).toBe(expected);
    });

    it("falls through to startTimeRules when cell is empty/TBD", () => {
      const config = { ...munichConfig, startTimeRules: { default: "19:00" } };
      const event = buildEventFromSheetRow(buildRow("TBD"), config, "https://example.com", "2026-04-25");
      expect(event!.startTime).toBe("19:00");
    });

    it("undefined when neither column nor rules supply a value", () => {
      const event = buildEventFromSheetRow(buildRow(""), munichConfig, "https://example.com", "2026-04-25");
      expect(event!.startTime).toBeUndefined();
    });
  });

  describe("parseSheetStartTimeCell (#923)", () => {
    it("returns undefined for blank, undefined, or TBD", () => {
      expect(parseSheetStartTimeCell(undefined)).toBeUndefined();
      expect(parseSheetStartTimeCell("")).toBeUndefined();
      expect(parseSheetStartTimeCell("TBD")).toBeUndefined();
      expect(parseSheetStartTimeCell("  ")).toBeUndefined();
    });

    // #3949: Summit types a one-off start into its Pack Size column.
    it.each([
      ["11AM start", "11:00"], ["3pm", "15:00"], ["6.30 pm", "18:30"],
      ["16", undefined], ["13 + 2", undefined], ["23 + 2 bears", undefined], [">10", undefined],
      ["22 (3 left at 5pm)", undefined], ["not 7pm", undefined],
    ])("reads %j as %j", (cell, expected) => {
      expect(parseSheetStartTimeCell(cell)).toBe(expected);
    });

    it("rejects out-of-range values gracefully", () => {
      expect(parseSheetStartTimeCell("25:00")).toBeUndefined();
      expect(parseSheetStartTimeCell("12:60")).toBeUndefined();
    });

    it("strips trailing seconds component", () => {
      expect(parseSheetStartTimeCell("15:00:00")).toBe("15:00");
    });
  });

  it("preserves capitalized one-word venue names (no false-positive on 'Subway')", () => {
    // Capitalized one-word values could be real venues — the heuristic
    // intentionally skips them. Capitalized city shorthands like
    // "Charlestown" would still pass through to the geocoder; that's
    // a downstream redundancy-suppression concern, out of scope here.
    const row = ["359", "3/11/26", "Alice", "Subway", "Trail Title"];
    const event = buildEventFromSheetRow(row, baseConfig, "https://example.com", "2026-03-11");
    expect(event!.location).toBe("Subway");
  });

  it("preserves multi-word lowercase venue names (heuristic only fires on single-token)", () => {
    const row = ["359", "3/11/26", "Alice", "the old star", "Trail Title"];
    const event = buildEventFromSheetRow(row, baseConfig, "https://example.com", "2026-03-11");
    expect(event!.location).toBe("the old star");
  });

  it("preserves real venue names with apostrophes/hyphens but spaces", () => {
    const row = ["359", "3/11/26", "Alice", "Joe's Tavern", "Trail Title"];
    const event = buildEventFromSheetRow(row, baseConfig, "https://example.com", "2026-03-11");
    expect(event!.location).toBe("Joe's Tavern");
  });

  // #1579: OKissMe H3 layout splits venue/city from full street address across
  // two columns. Either column may be blank — the adapter must populate
  // `location` and `locationStreet` independently, and combine them when
  // building the maps query.
  describe("columns.address (#1579)", () => {
    const okConfig = {
      sheetId: "okissme",
      // [#, Date, Hares, Location, Address, Theme]
      columns: { runNumber: 0, date: 1, hares: 2, location: 3, address: 4 },
      kennelTagRules: { default: "okissme-h3" },
    };

    it("location only → location populated, locationStreet null (configured-blank, #2237)", () => {
      const row = ["53", "5/22/26", "Fire in the Hole", "Orlando", ""];
      const event = buildEventFromSheetRow(row, okConfig, "https://example.com", "2026-05-22");
      expect(event!.location).toBe("Orlando");
      // address column is configured but blank → explicit clear (#2237).
      expect(event!.locationStreet).toBeNull();
      expect(event!.locationUrl).toContain("Orlando");
    });

    it("address only → locationStreet populated, location null (configured-blank, #2237)", () => {
      const row = ["52", "5/15/26", "Slip", "", "West Oaks Mall-West, Ocoee, FL 34761"];
      const event = buildEventFromSheetRow(row, okConfig, "https://example.com", "2026-05-15");
      expect(event!.location).toBeNull();
      expect(event!.locationStreet).toBe("West Oaks Mall-West, Ocoee, FL 34761");
      // googleMapsSearchUrl percent-encodes the query, so spaces → %20.
      expect(event!.locationUrl).toContain("West%20Oaks%20Mall-West");
    });

    it("both populated → both flow through, locationUrl combines them", () => {
      const row = ["54", "5/29/26", "Whip It Out", "Orlando", "123 Lake Eola Dr"];
      const event = buildEventFromSheetRow(row, okConfig, "https://example.com", "2026-05-29");
      expect(event!.location).toBe("Orlando");
      expect(event!.locationStreet).toBe("123 Lake Eola Dr");
      // Maps query joins venue + street ("Orlando, 123 Lake Eola Dr") and
      // googleMapsSearchUrl percent-encodes ", " → "%2C%20".
      expect(event!.locationUrl).toContain("Orlando%2C%20123%20Lake%20Eola%20Dr");
    });

    it("both blank → both null (configured cols), no maps URL", () => {
      const row = ["55", "6/5/26", "Hare", "", ""];
      const event = buildEventFromSheetRow(row, okConfig, "https://example.com", "2026-06-05");
      expect(event!.location).toBeNull();
      expect(event!.locationStreet).toBeNull();
      expect(event!.locationUrl).toBeUndefined();
    });

    it("address column strips TBD/TBA placeholders to null", () => {
      const row = ["56", "6/12/26", "Hare", "Orlando", "TBD"];
      const event = buildEventFromSheetRow(row, okConfig, "https://example.com", "2026-06-12");
      expect(event!.location).toBe("Orlando");
      expect(event!.locationStreet).toBeNull();
    });
  });

  it("applies defaultTitle with run number when title is placeholder", () => {
    const config = { ...baseConfig, defaultTitle: "Wild & Wonderful Wednesday Trail" };
    const row = ["42", "3/11/26", "Alice", "Park", "TBD"];
    const event = buildEventFromSheetRow(row, config, "https://example.com", "2026-03-11");
    expect(event).not.toBeNull();
    expect(event!.title).toBe("Wild & Wonderful Wednesday Trail #42");
  });

  it("applies bare defaultTitle when no run number", () => {
    // This config uses a specialRunMap that produces no runNumber
    const config = {
      ...baseConfig,
      columns: { ...baseConfig.columns, specialRun: 5 },
      kennelTagRules: { default: "W3H3", specialRunMap: { "special": "W3H3" } },
      defaultTitle: "Wednesday Trail",
    };
    const row = ["", "3/11/26", "", "", "tbd", "special"];
    const event = buildEventFromSheetRow(row, config, "https://example.com", "2026-03-11");
    expect(event).not.toBeNull();
    expect(event!.title).toBe("Wednesday Trail");
  });

  it("explicit title overrides defaultTitle", () => {
    const config = { ...baseConfig, defaultTitle: "Fallback Title" };
    const row = ["100", "3/11/26", "Alice", "Park", "Halloween Hash"];
    const event = buildEventFromSheetRow(row, config, "https://example.com", "2026-03-11");
    expect(event).not.toBeNull();
    expect(event!.title).toBe("Halloween Hash");
  });

  it("uses defaultTitle when title column is not configured", () => {
    const config = {
      sheetId: "test",
      columns: { runNumber: 0, date: 1, hares: 2, location: 3 },
      kennelTagRules: { default: "MH3" },
      defaultTitle: "MH3",
    };
    const row = ["932", "2026-04-01", "Some Hare", "Munich"];
    const result = buildEventFromSheetRow(row, config as GoogleSheetsConfig, "https://example.com", "2026-04-01");
    expect(result).not.toBeNull();
    expect(result!.title).toBe("MH3 #932");
  });

  it("keeps row + falls back to bare defaultTitle when runNumber column is configured but cell is empty (#1625)", () => {
    // Pre-#1625: resolveKennelTagFromSheetRow returned null on empty `#`
    // cells when columns.runNumber was configured, dropping legitimate
    // unnumbered events (MASS H3 5th Birthday #1639, MFMH3 #1657). Post-fix:
    // row is kept with runNumber=undefined; defaultTitle renders without a
    // run-number suffix.
    const config = {
      sheetId: "test",
      columns: { runNumber: 0, date: 1, hares: 2, location: 3 },
      kennelTagRules: { default: "MH3" },
      defaultTitle: "MH3",
    };
    const row = ["", "2026-04-01", "Some Hare", "Munich"];
    const result = buildEventFromSheetRow(row, config as GoogleSheetsConfig, "https://example.com", "2026-04-01");
    expect(result).not.toBeNull();
    expect(result!.runNumber).toBeUndefined();
    expect(result!.title).toBe("MH3");
    expect(result!.kennelTags).toEqual(["MH3"]);
  });

  it("keeps row + emits runNumber: undefined when runNumber column is configured but cell is empty (#1625, no defaultTitle)", () => {
    // Same fall-through path as above, but without a defaultTitle.
    // Row still ingests; title stays undefined.
    const config = {
      sheetId: "test",
      columns: { runNumber: 0, date: 1, hares: 2, location: 3 },
      kennelTagRules: { default: "massh3" },
    };
    const row = ["", "6/27/26", "Poor me, water!", "Höllriegelskreuth"];
    const event = buildEventFromSheetRow(row, config as GoogleSheetsConfig, "https://example.com", "2026-06-27");
    expect(event).not.toBeNull();
    expect(event!.runNumber).toBeUndefined();
    expect(event!.kennelTags).toEqual(["massh3"]);
    expect(event!.hares).toBe("Poor me, water!");
    expect(event!.location).toBe("Höllriegelskreuth");
  });

  it("keeps row + emits runNumber: undefined when runNumber cell is non-numeric (#1625)", () => {
    // Non-numeric cells (e.g. notes, placeholder dashes) take the same
    // fall-through path as empty cells.
    const config = {
      sheetId: "test",
      columns: { runNumber: 0, date: 1, hares: 2, location: 3 },
      kennelTagRules: { default: "test-h3" },
    };
    const row = ["-", "2026-04-01", "Some Hare", "Park"];
    const event = buildEventFromSheetRow(row, config as GoogleSheetsConfig, "https://example.com", "2026-04-01");
    expect(event).not.toBeNull();
    expect(event!.runNumber).toBeUndefined();
  });

  // ── extraHares (multi-column hare merging — KH3 Hare1/Hare2 layout) ──

  it("merges extraHares column into hares when both populated", () => {
    const config = {
      sheetId: "test",
      columns: { runNumber: 0, date: 1, hares: 2, extraHares: [3], location: 4, title: 5 },
      kennelTagRules: { default: "kh3" },
    };
    const row = ["100", "3/11/26", "ONE HUNG LO", "LASTMAN", "Kwai Fong", ""];
    const event = buildEventFromSheetRow(row, config as GoogleSheetsConfig, "https://example.com", "2026-03-11");
    expect(event).not.toBeNull();
    // Sorted alphabetically for fingerprint stability
    expect(event!.hares).toBe("LASTMAN / ONE HUNG LO");
  });

  it("uses primary hare alone when extraHares cell is empty", () => {
    const config = {
      sheetId: "test",
      columns: { runNumber: 0, date: 1, hares: 2, extraHares: [3], location: 4, title: 5 },
      kennelTagRules: { default: "kh3" },
    };
    const row = ["101", "3/18/26", "TIMBITS", "", "", ""];
    const event = buildEventFromSheetRow(row, config as GoogleSheetsConfig, "https://example.com", "2026-03-18");
    expect(event).not.toBeNull();
    expect(event!.hares).toBe("TIMBITS");
  });

  it("returns null hares when both primary and extra cells empty (configured col → clear, #2237)", () => {
    const config = {
      sheetId: "test",
      columns: { runNumber: 0, date: 1, hares: 2, extraHares: [3], location: 4, title: 5 },
      kennelTagRules: { default: "kh3" },
    };
    const row = ["102", "3/25/26", "", "", "", ""];
    const event = buildEventFromSheetRow(row, config as GoogleSheetsConfig, "https://example.com", "2026-03-25");
    expect(event).not.toBeNull();
    expect(event!.hares).toBeNull();
  });

  // KJ Harimau (#4294): Run #, Date, Wk #, Hare, Remark, OC / Replacing Hare, Run Site, Occasion, Run Location.
  describe("standInHare and locationFallback", () => {
    const config = {
      sheetId: "test",
      columns: { runNumber: 1, date: 2, hares: 4, location: 7, locationFallback: 9, title: 8 },
      standInHare: { column: 6, unlessRemark: { column: 5, startsWith: "Contracted" }, clubName: "KHHHKJ" },
      kennelTagRules: { default: "kj-harimau" },
      requireRunNumber: true,
      skipUnplannedRows: ["hares", "title"],
    } as GoogleSheetsConfig;
    const build = (cells: string) =>
      buildEventFromSheetRow(cells.split("|"), config, "https://example.com", "2026-08-04");

    it.each([
      ["a stand-in", "|1564|04/08/2026|32|Night Rider|Replaced by |Loose Cannon|Bukit Gasing Car Park||", "Loose Cannon"],
      ["the hare who signed up when the run is contracted out", "|1534|06/01/2026|2|Hi Spirit|Contracted to |Night Rider|Hash Park||", "Hi Spirit"],
      ["nobody on a club run without an organiser", "|1614|20/07/2027|30|KHHHKJ|| ||AGM Run|", null],
      ["a club run's organiser", "|1586|05/01/2027|2|KHHHKJ||Mojito|Hash Heritage||", "Mojito"],
      ["the hare when nobody stands in", "|1588|19/01/2027|4|Silver Hai Ho|| ||||", "Silver Hai Ho"],
    ])("names %s", (_label, cells, hares) => {
      expect(build(cells)?.hares).toBe(hares);
    });

    it("reads the second venue column only when the first is blank", () => {
      expect(build("|1587|12/01/2027|3|Vampire|||||PJ DE Inn Car Park, Petaling Jaya")?.location).toBe("PJ DE Inn Car Park, Petaling Jaya");
      expect(build("|1585|29/12/2026|53|Noisy|||Radio Cafe||Botanik Park Walk")?.location).toBe("Radio Cafe");
      expect(build("|1588|19/01/2027|4|Silver Hai Ho|||||")?.location).toBeNull();
    });

    it("skips a numbered week nobody has taken yet", () => {
      expect(build("|1622|14/09/2027|38| ||||| ")).toBeNull();
    });
  });

  it("strips placeholder values from extraHares cells", () => {
    const config = {
      sheetId: "test",
      columns: { runNumber: 0, date: 1, hares: 2, extraHares: [3], location: 4, title: 5 },
      kennelTagRules: { default: "kh3" },
    };
    const row = ["103", "4/1/26", "TIMBITS", "TBD", "", ""];
    const event = buildEventFromSheetRow(row, config as GoogleSheetsConfig, "https://example.com", "2026-04-01");
    expect(event).not.toBeNull();
    expect(event!.hares).toBe("TIMBITS");
  });

  it.each([
    ["Bring a dry bag", undefined, "rejects instruction verb 'bring'"],
    ["Check the website for details", undefined, "rejects instruction verb 'check'"],
    ["Formerly Alice; flying home the night before", undefined, "rejects hare-swap note 'formerly'"],
    ["Covering for Bob", undefined, "rejects hare-swap note 'covering for'"],
    ["Makeup trail for 8/17/26", undefined, "rejects reschedule note 'makeup trail for'"],
    ["Make-up trail for the rained-out run", undefined, "rejects reschedule note 'make-up trail for'"],
    ["Makeup Trail", "Makeup Trail", "keeps a theme that is just 'Makeup Trail'"],
    ["Halloween Hash", "Halloween Hash", "keeps legitimate title"],
    ["Coverings Party", "Coverings Party", "keeps title that only starts with 'covering'"],
  ])("instruction-title guard: %s → %s (%s)", (titleInput, expected, _desc) => {
    const row = ["100", "3/11/26", "Alice", "Park", titleInput];
    const event = buildEventFromSheetRow(row, baseConfig, "https://example.com", "2026-03-11");
    expect(event).not.toBeNull();
    if (expected === undefined) {
      expect(event!.title).toBeUndefined();
    } else {
      expect(event!.title).toBe(expected);
    }
  });

  it("falls back to defaultTitle when instruction-like title is rejected", () => {
    const config = { ...baseConfig, defaultTitle: "Summit" };
    const row = ["2413", "3/11/26", "Alice", "Liberty Tavern", "Bring a dry bag"];
    const event = buildEventFromSheetRow(row, config, "https://example.com", "2026-03-11");
    expect(event).not.toBeNull();
    expect(event!.title).toBe("Summit #2413");
  });

  it("title is undefined when column not configured and no defaultTitle", () => {
    const config = {
      sheetId: "test",
      columns: { runNumber: 0, date: 1, hares: 2, location: 3 },
      kennelTagRules: { default: "TestH3" },
    };
    const row = ["100", "2026-04-01", "Some Hare", "Park"];
    const result = buildEventFromSheetRow(row, config as GoogleSheetsConfig, "https://example.com", "2026-04-01");
    expect(result).not.toBeNull();
    expect(result!.title).toBeUndefined();
  });
});

// ── GoogleSheetsAdapter integration tests (skipRows, gid, csvUrl) ──

function makeSource(overrides?: Partial<Source>): Source {
  return {
    id: "src-sheets",
    name: "Test Sheet",
    url: "https://docs.google.com/spreadsheets/d/test-sheet",
    type: "GOOGLE_SHEETS",
    trustLevel: 5,
    scrapeFreq: "weekly",
    scrapeDays: 90,
    config: null,
    isActive: true,
    lastScrapeAt: null,
    lastScrapeStatus: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastStructureHash: null,
    ...overrides,
  } as Source;
}

function mockFetchResponse(body: string, ok = true, status = 200) {
  return {
    ok,
    status,
    statusText: ok ? "OK" : "Error",
    text: () => Promise.resolve(body),
    json: () => Promise.resolve(JSON.parse(body)),
    headers: new Headers(),
  } as Response;
}

// Today-relative date string for test rows that land within the ±90 day window
const todayParts = new Date().toISOString().slice(0, 10).split("-");
const testDateMDY = `${Number(todayParts[1])}/${Number(todayParts[2])}/${todayParts[0]}`;

const sheetConfig = {
  sheetId: "abc123",
  columns: { runNumber: 0, date: 1, hares: 2, location: 3, title: 4 },
  kennelTagRules: { default: "TestH3" },
};

// D-Mon-YY (e.g. "10-May-26") for `now + offsetDays`, matching the live hareline
// sheets. Relative so fixtures stay inside the adapter's date window over time.
const TEST_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function offsetDate(offsetDays: number): Date {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d;
}
function dMonYY(offsetDays: number): string {
  const d = offsetDate(offsetDays);
  return `${d.getUTCDate()}-${TEST_MONTHS[d.getUTCMonth()]}-${String(d.getUTCFullYear()).slice(2)}`;
}
/** M/D/YYYY for `now + offsetDays`. */
function mdy(offsetDays: number): string {
  const d = offsetDate(offsetDays);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`;
}
/** The tab-discovery response of a sheet with these tab titles, newest first. */
function tabsResponse(...titles: string[]) {
  return mockFetchResponse(JSON.stringify({ sheets: titles.map((title) => ({ properties: { title } })) }));
}

describe("GoogleSheetsAdapter.fetch — overlapping season tabs (#2332)", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "test-key");
    mockedSafeFetch.mockReset();
  });

  it("keeps the newer tab's copy of a run that also appears in the older tab", async () => {
    const newer = [
      "Run#,Date,Hares,Location,Title",
      `100,${dMonYY(1)},Fresh Hare,New Spot,`,
      `101,${dMonYY(8)},Next Hare,Next Spot,`,
    ].join("\n");
    const older = [
      "Run#,Date,Hares,Location,Title",
      `99,${dMonYY(-6)},Old Hare,Old Spot,`,
      `100,${dMonYY(1)},Stale Hare,Stale Spot,`,
    ].join("\n");
    mockedSafeFetch
      .mockResolvedValueOnce(mockFetchResponse(
        JSON.stringify({ sheets: [{ properties: { title: "2025-2026" } }, { properties: { title: "2026-2027" } }] }),
      ))
      .mockResolvedValueOnce(mockFetchResponse(newer))
      .mockResolvedValueOnce(mockFetchResponse(older));

    const result = await new GoogleSheetsAdapter().fetch(
      makeSource({ config: sheetConfig as unknown as null }),
    );
    const byRun = new Map(result.events.map((e) => [e.runNumber, e]));
    expect(result.events.filter((e) => e.runNumber === 100)).toHaveLength(1);
    expect(byRun.get(100)?.hares).toBe("Fresh Hare");
    expect(byRun.get(99)?.hares).toBe("Old Hare");
    expect(byRun.get(101)?.hares).toBe("Next Hare");
  });
});

describe("GoogleSheetsAdapter.fetch — skipRows", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "test-key");
    mockedSafeFetch.mockReset();
  });

  it("skips title rows before the header row", async () => {
    // CSV has 1 title row, then header, then data
    const csv = [
      "My Kennel Title Row,,,",
      "Run#,Date,Hares,Location,Title",
      `100,${testDateMDY},Alice,Central Park,Fun Run`,
    ].join("\n");

    // Tab discovery returns one tab
    mockedSafeFetch
      .mockResolvedValueOnce(mockFetchResponse(
        JSON.stringify({ sheets: [{ properties: { title: "2026" } }] }),
      ))
      .mockResolvedValueOnce(mockFetchResponse(csv));

    const adapter = new GoogleSheetsAdapter();
    const source = makeSource({
      config: { ...sheetConfig, skipRows: 1 } as unknown as null,
    });
    const result = await adapter.fetch(source);

    expect(result.events.length).toBe(1);
    expect(result.events[0].kennelTags[0]).toBe("TestH3");
    expect(result.events[0].runNumber).toBe(100);
    expect(result.events[0].title).toBe("Fun Run");
  });

  it("works without skipRows (backward compat)", async () => {
    const csv = [
      "Run#,Date,Hares,Location,Title",
      `100,${testDateMDY},Alice,Central Park,Fun Run`,
    ].join("\n");

    mockedSafeFetch
      .mockResolvedValueOnce(mockFetchResponse(
        JSON.stringify({ sheets: [{ properties: { title: "2026" } }] }),
      ))
      .mockResolvedValueOnce(mockFetchResponse(csv));

    const adapter = new GoogleSheetsAdapter();
    const source = makeSource({
      config: sheetConfig as unknown as null,
    });
    const result = await adapter.fetch(source);

    expect(result.events.length).toBe(1);
    expect(result.events[0].title).toBe("Fun Run");
  });
});

describe("GoogleSheetsAdapter.fetch — gid", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "test-key");
    mockedSafeFetch.mockReset();
  });

  it("uses export?format=csv&gid=X URL and skips tab discovery", async () => {
    const csv = [
      "Run#,Date,Hares,Location,Title",
      `200,${testDateMDY},Bob,Pike Place,Rain Run`,
    ].join("\n");

    // Only one fetch — the CSV. No Sheets API call for tab discovery.
    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const adapter = new GoogleSheetsAdapter();
    const source = makeSource({
      config: { ...sheetConfig, gid: 12345 } as unknown as null,
    });
    const result = await adapter.fetch(source);

    expect(result.events.length).toBe(1);
    expect(result.events[0].title).toBe("Rain Run");

    // Verify the URL used
    const fetchedUrl = mockedSafeFetch.mock.calls[0][0] as string;
    expect(fetchedUrl).toBe(
      "https://docs.google.com/spreadsheets/d/abc123/export?format=csv&gid=12345",
    );
    // Only 1 fetch call (no Sheets API tab discovery)
    expect(mockedSafeFetch).toHaveBeenCalledTimes(1);
  });

  it("combines gid with skipRows", async () => {
    const csv = [
      "Title banner row,,,,",
      "Run#,Date,Hares,Location,Title",
      `300,${testDateMDY},Carol,Rainier,Mountain Hash`,
    ].join("\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const adapter = new GoogleSheetsAdapter();
    const source = makeSource({
      config: { ...sheetConfig, gid: 99, skipRows: 1 } as unknown as null,
    });
    const result = await adapter.fetch(source);

    expect(result.events.length).toBe(1);
    expect(result.events[0].title).toBe("Mountain Hash");
  });

  it("reads the gid when explicit tabs are configured too", async () => {
    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(`Run#,Date,Hares,Location,Title\n100,${testDateMDY},A,B,C`));
    await new GoogleSheetsAdapter().fetch(
      makeSource({ config: { ...sheetConfig, tabs: ["2026"], gid: 42 } as unknown as null }),
    );
    expect(mockedSafeFetch.mock.calls[0][0]).toContain("/export?format=csv&gid=42");
  });
});

describe("GoogleSheetsAdapter.fetch — nextRunCell (#4362)", () => {
  const config = { ...sheetConfig, gid: 7, nextRunCell: true } as unknown as null;
  const nextRunTab = "Next run\nRS2H3 2863 Fri 01 Jan 2027 2:00 pm\nFamily Day @ Repulse Bay\nHare :Hopeless\n.";
  const longRange = (...rows: string[]) => ["Run#,Date,Hares,Location,Title", ...rows].join("\n");
  const fetchTabs = (list: string, first: Response) => {
    mockedSafeFetch.mockReset().mockImplementation(async (url) =>
      String(url).endsWith("format=csv") ? first : mockFetchResponse(list) as Response);
    return new GoogleSheetsAdapter().fetch(makeSource({ config }));
  };

  beforeEach(() => {
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "test-key");
    vi.useFakeTimers({ now: new Date("2026-12-31T04:00:00Z") });
  });
  afterEach(() => { vi.useRealTimers(); });

  it("lists the coming run beside the long-range ones, once", async () => {
    const { events, errors } = await fetchTabs(longRange("2863,1/1/27,Old,,", "2864,1/14/27,BA,,"), new Response(nextRunTab));
    expect(errors).toEqual([]);
    expect(events.map((e) => [e.date, e.runNumber, e.hares, e.startTime])).toEqual([
      ["2027-01-01", 2863, "Hopeless", "14:00"],
      ["2027-01-14", 2864, "BA", events[1].startTime],
    ]);
  });

  it("clears the hare when the block no longer names one", async () => {
    const { events } = await fetchTabs(longRange("2863,1/1/27,Hopeless,,"), new Response(nextRunTab.replace("Hopeless", "TBA")));
    expect(events).toMatchObject([{ date: "2027-01-01", hares: null }]);
  });

  it("drops the long-range row of a run that moved a day, but not another run with its number", async () => {
    const { events } = await fetchTabs(longRange("2863,12/31/26,Hopeless,,", "2863,1/7/27,BA,,"), new Response(nextRunTab));
    expect(events.map((e) => [e.date, e.hares])).toEqual([["2027-01-01", "Hopeless"], ["2027-01-07", "BA"]]);
  });

  it.each([
    ["the tab fails", new Response("", { status: 500 })],
    ["the block can't be read", new Response("4-week Hareline")],
  ])("reports an error when %s, so that reconcile cancels nothing", async (_name, first) => {
    const { events, errors } = await fetchTabs(longRange("2864,1/14/27,BA,,"), first);
    expect(events).toHaveLength(1);
    expect(errors).toEqual([expect.stringContaining("Next run")]);
  });
});

describe("GoogleSheetsAdapter.fetch — csvUrl", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "test-key");
    mockedSafeFetch.mockReset();
  });

  it("fetches from csvUrl directly and skips tab discovery", async () => {
    const csv = [
      "Run#,Date,Hares,Location,Title",
      `400,${testDateMDY},Dave,Capitol Hill,Pub Crawl`,
    ].join("\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const csvUrl = "https://docs.google.com/spreadsheets/d/e/XXXXX/pub?output=csv";
    const adapter = new GoogleSheetsAdapter();
    const source = makeSource({
      config: { ...sheetConfig, csvUrl } as unknown as null,
    });
    const result = await adapter.fetch(source);

    expect(result.events.length).toBe(1);
    expect(result.events[0].title).toBe("Pub Crawl");
    expect(result.events[0].kennelTags[0]).toBe("TestH3");

    // Verify it fetched from the csvUrl directly
    const fetchedUrl = mockedSafeFetch.mock.calls[0][0] as string;
    expect(fetchedUrl).toBe(csvUrl);
    // Only 1 fetch call (direct CSV, no tab discovery)
    expect(mockedSafeFetch).toHaveBeenCalledTimes(1);

    // diagnosticContext should include csvUrl
    expect(result.diagnosticContext).toEqual({ csvUrl });
  });

  it("combines csvUrl with skipRows", async () => {
    const csv = [
      "Banner row,,,,",
      "Notes row,,,,",
      "Run#,Date,Hares,Location,Title",
      `500,${testDateMDY},Eve,Fremont,Trail Run`,
    ].join("\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const csvUrl = "https://example.com/pub?output=csv";
    const adapter = new GoogleSheetsAdapter();
    const source = makeSource({
      config: { ...sheetConfig, csvUrl, skipRows: 2 } as unknown as null,
    });
    const result = await adapter.fetch(source);

    expect(result.events.length).toBe(1);
    expect(result.events[0].title).toBe("Trail Run");
    expect(result.events[0].runNumber).toBe(500);
  });

  it("returns error when csvUrl fetch fails", async () => {
    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse("", false, 403));

    const csvUrl = "https://example.com/pub?output=csv";
    const adapter = new GoogleSheetsAdapter();
    const source = makeSource({
      config: { ...sheetConfig, csvUrl } as unknown as null,
    });
    const result = await adapter.fetch(source);

    expect(result.events).toEqual([]);
    expect(result.errors.length).toBe(1);
    expect(result.errors[0]).toContain("403");
  });
});

// ── #1244 Kowloon H3 row alignment (off-by-one regression guard) ──
//
// The #1244 audit alleged the adapter pulled run N's hares/location/date from
// row N+1. Code review proved the adapter reads every field from the same row
// (buildEventFromSheetRow) and parseDate("10-May-26") → "2026-05-10" (no +1
// shift); prod confirmed the canonical events self-healed (#2910 = TIMBITS /
// Macau / May-10). This fixture locks in the exact Kowloon sheet shape — three
// leading non-data rows ("hide me" / link / header), the real column layout,
// CRLF line endings, and `extraHares` — so each run stays welded to its OWN
// row's data and a future refactor can't reintroduce the drift.
describe("GoogleSheetsAdapter.fetch — Kowloon row alignment (#1244)", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "test-key");
    mockedSafeFetch.mockReset();
  });

  const kowloonConfig = {
    sheetId: "kowloon",
    csvUrl: "https://docs.google.com/spreadsheets/d/e/XXX/pub?output=csv",
    columns: { date: 1, runNumber: 2, hares: 3, extraHares: [4], location: 7, title: 6 },
    kennelTagRules: { default: "kowloon-h3" },
    startTimeRules: { default: "18:00" },
  };

  it("welds each run to its own row's hares/location/date (no off-by-one)", async () => {
    const d1 = dMonYY(7);
    const d2 = dMonYY(8); // adjacent day — the Sun/Mon shape from the issue
    const d3 = dMonYY(14);
    // Col layout: tag, Date, Run no., Hare1, Hare2, Scribles, Headline, Location
    const csv = [
      ",hide me,232,,,,,",
      ",Link to Run Notice,,WWW.KOWLOONHASH.COM,,,,",
      ",Date,Run no.,Hare1,Hare2,Scribles,Headline,Location",
      `LH13,${d1},2910,TIMBITS,,SCRIBE,,Macau`,
      `LH14,${d2},2911,INFLATADATE,,SCRIBE,,Wong Tai Sin`,
      `LH15,${d3},2912,WHORES DRAWERS,SECOND HARE,SCRIBE,Family Run,Tin Wan`,
    ].join("\r\n"); // CRLF, as Google's published CSV emits

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const adapter = new GoogleSheetsAdapter();
    const source = makeSource({ config: kowloonConfig as unknown as null });
    const result = await adapter.fetch(source);

    // Only the 3 data rows produce events — the "hide me" / link / header rows
    // fail date parsing and are skipped (no skipRows configured upstream).
    expect(result.events).toHaveLength(3);

    const r2910 = result.events.find((e) => e.runNumber === 2910)!;
    expect(r2910.hares).toBe("TIMBITS");
    expect(r2910.location).toBe("Macau");
    expect(r2910.date).toBe(parseDate(d1)!);

    const r2911 = result.events.find((e) => e.runNumber === 2911)!;
    expect(r2911.hares).toBe("INFLATADATE");
    expect(r2911.location).toBe("Wong Tai Sin");
    expect(r2911.date).toBe(parseDate(d2)!);

    const r2912 = result.events.find((e) => e.runNumber === 2912)!;
    // extraHares (col 4) merges with hares (col 3), sorted for fingerprint stability.
    expect(r2912.hares).toBe("SECOND HARE / WHORES DRAWERS");
    expect(r2912.location).toBe("Tin Wan");
    expect(r2912.title).toBe("Family Run");
    expect(r2912.date).toBe(parseDate(d3)!);
  });
});

// ── #2157 Munich H3 row alignment — two runs on one date, blank vs filled
// location. The audit alleged run #938's location was pulled from the adjacent
// row #939. Code proves the adapter reads every field from the SAME row
// (buildEventFromSheetRow); #938's blank Location cell must stay blank. This
// fixture locks alignment across a header offset (skipRows) AND an interleaved
// fully-blank row — neither may shift cell N off row N. (The cross-event bleed
// that produced the audit lives in the merge pipeline, not the adapter; guarded
// separately in merge.test.ts.)
describe("GoogleSheetsAdapter.fetch — Munich row alignment, two runs/date (#2157)", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "test-key");
    mockedSafeFetch.mockReset();
  });

  // Real Munich layout: #(0) Date(1) Group(2) Start time(3) Hared by(4) Location(5) Notes(6)
  const munichConfig = {
    sheetId: "anonymous",
    csvUrl: "https://docs.google.com/spreadsheets/d/e/XXX/pub?output=csv",
    skipRows: 1, // exercise the header-offset path (one banner row above header)
    columns: { runNumber: 0, date: 1, hares: 4, location: 5, description: 6, startTime: 3, group: 2 },
    groupFilter: "MH3",
    kennelTagRules: { default: "mh3-de" },
  };

  it("keeps #938's blank Location blank while #939 (same date) keeps its own", async () => {
    const d936 = dMonYY(5);
    const dSame = dMonYY(7); // #938 + #939 share this date
    const csv = [
      "Munich Hareline banner,,,,,,,,",
      "#,Date,Group,Start time,Hared by,Location,Notes,,",
      `936,${d936},MH3,16:00,Cherry Kicker,Gräfeling,Irregular time,,`,
      ",,,,,,,,", // fully-blank row — must NOT shift the rows below it
      `938,${dSame},MH3,17:00,Loose Nutz & Motörmouth,,"MH3 has two trails that day, one in Munich and one at Hashathon.",,`,
      `939,${dSame},MH3/ Hashathon,,Muddy Rucker,"Gerlaser Forsthaus, 95138 Bad Steben",Hashathon Rego open!,,`,
    ].join("\r\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const adapter = new GoogleSheetsAdapter();
    const source = makeSource({ config: munichConfig as unknown as null });
    const result = await adapter.fetch(source);

    // 3 data rows produce events; banner is skipRows'd, header + blank row skip.
    expect(result.events).toHaveLength(3);

    const r938 = result.events.find((e) => e.runNumber === 938)!;
    expect(r938.hares).toBe("Loose Nutz & Motörmouth");
    expect(r938.startTime).toBe("17:00");
    // The whole point of #2157: a blank Location cell must NOT borrow the
    // neighbouring row's value. Post-#2237 a configured-but-blank Location
    // emits `null` (explicit clear) rather than `undefined` — still not the
    // borrowed value, and now also scrubs any stale canonical venue.
    expect(r938.location).toBeNull();
    expect(r938.date).toBe(parseDate(dSame)!);

    const r939 = result.events.find((e) => e.runNumber === 939)!;
    expect(r939.hares).toBe("Muddy Rucker");
    expect(r939.location).toBe("Gerlaser Forsthaus, 95138 Bad Steben");
    expect(r939.date).toBe(parseDate(dSame)!);

    // The blank row neither produced an event nor shifted #936's columns.
    const r936 = result.events.find((e) => e.runNumber === 936)!;
    expect(r936.location).toBe("Gräfeling");
    expect(r936.startTime).toBe("16:00");
  });
});

// ── #2130 PSH3 column mapping: hares from col 4 (not the Day col 3), Theme
// from col 5 → title. The old config pointed hares at Day and title at Hare(s).
describe("PSH3 column mapping (#2130)", () => {
  const psh3Config = {
    sheetId: "psh3",
    columns: { runNumber: 0, date: 2, hares: 4, title: 5 },
    kennelTagRules: { default: "psh3" },
  } as GoogleSheetsConfig;

  it("reads hares from col 4 and Theme from col 5 into the title", () => {
    // Run#(0) Year(1) Date(2) Day(3) Hare(s)(4) Theme?(5)
    const row = ["1228", "46", "07/16/2026", "Thursday", "Where's & Corn on the Cock", "West Seattle"];
    const e = buildEventFromSheetRow(row, psh3Config, "https://example.com", "2026-07-16")!;
    expect(e.runNumber).toBe(1228);
    expect(e.hares).toBe("Where's & Corn on the Cock");
    expect(e.title).toBe("West Seattle");
    expect(e.kennelTags[0]).toBe("psh3");
  });

  it("leaves title undefined when Theme is blank (merge synthesizes the default)", () => {
    const row = ["1226", "46", "06/18/2026", "Thursday", "Gallopin & Jolly", ""];
    const e = buildEventFromSheetRow(row, psh3Config, "https://example.com", "2026-06-18")!;
    expect(e.runNumber).toBe(1226);
    expect(e.hares).toBe("Gallopin & Jolly");
    expect(e.title).toBeUndefined();
  });
});

// ── #2191 RS2H3: the Headline column is the run name → map to title (was
// mapped to description, leaving the generic default winning).
describe("RS2H3 Headline → title (#2191)", () => {
  const rs2Config = {
    sheetId: "rs2h3",
    columns: { date: 0, runNumber: 1, hares: 2, title: 3 },
    kennelTagRules: { default: "rs2h3" },
  } as GoogleSheetsConfig;

  it("maps the Headline column to the event title", () => {
    // Date(0) Run#(1) Hare(2) Headline(3)
    const row = ["Thu 9 Jul", "2836", "Ain't Bernard", "Nine Freibier"];
    const e = buildEventFromSheetRow(row, rs2Config, "https://example.com", "2026-07-09")!;
    expect(e.runNumber).toBe(2836);
    expect(e.hares).toBe("Ain't Bernard");
    expect(e.title).toBe("Nine Freibier");
    expect(e.description).toBeUndefined();
  });

  it("leaves title undefined when Headline is blank (default fallback)", () => {
    const row = ["Thu 25 Jun", "2834", "", ""];
    const e = buildEventFromSheetRow(row, rs2Config, "https://example.com", "2026-06-25")!;
    expect(e.runNumber).toBe(2834);
    expect(e.title).toBeUndefined();
  });
});

// ── #1542 group_filter: shared multi-kennel sheets ──

describe("normalizeGroupFilter (#1542)", () => {
  it("returns null when filter is undefined", () => {
    expect(normalizeGroupFilter(undefined)).toBeNull();
  });

  it("returns null when filter is an empty array", () => {
    expect(normalizeGroupFilter([])).toBeNull();
  });

  it("returns null when filter contains only blank strings", () => {
    expect(normalizeGroupFilter(["", "   "])).toBeNull();
  });

  it("wraps a bare string into a single-item lowercased set", () => {
    const set = normalizeGroupFilter("MH3");
    expect(set).not.toBeNull();
    expect(set?.has("mh3")).toBe(true);
    expect(set?.size).toBe(1);
  });

  it("accepts multi-value arrays and trims/lowercases each", () => {
    const set = normalizeGroupFilter([" MH3 ", "Mfmh3"]);
    expect(set?.size).toBe(2);
    expect(set?.has("mh3")).toBe(true);
    expect(set?.has("mfmh3")).toBe(true);
  });
});

describe("tokenizeGroupCell (#1542)", () => {
  it("returns [] for undefined / empty / whitespace cells", () => {
    expect(tokenizeGroupCell(undefined)).toEqual([]);
    expect(tokenizeGroupCell("")).toEqual([]);
    expect(tokenizeGroupCell("   ")).toEqual([]);
  });

  it("returns a single lowercased token for a plain value", () => {
    expect(tokenizeGroupCell("MH3")).toEqual(["mh3"]);
    expect(tokenizeGroupCell("  Mfmh3 ")).toEqual(["mfmh3"]);
  });

  it("splits multi-value cells on /, comma, semicolon", () => {
    expect(tokenizeGroupCell("MH3 / BNH")).toEqual(["mh3", "bnh"]);
    expect(tokenizeGroupCell("MH3,MFMH3")).toEqual(["mh3", "mfmh3"]);
    expect(tokenizeGroupCell("MH3; BNH; Hashathon")).toEqual(["mh3", "bnh", "hashathon"]);
  });

  it("does NOT substring-match (MH3FAKE stays MH3FAKE, not MH3)", () => {
    expect(tokenizeGroupCell("MH3FAKE")).toEqual(["mh3fake"]);
  });
});

describe("cellMatchesFilter (#1592)", () => {
  const mh3 = new Set(["mh3"]);

  it.each([
    // Cycle-10 #1542 token-equality cases (must keep working)
    ["MH3", true, "bare token"],
    ["mh3", true, "lowercased"],
    ["  MH3 ", true, "whitespace-padded"],
    ["MH3 / BNH", true, "co-host via /-split"],
    ["MH3,MFMH3", true, "comma-split keeps host"],
    ["MH3; BNH; Hashathon", true, "semicolon-split keeps host"],
    ["MH3/ Hashathon", true, "slash-split with trailing label"],
    ["BNH / MH3", true, "host listed second via token-equality"],
    ["BNH / MH3 - Birthday", true, "host-prefix sub-label in second token"],
    ["MASS H3, MH3 Spec", true, "comma-split with host-prefix in second token"],
    // #1592 host-prefix relaxation
    ["MH3 Spec", true, "space-separated sub-label"],
    ["MH3 - Birthday", true, "hyphen-delimited sub-label"],
    ["MH3 (Hashathon)", true, "paren-delimited sub-label"],
    ["MH3: Anniversary", true, "colon-delimited sub-label"],
    ["MH3.5", true, "period-delimited sub-label"],
    // Cycle-10 rejection guarantees (must STILL reject after the relaxation)
    ["MH3FAKE", false, "substring no-match (next char ASCII letter)"],
    ["MH3event", false, "ASCII letter continuation"],
    ["MH3α", false, String.raw`Greek-letter continuation (Unicode \p{L})`],
    ["MH3Ａvent", false, "fullwidth ASCII continuation"],
    ["MH3٨", false, String.raw`Arabic-Indic digit continuation (Unicode \p{N})`],
    ["MH3́FAKE", false, String.raw`combining-acute continuation (Unicode \p{M})`],
    ["MH3‍Birthday", false, String.raw`zero-width joiner continuation (Unicode \p{Cf})`],
    ["MH3_v2", false, "underscore continuation"],
    ["MFMH3", false, "sibling kennel (different prefix)"],
    ["MASS H3", false, "sibling kennel"],
    ["BNH", false, "deferred per #1542"],
    ["", false, "empty cell"],
    ["   ", false, "whitespace-only cell"],
  ])("filter \"mh3\" on cell %j → %s (%s)", (cell, expected) => {
    expect(cellMatchesFilter(cell, mh3)).toBe(expected);
  });

  it("supports multi-value filter sets (host + co-host)", () => {
    const set = new Set(["mh3", "bnh"]);
    expect(cellMatchesFilter("BNH", set)).toBe(true);
    expect(cellMatchesFilter("BNH - co-host", set)).toBe(true);
    expect(cellMatchesFilter("MASS H3", set)).toBe(false);
  });

  it("multi-token filter values (e.g. \"MASS H3\") still match exactly", () => {
    const set = new Set(["mass h3"]);
    expect(cellMatchesFilter("MASS H3", set)).toBe(true);
    expect(cellMatchesFilter("MASS H3 / Special", set)).toBe(true);
    expect(cellMatchesFilter("MASS H3 - 5th Birthday", set)).toBe(true);
    expect(cellMatchesFilter("MASSH3", set)).toBe(false); // no space → no prefix match
    expect(cellMatchesFilter("MH3", set)).toBe(false);
  });

  it("returns false for undefined", () => {
    expect(cellMatchesFilter(undefined, mh3)).toBe(false);
  });
});

describe("extractEventLabelFromCell (#1624)", () => {
  const mh3 = new Set(["mh3"]);

  it.each([
    // Whole-token equality → no label (the cell IS the host kennel, nothing trailing)
    ["MH3", undefined, "whole-token equality"],
    ["mh3", undefined, "lowercased whole-token equality"],
    ["  MH3 ", undefined, "padded whole-token equality"],
    // Host-prefix mode with separators
    ["MH3 - Birthday", "Birthday", "hyphen separator preserves casing"],
    ["MH3 — Bayern Nash Hash", "Bayern Nash Hash", "em-dash separator"],
    ["MH3 – Pink Moon", "Pink Moon", "en-dash separator"],
    ["MH3: Anniversary", "Anniversary", "colon separator"],
    ["MH3 Spec", "Spec", "space-only separator"],
    ["MH3 | Spec", "Spec", "pipe separator"],
    // Co-host cells — label sits on the matched token, not the co-host one
    ["BNH / MH3 - Birthday", "Birthday", "co-host first, host-prefix second"],
    ["MASS H3, MH3 Spec", "Spec", "comma-split co-host with host-prefix in second token"],
    // Cells that should not produce a label
    ["MH3 / BNH", undefined, "co-host on the other side, no trailing label"],
    ["MH3,MFMH3", undefined, "comma-split without trailing label"],
    ["MFMH3", undefined, "sibling kennel that doesn't match the filter"],
    ["MH3FAKE", undefined, "substring no-match continuation"],
    ["", undefined, "empty cell"],
    ["   ", undefined, "whitespace-only cell"],
  ])("filter \"mh3\" on cell %j → %s (%s)", (cell, expected, _label) => {
    expect(extractEventLabelFromCell(cell, mh3)).toBe(expected);
  });

  it("returns undefined for an undefined cell", () => {
    expect(extractEventLabelFromCell(undefined, mh3)).toBeUndefined();
  });

  it("preserves trailing whitespace handling (trimmed both sides)", () => {
    expect(extractEventLabelFromCell("MH3 -   Pink Moon   ", mh3)).toBe("Pink Moon");
  });

  it("returns undefined when the trailing portion is empty after stripping the separator", () => {
    expect(extractEventLabelFromCell("MH3 - ", mh3)).toBeUndefined();
  });
});

describe("GoogleSheetsAdapter.fetch — groupFilter (#1542)", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "test-key");
    mockedSafeFetch.mockReset();
  });

  it("keeps only rows whose Group cell matches groupFilter", async () => {
    // Mirrors the Munich H3 sheet layout: # | Date | Group | Start | Hares | Location | Notes
    const csv = [
      "#,Date,Group,Start time,Hared by,Location,Notes",
      `930,${testDateMDY},MH3,15:00,Half Monty,Englischer Garten,MH3 trail`,
      `27,${testDateMDY},MASS H3,15:00,Bushy G,Munich,MASS H3 trail (sibling)`,
      `264,${testDateMDY},MFMH3,21:00,Moose Diver,Olympic Park,Full Moon (sibling)`,
      `,${testDateMDY},BNH,12:00,Various,Region,Joint Bayern Nash`,
      `931,${testDateMDY},MH3,17:00,Banana Beater,Marienplatz,MH3 trail`,
    ].join("\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const config: GoogleSheetsConfig = {
      sheetId: "munich",
      csvUrl: "https://example.com/pub?output=csv",
      columns: { runNumber: 0, date: 1, group: 2, startTime: 3, hares: 4, location: 5, description: 6 },
      groupFilter: "MH3",
      kennelTagRules: { default: "mh3-de" },
    };
    const adapter = new GoogleSheetsAdapter();
    const result = await adapter.fetch(makeSource({ config: config as unknown as null }));

    expect(result.events.length).toBe(2);
    expect(result.events.map((e) => e.runNumber)).toEqual([930, 931]);
    expect(result.events.every((e) => e.kennelTags[0] === "mh3-de")).toBe(true);
  });

  it("#1784 emits BOTH same-day MH3 runs (incl. 'MH3/ Hashathon' co-host) with distinct run numbers, skips siblings + date typos", async () => {
    // Reproduces the live Munich sheet on the Jun-20 double-header day: a
    // Munich-area MH3 run (#938) AND the Hashathon co-host run (#939, Group
    // "MH3/ Hashathon") share one date. The tokenizer routes the co-host cell
    // to mh3-de, so the adapter emits BOTH with distinct run numbers; WS1's
    // merge same-day double-header support keeps them as two canonical events.
    // The MFMH3 sibling is filtered out, and a date-typo row (18-Jul-02 →
    // year 2002, far past) is dropped rather than producing a phantom.
    const csv = [
      "#,Date,Group,Start time,Hared by,Location,Notes",
      `938,${testDateMDY},MH3,17:00,Loose Nutz & Motörmouth,,Munich-area trail`,
      `939,${testDateMDY},MH3/ Hashathon,,Muddy Rucker,Gerlaser Forsthaus,Hashathon Weekend`,
      `264,${testDateMDY},MFMH3,19:00,Moose Diver,Olympic Park,Full Moon sibling`,
      `941,18-Jul-02,MH3,17:00,,,date typo → far past`,
    ].join("\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const config: GoogleSheetsConfig = {
      sheetId: "munich",
      csvUrl: "https://example.com/pub?output=csv",
      columns: { runNumber: 0, date: 1, group: 2, startTime: 3, hares: 4, location: 5, description: 6 },
      groupFilter: "MH3",
      kennelTagRules: { default: "mh3-de" },
    };
    const adapter = new GoogleSheetsAdapter();
    const result = await adapter.fetch(makeSource({ config: config as unknown as null }));

    // Both Jun-20 MH3 runs survive with distinct run numbers; sibling + typo dropped.
    expect(result.events.map((e) => e.runNumber).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([938, 939]);
    expect(result.events.every((e) => e.kennelTags[0] === "mh3-de")).toBe(true);
    expect(result.events.every((e) => e.date === result.events[0].date)).toBe(true);
  });

  it("#1624 emits eventLabel: null on whole-token match so a stale prefix label clears (Codex review)", async () => {
    // A row that previously read "MH3 - Birthday" leaves a label on the
    // canonical Event. If the source reverts to plain "MH3", the adapter
    // OWNS the field for filtered rows and must explicit-clear the stale
    // label. extractEventLabelFromCell returns undefined on whole-token
    // equality, but processRows converts it to null so the merge pipeline
    // writes `eventLabel = null` rather than preserving the old badge.
    const csv = [
      "#,Date,Group,Start time,Hared by,Location,Notes",
      `930,${testDateMDY},MH3,15:00,Half Monty,Englischer Garten,plain host`,
      `931,${testDateMDY},MH3- Birthday,17:00,Banana Beater,Marienplatz,labeled`,
    ].join("\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const config: GoogleSheetsConfig = {
      sheetId: "munich",
      csvUrl: "https://example.com/pub?output=csv",
      columns: { runNumber: 0, date: 1, group: 2, startTime: 3, hares: 4, location: 5, description: 6 },
      groupFilter: "MH3",
      kennelTagRules: { default: "mh3-de" },
    };
    const adapter = new GoogleSheetsAdapter();
    const result = await adapter.fetch(makeSource({ config: config as unknown as null }));

    expect(result.events).toHaveLength(2);
    const byRun = new Map(result.events.map((e) => [e.runNumber, e.eventLabel]));
    expect(byRun.get(930)).toBeNull(); // whole-token match → explicit clear
    expect(byRun.get(931)).toBe("Birthday"); // host-prefix match → label
  });

  it("matches case-insensitively after trimming whitespace", async () => {
    const csv = [
      "#,Date,Group,Start time,Hared by,Location,Notes",
      `930,${testDateMDY}, mh3 ,15:00,Half Monty,Englischer Garten,trimmed`,
      `931,${testDateMDY},Mh3,17:00,Banana Beater,Marienplatz,mixed case`,
      `27,${testDateMDY},MASS H3,15:00,Bushy G,Munich,sibling`,
    ].join("\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const config: GoogleSheetsConfig = {
      sheetId: "munich",
      csvUrl: "https://example.com/pub?output=csv",
      columns: { runNumber: 0, date: 1, group: 2, startTime: 3, hares: 4, location: 5, description: 6 },
      groupFilter: "MH3",
      kennelTagRules: { default: "mh3-de" },
    };
    const adapter = new GoogleSheetsAdapter();
    const result = await adapter.fetch(makeSource({ config: config as unknown as null }));

    expect(result.events.length).toBe(2);
    expect(result.events.map((e) => e.runNumber)).toEqual([930, 931]);
  });

  it("skips rows with an empty Group cell when groupFilter is configured", async () => {
    // An unlabeled row is ambiguous — preserve the kennel's run list integrity
    // rather than risk a silent cross-kennel leak (#1542).
    const csv = [
      "#,Date,Group,Start time,Hared by,Location,Notes",
      `930,${testDateMDY},MH3,15:00,Half Monty,Munich,kept`,
      `931,${testDateMDY},,17:00,Mystery,Unknown,dropped`,
    ].join("\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const config: GoogleSheetsConfig = {
      sheetId: "munich",
      csvUrl: "https://example.com/pub?output=csv",
      columns: { runNumber: 0, date: 1, group: 2, startTime: 3, hares: 4, location: 5, description: 6 },
      groupFilter: "MH3",
      kennelTagRules: { default: "mh3-de" },
    };
    const adapter = new GoogleSheetsAdapter();
    const result = await adapter.fetch(makeSource({ config: config as unknown as null }));

    expect(result.events.length).toBe(1);
    expect(result.events[0].runNumber).toBe(930);
  });

  it("supports multi-value filter (host kennel + co-host alias)", async () => {
    const csv = [
      "#,Date,Group,Start time,Hared by,Location,Notes",
      `930,${testDateMDY},MH3,15:00,Half Monty,Munich,host`,
      `940,${testDateMDY},BNH,12:00,Various,Region,co-host (MH3 hosting)`,
      `27,${testDateMDY},MASS H3,15:00,Bushy G,Munich,sibling`,
    ].join("\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const config: GoogleSheetsConfig = {
      sheetId: "munich",
      csvUrl: "https://example.com/pub?output=csv",
      columns: { runNumber: 0, date: 1, group: 2, startTime: 3, hares: 4, location: 5, description: 6 },
      groupFilter: ["MH3", "BNH"],
      kennelTagRules: { default: "mh3-de" },
    };
    const adapter = new GoogleSheetsAdapter();
    const result = await adapter.fetch(makeSource({ config: config as unknown as null }));

    expect(result.events.length).toBe(2);
    expect(result.events.map((e) => e.runNumber)).toEqual([930, 940]);
  });

  it("keeps multi-value cells when one token matches (MH3 / Hashathon)", async () => {
    // Live Munich sheet has rows like "MH3/ Hashathon" — those are real MH3
    // events with a co-host annotation, not sibling-kennel rows.
    const csv = [
      "#,Date,Group,Start time,Hared by,Location,Notes",
      `939,${testDateMDY},MH3/ Hashathon,15:00,BirdBrian,Bavaria,host annotation`,
      `940,${testDateMDY},MH3 / BNH,12:00,Various,Munich,joint trail`,
      `27,${testDateMDY},MASS H3,15:00,Bushy G,Munich,sibling only — drop`,
    ].join("\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const config: GoogleSheetsConfig = {
      sheetId: "munich",
      csvUrl: "https://example.com/pub?output=csv",
      columns: { runNumber: 0, date: 1, group: 2, startTime: 3, hares: 4, location: 5, description: 6 },
      groupFilter: "MH3",
      kennelTagRules: { default: "mh3-de" },
    };
    const adapter = new GoogleSheetsAdapter();
    const result = await adapter.fetch(makeSource({ config: config as unknown as null }));

    expect(result.events.length).toBe(2);
    expect(result.events.map((e) => e.runNumber)).toEqual([939, 940]);
  });

  it("MFMH3 sibling config: no runNumber column captures all rows (#1591)", async () => {
    // Path B sibling onboarding: the shared Munich sheet has 1 MFMH3 row
    // with an explicit run number (#264) and ~12 with empty # cells. This
    // test covers the legacy "drop columns.runNumber entirely" config
    // shape; #1625 + #1657 fix the resolver so the seed config now sets
    // `columns.runNumber: 0` again — see "MFMH3 with runNumber column"
    // test below for the post-fix shape that captures #264.
    const csv = [
      "#,Date,Group,Start time,Hared by,Location,Notes",
      `,${testDateMDY},MFMH3,19:00,Cumming Numb,Nomannenplatz,(empty # — kept)`,
      `264,${testDateMDY},MFMH3,19:00,Moose Diver,Hundingstr.,Pink Moon — # ignored`,
      `930,${testDateMDY},MH3,15:00,Half Monty,Munich,sibling host — must drop`,
    ].join("\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const config: GoogleSheetsConfig = {
      sheetId: "munich",
      csvUrl: "https://example.com/pub?output=csv",
      columns: { date: 1, group: 2, startTime: 3, hares: 4, location: 5, description: 6 },
      groupFilter: "MFMH3",
      kennelTagRules: { default: "mfmh3" },
    };
    const adapter = new GoogleSheetsAdapter();
    const result = await adapter.fetch(makeSource({ config: config as unknown as null }));

    expect(result.events.length).toBe(2);
    expect(result.events.every((e) => e.kennelTags[0] === "mfmh3")).toBe(true);
    expect(result.events.every((e) => e.runNumber === undefined)).toBe(true);
  });

  it("MFMH3 with runNumber column captures #264 AND keeps empty-# rows (#1657, #1625)", async () => {
    // Post-#1625 fix: configuring columns.runNumber: 0 alongside groupFilter
    // captures the one numbered MFMH3 row (#264 Pink Moon) without dropping
    // the unnumbered rows. This mirrors the real seed config shape and
    // simultaneously closes #1657 (lost runNumber) and unblocks the
    // analogous #1639 (MASS H3 5th Birthday) ingestion path.
    const csv = [
      "#,Date,Group,Start time,Hared by,Location,Notes",
      `,${testDateMDY},MFMH3,19:00,Cumming Numb,Nomannenplatz,(empty # — kept)`,
      `264,${testDateMDY},MFMH3,19:00,Moose Diver,Hundingstr. 8,Pink Moon`,
      `930,${testDateMDY},MH3,15:00,Half Monty,Munich,sibling host — must drop`,
    ].join("\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const config: GoogleSheetsConfig = {
      sheetId: "munich",
      csvUrl: "https://example.com/pub?output=csv",
      columns: { runNumber: 0, date: 1, group: 2, startTime: 3, hares: 4, location: 5, description: 6 },
      groupFilter: "MFMH3",
      kennelTagRules: { default: "mfmh3" },
    };
    const adapter = new GoogleSheetsAdapter();
    const result = await adapter.fetch(makeSource({ config: config as unknown as null }));

    expect(result.events.length).toBe(2);
    expect(result.events.every((e) => e.kennelTags[0] === "mfmh3")).toBe(true);
    const runNumbers = result.events.map((e) => e.runNumber);
    expect(runNumbers).toContain(264);
    expect(runNumbers).toContain(undefined);
  });

  it("keeps host-prefix cells without a /-separator (#1592)", async () => {
    // The cycle-10 token-equality matcher dropped cells like "MH3 - Birthday"
    // because the whole-token check sees them as a single unknown token.
    // #1592 relaxes this: filter token as a prefix + non-alphanumeric next
    // char keeps the row attributed to the host kennel.
    const csv = [
      "#,Date,Group,Start time,Hared by,Location,Notes",
      `930,${testDateMDY},MH3,15:00,Half Monty,Munich,plain host`,
      `931,${testDateMDY},MH3 - Birthday,15:00,Anal Weiss,Munich,host with sub-label`,
      `932,${testDateMDY},MH3 Spec,17:00,Birdbrian,Munich,host with sub-label`,
      `933,${testDateMDY},MFMH3,21:00,Moose Diver,Olympic Park,sibling — must still drop`,
    ].join("\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const config: GoogleSheetsConfig = {
      sheetId: "munich",
      csvUrl: "https://example.com/pub?output=csv",
      columns: { runNumber: 0, date: 1, group: 2, startTime: 3, hares: 4, location: 5, description: 6 },
      groupFilter: "MH3",
      kennelTagRules: { default: "mh3-de" },
    };
    const adapter = new GoogleSheetsAdapter();
    const result = await adapter.fetch(makeSource({ config: config as unknown as null }));

    expect(result.events.length).toBe(3);
    expect(result.events.map((e) => e.runNumber)).toEqual([930, 931, 932]);
  });

  it("fails fast when groupFilter is set but columns.group is missing", async () => {
    // Silent skip on this misconfig would re-introduce sibling-kennel
    // conflation. The adapter must surface it as an error instead.
    const config: GoogleSheetsConfig = {
      sheetId: "munich",
      csvUrl: "https://example.com/pub?output=csv",
      columns: { runNumber: 0, date: 1, hares: 4, location: 5, description: 6, startTime: 3 },
      groupFilter: "MH3",
      kennelTagRules: { default: "mh3-de" },
    };
    const adapter = new GoogleSheetsAdapter();
    const result = await adapter.fetch(makeSource({ config: config as unknown as null }));

    expect(result.events).toEqual([]);
    expect(result.errors[0]).toContain("groupFilter configured without columns.group");
    // No CSV fetch should have occurred — we reject before hitting the network.
    expect(mockedSafeFetch).not.toHaveBeenCalled();
  });

  it("backwards-compatible: no groupFilter → existing behavior unchanged", async () => {
    const csv = [
      "#,Date,Group,Start time,Hared by,Location,Notes",
      `930,${testDateMDY},MH3,15:00,Half Monty,Munich,row1`,
      `27,${testDateMDY},MASS H3,15:00,Bushy G,Munich,row2`,
    ].join("\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const config: GoogleSheetsConfig = {
      sheetId: "munich",
      csvUrl: "https://example.com/pub?output=csv",
      columns: { runNumber: 0, date: 1, group: 2, startTime: 3, hares: 4, location: 5, description: 6 },
      // no groupFilter — all rows pass through
      kennelTagRules: { default: "mh3-de" },
    };
    const adapter = new GoogleSheetsAdapter();
    const result = await adapter.fetch(makeSource({ config: config as unknown as null }));

    expect(result.events.length).toBe(2);
  });
});

// ── #1844 ampersand-safe regression guardrails ──
// An audit claimed OKissMe rows whose Theme contains "&" were dropped. They
// are NOT: the hand-rolled CSV parser treats "&" as a literal character and
// never HTML-decodes or splits on it. These fixtures pin that behavior so a
// future parser change can't regress it, and confirm a "&"-bearing row still
// routes correctly under a Munich-style groupFilter.
describe("GoogleSheetsAdapter.fetch — ampersand themes are not dropped (#1844)", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "test-key");
    mockedSafeFetch.mockReset();
  });

  it("ingests an OKissMe-shaped row whose Theme contains '&' with the verbatim title", async () => {
    // OKissMe layout: Number,Date,Time,Location,Address,Primary Hare,Other Hare,Theme
    const csv = [
      "Number,Date,Time,Location,Address,Primary Hare,Other Hare,Theme",
      `51,${testDateMDY},11:00 AM,Orlando,,Eat A Puss,,Birthday Girls & Ides of March - Toga Hash`,
      `52,${testDateMDY},11:00 AM,Orlando,,Slip,,No ampersand here`,
    ].join("\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const config: GoogleSheetsConfig = {
      sheetId: "okissme",
      csvUrl: "https://example.com/pub?output=csv",
      columns: { runNumber: 0, date: 1, location: 3, address: 4, hares: 5, title: 7 },
      kennelTagRules: { default: "okissme-h3" },
    };
    const adapter = new GoogleSheetsAdapter();
    const result = await adapter.fetch(makeSource({ config: config as unknown as null }));

    // The ampersand row is NOT dropped; both rows ingest.
    expect(result.events.map((e) => e.runNumber).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([51, 52]);
    const run51 = result.events.find((e) => e.runNumber === 51);
    expect(run51!.title).toBe("Birthday Girls & Ides of March - Toga Hash");
  });

  it("keeps a '&'-bearing MH3 row under groupFilter and still drops the sibling kennel", async () => {
    // The ampersand sits in both the routing-relevant fields (hares + notes)
    // of a filtered MH3 row. tokenizeGroupCell/cellMatchesFilter route on the
    // Group cell only, so the "&" is irrelevant to routing — the MH3 row stays
    // and the MASS H3 sibling is still filtered out (no PR #1623 regression).
    const csv = [
      "#,Date,Group,Start time,Hared by,Location,Notes",
      `930,${testDateMDY},MH3,15:00,Loose Nutz & Motörmouth,Englischer Garten,Beer & Pretzels trail`,
      `27,${testDateMDY},MASS H3,15:00,Bushy G,Munich,MASS H3 sibling`,
    ].join("\n");

    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse(csv));

    const config: GoogleSheetsConfig = {
      sheetId: "munich",
      csvUrl: "https://example.com/pub?output=csv",
      columns: { runNumber: 0, date: 1, group: 2, startTime: 3, hares: 4, location: 5, description: 6 },
      groupFilter: "MH3",
      kennelTagRules: { default: "mh3-de" },
    };
    const adapter = new GoogleSheetsAdapter();
    const result = await adapter.fetch(makeSource({ config: config as unknown as null }));

    expect(result.events.map((e) => e.runNumber)).toEqual([930]);
    expect(result.events[0].hares).toBe("Loose Nutz & Motörmouth");
    expect(result.events[0].description).toBe("Beer & Pretzels trail");
    expect(result.events[0].kennelTags[0]).toBe("mh3-de");
  });
});

// ── onAfter column + moon-name label (#2334, #2336, #2446, #2711) ──

describe("buildEventFromSheetRow — onAfter and moon name", () => {
  // Summit's layout: 0 run#, 1 SFM#/special, 2 date, 3 hares, 4 location, 6 notes, 7 on-after.
  const summitConfig: GoogleSheetsConfig = {
    sheetId: "summit",
    columns: { runNumber: 0, specialRun: 1, date: 2, hares: 3, location: 4, onAfter: 7, moonName: 6 },
    defaultTitle: "Summit",
    kennelTagRules: { default: "summit", specialRunMap: { ASSSH3: "asssh3" }, numericSpecialTag: "sfm" },
  };
  const build = (row: string[], cfg = summitConfig, date = "2026-06-15", groupLabel?: string) =>
    buildEventFromSheetRow(row, cfg, "https://example.com", date, groupLabel)!;
  const summitRow = (run: string, special: string, notes: string, onAfter: string) =>
    [run, special, "Mon 26-06-08", "Big Surprise", "Park", "16", notes, onAfter, "photos", "write-up"];

  it("maps the On-After cell to onAfter", () => {
    const event = build(summitRow("2425", "", "Sandwiches anyone?", "Mr. Jackson's"));
    expect(event.onAfter).toBe("Mr. Jackson's");
    expect(event.kennelTags).toEqual(["summit"]);
  });

  it("emits an explicit null for a blank or placeholder cell, never undefined", () => {
    for (const cell of ["", "?", "  "]) {
      const event = build(summitRow("2425", "", "", cell));
      expect(event.onAfter).toBeNull();
    }
  });

  it("leaves onAfter undefined when the column isn't configured", () => {
    const event = build(summitRow("2425", "", "", "Mr. Jackson's"), { ...summitConfig, columns: { ...summitConfig.columns, onAfter: undefined } });
    expect(event.onAfter).toBeUndefined();
  });
});

describe("GoogleSheetsAdapter.fetch — moon name becomes the title (#2336)", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "test-key");
    mockedSafeFetch.mockReset();
  });

  // Summit's layout: 0 run#, 1 SFM#/special, 2 date, 3 hares, 4 location, 6 notes, 7 on-after.
  const config: GoogleSheetsConfig = {
    sheetId: "summit",
    columns: { runNumber: 0, specialRun: 1, date: 2, hares: 3, location: 4, moonName: 6 },
    defaultTitle: "Summit",
    kennelTagRules: { default: "summit", numericSpecialTag: "sfm" },
  };
  const header = "SH3 #,SFM #,Date,Hares,Location,Pack,Notes,On-After";

  async function fetchEvents(rows: string[], c: GoogleSheetsConfig = config) {
    mockedSafeFetch
      .mockResolvedValueOnce(tabsResponse("2026-2027"))
      .mockResolvedValueOnce(mockFetchResponse([header, ...rows].join("\n")));
    const result = await new GoogleSheetsAdapter().fetch(makeSource({ config: c as unknown as null, scrapeDays: 365 }));
    return result.events;
  }
  async function run(rows: string[], c: GoogleSheetsConfig = config) {
    return new Map((await fetchEvents(rows, c)).map((e) => [`${e.kennelTags[0]}#${e.runNumber}`, e]));
  }

  it("titles a full-moon row with the moon its Notes name, and leaves the label alone", async () => {
    const byKey = await run([`2425,322,${dMonYY(3)},Hare,Park,16,Full Strawberry Moon (Micro Moon),?`]);
    const sfm = byKey.get("sfm#322");
    expect(sfm?.title).toBe("Strawberry Moon");
    expect(sfm?.eventLabel).toBeUndefined();
  });

  it("keeps the default title when the Notes name no moon, and on the host kennel's rows", async () => {
    const byKey = await run([
      `2425,,${dMonYY(3)},Hare,Park,16,Strawberry Moon,River Grille`,
      `2426,323,${dMonYY(10)},Hare,Park,16,Park in Middle Brook Park,#1 Bar`,
    ]);
    expect(byKey.get("summit#2425")?.title).toBe("Summit #2425");
    expect(byKey.get("sfm#323")?.title).toBe("Summit #323");
  });

  it("changes no title when moonName isn't configured", async () => {
    const byKey = await run(
      [`2425,322,${dMonYY(3)},Hare,Park,16,Wolf Moon,?`],
      { ...config, columns: { ...config.columns, moonName: undefined } },
    );
    expect(byKey.get("sfm#322")?.title).toBe("Summit #322");
  });

  it("keeps the default title on rows the sheet numbers two ways", async () => {
    // Run 322 sits on two dates in one tab: both rows are held back from the rollout.
    const events = await fetchEvents([
      `2425,322,${dMonYY(3)},Hare,Park,16,Wolf Moon,?`,
      `2426,322,${dMonYY(10)},Hare,Park,16,Wolf Moon,?`,
      `2427,323,${dMonYY(17)},Hare,Park,16,Snow Moon,?`,
    ]);
    expect(events.map((e) => e.title)).toEqual(["Summit #322", "Summit #322", "Snow Moon"]);
  });
});

describe("GoogleSheetsAdapter.fetch — columnHeaders guard (#2334)", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "test-key");
    mockedSafeFetch.mockReset();
  });

  // Two season tabs laid out differently: the newer tab's col 6 is "On-After", the
  // older tab (like Summit's 2009-10) has "Notes" at 5, "On-ON" at 6 and "Photos" at 7.
  const config: GoogleSheetsConfig = {
    sheetId: "summit",
    columns: { runNumber: 0, date: 1, hares: 2, location: 3, onAfter: 6 },
    columnHeaders: { onAfter: ["On-After", "On-On"] },
    kennelTagRules: { default: "summit" },
  };

  async function run(c: GoogleSheetsConfig) {
    const newer = [
      "Run#,Date,Hares,Location,Pack,Notes,On-After",
      `100,${dMonYY(1)},Fresh Hare,New Spot,16,n,River Grille`,
      `101,${dMonYY(8)},Next Hare,Next Spot,12,n,`,
    ].join("\n");
    const older = [
      "Run#,Date,Hares,Location,Notes,On-ON,Photos",
      `90,${dMonYY(-30)},Old Hare,Old Spot,n,Bar Cilento,Summit H3 album (Old Hare)`,
    ].join("\n");
    mockedSafeFetch
      .mockResolvedValueOnce(tabsResponse("2026-2027", "2009-10"))
      .mockResolvedValueOnce(mockFetchResponse(newer))
      .mockResolvedValueOnce(mockFetchResponse(older));
    return new GoogleSheetsAdapter().fetch(makeSource({ config: c as unknown as null, scrapeDays: 365 }));
  }

  it("reads the column in tabs whose header vouches for it, and skips it in tabs that don't", async () => {
    const result = await run(config);
    const byRun = new Map(result.events.map((e) => [e.runNumber, e]));
    expect(byRun.get(100)?.onAfter).toBe("River Grille");
    expect(byRun.get(101)?.onAfter).toBeNull();
    // Old tab: col 6 is "Photos" → never a venue; undefined preserves what's stored.
    expect(byRun.get(90)).toBeDefined();
    expect(byRun.get(90)?.onAfter).toBeUndefined();
  });

  it("trusts the bare index when no header guard is configured", async () => {
    const result = await run({ ...config, columnHeaders: undefined });
    expect(new Map(result.events.map((e) => [e.runNumber, e])).get(90)?.onAfter).toBe("Summit H3 album (Old Hare)");
  });
});

describe("GoogleSheetsAdapter.fetch — season-tab seams keep their fingerprint (#2334)", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "test-key");
    mockedSafeFetch.mockReset();
  });

  const config: GoogleSheetsConfig = {
    sheetId: "summit",
    columns: { runNumber: 0, date: 1, hares: 2, location: 3, onAfter: 5 },
    kennelTagRules: { default: "summit" },
  };
  const header = "Run#,Date,Hares,Location,Pack,On-After";

  async function runWith(c: GoogleSheetsConfig, newer: string[], older: string[]) {
    mockedSafeFetch
      .mockResolvedValueOnce(tabsResponse("2026-2027", "2025-2026"))
      .mockResolvedValueOnce(mockFetchResponse([header, ...newer].join("\n")))
      .mockResolvedValueOnce(mockFetchResponse([header, ...older].join("\n")));
    return new GoogleSheetsAdapter().fetch(makeSource({ config: c as unknown as null, scrapeDays: 365 }));
  }
  async function run(newer: string[], older: string[]) {
    const result = await runWith(config, newer, older);
    return new Map(result.events.map((e) => [`${e.runNumber ?? "-"}@${e.date}`, e]));
  }

  const d = (n: number) => offsetDate(n).toISOString().slice(0, 10);

  it("emits neither field for rows that two tabs number differently, and for both copies", async () => {
    // The older tab repeats the newer tab's first runs, one number off.
    const byKey = await run(
      [`100,${dMonYY(1)},Fresh,Spot,16,River Grille`, `101,${dMonYY(8)},Next,Spot,12,Pub A`],
      [`99,${dMonYY(-6)},Old,Spot,9,Old Pub`, `100,${dMonYY(8)},Next,Spot,12,Stale Pub`],
    );
    // 100@+1 and 101@+8 (newer) and 100@+8 (older) conflict on date or run number.
    for (const key of [`100@${d(1)}`, `101@${d(8)}`, `100@${d(8)}`]) {
      expect(byKey.get(key), key).toBeDefined();
      expect(byKey.get(key)?.onAfter, key).toBeUndefined();
    }
    // A row only one tab has keeps its venue.
    expect(byKey.get(`99@${d(-6)}`)?.onAfter).toBe("Old Pub");
  });

  it("leaves a double-header inside one tab alone", async () => {
    const byKey = await run(
      [`100,${dMonYY(1)},A,Spot,16,Pub A`, `101,${dMonYY(1)},B,Spot,12,Pub B`],
      [`99,${dMonYY(-6)},Old,Spot,9,Old Pub`],
    );
    expect(byKey.get(`100@${d(1)}`)?.onAfter).toBe("Pub A");
    expect(byKey.get(`101@${d(1)}`)?.onAfter).toBe("Pub B");
  });

  it("holds back a run number that one tab puts on two dates (two blocks numbered one apart)", async () => {
    // Summit's 2024-25 tab: a top block numbers 6/24 as #2291, a bottom block as #2292,
    // and the same #2292 is 7/1 in the top block. All in one tab.
    const byKey = await run(
      [
        `100,${dMonYY(1)},A,Spot,16,Pub A`,
        `101,${dMonYY(8)},B,Spot,12,Pub B`,
        `100,${dMonYY(8)},B,Spot,12,Stale Pub`,
        `105,${dMonYY(15)},C,Spot,12,Pub C`,
      ],
      [`99,${dMonYY(-6)},Old,Spot,9,Old Pub`],
    );
    for (const key of [`100@${d(1)}`, `100@${d(8)}`]) {
      expect(byKey.get(key)?.onAfter, key).toBeUndefined();
    }
    // 101@+8 shares a date with a held-back row in the same tab: a double-header, left alone.
    expect(byKey.get(`101@${d(8)}`)?.onAfter).toBe("Pub B");
    expect(byKey.get(`105@${d(15)}`)?.onAfter).toBe("Pub C");
    expect(byKey.get(`99@${d(-6)}`)?.onAfter).toBe("Old Pub");
  });

  it("withholds the on-after from every row when a tab fails to fetch, so seam rows can't slip through", async () => {
    // The older tab (which would reveal the seam) 500s; the newer tab's rows alone look conflict-free.
    mockedSafeFetch
      .mockResolvedValueOnce(tabsResponse("2026-2027", "2025-2026"))
      .mockResolvedValueOnce(mockFetchResponse([header, `100,${dMonYY(8)},Next,Spot,12,Pub A`].join("\n")))
      .mockResolvedValueOnce(mockFetchResponse("boom", false, 500));
    const result = await new GoogleSheetsAdapter().fetch(makeSource({ config: config as unknown as null, scrapeDays: 365 }));
    expect(result.errors.some((e) => e.includes("2025-2026"))).toBe(true);
    expect(result.events).toHaveLength(1);
    expect(result.events[0].onAfter).toBeUndefined();
  });

  it("changes nothing for a sheet that maps neither column", async () => {
    const result = await runWith(
      { ...config, columns: { ...config.columns, onAfter: undefined } },
      [`101,${dMonYY(8)},Next,Spot,12,Pub A`],
      [`100,${dMonYY(8)},Next,Spot,12,Stale Pub`],
    );
    expect(result.events).toHaveLength(2);
    expect(result.events.every((e) => e.onAfter === undefined)).toBe(true);
  });
});

// Fort Collins H3 (#3249): every Saturday of the year is dated up front, and one
// "Trail Number" column holds either the number or the name of an unnumbered run.
describe("Fort Collins H3 hareline layout (#3249)", () => {
  beforeEach(() => {
    vi.stubEnv("GOOGLE_CALENDAR_API_KEY", "test-key");
    mockedSafeFetch.mockReset();
  });
  afterEach(() => vi.unstubAllEnvs());

  const FCH3_CONFIG: GoogleSheetsConfig = {
    sheetId: "fch3-sheet",
    exportTabs: true,
    skipUnplannedRows: true,
    columns: { date: 0, runNumber: 1, title: 1, hares: 2, location: 4, description: 9 },
    kennelTagRules: { default: "fch3-co" },
  };
  const row = (...cells: string[]) => [...cells, ...Array(10 - cells.length).fill("")];
  const build = (cells: string[], config = FCH3_CONFIG) =>
    buildEventFromSheetRow(cells, config, "https://example.com", "2026-12-19");

  it("reads a numeric cell as the run number, never as the title", () => {
    const event = build(row("8/15/26", "311", "Bash"));
    expect(event).toMatchObject({ runNumber: 311, hares: "Bash" });
    expect(event?.title).toBeUndefined();
  });

  it("reads a text cell in the same column as the title of an unnumbered run", () => {
    expect(build(row("12/19/26", "Mismanagement hash", "Mismanagement"))).toMatchObject({
      title: "Mismanagement hash",
      runNumber: undefined,
      hares: "Mismanagement",
    });
  });

  it("keeps a row that names only its hares", () => {
    expect(build(row("11/28/26", "", "COMB and Merkin"))).toMatchObject({ hares: "COMB and Merkin" });
  });

  it.each([
    ["a date with nothing booked", row("12/26/26")],
    ["a note with no number and no hare", row("8/29/26", "TOUR DE FAT")],
  ])("skips %s", (_label, cells) => {
    expect(build(cells)).toBeNull();
  });

  it("still emits those rows for a sheet that has not opted in", () => {
    const event = build(row("12/26/26"), { ...FCH3_CONFIG, skipUnplannedRows: undefined });
    expect(event).toMatchObject({ date: "2026-12-19", hares: null });
  });

  it("reads each year tab through the export URL, which keeps text in a mostly-numeric column", async () => {
    const header = "Date,Trail Number,Hare(s),Co-Hare,Location,Type,Special,Terrain,Cash,Notes";
    mockedSafeFetch.mockImplementation(async (url: string | URL) => {
      const u = String(url);
      if (u.includes("sheets.googleapis.com")) {
        return mockFetchResponse(JSON.stringify({
          sheets: [
            { properties: { title: "2026", sheetId: 220194073 } },
            { properties: { title: "Haberdashery", sheetId: 1590903690 } },
            { properties: { title: "2027", sheetId: 0 } },
          ],
        }));
      }
      if (u.endsWith("/export?format=csv&gid=0")) {
        return mockFetchResponse([header, `${mdy(20)},315,Next Hare,,,,,,,`].join("\n"));
      }
      if (u.endsWith("/export?format=csv&gid=220194073")) {
        return mockFetchResponse([header, `${mdy(6)},Mismanagement hash,Mismanagement,,,,,,,`, `${mdy(13)},,,,,,,,,`].join("\n"));
      }
      return mockFetchResponse("unexpected", false, 404);
    });
    const result = await new GoogleSheetsAdapter().fetch(makeSource({ config: FCH3_CONFIG as unknown as null }), { days: 90 });
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => e.title ?? e.runNumber)).toEqual([315, "Mismanagement hash"]);
    expect(result.diagnosticContext).toMatchObject({ tabsProcessed: ["2027", "2026"] });
  });

  it("drops the location and notes of a tab whose columns have moved", async () => {
    // The live 2025 tab has a Title column that 2026 lacks, so index 4 is "Co-Hare Needed".
    mockedSafeFetch.mockResolvedValue(mockFetchResponse([
      "Date (insert),Trail Number (To be assigned),Hare(s),Title,Co-Hare Needed,Location (general),Type,Special Event?,Terrain,Hash Cash,Special Notes",
      `${mdy(0)},287,A Hare,,No,Ft Collins,TBD,,,7,Bring a friend`,
    ].join("\n")));
    const config = {
      ...FCH3_CONFIG,
      gid: 0,
      columnHeaders: { location: ["Location (general)"], description: ["Special Notes"] },
    };
    const result = await new GoogleSheetsAdapter().fetch(makeSource({ config: config as unknown as null }));
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ runNumber: 287, hares: "A Hare" });
    expect(result.events[0].location).toBeUndefined();
    expect(result.events[0].description).toBeUndefined();
  });
});

describe("DeMon H3 hareline layout: year-less M/D dates (#3407)", () => {
  const TODAY = new Date("2026-12-18T12:00:00Z");
  const MONDAY = 1;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(TODAY);
    mockedSafeFetch.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  const readOne = (cell: string, today = TODAY, weekday = MONDAY) =>
    resolveYearlessDates([["Date"], [cell]], 0, weekday, today).get(1);

  it.each([
    ["11/17", "2025-11-17"],
    ["12/7", "2026-12-07"],
    ["1/4", "2027-01-04"],
    ["4/26", "2027-04-26"],
  ])("reads %s as the Monday %s", (cell, expected) => {
    expect(readOne(cell)).toBe(expected);
  });

  it.each([
    ["2/30", "an invalid date"],
    ["11/19", "a date that is never a Monday in 2023–2027"],
  ])("rejects %s (%s)", (cell) => {
    expect(readOne(cell)).toBeNull();
  });

  it("leaves M/D unread for a sheet that has not opted in", () => {
    expect(parseDate("11/17", TODAY)).toBeNull();
  });

  const DEMON_CONFIG: GoogleSheetsConfig = {
    sheetId: "anonymous",
    csvUrl: "https://docs.google.com/spreadsheets/d/e/XXXXX/pub?gid=0&single=true&output=csv",
    skipRows: 1,
    columns: { date: 1, runNumber: 2, hares: 3, title: 4 },
    columnHeaders: { runNumber: ["Run #"], title: ["Theme / Name"] },
    kennelTagRules: { default: "demon-h3" },
    yearlessWeekday: MONDAY,
    requireRunNumber: true,
    skipUnplannedRows: ["hares", "title"],
  };

  it("reads the live layout: skips the cancelled week, the projected slots and TBD themes", async () => {
    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse([
      "0,,,,",
      ",Date,Run #,Hare(s),Theme / Name",
      ",11/17,1,Harry Squatter,The First One",
      ",11/24,2,A Girl Named Steve,Belle Isle Be Damned",
      ",12/22,,No Trail,",
      ",12/29,6,A Girl Named Steve,TBD",
      ",1/5,7,Harry Squatter & Hairy Tramp Stamp,TBD",
      ",2/16,13,,",
    ].join("\n")));
    const result = await new GoogleSheetsAdapter().fetch(
      makeSource({ config: DEMON_CONFIG as unknown as null }),
      { days: 800 },
    );
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => [e.date, e.runNumber, e.hares, e.title])).toEqual([
      ["2025-11-17", 1, "Harry Squatter", "The First One"],
      ["2025-11-24", 2, "A Girl Named Steve", "Belle Isle Be Damned"],
      ["2025-12-29", 6, "A Girl Named Steve", undefined],
      ["2026-01-05", 7, "Harry Squatter & Hairy Tramp Stamp", undefined],
    ]);
  });

  it("reports a year-less date that is not a Monday instead of dropping it silently", async () => {
    mockedSafeFetch.mockResolvedValueOnce(mockFetchResponse([
      "0,,,,",
      ",Date,Run #,Hare(s),Theme / Name",
      ",11/19,60,Someone,A Theme",
    ].join("\n")));
    const result = await new GoogleSheetsAdapter().fetch(
      makeSource({ config: DEMON_CONFIG as unknown as null }),
      { days: 800 },
    );
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]); // a parse error, which does not fail the scrape
    expect(result.errorDetails?.parse).toHaveLength(1);
    expect(result.errorDetails?.parse?.[0].error).toContain('"11/19"');
  });

  it("reads each row's year from the row below it, so old rows keep their year", () => {
    const rows = [["Date"], ["11/17"], ["4/6"], ["8/3"], ["12/7"], ["4/26"]];
    // Years ahead, "11/17" is a Monday in none of 2027–2031 and the window alone would fail it.
    const dates = resolveYearlessDates(rows, 0, MONDAY, new Date("2030-06-01T12:00:00Z"));
    expect([...dates.entries()].sort((a, b) => a[0] - b[0]).map(([, d]) => d)).toEqual([
      "2025-11-17", "2026-04-06", "2026-08-03", "2026-12-07", "2027-04-26",
    ]);
  });

  it("marks a row off the weekday and reads the rows above it from the last good one", () => {
    const rows = [["Date"], ["12/1"], ["12/9"], ["12/15"]];
    const dates = resolveYearlessDates(rows, 0, MONDAY, TODAY);
    expect(dates.get(3)).toBe("2025-12-15");
    expect(dates.get(2)).toBeNull();
    expect(dates.get(1)).toBe("2025-12-01");
  });

  it("finds a Feb 29 behind a non-leap year", () => {
    expect(readOne("2/29", new Date("2027-06-01T12:00:00Z"), 4)).toBe("2024-02-29");
  });
});
