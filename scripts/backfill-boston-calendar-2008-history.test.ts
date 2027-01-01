import { describe, it, expect } from "vitest";
import history from "./data/boston-hash-calendar-2008-2009.json";
import handoff from "../docs/kennel-onboarding/handoffs/2026-12-24-bos-moon-history.data.json";
import type { RawEventData } from "@/adapters/types";
import { checkRowDates, checkRowShape } from "@/lib/backfill/guards";
import { scanArchiveForPii } from "@/lib/backfill/pii";
import { calendarIdFromEventUrl } from "@/lib/backfill/provenance";
import { sanitizeHares, sanitizeLocation, sanitizeTitle } from "@/pipeline/merge";

const rows = history as RawEventData[];
// The first Boston H3 run already on HashTracks; every frozen row predates it.
const LIVE_START = "2009-10-07";

describe("Boston Hash Calendar 2008-2009 history", () => {
  it("has 102 Boston H3 and 17 Boston Moon rows, one kennel each", () => {
    const counts: Record<string, number> = {};
    for (const r of rows) {
      const tags = r.kennelTags.join();
      counts[tags] = (counts[tags] ?? 0) + 1;
    }
    expect(counts).toEqual({ boh3: 102, "bos-moon": 17 });
  });

  it("has well-formed rows, one per date and in order, all before the live feed", () => {
    expect(checkRowDates(rows, LIVE_START, LIVE_START)).toEqual([]);
    expect(checkRowShape(rows)).toEqual([]);
    for (let i = 1; i < rows.length; i++) expect(rows[i].date > rows[i - 1].date).toBe(true);
  });

  it("gives every row its own link into the Boston Hash Calendar", () => {
    expect(new Set(rows.map((r) => r.sourceUrl)).size).toBe(rows.length);
    expect(rows.filter((r) => calendarIdFromEventUrl(r.sourceUrl ?? "") !== "bostonhash@gmail.com")).toEqual([]);
  });

  it("numbers only the two Moon runs whose titles state a number", () => {
    expect(rows.filter((r) => r.runNumber != null).map((r) => [r.date, r.runNumber])).toEqual([
      ["2008-01-24", 66],
      ["2008-04-17", 69],
    ]);
  });

  it("keeps titles, hares and locations unchanged through the merge", () => {
    expect(rows.filter((r) => sanitizeTitle(r.title) !== r.title).map((r) => r.date)).toEqual([]);
    expect(rows.filter((r) => r.hares && sanitizeHares(r.hares) !== r.hares).map((r) => r.date)).toEqual([]);
    expect(rows.filter((r) => r.location && sanitizeLocation(r.location) !== r.location).map((r) => r.date)).toEqual([]);
  });

  it("gives no street for the runs at a hasher's home", () => {
    const homes = new Set(["2008-04-20", "2008-06-07", "2008-07-26", "2009-04-29"]);
    expect(rows.filter((r) => homes.has(r.date) && /\d/.test(r.location ?? ""))).toEqual([]);
  });

  it("carries no emails or phone numbers", () => {
    expect(scanArchiveForPii(rows)).toEqual([]);
  });

  it("matches the public handoff copy", () => {
    expect(handoff).toEqual(history);
  });
});
