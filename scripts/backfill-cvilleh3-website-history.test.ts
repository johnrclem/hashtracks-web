import { describe, it, expect } from "vitest";
import history from "./data/cvilleh3-website-2009-2024.json";
import { checkRowDates, checkRowRouting, checkRowShape } from "@/lib/backfill/guards";
import { scanArchiveForPii } from "@/lib/backfill/pii";

// The first run already on HashTracks from the live source; every frozen row predates it.
const LIVE_ADAPTER_START = "2024-04-13";

describe("cvilleh3 website history", () => {
  it("has 265 well-formed cvilleh3 rows in strictly increasing date order", () => {
    expect(history).toHaveLength(265);
    expect(checkRowRouting(history, "cvilleh3")).toEqual([]);
    expect(checkRowDates(history, LIVE_ADAPTER_START, LIVE_ADAPTER_START)).toEqual([]);
    expect(checkRowShape(history)).toEqual([]);
    for (let i = 1; i < history.length; i++) expect(history[i].date > history[i - 1].date).toBe(true);
  });

  it("leaves out 2023-08-12, which collides with another kennel's run (#3418)", () => {
    expect(history.some((r) => r.date === "2023-08-12")).toBe(false);
  });

  it("carries no emails or phone numbers", () => {
    expect(scanArchiveForPii(history)).toEqual([]);
  });
});
