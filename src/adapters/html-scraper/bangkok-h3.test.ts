import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import {
  BangkokH3Adapter,
  mergeByDate,
  parseFutureEvents,
  parseHomeRuns,
  wixTextLines,
} from "./bangkok-h3";

vi.mock("@/adapters/safe-fetch", () => ({ safeFetch: vi.fn() }));
vi.mock("@/pipeline/structure-hash", () => ({ generateStructureHash: vi.fn(() => "mock-hash-bkk") }));
vi.mock("@/lib/browser-render", () => ({ browserRender: vi.fn() }));

const { safeFetch } = await import("@/adapters/safe-fetch");
const { browserRender } = await import("@/lib/browser-render");
const mockedSafeFetch = vi.mocked(safeFetch);
const mockedBrowserRender = vi.mocked(browserRender);

const ZW = "​";
const NOW = new Date("2026-12-08T03:00:00Z");

/** Home page rich-text blocks, verbatim shape from bangkokhhh.org on 7 Dec 2026. */
const HOME_HTML = `<html><body>
<div data-testid="richTextElement"><p>Visitors info</p></div>
<div data-testid="richTextElement"><h4 class="font_4"><br>
<span><span><span><span>BH3 run no 2541 on 12 December at 1630 hrs&nbsp;</span><br>
<br>
<span>Hare: ''Agent Orange''&nbsp;</span><br>
<br>
<span>Location: Wat Toie, Pakkret, Nonthaburi</span></span></span></span></h4></div>
<div data-testid="richTextElement"><p>Parking a car? don't forget the B20 parking fee!</p></div>
<div data-testid="richTextElement"><p>Location</p></div>
<div data-testid="richTextElement"><h5 class="font_5"><a href="/x.pdf">&nbsp;<br>
&nbsp;<br>
<span><span><span>BH3 Run no 2542 on 19 December at 1630hrs</span></span></span><br>
<span><span><span>${ZW}</span></span></span><br>
${ZW}<span><span><span>Hare: 'Pussy Virus'</span></span></span><br>
<br>
<span><span><span>Location: t b a</span></span></span></a></h5></div>
</body></html>`;

/** /future-events rich-text blocks (7 Dec 2026). The year-less rows must be skipped. */
const FUTURE_HTML = `<html><body>
<div data-testid="richTextElement"><h5><span>28 November: BH3 Open outstation in Buriram.&nbsp;<br>
<br>
Hare: Our GM 'Horny Viking' Full details at this link</span></h5></div>
<div data-testid="richTextElement"><h5><span>19 December : BH3 Traditional Christmas run in Bangkok. Our hare extraordinaire -- PV</span></h5></div>
<div data-testid="richTextElement"><h5><span>27 Feb 2027: Vichai Senator Annual Snakehead run</span></h5></div>
<div data-testid="richTextElement"><h5><span>6 March 2027: Run Across Thailand. 'codpiece' and 'checkless'.</span></h5></div>
<div data-testid="richTextElement"><h5><span>20 March 2027: Run No 2555 'Nowroz Run</span></h5></div>
<div data-testid="richTextElement"><h5><span><span>${ZW}12 June 2027: BH3 50 years old and AGM</span></span></h5></div>
</body></html>`;

function makeSource(overrides?: Partial<Source>): Source {
  return {
    id: "src-bkk",
    name: "Bangkok H3 Website",
    url: "https://www.bangkokhhh.org",
    type: "HTML_SCRAPER",
    scrapeDays: 365,
    config: { upcomingOnly: true },
    ...overrides,
  } as Source;
}

function htmlResponse(html: string) {
  return { ok: true, status: 200, statusText: "OK", text: async () => html } as Response;
}

describe("wixTextLines", () => {
  it("splits rich-text blocks on <br> and drops zero-width characters", () => {
    const lines = wixTextLines(cheerio.load(HOME_HTML));
    expect(lines).toContain("BH3 run no 2541 on 12 December at 1630 hrs");
    expect(lines).toContain("Hare: 'Pussy Virus'");
    expect(lines.some((l) => l.includes(ZW))).toBe(false);
  });
});

describe("parseHomeRuns", () => {
  const lines = wixTextLines(cheerio.load(HOME_HTML));

  it("reads both runs with run number, time, hare and location", () => {
    const runs = parseHomeRuns(lines, NOW, "https://www.bangkokhhh.org");
    expect(runs).toEqual([
      {
        date: "2026-12-12",
        kennelTags: ["bkk-h3"],
        runNumber: 2541,
        hares: "Agent Orange",
        location: "Wat Toie, Pakkret, Nonthaburi",
        startTime: "16:30",
        sourceUrl: "https://www.bangkokhhh.org",
      },
      {
        date: "2026-12-19",
        kennelTags: ["bkk-h3"],
        runNumber: 2542,
        hares: "Pussy Virus",
        location: undefined,
        startTime: "16:30",
        sourceUrl: "https://www.bangkokhhh.org",
      },
    ]);
  });

  it("puts a January run in the next year when read in December", () => {
    const runs = parseHomeRuns(["BH3 run no 2544 on 2 January at 1630 hrs"], NOW, "u");
    expect(runs[0].date).toBe("2027-01-02");
  });

  it("reads 'Sept' and abbreviated months", () => {
    expect(parseHomeRuns(["BH3 run no 2575 on 4 Sept 2027 at 1630 hrs"], NOW, "u")[0].date).toBe("2027-09-04");
    expect(parseHomeRuns(["BH3 run no 2545 on 9 Jan at 1630 hrs"], NOW, "u")[0].date).toBe("2027-01-09");
  });

  it("reads a header with punctuation after the month or year", () => {
    expect(parseHomeRuns(["BH3 run no 2545 on 9 January, at 1630 hrs"], NOW, "u")[0]).toMatchObject({ date: "2027-01-09", startTime: "16:30" });
    expect(parseHomeRuns(["BH3 run no 2600 on 4 March 2028, at 1630hrs."], NOW, "u")[0]).toMatchObject({ date: "2028-03-04", startTime: "16:30" });
  });

  it("skips a header whose month word is not a month", () => {
    expect(parseHomeRuns(["BH3 run no 2545 on 9 Marching at 1630 hrs"], NOW, "u")).toEqual([]);
  });

  it("keeps an explicit year", () => {
    const runs = parseHomeRuns(["BH3 run no 2600 on 4 March 2028 at 1630 hrs"], NOW, "u");
    expect(runs[0].date).toBe("2028-03-04");
  });

  it("does not read a later run's fields into an earlier run", () => {
    const runs = parseHomeRuns(
      ["BH3 run no 2541 on 12 December", "BH3 run no 2542 on 19 December", "Hare: Late"],
      NOW,
      "u",
    );
    expect(runs[0].hares).toBeUndefined();
    expect(runs[1].hares).toBe("Late");
  });

  it("leaves startTime undefined when the header has no time", () => {
    const runs = parseHomeRuns(["BH3 run no 2541 on 12 December"], NOW, "u");
    expect(runs[0].startTime).toBeUndefined();
  });
});

describe("parseFutureEvents", () => {
  const events = parseFutureEvents(wixTextLines(cheerio.load(FUTURE_HTML)), "https://www.bangkokhhh.org/future-events");

  it("reads only rows with an explicit year", () => {
    expect(events.map((e) => e.date)).toEqual(["2027-02-27", "2027-03-06", "2027-03-20", "2027-06-12"]);
  });

  it("takes the first sentence as the title and keeps the rest as description", () => {
    expect(events[1]).toMatchObject({ title: "Run Across Thailand", description: "Run Across Thailand. 'codpiece' and 'checkless'." });
    expect(events[0]).toMatchObject({ title: "Vichai Senator Annual Snakehead run" });
    expect(events[0].description).toBeUndefined();
  });

  it("reads 'Run No 2555' as the run number", () => {
    expect(events[2]).toMatchObject({ runNumber: 2555, title: "Nowroz Run" });
  });
});

describe("mergeByDate", () => {
  it("keeps the home-page run and borrows the special's title", () => {
    const merged = mergeByDate(
      [{ date: "2026-12-19", kennelTags: ["bkk-h3"], runNumber: 2542 }],
      [
        { date: "2026-12-19", kennelTags: ["bkk-h3"], title: "Christmas run" },
        { date: "2027-02-27", kennelTags: ["bkk-h3"], title: "Snakehead run" },
      ],
    );
    expect(merged).toEqual([
      { date: "2026-12-19", kennelTags: ["bkk-h3"], runNumber: 2542, title: "Christmas run", description: undefined },
      { date: "2027-02-27", kennelTags: ["bkk-h3"], title: "Snakehead run" },
    ]);
  });
});

describe("BangkokH3Adapter.fetch", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    mockedSafeFetch.mockReset();
    mockedBrowserRender.mockReset();
  });
  afterEach(() => vi.useRealTimers());

  it("reads the home page and future events with a plain fetch", async () => {
    mockedSafeFetch.mockImplementation(async (url) =>
      htmlResponse(String(url).endsWith("/future-events") ? FUTURE_HTML : HOME_HTML),
    );
    const result = await new BangkokH3Adapter().fetch(makeSource(), { days: 365 });
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => [e.date, e.runNumber])).toEqual([
      ["2026-12-12", 2541],
      ["2026-12-19", 2542],
      ["2027-02-27", undefined],
      ["2027-03-06", undefined],
      ["2027-03-20", 2555],
      ["2027-06-12", undefined],
    ]);
    expect(result.diagnosticContext).toMatchObject({ fetchMethod: "fetchHTMLPage", homeRuns: 2, futureEvents: 4 });
    expect(mockedBrowserRender).not.toHaveBeenCalled();
  });

  it("falls back to the browser render when the plain page has no run header", async () => {
    mockedSafeFetch.mockImplementation(async (url) =>
      htmlResponse(String(url).endsWith("/future-events") ? FUTURE_HTML : "<html><body><div id='SITE'></div></body></html>"),
    );
    mockedBrowserRender.mockResolvedValue(HOME_HTML);
    const result = await new BangkokH3Adapter().fetch(makeSource(), { days: 365 });
    expect(result.errors).toEqual([]);
    expect(result.diagnosticContext).toMatchObject({ fetchMethod: "browser-render", homeRuns: 2 });
  });

  it("falls back to the browser render when the plain fetch is blocked", async () => {
    mockedSafeFetch.mockImplementation(async (url) =>
      String(url).endsWith("/future-events")
        ? htmlResponse(FUTURE_HTML)
        : ({ ok: false, status: 403, statusText: "Forbidden" } as Response),
    );
    mockedBrowserRender.mockResolvedValue(HOME_HTML);
    const result = await new BangkokH3Adapter().fetch(makeSource(), { days: 365 });
    expect(result.errors).toEqual([]);
    expect(result.diagnosticContext).toMatchObject({ fetchMethod: "browser-render", homeRuns: 2 });
  });

  it("reports both failures when the plain fetch and the render fail", async () => {
    mockedSafeFetch.mockImplementation(async (url) =>
      String(url).endsWith("/future-events")
        ? htmlResponse(FUTURE_HTML)
        : ({ ok: false, status: 403, statusText: "Forbidden" } as Response),
    );
    mockedBrowserRender.mockRejectedValue(new Error("render down"));
    const result = await new BangkokH3Adapter().fetch(makeSource(), { days: 365 });
    expect(result.errors[0]).toBe("HTTP 403: Forbidden");
    expect(result.errors.length).toBeGreaterThan(1);
    expect(result.events.every((e) => e.runNumber === undefined || e.runNumber === 2555)).toBe(true);
  });

  it("reports a run header it cannot read instead of dropping the run silently", async () => {
    const html = HOME_HTML.replace("BH3 Run no 2542 on 19 December", "BH3 Run no 2542 on 19 Decembre");
    mockedSafeFetch.mockImplementation(async (url) =>
      htmlResponse(String(url).endsWith("/future-events") ? FUTURE_HTML : html),
    );
    const result = await new BangkokH3Adapter().fetch(makeSource(), { days: 365 });
    expect(result.events.map((e) => e.runNumber)).toContain(2541);
    expect(result.errors).toEqual(['BangkokH3: unreadable run header: "BH3 Run no 2542 on 19 Decembre at 1630hrs"']);
  });

  it("sends requests through the residential proxy when the config asks", async () => {
    mockedSafeFetch.mockImplementation(async (url) =>
      htmlResponse(String(url).endsWith("/future-events") ? FUTURE_HTML : HOME_HTML),
    );
    await new BangkokH3Adapter().fetch(makeSource({ config: { upcomingOnly: true, useResidentialProxy: true } }), { days: 365 });
    expect(mockedSafeFetch.mock.calls.every(([, init]) => (init as { useResidentialProxy?: boolean }).useResidentialProxy === true)).toBe(true);
  });

  it("reports an error when neither fetch finds a run", async () => {
    mockedSafeFetch.mockResolvedValue(htmlResponse("<html><body></body></html>"));
    mockedBrowserRender.mockResolvedValue("<html><body></body></html>");
    const result = await new BangkokH3Adapter().fetch(makeSource(), { days: 365 });
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual(["BangkokH3: no 'BH3 run no …' header found on the home page"]);
  });

  it("keeps the weekly runs when the future-events page fails, but reports it", async () => {
    mockedSafeFetch.mockImplementation(async (url) =>
      String(url).endsWith("/future-events")
        ? ({ ok: false, status: 503, statusText: "Service Unavailable" } as Response)
        : htmlResponse(HOME_HTML),
    );
    const result = await new BangkokH3Adapter().fetch(makeSource(), { days: 365 });
    expect(result.events.map((e) => e.runNumber)).toEqual([2541, 2542]);
    expect(result.errors).toEqual(["BangkokH3: future events page: HTTP 503: Service Unavailable"]);
  });

  it("honours the date window", async () => {
    mockedSafeFetch.mockImplementation(async (url) =>
      htmlResponse(String(url).endsWith("/future-events") ? FUTURE_HTML : HOME_HTML),
    );
    const result = await new BangkokH3Adapter().fetch(makeSource(), { days: 90 });
    expect(result.events.map((e) => e.date)).toEqual(["2026-12-12", "2026-12-19", "2027-02-27", "2027-03-06"]);
  });
});
