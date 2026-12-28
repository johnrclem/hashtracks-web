import { describe, expect, it } from "vitest";
import { parseGoldCoastDate, parseGoldCoastRow } from "./gold-coast-h3";

const URL = "https://www.goldcoasthash.org/hareline/";

describe("gold-coast-h3 parseGoldCoastDate", () => {
  it("parses Month D YYYY", () => {
    expect(parseGoldCoastDate("April 13 2026")).toBe("2026-04-13");
    expect(parseGoldCoastDate("January 6 2026")).toBe("2026-01-06");
  });

  it("returns null on junk", () => {
    expect(parseGoldCoastDate("")).toBeNull();
    expect(parseGoldCoastDate("13/04/2026")).toBeNull();
  });
});

describe("gold-coast-h3 parseGoldCoastRow", () => {
  it("parses a full row and synthesizes title with theme suffix (#1225)", () => {
    const e = parseGoldCoastRow(["April 13 2026", "2500", "Hierarchy", "Birthday"], URL);
    expect(e).not.toBeNull();
    expect(e!.date).toBe("2026-04-13");
    expect(e!.runNumber).toBe(2500);
    expect(e!.kennelTags[0]).toBe("gch3-au");
    expect(e!.hares).toBe("Hierarchy");
    expect(e!.title).toBe("Gold Coast H3 Run #2500 — Birthday");
  });

  it("synthesizes plain 'Run #N' title when theme column is empty (#1225)", () => {
    const e = parseGoldCoastRow(["April 20 2026", "2501", "Rug", ""], URL);
    expect(e).not.toBeNull();
    expect(e!.title).toBe("Gold Coast H3 Run #2501");
  });

  it("defaults the start to the kennel's Monday 6:00 pm (#3904)", () => {
    // Live hareline rows, 2026-12-28: the table has no time column.
    for (const row of [
      ["December 28 2026", "2537", "Fanny Charmer", ""],
      ["January 04 2027", "2538", "Fuller Shit", "New Year Run TBC"],
      ["May 03 2027", "2555", "Brewtus", "GCH3 49th Anniversary"],
    ]) {
      expect(parseGoldCoastRow(row, URL)!.startTime).toBe("18:00");
    }
  });

  it("lets a time in the Theme cell override the default, title unchanged", () => {
    const e = parseGoldCoastRow(["December 21 2026", "2536", "Hierarchy", "5pm Start"], URL)!;
    expect(e.startTime).toBe("17:00");
    expect(e.title).toBe("Gold Coast H3 Run #2536 — 5pm Start");
    expect(parseGoldCoastRow(["December 21 2026", "2536", "Hierarchy", "Xmas Run 4:30 pm"], URL)!.startTime).toBe("16:30");
  });

  it("returns null on header row", () => {
    expect(parseGoldCoastRow(["Date", "Run Number", "Hare", "Theme"], URL)).toBeNull();
  });

  it("returns null when run number missing", () => {
    expect(parseGoldCoastRow(["April 27 2026", "", "Hare", "Theme"], URL)).toBeNull();
  });
});
