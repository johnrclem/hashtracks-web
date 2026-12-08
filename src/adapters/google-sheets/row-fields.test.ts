import { describe, it, expect } from "vitest";
import { cleanOnAfterCell, extractMoonName, headerMatches } from "./row-fields";

// Cells copied from the live Summit sheet (2026-12-07), Wanchai's Bash column and
// the Notes column of the full-moon rows.
describe("cleanOnAfterCell (#2334, #2446)", () => {
  it("keeps a venue as typed", () => {
    expect(cleanOnAfterCell("Mr. Jackson's")).toBe("Mr. Jackson's");
    expect(cleanOnAfterCell("River Grille")).toBe("River Grille");
    expect(cleanOnAfterCell("Local Restaurants or back to Churchills")).toBe("Local Restaurants or back to Churchills");
    expect(cleanOnAfterCell("BBQ onsite")).toBe("BBQ onsite");
  });

  it.each([undefined, "", "   ", "?", "tba", "TBD", "none"])("returns undefined for the blank or placeholder cell %j", (cell) => {
    expect(cleanOnAfterCell(cell)).toBeUndefined();
  });

  it("does not second-guess free-form answers", () => {
    expect(cleanOnAfterCell("Home")).toBe("Home");
    expect(cleanOnAfterCell("Went Home")).toBe("Went Home");
    expect(cleanOnAfterCell("Same as the start?")).toBe("Same as the start?");
  });

  it("joins a multi-line cell with commas, without doubling them", () => {
    expect(cleanOnAfterCell("Tiffs Grill & Ale House\n231 Speedwell Ave, Morris Plains"))
      .toBe("Tiffs Grill & Ale House, 231 Speedwell Ave, Morris Plains");
    expect(cleanOnAfterCell("Dorians Red Hand Bar, \n561 Washington Blvd,\nJersey City"))
      .toBe("Dorians Red Hand Bar, 561 Washington Blvd, Jersey City");
    expect(cleanOnAfterCell("a\r\nb")).toBe("a, b");
  });

  it("collapses NBSP and runs of spaces", () => {
    expect(cleanOnAfterCell("#1 Bar,  479 W Union Ave, Bound Brook, NJ 08805"))
      .toBe("#1 Bar, 479 W Union Ave, Bound Brook, NJ 08805");
  });

  it("strips a leading on-after label the hare typed into the cell", () => {
    expect(cleanOnAfterCell("On-after: Emerald Corner (12 Oak St Clifton NJ)")).toBe("Emerald Corner (12 Oak St Clifton NJ)");
    expect(cleanOnAfterCell("On After: Bar Cilento")).toBe("Bar Cilento");
    expect(cleanOnAfterCell("On-on: Bar Cilento")).toBe("Bar Cilento");
    // a venue that merely starts with "On" is untouched
    expect(cleanOnAfterCell("On the Rocks Pub")).toBe("On the Rocks Pub");
    // a label with nothing after it is a placeholder
    expect(cleanOnAfterCell("On-after: ?")).toBeUndefined();
  });

  it("rejects a cell that is only a link", () => {
    expect(cleanOnAfterCell("https://fb.me/e/4SKNqolbK")).toBeUndefined();
    // a venue that carries a link keeps it
    expect(cleanOnAfterCell("Tiffs Grill & Ale House\n231 Speedwell Ave, Morris Plains, NJ 07950\n(http://www.tiffsmorrisplains.com/)"))
      .toBe("Tiffs Grill & Ale House, 231 Speedwell Ave, Morris Plains, NJ 07950, (http://www.tiffsmorrisplains.com/)");
  });

  it("rejects prose too long to be a venue instead of cutting it mid-sentence", () => {
    const writeUp = "Hare panicked with Blizzard and State of Emergency. He did claim to set trail, and a video does exist of this alleged and ficticous hash. Wet Spot and Milf & Cookies, showed up to an empty venue, etc.";
    expect(writeUp.length).toBeGreaterThan(160);
    expect(cleanOnAfterCell(writeUp)).toBeUndefined();
    expect(cleanOnAfterCell("x".repeat(160))).toHaveLength(160);
    expect(cleanOnAfterCell("x".repeat(161))).toBeUndefined();
  });
});

describe("extractMoonName (#2336)", () => {
  const cases: Array<[string, string | null]> = [
    ["Wolf Moon", "Wolf Moon"],
    ["Full Wolf Moon", "Wolf Moon"],
    ["Blood Moon", "Blood Moon"],
    ["Full Strawberry Moon, Fun run with a great turnout. Miscast went MIA.", "Strawberry Moon"],
    ["#284; 6/02; Full Strawberry Moon", "Strawberry Moon"],
    ["Penwoodstock- Summit Full Moon H3 #274 Harvest Moon", "Harvest Moon"],
    ["First Saturday/Full Moon Hash? Corn Moon", "Corn Moon"],
    ["Hunter Moon/Fatboy run", "Hunter's Moon"],
    ["Hunters Moon", "Hunter's Moon"],
    ["Beaver Moon/The 12 Shots of Black Friday", "Beaver Moon"],
    ["Harvest Moon (2025/10/06)", "Harvest Moon"],
    ["June 29 (Mon) 19:56 — Strawberry Moon (Micro Moon)", "Strawberry Moon"],
    ["November 24 (Tue) 09:53 — (Waxing) Beaver Moon", "Beaver Moon"],
    ["Corn / Harvest Moon 12:49", "Harvest Moon"],
    ["October 26 (Mon) 00:11 — Hunter's Moon", "Hunter's Moon"],
    ["October 26 — Hunter’s Moon", "Hunter's Moon"],
    ["August 28 (Fri) 12:18 am — Sturgeon Moon (Partial Eclipse)\nBring cranium lamp", "Sturgeon Moon"],
    ["wolf moon", "Wolf Moon"],
    // no moon named: never the raw cell
    ["", null],
    ["Flower Power", null],
    ["Prelube at Chilton Brewing (59 E Mill Rd, Long Valley, NJ 07853).  On-after backyard hang out", null],
    ["Park in Middle Brook Park, Tea Street @ W. High St, Bound Brook, NJ 08805", null],
    // jokes before "Moon" in the older tabs are not moon names
    ["Ass Moon", null],
    ["Kiss My Man Moon", null],
    ["Moonglow Moon", null],
    ["Pit Moon, Strawberry Moon", "Strawberry Moon"],
    ["Full Moon Hash", null],
    ["Summit Full Moon H3", null],
    ["The new GM as Hare", null],
  ];
  it.each(cases)("%j → %j", (cell, expected) => {
    expect(extractMoonName(cell)).toBe(expected);
  });

  it("returns null for an undefined cell", () => {
    expect(extractMoonName(undefined)).toBeNull();
  });

  it("stays fast on a very long run of letters and apostrophes", () => {
    const started = Date.now();
    expect(extractMoonName(`${"a'".repeat(50_000)} moonglow`)).toBeNull();
    expect(extractMoonName(`${"a".repeat(50_000)} Wolf Moon`)).toBe("Wolf Moon");
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("reads the name from the end of a token and 'moon' from its start", () => {
    expect(extractMoonName("(Wolf Moon)")).toBe("Wolf Moon");
    expect(extractMoonName("Wolf\u00a0Moon")).toBe("Wolf Moon");
    expect(extractMoonName("Wolf Moonglow")).toBeNull();
  });
});

describe("header guards", () => {
  it("accepts the labels the source vouches for and rejects the rest", () => {
    const accepted = ["On-After", "On-On"];
    expect(headerMatches("On-After", accepted)).toBe(true);
    expect(headerMatches("On-ON", accepted)).toBe(true);
    expect(headerMatches(" on after ", accepted)).toBe(true);
    expect(headerMatches("Photos", accepted)).toBe(false);
    expect(headerMatches("", accepted)).toBe(false);
    expect(headerMatches(undefined, accepted)).toBe(false);
  });
});
