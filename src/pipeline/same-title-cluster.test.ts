import { describe, it, expect, vi, beforeEach } from "vitest";

import {
  normalizeTitleForCluster,
  isNumberedRunOnlyTitle,
  clusterGroupKey,
  isConsecutiveCluster,
  splitIntoConsecutiveRuns,
  linkSameTitleConsecutiveClusters,
  type KennelNames,
} from "./same-title-cluster";

// ──────────────────────────────────────────────────────────────────────
// Pure-function unit tests
// ──────────────────────────────────────────────────────────────────────

describe("normalizeTitleForCluster", () => {
  it("lowercases + strips run numbers + punctuation", () => {
    expect(
      normalizeTitleForCluster("BMPH3: Trail #2051 – Belgian Nash Hash 2026 Pub Crawl!"),
    ).toBe("bmph3 belgian nash hash pub crawl!");
  });
  it("strips standalone trail keyword", () => {
    expect(normalizeTitleForCluster("InterScandi 2026 Oslo Trail")).toBe("interscandi oslo");
  });
  it("collapses multi-spaces and trims", () => {
    expect(normalizeTitleForCluster("  Foo   Bar  ")).toBe("foo bar");
  });
});

describe("isNumberedRunOnlyTitle", () => {
  it("matches synthesized and adapter default titles", () => {
    expect(isNumberedRunOnlyTitle("Sydney Thirsty H3 Trail #1858")).toBe(true);
    expect(isNumberedRunOnlyTitle("WLH3 Run #2123")).toBe(true);
    expect(isNumberedRunOnlyTitle("Run #944")).toBe(true);
  });
  it("does not match titles that carry an event name", () => {
    expect(isNumberedRunOnlyTitle("BMPH3: Trail #2051 – Belgian Nash Hash 2026 Pub Crawl!")).toBe(false);
    expect(isNumberedRunOnlyTitle("IndyScent NASH Hash #1100")).toBe(false);
    expect(isNumberedRunOnlyTitle("InterScandi 2026")).toBe(false);
  });
});

describe("clusterGroupKey", () => {
  it("returns first 4 tokens", () => {
    expect(clusterGroupKey("bmph3 belgian nash hash pub crawl!")).toBe("bmph3 belgian nash hash");
  });
  it("returns null for fewer than 2 tokens", () => {
    expect(clusterGroupKey("interscandi")).toBeNull();
  });
  it("returns null for short keys (<8 chars)", () => {
    // "a b c d" = 7 chars total
    expect(clusterGroupKey("a b c d")).toBeNull();
  });
  it("accepts 2-token keys when long enough", () => {
    expect(clusterGroupKey("interscandi oslo")).toBe("interscandi oslo");
  });
});

// Shared fixture factory for the pure-function tests below (Sonar S4144
// — was duplicated across `isConsecutiveCluster` and
// `splitIntoConsecutiveRuns` describe blocks).
const evByDate = (d: string) => ({
  id: d,
  date: new Date(`${d}T12:00:00Z`),
  title: "Foo",
  isSeriesParent: false,
  parentEventId: null,
});

describe("isConsecutiveCluster (per-run span check)", () => {
  it("returns true for 3 consecutive days", () => {
    expect(isConsecutiveCluster([evByDate("2026-06-12"), evByDate("2026-06-13"), evByDate("2026-06-14")])).toBe(true);
  });
  it("returns false when total span exceeds 7 days", () => {
    expect(isConsecutiveCluster([evByDate("2026-05-29"), evByDate("2026-06-06")])).toBe(false);
  });
  it("returns false for single event", () => {
    expect(isConsecutiveCluster([evByDate("2026-05-29")])).toBe(false);
  });
});

describe("splitIntoConsecutiveRuns", () => {
  it("returns one run for a tight cluster", () => {
    const runs = splitIntoConsecutiveRuns([evByDate("2026-06-12"), evByDate("2026-06-13"), evByDate("2026-06-14")]);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toHaveLength(3);
  });
  it("allows 2-day gap (Fri/Sat/Sun + Mon recovery as one run)", () => {
    const runs = splitIntoConsecutiveRuns([evByDate("2026-05-29"), evByDate("2026-05-30"), evByDate("2026-06-01")]);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toHaveLength(3);
  });
  it("splits at gaps larger than 2 days", () => {
    const runs = splitIntoConsecutiveRuns([evByDate("2026-05-29"), evByDate("2026-06-02")]);
    expect(runs).toHaveLength(2);
  });
  it("Codex P2 case: annual recurrence splits into independent runs", () => {
    // BMPH3 Belgian Nash Hash 2026 (Jul 10-12) + same series 2027 (Jul 9-11)
    const runs = splitIntoConsecutiveRuns([
      evByDate("2026-07-10"), evByDate("2026-07-11"), evByDate("2026-07-12"),
      evByDate("2027-07-09"), evByDate("2027-07-10"), evByDate("2027-07-11"),
    ]);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toHaveLength(3);
    expect(runs[1]).toHaveLength(3);
  });
});

// ──────────────────────────────────────────────────────────────────────
// linkSameTitleConsecutiveClusters integration (Prisma-mocked)
// ──────────────────────────────────────────────────────────────────────

describe("linkSameTitleConsecutiveClusters", () => {
  type EvShape = {
    id: string;
    date: Date;
    title: string;
    kennelId: string;
    isSeriesParent: boolean;
    parentEventId: string | null;
  };
  let mockEvents: EvShape[];
  let updates: Array<{ where: { id?: string; id_in?: string[] }; data: Record<string, unknown> }>;
  let mockPrisma: never;
  let mockKennels: Array<KennelNames & { id: string }>;

  beforeEach(() => {
    mockEvents = [];
    mockKennels = [];
    updates = [];
    mockPrisma = {
      kennel: { findMany: vi.fn(async () => mockKennels) },
      event: {
        findMany: vi.fn(async () => mockEvents),
        // Prisma's batch-API calls (used inside `$transaction([...])`) capture
        // intent objects rather than firing; the mock just records the call
        // shape so the test can assert it. `$transaction` then "awaits" the
        // collected calls.
        update: vi.fn(({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          updates.push({ where, data });
          return { ...mockEvents.find((e) => e.id === where.id), ...data };
        }),
        updateMany: vi.fn(({ where, data }: { where: { id: { in: string[] } }; data: Record<string, unknown> }) => {
          updates.push({ where: { id_in: where.id.in }, data });
          return { count: where.id.in.length };
        }),
      },
      // `$transaction` accepts an array of (already-awaited) calls in our
      // mock; resolve to an array of their resolutions.
      $transaction: vi.fn(async (calls: unknown[]) => calls),
    } as never;
    evCounter = 0;
  });

  // Monotonic counter for default test IDs — deterministic across runs and
  // doesn't trip Sonar S2245 (pseudorandom-in-tests is harmless but the rule
  // doesn't distinguish). Most tests pass explicit `id` overrides anyway.
  let evCounter = 0;
  const ev = (overrides: Partial<EvShape>): EvShape => ({
    id: `id-${++evCounter}`,
    date: new Date("2026-06-12T12:00:00Z"),
    title: "Default",
    kennelId: "kennel-1",
    isSeriesParent: false,
    parentEventId: null,
    ...overrides,
  });

  it("does not fuse distinct numbered runs with default titles (#2456 STH3)", async () => {
    // Thursday #1858 + Saturday #1859, both carrying merge's synthesized
    // default title. Two days apart, same normalized key — but different runs.
    mockEvents = [
      ev({ id: "t1858", date: new Date("2026-07-02T12:00:00Z"), title: "Sydney Thirsty H3 Trail #1858" }),
      ev({ id: "t1859", date: new Date("2026-07-04T12:00:00Z"), title: "Sydney Thirsty H3 Trail #1859" }),
    ];
    const result = await linkSameTitleConsecutiveClusters(mockPrisma, new Set(["kennel-1"]));
    expect(result.clustersLinked).toBe(0);
    expect(updates).toHaveLength(0);
  });

  it("links a 3-day InterScandi-style cluster", async () => {
    mockEvents = [
      ev({ id: "isc-1", date: new Date("2026-06-12T12:00:00Z"), title: "InterScandi 2026 Oslo" }),
      ev({ id: "isc-2", date: new Date("2026-06-13T12:00:00Z"), title: "InterScandi 2026 Oslo" }),
      ev({ id: "isc-3", date: new Date("2026-06-14T12:00:00Z"), title: "InterScandi 2026 Oslo" }),
    ];
    const result = await linkSameTitleConsecutiveClusters(mockPrisma, new Set(["kennel-1"]));
    expect(result.clustersLinked).toBe(1);
    expect(result.eventsLinked).toBe(3);
    // Parent update: isSeriesParent + endDate
    const parentUpdate = updates.find((u) => "id" in u.where && u.where.id === "isc-1");
    expect(parentUpdate?.data).toMatchObject({ isSeriesParent: true, parentEventId: null });
    expect((parentUpdate?.data.endDate as Date).toISOString().slice(0, 10)).toBe("2026-06-14");
    // Children update: parentEventId set
    const childrenUpdate = updates.find((u) => "id_in" in u.where);
    expect(childrenUpdate?.where.id_in).toEqual(["isc-2", "isc-3"]);
    // A day posted on its own may have had the weekend guess applied before it
    // was linked (CH3 Anthrax 2026); the parent carries the range from here on.
    expect(childrenUpdate?.data).toEqual({ parentEventId: "isc-1", isSeriesParent: false, endDate: null });
  });

  it("links BMPH3 per-day-suffix cluster via first-4-token key", async () => {
    mockEvents = [
      ev({ id: "bm-1", date: new Date("2026-07-10T12:00:00Z"), title: "BMPH3: Trail #2051 – Belgian Nash Hash 2026 Pub Crawl!" }),
      ev({ id: "bm-2", date: new Date("2026-07-11T12:00:00Z"), title: "BMPH3: Trail #2052 – Belgian Nash Hash 2026 Trail!" }),
      ev({ id: "bm-3", date: new Date("2026-07-12T12:00:00Z"), title: "BMPH3: Trail #2053 – Belgian Nash Hash 2026 Hangover Trail!" }),
    ];
    const result = await linkSameTitleConsecutiveClusters(mockPrisma, new Set(["kennel-1"]));
    expect(result.clustersLinked).toBe(1);
    expect(result.eventsLinked).toBe(3);
  });

  it("skips clusters where any member is already a series parent", async () => {
    mockEvents = [
      ev({ id: "a", date: new Date("2026-06-12T12:00:00Z"), title: "Already 2026 Linked", isSeriesParent: true }),
      ev({ id: "b", date: new Date("2026-06-13T12:00:00Z"), title: "Already 2026 Linked" }),
    ];
    const result = await linkSameTitleConsecutiveClusters(mockPrisma, new Set(["kennel-1"]));
    expect(result.clustersLinked).toBe(0);
    expect(updates).toHaveLength(0);
  });

  it("skips clusters where any member already has a parentEventId", async () => {
    mockEvents = [
      ev({ id: "a", date: new Date("2026-06-12T12:00:00Z"), title: "Already 2026 Child", parentEventId: "elsewhere" }),
      ev({ id: "b", date: new Date("2026-06-13T12:00:00Z"), title: "Already 2026 Child" }),
    ];
    const result = await linkSameTitleConsecutiveClusters(mockPrisma, new Set(["kennel-1"]));
    expect(result.clustersLinked).toBe(0);
    expect(updates).toHaveLength(0);
  });

  it("doesn't cluster across different kennels even with same title", async () => {
    mockEvents = [
      ev({ id: "k1-1", date: new Date("2026-06-12T12:00:00Z"), title: "Some Event 2026 Title", kennelId: "kennel-1" }),
      ev({ id: "k2-1", date: new Date("2026-06-13T12:00:00Z"), title: "Some Event 2026 Title", kennelId: "kennel-2" }),
    ];
    const result = await linkSameTitleConsecutiveClusters(mockPrisma, new Set(["kennel-1", "kennel-2"]));
    expect(result.clustersLinked).toBe(0);
  });

  it("returns early on empty kennel set without querying the DB", async () => {
    const result = await linkSameTitleConsecutiveClusters(mockPrisma, new Set());
    expect(result.clustersLinked).toBe(0);
    expect((mockPrisma as { event: { findMany: { mock: { calls: unknown[] } } } }).event.findMany.mock.calls).toHaveLength(0);
  });

  it("skips clusters that span more than 7 days", async () => {
    mockEvents = [
      ev({ id: "a", date: new Date("2026-06-01T12:00:00Z"), title: "Weekly Series 2026 Title" }),
      ev({ id: "b", date: new Date("2026-06-08T12:00:00Z"), title: "Weekly Series 2026 Title" }),
    ];
    const result = await linkSameTitleConsecutiveClusters(mockPrisma, new Set(["kennel-1"]));
    expect(result.clustersLinked).toBe(0);
  });

  it("Codex P2: links 2026 cluster AND 2027 recurrence as separate series", async () => {
    // BMPH3 Belgian Nash Hash 2026 + 2027 — share group key "bmph3 belgian
    // nash hash" but year-apart gap means they should be independent runs.
    // Before PR fix: whole-bucket span check rejected both. After: each
    // weekend links independently.
    mockEvents = [
      ev({ id: "y26-1", date: new Date("2026-07-10T12:00:00Z"), title: "BMPH3 Belgian Nash Hash 2026 Pub Crawl" }),
      ev({ id: "y26-2", date: new Date("2026-07-11T12:00:00Z"), title: "BMPH3 Belgian Nash Hash 2026 Trail" }),
      ev({ id: "y26-3", date: new Date("2026-07-12T12:00:00Z"), title: "BMPH3 Belgian Nash Hash 2026 Hangover" }),
      ev({ id: "y27-1", date: new Date("2027-07-09T12:00:00Z"), title: "BMPH3 Belgian Nash Hash 2027 Pub Crawl" }),
      ev({ id: "y27-2", date: new Date("2027-07-10T12:00:00Z"), title: "BMPH3 Belgian Nash Hash 2027 Trail" }),
      ev({ id: "y27-3", date: new Date("2027-07-11T12:00:00Z"), title: "BMPH3 Belgian Nash Hash 2027 Hangover" }),
    ];
    const result = await linkSameTitleConsecutiveClusters(mockPrisma, new Set(["kennel-1"]));
    expect(result.clustersLinked).toBe(2);
    expect(result.eventsLinked).toBe(6);
    // Confirm two distinct umbrellas (y26-1 and y27-1).
    const parentUpdates = updates.filter((u) => "id" in u.where && u.data.isSeriesParent === true);
    expect(
      parentUpdates.map((u) => (u.where as { id: string }).id).sort((a, b) => a.localeCompare(b)),
    ).toEqual(["y26-1", "y27-1"]);
  });

  // Ordinary consecutive runs: the titles share only the kennel's name, its
  // town, a run number or filler. Title shapes seen in prod, Dec 2026.
  it.each([
    ["Glasgow H3", "Glasgow Hash House Harriers", "Glasgow", "Glasgow H3 #2216", "Glasgow H3 #2217"],
    ["Samurai H3", "Samurai Hash House Harriers", "Tokyo", "Samurai H3 #2667", "Samurai H3 #2669"],
    ["ZH3", "Zurich Hash House Harriers", "Zurich", "ZH3 Hash # 17xx", "ZH3 Hash # 17xx"],
    ["Surf City H3", "Surf City Hash House Harriers", "Santa Cruz, CA", "Surf City Hash", "Surf City Hash"],
    ["DWH3", "Dead Whores Hash House Harriers", "Portland, OR", "Dead Whores", "Dead Whores"],
    ["Blooming Fools H3", "Blooming Fools Hash House Harriers", "Bloomington, IN", "Blooming Fools H3 Trail", "Blooming Fools H3 Trail"],
    ["Lune Valley H3", "Lune Valley Hash House Harriers", "Lancaster", "LVH3 #953: Lancaster", "LVH3 #954: Lancaster"],
    ["HOBO H3", "HOBO Hash House Harriers", "Hampton Roads, VA", "HOBO H3 Presents", "HOBO H3 Presents"],
    ["Kowloon H3", "Kowloon Hash House Harriers", "Hong Kong", "Kowloon H3 Weekly Run", "Kowloon H3 Weekly Run"],
    ["FH3", "Frankfurt Hash House Harriers", "Frankfurt", "Frankfurt Hash House Harriers #2097", "Frankfurt Hash House Harriers #2098"],
    ["BruH3", "Brussels Hash House Harriers", "Brussels", "BruH3 — December 12", "BruH3 — December 13"],
    ["Seattle H3", "Seattle Hash House Harriers", "Seattle, WA", "Seattle H3 Hashy Hour", "Seattle H3 Hashy Hour"],
  ])("does not fuse ordinary %s runs", async (shortName, fullName, region, first, second) => {
    mockKennels = [
      {
        id: "kennel-1",
        shortName,
        fullName,
        kennelCode: "code",
        region,
        aliases: [{ alias: "LVH3 Lancaster" }, { alias: "Zurich H3" }],
      },
    ];
    mockEvents = [
      ev({ date: new Date("2026-12-12T12:00:00Z"), title: first }),
      ev({ date: new Date("2026-12-13T12:00:00Z"), title: second }),
    ];
    const result = await linkSameTitleConsecutiveClusters(mockPrisma, new Set(["kennel-1"]));
    expect(result.clustersLinked).toBe(0);
    expect(updates).toHaveLength(0);
  });

  // Real weekends must still link, including those with a run number per day.
  it.each([
    ["IndyScent H3", "NashHash26 USA Nash Hash – Naughty in Nature 2026 – Thursday Trail", "NashHash26 USA Nash Hash - Naughty in Nature 2026 - Friday Day Trail"],
    ["Surf City H3", "Surf City Hash 1423 - Wharf to Barf Pre-Lube", "Surf City Hash 1424 - Wharf to Barf Pub Crawl"],
    ["Memphis H3", "DEAD ELVIS 2026 PRE-LUBE DP!", "DEAD ELVIS 2026 PRE-LUBE BRUNCH!"],
    ["BurlyH3", "Von Tramp H3 Ragnarök Pre Lube", "Von Tramp H3 Ragnarök"],
    ["Lisbon H3", "Pan Iberian Hash Weekend", "Pan Iberian Hash Weekend"],
    ["C2H3", "Run #2864 — Palace Hotel", "Run #2865 — Palace Hotel"],
    ["Morgantown H3", "Ragnar Invasion: Let's Get Shiggy!", "Ragnar Invasion: Let's Get Shiggy!"],
    ["Newcastle H3", "Newcastle H3 2000th Hash", "Newcastle H3 2000th Hash"],
    ["O2H3", "WTFH3 Pre Red Dress Happy Hour", "WTFH3 Pre Red Dress Run Hash"],
  ])("still links a %s event weekend", async (shortName, first, second) => {
    mockKennels = [
      {
        id: "kennel-1",
        shortName,
        fullName: `${shortName} Hash House Harriers`,
        kennelCode: "code",
        region: "Santa Cruz, CA",
        aliases: [],
      },
    ];
    mockEvents = [
      ev({ date: new Date("2026-12-12T12:00:00Z"), title: first }),
      ev({ date: new Date("2026-12-13T12:00:00Z"), title: second }),
    ];
    const result = await linkSameTitleConsecutiveClusters(mockPrisma, new Set(["kennel-1"]));
    expect(result.clustersLinked).toBe(1);
  });
});
