import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/db", () => ({
  prisma: {
    event: { findMany: vi.fn(), findFirst: vi.fn() },
    kennel: { findMany: vi.fn() },
  },
}));

// `unstable_cache` is opaque under test — pass through so our findMany mock
// observes every call. Same pattern as other action tests (admin/events,
// admin/kennels).
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

import { prisma } from "@/lib/db";
import { loadEventsForMonth, loadEventsForTimeMode, loadHarelineKennels, loadMorePastEvents, getEventDetail } from "./actions";
import { PAST_EVENTS_LIMIT } from "./constants";

/** The kennel OR-match lives in the second AND clause (the first is the end-date bound, #2452). */
function kennelOr(where: Record<string, unknown>): unknown {
  return (where.AND as Array<Record<string, unknown>>)[1]?.OR;
}

const mockFindMany = vi.mocked(prisma.event.findMany);
const mockFindFirst = vi.mocked(prisma.event.findFirst);
const mockFindKennels = vi.mocked(prisma.kennel.findMany);

/** Regions that have a kennel in the database. */
const REGIONS = ["Boston, MA", "Chicago, IL", "London", "New York City, NY", "Rochester, NY"];

// Fixed clock so cache-key assertions are deterministic across runs.
// 2026-05-26T12:00:00Z → todayDateStr is "2026-05-26".
const NOW_MS = Date.UTC(2026, 4, 26, 12, 0, 0);

beforeEach(() => {
  vi.clearAllMocks();
  mockFindMany.mockResolvedValue([] as never);
  mockFindKennels.mockResolvedValue(REGIONS.map((region) => ({ id: region, shortName: region, fullName: region, region })) as never);
});

describe("loadEventsForTimeMode kennel-scoping (#1560 PR F)", () => {
  it("unfiltered upcoming query keeps `parentEventId: null` (children stay hidden in global list)", async () => {
    await loadEventsForTimeMode("upcoming", NOW_MS);

    expect(mockFindMany).toHaveBeenCalledTimes(1);
    const where = mockFindMany.mock.calls[0][0]?.where as Record<string, unknown>;
    expect(where).toHaveProperty("parentEventId", null);
    expect(where).not.toHaveProperty("OR");
  });

  it("kennel-scoped query drops `parentEventId: null` and adds kennel OR-match", async () => {
    await loadEventsForTimeMode("upcoming", NOW_MS, { kennelIds: ["ggfm"] });

    expect(mockFindMany).toHaveBeenCalledTimes(1);
    const where = mockFindMany.mock.calls[0][0]?.where as Record<string, unknown>;

    // No parentEventId filter — series children whose primary kennel
    // matches must be visible (GGFM Friday Strawberry Moon case).
    expect(where).not.toHaveProperty("parentEventId");

    // OR clause matches both root kennel and EventKennel co-host rows.
    expect(kennelOr(where)).toEqual([
      { kennelId: { in: ["ggfm"] } },
      { eventKennels: { some: { kennelId: { in: ["ggfm"] } } } },
    ]);

    // Other visibility predicates still applied.
    expect(where).toMatchObject({
      status: { not: "CANCELLED" },
      isManualEntry: { not: true },
      isCanonical: true,
      kennel: { isHidden: false },
    });
  });

  it("past mode + kennel filter applies the same drop + OR shape with descending order", async () => {
    await loadEventsForTimeMode("past", NOW_MS, { kennelIds: ["nych3"] });

    const call = mockFindMany.mock.calls[0][0];
    const where = call?.where as Record<string, unknown>;

    expect(where).not.toHaveProperty("parentEventId");
    expect(kennelOr(where)).toEqual([
      { kennelId: { in: ["nych3"] } },
      { eventKennels: { some: { kennelId: { in: ["nych3"] } } } },
    ]);
    // Past mode carries a deterministic `id desc` tiebreak so cursor
    // back-pagination (`loadMorePastEvents`) has a well-defined boundary.
    expect(call?.orderBy).toEqual([{ date: "desc" }, { id: "desc" }]);
  });

  it("hits the same cache entry regardless of kennelIds order ([a,b] === [b,a])", async () => {
    // Cache key is built from a sorted-joined string. With unstable_cache
    // stubbed to identity in this suite, we can't observe Next's cache hits
    // directly — but we *can* assert that the underlying findMany sees the
    // same `kennelId: { in: [...] }` shape regardless of caller order, which
    // is the property the sorted key actually protects.
    await loadEventsForTimeMode("upcoming", NOW_MS, { kennelIds: ["b", "a"] });
    await loadEventsForTimeMode("upcoming", NOW_MS, { kennelIds: ["a", "b"] });

    const first = mockFindMany.mock.calls[0][0]?.where as Record<string, unknown>;
    const second = mockFindMany.mock.calls[1][0]?.where as Record<string, unknown>;
    // Both calls produce identical `OR` clauses — i.e. caller order is
    // normalized before it reaches Prisma.
    expect(kennelOr(first)).toEqual(kennelOr(second));
  });

  it("empty kennelIds array falls back to the unfiltered code path", async () => {
    await loadEventsForTimeMode("upcoming", NOW_MS, { kennelIds: [] });

    const where = mockFindMany.mock.calls[0][0]?.where as Record<string, unknown>;
    // Empty array means "no filter", so parentEventId:null exclusion stays.
    expect(where).toHaveProperty("parentEventId", null);
    expect(where).not.toHaveProperty("OR");
  });

  it("normalizes kennelIds: trims whitespace, drops empties, dedupes", async () => {
    // Same logical filter as ["a", "b"] — verify normalization collapses to
    // the canonical Prisma `IN` shape regardless of caller noise.
    await loadEventsForTimeMode("upcoming", NOW_MS, { kennelIds: [" a ", "b", "", "a", "b  "] });

    const where = mockFindMany.mock.calls[0][0]?.where as Record<string, unknown>;
    expect(kennelOr(where)).toEqual([
      { kennelId: { in: ["a", "b"] } },
      { eventKennels: { some: { kennelId: { in: ["a", "b"] } } } },
    ]);
  });

  it("caps kennelIds at MAX_KENNEL_FILTER_IDS to bound cache cardinality + IN size", async () => {
    // 60 distinct IDs in → capped at 50 in the query.
    const sixty = Array.from({ length: 60 }, (_, i) => `k${i.toString().padStart(2, "0")}`);
    await loadEventsForTimeMode("upcoming", NOW_MS, { kennelIds: sixty });

    const where = mockFindMany.mock.calls[0][0]?.where as Record<string, unknown>;
    const orClause = kennelOr(where) as Array<{ kennelId?: { in: string[] } }>;
    expect(orClause[0].kennelId!.in).toHaveLength(50);
  });

  it("drops children from top-level when their parent is also in the result (avoids double-render)", async () => {
    // NYCH3 5-Boro case: parent + Sat/Sun children all hosted by NYCH3.
    // Both surface from the query when kennel-filtered, but children must
    // not render at the top level when their parent IS in the result —
    // they already appear in the parent's expanded timeline.
    const minimalEvent = (id: string, parentId: string | null, isSeriesParent: boolean) => ({
      id,
      date: new Date("2026-06-26T12:00:00Z"),
      dateUtc: new Date("2026-06-26T22:00:00Z"),
      timezone: "America/New_York",
      kennelId: "nych3",
      runNumber: null,
      title: id,
      haresText: null,
      startTime: null,
      locationName: null,
      locationCity: null,
      status: "SCHEDULED",
      latitude: null,
      longitude: null,
      trailLengthText: null,
      trailLengthMinMiles: null,
      trailLengthMaxMiles: null,
      difficulty: null,
      trailType: null,
      dogFriendly: null,
      prelube: null,
      cost: null,
      isSeriesParent,
      parentEventId: parentId,
      endDate: null,
      childEvents: [],
      kennel: { id: "nych3", shortName: "NYCH3", fullName: "NYC", slug: "nych3", region: "NY", country: "USA" },
      eventKennels: [],
    });
    mockFindMany.mockResolvedValueOnce([
      { ...minimalEvent("umbrella", null, true), cost: "$7" },
      minimalEvent("sat-child", "umbrella", false),
      minimalEvent("sun-child", "umbrella", false),
      // Child whose parent is NOT in result (GGFM Friday case viewed from
      // GGFM's kennel filter). Must NOT be dropped.
      minimalEvent("ggfm-child", "external-parent", false),
    ] as never);

    const { events: result } = await loadEventsForTimeMode("upcoming", NOW_MS, { kennelIds: ["nych3"] });

    const ids = result.map((e) => e.id);
    expect(ids).toContain("umbrella");
    expect(ids).toContain("ggfm-child"); // parent NOT in result → kept
    expect(ids).not.toContain("sat-child"); // parent IS in result → dropped
    expect(ids).not.toContain("sun-child"); // parent IS in result → dropped
    expect(result.find((e) => e.id === "umbrella")?.cost).toBe("$7"); // cost flows through slim payload
  });
});

describe("loadEventsForTimeMode first-page hasMore (raw page fullness)", () => {
  const minimalRow = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    date: new Date("2026-05-20T12:00:00Z"),
    dateUtc: new Date("2026-05-20T22:00:00Z"),
    timezone: "America/New_York",
    kennelId: "sdh3",
    runNumber: null,
    title: id,
    eventLabel: null,
    haresText: null,
    startTime: null,
    endTime: null,
    locationName: null,
    locationCity: null,
    status: "CONFIRMED",
    latitude: null,
    longitude: null,
    trailLengthText: null,
    trailLengthMinMiles: null,
    trailLengthMaxMiles: null,
    difficulty: null,
    trailType: null,
    dogFriendly: null,
    prelube: null,
    cost: null,
    isSeriesParent: false,
    parentEventId: null,
    endDate: null,
    childEvents: [],
    kennel: { id: "sdh3", shortName: "SDH3", fullName: "San Diego", slug: "sdh3", region: "CA", country: "USA" },
    eventKennels: [],
    ...overrides,
  });

  it("hasMore=true when the past page is full, even when dedup trims the returned length", async () => {
    // A full raw past page where a parent + its child collapse to one.
    const rows = [
      minimalRow("umbrella", { isSeriesParent: true }),
      minimalRow("child", { parentEventId: "umbrella" }),
      ...Array.from({ length: PAST_EVENTS_LIMIT - 2 }, (_, i) => minimalRow(`s${i}`)),
    ];
    expect(rows).toHaveLength(PAST_EVENTS_LIMIT);
    mockFindMany.mockResolvedValueOnce(rows as never);

    const { events, hasMore } = await loadEventsForTimeMode("past", NOW_MS, { kennelIds: ["sdh3"] });
    // Deduped below the limit...
    expect(events).toHaveLength(PAST_EVENTS_LIMIT - 1);
    expect(events.map((e) => e.id)).not.toContain("child");
    // ...but the RAW page was full, so older events may remain.
    expect(hasMore).toBe(true);
  });

  it("hasMore=false on a short past page (end of archive)", async () => {
    mockFindMany.mockResolvedValueOnce([minimalRow("e1"), minimalRow("e2")] as never);

    const { hasMore } = await loadEventsForTimeMode("past", NOW_MS);
    expect(hasMore).toBe(false);
  });
});

describe("loadMorePastEvents cursor back-pagination", () => {
  const minimalRow = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    date: new Date("2026-03-15T12:00:00Z"),
    dateUtc: new Date("2026-03-15T22:00:00Z"),
    timezone: "America/New_York",
    kennelId: "sdh3",
    runNumber: null,
    title: id,
    eventLabel: null,
    haresText: null,
    startTime: null,
    endTime: null,
    locationName: null,
    locationCity: null,
    status: "CONFIRMED",
    latitude: null,
    longitude: null,
    trailLengthText: null,
    trailLengthMinMiles: null,
    trailLengthMaxMiles: null,
    difficulty: null,
    trailType: null,
    dogFriendly: null,
    prelube: null,
    cost: null,
    isSeriesParent: false,
    parentEventId: null,
    endDate: null,
    childEvents: [],
    kennel: { id: "sdh3", shortName: "SDH3", fullName: "San Diego", slug: "sdh3", region: "CA", country: "USA" },
    eventKennels: [],
    ...overrides,
  });

  it("queries with cursor, skip:1, take:PAST_EVENTS_LIMIT and compound desc order", async () => {
    await loadMorePastEvents("cursor-id");

    expect(mockFindMany).toHaveBeenCalledTimes(1);
    const call = mockFindMany.mock.calls[0][0];
    expect(call?.cursor).toEqual({ id: "cursor-id" });
    expect(call?.skip).toBe(1);
    expect(call?.take).toBe(PAST_EVENTS_LIMIT);
    expect(call?.orderBy).toEqual([{ date: "desc" }, { id: "desc" }]);
  });

  it("unfiltered cursor query keeps parentEventId:null + a past date ceiling, no OR", async () => {
    await loadMorePastEvents("cursor-id");

    const where = mockFindMany.mock.calls[0][0]?.where as Record<string, unknown>;
    expect(where).toHaveProperty("parentEventId", null);
    expect(where).not.toHaveProperty("OR");
    const dateFilter = (where.AND as Array<Record<string, unknown>>)[0].date as { lt?: Date };
    expect(dateFilter.lt).toBeInstanceOf(Date); // past ceiling, mirrors page one
  });

  it("kennel-scoped cursor query drops parentEventId:null and adds kennel OR-match", async () => {
    await loadMorePastEvents("cursor-id", { kennelIds: ["sdh3"] });

    const where = mockFindMany.mock.calls[0][0]?.where as Record<string, unknown>;
    expect(where).not.toHaveProperty("parentEventId");
    expect(kennelOr(where)).toEqual([
      { kennelId: { in: ["sdh3"] } },
      { eventKennels: { some: { kennelId: { in: ["sdh3"] } } } },
    ]);
  });

  it("returns the slim mapped shape (date → ISO string, dateUtc → Date)", async () => {
    mockFindMany.mockResolvedValueOnce([minimalRow("e1")] as never);

    const { events } = await loadMorePastEvents("cursor-id");
    expect(events).toHaveLength(1);
    expect(events[0].id).toBe("e1");
    expect(events[0].date).toBe("2026-03-15T12:00:00.000Z");
    expect(events[0].dateUtc).toBeInstanceOf(Date);
  });

  it("hasMore=true on a full raw page even when dedup trims the returned length", async () => {
    // A full page where a parent + its child collapse to one returned row.
    const rows = [
      minimalRow("umbrella", { isSeriesParent: true }),
      minimalRow("child", { parentEventId: "umbrella" }),
      ...Array.from({ length: PAST_EVENTS_LIMIT - 2 }, (_, i) => minimalRow(`s${i}`)),
    ];
    expect(rows).toHaveLength(PAST_EVENTS_LIMIT);
    mockFindMany.mockResolvedValueOnce(rows as never);

    const { events, hasMore } = await loadMorePastEvents("cursor-id", { kennelIds: ["sdh3"] });
    // child deduped out (parent present) → one fewer than the raw page...
    expect(events).toHaveLength(PAST_EVENTS_LIMIT - 1);
    expect(events.map((e) => e.id)).not.toContain("child");
    // ...but hasMore stays true because the RAW page was full.
    expect(hasMore).toBe(true);
  });

  it("hasMore=false on a short page (end of archive)", async () => {
    mockFindMany.mockResolvedValueOnce([minimalRow("e1"), minimalRow("e2")] as never);

    const { hasMore } = await loadMorePastEvents("cursor-id");
    expect(hasMore).toBe(false);
  });

  it("empty cursorId short-circuits with no query", async () => {
    const res = await loadMorePastEvents("");
    expect(res).toEqual({ events: [], hasMore: false });
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it("propagates real query failures (so the client's retry UI engages, not a false end-of-list)", async () => {
    // A genuine dependency failure must surface — it must NOT be disguised as a
    // normal archive boundary (Codex review).
    mockFindMany.mockRejectedValueOnce(new Error("db timeout"));

    await expect(loadMorePastEvents("cursor-id")).rejects.toThrow("db timeout");
  });

  it("treats a missing/filtered cursor row (P2025) as a clean end-of-list", async () => {
    // Prisma throws P2025 when the cursor row is missing OR filtered out of
    // `where` (e.g. it became CANCELLED between fetches) — not a real failure.
    const err = Object.assign(new Error("Record to constrain not found"), { code: "P2025" });
    mockFindMany.mockRejectedValueOnce(err);

    const res = await loadMorePastEvents("ghost-id");
    expect(res).toEqual({ events: [], hasMore: false });
  });
});

describe("past events scoped to the selected regions and My Kennels", () => {
  type Where = Record<string, unknown> & { AND: Array<Record<string, unknown>> };
  const whereOf = (call = 0) => mockFindMany.mock.calls[call][0]?.where as Where;
  /** The region names the query is limited to, or undefined when it isn't. */
  const regionsIn = (where: Where) =>
    where.AND.map((clause) => (clause.kennel as { region?: { in: string[] } } | undefined)?.region?.in).find(Boolean);

  it("limits the first page to the region, so it holds that region's newest runs", async () => {
    await loadEventsForTimeMode("past", NOW_MS, { regions: ["Chicago, IL"] });

    expect(regionsIn(whereOf())).toEqual(["Chicago, IL"]);
    expect(mockFindMany.mock.calls[0][0]?.take).toBe(PAST_EVENTS_LIMIT);
  });

  it("keeps hidden kennels and series children out, as the worldwide list does", async () => {
    await loadEventsForTimeMode("past", NOW_MS, { regions: ["Chicago, IL"] });

    expect(whereOf()).toMatchObject({ kennel: { isHidden: false }, parentEventId: null });
  });

  it("expands state and country selections to the regions that have kennels", async () => {
    await loadEventsForTimeMode("past", NOW_MS, { regions: ["state:New York", "London"] });
    await loadEventsForTimeMode("past", NOW_MS, { regions: ["country:United States"] });

    expect(regionsIn(whereOf(0))).toEqual(["London", "New York City, NY", "Rochester, NY"]);
    expect(regionsIn(whereOf(1))).toEqual(["Boston, MA", "Chicago, IL", "New York City, NY", "Rochester, NY"]);
  });

  it("finds a region an admin added at runtime, which no seed map knows", async () => {
    mockFindKennels.mockResolvedValueOnce([{ id: "a", shortName: "AH3", fullName: "Atlantis H3", region: "Atlantis" }] as never);
    await loadEventsForTimeMode("past", NOW_MS, { regions: ["Atlantis"] });

    expect(regionsIn(whereOf())).toEqual(["Atlantis"]);
  });

  it.each(["state:Nowhere", "Nowhere"])("returns nothing for %s instead of the worldwide list", async (region) => {
    expect(await loadEventsForTimeMode("past", NOW_MS, { regions: [region] })).toEqual({ events: [], hasMore: false });
    expect(await loadMorePastEvents("cursor-id", { regions: [region] })).toEqual({ events: [], hasMore: false });
    expect(mockFindMany).not.toHaveBeenCalled();
  });

  it("treats an empty region list as worldwide", async () => {
    await loadEventsForTimeMode("past", NOW_MS, { regions: [] });

    expect(regionsIn(whereOf())).toBeUndefined();
    expect(mockFindKennels).not.toHaveBeenCalled();
  });

  it("limits My Kennels to the subscribed kennels' own runs, without series children", async () => {
    await loadEventsForTimeMode("past", NOW_MS, { myKennelIds: ["k2", "k1"] });

    expect(whereOf().AND).toContainEqual({ kennelId: { in: ["k1", "k2"] } });
    expect(whereOf()).toHaveProperty("parentEventId", null);
  });

  it("does not cut My Kennels at the kennel filter's cap", async () => {
    const ids = Array.from({ length: 60 }, (_, i) => `k${i}`);
    await loadEventsForTimeMode("past", NOW_MS, { myKennelIds: ids });

    const clause = whereOf().AND.find((c) => c.kennelId) as { kennelId: { in: string[] } };
    expect(clause.kennelId.in).toHaveLength(60);
  });

  it("loads older pages with exactly the first page's scope", async () => {
    vi.useFakeTimers({ now: NOW_MS });
    try {
      const scope = { regions: ["state:New York"], kennelIds: ["nych3"], myKennelIds: ["nych3", "flour-city"] };
      await loadEventsForTimeMode("past", NOW_MS, scope);
      await loadMorePastEvents("cursor-id", scope);

      expect(whereOf(1)).toEqual(whereOf(0));
      expect(regionsIn(whereOf(1))).toEqual(["New York City, NY", "Rochester, NY"]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("past events near the visitor", () => {
  type Where = Record<string, unknown> & { AND: Array<Record<string, unknown>> };
  type AreaClause = { OR: [
    { latitude: { gte: number; lte: number }; longitude: { gte: number; lte: number } },
    { OR: unknown[]; kennel: { region: { in: string[] } } },
  ] };
  const whereOf = (call = 0) => mockFindMany.mock.calls[call][0]?.where as Where;
  const areaClause = (where: Where) => where.AND[1] as unknown as AreaClause;
  const CHICAGO = { lat: 42, lng: -87.5, km: 50 };

  it("limits the first page to runs around the visitor", async () => {
    await loadEventsForTimeMode("past", NOW_MS, { near: CHICAGO });

    const [pinned] = areaClause(whereOf()).OR;
    expect(pinned.latitude.gte).toBeGreaterThan(41);
    expect(pinned.latitude.gte).toBeLessThan(41.6);
    expect(pinned.latitude.lte).toBeGreaterThan(42.4);
    expect(pinned.longitude.gte).toBeLessThan(-88.1);
    expect(pinned.longitude.lte).toBeGreaterThan(-86.9);
  });

  it("places runs without a pin at their region's center, as the browser's distance check does", async () => {
    await loadEventsForTimeMode("past", NOW_MS, { near: CHICAGO });

    expect(areaClause(whereOf()).OR[1]).toEqual({
      OR: [{ latitude: null }, { longitude: null }],
      kennel: { region: { in: ["Chicago, IL"] } },
    });
  });

  it("keeps hidden kennels and series children out, as the worldwide list does", async () => {
    await loadEventsForTimeMode("past", NOW_MS, { near: CHICAGO });

    expect(whereOf()).toMatchObject({ kennel: { isHidden: false }, parentEventId: null });
  });

  it("combines with regions, the kennel filter and My Kennels", async () => {
    await loadEventsForTimeMode("past", NOW_MS, { near: CHICAGO, regions: ["Chicago, IL"], kennelIds: ["ch3"], myKennelIds: ["ch3", "th3"] });

    const { AND } = whereOf();
    expect(AND).toContainEqual({ kennel: { region: { in: ["Chicago, IL"] } } });
    expect(AND).toContainEqual({ kennelId: { in: ["ch3", "th3"] } });
    expect(AND).toContainEqual({ OR: [{ kennelId: { in: ["ch3"] } }, { eventKennels: { some: { kennelId: { in: ["ch3"] } } } }] });
    expect(AND.filter((clause) => JSON.stringify(clause).includes("latitude"))).toHaveLength(1);
  });

  it("rounds whatever it is sent, so a list is shared by everyone in the area", async () => {
    await loadEventsForTimeMode("past", NOW_MS, { near: { lat: 41.9012345, lng: -87.6123456, km: 45 } });
    await loadEventsForTimeMode("past", NOW_MS, { near: CHICAGO });

    expect(whereOf(0)).toEqual(whereOf(1));
  });

  it.each([{ lat: 500, lng: 0, km: 50 }, { lat: 0, lng: 0, km: 9999 }, { lat: "x", lng: 0, km: 50 }, "nearby"])(
    "ignores an area that makes no sense: %j",
    async (near) => {
      await loadEventsForTimeMode("past", NOW_MS, { near: near as never });

      expect(whereOf().AND).toHaveLength(1);
    },
  );

  it("loads older pages for the same area", async () => {
    vi.useFakeTimers({ now: NOW_MS });
    try {
      await loadEventsForTimeMode("past", NOW_MS, { near: CHICAGO });
      await loadMorePastEvents("cursor-id", { near: CHICAGO });

      expect(whereOf(1)).toEqual(whereOf(0));
      expect(areaClause(whereOf(1)).OR).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("loadHarelineKennels", () => {
  it("lists the kennels the Hareline shows, by name", async () => {
    const kennel = (id: string, shortName: string) => ({ id, shortName, fullName: shortName, region: "London" });
    mockFindKennels.mockResolvedValueOnce([kennel("b", "SLH3"), kennel("a", "LH3")] as never);

    expect((await loadHarelineKennels()).map((k) => k.id)).toEqual(["a", "b"]);
    expect(mockFindKennels.mock.calls[0][0]).toMatchObject({ where: { isHidden: false, listingOnly: false } });
  });
});

describe("upcoming/past bucket on the day an event ends (#2452)", () => {
  beforeEach(() => mockFindMany.mockClear());

  it("upcoming keeps an event whose endDate is still ahead (in-progress weekend)", async () => {
    await loadEventsForTimeMode("upcoming", NOW_MS, { kennelIds: ["nych3"] });
    const where = mockFindMany.mock.calls[0][0]?.where as Record<string, unknown>;
    const [dateClause] = where.AND as Array<{ OR: Array<Record<string, { gte: Date }>> }>;
    expect(dateClause.OR.map((c) => Object.keys(c)[0])).toEqual(["date", "endDate"]);
  });

  it("upcoming hides schedule-only runs past the 90-day display horizon (D5); past does not", async () => {
    await loadEventsForTimeMode("upcoming", NOW_MS, { kennelIds: [] });
    const upcoming = mockFindMany.mock.calls[0][0]?.where as { AND: unknown[] };
    expect(upcoming.AND).toContainEqual({ NOT: { isScheduleOnly: true, date: { gt: expect.any(Date) } } });

    mockFindMany.mockClear();
    await loadMorePastEvents("cursor-id");
    const past = mockFindMany.mock.calls[0][0]?.where as { AND: unknown[] };
    expect(JSON.stringify(past.AND)).not.toContain("isScheduleOnly");
  });

  it("past excludes an event whose endDate is still ahead", async () => {
    await loadMorePastEvents("cursor-id");
    const where = mockFindMany.mock.calls[0][0]?.where as Record<string, unknown>;
    const [dateClause] = where.AND as Array<Record<string, unknown>>;
    expect(dateClause.OR).toEqual([{ endDate: null }, { endDate: { lt: expect.any(Date) } }]);
  });
});

describe("loadEventsForMonth (calendar view)", () => {
  beforeEach(() => void vi.useFakeTimers({ now: NOW_MS }));
  afterEach(() => void vi.useRealTimers());

  type Where = Record<string, unknown> & { AND: Array<Record<string, unknown>> };
  const whereOf = (call: number) => mockFindMany.mock.calls[call][0]?.where as unknown as Where;
  const row = (id: string, date: string, parentEventId: string | null = null) => ({
    id,
    date: new Date(date),
    dateUtc: new Date(date),
    endDate: null,
    parentEventId,
    eventKennels: [],
    childEvents: [],
  });

  it("covers the whole month, past and upcoming days alike, with no gap or overlap", async () => {
    await loadEventsForMonth("2026-05"); // NOW_MS is 26 May

    const ranges = mockFindMany.mock.calls.map((_, i) => whereOf(i).AND[0].date as { gte: Date; lt: Date });
    expect(ranges.map((r) => [r.gte.toISOString(), r.lt.toISOString()])).toEqual([
      ["2026-05-01T00:00:00.000Z", "2026-05-16T00:00:00.000Z"],
      ["2026-05-16T00:00:00.000Z", "2026-06-01T00:00:00.000Z"],
    ]);
  });

  it("rolls the end of December into the next year", async () => {
    await loadEventsForMonth("2026-12");
    expect((whereOf(1).AND[0].date as { lt: Date }).lt.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("never truncates a month: the query has no row cap", async () => {
    await loadEventsForMonth("2026-05");
    for (const [args] of mockFindMany.mock.calls) expect(args).not.toHaveProperty("take");
  });

  it("applies the schedule-only display horizon, like the upcoming list (D5)", async () => {
    await loadEventsForMonth("2026-10");
    expect(whereOf(0).AND).toContainEqual({
      NOT: { isScheduleOnly: true, date: { gt: new Date("2026-08-24T12:00:00.000Z") } },
    });
  });

  it("always sends series children, even beside their parent, so one load serves every kennel filter (#1560)", async () => {
    mockFindMany
      .mockResolvedValueOnce([
        row("umbrella", "2026-05-01T12:00:00.000Z"),
        row("friday", "2026-05-01T12:00:00.000Z", "umbrella"),
      ] as never)
      .mockResolvedValueOnce([]);
    const events = await loadEventsForMonth("2026-05");
    expect(events.map((e) => e.id)).toEqual(["umbrella", "friday"]);
    expect(whereOf(0)).not.toHaveProperty("parentEventId");
  });

  it("keeps the other public-visibility rules", async () => {
    await loadEventsForMonth("2026-05");
    expect(whereOf(0)).toMatchObject({
      status: { not: "CANCELLED" },
      isManualEntry: { not: true },
      isCanonical: true,
      kennel: { isHidden: false },
    });
  });

  it("returns both halves in date order, with dateUtc back as a Date", async () => {
    mockFindMany
      .mockResolvedValueOnce([row("a", "2026-05-03T12:00:00.000Z")] as never)
      .mockResolvedValueOnce([row("b", "2026-05-28T12:00:00.000Z")] as never);
    const events = await loadEventsForMonth("2026-05");
    expect(events.map((e) => e.id)).toEqual(["a", "b"]);
    expect(events[0].dateUtc).toBeInstanceOf(Date);
  });

  it.each(["", "2026", "2026-13", "2026-00", "2026-5", "2026-05-01", "0026-05", "garbage"])(
    "rejects the malformed month %j without querying",
    async (month) => {
      await expect(loadEventsForMonth(month)).rejects.toThrow("Invalid month");
      expect(mockFindMany).not.toHaveBeenCalled();
    },
  );
});

describe("hareline row mapper", () => {
  const row = (isScheduleOnly: boolean) => ({
    id: "e1",
    date: new Date("2026-06-01T12:00:00Z"),
    dateUtc: null,
    timezone: null,
    kennelId: "k1",
    runNumber: null,
    title: null,
    eventLabel: null,
    haresText: null,
    startTime: null,
    endTime: null,
    locationName: null,
    locationCity: null,
    status: "CONFIRMED",
    latitude: null,
    longitude: null,
    trailLengthText: null,
    trailLengthMinMiles: null,
    trailLengthMaxMiles: null,
    difficulty: null,
    trailType: null,
    dogFriendly: null,
    prelube: null,
    cost: null,
    isScheduleOnly,
    isSeriesParent: false,
    parentEventId: null,
    endDate: null,
    childEvents: [],
    kennel: null,
    eventKennels: [],
  });

  it("the hareline row mapper passes isScheduleOnly through, omitting it when false", async () => {
    mockFindMany.mockResolvedValue([row(true), row(false)] as never);
    const { events } = await loadEventsForTimeMode("upcoming", NOW_MS);
    // false adds nothing to the cached payload (unstable_cache is capped near 2 MB).
    expect(events.map((e) => e.isScheduleOnly)).toEqual([true, undefined]);
    expect("isScheduleOnly" in JSON.parse(JSON.stringify(events[1]))).toBe(false);
    expect(mockFindMany.mock.calls[0][0]?.select).toMatchObject({ isScheduleOnly: true });
  });
});

// #2711 — Event.onAfter is a detail-only field. It rides `getEventDetail` (the
// desktop panel's lazy fetch) and the full event page; it must NOT join the slim
// list select, because that payload sits inside an `unstable_cache` entry that
// is capped near 2 MB and silently stops caching past it.
describe("Event.onAfter plumbing (#2711)", () => {
  it("getEventDetail selects onAfter and returns it to the panel", async () => {
    mockFindFirst.mockResolvedValueOnce({
      description: null,
      sourceUrl: null,
      locationStreet: null,
      locationAddress: null,
      cost: null,
      onAfter: "The Pub, 8pm",
      eventLinks: [],
      parentEvent: null,
    } as never);

    const detail = await getEventDetail("evt_1");

    const args = mockFindFirst.mock.calls[0][0] as { select: Record<string, unknown> };
    expect(args.select.onAfter).toBe(true);
    expect(detail?.onAfter).toBe("The Pub, 8pm");
  });

  it("getEventDetail passes a null onAfter through (the panel renders nothing for it)", async () => {
    mockFindFirst.mockResolvedValueOnce({ onAfter: null, eventLinks: [], parentEvent: null } as never);
    const detail = await getEventDetail("evt_1");
    expect(detail?.onAfter).toBeNull();
  });

  it("the slim list select leaves onAfter out so the cached payload does not grow", async () => {
    await loadEventsForTimeMode("upcoming", NOW_MS);

    const args = mockFindMany.mock.calls[0][0] as { select: Record<string, unknown> };
    expect(args.select).toBeDefined();
    expect(args.select).not.toHaveProperty("onAfter");
  });
});
