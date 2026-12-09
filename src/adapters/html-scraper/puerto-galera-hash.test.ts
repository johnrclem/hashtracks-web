import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanHares, parseUpcomingRuns, resolveHeadingDate, runListRowToEvent } from "./puerto-galera-hash";

// The live "Upcoming Regular Runs" accordion from pgh3.org (2026-11-05).
const UPCOMING = readFileSync(path.join(__dirname, "fixtures/puerto-galera-hash-upcoming-2026-11-05.html.fixture"), "utf-8");
const NOW = new Date("2026-11-05T12:00:00Z");

describe("helpers", () => {
  it("resolves year-less headings to the nearest year", () => {
    expect(resolveHeadingDate("Saturday November 7th", NOW)).toBe("2026-11-07");
    expect(resolveHeadingDate("Saturday January 2nd", new Date("2026-12-20T00:00:00Z"))).toBe("2027-01-02");
    expect(resolveHeadingDate("Saturday Smarch 2nd", NOW)).toBeNull();
  });
  it("treats no-hare placeholders as explicit clears", () => {
    expect(cleanHares("Hare Needed!")).toBeNull();
    expect(cleanHares("Walang Hare!")).toBeNull();
    expect(cleanHares("Siggy Wiggy Wanker, Dopey Gummy Bear")).toBe("Dopey Gummy Bear, Siggy Wiggy Wanker");
  });
});

describe("parseUpcomingRuns", () => {
  it("parses each accordion run", () => {
    const { events, accordionFound } = parseUpcomingRuns(UPCOMING, NOW);
    expect(accordionFound).toBe(true);
    expect(events.map((e) => [e.runNumber, e.date, e.startTime])).toEqual([
      [1905, "2026-11-07", "15:00"],
      [1906, "2026-11-14", "15:00"],
      [1907, "2026-11-21", "15:00"],
      [1908, "2026-11-28", "14:30"],
      [1909, "2026-12-05", "14:30"],
    ]);
    expect(events[0]).toMatchObject({ kennelTags: ["pgh3"], hares: "Free Sex", location: "Away to home", description: undefined });
    expect(events[3]).toMatchObject({ hares: null, location: null });
    expect(events.every((e) => e.title === undefined)).toBe(true);
  });
  it("reports a missing accordion", () => {
    expect(parseUpcomingRuns("<p>Not Acceptable!</p>", NOW).accordionFound).toBe(false);
  });
});

describe("runListRowToEvent", () => {
  it("maps an archive JSON row", () => {
    expect(
      runListRowToEvent({
        Run: "<a href = 'https://www.pgh3.org/run-runners.html?run=1904' title='Details for run 1904' target='_blank'>1904</a>",
        Date: "2026-10-31",
        Hares: "Ike the Dyke, Phone Phucker, Siggy Wiggy Wanker",
        Location: "Balatero",
        OnOn: "Hangout Bar",
        Comments: null,
      }),
    ).toEqual({
      date: "2026-10-31",
      kennelTags: ["pgh3"],
      runNumber: 1904,
      hares: "Ike the Dyke, Phone Phucker, Siggy Wiggy Wanker",
      location: "Balatero",
      description: "On On: Hangout Bar",
      sourceUrl: "https://www.pgh3.org/run-runners.html?run=1904",
    });
  });
  it("rejects rows without a run number or ISO date", () => {
    expect(runListRowToEvent({ Run: "n/a", Date: "2026-10-31" })).toBeNull();
    expect(runListRowToEvent({ Run: "<a>1904</a>", Date: "31/10/2026" })).toBeNull();
  });
});

describe("SPECIAL RUNS block (#2813)", () => {
  const page = `<div id='runListAccordion'><h3>Saturday November 7th</h3><div class='runList'><p>
    <strong>Run 1905: Special Run - see details...</strong><br>
    <strong>Departure: </strong>3:00 pm<br><strong>Hare(s): </strong>Free Sex<br><strong>Location: </strong>Away to home</p></div></div>
    <div id='specialRunsAccordion'><h3>Saturday November 7th - 7-11 Run #4</h3><div class='runList'><p>
    <strong>Run 1905</strong><br><strong>Departure: </strong>2:45 pm<br><strong>Hares: </strong>Free Sex<br><strong>Location: </strong>Away to home</p></div></div>`;

  it("overlays the special name and departure on the regular row", () => {
    const { events } = parseUpcomingRuns(page, NOW);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ runNumber: 1905, title: "7-11 Run #4", startTime: "14:45", hares: "Free Sex", location: "Away to home" });
  });

  it("keeps the regular row's hares and location when the special block omits them", () => {
    const sparse = page.replace("<strong>Hares: </strong>Free Sex<br><strong>Location: </strong>Away to home", "");
    expect(parseUpcomingRuns(sparse, NOW).events[0]).toMatchObject({ title: "7-11 Run #4", startTime: "14:45", hares: "Free Sex", location: "Away to home" });
  });

  it("parses the placeholder panel as no special runs", () => {
    const empty = page.replace(/<div id='specialRunsAccordion'>[\s\S]*$/, "<div id='specialRunsAccordion'>Watch this space...</div>");
    expect(parseUpcomingRuns(empty, NOW).events[0].title).toBeUndefined();
  });
});

describe("run-type locations (#2983)", () => {
  // Live shape: the Location cell holds the run type ("Away"/"Local"), not a venue.
  const run = (n: number, heading: string, location: string) =>
    `<h3>${heading}</h3><div class='runList'><p><strong>Run ${n}</strong><br><strong>Departure: <span>3:00 pm</span></strong><br>` +
    `<strong>Hare(s): </strong>Free Sex<br><strong>Location: </strong>${location}<br><strong>Comments: </strong> <br><strong>Fees: </strong> regular fee</p></div>`;
  const page = `<div id='runListAccordion'>${run(1906, "Saturday November 14th", "Away")}${run(1907, "Saturday November 21st", "Local")}${run(1908, "Saturday November 28th", "Away to home")}</div>`;

  it("does not store Away/Local as the venue and keeps the run type as a note", () => {
    const { events } = parseUpcomingRuns(page, NOW);
    expect(events[0]).toMatchObject({ runNumber: 1906, location: null, description: "Run type: Away" });
    expect(events[1]).toMatchObject({ runNumber: 1907, location: null, description: "Run type: Local" });
  });
  it("leaves a descriptive location like 'Away to home' alone", () => {
    expect(parseUpcomingRuns(page, NOW).events[2]).toMatchObject({ location: "Away to home" });
  });
  it("applies the same rule to archive rows", () => {
    const ev = runListRowToEvent({ Run: "<a href='x'>1906</a>", Date: "2026-11-14", Location: "Away" });
    expect(ev?.location).toBeUndefined();
    expect(ev?.description).toBe("Run type: Away");
  });
});
