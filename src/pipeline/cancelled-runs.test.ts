import { describe, it, expect } from "vitest";
import { findCancelledRuns, type ResolvedCancelledRun, type StoredRun } from "./cancelled-runs";

const page = (run: number) => `https://example.org/runs/${run}`;

function stored(id: string, overrides: Partial<StoredRun> = {}): StoredRun {
  return {
    id, kennelId: "k1", date: new Date("2026-11-14T12:00:00Z"),
    sourceUrl: null, startTime: null, title: null, runNumber: null, ...overrides,
  };
}

function cancelled(overrides: Partial<ResolvedCancelledRun> = {}): ResolvedCancelledRun {
  return { date: "2026-11-14", kennelTags: ["K1"], kennelId: "k1", ...overrides };
}

const find = (run: ResolvedCancelledRun, ...events: StoredRun[]) => [...findCancelledRuns([run], events)];

describe("findCancelledRuns", () => {
  it("finds the run by its own page, whatever else changed", () => {
    const event = stored("a", { sourceUrl: page(10), startTime: "14:00", title: "Santa Run" });
    const run = cancelled({ sourceUrl: page(10), startTime: "15:00", title: "CANCELLED Santa Run" });
    expect(find(run, event)).toEqual(["a"]);
  });

  it("finds it by its page under another kennel (a retitled entry can lose its kennel pattern)", () => {
    const event = stored("a", { sourceUrl: page(10), kennelId: "k2" });
    expect(find(cancelled({ sourceUrl: page(10) }), event)).toEqual(["a"]);
    expect(find(cancelled({ sourceUrl: page(10), kennelId: null }), event)).toEqual(["a"]);
  });

  it("takes only the cancelled one of two runs that day", () => {
    const morning = stored("am", { sourceUrl: page(10), startTime: "10:00", runNumber: 10 });
    const evening = stored("pm", { sourceUrl: page(11), startTime: "18:00", runNumber: 11 });
    for (const identity of [{ sourceUrl: page(11) }, { runNumber: 11 }, { startTime: "18:00" }]) {
      expect(find(cancelled(identity), morning, evening)).toEqual(["pm"]);
    }
  });

  it("leaves the day's other run alone once the cancelled one is gone", () => {
    const other = stored("b", { sourceUrl: page(11), startTime: "14:00", runNumber: 11, title: "Weekly Run" });
    const same = { startTime: "14:00", title: "Weekly Run" };
    expect(find(cancelled({ ...same, sourceUrl: page(10) }), other)).toEqual([]);
    expect(find(cancelled({ ...same, runNumber: 10 }), other)).toEqual([]);
    expect(find(cancelled({ title: "Weekly Run", startTime: "10:00" }), other)).toEqual([]);
  });

  it("falls back to run number, start time, then title", () => {
    const event = stored("a", { startTime: "14:00", title: "Santa Run", runNumber: 10, sourceUrl: page(10) });
    expect(find(cancelled({ runNumber: 10, startTime: "15:00" }), event)).toEqual(["a"]);
    expect(find(cancelled({ startTime: "14:00" }), event)).toEqual(["a"]);
    expect(find(cancelled({ title: "Santa Run" }), event)).toEqual(["a"]);
  });

  it("goes by the run number when the stored page came from another source", () => {
    const event = stored("a", { sourceUrl: page(99), runNumber: 10 });
    expect(find(cancelled({ sourceUrl: page(10), runNumber: 10 }), event)).toEqual(["a"]);
  });

  it("uses the title to tell two runs at one time apart", () => {
    const a = stored("a", { startTime: "14:00", title: "Trail A" });
    const b = stored("b", { startTime: "14:00", title: "Trail B" });
    expect(find(cancelled({ startTime: "14:00", title: "Trail B" }), a, b)).toEqual(["b"]);
  });

  it("finds nothing when it can't tell which run is meant", () => {
    const twins = [stored("a", { startTime: "14:00" }), stored("b", { startTime: "14:00" })];
    expect(find(cancelled({ startTime: "14:00" }), ...twins)).toEqual([]);
    const shared = twins.map((e) => ({ ...e, sourceUrl: page(1) }));
    expect(find(cancelled({ startTime: "14:00", sourceUrl: page(1) }), ...shared)).toEqual([]);
  });

  it("never goes by the date alone", () => {
    expect(find(cancelled(), stored("a", { startTime: "14:00" }))).toEqual([]);
    expect(find(cancelled({ startTime: null, title: undefined }), stored("a"))).toEqual([]);
  });

  it("ignores another date or another kennel", () => {
    const run = cancelled({ startTime: "14:00", runNumber: 10 });
    const match = { startTime: "14:00", runNumber: 10 };
    expect(find(run, stored("a", { ...match, date: new Date("2026-11-21T12:00:00Z") }))).toEqual([]);
    expect(find(run, stored("a", { ...match, kennelId: "k2" }))).toEqual([]);
    expect(find(cancelled({ sourceUrl: page(10) }), stored("a", {
      sourceUrl: page(10), date: new Date("2026-11-21T12:00:00Z"),
    }))).toEqual([]);
  });
});
