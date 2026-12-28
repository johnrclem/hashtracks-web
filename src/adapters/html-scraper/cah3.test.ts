import * as cheerio from "cheerio";
import {
  parseCah3Title,
  parseCah3Body,
  parseCah3Post,
  parseCah3Hareline,
  parseCah3NextRun,
  buildCah3HarelineEvents,
  Cah3Adapter,
} from "./cah3";
import * as wordpressApi from "../wordpress-api";

vi.mock("../wordpress-api");
// safeFetch is what fetchHTMLPage calls for /hareline/ and /runs-news/.
vi.mock("@/adapters/safe-fetch", () => ({ safeFetch: vi.fn() }));
vi.mock("@/pipeline/structure-hash", () => ({ generateStructureHash: vi.fn(() => "mock-hash-cah3") }));

const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

/** Markup of https://cah3.net/hareline/ as served on 2026-12-28 (rows trimmed). */
const HARELINE_HTML = `<main><div class="entry-content wp-block-post-content">
<h2 class="wp-block-heading">Upcoming Hareline</h2>
<figure class="wp-block-table is-style-stripes has-small-font-size"><table><thead><tr><th>Run</th><th>Date</th><th>Hares</th></tr></thead><tbody><tr><td><a href="https://www.facebook.com/events/1482622653236644/">#553</a></td><td>2 Jan</td><td>New Year Beach Picnic</td></tr><tr><td><a href="https://www.facebook.com/events/1321723416511820/">#554</a></td><td>16 Jan</td><td>Bold Fokker &amp; Dancing with Dogs</td></tr><tr><td><a href="https://www.facebook.com/events/956017850482762/">#563</a></td><td>22 May</td><td>Toblerone, Cocky Berliner &amp; Schnitzel</td></tr><tr><td><a href="https://www.facebook.com/events/1521431789596667/">#567</a></td><td>17 Jul</td><td>TBC</td></tr><tr><td><a href="https://www.facebook.com/events/1705099770832054/">#569</a></td><td>14 Aug</td><td>Brother Lover, Blaw Bags &amp; Pussy De Luxe</td></tr><tr><td><a href="https://www.facebook.com/events/994334669680464/">#TBC</a></td><td>30 Sep (Thu)</td><td>TBC</td></tr></tbody></table></figure>
<hr class="wp-block-separator has-alpha-channel-opacity"/>
<h3 class="wp-block-heading has-text-align-center">Cha-Am Hash needs Hares!</h3>
</div></main>`;

/** Markup of https://cah3.net/runs-news/ as served on 2026-12-28. */
const RUNS_NEWS_HTML = `<main><div class="entry-content wp-block-post-content">
<div class="wp-block-group has-text-color has-background">
<h2 class="wp-block-heading">Next Run / Event</h2>
<h3 class="wp-block-heading">Run #553: New Year Beach Picnic</h3>
<figure class="wp-block-image size-large"><img src="https://cah3.net/wp-content/uploads/2026/12/image-1024x577.png" alt="Cha-Am Hash New Year Beach Picnic — Run #553"/></figure>
<p><strong>Saturday 2 January 2027 · 16:00</strong></p>
<p><strong>Where:</strong>&nbsp;Suan Son Beach, FXXF+HR2 Nong Kae, Hua Hin District, Prachuap Khiri Khan.</p>
<p><strong>Google Maps:</strong>&nbsp;<a href="https://maps.app.goo.gl/3JuanExf4rcaWukf6">Meeting point</a>&nbsp;·&nbsp;<a href="https://maps.app.goo.gl/R2igoMzvwdfz4ybaA">Parking</a></p>
<p>We’re kicking off the New Year with a relaxed beach picnic instead of a trail. Bring your own food, drinks, beach mat or chair. Everyone is welcome; no registration or fees.</p>
<p><a href="https://www.facebook.com/events/1482622653236644/">View the full event on Facebook</a></p>
</div>
<hr class="wp-block-separator has-alpha-channel-opacity"/>
<h2 class="wp-block-heading">More from Cha-Am Hash</h2>
<p><strong>🏃 On-On!</strong><br>Want to know where we&#8217;re hashing next? Visit our&nbsp;<strong><a href="https://www.facebook.com/profile.php?id=1&amp;sk=events">Facebook Events</a></strong>&nbsp;page.</p>
</div></main>`;

/** The day the fixtures were taken; the hareline has no year, so tests pin "now". */
const FIXTURE_NOW = new Date("2026-12-28T20:30:00Z");

/** Serve the two pages by URL; `null` answers 500 for that page. */
function mockPages(pages: { hareline: string | null; runsNews: string | null }) {
  mockedSafeFetch.mockImplementation(async (url) => {
    const html = String(url).includes("/hareline/") ? pages.hareline : pages.runsNews;
    return {
      ok: html !== null,
      status: html === null ? 500 : 200,
      statusText: html === null ? "Internal Server Error" : "OK",
      text: () => Promise.resolve(html ?? ""),
      headers: new Headers({ "content-type": "text/html" }),
    } as Response;
  });
}

describe("parseCah3Title", () => {
  it("parses run number and date from a typical title", () => {
    const result = parseCah3Title(
      "Run 533 Saturday 8th March 2025",
      "2025-03-01T00:00:00",
    );
    expect(result.runNumber).toBe(533);
    expect(result.date).toBe("2025-03-08");
  });

  it("parses colon-separated title", () => {
    const result = parseCah3Title(
      "Run 534: Songkran Outstation APR 10 & 11",
      "2025-04-01T00:00:00",
    );
    expect(result.runNumber).toBe(534);
    // Should at least get the first date
    expect(result.date).toBe("2025-04-10");
  });

  it("parses title with month name and year", () => {
    const result = parseCah3Title(
      "Run 532 Saturday February 8 2025",
      "2025-01-15T00:00:00",
    );
    expect(result.runNumber).toBe(532);
    expect(result.date).toBe("2025-02-08");
  });

  it("returns undefined date when no date in title", () => {
    const result = parseCah3Title(
      "Run 530 Special Event",
      "2025-01-01T00:00:00",
    );
    expect(result.runNumber).toBe(530);
    expect(result.date).toBeUndefined();
  });

  it("infers date when publish date carries a timezone offset (utcRef regression)", () => {
    // WordPress dates may carry an offset like "+07:00". The earlier
    // utcRef helper appended "Z" unconditionally, producing an Invalid
    // Date and silently breaking year inference for every offset-bearing
    // post. This test pins the format so future helper changes can't
    // reintroduce the regression.
    const result = parseCah3Title(
      "Run 534: Songkran Outstation APR 10 & 11",
      "2026-04-07T12:40:57+07:00",
    );
    expect(result.runNumber).toBe(534);
    expect(result.date).toBe("2026-04-10");
  });
});

describe("parseCah3Body", () => {
  it("extracts labeled fields from body HTML", () => {
    const body = `
<p>Hare: Rusty Nail</p>
<p>Location: Cha-Am Beach Park</p>
<p>Time: 4:00 PM</p>
`;
    const result = parseCah3Body(body);
    expect(result.hares).toBe("Rusty Nail");
    expect(result.location).toBe("Cha-Am Beach Park");
    expect(result.startTime).toBe("16:00");
  });

  it("returns undefined for missing fields", () => {
    const body = "<p>Just some random post content</p>";
    const result = parseCah3Body(body);
    expect(result.hares).toBeUndefined();
    expect(result.location).toBeUndefined();
    expect(result.startTime).toBeUndefined();
  });
});

describe("parseCah3Post", () => {
  it("parses a complete post", () => {
    const result = parseCah3Post({
      title: "Run 533 Saturday 8th March 2025",
      content: "<p>Hare: Rusty Nail</p><p>Location: Cha-Am Beach</p>",
      url: "https://cah3.net/?p=123",
      date: "2025-03-01T00:00:00",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.event.date).toBe("2025-03-08");
      expect(result.event.kennelTags[0]).toBe("cah3");
      expect(result.event.runNumber).toBe(533);
      expect(result.event.hares).toBe("Rusty Nail");
      expect(result.event.location).toBe("Cha-Am Beach");
      expect(result.event.sourceUrl).toBe("https://cah3.net/?p=123");
    }
  });

  it("filters non-run posts", () => {
    const result = parseCah3Post({
      title: "Welcome to Cha-Am H3",
      content: "<p>About us</p>",
      url: "https://cah3.net/?p=1",
      date: "2025-01-01T00:00:00",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not-run-post");
  });

  it("returns no-date when title and body both lack a parseable date", () => {
    const result = parseCah3Post({
      title: "Run 533: Saurkrap's Cat Sanctuary Run",
      content: "<p>Some directions without a date</p>",
      url: "https://cah3.net/?p=456",
      date: "2026-03-16T12:40:57",
    });
    // Do NOT fall back to the WordPress publish date — it's the
    // announcement date and may be days before the actual Saturday run.
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("no-date");
  });

  it("uses default start time when body has no time", () => {
    const result = parseCah3Post({
      title: "Run 533 Saturday 8th March 2025",
      content: "<p>Hare: Rusty Nail</p>",
      url: "https://cah3.net/?p=123",
      date: "2025-03-01T00:00:00",
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.event.startTime).toBe("16:00");
  });
});

describe("parseCah3Hareline (#4187)", () => {
  const parse = (html: string, now = FIXTURE_NOW) => parseCah3Hareline(cheerio.load(html), now);

  it("reads run number, date and the third cell from each row", () => {
    const { tableFound, rows, undatedRows } = parse(HARELINE_HTML);
    expect(tableFound).toBe(true);
    expect(undatedRows).toEqual([]);
    expect(rows.map((r) => [r.runNumber, r.date, r.cell])).toEqual([
      [553, "2027-01-02", "New Year Beach Picnic"],
      [554, "2027-01-16", "Bold Fokker & Dancing with Dogs"],
      [563, "2027-05-22", "Toblerone, Cocky Berliner & Schnitzel"],
      [567, "2027-07-17", null],
      [569, "2027-08-14", "Brother Lover, Blaw Bags & Pussy De Luxe"],
      [undefined, "2027-09-30", null],
    ]);
    expect(rows[0].facebookUrl).toBe("https://www.facebook.com/events/1482622653236644/");
  });

  it("keeps the year of a run that has just gone by", () => {
    const { rows } = parse(HARELINE_HTML, new Date("2027-01-20T12:00:00Z"));
    expect(rows.slice(0, 2).map((r) => r.date)).toEqual(["2027-01-02", "2027-01-16"]);
  });

  it("drops last season's rows instead of filing them a year ahead", () => {
    // In August 2027 "2 Jan" would resolve to 2028-01-02, a Sunday.
    const { rows, undatedRows } = parse(HARELINE_HTML, new Date("2027-08-10T12:00:00Z"));
    expect(rows.map((r) => r.date)).toEqual(["2027-07-17", "2027-08-14", "2027-09-30"]);
    expect(undatedRows).toEqual(["#553 2 Jan", "#554 16 Jan", "#563 22 May"]);
  });

  it("drops a row whose stated weekday disagrees with its date", () => {
    const html = HARELINE_HTML.replace("30 Sep (Thu)", "30 Sep (Fri)");
    const { rows, undatedRows } = parse(html);
    expect(rows.some((r) => r.date.endsWith("-09-30"))).toBe(false);
    expect(undatedRows).toEqual(["#TBC 30 Sep (Fri)"]);
  });

  it("reports a page without the Run / Date table", () => {
    const result = parse("<main><table><thead><tr><th>Name</th><th>Role</th></tr></thead><tbody><tr><td>GM</td><td>x</td></tr></tbody></table></main>");
    expect(result).toEqual({ tableFound: false, rows: [], undatedRows: [] });
  });
});

describe("parseCah3NextRun (#4187)", () => {
  it("reads the next run's name, date, time and venue", () => {
    expect(parseCah3NextRun(cheerio.load(RUNS_NEWS_HTML))).toEqual({
      runNumber: 553,
      title: "New Year Beach Picnic",
      date: "2027-01-02",
      startTime: "16:00",
      location: "Suan Son Beach, FXXF+HR2 Nong Kae, Hua Hin District, Prachuap Khiri Khan",
      locationUrl: "https://maps.app.goo.gl/3JuanExf4rcaWukf6",
      description:
        "We’re kicking off the New Year with a relaxed beach picnic instead of a trail. Bring your own food, drinks, beach mat or chair. Everyone is welcome; no registration or fees.",
    });
  });

  it("reads a 12-hour start time", () => {
    const at = (line: string) =>
      parseCah3NextRun(cheerio.load(RUNS_NEWS_HTML.replace("Saturday 2 January 2027 · 16:00", line)))?.startTime;
    expect(at("Saturday 2 January 2027 · 3:30 pm")).toBe("15:30");
    expect(at("Saturday 2 January 2027 · 3:30pm")).toBe("15:30");
    expect(at("Saturday 2 January 2027")).toBeUndefined();
  });

  it("leaves out a venue that is still open", () => {
    const html = RUNS_NEWS_HTML.replace(/Suan Son Beach[^<]+/, "TBC");
    expect(parseCah3NextRun(cheerio.load(html))?.location).toBeUndefined();
  });

  it("returns null when the page names no run", () => {
    expect(parseCah3NextRun(cheerio.load("<main><h2>Next Run / Event</h2><p>Watch this space.</p></main>"))).toBeNull();
  });
});

describe("buildCah3HarelineEvents (#4187)", () => {
  const rows = parseCah3Hareline(cheerio.load(HARELINE_HTML), FIXTURE_NOW).rows;
  const next = parseCah3NextRun(cheerio.load(RUNS_NEWS_HTML));

  it("lays the next run's details over its hareline row", () => {
    const [first] = buildCah3HarelineEvents(rows, next, "https://cah3.net");
    expect(first).toEqual({
      date: "2027-01-02",
      kennelTags: ["cah3"],
      runNumber: 553,
      // "New Year Beach Picnic" in the Hares column is the run's name, not a hare.
      hares: null,
      title: "New Year Beach Picnic",
      startTime: "16:00",
      location: "Suan Son Beach, FXXF+HR2 Nong Kae, Hua Hin District, Prachuap Khiri Khan",
      locationUrl: "https://maps.app.goo.gl/3JuanExf4rcaWukf6",
      description: expect.stringContaining("relaxed beach picnic"),
      sourceUrl: "https://cah3.net/hareline/",
      externalLinks: [{ url: "https://www.facebook.com/events/1482622653236644/", label: "Facebook event" }],
    });
  });

  it("gives later rows hares and no title", () => {
    const events = buildCah3HarelineEvents(rows, next, "https://cah3.net");
    expect(events[1]).toMatchObject({
      date: "2027-01-16",
      runNumber: 554,
      hares: "Bold Fokker & Dancing with Dogs",
      startTime: "16:00",
    });
    expect(events[1].title).toBeUndefined();
    expect(events[1].location).toBeUndefined();
    // "TBC" clears a hare named earlier.
    expect(events[3]).toMatchObject({ runNumber: 567, hares: null });
  });

  it("never makes the hares the title when the next-run heading repeats them", () => {
    const events = buildCah3HarelineEvents(
      rows,
      { runNumber: 554, title: "Bold Fokker & Dancing with Dogs", date: "2027-01-16", startTime: "15:30" },
      "https://cah3.net",
    );
    expect(events[1].hares).toBe("Bold Fokker & Dancing with Dogs");
    expect(events[1].title).toBeUndefined();
    expect(events[1].startTime).toBe("15:30");
  });

  it("keeps a single hare, or hares joined by 'and', when the next-run heading repeats them", () => {
    const row = { runNumber: 564, date: "2027-06-05" };
    for (const cell of ["Drag Queen", "Toblerone and Schnitzel"]) {
      const [event] = buildCah3HarelineEvents([{ ...row, cell }], { runNumber: 564, title: cell }, "https://cah3.net");
      expect(event.hares).toBe(cell);
      expect(event.title).toBeUndefined();
    }
  });

  it("reads a run's name from the cell itself, whichever run is next", () => {
    // Next run is #554, and then no next-run page at all: #553 reads the same.
    for (const nextRun of [{ runNumber: 554, title: "Some Run" }, null]) {
      const [first] = buildCah3HarelineEvents(rows, nextRun, "https://cah3.net");
      expect(first).toMatchObject({ runNumber: 553, hares: null, title: "New Year Beach Picnic" });
    }
  });

  it("emits a next run the hareline doesn't list", () => {
    const events = buildCah3HarelineEvents(
      rows,
      { runNumber: 552, title: "Christmas Run", date: "2026-12-19", location: "Somewhere Bar" },
      "https://cah3.net",
    );
    expect(events).toHaveLength(rows.length + 1);
    expect(events.at(-1)).toMatchObject({
      date: "2026-12-19",
      runNumber: 552,
      title: "Christmas Run",
      startTime: "16:00",
      sourceUrl: "https://cah3.net/runs-news/",
    });
  });
});

describe("Cah3Adapter.fetch (#4187)", () => {
  const source = { id: "test-cah3", url: "https://cah3.net", scrapeDays: 150 } as never;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(FIXTURE_NOW);
    vi.mocked(wordpressApi.fetchWordPressRunPosts).mockResolvedValue({
      ok: true,
      posts: [
        // Since #2668 a post has no date anywhere.
        { title: "Run 542: Toy Boy & Cougar", content: "<p>RUN DIRECTIONS</p>", url: "https://cah3.net/run-542-toy-boy-cougar/", date: "2026-07-20T09:23:02" },
      ],
      fetchDurationMs: 150,
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  it("returns the hareline's runs inside the window, the next run enriched", async () => {
    mockPages({ hareline: HARELINE_HTML, runsNews: RUNS_NEWS_HTML });
    const result = await new Cah3Adapter().fetch(source, { days: 150 });

    expect(result.errors).toEqual([]);
    // 17 Jul, 14 Aug and 30 Sep are beyond 150 days.
    expect(result.events.map((e) => [e.runNumber, e.date])).toEqual([
      [553, "2027-01-02"],
      [554, "2027-01-16"],
      [563, "2027-05-22"],
    ]);
    expect(result.events[0]).toMatchObject({ title: "New Year Beach Picnic", startTime: "16:00", hares: null });
    expect(result.diagnosticContext).toMatchObject({
      harelineRows: 6,
      harelineUndatedRows: 0,
      nextRunFound: 553,
      postsFound: 1,
      skippedNoDate: 1,
    });
  });

  it("honours options.days", async () => {
    mockPages({ hareline: HARELINE_HTML, runsNews: RUNS_NEWS_HTML });
    const result = await new Cah3Adapter().fetch(source, { days: 365 });
    expect(result.events).toHaveLength(6);
  });

  it("reports an error when the hareline has no rows", async () => {
    const emptied = `${HARELINE_HTML.split("<tbody>")[0]}<tbody></tbody>${HARELINE_HTML.split("</tbody>")[1]}`;
    mockPages({ hareline: emptied, runsNews: RUNS_NEWS_HTML });
    const result = await new Cah3Adapter().fetch(source, { days: 150 });
    // The next-run page still gives its one run; the error keeps reconcile off.
    expect(result.events.map((e) => [e.runNumber, e.sourceUrl])).toEqual([[553, "https://cah3.net/runs-news/"]]);
    expect(result.errors).toEqual(["CAH3 hareline: none of the 0 row(s) has a date in the upcoming window"]);
  });

  it("reports an error when the hareline table is gone", async () => {
    mockPages({ hareline: "<main><p>See our Facebook page.</p></main>", runsNews: RUNS_NEWS_HTML });
    const result = await new Cah3Adapter().fetch(source, { days: 150 });
    expect(result.errors).toEqual(["CAH3 hareline: no Run / Date table found on the page"]);
  });

  it("reports an error when the hareline page fails", async () => {
    mockPages({ hareline: null, runsNews: RUNS_NEWS_HTML });
    const result = await new Cah3Adapter().fetch(source, { days: 150 });
    expect(result.errors).toEqual(["CAH3 hareline: HTTP 500: Internal Server Error"]);
  });

  it("keeps the hareline's runs when the next-run page or the posts API fails", async () => {
    mockPages({ hareline: HARELINE_HTML, runsNews: null });
    vi.mocked(wordpressApi.fetchWordPressRunPosts).mockResolvedValue({
      ok: false,
      result: { events: [], errors: ["CAH3 WordPress API returned no posts"] },
    });
    const result = await new Cah3Adapter().fetch(source, { days: 150 });

    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(3);
    // The cell is a run's name with or without the next-run page.
    expect(result.events[0]).toMatchObject({ runNumber: 553, hares: null, title: "New Year Beach Picnic" });
    expect(result.diagnosticContext).toMatchObject({
      nextRunFetchError: "HTTP 500: Internal Server Error",
      postsFetchError: "CAH3 WordPress API returned no posts",
    });
  });

  it("still returns a dated run post, and not one the hareline already lists", async () => {
    mockPages({ hareline: HARELINE_HTML, runsNews: RUNS_NEWS_HTML });
    vi.mocked(wordpressApi.fetchWordPressRunPosts).mockResolvedValue({
      ok: true,
      posts: [
        { title: "Run 552: Christmas Run Saturday 19th December 2026", content: "<p>Hare: Santa</p>", url: "https://cah3.net/run-552/", date: "2026-12-14T09:00:00" },
        { title: "Run 553 Saturday 2nd January 2027", content: "<p>RUN DIRECTIONS</p>", url: "https://cah3.net/run-553/", date: "2026-12-27T09:00:00" },
      ],
      fetchDurationMs: 150,
    });
    const result = await new Cah3Adapter().fetch(source, { days: 150 });

    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => [e.runNumber, e.sourceUrl])).toEqual([
      [553, "https://cah3.net/hareline/"],
      [554, "https://cah3.net/hareline/"],
      [563, "https://cah3.net/hareline/"],
      [552, "https://cah3.net/run-552/"],
    ]);
  });

  it("does not count undated posts as errors (#2668)", async () => {
    mockPages({ hareline: HARELINE_HTML, runsNews: RUNS_NEWS_HTML });
    vi.mocked(wordpressApi.fetchWordPressRunPosts).mockResolvedValue({
      ok: true,
      posts: [
        { title: "Run 541: Bangs My Sister & Brother Lover", content: "<p>Sam Phan Nam Spillway West</p>", url: "https://cah3.net/run-541/", date: "2026-07-06T11:19:21" },
        { title: "Run 540: Majestic Ballcock & HTT", content: "<p>GPS Coordinates N 12.5248534</p>", url: "https://cah3.net/run-540/", date: "2026-07-01T10:26:59" },
      ],
      fetchDurationMs: 150,
    });
    const result = await new Cah3Adapter().fetch(source, { days: 150 });
    expect(result.errors).toEqual([]);
    expect(result.diagnosticContext).toMatchObject({ postsFound: 2, skippedNoDate: 2 });
  });
});
