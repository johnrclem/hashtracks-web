import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as cheerio from "cheerio";
import {
  parseCalgaryRunNumber,
  parseCalgaryTitle,
  parseCalgaryTime,
  parseCalgaryHares,
  CalgaryH3HomeAdapter,
} from "./calgary-h3-home";
import * as utils from "../utils";
import type { FetchHTMLSuccess } from "../utils";

vi.mock("../utils", async () => {
  const actual = await vi.importActual<typeof import("../utils")>("../utils");
  return {
    ...actual,
    fetchBrowserRenderedPage: vi.fn(),
  };
});

// ---------------------------------------------------------------------------
// parseCalgaryRunNumber
// ---------------------------------------------------------------------------

describe("parseCalgaryRunNumber", () => {
  it("extracts run number from '#2455 - 5'r Run'", () => {
    expect(parseCalgaryRunNumber("#2455 - 5'r Run")).toBe(2455);
  });

  it("returns undefined for 'Bad Thursday Hash' (no #)", () => {
    expect(parseCalgaryRunNumber("Bad Thursday Hash")).toBeUndefined();
  });

  it("handles '#1234' with no dash", () => {
    expect(parseCalgaryRunNumber("#1234")).toBe(1234);
  });
});

// ---------------------------------------------------------------------------
// parseCalgaryTitle
// ---------------------------------------------------------------------------

describe("parseCalgaryTitle", () => {
  it("strips '#2455 - ' prefix", () => {
    expect(parseCalgaryTitle("#2455 - 5'r Run")).toBe("5'r Run");
  });

  it("returns full title when no # prefix", () => {
    expect(parseCalgaryTitle("Bad Thursday Hash")).toBe("Bad Thursday Hash");
  });

  it("handles em-dash separator", () => {
    expect(parseCalgaryTitle("#2455 \u2014 Trail Name")).toBe("Trail Name");
  });

  // #896: TBA upcoming runs have a bare "#NNNN \u2013" title (run number + dash + nothing).
  // Stripping the prefix would leave an empty string, and the merge pipeline then
  // synthesizes "Calgary H3 Trail #N" \u2014 burying the source's verbatim TBA marker.
  // Preserve the raw title in that case.
  it("preserves bare '#NNNN \u2013' for TBA upcoming runs (#896)", () => {
    expect(parseCalgaryTitle("#2460 \u2013")).toBe("#2460 \u2013");
    expect(parseCalgaryTitle("#2460 -")).toBe("#2460 -");
    expect(parseCalgaryTitle("#2460 \u2014")).toBe("#2460 \u2014");
  });
});

// ---------------------------------------------------------------------------
// parseCalgaryTime
// ---------------------------------------------------------------------------

describe("parseCalgaryTime", () => {
  it("extracts first time from range '7:00 pm - 10:00 pm'", () => {
    expect(parseCalgaryTime("7:00 pm - 10:00 pm")).toBe("19:00");
  });

  it("handles single time '5:30 pm'", () => {
    expect(parseCalgaryTime("5:30 pm")).toBe("17:30");
  });

  it("defaults to 19:00 for unparseable string", () => {
    expect(parseCalgaryTime("TBD")).toBe("19:00");
  });
});

// ---------------------------------------------------------------------------
// CalgaryH3HomeAdapter
// ---------------------------------------------------------------------------

describe("parseCalgaryHares (#3232)", () => {
  it.each([
    [" Pyro ", "Pyro"],
    ["Liquor Lots and OPP", "Liquor Lots and OPP"],
    ["Twisted Sister & Hardly", "Twisted Sister & Hardly"],
    ["You could hare this run!", null],
    ["Hare needed", null],
    ["", undefined],
    [undefined, undefined],
  ])("reads %j", (text, expected) => {
    expect(parseCalgaryHares(text)).toBe(expected);
  });
});

describe("CalgaryH3HomeAdapter", () => {
  const adapter = new CalgaryH3HomeAdapter();

  const mockSource = {
    id: "test-calgary-home",
    url: "https://home.onon.org/upcumming-runs",
  } as Parameters<typeof adapter.fetch>[0];

  // Freeze the clock at the fixtures' era so the windowed/year-inferred assertions never age out (#2066).
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-04-01T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("parses events from Events Manager HTML", async () => {
    vi.mocked(utils.fetchBrowserRenderedPage).mockResolvedValue({
      ok: true,
      html: "",
      $: cheerio.load(`
        <div class="em-event em-item">
          <div class="em-item-title"><a href="https://home.onon.org/events/2455/">#2455 - 5'r Run</a></div>
          <div class="em-event-date">April 2, 2026</div>
          <div class="em-event-time">7:00 pm - 10:00 pm</div>
          <div class="em-event-location">Kensington Pub</div>
        </div>
        <div class="em-event em-item">
          <div class="em-item-title"><a href="https://home.onon.org/events/bad-thursday/">Bad Thursday Hash</a></div>
          <div class="em-event-date">April 9, 2026</div>
          <div class="em-event-time">6:30 pm - 9:30 pm</div>
          <div class="em-event-location">Ship & Anchor</div>
        </div>
      `),
      structureHash: "cal123",
      fetchDurationMs: 3000,
    } as FetchHTMLSuccess);

    const result = await adapter.fetch(mockSource);
    expect(result.errors).toHaveLength(0);
    expect(result.events).toHaveLength(2);

    const run2455 = result.events[0];
    expect(run2455.runNumber).toBe(2455);
    expect(run2455.title).toBe("5'r Run");
    expect(run2455.date).toBe("2026-04-02");
    expect(run2455.startTime).toBe("19:00");
    expect(run2455.location).toBe("Kensington Pub");
    expect(run2455.kennelTags[0]).toBe("ch3-ab");
    expect(run2455.sourceUrl).toBe("https://home.onon.org/events/2455/");

    // No attendees line in these items: no hare signal.
    expect(run2455.hares).toBeUndefined();

    const badThursday = result.events[1];
    expect(badThursday.runNumber).toBeUndefined();
    expect(badThursday.title).toBe("Bad Thursday Hash");
    expect(badThursday.date).toBe("2026-04-09");
    expect(badThursday.startTime).toBe("18:30");
  });

  it("reads the hare from the attendees meta line (live markup, #3232)", async () => {
    const item = (title: string, date: string, hare: string) => `
      <div class="em-event em-item">
        <div class="em-item-info">
          <h3 class="em-item-title"><a href="https://home.onon.org/events/x">${title}</a></h3>
          <div class="em-event-meta em-item-meta">
            <div class="em-item-meta-line em-event-date em-event-meta-datetime"><span class="em-icon-calendar em-icon"></span> ${date}&nbsp;&nbsp; </div>
            <div class="em-item-meta-line em-event-time em-event-meta-datetime"><span class="em-icon-clock em-icon"></span> 7:00 pm – 10:00 pm </div>
            <div class="em-item-meta-line em-event-location"><span class="em-icon-location em-icon"></span> <a href="https://home.onon.org/locations/tba">TBA</a></div>
            <div class="em-item-meta-line em-item-taxonomy em-event-categories"><span class="em-icon-category em-icon"></span> <div><ul class="event-categories"><li><a href="https://home.onon.org/events/categories/hash">Hash</a></li></ul></div></div>
            <div class="em-item-meta-line em-item-taxonomy em-event-categories"><span class="em-icon-attendees em-icon"></span> <div>${hare}</div></div>
          </div>
          <div class="em-item-desc"> ${hare} has volunteered to set trail. </div>
        </div>
      </div>`;
    vi.mocked(utils.fetchBrowserRenderedPage).mockResolvedValue({
      ok: true,
      html: "",
      $: cheerio.load(
        item("Pyro Has a Plan – A Trail will Happen!", "April 6, 2026", "Pyro") +
        item("#2499 –", "April 13, 2026", "You could hare this run!"),
      ),
      structureHash: "cal123",
      fetchDurationMs: 3000,
    } as FetchHTMLSuccess);

    const result = await adapter.fetch(mockSource);
    expect(result.events.map((e) => e.hares)).toEqual(["Pyro", null]);
  });

  it("reports an event titled CANCELLED instead of publishing it", async () => {
    const item = (slug: string, title: string, date: string) => `
      <div class="em-event em-item">
        <div class="em-item-title"><a href="https://home.onon.org/events/${slug}/">${title}</a></div>
        <div class="em-event-date">${date}</div>
        <div class="em-event-time">12:00 pm - 3:00 pm</div>
      </div>`;
    vi.mocked(utils.fetchBrowserRenderedPage).mockResolvedValue({
      ok: true,
      html: "",
      $: cheerio.load(
        item("cogs", "*CANCELLED* – COGS – Calgary Only Goes Sometimes Bike Hash", "April 12, 2026") +
        item("2499", "#2499 – Spring Run", "April 13, 2026"),
      ),
      structureHash: "cal123",
      fetchDurationMs: 3000,
    } as FetchHTMLSuccess);

    const result = await adapter.fetch(mockSource);
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => e.runNumber)).toEqual([2499]);
    expect(result.cancelledRuns).toEqual([
      expect.objectContaining({
        date: "2026-04-12", kennelTags: ["ch3-ab"], startTime: "12:00",
        sourceUrl: "https://home.onon.org/events/cogs/",
      }),
    ]);
  });

  it("returns error when browser render fails", async () => {
    vi.mocked(utils.fetchBrowserRenderedPage).mockResolvedValue({
      ok: false,
      result: {
        events: [],
        errors: ["Browser render failed: timeout"],
        errorDetails: { fetch: [{ url: mockSource.url, message: "timeout" }] },
      },
    });

    const result = await adapter.fetch(mockSource);
    expect(result.events).toHaveLength(0);
    expect(result.errors).toContain("Browser render failed: timeout");
  });

  it("skips events with unparseable dates", async () => {
    vi.mocked(utils.fetchBrowserRenderedPage).mockResolvedValue({
      ok: true,
      html: "",
      $: cheerio.load(`
        <div class="em-event em-item">
          <div class="em-item-title"><a href="#">Good Event</a></div>
          <div class="em-event-date">April 2, 2026</div>
          <div class="em-event-time">7:00 pm</div>
        </div>
        <div class="em-event em-item">
          <div class="em-item-title"><a href="#">Bad Date Event</a></div>
          <div class="em-event-date">Not a real date</div>
          <div class="em-event-time">7:00 pm</div>
        </div>
      `),
      structureHash: "abc",
      fetchDurationMs: 100,
    } as FetchHTMLSuccess);

    const result = await adapter.fetch(mockSource);
    expect(result.events).toHaveLength(1);
    expect(result.events[0].title).toBe("Good Event");
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("includes diagnostic context", async () => {
    vi.mocked(utils.fetchBrowserRenderedPage).mockResolvedValue({
      ok: true,
      html: "",
      $: cheerio.load(`<div class="em-event em-item">
        <div class="em-item-title"><a href="#">#100 - Test</a></div>
        <div class="em-event-date">April 2, 2026</div>
        <div class="em-event-time">7:00 pm</div>
      </div>`),
      structureHash: "abc",
      fetchDurationMs: 2500,
    } as FetchHTMLSuccess);

    const result = await adapter.fetch(mockSource);
    expect(result.diagnosticContext).toBeDefined();
    expect(result.diagnosticContext!.fetchMethod).toBe("browser-render");
    expect(result.diagnosticContext!.fetchDurationMs).toBe(2500);
    expect(result.diagnosticContext!.eventItemsFound).toBe(1);
  });
});
