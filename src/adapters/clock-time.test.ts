import { describe, it, expect } from "vitest";
import { findClockTime } from "./clock-time";

describe("findClockTime", () => {
  it.each([
    ["4pm Carlucci Land Mini Golf", "16:00", " Carlucci Land Mini Golf"],
    ["3 p.m.", "15:00", ""],
    ["007 3pm start", "15:00", " start"],
    ["Sunday 13th @ 12:30pm", "12:30", ""],
    ["6.30pm sharp", "18:30", " sharp"],
    ["12 am", "00:00", ""],
    ["Meet at noon", "12:00", ""],
    ["12 noon, then lunch", "12:00", ", then lunch"],
  ])("reads %s", (text, time, rest) => {
    const found = findClockTime(text);
    expect(found?.time).toBe(time);
    expect(text.slice(found?.end)).toBe(rest);
  });

  it.each(["", "Seatoun Clubhouse", "14:00", "5 amazing pubs", "13pm", "6:75pm", "Afternoon tea"])(
    "finds no time in %j",
    (text) => {
      expect(findClockTime(text)).toBeUndefined();
    },
  );
});
