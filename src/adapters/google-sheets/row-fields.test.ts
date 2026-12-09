import { describe, it, expect } from "vitest";
import { extractMoonName, headerMatches } from "./row-fields";

// Notes column of the full-moon rows, copied from the live Summit sheet (2026-12-07).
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
