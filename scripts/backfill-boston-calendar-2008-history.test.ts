import { describe, it, expect } from "vitest";
import history from "./data/boston-hash-calendar-2008-2009.json";
import handoff from "../docs/kennel-onboarding/handoffs/2026-12-24-bos-moon-history.data.json";
import type { RawEventData } from "@/adapters/types";
import { checkRowDates, checkRowRouting, checkRowShape } from "@/lib/backfill/guards";
import { scanArchiveForPii } from "@/lib/backfill/pii";
import { sanitizeHares, sanitizeLocation, sanitizeTitle } from "@/pipeline/merge";

const rows = history as RawEventData[];
// The first Boston H3 run already on HashTracks; every frozen row predates it.
const LIVE_START = "2009-10-07";

describe("Boston Hash Calendar 2008-2009 history", () => {
  it("has 102 Boston H3 and 17 Boston Moon rows, one kennel each", () => {
    const moon = rows.filter((r) => r.kennelTags.includes("bos-moon"));
    const boston = rows.filter((r) => !r.kennelTags.includes("bos-moon"));
    expect(moon).toHaveLength(17);
    expect(boston).toHaveLength(102);
    expect(checkRowRouting(moon, "bos-moon")).toEqual([]);
    expect(checkRowRouting(boston, "boh3")).toEqual([]);
  });

  it("has well-formed rows, one per date and in order, all before the live feed", () => {
    expect(checkRowDates(rows, LIVE_START, LIVE_START)).toEqual([]);
    expect(checkRowShape(rows)).toEqual([]);
    for (let i = 1; i < rows.length; i++) expect(rows[i].date > rows[i - 1].date).toBe(true);
  });

  it("gives every row its own calendar link", () => {
    expect(new Set(rows.map((r) => r.sourceUrl)).size).toBe(rows.length);
    expect(rows.filter((r) => !r.sourceUrl?.startsWith("https://www.google.com/calendar/event?eid="))).toEqual([]);
  });

  it("numbers only the two Moon runs whose titles state a number", () => {
    expect(rows.filter((r) => r.runNumber != null).map((r) => [r.date, r.runNumber])).toEqual([
      ["2008-01-24", 66],
      ["2008-04-17", 69],
    ]);
  });

  it("keeps titles and hares through the merge, and the town in every address", () => {
    expect(rows.filter((r) => sanitizeTitle(r.title) !== r.title).map((r) => r.date)).toEqual([]);
    expect(rows.filter((r) => r.hares && sanitizeHares(r.hares) !== r.hares).map((r) => r.date)).toEqual([]);
    const words = (s: string | null | undefined) => s?.match(/\w+/g)?.length ?? 0;
    expect(rows.filter((r) => words(sanitizeLocation(r.location)) !== words(r.location)).map((r) => r.date)).toEqual([]);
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
