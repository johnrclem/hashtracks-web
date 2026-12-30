import { describe, it, expect } from "vitest";
import history from "./data/dfw-calendar-history-2012-2024.json";
import type { RawEventData } from "@/adapters/types";
import { checkRowDates, checkRowShape } from "@/lib/backfill/guards";
import { scanArchiveForPii } from "@/lib/backfill/pii";

const rows = history as RawEventData[];
// The first run already on HashTracks for these kennels; every frozen row predates it.
const LIVE_ADAPTER_START = "2024-05-01";

describe("DFW Hash Calendar history", () => {
  it("has the expected rows per kennel, one kennel each", () => {
    const counts: Record<string, number> = {};
    for (const r of rows) {
      expect(r.kennelTags).toHaveLength(1);
      counts[r.kennelTags[0]] = (counts[r.kennelTags[0]] ?? 0) + 1;
    }
    expect(counts).toEqual({ duhhh: 558, "dh3-tx": 314, fwh3: 300, yakh3: 54, noduhhh: 1 });
  });

  it("has well-formed rows in date order, all before the live feed", () => {
    expect(checkRowDates(rows, LIVE_ADAPTER_START, LIVE_ADAPTER_START)).toEqual([]);
    expect(checkRowShape(rows)).toEqual([]);
    for (let i = 1; i < rows.length; i++) expect(rows[i].date >= rows[i - 1].date).toBe(true);
  });

  it("dates every row as its own event page link does", () => {
    const mismatched = rows.filter((r) => {
      const q = new URL(r.sourceUrl ?? "").searchParams;
      const linked = [q.get("year"), q.get("month")?.padStart(2, "0"), q.get("day")?.padStart(2, "0")].join("-");
      return linked !== r.date;
    });
    expect(mismatched).toEqual([]);
  });

  it("has no title cut off at its leading number, and no HTML entities", () => {
    const cut = /^(?:(?:nd|rd|th|years?|yrs|pm)\b|st anal)/i;
    expect(rows.filter((r) => cut.test(r.title ?? "")).map((r) => r.title)).toEqual([]);
    expect(JSON.stringify(rows)).not.toMatch(/&(?:amp|nbsp|quot|#\d+);/);
  });

  it("has a start time on every row but the two whose page shows a placeholder", () => {
    expect(rows.filter((r) => !r.startTime).map((r) => r.date)).toEqual(["2012-05-05", "2018-03-24"]);
  });

  it("carries no emails or phone numbers", () => {
    expect(scanArchiveForPii(rows)).toEqual([]);
  });
});
