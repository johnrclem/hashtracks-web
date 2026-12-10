import { readFileSync } from "node:fs";
import path from "node:path";
import type { Source } from "@/generated/prisma/client";
import {
  CambridgeHashAdapter,
  coordsFromDestination,
  parseCambridgeCalendar,
  parseCambridgeRunList,
  splitVenue,
} from "./cambridge-hash";

vi.mock("@/lib/browser-render", () => ({ browserRender: vi.fn() }));
vi.mock("@/pipeline/structure-hash", () => ({ generateStructureHash: vi.fn(() => "mock-hash-cambridge") }));

const { browserRender } = await import("@/lib/browser-render");
const mockedRender = vi.mocked(browserRender);

// Real browser-rendered .RunList (NAS browserRender of https://www.ch3.co.uk/,
// 2026-11-05), trimmed to the "November 2026" header, runs #2500 and #2498
// (class nextRun), the "October 2026" header and run #2496.
const RENDERED_HTML = readFileSync(
  path.join(__dirname, "fixtures/cambridge-runlist-rendered-2026-11-05.html.fixture"),
  "utf8",
);

// Real browser-rendered <main> of https://www.ch3.co.uk/calendar, 2026-12-10
// (event-edit modal removed).
const CALENDAR_HTML = readFileSync(
  path.join(__dirname, "fixtures/cambridge-calendar-rendered-2026-12-10.html.fixture"),
  "utf8",
);
const CALENDAR_URL = "https://www.ch3.co.uk/calendar";

function calendarWithRows(rows: string): string {
  return `<main><table class="cse-table"><tbody>${rows}</tbody></table></main>`;
}

/** Serve the homepage and /calendar renders by URL. */
function mockPages(calendar: string | Error): void {
  mockedRender.mockImplementation(async ({ url }) => {
    if (url !== CALENDAR_URL) return RENDERED_HTML;
    if (calendar instanceof Error) throw calendar;
    return calendar;
  });
}

function makeSource(): Source {
  return {
    id: "src-cambridge",
    name: "Cambridge H3 Website",
    url: "https://www.ch3.co.uk/",
    type: "HTML_SCRAPER",
    config: { upcomingOnly: true },
    scrapeDays: 90,
  } as unknown as Source;
}

describe("Cambridge helpers", () => {
  it("splits venue/town/postcode and drops the phone suffix", () => {
    expect(splitVenue("- Hoops , Barton, CB23 7BD - Tel: 01223 344 995")).toEqual({
      location: "Hoops",
      locationStreet: "Barton, CB23 7BD",
    });
  });
  it("drops the TBD / Anywhere / CB1 2JW placeholder venue", () => {
    expect(splitVenue("TBD , Anywhere, CB1 2JW")).toEqual({});
  });
  it("reads coordinates from a Maps directions link", () => {
    expect(coordsFromDestination("https://www.google.com/maps/dir/?api=1&destination=52.182344,0.056850")).toEqual({
      latitude: 52.182344,
      longitude: 0.05685,
    });
    expect(coordsFromDestination("not a url")).toBeUndefined();
    expect(coordsFromDestination(undefined)).toBeUndefined();
  });
});

describe("parseCambridgeRunList", () => {
  it("parses the real rendered run list with years from the month headers", () => {
    const events = parseCambridgeRunList(RENDERED_HTML);
    expect(events.map((e) => [e.runNumber, e.date])).toEqual([
      [2500, "2026-11-22"],
      [2498, "2026-11-08"],
      [2496, "2026-10-25"],
    ]);
    expect(events[0]).toMatchObject({
      kennelTags: ["cambridge-h3"],
      startTime: "11:00",
      location: "Hoops",
      locationStreet: "Barton, CB23 7BD",
      latitude: 52.182344,
      longitude: 0.05685,
      hares: "Jetstream and Unmentionable",
    });
    expect(events[0].title).toBeUndefined();
    expect(events[0].description).toMatch(/^Back to the venue of the very first Cambridge Hash Run/);
    expect(JSON.stringify(events)).not.toMatch(/Tel:|01223 344 995/);
  });

  it("assigns a December run under a January header to the previous year", () => {
    const html = `<div class="RunList"><h3>January 2027</h3>
      <div><span link>Run 2506 Dec 27th</span> - TBD , Anywhere, CB1 2JW<br>Hare: <span>Wrong Way</span></div></div>`;
    expect(parseCambridgeRunList(html)[0]).toMatchObject({ date: "2026-12-27", location: undefined, latitude: undefined });
  });
});

describe("parseCambridgeCalendar", () => {
  it("reads a social from the real calendar table, without run number or start time", () => {
    expect(parseCambridgeCalendar(CALENDAR_HTML, CALENDAR_URL)).toEqual({
      events: [
        {
          date: "2026-12-11",
          kennelTags: ["cambridge-h3"],
          title: "Girton College - Dinner Dance",
          sourceUrl: CALENDAR_URL,
        },
      ],
      unreadableRows: 0,
    });
  });

  it("counts rows with no readable date or no event name", () => {
    const html = calendarWithRows(
      "<tr><td>TBC</td><td>Summer BBQ</td><td></td></tr><tr><td>Fri, 11 Dec 2026</td><td> </td><td></td></tr>",
    );
    expect(parseCambridgeCalendar(html, CALENDAR_URL)).toEqual({ events: [], unreadableRows: 2 });
  });

  // chrono reads "11-13 Jun 2027" as 13 June, so only single dates are accepted.
  it.each(["11-13 Jun 2027", "11th - 13th June 2027", "Fri, 11 Jun 2027 - Sun, 13 Jun 2027"])(
    "does not guess a day from the date range %s",
    (range) => {
      const html = calendarWithRows(`<tr><td>${range}</td><td>Weekend Away</td><td></td></tr>`);
      expect(parseCambridgeCalendar(html, CALENDAR_URL)).toEqual({ events: [], unreadableRows: 1 });
    },
  );

  it("ignores a single-cell placeholder row", () => {
    const html = calendarWithRows('<tr><td colspan="3">No events</td></tr>');
    expect(parseCambridgeCalendar(html, CALENDAR_URL)).toEqual({ events: [], unreadableRows: 0 });
  });
});

describe("CambridgeHashAdapter.fetch", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-05T12:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("renders with the Blazor wait selector and London timezone", async () => {
    mockPages(calendarWithRows(""));
    const result = await new CambridgeHashAdapter().fetch(makeSource(), { days: 90 });
    expect(mockedRender).toHaveBeenCalledWith(
      expect.objectContaining({ url: "https://www.ch3.co.uk/", waitFor: ".RunList", timezoneId: "Europe/London" }),
    );
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(3);
  });

  it("fails loud when the render has no runs", async () => {
    mockedRender.mockResolvedValue("<html><body><div class='RunList'></div></body></html>");
    const result = await new CambridgeHashAdapter().fetch(makeSource());
    expect(result.events).toEqual([]);
    expect(result.errors[0]).toMatch(/0 runs parsed/);
  });

  it("reports a render failure as a fetch error", async () => {
    mockedRender.mockRejectedValue(new Error("timeout"));
    const result = await new CambridgeHashAdapter().fetch(makeSource());
    expect(result.errors[0]).toMatch(/Browser render failed/);
  });

  it("appends calendar events to the homepage runs", async () => {
    mockPages(CALENDAR_HTML);
    const result = await new CambridgeHashAdapter().fetch(makeSource(), { days: 90 });
    expect(mockedRender).toHaveBeenCalledWith(
      expect.objectContaining({ url: CALENDAR_URL, waitFor: "main table.cse-table" }),
    );
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(4);
    expect(result.events.at(-1)).toMatchObject({ date: "2026-12-11", title: "Girton College - Dinner Dance" });
  });

  it("prefers the homepage run when a calendar row shares its date", async () => {
    mockPages(calendarWithRows("<tr><td>Sun, 22 Nov 2026</td><td>Hoops</td><td>Run 2500</td></tr>"));
    const result = await new CambridgeHashAdapter().fetch(makeSource(), { days: 90 });
    expect(result.events).toHaveLength(3);
    expect(result.events.filter((e) => e.date === "2026-11-22")).toEqual([
      expect.objectContaining({ runNumber: 2500 }),
    ]);
  });

  it("keeps the homepage runs and reports an error when the calendar render fails", async () => {
    mockPages(new Error("timeout"));
    const result = await new CambridgeHashAdapter().fetch(makeSource(), { days: 90 });
    expect(result.events).toHaveLength(3);
    expect(result.errors).toEqual([expect.stringMatching(/Calendar render failed/)]);
    expect(result.errorDetails?.fetch?.[0].url).toBe(CALENDAR_URL);
  });

  it("reports unreadable calendar rows as an error, so reconcile does not run", async () => {
    mockPages(calendarWithRows("<tr><td>11-13 Jun 2027</td><td>Weekend Away</td><td></td></tr>"));
    const result = await new CambridgeHashAdapter().fetch(makeSource(), { days: 90 });
    expect(result.events).toHaveLength(3);
    expect(result.errors).toEqual([expect.stringMatching(/1 unreadable calendar row/)]);
  });

  // The homepage lists only ~7 runs. A Sunday social past the last one could
  // share a date with a trail not listed yet, and merge would fold them together.
  it("holds back a Sunday social beyond the last listed trail, but not other days", async () => {
    mockPages(
      calendarWithRows(
        "<tr><td>Sun, 10 Jan 2027</td><td>Summer BBQ</td><td></td></tr><tr><td>Fri, 8 Jan 2027</td><td>Quiz Night</td><td></td></tr>",
      ),
    );
    const result = await new CambridgeHashAdapter().fetch(makeSource(), { days: 90 });
    expect(result.errors).toEqual([]);
    expect(result.events.flatMap((e) => e.title ?? [])).toEqual(["Quiz Night"]);
  });

  /** The table wait times out; the heading wait returns `page`. */
  function mockCalendarWithoutTable(page: string): void {
    mockedRender.mockImplementation(async ({ url, waitFor }) => {
      if (url !== CALENDAR_URL) return RENDERED_HTML;
      if (waitFor === "main table.cse-table") throw new Error("selector timeout");
      return page;
    });
  }

  it("treats a loaded calendar page with no table as no events, not a failure", async () => {
    mockCalendarWithoutTable("<main><h1>Calendar</h1><h3>Future events.</h3></main>");
    const result = await new CambridgeHashAdapter().fetch(makeSource(), { days: 90 });
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(3);
    expect(mockedRender).toHaveBeenLastCalledWith(expect.objectContaining({ url: CALENDAR_URL, waitFor: "main h3" }));
  });

  it("fails when the calendar page has neither the table nor its heading", async () => {
    mockCalendarWithoutTable("<main><h3>Something went wrong</h3></main>");
    const result = await new CambridgeHashAdapter().fetch(makeSource(), { days: 90 });
    expect(result.events).toHaveLength(3);
    expect(result.errors).toEqual([expect.stringMatching(/Calendar render failed.*selector timeout/)]);
  });
});
