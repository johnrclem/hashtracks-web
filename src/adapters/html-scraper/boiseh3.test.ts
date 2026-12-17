import { describe, it, expect, vi, beforeEach } from "vitest";
import { BoiseH3Adapter, parseBoiseH3Page } from "./boiseh3";

// Static fixture: captures the live home-page event block structure as of 2026-05-28.
// Wix wraps each content block in a [data-testid="richTextElement"] div; the
// adapter climbs to that container before calling .nextAll() so siblings are found.
const SAMPLE_HTML = `
<html>
<head><meta name="generator" content="Wix.com Website Builder" /></head>
<body>
<div data-testid="mesh-container-content">
  <div data-testid="richTextElement">
    <h1>Hash #1993 - Memorial Day Hash!</h1>
  </div>
  <div data-testid="richTextElement">
    <p>Monday, 05/25/2026 6:40 PM</p>
  </div>
  <div data-testid="richTextElement">
    <p>Castle Hills Park  5350 N Eugene St, Boise</p>
  </div>
  <div data-testid="richTextElement">
    <p>Trail: A to A</p>
  </div>
  <div data-testid="richTextElement">
    <p>Bring:  &#9679; $7 Hash Cash<br/>&#9679; Virgins<br/>&#9679; Wayward Hashers<br/>&#9679; Hashit<br/>&#9679; Hash Artifacts</p>
  </div>
  <div data-testid="richTextElement">
    <p>Hare: Stage Slut</p>
  </div>
  <div data-testid="richTextElement">
    <h2>We need Hares!</h2>
  </div>
  <p>Want to hare? Contact us!</p>
</div>
</body>
</html>
`;

// No-event fixture: page loads but no upcoming-hash heading present
const NO_EVENT_HTML = `
<html>
<head><meta name="generator" content="Wix.com Website Builder" /></head>
<body>
<h1>Welcome to Boise H3</h1>
<p>Check back soon for the next run!</p>
</body>
</html>
`;

function mockSource(url: string): Parameters<BoiseH3Adapter["fetch"]>[0] {
  return { id: "test", url } as Parameters<BoiseH3Adapter["fetch"]>[0];
}

describe("parseBoiseH3Page", () => {
  it("parses run number from heading", () => {
    const { event } = parseBoiseH3Page(SAMPLE_HTML, "https://www.boiseh3.org");
    expect(event).not.toBeNull();
    expect(event!.runNumber).toBe(1993);
  });

  it("parses title from heading", () => {
    const { event } = parseBoiseH3Page(SAMPLE_HTML, "https://www.boiseh3.org");
    expect(event!.title).toBe("Memorial Day Hash!");
  });

  it("parses date as YYYY-MM-DD", () => {
    const { event } = parseBoiseH3Page(SAMPLE_HTML, "https://www.boiseh3.org");
    expect(event!.date).toBe("2026-05-25");
  });

  it("parses start time as HH:MM (24h)", () => {
    const { event } = parseBoiseH3Page(SAMPLE_HTML, "https://www.boiseh3.org");
    expect(event!.startTime).toBe("18:40");
  });

  it("includes venue name in location", () => {
    const { event } = parseBoiseH3Page(SAMPLE_HTML, "https://www.boiseh3.org");
    expect(event!.location).toContain("Castle Hills Park");
  });

  it("includes street address in location", () => {
    const { event } = parseBoiseH3Page(SAMPLE_HTML, "https://www.boiseh3.org");
    expect(event!.location).toContain("5350 N Eugene St");
  });

  it("parses hare name", () => {
    const { event } = parseBoiseH3Page(SAMPLE_HTML, "https://www.boiseh3.org");
    expect(event!.hares).toBe("Stage Slut");
  });

  it("sets kennelTags to boiseh3", () => {
    const { event } = parseBoiseH3Page(SAMPLE_HTML, "https://www.boiseh3.org");
    expect(event!.kennelTags).toEqual(["boiseh3"]);
  });

  it("sets sourceUrl to the fetch URL", () => {
    const { event } = parseBoiseH3Page(SAMPLE_HTML, "https://www.boiseh3.org");
    expect(event!.sourceUrl).toBe("https://www.boiseh3.org");
  });

  it("does not include Bring boilerplate in location or hares", () => {
    const { event } = parseBoiseH3Page(SAMPLE_HTML, "https://www.boiseh3.org");
    expect(event!.location).not.toContain("$7 Hash Cash");
    expect(event!.hares).not.toContain("Virgins");
  });

  it("ignores Wix zero-width-space padding blocks (no '\u200B' location or hares)", () => {
    const html = `
      <div data-testid="richTextElement"><h1>Hash #2016</h1></div>
      <div data-testid="richTextElement"><p>Monday, 11/2/2026, 6:40 PM</p></div>
      <div data-testid="richTextElement"><p><span class="wixGuard">\u200B</span></p></div>
      <div data-testid="richTextElement"><p>Hares: Himroid \u200B</p></div>`;
    const { event } = parseBoiseH3Page(html, "https://www.boiseh3.org");
    expect(event?.location).toBeUndefined();
    expect(event?.hares).toBe("Himroid");
  });

  it("returns null event with error when no hash heading found", () => {
    const { event, error } = parseBoiseH3Page(NO_EVENT_HTML, "https://www.boiseh3.org");
    expect(event).toBeNull();
    expect(error).toBeDefined();
    expect(error).toContain("no upcoming-hash heading");
  });
});

describe("BoiseH3Adapter.fetch", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("returns parsed event on 200 response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(SAMPLE_HTML, { status: 200 }),
    );

    const adapter = new BoiseH3Adapter();
    const result = await adapter.fetch(mockSource("https://www.boiseh3.org"));

    expect(result.events).toHaveLength(1);
    expect(result.errors).toHaveLength(0);
    expect(result.structureHash).toBeDefined();
    expect(result.events[0].runNumber).toBe(1993);
    expect(result.events[0].date).toBe("2026-05-25");
    expect(result.events[0].kennelTags[0]).toBe("boiseh3");
  });

  it("returns error result on HTTP 404", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Not Found", { status: 404 }),
    );

    const adapter = new BoiseH3Adapter();
    const result = await adapter.fetch(mockSource("https://www.boiseh3.org"));

    expect(result.events).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("returns error result on network failure", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
      new Error("ECONNREFUSED"),
    );

    const adapter = new BoiseH3Adapter();
    const result = await adapter.fetch(mockSource("https://www.boiseh3.org"));

    expect(result.events).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("returns empty events with errors when page has no hash heading", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(NO_EVENT_HTML, { status: 200 }),
    );

    const adapter = new BoiseH3Adapter();
    const result = await adapter.fetch(mockSource("https://www.boiseh3.org"));

    expect(result.events).toHaveLength(0);
    expect(result.errors.length).toBeGreaterThan(0);
  });
});

describe("parseBoiseH3Page — inline hare in the heading (#2821)", () => {
  const page = (body: string) => `<div data-testid="richTextElement"><h1>Hash #2018-Westys players club&nbsp; Hare: Bookocker spaniel</h1></div>
    <div data-testid="richTextElement"><p>Monday, 11/9/2026, 6:40 PM</p></div>${body}`;

  it("keeps the hare out of the title and prefers the body line", () => {
    const { event } = parseBoiseH3Page(page(`<div data-testid="richTextElement"><p>Hare: boococker spaniel</p></div>`), "https://www.boiseh3.org");
    expect(event?.title).toBe("Westys players club");
    expect(event?.hares).toBe("boococker spaniel");
  });

  it("leaves no title when the heading names only the hare", () => {
    const html = `<div data-testid="richTextElement"><h1>Hash #2019 - Hare: Foo</h1></div><div data-testid="richTextElement"><p>Monday, 11/16/2026, 6:40 PM</p></div>`;
    const { event } = parseBoiseH3Page(html, "https://www.boiseh3.org");
    expect(event?.title).toBeUndefined();
    expect(event?.hares).toBe("Foo");
  });

  it("falls back to the heading's hare when the body has none", () => {
    expect(parseBoiseH3Page(page(""), "https://www.boiseh3.org").event?.hares).toBe("Bookocker spaniel");
  });
});

// 2026-11-12 live shape (trimmed): the venue moved into the heading as <br> lines.
describe("parseBoiseH3Page — venue lines inside the heading", () => {
  const html = `
<div data-testid="richTextElement"><h1 class="font_0"><span>Hash #2019-a real Rakeish event<br>
casa de Silver Fairy<br>
&nbsp;1920 18th St Boise 83702<br>
On after we will be in the garage, probably dog friendly,&nbsp;<br>
bring: hash cash, a rake to help with leaves, artifacts, Cranium lamps.&nbsp;</span></h1></div>
<div data-testid="richTextElement"><p>Monday, 11/16/2026, 6:40 PM</p></div>
<div data-testid="richTextElement"><p>&#8203;</p></div>
<div data-testid="richTextElement"><p>Trail: A to A</p></div>
<div data-testid="richTextElement"><p>Bring:<br>&#9679; $7 Hash Cash<br>&#9679; Virgins</p><p>&#8203;Rakes</p></div>
<div data-testid="richTextElement"><p>Hare:Silver Fairy</p></div>
<div data-testid="richTextElement"><h1>We need Hares!&nbsp;</h1></div>`;
  const { event } = parseBoiseH3Page(html, "https://www.boiseh3.org");

  it("takes the title from the heading's first line only", () => {
    expect(event?.runNumber).toBe(2019);
    expect(event?.title).toBe("a real Rakeish event");
  });

  it("reads the venue from the heading lines, skipping the on-after and bring notes", () => {
    expect(event?.location).toBe("casa de Silver Fairy, 1920 18th St Boise 83702");
  });

  it("still reads the date, time and hare from the blocks below", () => {
    expect(event).toMatchObject({ date: "2026-11-16", startTime: "18:40", hares: "Silver Fairy" });
  });
});

describe("parseBoiseH3Page — prose after a heading note", () => {
  it("keeps prose after the first note out of the location but still reads a date there", () => {
    const html = `
<div data-testid="richTextElement"><h1>Hash #2020-Pub crawl<br>Bar X<br>bring: a torch<br>Wear pink<br>Monday, 11/23/2026, 6:40 PM</h1></div>
<div data-testid="richTextElement"><p>Hare: Someone</p></div>`;
    const { event } = parseBoiseH3Page(html, "https://www.boiseh3.org");
    expect(event).toMatchObject({ location: "Bar X", date: "2026-11-23", startTime: "18:40", hares: "Someone" });
  });
});

describe("parseBoiseH3Page — December 2026 headings (#3366, #3367)", () => {
  it("splits a trailing '-Hares:' segment off the title", () => {
    const html = `<div data-testid="richTextElement"><h1>Hash #2022-Chanukah Hash-Hares: CockonCall,&amp;Lou Gags Me Disease</h1></div>
      <div data-testid="richTextElement"><p>Sunday, 12/7/2026, 2:00 PM</p></div>
      <div data-testid="richTextElement"><p>Trail Boise</p></div>
      <div data-testid="richTextElement"><p>dog friendly But No Dogs at On IN/Circle.</p></div>
      <div data-testid="richTextElement"><p>Location:McClearys 9155 W.State St. Garden City ID.</p></div>`;
    const { event } = parseBoiseH3Page(html, "https://www.boiseh3.org");
    expect(event?.title).toBe("Chanukah Hash");
    expect(event?.hares).toBe("CockonCall, Lou Gags Me Disease");
    expect(event?.location).toBe("McClearys 9155 W.State St. Garden City ID");
  });

  it("reads a leading 'Hare NAME-' segment as the hare, and the hash cash (live 2026-12-17)", () => {
    const html = `<div data-testid="richTextElement"><h1><span>Hash #2023-Hare K925!!-Christmas Lights hash!!!</span><br>
Beers Sports bar-9140 W Emerald St, Ste,103 Boise ID</h1></div>
      <div data-testid="richTextElement"><p>Monday, 12/14/2026, 6:40 PM</p></div>
      <div data-testid="richTextElement"><p>Trail: A to A</p></div>
      <div data-testid="richTextElement"><p>Bring:</p><p>●Lights!!!!</p><p>● $7 Hash Cash</p></div>`;
    const { event } = parseBoiseH3Page(html, "https://www.boiseh3.org");
    expect(event).toMatchObject({
      runNumber: 2023,
      title: "Christmas Lights hash!!!",
      hares: "K925",
      location: "Beers Sports bar-9140 W Emerald St, Ste,103 Boise ID",
      cost: "$7",
      startTime: "18:40",
    });
  });

  it("keeps a heading that only starts with the word Hare as the title", () => {
    const html = `<div data-testid="richTextElement"><h1>Hash #2030-Hare and Hounds Pub Crawl - Downtown</h1></div>
      <div data-testid="richTextElement"><p>Sunday, 1/10/2027, 2:00 PM</p></div>`;
    const { event } = parseBoiseH3Page(html, "https://www.boiseh3.org");
    expect(event?.title).toBe("Hare and Hounds Pub Crawl - Downtown");
    expect(event?.hares).toBeUndefined();
  });
});

