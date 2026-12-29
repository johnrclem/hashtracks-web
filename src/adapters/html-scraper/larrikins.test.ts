import * as cheerio from "cheerio";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Source } from "@/generated/prisma/client";
import { LarrikinsAdapter, applyNextRunPanel, parseLarrikinsDate, parseLarrikinsRow, parseNextRunPanel } from "./larrikins";
import { fetchHTMLPage } from "../utils";

vi.mock("../utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils")>()),
  fetchHTMLPage: vi.fn(),
}));

const URL = "https://sydney.larrikins.org/sydney-south-habour-hhh-tuesday-beers/upcoming-larrikin-runs/";

describe("larrikins parseLarrikinsDate", () => {
  it("parses DD/MM/YYYY (UK)", () => {
    expect(parseLarrikinsDate("21/04/2026")).toBe("2026-04-21");
    expect(parseLarrikinsDate("5/05/2026")).toBe("2026-05-05");
  });

  it("returns null on junk", () => {
    expect(parseLarrikinsDate("")).toBeNull();
    expect(parseLarrikinsDate("April 13 2026")).toBeNull();
  });
});

describe("larrikins parseLarrikinsRow", () => {
  it("parses a full row", () => {
    const e = parseLarrikinsRow("21/04/2026", "2492", "Bejesus", URL);
    expect(e).not.toBeNull();
    expect(e!.date).toBe("2026-04-21");
    expect(e!.runNumber).toBe(2492);
    expect(e!.kennelTags[0]).toBe("larrikins-au");
    expect(e!.hares).toBe("Bejesus");
  });

  it("returns null on missing date", () => {
    expect(parseLarrikinsRow("", "2492", "Bejesus", URL)).toBeNull();
  });

  it("returns null on missing run number", () => {
    expect(parseLarrikinsRow("21/04/2026", "", "Bejesus", URL)).toBeNull();
  });

  it("tolerates missing hare", () => {
    const e = parseLarrikinsRow("21/04/2026", "2492", "", URL);
    expect(e).not.toBeNull();
    expect(e!.hares).toBeUndefined();
  });

  // #2851 — the fourth column now carries the suburb ("10/11/2026 2520 Lost in Fourskin Potts Point").
  it("reads the location column", () => {
    const e = parseLarrikinsRow("10/11/2026", "2520", "Lost in Fourskin", URL, " Potts Point ");
    expect(e!.location).toBe("Potts Point");
    expect(e!.runNumber).toBe(2520);
  });

  it("leaves a blank or TBC location undefined so it clears nothing", () => {
    expect(parseLarrikinsRow("24/11/2026", "2522", "TBC", URL, "TBC")!.location).toBeUndefined();
    expect(parseLarrikinsRow("24/11/2026", "2522", "TBC", URL, "")!.location).toBeUndefined();
    expect(parseLarrikinsRow("24/11/2026", "2522", "TBC", URL)!.location).toBeUndefined();
  });
});

// The home page's next-run panel (#4240, #4241): real markup, one <h3> per field.
const panelHtml = ({ start = "Sabre Reserve, Vernon St Bondi Junction", onInn = "The Mill" } = {}) => `
<h3><strong>Larrikin Hash details for next Tuesday</strong></h3>
<h3 class="wp-block-heading">Hare: Bejesus</h3>
<h3 class="wp-block-heading">Run: 2526</h3>
<h3 class="wp-block-heading">Date: Tuesday, 29 December 2026</h3>
<h3 class="wp-block-heading">Time: 6:30pm</h3>
<h3 class="wp-block-heading">Start: ${start}</h3>
<h3 class="wp-block-heading">On Inn: ${onInn}</h3>
<h3 class="wp-block-heading">58B Oxford Street, Bondi Junction </h3>
<h3 class="wp-block-heading"><a href="https://example.org/menu.pdf">Menu</a></h3>`;

const PANEL = {
  date: "2026-12-29",
  startTime: "18:30",
  location: "Sabre Reserve, Vernon St Bondi Junction",
  onAfter: "The Mill, 58B Oxford Street, Bondi Junction",
};

describe("larrikins next-run panel", () => {
  it("reads the panel's fields", () => {
    expect(parseNextRunPanel(cheerio.load(panelHtml()))).toEqual(PANEL);
  });

  it("leaves an open meeting point undefined and clears an open on-after", () => {
    const html = panelHtml({ start: "TBC", onInn: "TBC" }).replace("58B Oxford Street, Bondi Junction", "");
    expect(parseNextRunPanel(cheerio.load(html))).toMatchObject({ location: undefined, onAfter: null });
  });

  it.each([["6pm", "18:00"], ["6.30pm", "18:30"], ["TBC", undefined]])("reads the time %j as %j", (time, expected) => {
    expect(parseNextRunPanel(cheerio.load(panelHtml().replace("6:30pm", time)))?.startTime).toBe(expected);
  });

  it.each([
    ["Long Lunch 2027", "The Mill"], ["Cost: $5, cash", "The Mill"], ["Shop 2, 12 Foo St", "The Mill, Shop 2, 12 Foo St"],
  ])("with %j below the on-after gives %j", (below, expected) => {
    const html = panelHtml().replace("58B Oxford Street, Bondi Junction", below);
    expect(parseNextRunPanel(cheerio.load(html))?.onAfter).toBe(expected);
  });

  it("is null without a date", () => {
    expect(parseNextRunPanel(cheerio.load("<h3>Time: 6:30pm</h3>"))).toBeNull();
  });

  const rows = () => [
    parseLarrikinsRow("29/12/2026", "2527", "Bejesus", URL, "East")!,
    parseLarrikinsRow("5/01/2027", "2528", "Codpiece", URL, "North")!,
  ];

  it("matches by date, not by the panel's run number", () => {
    const events = rows();
    applyNextRunPanel(events, PANEL, "2026-12-29");
    expect(events[0]).toMatchObject({ ...PANEL, runNumber: 2527 });
    expect(events[1]).toEqual(rows()[1]);
  });

  it("changes nothing when no hareline row has the panel's date", () => {
    const events = rows();
    applyNextRunPanel(events, { ...PANEL, date: "2026-12-22" }, "2026-12-29");
    expect(events).toEqual(rows());
  });

  it.each([
    ["the panel can't be read", null],
    ["the panel's date has the wrong year", { ...PANEL, date: "2026-01-05" }],
    ["the panel's date is a year ahead", { ...PANEL, date: "2028-01-05" }],
  ])("holds back only the next run's area when %s", (_why, panel) => {
    const events = rows();
    applyNextRunPanel(events, panel, "2026-12-30");
    expect(events.map((e) => e.location)).toEqual(["East", undefined]);
  });
});

describe("LarrikinsAdapter.fetch", () => {
  const page = (html: string) => ({ ok: true, $: cheerio.load(html), html, structureHash: "h", fetchDurationMs: 1 }) as never;
  const TABLE = `<table><tbody><tr><td class="column-1">29/12/2026</td><td class="column-2">2527</td><td class="column-3">Bejesus</td><td class="column-4">East</td></tr></tbody></table>`;
  const source = { url: URL, scrapeDays: 180 } as Source;

  beforeEach(() => vi.mocked(fetchHTMLPage).mockReset());

  it("adds the panel to the hareline row", async () => {
    vi.mocked(fetchHTMLPage).mockResolvedValueOnce(page(TABLE)).mockResolvedValueOnce(page(panelHtml()));
    const result = await new LarrikinsAdapter().fetch(source, { days: 36500 });
    expect(vi.mocked(fetchHTMLPage).mock.calls[1][0]).toBe("https://sydney.larrikins.org/");
    expect(result.events).toEqual([expect.objectContaining(PANEL)]);
  });

  it("keeps the hareline and reports no error when the home page fails", async () => {
    vi.mocked(fetchHTMLPage).mockResolvedValueOnce(page(TABLE)).mockResolvedValueOnce({ ok: false, result: { events: [], errors: ["HTTP 500"] } } as never);
    const result = await new LarrikinsAdapter().fetch(source, { days: 36500 });
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(1);
    expect(result.diagnosticContext?.nextRunPanel).toBe("fetch failed");
  });
});
