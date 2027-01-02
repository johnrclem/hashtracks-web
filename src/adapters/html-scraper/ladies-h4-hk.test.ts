import { describe, it, expect } from "vitest";
import { parseLadiesH4Row } from "./ladies-h4-hk";

describe("parseLadiesH4Row", () => {
  const sourceUrl = "https://hkladiesh4.wixsite.com/hklh4/hareline";

  it("parses a complete row", () => {
    const cells = ["8 April 2025", "1234", "Speedy & Dizzy", "Wan Chai Park", "The Pawn"];
    const result = parseLadiesH4Row(cells, sourceUrl);

    expect(result).not.toBeNull();
    expect(result!.date).toBe("2025-04-08");
    expect(result!.kennelTags[0]).toBe("lh4-hk");
    expect(result!.runNumber).toBe(1234);
    expect(result!.hares).toBe("Speedy & Dizzy");
    expect(result!.location).toBe("Wan Chai Park");
    expect(result!.startTime).toBe("19:00");
    expect(result!.onAfter).toBe("The Pawn");
    expect(result!.description).toBeUndefined();
    expect(result!.sourceUrl).toBe(sourceUrl);
  });

  it("handles missing On On venue", () => {
    const cells = ["15 April 2025", "1235", "Runner Bean", "Victoria Peak"];
    const result = parseLadiesH4Row(cells, sourceUrl);

    expect(result).not.toBeNull();
    expect(result!.onAfter).toBeUndefined();
    expect(result!.location).toBe("Victoria Peak");
  });

  it("clears the on-after when the ON ON column says TBC or is blank", () => {
    expect(parseLadiesH4Row(["15 Dec 2026", "2897", "Lou & Rilla", "TBC", "TBC"], sourceUrl)!.onAfter).toBeNull();
    expect(parseLadiesH4Row(["22 Dec 2026", "2898", "Jill", "Wan Chai", ""], sourceUrl)!.onAfter).toBeNull();
  });

  it("handles placeholder hares (TBD)", () => {
    const cells = ["22 April 2025", "1236", "TBD", "Kowloon Park", ""];
    const result = parseLadiesH4Row(cells, sourceUrl);

    expect(result).not.toBeNull();
    expect(result!.hares).toBeUndefined();
  });

  it("returns null for unparseable date", () => {
    const cells = ["not a date", "1234", "Someone", "Somewhere"];
    const result = parseLadiesH4Row(cells, sourceUrl);
    expect(result).toBeNull();
  });

  it("returns null for too few cells", () => {
    const cells = ["8 April 2025"];
    const result = parseLadiesH4Row(cells, sourceUrl);
    expect(result).toBeNull();
  });

  it("handles UK-style date format", () => {
    const cells = ["8th April 2025", "1234", "Flash", "Happy Valley"];
    const result = parseLadiesH4Row(cells, sourceUrl);

    expect(result).not.toBeNull();
    expect(result!.date).toBe("2025-04-08");
  });
});

it("reads a trail type typed into the LOCATION cell as one, and clears the place (#3323)", () => {
  const row = parseLadiesH4Row(["8 April 2025", "1234", "Speedy", "A~B", ""], "https://example.com");
  expect(row).toMatchObject({ location: null, trailType: "A~B" });
});
