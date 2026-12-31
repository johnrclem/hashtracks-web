import { describe, it, expect } from "vitest";
import history from "./data/ch4-dk-runsheet-2002-2025.json";
import type { RawEventData } from "@/adapters/types";
import { checkRowDates, checkRowRouting, checkRowShape } from "@/lib/backfill/guards";
import { findRunNumberExceptions } from "@/lib/backfill/manifest";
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

  it("numbers the runs in order, except #88, which the source dates after #89", () => {
    expect(rows.every((r) => r.runNumber != null)).toBe(true);
    expect(findRunNumberExceptions(rows).map((e) => e.runNumber)).toEqual([88]);
  });

  it("titles every run as the live adapter does", () => {
    expect(rows.filter((r) => r.title !== `CH4 #${r.runNumber}`)).toEqual([]);
  });

  it("gives every row its own source URL, so the merge can't date-correct a stored #222 or #243", () => {
    expect(rows.filter((r) => r.sourceUrl !== `https://ch4.dk/#run-${r.runNumber}-${r.date}`)).toEqual([]);
  });

  it("keeps both runs on the three double dates", () => {
    const doubles = rows.filter((r, i) => r.date === rows[i - 1]?.date || r.date === rows[i + 1]?.date);
    expect(doubles.map((r) => r.runNumber)).toEqual([84, 85, 96, 97, 150, 151]);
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
