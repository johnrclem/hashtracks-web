import { describe, it, expect, vi, beforeEach } from "vitest";
import { parseSeoulH3Events, parseSeoulHareline, SeoulH3Adapter } from "./seoul-h3";
import type { Source } from "@/generated/prisma/client";

// Mock safeFetch (used by fetchHTMLPage) + structure hash for the adapter path.
vi.mock("@/adapters/safe-fetch", () => ({ safeFetch: vi.fn() }));
vi.mock("@/pipeline/structure-hash", () => ({
  generateStructureHash: vi.fn(() => "mock-hash-sh3-kr"),
}));

const { safeFetch } = await import("@/adapters/safe-fetch");
const mockedSafeFetch = vi.mocked(safeFetch);

const SOURCE_URL = "https://seoulhash.com/index.php";

function htmlResponse(html: string): Response {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    text: () => Promise.resolve(html),
    headers: new Headers({ "content-type": "text/html" }),
  } as Response;
}

/**
 * Fixture = the real seoulhash.com/index.php markup (captured 2026-06-16).
 * Semantically-classed divs: .event > {.number,.title,.section>.label_value>
 * {.label,.value}, .section>.subsection>p}. The Geo Coordinates value is a bare
 * "…/maps/place/" stub with no place id (must NOT become locationUrl).
 */
const INDEX_FIXTURE = `<!DOCTYPE html><html><head><title>Seoul Hash House Harriers</title></head>
<body>
<div class="header"><img src="images/shhh_logo_120.png"/></div>
<div class="content">
<div class="group">
  <div class="event">
    <div class="datetime">Jun/13 - 16:00</div>
    <div class="number">2897</div>
    <div class="title">Anti-Celibacy Day</div>
    <img class="banner" src="uploads/banner.jpeg"/>
    <div class="section">
      <div class="label_value"><div class="label">Title:</div><div class="value">Anti-Celibacy Day</div></div>
      <div class="label_value"><div class="label">Meeting Time:</div><div class="value">2026/06/13 16:00</div></div>
      <div class="label_value"><div class="label">Location: </div><div class="value">Samgakji Station Line 4, exit 8</div></div>
      <div class="label_value"><div class="label">Geo Coordinates: </div><div class="value"><a href="https://www.google.com/maps/place/"></a></div></div>
      <div class="label_value"><div class="label">Hares: </div><div class="value">GM Professor D'Erections</div></div>
      <div class="label_value"><div class="label">Apres Trail: </div><div class="value">Local Craft Beer place</div></div>
      <div class="label_value"><div class="label">Hash Cash: </div><div class="value">W10,000</div></div>
    </div>
    <div class="section">
      <div class="subsection"><p>Martin Luther rejected priestly celibacy in 1525. Take cover under the Samgakji overpass.</p></div>
      <div class="subsection"><p>From Seoul Station get on line 4 and head south for 2 stops. Get off at Samgakji and head to exit 8.</p></div>
    </div>
  </div>
</div>
</div>
</body></html>`;

describe("parseSeoulH3Events (index.php)", () => {
  it("parses the single current run with date, time, run #, theme, and fields", () => {
    const events = parseSeoulH3Events(INDEX_FIXTURE, SOURCE_URL);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      date: "2026-06-13",
      startTime: "16:00",
      runNumber: 2897,
      title: "Anti-Celibacy Day",
      location: "Samgakji Station Line 4, exit 8",
      hares: "GM Professor D'Erections",
      kennelTags: ["sh3-kr"],
      sourceUrl: SOURCE_URL,
    });
    expect(events[0].description).toContain("Martin Luther");
    expect(events[0].description).toContain("Apres: Local Craft Beer place");
  });

  it("scrubs phone numbers the live page embeds in hare names", () => {
    const withPhone = INDEX_FIXTURE.replace(
      "GM Professor D'Erections",
      "GM Professor D'Erections +82 10-1234-5678",
    );
    const [event] = parseSeoulH3Events(withPhone, SOURCE_URL);
    expect(event.hares).toBe("GM Professor D'Erections");
  });

  it("does not fabricate coords or store the bare /maps/place/ stub", () => {
    const [event] = parseSeoulH3Events(INDEX_FIXTURE, SOURCE_URL);
    expect(event.latitude).toBeUndefined();
    expect(event.longitude).toBeUndefined();
    expect(event.locationUrl).toBeUndefined();
  });

  it("omits Event.cost when Hash Cash equals the kennel default", () => {
    const [event] = parseSeoulH3Events(INDEX_FIXTURE, SOURCE_URL);
    expect(event.cost).toBeUndefined();
  });

  it("sets Event.cost only when a run's Hash Cash differs from the default", () => {
    const altered = INDEX_FIXTURE.replace("W10,000", "W15,000");
    const [event] = parseSeoulH3Events(altered, SOURCE_URL);
    expect(event.cost).toBe("W15,000");
  });

  it("leaves title undefined when the theme is blank (merge synthesizes)", () => {
    const blankTitle = INDEX_FIXTURE.replace(
      '<div class="title">Anti-Celibacy Day</div>',
      '<div class="title"></div>',
    );
    const [event] = parseSeoulH3Events(blankTitle, SOURCE_URL);
    expect(event.title).toBeUndefined();
  });
});

/** Archive multi-event fixture: ascending run #, one with a "(Sunset: …)" suffix. */
const ARCHIVE_FIXTURE = `<!DOCTYPE html><html><body><div class="content"><div class="group">
  <div class="event">
    <div class="number">2897</div><div class="title">Newest</div>
    <div class="section"><div class="label_value"><div class="label">Meeting Time:</div><div class="value">2026/06/13 16:00</div></div></div>
  </div>
  <div class="event">
    <div class="number">2896</div><div class="title">Older with sunset</div>
    <div class="section"><div class="label_value"><div class="label">Meeting Time:</div><div class="value">2015/06/27 16:00 (Sunset: 19:53)</div></div></div>
  </div>
</div></div></body></html>`;

describe("parseSeoulH3Events (archive.php)", () => {
  it("parses every .event block and strips the (Sunset: …) suffix", () => {
    const events = parseSeoulH3Events(ARCHIVE_FIXTURE, "https://seoulhash.com/archive.php");
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ runNumber: 2897, date: "2026-06-13", startTime: "16:00" });
    expect(events[1]).toMatchObject({ runNumber: 2896, date: "2015-06-27", startTime: "16:00" });
  });
});

/**
 * Verbatim shape of the live index.php (captured 2026-06-17): the featured run
 * #2898 plus the forward "Hareline" as the THIRD `.subsection` (date/hare pairs
 * separated by empty `<p></p>`).
 */
const HARELINE_FIXTURE = `<!DOCTYPE html><html><body>
<div class="content"><div class="group">
  <div class="event">
    <div class="number">2898</div>
    <div class="title">GM Changeover</div>
    <div class="section">
      <div class="label_value"><div class="label">Meeting Time:</div><div class="value">2026/06/20 15:00</div></div>
      <div class="label_value"><div class="label">Location: </div><div class="value">Ground Zero, near Itaewon Grand Hyatt</div></div>
      <div class="label_value"><div class="label">Hares: </div><div class="value">A GM</div></div>
    </div>
    <div class="section">
      <div class="subsection"><p>The time has come for the annual GM Changeover.</p><p></p><p>Hymen: 010-4244-1928</p></div>
      <div class="subsection"><p>Go out Hangangjin Line 6, Exit 1 and follow the pack marks to Ground Zero.</p></div>
      <div class="subsection"><p>Hareline</p><p></p><p>June 27 - Hare needed</p><p></p><p>July 4 - Hare needed</p><p></p><p>July 11 - Hymen</p><p></p><p>July 18 - Longfellow</p></div>
    </div>
  </div>
</div></div>
</body></html>`;

describe("parseSeoulHareline (#2239)", () => {
  it("emits one event per Hareline line, year-resolved off the featured run date", () => {
    const events = parseSeoulHareline(HARELINE_FIXTURE, "2026-06-20", SOURCE_URL);
    expect(events.map((e) => e.date)).toEqual([
      "2026-06-27",
      "2026-07-04",
      "2026-07-11",
      "2026-07-18",
    ]);
    expect(events.every((e) => e.kennelTags[0] === "sh3-kr")).toBe(true);
    expect(events.every((e) => e.sourceUrl === SOURCE_URL)).toBe(true);
  });

  it("captures real hare names and clears 'Hare needed' placeholders to null (#2239)", () => {
    const events = parseSeoulHareline(HARELINE_FIXTURE, "2026-06-20", SOURCE_URL);
    expect(events[0].hares).toBeNull(); // "Hare needed" → explicit clear (not preserve)
    expect(events[1].hares).toBeNull(); // "Hare needed"
    expect(events[2].hares).toBe("Hymen");
    expect(events[3].hares).toBe("Longfellow");
  });

  it("leaves run number, title, and start time undefined (merge fills them later)", () => {
    const events = parseSeoulHareline(HARELINE_FIXTURE, "2026-06-20", SOURCE_URL);
    for (const e of events) {
      expect(e.runNumber).toBeUndefined();
      expect(e.title).toBeUndefined();
      expect(e.startTime).toBeUndefined();
    }
  });

  it("rolls a Dec→Jan hareline date into the next year off a late-December anchor", () => {
    const decFixture = HARELINE_FIXTURE.replace(
      "<p>June 27 - Hare needed</p>",
      "<p>January 3 - Hare needed</p>",
    );
    const events = parseSeoulHareline(decFixture, "2026-12-27", SOURCE_URL);
    expect(events[0].date).toBe("2027-01-03");
  });

  it("resolves a leap day (Feb 29) into the leap year that follows the anchor (#2239)", () => {
    const leapFixture = HARELINE_FIXTURE.replace(
      "<p>June 27 - Hare needed</p>",
      "<p>February 29 - Hymen</p>",
    );
    // Date.UTC(2027, 1, 29) rolls to March 1, so the date must be checked before the year is picked.
    const events = parseSeoulHareline(leapFixture, "2027-12-18", SOURCE_URL);
    expect(events[0].date).toBe("2028-02-29");
    expect(events[0].hares).toBe("Hymen");
  });

  it("returns [] when the page has no Hareline subsection", () => {
    expect(parseSeoulHareline(INDEX_FIXTURE, "2026-06-13", SOURCE_URL)).toEqual([]);
  });
});

describe("parseSeoulH3Events excludes the Hareline subsection from description (#2239)", () => {
  it("keeps prose + directions but drops the Hareline list from the featured run", () => {
    const [event] = parseSeoulH3Events(HARELINE_FIXTURE, SOURCE_URL);
    expect(event.runNumber).toBe(2898);
    expect(event.description).toContain("GM Changeover");
    expect(event.description).toContain("follow the pack marks");
    expect(event.description).not.toContain("Hareline");
    expect(event.description).not.toContain("Longfellow");
    expect(event.description).not.toContain("Hare needed");
  });
});

describe("SeoulH3Adapter.fetch", () => {
  const source = { url: SOURCE_URL } as Source;

  beforeEach(() => {
    mockedSafeFetch.mockReset();
  });

  it("emits the single current run on a healthy page", async () => {
    mockedSafeFetch.mockResolvedValue(htmlResponse(INDEX_FIXTURE));
    const result = await new SeoulH3Adapter().fetch(source);
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({ runNumber: 2897, date: "2026-06-13", kennelTags: ["sh3-kr"] });
  });

  it("emits the featured run plus the forward Hareline schedule (#2239)", async () => {
    mockedSafeFetch.mockResolvedValue(htmlResponse(HARELINE_FIXTURE));
    const result = await new SeoulH3Adapter().fetch(source);
    expect(result.errors).toEqual([]);
    // featured #2898 + 4 Hareline entries
    expect(result.events).toHaveLength(5);
    expect(result.events[0]).toMatchObject({ runNumber: 2898, date: "2026-06-20" });
    expect(result.events.slice(1).map((e) => e.date)).toEqual([
      "2026-06-27",
      "2026-07-04",
      "2026-07-11",
      "2026-07-18",
    ]);
    expect(result.diagnosticContext).toMatchObject({ eventsParsed: 5, harelineEvents: 4 });
  });

  it("fails loud (errors[], not empty events[]) when no run block parses", async () => {
    mockedSafeFetch.mockResolvedValue(
      htmlResponse("<html><body><div class='content'></div></body></html>"),
    );
    const result = await new SeoulH3Adapter().fetch(source);
    expect(result.events).toHaveLength(0);
    expect(result.errors).toContain("Seoul H3: no current run parsed");
  });
});

// index.php always prints three text slots. The last one normally holds the Hareline,
// and is blank when the kennel has none (18 of 31 scrapes from 24 October to
// 23 November 2026, and again on 13 December). The wordings below are from archived
// copies of index.php and from the slots archive.php keeps for past runs; the
// contacts are made up.
const slot = (lines: string[]) =>
  `<div class="subsection">${lines.map((l) => `<p>${l}\n</p>`).join("")}</div>`;
const THEME = ["On this day in 1972, the Supreme Court decided Eisenstadt v. Baird."];
const DIRECTIONS = ["From Seoul Station get on line 4 and head south for 2 stops."];
const INTRO = "If no one steps up to hare, then you will be getting an Hon.Sec trail.";
const CONTACT = "If you are interested in Hashing, contact Hymen at hash@example.com or 010-1234-5678.";

/** index.php with the featured run on `featured` (YYYY-MM-DD) and the given text slots. */
function page(featured: string, ...slots: string[][]): string {
  return INDEX_FIXTURE.replace("2026/06/13 16:00", `${featured.replaceAll("-", "/")} 16:00`).replace(
    /(?:<div class="subsection">.*<\/div>\s*)+/,
    () => slots.map(slot).join("\n"),
  );
}

/** The Hareline as [date, hares] pairs. */
function readHareline(featured: string, ...slots: string[][]) {
  return parseSeoulHareline(page(featured, ...slots), featured, SOURCE_URL).map((e) => [e.date, e.hares]);
}

describe("parseSeoulHareline — wordings the page has used", () => {
  it.each([
    ["'Hare Line' heading (March 2025)", "2025-03-22",
      ["Hare Line", "March 29 - Double Deuce", "April 05 - Hare Needed", CONTACT],
      [["2025-03-29", "Double Deuce"], ["2025-04-05", null]]],
    ["no heading, only an intro (August 2025)", "2025-08-16",
      [INTRO, "Aug 23 - Joo Dog", "Aug 30 - Hare Needed"],
      [["2025-08-23", "Joo Dog"], ["2025-08-30", null]]],
    ["day first, over the new year (December 2025)", "2025-12-13",
      [INTRO, "20 Dec - Solo", "03 Jan - Squish & J.Dog"],
      [["2025-12-20", "Solo"], ["2026-01-03", "Squish & J.Dog"]]],
    ["a single run without a heading", "2025-12-20",
      ["27 Dec - Professor"],
      [["2025-12-27", "Professor"]]],
    ["month first and day first in one list (October 2025)", "2025-10-04",
      ["Hareline", INTRO, "Oct 18 - Joo Dog", "01 Nov - Hare needed"],
      [["2025-10-18", "Joo Dog"], ["2025-11-01", null]]],
    ["'Sept', and no space before the dash (August 2026)", "2026-08-08",
      ["Hareline", "Aug 15- JM Professor D'rections", "Sept 05 - Hymen"],
      [["2026-08-15", "JM Professor D'rections"], ["2026-09-05", "Hymen"]]],
    ["a dash after the month (August 2026)", "2026-07-25",
      ["Hareline", "August - 1 Hare needed", "Sept - 5 - Hymen"],
      [["2026-08-01", null], ["2026-09-05", "Hymen"]]],
    ["no dash on some lines (February 2026)", "2026-02-14",
      ["Hareline", "March 7 - Hymen", "March 14 Hare needed", "March 21 hare needed"],
      [["2026-03-07", "Hymen"], ["2026-03-14", null], ["2026-03-21", null]]],
    ["'RECEDING HARELINE:' with ordinals and colons (2020 to 2024)", "2024-05-04",
      ["RECEDING HARELINE:", "May 11th: Plug N Play", "May 18th: Hare Needed", "May 25th:"],
      [["2024-05-11", "Plug N Play"], ["2024-05-18", null], ["2024-05-25", null]]],
    ["'==== Hare Line ====' (August 2025)", "2025-08-30",
      ["==== Hare Line ====", "Sep 06 - Hymen"],
      [["2025-09-06", "Hymen"]]],
    ["commas (October 2024)", "2024-10-26",
      ["Hare Line", "November 2, Cheeri Ho", "November 16, Hare needed", "November 23, hare needed"],
      [["2024-11-02", "Cheeri Ho"], ["2024-11-16", null], ["2024-11-23", null]]],
    ["no separator at all (2018 and 2019)", "2019-02-16",
      ["RECEDING HARE LINE FEBRUARY MARCH", "FEB 23RD HARE NEEDED", "MAR 2ND CHOOPA CABROAN"],
      [["2019-02-23", null], ["2019-03-02", "CHOOPA CABROAN"]]],
    ["month/day numbers (2022 and 2024)", "2024-06-29",
      ["Hare Line", "7/6 - Prof D'riction", "7/13 - Hare needed"],
      [["2024-07-06", "Prof D'riction"], ["2024-07-13", null]]],
    ["day/month numbers, shown by a 13 in front (October 2021)", "2021-10-30",
      ["RECEDING HARELINE:", "6/11 Hare needed", "13/11 ASBO", "4/12 Hare needed"],
      [["2021-11-06", null], ["2021-11-13", "ASBO"], ["2021-12-04", null]]],
    ["dates alone, asking for hares (March 2023)", "2023-03-04",
      ["We need hares for the following dates.", "March 11", "March 18"],
      [["2023-03-11", null], ["2023-03-18", null]]],
    ["a weekday in front (not seen yet)", "2026-12-12",
      ["Hareline", "Sat, Dec 19 - Hymen"],
      [["2026-12-19", "Hymen"]]],
    ["line breaks instead of paragraphs (not seen yet)", "2025-03-22",
      ["Hareline<br>March 29 - Double Deuce<br>April 12 - Hare Needed"],
      [["2025-03-29", "Double Deuce"], ["2025-04-12", null]]],
    ["a paragraph wrapped in the page's source (not seen yet)", "2026-06-20",
      ["Hareline", "June 27 -\nHymen", "July\n4 - Hare needed"],
      [["2026-06-27", "Hymen"], ["2026-07-04", null]]],
  ])("reads %s", (_name, featured, lines, expected) => {
    expect(readHareline(featured, THEME, DIRECTIONS, lines)).toEqual(expected);
  });

  it.each([
    ["under a heading (5 April 2025)", ["Hare Line", "April 12 - Longfellow", "April 19 - Hare Needed"]],
    ["without one", ["April 12 - Longfellow", "April 19 - Hare Needed"]],
  ])("reads a list at the end of the directions, %s", (_name, list) => {
    expect(readHareline("2025-04-05", THEME, [...DIRECTIONS, ...list, CONTACT], ["&nbsp;"])).toEqual([
      ["2025-04-12", "Longfellow"],
      ["2025-04-19", null],
    ]);
  });

  it.each([
    "Hare needed (possibly Bloodfish)",
    "TBA (ASBO gets credit for volunteering though)",
  ])("takes '%s' as no hare yet", (text) => {
    expect(readHareline("2025-12-06", THEME, DIRECTIONS, ["Hareline", `Dec 13 - ${text}`])).toEqual([
      ["2025-12-13", null],
    ]);
  });
});

describe("parseSeoulHareline — lines that are not upcoming runs", () => {
  it("ignores a date in the theme", () => {
    const theme = ["June 25 - 76 years since the war began. We will run past the memorial."];
    expect(readHareline("2026-06-13", theme, DIRECTIONS, ["&nbsp;"])).toEqual([]);
  });

  it("skips a sentence inside a list", () => {
    const lines = ["Hareline", "September 7th will be a Family Run, so bring the kids.", "Sept 14 - Hymen"];
    expect(readHareline("2019-08-31", THEME, DIRECTIONS, lines)).toEqual([["2019-09-14", "Hymen"]]);
  });

  it("skips the featured run's own date, which would clear its hares (5 July 2025)", () => {
    const lines = ["Hareline", "July 5 - Hare needed", "July 12 - Hymen"];
    expect(readHareline("2025-07-05", THEME, DIRECTIONS, lines)).toEqual([["2025-07-12", "Hymen"]]);
  });

  it("skips runs already held instead of dating them next year", () => {
    const lines = ["Hareline", "July 5 - Squishy", "July 11 - Joo Dog", "July 19 - Hymen"];
    expect(readHareline("2025-07-12", THEME, DIRECTIONS, lines)).toEqual([["2025-07-19", "Hymen"]]);
  });

  it("keeps the first of two lines for one date (May 2024)", () => {
    const lines = ["RECEDING HARELINE:", "May 25th: Hash Hell", "May 25th: Annual Chuncheon Bike Ride"];
    expect(readHareline("2024-05-18", THEME, DIRECTIONS, lines)).toEqual([["2024-05-25", "Hash Hell"]]);
  });
});

describe("featured run's description next to a Hareline", () => {
  const describeRun = (...slots: string[][]) => {
    const [event] = parseSeoulH3Events(page("2025-04-05", ...slots), SOURCE_URL);
    return event.description;
  };
  const PROSE = `Apres: Local Craft Beer place\n\n${THEME[0]}\n\n${DIRECTIONS[0]}`;
  const LIST = ["April 12 - Longfellow", "April 19 - Hare Needed"];

  it.each([
    ["a heading", [THEME, DIRECTIONS, ["Hare Line", ...LIST, CONTACT]]],
    ["an intro", [THEME, DIRECTIONS, [INTRO, ...LIST, CONTACT]]],
    ["a list without a heading in its own slot, whatever stands above it", [THEME, DIRECTIONS, ["Man up and hare a trail.", INTRO, ...LIST]]],
    ["a list at the end of the directions", [THEME, [...DIRECTIONS, "Hare Line", ...LIST, CONTACT], ["&nbsp;"]]],
    ["a list there without a heading", [THEME, [...DIRECTIONS, ...LIST, CONTACT], ["&nbsp;"]]],
    ["only the contact line (21 February 2025)", [THEME, DIRECTIONS, [CONTACT]]],
  ])("keeps the prose and drops the rest with %s", (_name, slots) => {
    expect(describeRun(...slots)).toBe(PROSE);
  });

  it("joins a slot's paragraphs with one space, whatever the gap between them", () => {
    expect(describeRun(["Bring a torch.", "&nbsp;", "", "-Hymen"], DIRECTIONS)).toBe(
      `Apres: Local Craft Beer place\n\nBring a torch. -Hymen\n\n${DIRECTIONS[0]}`,
    );
  });

  it("keeps dated notices that aren't a list", () => {
    const notices = ["May 10 is the Chuncheon bike ride.", "May 17 is Hash Hell."];
    expect(describeRun(THEME, DIRECTIONS, notices)).toBe(`${PROSE}\n\n${notices.join(" ")}`);
  });

  it("keeps an announcement above the heading (3 May 2025)", () => {
    const notice = "Chuncheon invasion next Saturday, 8:00 AM.";
    expect(describeRun(THEME, DIRECTIONS, [notice, "Hare Line", ...LIST])).toBe(`${PROSE}\n\n${notice}`);
  });
});

describe("SeoulH3Adapter.fetch — reporting a Hareline it can't read (#3134)", () => {
  const NOTICES = ["June 20 is the GM changeover.", "June 27 is the bike ride."];
  const source = { url: SOURCE_URL } as Source;

  async function scrape(html: string) {
    mockedSafeFetch.mockReset();
    mockedSafeFetch.mockResolvedValue(htmlResponse(html));
    return new SeoulH3Adapter().fetch(source);
  }

  it.each([
    ["a blank slot (13 December 2026)", ["&nbsp;"]],
    ["one dated notice (15 June 2026)", ["June 20 is the GM changeover at Ground Zero, Namsan! There will be beer."]],
    ["several dated notices", NOTICES],
    ["a call for hares (15 July 2025)", ["We still need hares for 26 July and most every Saturday in August of 2025."]],
    ["a Hareline heading with nothing under it", ["Hareline", "Contact Hymen to hare."]],
    ["a list with only the featured run on it", ["Hareline", "June 13 - Hymen"]],
  ])("accepts %s as no Hareline", async (_name, lines) => {
    const result = await scrape(page("2026-06-13", THEME, DIRECTIONS, lines));
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(1);
  });

  it.each([
    ["impossible dates", ["Feb 30 - Hymen", "Feb 31 - Hare needed"]],
    ["only notices under the heading", NOTICES],
    ["only runs already held", ["May 30 - Hymen", "June 6 - Joo Dog"]],
    ["dates too far ahead to place", ["Jan 2 - Hymen", "Jan 9 - Joo Dog"]],
    ["dates in a format it doesn't know", ["2026/06/20 - Hymen", "27th of June - Joo Dog", CONTACT]],
  ])("reports a list with %s, and still returns the featured run", async (_name, lines) => {
    const result = await scrape(page("2026-06-13", THEME, DIRECTIONS, ["Hareline", ...lines]));
    expect(result.diagnosticContext?.harelineEvents).toBe(0);
    expect(result.errors).toEqual([expect.stringContaining("Hareline: no upcoming run in its 2 line(s)")]);
    expect(result.errorDetails?.parse).toEqual([
      { row: 0, section: "hareline", error: result.errors[0] },
    ]);
    expect(result.events.map((e) => e.runNumber)).toEqual([2897]);
  });

  it("reports a page without the text slots", async () => {
    const result = await scrape(INDEX_FIXTURE.replaceAll('class="subsection"', 'class="text"'));
    expect(result.errors).toEqual([expect.stringContaining("Hareline")]);
  });
});
