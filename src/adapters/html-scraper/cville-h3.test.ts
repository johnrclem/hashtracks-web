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
  correctYearTypo,
  CvilleH3Adapter,
  htmlLines,
  parseHarelineWidget,
  parseMeridiemClock,
  parsePostTitle,
  parseTimeLabel,
  parseTrailPost,
  parseWhere,
  relativeBodyDate,
  announcedTrail,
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

const TRAIL_681 = post({
  ID: 6442,
  title: "cHHH Trail #681 Running Loose in the Village (later start time – pat attention!)",
  date: "2025-06-19T13:10:53-05:00",
  URL: "http://cvillehash.com/2025/06/19/chhh-trail-681-running-loose-in-the-village-later-start-time-pat-attention/",
  content: `<p class="wp-block-paragraph">Trail 681 &#8211; Running loose in the Village<br />Date/Time: Thursday 19 June, 7pm</p>
<p class="wp-block-paragraph">Hares away: 7:15pm</p>
<p class="wp-block-paragraph">Location:<br />507 Shamrock Rd, Charlottesville VA 22903 (38.0233748, -78.5058037)</p>
<p class="wp-block-paragraph">Street parking.</p>
<p class="wp-block-paragraph">Hash Cash: $5!</p>`,
});

const TRAIL_700 = post({
  ID: 7506,
  title: "CHHH Trail 700 Pink Moon Trail updated!",
  date: "2026-03-31T07:45:27-05:00",
  URL: "http://cvillehash.com/2026/03/31/chhh-trail-700-pink-moon-trail/",
  content: `<p class="wp-block-paragraph">We will absolutely have trail this Thursday.</p>
<p class="wp-block-paragraph">Time: 6pm</p>
<p class="wp-block-paragraph">Location: 375 Greenbriar Dr, Charlottesville, VA Park on the side to the right of the International Rescue Committee building</p>
<p class="MsoNormal wp-block-paragraph">Distance: 3-4.69 miles</p>
<p class="MsoNormal wp-block-paragraph">Shiggy: 2.69</p>`,
});

const CANCELLED_686 = post({
  ID: 6925,
  title: "CANCELLED!! CHHH Trail #686",
  date: "2025-09-03T20:06:32-05:00",
  URL: "http://cvillehash.com/2025/09/03/chhh-trail-686/",
  content: `<p class="wp-block-paragraph">Cancelled because of weather</p>
<p class="wp-block-paragraph">Date: Thursday , September 4th<br>Meet-up: 6:00 PM<br>Hare away: 6:15 PM<br>Location: ACAC Adventure Central 200 Four Seasons Dr, Charlottesville, VA 22901. <br>Hash Cash: $7<br>Hares: Hotel California</p>`,
});

/** The source's own year typo: published 2024-07-23 for "25 July 2025". */
const TRAIL_650 = post({
  ID: 4765,
  title: "cHHH Trail #650",
  date: "2024-07-23T11:53:46-05:00",
  URL: "http://cvillehash.com/2024/07/23/chhh-trail-650/",
  content: `<p class="wp-block-paragraph">Date: 25 July 2025</p>
<p class="wp-block-paragraph">Time: 630pm</p>
<p class="wp-block-paragraph">Hares: Spanx for the Mammories, Hotel California</p>`,
});

const TRAIL_704 = post({
  ID: 7579,
  title: "CHHH Trail #704",
  date: "2026-05-07T15:01:38-05:00",
  URL: "http://cvillehash.com/2026/05/07/chhh-trail-704/",
  content: `<p class="wp-block-paragraph">Date: Thursday , 7 May 2026<br>Time: Show 1745, Pack away 1800pm.<br>Hare: Almost In<br>Where: Start at Forest Lakes South Pool. 1650 Ashwood Blvd, Charlottesville, VA 22911</p>`,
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
    ["CHHH Trail 700 Pink Moon Trail updated!", { runNumber: 700, name: "Pink Moon Trail" }],
    ["CHHH Ttail #712", { runNumber: 712 }],
    ["cHHH Trail # 680 West Virginia Invasion: Father’s Day Edition – Sunday 15 June: 1pm", { runNumber: 680, dateText: "West Virginia Invasion: Father’s Day Edition – Sunday 15 June: 1pm" }],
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
    // Posted in June: a year-less "3 Jan" would read as the closer 2026-01-03.
    const parsed = parseTrailPost(post({ title: "CHHH Trail #696", date: "2026-06-01T09:00:00-05:00", content: "<p>Date: 3 Jan 27</p>" }));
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

  it("reads a Date/Time line and a venue on the line after an empty Location label (#3419)", () => {
    const parsed = parseTrailPost(TRAIL_681);
    expect(parsed.kind === "event" && parsed.event).toMatchObject({
      date: "2025-06-19",
      runNumber: 681,
      title: "Running Loose in the Village (later start time – pat attention!)",
      startTime: "19:00",
      location: "507 Shamrock Rd, Charlottesville VA 22903 (38.0233748, -78.5058037)",
    });
  });

  it("dates a numbered trail with no date line from 'trail this Thursday' and the publish date (#3419)", () => {
    const parsed = parseTrailPost(TRAIL_700);
    expect(parsed.kind === "event" && parsed.event).toMatchObject({
      date: "2026-04-02",
      runNumber: 700,
      title: "Pink Moon Trail",
      startTime: "18:00",
      location: "375 Greenbriar Dr, Charlottesville, VA Park on the side to the right of the International Rescue Committee building",
    });
  });

  it("does not take a label line as the venue of an empty Location label", () => {
    const parsed = parseTrailPost(post({ title: "CHHH Trail #720", content: "<p>Date: 3 Dec 2026<br>Location:<br>Hare: Almost In</p>" }));
    expect(parsed.kind === "event" && parsed.event.location).toBeUndefined();
  });

  it("reports a post whose title calls the trail off as cancelled, with its date (#3420)", () => {
    expect(parseTrailPost(CANCELLED_686)).toEqual({ kind: "cancelled", date: "2025-09-04", runNumber: 686 });
    expect(
      parseTrailPost(post({ title: "CANCELLED!! CHHH Trail #690 Thursday 16 October", date: "2025-10-15T14:30:47-05:00", content: "<p>Date: 16 October 2025</p>" })),
    ).toEqual({ kind: "cancelled", date: "2025-10-16", runNumber: 690 });
    expect(parseTrailPost(post({ title: "CHHH Trail #721 not cancelled after all", content: "<p>Date: 3 Dec 2026</p>" })).kind).toBe("event");
  });

  it("moves a written year one too many back to the publish year (#3421)", () => {
    const parsed = parseTrailPost(TRAIL_650);
    expect(parsed.kind === "event" && parsed.event).toMatchObject({ date: "2024-07-25", runNumber: 650, startTime: "18:30" });
  });

  it("reads a four-digit 24-hour time on the Time line (#3422)", () => {
    const parsed = parseTrailPost(TRAIL_704);
    expect(parsed.kind === "event" && parsed.event).toMatchObject({ date: "2026-05-07", runNumber: 704, startTime: "17:45" });
  });
});

describe("parseTimeLabel", () => {
  it.each([
    ["Show 1745, Pack away 1800pm.", "17:45"],
    ["Show 6pm. Go 6:15 pm", "18:00"],
    ["18:30", "18:30"],
    ["6:30", undefined],
    ["TBD", undefined],
  ])("%s → %s", (text, expected) => {
    expect(parseTimeLabel(text)).toBe(expected);
  });
});

describe("correctYearTypo", () => {
  it.each([
    ["2025-07-25", "2024-07-23T11:53:46-05:00", "2024-07-25"],
    // 3 Jan of the publish year is long past: a real next-year run.
    ["2027-01-03", "2026-12-28T10:00:00-05:00", "2027-01-03"],
    // Thirteen months out is kept when the same day this year is too far ahead to be this post's run.
    ["2027-03-01", "2026-12-01T10:00:00-05:00", "2027-03-01"],
    ["2026-07-25", "2026-07-23T11:53:46-05:00", "2026-07-25"],
  ])("%s posted %s → %s", (date, published, expected) => {
    expect(correctYearTypo(date, published)).toBe(expected);
  });
});

describe("relativeBodyDate", () => {
  it.each([
    ["We will absolutely have trail this Thursday.", "2026-03-31T07:45:27-05:00", "2026-04-02"],
    ["Trail is on this Tuesday", "2026-03-31T07:45:27-05:00", "2026-03-31"],
    ["Trail this sunday!", "2026-03-31T07:45:27-05:00", "2026-04-05"],
    ["Rest up for this Sunday!", "2026-03-31T07:45:27-05:00", undefined],
    ["No weekday here", "2026-03-31T07:45:27-05:00", undefined],
  ])("%s posted %s → %s", (line, published, expected) => {
    expect(relativeBodyDate([line], published)).toBe(expected);
  });
});

describe("parseHarelineWidget", () => {
  const url = "https://cvillehash.com/";

  it("keeps only upcoming rows with content, with hares only from a Hare label and event names as titles", () => {
    const { events, problem } = parseHarelineWidget(cheerio.load(widgetHtml()), "2026-12-08", url);
    expect(problem).toBeUndefined();
    expect(events).toEqual([
      {
        title: "Annual Dirty Santa Holiday Drinking Practice",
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

  it("keeps a row whose free text is a hare's name as description, not title", () => {
    const { events } = parseHarelineWidget(cheerio.load(widgetHtml()), "2026-03-01", url);
    expect(events[0]).toEqual({ description: "Hotel California", date: "2026-03-05", kennelTags: ["cvilleh3"], sourceUrl: url });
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
      ["2026-12-20", undefined, "Annual Dirty Santa Holiday Drinking Practice"],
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

  it("drops a cancelled trail and its widget row, and an older post for the same date", async () => {
    const cancelled = post({ ID: 8001, title: "CANCELLED!! CHHH Trail #722", date: "2026-12-19T10:00:00-05:00", content: "<p>Date: 22 December 2026</p>" });
    const older = post({ ID: 7999, title: "CHHH Trail #722: Boozy Lights", date: "2026-12-10T10:00:00-05:00", content: "<p>Date: 22 December 2026</p>" });
    vi.mocked(fetchWordPressComPosts).mockResolvedValue({ ...okPosts, posts: [cancelled, older] });
    vi.mocked(fetchHTMLPage).mockResolvedValue(homePage() as never);
    const result = await new CvilleH3Adapter().fetch(source, { days: 1095 });
    expect(result.events.map((e) => e.date)).toEqual(["2026-12-20"]);
    expect(result.errors).toEqual([]);
    expect(result.cancelledRuns).toEqual([{ date: "2026-12-22", kennelTags: result.events[0].kennelTags, runNumber: 722, title: "Boozy Lights Walk" }]);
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

describe("un-numbered post announcing a dated trail (#3763)", () => {
  // Live https://cvillehash.com/2026/12/09/rambo-returns-to-bless-us-with-trail/ (trimmed).
  const RAMBO = post({
    ID: 8001,
    title: "Rambo Returns to bless us with Trail!",
    date: "2026-12-09T21:56:47-05:00",
    URL: "https://cvillehash.com/2026/12/09/rambo-returns-to-bless-us-with-trail/",
    content: `<p>Mark your calendars! Our founder, Rambo, will be in the area and is blessing us with a trail Saturday 9 January 2027, 1pm.</p>
<p>The trail will be near the Totier Creek Reservoir in Scottsville.</p>
<p>On-On,</p><p>Hotel California</p>`,
  });

  it("reads the date and time from the prose", () => {
    const parsed = parseTrailPost(RAMBO);
    expect(parsed).toMatchObject({
      kind: "event",
      event: { date: "2027-01-09", startTime: "13:00", runNumber: undefined, kennelTags: ["cvilleh3"] },
    });
    expect(parsed.kind === "event" && parsed.event.description).toContain("Totier Creek Reservoir");
  });

  it("ignores no-trail notices, weekday mismatches and lines without a time", () => {
    expect(announcedTrail(["No trail Saturday 9 January 2027, 1pm."])).toBeUndefined();
    expect(announcedTrail(["A trail Friday 9 January 2027, 1pm."])).toBeUndefined();
    expect(announcedTrail(["Our trail Saturday 9 January 2027 was great"])).toBeUndefined();
  });
});
