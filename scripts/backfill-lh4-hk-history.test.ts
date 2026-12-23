import { describe, it, expect } from "vitest";
import history from "./data/lh4-hk-history.json";

type Row = { date: string; kennelTags: string[]; runNumber?: number; [k: string]: unknown };
const rows = history as Row[];

describe("lh4-hk frozen history", () => {
  it("has 121 rows, all for lh4-hk, with strictly increasing unique dates", () => {
    expect(rows).toHaveLength(121);
    for (const r of rows) expect(r.kennelTags).toEqual(["lh4-hk"]);
    for (let i = 1; i < rows.length; i++) expect(rows[i].date > rows[i - 1].date).toBe(true);
  });

  it("has run numbers that only go up", () => {
    const nums = rows.map((r) => r.runNumber).filter((n): n is number => n != null);
    for (let i = 1; i < nums.length; i++) expect(nums[i]).toBeGreaterThan(nums[i - 1]);
  });

  it("carries no emails or phone numbers outside sourceUrl", () => {
    const pii = /@|\d{3}[-. ]\d{3}[-. ]\d{4}|\(\d{3}\)\s*\d{3}|\b\d{7,}\b|\b\d{3}[- ]?\d{4}\b|\+\d{2,}/;
    for (const r of rows) {
      for (const [k, v] of Object.entries(r)) {
        if (k !== "sourceUrl" && typeof v === "string") expect(v, `${k} of ${r.date}`).not.toMatch(pii);
      }
    }
  });
});
