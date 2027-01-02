import { describe, it, expect } from "vitest";
import { isTrailTypeOnly, readTrailLengths } from "./trail-metrics";

describe("readTrailLengths", () => {
  it.each([
    ["Iron Rule (#4197)", "Turkey Trail: 4 miles\nEagle Trail: 5 miles", "Turkey 4 miles / Eagle 5 miles", 4, 5],
    ["both on one line", "Turkey Trail: 4 miles Eagle Trail: 5 miles", "Turkey 4 miles / Eagle 5 miles", 4, 5],
    ["BBCH3, kilometres (#3807)", "Running trail: approximately 10.69km\nWalking trail: approximately 5.69km", "Run 10.69 km / walk 5.69 km", 3.54, 6.64],
  ])("reads the lengths of %s", (_name, text, trailLengthText, min, max) => {
    expect(readTrailLengths(text)).toEqual({ trailLengthText, trailLengthMinMiles: min, trailLengthMaxMiles: max });
  });

  it.each([
    ["one trail only", "Turkey Trail: 4 miles"],
    ["a figure with no unit", "Turkey Trail: 4\nEagle Trail: 5"],
    ["no lengths", "Bring $5 and a headlamp. We walk 3 blocks to the bar."],
    ["an empty text", ""],
  ])("says nothing about %s", (_name, text) => {
    expect(readTrailLengths(text)).toEqual({});
  });
});

describe("isTrailTypeOnly (#3323)", () => {
  it.each(["A~B", "A to A", "A-B'"])("%s is one", (text) => expect(isTrailTypeOnly(text)).toBe(true));
  it.each(["Tai Po", "A~B, Wan Chai", "Pier 4", ""])("%j isn't", (text) => expect(isTrailTypeOnly(text)).toBe(false));
});
