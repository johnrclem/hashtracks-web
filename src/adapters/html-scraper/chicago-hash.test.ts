import { describe, it, expect, vi } from "vitest";
import * as cheerio from "cheerio";
import {
  parseRunNumber,
  parseDateFromText,
  parseBodyFields,
  parseTimeString,
  parseArticle,
} from "./chicago-hash";
import { ChicagoHashAdapter } from "./chicago-hash";

describe("parseRunNumber", () => {
  it("parses run number from standard title", () => {
    expect(parseRunNumber("CH3 #2580")).toBe(2580);
  });

  it("parses run number from title with event name", () => {
    expect(parseRunNumber("CH3 Run #2580 – Groundhog Day Hash")).toBe(2580);
  });

  it("parses run number from title with just hash symbol", () => {
    expect(parseRunNumber("#100")).toBe(100);
  });

  it("returns null for title without run number", () => {
    expect(parseRunNumber("Special Event Hash")).toBeNull();
  });

  it("returns null for empty string", () => {
    expect(parseRunNumber("")).toBeNull();
  });
});

describe("parseDateFromText", () => {
  it("parses full month name with comma", () => {
    expect(parseDateFromText("February 15, 2026")).toBe("2026-02-15");
  });

  it("parses abbreviated month", () => {
    expect(parseDateFromText("Feb 15, 2026")).toBe("2026-02-15");
  });

  it("parses without comma", () => {
    expect(parseDateFromText("March 5 2026")).toBe("2026-03-05");
  });

  it("parses single-digit day", () => {
    expect(parseDateFromText("January 3, 2026")).toBe("2026-01-03");
  });

  it("returns null for invalid month", () => {
    expect(parseDateFromText("Flob 15, 2026")).toBeNull();
  });

  it("returns null for missing year", () => {
    expect(parseDateFromText("February 15")).toBeNull();
  });
});

describe("parseTimeString", () => {
  it("parses 12-hour PM time", () => {
    expect(parseTimeString("2:00 PM")).toBe("14:00");
  });

  it("parses 12-hour AM time", () => {
    expect(parseTimeString("10:30 AM")).toBe("10:30");
  });

  it("parses 7:00 PM", () => {
    expect(parseTimeString("7:00 PM")).toBe("19:00");
  });

  it("parses lowercase am/pm", () => {
    expect(parseTimeString("7:30pm")).toBe("19:30");
  });

  it("handles 12:00 PM (noon)", () => {
    expect(parseTimeString("12:00 PM")).toBe("12:00");
  });

  it("handles 12:00 AM (midnight)", () => {
    expect(parseTimeString("12:00 AM")).toBe("00:00");
  });

  it("parses 24-hour format", () => {
    expect(parseTimeString("14:00")).toBe("14:00");
  });

  it("returns null for no time", () => {
    expect(parseTimeString("no time listed")).toBeNull();
  });
});

describe("parseBodyFields", () => {
  it("extracts all fields from full body text", () => {
    const body = "Venue: Joe's Bar, 123 Main St, Chicago  Hare: Speedy McFast  Event: Groundhog Day Hash  Hash Cash: $8  Transit: Take the Red Line to Fullerton";
    const result = parseBodyFields(body);
    expect(result.location).toBe("Joe's Bar, 123 Main St, Chicago");
    expect(result.hares).toBe("Speedy McFast");
    expect(result.eventName).toBe("Groundhog Day Hash");
    expect(result.hashCash).toBe("$8");
  });

  it("handles Hares (plural) label", () => {
    const body = "Venue: The Pub  Hares: Runner One and Runner Two  Hash Cash: $5";
    const result = parseBodyFields(body);
    expect(result.hares).toBe("Runner One and Runner Two");
  });

  it("extracts location from Where label", () => {
    const body = "Where: Lincoln Park  Hare: Fast Runner";
    const result = parseBodyFields(body);
    expect(result.location).toBe("Lincoln Park");
    expect(result.hares).toBe("Fast Runner");
  });

  it("extracts time from When label", () => {
    const body = "When: 2:00 PM  Venue: The Park  Hare: Someone";
    const result = parseBodyFields(body);
    expect(result.startTime).toBe("14:00");
  });

  it("returns empty fields for body without labels", () => {
    const body = "Just some random text about the hash";
    const result = parseBodyFields(body);
    expect(result.hares).toBeUndefined();
    expect(result.location).toBeUndefined();
  });

  it("handles body with only hare field", () => {
    const body = "Hare: Solo Runner";
    const result = parseBodyFields(body);
    expect(result.hares).toBe("Solo Runner");
    expect(result.location).toBeUndefined();
  });

  // ── #1467: leading-dash artifact strip ──

  it.each([
    {
      label: "leading '- ' inside colon-delimited Hares",
      body: "Hares: - Antiques Load Show & Ritalin Cum Bubble  Hash Cash: $10",
      expected: "Antiques Load Show & Ritalin Cum Bubble",
    },
    {
      label: "en-dash separator instead of colon (Memorial Day post format)",
      body: "Hares – Antiques Load Show & Ritalin Cum Bubble  Hash Cash: $10",
      expected: "Antiques Load Show & Ritalin Cum Bubble",
    },
    {
      label: "em-dash separator instead of colon",
      body: "Hares — Antiques Load Show & Ritalin Cum Bubble",
      expected: "Antiques Load Show & Ritalin Cum Bubble",
    },
    {
      label: "mixed leading bullets and dashes are all stripped",
      body: "Hares: –— • * Some Name",
      expected: "Some Name",
    },
    {
      label: "single hyphen separator (Hares - Name)",
      body: "Hares - Antiques Load Show",
      expected: "Antiques Load Show",
    },
  ])("strips leading dash/bullet artifact: $label (#1467)", ({ body, expected }) => {
    const result = parseBodyFields(body);
    expect(result.hares).toBe(expected);
    expect(result.hares).not.toMatch(/^[-–—•*\s]/);
  });

  it("strips leading dash from non-hare fields too (#1467 consistency)", () => {
    const body = "Venue: - The Pub  Hares: Someone  Hash Cash: - $5";
    const result = parseBodyFields(body);
    expect(result.location).toBe("The Pub");
    expect(result.hashCash).toBe("$5");
  });

  it("terminates dash-separated Hares at a subsequent dash-separated label (#1467 codex follow-up)", () => {
    // If the source escalates from "Hares –" to also using "Venue –", the
    // colon-only terminator would let Hares overrun into the next field.
    // The terminator lookahead now matches `(?:label)\s*[:–—-]` so Hares
    // stops at "Venue" even when the next separator is a dash. Venue value
    // extraction itself is still colon-only (opt-in per label), so it
    // stays undefined when the source uses a dash there — better to lose
    // a venue than to leak it into the hare list.
    const body = "Hares – Alice Venue – The Pub Hash Cash: $5";
    const result = parseBodyFields(body);
    expect(result.hares).toBe("Alice");
    expect(result.location).toBeUndefined();
    expect(result.hashCash).toBe("$5");
  });
});

// Live layout (Dec 2026): the post dates are set by hand to order the front
// page, and each run carries its real date in a body line (#3306).
const runArticle = (id: number, slug: string, heading: string, postDate: string, body: string) => `
  <article class="post-${id}">
    <header class="entry-header">
      <h2 class="entry-title"><a href="https://chicagohash.org/${slug}/" rel="bookmark">${heading}</a></h2>
    </header>
    <div class="entry-content">${body}</div>
    <footer class="entry-footer"><span class="posted-on"><time class="entry-date published" datetime="${postDate}">x</time></span></footer>
  </article>`;

const SAMPLE_HTML = `
<html>
<body>
<main>
${runArticle(1, "2025/03/01/welcome", "Welcome!", "2025-03-01T07:04:24-06:00",
  "<p><strong>Chicago Hash House Harriers</strong></p><p>Welcome to chicagohash.org, home of the Chicago Hash House Harriers.</p>")}
${runArticle(2, "2019/01/28/ch3-2622", "CH3 #2622", "2019-01-28T08:53:13-06:00", `
  <p><strong>Chicago Hash House Harriers Run #2622</strong></p>
  <p>Sunday, November 29, 2026 2:00 PM</p>
  <p><strong>Venue:&nbsp;</strong>Otto’s – 820 N. Damen Ave.<br>
  <strong>Hare:&nbsp;</strong>Oh Die Mark!<br>
  <strong>Event:&nbsp;</strong>Post-Thanksgiving<br>
  <strong>From the hare: </strong><br>
  <strong>Transit:&nbsp;</strong>Damen bus (Rt. 50) and Chicago bus (Rt. 66) are close<br>
  <strong>Hash Cash:</strong> $10<br>
  <strong>Shag Wagon:&nbsp;</strong>TBD</p>`)}
${runArticle(3, "2024/10/31/ch3-2627", "CH3 #2627", "2024-10-31T14:04:45-05:00", `
  <p><strong>Chicago Hash House Harriers Run #2627</strong></p>
  <p>Sunday, December 20, 2026 2:00 PM</p>
  <p><strong>Venue:&nbsp;</strong><br>
  <strong>Hare:&nbsp;</strong>Hare needed – Please consider volunteering!<br>
  <strong>Event:&nbsp;</strong><br>
  <strong>From the hare: </strong><br>
  <strong>Hash Cash:</strong> $10</p>`)}
${runArticle(4, "2019/01/20/chicago-marathon-ch3-beer-stop", "Chicago Marathon CH3 Beer Stop", "2019-01-20T10:00:00-06:00", `
  <p><strong>Chicago Hash House Harriers – Our beer stop for the marathon racists</strong></p>
  <p>Sunday, October 11, 2025, 9:30 AM</p>
  <p><strong>Venue:</strong> At the corner, or slightly north of 35th St. &amp; Indiana Ave.</p>`)}
${runArticle(5, "2019/01/18/ch3-2613", "CH3 #2613", "2019-01-18T10:00:00-06:00", `
  <p>Chicago Hash House Harriers Run #2613</p>
  <p>Sunday, September 27, 2026 1:00 PM &lt;&lt; EARLY START!</p>
  <p>Venue: Cove Lounge – 1750 E. 55th St. Hares: Bert & Meat Event: Chicago Half Marathon Hash Cash: $10</p>`)}
</main>
</body>
</html>
`;

const SAMPLE_HTML_PAGE2 = `
<html>
<body>
<main>
${runArticle(6, "2019/01/01/ch3-2578", "CH3 #2578", "2019-01-01T10:00:00-06:00", `
  <p>Sunday, January 25, 2026 2:00 PM</p>
  <p><strong>Venue:</strong> North Side Pub<br><strong>Hare:</strong> Charlie<br><strong>Hash Cash:</strong> $7</p>`)}
</main>
</body>
</html>
`;

describe("parseArticle", () => {
  const $ = cheerio.load(SAMPLE_HTML);
  const articles = $("article");

  it("dates a run from its body line, not the post date (#3306)", () => {
    const event = parseArticle($, articles.eq(1), "https://chicagohash.org/");
    expect(event).toEqual({
      date: "2026-11-29",
      kennelTags: ["ch3"],
      runNumber: 2622,
      title: "Post-Thanksgiving",
      hares: "Oh Die Mark!",
      location: "Otto’s – 820 N. Damen Ave.",
      locationUrl: expect.stringContaining("google.com/maps"),
      startTime: "14:00",
      sourceUrl: "https://chicagohash.org/2019/01/28/ch3-2622/",
      description: "Post-Thanksgiving. Hash Cash: $10",
    });
  });

  it("leaves empty labels empty and drops an open hare slot", () => {
    const event = parseArticle($, articles.eq(2), "https://chicagohash.org/");
    expect(event?.date).toBe("2026-12-20");
    expect(event?.runNumber).toBe(2627);
    expect(event?.title).toBeUndefined();
    expect(event?.hares).toBeUndefined();
    expect(event?.location).toBeUndefined();
    expect(event?.description).toBe("Hash Cash: $10");
  });

  it("splits labels that run together on one line", () => {
    const event = parseArticle($, articles.eq(4), "https://chicagohash.org/");
    expect(event?.date).toBe("2026-09-27");
    expect(event?.startTime).toBe("13:00");
    expect(event?.location).toBe("Cove Lounge – 1750 E. 55th St.");
    expect(event?.hares).toBe("Bert & Meat");
    expect(event?.title).toBe("Chicago Half Marathon");
  });

  it("returns null for a post that is not a run", () => {
    expect(parseArticle($, articles.eq(0), "https://chicagohash.org/")).toBeNull();
  });

  it("returns null for a post without a run number", () => {
    // Its date line also names the wrong weekday: Oct 11, 2025 was a Saturday.
    expect(parseArticle($, articles.eq(3), "https://chicagohash.org/")).toBeNull();
  });

  it("reads a date line from a block other than <p>", () => {
    const html = runArticle(10, "x/ch3-2630", "CH3 #2630", "2019-01-01T10:00:00-06:00",
      "<h4>Sunday, January 3, 2027 2:00 PM</h4><div><strong>Venue:</strong> Otto’s</div>");
    const $one = cheerio.load(html);
    const event = parseArticle($one, $one("article").first(), "https://chicagohash.org/");
    expect(event?.date).toBe("2027-01-03");
    expect(event?.location).toBe("Otto’s");
  });

  const parseOne = (heading: string, body: string) => {
    const $one = cheerio.load(runArticle(12, "x/post", heading, "2019-01-01T10:00:00-06:00", body));
    return parseArticle($one, $one("article").first(), "https://chicagohash.org/");
  };

  it("keeps a dated run whose heading lost its '#'", () => {
    const event = parseOne("CH3 2630", "<p>Sunday, January 3, 2027 2:00 PM</p><p><strong>Hare:</strong> Charlie</p>");
    expect(event?.date).toBe("2027-01-03");
    expect(event?.runNumber).toBeUndefined();
    expect(event?.hares).toBe("Charlie");
  });

  it("reads a run number with a space after the '#'", () => {
    const event = parseOne("CH3 # 2630", "<p>Sunday, January 3, 2027 2:00 PM</p><p><strong>Venue:</strong> Otto’s</p>");
    expect(event?.runNumber).toBe(2630);
  });

  it("returns null for a dated post with no run number, hare or venue", () => {
    expect(parseOne("Holiday Party", "<p>Sunday, January 3, 2027 2:00 PM</p><p>Come party with us</p>")).toBeNull();
  });

  it("returns null when the weekday contradicts the date", () => {
    const html = runArticle(9, "x/ch3-2599", "CH3 #2599", "2019-01-01T10:00:00-06:00", "<p>Saturday, June 21, 2026 2:00 PM</p>");
    const $one = cheerio.load(html);
    expect(parseArticle($one, $one("article").first(), "https://chicagohash.org/")).toBeNull();
  });
});

describe("ChicagoHashAdapter.fetch", () => {
  it("parses sample HTML and returns events", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(SAMPLE_HTML, { status: 200 }),
    );

    const adapter = new ChicagoHashAdapter();
    const result = await adapter.fetch({
      id: "test",
      url: "https://chicagohash.org/",
    } as never);

    expect(result.events).toHaveLength(3);
    expect(result.errors).toHaveLength(0);
    expect(result.errorDetails).toBeUndefined();
    expect(result.structureHash).toBeDefined();
    expect(result.diagnosticContext).toMatchObject({
      pagesFetched: 1,
      eventsParsed: 3,
      skippedPosts: ["Welcome!", "Chicago Marathon CH3 Beer Stop"],
    });

    vi.restoreAllMocks();
  });

  it("reports a numbered post it cannot date as a parse error", async () => {
    const broken = runArticle(11, "x/ch3-2631", "CH3 #2631", "2019-01-01T10:00:00-06:00",
      "<p>Saturday, January 10, 2027 2:00 PM</p>");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(SAMPLE_HTML.replace("</main>", `${broken}</main>`), { status: 200 }),
    );

    const result = await new ChicagoHashAdapter().fetch({ id: "test", url: "https://chicagohash.org/" } as never);

    expect(result.events).toHaveLength(3);
    expect(result.errorDetails?.parse).toHaveLength(1);
    expect(result.errorDetails!.parse![0].error).toContain("CH3 #2631");
    expect(result.diagnosticContext).toMatchObject({ skippedPosts: ["Welcome!", "Chicago Marathon CH3 Beer Stop"] });

    vi.restoreAllMocks();
  });

  it("follows pagination links", async () => {
    const page1Html = SAMPLE_HTML.replace(
      "</main>",
      '<nav><a class="next" href="/page/2/">Older posts</a></nav></main>',
    );

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(page1Html, { status: 200 }))
      .mockResolvedValueOnce(new Response(SAMPLE_HTML_PAGE2, { status: 200 }));

    const adapter = new ChicagoHashAdapter();
    const result = await adapter.fetch({
      id: "test",
      url: "https://chicagohash.org/",
    } as never);

    expect(result.events).toHaveLength(4); // 3 from page 1 + 1 from page 2
    expect(result.diagnosticContext).toMatchObject({
      pagesFetched: 2,
      eventsParsed: 4,
    });

    vi.restoreAllMocks();
  });

  it("reports error when later page fails with HTTP error", async () => {
    const page1Html = SAMPLE_HTML.replace(
      "</main>",
      '<nav><a class="next" href="/page/2/">Older posts</a></nav></main>',
    );

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(page1Html, { status: 200 }))
      .mockResolvedValueOnce(new Response("Server Error", { status: 500, statusText: "Internal Server Error" }));

    const adapter = new ChicagoHashAdapter();
    const result = await adapter.fetch({
      id: "test",
      url: "https://chicagohash.org/",
    } as never);

    // Should still have page 1 events
    expect(result.events).toHaveLength(3);
    // But errors array must be non-empty so scrape pipeline sees the failure
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errorDetails?.fetch).toHaveLength(1);
    expect(result.errorDetails!.fetch![0].status).toBe(500);

    vi.restoreAllMocks();
  });

  it("reports error when later page fails with network error", async () => {
    const page1Html = SAMPLE_HTML.replace(
      "</main>",
      '<nav><a class="next" href="/page/2/">Older posts</a></nav></main>',
    );

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(page1Html, { status: 200 }))
      .mockRejectedValueOnce(new Error("Connection reset"));

    const adapter = new ChicagoHashAdapter();
    const result = await adapter.fetch({
      id: "test",
      url: "https://chicagohash.org/",
    } as never);

    expect(result.events).toHaveLength(3);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]).toContain("Connection reset");
    expect(result.errorDetails?.fetch).toHaveLength(1);

    vi.restoreAllMocks();
  });

  it("returns fetch error on network failure", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
      new Error("Network error"),
    );

    const adapter = new ChicagoHashAdapter();
    const result = await adapter.fetch({
      id: "test",
      url: "https://chicagohash.org/",
    } as never);

    expect(result.events).toHaveLength(0);
    expect(result.errors).toHaveLength(1);
    expect(result.errorDetails?.fetch).toHaveLength(1);

    vi.restoreAllMocks();
  });

  it("returns fetch error on HTTP error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Forbidden", { status: 403, statusText: "Forbidden" }),
    );

    const adapter = new ChicagoHashAdapter();
    const result = await adapter.fetch({
      id: "test",
      url: "https://chicagohash.org/",
    } as never);

    expect(result.events).toHaveLength(0);
    expect(result.errorDetails?.fetch?.[0].status).toBe(403);

    vi.restoreAllMocks();
  });

  it("uses default URL when source URL is empty", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(SAMPLE_HTML, { status: 200 }),
    );

    const adapter = new ChicagoHashAdapter();
    await adapter.fetch({ id: "test", url: "" } as never);

    expect(fetchSpy).toHaveBeenCalledWith(
      "https://chicagohash.org/",
      expect.any(Object),
    );

    vi.restoreAllMocks();
  });
});
