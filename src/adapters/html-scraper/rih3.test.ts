import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Source } from "@/generated/prisma/client";
import { parseHarelineRow, extractHares, RIH3Adapter } from "./rih3";

// Mock safeFetch (used by fetchHTMLPage)
vi.mock("@/adapters/safe-fetch", () => ({
  safeFetch: vi.fn(),
}));

// Mock structure-hash
vi.mock("@/pipeline/structure-hash", () => ({
  generateStructureHash: vi.fn(() => "mock-hash-rih3"),
}));

const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

const SOURCE_URL = "https://rih3.com/hareline.html";

function makeSource(overrides?: Partial<Source>): Source {
  return {
    id: "src-rih3",
    name: "RIH3 Website Hareline",
    url: "https://rih3.com/hareline.html",
    type: "HTML_SCRAPER",
    trustLevel: 6,
    scrapeFreq: "weekly",
    scrapeDays: 90,
    config: null,
    isActive: true,
    lastScrapeAt: null,
    lastScrapeStatus: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastStructureHash: null,
    ...overrides,
  } as Source;
}

function mockFetchResponse(html: string) {
  mockedSafeFetch.mockResolvedValue({
    ok: true,
    status: 200,
    statusText: "OK",
    text: () => Promise.resolve(html),
    headers: new Headers(),
  } as Response);
}

// --- Fixtures based on real rih3.com/hareline.html ---

const HARE_SINGLE = `
<strong><span style="FONT-SIZE: large">Rusty</span></strong>
<br/><img border="0" src="Images/guinness.jpg" width="200" height="150"/><br/>
`;

const HARE_TWO_SPANS = `
<strong>
<span style="FONT-SIZE: large">tongue in rEar</span>
<br/><img border="0" src="Images/licking.gif" width="200" height="300"/><br/>
<span style="FONT-SIZE: large">and ProbonoR</span>
</strong><br><img border="0" src="Images/probonor.jpg" width="250" height="350"/>
`;

const HARE_AND_TEXT_NODE = `
<strong>
<span style="FONT-SIZE: large">Cracker Jackoff</span><br/>
<img border="0" src="Images/cjo.jpg" width="200" height="250"/><br/>
</strong>
<br/>and BJL<br/>
<img border="0" src="Images/spaceod.gif" width="200" height="250"/>
`;

const HARE_AMPERSAND = `
<strong>
<span style="FONT-SIZE: large">EtiClit </span>
<br/><img border="0" src="Images/shaken.gif" width="200" height="150"/><br/>
& Sister Sauna Snatch<br/>
<img border="0" src="Images/sauna.gif" width="150" height="250"/><br/></strong>
`;

const HARE_WITH_PROSE = `
<strong><span style="FONT-SIZE: large">Hairy Kirschner</span>
</strong><br/>
<img border="0" src="Images/men6.gif" width="150" height="160"/><br/>
<span style="FONT-SIZE: large">and Luxury Box</span></strong>
<br><img border="0" src="Images/lb2.jpg" width="200" height="150"/>
</strong><br/>
<p align="left"><span style="font-size: medium;"><a href="Songs/Favorites/Holeminer.txt"><span style="font-family: Arial; color: #cc0000;">Talking to WHO at last week's Hash</span></a></span></p>
`;

// #3526: names parted only by <br> and a picture. The first is run #2134's cell
// from the live page, 2026-12-29; the second is #2131's without its newlines.
const HARE_BR_IMG_BETWEEN_NAMES = `<strong><span style="font-size: large;">Ass Quack <br /><img src="Images/aquack2.gif" width="160" height="160" border="0" /><br /><span style="font-size: large;">Crabby Shag </span></span></strong> <br /><img src="Images/crabrun.gif" width="200" height="160" border="0" />`;

const HARE_BR_IMG_SAME_LINE = `<strong><span style="font-size: large;">Just Pat</span><br /><img src="Images/butler.gif" width="138" height="200" border="0" /><br /><span style="FONT-SIZE: large">Basket</span></strong>`;

const HARE_TBD = `<strong><span style="FONT-SIZE: large">TBD</span></strong>`;

const DIRECTION_WITH_MAPS = `
<br/><p><strong></strong></p>
<h2><strong>Sandy Point Beach Hash<br/>But it's the First Hash of Spring</strong></h2>
<strong>
After that 4+ miles monsoon slog, starting from the small dirt lot on Smith Rd.
<br/><br/>
<a href="https://www.google.com/maps/place/Bradford+Ave,+Portsmouth,+RI+02871/" target="new">
<font color="#cc0000">Park Here. Just a short bit from the dog park</font></a>
<br/><br/>
<p align="left"><a href="Songs/Favorites/santaclauseiscuming.txt">
<span style="font-family: Arial; color: #cc0000;">His Song of the Week: Santa Claus</span></a></p>
<br/>
<p align="left"><span style="font-size: small;"><span style="font-family: Arial; color: #cc0000;">
<a href="https://www.facebook.com/groups/120140164667510" target="new">See the RIH3 facebook Page for updates</a>
</span></span></p>
</strong>
`;

const DIRECTION_NO_MAPS = `
<p><h2>This Hash will bring tears to your eyes</h2>
<br/><br/><br/>
Basket says, "Check out the Receding Hareline..."
<br/><br/>
<p><a href="Songs/Favorites/coldwinter.txt">Her Song of the Week</a></p>
<br/><br/>
<p><a href="https://www.facebook.com/groups/120140164667510">See the RIH3 facebook Page for updates</a></p>
`;

// #2141: the source hand-codes anchor markup ENTITY-ENCODED in the Directions
// cell. cheerio decodes `&lt;a&gt;` into literal-text tags (not DOM elements),
// so they survive `.text()` and dodge the real-anchor song-link removal. Mirrors
// the two documented malformations: a doubled-quote `Songs/` link not wrapped in
// `<p>` (#2103) and a mid-text `</a href>` closing tag (#2104).
const DIRECTION_ENCODED_MARKUP = `
<h2><strong>Encoded Markup Hash</strong></h2>
<strong>
Trail starts at the dirt lot singing Just Pat's tune&lt;/a href&gt; See the RIH3 facebook Page for updates.
<br/><br/>
&lt;a href="Songs/Favorites/irianjaya.txt"" target="new"&gt;His song of the Week: Irian Jaya
</strong>
`;

// --- Tests ---

describe("extractHares", () => {
  it("extracts single hare", () => {
    expect(extractHares(HARE_SINGLE)).toBe("Rusty");
  });

  it("extracts two hares from spans with 'and' prefix", () => {
    expect(extractHares(HARE_TWO_SPANS)).toBe("tongue in rEar, ProbonoR");
  });

  it("extracts hare from 'and' text node outside strong", () => {
    expect(extractHares(HARE_AND_TEXT_NODE)).toBe("Cracker Jackoff, BJL");
  });

  it("extracts hare with '&' separator", () => {
    expect(extractHares(HARE_AMPERSAND)).toBe("EtiClit, Sister Sauna Snatch");
  });

  it("excludes prose/song links from hare names", () => {
    const result = extractHares(HARE_WITH_PROSE);
    expect(result).toBe("Hairy Kirschner, Luxury Box");
    expect(result).not.toContain("Talking");
    expect(result).not.toContain("Holeminer");
  });

  it("separates names parted only by <br> and a picture (#3526)", () => {
    expect(extractHares(HARE_BR_IMG_BETWEEN_NAMES)).toBe("Ass Quack, Crabby Shag");
    expect(extractHares(HARE_BR_IMG_SAME_LINE)).toBe("Just Pat, Basket");
  });

  it("separates names parted by a picture alone (#3526)", () => {
    expect(extractHares(`<span>Shemale</span><img src="Images/x.gif"/>Pussy Galore`)).toBe("Shemale, Pussy Galore");
  });

  it("drops a conjunction beside a break (#3526)", () => {
    expect(extractHares("<span>Hym <br/>and <br/>Basket</span>")).toBe("Hym, Basket");
    expect(extractHares("<span>Donkey and<br/>Basket &amp;<br/>Rusty</span>")).toBe("Donkey, Basket, Rusty");
    expect(extractHares("<span>Andy<br/>Brand</span>")).toBe("Andy, Brand");
  });

  it("keeps a name whole across inline tags", () => {
    expect(extractHares(`<strong><span>Hym <b>Wrng</b> Gye</span><br/></strong>`)).toBe("Hym Wrng Gye");
  });

  it("returns undefined for an open slot written over two lines (#3526)", () => {
    expect(extractHares("<span>Hare <br/>Needed</span>")).toBeUndefined();
    expect(extractHares(`<span>Need a</span><br/><img src="Images/x.gif"/>Hare`)).toBeUndefined();
  });

  it("returns undefined for TBD placeholder", () => {
    expect(extractHares(HARE_TBD)).toBeUndefined();
  });

  it("returns undefined for empty HTML", () => {
    expect(extractHares("")).toBeUndefined();
  });
});

describe("parseHarelineRow", () => {
  // Pin system time so year-less dates like "Mon April 21" resolve to 2026
  // regardless of when the test runs (chrono's forwardDate would otherwise
  // push them to next year once "today" has passed them).
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 0, 15, 12)));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("parses standard event with all fields", () => {
    const cells = ["Mon April 21", "6:30 PM", "2043"];
    // Fixed reference date so year inference is deterministic regardless
    // of when CI runs. Without this, chrono's forwardDate: true rolls
    // "April 21" to next year when CI happens to run on April 21 itself.
    const result = parseHarelineRow(
      cells,
      HARE_TWO_SPANS,
      DIRECTION_WITH_MAPS,
      SOURCE_URL,
      new Date("2026-04-01T12:00:00Z"),
    );

    expect(result).toMatchObject({
      date: "2026-04-21",
      kennelTags: ["rih3"],
      runNumber: 2043,
      startTime: "18:30",
      hares: "tongue in rEar, ProbonoR",
      sourceUrl: SOURCE_URL,
    });
    expect(result?.title).toContain("Sandy Point Beach Hash");
    expect(result?.locationUrl).toContain("google.com/maps");
    // Navigation instructions stripped: "Park Here. Just a short bit from the dog park" → "dog park"
    expect(result?.location).toBe("dog park");
  });

  it("prefers a plain-text address sentence over the maps link's anchor text (#1427)", () => {
    // RIH3 Run #2098 fixture: the first <a href="google.com/maps"> link's
    // anchor text is a humorous parking advisory and its URL points at the
    // wrong place. The actual start address is in the plain-text sentence
    // BEFORE the link.
    const dirHtml = `
      <h2>The Ladies of the RIH3 Hash host a mother's day delight</h2>
      The start is from the small (again) parking lot at 2203 Boston Neck Rd, Saunderstown, RI.
      <br/>
      <a href="https://www.google.com/maps/place/Julia's+Trail+Parking/@41.5159878,-71.4230701,274m/data=foo" target="new">
        <font color="#cc0000">The Hare recommends parking 'Smart' so we don't get shotgun shootin' again.</font>
      </a>
    `;
    const cells = ["Mon May 11", "6:30 PM", "2098"];
    const result = parseHarelineRow(cells, HARE_SINGLE, dirHtml, SOURCE_URL);
    expect(result?.location).toBe("2203 Boston Neck Rd, Saunderstown, RI");
    // The first maps link's URL is also wrong; drop it so downstream
    // geocoding works off the address text instead.
    expect(result?.locationUrl).toBeUndefined();
  });

  it("captures addresses with abbreviation periods like St./Rd./Ave. (PR #1451 review)", () => {
    // Gemini flagged that the original `[^.<>\n]` exclusion would truncate at
    // any period — meaning `2203 St. John's Rd, Providence, RI` would only see
    // `John's Rd, Providence, RI`, fail the digit check, and fall back to the
    // wrong link text. Periods are now allowed inside the captured run.
    const dirHtml = `
      <h2>Trail of the Saints</h2>
      The start is at 2203 St. John's Rd, Providence, RI.
      <br/>
      <a href="https://www.google.com/maps/place/some+wrong+place" target="new">
        <font color="#cc0000">Park anywhere you can find a spot.</font>
      </a>
    `;
    const cells = ["Mon June 1", "6:30 PM", "2099"];
    const result = parseHarelineRow(cells, HARE_SINGLE, dirHtml, SOURCE_URL);
    expect(result?.location).toBe("2203 St. John's Rd, Providence, RI");
  });

  it("strips navigation instructions from Maps link text", () => {
    const dirHtml = `
      <h2><strong>Test Run</strong></h2>
      <a href="https://www.google.com/maps/place/Melville+Park">
        <font color="#cc0000">Park Here. Just a short bit from the dog park at Melville Park, Portsmouth, RI</font>
      </a>
    `;
    const cells = ["Mon April 28", "6:30 PM", "2044"];
    const result = parseHarelineRow(cells, HARE_SINGLE, dirHtml, SOURCE_URL);
    expect(result?.location).toBe("dog park at Melville Park, Portsmouth, RI");
  });

  it("uses the 'starting from' sentence when the maps anchor is CTA/coords (#1890 Run #2101)", () => {
    // Verbatim from live rih3.com: the maps-link anchor text is a CTA + raw
    // coordinate dump + On-After venue, while the real start is in the body
    // sentence. The maps href (correct pin) is kept.
    const dirHtml = `
      <p><h2>Shemale's Hash</h2>
      Hope he doesn't send us down the rabbit hole again.
      <br/>
      We'll be starting from the Hopkins Hill Trailhead for Big River at 6:30pm
      <br/><br/>
      <a href="https://www.google.com/maps/place/Big+River+Hopkins+Hill+Area+Parking/@41.6322766,-71.5695437,1239m/data=foo" target="new"><br/>
        <font color="#cc0000">You know the spot. Go to 41.631488, -71.571204
        <br/>
        On On at Tavern on the Hill????</font>
      </a>
    `;
    const cells = ["Mon June 1", "6:30 PM", "2101"];
    const result = parseHarelineRow(cells, HARE_SINGLE, dirHtml, SOURCE_URL);
    expect(result?.location).toBe("Hopkins Hill Trailhead for Big River");
    expect(result?.locationUrl).toContain("Big+River+Hopkins+Hill");
  });

  it("preserves abbreviation periods in a start-sentence venue (St./Mt.) (#1890)", () => {
    // Anchor is a coordinate dump → falls back to the start sentence. The venue
    // must NOT be truncated at the "St." abbreviation period.
    const dirHtml = `
      <h2>Holy Trail</h2>
      We'll be starting from St. Mary's Hall. On-On at the pub afterward.
      <br/>
      <a href="https://www.google.com/maps/place/foo">
        <font color="#cc0000">Go to 41.631488, -71.571204</font>
      </a>
    `;
    const cells = ["Mon June 22", "6:30 PM", "2104"];
    const result = parseHarelineRow(cells, HARE_SINGLE, dirHtml, SOURCE_URL);
    expect(result?.location).toBe("St. Mary's Hall");
  });

  it("keeps a clean maps-anchor venue that merely begins with 'On' (#1890 negative)", () => {
    const dirHtml = `
      <h2>Test Run</h2>
      <a href="https://www.google.com/maps/place/On+Tap">
        <font color="#cc0000">On Tap Sports Bar</font>
      </a>
    `;
    const cells = ["Mon June 8", "6:30 PM", "2102"];
    const result = parseHarelineRow(cells, HARE_SINGLE, dirHtml, SOURCE_URL);
    expect(result?.location).toBe("On Tap Sports Bar");
  });

  it("does not surface a coordinate-only / On-After maps anchor as the venue (#1890 negative)", () => {
    // No body start-sentence and no address — a polluted anchor must NOT become
    // the location (it falls through to undefined rather than leaking coords).
    const dirHtml = `
      <h2>Mystery Trail</h2>
      <a href="https://www.google.com/maps/place/foo">
        <font color="#cc0000">Go to 41.631488, -71.571204 On On at Tavern on the Hill????</font>
      </a>
    `;
    const cells = ["Mon June 15", "6:30 PM", "2103"];
    const result = parseHarelineRow(cells, HARE_SINGLE, dirHtml, SOURCE_URL);
    expect(result?.location).toBeUndefined();
  });

  it("emits location=null (explicit clear) when anchor is non-CTA but cleans to placeholder", () => {
    // Tri-state: a source that provided a location but it's non-venue text must
    // emit null so the merge pipeline clears stale canonical location data, not
    // undefined which would silently preserve it (merge.ts WS6 #1516). The maps
    // URL is dropped too — no confidence in a pin we couldn't name.
    const dirHtml = `
      <h2>Mystery Trail</h2>
      <a href="https://www.google.com/maps/place/foo">
        <font color="#cc0000">Details to follow</font>
      </a>
    `;
    const cells = ["Mon July 7", "6:30 PM", "2105"];
    const result = parseHarelineRow(cells, HARE_SINGLE, dirHtml, SOURCE_URL);
    expect(result?.location).toBeNull();
    expect(result?.locationUrl).toBeUndefined();
  });

  it("preserves venue when start-sentence references a numbered street ('at 5th Ave')", () => {
    // atTime regex must not fire on "at 5th Ave" — the digit is a street number,
    // not a time marker. Without this fix, "the lot at 5th Ave" would truncate
    // to "the lot" (Gemini code-review fix).
    const dirHtml = `
      <h2>Test Trail</h2>
      We'll be starting from the parking lot at 5th Ave
      <a href="https://www.google.com/maps/place/foo">
        <font color="#cc0000">Go to 41.631488, -71.571204</font>
      </a>
    `;
    const cells = ["Mon July 14", "6:30 PM", "2106"];
    const result = parseHarelineRow(cells, HARE_SINGLE, dirHtml, SOURCE_URL);
    expect(result?.location).toBe("parking lot at 5th Ave");
  });

  it("normalizes H2 title with line breaks", () => {
    const cells = ["Mon March 23", "6:30 PM", "2091"];
    const result = parseHarelineRow(
      cells,
      HARE_SINGLE,
      DIRECTION_WITH_MAPS,
      SOURCE_URL,
    );

    // H2 has <br/> between two lines — should become single space
    expect(result?.title).toBe(
      "Sandy Point Beach Hash But it's the First Hash of Spring",
    );
  });

  it("extracts Google Maps URL as locationUrl", () => {
    const cells = ["Mon April 21", "6:30 PM", "2043"];
    const result = parseHarelineRow(
      cells,
      HARE_SINGLE,
      DIRECTION_WITH_MAPS,
      SOURCE_URL,
    );

    expect(result?.locationUrl).toContain(
      "google.com/maps/place/Bradford+Ave",
    );
  });

  it("handles event without Google Maps link", () => {
    // Pin date so forwardDate doesn't push "March 30" to next year
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 2, 25, 12)));
    try {
      const cells = ["Mon March 30", "6:30 PM", "2092"];
      const result = parseHarelineRow(
        cells,
        HARE_SINGLE,
        DIRECTION_NO_MAPS,
        SOURCE_URL,
      );

      expect(result).toMatchObject({
        date: "2026-03-30",
        runNumber: 2092,
        title: "This Hash will bring tears to your eyes",
      });
      expect(result?.locationUrl).toBeUndefined();
      expect(result?.location).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });

  it("emits the synthesized default title when no H2 (concrete, to overwrite a stale canonical, #2211)", () => {
    const cells = ["Mon April 6", "6:30 PM", "2093"];
    const result = parseHarelineRow(cells, HARE_SINGLE, "", SOURCE_URL);

    // Concrete "RIH3 Trail #N" — merge's rewriteStaleDefaultTitle normalizes the
    // kennelCode prefix to "Rhode Island H3 Trail #N" AND (unlike undefined)
    // overwrites a stale non-placeholder title already on the canonical.
    expect(result?.title).toBe("RIH3 Trail #2093");
  });

  it("emits the synthesized default title when no H2 and no run number (#2211)", () => {
    const cells = ["Mon April 6", "6:30 PM", ""];
    const result = parseHarelineRow(cells, HARE_SINGLE, "", SOURCE_URL);

    expect(result?.title).toBe("RIH3 Trail");
  });

  it("rejects a narrative-intro h2 that leads with the hare name, and captures only the venue+address (#2211)", () => {
    // Verbatim shape from live rih3.com Run #2103: the directions <h2> is a
    // multi-line narrative starting with the hare name, and the venue address
    // sits at the end of a prose sentence in the <p> body.
    const dirHtml = `
      <br/><p><strong></strong></p>
      <h2>Hym Wrng Gye is setting 2 trails for Rhode Island<br>
      The first will be a RISKY Hash on Sunday afternoon<br>
      And the second will be for the RIH3 on Monday at 6-tirdy</h2>
      <p>In his most efficient manner, he'll be starting from the same location for both trails. The Wamsutta Middel School, 300 Locust St, Attleboro, MA. I'm guessing if you want a shortcut to the beer stop, join the RISKY Hash.</p>
    `;
    const cells = ["Mon June 15", "6:30 PM", "2103"];
    const hareHtml = `<strong><span style="FONT-SIZE: large">Hym Wrng Gye</span></strong>`;
    const result = parseHarelineRow(cells, hareHtml, dirHtml, SOURCE_URL);

    expect(result?.hares).toBe("Hym Wrng Gye");
    // Concrete default overwrites the stale narrative on the canonical; merge
    // normalizes "RIH3 Trail #2103" → "Rhode Island H3 Trail #2103".
    expect(result?.title).toBe("RIH3 Trail #2103");
    // Location is the venue + address only — not the leading narrative sentence.
    expect(result?.location).toBe(
      "The Wamsutta Middel School, 300 Locust St, Attleboro, MA",
    );
  });

  it("keeps a title where the hare name is only a prefix of the first word (word-boundary guard, #2211)", () => {
    // Hare "John" must NOT suppress the real title "Johnathan's Big Trail" —
    // the rejection only fires on a true leading name, not a prefix match.
    const dirHtml = `<h2>Johnathan's Big Trail</h2>`;
    const hareHtml = `<strong><span style="FONT-SIZE: large">John</span></strong>`;
    const result = parseHarelineRow(["Mon June 15", "6:30 PM", "2110"], hareHtml, dirHtml, SOURCE_URL);
    expect(result?.title).toBe("Johnathan's Big Trail");
  });

  it("strips day-of-week prefix from time", () => {
    const cells = ["Mon March 23", "Mon 6:30 PM", "2091"];
    const result = parseHarelineRow(cells, HARE_SINGLE, "", SOURCE_URL);

    expect(result?.startTime).toBe("18:30");
  });

  it("defaults to 18:30 for unparseable time", () => {
    const cells = ["Mon March 23", "NOON'ish", "2091"];
    const result = parseHarelineRow(cells, HARE_SINGLE, "", SOURCE_URL);

    expect(result?.startTime).toBe("18:30");
  });

  it("returns null for missing date", () => {
    const cells = ["", "6:30 PM", "2091"];
    expect(
      parseHarelineRow(cells, HARE_SINGLE, "", SOURCE_URL),
    ).toBeNull();
  });

  it("returns null for insufficient columns", () => {
    expect(parseHarelineRow(["Mon April 6"], "", "", SOURCE_URL)).toBeNull();
  });

  it("preserves Facebook link as text with URL in description", () => {
    const cells = ["Mon April 21", "6:30 PM", "2043"];
    const result = parseHarelineRow(
      cells,
      HARE_SINGLE,
      DIRECTION_WITH_MAPS,
      SOURCE_URL,
    );

    expect(result?.description).toContain("facebook.com/groups");
    expect(result?.description).toContain("See the RIH3 facebook Page");
    expect(result?.description).not.toContain("Song of the Week");
    expect(result?.description).toContain("monsoon slog");
  });

  it("strips song links from description", () => {
    const cells = ["Mon April 21", "6:30 PM", "2043"];
    const result = parseHarelineRow(
      cells,
      HARE_SINGLE,
      DIRECTION_WITH_MAPS,
      SOURCE_URL,
    );

    expect(result?.description).not.toContain("Santa Claus");
    expect(result?.description).not.toContain("Song of the Week");
  });

  it("strips entity-encoded anchor markup from description (#2141)", () => {
    const cells = ["Mon June 15", "6:30 PM", "2103"];
    const result = parseHarelineRow(
      cells,
      HARE_SINGLE,
      DIRECTION_ENCODED_MARKUP,
      SOURCE_URL,
    );

    // No raw tags / attributes leak through.
    expect(result?.description).not.toContain("<");
    expect(result?.description).not.toContain(">");
    expect(result?.description).not.toContain("href");
    expect(result?.description).not.toContain("/a ");
    // Visible link text is preserved (issue: "keep visible link text, drop the tag").
    expect(result?.description).toContain("singing Just Pat's tune");
    expect(result?.description).toContain("See the RIH3 facebook Page for updates");
    expect(result?.description).toContain("His song of the Week: Irian Jaya");
  });

  it("strips leading comma from description (Bug #3)", () => {
    const directionWithComma = `
<p>,</p>
<h2>This Hash will bring tears to your eyes</h2>
<br/><br/><br/>
Basket says, "Check out the Receding Hareline..."
<br/><br/>
<p><a href="https://www.facebook.com/groups/120140164667510">See the RIH3 facebook Page</a></p>
`;
    const cells = ["Mon March 30", "6:30 PM", "2092"];
    const result = parseHarelineRow(
      cells,
      HARE_SINGLE,
      directionWithComma,
      SOURCE_URL,
    );

    expect(result?.description).not.toMatch(/^[,\s]/);
    expect(result?.description).toContain("Basket says");
  });

  it("truncates long prose bleed from h2 to first segment (#816)", () => {
    // Real-world: h2 has the run name followed by <br/> and a long sentence
    // of prose. The joined text exceeds 80 chars, so we keep only the first
    // segment ("The 420 Hash") as the title.
    const dirHtml = `
      <h2><strong>The 420 Hash<br/>It's been a while since Cracker Jackoff and Blue Job Lips Laid Flour for the RIH3</strong></h2>
      <a href="https://www.google.com/maps/place/Quonset+Point">
        <font>Park Here for a smokin' good time</font>
      </a>
    `;
    const cells = ["Mon April 20", "6:30 PM", "2095"];
    const result = parseHarelineRow(cells, HARE_SINGLE, dirHtml, SOURCE_URL);
    expect(result?.title).toBe("The 420 Hash");
  });

  it("rejects lowercase location phrases (#816)", () => {
    // "Park Here for a smokin' good time" — "Park Here " prefix is stripped,
    // leaving "for a smokin' good time" which starts lowercase and is not a
    // real venue name.
    const dirHtml = `
      <h2>The 420 Hash</h2>
      <a href="https://www.google.com/maps/place/Quonset+Point">
        <font>Park Here for a smokin' good time</font>
      </a>
    `;
    const cells = ["Mon April 20", "6:30 PM", "2095"];
    const result = parseHarelineRow(cells, HARE_SINGLE, dirHtml, SOURCE_URL);
    expect(result?.location).toBeUndefined();
    expect(result?.locationUrl).toContain("google.com/maps");
  });

  it("preserves Title-Case venue names starting with 'On'/'In' (#824 review)", () => {
    // PROSE_LEAD_RE must be case-sensitive so Title-Case venues survive.
    const dirHtml = `
      <h2>Pub Run</h2>
      <a href="https://www.google.com/maps/place/On+Tap+Sports+Bar">
        <font>On Tap Sports Bar</font>
      </a>
    `;
    const cells = ["Mon April 20", "6:30 PM", "2096"];
    const result = parseHarelineRow(cells, HARE_SINGLE, dirHtml, SOURCE_URL);
    expect(result?.location).toBe("On Tap Sports Bar");
  });

  it("normalizes source newlines inside <h2> so formatting wraps don't fake segments (#824 review)", () => {
    // Source HTML has an actual CRLF inside the <h2> between tags — without
    // normalization, stripHtmlTags would treat it as a segment boundary and
    // truncate to "The 420".
    const dirHtml = `
      <h2><strong>The 420
Hash</strong></h2>
      <a href="https://www.google.com/maps/place/Quonset+Point">Quonset Point</a>
    `;
    const cells = ["Mon April 20", "6:30 PM", "2097"];
    const result = parseHarelineRow(cells, HARE_SINGLE, dirHtml, SOURCE_URL);
    expect(result?.title).toBe("The 420 Hash");
  });

  it("resolves same-day date to current year, not next year (Bug #1)", () => {
    // Simulate scrape running at 2:30 PM on March 23, 2026
    const midDayRef = new Date(2026, 2, 23, 14, 30, 0);
    const cells = ["Mon March 23", "6:30 PM", "2091"];
    const result = parseHarelineRow(
      cells,
      HARE_SINGLE,
      "",
      SOURCE_URL,
      midDayRef,
    );

    // Should still be 2026, NOT 2027
    expect(result?.date).toBe("2026-03-23");
  });

  it("resolves yesterday's date to current year, not next year", () => {
    // Simulate scrape running the next day (March 24 at 10:53 AM)
    const nextDayRef = new Date(2026, 2, 24, 10, 53, 0);
    const cells = ["Mon March 23", "6:30 PM", "2091"];
    const result = parseHarelineRow(
      cells,
      HARE_SINGLE,
      "",
      SOURCE_URL,
      nextDayRef,
    );

    // Should still be 2026, NOT 2027
    expect(result?.date).toBe("2026-03-23");
  });
});

describe("RIH3Adapter", () => {
  const adapter = new RIH3Adapter();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 0, 15, 12)));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("has correct type", () => {
    expect(adapter.type).toBe("HTML_SCRAPER");
  });

  it("parses the Nov-2026 layout: one <table> of <th> cells per run", async () => {
    vi.setSystemTime(new Date(Date.UTC(2026, 10, 5, 12)));
    // Trimmed from live rih3.com/hareline.html (2026-11-05).
    const html = `<html><body>
      <table><tr><th>Date:</th><th>Time:</th><th>Run</th><th>Hare:</th><th>Directions:</th></tr></table>
      <table><tr>
        <th valign="top" width="10%" align="left">Mon Nov 2</th>
        <th valign="top" width="10%" align="center">6:30 PM</th>
        <th valign="top" width="10%" align="center">2123</th>
        <th valign="top" width="20%" align="left"><strong><span style="FONT-SIZE: large">Just the Tip</span><br/><img border="0" src="Images/tip.jpg"/></strong></th>
        <th valign="top" width="50%" align="left"><h2>The Cold Winds of November Trail by Just the Tip</h2>Park at the Browning Pond lower lot on Arcadia Rd.</th>
      </tr></table>
      <table><tr>
        <th>Mon. Nov 9</th><th>6:30 PM</th><th>2124</th>
        <th><strong><span style="FONT-SIZE: large"> Rusty </span></strong></th>
        <th><h2>Another GREAT Rusty the F'n Clown Hash</h2></th>
      </tr></table>
    </body></html>`;
    mockFetchResponse(html);

    const result = await adapter.fetch(makeSource());

    expect(result.events.map((e) => [e.date, e.runNumber, e.hares])).toEqual([
      ["2026-11-02", 2123, "Just the Tip"],
      ["2026-11-09", 2124, "Rusty"],
    ]);
  });

  it("parses multiple rows from a hareline table", async () => {
    const html = `<html><body>
      <table border="5">
        <tbody>
          <tr>
            <td><span>Date:</span></td>
            <td><span>Time:</span></td>
            <td><span>Run</span></td>
            <td><span>Hare:</span></td>
            <td><span>Directions:</span></td>
          </tr>
          <tr>
            <td>Mon April 21</td>
            <td>6:30 PM</td>
            <td>2043</td>
            <td><strong><span style="FONT-SIZE: large">Rusty</span></strong>
                <br/><img src="Images/guinness.jpg"/></td>
            <td><h2>Spring Trail</h2>Meet at the park.
                <p><a href="https://www.facebook.com/groups/120140164667510">FB</a></p></td>
          </tr>
          <tr>
            <td>Mon. Aug 25</td>
            <td>6:30 PM</td>
            <td>2061</td>
            <td><strong><span style="FONT-SIZE: large">Hairy</span></strong>
                <br/><img src="Images/men6.gif"/><br/>
                and Luxury Box<br/><img src="Images/lb2.jpg"/></td>
            <td><h2>Summer Hash</h2>
                <a href="https://www.google.com/maps/place/Lincoln+RI" target="new">
                <font color="#cc0000">Park at John St</font></a></td>
          </tr>
        </tbody>
      </table>
      <table border="5"><tbody><tr><td>HARELINE DOGHOUSE</td></tr></tbody></table>
    </body></html>`;
    mockFetchResponse(html);

    const result = await adapter.fetch(makeSource());

    expect(result.events).toHaveLength(2);
    expect(result.events[0]).toMatchObject({
      date: "2026-04-21",
      kennelTags: ["rih3"],
      runNumber: 2043,
      hares: "Rusty",
      title: "Spring Trail",
      startTime: "18:30",
    });
    expect(result.events[1]).toMatchObject({
      date: "2026-08-25",
      runNumber: 2061,
      hares: "Hairy, Luxury Box",
      title: "Summer Hash",
      locationUrl: expect.stringContaining("google.com/maps"),
    });
  });

  it("skips commented-out rows", async () => {
    const html = `<html><body>
      <table border="5">
        <tbody>
          <tr><td>Date:</td><td>Time:</td><td>Run</td><td>Hare:</td><td>Directions:</td></tr>
          <!-- <tr><td>Sat Feb 8</td><td>NOON</td><td>2033</td><td>Old Hare</td><td>Old trail</td></tr> --->
          <tr>
            <td>Mon April 21</td><td>6:30 PM</td><td>2043</td>
            <td><strong>Rusty</strong></td>
            <td><h2>Active Trail</h2></td>
          </tr>
        </tbody>
      </table>
    </body></html>`;
    mockFetchResponse(html);

    const result = await adapter.fetch(makeSource());

    expect(result.events).toHaveLength(1);
    expect(result.events[0].runNumber).toBe(2043);
  });

  it("handles page with no events", async () => {
    const html = `<html><body><table border="5"><tbody>
      <tr><td>Date:</td><td>Time:</td><td>Run</td><td>Hare:</td><td>Directions:</td></tr>
    </tbody></table></body></html>`;
    mockFetchResponse(html);

    const result = await adapter.fetch(makeSource());

    expect(result.events).toHaveLength(0);
    expect(result.errors).toHaveLength(0);
  });

  it("returns fetch error on HTTP failure", async () => {
    mockedSafeFetch.mockResolvedValue({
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

  it("includes structureHash and diagnosticContext", async () => {
    const html = `<html><body>
      <table border="5"><tbody>
        <tr><td>Date:</td><td>Time:</td><td>Run</td><td>Hare:</td><td>Directions:</td></tr>
        <tr><td>Mon April 21</td><td>6:30 PM</td><td>2043</td>
            <td><strong>Rusty</strong></td><td><h2>Trail</h2></td></tr>
      </tbody></table>
    </body></html>`;
    mockFetchResponse(html);

    const result = await adapter.fetch(makeSource());

    expect(result.structureHash).toBe("mock-hash-rih3");
    expect(result.diagnosticContext).toHaveProperty("rowsFound");
    expect(result.diagnosticContext).toHaveProperty("eventsParsed");
    expect(result.diagnosticContext).toHaveProperty("fetchDurationMs");
  });

  it("ignores second table (Doghouse)", async () => {
    const html = `<html><body>
      <table border="5"><tbody>
        <tr><td>Date:</td><td>Time:</td><td>Run</td><td>Hare:</td><td>Directions:</td></tr>
        <tr><td>Mon April 21</td><td>6:30 PM</td><td>2043</td>
            <td><strong>Rusty</strong></td><td><h2>Trail</h2></td></tr>
      </tbody></table>
      <table border="5"><tbody>
        <tr><td colspan="3">HARELINE DOGHOUSE:</td></tr>
        <tr><td>&nbsp;</td><td>Wee Balls</td><td>Moved to Texas</td></tr>
      </tbody></table>
    </body></html>`;
    mockFetchResponse(html);

    const result = await adapter.fetch(makeSource());

    // Only 1 event from the first table, no doghouse entries
    expect(result.events).toHaveLength(1);
    expect(result.events[0].runNumber).toBe(2043);
  });
});
