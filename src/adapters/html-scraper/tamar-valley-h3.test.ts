import { readFileSync } from "node:fs";
import path from "node:path";
import * as cheerio from "cheerio";
import type { Source } from "@/generated/prisma/client";
import { parseForwardRows, parseNextRun, parseStartBanner, splitVenueTheme, TamarValleyH3Adapter } from "./tamar-valley-h3";

vi.mock("../utils", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../utils")>()),
  fetchHTMLPage: vi.fn(),
}));
import { fetchHTMLPage } from "../utils";

/** Real tvh3.co.uk homepage captured 2026-11-05 (iso-8859-1, MS-Word/FrontPage markup). */
const HTML = new TextDecoder("iso-8859-1").decode(
  readFileSync(path.join(__dirname, "fixtures/tamar-valley-h3-index-2026-11-05.html.fixture")),
);
const URL = "https://www.tvh3.co.uk/";

describe("Tamar Valley H3 homepage", () => {
  const $ = cheerio.load(HTML);

  it("reads the start time from the site banner", () => {
    expect(parseStartBanner($("body").text().replaceAll(/\s+/g, " "))).toBe("19:00");
    expect(parseStartBanner("no banner here")).toBe("19:00");
    expect(parseStartBanner("TVH3 runs start at 7.30pm")).toBe("19:30");
  });

  it("parses the labelled next-run block", () => {
    expect(parseNextRun($, "19:00", URL)).toEqual({
      date: "2026-11-09",
      kennelTags: ["tamar-h3"],
      runNumber: 2381,
      startTime: "19:00",
      location: "Denham Woods Car Park",
      hares: "Bottom & Trip Advisor",
      description: "Start what3words: ///joke.huddled.whisker\nOn Down: Drake Manor Inn, Buckland Monachorum",
      sourceUrl: URL,
    });
  });

  it("parses the forward table with DD/MM/YY dates and TBA placeholders", () => {
    const rows = parseForwardRows($, "19:00", URL);
    expect(rows.map((r) => [r.runNumber, r.date])).toEqual([
      [2382, "2026-11-16"],
      [2383, "2026-11-23"],
      [2384, "2026-11-30"],
      [2385, "2026-12-07"],
      [2386, "2026-12-14"],
    ]);
    expect(rows[0]).toMatchObject({
      hares: "Scupper Sucker & Pist 'N' Broke",
      location: "Little Down Lane, Roborough Down",
      description: "On Down: The Walkhampton Inn, Walkhampton",
    });
    expect(rows[1].location).toBeUndefined();
    expect(rows[1].description).toBeUndefined();
  });

  it("splits a 'venue - theme run' start cell into location and title (#3080)", () => {
    // Next-run block of #2387 as published on 2026-12-15.
    const block = cheerio.load(
      "<table>" +
        "<tr><td>Hash No:</td><td>2387</td></tr>" +
        "<tr><td>Date:</td><td>21st December 2026</td></tr>" +
        "<tr><td>Start:</td><td>Morwhellam Quay - Mince Pie Run - what3words - ///flop.builders.spaces - See the Events page for information</td></tr>" +
        "<tr><td>On Down:</td><td>The Ship Inn, Morwhellam Quay</td></tr>" +
        "<tr><td>Hares:</td><td>Spit Ends</td></tr>" +
        "</table>",
    );
    expect(parseNextRun(block, "19:00", URL)).toMatchObject({
      runNumber: 2387,
      title: "Mince Pie Run",
      location: "Morwhellam Quay",
      hares: "Spit Ends",
    });
  });

  it("splits only a theme that names a run or hash (#3080)", () => {
    expect(splitVenueTheme("Morwhellam Quay - Mince Pie Run")).toEqual({ venue: "Morwhellam Quay", title: "Mince Pie Run" });
    expect(splitVenueTheme("Tavistock - Red Dress Hash")).toEqual({ venue: "Tavistock", title: "Red Dress Hash" });
    // A dashed place name stays a venue.
    expect(splitVenueTheme("Shaugh Bridge - Dewerstone Car Park")).toEqual({ venue: "Shaugh Bridge - Dewerstone Car Park" });
    expect(splitVenueTheme("Denham Woods Car Park")).toEqual({ venue: "Denham Woods Car Park" });
    // A named trail is a place, not a theme.
    expect(splitVenueTheme("Horrabridge - Drake's Trail")).toEqual({ venue: "Horrabridge - Drake's Trail" });
    // Only " - " with spaces separates; a hyphenated name stays whole.
    expect(splitVenueTheme("Bere Alston-Run")).toEqual({ venue: "Bere Alston-Run" });
    // A note after the theme stays with the title.
    expect(splitVenueTheme("Morwhellam Quay - Mince Pie Run - Fancy Dress")).toEqual({
      venue: "Morwhellam Quay",
      title: "Mince Pie Run - Fancy Dress",
    });
  });

  it("returns null when the next-run block is missing", () => {
    expect(parseNextRun(cheerio.load("<table><tr><td>Hello</td></tr></table>"), "19:00", URL)).toBeNull();
  });
});

describe("TamarValleyH3Adapter.fetch", () => {
  const source = { url: URL, scrapeDays: 90 } as Source;

  it("merges the next run with the forward table", async () => {
    vi.mocked(fetchHTMLPage).mockResolvedValue({
      ok: true, $: cheerio.load(HTML), html: HTML, structureHash: "h", fetchDurationMs: 1,
    } as never);
    const result = await new TamarValleyH3Adapter().fetch(source, { days: 3650 });
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => e.runNumber)).toEqual([2381, 2382, 2383, 2384, 2385, 2386]);
  });

  it("fails loud when the next-run block is missing", async () => {
    const html = "<table><tr><td>Hi</td></tr></table>";
    vi.mocked(fetchHTMLPage).mockResolvedValue({
      ok: true, $: cheerio.load(html), html, structureHash: "h", fetchDurationMs: 1,
    } as never);
    const result = await new TamarValleyH3Adapter().fetch(source);
    expect(result.events).toEqual([]);
    expect(result.errors[0]).toContain("next-run block");
  });
});
