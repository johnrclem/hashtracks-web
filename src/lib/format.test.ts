import { describe, it, expect } from "vitest";
import {
  scheduleInSentence,
  formatTime,
  formatTimeCompact,
  participationLevelLabel,
  participationLevelAbbrev,
  parseParticipationLevel,
  PARTICIPATION_LEVELS,
  regionAbbrev,
  regionColorClasses,
  formatDateShort,
  formatDateMedium,
  formatDateRange,
  formatSchedule,
  instagramUrl,
  twitterUrl,
  displayDomain,
  getLabelForUrl,
  stripMarkdown,
  stripUrlsFromText,
  formatRelativeTime,
  parseList,
  parseRegionParam,
  collectKennelWeekdays,
  collectKennelFrequencies,
  groupEventsByDate,
  isMultiDayEvent,
  spansMultipleDays,
} from "./format";

describe("formatTime", () => {
  it("converts 24h to 12h AM", () => {
    expect(formatTime("09:00")).toBe("9:00 AM");
  });
  it("converts 24h to 12h PM", () => {
    expect(formatTime("14:30")).toBe("2:30 PM");
  });
  it("handles midnight", () => {
    expect(formatTime("00:00")).toBe("12:00 AM");
  });
  it("handles noon", () => {
    expect(formatTime("12:00")).toBe("12:00 PM");
  });
});

describe("formatTimeCompact", () => {
  it("omits minutes when :00", () => {
    expect(formatTimeCompact("19:00")).toBe("7pm");
  });
  it("includes minutes when non-zero", () => {
    expect(formatTimeCompact("14:30")).toBe("2:30pm");
  });
  it("handles morning", () => {
    expect(formatTimeCompact("09:00")).toBe("9am");
  });
});

describe("participationLevelLabel", () => {
  it("returns display label for known level", () => {
    expect(participationLevelLabel("BAG_HERO")).toBe("Bag Hero");
  });
  it("returns raw value for unknown level", () => {
    expect(participationLevelLabel("UNKNOWN")).toBe("UNKNOWN");
  });
});

describe("participationLevelAbbrev", () => {
  it("returns abbreviation for known level", () => {
    expect(participationLevelAbbrev("DRINK_CHECK")).toBe("DC");
  });
});

describe("parseParticipationLevel", () => {
  it("returns valid level as-is", () => {
    expect(parseParticipationLevel("HARE")).toBe("HARE");
  });
  it("returns RUN for undefined", () => {
    expect(parseParticipationLevel(undefined)).toBe("RUN");
  });
  it("returns RUN for invalid string", () => {
    expect(parseParticipationLevel("INVALID_LEVEL")).toBe("RUN");
  });
  it("returns RUN for empty string", () => {
    expect(parseParticipationLevel("")).toBe("RUN");
  });
  it("accepts all known levels", () => {
    for (const level of PARTICIPATION_LEVELS) {
      expect(parseParticipationLevel(level)).toBe(level);
    }
  });
});

describe("regionAbbrev", () => {
  it("returns abbreviation for known region", () => {
    expect(regionAbbrev("New York City, NY")).toBe("NYC");
  });
  it("returns raw string for unknown region", () => {
    expect(regionAbbrev("Unknown Region")).toBe("Unknown Region");
  });
});

describe("regionColorClasses", () => {
  it("returns classes for known region", () => {
    expect(regionColorClasses("Boston, MA")).toContain("bg-red-200");
  });
  it("returns gray fallback for unknown region", () => {
    expect(regionColorClasses("Unknown")).toContain("bg-gray-200");
  });
});

describe("formatDateShort", () => {
  it("formats UTC noon date to short display", () => {
    expect(formatDateShort("2026-02-18T12:00:00.000Z")).toBe("Wed, Feb 18");
  });
  it("handles different months", () => {
    expect(formatDateShort("2026-07-04T12:00:00.000Z")).toBe("Sat, Jul 4");
  });
  it("uses UTC to avoid date shift", () => {
    // A date stored as UTC noon should not shift to previous day
    expect(formatDateShort("2026-01-01T12:00:00.000Z")).toBe("Thu, Jan 1");
  });
});

describe("formatDateMedium", () => {
  it("formats UTC noon date with the year", () => {
    expect(formatDateMedium("2026-02-18T12:00:00.000Z")).toBe("Feb 18, 2026");
  });
  it("uses UTC to avoid date shift", () => {
    expect(formatDateMedium("2026-01-01T00:30:00.000Z")).toBe("Jan 1, 2026");
  });
});

describe("formatDateRange (#1560)", () => {
  // Table-driven per memory feedback_it_each_for_sonar_cpd.md — same shape
  // shows up 5×, so a single it() with shared boilerplate would trip CPD.
  it.each([
    {
      label: "single day (no endIso)",
      start: "2026-05-14T12:00:00.000Z",
      end: undefined,
      expected: "Thu, May 14",
    },
    {
      label: "single day (endIso null)",
      start: "2026-05-14T12:00:00.000Z",
      end: null,
      expected: "Thu, May 14",
    },
    {
      label: "single day (endIso === startIso)",
      start: "2026-05-14T12:00:00.000Z",
      end: "2026-05-14T12:00:00.000Z",
      expected: "Thu, May 14",
    },
    {
      label: "same month — SFH3 Bay 2 Blackout",
      start: "2026-05-14T12:00:00.000Z",
      end: "2026-05-17T12:00:00.000Z",
      expected: "May 14 – 17",
    },
    {
      label: "cross-month",
      start: "2026-05-30T12:00:00.000Z",
      end: "2026-06-01T12:00:00.000Z",
      expected: "May 30 – Jun 1",
    },
    {
      label: "cross-year (NYE campout)",
      start: "2026-12-30T12:00:00.000Z",
      end: "2027-01-02T12:00:00.000Z",
      expected: "Dec 30, 2026 – Jan 2, 2027",
    },
  ])("$label → $expected", ({ start, end, expected }) => {
    expect(formatDateRange(start, end)).toBe(expected);
  });

  it("uses en-dash (U+2013), never a hyphen", () => {
    const result = formatDateRange("2026-05-14T12:00:00.000Z", "2026-05-17T12:00:00.000Z");
    expect(result).toContain("–"); // en-dash
    expect(result).not.toContain(" - "); // hyphen-as-separator
  });

  it("falls back to formatDateShort on malformed endIso (defensive)", () => {
    expect(formatDateRange("2026-05-14T12:00:00.000Z", "not-a-date")).toBe("Thu, May 14");
  });

  it("collapses to single-day when endIso is earlier than startIso (defensive)", () => {
    // Adapter bug or upstream data corruption shouldn't surface as "May 14 – 10".
    expect(formatDateRange("2026-05-14T12:00:00.000Z", "2026-05-10T12:00:00.000Z")).toBe("Thu, May 14");
  });
});

describe("formatSchedule", () => {
  it("returns null when no fields populated", () => {
    expect(formatSchedule({})).toBeNull();
  });
  it("returns null when all fields are null", () => {
    expect(formatSchedule({ scheduleDayOfWeek: null, scheduleTime: null, scheduleFrequency: null })).toBeNull();
  });
  it("formats all three fields", () => {
    expect(formatSchedule({
      scheduleDayOfWeek: "Wednesday",
      scheduleTime: "7:00 PM",
      scheduleFrequency: "Weekly",
    })).toBe("Wednesdays at 7:00 PM · Weekly");
  });
  it("formats day + time only", () => {
    expect(formatSchedule({
      scheduleDayOfWeek: "Saturday",
      scheduleTime: "2:00 PM",
    })).toBe("Saturdays at 2:00 PM");
  });
  it("formats day + frequency only", () => {
    expect(formatSchedule({
      scheduleDayOfWeek: "Saturday",
      scheduleFrequency: "Biweekly",
    })).toBe("Saturdays · Biweekly");
  });
  it("formats frequency only", () => {
    expect(formatSchedule({ scheduleFrequency: "Monthly" })).toBe("Monthly");
  });
  it("formats time only", () => {
    expect(formatSchedule({ scheduleTime: "7:00 PM" })).toBe("7:00 PM");
  });
  it("pluralizes all seven day names correctly", () => {
    const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    for (const day of days) {
      expect(formatSchedule({ scheduleDayOfWeek: day })).toBe(day + "s");
    }
  });
  it("does not pluralize non-weekday day text (e.g. KLFMH3 'Varies' #1538)", () => {
    expect(
      formatSchedule({
        scheduleDayOfWeek: "Varies",
        scheduleTime: "6:00 PM",
        scheduleFrequency: "Monthly",
      }),
    ).toBe("Varies at 6:00 PM · Monthly");
  });

  // Multi-cadence path (#1390): scheduleRules overrides the flat fields.
  describe("scheduleRules (multi-cadence path)", () => {
    it("renders a single weekly slot with label hint", () => {
      expect(
        formatSchedule({
          scheduleRules: [
            { rrule: "FREQ=WEEKLY;BYDAY=WE", startTime: "18:30", label: "Summer" },
          ],
        }),
      ).toBe("Wednesdays at 6:30 PM (Summer)");
    });

    it("names the week a kennel doesn't run (#3097)", () => {
      expect(
        formatSchedule({ scheduleRules: [{ rrule: "FREQ=WEEKLY;BYDAY=WE;X-SKIP-NTH=1", startTime: "18:30" }] }),
      ).toBe("Wednesdays except the 1st Wednesday of the month at 6:30 PM");
    });

    it("says 'Every other' for a fortnightly rule (#2998)", () => {
      expect(
        formatSchedule({ scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO", startTime: "19:30" }] }),
      ).toBe("Every other Monday at 7:30 PM");
    });

    it("names a longer weekly interval", () => {
      expect(formatSchedule({ scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=3;BYDAY=SA" }] })).toBe(
        "Every 3 weeks on Saturdays",
      );
    });

    it("adds the month interval to a monthly rule", () => {
      expect(formatSchedule({ scheduleRules: [{ rrule: "FREQ=MONTHLY;INTERVAL=2;BYDAY=1SA" }] })).toBe(
        "1st Saturday, every other month",
      );
      expect(formatSchedule({ scheduleRules: [{ rrule: "FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=15" }] })).toBe(
        "15th of the month, every 3 months",
      );
    });

    it("keeps a rule's label", () => {
      expect(
        formatSchedule({
          scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=TH", startTime: "18:30", label: "Alternate Thursday city social (TITs)" }],
        }),
      ).toBe("Every other Thursday at 6:30 PM (Alternate Thursday city social (TITs))");
    });

    it("renders seasonal hint with month range", () => {
      expect(
        formatSchedule({
          scheduleRules: [
            { rrule: "FREQ=WEEKLY;BYDAY=WE", startTime: "18:30", label: "Summer", validFrom: "03-01", validUntil: "10-31" },
          ],
        }),
      ).toBe("Wednesdays at 6:30 PM (Summer, Mar–Oct)");
    });

    it("joins two cadences with ' / ' in displayOrder", () => {
      expect(
        formatSchedule({
          scheduleRules: [
            { rrule: "FREQ=WEEKLY;BYDAY=SA", startTime: "15:00", label: "Winter", validFrom: "11-01", validUntil: "02-28", displayOrder: 1 },
            { rrule: "FREQ=WEEKLY;BYDAY=WE", startTime: "18:30", label: "Summer", validFrom: "03-01", validUntil: "10-31", displayOrder: 0 },
          ],
        }),
      ).toBe("Wednesdays at 6:30 PM (Summer, Mar–Oct) / Saturdays at 3:00 PM (Winter, Nov–Feb)");
    });

    it("renders monthly nth-weekday RRULE (Hebe-style 1st Saturday)", () => {
      expect(
        formatSchedule({
          scheduleRules: [
            { rrule: "FREQ=MONTHLY;BYDAY=1SA", startTime: "15:00", label: "Monthly" },
          ],
        }),
      ).toBe("1st Saturday at 3:00 PM (Monthly)");
    });

    it("renders monthly by-month-day RRULE", () => {
      expect(
        formatSchedule({
          scheduleRules: [
            { rrule: "FREQ=MONTHLY;BYMONTHDAY=15", startTime: "19:00" },
          ],
        }),
      ).toBe("15th of the month at 7:00 PM");
    });

    it("dedupes identical rendered display strings before joining (#1486)", () => {
      // Two ScheduleRule rows with the same RRULE + startTime but different
      // `source` enums (STATIC_SCHEDULE from Pass 1 + SEED_DATA from Pass 2)
      // render identically. Without the dedupe, the join produces
      // "Mondays at 6:00 PM / Mondays at 6:00 PM" (the HHHS symptom in #1475).
      expect(
        formatSchedule({
          scheduleRules: [
            { rrule: "FREQ=WEEKLY;BYDAY=MO", startTime: "18:00", displayOrder: 0 },
            { rrule: "FREQ=WEEKLY;BYDAY=MO", startTime: "18:00", displayOrder: 1 },
          ],
        }),
      ).toBe("Mondays at 6:00 PM");
    });

    it("drops bare-day fragment subsumed by a peer with the same day + time (#1552 LRH3)", () => {
      // LRH3 symptom: 3 ScheduleRule rows render as "Wednesdays at 7:00 PM /
      // Sundays at 3:00 PM / Sundays". The bare-day "Sundays" peer comes from
      // a stale row with `startTime: null` and is redundant. Drop it.
      expect(
        formatSchedule({
          scheduleRules: [
            { rrule: "FREQ=WEEKLY;BYDAY=WE", startTime: "19:00", displayOrder: 0 },
            { rrule: "FREQ=WEEKLY;BYDAY=SU", startTime: "15:00", displayOrder: 1 },
            { rrule: "FREQ=WEEKLY;BYDAY=SU", startTime: null, displayOrder: 2 },
          ],
        }),
      ).toBe("Wednesdays at 7:00 PM / Sundays at 3:00 PM");
    });

    it("keeps standalone bare-day fragment when no peer with that day has a time (#1552 boundary)", () => {
      // Defensive: if "Sundays" is the only Sunday slot, keep it. The dedupe
      // only fires when a more-specific peer subsumes the bare-day fragment.
      expect(
        formatSchedule({
          scheduleRules: [
            { rrule: "FREQ=WEEKLY;BYDAY=WE", startTime: "19:00", displayOrder: 0 },
            { rrule: "FREQ=WEEKLY;BYDAY=SU", startTime: null, displayOrder: 1 },
          ],
        }),
      ).toBe("Wednesdays at 7:00 PM / Sundays");
    });

    it("keeps distinct cadences after dedupe (only removes exact-string duplicates)", () => {
      // Same RRULE but different startTime → different rendered strings → both kept.
      expect(
        formatSchedule({
          scheduleRules: [
            { rrule: "FREQ=WEEKLY;BYDAY=MO", startTime: "18:00", displayOrder: 0 },
            { rrule: "FREQ=WEEKLY;BYDAY=MO", startTime: "19:00", displayOrder: 1 },
          ],
        }),
      ).toBe("Mondays at 6:00 PM / Mondays at 7:00 PM");
    });

    it("drops a day-less sentinel-RRULE slot instead of rendering a bare 'at <time>' fragment (#2373 t3h3-nz)", () => {
      // t3h3-nz has two ScheduleRule rows: a real STATIC_SCHEDULE rule
      // (FREQ=MONTHLY;BYDAY=2TH → "2nd Thursday") and a CADENCE=… sentinel
      // (Pass-2 backfill) that describeRruleDay can't summarize. The sentinel
      // must NOT render as a standalone "at 6:30 PM" fragment appended after
      // the real rule.
      expect(
        formatSchedule({
          scheduleRules: [
            { rrule: "FREQ=MONTHLY;BYDAY=2TH", startTime: "18:30", displayOrder: 0 },
            { rrule: "CADENCE=MONTHLY;BYDAY=TH", startTime: "18:30", displayOrder: 1 },
          ],
        }),
      ).toBe("2nd Thursday at 6:30 PM");
    });

    it("falls through to flat fields when scheduleRules is an empty array", () => {
      expect(
        formatSchedule({
          scheduleDayOfWeek: "Wednesday",
          scheduleFrequency: "Weekly",
          scheduleRules: [],
        }),
      ).toBe("Wednesdays · Weekly");
    });

    it("falls through to flat fields when scheduleRules is null", () => {
      expect(
        formatSchedule({
          scheduleDayOfWeek: "Wednesday",
          scheduleFrequency: "Weekly",
          scheduleRules: null,
        }),
      ).toBe("Wednesdays · Weekly");
    });

    it("scheduleRules overrides flat fields when both are present (migration path)", () => {
      // A kennel that has Pass 3 entries AND legacy flat fields populated:
      // scheduleRules wins. Legacy flat-field rendering is the fallback only
      // when scheduleRules is absent.
      expect(
        formatSchedule({
          scheduleDayOfWeek: "Wednesday",
          scheduleTime: "7:00 PM",
          scheduleFrequency: "Weekly",
          scheduleRules: [
            { rrule: "FREQ=WEEKLY;BYDAY=SA", startTime: "15:00", label: "Winter" },
          ],
        }),
      ).toBe("Saturdays at 3:00 PM (Winter)");
    });

    it("returns null when slot has unrecognized RRULE and no other content + no flat-field fallback", () => {
      // FREQ=LUNAR isn't a calendar-rule shape describeRruleDay handles, and
      // there's no time/label or flat field to fall through to.
      expect(
        formatSchedule({
          scheduleRules: [{ rrule: "FREQ=LUNAR" }],
        }),
      ).toBeNull();
    });

    it("rejects multi-day BYDAY as unrenderable (lockstep with KennelDirectory filter)", () => {
      // `BYDAY=SA,SU` isn't a shape describeRruleDay handles. With no other
      // content and no flat fields, the formatter returns null.
      expect(
        formatSchedule({
          scheduleRules: [{ rrule: "FREQ=WEEKLY;BYDAY=SA,SU" }],
        }),
      ).toBeNull();
    });

    it("falls back to legacy flat fields when scheduleRules are present but unrenderable", () => {
      // Codex review on PR #1406: a kennel with `scheduleRules` that fail to
      // render AND valid legacy flat fields should NOT render empty. The
      // legacy display is the safety net for that case.
      expect(
        formatSchedule({
          scheduleDayOfWeek: "Saturday",
          scheduleFrequency: "Monthly",
          scheduleRules: [{ rrule: "FREQ=LUNAR" }],
        }),
      ).toBe("Saturdays · Monthly");
    });
  });
});

describe("instagramUrl", () => {
  it("builds URL from handle without @", () => {
    expect(instagramUrl("londonhash")).toBe("https://instagram.com/londonhash");
  });
  it("strips leading @ from handle", () => {
    expect(instagramUrl("@londonhash")).toBe("https://instagram.com/londonhash");
  });
});

describe("twitterUrl", () => {
  it("builds URL from handle without @", () => {
    expect(twitterUrl("sfh3")).toBe("https://x.com/sfh3");
  });
  it("strips leading @ from handle", () => {
    expect(twitterUrl("@sfh3")).toBe("https://x.com/sfh3");
  });
});

describe("displayDomain", () => {
  it("extracts hostname from URL", () => {
    expect(displayDomain("https://hashnyc.com/events")).toBe("hashnyc.com");
  });
  it("strips www prefix", () => {
    expect(displayDomain("https://www.facebook.com/groups/nychash")).toBe("facebook.com");
  });
  it("returns raw string on invalid URL", () => {
    expect(displayDomain("not-a-url")).toBe("not-a-url");
  });
});

describe("getLabelForUrl", () => {
  it.each([
    ["https://calendar.google.com/calendar/event?eid=abc123", "Google Calendar"],
    ["https://www.google.com/calendar/event?eid=abc123", "Google Calendar"],
    ["https://www.facebook.com/profile.php?id=100063637060523", "Facebook"],
    ["https://hashrego.com/events/bfmh3-agm-2026", "Hash Rego"],
    ["https://www.meetup.com/some-hash/events/123", "Meetup"],
    ["https://docs.google.com/spreadsheets/d/abc/edit", "Google Sheets"],
    ["https://somehash.blogspot.com/2026/03/run-42.html", "Blogspot"],
    ["https://hangoverhash.digitalpress.blog/214/", "DigitalPress"],
  ])("derives label for %s → %s", (url, expected) => {
    expect(getLabelForUrl(url)).toBe(expected);
  });

  it("does not treat google.com non-calendar paths as Google Calendar", () => {
    expect(getLabelForUrl("https://www.google.com/search?q=hash")).toBe("google.com");
  });
  it("rejects spoofed subdomains", () => {
    expect(getLabelForUrl("https://facebook.com.evil.com/phish")).toBe("facebook.com.evil.com");
    expect(getLabelForUrl("https://calendar.google.com.attacker.com/")).toBe("calendar.google.com.attacker.com");
  });
  it("falls back to bare hostname for unknown domains", () => {
    expect(getLabelForUrl("https://hashnyc.com/events")).toBe("hashnyc.com");
  });
  it("strips www. from fallback hostname", () => {
    expect(getLabelForUrl("https://www.ewh3.com/2026/02/trail-1506/")).toBe("ewh3.com");
  });
  it("returns 'Source' for unparseable URLs", () => {
    expect(getLabelForUrl("not-a-url")).toBe("Source");
  });
  it("preserves existing descriptive label", () => {
    expect(getLabelForUrl("https://hashrego.com/events/foo", "Hash Rego")).toBe("Hash Rego");
  });
  it("overrides generic 'Source' label with derived label", () => {
    expect(getLabelForUrl("https://www.facebook.com/groups/h3", "Source")).toBe("Facebook");
  });
  it("derives label when existing label is null or undefined", () => {
    expect(getLabelForUrl("https://meetup.com/hash/events/1", null)).toBe("Meetup");
    expect(getLabelForUrl("https://meetup.com/hash/events/1", undefined)).toBe("Meetup");
  });
});

describe("stripMarkdown", () => {
  it("strips **bold** markers", () => {
    expect(stripMarkdown("This is **bold** text")).toBe("This is bold text");
  });
  it("strips *italic* markers", () => {
    expect(stripMarkdown("This is *italic* text")).toBe("This is italic text");
  });
  it("converts *** separators to visual breaks", () => {
    expect(stripMarkdown("Section one\n***\nSection two")).toBe("Section one\n\nSection two");
  });
  it("strips markdown links preserving text", () => {
    expect(stripMarkdown("[Click here](https://example.com)")).toBe("Click here");
  });
  it("strips heading markers", () => {
    expect(stripMarkdown("## Heading\nContent")).toBe("Heading\nContent");
  });
  it("strips blockquote markers", () => {
    expect(stripMarkdown("> Quoted text")).toBe("Quoted text");
  });
  it("strips list markers", () => {
    expect(stripMarkdown("- Item one\n- Item two")).toBe("Item one\nItem two");
  });
  it("collapses excess blank lines", () => {
    expect(stripMarkdown("A\n\n\n\nB")).toBe("A\n\nB");
  });
  it("trims whitespace", () => {
    expect(stripMarkdown("  hello  ")).toBe("hello");
  });
});

describe("stripUrlsFromText", () => {
  it("removes URLs from text", () => {
    expect(stripUrlsFromText("Meet at https://maps.app.goo.gl/xyz the pub")).toBe("Meet at the pub");
  });
  it("returns empty string trimmed when only URL", () => {
    expect(stripUrlsFromText("https://maps.google.com/foo")).toBe("");
  });
  it("collapses multiple spaces after removal", () => {
    expect(stripUrlsFromText("Start https://example.com end")).toBe("Start end");
  });
  it("returns plain text unchanged", () => {
    expect(stripUrlsFromText("The Pub, Boston, MA")).toBe("The Pub, Boston, MA");
  });
});

describe("formatRelativeTime", () => {
  const NOW = new Date("2026-03-27T12:00:00Z").getTime();

  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
  afterEach(() => { vi.useRealTimers(); });

  it("returns 'just now' for < 1 minute ago", () => {
    expect(formatRelativeTime(new Date(NOW - 30_000))).toBe("just now");
  });
  it("returns minutes for < 1 hour ago", () => {
    expect(formatRelativeTime(new Date(NOW - 5 * 60_000))).toBe("5m ago");
  });
  it("returns hours for < 24 hours ago", () => {
    expect(formatRelativeTime(new Date(NOW - 3 * 3_600_000))).toBe("3h ago");
  });
  it("returns days for < 7 days ago", () => {
    expect(formatRelativeTime(new Date(NOW - 2 * 86_400_000))).toBe("2d ago");
  });
  it("returns formatted date at exactly 7 days", () => {
    expect(formatRelativeTime(new Date(NOW - 7 * 86_400_000))).toMatch(/Mar 20/);
  });
  it("returns formatted date for >= 7 days ago", () => {
    expect(formatRelativeTime(new Date("2026-02-18T12:00:00Z"))).toMatch(/Feb 18/);
  });
  it("accepts ISO string input", () => {
    expect(formatRelativeTime(new Date(NOW - 10 * 60_000).toISOString())).toBe("10m ago");
  });
});

describe("parseList", () => {
  it("returns [] for null", () => {
    expect(parseList(null)).toEqual([]);
  });
  it("returns [] for empty string", () => {
    expect(parseList("")).toEqual([]);
  });
  it("returns [] for whitespace-only string", () => {
    expect(parseList("   ")).toEqual([]);
  });
  it("returns single plain value", () => {
    expect(parseList("Mon")).toEqual(["Mon"]);
  });
  it("splits pipe-delimited plain values", () => {
    expect(parseList("Mon|Tue")).toEqual(["Mon", "Tue"]);
  });
  it("trims whitespace around pipe-delimited segments", () => {
    expect(parseList("Mon | Tue")).toEqual(["Mon", "Tue"]);
  });
  it("splits comma-delimited values (legacy days/kennels backward compat)", () => {
    expect(parseList("Mon,Tue")).toEqual(["Mon", "Tue"]);
  });
});

describe("parseRegionParam", () => {
  it("returns [] for null", () => {
    expect(parseRegionParam(null)).toEqual([]);
  });
  it("returns [] for empty string", () => {
    expect(parseRegionParam("")).toEqual([]);
  });
  it("returns [] for whitespace-only string", () => {
    expect(parseRegionParam("   ")).toEqual([]);
  });
  it("returns single region name with comma intact", () => {
    expect(parseRegionParam("Boston, MA")).toEqual(["Boston, MA"]);
  });
  it("splits pipe-delimited region names containing commas", () => {
    expect(parseRegionParam("Boston, MA|Cambridge, MA")).toEqual(["Boston, MA", "Cambridge, MA"]);
  });
  it("trims whitespace around pipe-delimited region segments", () => {
    expect(parseRegionParam("Boston, MA | NYC")).toEqual(["Boston, MA", "NYC"]);
  });
  it("returns single plain value", () => {
    expect(parseRegionParam("NYC")).toEqual(["NYC"]);
  });
});

describe("collectKennelWeekdays", () => {
  it("returns the flat scheduleDayOfWeek when scheduleRules is absent", () => {
    expect(collectKennelWeekdays({ scheduleDayOfWeek: "Saturday" })).toEqual(["Saturday"]);
    expect(collectKennelWeekdays({ scheduleDayOfWeek: "Saturday / Sunday" })).toEqual(["Saturday", "Sunday"]);
  });

  it("returns the union of flat field + scheduleRules BYDAY tokens", () => {
    expect(
      collectKennelWeekdays({
        scheduleDayOfWeek: "Wednesday",
        scheduleRules: [
          { rrule: "FREQ=WEEKLY;BYDAY=SA" },
          { rrule: "FREQ=MONTHLY;BYDAY=1SU" },
        ],
      }),
    ).toEqual(["Wednesday", "Saturday", "Sunday"]);
  });

  it("deduplicates when flat field equals a scheduleRules BYDAY token", () => {
    expect(
      collectKennelWeekdays({
        scheduleDayOfWeek: "Saturday",
        scheduleRules: [{ rrule: "FREQ=WEEKLY;BYDAY=SA" }],
      }),
    ).toEqual(["Saturday"]);
  });

  it("rejects multi-day BYDAY (BYDAY=SA,SU) so filter/display stay in lockstep", () => {
    expect(
      collectKennelWeekdays({
        scheduleRules: [{ rrule: "FREQ=WEEKLY;BYDAY=SA,SU" }],
      }),
    ).toEqual([]);
  });

  it("returns empty array when nothing is populated", () => {
    expect(collectKennelWeekdays({})).toEqual([]);
  });

  it("includes the weekday from a LOW CADENCE sentinel (#2310 follow-up)", () => {
    expect(
      collectKennelWeekdays({
        scheduleRules: [{ rrule: "CADENCE=WEEKLY;BYDAY=SU" }],
      }),
    ).toEqual(["Sunday"]);
  });

  it("unions a dated MEDIUM rule with a LOW CADENCE sentinel (Desert H3 mixed cadence)", () => {
    expect(
      collectKennelWeekdays({
        scheduleRules: [
          { rrule: "FREQ=WEEKLY;BYDAY=MO" },
          { rrule: "CADENCE=WEEKLY;BYDAY=SU" },
        ],
      }),
    ).toEqual(["Monday", "Sunday"]);
  });

  it("matches BIWEEKLY/MONTHLY CADENCE sentinels too", () => {
    expect(
      collectKennelWeekdays({
        scheduleRules: [{ rrule: "CADENCE=BIWEEKLY;BYDAY=TH" }],
      }),
    ).toEqual(["Thursday"]);
  });

  it("matches monthly nth-weekday CADENCE sentinels (e.g. 1SA, -1FR)", () => {
    expect(
      collectKennelWeekdays({
        scheduleRules: [{ rrule: "CADENCE=MONTHLY;BYDAY=1SA" }],
      }),
    ).toEqual(["Saturday"]);
    expect(
      collectKennelWeekdays({
        scheduleRules: [{ rrule: "CADENCE=MONTHLY;BYDAY=-1FR" }],
      }),
    ).toEqual(["Friday"]);
  });

  it("ignores the FREQ=LUNAR sentinel (no BYDAY)", () => {
    expect(
      collectKennelWeekdays({
        scheduleRules: [{ rrule: "FREQ=LUNAR" }],
      }),
    ).toEqual([]);
  });

  it("rejects a multi-day CADENCE sentinel (BYDAY=SA,SU) for lockstep", () => {
    expect(
      collectKennelWeekdays({
        scheduleRules: [{ rrule: "CADENCE=WEEKLY;BYDAY=SA,SU" }],
      }),
    ).toEqual([]);
  });

  it("deduplicates when the flat field equals a CADENCE sentinel weekday", () => {
    expect(
      collectKennelWeekdays({
        scheduleDayOfWeek: "Sunday",
        scheduleRules: [{ rrule: "CADENCE=WEEKLY;BYDAY=SU" }],
      }),
    ).toEqual(["Sunday"]);
  });
});

describe("collectKennelFrequencies", () => {
  it("derives 'Weekly' from FREQ=WEEKLY", () => {
    expect(
      collectKennelFrequencies({ scheduleRules: [{ rrule: "FREQ=WEEKLY;BYDAY=SA" }] }),
    ).toEqual(["Weekly"]);
  });

  it("derives 'Biweekly' from FREQ=WEEKLY;INTERVAL=2", () => {
    expect(
      collectKennelFrequencies({
        scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=SA" }],
      }),
    ).toEqual(["Biweekly"]);
  });

  it("contributes NOTHING for intervals other than 1 or 2 (Gemini review)", () => {
    // Triweekly / quadweekly aren't in the FilterBar's dropdown vocabulary;
    // fabricating "Weekly" for them would silently misclassify the cadence.
    expect(
      collectKennelFrequencies({
        scheduleRules: [{ rrule: "FREQ=WEEKLY;INTERVAL=3;BYDAY=SA" }],
      }),
    ).toEqual([]);
  });

  it("derives 'Monthly' from FREQ=MONTHLY", () => {
    expect(
      collectKennelFrequencies({
        scheduleRules: [{ rrule: "FREQ=MONTHLY;BYDAY=1SA" }],
      }),
    ).toEqual(["Monthly"]);
  });

  it("returns the union of flat scheduleFrequency + scheduleRules-derived labels", () => {
    expect(
      collectKennelFrequencies({
        scheduleFrequency: "Weekly",
        scheduleRules: [{ rrule: "FREQ=MONTHLY;BYDAY=1SA" }],
      }).sort((a, b) => a.localeCompare(b)),
    ).toEqual(["Monthly", "Weekly"]);
  });

  it("returns empty array when nothing is populated", () => {
    expect(collectKennelFrequencies({})).toEqual([]);
  });

  it("derives a frequency from a CADENCE sentinel so it stays in lockstep with the day facet (#2310)", () => {
    expect(
      collectKennelFrequencies({ scheduleRules: [{ rrule: "CADENCE=WEEKLY;BYDAY=SU" }] }),
    ).toEqual(["Weekly"]);
  });

  it("maps each CADENCE keyword to its FilterBar frequency label", () => {
    expect(
      collectKennelFrequencies({ scheduleRules: [{ rrule: "CADENCE=BIWEEKLY;BYDAY=TH" }] }),
    ).toEqual(["Biweekly"]);
    expect(
      collectKennelFrequencies({ scheduleRules: [{ rrule: "CADENCE=MONTHLY;BYDAY=SA" }] }),
    ).toEqual(["Monthly"]);
  });

  it("ignores the FREQ=LUNAR sentinel (no cadence keyword)", () => {
    expect(
      collectKennelFrequencies({ scheduleRules: [{ rrule: "FREQ=LUNAR" }] }),
    ).toEqual([]);
  });
});

describe("CADENCE sentinel day + frequency stay in lockstep (#2310 adversarial-review)", () => {
  // A sentinel-only kennel whose Saturday activity is monthly must pass BOTH the
  // "Saturday" day filter and the "Monthly" frequency filter — otherwise
  // "Saturday + Monthly" would drop a kennel that "Saturday" alone includes.
  const sentinelOnlyKennel = { scheduleRules: [{ rrule: "CADENCE=MONTHLY;BYDAY=SA" }] };

  it("contributes Saturday to the day facet", () => {
    expect(collectKennelWeekdays(sentinelOnlyKennel)).toEqual(["Saturday"]);
  });

  it("contributes Monthly to the frequency facet", () => {
    expect(collectKennelFrequencies(sentinelOnlyKennel)).toEqual(["Monthly"]);
  });
});

describe("scheduleInSentence", () => {
  it("lowercases 'Every' at the start of each slot", () => {
    expect(scheduleInSentence("Every other Monday at 7:30 PM")).toBe("every other Monday at 7:30 PM");
    expect(scheduleInSentence("Wednesdays at 6:30 PM / Every other Saturday at 2:00 PM")).toBe(
      "Wednesdays at 6:30 PM / every other Saturday at 2:00 PM",
    );
  });

  it("leaves other schedules alone", () => {
    expect(scheduleInSentence("1st Saturday, every other month")).toBe("1st Saturday, every other month");
    expect(scheduleInSentence("Mondays at 7:00 PM")).toBe("Mondays at 7:00 PM");
  });
});

describe("groupEventsByDate", () => {
  it("groups date-sorted events under one long-date heading per UTC date", () => {
    const e = (id: string, date: string) => ({ id, date });
    const groups = groupEventsByDate([
      e("a", "2026-12-05T12:00:00.000Z"),
      e("b", "2026-12-05T12:00:00.000Z"),
      e("c", "2026-12-07T12:00:00.000Z"),
    ]);
    expect(groups.map((g) => [g.dateKey, g.dateLabel, g.events.map((x) => x.id)])).toEqual([
      ["2026-12-05", "Saturday, December 5, 2026", ["a", "b"]],
      ["2026-12-07", "Monday, December 7, 2026", ["c"]],
    ]);
  });

  it("groups newest-first lists too, and one date split across two loaded pages", () => {
    const e = (id: string, day: string) => ({ id, date: `2026-11-${day}T12:00:00.000Z` });
    const firstPage = [e("p5", "27"), e("p4", "20")];
    const nextPage = [e("p3", "20"), e("p2", "13")];
    expect(groupEventsByDate([...firstPage, ...nextPage]).map((g) => [g.dateKey, g.events.map((x) => x.id)])).toEqual([
      ["2026-11-27", ["p5"]],
      ["2026-11-20", ["p4", "p3"]],
      ["2026-11-13", ["p2"]],
    ]);
  });

  it("returns no groups for no events", () => {
    expect(groupEventsByDate([])).toEqual([]);
  });
});

describe("spansMultipleDays / isMultiDayEvent", () => {
  const d = (day: string) => `2026-12-${day}T12:00:00.000Z`;

  it("is true only when the event ends on a later day", () => {
    expect(spansMultipleDays({ date: d("05"), endDate: d("07") })).toBe(true);
    expect(spansMultipleDays({ date: d("05"), endDate: "2026-12-05T23:00:00.000Z" })).toBe(false);
    expect(spansMultipleDays({ date: d("05"), endDate: null })).toBe(false);
    expect(spansMultipleDays({ date: d("05") })).toBe(false);
  });

  it("counts a series parent as multi-day even without an end date", () => {
    expect(isMultiDayEvent({ date: d("05"), isSeriesParent: true })).toBe(true);
    expect(isMultiDayEvent({ date: d("05"), endDate: d("06"), isSeriesParent: false })).toBe(true);
    expect(isMultiDayEvent({ date: d("05"), isSeriesParent: null })).toBe(false);
  });
});
