import { describe, it, expect } from "vitest";
import { flagCalledOff, isCalledOff, isCancellationNotice } from "./cancelled-run";

describe("isCancellationNotice (#3280, #3291)", () => {
  it.each([
    "CANCLED: Third Saturday Hash (go to Festivus!)",
    "CANCELED - SCH4 Trail",
    "RCH3 (CANCELED)",
    "Taint H3 # cancelled",
    "SH3 #CANCELLED",
    "Cancelled",
    "*NO HASH TODAY*",
    "No  trail this week!",
    "No run",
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
    "RCH3 Analversary (1995) - No Trail",
    "BH3 Misman meeting - no trail",
    "Drinking Practice (no trail this weekend)",
    "PorMeH3 - No-No Hash",
    "No Run But A Motherfucker Of A Birthday Beerstop Instead",
    "No Trail Mix Hash",
  ])("leaves %j alone", (summary) => {
    expect(isCancellationNotice(summary)).toBe(false);
  });

  it("reads a description that says only CANCELLED", () => {
    expect(isCancellationNotice("C2H3 Cherry City", "*** CANCELLED ***")).toBe(true);
    expect(isCancellationNotice("C2H3 Cherry City", "Not cancelled: see you at noon")).toBe(false);
  });
});

describe("isCalledOff", () => {
  it.each([
    // Every wording these sources have used, from their stored rows.
    "CANCELLED",
    "*CANCELLED* – COGS – Calgary Only Goes Sometimes Bike Hash",
    "Canceled. Get Well Soon, Martha",
    "HOGTOWN #2072 - Half Wit's Hot Ones, Summer Edition - CANCELLED - see update on home page",
    "Cancelled - Day of the Dead Hash",
    "Day of the Dead Hash--CANCELLED--see home page",
    "Trail #186: [CANCELLED]",
    "Trail #190: Tap that RMIS (CANCELLED)",
    "HASH CANCELLED",
    "Canceled due to the rain and low turn out",
    "Hash 737 cancelled due to weather",
    // Likely ones.
    "Red Dress Run CANCELLED",
    "GSH3 #203 CANCELLED",
    "❌ Trail is cancelled! ❌",
  ])("reads %j as called off", (title) => {
    expect(isCalledOff(title)).toBe(true);
  });

  it.each([
    // Only part of the event is off.
    "PCH3 #90 Red Dress Run (camping cancelled)",
    "Trail #12 - prelube cancelled",
    "Shuttle cancelled, trail still on",
    "Bus cancelled - meet at the trailhead",
    "Campout (Sunday trail cancelled)",
    "Friday hash cancelled, Saturday hash is on",
    "Weekend Campout: Friday - CANCELLED, Saturday - ON",
    "Hash #900 - short trail cancelled, long trail only",
    "Joint trail with SWH3 (SWH3 cancelled)",
    // The run is on, or may be.
    "CANCELLED - now back on",
    "CANCELLED - see update now",
    "#1070 - Mac N Cheese Festival - CANCELED - Now it is Taste our Balls",
    "BACK ON! (was cancelled)",
    "Hash will not be cancelled!",
    "Never been cancelled!",
    "Hash can't be cancelled",
    "Cancelled?",
    "Beach Run (cancelled if it storms)",
    "Trail #5 - cancelled unless 5 RSVP",
    "Ballbuster H4: Wiki and mmm mmm Cum - CANCELLED/POSTPONED",
    "CANCELLED - postponed to Friday",
    "CANCELLED, new date 12/13",
    "CANCELLED - moved to Friday",
    "Friday hash cancelled, Saturday & Sunday as planned",
    // Not about this run.
    "Replaces cancelled #2070",
    "Makeup for run #737 cancelled due to snow",
    "Cancelled Celebrity Costume Hash",
    "rabies and cancer trail",
    "",
  ])("leaves %j on", (title) => {
    expect(isCalledOff(title)).toBe(false);
  });

  it("flags the row and changes nothing else", () => {
    const on = { date: "2026-06-06", kennelTags: ["hogtownh3"], title: "Hot Ones" };
    expect(flagCalledOff(on)).toBe(on);
    expect(flagCalledOff({ ...on, title: undefined })).not.toHaveProperty("calledOff");
    expect(flagCalledOff({ ...on, title: "CANCELLED" })).toEqual({ ...on, title: "CANCELLED", calledOff: true });
  });
});
