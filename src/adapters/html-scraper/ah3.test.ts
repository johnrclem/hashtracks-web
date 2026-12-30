import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import {
  parseEventSection,
  extractEventsFromDOM,
  extractEventsFromGallery,
  parseGalleryDate,
  AH3Adapter,
} from "./ah3";

// Mock safeFetch (used by fetchHTMLPage)
vi.mock("@/adapters/safe-fetch", () => ({
  safeFetch: vi.fn(),
}));

// Mock structure-hash
vi.mock("@/pipeline/structure-hash", () => ({
  generateStructureHash: vi.fn(() => "mock-hash-ah3"),
}));

const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

const SOURCE_URL = "https://ah3.nl/nextrun/";
const PREVIOUS_URL = "https://ah3.nl/previous/";

function makeSource(overrides?: Partial<Source>): Source {
  return {
    id: "src-ah3",
    name: "Amsterdam H3 Website",
    url: SOURCE_URL,
    type: "HTML_SCRAPER",
    trustLevel: 7,
    scrapeFreq: "daily",
    scrapeDays: 365,
    config: { previousUrl: PREVIOUS_URL },
    isActive: true,
    lastScrapeAt: null,
    lastScrapeStatus: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastStructureHash: null,
    ...overrides,
  } as Source;
}

function mockFetchResponses(upcomingHtml: string, previousHtml: string) {
  let callCount = 0;
  mockedSafeFetch.mockImplementation(async () => {
    callCount++;
    const html = callCount === 1 ? upcomingHtml : previousHtml;
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      text: () => Promise.resolve(html),
      headers: new Headers({ "content-type": "text/html" }),
    } as Response;
  });
}

// Real HTML fixture — mirrors the structure of ah3.nl/nextrun/
const FIXTURE_HTML = `<html><body><div class="entry-content">
<style>mark { background-color: lightgrey; color: black; }</style>
<hr class="wp-block-separator"/>
<div style='text-align:center'><font size=5><b>
<p id=1477>Do Not Eat Yellow Snow !</b></font></p>
<p>Run № <b> 1477 </b>by <b>  Golden Showers  </b><br/>
<b>Sunday 12 April, 2026</b> at <b>12:45</b> hrs<br/>
<b>Near Station Lelylaan</b><br/>
9M5R+65, Amsterdam, 1077 XS, <a href="https://maps.google.com"><button>Map</button></a></p>
<div style='line-height:30px'>
<p>An early run at 13:00 hrs. Golden Showers is our hare and he has to rush to the airport.</p>
<p><i>Logistics: Bag Drop and Beer will be on Corelis Lelylaan.</i></p>
<small>___good_to_know<br/>
Bag Drop – Yes<br/>
BeerMeister – Slippery Edge<br/>
Hash Cash – €5<br/>
On After – We discuss before/during/after the run/circle<br/>
</small></div>
</div>
<hr class="wp-block-separator"/>
<div style='text-align:center'><font size=5><b>
<p id=1478>Tulip Hash</b></font></p>
<p>Run № <b> 1478 </b>by <b>  Cumming Home  </b><br/>
<b>Saturday 18 April, 2026</b> at <b>14:45</b> hrs<br/>
<b>somewhere</b></p>
<div style='line-height:30px'>
<p>Cumming Home makes us find tulips everywhere from a completely virginal run site.</p>
<small>___good_to_know<br/>
Bag Drop – Yes<br/>
Hash Cash – €5<br/>
On After – BBQ probably<br/>
</small></div>
</div>
<hr class="wp-block-separator"/>
<div style='text-align:center'><font size=5><b>
<p id=1479>NOT The KoningsDag Run</b></font></p>
<p>Run № <b> 1479 </b>by <b>  Hard Drive, Pink Panter  </b><br/>
<b>Sunday 26 April, 2026</b> at <b>14:45</b> hrs<br/>
<b>Hard Drive&#8217;s Shenanigans &#038; Mischief Center</b><br/>
Brouwersgracht 72-2, Amsterdam, 1013 GX, <a href="#"><button>Map</button></a></p>
<div style='line-height:30px'>
<p>The World looks a lot better through orange glasses.</p>
</div>
</div>
<hr class="wp-block-separator"/>
</div></body></html>`;

// Trimmed from the live page on 2026-12-13, with the broken nesting left as published: the
// `<p id>` markers sit BEFORE their `<hr>`, and no block closes its `<div>`s, so every run is
// nested inside the one above it. WhatsApp numbers are replaced.
const LIVE_HTML = `<html><body><div class="entry-content">
<style>mark { color: black; }</style>
</p>
<p id=>
<p id=1504>
<hr class="wp-block-separator has-alpha-channel-opacity"/>
<div style='text-align:center' ><font color=black  ><font size = 6><b>Hashy Christmas + MM Er*ctions + Pot Luck Dinner</b></font size><br />
Run № <b> 1504 </b>by <b>  Sweet Hole Sister Slammer  </b><br />
<b>Saturday 19 December </b> at <b>14:45</b>h<br />
<b>SI and HM&#8217;s place</b><br />
12 Stolwijkstraat, Amsterdam,  <html><a href=https://www.openstreetmap.org/?mlat=52.35109&#038;mlon=4.8483&#038;zoom=19#map=19 target="_blank"><button> Map </button></a></html><br />
          <img src="https://example.org/1504.jpg"> </p>
<div style='line-height:20px'>
<div style='text-align:right' ><small><small>Let us know you&#8217;re coming<br />
<html><a href=https://wa.me/31600000000?text=I%20am%20coming%20on%2019%20December.><button>WhatsApp</button></a></html> <html><a href=https://www.hashruns.org/AMSH3/1504><button>Harrier Central</button></a></html><br />
 get <b><html><a href="https://harriercentral.com">Harrier Central </a></html></b>to see who else is coming.</small></small></p>
<div style='line-height:30px'>
<div style='text-align:left' ></font><br />
<font color=black>This is a potluck and BYOB style evening! In lieu of hash cash, bring food to share.</p>
<p>_____________<br />
Fill out the form, Bring Food, Booze and Brilliant Ideas!</p>
<p></font></p>
<p id=>
<p id=1506>
<hr class="wp-block-separator has-alpha-channel-opacity"/>
<div style='text-align:center' ><font color=black  ><font size = 6><b>New Year&#8217;s OlieBollen Cross</b></font size><br />
Run № <b> 1506 </b>by <b>  Layher &#038; Fuck A Duck   </b><br />
<b>Sunday 03 January </b> at <b>15:00</b>h<br />
<b>Station Weesp</b><br />
Stationsplein, Amsterdam, 1382 <html><a href=https://www.openstreetmap.org/?mlat=52.31209&#038;mlon=5.0431&#038;zoom=19#map=19 target="_blank"><button> Map </button></a></html><br />
          <img src="https://example.org/1506.jpg"> </p>
<div style='line-height:20px'>
<div style='text-align:right' ><small><small>Let us know you&#8217;re coming<br />
<html><a href=https://wa.me/31600000000?text=I%20am%20coming%20on%2003%20January.><button>WhatsApp</button></a></html> <html><a href=https://www.hashruns.org/AMSH3/1506><button>Harrier Central</button></a></html><br />
 get <b><html><a href="https://harriercentral.com">Harrier Central </a></html></b>to see who else is coming.</small></small></p>
<div style='line-height:30px'>
<div style='text-align:left' ></font><br />
<font color=black>   _________________<br />
Bring your leftover oliebollen!</p>
<p>   _________________<br />
• Bag Drop ?<br />
• Hash Cash €7.50<br />
• On After at Brouwerij Wispe</font></p>
<p id=>
<p id=3>
<hr class="wp-block-separator has-alpha-channel-opacity"/>
<div style='text-align:center' ><font color=black  ><font size = 6><b>Full Moon Hash </b></font size><br />
by <b>  FILTH someone  </b><br />
<b>Saturday 20 February </b> at <b>19:30</b>h<br />
<b>Leiden Somewhere</b><br />
 &#8211;           <img src="https://example.org/moon.jpg"> </p>
<div style='line-height:20px'>
<div style='text-align:right' >
<div style='line-height:30px'>
<div style='text-align:left' ></font><br />
<font color=black>It’s the Snow Moon, so let’s invade the FILTH and show them we can howl too!</p>
<p>   _________________<br />
• Hash Cash €7 (FILTH rate)<br />
• On After TBD</font></p>
<p id=>
<p id=1515>
<hr class="wp-block-separator has-alpha-channel-opacity"/>
<div style='text-align:center' ><font color=black  ><font size = 6><b>Are YOU the hare this weekend?</b></font size><br />
Run № <b> 1515 </b><html><a href=https://wa.me/31600000000?text=I%20want%20to%20hare%20on%2030%20May.><button> Click if you want to hare this run </button></a></html></p>
<p><b>Sunday 30 May </b> at <b>15:00</b>h<br />
<b>Amsterdam Somewhere</b><br />
 &#8211;           <img src="https://example.org/1515.jpg"> </p>
<div style='line-height:20px'>
<div style='text-align:right' ><small><small>Let us know you&#8217;re coming<br />
<html><a href=https://wa.me/31600000000?text=I%20am%20coming%20on%2030%20May.><button>WhatsApp</button></a></html> <html><a href=https://www.hashruns.org/AMSH3/1515><button>Harrier Central</button></a></html><br />
 get <b><html><a href="https://harriercentral.com">Harrier Central </a></html></b>to see who else is coming.</small></small></p>
<div style='line-height:30px'>
<div style='text-align:left' ></font><br />
<font color=black>  _______________<br />
Contact your friendly neighbourhood hare raiser.</p>
<p>  _______________<br />
&#8211; Hash Cash €7.50<br />
&#8211; On After TBD</font></p>
<p>
<hr class="wp-block-separator has-alpha-channel-opacity"/>
<div style='line-height:20px'>
<ul class="wp-block-page-list"><li><a href="https://ah3.nl/">Welcome to the Amsterdam Hash House Harriers</a></li><li><a href="https://ah3.nl/hashmas/">&#8211; HashMas Run, AGM &amp; Pot Luck Dinner</a></li></ul>
<hr class="wp-block-separator has-alpha-channel-opacity"/>
<p class="wp-block-paragraph"></p>
</div></body></html>`;

const LIVE_NOW = new Date("2026-12-13T12:00:00Z");

// ── Unit tests: parseEventSection ──

describe("parseEventSection — DOM-based event parsing", () => {
  const $ = cheerio.load(FIXTURE_HTML);
  const content = $(".entry-content");
  const hrs = content.find("hr").toArray();

  /** Walk sibling nodes between hrs[idx] and hrs[idx+1] (or end of content).
   *  Uses .at() for the index lookup so eslint-plugin-security doesn't flag
   *  the dynamic access as an object-injection sink. */
  function getSection(idx: number) {
    const hr = hrs.at(idx);
    if (!hr) throw new Error(`No <hr> at index ${idx}`);
    const nextHr = hrs.at(idx + 1) ?? null;
    const sectionNodes: import("domhandler").AnyNode[] = [];
    let node: import("domhandler").AnyNode | null = (hr as import("domhandler").Element).nextSibling;
    while (node && node !== nextHr) {
      sectionNodes.push(node);
      node = node.nextSibling;
    }
    return $(sectionNodes);
  }

  it("extracts title from <p id=NNNN> (not from the previous block's good_to_know text) (#559)", () => {
    const event = parseEventSection(getSection(0), $, SOURCE_URL);
    expect(event).not.toBeNull();
    expect(event!.title).toBe("AH3 #1477 — Do Not Eat Yellow Snow !");
    expect(event!.title).not.toContain("On After");
    expect(event!.title).not.toContain("Bag Drop");
  });

  it("extracts run number, hares, date/time, location", () => {
    const event = parseEventSection(getSection(0), $, SOURCE_URL);
    expect(event!.runNumber).toBe(1477);
    expect(event!.hares).toBe("Golden Showers");
    expect(event!.date).toBe("2026-04-12");
    expect(event!.startTime).toBe("12:45");
    expect(event!.location).toBe("Near Station Lelylaan");
    expect(event!.kennelTags[0]).toBe("ah3-nl");
  });

  it("extracts description text between header and ___good_to_know (#563)", () => {
    const event = parseEventSection(getSection(0), $, SOURCE_URL);
    expect(event!.description).toContain("Golden Showers is our hare");
    // Description includes the logistics paragraph (it's body text, not metadata)
    expect(event!.description).toContain("Logistics");
    // But the ___good_to_know metadata block is excluded
    expect(event!.description).not.toContain("___good_to_know");
    expect(event!.description).not.toContain("BeerMeister");
    // "Bag Drop – Yes" is metadata; "Bag Drop and Beer" is description — both
    // contain "Bag Drop" but only the metadata line should be excluded
    expect(event!.description).not.toContain("Bag Drop – Yes");
  });

  it("strips 'somewhere' placeholder from location", () => {
    const event = parseEventSection(getSection(1), $, SOURCE_URL);
    expect(event!.location).toBeUndefined();
  });

  it("parses the second event correctly (after the first block's good_to_know)", () => {
    const event = parseEventSection(getSection(1), $, SOURCE_URL);
    expect(event!.title).toBe("AH3 #1478 — Tulip Hash");
    expect(event!.runNumber).toBe(1478);
    expect(event!.hares).toBe("Cumming Home");
    expect(event!.date).toBe("2026-04-18");
    expect(event!.description).toContain("tulips everywhere");
  });

  it("extracts street address with postal code", () => {
    const event = parseEventSection(getSection(2), $, SOURCE_URL);
    expect(event!.location).toContain("Shenanigans");
    expect(event!.locationStreet).toContain("Brouwersgracht 72-2");
    expect(event!.locationStreet).toContain("1013 GX");
  });
});

describe("parseEventSection — on-after line (#4314)", () => {
  const onAfter = (line: string, extra = "") => {
    const $ = cheerio.load(`<div class="sec"><p><b>OlieBollen Cross</b></p>
      <p>Run № <b>1505</b> by <b>Layher</b><br/><b>Sunday 03 January, 2027</b> at <b>15:00</b>h<br/>
      <b>Station Weesp</b></p><p>_________________<br/>• Hash Cash €7.50<br/>${line}</p>${extra}</div>`);
    return parseEventSection($("div.sec"), $, SOURCE_URL)?.onAfter;
  };
  it.each([
    ["• On After at Brouwerij Wispe", "Brouwerij Wispe"],
    ["On-after: The Duke of Oz.", "The Duke of Oz"],
    ["On After will be at Cafe X", "Cafe X"],
    ["On After:<br/>Bring €5 for the bag", null],
    ["– On After TBD", null],
    ["– On After, food", null],
    ["• Bag Drop ?", undefined],
  ])("reads %j as %j", (line, expected) => {
    expect(onAfter(line)).toBe(expected);
  });
  it("does not take the next run's line", () => {
    expect(onAfter("• Bag Drop ?", `<p>Run № <b>1506</b> by <b>Pink</b><br/><b>Saturday 16 January, 2027</b> at <b>15:00</b>h</p>
      <p>• On After at De Kroeg</p>`)).toBeUndefined();
  });
});

// ── #2311: teaser-banner conflation (current ah3.nl markup, no <p id>) ──

describe("parseEventSection — teaser/run-block binding (#2311)", () => {
  // A section that over-collects a teaser block (its own date + venue, NO
  // "Run №") followed by the real numbered run, with NO <p id> (current markup).
  const SECTION_HTML = `<div class="sec"><div>
    <p><font size=5><b>We Have A Run Tomorrow &#8211; Just Another BirthDay Party</b></font></p>
    <p>by <b>Dick In The Dyke</b><br/>
    <b>Saturday 27 June, 2026</b> at <b>17:00</b> hrs<br/>
    <b>Her Place</b><br/>24 Seranggracht, Amsterdam, 1019 PM</p>
    <p><font size=5><b>Bubbles &#038; Beers</b></font></p>
    <p>Run № <b>1486</b> by <b>Middle Spoon &#038; Off The Rails</b><br/>
    <b>Sunday 28 June, 2026</b> at <b>15:00</b> hrs<br/>
    <b>Rooseveltlaan 164, Amsterdam</b></p>
  </div></div>`;

  it("does NOT let the teaser block borrow the next run's number + hares", () => {
    const $ = cheerio.load(SECTION_HTML);
    const event = parseEventSection($("div.sec"), $, SOURCE_URL);
    expect(event).not.toBeNull();
    // Teaser owns the FIRST date/venue; it has no Run № of its own → undefined.
    expect(event!.runNumber).toBeUndefined();
    expect(event!.date).toBe("2026-06-27");
    expect(event!.startTime).toBe("17:00");
    expect(event!.location).toBe("Her Place");
    expect(event!.hares).toBeUndefined(); // must NOT be "Middle Spoon..."
    // Teaser banner prefix stripped from the title.
    expect(event!.title).toBe("Just Another BirthDay Party");
  });

  it("binds title/location/start-time to the Run № block when the section starts with it", () => {
    const RUN_HTML = `<div class="sec"><div>
      <p><font size=5><b>Bubbles &#038; Beers</b></font></p>
      <p>Run № <b>1486</b> by <b>Middle Spoon &#038; Off The Rails</b><br/>
      <b>Sunday 28 June, 2026</b> at <b>15:00</b> hrs<br/>
      <b>Rooseveltlaan 164, Amsterdam</b></p>
    </div></div>`;
    const $ = cheerio.load(RUN_HTML);
    const event = parseEventSection($("div.sec"), $, SOURCE_URL);
    expect(event!.runNumber).toBe(1486);
    expect(event!.title).toBe("AH3 #1486 — Bubbles & Beers");
    expect(event!.date).toBe("2026-06-28");
    expect(event!.startTime).toBe("15:00");
    expect(event!.location).toBe("Rooseveltlaan 164, Amsterdam");
    expect(event!.hares).toBe("Middle Spoon & Off The Rails");
  });
});

// ── extractEventsFromDOM ──

describe("extractEventsFromDOM", () => {
  it("finds all 3 events in the fixture", () => {
    const $ = cheerio.load(FIXTURE_HTML);
    const { events, errors } = extractEventsFromDOM($, SOURCE_URL);
    expect(errors).toHaveLength(0);
    expect(events).toHaveLength(3);
    expect(events.map((e) => e.runNumber)).toEqual([1477, 1478, 1479]);
  });

  it("returns empty when .entry-content is missing", () => {
    const $ = cheerio.load("<html><body>No content</body></html>");
    const { events } = extractEventsFromDOM($, SOURCE_URL);
    expect(events).toHaveLength(0);
  });
});

// ── Page markup since late October 2026 (#3134): no year, "h" instead of "hrs" ──

describe("extractEventsFromDOM — year-less markup (#3134)", () => {
  function parseLive(html = LIVE_HTML, now = LIVE_NOW) {
    return extractEventsFromDOM(cheerio.load(html), SOURCE_URL, now);
  }
  function liveRun(runNumber: number) {
    const event = parseLive().events.find((e) => e.runNumber === runNumber);
    if (!event) throw new Error(`run ${runNumber} not found`);
    return event;
  }

  it("reads every run, rolling January to May into next year", () => {
    const { events, errors } = parseLive();
    expect(errors).toEqual([]);
    expect(events.map((e) => [e.runNumber, e.date, e.startTime])).toEqual([
      [1504, "2026-12-19", "14:45"],
      [1506, "2027-01-03", "15:00"],
      [undefined, "2027-02-20", "19:30"], // unnumbered: must not borrow #1515's marker
      [1515, "2027-05-30", "15:00"],
    ]);
  });

  it("reads a run placed above the first <hr>", () => {
    const { events } = parseLive(LIVE_HTML.replace(/<hr[^>]*>/, ""));
    expect(events.map((e) => e.runNumber)).toEqual([1504, 1506, undefined, 1515]);
  });

  it("keeps a run that has just been held in its own year", () => {
    const { events } = parseLive(LIVE_HTML, new Date("2027-01-05T12:00:00Z"));
    expect(events.slice(0, 2).map((e) => e.date)).toEqual(["2026-12-19", "2027-01-03"]);
  });

  it("gives every run its own link on the upcoming page", () => {
    const { events } = parseLive(LIVE_HTML);
    expect(events.map((e) => e.sourceUrl)).toEqual([
      `${SOURCE_URL}#1504`, // the page has an anchor per run number
      `${SOURCE_URL}#1506`,
      `${SOURCE_URL}#2027-02-20`, // no run number, so no anchor: the date keeps it unique
      `${SOURCE_URL}#1515`,
    ]);
  });

  // Source.config.silentlySkipPatterns drops this exact title before it is stored.
  it("keeps the run-day banner in the form the source's skip pattern matches", () => {
    const html = LIVE_HTML.replace("Hashy Christmas + MM Er*ctions + Pot Luck Dinner", "NO RUN TODAY");
    expect(parseLive(html).events[0].title).toBe("AH3 #1504 — NO RUN TODAY");
  });

  it("takes the title from the heading, not from the empty <p id> marker", () => {
    expect(liveRun(1504).title).toBe("AH3 #1504 — Hashy Christmas + MM Er*ctions + Pot Luck Dinner");
    expect(liveRun(1504).hares).toBe("Sweet Hole Sister Slammer");
  });

  it("leaves the hare-wanted banner out of the title", () => {
    expect(liveRun(1515).title).toBe("AH3 #1515");
    expect(liveRun(1515).hares).toBeUndefined();
  });

  it("reads the address on the Map line and drops the part the site cuts off", () => {
    expect(liveRun(1504).location).toBe("SI and HM’s place");
    expect(liveRun(1504).locationStreet).toBe("12 Stolwijkstraat, Amsterdam");
    expect(liveRun(1506).locationStreet).toBe("Stationsplein, Amsterdam");
  });

  it("keeps only the city of a '<city> Somewhere' venue", () => {
    expect(liveRun(1515).location).toBe("Amsterdam");
    expect(liveRun(1515).locationStreet).toBeUndefined();
  });

  it("keeps each description to its own run, without buttons, address or site menu", () => {
    expect(liveRun(1504).description).toBe(
      "This is a potluck and BYOB style evening! In lieu of hash cash, bring food to share.\n" +
      "_____________\nFill out the form, Bring Food, Booze and Brilliant Ideas!",
    );
    expect(liveRun(1515).description).toBe(
      // "Contact …" lines are dropped on every run.
      "_______________\n_______________\n– Hash Cash €7.50\n– On After TBD",
    );
  });

  it.each([
    { label: "weekday belongs to last year", from: "Saturday 19 December", to: "Friday 19 December" },
    { label: "weekday belongs to next year", from: "Saturday 19 December", to: "Sunday 19 December" },
    { label: "date line in an unknown format", from: "Saturday 19 December", to: "Sat 19/12" },
    { label: "day that does not exist", from: "Saturday 19 December", to: "Saturday 31 November" },
  ])("reports a run instead of guessing: $label", ({ from, to }) => {
    const { events, errors } = parseLive(LIVE_HTML.replace(from, to));
    expect(events.map((e) => e.runNumber)).toEqual([1506, undefined, 1515]);
    expect(errors).toHaveLength(1);
    expect(errors[0].error).toContain("1504");
  });
});

// ── Gallery parser (/previous/ page) ──

describe("parseGalleryDate", () => {
  it("parses 'Saturday, Apr 4th, 2026 2:45PM'", () => {
    const result = parseGalleryDate("Saturday, Apr 4th, 2026 2:45PM");
    expect(result).toEqual({ date: "2026-04-04", startTime: "14:45" });
  });

  it("parses 'Sunday, Mar 8th, 2026 2:45PM'", () => {
    const result = parseGalleryDate("Sunday, Mar 8th, 2026 2:45PM");
    expect(result).toEqual({ date: "2026-03-08", startTime: "14:45" });
  });

  it("handles 1st/2nd/3rd ordinals", () => {
    expect(parseGalleryDate("Saturday, Jun 1st, 2025 2:45PM")?.date).toBe("2025-06-01");
    expect(parseGalleryDate("Sunday, Aug 2nd, 2025 2:45PM")?.date).toBe("2025-08-02");
    expect(parseGalleryDate("Saturday, May 3rd, 2025 2:45PM")?.date).toBe("2025-05-03");
  });

  it("returns null for empty string", () => {
    expect(parseGalleryDate("")).toBeNull();
  });
});

describe("extractEventsFromGallery", () => {
  const GALLERY_HTML = `<html><body><div class="entry-content">
<div class="harrier-gallery-grid">
<a class="harrier-gallery-tile-link" href="/rundetail?apikey=SECRET&#038;publickennelid=k1&#038;publiceventid=abc">
  <div class="harrier-gallery-tile">
    <div class="harrier-gallery-image"><img alt="The A to Birthday Run"></div>
    <h3>The A to Birthday Run</h3>
    <p><strong>Date:</strong> Saturday, Apr 4th, 2026 2:45PM</p>
    <p><strong>Location:</strong> Haarlem Railway Station</p>
    <p><strong>Hares:</strong> War 'n Piece &amp; MiaB</p>
    <p><strong>Description:</strong><br>&lt;b&gt;Saturday&lt;/b&gt; Birthday run from Haarlem.</p>
  </div>
</a>
<a class="harrier-gallery-tile-link" href="/rundetail?apikey=SECRET">
  <div class="harrier-gallery-tile">
    <h3>No Run</h3>
    <p><strong>Date:</strong> Sunday, May 5th, 2024 2:45PM</p>
  </div>
</a>
</div>
</div></body></html>`;

  it("extracts events from gallery tiles with all fields", () => {
    const $ = cheerio.load(GALLERY_HTML);
    const { events, errors } = extractEventsFromGallery($, PREVIOUS_URL);
    expect(errors).toHaveLength(0);
    expect(events).toHaveLength(2);

    expect(events[0].title).toBe("The A to Birthday Run");
    expect(events[0].date).toBe("2026-04-04");
    expect(events[0].startTime).toBe("14:45");
    expect(events[0].location).toBe("Haarlem Railway Station");
    expect(events[0].hares).toBe("War 'n Piece & MiaB");
    expect(events[0].description).toContain("Birthday run from Haarlem");
    expect(events[0].description).not.toContain("<b>");
    expect(events[0].kennelTags[0]).toBe("ah3-nl");
  });

  it("links each tile to the past-runs page, not to its dead /rundetail page", () => {
    const $ = cheerio.load(GALLERY_HTML);
    const { events } = extractEventsFromGallery($, PREVIOUS_URL);
    expect(events.map((e) => e.sourceUrl)).toEqual([
      `${PREVIOUS_URL}#abc`, // one link per run, so merge can move the run's old link to it
      `${PREVIOUS_URL}#2024-05-05`, // a tile without an event id uses its date
    ]);
  });

  it("handles tiles with minimal fields (no location, hares, description)", () => {
    const $ = cheerio.load(GALLERY_HTML);
    const { events } = extractEventsFromGallery($, PREVIOUS_URL);
    expect(events[1].title).toBe("No Run");
    expect(events[1].date).toBe("2024-05-05");
    expect(events[1].hares).toBeUndefined();
    expect(events[1].location).toBeUndefined();
    expect(events[1].description).toBeUndefined();
  });
});

// ── Special event without Run № line ──

describe("special events without Run №", () => {
  const SPECIAL_HTML = `<html><body><div class="entry-content">
<hr/>
<p id="1">A Very Special FILTH Bicycle Hash</p>
<p><b>Saturday 29 August, 2026</b> at <b>12:00</b> hrs<br/>
<b>Central Station</b></p>
<p>Bring your bicycle for an adventure.</p>
<hr/>
</div></body></html>`;

  it("parses events without Run № using the <p id> title and skips placeholder IDs", () => {
    const $ = cheerio.load(SPECIAL_HTML);
    const { events } = extractEventsFromDOM($, SOURCE_URL);
    expect(events).toHaveLength(1);
    // id="1" is a placeholder — runNumber should be undefined
    expect(events[0].runNumber).toBeUndefined();
    expect(events[0].title).toBe("A Very Special FILTH Bicycle Hash");
    expect(events[0].date).toBe("2026-08-29");
    expect(events[0].description).toContain("Bring your bicycle");
  });
});

// ── Integration tests: AH3Adapter.fetch ──

describe("AH3Adapter", () => {
  const adapter = new AH3Adapter();

  // Freeze the clock at the fixtures' era so the windowed/year-inferred assertions never age out (#2066).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-04-01T12:00:00Z"));
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("fetches upcoming + previous pages and deduplicates by run number", async () => {
    const upcomingHtml = FIXTURE_HTML;
    const previousHtml = `<html><body><div class="entry-content">
<hr/>
<p id=1477>Do Not Eat Yellow Snow !</p>
<p>Run № <b>1477</b> by <b>Golden Showers</b><br/>
<b>Sunday 12 April, 2026</b> at <b>12:45</b> hrs<br/>
<b>Station</b></p>
<hr/>
<p id=1475>Old Run</p>
<p>Run № <b>1475</b> by <b>Old Hare</b><br/>
<b>Saturday 28 March, 2026</b> at <b>14:45</b> hrs<br/>
<b>Central Station</b></p>
<hr/>
</div></body></html>`;

    mockFetchResponses(upcomingHtml, previousHtml);

    const result = await adapter.fetch(makeSource());
    expect(result.errors).toHaveLength(0);
    // Run 1477 appears in both, should only appear once (from upcoming)
    const run1477 = result.events.filter((e) => e.runNumber === 1477);
    expect(run1477).toHaveLength(1);
    // Run 1475 only in previous
    const run1475 = result.events.filter((e) => e.runNumber === 1475);
    expect(run1475).toHaveLength(1);
  });

  it.each([
    { url: "https://ah3.nl/nextrun/", label: "current /nextrun/" },
    { url: "https://ah3.nl/nextruns/", label: "legacy /nextruns/" },
  ])("derives previousUrl → /previous/ from $label when config.previousUrl is unset", async ({ url }) => {
    // Fallback path (no config.previousUrl). The derivation regex must be
    // anchored + plural-aware so the legacy `/nextruns/` doesn't yield
    // `/previous/s/` (#2573 review).
    mockFetchResponses("<html><body></body></html>", "<html><body></body></html>");
    await adapter.fetch(makeSource({ url, config: {} }));
    const requestedUrls = mockedSafeFetch.mock.calls.map((c) => c[0]);
    expect(requestedUrls[0]).toBe(url); // upcoming fetched first
    expect(requestedUrls[1]).toBe("https://ah3.nl/previous/"); // derived previous
  });

  it("handles fetch failure on upcoming page", async () => {
    mockedSafeFetch.mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      text: () => Promise.resolve(""),
      headers: new Headers(),
    } as Response);

    const result = await adapter.fetch(makeSource());
    expect(result.events).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  // scrape.ts skips reconcile only when errors[] is non-empty. Without an entry there, the
  // /previous/ tiles keep the scrape "successful" and reconcile cancels the upcoming runs (#3134).
  it("reports an upcoming run it can't read in errors[]", async () => {
    vi.setSystemTime(LIVE_NOW);
    mockFetchResponses(LIVE_HTML.replace("Saturday 19 December", "Sat 19/12"), "<html><body></body></html>");
    const result = await adapter.fetch(makeSource());
    expect(result.events.map((e) => e.runNumber)).toEqual([1506, undefined, 1515]);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("1504");
  });

  it("reports an upcoming page with no runs on it in errors[]", async () => {
    mockFetchResponses(
      `<html><body><div class="entry-content"><p>Under construction</p></div></body></html>`,
      FIXTURE_HTML,
    );
    const result = await adapter.fetch(makeSource());
    expect(result.events).toHaveLength(3);
    expect(result.errors).toEqual([expect.stringContaining("no upcoming runs")]);
  });

  it("continues with upcoming events if previous page fails", async () => {
    let callCount = 0;
    mockedSafeFetch.mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        return {
          ok: true,
          status: 200,
          statusText: "OK",
          text: () => Promise.resolve(FIXTURE_HTML),
          headers: new Headers(),
        } as Response;
      }
      return {
        ok: false,
        status: 404,
        statusText: "Not Found",
        text: () => Promise.resolve(""),
        headers: new Headers(),
      } as Response;
    });

    const result = await adapter.fetch(makeSource());
    expect(result.events).toHaveLength(3);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain("Previous page fetch failed");
  });
});
