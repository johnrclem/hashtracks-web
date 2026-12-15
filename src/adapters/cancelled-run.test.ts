import { describe, it, expect } from "vitest";
import { isCalledOff, isCancellationNotice, splitCalledOff } from "./cancelled-run";
import type { RawEventData } from "./types";

describe("isCancellationNotice (#3280, #3291)", () => {
  it.each([
    "CANCLED: Third Saturday Hash (go to Festivus!)",
    "CANCELED - SCH4 Trail",
    "RCH3 (CANCELED)",
    "Taint H3 # cancelled",
    "SH3 #CANCELLED",
    "Cancelled",
  ])("reads %j as a cancellation", (summary) => {
    expect(isCancellationNotice(summary)).toBe(true);
  });

  it.each([
    "Cancellation Hash",
    "Uncancelled Trail #12",
    "C2H3 Cherry City",
    "Polar Bear Hash - rain or shine, never cancelled!",
    "Trail #40 (not cancelled)",
    "Trail #5 (rescheduled, previously cancelled)",
    "Hash - formerly cancelled, now back on",
    "UN-CANCELLED: Trail #41",
  ])("leaves %j alone", (summary) => {
    expect(isCancellationNotice(summary)).toBe(false);
  });

  it("reads a description that says only CANCELLED", () => {
    expect(isCancellationNotice("C2H3 Cherry City", "*** CANCELLED ***")).toBe(true);
    expect(isCancellationNotice("C2H3 Cherry City", "Not cancelled: see you at noon")).toBe(false);
  });
});

describe("isCalledOff", () => {
  // Every wording these sources have used, from their stored rows.
  it.each([
    "*CANCELLED* – COGS – Calgary Only Goes Sometimes Bike Hash",
    "CANCELLED",
    "Canceled. Get Well Soon, Martha",
    "HOGTOWN #2072 - Half Wit's Hot Ones, Summer Edition - CANCELLED - see update on home page",
    "Cancelled - Day of the Dead Hash",
  ])("reads %j as called off", (title) => {
    expect(isCalledOff(title)).toBe(true);
  });

  it.each([
    "Beerspoke 63 -- POSTPONED",
    "Ballbuster H4: Wiki and mmm mmm Cum - CANCELLED/POSTPONED",
    "rabies and cancer trail",
    "Trail #40 (not cancelled)",
    "",
  ])("leaves %j on", (title) => {
    expect(isCalledOff(title)).toBe(false);
  });
});

describe("splitCalledOff", () => {
  const row = (title: string | undefined): RawEventData => ({
    date: "2026-06-06", kennelTags: ["hogtownh3"], runNumber: 2072, title, startTime: "17:00",
    hares: "Half Wit", sourceUrl: "https://example.org/2072",
  });

  it("reports a called-off row by what identifies it, and keeps the rest", () => {
    const on = [row("Hot Ones"), row(undefined)];
    expect(splitCalledOff([...on, row("CANCELLED")], { ownPage: true })).toEqual({
      events: on,
      cancelledRuns: [{
        date: "2026-06-06", kennelTags: ["hogtownh3"], runNumber: 2072, title: "CANCELLED", startTime: "17:00",
        sourceUrl: "https://example.org/2072",
      }],
    });
  });

  it("leaves out a page other runs share", () => {
    const { cancelledRuns } = splitCalledOff([row("CANCELLED")], { ownPage: false });
    expect(cancelledRuns[0]).not.toHaveProperty("sourceUrl");
  });
});
