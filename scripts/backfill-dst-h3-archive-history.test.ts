import { describe, it, expect } from "vitest";
import history from "./data/dst-h3-archive-2009-2014.json";
import handoff from "../docs/kennel-onboarding/handoffs/2026-12-25-dst-h3-history.data.json";
import type { RawEventData } from "@/adapters/types";
import { checkRowDates, checkRowRouting, checkRowShape } from "@/lib/backfill/guards";
import { findRunNumberExceptions } from "@/lib/backfill/manifest";
import { scanArchiveForPii } from "@/lib/backfill/pii";
import { sanitizeHares, sanitizeLocation, sanitizeTitle } from "@/pipeline/merge";
import { loadDstH3History } from "./backfill-dst-h3-2010-history";

const rows = history as RawEventData[];
// Run #262, the first on HashTracks after the gap; every frozen row predates it.
const GAP_END = "2014-08-19";

describe("DST 2009-2014 trail archive", () => {
  it("has the 188 missing runs, by year", () => {
    const counts: Record<string, number> = {};
    for (const r of rows) {
      const year = r.date.slice(0, 4);
      counts[year] = (counts[year] ?? 0) + 1;
    }
    expect(counts).toEqual({ 2009: 26, 2010: 11, 2011: 14, 2012: 52, 2013: 53, 2014: 32 });
  });

  it("has well-formed dst-h3 rows, all on Tuesdays before the calendar resumes", () => {
    expect(checkRowRouting(rows, "dst-h3")).toEqual([]);
    expect(checkRowDates(rows, GAP_END, GAP_END)).toEqual([]);
    expect(checkRowShape(rows)).toEqual([]);
    expect(rows.filter((r) => new Date(`${r.date}T12:00:00Z`).getUTCDay() !== 2)).toEqual([]);
  });

  it("numbers every run, rising with the date, each with its own link", () => {
    for (let i = 1; i < rows.length; i++) expect(rows[i].date > rows[i - 1].date).toBe(true);
    expect(rows.filter((r) => r.runNumber == null)).toEqual([]);
    expect(findRunNumberExceptions(rows)).toEqual([]);
    expect(rows.filter((r) => r.title !== `DST #${r.runNumber}`)).toEqual([]);
    const link = (r: RawEventData) =>
      `http://dsth3.gotothehash.net/trails${r.date.slice(0, 4)}.html#run-${r.runNumber}-${r.date}`;
    expect(rows.filter((r) => r.sourceUrl !== link(r))).toEqual([]);
  });

  it("repeats none of the runs #38-#68 the 2010 script updated", () => {
    const dates = new Set(loadDstH3History().map((r) => r.date));
    expect(rows.filter((r) => dates.has(r.date))).toEqual([]);
  });

  it("names a hare for every run but #158, whose page entry says Unavailable", () => {
    expect(rows.filter((r) => !r.hares).map((r) => r.runNumber)).toEqual([158]);
  });

  it("keeps titles, hares and venues unchanged through the merge's sanitizers", () => {
    expect(rows.filter((r) => sanitizeTitle(r.title) !== r.title).map((r) => r.date)).toEqual([]);
    expect(rows.filter((r) => r.hares && sanitizeHares(r.hares) !== r.hares).map((r) => r.date)).toEqual([]);
    expect(rows.filter((r) => sanitizeLocation(r.location) !== r.location).map((r) => r.date)).toEqual([]);
  });

  it("carries no emails or phone numbers", () => {
    expect(scanArchiveForPii(rows)).toEqual([]);
  });

  it("matches the public handoff copy", () => {
    expect(handoff).toEqual(history);
  });
});
