import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, afterEach } from "vitest";
import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import {
  TidewaterH3Adapter,
  extractCalendarArray,
  parseCalendarEntry,
  parseTidewaterCalendar,
  parseSpecialEvents,
  parseRunNumber,
  parseDetailGrid,
  resolveKennel,
  dropSupersededReposts,
} from "./tidewater-h3";
import { parseShiggy, parseTrailLength } from "../trail-metrics";
import { isReplaceableDefaultTitle, resolveUpdatedTitle } from "@/pipeline/merge";

vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/adapters/safe-fetch", () => ({ safeFetch: vi.fn() }));
vi.mock("@/pipeline/structure-hash", () => ({
  generateStructureHash: vi.fn(() => "mock-hash-twh3"),
}));

const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

const SOURCE_URL = "https://tidewaterh3.org/calendar";
const NOW = new Date("2026-06-26T12:00:00Z");

const CALENDAR_HTML = readFileSync(
  path.join(__dirname, "fixtures/tidewater-h3-calendar-2026-06-26.html.fixture"),
  "utf-8",
);
const DETAIL_HTML = readFileSync(
  path.join(__dirname, "fixtures/tidewater-h3-detail-th3-1852-2026-06-26.html.fixture"),
  "utf-8",
);
const EVENTS_HTML = readFileSync(
  path.join(__dirname, "fixtures/tidewater-h3-upcoming-events-2026-06-26.html.fixture"),
  "utf-8",
);
/** The event block of the page #2438 reported, captured live on 2026-12-10. */
const SHIGGYFEST_HTML = readFileSync(
  path.join(__dirname, "fixtures/tidewater-h3-event-shiggyfest-2026-12-10.html.fixture"),
  "utf-8",
);

const field = (label: string, value: string) =>
  `<div class="event-field"><div class="event-label">${label}</div><div class="event-value">${value}</div></div>`;

function makeSource(overrides: Partial<Source> = {}): Source {
  return {
    id: "src-twh3-cal",
    name: "Tidewater H3 Website Calendar",
    url: SOURCE_URL,
    type: "HTML_SCRAPER",
    trustLevel: 7,
    scrapeFreq: "daily",
    scrapeDays: 120,
    config: { upcomingOnly: true },
    isActive: true,
    lastScrapedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  } as Source;
}

afterEach(() => {
  vi.useRealTimers();
  mockedSafeFetch.mockReset();
});

describe("extractCalendarArray", () => {
  it("extracts the inline trailCalendarEvents feed", () => {
    const arr = extractCalendarArray(CALENDAR_HTML);
    expect(arr).not.toBeNull();
    expect(arr!).toHaveLength(143);
  });

  it("returns null when the island is absent", () => {
    expect(extractCalendarArray("<html><body>no feed here</body></html>")).toBeNull();
  });

  it("returns null on a malformed island", () => {
    expect(extractCalendarArray("const trailCalendarEvents = [ {oops ];")).toBeNull();
  });
});

describe("resolveKennel", () => {
  it("routes each pill code to its kennel", () => {
    expect(resolveKennel({ title: "TH3" }).code).toBe("twh3");
    expect(resolveKennel({ title: "TWH3" }).code).toBe("twh3");
    expect(resolveKennel({ title: "T3H3" }).code).toBe("t3h3-va");
    expect(resolveKennel({ title: "HOBOH3" }).code).toBe("hoboh3");
    expect(resolveKennel({ title: "VBFMH3" }).code).toBe("vbfmh3");
    expect(resolveKennel({ title: "MoSH3" }).code).toBe("mosh3");
    expect(resolveKennel({ title: "TKDH3" }).code).toBe("tkdh3");
  });

  it("resolves via the kennel full name when the pill is unknown", () => {
    expect(resolveKennel({ extendedProps: { kennel: "HOBO Hash House Harriers" } })).toEqual({
      code: "hoboh3",
      known: true,
    });
  });

  it("fails closed on an unmapped kennel (unmapped-* tag, not the host)", () => {
    // An unrecognized kennel must NOT be misattributed to twh3 — it gets an
    // unmapped slug so the merge source-kennel guard blocks it (SOURCE_KENNEL_MISMATCH).
    expect(resolveKennel({ title: "ZZZH3", extendedProps: { kennel: "Mystery H3" } })).toEqual({
      code: "unmapped-zzzh3",
      known: false,
    });
  });
});

describe("parseRunNumber", () => {
  it("parses #NNNN markers", () => {
    expect(parseRunNumber("TH3 Trail #1852 - 2K BDay Trail")).toBe(1852);
  });
  it("parses a bare 'Trail NNNN'", () => {
    expect(parseRunNumber("Tuesday! Tuesday! Tuesday!  Trail 1169")).toBe(1169);
  });
  it("does not mistake a year for a run number", () => {
    expect(parseRunNumber("MoSH3 Lingerie ShiggyFest 2026")).toBeUndefined();
  });
  it("returns undefined for placeholder titles", () => {
    expect(parseRunNumber("TH3 Regular Trail")).toBeUndefined();
  });
});

describe("parseTrailLength", () => {
  it("parses a range", () => {
    expect(parseTrailLength("2-4 Miles")).toEqual({ text: "2-4 Miles", min: 2, max: 4 });
  });
  it("parses a single value (min == max)", () => {
    expect(parseTrailLength("2.69")).toEqual({ text: "2.69", min: 2.69, max: 2.69 });
  });
  it("keeps verbatim text but clears bounds when unparseable (atomic bundle)", () => {
    expect(parseTrailLength("Yes")).toEqual({ text: "Yes", min: null, max: null });
  });
  it("treats TBD/empty as no value", () => {
    expect(parseTrailLength("TBD")).toEqual({ text: null, min: null, max: null });
    expect(parseTrailLength(undefined)).toEqual({ text: null, min: null, max: null });
  });
});

describe("parseShiggy", () => {
  it("rounds a decimal within 1-5 to an Int", () => {
    expect(parseShiggy("3.69")).toEqual({ difficulty: 4, text: "3.69" });
    expect(parseShiggy("1.69")).toEqual({ difficulty: 2, text: "1.69" });
  });
  it("rejects out-of-range values (keeps text)", () => {
    expect(parseShiggy("7")).toEqual({ difficulty: null, text: "7" });
  });
  it("returns null difficulty when no number present", () => {
    expect(parseShiggy("Yes")).toEqual({ difficulty: null, text: "Yes" });
  });
});

describe("parseCalendarEntry", () => {
  it("maps a real trail with coords + run number", () => {
    const arr = extractCalendarArray(CALENDAR_HTML)!;
    const raw = arr.find((e) => e.id === "trail-6")!; // TH3 #1852
    const parsed = parseCalendarEntry(raw, SOURCE_URL)!;
    expect(parsed.isPlaceholder).toBe(false);
    expect(parsed.event.kennelTags).toEqual(["twh3"]);
    expect(parsed.event.runNumber).toBe(1852);
    expect(parsed.event.date).toBe("2026-06-28");
    expect(parsed.event.startTime).toBe("14:00");
    expect(parsed.event.hares).toMatch(/Walk 2,000 Miles/);
    expect(parsed.event.latitude).toBeCloseTo(36.905459, 4);
    expect(parsed.event.longitude).toBeCloseTo(-76.098743, 4);
    expect(parsed.event.location).toBe("Loch Haven Park");
    expect(parsed.event.sourceUrl).toContain("/trail/th3-trail-1852");
    expect(parsed.event.description).toMatch(/Gather: 1:30 PM/);
  });

  it("maps a street-address trail to locationStreet", () => {
    const arr = extractCalendarArray(CALENDAR_HTML)!;
    const raw = arr.find((e) => e.id === "trail-10")!; // VBFMH3
    const parsed = parseCalendarEntry(raw, SOURCE_URL)!;
    expect(parsed.event.kennelTags).toEqual(["vbfmh3"]);
    expect(parsed.event.locationStreet).toMatch(/Bayville Park/);
    expect(parsed.event.latitude).toBeUndefined();
    expect(parsed.event.locationUrl).toContain("google.com/maps");
  });

  it("drops TBD hares + boilerplate description on placeholders", () => {
    const arr = extractCalendarArray(CALENDAR_HTML)!;
    const placeholder = arr.find((e) => e.extendedProps?.type === "schedule")!;
    const parsed = parseCalendarEntry(placeholder, SOURCE_URL)!;
    expect(parsed.isPlaceholder).toBe(true);
    expect(parsed.event.hares).toBeUndefined();
    expect(parsed.event.runNumber).toBeUndefined();
    // gather line kept, boilerplate placeholder prose dropped
    expect(parsed.event.description ?? "").not.toMatch(/Regularly scheduled trail placeholder/);
  });

  it("lets a numbered TH3 trail replace the schedule stub's title", () => {
    const stub = parseCalendarEntry(
      {
        start: "2026-07-05T13:30:00",
        extendedProps: { type: "schedule", title: "TH3 Regular Trail", kennel: "TH3" },
        title: "TH3",
      },
      SOURCE_URL,
    )!;
    expect(stub.event.title).toBe("TH3 Trail");

    // The contract that makes this work, on merge's own rules.
    const twh3 = { kennelCode: "twh3", shortName: "Tidewater H3", fullName: "Tidewater Hash House Harriers", aliases: ["TH3"] };
    expect(isReplaceableDefaultTitle(stub.event.title!, twh3)).toBe(true);
    expect(resolveUpdatedTitle("TH3 Trail #1879", "Tidewater H3 Trail", twh3, 1879, "twh3"))
      .toBe("Tidewater H3 Trail #1879");
  });

  it("keeps the other kennels' stub titles", () => {
    const arr = extractCalendarArray(CALENDAR_HTML)!;
    const titles = arr
      .filter((e) => e.extendedProps?.type === "schedule")
      .map((e) => parseCalendarEntry(e, SOURCE_URL)!.event)
      .filter((e) => e.kennelTags[0] !== "twh3")
      .map((e) => e.title);
    expect(titles.length).toBeGreaterThan(0);
    expect(titles.every((t) => t?.endsWith(" Regular Trail"))).toBe(true);
  });
});

describe("parseTidewaterCalendar (windowing)", () => {
  it("keeps real events + in-window placeholders, drops past + far-future", () => {
    const { events, rawCount, unknownKennels } = parseTidewaterCalendar(CALENDAR_HTML, {
      now: NOW,
      days: 120,
      sourceUrl: SOURCE_URL,
    });
    expect(rawCount).toBe(143);
    expect(events.length).toBeGreaterThan(0);
    expect(events.length).toBeLessThan(143); // far-future placeholders dropped
    expect(unknownKennels).toEqual([]); // all 6 kennels recognized

    const min = Math.min(...events.map((e) => new Date(e.date + "T12:00:00Z").getTime()));
    const yesterday = NOW.getTime() - 2 * 24 * 60 * 60 * 1000;
    expect(min).toBeGreaterThan(yesterday); // no past events

    // The Nov special event survives the wider real-event window despite being
    // outside the 120-day placeholder window.
    const nov = events.find((e) => e.date === "2026-11-13");
    expect(nov).toBeDefined();
    expect(nov!.kennelTags).toEqual(["twh3"]);

    // All six kennels appear.
    const kennels = new Set(events.flatMap((e) => e.kennelTags));
    expect(kennels).toEqual(new Set(["twh3", "t3h3-va", "hoboh3", "vbfmh3", "mosh3", "tkdh3"]));
  });

  it("returns rawCount 0 when the feed is missing", () => {
    const { events, rawCount } = parseTidewaterCalendar("<html></html>", {
      now: NOW,
      sourceUrl: SOURCE_URL,
    });
    expect(rawCount).toBe(0);
    expect(events).toEqual([]);
  });

  it("fails closed on an unmapped kennel: skips it (never twh3) and reports it", () => {
    const feed = JSON.stringify([
      {
        id: "trail-x",
        title: "FOOH3",
        start: "2026-06-28T13:30:00",
        url: "/trail/foo",
        extendedProps: { type: "trail", title: "FOOH3 Trail #5", kennel: "Foo Hash", startTime: "2:00 PM" },
      },
    ]);
    const html = `<script>const trailCalendarEvents = ${feed};</script>`;
    const { events, unknownKennels } = parseTidewaterCalendar(html, {
      now: NOW,
      days: 120,
      sourceUrl: SOURCE_URL,
    });
    // Not emitted, so no unmapped-* RawEvent and no UNMATCHED_TAGS alert.
    expect(events).toEqual([]);
    expect(unknownKennels).toContain("FOOH3 / Foo Hash");
  });
});

describe("Tidewater's trash pickups, listed as Tidywater", () => {
  /** The events-page card as served on 2026-12-10. */
  const PICKUP_CARD = readFileSync(
    path.join(__dirname, "fixtures/tidewater-h3-event-card-trash-pickup-2026-12-10.html.fixture"),
    "utf-8",
  );

  it("files the events-page card under twh3 by its Hosted by line", () => {
    const { events, unknownKennels } = parseSpecialEvents(PICKUP_CARD, {
      now: new Date("2026-12-10T12:00:00Z"),
      sourceUrl: SOURCE_URL,
    });

    expect(unknownKennels).toEqual([]);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      date: "2026-12-12",
      kennelTags: ["twh3"],
      title: "Tideywater Trash Pickup",
      startTime: "10:30",
      endTime: "13:30",
      location: "CHKD Thrift Store 4717 Shore Dr., VA Beach, VA",
      hares: "Chauf4 Daddy",
    });
    expect(events[0].endDate).toBeUndefined();
  });
});

describe("parseSpecialEvents", () => {
  it("parses multi-day campouts with endDate, HashRego link, cost, hares", () => {
    const { events, unknownKennels } = parseSpecialEvents(EVENTS_HTML, {
      now: NOW,
      sourceUrl: SOURCE_URL,
    });
    expect(events).toHaveLength(3);
    expect(unknownKennels).toEqual([]);

    const dining = events.find((e) => e.title?.includes("Dining-In"))!;
    expect(dining.kennelTags).toEqual(["twh3"]);
    expect(dining.date).toBe("2026-11-13");
    expect(dining.endDate).toBe("2026-11-15");
    expect(dining.startTime).toBe("16:00");
    expect(dining.cost).toBe("$150");
    expect(dining.hares).toMatch(/Penis Land/);
    expect(dining.locationStreet).toMatch(/Woodlake/);
    expect(dining.externalLinks?.[0]).toEqual({
      url: "https://hashrego.com/events/th3-th3-hashy-dining-in-round-iii-2026-2026",
      label: "Hash Rego",
    });
    expect(dining.sourceUrl).toContain("/event/th3-hashy-dining-in");
    expect(dining.description).toMatch(/Veteran Appreciation Weekend/);
  });

  it("routes TKDH3 via host name despite the kdh3.png logo, and parses coords", () => {
    const { events } = parseSpecialEvents(EVENTS_HTML, { now: NOW, sourceUrl: SOURCE_URL });
    const elvis = events.find((e) => e.title?.includes("Dead ELVIS"))!;
    expect(elvis.kennelTags).toEqual(["tkdh3"]);
    expect(elvis.endDate).toBe("2026-08-23");
    expect(elvis.latitude).toBeCloseTo(36.62267, 3);
    expect(elvis.longitude).toBeCloseTo(-76.59815, 3);
    expect(elvis.locationStreet).toBeUndefined();

    const shiggyfest = events.find((e) => e.title?.includes("ShiggyFest"))!;
    expect(shiggyfest.kennelTags).toEqual(["mosh3"]);
  });

  it("reads the end time with the end date (#2438)", () => {
    const { events } = parseSpecialEvents(EVENTS_HTML, { now: NOW, sourceUrl: SOURCE_URL });
    expect(events.map((e) => [e.kennelTags[0], e.startTime, e.endDate, e.endTime])).toEqual([
      ["mosh3", "14:00", "2026-08-16", "11:00"],
      ["tkdh3", "12:00", "2026-08-23", "00:01"],
      ["twh3", "16:00", "2026-11-15", "11:00"],
    ]);
  });

  it.each([
    ["ends the same day", "Friday, August 14, 2026 9:00 PM", undefined, "21:00"],
    ["gives a day but no time", "Sunday, August 16, 2026", "2026-08-16", undefined],
    ["ends before it starts", "Thursday, August 13, 2026 11:00 AM", undefined, undefined],
    ["gives no date", "Late", undefined, undefined],
  ])("handles an End that %s", (_label, end, endDate, endTime) => {
    const card = `<article class="special-event-card"><h2 class="special-event-title">Campout</h2>
      <div class="special-event-kennel">Hosted by Men of Shenanigans H3</div>
      ${field("Start", "Friday, August 14, 2026 2:00 PM")}${field("End", end)}</article>`;
    const [event] = parseSpecialEvents(card, { now: NOW, sourceUrl: SOURCE_URL }).events;
    expect([event.endDate, event.endTime]).toEqual([endDate, endTime]);
  });

  it("returns [] when there are no special-event cards", () => {
    expect(
      parseSpecialEvents("<html><body>nothing</body></html>", { now: NOW, sourceUrl: SOURCE_URL }).events,
    ).toEqual([]);
  });
});

describe("parseDetailGrid", () => {
  const readPage = (page: string) => parseDetailGrid(cheerio.load(page));

  it("extracts length + shiggy + trail type from a detail page", () => {
    const grid = readPage(DETAIL_HTML);
    expect(grid.trailLengthText).toBe("2-4 Miles");
    expect(grid.trailLengthMinMiles).toBe(2);
    expect(grid.trailLengthMaxMiles).toBe(4);
    expect(grid.difficulty).toBe(4); // 3.69 rounded
    expect(grid.shiggyText).toBe("3.69");
    expect(grid.trailType).toBe("A to A");
    expect(grid.dogFriendly).toBe(true);
    expect(grid.onAfter).toBe("Buckeheads");
    expect(grid.endText).toBeUndefined();
  });

  it("reads a campout page's fields, and no difficulty from its Shiggy 0.69 (#2438)", () => {
    const grid = readPage(SHIGGYFEST_HTML);
    expect(grid.trailType).toBe("Hash Campout");
    expect(grid.dogFriendly).toBe(false);
    expect(grid.onAfter).toBe("At Camp");
    expect(grid.endText).toBe("Sunday, August 16, 2026 11:00 AM");
    expect(grid.difficulty).toBeNull();
  });

  it.each([
    ["Yes", true],
    ["No", false],
    ["yes", true],
    ["Maybe", null],
    ["Dogs yes, strollers no", null],
  ])("reads Dog/Stroller Friendly %j as %j", (value, expected) => {
    expect(readPage(field("Dog/Stroller Friendly", value)).dogFriendly).toBe(expected);
  });

  it.each([
    ["Good Mugs Bar &amp; Grill", "Good Mugs Bar & Grill"],
    ["Sanctuary 109 Addison St, Norfolk, VA 23510", "Sanctuary 109 Addison St, Norfolk, VA 23510"],
    ["Same as Start", "Same as Start"],
    ["TBD", null],
    ["TBA", null],
    ["TBD but Sanctuary most likely", null],
    ["TBD - maybe Las Palmas", null],
  ])("reads On-Afters %j as %j", (value, expected) => {
    expect(readPage(field("On-Afters", value)).onAfter).toBe(expected);
  });

  it("clears the fields a page leaves out", () => {
    const grid = readPage(field("Cost", "$5"));
    expect([grid.trailType, grid.dogFriendly, grid.onAfter]).toEqual([null, null, null]);
  });
});

describe("TidewaterH3Adapter.fetch", () => {
  /** The June pages by URL, with ShiggyFest's own page answering for its URL. */
  function mockByUrl({
    calendarHtml = CALENDAR_HTML,
    eventsHtml = EVENTS_HTML,
    eventsStatus = 200,
    campoutHtml = SHIGGYFEST_HTML,
    campoutStatus = 200,
  } = {}) {
    mockedSafeFetch.mockImplementation(async (url: string | URL) => {
      const u = String(url);
      let body = calendarHtml;
      let status = 200;
      if (u.includes("/upcoming-events")) [body, status] = [eventsHtml, eventsStatus];
      else if (u.includes("/event/mosh3-lingerie")) [body, status] = [campoutHtml, campoutStatus];
      else if (u.includes("/trail/") || u.includes("/event/")) body = DETAIL_HTML;
      return new Response(body, { status, headers: { "content-type": "text/html" } });
    });
  }

  it("fetches the calendar + events page, windows, enriches, and de-dupes specials", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mockByUrl();

    const result = await new TidewaterH3Adapter().fetch(makeSource(), { days: 120 });

    expect(result.errors).toEqual([]);
    expect(result.events.length).toBeGreaterThan(0);
    expect(result.diagnosticContext?.specialEvents).toBe(3);

    // Real TH3 #1852 enriched from its detail page.
    const th3 = result.events.find((e) => e.runNumber === 1852)!;
    expect(th3).toBeDefined();
    expect(th3.trailLengthText).toBe("2-4 Miles");
    expect(th3.difficulty).toBe(4);
    expect(th3.trailType).toBe("A to A");
    expect(th3.dogFriendly).toBe(true);
    expect(th3.onAfter).toBe("Buckeheads");
    expect(th3.description).toMatch(/Shiggy: 3\.69/);
    // The feed's `end` is FullCalendar's block length, not a published end time.
    expect(th3.endTime).toBeUndefined();

    // The Dining-In special appears exactly once — the rich multi-day card from
    // /upcoming-events, not a duplicate of the calendar's bare type:event entry.
    const dining = result.events.filter((e) => e.title?.includes("Dining-In"));
    expect(dining).toHaveLength(1);
    expect(dining[0].endDate).toBe("2026-11-15");
    expect(dining[0].externalLinks?.[0].label).toBe("Hash Rego");

    // All six kennels are represented across calendar + special events.
    const kennels = new Set(result.events.flatMap((e) => e.kennelTags));
    expect(kennels).toEqual(new Set(["twh3", "t3h3-va", "hoboh3", "vbfmh3", "mosh3", "tkdh3"]));
  });

  async function fetchShiggyfest() {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const result = await new TidewaterH3Adapter().fetch(makeSource(), { days: 120 });
    const matches = result.events.filter((e) => e.title?.includes("ShiggyFest"));
    expect(matches).toHaveLength(1);
    return { result, campout: matches[0] };
  }

  it.each([
    ["its card links to it", {}],
    ["only the calendar links to it", { eventsHtml: EVENTS_HTML.replaceAll('href="/event/', 'href="/elsewhere/') }],
    ["the events page is down", { eventsStatus: 500 }],
  ])("adds a campout's own page fields when %s (#2438)", async (_label, pages) => {
    mockByUrl(pages);
    const { campout } = await fetchShiggyfest();

    expect(campout).toMatchObject({
      date: "2026-08-14",
      startTime: "14:00",
      endDate: "2026-08-16",
      endTime: "11:00",
      trailType: "Hash Campout",
      dogFriendly: false,
      onAfter: "At Camp",
    });
    // "Length: All weekend" and "Shiggy: 0.69" stay off a campout.
    expect(campout.trailLengthText).toBeUndefined();
    expect(campout.difficulty).toBeUndefined();
    expect(campout.description).not.toMatch(/Shiggy:/);
  });

  it.each([
    ["the card gives the end", {}],
    ["only the calendar gives the end", { eventsStatus: 500 }],
  ])("keeps length and Shiggy off a campout whose page has no End row, when %s", async (_label, pages) => {
    const campoutHtml = field("Length", "All weekend") + field("Shiggy", "2.69") + field("Trail Type", "Hash Campout");
    mockByUrl({ ...pages, campoutHtml });
    const { campout } = await fetchShiggyfest();

    expect(campout).toMatchObject({ endDate: "2026-08-16", trailType: "Hash Campout" });
    expect(campout.trailLengthText).toBeUndefined();
    expect(campout.difficulty).toBeUndefined();
    expect(campout.description).not.toMatch(/Shiggy:/);
  });

  // The June card ends ShiggyFest on Sunday, August 16 at 11:00 AM.
  it.each([
    ["a later day with no time", "Monday, August 17, 2026", "2026-08-17", null],
    ["the day it starts", "Friday, August 14, 2026 9:00 PM", "", "21:00"],
    ["nothing readable", "Late", "2026-08-16", "11:00"],
  ])("replaces both halves of the card's end when the page's End gives %s", async (_label, end, endDate, endTime) => {
    mockByUrl({ campoutHtml: field("End", end) + field("Length", "All weekend") });
    const { campout } = await fetchShiggyfest();

    expect([campout.endDate, campout.endTime]).toEqual([endDate, endTime]);
    // Only the same-day End makes this an ordinary event that has a length.
    expect(campout.trailLengthText).toBe(endDate === "" ? "All weekend" : undefined);
  });

  it("still reads the length of a trail whose calendar block crosses midnight", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mockByUrl({ calendarHtml: CALENDAR_HTML.replaceAll('"end":"2026-06-28T17:00:00"', '"end":"2026-06-29T00:00:00"') });

    const result = await new TidewaterH3Adapter().fetch(makeSource(), { days: 120 });

    const th3 = result.events.find((e) => e.runNumber === 1852)!;
    expect(th3.endDate).toBe("2026-06-29");
    expect(th3.trailLengthText).toBe("2-4 Miles");
    expect(th3.difficulty).toBe(4);
  });

  it.each([
    ["can't be fetched", { campoutStatus: 500 }],
    ["has no event fields", { campoutHtml: "<html><body>maintenance</body></html>" }],
  ])("leaves a campout's stored fields alone when its page %s", async (_label, pages) => {
    mockByUrl(pages);
    const { result, campout } = await fetchShiggyfest();

    expect(result.errors).toEqual([]);
    expect(campout.endTime).toBe("11:00");
    expect([campout.trailType, campout.dogFriendly, campout.onAfter]).toEqual([undefined, undefined, undefined]);
  });

  it("fails loud (no empty-success) when the feed island is missing", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mockedSafeFetch.mockResolvedValue(
      new Response("<html><body>maintenance</body></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    );

    const result = await new TidewaterH3Adapter().fetch(makeSource());
    expect(result.events).toEqual([]);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]).toMatch(/No trailCalendarEvents feed/);
  });

  it("falls back to calendar specials (with endDate) when /upcoming-events fails", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mockByUrl({ eventsStatus: 500 });

    const result = await new TidewaterH3Adapter().fetch(makeSource(), { days: 120 });

    // Best-effort failure must not block the scrape: errors[] stays empty (so
    // reconcile still runs), the failure surfaces via errorDetails + diagnostics.
    expect(result.errors).toEqual([]);
    expect(result.diagnosticContext?.specialEvents).toBe(0);
    expect(result.diagnosticContext?.specialFetchError).toMatch(/upcoming-events/);
    expect(result.errorDetails?.fetch?.some((f) => f.url?.includes("/upcoming-events"))).toBe(true);

    // The calendar's type:"event" copy is retained AND keeps its multi-day range.
    const dining = result.events.filter((e) => e.title?.includes("Dining-In"));
    expect(dining).toHaveLength(1);
    expect(dining[0].endDate).toBe("2026-11-15");
  });
});

describe("dropSupersededReposts", () => {
  const ev = (url: string, startTime: string, title = "🌙 VB Full Moon 🌙") => ({
    date: "2026-09-25",
    kennelTags: ["vbfmh3"],
    title,
    startTime,
    sourceUrl: url,
  });

  it("keeps only the newest WordPress re-post of the same trail (VBFMH3 2026-09-25)", () => {
    const out = dropSupersededReposts([
      ev("https://tidewaterh3.org/trail/vb-full-moon-2026-09-25", "18:30"),
      ev("https://tidewaterh3.org/trail/vb-full-moon-2026-09-25-2", "19:00"),
    ]);
    expect(out.map((e) => e.startTime)).toEqual(["19:00"]);
  });

  it("leaves a genuine same-title double-header with unrelated slugs alone", () => {
    const out = dropSupersededReposts([
      ev("https://tidewaterh3.org/trail/vb-full-moon-am", "09:00"),
      ev("https://tidewaterh3.org/trail/vb-full-moon-pm", "19:00"),
    ]);
    expect(out).toHaveLength(2);
  });

  it("does not group events with different titles", () => {
    const out = dropSupersededReposts([
      ev("https://tidewaterh3.org/trail/x", "18:30", "A"),
      ev("https://tidewaterh3.org/trail/x-2", "19:00", "B"),
    ]);
    expect(out).toHaveLength(2);
  });
});
