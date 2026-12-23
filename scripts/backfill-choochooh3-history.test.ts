import { describe, it, expect } from "vitest";
import history from "./data/choochooh3-history-2025.json";
import { checkRowDates, checkRowRouting, checkRowShape } from "@/lib/backfill/guards";
import { scanArchiveForPii } from "@/lib/backfill/pii";

describe("choochooh3 frozen history", () => {
  it("has 13 rows, all for choochooh3, with strictly increasing 2025 dates", () => {
    expect(history).toHaveLength(13);
    expect(checkRowRouting(history, "choochooh3")).toEqual([]);
    expect(checkRowDates(history, "2026-01-01", "2026-01-01")).toEqual([]);
    expect(checkRowShape(history)).toEqual([]);
    for (const r of history) expect(r.date.startsWith("2025-")).toBe(true);
    for (let i = 1; i < history.length; i++) expect(history[i].date > history[i - 1].date).toBe(true);
  });

  it("numbers titles #69+8 to #69+20 and sets no runNumber", () => {
    history.forEach((r, i) => {
      expect(r.title.startsWith(`Hash #69+${i + 8} - `)).toBe(true);
      expect(r).not.toHaveProperty("runNumber");
    });
  });

  it("carries no emails or phone numbers", () => {
    expect(scanArchiveForPii(history)).toEqual([]);
  });
});
