import { describe, it, expect } from "vitest";
import history from "./data/ch4-dk-runsheet-2002-2025.json";
import type { RawEventData } from "@/adapters/types";
import { checkRowDates, checkRowRouting, checkRowShape } from "@/lib/backfill/guards";
import { scanArchiveForPii } from "@/lib/backfill/pii";

const rows = history as RawEventData[];
// The handoff's date: every frozen row was already past then.
const FROZEN_AT = "2026-12-23";

describe("ch4-dk runsheet history", () => {
  it("has 182 well-formed ch4-dk rows in date order", () => {
    expect(rows).toHaveLength(182);
    expect(checkRowRouting(rows, "ch4-dk")).toEqual([]);
    expect(checkRowDates(rows, FROZEN_AT, FROZEN_AT)).toEqual([]);
    expect(checkRowShape(rows)).toEqual([]);
    for (let i = 1; i < rows.length; i++) expect(rows[i].date >= rows[i - 1].date).toBe(true);
  });

  it("numbers every run once and titles it as the live adapter does", () => {
    expect(new Set(rows.map((r) => r.runNumber)).size).toBe(rows.length);
    expect(rows.filter((r) => r.title !== `CH4 #${r.runNumber}`)).toEqual([]);
  });

  it("gives every row its own source URL, so the merge can't date-correct a stored #222 or #243", () => {
    expect(rows.filter((r) => r.sourceUrl !== `https://ch4.dk/#run-${r.runNumber}-${r.date}`)).toEqual([]);
  });

  it("keeps both runs on the three double dates", () => {
    const byDate = Map.groupBy(rows, (r) => r.date);
    const doubles = [...byDate].filter(([, day]) => day.length > 1).map(([date, day]) => [date, ...day.map((r) => r.runNumber)]);
    expect(doubles).toEqual([["2002-06-22", 84, 85], ["2003-05-16", 96, 97], ["2007-09-01", 150, 151]]);
  });

  it("leaves out the two dates whose run numbers are already used on HashTracks", () => {
    expect(rows.filter((r) => r.date === "2013-07-19" || r.date === "2015-07-03")).toEqual([]);
  });

  it("has a start time on every row but #100 and #192, which don't state one", () => {
    expect(rows.filter((r) => !r.startTime).map((r) => r.runNumber)).toEqual([100, 192]);
  });

  it("carries no emails or phone numbers", () => {
    expect(scanArchiveForPii(rows)).toEqual([]);
  });
});
