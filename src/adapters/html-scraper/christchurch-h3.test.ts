import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as cheerio from "cheerio";
import { ChristchurchH3Adapter, parseHareCell, parseVenueLines } from "./christchurch-h3";
import type { GenericHtmlConfig } from "./generic";
import type { Source } from "@/generated/prisma/client";

// Pins the "Receding Hareline" homepage <table> (#1533) and the paragraph that
// announces the next run (#4146). The clock is frozen because the source dates
// are year-less and resolve relative to "now".

vi.mock("../utils", async () => {
  const actual = await vi.importActual("../utils");
  return { ...actual, fetchHTMLPage: vi.fn() };
});

import { fetchHTMLPage } from "../utils";
const mockFetchHTMLPage = vi.mocked(fetchHTMLPage);

// Verbatim from christchurchhash.net.nz/ (the only <table> on the page). The
// header row, the two "Hare Needed" placeholder hares, and the "Winter Camp"
// / "TBA" placeholder addresses are all real source shapes the config must
// handle.
const RECEDING_HARELINE_HTML = `
<html><body>
<p><strong>Receding Hareline (Upcumming Runs)</strong></p>
<figure class="wp-block-table alignleft"><table><tbody>
<tr><td><strong>Run #</strong></td><td><strong>Date:</strong></td><td><strong>Hare:</strong></td><td><strong>Address:</strong></td></tr>
<tr><td>2634</td><td>15/06</td><td>Lone Ranger/GNK</td><td>TBA</td></tr>
<tr><td>2635</td><td>22/06</td><td><em>Hare Needed</em></td><td></td></tr>
<tr><td>2636</td><td>29/06</td><td><em>Hare Needed</em></td><td></td></tr>
<tr><td>2637</td><td>06/07</td><td><em>Hare Needed</em></td><td></td></tr>
<tr><td>2638</td><td>11/07</td><td>Committee</td><td>Winter Camp</td></tr>
</tbody></table></figure>
</body></html>
`;

// Mirrors the "Christchurch H3 Website Hareline" source config in
// prisma/seed-data/sources.ts. NOTE: the seed config also sets
// `upcomingOnly: true`, but that is a Source-level / scrape.ts pipeline-boundary
// flag (not a GenericHtmlConfig field), so it is intentionally absent here.
// Deliberately NO `forwardDate` — see the "stale site" test below.
const CHH3_CONFIG: GenericHtmlConfig = {
  containerSelector: "table",
  rowSelector: "tr",
  columns: {
    runNumber: "td:nth-child(1)",
    date: "td:nth-child(2)",
    hares: "td:nth-child(3)",
    location: "td:nth-child(4)",
  },
  defaultKennelTag: "christchurch-h3",
  dateLocale: "en-GB",
  maxPastDays: 7,
  maxFutureDays: 70,
  defaultStartTime: "18:30",
  locationOmitIfMatches: ["^TBA$", "^Winter Camp"],
};

const source = {
  id: "chh3-hareline",
  url: "https://christchurchhash.net.nz/",
  config: CHH3_CONFIG,
} as unknown as Source;

function mockPage(html = RECEDING_HARELINE_HTML) {
  const $ = cheerio.load(html);
  mockFetchHTMLPage.mockResolvedValue({
    ok: true,
    html,
    $,
    structureHash: "chh3hash",
    fetchDurationMs: 10,
  });
}

describe("CHH3 receding hareline", () => {
  const adapter = new ChristchurchH3Adapter();

  // Freeze the clock inside the hareline's active window so the year-less
  // DD/MM rows resolve to deterministic 2026 dates.
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-11T12:00:00Z"));
    mockFetchHTMLPage.mockReset();
    mockPage();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("extracts the 5 hareline rows and skips the header row", async () => {
    const result = await adapter.fetch(source);
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(5); // header "Date:" → chrono null → skipped
    // Order is preserved from the source table (it.each below asserts identity).
    expect(result.events.map((e) => e.runNumber)).toEqual([
      2634, 2635, 2636, 2637, 2638,
    ]);
  });

  it.each([
    { run: 2634, date: "2026-06-15", hares: "Lone Ranger/GNK" },
    { run: 2635, date: "2026-06-22", hares: "Hare Needed" },
    { run: 2636, date: "2026-06-29", hares: "Hare Needed" },
    { run: 2637, date: "2026-07-06", hares: "Hare Needed" },
    { run: 2638, date: "2026-07-11", hares: "Committee" },
  ])("parses run #$run → $date with verbatim hare", async ({ run, date, hares }) => {
    const result = await adapter.fetch(source);
    const event = result.events.find((e) => e.runNumber === run);
    expect(event).toBeDefined();
    expect(event!.date).toBe(date); // en-GB DD/MM → current-year UTC-noon date
    expect(event!.hares).toBe(hares); // "Hare Needed" passes through verbatim
    expect(event!.startTime).toBe("18:30");
    expect(event!.kennelTags).toEqual(["christchurch-h3"]);
  });

  it("drops placeholder/camp addresses (TBA, Winter Camp) and empty cells", async () => {
    const result = await adapter.fetch(source);
    // Every address in the fixture is either TBA, empty, or "Winter Camp" —
    // none is a geocodable venue, so location should be cleared on all rows.
    for (const event of result.events) {
      expect(event.location).toBeFalsy();
    }
  });

  it("does NOT roll stale rows into next-year phantoms once they pass", async () => {
    // Regression for the forwardDate phantom (#1533 review): freeze the clock
    // AFTER the last listed row. With no forwardDate, the passed DD/MM rows
    // resolve to current-year past dates and maxPastDays drops them — they must
    // NOT reappear as 2027 future events.
    vi.setSystemTime(new Date("2026-08-01T12:00:00Z"));
    mockPage();
    const result = await adapter.fetch(source);
    expect(result.events).toHaveLength(0);
    expect(result.events.some((e) => e.date.startsWith("2027"))).toBe(false);
  });

  it("does NOT emit far-future rows from a stale source (maxFutureDays guard)", async () => {
    // Regression for the forwardDate phantom (#1533 review, Codex P1): freeze
    // the clock BEFORE the rows so the year-less DD/MM dates resolve to the
    // current year but land >70 days out — the same shape as last year's stale
    // table whose December rows resolve to this December. maxFutureDays must
    // drop them so they never become phantom future runs.
    vi.setSystemTime(new Date("2026-03-01T12:00:00Z")); // rows are ~106–132 days out
    mockPage();
    const result = await adapter.fetch(source);
    expect(result.events).toHaveLength(0);
  });
});

/** The homepage in December 2026: the next run in a paragraph, the one after it in the table. */
const nextRunPage = (nextRun: string, rows: string) => `
<html><body>
<p>We are a mixed hash and run every Monday at 6.30pm from different locations around the city.</p>
<p><strong><span>Run Number: <span>2667</span><br />${nextRun}</p>
<p><strong>Please Bring: </strong><br /><em>&#8211; A pannikin </em></p>
<figure class="wp-block-table alignleft"><table><tbody>
<tr><td><strong>Run #</strong></td><td><strong>Date:</strong></td><td><strong>Hare:</strong></td><td><strong>Address:</strong></td></tr>
${rows}
</tbody></table></figure>
</body></html>`;

const NEXT_RUN = `Date:</span> <span>28th December<br /><span>Time:</span> 3 p.m.<br /><span>Hare:</span></span> <span>007</span></strong><br /><strong><span>Location:</span> 89 Loburn Kowai Rd</strong>`;
const JANUARY_ROW = `<tr><td>GC</td><td>5/1</td><td>Dogs Bollocks</td><td>Carpark on the corner of Breezes Rd and Avondale Rd<br>On on at 4 Example Place</td></tr>`;

describe("CHH3 next run", () => {
  const adapter = new ChristchurchH3Adapter();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-27T12:00:00Z"));
    mockFetchHTMLPage.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("adds the announced run, with its own start time, to the table's (#4146)", async () => {
    mockPage(nextRunPage(NEXT_RUN, JANUARY_ROW));
    const result = await adapter.fetch(source, { days: 365 });
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(2);
    expect(result.events.find((e) => e.date === "2026-12-28")).toMatchObject({
      runNumber: 2667,
      startTime: "15:00",
      hares: "007",
      location: "89 Loburn Kowai Rd",
    });
    expect(result.events.find((e) => e.date === "2027-01-05")).toMatchObject({
      startTime: "18:30",
      hares: "Dogs Bollocks",
      location: "Carpark on the corner of Breezes Rd and Avondale Rd",
      onAfter: "4 Example Place",
    });
  });

  it("lists a run that is in both places once, with the paragraph's details", async () => {
    const row = `<tr><td>2667</td><td>28/12</td><td>007<br>3pm start</td><td>TBA</td></tr>`;
    mockPage(nextRunPage(NEXT_RUN, row));
    const result = await adapter.fetch(source, { days: 365 });
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ runNumber: 2667, startTime: "15:00", location: "89 Loburn Kowai Rd" });
  });

  it("drops an announcement that is still up long after the run", async () => {
    vi.setSystemTime(new Date("2027-02-01T12:00:00Z"));
    mockPage(nextRunPage(NEXT_RUN, ""));
    const result = await adapter.fetch(source, { days: 365 });
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  it("reports an announced run whose date it can't read", async () => {
    mockPage(nextRunPage("Date:</span> see below</strong>", JANUARY_ROW));
    const result = await adapter.fetch(source, { days: 365 });
    expect(result.errors).toEqual([expect.stringContaining("2667")]);
    expect(result.events).toHaveLength(1);
  });

  it("keeps an occasion typed as the hare out of the hares (#3438)", async () => {
    mockPage(nextRunPage(NEXT_RUN, `<tr><td>2669</td><td>9/1</td><td>Beach Run</td><td>The Old Pier Hotel</td></tr>`));
    const result = await adapter.fetch(source, { days: 365 });
    expect(result.events.find((e) => e.runNumber === 2669)).toMatchObject({
      hares: null,
      title: "Beach Run",
      location: "The Old Pier Hotel",
    });
  });
});

describe("parseHareCell", () => {
  it.each([
    ["007 3pm start", { hares: "007", startTime: "15:00" }],
    ["Christmas Run", { hares: null, title: "Christmas Run" }],
    ["Lone Ranger/GNK", { hares: "Lone Ranger/GNK" }],
    ["Cut & Run", { hares: "Cut & Run" }],
    ["Hare Needed", {}],
    ["TBA", {}],
  ])("%s", (cell, expected) => {
    expect(parseHareCell(cell)).toEqual(expected);
  });
});

describe("parseVenueLines", () => {
  it("joins the lines of a venue and has no on-after when none is named", () => {
    expect(parseVenueLines(["The Old Pier Hotel", "Main Rd"])).toEqual({ location: "The Old Pier Hotel, Main Rd" });
  });
});
