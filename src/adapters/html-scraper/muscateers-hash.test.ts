import { readFileSync } from "node:fs";
import path from "node:path";
import type { Source } from "@/generated/prisma/client";
import { MuscateersHashAdapter, parseDiary, parseDottedDate, parseRecedingHareline, splitHares } from "./muscateers-hash";

const fixture = (name: string) => readFileSync(path.join(__dirname, "fixtures", name), "utf-8");
// Trimmed from the live muscateersh3.com pages (2026-11-05).
const HARELINE = fixture("muscateers-hash-receding-hareline-2026-11-05.html.fixture");
const DIARY = fixture("muscateers-hash-diary-2026-11-05.html.fixture");

vi.mock("../utils", async (original) => ({ ...(await original<typeof import("../utils")>()), fetchHTMLPage: vi.fn() }));
import { fetchHTMLPage } from "../utils";

describe("helpers", () => {
  it("parses dotted D.M.YY dates", () => {
    expect(parseDottedDate("11.9.26")).toBe("2026-09-11");
    expect(parseDottedDate("12.04.25")).toBe("2025-04-12");
    expect(parseDottedDate("31.2.26")).toBeNull();
    expect(parseDottedDate("Date")).toBeNull();
  });
  it("splits and sorts hares", () => {
    expect(splitHares("Prozac man, Omar Sharifa")).toBe("Omar Sharifa, Prozac man");
    expect(splitHares("")).toBeUndefined();
  });
  it("strips a leading 'Live Hare(s)' descriptor, which is not a hasher name", () => {
    expect(splitHares("Live Hares Groucho, Tuneless")).toBe("Groucho, Tuneless");
    expect(splitHares("Live Hare: Groucho")).toBe("Groucho");
    expect(splitHares("Live Hares")).toBeUndefined();
    expect(splitHares("Livelihood, Groucho")).toBe("Groucho, Livelihood");
  });
});

describe("parseRecedingHareline", () => {
  const row = (date: string, run: number) => `<tr><td>${date}</td><td>${run}</td><td>Seeb</td><td></td></tr>`;
  const { events, droppedTypos, correctedTypos } = parseRecedingHareline(HARELINE);

  it("keeps numbered and un-numbered meets, drops cancelled rows and corrects year typos", () => {
    expect(events.map((e) => [e.date, e.runNumber])).toEqual([
      ["2026-09-11", 78],
      ["2026-08-14", 76],
      ["2026-06-19", undefined],
      ["2026-06-05", 72],
      ["2026-05-22", 71],
      ["2026-05-08", 70],
      expect.arrayContaining([2]),
      ["2023-09-01", 1],
    ]);
    // #72 "5.6.25" sits a year away from both #71 and #76; 2026 fits between them.
    expect(correctedTypos).toBe(1);
    expect(droppedTypos).toBe(0);
  });

  it("keeps the corrected row's venue and hares", () => {
    expect(events.find((e) => e.runNumber === 72)).toMatchObject({
      date: "2026-06-05",
      location: "Seeb",
      hares: "Baby Dogs Bollux, Sum Stroker",
    });
  });

  it("drops a mistyped row when no adjacent year fits between its neighbours", () => {
    // Neither 5.1.24 nor 5.1.26 lies between 22.5.26 and 3.7.26; the newest row has no later neighbour.
    const middle = parseRecedingHareline(`<table>${row("17.7.26", 74)}${row("3.7.26", 73)}${row("5.1.25", 72)}${row("22.5.26", 71)}${row("8.5.26", 70)}</table>`);
    const newest = parseRecedingHareline(`<table>${row("5.6.25", 72)}${row("22.5.26", 71)}${row("8.5.26", 70)}</table>`);
    for (const result of [middle, newest]) {
      expect(result.events.map((e) => e.runNumber)).not.toContain(72);
      expect(result).toMatchObject({ droppedTypos: 1, correctedTypos: 0 });
    }
  });

  it("does not shift the year when the meet number is on another row too", () => {
    // "5.6.26 | 47" has a mistyped meet number, not year: 5.6.25 would fit between #46 and the real #47.
    const result = parseRecedingHareline(
      `<table>${row("5.6.26", 47)}${row("20.6.25", 48)}${row("6.6.25", 47)}${row("23.5.25", 46)}${row("16.5.25", 45)}</table>`,
    );
    expect(result).toMatchObject({ droppedTypos: 1, correctedTypos: 0 });
    expect(result.events.map((e) => e.date)).not.toContain("2025-06-05");
  });

  it("maps fields", () => {
    expect(events[0]).toMatchObject({
      kennelTags: ["mush3"],
      location: "Al Ansab",
      hares: "Omar Sharifa, Prozac man",
      title: undefined,
    });
    expect(events[1]).toMatchObject({ runNumber: 76, location: undefined, hares: undefined });
    expect(events[2]).toMatchObject({ title: undefined, location: "Qurum Public beach" });
  });
});

describe("un-numbered rows (#2956)", () => {
  const parse = (date: string, details: string, hares: string) =>
    parseRecedingHareline(`<table><tr><td>${date}</td><td></td><td>${details}</td><td>${hares}</td></tr></table>`).events[0];

  it.each([
    ["19.6.26", "Qurum Public beach", "Groucho, Baby Dogs Bollux"],
    ["24.4.26", "Rock Bottom Bar Carpark", "Live Hares Groucho, Tuneless"],
    ["1.5.26", "Qurum Public beach.", ""],
    ["8.5.26", "Rock Bottom Bar Car-park", "Tuneless"],
  ])("routes a venue in Details to location (%s %s)", (date, details, hares) => {
    expect(parse(date, details, hares)).toMatchObject({ title: undefined, location: details });
  });

  // The other un-numbered rows on the live page, plus specials named after a beach.
  it.each([
    ["30.5.25", "Social", "Crowne Plaza Qurum"],
    ["12.4.25", "Intergulf", "EMB, SeaMan"],
    ["12.7.24", "Riyam Walks", "Hike"],
    ["17.5.24", "Crowne Plaza OCEC", "Social"],
    ["14.4.24", "Dhow Trip", "Social"],
    ["6.10.23", "Crowne Plaza OCEC", "Social"],
    ["28.9.23", "Full Moon Beach Camp", "Social"],
    ["25.8.23", "Dhow, Bandar Khairan", "Social"],
    ["12.12.25", "Christmas Social at the Beach", "Social"],
    ["13.12.25", "Walk along the beach", "Hike"],
  ])("keeps a special's Details as the title (%s %s)", (date, details, hares) => {
    expect(parse(date, details, hares)).toMatchObject({ title: details, location: undefined });
  });
});

describe("parseDiary", () => {
  it("reads month headings and meet lines", () => {
    const { events, cancelledRuns } = parseDiary(DIARY);
    expect(cancelledRuns).toEqual([]);
    expect(events.map((e) => e.date)).toEqual([
      "2026-09-25", "2026-10-09", "2026-10-23", "2026-11-06", "2026-11-20", "2026-11-27",
    ]);
    expect(events.at(-1)?.title).toBe("50 years of Hashing in Oman event");
    expect(events[0].title).toBeUndefined();
  });
});

describe("cancelled meets", () => {
  const off = (date: string, runNumber?: number) => ({ date, kennelTags: ["mush3"], runNumber, onlyRunThatDay: true });

  it("reports the live hareline row (#68) with its number", () => {
    const { cancelledRuns } = parseRecedingHareline(
      "<table><tr><td>27.3.26</td><td>68</td><td>Cancelled due to weather</td><td></td></tr></table>",
    );
    expect(cancelledRuns).toEqual([off("2026-03-27", 68)]);
  });

  it("drops a diary line marked cancelled, and reports it when the line opens with the word", () => {
    const diary = "<p>January 2027</p><p>8th January</p><p>22nd January – CANCELLED</p><p>29th January – Hash cancelled due to weather</p>";
    const { events, cancelledRuns } = parseDiary(diary);
    expect(events.map((e) => e.date)).toEqual(["2027-01-08"]);
    expect(cancelledRuns).toEqual([off("2027-01-22")]);
  });

  it("doesn't publish a meet from the diary that the hareline marks cancelled", async () => {
    const page = (html: string) => ({ ok: true, html, structureHash: "h", fetchDurationMs: 1 }) as never;
    vi.mocked(fetchHTMLPage).mockImplementation(async (url) => page(
      url.includes("calendar")
        ? "<p>January 2027</p><p>8th January</p><p>22nd January</p>"
        : "<table><tr><td>22.1.27</td><td>88</td><td>Cancelled due to weather</td><td></td></tr>"
          + "<tr><td>11.12.26</td><td>85</td><td>Seeb</td><td></td></tr></table>",
    ));
    const result = await new MuscateersHashAdapter().fetch({} as Source, { days: 365 * 30 });
    expect(result.errors).toEqual([]);
    expect(result.events.map((e) => e.date)).toEqual(["2026-12-11", "2027-01-08"]);
    expect(result.cancelledRuns).toEqual([off("2027-01-22", 88)]);
  });

  it("doesn't report a theme that starts with the word", () => {
    expect(parseDiary("<p>January 2027</p><p>22nd January – Cancelled flights party</p>").cancelledRuns).toEqual([]);
  });

  it("doesn't report a meet the hareline lists as held", async () => {
    const page = (html: string) => ({ ok: true, html, structureHash: "h", fetchDurationMs: 1 }) as never;
    vi.mocked(fetchHTMLPage).mockImplementation(async (url) => page(
      url.includes("calendar")
        ? "<p>January 2027</p><p>8th January – CANCELLED</p>"
        : "<table><tr><td>8.1.27</td><td>87</td><td>Seeb</td><td></td></tr></table>",
    ));
    const result = await new MuscateersHashAdapter().fetch({} as Source, { days: 365 * 30 });
    expect(result.events.map((e) => e.runNumber)).toEqual([87]);
    expect(result.cancelledRuns).toEqual([]);
  });
});
