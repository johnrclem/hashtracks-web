import { describe, it, expect, vi, beforeEach } from "vitest";
import * as cheerio from "cheerio";
import { parseEventRow, GenericHtmlAdapter, isGenericHtmlConfig, fixYearMonotonicity, startTimeFromLocationText } from "./generic";
import type { GenericHtmlConfig } from "./generic";
import type { Source } from "@/generated/prisma/client";

// Mock fetchHTMLPage
vi.mock("../utils", async () => {
  const actual = await vi.importActual("../utils");
  return {
    ...actual,
    fetchHTMLPage: vi.fn(),
  };
});

import { fetchHTMLPage } from "../utils";

const mockFetchHTMLPage = vi.mocked(fetchHTMLPage);

const TABLE_HTML = `
<html><body>
<table id="events">
  <thead><tr><th>Date</th><th>Hares</th><th>Location</th><th>Run #</th></tr></thead>
  <tbody>
    <tr>
      <td>March 15, 2026</td>
      <td>Salty Dog &amp; Beer Me</td>
      <td><a href="https://maps.google.com/q=bar">The Rusty Bucket</a></td>
      <td>1234</td>
    </tr>
    <tr>
      <td>March 22, 2026</td>
      <td>Hash Flash</td>
      <td>Central Park</td>
      <td>1235</td>
    </tr>
    <tr>
      <td></td>
      <td>TBD</td>
      <td>TBD</td>
      <td></td>
    </tr>
  </tbody>
</table>
</body></html>
`;

const BASE_CONFIG: GenericHtmlConfig = {
  containerSelector: "#events",
  rowSelector: "tbody tr",
  columns: {
    date: "td:nth-child(1)",
    hares: "td:nth-child(2)",
    location: "td:nth-child(3)",
    runNumber: "td:nth-child(4)",
  },
  defaultKennelTag: "DFWH3",
  dateLocale: "en-US",
};

describe("isGenericHtmlConfig", () => {
  it("returns true for valid config", () => {
    expect(isGenericHtmlConfig(BASE_CONFIG)).toBe(true);
  });

  it("returns false for null", () => {
    expect(isGenericHtmlConfig(null)).toBe(false);
  });

  it("returns false for undefined", () => {
    expect(isGenericHtmlConfig(undefined)).toBe(false);
  });

  it("returns false when missing rowSelector", () => {
    expect(isGenericHtmlConfig({ containerSelector: "x" })).toBe(false);
  });

  it("returns false when columns is not an object", () => {
    expect(isGenericHtmlConfig({ containerSelector: "x", rowSelector: "x", columns: "bad" })).toBe(false);
  });
});

describe("parseEventRow", () => {
  const $ = cheerio.load(TABLE_HTML);
  const rows = $("#events tbody tr");

  it("parses a valid table row with all fields", () => {
    const event = parseEventRow($, $(rows[0]), BASE_CONFIG, "https://example.com");
    expect(event).toEqual({
      date: "2026-03-15",
      kennelTags: ["DFWH3"],
      title: undefined,
      hares: "Salty Dog & Beer Me",
      location: "The Rusty Bucket",
      locationUrl: "https://maps.google.com/q=bar",
      startTime: undefined,
      runNumber: 1234,
      sourceUrl: "https://example.com",
    });
  });

  it("parses a row without links", () => {
    const event = parseEventRow($, $(rows[1]), BASE_CONFIG, "https://example.com");
    expect(event).toMatchObject({
      date: "2026-03-22",
      hares: "Hash Flash",
      location: "Central Park",
      runNumber: 1235,
    });
    expect(event?.locationUrl).toBeUndefined();
  });

  it("returns null for a row with empty date", () => {
    const event = parseEventRow($, $(rows[2]), BASE_CONFIG, "https://example.com");
    expect(event).toBeNull();
  });

  it("uses defaultKennelTag when no kennelTag column configured", () => {
    const event = parseEventRow($, $(rows[0]), BASE_CONFIG, "https://example.com");
    expect(event?.kennelTags[0]).toBe("DFWH3");
  });

  it("parses en-GB dates correctly", () => {
    const gbHtml = `<table><tr><td>15th March 2026</td></tr></table>`;
    const $gb = cheerio.load(gbHtml);
    const gbConfig: GenericHtmlConfig = {
      ...BASE_CONFIG,
      containerSelector: "table",
      rowSelector: "tr",
      columns: { date: "td:nth-child(1)" },
      dateLocale: "en-GB",
    };
    const event = parseEventRow($gb, $gb("tr").first(), gbConfig, "https://example.com");
    expect(event?.date).toBe("2026-03-15");
  });

  it("extracts sourceUrl href when configured", () => {
    const html = `<table><tr><td>March 15, 2026</td><td><a href="https://example.com/event/1">Details</a></td></tr></table>`;
    const $src = cheerio.load(html);
    const config: GenericHtmlConfig = {
      ...BASE_CONFIG,
      containerSelector: "table",
      rowSelector: "tr",
      columns: { date: "td:nth-child(1)", sourceUrl: "td:nth-child(2)" },
    };
    const event = parseEventRow($src, $src("tr").first(), config, "https://fallback.com");
    expect(event?.sourceUrl).toBe("https://example.com/event/1");
  });

  it("parses startTime from 12-hour format", () => {
    const html = `<table><tr><td>March 15, 2026</td><td>6:30 PM</td></tr></table>`;
    const $t = cheerio.load(html);
    const config: GenericHtmlConfig = {
      ...BASE_CONFIG,
      containerSelector: "table",
      rowSelector: "tr",
      columns: { date: "td:nth-child(1)", startTime: "td:nth-child(2)" },
    };
    const event = parseEventRow($t, $t("tr").first(), config, "https://example.com");
    expect(event?.startTime).toBe("18:30");
  });

  it("parses startTime from HH:MM format", () => {
    const html = `<table><tr><td>March 15, 2026</td><td>19:00</td></tr></table>`;
    const $t = cheerio.load(html);
    const config: GenericHtmlConfig = {
      ...BASE_CONFIG,
      containerSelector: "table",
      rowSelector: "tr",
      columns: { date: "td:nth-child(1)", startTime: "td:nth-child(2)" },
    };
    const event = parseEventRow($t, $t("tr").first(), config, "https://example.com");
    expect(event?.startTime).toBe("19:00");
  });

  it("truncates location at UK postcode when locationTruncateAfter is set", () => {
    const html = `<table><tr>
      <td>25th March 2026</td>
      <td>The Regency, 22-24 Lower Church Road, Weston-super-Mare BS23 2AG. Try the Grove Park car park, Grove Road BS23 2AA, £2 after 6pm.</td>
    </tr></table>`;
    const $loc = cheerio.load(html);
    const config: GenericHtmlConfig = {
      containerSelector: "table",
      rowSelector: "tr",
      columns: { date: "td:nth-child(1)", location: "td:nth-child(2)" },
      defaultKennelTag: "bogs",
      dateLocale: "en-GB",
      locationTruncateAfter: "uk-postcode",
    };
    const event = parseEventRow($loc, $loc("tr").first(), config, "https://example.com");
    expect(event?.location).toBe(
      "The Regency, 22-24 Lower Church Road, Weston-super-Mare BS23 2AG",
    );
  });

  it("does not truncate location when locationTruncateAfter is not set", () => {
    const fullLocation =
      "The Regency, 22-24 Lower Church Road, Weston-super-Mare BS23 2AG. Try the Grove Park car park, Grove Road BS23 2AA, £2 after 6pm.";
    const html = `<table><tr>
      <td>25th March 2026</td>
      <td>${fullLocation}</td>
    </tr></table>`;
    const $loc = cheerio.load(html);
    const config: GenericHtmlConfig = {
      containerSelector: "table",
      rowSelector: "tr",
      columns: { date: "td:nth-child(1)", location: "td:nth-child(2)" },
      defaultKennelTag: "bogs",
      dateLocale: "en-GB",
    };
    const event = parseEventRow($loc, $loc("tr").first(), config, "https://example.com");
    expect(event?.location).toBe(fullLocation);
  });

  // ── #1259: locationRequiresPostcode (BOGS theme/CTA leak) ──
  describe("locationRequiresPostcode", () => {
    const bogsConfig: GenericHtmlConfig = {
      containerSelector: "table",
      rowSelector: "tr",
      columns: { date: "td:nth-child(1)", location: "td:nth-child(2)" },
      defaultKennelTag: "bogs-h3",
      dateLocale: "en-GB",
      locationTruncateAfter: "uk-postcode",
      locationRequiresPostcode: true,
    };

    function loc(text: string) {
      const $ = cheerio.load(`<table><tr><td>25th June 2026</td><td>${text}</td></tr></table>`);
      return parseEventRow($, $("tr").first(), bogsConfig, "https://example.com")?.location;
    }

    it("clears a no-postcode theme/CTA cell (null = explicit clear)", () => {
      expect(loc("T.B.A. World Orienteering Day")).toBeNull();
      expect(loc("World Brain Day Hare wanted")).toBeNull();
      expect(loc("National Toilet Paper Day Hare wanted")).toBeNull();
    });

    it("keeps a real venue that carries a UK postcode (truncating trailing theme)", () => {
      expect(loc("The Failand Inn, Failand BS8 3TU")).toBe("The Failand Inn, Failand BS8 3TU");
      expect(loc("117 Old Park Road, Clevedon BS21 7EY. International No Diet Day")).toBe(
        "117 Old Park Road, Clevedon BS21 7EY",
      );
    });
  });

  it("uses defaultStartTime when no per-event time exists", () => {
    const html = `<table><tr><td>March 15, 2026</td></tr></table>`;
    const $t = cheerio.load(html);
    const config: GenericHtmlConfig = {
      ...BASE_CONFIG,
      containerSelector: "table",
      rowSelector: "tr",
      columns: { date: "td:nth-child(1)" },
      defaultStartTime: "19:15",
    };
    const event = parseEventRow($t, $t("tr").first(), config, "https://example.com");
    expect(event?.startTime).toBe("19:15");
  });

  it("prefers extracted startTime over defaultStartTime", () => {
    const html = `<table><tr><td>March 15, 2026</td><td>6:30 PM</td></tr></table>`;
    const $t = cheerio.load(html);
    const config: GenericHtmlConfig = {
      ...BASE_CONFIG,
      containerSelector: "table",
      rowSelector: "tr",
      columns: { date: "td:nth-child(1)", startTime: "td:nth-child(2)" },
      defaultStartTime: "19:15",
    };
    const event = parseEventRow($t, $t("tr").first(), config, "https://example.com");
    expect(event?.startTime).toBe("18:30");
  });

  it("rejects absurdly large run numbers from date text in wrong column", () => {
    // "13 - 14 June 2026" stripped to digits "13142026" should be rejected
    const html = `<div class="c"><div class="r">
      <span class="rn">13 - 14 June 2026</span>
      <span class="d">March 28, 2026</span>
    </div></div>`;
    const $r = cheerio.load(html);
    const config: GenericHtmlConfig = {
      containerSelector: ".c",
      rowSelector: ".r",
      columns: { runNumber: ".rn", date: ".d" },
      defaultKennelTag: "test",
    };
    const result = parseEventRow($r, $r(".r").first(), config, "https://example.com");
    if (result) {
      expect(result.runNumber).toBeUndefined();
    }
  });

  it("accepts normal 4-digit run numbers", () => {
    const html = `<div class="c"><div class="r">
      <span class="rn">2206</span>
      <span class="d">March 23, 2026</span>
    </div></div>`;
    const $r = cheerio.load(html);
    const config: GenericHtmlConfig = {
      containerSelector: ".c",
      rowSelector: ".r",
      columns: { runNumber: ".rn", date: ".d" },
      defaultKennelTag: "test",
    };
    const result = parseEventRow($r, $r(".r").first(), config, "https://example.com");
    expect(result).toBeDefined();
    expect(result!.runNumber).toBe(2206);
  });

  it("passes forwardDate option to chronoParseDate", () => {
    const html = `<table><tr><td>March 28</td><td>Salty Dog</td><td>The Bar</td><td>1500</td></tr></table>`;
    const $f = cheerio.load(html);
    const configWithForward: GenericHtmlConfig = {
      containerSelector: "table",
      rowSelector: "tr",
      columns: { date: "td:nth-child(1)", hares: "td:nth-child(2)", location: "td:nth-child(3)", runNumber: "td:nth-child(4)" },
      defaultKennelTag: "test",
      forwardDate: true,
    };
    const event = parseEventRow($f, $f("tr").first(), configWithForward, "https://example.com");
    expect(event).toBeDefined();
    expect(event!.date).toMatch(/^\d{4}-03-28$/);
  });

  // ── locationOmitIfMatches ──
  describe("locationOmitIfMatches", () => {
    const baseOmit = {
      containerSelector: "table",
      rowSelector: "tr",
      columns: { date: "td:nth-child(1)", location: "td:nth-child(2)" },
      defaultKennelTag: "test",
      dateLocale: "en-GB" as const,
    };
    const BRISTOL_PATTERNS = [
      String.raw`^contact\s+\S.*\s+to\s+set\s+this\s+run\.?$`,
      String.raw`^t\.?b\.?[ad]\.?$`,
      String.raw`^hare\s+(?:wanted|needed)\.?!?$`,
      String.raw`^sign\s+up\s+to\s+hare!?$`,
    ];

    const buildRow = (locationCell: string) =>
      `<table><tr><td>05/05/26</td><td>${locationCell}</td></tr></table>`;

    function parseLocation(
      cell: string,
      configOverride: Partial<GenericHtmlConfig> = {},
    ): string | null | undefined {
      const $row = cheerio.load(buildRow(cell));
      return parseEventRow(
        $row,
        $row("tr").first(),
        { ...baseOmit, locationOmitIfMatches: BRISTOL_PATTERNS, ...configOverride },
        "https://example.com",
      )?.location;
    }

    it.each([
      "Contact Le Caniveau to set this run.",
      "Contact Le Caniveau to set this run",
      "T.B.A.",
      "T.B.A",
      "TBA",
      "tbd",
      "Hare wanted.",
      "Hare wanted",
      "Hare needed!",
      "Sign up to hare!",
      "sign up to hare",
    ])("clears the location for placeholder %s", (placeholder) => {
      // #3866: `null`, not `undefined`, so merge drops a venue the source has withdrawn.
      expect(parseLocation(placeholder)).toBeNull();
    });

    it("preserves real venue strings", () => {
      expect(parseLocation("The Queen's Head, 12 Moor Street, Chepstow NP16 5DD"))
        .toBe("The Queen's Head, 12 Moor Street, Chepstow NP16 5DD");
    });

    it.each([
      ["undefined patterns", { locationOmitIfMatches: undefined }],
      ["empty patterns", { locationOmitIfMatches: [] }],
    ])("is a no-op when patterns are %s", (_label, override) => {
      expect(parseLocation("T.B.A.", override)).toBe("T.B.A.");
    });

    it("skips invalid regex entries without crashing", () => {
      expect(
        parseLocation("T.B.A.", {
          locationOmitIfMatches: ["[invalid(", String.raw`^t\.?b\.?[ad]\.?$`],
        }),
      ).toBeNull();
    });

    it("runs after locationTruncateAfter — truncated result no longer matches", () => {
      // After uk-postcode truncation: "T.B.A. AB1 2CD" — does NOT match `^t.b.a$`,
      // so location is preserved. Regression-locks ordering: truncate first, then omit.
      expect(parseLocation("T.B.A. AB1 2CD extra context", { locationTruncateAfter: "uk-postcode" }))
        .toBe("T.B.A. AB1 2CD");
    });
  });

  // ── defaultStartTimeByKennel ──
  describe("defaultStartTimeByKennel", () => {
    const html = `<table>
      <tr><td>BRIS</td><td>03/05/26</td></tr>
      <tr><td>GREY</td><td>04/05/26</td></tr>
      <tr><td>BOGS</td><td>06/05/26</td></tr>
      <tr><td>UNKNOWN</td><td>10/05/26</td></tr>
    </table>`;
    const config: GenericHtmlConfig = {
      containerSelector: "table",
      rowSelector: "tr",
      columns: {
        kennelTag: "td:nth-child(1)",
        date: "td:nth-child(2)",
      },
      defaultKennelTag: "fallback",
      dateLocale: "en-GB",
      defaultStartTime: "12:00",
      defaultStartTimeByKennel: {
        BRIS: "11:00",
        GREY: "19:00",
        BOGS: "19:15",
      },
    };

    it("uses per-kennel time when row's kennelTag matches", () => {
      const $h = cheerio.load(html);
      const rows = $h("tr");
      expect(parseEventRow($h, rows.eq(0), config, "x")?.startTime).toBe("11:00");
      expect(parseEventRow($h, rows.eq(1), config, "x")?.startTime).toBe("19:00");
      expect(parseEventRow($h, rows.eq(2), config, "x")?.startTime).toBe("19:15");
    });

    it("falls back to defaultStartTime when row kennelTag has no per-kennel entry", () => {
      const $h = cheerio.load(html);
      const event = parseEventRow($h, $h("tr").eq(3), config, "x");
      expect(event?.kennelTags[0]).toBe("UNKNOWN");
      expect(event?.startTime).toBe("12:00");
    });

    it("does not override an explicitly-extracted startTime", () => {
      const html2 = `<table><tr><td>BRIS</td><td>03/05/26</td><td>6:30 PM</td></tr></table>`;
      const $h = cheerio.load(html2);
      const event = parseEventRow(
        $h,
        $h("tr").first(),
        {
          ...config,
          columns: { ...config.columns, startTime: "td:nth-child(3)" },
        },
        "x",
      );
      expect(event?.startTime).toBe("18:30");
    });
  });

  // ── skipKennelTags ──
  describe("skipKennelTags", () => {
    it("drops rows whose kennel-column code is listed (case-insensitive)", () => {
      const $h = cheerio.load(`<table>
        <tr><td>BRIS</td><td>03/05/26</td></tr>
        <tr><td>bogs</td><td>06/05/26</td></tr>
      </table>`);
      const config: GenericHtmlConfig = {
        containerSelector: "table",
        rowSelector: "tr",
        columns: { kennelTag: "td:nth-child(1)", date: "td:nth-child(2)" },
        defaultKennelTag: "fallback",
        dateLocale: "en-GB",
        skipKennelTags: ["BOGS"],
      };
      expect(parseEventRow($h, $h("tr").eq(0), config, "x")?.kennelTags).toEqual(["BRIS"]);
      expect(parseEventRow($h, $h("tr").eq(1), config, "x")).toBeNull();
    });
  });
});

describe("GenericHtmlAdapter", () => {
  const adapter = new GenericHtmlAdapter();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("has correct type", () => {
    expect(adapter.type).toBe("HTML_SCRAPER");
  });

  it("extracts events from a table page", async () => {
    const $ = cheerio.load(TABLE_HTML);
    mockFetchHTMLPage.mockResolvedValue({
      ok: true,
      html: TABLE_HTML,
      $,
      structureHash: "abc123",
      fetchDurationMs: 100,
    });

    const source = {
      id: "test-source",
      url: "https://example.com/events",
      config: BASE_CONFIG,
    } as unknown as Source;

    const result = await adapter.fetch(source);
    expect(result.events).toHaveLength(2); // 3rd row has no date → skipped
    expect(result.events[0].date).toBe("2026-03-15");
    expect(result.events[0].hares).toBe("Salty Dog & Beer Me");
    expect(result.events[1].date).toBe("2026-03-22");
    expect(result.structureHash).toBe("abc123");
    expect(result.diagnosticContext?.rowsFound).toBe(3);
    expect(result.diagnosticContext?.eventsParsed).toBe(2);
  });

  it("returns error result when fetch fails", async () => {
    mockFetchHTMLPage.mockResolvedValue({
      ok: false,
      result: { events: [], errors: ["HTTP 404: Not Found"] },
    });

    const source = {
      id: "test-source",
      url: "https://example.com/events",
      config: BASE_CONFIG,
    } as unknown as Source;

    const result = await adapter.fetch(source);
    expect(result.events).toHaveLength(0);
    expect(result.errors).toContain("HTTP 404: Not Found");
  });

  it("handles missing container gracefully (falls back to rowSelector)", async () => {
    const html = `<html><body><table><tbody><tr><td>March 15, 2026</td></tr></tbody></table></body></html>`;
    const $ = cheerio.load(html);
    mockFetchHTMLPage.mockResolvedValue({
      ok: true, html, $, structureHash: "x", fetchDurationMs: 50,
    });

    const source = {
      id: "test",
      url: "https://example.com",
      config: {
        ...BASE_CONFIG,
        containerSelector: "#nonexistent",
        rowSelector: "tbody tr",
        columns: { date: "td:nth-child(1)" },
      },
    } as unknown as Source;

    const result = await adapter.fetch(source);
    expect(result.events).toHaveLength(1);
    expect(result.diagnosticContext?.containerFound).toBe(false);
  });

  it("selects only first table when containerSelector is table:first-of-type (CFH3 pattern)", async () => {
    const twoTableHtml = `<html><body>
      <h2>Upcumming trails</h2>
      <table>
        <tr><td>#515</td><td>March 21, 2026</td><td>Mis-Man</td></tr>
        <tr><td>#516</td><td>April 4, 2026</td><td>TBD</td></tr>
      </table>
      <h2>Receding hareline</h2>
      <table>
        <tr><td>#122</td><td>March 21</td><td>Prostate Rights</td></tr>
        <tr><td>#129</td><td>March 22</td><td>Cums Late</td></tr>
      </table>
    </body></html>`;
    const $ = cheerio.load(twoTableHtml);
    mockFetchHTMLPage.mockResolvedValue({
      ok: true, html: twoTableHtml, $, structureHash: "x", fetchDurationMs: 50,
    });

    const source = {
      id: "cfh3-test",
      url: "https://capefearh3.com/hare-line/",
      config: {
        defaultKennelTag: "CFH3",
        containerSelector: "table:first-of-type",
        rowSelector: "tr",
        columns: { runNumber: "td:nth-child(1)", date: "td:nth-child(2)", hares: "td:nth-child(3)" },
      },
    } as unknown as Source;

    const result = await adapter.fetch(source);
    // Should only get events from first table (upcoming), not past trails
    expect(result.events).toHaveLength(2);
    expect(result.events[0].runNumber).toBe(515);
    expect(result.events[0].date).toBe("2026-03-21");
    expect(result.events[1].runNumber).toBe(516);
  });

  it("filters past events when maxPastDays is configured", async () => {
    // Create HTML with one future date and one old date (30 days ago)
    const today = new Date();
    const futureDate = new Date(today);
    futureDate.setDate(futureDate.getDate() + 7);
    const pastDate = new Date(today);
    pastDate.setDate(pastDate.getDate() - 30);
    const fmtDate = (d: Date) =>
      `${d.toLocaleString("en-US", { month: "long" })} ${d.getDate()}, ${d.getFullYear()}`;

    const html = `<html><body><table id="events"><tbody>
      <tr><td>${fmtDate(futureDate)}</td><td>Future Hare</td><td>Bar</td><td>100</td></tr>
      <tr><td>${fmtDate(pastDate)}</td><td>Old Hare</td><td>Pub</td><td>99</td></tr>
    </tbody></table></body></html>`;
    const $ = cheerio.load(html);
    mockFetchHTMLPage.mockResolvedValue({
      ok: true, html, $, structureHash: "x", fetchDurationMs: 50,
    });

    const source = {
      id: "test",
      url: "https://example.com",
      config: { ...BASE_CONFIG, columns: { date: "td:nth-child(1)", hares: "td:nth-child(2)", location: "td:nth-child(3)", runNumber: "td:nth-child(4)" }, maxPastDays: 14 },
    } as unknown as Source;

    const result = await adapter.fetch(source);
    expect(result.events).toHaveLength(1);
    expect(result.events[0].hares).toBe("Future Hare");
  });

  it("stops parsing when run numbers decrease (Cape Fear receding hareline)", async () => {
    // All rows use future dates so maxPastDays cannot filter them —
    // only stopWhenRunNumberDecreases prevents the receding rows from appearing
    const today = new Date();
    const d1 = new Date(today); d1.setDate(d1.getDate() + 7);
    const d2 = new Date(today); d2.setDate(d2.getDate() + 21);
    const d3 = new Date(today); d3.setDate(d3.getDate() + 35);
    const d4 = new Date(today); d4.setDate(d4.getDate() + 49);
    const d5 = new Date(today); d5.setDate(d5.getDate() + 63);
    const d6 = new Date(today); d6.setDate(d6.getDate() + 77);
    const fmt = (d: Date) => `${d.toLocaleString("en-US", { month: "long" })} ${d.getDate()}, ${d.getFullYear()}`;
    const html = `<html><body>
      <figure><table>
        <tr><td>514</td><td>${fmt(d1)}</td><td>Photo Spread</td></tr>
        <tr><td>515</td><td>${fmt(d2)}</td><td>Mis-Man</td></tr>
        <tr><td>516</td><td>${fmt(d3)}</td><td>TBD</td></tr>
        <tr><td>513</td><td>${fmt(d4)}</td><td>Stiffy</td></tr>
        <tr><td>250</td><td>${fmt(d5)}</td><td>Mission and Jello</td></tr>
        <tr><td>129</td><td>${fmt(d6)}</td><td>Cums Late</td></tr>
      </table></figure>
    </body></html>`;
    const $ = cheerio.load(html);
    mockFetchHTMLPage.mockResolvedValue({
      ok: true, html, $, structureHash: "x", fetchDurationMs: 50,
    });

    const source = {
      id: "cfh3",
      url: "https://capefearh3.com/hare-line/",
      config: {
        defaultKennelTag: "cfh3",
        containerSelector: "figure:first-of-type table",
        rowSelector: "tr",
        columns: { runNumber: "td:nth-child(1)", date: "td:nth-child(2)", hares: "td:nth-child(3)" },
        forwardDate: true,
        stopWhenRunNumberDecreases: true,
      },
    } as unknown as Source;

    const result = await adapter.fetch(source);
    // Should only get the 3 upcoming events (514, 515, 516), not the receding hareline
    expect(result.events).toHaveLength(3);
    expect(result.events.map(e => e.runNumber)).toEqual([514, 515, 516]);
  });

  it("parses hyphenated M-D dates and corrects year jumps (Cape Fear pattern)", async () => {
    // Pin "today" to March 29, 2026 so forwardDate behavior is deterministic:
    // 3-7 and 3-21 have passed → chrono pushes to 2027; 4-4+ are future → stay 2026
    vi.useFakeTimers();
    vi.setSystemTime(new Date(Date.UTC(2026, 2, 29, 12)));

    try {
      const html = `<html><body>
        <figure><table>
          <tr><th>Trail #</th><th>Date</th><th>Hare(s)</th></tr>
          <tr><td>514</td><td>3-7</td><td>Photo Spread</td></tr>
          <tr><td>515</td><td>3-21</td><td>Mis-Man</td></tr>
          <tr><td>516</td><td>4-4 EASTER WKND</td><td>TBD</td></tr>
          <tr><td>517</td><td>4-18</td><td>Triple B</td></tr>
          <tr><td>518</td><td>5-2</td><td>Plow Pants</td></tr>
          <tr><td>519</td><td>10-31: 5th Saturday Social HALLOWEEN</td><td>TBD</td></tr>
          <tr><td>520</td><td>7/24 – 7/26 PEG ISLAND</td><td>TBD</td></tr>
        </table></figure>
      </body></html>`;
      const $ = cheerio.load(html);
      mockFetchHTMLPage.mockResolvedValue({
        ok: true, html, $, structureHash: "x", fetchDurationMs: 50,
      });

      const source = {
        id: "cfh3-hyphen",
        url: "https://capefearh3.com/hare-line/",
        config: {
          defaultKennelTag: "cfh3",
          containerSelector: "figure:first-of-type table",
          rowSelector: "tr",
          columns: { runNumber: "td:nth-child(1)", date: "td:nth-child(2)", hares: "td:nth-child(3)" },
          forwardDate: true,
          maxPastDays: 14,
          stopWhenRunNumberDecreases: true,
        },
      } as unknown as Source;

      const result = await adapter.fetch(source);
      // 3-7 is >14 days past after year correction → filtered by maxPastDays re-apply
      // 3-21 is 8 days past → within maxPastDays window
      expect(result.events.map(e => e.runNumber)).toEqual([515, 516, 517, 518, 519, 520]);
      // All dates should be 2026 (year correction fixed 3-21 from 2027 → 2026)
      expect(result.events.every(e => e.date!.startsWith("2026-"))).toBe(true);
      const expectedMonthDays = ["03-21", "04-04", "04-18", "05-02", "10-31", "07-24"];
      expect(result.events.map(e => e.date?.substring(5))).toEqual(expectedMonthDays);
      expect(result.events[0].hares).toBe("Mis-Man");
      expect(result.events[1].hares).toBeUndefined(); // TBD filtered
    } finally {
      vi.useRealTimers();
    }
  });

  it("returns empty events when page has no matching rows", async () => {
    const html = `<html><body><div>No table here</div></body></html>`;
    const $ = cheerio.load(html);
    mockFetchHTMLPage.mockResolvedValue({
      ok: true, html, $, structureHash: "x", fetchDurationMs: 50,
    });

    const source = {
      id: "test",
      url: "https://example.com",
      config: BASE_CONFIG,
    } as unknown as Source;

    const result = await adapter.fetch(source);
    expect(result.events).toHaveLength(0);
    expect(result.diagnosticContext?.rowsFound).toBe(0);
  });
});

// bristolhash.org.uk/bogsruns.php, live 2026-12-18 (#3376, #3377). The 27/01 row is
// a special run in another colour; the 23/12 row says there is no run.
const BOGS_CELL = `style="font-size:14pt;color:#101010"`;
const bogsRow = (color: string, run: string, date: string, location: string, hares: string) =>
  `<tr bgcolor=${color} style="vertical-align:top;color:#101010;" ><td ${BOGS_CELL}>${run}</td><td ${BOGS_CELL}>${date} </td><td ${BOGS_CELL}>${location}</td><td ${BOGS_CELL}><a href="http://www.streetmap.co.uk/map">ST525761</a></td><td ${BOGS_CELL}>${hares}</td></tr>`;
const BOGS_HTML = `<html><body><table><tr bgcolor=Yellow><td>Run</td><td>Date</td></tr>
${bogsRow("#FFFFAA", "1079", "09/12/26", '7:00pm start &mdash; Short hash at 7:00pm followed, at 8:00pm, by The Bogs H3 Grand Christmas Supper. <!--hpageEND--><span style="font-family:comic sans MS;color:blue">Llama Day ', "Dressing Down ")}
${bogsRow("#FFFFAA", "<!---->", "23/12/26", "<i>No hash this week.</i> ", " ")}
${bogsRow("#FFFFAA", "1081", "30/12/26", 'T.B.A. <!--hpageEND--><span style="font-family:comic sans MS;color:blue">National Bacon Day ', "Eager&nbsp;Beaver ")}
<tr style="background-color:#ffffff"><td colspan="5" align="center" style="vertical-align:top;color:#00aa00;font-size:13pt"> <span style=font-size:10pt><b><i>2027! Happy New Year!</i></b></span> </td></tr>
${bogsRow("#FFFFAA", "1084", "20/01/27", 'The Duke of Cornwall, Pump Square, Pill <a href="http://maps.google.com/?q=BS20 0BG">BS20 0BG</a>. Near the sailing club. <!--hpageEND--><span style="font-family:comic sans MS;color:blue">Penguin Awareness Day ', "Legolas ")}
${bogsRow("#e0e0ff", "1085", "27/01/27", 'The Haggis Hash (veggie options available). <!--hpageEND--><span style="font-family:comic sans MS;color:blue">Chocolate Cake Day ', "Briggie and Ballsport ")}
${bogsRow("#FFFFAA", "1090", "03/03/27", '<!--hpageEND--><span style="font-family:comic sans MS;color:blue"> <span style=color:#c0c0c0><i>Hare wanted.</i></span> ', " ")}
</table></body></html>`;

const BOGS_CONFIG: GenericHtmlConfig = {
  containerSelector: "table",
  rowSelector: 'tr[style*="vertical-align:top"]',
  columns: {
    runNumber: "td:nth-child(1)",
    date: "td:nth-child(2)",
    location: "td:nth-child(3)",
    hares: "td:nth-child(5)",
    title: 'td:nth-child(3) span[style*="comic"]',
  },
  defaultKennelTag: "bogs-h3",
  dateLocale: "en-GB",
  locationTruncateAfter: "uk-postcode",
  locationRequiresPostcode: true,
  defaultStartTime: "19:15",
  titleStripPatterns: [String.raw`\bhare\s+(?:wanted|needed)\.?`],
  startTimeFromLocation: true,
  cancelledIfMatches: [String.raw`^no\s+hash\b`],
};

describe("GenericHtmlAdapter run-list options (BOGS, Bristol)", () => {
  const adapter = new GenericHtmlAdapter();

  it("reads every run row, its theme title and a stated start time; reports the no-hash week", async () => {
    mockFetchHTMLPage.mockResolvedValue({
      ok: true, html: BOGS_HTML, $: cheerio.load(BOGS_HTML), structureHash: "h", fetchDurationMs: 1,
    });
    const result = await adapter.fetch({ id: "s", url: "https://bristolhash.org.uk/bogsruns.php", config: BOGS_CONFIG } as unknown as Source);

    expect(result.events.map((e) => [e.date, e.runNumber, e.title, e.startTime, e.location])).toEqual([
      ["2026-12-09", 1079, "Llama Day", "19:00", null],
      ["2026-12-30", 1081, "National Bacon Day", "19:15", null],
      ["2027-01-20", 1084, "Penguin Awareness Day", "19:15", "The Duke of Cornwall, Pump Square, Pill BS20 0BG"],
      ["2027-01-27", 1085, "Chocolate Cake Day", "19:15", null],
      ["2027-03-03", 1090, undefined, "19:15", null],
    ]);
    expect(result.cancelledRuns).toEqual([
      { date: "2026-12-23", kennelTags: ["bogs-h3"], startTime: "19:15", runNumber: undefined, title: undefined, onlyRunThatDay: true },
    ]);
  });

  it("reports no cancelled runs without cancelledIfMatches", async () => {
    mockFetchHTMLPage.mockResolvedValue({
      ok: true, html: BOGS_HTML, $: cheerio.load(BOGS_HTML), structureHash: "h", fetchDurationMs: 1,
    });
    const config = { ...BOGS_CONFIG, cancelledIfMatches: undefined };
    const result = await adapter.fetch({ id: "s", url: "u", config } as unknown as Source);
    expect(result.cancelledRuns).toBeUndefined();
    expect(result.events.some((e) => e.date === "2026-12-23")).toBe(true);
  });

  it("reads a start time typed into the location cell", () => {
    // allprint.php 12/12/26 BRIS row, as quoted in #3478.
    expect(startTimeFromLocationText("The BH3 Christmas Party Hash! Noon start at The Knights Templar. Central Bristol route.")).toBe("12:00");
    expect(startTimeFromLocationText("7:00pm start — Short hash at 7:00pm")).toBe("19:00");
    expect(startTimeFromLocationText("Meet 7.30 pm start prompt")).toBe("19:30");
    expect(startTimeFromLocationText("7 p.m. start at the pub")).toBe("19:00");
    expect(startTimeFromLocationText("7pm start")).toBe("19:00");
    expect(startTimeFromLocationText("7.30 p.m. start")).toBe("19:30");
    expect(startTimeFromLocationText("The Angel Inn, Long Ashton, BS41 9LT")).toBeUndefined();
    expect(startTimeFromLocationText("Starts at 7pm, back by 9pm")).toBeUndefined();
  });

  it("keeps the default time without startTimeFromLocation", async () => {
    mockFetchHTMLPage.mockResolvedValue({
      ok: true, html: BOGS_HTML, $: cheerio.load(BOGS_HTML), structureHash: "h", fetchDurationMs: 1,
    });
    const config = { ...BOGS_CONFIG, startTimeFromLocation: undefined };
    const result = await adapter.fetch({ id: "s", url: "u", config } as unknown as Source);
    expect(result.events[0].startTime).toBe("19:15");
  });
});

describe("fixYearMonotonicity", () => {
  const makeEvent = (date: string, runNumber?: number) => ({
    date,
    kennelTags: ["TEST"],
    sourceUrl: "https://example.com",
    runNumber,
  });

  it("corrects year jumps when run numbers are ascending", () => {
    const events = [
      makeEvent("2027-03-07", 514),
      makeEvent("2027-03-21", 515),
      makeEvent("2026-04-04", 516),
      makeEvent("2026-04-18", 517),
    ];
    const fixed = fixYearMonotonicity(events);
    expect(fixed.map(e => e.date)).toEqual([
      "2026-03-07",
      "2026-03-21",
      "2026-04-04",
      "2026-04-18",
    ]);
  });

  it("returns unchanged when dates are already monotonic", () => {
    const events = [
      makeEvent("2026-03-07", 514),
      makeEvent("2026-04-04", 515),
      makeEvent("2026-05-02", 516),
    ];
    const fixed = fixYearMonotonicity(events);
    expect(fixed.map(e => e.date)).toEqual(["2026-03-07", "2026-04-04", "2026-05-02"]);
  });

  it("returns unchanged when events have no run numbers", () => {
    const events = [
      makeEvent("2027-03-07"),
      makeEvent("2026-04-04"),
    ];
    const fixed = fixYearMonotonicity(events);
    expect(fixed.map(e => e.date)).toEqual(["2027-03-07", "2026-04-04"]);
  });

  it("returns unchanged when run numbers are not ascending", () => {
    const events = [
      makeEvent("2027-03-07", 516),
      makeEvent("2026-04-04", 514),
    ];
    const fixed = fixYearMonotonicity(events);
    expect(fixed.map(e => e.date)).toEqual(["2027-03-07", "2026-04-04"]);
  });

  it("preserves legitimate Dec→Jan year boundary", () => {
    const events = [
      makeEvent("2026-12-05", 535),
      makeEvent("2027-01-16", 536),
    ];
    const fixed = fixYearMonotonicity(events);
    expect(fixed.map(e => e.date)).toEqual(["2026-12-05", "2027-01-16"]);
  });

  it("handles mixed events with and without run numbers", () => {
    const events = [
      makeEvent("2027-03-07", 514),
      makeEvent("2026-03-15"),          // no run number
      makeEvent("2026-04-04", 516),
    ];
    const fixed = fixYearMonotonicity(events);
    // #514 compared to #516: 2027-03-07 > 2026-04-04 by >6mo → subtract year
    expect(fixed[0].date).toBe("2026-03-07");
    // Event without run number is unchanged
    expect(fixed[1].date).toBe("2026-03-15");
    expect(fixed[2].date).toBe("2026-04-04");
  });
});

describe("parseEventRow directions (#3867)", () => {
  const config: GenericHtmlConfig = {
    containerSelector: "table",
    rowSelector: "tr",
    columns: { date: "td:nth-child(1)", location: "td:nth-child(2)" },
    defaultKennelTag: "grey",
    dateLocale: "en-GB",
    locationTruncateAfter: "uk-postcode",
    locationOmitIfMatches: [String.raw`^t\.?b\.?[ad]\.?$`],
    directions: {
      afterComment: "hpageEND",
      skipSelector: 'span[style*="color:blue"]',
      gridRefSelector: "td:nth-child(3)",
    },
  };
  const parse = (venue: string, gridRef = "") => {
    const $ = cheerio.load(`<table><tr><td>29/12/26</td><td>${venue}</td><td>${gridRef}</td></tr></table>`);
    return parseEventRow($, $("tr"), config, "https://example.com");
  };
  const theme = '<span style="font-family:comic sans MS;color:blue">National Bacon Day</span>';

  it("keeps the notes after the marker and the grid ref, without the theme day", () => {
    const row = parse(`The Village Inn BS34 6FG<!--hpageEND--> Off the A38. <i>Park on road.</i> <!--hpageEND-->${theme}`, "ST606803");
    expect(row?.location).toBe("The Village Inn BS34 6FG");
    expect(row?.description).toBe("Off the A38. Park on road. OS ref: ST606803");
  });

  it("clears the description when the row has no notes or grid ref", () => {
    expect(parse(`T.B.A. <!--hpageEND-->${theme}`)?.description).toBeNull();
    expect(parse("The Nova Scotia BS1 6XJ")?.description).toBeNull();
  });

  it("publishes no phone number from the notes", () => {
    // Made-up number.
    expect(parse("Pub BS1 6XJ<!--hpageEND--> Lost? Ring 01632 960123.")?.description).toBe("Lost? Ring .");
  });

  it.each([
    "07700&nbsp;900123",
    "07700 <b>900123</b>",
    "07700\n900123",
    "(0117) 496 0123",
    "(01632) 960 123",
    "07700.900123",
  ])("removes the made-up number written as %j", (number) => {
    expect(parse(`Pub BS1 6XJ<!--hpageEND--> Ring ${number} now`)?.description).toBe("Ring now");
  });

  it("drops a theme day nested inside the notes", () => {
    expect(parse(`Pub BS1 6XJ<!--hpageEND--> <i>Park here. ${theme}</i>`)?.description).toBe("Park here.");
  });

  it("leaves the description alone without the option", () => {
    const $ = cheerio.load("<table><tr><td>29/12/26</td><td>Pub<!--hpageEND--> Notes</td></tr></table>");
    expect(parseEventRow($, $("tr"), { ...config, directions: undefined }, "https://example.com")).not.toHaveProperty("description");
  });
});
