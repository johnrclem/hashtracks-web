import {
  parseMerseyNextRunBlock,
  parseMerseyNextRuns,
  parseMerseyPastRunLine,
  splitByYearMarkers,
  MerseyThirstdaysAdapter,
} from "./mersey-thirstdays";
import type { Source } from "@/generated/prisma/client";

// Freeze time so chrono-node date inference is deterministic
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-01T12:00:00.000Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("MerseyThirstdaysAdapter", () => {
  describe("parseMerseyNextRunBlock", () => {
    it("parses a complete run block with all fields", () => {
      const block = [
        "16th April",
        "Run 600",
        "Hare: Snoozeanne",
        "On Inn: The Augustus John Peach St, Liverpool L3 5TX",
        "Nearest station: Liverpool Lime Street is 20 minutes walk away",
      ].join("\n");

      const run = parseMerseyNextRunBlock(block);
      expect(run).not.toBeNull();
      expect(run!.date).toBe("2026-04-16");
      expect(run!.runNumber).toBe(600);
      expect(run!.hares).toBe("Snoozeanne");
      expect(run!.location).toContain("Augustus John");
      expect(run!.location).toContain("L3 5TX");
      expect(run!.locationUrl).toContain("google.com/maps");
      expect(run!.nearestStation).toContain("Liverpool Lime Street");
      expect(run!.startTime).toBe("19:00");
    });

    it("handles TBC hares", () => {
      const block = [
        "30th April",
        "Run 599",
        "Hare: TBC",
      ].join("\n");

      const run = parseMerseyNextRunBlock(block);
      expect(run).not.toBeNull();
      expect(run!.date).toBe("2026-04-30");
      expect(run!.runNumber).toBe(599);
      expect(run!.hares).toBeUndefined();
    });

    it("parses A-to-B runs with Starting from field", () => {
      const block = [
        "28th May",
        "Run 602",
        "Hare: FCUK",
        "Starting from: Black Cat Parr Street, 25 Parr St, Liverpool L1 4JN",
        "Nearest station: Liverpool Central",
        "A to B run.",
      ].join("\n");

      const run = parseMerseyNextRunBlock(block);
      expect(run).not.toBeNull();
      expect(run!.location).toContain("Black Cat");
      expect(run!.location).toContain("L1 4JN");
      expect(run!.hares).toBe("FCUK");
    });

    it("parses multiple hares", () => {
      const block = [
        "18th June",
        "Run 604",
        "Hares: Snoozeanne and Mad Hatter",
      ].join("\n");

      const run = parseMerseyNextRunBlock(block);
      expect(run).not.toBeNull();
      expect(run!.hares).toBe("Snoozeanne and Mad Hatter");
    });

    it("handles special event without run number", () => {
      const block = [
        "9th May",
        "MTH3 600th Celebration Beatles Cruise",
        "Meet for 19:30 departure from Seacombe Ferry, Wallasey CH44 6PH",
      ].join("\n");

      const run = parseMerseyNextRunBlock(block);
      expect(run).not.toBeNull();
      expect(run!.date).toBe("2026-05-09");
      expect(run!.runNumber).toBeUndefined();
      expect(run!.location).toContain("CH44 6PH");
    });

    // The site, 14 December 2026. The markup leaves a space before the comma.
    const PARTY = [
      "17th December 6pm for 6:30pm start!",
      "Run 616 & Christmas Party!",
      'Hare: Sticky Rice + Just Paul a.k.a. "Currant Squeeze"',
      "Meet: Black Lodge Brewery Taproom , 3 Banks Rd, West Kirby, Wirral CH48 4HD",
      "On Inn: A sumptuous feast at the Royal Bengal , 150 Banks Rd, West Kirby, Wirral CH48",
      "0QB",
      "Please book your place on the WhatsApp group (or tell SR)",
      "Nearest station: West Kirby (start is right by the station, on-inn 10 minutes walk)",
    ].join("\n");

    it("takes the meeting time, meeting point and on-inn from a run that states them", () => {
      expect(parseMerseyNextRunBlock(PARTY)).toMatchObject({
        date: expect.stringMatching(/-12-17$/),
        runNumber: 616,
        startTime: "18:00",
        location: "Black Lodge Brewery Taproom, 3 Banks Rd, West Kirby, Wirral CH48 4HD",
        locationUrl: expect.stringMatching(/CH48.*4HD/),
        onAfter: "A sumptuous feast at the Royal Bengal, 150 Banks Rd, West Kirby, Wirral CH48 0QB",
        description: "6pm for 6:30pm start. Nearest station: West Kirby (start is right by the station, on-inn 10 minutes walk)",
      });
    });

    it("trims the date and the decoration off the stated start", () => {
      const run = parseMerseyNextRunBlock("18th June ** Note 6pm start! **\nRun 603");
      expect(run?.description).toBe("Note 6pm start");
    });

    it("meets at the on-inn, and gives no on-after, when no meeting point is stated", () => {
      const run = parseMerseyNextRunBlock(
        "28th January\nRun 617\nOn Inn: Lion Tavern, 67 Moorfields, Liverpool L2 2BP\nMeet: TBC",
      );
      expect(run).toMatchObject({ location: "Lion Tavern, 67 Moorfields, Liverpool L2 2BP", startTime: "19:00" });
      expect(run?.onAfter).toBeUndefined();
    });

    it.each([
      ["18:00", ["18th June ** Note 6pm start! **", "Run 603"]],
      ["18:00", ["15th December", "Run 513", "N.B. 6.00 p.m. for 6.30", "start.", "Buffet booked for 8.00 p.m."]],
      ["11:00", ["29th December", "Run 418", "11 am Start"]],
      ["19:00", ["12 October", "Run 535 12 October at 7.00 p.m."]],
      ["18:30", ["4th June", "Run 602", "Meet 6:30pm at the station"]],
      // Times that aren't the start.
      ["19:00", ["4th June", "Run 602", "Buffet booked for 8.00 p.m."]],
      ["19:00", ["4th June", "Run 602", "Train from Lime Street at 18.17 arriving 18.39"]],
      ["19:00", ["4th June", "Run 602", "On Inn: The Start Inn, food until 9pm"]],
    ])("reads a start of %s from %j", (startTime, lines) => {
      expect(parseMerseyNextRunBlock(lines.join("\n"))?.startTime).toBe(startTime);
    });

    it("returns null for empty block", () => {
      expect(parseMerseyNextRunBlock("")).toBeNull();
      expect(parseMerseyNextRunBlock("  \n  ")).toBeNull();
    });

    it("returns null for block with no date", () => {
      expect(parseMerseyNextRunBlock("Some random text without dates")).toBeNull();
    });

    it("returns null for instruction header with bare time", () => {
      const block = "Instructions: meet at the On Inn location at 7pm (unless stated otherwise)";
      expect(parseMerseyNextRunBlock(block)).toBeNull();
    });
  });

  describe("parseMerseyNextRuns", () => {
    it("splits on dash separators and parses each block", () => {
      const text = [
        "Instructions: meet at the On Inn",
        "-------------------------------------------------",
        "2nd April",
        "Run 598",
        "Hare: FCUK",
        "-------------------------------------------------",
        "16th April",
        "Run 600",
        "Hare: Snoozeanne",
      ].join("\n");

      const runs = parseMerseyNextRuns(text);
      expect(runs.length).toBe(2);
      expect(runs[0].runNumber).toBe(598);
      expect(runs[1].runNumber).toBe(600);
    });

    it("skips instruction header before first dash separator", () => {
      const text = [
        "Instructions: meet at the On Inn location at 7pm (unless stated otherwise)",
        "-------------------------------------------------",
        "2nd April",
        "Run 598",
        "Hare: FCUK",
      ].join("\n");

      const runs = parseMerseyNextRuns(text);
      expect(runs.length).toBe(1);
      expect(runs[0].runNumber).toBe(598);
    });

    it("returns empty for text with no dash separators and no dates", () => {
      expect(parseMerseyNextRuns("Just some random text")).toEqual([]);
    });

    // Live layout, 13 December 2026: the Christmas party and the first run of the year are both 616.
    it("keeps both runs when the site gives two dates the same number", () => {
      const text = [
        "16th April 6pm for 6:30pm start!",
        "Run 600 & Spring Party!",
        "Hare: Sticky Rice",
        "Nearest station: West Kirby",
        "-------------------------------------------------",
        "30th April",
        "No run",
        "-------------------------------------------------",
        "14th May",
        "Run 600",
        "Hare: ET",
        "On Inn: TBC",
      ].join("\n");

      expect(parseMerseyNextRuns(text).map((r) => [r.runNumber, r.date, r.hares])).toEqual([
        [600, "2026-04-16", "Sticky Rice"],
        [600, "2026-05-14", "ET"],
      ]);
    });

    // #1709 — defensive hardening against a missing/short dash separator that
    // merges two runs into one block (the documented duplicate-602 + backward
    // hare-bleed mechanism).
    describe("merged-block hardening (#1709)", () => {
      it("sub-splits two runs sharing a block (missing separator), no bleed", () => {
        // No dash between run 602 and run 603 — they share one block. The TBC
        // run (603) must NOT inherit run 604's hares, and 602 must not duplicate.
        const text = [
          "28th May",
          "Run 602",
          "Hare: FCUK",
          "Starting from: Black Cat Parr Street, 25 Parr St, Liverpool L1 4JN",
          "A to B run.",
          "4th June",
          "Run 603",
          "Hare: TBC",
          "-------------------------------------------------",
          "18th June",
          "Run 604",
          "Hares: Snoozeanne and Mad Hatter",
        ].join("\n");

        const runs = parseMerseyNextRuns(text);
        expect(runs.map((r) => r.runNumber)).toEqual([602, 603, 604]);

        const run602 = runs.find((r) => r.runNumber === 602)!;
        expect(run602.date).toBe("2026-05-28");
        expect(run602.hares).toBe("FCUK");

        const run603 = runs.find((r) => r.runNumber === 603)!;
        expect(run603.date).toBe("2026-06-04");
        expect(run603.hares).toBeUndefined(); // TBC, no backward bleed from 604

        const run604 = runs.find((r) => r.runNumber === 604)!;
        expect(run604.date).toBe("2026-06-18");
        expect(run604.hares).toBe("Snoozeanne and Mad Hatter");
      });

      it("does not duplicate a run when a block holds three merged runs", () => {
        const text = [
          "16th July",
          "Run 605",
          "Hare: Overdrive & Cleopatra",
          "30th July",
          "Run 606",
          "Hare: TBC",
          "13th August",
          "Run 607",
          "Hare: OTT",
        ].join("\n");

        const runs = parseMerseyNextRuns(text);
        expect(runs.map((r) => r.runNumber)).toEqual([605, 606, 607]);
        expect(runs.find((r) => r.runNumber === 606)!.hares).toBeUndefined();
        expect(runs.find((r) => r.runNumber === 607)!.hares).toBe("OTT");
      });

      it("collapses a repeated run number, keeping the richer record", () => {
        const text = [
          "28th May",
          "Run 602",
          "Hare: TBC",
          "-------------------------------------------------",
          "28th May",
          "Run 602",
          "Hare: FCUK",
          "Nearest station: Liverpool Central",
        ].join("\n");

        const runs = parseMerseyNextRuns(text);
        expect(runs.filter((r) => r.runNumber === 602).length).toBe(1);
        expect(runs.find((r) => r.runNumber === 602)!.hares).toBe("FCUK");
      });

      it("does not treat a detail line (e.g. 'Meet 7pm') as a date boundary", () => {
        // The detail line between run 605's date and run 606's date must not
        // become a false segment boundary (chrono would parse 'Meet 7pm').
        const text = [
          "16th July",
          "Run 605",
          "Hare: Overdrive",
          "Meet 7pm at the On Inn",
          "30th July",
          "Run 606",
          "Hare: OTT",
        ].join("\n");

        const runs = parseMerseyNextRuns(text);
        expect(runs.map((r) => r.runNumber)).toEqual([605, 606]);
        expect(runs.find((r) => r.runNumber === 605)!.date).toBe("2026-07-16");
        expect(runs.find((r) => r.runNumber === 606)!.date).toBe("2026-07-30");
        expect(runs.find((r) => r.runNumber === 606)!.hares).toBe("OTT");
      });

      it("fails safe (no corruption) when a merged block uses date-below layout", () => {
        // Date sits BELOW each Run header — the date-directly-above invariant
        // doesn't hold. Rather than mis-stitch dates/hares across runs, the
        // sub-split bails and the block parses as a single run (prior behavior),
        // emitting a warning so the anomaly is visible in scrape logs.
        const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
        const text = [
          "Run 700",
          "10th September",
          "Hare: Alpha",
          "Run 701",
          "17th September",
          "Hare: Bravo",
        ].join("\n");

        const runs = parseMerseyNextRuns(text);
        // No corrupted second run; first run survives intact (run 700 keeps its
        // own date + hare, not stitched to run 701's). Date resolves to 2025 via
        // chrono's nearest-September from the frozen 2026-03-01 ref — the point
        // here is the absence of corruption, not the exact year.
        expect(runs.length).toBe(1);
        expect(runs[0].runNumber).toBe(700);
        expect(runs[0].date).toBe("2025-09-10");
        expect(runs[0].hares).toBe("Alpha");
        expect(warnSpy).toHaveBeenCalledOnce();
        warnSpy.mockRestore();
      });
    });
  });

  describe("splitByYearMarkers", () => {
    it("splits text by footer-style year markers", () => {
      const text = [
        "597 19th March Hare 10 Seconds. Ring O' Bells, West Kirby",
        "596 5th March Hares Wigan Pier. The Royal Alfred",
        " ▲  2026  ▲",
        "590 11th December Hare PJ. The Bouverie, Chester",
        "589 27th November Hare FCUK. The George, Liverpool",
        " ▲  2025  ▲",
        "546 7 March Hare ET, The Aigburth Arms, Liverpool",
      ].join("\n");

      const sections = splitByYearMarkers(text);
      expect(sections.has(2026)).toBe(true);
      expect(sections.has(2025)).toBe(true);
      expect(sections.has(2024)).toBe(true);

      // Entries before ▲ 2026 ▲ belong to 2026 (footer-style)
      const y2026 = sections.get(2026)!;
      expect(y2026.length).toBe(2);
      expect(y2026[0]).toContain("597");

      // Entries between ▲ 2026 ▲ and ▲ 2025 ▲ belong to 2025
      const y2025 = sections.get(2025)!;
      expect(y2025.length).toBe(2);
      expect(y2025[0]).toContain("590");

      // Entries after ▲ 2025 ▲ belong to 2024
      const y2024 = sections.get(2024)!;
      expect(y2024.length).toBe(1);
      expect(y2024[0]).toContain("546");
    });

    it("handles variable whitespace in markers", () => {
      const text = [
        "100 1st Jan Hare Test. Pub, City",
        "▲ 2025 ▲",
        "99 15 Dec Hare Test2. Pub2, City2",
      ].join("\n");

      const sections = splitByYearMarkers(text);
      expect(sections.has(2025)).toBe(true);
      expect(sections.has(2024)).toBe(true);
    });
  });

  describe("parseMerseyPastRunLine", () => {
    it("parses modern format (2025+): period separator", () => {
      const run = parseMerseyPastRunLine(
        "597 19th March Hare 10 Seconds. Ring O' Bells, West Kirby",
        2026,
      );
      expect(run).not.toBeNull();
      expect(run!.runNumber).toBe(597);
      expect(run!.date).toBe("2026-03-19");
      expect(run!.hares).toBe("10 Seconds");
      expect(run!.location).toContain("Ring O' Bells");
    });

    it("parses modern format with multiple hares", () => {
      const run = parseMerseyPastRunLine(
        "596 5th March Hares Wigan Pier and Now & Then. The Royal Alfred, St Helens",
        2026,
      );
      expect(run).not.toBeNull();
      expect(run!.hares).toBe("Wigan Pier and Now & Then");
      expect(run!.location).toContain("Royal Alfred");
    });

    it("parses mid format (2022-2023): colon after Hare", () => {
      const run = parseMerseyPastRunLine(
        "488 6 Jan Hare: ET, The Railway, Tithebarn St, Liverpool",
        2023,
      );
      expect(run).not.toBeNull();
      expect(run!.runNumber).toBe(488);
      expect(run!.date).toBe("2023-01-06");
      expect(run!.hares).toBe("ET");
      expect(run!.location).toContain("Railway");
    });

    it("parses old format (2006-2021): location before hare", () => {
      const run = parseMerseyPastRunLine(
        "139 17 Dec Yuet Ben, Liverpool Hare: go On go On",
        2015,
      );
      expect(run).not.toBeNull();
      expect(run!.runNumber).toBe(139);
      expect(run!.hares).toBe("go On go On");
      expect(run!.location).toContain("Yuet Ben");
      expect(run!.location).toContain("Liverpool");
    });

    it("parses old format with station location", () => {
      const run = parseMerseyPastRunLine(
        "20 21 Sep Conway Park Station Hare: Peter Pan & Miss Shiggy",
        2006,
      );
      expect(run).not.toBeNull();
      expect(run!.runNumber).toBe(20);
      expect(run!.hares).toBe("Peter Pan & Miss Shiggy");
      expect(run!.location).toContain("Conway Park");
    });

    it("handles letter-suffix run numbers", () => {
      const run = parseMerseyPastRunLine(
        "395a 21 Feb Augustus John/Liverpool Beer Festival Hare: Victim",
        2020,
      );
      expect(run).not.toBeNull();
      expect(run!.runNumber).toBe(395);
      expect(run!.runNumberRaw).toBe("395a");
    });

    it("handles entry with no hare", () => {
      const run = parseMerseyPastRunLine(
        "544 15 February Liverpool CAMRA Beer Festival",
        2025,
      );
      expect(run).not.toBeNull();
      expect(run!.runNumber).toBe(544);
      expect(run!.hares).toBeUndefined();
    });

    it("handles abbreviated months", () => {
      const run = parseMerseyPastRunLine(
        "482 30 Sept Hare: Sticky Rice, The Wirral 100, Noctorum",
        2022,
      );
      expect(run).not.toBeNull();
      expect(run!.date).toBe("2022-09-30");
    });

    it("returns null for empty text", () => {
      expect(parseMerseyPastRunLine("", 2026)).toBeNull();
    });

    it("returns null for non-run text", () => {
      expect(parseMerseyPastRunLine("Virtual Runs", 2021)).toBeNull();
    });
  });

  describe("adapter integration", () => {
    it("has correct type", () => {
      const adapter = new MerseyThirstdaysAdapter();
      expect(adapter.type).toBe("HTML_SCRAPER");
    });

    it("parses realistic next-runs HTML fixture", async () => {
      const mockNextRunsHtml = `<html><body>
        <div id="content_area">
          <div id="matrix_95499">
            <div class="n module-type-text diyfeLiveArea">
              <div dir="auto">
                <div style="font-size:15.4px;">Instructions: meet at the On Inn location at 7pm</div>
                <div style="font-size:15.4px;">-------------------------------------------------</div>
                <div style="font-size:15.4px;">16th April</div>
                <div style="font-size:15.4px;"><strong>Run 600</strong></div>
                <div style="font-size:15.4px;">Hare: Snoozeanne</div>
                <div style="font-size:15.4px;">On Inn: The Augustus John Peach St, Liverpool L3 5TX</div>
                <div style="font-size:15.4px;">Nearest station: Liverpool Lime Street</div>
                <div style="font-size:15.4px;">-------------------------------------------------</div>
                <div style="font-size:15.4px;">30th April</div>
                <div style="font-size:15.4px;">Run 599</div>
                <div style="font-size:15.4px;">Hare: TBC</div>
              </div>
            </div>
          </div>
        </div>
      </body></html>`;

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        text: () => Promise.resolve(mockNextRunsHtml),
        status: 200,
        statusText: "OK",
      });
      vi.stubGlobal("fetch", mockFetch);

      const adapter = new MerseyThirstdaysAdapter();
      const source = {
        id: "test",
        url: "https://www.merseythirstdayshash.com/next-run-s/",
        config: {},
      } as unknown as Source;

      const result = await adapter.fetch(source, { days: 365 });
      expect(result.events.length).toBeGreaterThanOrEqual(1);

      const run600 = result.events.find((e) => e.runNumber === 600);
      expect(run600).toBeDefined();
      expect(run600!.date).toBe("2026-04-16");
      expect(run600!.hares).toBe("Snoozeanne");
      expect(run600!.location).toContain("Augustus John");
      expect(run600!.kennelTags[0]).toBe("MTH3");
      expect(run600!.startTime).toBe("19:00");
    });

    it("fetches both pages and deduplicates by run number", async () => {
      const mockNextHtml = `<html><body>
        <div class="n module-type-text diyfeLiveArea">
          <div>-------------------------------------------------</div>
          <div>16th April</div>
          <div><strong>Run 600</strong></div>
          <div>Hare: Snoozeanne</div>
          <div>On Inn: The Augustus John Peach St, Liverpool L3 5TX</div>
        </div>
      </body></html>`;

      const mockPastHtml = `<html><body>
        <div class="n module-type-text diyfeLiveArea">
          <div>600 16th April Hare Snoozeanne. The Augustus John, Liverpool</div>
          <div>▲  2026  ▲</div>
          <div>580 11 December Hare FCUK. The Bouverie, Chester</div>
        </div>
      </body></html>`;

      let callCount = 0;
      const mockFetch = vi.fn().mockImplementation(() => {
        callCount++;
        const html = callCount === 1 ? mockNextHtml : mockPastHtml;
        return Promise.resolve({
          ok: true,
          text: () => Promise.resolve(html),
          status: 200,
          statusText: "OK",
        });
      });
      vi.stubGlobal("fetch", mockFetch);

      const adapter = new MerseyThirstdaysAdapter();
      const source = {
        id: "test",
        url: "https://www.merseythirstdayshash.com/next-run-s/",
        config: {
          pastRunsUrl: "https://www.merseythirstdayshash.com/past-runs/",
        },
      } as unknown as Source;

      const result = await adapter.fetch(source, { days: 7300 });

      // Run 600 should appear once (from next-runs, deduped from past)
      const run600s = result.events.filter((e) => e.runNumber === 600);
      expect(run600s.length).toBe(1);
      expect(run600s[0].sourceUrl).toContain("next-run-s"); // From next-runs page

      // Run 580 should appear from past-runs
      const run580 = result.events.find((e) => e.runNumber === 580);
      expect(run580).toBeDefined();
      expect(run580!.date).toBe("2025-12-11");
      expect(run580!.hares).toBe("FCUK");
    });
  });
});

const NEXT_URL = "https://www.merseythirstdayshash.com/next-run-s/";
const PAST_URL = "https://www.merseythirstdayshash.com/past-runs/";
const page = (lines: string[]) =>
  `<html><body><nav><a>Next Run (s)</a><a>Past Runs</a></nav>
   <div class="n module-type-text diyfeLiveArea">${lines.map((l) => `<div>${l}</div>`).join("")}</div></body></html>`;

/** Scrape both pages. `days` defaults to the seeded window. */
async function scrape(
  nextHtml: string,
  days = 7300,
  past = ["597 19th February Hare 10 Seconds. Ring O' Bells, West Kirby", "▲  2026  ▲"],
) {
  const source = { id: "test", url: NEXT_URL, config: { pastRunsUrl: PAST_URL } } as unknown as Source;
  vi.stubGlobal("fetch", vi.fn(async (url: string | URL) =>
    new Response(String(url) === PAST_URL ? page(past) : nextHtml)));
  try {
    return await new MerseyThirstdaysAdapter().fetch(source, { days });
  } finally {
    vi.unstubAllGlobals();
  }
}

// The past-runs page keeps the scrape non-empty, so a next-runs page that
// stopped parsing has to be reported or nothing notices (#3134).
describe("MerseyThirstdaysAdapter — next-runs page with no rows", () => {
  it.each([
    ["a plain notice", ["There are no runs scheduled at the moment."]],
    ["a skipped date", ["----------------", "31st December", "No run"]],
    ["a skipped date on one line", ["31st December - No run"]],
  ])("accepts %s as an empty calendar", async (_name, lines) => {
    const result = await scrape(page(lines));
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => e.runNumber)).toEqual([597]);
  });

  it.each([
    ["a blank page", page([])],
    ["a page with neither runs nor a notice", page(["Under construction"])],
    ["a page without the text module", "<html><body><nav>Next Run (s)</nav></body></html>"],
    ["run headers without a readable date", page(["Date to follow", "Run 600", "Venue tbc"])],
    ["labelled details without a run number", page(["Date to follow", "On Inn: to be arranged"])],
    ["a start time where the date should be", page(["Date to follow, 6pm for 6:30pm start!", "Run 616", "Hare: Sticky Rice"])],
    ["dates it took no run from", page(["31st December", "No run", "14th January", "The Augustus John"])],
  ])("reports %s, and still returns the past runs", async (_name, html) => {
    const result = await scrape(html);
    expect(result.diagnosticContext?.nextRunsParsed).toBe(0);
    expect(result.errors).toEqual([expect.stringContaining("Next-runs page")]);
    expect(result.errorDetails?.parse).toEqual([
      { row: 0, section: "next-runs", error: result.errors[0] },
    ]);
    expect(result.events.map((e) => e.runNumber)).toEqual([597]);
  });

  // Live layout, 13 December 2026: a list of later years' special runs follows the last run.
  it("does not take a date elsewhere in the block for the run's own", async () => {
    const result = await scrape(page([
      "Date to follow", "Run 620", "Hare: TBC", "----------------", "Date to follow", "Run 621", "Hare: TBC",
      "Future Hilbre Island runs, provided by the late Compo:", "8th July 2027, 8th June 2028, 28th June 2029",
    ]));
    expect(result.errors).toEqual([expect.stringContaining("Next-runs page")]);
  });

  // Live markup, January 2025: the site's editor can split a date across two tags.
  it("reads a date split across two tags", async () => {
    const result = await scrape(page(["<span>Run 573 10</span><span>th April</span>", "Hare: TBC"]));
    expect(result.events.find((e) => e.runNumber === 573)?.date).toMatch(/-04-10$/);
    expect(result.errors).toEqual([]);
  });

  it("accepts a page of special runs without run numbers", async () => {
    const result = await scrape(page(["18th June", "Hilbre Island", "Hare: Compo"]));
    expect(result.errors).toEqual([]);
    expect(result.diagnosticContext?.nextRunsParsed).toBe(1);
  });

  it("does not report runs that were read but fall outside the window", async () => {
    const result = await scrape(page(["16th April", "Run 600", "Hare: TBC"]), 14);
    expect(result.diagnosticContext?.nextRunsParsed).toBe(0);
    expect(result.errors).toEqual([]);
  });
});

// merge takes the same number and source URL within 30 days for one run whose
// date changed, and moves the first event to the second date.
describe("MerseyThirstdaysAdapter — on-inn away from the meeting point", () => {
  it("sends the on-inn as onAfter only for the run that states a meeting point", async () => {
    const { events } = await scrape(page([
      "16th April 6pm start", "Run 600", "Meet: The Lodge, Wirral CH48 4HD", "On Inn: The Curry House",
      "----------------", "14th May", "Run 601", "On Inn: The Ship",
    ]));
    expect(events.slice(0, 2).map((e) => [e.startTime, e.location, e.onAfter])).toEqual([
      ["18:00", "The Lodge, Wirral CH48 4HD", "The Curry House"],
      ["19:00", "The Ship", undefined],
    ]);
  });
});

describe("MerseyThirstdaysAdapter — one number on two dates", () => {
  const PARTY = ["16th April", "Run 600 & Spring Party!", "Hare: Sticky Rice", "----------------"];
  const LATER = ["14th May", "Run 600", "Hare: ET", "----------------", "28th May", "Run 601", "Hare: TBC"];

  async function scrapeRows(next: string[], past: string[], days?: number) {
    const { events, errors } = await scrape(page(next), days, past);
    expect(errors).toEqual([]);
    return events.map((e) => [e.date, e.runNumber, e.sourceUrl]);
  }

  it("gives the later run its own source URL, and leaves every other run's alone", async () => {
    const past = ["395a 21 Feb Hare: Victim", "395 14 Feb Hare: ET", "▲  2020  ▲"];
    expect(await scrapeRows([...PARTY, ...LATER], past)).toEqual([
      ["2026-04-16", 600, NEXT_URL],
      ["2026-05-14", 600, `${NEXT_URL}#run-600-2`],
      ["2026-05-28", 601, NEXT_URL],
      ["2020-02-21", 395, PAST_URL],
      ["2020-02-14", 395, PAST_URL],
    ]);
  });

  it("still returns both once the first has moved to the past-runs page", async () => {
    const past = ["600 16th April Hare Sticky Rice. Black Lodge, West Kirby", "▲  2026  ▲"];
    expect(await scrapeRows(LATER, past)).toEqual([
      ["2026-05-14", 600, `${NEXT_URL}#run-600-2`],
      ["2026-05-28", 601, NEXT_URL],
      ["2026-04-16", 600, PAST_URL],
    ]);
  });

  it("gives the later run that URL even when the first is outside the date window", async () => {
    // 80 days around 1 March 2026: 11 December to 20 May.
    const past = ["600 4th December Hare Sticky Rice. Black Lodge, West Kirby", "▲  2025  ▲"];
    expect(await scrapeRows(LATER, past, 80)).toEqual([["2026-05-14", 600, `${NEXT_URL}#run-600-2`]]);
  });
});
