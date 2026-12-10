import { describe, it, expect } from "vitest";
import { cleanOnAfterText, namedOnAfterVenue } from "./on-after-text";

// Cells copied from the live Summit sheet (2026-12-07) and Wanchai's Bash column.
describe("cleanOnAfterText (#2334, #2446)", () => {
  it("keeps a venue as typed", () => {
    expect(cleanOnAfterText("Mr. Jackson's")).toBe("Mr. Jackson's");
    expect(cleanOnAfterText("River Grille")).toBe("River Grille");
    expect(cleanOnAfterText("Local Restaurants or back to Churchills")).toBe("Local Restaurants or back to Churchills");
    expect(cleanOnAfterText("BBQ onsite")).toBe("BBQ onsite");
  });

  it.each([undefined, "", "   ", "?", "tba", "TBD", "none"])("returns undefined for the blank or placeholder cell %j", (cell) => {
    expect(cleanOnAfterText(cell)).toBeUndefined();
  });

  it("does not second-guess free-form answers", () => {
    expect(cleanOnAfterText("Home")).toBe("Home");
    expect(cleanOnAfterText("Went Home")).toBe("Went Home");
    expect(cleanOnAfterText("Same as the start?")).toBe("Same as the start?");
  });

  it("joins a multi-line cell with commas, without doubling them", () => {
    expect(cleanOnAfterText("Tiffs Grill & Ale House\n231 Speedwell Ave, Morris Plains"))
      .toBe("Tiffs Grill & Ale House, 231 Speedwell Ave, Morris Plains");
    expect(cleanOnAfterText("Dorians Red Hand Bar, \n561 Washington Blvd,\nJersey City"))
      .toBe("Dorians Red Hand Bar, 561 Washington Blvd, Jersey City");
    expect(cleanOnAfterText("a\r\nb")).toBe("a, b");
  });

  it("collapses NBSP and runs of spaces", () => {
    expect(cleanOnAfterText("#1 Bar,  479 W Union Ave, Bound Brook, NJ 08805"))
      .toBe("#1 Bar, 479 W Union Ave, Bound Brook, NJ 08805");
  });

  it("strips a leading on-after label the hare typed into the cell", () => {
    expect(cleanOnAfterText("On-after: Emerald Corner (12 Oak St Clifton NJ)")).toBe("Emerald Corner (12 Oak St Clifton NJ)");
    expect(cleanOnAfterText("On After: Bar Cilento")).toBe("Bar Cilento");
    expect(cleanOnAfterText("On-on: Bar Cilento")).toBe("Bar Cilento");
    // a venue that merely starts with "On" is untouched
    expect(cleanOnAfterText("On the Rocks Pub")).toBe("On the Rocks Pub");
    // a label with nothing after it is a placeholder
    expect(cleanOnAfterText("On-after: ?")).toBeUndefined();
  });

  it("rejects a cell that is only a link", () => {
    expect(cleanOnAfterText("https://fb.me/e/4SKNqolbK")).toBeUndefined();
    // a venue that carries a link keeps it
    expect(cleanOnAfterText("Tiffs Grill & Ale House\n231 Speedwell Ave, Morris Plains, NJ 07950\n(http://www.tiffsmorrisplains.com/)"))
      .toBe("Tiffs Grill & Ale House, 231 Speedwell Ave, Morris Plains, NJ 07950, (http://www.tiffsmorrisplains.com/)");
  });

  it("rejects prose too long to be a venue instead of cutting it mid-sentence", () => {
    const writeUp = "Hare panicked with Blizzard and State of Emergency. He did claim to set trail, and a video does exist of this alleged and ficticous hash. Wet Spot and Milf & Cookies, showed up to an empty venue, etc.";
    expect(writeUp.length).toBeGreaterThan(160);
    expect(cleanOnAfterText(writeUp)).toBeUndefined();
    expect(cleanOnAfterText("x".repeat(160))).toHaveLength(160);
    expect(cleanOnAfterText("x".repeat(161))).toBeUndefined();
  });
});

describe("namedOnAfterVenue (#2438, #3126)", () => {
  it.each(["TBD", "TBA", "TBD - maybe Las Palmas", "Not sure yet", "No formal on after planned"])(
    "reads %j as no venue",
    (text) => {
      expect(namedOnAfterVenue(text)).toBeNull();
    },
  );

  it("keeps a named venue, cleaned", () => {
    expect(namedOnAfterVenue("On-after: The Pub, 8pm")).toBe("The Pub, 8pm");
  });

  it("returns null for no text", () => {
    expect(namedOnAfterVenue(undefined)).toBeNull();
  });
});
