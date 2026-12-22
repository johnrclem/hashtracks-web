import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ChiangMaiHHHAdapter, parseChiangMaiHareline } from "./chiangmai-hhh";
import * as utils from "../utils";
import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";

const CSH3_URL = "https://www.chiangmaih3.com/hareline.php?hid=1";

// The kennel menu repeats on every page; each menu form carries its own `hid`.
// The parser must read the hareline form's hid, not one of these.
const MENU =
  "<table><tr bgcolor=black><td align=center><form method=get action=routing.php>" +
  "<input type=hidden name=cid value=><input type=hidden name=uid value=><input type=hidden name=hid value=2>" +
  "<select name=mnuid class='menuSelect'><option value='58'>Hareline</option></select></form></td></tr></table>";

function harelinePage(hid: string, rows: string): string {
  return (
    `<html><body>${MENU}<center><h2>H A R E&nbsp;&nbsp;&nbsp;L I N E</h2>` +
    `<table align=center bgcolor=white><form methos=post action=hareline.php>` +
    `<input type=hidden name=cid value=><input type=hidden name=uid value=><input type=hidden name=hid value=${hid}>` +
    `<tr><td>From Date:</td><td><input size=6 name=date1 value='2026-12-01'></td></tr>` +
    `<tr><td><input type=submit value=Re-Load></form></td></tr></table>` +
    `<style>.mytable { border-collapse: collapse; }</style>` +
    `<br><table class='mytable'><tr><td><font face='arial' size='3'><b>Date</b></td>` +
    `<td align=right><font face='arial' size='3'><b>Nr</b></td><td><font face='arial' size='3'><b>Hare</b></td>` +
    `<td><font face='arial' size='3'><b>CoHare</b></td></tr>${rows}</table></body></html>`
  );
}

function row(date: string, nr: string, hare: string, coHare: string): string {
  return (
    `<tr><td>${date}</td><td>${nr}</td><td><font face='arial' size='3'>${hare}</td>` +
    `<td><font face='arial' size='3'>${coHare}</td>`
  );
}

// Rows from the live CSH3 page (hareline.php?hid=1), 17 Dec 2026, default
// Dec–Feb window. Note the trailing spaces and the Sunday double-header.
const CSH3_ROWS = [
  row("Sat 05-Dec", "1842", "Stumbling Dyke", "Deep Throat"),
  row("Sat 12-Dec", "1843", "Anal Vice ", "Strangely Anal"),
  row("Sat 26-Dec", "1845", "Bushy Tail", "No CoHare"),
  row("Sat 02-Jan", "1846", "Graven Image", "No CoHare"),
  row("Sat 16-Jan", "1848", "Skid Mark", "40 Year Sirgin "),
  row("Sun 17-Jan", "1849", "40 Year Sirgin ", "Skid Mark"),
  row("Sat 30-Jan", "1850", "Pigshit", "Big Ugly Fuck "),
].join("");

const OPTS = {
  hid: "1",
  kennelTag: "csh3",
  sourceUrl: CSH3_URL,
  windowStart: "2026-12-01",
  defaultTime: "17:00",
};

describe("parseChiangMaiHareline", () => {
  it("parses every row of the live CSH3 table", () => {
    const { events, errors, rowsFound } = parseChiangMaiHareline(harelinePage("1", CSH3_ROWS), OPTS);
    expect(errors).toEqual([]);
    expect(rowsFound).toBe(7);
    expect(events.map((e) => [e.date, e.runNumber])).toEqual([
      ["2026-12-05", 1842],
      ["2026-12-12", 1843],
      ["2026-12-26", 1845],
      ["2027-01-02", 1846],
      ["2027-01-16", 1848],
      ["2027-01-17", 1849],
      ["2027-01-30", 1850],
    ]);
    expect(events[0]).toEqual({
      date: "2026-12-05",
      kennelTags: ["csh3"],
      runNumber: 1842,
      hares: "Stumbling Dyke & Deep Throat",
      startTime: "17:00",
      sourceUrl: CSH3_URL,
    });
  });

  it("joins hare and co-hare, trims them and drops 'No CoHare'", () => {
    const { events } = parseChiangMaiHareline(harelinePage("1", CSH3_ROWS), OPTS);
    expect(events[1].hares).toBe("Anal Vice & Strangely Anal");
    expect(events[2].hares).toBe("Bushy Tail");
  });

  it("doesn't repeat a hare listed in both cells", () => {
    const html = harelinePage("1", row("Sat 05-Dec", "1842", "Skid Mark", "Skid Mark "));
    expect(parseChiangMaiHareline(html, OPTS).events[0].hares).toBe("Skid Mark");
  });

  it("emits null (clear) for hares when both cells are placeholders", () => {
    const html = harelinePage("1", row("Sat 05-Dec", "1842", "Hare Needed", "No CoHare"));
    const { events } = parseChiangMaiHareline(html, OPTS);
    expect(events).toHaveLength(1);
    expect(events[0].hares).toBeNull();
  });

  it("leaves title unset so merge synthesizes '<Kennel> Trail #N' (#1058)", () => {
    const { events } = parseChiangMaiHareline(harelinePage("1", CSH3_ROWS), OPTS);
    expect(events.every((e) => e.title === undefined)).toBe(true);
  });

  it("starts a new year when the month goes backwards, across a two-year window", () => {
    const rows = [
      row("Mon 01-Dec", "1613", "Sirgin ", "Skid Mark"),
      row("Mon 05-Jan", "1618", "A", "No CoHare"),
      row("Mon 07-Dec", "1669", "Dyke Converter", "Footlong"),
      row("Mon 04-Jan", "1673", "B", "No CoHare"),
    ].join("");
    const { events, errors } = parseChiangMaiHareline(harelinePage("2", rows), {
      ...OPTS,
      hid: "2",
      windowStart: "2025-12-01",
    });
    expect(errors).toEqual([]);
    expect(events.map((e) => e.date)).toEqual(["2025-12-01", "2026-01-05", "2026-12-07", "2027-01-04"]);
  });

  it("puts a first row dated before the window's month in the next year", () => {
    const { events } = parseChiangMaiHareline(harelinePage("1", row("Sat 02-Jan", "1846", "X", "No CoHare")), OPTS);
    expect(events[0].date).toBe("2027-01-02");
  });

  it("rejects a row whose weekday doesn't match the inferred year", () => {
    const rows = row("Sat 05-Dec", "1842", "A", "No CoHare") + row("Mon 12-Dec", "1843", "B", "No CoHare");
    const { events, errors } = parseChiangMaiHareline(harelinePage("1", rows), OPTS);
    expect(events.map((e) => e.date)).toEqual(["2026-12-05"]);
    expect(errors[0]).toMatch(/"Mon 12-Dec" is not a Mon in 2026/);
  });

  it("reports an unreadable date cell", () => {
    const { events, errors } = parseChiangMaiHareline(harelinePage("1", row("TBA", "1842", "A", "B")), OPTS);
    expect(events).toEqual([]);
    expect(errors[0]).toMatch(/unreadable date "TBA"/);
  });

  it("fails loudly on another kennel's hareline (hid mismatch)", () => {
    const { events, errors } = parseChiangMaiHareline(harelinePage("2", CSH3_ROWS), OPTS);
    expect(events).toEqual([]);
    expect(errors[0]).toMatch(/hareline table not found \(page hid=2/);
  });

  it("fails loudly when redirected to the home page (no hareline table)", () => {
    const home = `<html><body>${MENU}<h1>Hash House Harrier kennels in Chiang Mai</h1></body></html>`;
    const { events, errors } = parseChiangMaiHareline(home, OPTS);
    expect(events).toEqual([]);
    expect(errors[0]).toMatch(/hareline table not found \(page hid=none/);
  });
});

describe("ChiangMaiHHHAdapter.fetch", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-17T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function source(overrides: Partial<Source> = {}): Source {
    return {
      id: "src-csh3",
      url: CSH3_URL,
      scrapeDays: 365,
      config: { harelineKey: "csh3", upcomingOnly: true },
      ...overrides,
    } as unknown as Source;
  }

  function mockPage(html: string, truncated?: boolean) {
    return vi.spyOn(utils, "fetchHTMLPage").mockResolvedValue({
      ok: true,
      html,
      truncated,
      $: cheerio.load(html),
      structureHash: "hash",
      fetchDurationMs: 5,
    });
  }

  it("requests the kennel's hid with a window from the 1st of last month, capped under a year", async () => {
    const spy = mockPage(harelinePage("1", CSH3_ROWS));
    const result = await new ChiangMaiHHHAdapter().fetch(source(), { days: 365 });

    const url = new URL(spy.mock.calls[0][0]);
    expect(url.host).toBe("www.chiangmaih3.com");
    expect(url.searchParams.get("hid")).toBe("1");
    expect(url.searchParams.get("date1")).toBe("2026-11-01");
    expect(url.searchParams.get("date2")).toBe("2027-10-31");
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(7);
    expect(result.events.every((e) => e.sourceUrl === CSH3_URL)).toBe(true);
  });

  it("starts the window in last year's December on the 1st of January", async () => {
    vi.setSystemTime(new Date("2027-01-01T01:00:00Z"));
    const spy = mockPage(harelinePage("1", CSH3_ROWS));
    const result = await new ChiangMaiHHHAdapter().fetch(source(), { days: 365 });
    const url = new URL(spy.mock.calls[0][0]);
    expect(url.searchParams.get("date1")).toBe("2026-12-01");
    expect(url.searchParams.get("date2")).toBe("2027-11-30");
    expect(result.events[0].date).toBe("2026-12-05");
  });

  it("uses today + days as the window end when that is under a year", async () => {
    const spy = mockPage(harelinePage("1", CSH3_ROWS));
    await new ChiangMaiHHHAdapter().fetch(source(), { days: 90 });
    expect(new URL(spy.mock.calls[0][0]).searchParams.get("date2")).toBe("2027-03-17");
  });

  it("errors on an empty table instead of returning zero events silently", async () => {
    mockPage(harelinePage("1", ""));
    const result = await new ChiangMaiHHHAdapter().fetch(source(), { days: 365 });
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual(["ChiangMai csh3: zero events parsed from hareline"]);
  });

  describe("when the page never ends (#3963)", () => {
    const UNDATED = row("Date Unknown", "1853", "Hare Unknown", "CoHare Unknown");
    const cutPage = (rows: string) => harelinePage("1", rows).split("</table></body>")[0];

    it("reads the dated runs, caps the read and keeps reconcile off", async () => {
      const spy = mockPage(cutPage(CSH3_ROWS + UNDATED.repeat(50) + UNDATED.slice(0, 40)), true);
      const result = await new ChiangMaiHHHAdapter().fetch(source(), { days: 365 });
      expect(spy.mock.calls[0][1]).toEqual({ maxBytes: 200_000 });
      expect(result.errors).toEqual([]);
      expect(result.events.map((e) => e.runNumber)).toEqual([1842, 1843, 1845, 1846, 1848, 1849, 1850]);
      expect(result.pagination?.kennelPagesStopReason).toMatch(/never ends/);
      expect(result.diagnosticContext?.kennelPagesStopReason).toMatch(/never ends/);
      expect(result.structureHash).toBeUndefined();
    });

    it("errors when the cut falls inside the dated runs", async () => {
      mockPage(cutPage(CSH3_ROWS), true);
      const result = await new ChiangMaiHHHAdapter().fetch(source(), { days: 365 });
      expect(result.errors).toEqual([expect.stringContaining("cut inside its run list")]);
    });

    it("errors when the endless page has no dated run", async () => {
      mockPage(cutPage(UNDATED.repeat(50)), true);
      const result = await new ChiangMaiHHHAdapter().fetch(source(), { days: 365 });
      expect(result.errors).toEqual(["ChiangMai csh3: zero events parsed from hareline"]);
    });

    it("errors when a dated run follows an undated row, instead of dropping it", async () => {
      mockPage(harelinePage("1", CSH3_ROWS + UNDATED + row("Sat 13-Feb", "1854", "Skid Mark", "No CoHare")));
      const result = await new ChiangMaiHHHAdapter().fetch(source(), { days: 365 });
      expect(result.errors).toEqual([expect.stringContaining("a dated run follows")]);
    });

    it("leaves reconcile on for a page that ends", async () => {
      mockPage(harelinePage("1", CSH3_ROWS + UNDATED));
      const result = await new ChiangMaiHHHAdapter().fetch(source(), { days: 365 });
      expect(result.events).toHaveLength(7);
      expect(result.pagination?.kennelPagesStopReason).toBeNull();
      expect(result.structureHash).toBe("hash");
    });
  });

  it("errors for a harelineKey with no page on the new site (CH4, CGH3)", async () => {
    const spy = mockPage("");
    const result = await new ChiangMaiHHHAdapter().fetch(source({ config: { harelineKey: "ch4" } } as Partial<Source>));
    expect(spy).not.toHaveBeenCalled();
    expect(result.errors[0]).toMatch(/no hareline page for harelineKey "ch4"/);
  });
});
