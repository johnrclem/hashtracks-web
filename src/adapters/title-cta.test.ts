import { stripTrailingCtas } from "./title-cta";

describe("stripTrailingCtas", () => {
  it.each([
    ["LBH #773 - Hares needed!", "LBH #773"],
    ["Full Sturgeon Moon Hash – NEED HARES", "Full Sturgeon Moon Hash"],
    ["Trail 300 - Hares Needed - Claim This Trail!", "Trail 300"],
    ["Hares needed!", ""],
  ])("strips the trailing CTA from %s", (title, expected) => {
    expect(stripTrailingCtas(title)).toBe(expected);
  });

  it("keeps a mid-title CTA and a title without one", () => {
    expect(stripTrailingCtas("Hares Needed Hash")).toBe("Hares Needed Hash");
    expect(stripTrailingCtas("Saturday Trail!")).toBe("Saturday Trail!");
  });
});
