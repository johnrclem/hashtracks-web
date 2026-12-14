import { describe, it, expect, vi, beforeEach } from "vitest";
import { linkSameTitleConsecutiveClusters } from "./same-title-cluster";
import { releaseBrokenSeries, releaseLinkedSeries } from "./series-release";

interface Row {
  id: string;
  kennelId: string;
  title: string;
  date: Date;
  endDate: Date | null;
  status: "CONFIRMED" | "TENTATIVE" | "CANCELLED";
  isSeriesParent: boolean;
  parentEventId: string | null;
}
interface Raw {
  eventId: string;
  sourceId: string;
  rawData: Record<string, unknown>;
  trust: number;
  scrapedAt: number;
}

const day = (iso: string) => new Date(`${iso}T12:00:00Z`);

/** Two linked days `days` ahead of today, so the same-title linker's window covers them. */
const ahead = (days: number) => {
  const d = new Date();
  d.setUTCHours(12, 0, 0, 0);
  return new Date(d.getTime() + days * 86_400_000);
};

let rows: Map<string, Row>;
let raws: Raw[];
let writes: string[];

const row = (id: string, over: Partial<Row> = {}): Row => {
  const r: Row = {
    id, kennelId: "k1", title: "MoA2H3 Ugly Sweater Run", date: day("2026-12-12"), endDate: null,
    status: "CONFIRMED", isSeriesParent: false, parentEventId: null, ...over,
  };
  rows.set(id, r);
  return r;
};
/** One source per trust level, so `trust` also names the source. */
const raw = (eventId: string, rawData: Record<string, unknown>, trust = 7, scrapedAt = 1) =>
  raws.push({ eventId, sourceId: `src_${trust}`, rawData, trust, scrapedAt });

/** What the Hareline lists: DISPLAY_EVENT_WHERE's status and parentEventId predicates. */
const listed = () =>
  [...rows.values()].filter((r) => r.status !== "CANCELLED" && r.parentEventId === null).map((r) => r.id);

type Where = { id?: string | { in: string[] }; parentEventId?: string; status?: string };
const matching = ({ id, parentEventId, status }: Where) => {
  if (parentEventId) return [...rows.values()].filter((r) => r.parentEventId === parentEventId);
  return (typeof id === "string" ? [id] : id!.in)
    .map((i) => rows.get(i)!)
    .filter((r) => status === undefined || r.status === status);
};
const apply = (where: Where, data: Partial<Row>) => {
  const targets = matching(where);
  for (const r of targets) {
    writes.push(`${r.id}: ${Object.keys(data).join(", ")}`);
    Object.assign(r, data);
  }
  return { count: targets.length };
};

const findEvents = vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
  if (where.parentEventId) {
    return [...rows.values()]
      .filter((r) => r.parentEventId !== null)
      .map((r) => ({ ...r, parentEvent: { ...rows.get(r.parentEventId!)! } }));
  }
  // The same-title linker's query.
  return [...rows.values()].filter((r) => r.status !== "CANCELLED").map((r) => ({ ...r }));
});
const db = {
  // The linker reads kennel names; these rows' titles carry an event name anyway.
  kennel: { findMany: vi.fn(async () => []) },
  event: {
    findMany: findEvents,
    update: vi.fn(async ({ where, data }: { where: Where; data: Partial<Row> }) => apply(where, data)),
    updateMany: vi.fn(async ({ where, data }: { where: Where; data: Partial<Row> }) => apply(where, data)),
  },
  rawEvent: {
    findMany: vi.fn(async ({ where, orderBy }: { where: { eventId: { in: string[] } }; orderBy: unknown }) => {
      expect(orderBy).toEqual([{ source: { trustLevel: "desc" } }, { scrapedAt: "desc" }]);
      return raws
        .filter((r) => where.eventId.in.includes(r.eventId))
        .sort((a, b) => b.trust - a.trust || b.scrapedAt - a.scrapedAt);
    }),
  },
  $transaction: async (calls: Promise<unknown>[]) => Promise.all(calls),
} as never;

beforeEach(() => {
  rows = new Map();
  raws = [];
  writes = [];
  vi.clearAllMocks();
});

describe("releaseBrokenSeries", () => {
  it("lists a run moved to a later date once its old date is cancelled (MoA2H3 #1876)", async () => {
    // One scrape: merge adds the new date, the same-title linker pairs it with
    // the old one, then reconcile cancels the old one.
    row("old", { date: ahead(5) });
    row("new", { date: ahead(6) });
    await linkSameTitleConsecutiveClusters(db, new Set(["k1"]));
    expect(rows.get("new")!.parentEventId).toBe("old");
    rows.get("old")!.status = "CANCELLED";
    expect(listed()).toEqual([]);

    expect(await releaseBrokenSeries(db, { kennelId: "k1" })).toBe(1);

    expect(listed()).toEqual(["new"]);
    // A plain run again: if the source ever lists the old date once more it is
    // not shown as a weekend, and the linker can pair the two afresh.
    expect(rows.get("old")).toMatchObject({ isSeriesParent: false, endDate: null });
  });

  it("makes a run moved to an earlier date a one-day run again (Brew City)", async () => {
    row("new", { date: ahead(5) });
    row("old", { date: ahead(6) });
    await linkSameTitleConsecutiveClusters(db, new Set(["k1"]));
    expect(rows.get("new")).toMatchObject({ isSeriesParent: true, endDate: ahead(6) });
    rows.get("old")!.status = "CANCELLED";

    await releaseBrokenSeries(db, { kennelId: "k1" });

    expect(rows.get("new")).toMatchObject({ isSeriesParent: false, endDate: null, parentEventId: null });
    expect(rows.get("old")!.parentEventId).toBeNull();
  });

  it("lists every trail of a cancelled umbrella on its own, promoting none of them (SFH3 Dues)", async () => {
    row("umbrella", { status: "CANCELLED", isSeriesParent: true, date: day("2026-12-12"), endDate: day("2027-04-15") });
    raw("umbrella", { seriesId: "sfh3-event-142", seriesParent: true, endDate: "2027-04-15" });
    row("t1", { kennelId: "k2", date: day("2026-12-14"), parentEventId: "umbrella" });
    row("t2", { kennelId: "k3", date: day("2026-12-19"), parentEventId: "umbrella" });

    expect(await releaseBrokenSeries(db, { kennelId: "k1" })).toBe(1);

    expect(listed()).toEqual(["t1", "t2"]);
    expect(rows.get("t1")!.isSeriesParent).toBe(false);
    // The source states the umbrella's range, so it keeps it.
    expect(rows.get("umbrella")).toMatchObject({ isSeriesParent: false, endDate: day("2027-04-15") });
  });

  it("gives a released day the end date its own source states", async () => {
    row("p", { status: "CANCELLED", isSeriesParent: true, endDate: day("2026-12-19") });
    row("campout", { date: day("2026-12-18"), parentEventId: "p" });
    raw("campout", { endDate: "2026-12-21" }, 3, 9); // newer, but a less trusted source
    raw("campout", { endDate: "2026-12-20" }, 7, 2);
    raw("campout", { title: "no end date key" }, 9);
    row("cleared", { date: day("2026-12-19"), parentEventId: "p" });
    raw("cleared", { endDate: null }, 7, 2);
    raw("cleared", { endDate: "2026-12-20" }, 7, 1);

    await releaseBrokenSeries(db, { kennelId: "k1" });

    expect(rows.get("campout")!.endDate).toEqual(day("2026-12-20"));
    expect(rows.get("cleared")!.endDate).toBeNull();
  });

  it("goes by each source's latest raw: an event cut to one day is no longer an umbrella", async () => {
    row("day1", { date: day("2026-12-18"), isSeriesParent: true, endDate: day("2026-12-19") });
    raw("day1", { seriesId: "rego", seriesParent: true, endDate: "2026-12-19" }, 7, 1);
    raw("day1", { title: "Now one day" }, 7, 2);
    row("day2", { date: day("2026-12-19"), status: "CANCELLED", parentEventId: "day1" });

    await releaseBrokenSeries(db, { kennelId: "k1" });

    expect(rows.get("day1")).toMatchObject({ isSeriesParent: false, endDate: null });
  });

  it("leaves a series alone if its parent was restored after it was read", async () => {
    row("p", { status: "CANCELLED", isSeriesParent: true });
    row("d", { parentEventId: "p" });
    const { rawEvent } = db as unknown as { rawEvent: { findMany: ReturnType<typeof vi.fn> } };
    rawEvent.findMany.mockImplementationOnce(async () => {
      rows.get("p")!.status = "CONFIRMED";
      return [];
    });

    expect(await releaseBrokenSeries(db, { kennelId: "k1" })).toBe(0);
    expect(rows.get("d")!.parentEventId).toBe("p");
  });

  it.each([
    ["a live series with one cancelled day", "CONFIRMED", ["CANCELLED", "CONFIRMED"], {}],
    ["a fully cancelled series", "CANCELLED", ["CANCELLED", "CANCELLED"], {}],
    ["a live umbrella the source names, with no live day left", "CONFIRMED", ["CANCELLED"], { seriesId: "s", seriesParent: true }],
  ] as const)("leaves %s alone", async (_name, parentStatus, dayStatuses, parentRaw) => {
    row("p", { status: parentStatus, isSeriesParent: true, endDate: day("2026-12-14") });
    raw("p", parentRaw);
    dayStatuses.forEach((status, i) => row(`d${i}`, { status, parentEventId: "p" }));

    expect(await releaseBrokenSeries(db, { kennelId: "k1" })).toBe(0);
    expect(writes).toEqual([]);
  });

  it("reads only the series the caller asked for, and no raws when none is broken", async () => {
    await releaseBrokenSeries(db, { kennelId: "k1" });
    expect(findEvents.mock.calls[0][0].where).toEqual({ parentEventId: { not: null }, parentEvent: { kennelId: "k1" } });
    expect((db as unknown as { rawEvent: { findMany: ReturnType<typeof vi.fn> } }).rawEvent.findMany).not.toHaveBeenCalled();
  });

  it("unlinks the days last, so a release that fails part-way is finished by the next one", async () => {
    row("p", { status: "CANCELLED", isSeriesParent: true });
    row("d", { date: day("2026-12-18"), parentEventId: "p" });
    raw("d", { endDate: "2026-12-20" });
    await releaseBrokenSeries(db, { kennelId: "k1" });
    expect(writes).toEqual(["p: isSeriesParent, endDate", "d: endDate", "d: parentEventId"]);
  });
});

describe("releaseLinkedSeries", () => {
  beforeEach(() => {
    rows = new Map();
    raws = [];
    writes = [];
  });

  it("unlinks a live weekend the linker made", async () => {
    row("p", { isSeriesParent: true, endDate: day("2026-12-13") });
    row("c", { parentEventId: "p", date: day("2026-12-13") });
    expect(await releaseLinkedSeries(db as never, "p")).toBe(true);
    expect(rows.get("p")).toMatchObject({ isSeriesParent: false, endDate: null });
    expect(listed()).toEqual(["p", "c"]);
  });

  it("leaves a series a source states", async () => {
    row("p", { isSeriesParent: true });
    row("c", { parentEventId: "p" });
    raw("c", { seriesId: "s1" });
    expect(await releaseLinkedSeries(db as never, "p")).toBe(false);
    expect(writes).toEqual([]);
  });
});
