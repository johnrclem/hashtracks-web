import { describe, it, expect, vi, afterEach } from "vitest";
import {
  parseSFH3Date,
  extractLocationUrl,
  parseHarelineRows,
  parseSFH3DetailPage,
  isGenericSFH3Title,
  enrichSFH3Events,
  markSFH3SeriesMembership,
} from "./sfh3";
import { SFH3Adapter } from "./sfh3";
import { splitSFH3AfterFields } from "./sfh3-detail-enrichment";
import type { RawEventData } from "../types";

describe("parseSFH3Date", () => {
  it("parses M/D/YYYY format", () => {
    expect(parseSFH3Date("3/3/2026")).toBe("2026-03-03");
  });

  it("parses MM/DD/YYYY format", () => {
    expect(parseSFH3Date("03/03/2026")).toBe("2026-03-03");
  });

  it("parses day-of-week prefixed date", () => {
    expect(parseSFH3Date("Monday 3/3/2026")).toBe("2026-03-03");
  });

  it("parses abbreviated day-of-week", () => {
    expect(parseSFH3Date("Mon 3/3/2026")).toBe("2026-03-03");
  });

  it("parses 12/31/2025", () => {
    expect(parseSFH3Date("Tuesday 12/31/2025")).toBe("2025-12-31");
  });

  it("returns null for empty string", () => {
    expect(parseSFH3Date("")).toBeNull();
  });

  it("returns null for text without a date", () => {
    expect(parseSFH3Date("No date here")).toBeNull();
  });

  it("returns null for invalid month", () => {
    expect(parseSFH3Date("13/1/2026")).toBeNull();
  });

  it("returns null for invalid day", () => {
    expect(parseSFH3Date("1/32/2026")).toBeNull();
  });
});

describe("extractLocationUrl", () => {
  it("extracts Google Maps URL", () => {
    const html = '<a href="https://maps.google.com/?q=37.7694,-122.4862">Golden Gate Park</a>';
    expect(extractLocationUrl(html)).toBe("https://maps.google.com/?q=37.7694,-122.4862");
  });

  it("extracts Google Maps URL with different domain", () => {
    const html = '<a href="https://www.google.com/maps/place/37.7694,-122.4862">Location</a>';
    expect(extractLocationUrl(html)).toBe("https://www.google.com/maps/place/37.7694,-122.4862");
  });

  it("returns undefined for non-maps link", () => {
    const html = '<a href="https://example.com">Some Link</a>';
    expect(extractLocationUrl(html)).toBeUndefined();
  });

  it("returns undefined for plain text (no link)", () => {
    expect(extractLocationUrl("Golden Gate Park")).toBeUndefined();
  });

  it("returns undefined for empty string", () => {
    expect(extractLocationUrl("")).toBeUndefined();
  });
});

const SAMPLE_HTML = `
<html>
<body>
<table>
  <thead>
    <tr>
      <th>Run#</th>
      <th>When</th>
      <th>Hare</th>
      <th>Where</th>
      <th>What</th>
    </tr>
  </thead>
  <tbody>
    <tr>
      <td><a href="/runs/1234">2302</a></td>
      <td>Monday 3/3/2026</td>
      <td>Trail Blazer</td>
      <td><a href="https://maps.google.com/?q=37.7694,-122.4862">Golden Gate Park</a></td>
      <td>SFH3 #2302: A Very Heated Rivalry</td>
    </tr>
    <tr>
      <td><a href="/runs/1235">1700</a></td>
      <td>Thursday 3/6/2026</td>
      <td>Captain Hash</td>
      <td><a href="https://maps.google.com/?q=37.77,-122.43">Alamo Square</a></td>
      <td>GPH3 #1700</td>
    </tr>
    <tr>
      <td><a href="/runs/1236">1160</a></td>
      <td>Sunday 3/9/2026</td>
      <td>Muddy Buddy</td>
      <td>Lake Merritt</td>
      <td>EBH3 #1160: East Bay Sunday Funday</td>
    </tr>
    <tr>
      <td><a href="/runs/1237">562</a></td>
      <td>Thursday 3/13/2026</td>
      <td>Beer Hunter</td>
      <td><a href="https://maps.google.com/?q=37.35,-121.94">San Jose</a></td>
      <td>FHAC-U #562: Pub Crawl Edition</td>
    </tr>
    <tr>
      <td><a href="/runs/1238">292</a></td>
      <td>Saturday 3/15/2026</td>
      <td></td>
      <td></td>
      <td>Marin H3 #292</td>
    </tr>
  </tbody>
</table>
</body>
</html>
`;

describe("parseHarelineRows", () => {
  it("parses all rows from sample HTML", () => {
    const rows = parseHarelineRows(SAMPLE_HTML);
    expect(rows).toHaveLength(5);
  });

  it("extracts run numbers from first column", () => {
    const rows = parseHarelineRows(SAMPLE_HTML);
    expect(rows[0].runNumber).toBe(2302);
    expect(rows[1].runNumber).toBe(1700);
    expect(rows[2].runNumber).toBe(1160);
  });

  it("extracts date text from second column", () => {
    const rows = parseHarelineRows(SAMPLE_HTML);
    expect(rows[0].dateText).toBe("Monday 3/3/2026");
    expect(rows[1].dateText).toBe("Thursday 3/6/2026");
  });

  it("extracts hare from third column", () => {
    const rows = parseHarelineRows(SAMPLE_HTML);
    expect(rows[0].hare).toBe("Trail Blazer");
    expect(rows[1].hare).toBe("Captain Hash");
  });

  it("handles empty hare column", () => {
    const rows = parseHarelineRows(SAMPLE_HTML);
    expect(rows[4].hare).toBeUndefined();
  });

  it("extracts location text from fourth column", () => {
    const rows = parseHarelineRows(SAMPLE_HTML);
    expect(rows[0].locationText).toBe("Golden Gate Park");
    expect(rows[2].locationText).toBe("Lake Merritt");
  });

  it("extracts Google Maps URL from location cell", () => {
    const rows = parseHarelineRows(SAMPLE_HTML);
    expect(rows[0].locationUrl).toBe("https://maps.google.com/?q=37.7694,-122.4862");
  });

  it("returns undefined locationUrl when no maps link", () => {
    const rows = parseHarelineRows(SAMPLE_HTML);
    expect(rows[2].locationUrl).toBeUndefined();
  });

  it("extracts title from fifth column", () => {
    const rows = parseHarelineRows(SAMPLE_HTML);
    expect(rows[0].title).toBe("SFH3 #2302: A Very Heated Rivalry");
    expect(rows[1].title).toBe("GPH3 #1700");
  });

  it("extracts detail page URL from run number link", () => {
    const rows = parseHarelineRows(SAMPLE_HTML);
    expect(rows[0].detailUrl).toBe("/runs/1234");
    expect(rows[1].detailUrl).toBe("/runs/1235");
  });

  it("returns empty array for HTML without a table", () => {
    const rows = parseHarelineRows("<html><body><p>No table</p></body></html>");
    expect(rows).toHaveLength(0);
  });

  it("parses class-tagged rows from the live MultiHash layout", () => {
    // Mirrors the real sfh3.com/runs?kennels=all structure: a wrapper layout
    // table containing a nested data table whose cells are class-tagged.
    // Also asserts we skip the "(No #)" sentinel, handle empty title cells
    // (enrichment fills these later), and ignore the wrapper table entirely.
    const html = `
      <table><tbody><tr id="main"><td>wrapper layout table</td></tr>
        <tr><td>
          <table>
            <thead><tr>
              <th class="kennel">Kennel</th><th class="number">R*n</th>
              <th class="day">When</th><th class="hare">Hare</th>
              <th class="day">Where</th><th class="day">What</th>
            </tr></thead>
            <tbody>
              <tr>
                <td class="kennel">GPH3</td>
                <td class="number"><a href="/runs/6495">#1702</a></td>
                <td class="time">Thu, Apr 9, 6:15 pm</td>
                <td class="hare"><a href="/users/336">Pastel Gazelle</a></td>
                <td class="location"><a href="https://maps.google.com/?q=37.77,-122.51">301 Great Hwy</a></td>
                <td class="name">Bitchin' on the Beach</td>
              </tr>
              <tr>
                <td class="kennel">26.2H3</td>
                <td class="number"><a href="/runs/6478">#7</a></td>
                <td class="time">Sat, Aug 15, 10:00 am</td>
                <td class="hare">Lost in Fourskin, Who's Your Daddy, 30-Grit</td>
                <td class="location"><a href="https://maps.google.com/?q=37.79,-122.39">Sue Bierman Park</a></td>
                <td class="name"></td>
              </tr>
              <tr>
                <td class="kennel">Hand Pump Workday</td>
                <td class="number">(No #)</td>
                <td class="time">Sat, May 2, 9:30 am</td>
                <td class="hare">None yet</td>
                <td class="location">McLaren Park</td>
                <td class="name"></td>
              </tr>
            </tbody>
          </table>
        </td></tr>
      </tbody></table>
    `;
    const rows = parseHarelineRows(html);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      kennelTag: "GPH3",
      runNumber: 1702,
      dateText: "Thu, Apr 9, 6:15 pm",
      hare: "Pastel Gazelle",
      locationText: "301 Great Hwy",
      title: "Bitchin' on the Beach",
      detailUrl: "/runs/6495",
    });
    expect(rows[1]).toMatchObject({
      kennelTag: "26.2H3",
      runNumber: 7,
      title: "",
      detailUrl: "/runs/6478",
    });
    // "(No #)" sentinel → runNumber absent
    expect(rows[2].runNumber).toBeUndefined();
    expect(rows[2].kennelTag).toBe("Hand Pump Workday");
  });

  it("(#1291) extracts the GPH3 trail name from unquoted class= attributes (live markup)", () => {
    // The live sfh3.com/runs?kennels=all emits UNQUOTED class attributes
    // (`<td class=kennel>`), verified 2026-06-08. The "What" column carries the
    // trail name the kennels=all .ics SUMMARY strips — this is the title the
    // higher-trust hareline source surfaces on the canonical event (#1291).
    const html = `
      <table><tbody>
        <tr>
          <td class=kennel>GPH3</td>
          <td class=number><a href="/runs/6558">#1711</a></td>
          <td class=time>Thu, Jun 11, 6:15 pm</td>
          <td class=hare>Udder Moron</td>
          <td class=location>San Francisco Lawn Bowling Club parking lot Golden Gate Park</td>
          <td class=name>Just What You'd Expect From a Moron</td>
        </tr>
      </tbody></table>
    `;
    const rows = parseHarelineRows(html);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kennelTag: "GPH3",
      runNumber: 1711,
      title: "Just What You'd Expect From a Moron",
      detailUrl: "/runs/6558",
    });
  });

  it("skips rows with fewer than 5 cells", () => {
    const html = `
      <table>
        <thead><tr><th>A</th><th>B</th></tr></thead>
        <tbody><tr><td>1</td><td>2</td></tr></tbody>
      </table>
    `;
    const rows = parseHarelineRows(html);
    expect(rows).toHaveLength(0);
  });
});

describe("SFH3Adapter.fetch", () => {
  const KENNEL_PATTERNS: [string, string][] = [
    ["^SFH3", "sfh3"],
    ["^GPH3", "gph3"],
    ["^EBH3", "ebh3"],
    ["^FHAC-U", "fhac-u"],
    ["^Marin H3", "marinh3"],
  ];
  // Cleanup runs even when an assertion fails, so no spy or fake clock leaks into the next test.
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const HARELINE_URL = "https://www.sfh3.com/runs?kennels=all";
  // A run page with no fields: enrichment accepts it and changes nothing.
  const EMPTY_RUN_PAGE = '<html><body><label for="run_day_date">When</label></body></html>';

  /**
   * Serve `harelineHtml` for the hareline and EMPTY_RUN_PAGE for every
   * `/runs/N` page. Enrichment fetches the run page of any upcoming or recent
   * row, so which rows it fetches depends on today's date; this keeps the test
   * off the network whatever the date. Any other URL throws, which the adapter
   * counts as an enrichment failure.
   */
  function mockSFH3Fetch(harelineHtml: string) {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url === HARELINE_URL) return new Response(harelineHtml, { status: 200 });
      if (/^https:\/\/www\.sfh3\.com\/runs\/\d+$/.test(url)) {
        return new Response(EMPTY_RUN_PAGE, { status: 200 });
      }
      throw new Error(`unmocked fetch in test: ${url}`);
    });
  }

  it("parses sample HTML and returns events", async () => {
    mockSFH3Fetch(SAMPLE_HTML);

    const adapter = new SFH3Adapter();
    const result = await adapter.fetch({
      id: "test",
      url: HARELINE_URL,
      config: { kennelPatterns: KENNEL_PATTERNS, defaultKennelTag: "sfh3" },
    } as never);

    expect(result.events).toHaveLength(5);
    expect(result.errors).toHaveLength(0);
    expect(result.structureHash).toBeDefined();
    expect(result.diagnosticContext).toMatchObject({
      rowsFound: 5,
      eventsParsed: 5,
    });

    // Verify first event (SFH3)
    const sfh3Event = result.events[0];
    expect(sfh3Event.date).toBe("2026-03-03");
    expect(sfh3Event.kennelTags[0]).toBe("sfh3");
    expect(sfh3Event.runNumber).toBe(2302);
    expect(sfh3Event.title).toBe("A Very Heated Rivalry");
    expect(sfh3Event.hares).toBe("Trail Blazer");
    expect(sfh3Event.location).toBe("Golden Gate Park");
    expect(sfh3Event.locationUrl).toBe("https://maps.google.com/?q=37.7694,-122.4862");
    expect(sfh3Event.sourceUrl).toBe("https://www.sfh3.com/runs/1234");

    // Verify second event (GPH3)
    const gph3Event = result.events[1];
    expect(gph3Event.kennelTags[0]).toBe("gph3");
    expect(gph3Event.runNumber).toBe(1700);

    // Verify Marin H3 event (kennel pattern with space)
    const marinEvent = result.events[4];
    expect(marinEvent.kennelTags[0]).toBe("marinh3");
    expect(marinEvent.runNumber).toBe(292);
  });

  it("skips rows matching skipPatterns", async () => {
    const html = `
      <table><tbody>
        <tr>
          <td><a href="/runs/1">2302</a></td>
          <td>3/3/2026</td>
          <td>Trail Blazer</td>
          <td>Golden Gate Park</td>
          <td>SFH3 #2302: A Very Heated Rivalry</td>
        </tr>
        <tr>
          <td></td>
          <td>3/5/2026</td>
          <td></td>
          <td>SFH3 Clubhouse</td>
          <td>Hand Pump Workday</td>
        </tr>
        <tr>
          <td></td>
          <td>3/10/2026</td>
          <td></td>
          <td>SFH3 Clubhouse</td>
          <td>Workday - Spring Cleaning</td>
        </tr>
        <tr>
          <td><a href="/runs/2">1700</a></td>
          <td>3/6/2026</td>
          <td>Captain Hash</td>
          <td>Alamo Square</td>
          <td>GPH3 #1700</td>
        </tr>
      </tbody></table>
    `;
    mockSFH3Fetch(html);

    const adapter = new SFH3Adapter();
    const result = await adapter.fetch({
      id: "test",
      url: HARELINE_URL,
      config: {
        kennelPatterns: KENNEL_PATTERNS,
        defaultKennelTag: "sfh3",
        skipPatterns: ["^Hand Pump", "^Workday"],
      },
    } as never);

    expect(result.events).toHaveLength(2);
    expect(result.events[0].kennelTags[0]).toBe("sfh3");
    expect(result.events[1].kennelTags[0]).toBe("gph3");
    expect(result.diagnosticContext).toMatchObject({
      rowsFound: 4,
      eventsParsed: 2,
      skippedPattern: 2,
      enrichmentFailures: 0,
    });
  });

  it("applies skipPatterns to class-based rows with empty title cells", async () => {
    // Live workday rows carry "Hand Pump Workday" in td.kennel and an empty
    // td.name. The old fullTitle logic required both fields, so these slipped
    // past skipPatterns entirely.
    const html = `
      <table><tbody><tr><td>
        <table><tbody>
          <tr>
            <td class="kennel">SFH3</td>
            <td class="number"><a href="/runs/1">#2302</a></td>
            <td class="time">Sat, Mar 3, 10:00 am</td>
            <td class="hare">Trail Blazer</td>
            <td class="location">Golden Gate Park</td>
            <td class="name">A Very Heated Rivalry</td>
          </tr>
          <tr>
            <td class="kennel">Hand Pump Workday</td>
            <td class="number">(No #)</td>
            <td class="time">Sat, May 2, 9:30 am</td>
            <td class="hare">None yet</td>
            <td class="location">McLaren Park</td>
            <td class="name"></td>
          </tr>
        </tbody></table>
      </td></tr></tbody></table>
    `;
    // "Sat, Mar 3" has no year, so whether enrichment fetches /runs/1 depends on today's date.
    mockSFH3Fetch(html);

    const adapter = new SFH3Adapter();
    const result = await adapter.fetch({
      id: "test",
      url: HARELINE_URL,
      config: {
        kennelPatterns: KENNEL_PATTERNS,
        defaultKennelTag: "sfh3",
        skipPatterns: ["^Hand Pump"],
      },
    } as never);

    expect(result.events).toHaveLength(1);
    expect(result.events[0].kennelTags[0]).toBe("SFH3");
    expect(result.diagnosticContext).toMatchObject({
      rowsFound: 2,
      eventsParsed: 1,
      skippedPattern: 1,
      enrichmentFailures: 0,
    });
  });

  it("emits all rows when no skipPatterns configured", async () => {
    const html = `
      <table><tbody>
        <tr>
          <td>1</td>
          <td>3/3/2026</td>
          <td></td>
          <td></td>
          <td>Hand Pump Workday</td>
        </tr>
      </tbody></table>
    `;
    mockSFH3Fetch(html);

    const adapter = new SFH3Adapter();
    const result = await adapter.fetch({
      id: "test",
      url: HARELINE_URL,
      config: { defaultKennelTag: "sfh3" },
    } as never);

    // Without skipPatterns, the row is emitted (falls back to defaultKennelTag)
    expect(result.events).toHaveLength(1);
    expect(result.events[0].kennelTags[0]).toBe("sfh3");
    expect(result.diagnosticContext).toMatchObject({ skippedPattern: 0 });
  });

  it("uses default kennel tag for unrecognized titles", async () => {
    const html = `
      <table><tbody>
        <tr>
          <td>1</td>
          <td>1/1/2026</td>
          <td>Hare</td>
          <td>Location</td>
          <td>Unknown Kennel #1</td>
        </tr>
      </tbody></table>
    `;
    mockSFH3Fetch(html);

    const adapter = new SFH3Adapter();
    const result = await adapter.fetch({
      id: "test",
      url: HARELINE_URL,
      config: { kennelPatterns: KENNEL_PATTERNS, defaultKennelTag: "sfh3" },
    } as never);

    expect(result.events).toHaveLength(1);
    expect(result.events[0].kennelTags[0]).toBe("sfh3");
  });

  it("records parse error for unparseable dates", async () => {
    const html = `
      <table><tbody>
        <tr>
          <td>1</td>
          <td>Bad Date</td>
          <td>Hare</td>
          <td>Location</td>
          <td>SFH3 #100</td>
        </tr>
      </tbody></table>
    `;
    mockSFH3Fetch(html);

    const adapter = new SFH3Adapter();
    const result = await adapter.fetch({
      id: "test",
      url: HARELINE_URL,
      config: { defaultKennelTag: "sfh3" },
    } as never);

    expect(result.events).toHaveLength(0);
    expect(result.errorDetails?.parse).toHaveLength(1);
    expect(result.errorDetails!.parse![0].field).toBe("date");
  });

  it("returns fetch error on network failure", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
      new Error("Network error"),
    );

    const adapter = new SFH3Adapter();
    const result = await adapter.fetch({
      id: "test",
      url: HARELINE_URL,
    } as never);

    expect(result.events).toHaveLength(0);
    expect(result.errors).toHaveLength(1);
    expect(result.errorDetails?.fetch).toHaveLength(1);
  });

  it("returns fetch error on HTTP error", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Not found", { status: 404, statusText: "Not Found" }),
    );

    const adapter = new SFH3Adapter();
    const result = await adapter.fetch({
      id: "test",
      url: HARELINE_URL,
    } as never);

    expect(result.events).toHaveLength(0);
    expect(result.errorDetails?.fetch?.[0].status).toBe(404);
  });

  it("propagates detail-page enrichment failures into errors + errorDetails (#502 codex review)", async () => {
    // SAMPLE_HTML rows are dated 2026-03-03..2026-03-13; pin "now" before those dates so
    // the enrichment "future-only" filter doesn't drop them.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-03-01T00:00:00Z"));

    // Hareline fetch returns valid HTML; detail-page fetches all 500.
    // Events should still be returned (best-effort enrichment), but failures must
    // surface through ScrapeResult so health monitoring can alert.
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (/\/runs\/\d+/.test(url)) {
        return new Response("Server error", { status: 500, statusText: "Internal Server Error" });
      }
      return new Response(SAMPLE_HTML, { status: 200 });
    });

    const adapter = new SFH3Adapter();
    const result = await adapter.fetch({
      id: "test",
      url: HARELINE_URL,
      config: { kennelPatterns: KENNEL_PATTERNS, defaultKennelTag: "sfh3" },
    } as never);

    // Hareline parse succeeded — enrichment is best-effort
    expect(result.events.length).toBeGreaterThan(0);
    // Enrichment failures surfaced through structured error channels
    expect(result.errors.some((e) => e.startsWith("enrichment:"))).toBe(true);
    expect(result.errorDetails?.fetch?.length).toBeGreaterThan(0);
    // The fetch entry has the real per-event detail URL, not a sentinel string
    const fetchEntry = result.errorDetails?.fetch?.find((f) => f.url?.includes("/runs/"));
    expect(fetchEntry).toBeDefined();
    expect(fetchEntry?.message).toContain("HTTP 500");
    // Diagnostic counters are populated
    expect(result.diagnosticContext?.enrichmentFailures).toBeGreaterThan(0);
  });
});

describe("parseSFH3DetailPage", () => {
  it("extracts title from JSON-LD Event block (#493)", () => {
    const html = `
      <html><head>
        <title>SFH3 - 26.2H3 Run #7</title>
        <script type="application/ld+json">
          {"@context":"https://schema.org","@type":"Event","name":"26.2H3 Run #7","startDate":"2026-08-15T10:00:00-07:00"}
        </script>
      </head><body></body></html>
    `;
    const result = parseSFH3DetailPage(html);
    expect(result.title).toBe("26.2H3 Run #7");
  });

  it("falls back to <title> tag when JSON-LD is missing", () => {
    const html = `<html><head><title>SFH3\n\t- 26.2H3 Run #7</title></head></html>`;
    const result = parseSFH3DetailPage(html);
    expect(result.title).toBe("26.2H3 Run #7");
  });

  it("extracts Comment field text (#492)", () => {
    const html = `
      <html><body>
        <div class="run-key run_label"><label for="run_comment">Comment</label>:</div>
        <div class="run_content">You do not want to miss this event.&nbsp; A guaranteed life-changing experience.</div>
      </body></html>
    `;
    const result = parseSFH3DetailPage(html);
    expect(result.description).toBe("Comment: You do not want to miss this event. A guaranteed life-changing experience.");
  });

  it("returns a null description when the page has no fields", () => {
    const html = `<html><body><h1>Other content</h1></body></html>`;
    const result = parseSFH3DetailPage(html);
    expect(result.description).toBeNull();
  });

  it("ignores malformed JSON-LD blocks gracefully", () => {
    const html = `
      <html><head>
        <title>SFH3 - 26.2H3 Run #8</title>
        <script type="application/ld+json">{not valid json</script>
      </head></html>
    `;
    const result = parseSFH3DetailPage(html);
    expect(result.title).toBe("26.2H3 Run #8");
  });
});

// ── Run-page fields (#3130–#3133): markup trimmed from sfh3.com/runs/6600 ──
function runPage(opts: { name?: string; header?: string; body?: string; title?: string }): string {
  return `<html><head><title>SFH3\n\t- ${opts.title ?? "Agnews Run #1528"}</title></head><body>
    <div class="run_title"><a href="/runs?kennel=13">Agnews</a> Run #1528</div>
    ${opts.name ? `<div id="run_name">\n ${opts.name}<br/>\n</div>` : ""}
    <table class="run-header-table">
      <tr><th class="run_label"><label for="run_day_date">When</label>:</th>
        <td class="run-value"><span id=run_day><a href="/runs/6600.ics">Thursday, November 19, 2026, 6:30 pm</a></span></td></tr>
      ${opts.header ?? ""}
    </table>
    ${opts.body ?? ""}
  </body></html>`;
}
const headerRow = (id: string, label: string, value: string) =>
  `<tr><th class="run_label"><label for="${id}">${label}</label>:</th><td class="run-value"><div> ${value} </div></td></tr>`;
const bodyField = (id: string, label: string, html: string) =>
  `<div class="run_label"><label for="${id}">${label}</label>:</div><div class="run_content"><div>${html}</div></div>`;

describe("parseSFH3DetailPage — run fields (#3130–#3133)", () => {
  const full = runPage({
    name: "🧪🌧️ HASH HYDROLOGY FIELD STUDY 🌧️🍺",
    title: "Agnews Run #1528: 🧪🌧️ HASH HYDROLOGY FIELD STUDY 🌧️🍺",
    header: [
      headerRow("run_hare", "Hare", '<a href="/users/258">Today is Monday</a>'),
      headerRow("run_cost", "Cost", "$6"),
      headerRow("run_onafter", "On On On", "BJs"),
      headerRow("run_prelube", "Prelube", "Duke of Edinburgh"),
    ].join(""),
    body: bodyField("run_directions", "Directions", "<p>Sunnyvale Community Center, 3.69 miles.</p>")
      + bodyField("run_comment", "Comment", "<p>Field observations will include:</p><p>1 confirmed BC</p>"),
  });

  it("reads the run name, cost and the description fields in the iCal's order", () => {
    const detail = parseSFH3DetailPage(full);
    expect(detail.name).toBe("🧪🌧️ HASH HYDROLOGY FIELD STUDY 🌧️🍺");
    expect(detail.cost).toBe("$6");
    expect(detail.description).toBe([
      "Hare: Today is Monday",
      "Directions: Sunnyvale Community Center, 3.69 miles.",
      "Comment: Field observations will include: 1 confirmed BC",
    ].join("\n\n"));
  });

  it("puts Prelube and On On On in their own fields, not the description (#3159)", () => {
    const detail = parseSFH3DetailPage(full);
    expect(detail.prelube).toBe("Duke of Edinburgh");
    expect(detail.onAfter).toBe("BJs");
    expect(detail.description).not.toContain("Prelube");
    expect(detail.description).not.toContain("On On On");
  });

  it("keeps a Prelube that is no venue in the description and leaves its field null", () => {
    const detail = parseSFH3DetailPage(runPage({
      header: headerRow("run_hare", "Hare", "Today is Monday")
        + headerRow("run_prelube", "Prelube", "TBD") + headerRow("run_onafter", "On On On", "BJs"),
    }));
    expect(detail.prelube).toBeNull();
    expect(detail.onAfter).toBe("BJs");
    expect(detail.description).toBe("Hare: Today is Monday\n\nPrelube: TBD");
  });

  it("keeps the page's own label (Hares)", () => {
    const detail = parseSFH3DetailPage(runPage({
      header: headerRow("run_hares", "Hares", '<a href="/users/133">Lost in Fourskin</a>, <a href="/users/22">30-Grit</a>'),
    }));
    expect(detail.description).toBe("Hares: Lost in Fourskin, 30-Grit");
  });

  it("returns null when the page has nothing but a hare sign-up (Agnews #1529)", () => {
    const detail = parseSFH3DetailPage(runPage({
      title: "Agnews Run #1529",
      header: headerRow("run_hare", "Hare", '<a href="/runs/6612/hare">Sign up!</a>') + headerRow("run_cost", "Cost", "$6"),
    }));
    expect(detail.name).toBeUndefined();
    expect(detail.description).toBeNull();
    // sfh3.com drops an empty Prelube / On On On row altogether (run 6690), so no row is null.
    expect(detail.prelube).toBeNull();
    expect(detail.onAfter).toBeNull();
    expect(detail.title).toBe("Agnews Run #1529");
  });
});

describe("parseSFH3DetailPage — contacts MultiHash hides from bots (#3465)", () => {
  /** As the site sends it: the link's markup as is ("PGEg…" is `<a `), with only other scripts' letters percent-encoded. */
  const obfusc = (html: string) =>
    `<span data-controller="obfusc">${btoa(html.replace(/[^ -~]/g, encodeURIComponent))}</span>`;
  const mail = (address: string) => `<a href="mailto:${address}">${address}</a>`;

  it("shows the hare's email and phone as the page does", () => {
    const detail = parseSFH3DetailPage(runPage({
      header: headerRow("run_hares", "Hares", `<a href="/users/1">Hare One</a>, <a href="/users/2">Hare Two</a>
        (${obfusc(`${mail("hare@example.com")} <a href="tel:415-555-0100"> 415-555-0100</a>`)})`),
    }));
    expect(detail.description).toBe("Hares: Hare One, Hare Two (hare@example.com 415-555-0100)");
  });

  it("reads every contact in a comment, whatever the link's attributes", () => {
    const detail = parseSFH3DetailPage(runPage({
      body: bodyField("run_comment", "Comment", `<p>RSVP to ${obfusc(mail("one@example.com"))} or
        ${obfusc('<a target="_blank" href="mailto:two@example.com">two@example.com</a>')}.</p>`),
    }));
    expect(detail.description).toBe("Comment: RSVP to one@example.com or two@example.com.");
  });

  it("decodes accented text", () => {
    const detail = parseSFH3DetailPage(runPage({
      body: bodyField("run_comment", "Comment", `<p>Ask ${obfusc('<a href="mailto:z@example.com">Zoë &amp; Co</a>')}</p>`),
    }));
    expect(detail.description).toBe("Comment: Ask Zoë & Co");
  });

  it("leaves out a contact it can't decode", () => {
    const detail = parseSFH3DetailPage(runPage({
      body: bodyField("run_comment", "Comment", `<p>Bring a torch.
        <span data-controller="obfusc">${Buffer.from("%E0%A4%A").toString("base64")}</span></p>`),
    }));
    expect(detail.description).toBe("Comment: Bring a torch.");
  });
});

describe("enrichSFH3Events — run-page fields (#3130–#3133)", () => {
  const now = new Date("2026-11-30T20:00:00Z");
  const page = runPage({
    name: "🧪🌧️ HASH HYDROLOGY FIELD STUDY 🌧️🍺",
    header: headerRow("run_hare", "Hare", "Today is Monday") + headerRow("run_cost", "Cost", "$6"),
  });
  const run = (overrides: Partial<RawEventData>): RawEventData => ({
    date: "2026-11-19",
    kennelTags: ["agnews"],
    title: "Agnews #1528",
    sourceUrl: "https://www.sfh3.com/runs/6600",
    ...overrides,
  });
  afterEach(() => vi.restoreAllMocks());

  it("names a run that happened in the last two weeks and replaces its feed description", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(page, { status: 200 }));
    const events = [run({ description: "Hare: Today is Monday\n\nDirections: old text" })];
    await enrichSFH3Events(events, { now });
    expect(events[0].title).toBe("🧪🌧️ HASH HYDROLOGY FIELD STUDY 🌧️🍺");
    expect(events[0].description).toBe("Hare: Today is Monday");
    expect(events[0].cost).toBe("$6");
  });

  it("leaves runs older than two weeks alone", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const events = [run({ date: "2026-11-10" })];
    await enrichSFH3Events(events, { now });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(events[0].title).toBe("Agnews #1528");
  });

  it("records a failure and changes nothing when the page isn't a run page", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("<html><body><h1>Sign in</h1></body></html>", { status: 200 }),
    );
    const events = [run({ date: "2026-12-03", title: "Agnews Run #1529", description: "Hare: Kept" })];
    const result = await enrichSFH3Events(events, { now });
    expect(result.failures).toEqual([{ url: "https://www.sfh3.com/runs/6600", message: expect.stringContaining("not a run page") }]);
    expect(events[0].description).toBe("Hare: Kept");
  });

  it("clears a description the hares deleted from the page (#3132)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(
      runPage({ title: "Agnews Run #1529", header: headerRow("run_hare", "Hare", "Sign up!") }), { status: 200 },
    ));
    const events = [
      run({ date: "2026-12-03", title: "Agnews Run #1529", sourceUrl: "https://www.sfh3.com/runs/6612",
        description: "Directions: Pick up HashFree parking after 6PM across from Diridon StationBring $$" }),
      // A hareline row carries no description at all: it must still say null.
      run({ date: "2026-12-03", title: "Agnews Run #1529", sourceUrl: "https://www.sfh3.com/runs/6612" }),
    ];
    vi.mocked(globalThis.fetch).mockResolvedValueOnce(new Response(
      runPage({ title: "Agnews Run #1529", header: headerRow("run_hare", "Hare", "Sign up!") }), { status: 200 },
    ));
    await enrichSFH3Events(events, { now });
    expect(events.map((e) => e.description)).toEqual([null, null]);
    expect(events[0].title).toBe("Agnews Run #1529");
  });

  it("fills prelube and onAfter from the run page over the feed's (#3159)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(runPage({
      header: headerRow("run_hare", "Hare", "Today is Monday")
        + headerRow("run_onafter", "On On On", "BJs") + headerRow("run_prelube", "Prelube", "Duke of Edinburgh"),
    }), { status: 200 }));
    const events = [run({ prelube: "Old Bar", onAfter: null, description: "Hare: Today is Monday" })];
    await enrichSFH3Events(events, { now });
    expect(events[0]).toMatchObject({ prelube: "Duke of Edinburgh", onAfter: "BJs", description: "Hare: Today is Monday" });
  });

  it("clears a prelube and on-after the hares deleted from the page (#3159)", async () => {
    const noVenues = runPage({ header: headerRow("run_hare", "Hare", "Today is Monday") });
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(noVenues, { status: 200 }));
    // A hareline row carries neither field at all: it must still say null.
    const events = [
      run({ prelube: "Old Bar", onAfter: "Old Bar" }),
      run({ sourceUrl: "https://www.sfh3.com/runs/6601" }),
    ];
    await enrichSFH3Events(events, { now });
    expect(events.map((e) => [e.prelube, e.onAfter])).toEqual([[null, null], [null, null]]);
  });

  it("leaves prelube and onAfter alone when the page isn't a run page (#3159)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("<html><body><h1>Sign in</h1></body></html>", { status: 200 }),
    );
    const events = [run({ date: "2026-12-03", prelube: "Kept Bar", onAfter: "Kept Bar" })];
    await enrichSFH3Events(events, { now });
    expect(events[0]).toMatchObject({ prelube: "Kept Bar", onAfter: "Kept Bar" });
  });
});

// ── Prelube / On On On → Event.prelube / Event.onAfter (#3159, #2711) ──
describe("splitSFH3AfterFields (#3159)", () => {
  // BARH3 #466 as sfh3.com/calendar.ics serves it (2026-12-09).
  const barh3 = [
    "Hare: Pick-Up Hash!",
    "Directions: Follow trail from BART to the start!",
    "Prelube: Triple Rock Brewing",
    "On On On: Triple Rock Brewing",
  ].join("\n\n");

  it("moves Prelube and On On On into their fields and keeps the other blocks", () => {
    expect(splitSFH3AfterFields(barh3)).toEqual({
      description: "Hare: Pick-Up Hash!\n\nDirections: Follow trail from BART to the start!",
      prelube: "Triple Rock Brewing",
      onAfter: "Triple Rock Brewing",
    });
  });

  it("keeps the two venues apart when they differ", () => {
    const result = splitSFH3AfterFields("Hare: A\n\nPrelube: Kirks Burger 🍔\n\nOn On On: G6 or The Hut 🛖");
    expect(result).toMatchObject({ prelube: "Kirks Burger 🍔", onAfter: "G6 or The Hut 🛖" });
  });

  it("fills only the field the description has", () => {
    expect(splitSFH3AfterFields("Hare: A\n\nOn On On: Fieldwork"))
      .toEqual({ description: "Hare: A", prelube: null, onAfter: "Fieldwork" });
  });

  it.each([null, undefined, "", "   \n\n  "])("answers null for all three when the description is %j", (description) => {
    expect(splitSFH3AfterFields(description)).toEqual({ description: null, prelube: null, onAfter: null });
  });

  it("clears the description when nothing is left once the venues move", () => {
    expect(splitSFH3AfterFields("Prelube: Crafty Fox\n\nOn On On: Crafty Fox"))
      .toEqual({ description: null, prelube: "Crafty Fox", onAfter: "Crafty Fox" });
  });

  it.each(["TBD", "https://fb.me/e/4SKNqolbK"])("keeps %s in the description and leaves the field null", (value) => {
    expect(splitSFH3AfterFields(`Hare: A\n\nPrelube: ${value}\n\nOn On On: Rosamunde`)).toEqual({
      description: `Hare: A\n\nPrelube: ${value}`,
      prelube: null,
      onAfter: "Rosamunde",
    });
  });

  it("keeps a hare's own words, even a curt one", () => {
    expect(splitSFH3AfterFields("Prelube: None, it will be too cold").prelube).toBe("None, it will be too cold");
    expect(splitSFH3AfterFields("On On On: The whole day is an On After").onAfter).toBe("The whole day is an On After");
  });

  it("reads the first block of a label and leaves a repeat in the description", () => {
    expect(splitSFH3AfterFields("Prelube: First Bar\n\nPrelube: Second Bar")).toEqual({
      description: "Prelube: Second Bar",
      prelube: "First Bar",
      onAfter: null,
    });
  });

  it("matches the label whatever its case or spacing", () => {
    expect(splitSFH3AfterFields("PRELUBE : Raleigh's Pub\n\non  on   ON: Portal Oakland"))
      .toMatchObject({ prelube: "Raleigh's Pub", onAfter: "Portal Oakland" });
  });

  it("ignores other labels that merely look alike", () => {
    // "On On:" is a Reading H3 start-point, not an SFH3 after-run block.
    const description = "Hares: A\n\nOn On: 6:15p Lower Access lot\n\nPre-lube: Somewhere";
    expect(splitSFH3AfterFields(description))
      .toEqual({ description, prelube: null, onAfter: null });
  });

  it("joins a multi-line venue and leaves a multi-line Directions block whole", () => {
    const result = splitSFH3AfterFields("Directions: Park on the left.\nWalk 5 minutes.\n\nPrelube: Crafty Fox\n680 Fremont Avenue");
    expect(result).toEqual({
      description: "Directions: Park on the left.\nWalk 5 minutes.",
      prelube: "Crafty Fox, 680 Fremont Avenue",
      onAfter: null,
    });
  });

  it("reads CRLF line endings", () => {
    expect(splitSFH3AfterFields("Hare: A\r\n\r\nPrelube: Rosamunde\r\n\r\nOn On On: Rosamunde"))
      .toEqual({ description: "Hare: A", prelube: "Rosamunde", onAfter: "Rosamunde" });
  });
});

// ── isGenericSFH3Title + enrichSFH3Events title-override gating (#545) ──
//
// Live Agnews events on SFH3 have two sources of title: the HTML hareline's
// `td.name` column (which carries descriptive event names like "420 Opening
// Day Trail, 2026 Edition!") and the detail-page JSON-LD Event.name (which
// is the generic "Agnews Run #1512" form). Before this fix, detail-page
// enrichment unconditionally overrode the title, clobbering the good one.

describe("isGenericSFH3Title", () => {
  it("treats missing/empty titles as generic", () => {
    expect(isGenericSFH3Title(undefined, "agnews")).toBe(true);
    expect(isGenericSFH3Title("", "agnews")).toBe(true);
  });

  it("classifies `{slug} #N` / `{slug} Run #N` / `{slug} Trail #N` as generic", () => {
    expect(isGenericSFH3Title("Agnews #1512", "agnews")).toBe(true);
    expect(isGenericSFH3Title("Agnews Run #1512", "agnews")).toBe(true);
    expect(isGenericSFH3Title("Agnews Trail #1512", "agnews")).toBe(true);
    expect(isGenericSFH3Title("SFH3 Run #2302", "sfh3")).toBe(true);
    // 26.2H3 — the tag carries a dot; normalization strips it so "26.2H3" matches "262h3"
    expect(isGenericSFH3Title("26.2H3 #7", "262h3")).toBe(true);
  });

  it("classifies descriptive titles as non-generic", () => {
    expect(isGenericSFH3Title("420 Opening Day Trail, 2026 Edition!", "agnews")).toBe(false);
    expect(isGenericSFH3Title("The 420 Recovery Hash", "agnews")).toBe(false);
    expect(isGenericSFH3Title("A Very Heated Rivalry", "sfh3")).toBe(false);
    expect(isGenericSFH3Title("Beware the IPAs of March!", "agnews")).toBe(false);
  });

  it("does not classify `Campout #5` or other descriptive `{word} #N` titles as generic (Codex PR #557 review)", () => {
    // Without the kennelTag anchor, the earlier heuristic classified any
    // "{single-word} #N" shape as generic. The fix ties the check to the
    // event's own kennelTags: [only titles that literally begin with the tag]
    // are candidates for override. "Campout" is a descriptive noun, not
    // the Agnews kennel slug, so its title must survive enrichment.
    expect(isGenericSFH3Title("Campout #5", "agnews")).toBe(false);
    expect(isGenericSFH3Title("Summit #2413", "agnews")).toBe(false);
    expect(isGenericSFH3Title("Red Dress #420", "sfh3")).toBe(false);
  });

  it("is conservative when no kennelTag is provided — returns non-generic", () => {
    // Without context we can't distinguish kennel slug from descriptive word;
    // preserving the current title is the safe default.
    expect(isGenericSFH3Title("Agnews #1512")).toBe(false);
    expect(isGenericSFH3Title("Campout #5")).toBe(false);
  });
});

describe("enrichSFH3Events — preserves descriptive titles (#545)", () => {
  const now = new Date("2026-04-01T00:00:00Z");

  const agnewsDetailHtml = `
    <html><head>
      <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Event","name":"Agnews Run #1512","startDate":"2026-04-09T18:30:00-07:00"}
      </script>
    </head><body>
      <div class="run_title">Agnews Run #1512</div>
      <div class="run-key run_label"><label for="run_comment">Comment</label>:</div>
      <div class="run_content">Bring headlamps.</div>
    </body></html>
  `;

  const run262DetailHtml = `
    <html><head>
      <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"Event","name":"26.2H3 Run #7","startDate":"2026-08-15T10:00:00-07:00"}
      </script>
    </head><body><div class="run_title">26.2H3 Run #7</div></body></html>
  `;

  function buildEvent(overrides: Partial<RawEventData>): RawEventData {
    return {
      date: "2026-04-09",
      kennelTags: ["agnews"],
      sourceUrl: "https://www.sfh3.com/runs/6495",
      ...overrides,
    };
  }

  it("does not override a descriptive hareline title with the generic detail-page title", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(agnewsDetailHtml, { status: 200 }),
    );
    const events = [
      buildEvent({
        title: "420 Opening Day Trail, 2026 Edition!",
        runNumber: 1512,
      }),
    ];
    const result = await enrichSFH3Events(events, { now });
    expect(result.failures).toHaveLength(0);
    // Title preserved, Comment still enriched in description
    expect(events[0].title).toBe("420 Opening Day Trail, 2026 Edition!");
    expect(events[0].description).toContain("Comment: Bring headlamps.");
    vi.restoreAllMocks();
  });

  it("still overrides a generic title with the detail-page title (26.2H3 case)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(run262DetailHtml, { status: 200 }),
    );
    const events = [
      buildEvent({
        date: "2026-08-15",
        kennelTags: ["262h3"],
        title: "26.2H3 #7",
        runNumber: 7,
        sourceUrl: "https://www.sfh3.com/runs/6478",
      }),
    ];
    const result = await enrichSFH3Events(events, { now });
    expect(result.failures).toHaveLength(0);
    // Generic title replaced with the detail-page canonical form
    expect(events[0].title).toBe("26.2H3 Run #7");
    vi.restoreAllMocks();
  });

  it("skips a past run that already has a name; the page owns upcoming runs, so they are always fetched", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const events = [
      buildEvent({
        date: "2026-03-25",
        title: "420 Opening Day Trail, 2026 Edition!",
        runNumber: 1512,
        description: "Hares: Today is Monday\n\nComment: Bring headlamps.",
      }),
    ];
    const result = await enrichSFH3Events(events, { now });
    expect(result.enriched).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(events[0].description).toBe("Hares: Today is Monday\n\nComment: Bring headlamps.");
    vi.restoreAllMocks();
  });
});

function buildTrail(overrides: Partial<RawEventData> = {}): RawEventData {
  return {
    date: "2026-05-15",
    kennelTags: ["sfh3"],
    title: "SFH3: Friday Turkey / Eagle Run & Pub Crawl",
    sourceUrl: "https://www.sfh3.com/runs/6485",
    startTime: "18:00",
    ...overrides,
  };
}
function buildUmbrella(overrides: Partial<RawEventData> = {}): RawEventData {
  return {
    date: "2026-05-14",
    endDate: "2026-05-17",
    kennelTags: ["sfh3"],
    title: "Bay 2 Blackout 2026",
    description: "Weekend campout — registration at sfh3.com/events/134, lodging info attached.",
    sourceUrl: "https://www.sfh3.com/events/134",
    ...overrides,
  };
}

describe("markSFH3SeriesMembership (#1560)", () => {
  it("tags umbrella + same-kennel trails in the window with shared seriesId", () => {
    const events = [
      buildUmbrella(),
      buildTrail({ date: "2026-05-15" }),
      buildTrail({ date: "2026-05-16", sourceUrl: "https://www.sfh3.com/runs/6490", startTime: "11:30" }),
      buildTrail({ date: "2026-05-17", sourceUrl: "https://www.sfh3.com/runs/6488", startTime: "08:00" }),
    ];
    markSFH3SeriesMembership(events); // mutates in place; void return
    expect(events.map((e) => e.seriesId)).toEqual([
      "sfh3-event-134", "sfh3-event-134", "sfh3-event-134", "sfh3-event-134",
    ]);
    // Only the umbrella carries the explicit parent flag.
    expect(events[0].seriesParent).toBe(true);
    expect(events.slice(1).every((e) => e.seriesParent !== true)).toBe(true);
    // Rich description preserved on the parent (was being dropped pre-#1560).
    expect(events[0].description).toMatch(/registration|lodging/);
  });

  it("does not tag a trail outside the umbrella's [date, endDate] window", () => {
    const events = [
      buildUmbrella({ endDate: "2026-05-17" }),
      buildTrail({ date: "2026-05-20", sourceUrl: "https://www.sfh3.com/runs/9999" }),
    ];
    markSFH3SeriesMembership(events);
    expect(events[0].seriesId).toBe("sfh3-event-134");
    expect(events[1].seriesId).toBeUndefined();
  });

  // PR D.2 (#1560) — sibling-kennel trails in window DO get linked. The SFH3
  // iCal feed is pre-filtered to SF Bay kennels via `kennels=all`, so any
  // `/runs/N` trail inside an umbrella's `[date, endDate]` window IS a
  // participating sibling — regardless of kennel tag. BAWC5 (June 19–21) is
  // the canonical real-world case: umbrella is SFH3, children are MarinH3 /
  // SVH3 / EBH3 trails. Before PR D the `sharesKennel` filter rejected them
  // and the trails rendered as 3 unrelated standalone cards.
  it("tags sibling-kennel trails inside the umbrella's window (PR D.2 / BAWC5 fix)", () => {
    const siblingTrail = buildTrail({
      date: "2026-05-15",
      kennelTags: ["gph3"],
      sourceUrl: "https://www.sfh3.com/runs/6500",
    });
    const events = [siblingTrail, buildUmbrella()];
    markSFH3SeriesMembership(events);
    expect(siblingTrail.seriesId).toBe("sfh3-event-134");
    expect(events[1].seriesId).toBe("sfh3-event-134");
  });

  it("tags BAWC5-style 3-sibling-kennel weekend (MarinH3 / SVH3 / EBH3) under SFH3 umbrella", () => {
    const umbrella = buildUmbrella({
      date: "2026-06-19",
      endDate: "2026-06-21",
      sourceUrl: "https://www.sfh3.com/events/133",
      title: "Fifth Anal Bay Area Weekend Campout (BAWC5)",
      kennelTags: ["sfh3"],
    });
    const friday = buildTrail({
      date: "2026-06-19",
      kennelTags: ["marinh3"],
      sourceUrl: "https://www.sfh3.com/runs/7001",
    });
    const saturday = buildTrail({
      date: "2026-06-20",
      kennelTags: ["svh3"],
      sourceUrl: "https://www.sfh3.com/runs/7002",
    });
    const sunday = buildTrail({
      date: "2026-06-21",
      kennelTags: ["ebh3"],
      sourceUrl: "https://www.sfh3.com/runs/7003",
    });
    markSFH3SeriesMembership([friday, saturday, sunday, umbrella]);
    expect([friday.seriesId, saturday.seriesId, sunday.seriesId]).toEqual([
      "sfh3-event-133", "sfh3-event-133", "sfh3-event-133",
    ]);
    expect(umbrella.seriesParent).toBe(true);
  });

  // CodeRabbit review on PR D — overlapping umbrellas disambiguation. Live
  // SFH3 publishes one umbrella per weekend so this branch fires ~never,
  // but defense-in-depth: if two umbrellas' date windows overlap, the
  // trail's kennel-tag determines which umbrella wins. No kennel overlap →
  // null (fail loud, don't silently re-parent the wrong trail).
  it("disambiguates overlapping umbrellas by trail's kennel overlap", () => {
    const sfh3Umbrella = buildUmbrella({
      date: "2026-06-19",
      endDate: "2026-06-21",
      sourceUrl: "https://www.sfh3.com/events/133",
      kennelTags: ["sfh3"],
    });
    const barh3Umbrella = buildUmbrella({
      date: "2026-06-19",
      endDate: "2026-06-21",
      sourceUrl: "https://www.sfh3.com/events/201",
      kennelTags: ["barh3"],
    });
    const barTrail = buildTrail({
      date: "2026-06-20",
      kennelTags: ["barh3"],
      sourceUrl: "https://www.sfh3.com/runs/7010",
    });
    markSFH3SeriesMembership([barTrail, sfh3Umbrella, barh3Umbrella]);
    expect(barTrail.seriesId).toBe("sfh3-event-201");
  });

  it("leaves trail untagged when overlapping umbrellas have no kennel overlap (fail loud)", () => {
    const sfh3Umbrella = buildUmbrella({
      date: "2026-06-19",
      endDate: "2026-06-21",
      sourceUrl: "https://www.sfh3.com/events/133",
      kennelTags: ["sfh3"],
    });
    const barh3Umbrella = buildUmbrella({
      date: "2026-06-19",
      endDate: "2026-06-21",
      sourceUrl: "https://www.sfh3.com/events/201",
      kennelTags: ["barh3"],
    });
    const marinTrail = buildTrail({
      date: "2026-06-20",
      kennelTags: ["marinh3"], // neither umbrella's kennel
      sourceUrl: "https://www.sfh3.com/runs/7011",
    });
    markSFH3SeriesMembership([marinTrail, sfh3Umbrella, barh3Umbrella]);
    expect(marinTrail.seriesId).toBeUndefined();
  });

  it("attaches co-hosted umbrella's trails for EACH co-host kennel", () => {
    const cohostedUmbrella = buildUmbrella({ kennelTags: ["sfh3", "barh3"] });
    const sfh3Trail = buildTrail({ date: "2026-05-15", kennelTags: ["sfh3"] });
    const barh3Trail = buildTrail({
      date: "2026-05-16",
      kennelTags: ["barh3"],
      sourceUrl: "https://www.sfh3.com/runs/6600",
    });
    markSFH3SeriesMembership([sfh3Trail, barh3Trail, cohostedUmbrella]);
    expect(sfh3Trail.seriesId).toBe("sfh3-event-134");
    expect(barh3Trail.seriesId).toBe("sfh3-event-134");
  });

  it("is case-insensitive on kennelTags (iCal emits 'SFH3', HTML emits 'sfh3')", () => {
    const trail = buildTrail({ kennelTags: ["SFH3"] });
    const umbrella = buildUmbrella({ kennelTags: ["sfh3"] });
    markSFH3SeriesMembership([trail, umbrella]);
    expect(trail.seriesId).toBe("sfh3-event-134");
  });

  it("leaves the input untouched when there are no /events/ umbrellas", () => {
    const events = [buildTrail()];
    markSFH3SeriesMembership(events);
    expect(events[0].seriesId).toBeUndefined();
  });

  it("ignores events without sfh3.com sourceUrls", () => {
    const otherSourced: RawEventData = {
      date: "2026-05-14",
      kennelTags: ["sfh3"],
      title: "Bay 2 Blackout 2026",
      sourceUrl: "https://example.com/events/134",
    };
    markSFH3SeriesMembership([buildTrail(), otherSourced]);
    expect(otherSourced.seriesId).toBeUndefined();
  });

  it("preserves an umbrella with no in-window trails as a standalone (no children)", () => {
    const standalone = buildUmbrella({
      date: "2026-08-01",
      endDate: "2026-08-03",
      sourceUrl: "https://www.sfh3.com/events/200",
      title: "BAWC5 Campout",
    });
    markSFH3SeriesMembership([buildTrail({ date: "2026-05-15" }), standalone]);
    // Umbrella keeps its own seriesId + parent flag + endDate even with zero
    // matched children — UI renders it as a Madison-style "weekend, no trails
    // visible" date-range card. The May 15 trail stays untagged.
    expect(standalone.seriesId).toBe("sfh3-event-200");
    expect(standalone.seriesParent).toBe(true);
    expect(standalone.endDate).toBe("2026-08-03");
  });
});
