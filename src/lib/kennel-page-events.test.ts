import { beforeEach, describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: { event: { findMany: vi.fn() } } }));

import { prisma } from "@/lib/db";
import {
  buildKennelPageEventIndex,
  countKennelPageEvents,
  getKennelPageCards,
  getKennelPageEventIndex,
  getKennelPageEvents,
  getKennelPageTab,
  KENNEL_PAGE_EVENTS_PAGE_SIZE,
  kennelPageEventWhere,
  latestRunNumber,
  type KennelPageIndexRow,
} from "./kennel-page-events";
import { HIDE_STOPPED_SCHEDULE_RUNS } from "./event-filters";

describe("kennelPageEventWhere", () => {
  it("is the page's filter: hosted or co-hosted, canonical, not cancelled or manual, stop-aware", () => {
    expect(kennelPageEventWhere("k1")).toEqual({
      eventKennels: { some: { kennelId: "k1" } },
      status: { not: "CANCELLED" },
      isManualEntry: { not: true },
      isCanonical: true,
      ...HIDE_STOPPED_SCHEDULE_RUNS,
    });
  });

  it("drops only the stopped-kennel clause when asked (backfill verification V1)", () => {
    const where = kennelPageEventWhere("k1", { ignoreStop: true });
    expect(where).not.toHaveProperty("NOT");
    expect(where.isCanonical).toBe(true);
  });
});

describe("countKennelPageEvents", () => {
  it("counts unique dates, so two runs on one date count once", () => {
    const d = (iso: string) => ({ date: new Date(`${iso}T12:00:00Z`) });
    expect(countKennelPageEvents([d("2014-10-04"), d("2014-10-04"), d("2014-10-11")])).toBe(2);
  });
});

const noon = (iso: string) => new Date(`${iso}T12:00:00Z`);
const row = (id: string, iso: string, extra: Partial<KennelPageIndexRow> = {}): KennelPageIndexRow => ({
  id,
  kennelId: "k1",
  date: noon(iso),
  endDate: null,
  parentEventId: null,
  runNumber: null,
  isScheduleOnly: false,
  latitude: null,
  longitude: null,
  ...extra,
});

describe("latestRunNumber", () => {
  const past = (...rows: Partial<KennelPageIndexRow>[]) => ({ past: rows.map((over, i) => row(`e${i}`, "2026-11-01", over)) });

  it("leaves out the host's number on a co-hosted run (#4138)", () => {
    // DCFMH3 numbers none of its runs; White House H3's #2229 is on its page as a co-host.
    expect(latestRunNumber(past({ kennelId: "wh4", runNumber: 2229 }, {}), "k1")).toBeNull();
    expect(latestRunNumber(past({ kennelId: "host", runNumber: 247 }, { runNumber: 74 }), "k1")).toBe(74);
  });

  it("takes the highest recent number, so a side series can't stand in for the main one (#2184)", () => {
    expect(latestRunNumber(past({ runNumber: 46 }, { runNumber: 802 }), "k1")).toBe(802);
  });

  it("looks at the kennel's own last 12 runs", () => {
    const quiet = Array.from({ length: 12 }, () => ({}));
    expect(latestRunNumber(past(...quiet, { runNumber: 9 }), "k1")).toBeNull();
    expect(latestRunNumber(past(...quiet.map(() => ({ kennelId: "host" })), { runNumber: 9 }), "k1")).toBe(9);
  });
});

describe("buildKennelPageEventIndex", () => {
  const today = noon("2026-12-02").getTime();

  it("splits on the day an event ends: soonest first upcoming, most recent first past", () => {
    const index = buildKennelPageEventIndex(
      [
        row("old", "2026-11-01"),
        row("weekend", "2026-11-30", { endDate: noon("2026-12-02") }),
        row("last", "2026-12-01"),
        row("today", "2026-12-02"),
        row("next", "2026-12-09"),
      ],
      today,
    );
    expect(index.upcoming.map((r) => r.id)).toEqual(["weekend", "today", "next"]);
    expect(index.past.map((r) => r.id)).toEqual(["last", "old"]);
  });

  it("lists a series child only when its parent isn't on the page, but counts and maps every event", () => {
    const index = buildKennelPageEventIndex(
      [
        row("umbrella", "2026-11-20", { endDate: noon("2026-11-22"), latitude: 40.7, longitude: -74 }),
        row("sat", "2026-11-21", { parentEventId: "umbrella", latitude: 40.8, longitude: -73.9 }),
        row("orphan", "2026-11-25", { parentEventId: "elsewhere" }),
      ],
      today,
    );
    expect(index.past.map((r) => r.id)).toEqual(["orphan", "umbrella"]);
    expect(index.totalEvents).toBe(3);
    expect(index.oldestEventDate).toEqual(noon("2026-11-20"));
    expect(index.trailLocations).toEqual([
      { lat: 40.7, lng: -74 },
      { lat: 40.8, lng: -73.9 },
    ]);
  });

  it("counts total events the way countKennelPageEvents does (unique dates)", () => {
    const rows = [row("a", "2026-10-04"), row("b", "2026-10-04"), row("c", "2026-10-11")];
    expect(buildKennelPageEventIndex(rows, today).totalEvents).toBe(countKennelPageEvents(rows));
  });

  it("is empty for a kennel with no events", () => {
    expect(buildKennelPageEventIndex([], today)).toEqual({
      upcoming: [],
      past: [],
      totalEvents: 0,
      oldestEventDate: null,
      trailLocations: [],
    });
  });
});

describe("getKennelPageEventIndex", () => {
  it("reads the same events as getKennelPageEvents, so the page and the backfill count can't drift", async () => {
    const findMany = vi.mocked(prisma.event.findMany);
    findMany.mockResolvedValue([] as never);
    const today = noon("2026-12-02").getTime();
    vi.useFakeTimers({ now: today });
    try {
      await getKennelPageEventIndex("k1", today);
      await getKennelPageEvents("k1");
    } finally {
      vi.useRealTimers();
    }
    const [indexArgs, pageArgs] = findMany.mock.calls.map(([args]) => args);
    expect(indexArgs?.where).toEqual(pageArgs?.where);
  });
});

describe("getKennelPageCards", () => {
  const kennel = { id: "k1", shortName: "NYCH3", fullName: "NYC H3", slug: "nych3", region: "New York City, NY", country: "US" };

  it("returns cards in the order asked, with co-hosts and series children serialized", async () => {
    const card = (id: string, iso: string) => ({
      id,
      date: noon(iso),
      endDate: null,
      dateUtc: null,
      timezone: null,
      kennelId: "k1",
      runNumber: null,
      title: id,
      eventLabel: null,
      haresText: null,
      startTime: null,
      endTime: null,
      locationName: null,
      locationCity: null,
      status: "CONFIRMED",
      trailLengthText: null,
      trailLengthMinMiles: null,
      trailLengthMaxMiles: null,
      difficulty: null,
      trailType: null,
      dogFriendly: null,
      cost: null,
      isScheduleOnly: false,
      isSeriesParent: false,
      parentEventId: null,
      kennel,
      eventKennels: [] as { kennel: typeof kennel }[],
      jointRuns: [] as unknown[],
      childEvents: [] as { id: string; date: Date }[],
    });
    const b = { ...card("b", "2026-11-21"), eventKennels: [{ kennel: { ...kennel, id: "k2", shortName: "BRH3" } }] };
    const a = { ...card("a", "2026-11-20"), childEvents: [{ id: "c", date: noon("2026-11-20") }], jointRuns: [{ jointEvent: { id: "j1", date: noon("2026-11-20"), runNumber: 7, startTime: null, kennel: { shortName: "IH3" } } }] };
    vi.mocked(prisma.event.findMany).mockResolvedValue([a, b] as never);

    const cards = await getKennelPageCards(["b", "a", "missing"]);
    expect(cards.map((c) => c.id)).toEqual(["b", "a"]);
    expect(cards[0].coHosts?.map((k) => k.shortName)).toEqual(["BRH3"]);
    expect(cards[1].date).toBe("2026-11-20T12:00:00.000Z");
    expect(cards[1].childEvents?.[0].date).toBe("2026-11-20T12:00:00.000Z");
    expect(cards.map((c) => c.jointRuns)).toEqual([undefined, [{ eventId: "j1", kennelName: "IH3", runNumber: 7, startTime: null }]]);
    expect(cards[0]).not.toHaveProperty("eventKennels");
  });

  it("makes no query for no ids", async () => {
    vi.mocked(prisma.event.findMany).mockClear();
    expect(await getKennelPageCards([])).toEqual([]);
    expect(prisma.event.findMany).not.toHaveBeenCalled();
  });
});

describe("getKennelPageTab", () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => row(`e${i}`, "2026-11-01"));
  const index = buildKennelPageEventIndex([], 0);
  const findMany = vi.mocked(prisma.event.findMany);
  const askedIds = () => (findMany.mock.calls.at(-1)?.[0]?.where?.id as { in: string[] }).in;

  beforeEach(() => {
    findMany.mockReset();
    findMany.mockResolvedValue([] as never);
  });

  it("serves the first page, then the page after the client's last card", async () => {
    const past = ids(KENNEL_PAGE_EVENTS_PAGE_SIZE + 5);
    const first = await getKennelPageTab({ ...index, past }, "past");
    expect(askedIds()).toEqual(past.slice(0, KENNEL_PAGE_EVENTS_PAGE_SIZE).map((e) => e.id));
    expect(first).toMatchObject({ total: past.length, hasMore: true });

    const lastSeen = past[KENNEL_PAGE_EVENTS_PAGE_SIZE - 1];
    const next = await getKennelPageTab({ ...index, past }, "past", lastSeen);
    expect(askedIds()).toEqual(past.slice(KENNEL_PAGE_EVENTS_PAGE_SIZE).map((e) => e.id));
    expect(next.hasMore).toBe(false);
  });

  it("resumes after a cursor card that has left the tab, by its date and id", async () => {
    const upcoming = [row("a", "2026-12-05"), row("c", "2026-12-05"), row("d", "2026-12-12")];
    // "b" (Dec 5) was cancelled after the client loaded it: the page starts at "c".
    await getKennelPageTab({ ...index, upcoming }, "upcoming", { id: "b", date: noon("2026-12-05") });
    expect(askedIds()).toEqual(["c", "d"]);

    // Past runs newest first: after a vanished Nov 20 card come the older ones.
    const past = [row("p3", "2026-11-27"), row("p1", "2026-11-13"), row("p0", "2026-11-06")];
    const tab = await getKennelPageTab({ ...index, past }, "past", { id: "gone", date: noon("2026-11-20") });
    expect(askedIds()).toEqual(["p1", "p0"]);
    expect(tab).toMatchObject({ total: 3, hasMore: false });
  });

  it("ends the list when nothing sorts after the cursor", async () => {
    const tab = await getKennelPageTab({ ...index, past: ids(3) }, "past", { id: "gone", date: noon("2026-10-01") });
    expect(tab).toEqual({ events: [], total: 3, hasMore: false });
    expect(findMany).not.toHaveBeenCalled();
  });
});
