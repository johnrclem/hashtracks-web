import { describe, it, expect, vi } from "vitest";
import { CapeFearH3Adapter, parseCfh3Post, parseHarelineRow, parseHarelineTable, findMovedRows } from "./cape-fear-h3";
import * as cheerio from "cheerio";

// Real post content from WordPress.com API (March 21 trail)
const POST_HTML_MIS_MAN = `
<p class="wp-block-paragraph"><strong>When</strong>:</p>
<p class="wp-block-paragraph">Saturday, March 21st at<strong>\u00a02:00 p.m.</strong>\u00a0That\u2019s\u00a0<strong>1400</strong>\u00a0for you military types.</p>
<p class="wp-block-paragraph"><strong>Where</strong>:</p>
<p class="wp-block-paragraph"><a href="https://www.google.com/maps/dir//Smith+Creek+Park,+633+Shenandoah+St,+Wilmington,+NC+28411">Smith Creek Park</a></p>
<p class="wp-block-paragraph"><strong>Who \u2013 Hares:</strong></p>
<p class="wp-block-paragraph">Mis-Man</p>
<p class="wp-block-paragraph"><strong>Dog Friendly?</strong></p>
<p class="wp-block-paragraph">Yes! Leash friendly shiggy.</p>
<p class="wp-block-paragraph"><strong>Notes</strong>:</p>
<p class="wp-block-paragraph">Mis-Man is collectively haring a trail! No hash cash required!</p>
<p class="wp-block-paragraph"><strong>Why\u00a0</strong>:</p>
<p class="wp-block-paragraph">Because hashing, and beer!</p>
<p class="wp-block-paragraph"><strong>What to Bring:</strong></p>
<p class="wp-block-paragraph">You \ud83d\ude42 Hi</p>
<p class="wp-block-paragraph"><br><strong>On-After:</strong></p>
<p class="wp-block-paragraph">TBD</p>
`;

// Real post content (March 7 trail)
const POST_HTML_PHOTO = `
<p class="wp-block-paragraph"><strong>When</strong>:</p>
<p class="wp-block-paragraph">Saturday, March 7th at<strong>\u00a02:00 p.m.</strong>\u00a0That\u2019s\u00a0<strong>1400</strong>\u00a0for you military types.</p>
<p class="wp-block-paragraph"><strong>Where</strong>:</p>
<p class="wp-block-paragraph"><a href="http://2094 Old Mill Creek Rd SE, Winnabow">Photo&#8217;s Spread: 2094 Old Mill Creek Rd SE, Winnabow</a></p>
<p class="wp-block-paragraph"><strong>Who \u2013 Hares:</strong></p>
<p class="wp-block-paragraph">Photo Spread</p>
<p class="wp-block-paragraph"><strong>Dog Friendly?</strong></p>
<p class="wp-block-paragraph">Yes! Leash friendly shiggy.</p>
<p class="wp-block-paragraph"><strong>Notes</strong>:</p>
<p class="wp-block-paragraph">Swamps, rednecks, woods, and dogs.</p>
<p class="wp-block-paragraph"><strong>On-After:</strong></p>
<p class="wp-block-paragraph">Photo&#8217;s Spread</p>
`;

// Real post content from Run #517 "Impromptu Kayak Trail!" (April 18 trail).
// The author typed the colon INSIDE the <strong> tag here (`<strong>When:</strong>`)
// instead of after it, which broke the label match pre-#903.
const POST_HTML_KAYAK_COLON_INSIDE = `
<p class="wp-block-paragraph"><strong>When:</strong></p>
<p class="wp-block-paragraph">Saturday, April 18th at<strong>\u00a02:00 p.m.</strong>\u00a0That\u2019s\u00a0<strong>1400</strong>\u00a0for you military types.</p>
<p class="wp-block-paragraph"><strong>Where</strong>:</p>
<p class="wp-block-paragraph"><a href="https://maps.app.goo.gl/At4SKNixJ5pynDWZ8">Davis Creek Park</a><br></p>
<p class="wp-block-paragraph"><strong>Who \u2013 Hares:</strong></p>
<p class="wp-block-paragraph">Bear Force &amp; Spongy</p>
<p class="wp-block-paragraph"><strong>Dog Friendly?</strong></p>
<p class="wp-block-paragraph">No\u2026 unless they can swimm\u2026</p>
<p class="wp-block-paragraph"><strong>Notes</strong>:</p>
<p class="wp-block-paragraph">Spring hath sprung, and nobody signed up to hare, so guess what? We\u2019re kayakin! Suckers!</p>
`;

describe("parseCfh3Post", () => {
  it("extracts event date from When field using publish year as reference", () => {
    const $ = cheerio.load(POST_HTML_MIS_MAN);
    const result = parseCfh3Post($, "2026-03-17T18:40:42-04:00");
    expect(result).not.toBeNull();
    expect(result!.date).toBe("2026-03-21");
  });

  it("extracts start time from bold text in When paragraph", () => {
    const $ = cheerio.load(POST_HTML_MIS_MAN);
    const result = parseCfh3Post($, "2026-03-17T18:40:42-04:00");
    expect(result!.startTime).toBe("14:00");
  });

  it("extracts hares from Who – Hares field", () => {
    const $ = cheerio.load(POST_HTML_MIS_MAN);
    const result = parseCfh3Post($, "2026-03-17T18:40:42-04:00");
    expect(result!.hares).toBe("Mis-Man");
  });

  it("extracts location text from Where field", () => {
    const $ = cheerio.load(POST_HTML_MIS_MAN);
    const result = parseCfh3Post($, "2026-03-17T18:40:42-04:00");
    expect(result!.location).toBe("Smith Creek Park");
  });

  it("extracts location URL from Where link href", () => {
    const $ = cheerio.load(POST_HTML_MIS_MAN);
    const result = parseCfh3Post($, "2026-03-17T18:40:42-04:00");
    expect(result!.locationUrl).toContain("google.com/maps");
  });

  it("filters TBD on-after as placeholder", () => {
    const $ = cheerio.load(POST_HTML_MIS_MAN);
    const result = parseCfh3Post($, "2026-03-17T18:40:42-04:00");
    // On-After is TBD, should not appear in description
    expect(result!.description).not.toContain("On After: TBD");
  });

  it("includes non-TBD on-after in description", () => {
    const $ = cheerio.load(POST_HTML_PHOTO);
    const result = parseCfh3Post($, "2026-03-03T13:41:27-05:00");
    expect(result!.description).toContain("On After: Photo\u2019s Spread");
  });

  it("uses publish year for date resolution (March 7 in 2026 publish)", () => {
    const $ = cheerio.load(POST_HTML_PHOTO);
    const result = parseCfh3Post($, "2026-03-03T13:41:27-05:00");
    expect(result!.date).toBe("2026-03-07");
  });

  it("extracts location with address from link text", () => {
    const $ = cheerio.load(POST_HTML_PHOTO);
    const result = parseCfh3Post($, "2026-03-03T13:41:27-05:00");
    expect(result!.location).toContain("2094 Old Mill Creek Rd SE");
  });

  it("rejects invalid URL in Where link href", () => {
    // POST_HTML_PHOTO has href="http://2094 Old Mill Creek Rd SE, Winnabow" (address, not URL)
    const $ = cheerio.load(POST_HTML_PHOTO);
    const result = parseCfh3Post($, "2026-03-03T13:41:27-05:00");
    expect(result!.locationUrl).toBeUndefined();
  });

  it("returns null for post without When field", () => {
    const html = `<p>Just a random post with no event data.</p>`;
    const $ = cheerio.load(html);
    const result = parseCfh3Post($, "2026-01-01T00:00:00-05:00");
    expect(result).toBeNull();
  });

  it("sets kennelTag to cfh3", () => {
    const $ = cheerio.load(POST_HTML_MIS_MAN);
    const result = parseCfh3Post($, "2026-03-17T18:40:42-04:00");
    expect(result!.kennelTags[0]).toBe("cfh3");
  });

  it("parses posts with the colon inside the <strong> tag (#903 regression)", () => {
    // #517 "Impromptu Kayak Trail!" — `<strong>When:</strong>` instead of
    // `<strong>When</strong>:`. Pre-fix, the When regex required an exact
    // "when" match, so parseCfh3Post returned null and the blog-post
    // upgrade (title / startTime / location / description) was skipped
    // entirely, leaving the canonical Event with only the hareline row.
    const $ = cheerio.load(POST_HTML_KAYAK_COLON_INSIDE);
    const result = parseCfh3Post($, "2026-04-14T15:40:54-04:00");
    expect(result).not.toBeNull();
    expect(result!.date).toBe("2026-04-18");
    expect(result!.startTime).toBe("14:00");
    expect(result!.location).toBe("Davis Creek Park");
    expect(result!.locationUrl).toContain("maps.app.goo.gl");
    expect(result!.hares).toBe("Bear Force & Spongy");
    expect(result!.description).toContain("Spring hath sprung");
  });
});

const SOURCE_URL = "https://capefearh3.com/hare-line/";

describe("parseHarelineRow", () => {
  it("parses simple M-D date", () => {
    const result = parseHarelineRow(["514", "3-7", "Photo Spread"], 2026, SOURCE_URL);
    expect(result).toMatchObject({
      date: "2026-03-07",
      runNumber: 514,
      hares: "Photo Spread",
      kennelTags: ["cfh3"],
    });
  });

  it("parses date with description as title", () => {
    const result = parseHarelineRow(["516", "4-4 EASTER WKND", "TBD"], 2026, SOURCE_URL);
    expect(result).toMatchObject({
      date: "2026-04-04",
      runNumber: 516,
      title: "EASTER WKND",
    });
  });

  it("parses date with colon separator", () => {
    const result = parseHarelineRow(["524", "5-30: Hash Olympics", "TBD"], 2026, SOURCE_URL);
    expect(result).toMatchObject({
      date: "2026-05-30",
      title: "Hash Olympics",
    });
  });

  it("parses slash date with multi-day range", () => {
    const result = parseHarelineRow(["527", "7/24 – 7/26 PEG ISLAND", "TBD"], 2026, SOURCE_URL);
    expect(result).toMatchObject({
      date: "2026-07-24",
      title: "PEG ISLAND",
    });
  });

  it("converts TBD hares to undefined but keeps the event", () => {
    const result = parseHarelineRow(["516", "4-4", "TBD"], 2026, SOURCE_URL);
    expect(result).not.toBeNull();
    expect(result!.hares).toBeUndefined();
  });

  it("returns null for empty cells", () => {
    const result = parseHarelineRow(["", "", ""], 2026, SOURCE_URL);
    expect(result).toBeNull();
  });
});

describe("parseHarelineTable", () => {
  const HARELINE_HTML = `<html><body>
    <figure class="wp-block-table"><table>
      <tr><th>Trail #</th><th>Date</th><th>Hare(s)</th></tr>
      <tr><td>514</td><td>3-7</td><td>Photo Spread</td></tr>
      <tr><td>515</td><td>3-21 Mis-Management trail</td><td>Mis-Man</td></tr>
      <tr><td>516</td><td>4-4 EASTER WKND</td><td>TBD</td></tr>
    </table></figure>
    <p>Receding hareline – trails and hares of the past:</p>
    <figure class="wp-block-table"><table>
      <tr><td>513</td><td>2-21</td><td>Old Hare</td></tr>
      <tr><td>512</td><td>2-7</td><td>Another</td></tr>
    </table></figure>
  </body></html>`;

  it("parses only the first table (upcoming events)", () => {
    const $ = cheerio.load(HARELINE_HTML);
    const events = parseHarelineTable($, 2026, SOURCE_URL, new Date("2026-03-01T12:00:00Z"));
    expect(events).toHaveLength(3);
    expect(events.map(e => e.runNumber)).toEqual([514, 515, 516]);
  });

  it("does not include receding hareline events", () => {
    const $ = cheerio.load(HARELINE_HTML);
    const events = parseHarelineTable($, 2026, SOURCE_URL, new Date("2026-03-01T12:00:00Z"));
    expect(events.every(e => (e.runNumber ?? 0) >= 514)).toBe(true);
  });

  it("extracts title from date description", () => {
    const $ = cheerio.load(HARELINE_HTML);
    const events = parseHarelineTable($, 2026, SOURCE_URL, new Date("2026-03-01T12:00:00Z"));
    expect(events[1].title).toBe("Mis-Management trail");
    expect(events[2].title).toBe("EASTER WKND");
  });
});

// Real post content: "Ho vs Wild", published 2026-11-18 (#3252).
const POST_HTML_HO_VS_WILD = `
<p class="wp-block-paragraph"><strong>When</strong>:</p>
<p class="wp-block-paragraph">Saturday, November 21st at 2:00 p.m.</p>
<p class="wp-block-paragraph"><strong>Where</strong>:</p>
<p class="wp-block-paragraph">Hugh MacRae Park</p>
`;

describe("parseCfh3Post — year from the publish date (#3252)", () => {
  it("dates a November post in its own year, not the year before", () => {
    const result = parseCfh3Post(cheerio.load(POST_HTML_HO_VS_WILD), "2026-11-18T10:00:00-05:00");
    expect(result?.date).toBe("2026-11-21");
    expect(result?.startTime).toBe("14:00");
  });

  it("dates a New Year's Eve post for January 3rd in the next year", () => {
    const html = POST_HTML_HO_VS_WILD.replace("November 21st", "January 03rd");
    expect(parseCfh3Post(cheerio.load(html), "2025-12-31T09:00:00-05:00")?.date).toBe("2026-01-03");
  });

  it("allows a post published a few days after its trail", () => {
    const html = POST_HTML_HO_VS_WILD.replace("November 21st", "November 14th");
    expect(parseCfh3Post(cheerio.load(html), "2026-11-18T10:00:00-05:00")?.date).toBe("2026-11-14");
  });

  it("corrects a written year that contradicts the weekday", () => {
    const html = POST_HTML_HO_VS_WILD.replace("November 21st", "January 11, 2024");
    expect(parseCfh3Post(cheerio.load(html), "2025-01-14T09:00:00-05:00")?.date).toBe("2025-01-11");
  });
});

describe("parseHarelineTable — year walk (#3253, #3254)", () => {
  const html = `<table>
    <tr><th>Trail Number</th><th>Date</th><th>Hares</th></tr>
    <tr><td>536</td><td>12-12</td><td>Hare-olina Guest Hare</td></tr>
    <tr><td>537</td><td>12-19: 12 Down-Downs</td><td>Bear &amp; Bye &amp; Pepe</td></tr>
    <tr><td>538</td><td>1-2-2027</td><td>TBD</td></tr>
    <tr><td>539</td><td>1-16</td><td>TBD</td></tr>
    <tr><td>540</td><td>1-30: Social</td><td>TBD</td></tr>
    <tr><td>543</td><td></td><td></td></tr>
  </table>`;

  it("reads a written year and carries it to the rows after", () => {
    const events = parseHarelineTable(cheerio.load(html), 2026, SOURCE_URL, new Date("2026-12-10T12:00:00Z"));
    expect(events.map((e) => [e.runNumber, e.date, e.title])).toEqual([
      [536, "2026-12-12", undefined],
      [537, "2026-12-19", "12 Down-Downs"],
      [538, "2027-01-02", undefined],
      [539, "2027-01-16", undefined],
      [540, "2027-01-30", "Social"],
    ]);
  });

  it("rolls into next year at a month that goes backwards, without a written year", () => {
    const events = parseHarelineTable(cheerio.load(html.replace("1-2-2027", "1-2")), 2026, SOURCE_URL, new Date("2026-10-01T12:00:00Z"));
    expect(events.map((e) => e.date)).toEqual(["2026-12-12", "2026-12-19", "2027-01-02", "2027-01-16", "2027-01-30"]);
  });

  it("puts a first row long past into next year", () => {
    const events = parseHarelineTable(cheerio.load(html.replace(/12-12/, "1-9").replace("12-19: 12 Down-Downs", "1-23")), 2026, SOURCE_URL, new Date("2026-12-10T12:00:00Z"));
    expect(events[0].date).toBe("2027-01-09");
  });

  it("strips the dash before a name", () => {
    expect(parseHarelineRow(["523", "7-4 – BASH", "TBD"], 2026, SOURCE_URL)?.title).toBe("BASH");
  });
});

describe("findMovedRows (#4403)", () => {
  const event = (date: string, hares?: string, title?: string) => ({ date, kennelTags: ["cfh3"], hares, title });
  const post = event("2027-01-01", "Shamoo & Bismuth", "New Year’s Hangover Trail!");

  it.each([
    ["the next day", [event("2027-01-02", "shamoo and bismuth")], ["2027-01-02"]],
    ["the day before, hares reordered", [event("2026-12-31", "Bismuth, Shamoo")], ["2026-12-31"]],
    ["two days away", [event("2027-01-03", "Shamoo and Bismuth")], []],
    ["one of the hares only", [event("2027-01-02", "Shamoo")], []],
    ["a named event", [event("2027-01-02", "Shamoo and Bismuth", "Social")], []],
    ["a second trail, with the post's own date listed", [event("2027-01-01", "Shamoo"), event("2027-01-02", "Shamoo and Bismuth")], []],
    ["a row on each side, when one post moved only one trail", [event("2026-12-31", "Shamoo and Bismuth"), event("2027-01-02", "Shamoo and Bismuth")], []],
  ])("%s", (_name, rows, moved) => {
    expect(findMovedRows(rows, [post]).map((e) => e.date)).toEqual(moved);
  });

  it("does not match two runs without hares", () => {
    expect(findMovedRows([event("2027-01-02")], [event("2027-01-01")])).toEqual([]);
  });
});

describe("parseHarelineTable — early January", () => {
  it("keeps last December's row in last year", () => {
    const html = `<table><tr><td>537</td><td>12-19</td><td>X</td></tr><tr><td>538</td><td>1-2</td><td>Y</td></tr></table>`;
    const events = parseHarelineTable(cheerio.load(html), 2027, SOURCE_URL, new Date("2027-01-05T12:00:00Z"));
    expect(events.map((e) => e.date)).toEqual(["2026-12-19", "2027-01-02"]);
  });
});

describe("CapeFearH3Adapter.fetch — post paging", () => {
  const post = (id: number) => ({ ID: id, date: "2026-11-01T12:00:00+00:00", title: "News", URL: `https://capefearh3.com/${id}`, content: "<p>No trail here</p>" });

  async function run(postsPerPage: (page: number) => number) {
    const mockModule = await import("../safe-fetch");
    const urls: string[] = [];
    vi.spyOn(mockModule, "safeFetch").mockImplementation(async (url: string) => {
      urls.push(url);
      if (url.includes("/posts/339")) return new Response(JSON.stringify({ content: "<table></table>" })) as never;
      const page = Number(/[?&]page=(\d+)/.exec(url)?.[1]);
      const n = postsPerPage(page);
      return new Response(JSON.stringify({ posts: Array.from({ length: n }, (_, i) => post(page * 1000 + i)) })) as never;
    });
    const result = await new CapeFearH3Adapter().fetch({ id: "t" } as never, { days: 180 });
    vi.restoreAllMocks();
    return { result, urls };
  }

  it("asks for newest first and ends cleanly on a short page", async () => {
    const { result, urls } = await run((page) => (page === 1 ? 100 : 3));
    const listUrls = urls.filter((u) => u.includes("&page="));
    expect(listUrls).toHaveLength(2);
    expect(listUrls.every((u) => u.includes("order_by=date&order=DESC"))).toBe(true);
    expect(result.pagination).toEqual({ kennelPageFetchErrors: 0, kennelPagesStopReason: null });
  });

  it("reports a stop reason when the page cap cuts the walk short", async () => {
    const { result } = await run(() => 100);
    expect(result.pagination?.kennelPagesStopReason).toMatch(/post cap reached/);
    expect(result.diagnosticContext).toMatchObject({ kennelPagesStopReason: expect.stringMatching(/post cap/) });
  });
});

// The blog posts keep the scrape non-empty, so a hare-line page that stopped
// parsing has to be reported or nothing notices (#3134).
describe("CapeFearH3Adapter.fetch — hare-line page with no rows", () => {
  const HEADER = "<tr><th>Trail Number</th><th>Date</th><th>Hares</th></tr>";
  const table = (...rows: string[]) => JSON.stringify({ content: `<table>${HEADER}${rows.join("")}</table>` });
  const row = (num: string, date: string, hares = "") => `<tr><td>${num}</td><td>${date}</td><td>${hares}</td></tr>`;

  async function scrape(hareline: () => Response) {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-01T12:00:00Z"));
    const mockModule = await import("../safe-fetch");
    vi.spyOn(mockModule, "safeFetch").mockImplementation(async (url: string) => {
      if (url.includes("/posts/339")) return hareline() as never;
      return new Response(JSON.stringify({
        posts: [{ ID: 1, date: "2026-02-28T12:00:00+00:00", title: "Photo's", URL: "https://capefearh3.com/1", content: POST_HTML_PHOTO }],
      })) as never;
    });
    try {
      return await new CapeFearH3Adapter().fetch({ id: "t" } as never, { days: 180 });
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  }

  it.each([
    ["numbered rows with no dates filled in", table(row("543", ""), row("544", ""))],
    ["a hare with a number in their name but no date yet", table(row("543", "", "10 Seconds"))],
    ["a table with only its header", table()],
    ["rows whose dates the blog already covers", table(row("514", "3-7", "Photo Spread"))],
  ])("accepts %s", async (_name, body) => {
    const result = await scrape(() => new Response(body));
    expect(result.errors).toEqual([]);
    expect(result.errorDetails).toBeUndefined();
    expect(result.events.map((e) => e.date)).toEqual(["2026-03-07"]);
  });

  // #4403: the post for #538 said January 1, the older hare-line row January 2.
  it.each([
    ["the post moved by a day", row("514", "3-8", "Photo Spread"), ["2026-03-07"], ["2026-03-08"]],
    ["no hares yet the next day", row("514", "3-8", "TBD"), ["2026-03-07", "2026-03-08"], []],
    ["a named event the next day", row("514", "3-8: Social", "Photo Spread"), ["2026-03-07", "2026-03-08"], []],
  ])("lists each trail once: %s", async (_name, harelineRow, dates, moved) => {
    const result = await scrape(() => new Response(table(harelineRow)));
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => e.date)).toEqual(dates);
    expect(result.diagnosticContext).toMatchObject({ harelineRowsMovedByPost: moved });
  });

  it.each([
    ["dated rows it can't read", table(row("514", "March 7", "Photo Spread"), row("515", "March 21"))],
    ["a column added in front of the dates", table(row("514", "3-7")).replace("<th>Date", "<th>Day</th><th>Date").replace("<td>3-7", "<td>Sat</td><td>3-7")],
    ["a table without a Date column", table(row("514", "Sat", "3-7")).replace("<th>Date", "<th>When")],
    ["a page without a table", JSON.stringify({ content: "<p>514: 3-7, Photo Spread</p>" })],
    ["empty content", JSON.stringify({ content: "" })],
    ["no content field", JSON.stringify({ ID: 339 })],
  ])("reports %s, and still returns the blog trails", async (_name, body) => {
    const result = await scrape(() => new Response(body));
    expect(result.errors).toEqual([expect.stringContaining("Hare-line page")]);
    expect(result.errorDetails?.parse).toEqual([
      { row: 0, section: "hareline", error: result.errors[0] },
    ]);
    expect(result.events.map((e) => e.date)).toEqual(["2026-03-07"]);
  });

  it("reports a failed request with its status", async () => {
    const result = await scrape(() => new Response("gone", { status: 404 }));
    expect(result.errors).toEqual(["Hare-line fetch failed: HTTP 404"]);
    expect(result.errorDetails?.fetch).toEqual([
      { url: expect.stringContaining("/posts/339"), status: 404, message: result.errors[0] },
    ]);
    expect(result.events).toHaveLength(1);
  });

  it("reports a request that throws", async () => {
    const result = await scrape(() => { throw new Error("socket hang up"); });
    expect(result.errors).toEqual(["Hare-line fetch failed: Error: socket hang up"]);
    expect(result.errorDetails?.fetch).toHaveLength(1);
  });
});
