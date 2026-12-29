import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as cheerio from "cheerio";
import {
  parseDetailedBlock,
  parseOttawaTime,
  parsePlanningLine,
  Oh3OttawaAdapter,
} from "./oh3-ottawa";
import * as utils from "../utils";
import type { FetchHTMLSuccess } from "../utils";

vi.mock("../utils", async () => {
  const actual = await vi.importActual<typeof import("../utils")>("../utils");
  return {
    ...actual,
    fetchHTMLPage: vi.fn(),
  };
});

// ---------------------------------------------------------------------------
// parseOttawaTime
// ---------------------------------------------------------------------------

describe("parseOttawaTime", () => {
  it("parses '6:45 p.m.' as 18:45", () => {
    expect(parseOttawaTime("6:45 p.m.")).toBe("18:45");
  });

  it("parses '7:00 a.m.' as 07:00", () => {
    expect(parseOttawaTime("7:00 a.m.")).toBe("07:00");
  });

  it("parses '12:00 p.m.' as noon", () => {
    expect(parseOttawaTime("12:00 p.m.")).toBe("12:00");
  });

  it("parses '12:00 a.m.' as midnight", () => {
    expect(parseOttawaTime("12:00 a.m.")).toBe("00:00");
  });

  it("handles compact format '6:45pm'", () => {
    expect(parseOttawaTime("6:45pm")).toBe("18:45");
  });

  it("returns undefined for unparseable string", () => {
    expect(parseOttawaTime("sometime")).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// parseDetailedBlock
// ---------------------------------------------------------------------------

describe("parseDetailedBlock", () => {
  const fullBlock = `R*n # 2203                Just wait until they see & hear me!
When:                        Monday, 30 March 2026 @ 6:45 p.m.
Hares:                       Didgeri-Do-Me
Start:                       Coliseum Theatre   Carling Ave
ON IN:                       Lorenzo's Pizza, (just opposite at 3007)
Hash Cash:                   $5`;

  it("parses run number", () => {
    const result = parseDetailedBlock(fullBlock);
    expect(result).not.toBeNull();
    expect(result!.runNumber).toBe(2203);
  });

  it("never takes a flowed-on 'When:' field as the title (#2492)", () => {
    const result = parseDetailedBlock(
      "R*n # 2238 When: Monday, 30 November 2026 @ 6:45 p.m.\nHares: Multiple Entry\nStart: The Nelson Pub",
    );
    expect(result!.runNumber).toBe(2238);
    expect(result!.title).toBeUndefined();
    expect(result!.date).toBe("2026-11-30");
  });

  it("parses title from R*n line", () => {
    const result = parseDetailedBlock(fullBlock);
    expect(result!.title).toBe("Just wait until they see & hear me!");
  });

  it("parses date to YYYY-MM-DD", () => {
    const result = parseDetailedBlock(fullBlock);
    expect(result!.date).toBe("2026-03-30");
  });

  it("parses time from @ separator", () => {
    const result = parseDetailedBlock(fullBlock);
    expect(result!.startTime).toBe("18:45");
  });

  it("parses hares", () => {
    const result = parseDetailedBlock(fullBlock);
    expect(result!.hares).toBe("Didgeri-Do-Me");
  });

  it("parses start location", () => {
    const result = parseDetailedBlock(fullBlock);
    expect(result!.location).toBe("Coliseum Theatre   Carling Ave");
  });

  it("reads ON IN as the on-after, not the description (#4200)", () => {
    const result = parseDetailedBlock(fullBlock);
    expect(result!.onAfter).toBe("Lorenzo's Pizza, (just opposite at 3007)");
    expect(result!.description).toBe("Hash cash: $5");
  });

  it.each([
    ["ON IN: TBD\n", null],
    ["ON IN:\n", null], // not the next field
    ["ON IN:\nLorenzo's Pizza\n", "Lorenzo's Pizza"],
    ["", undefined],
  ])("%j gives onAfter %j", (line, expected) => {
    const block = fullBlock.replace(/ON IN:.*\n/, line);
    expect(parseDetailedBlock(block)!.onAfter).toBe(expected);
  });

  it.each([
    ["Notes:                Wear your tartan!", "Wear your tartan! | Hash cash: $5"],
    ["Note 1: Expect shiggy!\nNote 2: Bring a light", "Expect shiggy! Bring a light | Hash cash: $5"],
    [
      "Notes:                Forgot some appetizers? \nBring it!    No chips please.\nPlanning ahead    SIGN UP\n2254    Monday, 22 March    2027    NEED A HARE",
      "Forgot some appetizers? Bring it! No chips please. | Hash cash: $5",
    ],
    ["Start: Pub, please note: lot closes at 9", "Hash cash: $5"],
    ["Start: Pub Note: bring a lamp", "bring a lamp | Hash cash: $5"],
    ["Notes: Bring a gift\nMap: https://example.org/m", "Bring a gift | Hash cash: $5"],
  ])("reads the notes %j (#4200)", (notes, expected) => {
    expect(parseDetailedBlock(`${fullBlock}\n${notes}`)!.description).toBe(expected);
  });

  it("never takes a flowed-on 'Notes:' field as the title", () => {
    expect(parseDetailedBlock("R*n # 2246 Notes: Wear tartan\nWhen: Monday, 25 January 2027 @ 6:45 p.m.")!.title).toBeUndefined();
  });

  it("sets kennelTag to oh3-ca", () => {
    const result = parseDetailedBlock(fullBlock);
    expect(result!.kennelTags[0]).toBe("oh3-ca");
  });

  it("returns null when no R*n pattern found", () => {
    const result = parseDetailedBlock("Just some text without a run header");
    expect(result).toBeNull();
  });

  it("returns null when no When: field found", () => {
    const result = parseDetailedBlock("R*n # 2203  Title\nHares: Someone");
    expect(result).toBeNull();
  });

  it("parses block with Map link", () => {
    const blockWithMap = `R*n # 2206                Wet & Muddy Fun!
When:                        Monday, 20 April 2026 @ 6:45 p.m.
Hares:                       El Tucuche & La Touchée
Start:                       Jack Pine Parking Lot 9    Stony Swamp
Hash Cash:                   $5
Note 1:                      Expect shiggy!
ON IN:                       Big Mort's Little Pub,  2011 Robertson Rd.
Map:                         https://goo.gl/maps/FYEiY8a4Td7LDT1b6`;

    const result = parseDetailedBlock(blockWithMap);
    expect(result).not.toBeNull();
    expect(result!.locationUrl).toBe("https://goo.gl/maps/FYEiY8a4Td7LDT1b6");
    expect(result!.description).toContain("Expect shiggy!");
    expect(result!.onAfter).toBeTruthy();
  });

  it("handles TBD start location as undefined", () => {
    const block = `R*n # 2207
When:                        Monday, 27 March 2026 @ 6:45 p.m.
Hares:                       Multiple Entry
Start:                       TBD
Hash Cash:                   $$`;

    const result = parseDetailedBlock(block);
    expect(result).not.toBeNull();
    expect(result!.location).toBeUndefined();
  });

  it("defaults to 18:45 when no time after @", () => {
    const block = `R*n # 2204                Hare today
When:                        Monday, 6 April 2026
Hares:                       Someone`;

    const result = parseDetailedBlock(block);
    expect(result).not.toBeNull();
    expect(result!.startTime).toBe("18:45");
  });
});

// ---------------------------------------------------------------------------
// parsePlanningLine
// ---------------------------------------------------------------------------

describe("parsePlanningLine", () => {
  it("parses a planning line with hare name", () => {
    const result = parsePlanningLine("2210        Monday, 18 May                    2026           Alkasleezer");
    expect(result).not.toBeNull();
    expect(result!.runNumber).toBe(2210);
    expect(result!.date).toBe("2026-05-18");
    expect(result!.hares).toBe("Alkasleezer");
    expect(result!.kennelTags[0]).toBe("oh3-ca");
    expect(result!.startTime).toBe("18:45");
  });

  it("parses NEED A HARE as undefined hares", () => {
    const result = parsePlanningLine("2208        Monday, 4 May                    2026           NEED A HARE");
    expect(result).not.toBeNull();
    expect(result!.runNumber).toBe(2208);
    expect(result!.date).toBe("2026-05-04");
    expect(result!.hares).toBeUndefined();
  });

  it("parses planning line with compound hare names", () => {
    const result = parsePlanningLine("2213        Monday, 8 June                    2026           Tie Me Up & Clogged Nozzle");
    expect(result).not.toBeNull();
    expect(result!.runNumber).toBe(2213);
    expect(result!.date).toBe("2026-06-08");
    expect(result!.hares).toBe("Tie Me Up & Clogged Nozzle");
  });

  it("routes hare names to hares only, never title (#2492)", () => {
    const result = parsePlanningLine("2240        Monday, 14 December          2026           Beer Floaty & Dr Too Little");
    expect(result!.hares).toBe("Beer Floaty & Dr Too Little");
    expect(result!.title).toBeUndefined();
  });

  it.each([
    "A River runs through it!",
    "St David’s Day Run",
    "Halloween Pub Crawl",
    "27th Anniversary",
  ])("routes a theme to title only and clears hares: %s (#2492)", (theme) => {
    const result = parsePlanningLine(`2221        Monday, 3 August          2026           ${theme}`);
    expect(result!.title).toBe(theme);
    expect(result!.hares).toBeNull();
  });

  it.each([
    "Night Rider & Trail Mix",
    "Hash Slinging Slasher",
    "Full Moon Fever",
    "Mr 2 Times",
    "CT 3 score and 10", // ambiguous: no theme signal → hares (the safe direction)
  ])("keeps hare names that contain common hash words as hares: %s", (name) => {
    const result = parsePlanningLine(`2230        Monday, 12 October          2026           ${name}`);
    expect(result!.hares).toBe(name);
    expect(result!.title).toBeUndefined();
  });

  it("returns null for non-planning text", () => {
    const result = parsePlanningLine("Just some random text here");
    expect(result).toBeNull();
  });

  it("returns null for empty string", () => {
    const result = parsePlanningLine("");
    expect(result).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Oh3OttawaAdapter
// ---------------------------------------------------------------------------

describe("Oh3OttawaAdapter", () => {
  const adapter = new Oh3OttawaAdapter();

  const mockSource = {
    id: "test-oh3",
    url: "https://docs.google.com/document/d/1jGyBUKxOYkxrZg8WVfpBYDP84fbacanoX_TJuyCmtAI/pub",
  } as Parameters<typeof adapter.fetch>[0];

  // Freeze the clock at the fixtures' era so the windowed/year-inferred assertions never age out (#2066).
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-03-15T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("parses detailed event blocks and planning-ahead lines", async () => {
    vi.mocked(utils.fetchHTMLPage).mockResolvedValue({
      ok: true,
      html: "",
      $: cheerio.load(`
        <div id="contents"><div class="doc-content">
          <hr>
          <p>R*n # 2203                Just wait until they see &amp; hear me!</p>
          <p>When:                        Monday, 30 March 2026 @ 6:45 p.m.</p>
          <p>Hares:                       Didgeri-Do-Me</p>
          <p>Start:                       Coliseum Theatre   Carling Ave</p>
          <p>Hash Cash:                   $5</p>
          <hr>
          <p>R*n # 2204                Hare today, gone tomorrow!</p>
          <p>When:                        Monday, 6 April 2026 @ 6:45 p.m.</p>
          <p>Hares:                       Corkscrewer &amp; POG</p>
          <p>Start:                       20 Gervin Street, Nepean</p>
          <p>Hash Cash:                   $15</p>
          <hr>
          <p>Planning ahead</p>
          <p>2208        Monday, 4 May                    2026           NEED A HARE</p>
          <p>2210        Monday, 18 May                    2026           Alkasleezer</p>
        </div></div>
      `),
      structureHash: "abc123",
      fetchDurationMs: 200,
    } as FetchHTMLSuccess);

    const result = await adapter.fetch(mockSource);
    expect(result.errors).toHaveLength(0);

    // Should have 2 detailed + 2 planning = 4 events
    expect(result.events.length).toBeGreaterThanOrEqual(2);

    const run2203 = result.events.find((e) => e.runNumber === 2203);
    expect(run2203).toBeDefined();
    expect(run2203!.date).toBe("2026-03-30");
    expect(run2203!.hares).toBe("Didgeri-Do-Me");
    expect(run2203!.kennelTags[0]).toBe("oh3-ca");

    const run2204 = result.events.find((e) => e.runNumber === 2204);
    expect(run2204).toBeDefined();
    expect(run2204!.date).toBe("2026-04-06");
    expect(run2204!.hares).toBe("Corkscrewer & POG");
  });

  it("parses R*n detailed blocks that share a section with the planning one-liners (#1835/#1836)", async () => {
    // Live-doc shape: the detailed June blocks and the "Planning ahead"
    // one-liners live in ONE section (no <hr> between them). The old
    // planningMode gate dropped the detailed blocks (→ #2212–2216 CANCELLED).
    // Ampersands in both block shapes must survive verbatim (#1836).
    vi.mocked(utils.fetchHTMLPage).mockResolvedValue({
      ok: true,
      html: "",
      $: cheerio.load(`
        <div id="contents"><div class="doc-content">
          <hr>
          <p>Receding hare line</p>
          <hr>
          <p>R*n # 2213 Jakarta Me Off!</p>
          <p>When: Monday, 8 June 2026 @ 6:45 p.m.</p>
          <p>Hares: Tie Me Up &amp; Clogged Nozzle</p>
          <p>Start: TBD</p>
          <p>Hash Cash: $$</p>
          <p>R*n # 2214 Nice and Greecey!</p>
          <p>When: Monday, 15 June 2026 @ 6:45 p.m.</p>
          <p>Hares: Beer Floaty &amp; Dr Too Little</p>
          <p>Start: 42 Florence</p>
          <p>Hash Cash: $15</p>
          <p>Planning ahead</p>
          <p>2217        Monday, 6 July                    2026           Tie Me Up &amp; Clogged Nozzle</p>
          <p>2218        Monday, 13 July                 2026           Shredder</p>
          <p>2229        Monday, 28 September         2026           Finger Lickin' Good &amp; Nipoleon</p>
        </div></div>
      `),
      structureHash: "ampersand-mix",
      fetchDurationMs: 120,
    } satisfies FetchHTMLSuccess);

    const result = await adapter.fetch(mockSource);
    expect(result.errors).toHaveLength(0);

    // Detailed R*n blocks in the planning section are now parsed, with the
    // R*n-line title (not the hares) and ampersand hares preserved.
    const run2213 = result.events.find((e) => e.runNumber === 2213);
    expect(run2213).toBeDefined();
    expect(run2213!.date).toBe("2026-06-08");
    expect(run2213!.title).toBe("Jakarta Me Off!");
    expect(run2213!.hares).toBe("Tie Me Up & Clogged Nozzle");

    const run2214 = result.events.find((e) => e.runNumber === 2214);
    expect(run2214).toBeDefined();
    expect(run2214!.title).toBe("Nice and Greecey!");
    expect(run2214!.hares).toBe("Beer Floaty & Dr Too Little");

    // Planning one-liners: ampersand hare names land on the correct run (no
    // off-by-one shift) as HARES, with the title left for merge to synthesize
    // (#2492 — never copied into both title and hares).
    const run2217 = result.events.find((e) => e.runNumber === 2217);
    expect(run2217).toBeDefined();
    expect(run2217!.date).toBe("2026-07-06");
    expect(run2217!.hares).toBe("Tie Me Up & Clogged Nozzle");
    expect(run2217!.title).toBeUndefined();

    const run2218 = result.events.find((e) => e.runNumber === 2218);
    expect(run2218).toBeDefined();
    expect(run2218!.hares).toBe("Shredder");

    const run2229 = result.events.find((e) => e.runNumber === 2229);
    expect(run2229).toBeDefined();
    expect(run2229!.hares).toBe("Finger Lickin' Good & Nipoleon");
    expect(run2229!.title).toBeUndefined();
  });

  it("returns error when fetch fails", async () => {
    vi.mocked(utils.fetchHTMLPage).mockResolvedValue({
      ok: false,
      result: {
        events: [],
        errors: ["HTTP 500: Internal Server Error"],
        errorDetails: { fetch: [{ url: mockSource.url, status: 500, message: "HTTP 500" }] },
      },
    });

    const result = await adapter.fetch(mockSource);
    expect(result.events).toHaveLength(0);
    expect(result.errors).toContain("HTTP 500: Internal Server Error");
  });

  it("returns error when content div not found", async () => {
    vi.mocked(utils.fetchHTMLPage).mockResolvedValue({
      ok: true,
      html: "",
      $: cheerio.load("<html><body><p>No content div</p></body></html>"),
      structureHash: "xyz",
      fetchDurationMs: 100,
    } as FetchHTMLSuccess);

    const result = await adapter.fetch(mockSource);
    expect(result.events).toHaveLength(0);
    expect(result.errors).toContain("Could not find document content");
  });

  it("includes diagnostic context", async () => {
    vi.mocked(utils.fetchHTMLPage).mockResolvedValue({
      ok: true,
      html: "",
      $: cheerio.load(`<div id="contents"><div class="doc-content"><hr><p>empty</p></div></div>`),
      structureHash: "abc",
      fetchDurationMs: 150,
    } as FetchHTMLSuccess);

    const result = await adapter.fetch(mockSource);
    expect(result.diagnosticContext).toBeDefined();
    expect(result.diagnosticContext!.fetchMethod).toBe("google-doc-pub");
    expect(result.diagnosticContext!.fetchDurationMs).toBe(150);
  });
});
