import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { parseBfmDate, BFMAdapter, extractFunPart } from "./bfm";

describe("parseBfmDate", () => {
  it("parses M/D format with reference year", () => {
    expect(parseBfmDate("2/12", 2026)).toBe("2026-02-12");
  });

  it("parses day prefix: 'Thursday, 2/12'", () => {
    expect(parseBfmDate("Thursday, 2/12", 2026)).toBe("2026-02-12");
  });

  it("parses full M/D/YYYY format: '8/8/2026'", () => {
    // M/D/YYYY is checked first, so the explicit year is used (not referenceYear)
    expect(parseBfmDate("8/8/2026", 2025)).toBe("2026-08-08");
  });

  it("parses month name with ordinal: 'Feb 19th'", () => {
    expect(parseBfmDate("Feb 19th", 2026)).toBe("2026-02-19");
  });

  it("parses month name without ordinal: 'March 5'", () => {
    expect(parseBfmDate("March 5", 2026)).toBe("2026-03-05");
  });

  it("keeps the stated year for dates in the second half of the year (#3172)", () => {
    expect(parseBfmDate("July 16", 2026)).toBe("2026-07-16");
    expect(parseBfmDate("August 8", 2026)).toBe("2026-08-08");
    expect(parseBfmDate("November 22", 2026)).toBe("2026-11-22");
    expect(parseBfmDate("January 1", 2026)).toBe("2026-01-01");
    expect(parseBfmDate("December 31", 2026)).toBe("2026-12-31");
    expect(parseBfmDate("December 31", 2028)).toBe("2028-12-31");
  });

  it("returns null for invalid input", () => {
    expect(parseBfmDate("no date here", 2026)).toBeNull();
    expect(parseBfmDate("", 2026)).toBeNull();
  });

  it("allows chrono month/day swap for out-of-range month (13/1 → Jan 13)", () => {
    // chrono-node interprets "13/1" as Jan 13 when month > 12 (swaps M/D).
    // This is acceptable: BFM source data always uses valid M/D formats.
    expect(parseBfmDate("13/1", 2026)).toBe("2026-01-13");
    expect(parseBfmDate("0/1", 2026)).toBeNull();
  });
});

const SAMPLE_HTML = `
<html><body>
<h2>Trail #1500: Valentine's Day Hash</h2>
<p>When: Thursday, 2/14 at 7:00 PM gather</p>
<p>Where: Central Bar, 123 Main St</p>
<p>Hares: Mudflap and Shiggy Pop</p>
<h3>Upcoming Hares</h3>
<p>Feb 21st – Speed Demon</p>
<p>March 7 – could be you</p>
</body></html>
`;

describe("BFMAdapter.fetch", () => {
  // Freeze the clock at the fixtures' era so the windowed/year-inferred assertions never age out (#2066).
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-04-01T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("parses sample HTML with current trail and upcoming hares", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(SAMPLE_HTML, { status: 200 }))
      .mockResolvedValueOnce(new Response("<html><body></body></html>", { status: 200 }));

    const adapter = new BFMAdapter();
    const result = await adapter.fetch({
      id: "test",
      url: "https://benfranklinmob.com",
    } as never);

    expect(result.events.length).toBeGreaterThanOrEqual(1);

    const current = result.events.find((e) => e.runNumber === 1500);
    expect(current).toBeDefined();
    expect(current!.kennelTags[0]).toBe("bfm");
    expect(current!.hares).toBe("Mudflap and Shiggy Pop");
    expect(current!.location).toBe("Central Bar, 123 Main St");
    expect(current!.startTime).toBe("19:00");

    // Upcoming hares: Speed Demon included, "could be you" filtered
    const upcoming = result.events.filter((e) => !e.runNumber);
    expect(upcoming.some((e) => e.hares === "Speed Demon")).toBe(true);
    expect(upcoming.every((e) => !/could be you/i.test(e.hares ?? ""))).toBe(true);
  });

  it("returns error on network failure", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("Network error"));

    const adapter = new BFMAdapter();
    const result = await adapter.fetch({
      id: "test",
      url: "https://benfranklinmob.com",
    } as never);

    expect(result.events).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errorDetails?.fetch).toHaveLength(1);
  });

  it("excludes Google My Maps viewer URLs from locationUrl", async () => {
    const htmlWithMyMaps = `
      <html><body>
      <h2>Trail #1501: Test Trail</h2>
      <p>When: Thursday, 3/14 at 7:00 PM gather</p>
      <p>Where: Some Bar, 456 Oak Ave</p>
      <p>Hares: TestHare</p>
      <a href="https://www.google.com/maps/d/u/0/viewer?mid=abc123">My Maps</a>
      <a href="https://www.google.com/maps/search/?api=1&query=Some+Bar">Directions</a>
      </body></html>
    `;

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(htmlWithMyMaps, { status: 200 }))
      .mockResolvedValueOnce(new Response("<html><body></body></html>", { status: 200 }));

    const adapter = new BFMAdapter();
    const result = await adapter.fetch({
      id: "test",
      url: "https://benfranklinmob.com",
    } as never);

    const current = result.events.find((e) => e.runNumber === 1501);
    expect(current).toBeDefined();
    expect(current!.locationUrl).not.toContain("/maps/d/");
    expect(current!.locationUrl).toContain("maps/search");
  });

  it("extracts 'The Fun Part:' section as description and stops at Upcoming Hares", async () => {
    const html = `
      <html><body>
      <h2>Trail #1155: NorWAY's Birthday Trail</h2>
      <p>When: Thursday, 4/9 at 7:00 PM gather</p>
      <p>Where: Oslo Pub, 789 Fjord St</p>
      <p>Hares: NorWAY</p>
      <p>The Fun Part: Celebrate NorWAY's birthday with Scandinavian alcohol and questionable singing.

      Bring cash for the keg.</p>
      <h3>Upcoming Hares</h3>
      <p>April 16 – Someone Else</p>
      </body></html>
    `;

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(html, { status: 200 }))
      .mockResolvedValueOnce(new Response("<html><body></body></html>", { status: 200 }));

    const adapter = new BFMAdapter();
    const result = await adapter.fetch({
      id: "test",
      url: "https://benfranklinmob.com",
    } as never);

    const current = result.events.find((e) => e.runNumber === 1155);
    expect(current).toBeDefined();
    expect(current!.description).toBeDefined();
    expect(current!.description).toContain("Scandinavian alcohol");
    expect(current!.description).toContain("Bring cash");
    expect(current!.description).not.toMatch(/Upcoming/i);
  });

  it("#766: folds Bring list + chalk-talk timing into the description", async () => {
    const html = `
      <html><body>
      <h2>Trail #1166: The Fruit Hash</h2>
      <p>When: Thursday, 6/25 at 7:00 PM gather, 7:30 PM chalk talk</p>
      <p>Where: Paine's Park</p>
      <p>Bring: Cranium lamp, $10 hash cash</p>
      <p>Hare: Bananass</p>
      <p>The Fun Part: Join Bananass for his eponymous yearly fruit hash. Trail will be A-A.</p>
      <h3>Upcoming Hares</h3>
      <p>July 2 – CUNTsultant</p>
      </body></html>
    `;
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(html, { status: 200 }))
      .mockResolvedValueOnce(new Response("<html><body></body></html>", { status: 200 }));

    const adapter = new BFMAdapter();
    const result = await adapter.fetch({ id: "test", url: "https://benfranklinmob.com" } as never);
    const current = result.events.find((e) => e.runNumber === 1166);
    expect(current).toBeDefined();
    // Start time still parsed from the gather time.
    expect(current!.startTime).toBe("19:00");
    // Bring list + chalk-talk split folded in, Fun Part preserved.
    expect(current!.description).toContain("Bring: Cranium lamp, $10 hash cash");
    expect(current!.description).toContain("7:30 PM chalk talk");
    expect(current!.description).toContain("eponymous yearly fruit hash");
  });

  it("#766: a plain gather-only When line is NOT folded (no chalk talk → typed time only)", async () => {
    const html = `
      <html><body>
      <h2>Trail #1167: Plain Trail</h2>
      <p>When: Thursday, 7/2 at 7:00 PM gather</p>
      <p>Where: Some Park</p>
      <p>Bring: ID and hash cash</p>
      <p>Hare: Someone</p>
      </body></html>
    `;
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(html, { status: 200 }))
      .mockResolvedValueOnce(new Response("<html><body></body></html>", { status: 200 }));

    const adapter = new BFMAdapter();
    const result = await adapter.fetch({ id: "test", url: "https://benfranklinmob.com" } as never);
    const current = result.events.find((e) => e.runNumber === 1167);
    expect(current).toBeDefined();
    // Bring is still folded, but the plain "When:" line is not (just the start time).
    expect(current!.description).toBe("Bring: ID and hash cash");
    expect(current!.description).not.toContain("When:");
  });

  it.each([
    // #4047: the live lines of trails #1192 and #1193.
    ["ID, Hash cash $10, PJs", "$10"],
    ["ID, Hash cash $10", "$10"],
    ["Cranium lamp, $10 hash cash", "$10"],
    ["Hash cash: $7.50. A whistle", "$7.50"],
    ["ID and hash cash", undefined],
    ["Hash cash, $5 for the raffle", undefined],
    ["Hash cash $10-15", "$10-15"],
    ["$10-$15 hash cash", "$10-$15"],
    ["Hash cash $5 or $10", "$5 or $10"],
    ["$5 to $10 hash cash", "$5 to $10"],
    ["Hash cash $10 or beer", "$10"],
    ["Hash cash $5 or 2 cans", "$5"],
    ["Hash cash $7.5", "$7.5"],
    ["$5-$7.50 hash cash", "$5-$7.50"],
  ])("reads the hash cash in a Bring line: %j → %j", async (bring, cost) => {
    const html = `<html><body><h2>Trail #1192: The Night Before Hashmas</h2>
      <p>When: Thursday, 12/24, 4:00 PM gather<br>
      Where: Second District Brewing<br>
      Bring: ${bring}<br>
      Hare: Catalina Piss Mixer</p></body></html>`;
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(html, { status: 200 }))
      .mockResolvedValueOnce(new Response("<html><body></body></html>", { status: 200 }));

    const { events } = await new BFMAdapter().fetch({ id: "test", url: "https://benfranklinmob.com" } as never);

    expect(events[0].cost).toBe(cost);
    expect(events[0].description).toBe(`Bring: ${bring}`);
  });

  it("leaves description undefined when Fun Part section is absent", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(SAMPLE_HTML, { status: 200 }))
      .mockResolvedValueOnce(new Response("<html><body></body></html>", { status: 200 }));

    const adapter = new BFMAdapter();
    const result = await adapter.fetch({
      id: "test",
      url: "https://benfranklinmob.com",
    } as never);

    const current = result.events.find((e) => e.runNumber === 1500);
    expect(current).toBeDefined();
    expect(current!.description).toBeUndefined();
  });

  it("extractFunPart stops at the 'Upcumming Hashes' spelling variant", () => {
    const text = `The Fun Part: Prose body with details.\n\nUpcumming Hashes:\nApril 16 – Someone`;
    const result = extractFunPart(text);
    expect(result).toBe("Prose body with details.");
  });

  it("extractFunPart preserves 'New?' in prose (no longer a terminator)", () => {
    const text = `The Fun Part: New? Come join us, first timers welcome!\n\nUpcoming Hares`;
    const result = extractFunPart(text);
    expect(result).toContain("New? Come join us");
  });

  it("#763: parses 'Upcumming Hashes' with collapsed whitespace between entries", async () => {
    // Live benfranklinmob.com renders entries as text like:
    //   "Upcumming Hashes: April 30th – EnergeticMay 7th – Just Mike..."
    // with the header using the pun spelling and entries joined without newlines.
    const html = `
      <html><body>
      <h2>Trail #1157: Test Trail</h2>
      <p>When: Thursday, 4/23 at 7:00 PM gather</p>
      <p>Where: Cherry Street Tavern</p>
      <p>Hares: 60k9</p>
      <p>Upcumming Hashes: April 30th – EnergeticMay 7th – Just Mike (Virgin Lay!) and Where's My D?May 14th – Bananass</p>
      </body></html>
    `;

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(html, { status: 200 }))
      .mockResolvedValueOnce(new Response("<html><body></body></html>", { status: 200 }));

    const adapter = new BFMAdapter();
    const result = await adapter.fetch({
      id: "test",
      url: "https://benfranklinmob.com",
    } as never);

    const upcoming = result.events.filter((e) => !e.runNumber);
    const apr30 = upcoming.find((e) => e.date === "2026-04-30");
    const may7 = upcoming.find((e) => e.date === "2026-05-07");
    const may14 = upcoming.find((e) => e.date === "2026-05-14");

    expect(apr30?.hares).toBe("Energetic");
    expect(may7?.hares).toBe("Just Mike (Virgin Lay!) and Where's My D?");
    expect(may14?.hares).toBe("Bananass");
  });

  it("returns error on HTTP error status", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Forbidden", { status: 403, statusText: "Forbidden" }),
    );

    const adapter = new BFMAdapter();
    const result = await adapter.fetch({
      id: "test",
      url: "https://benfranklinmob.com",
    } as never);

    expect(result.events).toHaveLength(0);
    expect(result.errors[0]).toContain("403");
    expect(result.errorDetails?.fetch?.[0].status).toBe(403);
  });
});

// Cut from the live homepage and /bfm-special-events/ on 2026-12-12 (#3172, #3171).
const DECEMBER_HTML = `
<html><body>
<p class="wp-block-paragraph"><strong>Trail #1191</strong></p>

<p class="wp-block-paragraph"><strong>The Boring Part:</strong><br>When: Thursday, 12/17, 7:00 PM gather, 7:30 PM pack away<br>Where: Casa de Cockstra (1759 Frankford Ave)<br>Bring: ID, Hash cash $10, Warm/Dry Clothing<br>Hare: Cockstradamus</p>

<p class="wp-block-paragraph"><strong>The Fun Part:</strong><br>Chipmunks roasting on an open fire</p>

<p class="wp-block-paragraph"><strong>Upcumming Hashes:</strong><br>Dec 24th – Catalina Piss Mixer<br>Dec 31st – Bilboner and Fly Me to the Poon<br>Jan 7th – Counterfeit Bills Rainbow Trail<br><em>and</em><br>12/18 Philly Full Moon hared by 60k9</p>

<h3 class="wp-block-heading">New?</h3>
</body></html>
`;

const SPECIAL_EVENTS_HTML = `
<html><body>
<p>Let’s Get Railed: Philly’s Second Anal Train Hash</p>
<p>2026 Date: Saturday, June 20th</p>
<p>AGM</p>
<p>2027 Date: Thursday, February 4th</p>
</body></html>
`;

describe("BFMAdapter.fetch late in the year (#3172)", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function scrape(now: string, html: string, specialHtml = "<html><body></body></html>") {
    vi.setSystemTime(new Date(now));
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(html, { status: 200 }))
      .mockResolvedValueOnce(new Response(specialHtml, { status: 200 }));
    const result = await new BFMAdapter().fetch({ id: "test", url: "https://benfranklinmob.com" } as never);
    return result.events;
  }

  it("dates the Thanksgiving trail in the current year, not the year before", async () => {
    const events = await scrape("2026-11-22T12:00:00Z", `
      <html><body>
      <p><strong>Trail #1188: You Can Gobble If You Want To</strong></p>
      <p>When: Thursday 11/26, 9:45 AM gather</p>
      <p>Where: Cret Park (110 N 16th St)</p>
      <p>Hare: 60k9</p>
      </body></html>
    `);
    expect(events[0]).toMatchObject({
      date: "2026-11-26",
      runNumber: 1188,
      title: "You Can Gobble If You Want To",
      startTime: "09:45",
      location: "Cret Park (110 N 16th St)",
      hares: "60k9",
    });
  });

  it.each(["2026-12-12T12:00:00Z", "2027-01-02T12:00:00Z"])("dates the list across New Year when scraped at %s", async (now) => {
    const events = await scrape(now, DECEMBER_HTML);
    expect(events.map((e) => e.date)).toEqual(["2026-12-17", "2026-12-24", "2026-12-31", "2027-01-07"]);
  });

  it("leaves the title empty when the trail has no name", async () => {
    const [current] = await scrape("2026-12-12T12:00:00Z", DECEMBER_HTML);
    expect(current.runNumber).toBe(1191);
    expect(current.title).toBeUndefined();
    expect(current.hares).toBe("Cockstradamus");
    expect(current.location).toBe("Casa de Cockstra (1759 Frankford Ave)");
  });

  it.each([
    ["no newline between paragraphs", "<p>Trail #1192</p><p>The Boring Part:<br>When: Thursday, 12/24</p>", undefined],
    ["name on the next line", "<p>Trail #1192:</p>\n<p>Holiday Trail</p>\n<p>When: Thursday, 12/24</p>", "Holiday Trail"],
  ])("reads the trail name with %s", async (_label, html, title) => {
    const [current] = await scrape("2026-12-12T12:00:00Z", `<html><body>${html}</body></html>`);
    expect(current).toMatchObject({ date: "2026-12-24", runNumber: 1192 });
    expect(current.title).toBe(title);
  });

  it.each(["TBD, 7:00 PM gather", "Thursday, 7:00 PM gather"])("does not guess a date for 'When: %s'", async (when) => {
    const events = await scrape("2026-12-12T12:00:00Z", `<html><body><p>Trail #1192: TBD</p>\n<p>When: ${when}</p></body></html>`);
    expect(events).toEqual([]);
  });

  it("ends an upcoming entry at its line break (#3171)", async () => {
    const events = await scrape("2026-12-12T12:00:00Z", DECEMBER_HTML);
    expect(events.at(-1)?.hares).toBe("Counterfeit Bills Rainbow Trail");
    expect(JSON.stringify(events)).not.toContain("Philly Full Moon");
  });

  it("emits upcoming special events only, so reconcile never treats past weekly runs as covered", async () => {
    const events = await scrape("2026-12-12T12:00:00Z", DECEMBER_HTML, SPECIAL_EVENTS_HTML);
    const special = events.filter((e) => e.sourceUrl?.includes("bfm-special-events"));
    expect(special.map((e) => [e.date, e.title])).toEqual([["2027-02-04", "AGM"]]);
  });
});
