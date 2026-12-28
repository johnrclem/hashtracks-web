import { diffSnapshots, formatReport, pairEvents, spread, type FieldValue, type Snapshot, type SnapshotEvent } from "./replay-diff";
import { inTurn, localCopyUrl, rowForMerge } from "./replay-rows";

function event(rows: string[], fields: Record<string, FieldValue> = {}, type = "GOOGLE_CALENDAR"): SnapshotEvent {
  return { rows, type, sources: ["Some calendar"], fields: { kennel: "nych3", date: "2026-12-05", ...fields } };
}

function snapshot(events: SnapshotEvent[], totals: Snapshot["meta"]["totals"] = {}): Snapshot {
  return { meta: { commit: "abc1234", input: "same", scope: "every source", asOf: "2026-12-28", totals }, events };
}

describe("pairEvents", () => {
  it("pairs by shared rows, even when the event moved to another day", () => {
    const [a, b] = [event(["r1", "r2"]), event(["r1", "r2"], { date: "2026-12-06" })];
    expect(pairEvents([a], [b]).get(a)).toBe(b);
  });

  it("gives a split event the half with most of its rows, and leaves the other as added", () => {
    const whole = event(["r1", "r2", "r3"]);
    const [small, large] = [event(["r1"]), event(["r2", "r3"])];
    const diff = diffSnapshots(snapshot([whole]), snapshot([small, large]));
    expect(pairEvents([whole], [small, large]).get(whole)).toBe(large);
    expect(diff.byType.get("GOOGLE_CALENDAR")).toMatchObject({ added: [small], removed: [], changed: 1 });
  });

  it("doesn't pair events that share no row", () => {
    const diff = diffSnapshots(snapshot([event(["r1"])]), snapshot([event(["r2"])]));
    const calendar = diff.byType.get("GOOGLE_CALENDAR");
    expect([calendar?.added.length, calendar?.removed.length]).toEqual([1, 1]);
  });
});

describe("diffSnapshots", () => {
  it("finds nothing between two equal snapshots", () => {
    const [a, b] = [snapshot([event(["r1"], { coHosts: ["x", "y"] })]), snapshot([event(["r1"], { coHosts: ["x", "y"] })])];
    const diff = diffSnapshots(a, b);
    expect(diff.identical).toBe(true);
    expect(formatReport(a, b, diff, 3)).toContain("No differences in 1 events.");
  });

  it("reports a source type that changed, and scrubs a phone number after a line break", () => {
    const before = snapshot([event(["r1"], { description: "Call\n212-555-0123" })]);
    const after = snapshot([{ ...event(["r1"], { description: "Call" }), type: "MEETUP" }]);
    const diff = diffSnapshots(before, after);
    expect(diff.identical).toBe(false);
    const report = formatReport(before, after, diff, 3);
    expect(report).toContain("| source type | 1 |");
    expect(report).not.toContain("0123");
  });

  it("counts filled, cleared and changed values per field", () => {
    const before = snapshot([event(["r1"], { cost: "$5" }), event(["r2"]), event(["r3"], { cost: "$5" })]);
    const after = snapshot([event(["r1"]), event(["r2"], { cost: "$6" }), event(["r3"], { cost: "$7" })]);
    const report = formatReport(before, after, diffSnapshots(before, after), 3);
    expect(report).toContain("| GOOGLE_CALENDAR | 3 | 3 | 0 | 0 | 3 |");
    expect(report).toContain("| cost | 3 | 1 | 1 | 1 |");
  });

  it("reports a stored row that moved to another event, though no field shows it", () => {
    const [a, b] = [{ date: "2026-12-05" }, { date: "2026-12-06" }];
    const before = snapshot([event(["r1", "r2"], a), event(["r3"], b)]);
    const after = snapshot([event(["r1"], a), event(["r2", "r3"], b)]);
    const diff = diffSnapshots(before, after);
    expect(diff.identical).toBe(false);
    expect([...(diff.byType.get("GOOGLE_CALENDAR")?.fields.keys() ?? [])]).toEqual(["stored rows"]);
  });

  it("reports a merge total that differs although no event does", () => {
    const before = snapshot([event(["r1"])], { MEETUP: { errors: 0 } });
    const after = snapshot([event(["r1"])], { MEETUP: { errors: 2 } });
    const diff = diffSnapshots(before, after);
    expect(diff.identical).toBe(false);
    expect(diff.totals).toEqual(["MEETUP errors: 0 → 2"]);
    // Rows that fail both times are no difference, but nobody should take them for tested.
    const same = formatReport(after, after, diffSnapshots(after, after), 3);
    expect(same).toContain("No differences");
    expect(same).toContain("Rows merge failed on, so not compared: 2 before, 2 after.");
  });

  it("scrubs samples and shows the part that differs", () => {
    const filler = "On on. ".repeat(60);
    const before = snapshot([event(["r1"], { description: `${filler}mail someone@example.com` })]);
    const after = snapshot([event(["r1"], { description: `${filler}mail nobody` })]);
    const report = formatReport(before, after, diffSnapshots(before, after), 3);
    expect(report).not.toContain("someone@example.com");
    expect(report).toContain("mail nobody");
  });
});

it("spread takes evenly from the whole list", () => {
  expect(spread([1, 2, 3, 4, 5, 6, 7, 8, 9], 3)).toEqual([1, 4, 7]);
  expect(spread([1, 2], 3)).toEqual([1, 2]);
});

describe("rowForMerge", () => {
  it("turns the old single kennelTag into a list, and leaves the stored row alone", () => {
    const stored = { date: "2026-01-03", kennelTag: "nych3" };
    expect(rowForMerge(stored)).toEqual({ date: "2026-01-03", kennelTags: ["nych3"] });
    expect(stored).toEqual({ date: "2026-01-03", kennelTag: "nych3" });
  });

  it("unwraps the text of an early iCal row", () => {
    const stored = { date: "2026-01-03", kennelTags: ["sfh3"], sourceUrl: { params: { VALUE: "URI" }, val: "https://a.example" } };
    expect(rowForMerge(stored as never).sourceUrl).toBe("https://a.example");
  });
});

describe("inTurn", () => {
  it("never runs two items with a common key at once, and keeps their order", async () => {
    const items = [
      { name: "a", keys: ["x"] },
      { name: "b", keys: ["x", "y"] },
      { name: "c", keys: ["y"] },
      { name: "d", keys: ["z"] },
    ];
    const log: string[] = [];
    const wait: Record<string, number> = { a: 15, b: 5, c: 1, d: 1 };
    await inTurn(items, (i) => i.keys, 4, async ({ name }) => {
      log.push(`${name}+`);
      await new Promise((resolve) => setTimeout(resolve, wait[name]));
      log.push(`${name}-`);
    });
    const at = (entry: string) => log.indexOf(entry);
    expect(at("a-")).toBeLessThan(at("b+"));
    expect(at("b-")).toBeLessThan(at("c+"));
    expect(at("d+")).toBeLessThan(at("a-"));
  });

  it("fails when an item fails", async () => {
    await expect(inTurn([1, 2], () => ["x"], 2, () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
  });
});

describe("localCopyUrl", () => {
  it("accepts a database on this machine", () => {
    expect(localCopyUrl("postgresql://me@localhost:5432/copy").pathname).toBe("/copy");
  });

  it.each([
    undefined,
    "postgresql://u:p@trolley.proxy.rlwy.net:18763/railway",
    "postgresql://me@localhost:5432/copy?host=trolley.proxy.rlwy.net",
    "postgresql://me@localhost:5432/copy?%68ost=trolley.proxy.rlwy.net",
  ])("refuses %s", (url) => {
    expect(() => localCopyUrl(url)).toThrow();
  });
});
