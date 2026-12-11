import { describe, it, expect } from "vitest";
import { labelledTitleFromDescription } from "./labelled-title";

describe("labelledTitleFromDescription (#3306, #3309)", () => {
  it.each<[string, string | undefined]>([
    ["What: Chicago HHH No. 2571\nEvent: Snow Hash 18\nHare: X", "Snow Hash 18"],
    ["  event :  Post-Thanksgiving  ", "Post-Thanksgiving"],
    ["Event: Horn-E turns 86! 🎂", "Horn-E turns 86!"],
    ["Event:\nFrom the hare:", undefined],
    ["Event: Nope", undefined],
    ["Event: TBD", undefined],
    ["Event: Trial is 3-4 miles with a walkers' trail. A to wherever the hare gets tired.", undefined],
    ["Event: First available Sunday afternoon since finishing the 50 states and more", undefined],
    ["Special Event: Not this one", undefined],
    ["Events: not a label match", undefined],
    ["Event: trail 3 of 4 in 7 days Hash Cash: $10", undefined],
    ["Event: Whiskey Wednesday Hash #86", "Whiskey Wednesday Hash #86"],
  ])("%j → %j", (description, expected) => {
    expect(labelledTitleFromDescription(description, "Event")).toBe(expected);
  });

  it("reads only the first labelled line", () => {
    expect(labelledTitleFromDescription("Event:\nEvent: Second", "Event")).toBeUndefined();
  });
});
