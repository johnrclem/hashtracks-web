import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import type { WordPressComPage } from "../wordpress-api";

vi.mock("../wordpress-api", () => ({ fetchWordPressComPosts: vi.fn() }));
vi.mock("../utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils")>()),
  fetchHTMLPage: vi.fn(),
}));

import { fetchWordPressComPosts } from "../wordpress-api";
import { fetchHTMLPage } from "../utils";
import {
  CvilleH3Adapter,
  htmlLines,
  parseHarelineWidget,
  parseMeridiemClock,
  parsePostTitle,
  parseTrailPost,
  parseWhere,
} from "./cville-h3";

// Real posts from the cvillehash.com WordPress.com API, trimmed to the run paragraphs.
function post(fields: Partial<WordPressComPage>): WordPressComPage {
  return { ID: 1, title: "", content: "", URL: "", date: "", modified: "", type: "post", slug: "", ...fields };
}

const TRAIL_719 = post({
  ID: 7975,
  title: "CHHH Trail #719",
  date: "2026-11-12T08:37:36-05:00",
  URL: "http://cvillehash.com/2026/11/12/chhh-trail-719/",
  content: `<p class="wp-block-paragraph">Date: Sunday, 15 Nov 2026<br>Time: Show 12:45pm. Go 1:00 pm<br>Hare: Love Shack Baby &amp; Almost In<br>Where: (38.1063731, -78.4542083) , Near Archer at Brookhill Apartments in Charlottesville, VA 22911<br>Distance: 3.69 miles<br>Shiggy: 2.69<br>What to expect: Mix of trail and pavement. One (cleared with a small hop) water crossing. Expect at least two beer/drink checks.<br>Hash Cash: $7<br>What to bring: Virgins, VESSEL, and more virgins!</p>

<p class="wp-block-paragraph">Parking area photo</p>`,
});

const TRAIL_713 = post({
  ID: 7792,
  title: "CHHH Trail 713: Hunt for the Pabst Truck",
  date: "2026-09-02T20:12:03-05:00",
  URL: "http://cvillehash.com/2026/09/02/chhh-trail-713-hunt-for-the-pabst-truck/",
  content: `<p class="wp-block-paragraph">Date: Thursday , 3 Sept 2026<br />Time: Show 6pm. Go 6:15 pm<br />Hare: Almost In<br />Where: 1824 Pavilion Cir, Charlottesville, VA 22911<br />Distance: 3.69 miles<br />Shiggy: 1.69<br />What to expect: Mix of trail and pavement.<br />Hash Cash: $7<br />What to bring: Bug spray, Virgins, VESSEL, rain gear (just in case).</p>`,
});

const TRAIL_702 = post({
  ID: 7551,
  title: "CHHH Trail #702",
  date: "2026-04-19T07:05:04-05:00",
  content: `<p class="wp-block-paragraph">Date: Sunday, April 19</p>
<p class="wp-block-paragraph">Meet-up: 1:00 PM</p>
<p class="wp-block-paragraph">Hares away: 1:15 PM</p>
<p class="wp-block-paragraph">Location: 1432 Leake Drive, Charlottesville, VA 22903<br />(Parking near UVA Army ROTC)<br />Hash Cash: $7</p>
<p class="wp-block-paragraph">Hares: Almost In, Love Shack Baby</p>`,
});

const TRAIL_688 = post({
  ID: 6930,
  title: "CHHH Trail #688 Fecundity Field Day",
  date: "2025-09-15T10:00:00-05:00",
  content: `<p class="wp-block-paragraph">Date: Sunday, September 21st </p>
<p class="wp-block-paragraph">Meet-up: 1:00 PM </p>
<p class="wp-block-paragraph">Hares: Grape Gape, and Pegachu </p>
<p class="wp-block-paragraph">Shiggy: .69 </p>`,
});

const DETAILS_SOON = post({
  ID: 7883,
  title: "CHHH Trail 716 details will post soon",
  date: "2026-10-17T21:38:00-05:00",
  content: `<p class="wp-block-paragraph">Trail details for&nbsp;tomorrow (Sunday Oct 18) will be posted around 11am.</p>
<p class="wp-block-paragraph">On-On, HC</p>`,
});

/** The home page's "2026 Hareline" text widget (Facebook-copied markup), trimmed. */
function widgetHtml(heading = "2026 Hareline"): string {
  const row = (text: string) =>
    `<div class="html-div xdj266r"><ul><li class="html-li xdj266r"><div class="html-div x1e56ztr"><span class="x193iq5w">${text}</span></div></li></ul></div>`;
  return `<aside id="text-2" class="widget widget_text"><h3 class="widget-title">${heading}</h3><div class="textwidget">
<div class="html-div xdj266r"><div class="html-div x1e56ztr"><span class="x193iq5w">2026 Hairline</span></div></div>
${row("1 January &#8211; No Trail")}
${row("5 March, Thursday &#8211; Hotel California")}
${row("19 November, Thursday &#8211; Need Hare")}
${row("3 December, Thursday &#8211; Need Hare")}
${row("17 December, Thursday &#8211; Need Hare")}
${row("18 December, Friday &#8211; Possible travel hasher Hares: Somebody")}
${row("19 December, Saturday &#8211; TBD")}
${row("20 December, Sunday &#8211; Annual Dirty Santa Holiday Drinking Practice. ")}
${row("Off Cycle &#8211; 22 December, Tuesday &#8211; Boozy Lights Walk, Hare: Hotel California.")}
</div></aside>`;
}

describe("htmlLines", () => {
  it("splits on <br> and paragraph ends and decodes entities", () => {
    expect(htmlLines(TRAIL_719.content).slice(0, 3)).toEqual([
      "Date: Sunday, 15 Nov 2026",
      "Time: Show 12:45pm. Go 1:00 pm",
      "Hare: Love Shack Baby & Almost In",
    ]);
  });
});

describe("parseMeridiemClock", () => {
  it.each([
    ["Show 12:45pm. Go 1:00 pm", "12:45"],
    ["Show 6pm. Go 6:15 pm", "18:00"],
    ["1:00 PM", "13:00"],
    ["Hares away 615pm", "18:15"],
    ["12am", "00:00"],
  ])("%s → %s", (text, expected) => {
    expect(parseMeridiemClock(text)).toBe(expected);
  });

  it.each(["6", "13pm", "6:75pm", "TBD"])("%s → undefined", (text) => {
    expect(parseMeridiemClock(text)).toBeUndefined();
  });
});

describe("parseWhere", () => {
  it("splits leading coordinates from the venue", () => {
    expect(parseWhere("(38.1063731, -78.4542083) , Near Archer at Brookhill Apartments")).toEqual({
      location: "Near Archer at Brookhill Apartments",
      latitude: 38.1063731,
      longitude: -78.4542083,
    });
  });

  it("keeps a plain venue and moves a bare map link to locationUrl", () => {
    expect(parseWhere("IX Art Park")).toEqual({ location: "IX Art Park" });
    expect(parseWhere("https://maps.app.goo.gl/abc")).toEqual({ locationUrl: "https://maps.app.goo.gl/abc" });
  });

  it("keeps the whole text when the parenthesis isn't coordinates", () => {
    expect(parseWhere("(behind the store) Wegmans")).toEqual({ location: "(behind the store) Wegmans" });
    expect(parseWhere("(TBD")).toEqual({ location: "(TBD" });
  });
});

describe("parsePostTitle", () => {
  it.each([
    ["CHHH Trail #719", { runNumber: 719 }],
    ["CHHH Trail 713: Hunt for the Pabst Truck", { runNumber: 713, name: "Hunt for the Pabst Truck" }],
    ["CHHH Trail #710 – 709s Do-Over with our visit-whores!", { runNumber: 710, name: "709s Do-Over with our visit-whores!" }],
    ["Thursday 4 Dec : CHHH Trail #694 I Can’t Feel My Face", { runNumber: 694, name: "I Can’t Feel My Face" }],
    ["Trail #697 Thursday 15 January 2026", { runNumber: 697, dateText: "Thursday 15 January 2026" }],
    ["CHHH Trail #701 4-16-2026 It’s Getting Hot In Here", { runNumber: 701, name: "It’s Getting Hot In Here", date: "2026-04-16" }],
    ["CHHH Trail 711 updated!!", { runNumber: 711 }],
    ["CHHH Ttail #712", { runNumber: 712 }],
    ["Details Updated!!! 30 Years of Harlots – 13 April 2024", { dateText: "Details Updated!!! 30 Years of Harlots – 13 April 2024" }],
  ])("%s", (title, expected) => {
    expect(parsePostTitle(title)).toEqual(expected);
  });
});

describe("parseTrailPost", () => {
  it("reads every labelled field of a current post", () => {
    const parsed = parseTrailPost(TRAIL_719);
    expect(parsed).toEqual({
      kind: "event",
      event: {
        date: "2026-11-15",
        kennelTags: ["cvilleh3"],
        runNumber: 719,
        title: undefined,
        hares: "Love Shack Baby & Almost In",
        startTime: "12:45",
        location: "Near Archer at Brookhill Apartments in Charlottesville, VA 22911",
        locationUrl: undefined,
        latitude: 38.1063731,
        longitude: -78.4542083,
        cost: "$7",
        trailLengthText: "3.69 miles",
        trailLengthMinMiles: 3.69,
        trailLengthMaxMiles: 3.69,
        difficulty: 3,
        description:
          "Mix of trail and pavement. One (cleared with a small hop) water crossing. Expect at least two beer/drink checks.\nVirgins, VESSEL, and more virgins!",
        sourceUrl: "http://cvillehash.com/2026/11/12/chhh-trail-719/",
      },
    });
  });

  it('reads "Sept" and takes the name from the title', () => {
    const parsed = parseTrailPost(TRAIL_713);
    expect(parsed.kind === "event" && parsed.event).toMatchObject({
      date: "2026-09-03",
      runNumber: 713,
      title: "Hunt for the Pabst Truck",
      startTime: "18:00",
      location: "1824 Pavilion Cir, Charlottesville, VA 22911",
      difficulty: 2,
    });
  });

  it("takes a year-less date's year from the publish date, and the older Meet-up / Location labels", () => {
    const parsed = parseTrailPost(TRAIL_702);
    expect(parsed.kind === "event" && parsed.event).toMatchObject({
      date: "2026-04-19",
      runNumber: 702,
      startTime: "13:00",
      location: "1432 Leake Drive, Charlottesville, VA 22903",
      cost: "$7",
      hares: "Almost In, Love Shack Baby",
    });
  });

  it('drops a stray "and" from a comma list of hares', () => {
    const parsed = parseTrailPost(TRAIL_688);
    expect(parsed.kind === "event" && parsed.event).toMatchObject({
      date: "2025-09-21",
      title: "Fecundity Field Day",
      hares: "Grape Gape, Pegachu",
      difficulty: null,
    });
  });

  it("clears hares for a placeholder Hare line and leaves them alone when there is none", () => {
    const tbd = parseTrailPost(post({ title: "CHHH Trail #722", date: "2026-12-10T09:00:00-05:00", content: "<p>Date: 20 Dec 2026<br>Hare: TBD</p>" }));
    const none = parseTrailPost(post({ title: "CHHH Trail #722", date: "2026-12-10T09:00:00-05:00", content: "<p>Date: 20 Dec 2026</p>" }));
    expect(tbd.kind === "event" && tbd.event.hares).toBeNull();
    expect(none.kind === "event" && none.event.hares).toBeUndefined();
  });

  it("keeps a two-digit year written in the Date line", () => {
    const parsed = parseTrailPost(post({ title: "CHHH Trail #696", date: "2026-01-02T09:00:00-05:00", content: "<p>Date: 3 Jan 27</p>" }));
    expect(parsed.kind === "event" && parsed.event.date).toBe("2027-01-03");
  });

  it("puts a year-less January date posted in late December into the next year", () => {
    const parsed = parseTrailPost(post({ title: "CHHH Trail #722", date: "2026-12-28T09:00:00-05:00", content: "<p>Date: Sunday, January 3</p>" }));
    expect(parsed.kind === "event" && parsed.event.date).toBe("2027-01-03");
  });

  it("keeps a year-less date posted on the evening of the run in the same year", () => {
    const parsed = parseTrailPost(post({ title: "Trail 705 6-18-26", date: "2026-06-18T21:30:00-04:00", content: "<p>Date: Thursday 18 June</p>" }));
    expect(parsed.kind === "event" && parsed.event.date).toBe("2026-06-18");
  });

  it("reads a When: line, with its time, and the Start/Cost labels", () => {
    const parsed = parseTrailPost(post({
      title: "CHHH Trail #708 Slipping Around the World (We have visit whores!)",
      date: "2026-07-15T10:00:00-04:00",
      content: "<p>When: Sunday July 19th, 2026 1pm<br>Start: Riverview Park (Rivanna River Trailhead) 1909 Chesapeake St<br>Hares: Slip and Swallow, and Around the World in 6 Dicks<br>Cost: $7</p>",
    }));
    expect(parsed.kind === "event" && parsed.event).toMatchObject({
      date: "2026-07-19",
      runNumber: 708,
      title: "Slipping Around the World (We have visit whores!)",
      startTime: "13:00",
      location: "Riverview Park (Rivanna River Trailhead) 1909 Chesapeake St",
      hares: "Around the World in 6 Dicks, Slip and Swallow",
      cost: "$7",
    });
  });

  it("takes the date from a numbered trail's title when the body has none", () => {
    const parsed = parseTrailPost(post({
      title: "CHHH Trail #701 4-16-2026 It’s Getting Hot In Here",
      content: "<p>Hares: Hotel California<br>Time: 6pm</p>",
    }));
    expect(parsed.kind === "event" && parsed.event).toMatchObject({
      date: "2026-04-16",
      runNumber: 701,
      title: "It’s Getting Hot In Here",
      startTime: "18:00",
    });
  });

  it("reads a spelled-out date after a numbered trail's run number", () => {
    const parsed = parseTrailPost(post({ title: "CHHH Trail 677 – 1 May", date: "2025-04-28T10:00:00-04:00", content: "<p>Hares: Almost In</p>" }));
    expect(parsed.kind === "event" && parsed.event).toMatchObject({ date: "2025-05-01", runNumber: 677, title: undefined });
  });

  it("reports a numbered trail with no date, but skips notices and 'details soon' posts", () => {
    expect(parseTrailPost(post({ title: "CHHH Trail 700 Pink Moon Trail updated!", content: "<p>Time: 6pm</p>" }))).toEqual({
      kind: "error",
      error: "trail post has no date",
    });
    expect(parseTrailPost(post({ title: "No trail tonight- Thursday 2-5-26", content: "<p>Sorry!</p>" }))).toEqual({ kind: "skip" });
  });

  it("skips a post with no Date line", () => {
    expect(parseTrailPost(DETAILS_SOON)).toEqual({ kind: "skip" });
  });

  it("reports a Date line it can't read", () => {
    const parsed = parseTrailPost(post({ title: "CHHH Trail #720", content: "<p>Date: TBD soon</p>" }));
    expect(parsed).toEqual({ kind: "error", error: 'unreadable Date line "TBD soon"' });
  });
});

describe("parseHarelineWidget", () => {
  const url = "https://cvillehash.com/";

  it("keeps only upcoming rows with content, with hares only from a Hare label", () => {
    const { events, problem } = parseHarelineWidget(cheerio.load(widgetHtml()), "2026-12-08", url);
    expect(problem).toBeUndefined();
    expect(events).toEqual([
      {
        description: "Annual Dirty Santa Holiday Drinking Practice",
        date: "2026-12-20",
        kennelTags: ["cvilleh3"],
        sourceUrl: url,
      },
      {
        title: "Boozy Lights Walk",
        hares: "Hotel California",
        date: "2026-12-22",
        kennelTags: ["cvilleh3"],
        sourceUrl: url,
      },
    ]);
  });

  it("reports a widget still headed with last year", () => {
    expect(parseHarelineWidget(cheerio.load(widgetHtml()), "2027-01-05", url)).toEqual({
      events: [],
      problem: "the hareline widget is still for 2026",
    });
  });

  it("reports a widget with no dated rows", () => {
    const html = '<aside class="widget"><h3 class="widget-title">2026 Hareline</h3><ul><li>Coming soon</li></ul></aside>';
    expect(parseHarelineWidget(cheerio.load(html), "2026-12-08", url)).toEqual({
      events: [],
      problem: "the 2026 hareline widget has no dated rows",
    });
  });

  it("reports a missing widget", () => {
    expect(parseHarelineWidget(cheerio.load(widgetHtml("Archives")), "2026-12-08", url).problem).toBe(
      'no "YYYY Hareline" widget on the home page',
    );
  });
});

describe("CvilleH3Adapter.fetch", () => {
  const source = { url: "https://cvillehash.com/", scrapeDays: 1095, config: { upcomingOnly: true } } as unknown as Source;
  const okPosts = { posts: [TRAIL_719, DETAILS_SOON, TRAIL_713], found: 3, fetchDurationMs: 5 };

  function homePage(html = widgetHtml()) {
    return { ok: true as const, $: cheerio.load(html), structureHash: "hash", fetchDurationMs: 5 };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-08T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(fetchWordPressComPosts).mockReset();
    vi.mocked(fetchHTMLPage).mockReset();
  });

  it("merges trail posts with upcoming widget rows, sorted by date", async () => {
    vi.mocked(fetchWordPressComPosts).mockResolvedValue(okPosts);
    vi.mocked(fetchHTMLPage).mockResolvedValue(homePage() as never);
    const result = await new CvilleH3Adapter().fetch(source, { days: 1095 });
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => [e.date, e.runNumber, e.title])).toEqual([
      ["2026-09-03", 713, "Hunt for the Pabst Truck"],
      ["2026-11-15", 719, undefined],
      ["2026-12-20", undefined, undefined],
      ["2026-12-22", undefined, "Boozy Lights Walk"],
    ]);
    expect(result.structureHash).toBe("hash");
    expect(result.pagination).toEqual({ kennelPageFetchErrors: 0, kennelPagesStopReason: null });
  });

  it("lets a trail post win over the widget row for the same date", async () => {
    const santa = post({
      ID: 8000,
      title: "CHHH Trail #721: Dirty Santa",
      date: "2026-12-15T10:00:00-05:00",
      content: "<p>Date: Sunday, 20 Dec 2026<br>Time: Show 1pm</p>",
    });
    vi.mocked(fetchWordPressComPosts).mockResolvedValue({ ...okPosts, posts: [santa] });
    vi.mocked(fetchHTMLPage).mockResolvedValue(homePage() as never);
    const result = await new CvilleH3Adapter().fetch(source, { days: 1095 });
    expect(result.events.find((e) => e.date === "2026-12-20")).toMatchObject({ runNumber: 721, title: "Dirty Santa", startTime: "13:00" });
  });

  it("keeps the posts and reports the error when the home page fails", async () => {
    vi.mocked(fetchWordPressComPosts).mockResolvedValue(okPosts);
    vi.mocked(fetchHTMLPage).mockResolvedValue({
      ok: false,
      result: { events: [], errors: ["HTTP 429: Too Many Requests"] },
    } as never);
    const result = await new CvilleH3Adapter().fetch(source, { days: 1095 });
    expect(result.errors).toEqual(["HTTP 429: Too Many Requests"]);
    expect(result.pagination?.kennelPageFetchErrors).toBe(1);
    expect(result.events.map((e) => e.date)).toEqual(["2026-09-03", "2026-11-15"]);
  });

  it("reports a posts API failure as an error", async () => {
    vi.mocked(fetchWordPressComPosts).mockResolvedValue({
      posts: [],
      found: 0,
      error: { message: "WordPress.com API HTTP 503", status: 503 },
      fetchDurationMs: 5,
    });
    vi.mocked(fetchHTMLPage).mockResolvedValue(homePage() as never);
    const result = await new CvilleH3Adapter().fetch(source, { days: 1095 });
    expect(result.errors).toEqual(["CvilleH3 posts: WordPress.com API HTTP 503"]);
    expect(result.events.map((e) => e.date)).toEqual(["2026-12-20", "2026-12-22"]);
  });

  it("passes useResidentialProxy from config to the home-page fetch", async () => {
    vi.mocked(fetchWordPressComPosts).mockResolvedValue(okPosts);
    vi.mocked(fetchHTMLPage).mockResolvedValue(homePage() as never);
    const proxied = { ...source, config: { upcomingOnly: true, useResidentialProxy: true } } as unknown as Source;
    await new CvilleH3Adapter().fetch(proxied, { days: 1095 });
    expect(fetchHTMLPage).toHaveBeenCalledWith("https://cvillehash.com/", { useResidentialProxy: true });
  });

  it("records an unreadable Date line and a stale widget as parse errors, and holds reconcile for the widget", async () => {
    const bad = post({ ID: 9, title: "CHHH Trail #720", content: "<p>Date: TBD soon</p>" });
    vi.mocked(fetchWordPressComPosts).mockResolvedValue({ ...okPosts, posts: [bad, TRAIL_719] });
    vi.mocked(fetchHTMLPage).mockResolvedValue(homePage(widgetHtml("2025 Hareline")) as never);
    const result = await new CvilleH3Adapter().fetch(source, { days: 1095 });
    expect(result.errors).toEqual([]);
    expect(result.errorDetails?.parse?.map((p) => p.error)).toEqual([
      'unreadable Date line "TBD soon"',
      "the hareline widget is still for 2025",
    ]);
    expect(result.pagination).toEqual({ kennelPageFetchErrors: 0, kennelPagesStopReason: "the hareline widget is still for 2025" });
    expect(result.diagnosticContext).toMatchObject({ kennelPagesStopReason: "the hareline widget is still for 2025" });
    expect(result.events.map((e) => e.date)).toEqual(["2026-11-15"]);
  });
});
