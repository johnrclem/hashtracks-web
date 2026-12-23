import { describe, it, expect } from "vitest";
import history from "./data/choochooh3-history-2025.json";
import { scanArchiveForPii } from "@/lib/backfill/pii";

describe("choochooh3 frozen history", () => {
  it("has 13 rows, all for choochooh3, with strictly increasing 2025 dates", () => {
    expect(history).toHaveLength(13);
    for (const r of history) {
      expect(r.kennelTags).toEqual(["choochooh3"]);
      expect(r.date).toMatch(/^2025-\d{2}-\d{2}$/);
    }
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
