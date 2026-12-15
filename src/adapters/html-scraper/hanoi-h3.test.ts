import { describe, it, expect, beforeEach, vi } from "vitest";
import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";

vi.mock("../utils", async () => {
  const actual = await vi.importActual<typeof import("../utils")>("../utils");
  return { ...actual, fetchHTMLPage: vi.fn() };
});

import { fetchHTMLPage } from "../utils";
import { parseHanoiH3Page, HanoiH3Adapter, cleanHanoiLocation, parseClockTime } from "./hanoi-h3";

const SOURCE_URL = "https://hanoih3.com/";
const mockFetchHTMLPage = vi.mocked(fetchHTMLPage);

/**
 * Live-shaped fixture (captured 2026-06-22). Reproduces the real quirks:
 *  - a two-column layout where a stray "No. 1763" gallery caption lives in the
 *    SECOND column and must NOT shadow the real run heading,
 *  - hares published in a separate <p> well below the <h4> heading,
 *  - the first-pickup maps shortlink with the next run's "No." glued onto it.
 */
const FIXTURE_1820 = `<!DOCTYPE html><html><head><meta name="generator" content="WordPress.com" /></head><body>
<div class="wp-block-columns is-layout-flex">
<div class="wp-block-column is-layout-flow">
<h2 class="wp-block-heading"><br>Upcoming runs (the bus 🚐 leaves at 14.00 pm)Summer time schedule.</h2>
<h4 class="wp-block-heading">No.1820 on saturday, June,20th,2026 (A-B Run)<br>You will see special hidden part of the city, green area, rice fields, beautiful countryside.<br>📌 Location: Soc Son outside of Hanoi city.<br>🚶‍♂️ Walking : ~6km+<br>🏃 Running : ~8km+<br>📍First pick up: 08 Hai Bà Trưng Street, Hoàn Kiếm District. old quater. Hanoi<br>https://maps.app.goo.gl/FTavtwpc4hAoQTik7No.</h4>
<p class="wp-block-paragraph">** Second Pick up: 14:15 PM &#8211; 12 Đào Tấn Street, Ba Đình District<br>https://maps.app.goo.gl/LZJSZGKTpamgPodt8</p>
<p class="wp-block-paragraph">🍻 On On after : restaurant!<br>🐇 Hares: Faster Than Diarrhea and Finger In Van Dyke<br>&#8220;A drinking club with a running problem&#8221;.</p>
<p class="wp-block-paragraph">On On!👣</p>
</div>
<div class="wp-block-column is-layout-flow">
<div class="wp-block-jetpack-slideshow"><figure><figcaption class="wp-block-jetpack-slideshow_caption gallery-caption">No. 1763 Cold bia hoi run</figcaption></figure></div>
</div>
</div>
</body></html>`;

/** Prior-week capture (#1819): different comma format + a clean first-pickup URL. */
const FIXTURE_1819 = `<!DOCTYPE html><html><head></head><body>
<div class="wp-block-columns">
<div class="wp-block-column">
<h2 class="wp-block-heading">Upcoming runs (the bus 🚐 leaves at 14.00 pm)</h2>
<h4 class="wp-block-heading">No.1819 on saturday, June 13th, 2026 (A-B Run)<br>Beautiful trail near the lake.<br>📌 Location: Ba Vi National Park.<br>🚶‍♂️ Walking : ~5km+<br>🏃 Running : ~7km+<br>📍First pick up: 08 Hai Bà Trưng Street, Hoàn Kiếm District<br>https://maps.app.goo.gl/AbCdEfGhJkLmNpQr</h4>
<p class="wp-block-paragraph">🐇 Hares: Overfried Noodles and Co</p>
</div>
</div>
</body></html>`;


/**
 * Live-shaped fixture (captured 2026-11-05, run #1840). New quirks:
 *  - section heading is an <h3> "Run UpCuming" carrying the season pickup time,
 *  - an away-weekend agenda with "No. 1843 …: Main trail" lines sits ABOVE the
 *    real run block and must not be taken as the run heading,
 *  - the run heading has an emoji prefix and the run type on its own line,
 *  - a "…….. Ha Noi." location placeholder and a "First Pick-up: 13:30 PM sharp at :" line.
 */
const FIXTURE_1840 = `<!DOCTYPE html><html><head></head><body>
<div class="entry-content">
<h3 class="wp-block-heading">Run UpCuming  &#8220;Pay Attention&#8221; Bus Pick Up: 13.30pm Schedule (Winter time)</h3>
<p class="wp-block-paragraph">Away weekend in November 28th.2026 cum in soon.</p>
<p class="wp-block-paragraph">Who&#8217;s Cumming: Agenda:<br>No. 1843 Sat, 28, November 2026: Main trail Run/Walk, circle, drinks and Hash fingers food.<br>No. 1844 Sun, 29, November 2026: Breakfast, then hangover trail (run/walk) at 9.30 am.<br>Accommodation Provided:</p>
<p class="has-small-font-size wp-block-paragraph">🏃‍♂️🏃‍♀️No. 1840– Sat. November, 07th. 2026<br>(A-A run)<br>RU! On On &#8230;.hashing day 😎.<br>*** Hash logo: 👣🍻 !<br>📌 location: &#8230;&#8230;.. Ha Noi.<br>🚶‍♂️ Walking Trail: ~6km+<br>🏃 Running Trail: ~8km+<br>📍 First Pick-up: 13:30 PM sharp at : 8 Hai Bà Trưng Street, Hoàn Kiếm District<br><a href="https://maps.app.goo.gl/FTavtwpc4hAoQTik7">https://maps.app.goo.gl/FTavtwpc4hAoQTik7</a><br>*** Second Pick up: 13:45 PM &#8211; 12 Đào Tấn Street, Ba Đình District.</p>
<p class="has-small-font-size wp-block-paragraph"><br>📌 Cold Bia stop 🍻🍻<br>🐇 Hares: Finger In Van Dyke and Dr Creampie.</p>
</div>
</body></html>`;

describe("parseHanoiH3Page", () => {
  it("parses the current-run block (#1820), scoping past the stray gallery caption", () => {
    const { event, error } = parseHanoiH3Page(FIXTURE_1820, SOURCE_URL);
    expect(error).toBeUndefined();
    expect(event).not.toBeNull();
    // 1820, NOT the slideshow column's "No. 1763" caption → column scoping works.
    expect(event).toMatchObject({
      date: "2026-06-20",
      kennelTags: ["hanoi-h3"],
      runNumber: 1820,
      hares: "Faster Than Diarrhea and Finger In Van Dyke",
      location: "Soc Son outside of Hanoi city.",
      locationStreet: "08 Hai Bà Trưng Street, Hoàn Kiếm District. old quater. Hanoi",
      trailLengthText: "Walking ~6km+ / Running ~8km+",
      sourceUrl: SOURCE_URL,
    });
    // Run-type "(A-B Run)" is NOT a theme → title undefined (merge synthesizes "Hanoi H3 Trail #N").
    expect(event?.title).toBeUndefined();
    // Trail blurb → description.
    expect(event?.description).toContain("special hidden part of the city");
  });


  it("parses the Nov-2026 shape: skips the away-weekend agenda, emoji heading, own-line run type (#2466/#2614)", () => {
    const { event, error } = parseHanoiH3Page(FIXTURE_1840, SOURCE_URL);
    expect(error).toBeUndefined();
    expect(event).toMatchObject({
      date: "2026-11-07",
      runNumber: 1840,
      startTime: "13:30",
      hares: "Finger In Van Dyke and Dr Creampie.",
      locationStreet: "8 Hai Bà Trưng Street, Hoàn Kiếm District",
      locationUrl: "https://maps.app.goo.gl/FTavtwpc4hAoQTik7",
      trailLengthText: "Walking ~6km+ / Running ~8km+",
    });
    // "(A-A run)" is a run type, not a theme; "…….. Ha Noi." is a placeholder.
    expect(event?.title).toBeUndefined();
    // Placeholder venue → the first pickup stands in (#2788).
    expect(event?.location).toBe("8 Hai Bà Trưng Street, Hoàn Kiếm District");
    expect(event?.description).toContain("hashing day");
  });

  it.each([
    ["Yen Xuan, Ha Noi.", true],
    ["Thach That town outside of Hanoi city.", true],
    ["Banana island inside of Hanoi city.", true],
    // No place named: these would pin the city centre, so the pick-up stays the better pin.
    ["…… outside of Hanoi city.", undefined],
    ["……… town outside of Hanoi city.", undefined],
    ["…….. Ha Noi.", undefined],
    ["…….. Hà Nội.", undefined],
    ["…… outside Hanoi city.", undefined],
    ["…… village outside of Hà Nội.", undefined],
    ["…… Ha Noi, Vietnam", undefined],
    ["TBA", undefined],
    ["Outside of Hanoi city, Soc Son.", true],
  ])("says the pick-up is not the venue only when a place is named: %s", (location, expected) => {
    const html = FIXTURE_1840.replace("&#8230;&#8230;.. Ha Noi.", location);
    expect(html).toContain(`location: ${location}`);
    const { event } = parseHanoiH3Page(html, SOURCE_URL);
    expect(event?.pickupIsNotVenue).toBe(expected);
    // The pick-up is still listed either way.
    expect(event?.locationStreet).toBe("8 Hai Bà Trưng Street, Hoàn Kiếm District");
  });

  it("flags a pick-up street that has no map link", () => {
    const html = FIXTURE_1840
      .replace("&#8230;&#8230;.. Ha Noi.", "Yen Xuan, Ha Noi.")
      .replace(/<a href="https:\/\/maps[^>]*>[^<]*<\/a>/, "");
    const { event } = parseHanoiH3Page(html, SOURCE_URL);
    expect(event?.locationUrl).toBeUndefined();
    expect(event?.pickupIsNotVenue).toBe(true);
  });

  it("falls back to the section-header season time when the pickup line has no time (#2614)", () => {
    const { event } = parseHanoiH3Page(FIXTURE_1820, SOURCE_URL);
    expect(event?.startTime).toBe("14:00");
  });

  it("strips a leading ellipsis but keeps a real venue (#2466)", () => {
    expect(cleanHanoiLocation("…… outside of Hanoi city.")).toBe("outside of Hanoi city.");
    expect(cleanHanoiLocation("…….. Ha Noi.")).toBeUndefined();
    expect(cleanHanoiLocation("…….. Hà Nội.")).toBeUndefined();
    expect(cleanHanoiLocation("Soc Son outside of Hanoi city.")).toBe("Soc Son outside of Hanoi city.");
  });

  it("keeps the heading's run type when an own-line parenthetical follows", () => {
    const html = FIXTURE_1840.replace("2026<br>(A-A run)<br>", "2026 (Sue's Birthday Run)<br>(see map below)<br>");
    const { event } = parseHanoiH3Page(html, SOURCE_URL);
    expect(event?.title).toBe("Sue's Birthday Run");
  });

  it("strips a pickup time prefix without 'at' and never cuts a venue word starting with 'at'", () => {
    const html = FIXTURE_1840.replace("13:30 PM sharp at : 8 Hai Bà Trưng Street, Hoàn Kiếm District", "13:30 PM sharp: Atrium Tower, Hoàn Kiếm");
    const { event } = parseHanoiH3Page(html, SOURCE_URL);
    expect(event?.locationStreet).toBe("Atrium Tower, Hoàn Kiếm");
  });

  it("parses 12h and dotted clock times", () => {
    expect(parseClockTime("Bus Pick Up: 13.30pm")).toBe("13:30");
    expect(parseClockTime("the bus leaves at 2.00 pm")).toBe("14:00");
    expect(parseClockTime("First Pick-up: 13:30 PM sharp")).toBe("13:30");
    expect(parseClockTime("no time here")).toBeUndefined();
  });

  it("strips the glued next-run 'No.' artifact off the first-pickup maps shortlink", () => {
    const { event } = parseHanoiH3Page(FIXTURE_1820, SOURCE_URL);
    expect(event?.locationUrl).toBe("https://maps.app.goo.gl/FTavtwpc4hAoQTik7");
  });

  it("parses the prior-week shape (#1819) with comma variance + a clean URL", () => {
    const { event, error } = parseHanoiH3Page(FIXTURE_1819, SOURCE_URL);
    expect(error).toBeUndefined();
    expect(event).toMatchObject({
      date: "2026-06-13",
      runNumber: 1819,
      hares: "Overfried Noodles and Co",
      location: "Ba Vi National Park.",
      locationUrl: "https://maps.app.goo.gl/AbCdEfGhJkLmNpQr",
    });
    expect(event?.title).toBeUndefined();
  });

  it("treats a 'Hares Needed' placeholder as no hares", () => {
    const html = FIXTURE_1820.replace("Faster Than Diarrhea and Finger In Van Dyke", "Hares Needed");
    const { event } = parseHanoiH3Page(html, SOURCE_URL);
    expect(event?.hares).toBeUndefined();
  });

  it("keeps a real occasion/theme as the title", () => {
    const html = FIXTURE_1820.replace("(A-B Run)", "(Sue's Birthday Run)");
    const { event } = parseHanoiH3Page(html, SOURCE_URL);
    expect(event?.title).toBe("Sue's Birthday Run");
  });

  it("fails loud when the run heading is absent (markup drift)", () => {
    const html = "<html><body><div class=\"wp-block-column\"><h2>Upcoming runs</h2><p>No run this week</p></div></body></html>";
    const { event, error } = parseHanoiH3Page(html, SOURCE_URL);
    expect(event).toBeNull();
    expect(error).toMatch(/no .*run heading/i);
  });

  it("fails loud when the date token is unparseable (drift guard)", () => {
    const html = FIXTURE_1820.replace("saturday, June,20th,2026", "qqqq");
    const { event, error } = parseHanoiH3Page(html, SOURCE_URL);
    expect(event).toBeNull();
    expect(error).toMatch(/could not extract date/i);
  });
});

describe("HanoiH3Adapter", () => {
  beforeEach(() => mockFetchHTMLPage.mockReset());

  it("fetches and parses the live-shaped page into one event", async () => {
    mockFetchHTMLPage.mockResolvedValue({
      ok: true,
      html: FIXTURE_1820,
      $: cheerio.load(FIXTURE_1820),
      structureHash: "hash",
      fetchDurationMs: 1,
    });

    const result = await new HanoiH3Adapter().fetch({ url: SOURCE_URL } as Source);
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ runNumber: 1820, date: "2026-06-20" });
    expect(result.diagnosticContext?.eventsParsed).toBe(1);
  });

  it("fails loud (events [] + error) when the markup drifts", async () => {
    mockFetchHTMLPage.mockResolvedValue({
      ok: true,
      html: "<html><body><p>Brand new design</p></body></html>",
      $: cheerio.load("<html></html>"),
      structureHash: "hash",
      fetchDurationMs: 1,
    });

    const result = await new HanoiH3Adapter().fetch({ url: SOURCE_URL } as Source);
    expect(result.events).toEqual([]);
    expect(result.errors[0]).toMatch(/run heading/i);
  });
});

describe("parseHanoiH3Page — garbled day and placeholder venue (#2788)", () => {
  const page = (heading: string) => `<div class="wp-block-columns"><div class="wp-block-column">
<h2 class="wp-block-heading">Upcoming runs</h2>
<h4 class="wp-block-heading">${heading}<br>(A-A run)<br>RU! On On ….hashing day 😎.<br>The team hares tries out a trail through lush forests.<br>*** Hash logo: 👣🍻 !<br>📌 location: …….. Ha Noi.<br>📍 First Pick-up: 13:30 PM sharp at : 8 Hai Bà Trưng Street, Hoàn Kiếm District<br>https://maps.app.goo.gl/FTavtwpc4hAoQTik7</h4>
<p>🐇 Hares: Money3 and EDT.</p></div></div>`;

  it('reads "1t4h" as the 14th', () => {
    const { event } = parseHanoiH3Page(page("🏃No. 1841– Sat. November, 1t4h. 2026"), SOURCE_URL);
    expect(event?.date).toBe("2026-11-14");
    expect(event?.runNumber).toBe(1841);
  });

  it("fails loud rather than letting chrono guess a missing day", () => {
    const { event, error } = parseHanoiH3Page(page("🏃No. 1841– Sat. November, 2026"), SOURCE_URL);
    expect(event).toBeNull();
    expect(error).toContain("1841");
  });

  it("uses the first pickup when the venue is the placeholder, and keeps the prose", () => {
    const { event } = parseHanoiH3Page(page("🏃No. 1841– Sat. November, 14th. 2026"), SOURCE_URL);
    expect(event?.location).toBe("8 Hai Bà Trưng Street, Hoàn Kiếm District");
    expect(event?.description).toBe("RU! On On ….hashing day 😎. The team hares tries out a trail through lush forests.");
  });
});
