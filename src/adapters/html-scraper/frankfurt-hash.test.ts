import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Source } from "@/generated/prisma/client";
import {
  enrichFrankfurtDetails,
  extractFrankfurtDescription,
  extractHaresFromText,
  isMisfiledFh3Run,
  parseJEMEvent,
  parseJEMEventList,
  stripHareSuffix,
  FrankfurtHashAdapter,
} from "./frankfurt-hash";
import * as cheerio from "cheerio";

// Mock safeFetch (used by fetchHTMLPage)
vi.mock("@/adapters/safe-fetch", () => ({
  safeFetch: vi.fn(),
}));

// Mock structure-hash
vi.mock("@/pipeline/structure-hash", () => ({
  generateStructureHash: vi.fn(() => "mock-hash-frankfurt"),
}));

const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

function makeSource(overrides?: Partial<Source>): Source {
  return {
    id: "src-frankfurt",
    name: "Frankfurt H3 Hareline",
    url: "https://frankfurt-hash.de/index.php/coming-runs/category/3:next-fh3-run",
    type: "HTML_SCRAPER",
    trustLevel: 8,
    scrapeFreq: "weekly",
    scrapeDays: 365,
    config: {
      archiveUrl: "https://frankfurt-hash.de/index.php/coming-runs/category/3?id=3&task=archive&filter_reset=1&limit=0",
      kennelPatterns: [
        ["SHITS|Shits", "SHITS"],
        ["^FM\\b|Full Moon|Frankfurt Full Moon", "FFMH3"],
        ["^DOM Run", "DOM"],
        ["Bike Hash|Bike Bash", "Bike Hash"],
      ],
      defaultKennelTag: "FH3",
    },
    isActive: true,
    lastScrapeAt: null,
    lastScrapeStatus: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    lastStructureHash: null,
    ...overrides,
  } as Source;
}

function _mockFetchResponse(html: string) {
  mockedSafeFetch.mockResolvedValue({
    ok: true,
    status: 200,
    statusText: "OK",
    text: () => Promise.resolve(html),
    headers: new Headers(),
  } as Response);
}

// ── Inline HTML fixtures ──

const UPCOMING_HTML = `<html><body>
<ul class="eventlist">
  <li class="jem-event jem-list-odd">
    <div class="jem-event-date">
      <time itemprop="startDate" content="2026-03-29T14:30"></time>
      <time itemprop="endDate" content="2026-03-29T20:00"></time>
    </div>
    <div class="jem-event-title"><h4><a href="/coming-runs/event/1234:fh3-run-2114">Frankfurt Hash House Harriers #2114</a></h4></div>
    <div class="jem-event-venue"><a href="/venues/123">Golfclub Rheinblick</a></div>
  </li>
  <li class="jem-event jem-list-even">
    <div class="jem-event-date">
      <time itemprop="startDate" content="2026-04-12T19:00"></time>
      <time itemprop="endDate" content="2026-04-12T23:00"></time>
    </div>
    <div class="jem-event-title"><h4><a href="/coming-runs/event/1235:fm-frankfurt-full-moon">FM Frankfurt Full Moon Hash</a></h4></div>
    <div class="jem-event-venue"><a href="/venues/456">Sachsenh&auml;user Warte</a></div>
  </li>
  <li class="jem-event jem-list-odd">
    <div class="jem-event-date">
      <time itemprop="startDate" content="2026-05-01T15:00"></time>
      <time itemprop="endDate" content="2026-05-01T20:00"></time>
    </div>
    <div class="jem-event-title"><h4><a href="/coming-runs/event/1236:shits-run">SHITS Special Run</a></h4></div>
    <div class="jem-event-venue"><a href="/venues/789">Alte Oper</a></div>
  </li>
  <li class="jem-event jem-list-even">
    <div class="jem-event-date">
      <time itemprop="startDate" content="2026-06-15T16:00"></time>
      <time itemprop="endDate" content="2026-06-15T21:00"></time>
    </div>
    <div class="jem-event-title"><h4><a href="/coming-runs/event/1237:dom-run-42">DOM Run #42</a></h4></div>
    <div class="jem-event-venue"><a href="/venues/321">R&ouml;merberg</a></div>
  </li>
  <li class="jem-event jem-list-odd">
    <div class="jem-event-date">
      <time itemprop="startDate" content="2026-07-04T14:00"></time>
      <time itemprop="endDate" content="2026-07-04T19:00"></time>
    </div>
    <div class="jem-event-title"><h4><a href="/coming-runs/event/1238:bike-hash-5">Bike Hash Along the Main</a></h4></div>
    <div class="jem-event-venue"><a href="/venues/654">Eiserner Steg</a></div>
  </li>
</ul>
</body></html>`;

const ARCHIVE_HTML = `<html><body>
<ul class="eventlist">
  <li class="jem-event jem-list-odd">
    <div class="jem-event-date">
      <time itemprop="startDate" content="2008-07-12T16:00"></time>
      <time itemprop="endDate" content="2008-07-12T20:00"></time>
    </div>
    <div class="jem-event-title"><h4><a href="/coming-runs/event/1:fh3-run-1">Frankfurt Hash House Harriers Run 1</a></h4></div>
    <div class="jem-event-venue"><a href="/venues/1">Palmengarten</a></div>
  </li>
  <li class="jem-event jem-list-even">
    <div class="jem-event-date">
      <time itemprop="startDate" content="2026-03-29T14:30"></time>
      <time itemprop="endDate" content="2026-03-29T20:00"></time>
    </div>
    <div class="jem-event-title"><h4><a href="/coming-runs/event/1234:fh3-run-2114">Frankfurt Hash House Harriers #2114</a></h4></div>
    <div class="jem-event-venue"><a href="/venues/123">Golfclub Rheinblick</a></div>
  </li>
  <li class="jem-event jem-list-odd">
    <div class="jem-event-date">
      <time itemprop="startDate" content="2024-11-15T18:30"></time>
      <time itemprop="endDate" content="2024-11-15T23:00"></time>
    </div>
    <div class="jem-event-title"><h4><a href="/coming-runs/event/999:bike-bash-2">Bike Bash Frankfurt #2</a></h4></div>
    <div class="jem-event-venue"><a href="/venues/555">Mainufer</a></div>
  </li>
</ul>
</body></html>`;

// ── stripHareSuffix tests ──

describe("stripHareSuffix (#961)", () => {
  it("strips trailing ' Hare: <name>' from FH3-style titles", () => {
    // Live FH3 list-page title (2026-04-25) — hare name appended after run #
    expect(stripHareSuffix("FH3 Run #2119 Hare: Whore Durve")).toBe("FH3 Run #2119");
  });

  it("strips trailing ' Hares: <names>' (plural)", () => {
    expect(stripHareSuffix("FH3 Run #2120 Hares: Foo, Bar")).toBe("FH3 Run #2120");
  });

  it("is case-insensitive on the Hare(s) keyword", () => {
    expect(stripHareSuffix("FH3 Run #2121 hare: alice")).toBe("FH3 Run #2121");
    expect(stripHareSuffix("FH3 Run #2122 HARES: bob")).toBe("FH3 Run #2122");
  });

  it("passes through titles with no Hare suffix unchanged", () => {
    expect(stripHareSuffix("Frankfurt Hash House Harriers #2114")).toBe("Frankfurt Hash House Harriers #2114");
    expect(stripHareSuffix("FM Run 500 Full Moon Edition")).toBe("FM Run 500 Full Moon Edition");
  });

  it("returns the original title when stripping would empty it (defensive)", () => {
    // A malformed title that's *only* "Hare: X" should not collapse to "" —
    // RawEventData.title is required to be present for the merge to succeed.
    expect(stripHareSuffix("Hare: Solo")).toBe("Hare: Solo");
  });

  it("does not strip 'Hare' when not preceded by whitespace (no-op safety)", () => {
    // "FH3-Hare: X" (no whitespace before Hare) should not match. Catches
    // accidental over-eager regexes if someone tightens the pattern later.
    expect(stripHareSuffix("FH3-Hare: X")).toBe("FH3-Hare: X");
  });

  it("strips trailing ' Hare - <name>' (dash separator, archive form)", () => {
    // Live FH3 archive title (e.g. "FH3 Run #1639: Hare - Wankula") — the
    // run-# colon is left intact, only the trailing "Hare - …" is removed.
    expect(stripHareSuffix("FH3 Run #1639: Hare - Wankula")).toBe("FH3 Run #1639:");
    expect(stripHareSuffix("FH3 Run #1636: Hare - The Blacks")).toBe("FH3 Run #1636:");
  });

  it("does NOT clobber themed titles where 'Hares' appears mid-string (PR #1236 review)", () => {
    // The bare-label strip must be anchored at end-of-string so a mid-title
    // "Hares" token (e.g. "Hares vs Hounds") survives unchanged.
    expect(stripHareSuffix("Hares vs Hounds #2120")).toBe("Hares vs Hounds #2120");
    expect(stripHareSuffix("FH3 Hare Raising Hell #2121")).toBe(
      "FH3 Hare Raising Hell #2121",
    );
  });

  it("strips trailing 'Hares:' (no name) so empty announcements don't ship the dangling label (#1228)", () => {
    expect(stripHareSuffix("FH3 Run #2114 Hares:")).toBe("FH3 Run #2114");
    expect(stripHareSuffix("FH3 Run #2114 Hare:")).toBe("FH3 Run #2114");
    // With trailing whitespace.
    expect(stripHareSuffix("FH3 Run #2115 Hares: ")).toBe("FH3 Run #2115");
    // With dash separator + nothing after.
    expect(stripHareSuffix("FH3 Run #2116 Hare -")).toBe("FH3 Run #2116");
    // Bare 'Hares' word (no separator) at end.
    expect(stripHareSuffix("FH3 Run #2117 Hares")).toBe("FH3 Run #2117");
  });
});

describe("extractHaresFromText nav-menu denylist (#1228)", () => {
  it("returns undefined when the captured value is a generic nav word", () => {
    // Simulates a flattened detail-page HTML where the Hares anchor is
    // followed by a sibling 'Home' menu link in the same line.
    const html = `<div class="menu"><a href="/hares">Hares</a> | <a href="/home">Home</a></div>`;
    expect(extractHaresFromText(html)).toBeUndefined();
  });

  it("rejects 'About', 'Calendar', and similar nav words", () => {
    expect(extractHaresFromText("Hares: About")).toBeUndefined();
    expect(extractHaresFromText("Hares: Calendar")).toBeUndefined();
    expect(extractHaresFromText("Hare: Login")).toBeUndefined();
  });

  it("still returns real hare names that share characters with nav words", () => {
    // "About Time" is a plausible hash name — only exact matches are
    // suppressed, not substrings.
    expect(extractHaresFromText("Hares: About Time")).toBe("About Time");
    // Sanity: regular hare name unaffected.
    expect(extractHaresFromText("Hares: Whore Durve")).toBe("Whore Durve");
  });
});

// ── parseJEMEvent tests ──

describe("parseJEMEvent", () => {
  const compiled: [RegExp, string][] = [
    [/SHITS|Shits/i, "SHITS"],
    [/(?:^FM\b)|Full Moon|Frankfurt Full Moon/i, "FFMH3"],
    [/^DOM Run/i, "DOM"],
    [/Bike Hash|Bike Bash/i, "Bike Hash"],
  ];
  const defaultTag = "FH3";
  const baseUrl = "https://frankfurt-hash.de";

  it("parses a standard FH3 event with date, time, title, venue, run number", () => {
    const html = `<li class="jem-event jem-list-odd">
      <div class="jem-event-date">
        <time itemprop="startDate" content="2026-03-29T14:30"></time>
      </div>
      <div class="jem-event-title"><h4><a href="/coming-runs/event/1234:fh3-run-2114">Frankfurt Hash House Harriers #2114</a></h4></div>
      <div class="jem-event-venue"><a href="/venues/123">Golfclub Rheinblick</a></div>
    </li>`;
    const $ = cheerio.load(html);
    const $li = $("li.jem-event").first();

    const event = parseJEMEvent($li, $, compiled, defaultTag, baseUrl);

    expect(event).not.toBeNull();
    expect(event!.date).toBe("2026-03-29");
    expect(event!.startTime).toBe("14:30");
    expect(event!.title).toBe("Frankfurt Hash House Harriers #2114");
    expect(event!.location).toBe("Golfclub Rheinblick");
    expect(event!.runNumber).toBe(2114);
    expect(event!.kennelTags[0]).toBe("FH3"); // default, no pattern match
    expect(event!.sourceUrl).toBe("https://frankfurt-hash.de/coming-runs/event/1234:fh3-run-2114");
  });

  it("extracts hares from inline 'Hares: …' text in the <li> (#466)", () => {
    const html = `<li class="jem-event">
      <div class="jem-event-date">
        <time itemprop="startDate" content="2026-04-06T14:30"></time>
      </div>
      <div class="jem-event-title"><h4><a href="/event/1310:fh3-2116">Frankfurt Hash # 2116 — Easter Monday</a></h4></div>
      <div class="jem-event-venue"><a href="/venues/9">Some Venue</a></div>
      <div class="jem-event-description">Hares: DOMs. Meet at the venue.</div>
    </li>`;
    const $ = cheerio.load(html);
    const $li = $("li.jem-event").first();
    const event = parseJEMEvent($li, $, compiled, defaultTag, baseUrl);
    expect(event!.hares).toBe("DOMs");
  });

  it("stops hare extraction at block-level paragraph boundaries (#550)", () => {
    // FFMH3 Run #16 (Frankfurt Full Moon Hash) had `<h3>HARE: Cummical Nerd</h3>`
    // followed by a separate `<p>Not exactely full moon… celebrate Cummical
    // Nerd's birthday!</p>`. Cheerio's .text() flattened both into one line, and
    // the old regex (which only stopped at `.`, `|`, or `by`) captured the
    // description as part of the hare name. Passing the raw HTML preserves the
    // block-level boundary as a newline, which the regex's `\n` stop respects.
    const html = `<li class="jem-event">
      <div class="jem-event-date">
        <time itemprop="startDate" content="2026-04-10T19:00"></time>
      </div>
      <div class="jem-event-title"><h4><a href="/event/1312:frankfurt-full-moon-hash-re-reloaded-16">FFMH3 Run #16</a></h4></div>
      <div class="jem-event-venue"><a href="/venues/11">Venue</a></div>
      <div class="jem-event-description">
        <h3>HARE: Cummical Nerd</h3>
        <p>Not exactely full moon but we will still celebrate Cummical Nerd's birthday!</p>
      </div>
    </li>`;
    const $ = cheerio.load(html);
    const $li = $("li.jem-event").first();
    const event = parseJEMEvent($li, $, compiled, defaultTag, baseUrl);
    expect(event!.hares).toBe("Cummical Nerd");
  });

  it("returns hares=undefined when no Hares: line is present", () => {
    const html = `<li class="jem-event">
      <div class="jem-event-date">
        <time itemprop="startDate" content="2026-04-06T14:30"></time>
      </div>
      <div class="jem-event-title"><h4><a href="/event/1311">FH3 Run</a></h4></div>
      <div class="jem-event-venue"><a href="/venues/10">Venue</a></div>
    </li>`;
    const $ = cheerio.load(html);
    const $li = $("li.jem-event").first();
    const event = parseJEMEvent($li, $, compiled, defaultTag, baseUrl);
    expect(event!.hares).toBeUndefined();
  });

  it("matches FFMH3 pattern for Full Moon events", () => {
    const html = `<li class="jem-event">
      <div class="jem-event-date">
        <time itemprop="startDate" content="2026-04-12T19:00"></time>
      </div>
      <div class="jem-event-title"><h4><a href="/event/1235">FM Frankfurt Full Moon Hash</a></h4></div>
      <div class="jem-event-venue"><a href="/venues/456">Sachsenh\u00e4user Warte</a></div>
    </li>`;
    const $ = cheerio.load(html);
    const $li = $("li.jem-event").first();

    const event = parseJEMEvent($li, $, compiled, defaultTag, baseUrl);

    expect(event).not.toBeNull();
    expect(event!.kennelTags[0]).toBe("FFMH3");
    expect(event!.startTime).toBe("19:00");
  });

  it("matches SHITS pattern", () => {
    const html = `<li class="jem-event">
      <div class="jem-event-date">
        <time itemprop="startDate" content="2026-05-01T15:00"></time>
      </div>
      <div class="jem-event-title"><h4><a href="/event/1236">SHITS Special Run</a></h4></div>
      <div class="jem-event-venue"><a href="/venues/789">Alte Oper</a></div>
    </li>`;
    const $ = cheerio.load(html);
    const $li = $("li.jem-event").first();

    const event = parseJEMEvent($li, $, compiled, defaultTag, baseUrl);

    expect(event).not.toBeNull();
    expect(event!.kennelTags[0]).toBe("SHITS");
  });

  it("matches DOM pattern for DOM Run events", () => {
    const html = `<li class="jem-event">
      <div class="jem-event-date">
        <time itemprop="startDate" content="2026-06-15T16:00"></time>
      </div>
      <div class="jem-event-title"><h4><a href="/event/1237">DOM Run #42</a></h4></div>
      <div class="jem-event-venue"><a href="/venues/321">R\u00f6merberg</a></div>
    </li>`;
    const $ = cheerio.load(html);
    const $li = $("li.jem-event").first();

    const event = parseJEMEvent($li, $, compiled, defaultTag, baseUrl);

    expect(event).not.toBeNull();
    expect(event!.kennelTags[0]).toBe("DOM");
    expect(event!.runNumber).toBe(42);
  });

  it("matches Bike Hash pattern", () => {
    const html = `<li class="jem-event">
      <div class="jem-event-date">
        <time itemprop="startDate" content="2026-07-04T14:00"></time>
      </div>
      <div class="jem-event-title"><h4><a href="/event/1238">Bike Hash Along the Main</a></h4></div>
      <div class="jem-event-venue"><a href="/venues/654">Eiserner Steg</a></div>
    </li>`;
    const $ = cheerio.load(html);
    const $li = $("li.jem-event").first();

    const event = parseJEMEvent($li, $, compiled, defaultTag, baseUrl);

    expect(event).not.toBeNull();
    expect(event!.kennelTags[0]).toBe("Bike Hash");
  });

  it("extracts 'Run NNN' style run numbers", () => {
    const html = `<li class="jem-event">
      <div class="jem-event-date">
        <time itemprop="startDate" content="2008-07-12T16:00"></time>
      </div>
      <div class="jem-event-title"><h4><a href="/event/1">Frankfurt Hash House Harriers Run 1</a></h4></div>
      <div class="jem-event-venue"><a href="/venues/1">Palmengarten</a></div>
    </li>`;
    const $ = cheerio.load(html);
    const $li = $("li.jem-event").first();

    const event = parseJEMEvent($li, $, compiled, defaultTag, baseUrl);

    expect(event).not.toBeNull();
    expect(event!.runNumber).toBe(1);
  });

  it("returns null when startDate is missing", () => {
    const html = `<li class="jem-event">
      <div class="jem-event-date"></div>
      <div class="jem-event-title"><h4><a href="/event/1">Some Run</a></h4></div>
    </li>`;
    const $ = cheerio.load(html);
    const $li = $("li.jem-event").first();

    const event = parseJEMEvent($li, $, compiled, defaultTag, baseUrl);
    expect(event).toBeNull();
  });

  it("returns null when title is empty", () => {
    const html = `<li class="jem-event">
      <div class="jem-event-date">
        <time itemprop="startDate" content="2026-03-29T14:30"></time>
      </div>
      <div class="jem-event-title"><h4><a href="/event/1"></a></h4></div>
    </li>`;
    const $ = cheerio.load(html);
    const $li = $("li.jem-event").first();

    const event = parseJEMEvent($li, $, compiled, defaultTag, baseUrl);
    expect(event).toBeNull();
  });

  it("handles missing venue gracefully", () => {
    const html = `<li class="jem-event">
      <div class="jem-event-date">
        <time itemprop="startDate" content="2026-03-29T14:30"></time>
      </div>
      <div class="jem-event-title"><h4><a href="/event/1">FH3 Run #500</a></h4></div>
    </li>`;
    const $ = cheerio.load(html);
    const $li = $("li.jem-event").first();

    const event = parseJEMEvent($li, $, compiled, defaultTag, baseUrl);

    expect(event).not.toBeNull();
    expect(event!.location).toBeUndefined();
  });

  it("handles date-only ISO (no time part)", () => {
    const html = `<li class="jem-event">
      <div class="jem-event-date">
        <time itemprop="startDate" content="2026-03-29"></time>
      </div>
      <div class="jem-event-title"><h4><a href="/event/1">FH3 Run</a></h4></div>
    </li>`;
    const $ = cheerio.load(html);
    const $li = $("li.jem-event").first();

    const event = parseJEMEvent($li, $, compiled, defaultTag, baseUrl);

    expect(event).not.toBeNull();
    expect(event!.date).toBe("2026-03-29");
    expect(event!.startTime).toBeUndefined();
  });

  it("strips ' Hare: <name>' suffix from title and still extracts hares from the same <li> (#961)", () => {
    // Live-page-shaped HTML for FH3 Run #2119: title text contains the hare
    // name appended after the run number. extractHaresFromText() picks up the
    // "Hare:" pattern from the same <li> HTML, so stripping the title doesn't
    // lose the hare.
    const html = `<li class="jem-event">
      <time itemprop="startDate" content="2026-04-26T14:30"></time>
      <div class="jem-event-title">
        <h4 title="Title: FH3 Run #2119 Hare: Whore Durve">
          <a href="/index.php/coming-runs/event/1315:fh3-run-2119-hare-whore-durve">FH3 Run #2119 Hare: Whore Durve</a>
        </h4>
      </div>
      <div class="jem-event-venue"><a href="/venues/123">Flörsheim Bahnhof</a></div>
    </li>`;
    const $ = cheerio.load(html);
    const $li = $("li.jem-event").first();

    const event = parseJEMEvent($li, $, compiled, defaultTag, baseUrl);

    expect(event).not.toBeNull();
    expect(event!.title).toBe("FH3 Run #2119");
    expect(event!.runNumber).toBe(2119);
    expect(event!.hares).toBe("Whore Durve");
    expect(event!.kennelTags[0]).toBe("FH3");
  });

  it("strips ' Hare - <name>' suffix and extracts hares (archive dash form, #961)", () => {
    // Live FH3 archive entry: "FH3 Run #1639: Hare - Wankula" — both
    // stripHareSuffix and extractHaresFromText must accept the dash form,
    // otherwise the title strips but the hare is lost.
    const html = `<li class="jem-event">
      <time itemprop="startDate" content="2018-06-15T19:00"></time>
      <div class="jem-event-title">
        <h4 title="Title: FH3 Run #1639: Hare - Wankula">
          <a href="/index.php/coming-runs/event/695:Hare%20-%20Wankula">FH3 Run #1639: Hare - Wankula</a>
        </h4>
      </div>
      <div class="jem-event-venue"><a href="/venues/1">Frankfurt</a></div>
    </li>`;
    const $ = cheerio.load(html);
    const $li = $("li.jem-event").first();

    const event = parseJEMEvent($li, $, compiled, defaultTag, baseUrl);

    expect(event).not.toBeNull();
    expect(event!.title).toBe("FH3 Run #1639:");
    expect(event!.runNumber).toBe(1639);
    expect(event!.hares).toBe("Wankula");
  });
});

// ── parseJEMEventList tests ──

describe("parseJEMEventList", () => {
  const compiled: [RegExp, string][] = [
    [/SHITS|Shits/i, "SHITS"],
    [/(?:^FM\b)|Full Moon|Frankfurt Full Moon/i, "FFMH3"],
    [/^DOM Run/i, "DOM"],
    [/Bike Hash|Bike Bash/i, "Bike Hash"],
  ];

  it("parses multiple events from a full page", () => {
    const events = parseJEMEventList(UPCOMING_HTML, compiled, "FH3", "https://frankfurt-hash.de");

    expect(events).toHaveLength(5);
    expect(events[0].kennelTags[0]).toBe("FH3");
    expect(events[1].kennelTags[0]).toBe("FFMH3");
    expect(events[2].kennelTags[0]).toBe("SHITS");
    expect(events[3].kennelTags[0]).toBe("DOM");
    expect(events[4].kennelTags[0]).toBe("Bike Hash");
  });

  it("extracts venues correctly including HTML entities", () => {
    const events = parseJEMEventList(UPCOMING_HTML, compiled, "FH3", "https://frankfurt-hash.de");

    expect(events[0].location).toBe("Golfclub Rheinblick");
    expect(events[1].location).toBe("Sachsenhäuser Warte");
    expect(events[3].location).toBe("Römerberg");
  });

  it("returns empty array for HTML with no events", () => {
    const events = parseJEMEventList("<html><body>No events</body></html>", compiled, "FH3", "https://frankfurt-hash.de");
    expect(events).toHaveLength(0);
  });
});

// ── FrankfurtHashAdapter integration tests ──

describe("FrankfurtHashAdapter", () => {
  beforeEach(() => {
    mockedSafeFetch.mockReset();
  });

  it("fetches upcoming + archive, deduplicates, and filters by date window", async () => {
    const adapter = new FrankfurtHashAdapter();
    const source = makeSource();

    // First call = upcoming page, second call = archive page
    mockedSafeFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: "OK",
        text: () => Promise.resolve(UPCOMING_HTML),
        headers: new Headers(),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: "OK",
        text: () => Promise.resolve(ARCHIVE_HTML),
        headers: new Headers(),
      } as Response);

    const result = await adapter.fetch(source, { days: 365 });

    expect(result.errors).toHaveLength(0);
    expect(result.structureHash).toBe("mock-hash-frankfurt");

    // Upcoming has 5, archive has 3 but one is a dup of upcoming (#2114)
    // After dedup: 5 + 2 = 7 total (before date window filtering)
    // The 2008 event and 2024 event are outside the ±365 day window from today
    const ctx = result.diagnosticContext as Record<string, unknown>;
    expect(ctx.upcomingEventsParsed).toBe(5);
    expect(ctx.archiveEventsParsed).toBe(3);
    expect(ctx.archiveDeduped).toBe(1); // The #2114 duplicate was removed
  });

  it("handles fetch errors gracefully", async () => {
    const adapter = new FrankfurtHashAdapter();
    const source = makeSource();

    mockedSafeFetch.mockRejectedValue(new Error("Network error"));

    const result = await adapter.fetch(source, { days: 90 });

    expect(result.events).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("throws on missing config", async () => {
    const adapter = new FrankfurtHashAdapter();
    const source = makeSource({ config: null });

    await expect(adapter.fetch(source)).rejects.toThrow("source.config is null");
  });

  it("throws on missing kennelPatterns", async () => {
    const adapter = new FrankfurtHashAdapter();
    const source = makeSource({ config: { defaultKennelTag: "FH3", archiveUrl: "https://example.com" } });

    await expect(adapter.fetch(source)).rejects.toThrow("kennelPatterns");
  });
});

// ── Detail-page description + hash cash (#3314) ──

// Live #2153 detail page (2026-12-10), Description block only.
const DETAIL_2153 = `<html><body><main>
<h2 class="description">Description</h2>
<div class="description event_desc" itemprop="description">
<h3>The reviving hangover trail.</h3>
<p>Bridges might be involved, maybe even crossed.🌉</p>
<h4>12:00 noon</h4>
<p>Location: <a href="https://maps.app.goo.gl/DtaChoLebBjLrbZc8">https://maps.app.goo.gl/DtaChoLebBjLrbZc8</a></p>
<p>Main Plaza Suite Tower, Walther-von-Cronberg Platz, 60594 Frankfurt am Main (S-Bahn Lokalbahnhof)</p>
<p>Hashcash: €5,- 💰</p>
<p>Hare: Hanseatic Sl#t&nbsp;</p>
<p>Hash Cash: pays for beer / drinks &amp; snacks.</p>
<div></div>
</div>
<h2 class="jem-location">Venue - Walther-von-Cronberg-Platz</h2>
</main></body></html>`;

describe("extractFrankfurtDescription (#3314)", () => {
  it("reads the Description block and the hash cash", () => {
    const { description, cost } = extractFrankfurtDescription(DETAIL_2153);
    expect(description?.split("\n")).toEqual([
      "The reviving hangover trail.",
      "Bridges might be involved, maybe even crossed.🌉",
      "12:00 noon",
      "Location: https://maps.app.goo.gl/DtaChoLebBjLrbZc8",
      "Main Plaza Suite Tower, Walther-von-Cronberg Platz, 60594 Frankfurt am Main (S-Bahn Lokalbahnhof)",
      "Hashcash: €5,- 💰",
      "Hare: Hanseatic Sl#t",
    ]);
    expect(cost).toBe("€5,-");
  });

  it("reads 'Hash Cash: €5,-' with a space", () => {
    const html = DETAIL_2153.replace("Hashcash: €5,-", "Hash Cash: € 5,-");
    expect(extractFrankfurtDescription(html).cost).toBe("€5,-");
  });

  it("leaves both undefined without a Description block", () => {
    expect(extractFrankfurtDescription("<main><h3>Hares: DOMs</h3></main>")).toEqual({});
  });
});

describe("enrichFrankfurtDetails (#3314)", () => {
  beforeEach(() => mockedSafeFetch.mockReset());

  it("adds description and hash cash even when the list already had hares", async () => {
    mockedSafeFetch.mockResolvedValue({ ok: true, status: 200, text: () => Promise.resolve(DETAIL_2153) } as Response);
    const event = { date: "2026-12-06", kennelTags: ["fh3"], hares: "Made 2 Cum", sourceUrl: "https://frankfurt-hash.de/x" };
    const result = await enrichFrankfurtDetails([event]);
    expect(result).toEqual({ enriched: 1, errors: [] });
    expect(event).toMatchObject({ hares: "Made 2 Cum", cost: "€5,-" });
    expect((event as { description?: string }).description).toMatch(/^The reviving hangover trail\./);
  });
});

describe("extractFrankfurtDescription — template lines", () => {
  it("drops 'Hares: tba' and the hash-cash footer, leaving nothing", () => {
    const html = `<div itemprop="description"><p>Hares: tba</p><p>Hash Cash: pays for beer / drinks &amp; snacks.</p></div>`;
    expect(extractFrankfurtDescription(html)).toEqual({ description: undefined, cost: undefined });
  });
});

// ── Upcoming page that lists nothing (#3134) ──
// The archive rows keep the scrape non-empty, so an upcoming page that stopped
// parsing has to be reported or nothing notices.

describe("FrankfurtHashAdapter — upcoming page it can't fully read", () => {
  // JEM's own empty list, as the FFMH3 category showed it from March to May 2026.
  const NO_EVENTS = `<ul class="eventlist"><li class="jem-event">Currently, no events are available.</li></ul>`;

  async function scrape(upcomingHtml: string, archiveHtml = ARCHIVE_HTML) {
    const source = makeSource();
    mockedSafeFetch.mockReset();
    mockedSafeFetch.mockImplementation(async (url) => {
      const isArchive = String(url).includes("task=archive");
      const isUpcoming = url === source.url;
      const html = isArchive ? archiveHtml : isUpcoming ? upcomingHtml : "<main></main>";
      return new Response(html) as never;
    });
    return new FrankfurtHashAdapter().fetch(source, { days: 36500 });
  }

  it("accepts JEM's own 'no events' row as an empty calendar", async () => {
    const result = await scrape(NO_EVENTS);
    expect(result.errors).toEqual([]);
    expect(result.errorDetails).toBeUndefined();
    expect(result.events).toHaveLength(3);
  });

  it("reports rows it can't read, and still returns the archive", async () => {
    const result = await scrape(UPCOMING_HTML.replaceAll('itemprop="startDate"', 'itemprop="start"'));
    expect(result.errors).toEqual([expect.stringContaining("Upcoming page")]);
    expect(result.errorDetails?.parse).toEqual([
      { row: 0, section: "upcoming", error: result.errors[0] },
    ]);
    expect(result.events).toHaveLength(3);
  });

  it.each([
    ["a page without JEM's event list", "<html><body><h1>Coming runs</h1></body></html>"],
    ["a single run without a link or microdata", `<ul><li class="jem-event">23.12.26, 19:00 h Frankfurt Full Moon Hash re-reloaded #25</li></ul>`],
    ["several rows without a link or microdata", `<ul><li class="jem-event">20.12.26 FH3 Run #2154</li><li class="jem-event">27.12.26 FH3 Run #2155</li></ul>`],
    ["several rows without a link, microdata or any digit", `<ul><li class="jem-event">Frankfurt Full Moon Hash</li><li class="jem-event">DOM Run</li></ul>`],
  ])("reports %s", async (_name, html) => {
    const result = await scrape(html);
    expect(result.errors).toEqual([expect.stringContaining("Upcoming page")]);
  });

  it("does not apply the check to the archive page", async () => {
    const result = await scrape(UPCOMING_HTML, "<html><body></body></html>");
    expect(result.errors).toEqual([]);
  });

  // One readable row used to be enough to pass, so reconcile could cancel the runs
  // behind the rows that were lost.
  describe("with only some rows readable", () => {
    /** UPCOMING_HTML's five runs, then one more row with this date cell. */
    const withRow = (dateCell: string) =>
      UPCOMING_HTML.replace(
        "</ul>",
        `<li class="jem-event jem-list-column jem-odd2">
          <div class="jem-event-date">${dateCell}</div>
          <div class="jem-event-title"><h4><a href="/coming-runs/event/1239:agm">FH3 AGM Run</a></h4></div>
        </li></ul>`,
      );

    it("reports the rows it can't read, and still returns the others", async () => {
      const html = UPCOMING_HTML
        .replace('content="2026-04-12T19:00"', 'content="12.04.2026"')
        .replace("DOM Run #42", "");
      const result = await scrape(html);
      expect(result.errors).toEqual([
        expect.stringContaining("Upcoming page: could not read 2 of its 5 event rows (row 2, row 4)"),
      ]);
      // Exactly these keys: a rawText would send it to AI recovery, which clears the error.
      expect(result.errorDetails?.parse).toEqual([
        { row: 0, section: "upcoming", error: result.errors[0] },
      ]);
      expect(result.diagnosticContext?.upcomingEventsParsed).toBe(3);
    });

    it("reports a row that shows a date but carries none the parser can read", async () => {
      const result = await scrape(withRow('<span class="jem_date-1">20.12.26</span>'));
      expect(result.errors).toEqual([expect.stringContaining("1 of its 6 event rows (row 6)")]);
      expect(result.diagnosticContext?.upcomingOpenDateRows).toBe(0);
    });

    // JEM lists events that have no date yet on a category page. Older versions put the
    // bare start time in startDate.
    it.each([
      ["no date", '<span class="jem_date-1">Open date</span>'],
      ["a start time but no date", '<span class="jem_date-1">Open date</span><span class="jem_time-1">, 19:00 h</span><meta itemprop="startDate" content="19:00" />'],
    ])("accepts an event with %s", async (_name, dateCell) => {
      const result = await scrape(withRow(dateCell));
      expect(result.errors).toEqual([]);
      expect(result.diagnosticContext).toMatchObject({ upcomingEventsParsed: 5, upcomingOpenDateRows: 1 });
    });

    it("accepts JEM's month headings, which share the row class", async () => {
      const heading = `<li class="jem-event jem-row jem-justify-center bg-body-secondary" itemscope="itemscope"><span class="row-month">March 2026</span></li>`;
      const result = await scrape(UPCOMING_HTML.replace('<ul class="eventlist">', `<ul class="eventlist">${heading}`));
      expect(result.errors).toEqual([]);
      expect(result.diagnosticContext?.upcomingEventsParsed).toBe(5);
    });
  });
});

describe("Frankfurt — December 2026 fixes", () => {
  const compiled: [RegExp, string][] = [[/Full Moon/i, "ffmh3"]];

  it("reads a same-day end time from the endDate (#3741)", () => {
    const [event] = parseJEMEventList(UPCOMING_HTML, compiled, "fh3", "https://frankfurt-hash.de");
    expect(event).toMatchObject({ date: "2026-03-29", startTime: "14:30", endTime: "20:00" });
  });

  it("leaves FH3 runs listed in the Full Moon category to the FH3 source (#3743)", () => {
    const html = `<ul>
      <li class="jem-event"><time itemprop="startDate" content="2026-09-20T14:30+02:00"></time>
        <div class="jem-event-title"><h4><a href="/e/1">Frankfurt Hash House Harriers #2140</a></h4></div></li>
      <li class="jem-event"><time itemprop="startDate" content="2026-09-26T19:00+02:00"></time>
        <div class="jem-event-title"><h4><a href="/e/2">Frankfurt Fullmoon Hash re-reloaded #22</a></h4></div></li>
    </ul>`;
    const events = parseJEMEventList(html, [], "ffmh3", "https://frankfurt-hash.de");
    expect(events.map((e) => e.title)).toEqual(["Frankfurt Fullmoon Hash re-reloaded #22"]);
    expect(isMisfiledFh3Run({ date: "2026-09-20", kennelTags: ["fh3"], title: "Frankfurt Hash House Harriers #2140" }, [])).toBe(false);
  });

  it("does not drop an FH3-titled Fullmoon run its patterns route elsewhere", () => {
    const compiled: [RegExp, string][] = [[/Full Moon/i, "ffmh3"]];
    const event = { date: "2026-12-23", kennelTags: ["ffmh3"], title: "Frankfurt Hash House Harriers #2141 Fullmoon" };
    expect(isMisfiledFh3Run(event, compiled)).toBe(false);
  });

  it("appends the venue's directions block to the description (#3745)", () => {
    // Trimmed from live event 1359 (2026-12-17).
    const html = `<div class="description event_desc" itemprop="description"><p>Hares: Icehole&nbsp;</p>
      <p>Icehole is laying a trail.</p><p>Hash Cash: pays for beer / drinks &amp; snacks.</p></div>
      <div class="venue_id104"><h2 class="location_desc">Description</h2>
      <div class="description location_desc" itemprop="description">
        <div>Exit of S-Bahn station Mühlberg towards Länderweg</div>
        <div>Map: <a href="https://maps.app.goo.gl/x">https://goo.gl/maps/TEQuQKsHyASXyyAb9</a></div></div></div>`;
    expect(extractFrankfurtDescription(html).description).toBe(
      "Hares: Icehole\nIcehole is laying a trail.\n\nDirections:\nExit of S-Bahn station Mühlberg towards Länderweg\nMap: https://goo.gl/maps/TEQuQKsHyASXyyAb9",
    );
  });
});

describe("Frankfurt — 'Fullmoon' titles (#3744)", () => {
  it("routes 'Fullmoon' written as one word to the Full Moon kennel", () => {
    const html = `<ul><li class="jem-event"><time itemprop="startDate" content="2025-04-12T19:00"></time>
      <div class="jem-event-title"><h4><a href="/e/4">Frankfurt Fullmoon Hash re-reloaded #4</a></h4></div></li></ul>`;
    const [event] = parseJEMEventList(html, [[/^FM |Full Moon|Frankfurt Full Moon/i, "ffmh3"]], "fh3", "https://frankfurt-hash.de");
    expect(event.kennelTags).toEqual(["ffmh3"]);
  });
});
