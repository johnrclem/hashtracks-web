import { describe, it, expect } from "vitest";
import { loadWorthyH3History } from "./backfill-worthy-h3-history";

describe("worthy-h3 frozen history", () => {
  const rows = loadWorthyH3History();

  it("holds the 864 table runs plus the 5 Tribe runs", () => {
    expect(rows).toHaveLength(869);
    expect(rows[0].date).toBe("1996-03-11");
    expect(rows.at(-1)?.date).toBe("2026-12-07");
  });

  it("every row is worthy-h3 with a valid date and a unique run number", () => {
    const numbers = new Set<number>();
    for (const r of rows) {
      expect(r.kennelTags).toEqual(["worthy-h3"]);
      expect(r.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(r.runNumber).toBeGreaterThan(0);
      expect(numbers.has(r.runNumber as number)).toBe(false);
      numbers.add(r.runNumber as number);
    }
  });

  it("applies the documented date corrections and drops", () => {
    const byNum = new Map(rows.map((r) => [r.runNumber, r]));
    expect(byNum.get(2147)?.date).toBe("2026-08-17");
    expect(byNum.get(644)?.date).toBe("1998-01-05");
    expect(byNum.get(1899)?.date).toBe("2022-01-01");
    expect(byNum.has(160)).toBe(false);
    expect(rows.some((r) => /covid|zoom/i.test(r.location ?? ""))).toBe(false);
  });

  it("has no mojibake and no private home address", () => {
    const text = rows.map((r) => r.location ?? "").join("\n");
    expect(text).not.toMatch(/[\u00c2\u00e2][\u0080-\u00bf\u20ac]/);
    expect(text).not.toMatch(/Downlands/); // a hare's home, reduced to the locality
  });

  it("carries no emails or phone-like numbers in any string field", () => {
    const text = rows.map((r) => `${r.location ?? ""} ${r.hares ?? ""}`).join("\n");
    expect(text).not.toMatch(/@/);
    expect(text).not.toMatch(/\d[\d\s()-]{5,}\d/);
  });
});
