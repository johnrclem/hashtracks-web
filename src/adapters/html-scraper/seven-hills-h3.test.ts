import { describe, it, expect, vi, afterEach } from "vitest";
import { parseSevenHillsPage, SevenHillsH3Adapter } from "./seven-hills-h3";

// Live Google Sites body text (post-HTML-strip, collapsed to single line)
// captured from sites.google.com/view/7h4/home on 2026-04-07. Field labels
// are glued together with no whitespace separators — the adapter's label
// splitter has to handle that.
const SAMPLE_BODY = "Stuff before TRAIL #2005🍻 ~🌷 🐰 Peter CottonTrail 🐰Saturday April 4, 2026 @ 2pmStart: 442 S Five Forks Road Monroe, VAHares: Frodo & SnatchBeer Meister: NoCost: $5Shiggy Level: TBDSpecial Instructions: Bring empty six pack carrier & Snack to share after!ON-ON ---/-/-/--> Trail called by Pussy Cornrows and Who stole my foreskin for April 29!!!";

const SAMPLE_HTML = `<html><body>${SAMPLE_BODY}</body></html>`;

describe("parseSevenHillsPage", () => {
  it("extracts all fields from the live page shape", () => {
    const result = parseSevenHillsPage(SAMPLE_HTML);
    expect(result).toEqual({
      runNumber: 2005,
      title: "Peter CottonTrail",
      date: expect.stringMatching(/^\d{4}-04-04$/),
      startTime: "14:00",
      hares: "Frodo & Snatch",
      location: "442 S Five Forks Road Monroe, VA",
      cost: "$5",
      difficulty: null,
      description: "Bring empty six pack carrier & Snack to share after!",
    });
  });

  it("parses the Nov 2026 layout: 'Where:' location, 'Beermeister:', 'Dog Friendly?'", () => {
    // Real markup curl'd from sites.google.com/view/7h4/home on 2026-11-05
    // (styling attributes stripped). Each field is its own <p>, so cheerio's
    // .text() glues "Hares: Jammer & Pink" directly onto "Where: …" — before
    // this fix the whole address landed in `hares` and `location` was empty.
    const html =
      "<html><body><p><span>Trail 2040</span></p><p><span>When: November 1, 2026 2:30pm</span></p>" +
      "<p><span>Hares: Jammer &amp; Pink</span></p><p><span>Where: 1303 Gates Street Lynchburg VA 24502</span></p>" +
      "<p><span>Cost: $5</span></p><p><span>Beermeister: yes</span></p><p><span>Shiggy Level: 1.69</span></p>" +
      "<p><span>Dog Friendly? No</span></p><p><span>Special Instructions: </span></p>" +
      "<p><span>*Its Pinks birthday! Bring a Dish to share (chicken provided)</span></p>" +
      "<p><span>**2 Drink Stops</span></p><h2><span>HARE LINEUP</span></h2></body></html>";
    expect(parseSevenHillsPage(html)).toMatchObject({
      runNumber: 2040,
      date: expect.stringMatching(/^\d{4}-11-01$/),
      startTime: "14:30",
      hares: "Jammer & Pink",
      location: "1303 Gates Street Lynchburg VA 24502",
    });
  });

  it("parses the live layout (#2663): 'Trail N' with no '#', no day-name, no '@' before the time", () => {
    // Captured live from sites.google.com/view/7h4/home on 2026-08-13 after
    // the site dropped the "#", the leading day-of-week, and the "@" before
    // the time all at once.
    const body =
      "Upcoming TrailsTrail 2028When: August 12, 2026 6:30p.m. Start: " +
      "Jojos Pizza 1400 Lakeside Drive Lynchburg VA 24501Hares: UTB & Mystery Hare" +
      "Beer Meister: NoSpecial Instructions: A to A.";
    const result = parseSevenHillsPage(`<html><body>${body}</body></html>`);
    expect(result).toMatchObject({
      runNumber: 2028,
      date: expect.stringMatching(/^\d{4}-08-12$/),
      startTime: "18:30",
      hares: "UTB & Mystery Hare",
      location: "Jojos Pizza 1400 Lakeside Drive Lynchburg VA 24501",
    });
  });

  it("does not mistake an earlier day-name-less date in page prose for the trail date (#2663)", () => {
    // The page's "About Hashing" blurb states the club's 1992 founding date
    // with no day-of-week attached ("began ... on June 21, 1992"), ahead of
    // the actual trail block in body order. An unanchored MONTH_DAY_YEAR_RE
    // search would greedily match this 1992 date instead of the real trail
    // date (to match the live "August 12, 2026" no-day-name layout) — the
    // date search must be scoped to
    // after the "Trail N" match, not the whole body text.
    const body =
      "The 7H4 traditions began in Lynchburg, Virginia on June 21, 1992. " +
      "See you Wednesday!Upcoming TrailsTrail 2028When: August 12, 2026 6:30p.m. " +
      "Start: Jojos Pizza";
    const result = parseSevenHillsPage(`<html><body>${body}</body></html>`);
    expect(result?.date).toMatch(/^\d{4}-08-12$/);
  });

  it("reads Cost, Shiggy Level, Dog Friendly and Special Instructions (#3123)", () => {
    // Trail 2041 as the page showed it on 2026-12-22.
    const html =
      "<html><body><p>Trail 2041</p><p>When: Wednesday December 9, 2026 6:15pm meet 6:30pm away</p>" +
      "<p>Hares: Hillary, Condoms &amp; Snatch</p><p>Where: Upper Parking Garage 910 Main Street Lynchburg, Va 24502</p>" +
      "<p>Cost: FREE</p><p>Beermeister: No </p><p>Shiggy Level: Pavement Pounder</p><p>Dog Friendly? No</p>" +
      "<p>Special Instructions: Bluff Walk Bright Lights Pub Crawl. Dead Hare trail. Wear something festive! " +
      "Bring $$ and ID and get into the holiday spirit before Hashmas!</p><p>🐇🐾 HARE LINEUP 🐾🐇</p>" +
      "<p>December 12 - Hashmas Party @5pm</p></body></html>";
    expect(parseSevenHillsPage(html)).toMatchObject({
      cost: "FREE",
      difficulty: null,
      dogFriendly: false,
      description:
        "Bluff Walk Bright Lights Pub Crawl. Dead Hare trail. Wear something festive! " +
        "Bring $$ and ID and get into the holiday spirit before Hashmas!",
    });
  });

  it("reads a numbered Shiggy level and instructions spread over lines (#3123)", () => {
    const html =
      "<html><body><p>Trail 2040</p><p>When: November 1, 2026 2:30pm</p><p>Cost: $5</p><p>Shiggy Level: 1.69</p>" +
      "<p>Dog Friendly? Yes</p><p>Special Instructions: </p><p>*Its Pinks birthday! Bring a Dish to share on Sunday</p>" +
      "<p>**2 Drink Stops</p><h2>HARE LINEUP</h2></body></html>";
    expect(parseSevenHillsPage(html)).toMatchObject({
      cost: "$5",
      difficulty: 2,
      dogFriendly: true,
      description: "*Its Pinks birthday! Bring a Dish to share on Sunday **2 Drink Stops",
    });
  });

  it("publishes no contact details and reads nothing from a blank label (#3123)", () => {
    const html =
      "<html><body><p>Trail 2042</p><p>When: December 30, 2026 6pm</p><p>Cost: </p><p>Beermeister: No</p>" +
      "<p>Special Instructions: Text 434-555-0100 or hare@example.com for the pin.</p><p>ON-ON ---</p></body></html>";
    const result = parseSevenHillsPage(html);
    expect(result?.cost).toBeUndefined();
    expect(result?.difficulty).toBeUndefined();
    expect(result?.dogFriendly).toBeUndefined();
    expect(result?.description).toBe("Text or for the pin.");
  });

  it("ends a last-field Cost at the lineup and ignores placeholders and prose (#3123)", () => {
    const html =
      "<html><body><p>Trail 2043 Dog Friendly Trail</p><p>When: January 6, 2027 6pm</p><p>Dog Friendly? Yes</p>" +
      "<p>Special Instructions: TBD</p><p>Cost: $5 text 434-555-0100</p><h2>Hare Lineup</h2><p>January 13 - OPEN</p></body></html>";
    const result = parseSevenHillsPage(html);
    expect(result?.cost).toBe("$5 text");
    expect(result?.dogFriendly).toBe(true);
  });

  it("stores no placeholder as the description (#3123)", () => {
    const html = "<html><body><p>Trail 2044</p><p>When: January 6, 2027 6pm</p><p>Special Instructions: TBD</p></body></html>";
    expect(parseSevenHillsPage(html)?.description).toBeUndefined();
  });

  it("ends Special Instructions at a later field label, not at an on-on in the prose (#3123)", () => {
    const trail = (fields: string) =>
      parseSevenHillsPage(`<html><body><p>Trail 2045</p><p>When: January 6, 2027 6pm</p>${fields}<p>HARE LINEUP</p></body></html>`);
    expect(trail("<p>Special Instructions: TBD</p><p>Cost: $5</p><p>Dog Friendly? Yes</p>")?.description).toBeUndefined();
    expect(trail("<p>Special Instructions: Bring a torch.</p><p>Shiggy Level: 2</p>")?.description).toBe("Bring a torch.");
    expect(trail("<p>Special Instructions: ON-ON at Joe's Bar.</p>")?.description).toBe("ON-ON at Joe's Bar.");
    expect(trail("<p>Special Instructions: Bring a torch.</p><p>ON-ON ---/-/--> Trail called by the GM</p>")?.description).toBe(
      "Bring a torch.",
    );
  });

  it("reads no Shiggy level from the lineup under a wordy last label (#3123)", () => {
    const html =
      "<html><body><p>Trail 2046</p><p>When: January 6, 2027 6pm</p><p>Shiggy Level: Pavement Pounder</p>" +
      "<h2>HARE LINEUP</h2><p>January 3 - OPEN</p></body></html>";
    expect(parseSevenHillsPage(html)?.difficulty).toBeNull();
  });

  it("reads a Shiggy level and dog answer only from the start of the value (#3123)", () => {
    const trail = (fields: string) =>
      parseSevenHillsPage(`<html><body><p>Trail 2049</p><p>When: January 6, 2027 6pm</p>${fields}<p>HARE LINEUP</p></body></html>`);
    expect(trail("<p>Shiggy Level: Pavement Pounder</p><p>*2 Drink Stops</p>")?.difficulty).toBeNull();
    expect(trail("<p>Dog Friendly? \u{1F415} Yes</p>")?.dogFriendly).toBe(true);
  });

  it("keeps sentence-case labels out of the value before them (#3123)", () => {
    const trail = (fields: string) =>
      parseSevenHillsPage(`<html><body><p>Trail 2047</p><p>When: January 6, 2027 6pm</p>${fields}<p>HARE LINEUP</p></body></html>`);
    expect(trail("<p>Cost: </p><p>Dog friendly? No</p>")).toMatchObject({ cost: undefined, dogFriendly: false });
    expect(trail("<p>Cost: $5</p><p>Shiggy level: 3</p>")).toMatchObject({ cost: "$5", difficulty: 3 });
    expect(trail("<p>Special instructions: Bring a torch.</p><p>Dog friendly? No</p>")?.description).toBe("Bring a torch.");
  });

  it("reads a Cost that names a weekday in full (#3123)", () => {
    const trail = (fields: string) =>
      parseSevenHillsPage(`<html><body><p>Trail 2048</p><p>When: January 6, 2027 6pm</p>${fields}</body></html>`);
    expect(trail("<p>Cost: $5, free for virgins on Saturday</p><p>Dog Friendly? Yes</p>")?.cost).toBe(
      "$5, free for virgins on Saturday",
    );
    expect(trail("<p>Cost: </p><p>Saturday is the day</p>")?.cost).toBeUndefined();
  });

  it("removes spaced, slashed and local phone numbers, and reads no field from prose (#3123)", () => {
    const trail = (fields: string) =>
      parseSevenHillsPage(`<html><body><p>Trail 2050</p><p>When: January 6, 2027 6pm</p>${fields}<p>HARE LINEUP</p></body></html>`);
    // Made-up numbers.
    expect(
      trail("<p>Special Instructions: Call (434) 555 - 0100, 434/555/0101 or 555-0102.</p>")?.description,
    ).toBe("Call , or .");
    const prose = trail("<p>Special Instructions: Is your dog friendly? Bring him. Bus cost: $10</p>");
    expect(prose?.dogFriendly).toBeUndefined();
    expect(prose?.cost).toBeUndefined();
  });

  it("removes phone numbers typed with Unicode dashes (#3123)", () => {
    // Made-up numbers.
    const html =
      "<html><body><p>Trail 2051</p><p>When: January 6, 2027 6pm</p>" +
      "<p>Special Instructions: Call 434\u2011555\u20110100 or 434 \u2013 555 \u2013 0101.</p><p>HARE LINEUP</p></body></html>";
    expect(parseSevenHillsPage(html)?.description).toBe("Call or .");
  });

  it("clears Shiggy and dog values that are only emoji (#3123)", () => {
    const html =
      "<html><body><p>Trail 2052</p><p>When: January 6, 2027 6pm</p><p>Shiggy Level: \u{1F33F}\u{1F33F}</p>" +
      "<p>Dog Friendly? \u{1F415}</p><p>HARE LINEUP</p></body></html>";
    expect(parseSevenHillsPage(html)).toMatchObject({ difficulty: null, dogFriendly: null });
  });

  it("returns null when no TRAIL #N block is present", () => {
    const html = `<html><body>Welcome to the 7H4 home page. No trail announcement yet.</body></html>`;
    expect(parseSevenHillsPage(html)).toBeNull();
  });

  it("returns null when no date phrase follows the trail number", () => {
    const html = `<html><body>TRAIL #2006 - TBD - coming soon!</body></html>`;
    expect(parseSevenHillsPage(html)).toBeNull();
  });

  it("handles a time with explicit minutes", () => {
    const body = "TRAIL #2010 Test TrailWednesday April 8, 2026 @ 6:30 PMStart: Somewhere, VAHares: Test Hare";
    const result = parseSevenHillsPage(`<html><body>${body}</body></html>`);
    expect(result?.startTime).toBe("18:30");
  });

  it("does not mistake a later on-after time for the trail start time when When: has no time (PR review finding)", () => {
    // Making "@" optional on TIME_AT_RE (#2663, live "6:30p.m." layout) would
    // otherwise let it match the FIRST am/pm-shaped text anywhere in the
    // trail block — here that's the on-after mention, not the trail start —
    // when the "When:" line itself carries no time at all.
    const body =
      "Trail 2029When: August 19, 2026 Start: Jojos Pizza 1400 Lakeside Drive " +
      "Lynchburg VA 24501Hares: UTB & Mystery HareBeer Meister: No" +
      "Special Instructions: On-after starts at 8pm at the pub.";
    const result = parseSevenHillsPage(`<html><body>${body}</body></html>`);
    expect(result?.startTime).toBeUndefined();
    expect(result?.date).toMatch(/^\d{4}-08-19$/);
  });

  it("handles missing optional fields gracefully", () => {
    const body = "TRAIL #2011 Another TrailThursday April 9, 2026 @ 6pm";
    const result = parseSevenHillsPage(`<html><body>${body}</body></html>`);
    expect(result).toMatchObject({
      runNumber: 2011,
      title: "Another Trail",
      startTime: "18:00",
      hares: undefined,
      location: undefined,
    });
  });

  it("strips emoji and decorative punctuation from the trail name", () => {
    const body = "TRAIL #2012 🎃 ~🌽~ Fall Classic 🎃Saturday October 31, 2026 @ 2pmStart: X, VA";
    const result = parseSevenHillsPage(`<html><body>${body}</body></html>`);
    expect(result?.title).toBe("Fall Classic");
  });

  it("leaves an all-emoji title undefined so merge synthesizes the default (#2080, run #2013)", () => {
    // Live page wrapped "TRAIL #2013" in emoji on both sides. The slice after
    // the run number is "🌧️🍺~ 🌤️" — all emoji + a trailing U+FE0F variation
    // selector. Stripping must collapse it to undefined (not an orphaned, blank
    // but truthy "️") so merge.ts synthesizes "7H4 Trail #2013" rather than
    // rendering an invisible title.
    const body = "🌤️~ 🍺🌧️TRAIL #2013🌧️🍺~ 🌤️When: Wednesday June 10, 2026 @ 6:30pmStart: Magnolia foods Parking Lot, Lynchburg, VA";
    const result = parseSevenHillsPage(`<html><body>${body}</body></html>`);
    expect(result?.runNumber).toBe(2013);
    expect(result?.title).toBeUndefined();
  });

  it("preserves day names that appear in the trail title", () => {
    // DATE_SPLIT_RE injects \n before weekday words — a split-at-first-\n approach
    // would truncate "Saturday Night Fever Trail" to nothing.
    const body = "TRAIL #2015 Saturday Night Fever TrailSaturday April 11, 2026 @ 6pmStart: X, VA";
    const result = parseSevenHillsPage(`<html><body>${body}</body></html>`);
    expect(result?.title).toBe("Saturday Night Fever Trail");
  });

  it("does not bleed When: label into title (#713)", () => {
    // Source page glues fields: "TRAIL #2006 *~* Cuddle Shuttle Trail*~*When: Wednesday April 15..."
    const body = "TRAIL #2006 *~* Cuddle Shuttle Trail*~*When: Wednesday April 15, 2026 @ 6pmStart: 123 Main St, Lynchburg, VA";
    const result = parseSevenHillsPage(`<html><body>${body}</body></html>`);
    expect(result?.title).toBeDefined();
    expect(result?.title).not.toContain("When:");
    expect(result?.date).toMatch(/^\d{4}-04-15$/);
  });

  it("accepts dotted `p.m.` / `a.m.` ampm forms", () => {
    // `parse12HourTime` rejects dotted ampm, so without the dot-strip the
    // synthesized "2:00 p.m." would silently yield undefined.
    const bodyPm = "TRAIL #2013 Dotted PMFriday May 1, 2026 @ 2 p.m.Start: X, VA";
    expect(parseSevenHillsPage(`<html><body>${bodyPm}</body></html>`)?.startTime).toBe("14:00");
    const bodyAm = "TRAIL #2014 Dotted AMSaturday May 2, 2026 @ 7:30 a.m.Start: X, VA";
    expect(parseSevenHillsPage(`<html><body>${bodyAm}</body></html>`)?.startTime).toBe("07:30");
  });
});

describe("SevenHillsH3Adapter.fetch", () => {
  afterEach(() => vi.restoreAllMocks());

  const adapter = new SevenHillsH3Adapter();
  const source = {
    id: "test",
    url: "https://sites.google.com/view/7h4/home",
    config: null,
  } as unknown as Parameters<typeof adapter.fetch>[0];

  it("emits one event when the page has a parseable trail block", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(SAMPLE_HTML, { status: 200 }),
    );

    const result = await adapter.fetch(source);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({
      kennelTags: ["7h4"],
      runNumber: 2005,
      title: "Peter CottonTrail",
      hares: "Frodo & Snatch",
      location: "442 S Five Forks Road Monroe, VA",
      startTime: "14:00",
    });
    expect(result.errors).toHaveLength(0);
  });

  it("records a parse error when the page has no trail block", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("<html><body>Nothing here</body></html>", { status: 200 }),
    );

    const result = await adapter.fetch(source);
    expect(result.events).toHaveLength(0);
    expect(result.errorDetails?.parse).toHaveLength(1);
    expect(result.errorDetails!.parse![0].error).toContain("No TRAIL");
  });

  it("surfaces fetch errors on network failure", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("Network"));
    const result = await adapter.fetch(source);
    expect(result.events).toHaveLength(0);
    expect(result.errorDetails?.fetch).toHaveLength(1);
  });
});
