import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { buildRawEvent, buildPrismaUniqueViolation } from "@/test/factories";
import { composeUtcStart } from "@/lib/timezone";

vi.mock("@/lib/db", () => ({
  prisma: {
    source: { findUnique: vi.fn(), update: vi.fn() },
    sourceKennel: { findMany: vi.fn() },
    rawEvent: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    event: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    eventKennel: { create: vi.fn(), upsert: vi.fn() },
    eventLink: { upsert: vi.fn(), createMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(), deleteMany: vi.fn() },
    kennel: { findUnique: vi.fn(), findMany: vi.fn().mockResolvedValue([]), updateMany: vi.fn() },
    $executeRaw: vi.fn().mockResolvedValue(0),
    $queryRaw: vi.fn().mockResolvedValue([]),
    $transaction: vi.fn(),
  },
}));

vi.mock("./fingerprint", () => ({
  generateFingerprint: vi.fn(() => "fp_abc123"),
}));

vi.mock("./kennel-resolver", () => {
  const resolveKennelTag = vi.fn();
  return {
    resolveKennelTag,
    primeSourceKennelCodes: vi.fn(),
    // Route through the mocked single-tag resolver so per-test
    // mockResolve.mockImplementation() drives both code paths.
    resolveKennelTags: vi.fn(async (tags: string[], sourceId?: string) =>
      Promise.all(tags.map((t) => resolveKennelTag(t, sourceId))),
    ),
    clearResolverCache: vi.fn(),
    describeUnmatched: vi.fn((tag: string) => `Create kennel or alias for "${tag}"`),
  };
});

vi.mock("@/lib/geo", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/geo")>();
  return {
    ...actual,
    extractCoordsFromMapsUrl: vi.fn(() => null),
    geocodeVenue: vi.fn(async () => null),
    resolveShortMapsUrl: vi.fn(async () => null),
    lookupMapsPlace: vi.fn(async () => null),
    reverseGeocode: vi.fn(async () => null),
    parseDMSFromLocation: vi.fn(() => null),
    stripDMSFromLocation: vi.fn((loc: string) => loc),
  };
});

import { prisma } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { generateFingerprint } from "./fingerprint";
import { resolveKennelTag } from "./kennel-resolver";
import type { RawEventData } from "@/adapters/types";
import { processRawEvents, simulateBackfillMerge, prepareRowForMerge, CreateOnlyViolation, BackfillRowRejected, type MatchPath, sanitizeTitle, sanitizeLocation, sanitizeHares, friendlyKennelName, rewriteStaleDefaultTitle, resolveUpdatedTitle, isReplaceableDefaultTitle, isRunMarkerOnlyTitle, isDayNumberFallbackTitle, normalizeThemeTitle, suppressRedundantCity, NON_ENGLISH_GEO_RE, completenessScore, pickCanonicalEventId, pickCanonicalEventIds, isAdminLocked, isImplausibleEndTime, hasConflictingRunNumber, isFullerAddress, venueTextChanged } from "./merge";

const mockSourceFind = vi.mocked(prisma.source.findUnique);
const _mockSourceUpdate = vi.mocked(prisma.source.update);
// Compat shim: tests historically seeded the per-event dedup query by mocking
// `prisma.rawEvent.findFirst`. The N+1 fix in `merge.ts` collapsed that into a
// single per-batch `prisma.rawEvent.findMany` prefetch (Sentry JAVASCRIPT-NEXTJS-3).
// This shim preserves the legacy `mockResolvedValueOnce({...})` interface by
// translating each seeded value into a one-element findMany result keyed by the
// mocked fingerprint. `null` (no dedup hit) translates to an empty array.
type DedupSeed = { id: string; processed: boolean; eventId?: string | null } | null;
// The mocked `generateFingerprint` returns "fp_abc123" by default (see vi.mock above);
// tests that override that don't seed the dedup map, so this constant is safe.
const DEFAULT_MOCK_FINGERPRINT = "fp_abc123";
function seedDedup(value: DedupSeed): unknown[] {
  if (!value) return [];
  return [{ fingerprint: DEFAULT_MOCK_FINGERPRINT, eventId: null, ...value }];
}
const mockRawEventFind = {
  mockResolvedValueOnce(value: DedupSeed) {
    vi.mocked(prisma.rawEvent.findMany).mockResolvedValueOnce(seedDedup(value) as never);
    return this;
  },
  mockResolvedValue(value: DedupSeed) {
    vi.mocked(prisma.rawEvent.findMany).mockResolvedValue(seedDedup(value) as never);
    return this;
  },
  // NOTE: rejection now aborts the entire `processRawEvents` call (the
  // prefetch runs once, before the per-event try/catch), not a single
  // iteration. To simulate per-event failure use `mockRawEventCreate`.
  mockRejectedValueOnce(err: Error) {
    vi.mocked(prisma.rawEvent.findMany).mockRejectedValueOnce(err);
    return this;
  },
  mockRejectedValue(err: Error) {
    vi.mocked(prisma.rawEvent.findMany).mockRejectedValue(err);
    return this;
  },
};
const mockRawEventCreate = vi.mocked(prisma.rawEvent.create);
const mockRawEventUpdate = vi.mocked(prisma.rawEvent.update);
const mockEventFindMany = vi.mocked(prisma.event.findMany);
const mockEventCreate = vi.mocked(prisma.event.create);
const mockEventUpdate = vi.mocked(prisma.event.update);
const mockResolve = vi.mocked(resolveKennelTag);
const mockFingerprint = vi.mocked(generateFingerprint);

// Typed factories for new tests — let call sites pass `eventRow("evt_x")`
// instead of `eventRow("evt_x")`. The cast inside is structurally
// necessary (Event has 30+ fields the mock doesn't populate); isolating it
// here keeps each call site cast-free and quiets Sonar S4325.
type EventCreateReturn = Awaited<ReturnType<typeof prisma.event.create>>;
type SourceFindReturn = Awaited<ReturnType<typeof prisma.source.findUnique>>;
type RawEventFindUniqueReturn = Awaited<ReturnType<typeof prisma.rawEvent.findUnique>>;
type EventFindUniqueReturn = Awaited<ReturnType<typeof prisma.event.findUnique>>;
type RawEventCreateReturn = Awaited<ReturnType<typeof prisma.rawEvent.create>>

function eventRow(id: string, overrides?: Record<string, unknown>): EventCreateReturn {
  return { id, ...overrides } as unknown as EventCreateReturn;
}

function sourceRow(overrides: Record<string, unknown>): SourceFindReturn {
  return overrides as unknown as SourceFindReturn;
}

/** Give kennel_1, the default linked kennel, this data: merge reads linked kennels with the source. */
function linkKennel1(data: Record<string, unknown>, source: Record<string, unknown> = {}): void {
  mockSourceFind.mockResolvedValue(sourceRow({
    trustLevel: 5, type: "HTML_SCRAPER", ...source,
    kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1", aliases: [], ...data } }],
  }));
}

/** Mock return for `prisma.rawEvent.findUnique` in race-window tests. The
 *  full Prisma payload has dozens of columns; the race-window catch only
 *  reads `id`, `fingerprint`, `processed`, `eventId` via
 *  `RAW_EVENT_DEDUP_SELECT`, so a partial row is sufficient. Factory keeps
 *  the `as unknown as` cast on a single line (Sonar S4325). */
function rawEventWinner(overrides: {
  id: string;
  fingerprint: string;
  processed: boolean;
  eventId: string | null;
}): RawEventFindUniqueReturn {
  return overrides as unknown as RawEventFindUniqueReturn;
}

/** Mock return for `prisma.event.findUnique` in race-window tests — the
 *  caller only reads `id`, `kennelId`, `trustLevel`. Same shape rationale
 *  as `rawEventWinner`. */
function eventWinner(overrides: {
  id: string;
  kennelId: string;
  trustLevel: number;
}): EventFindUniqueReturn {
  return overrides as unknown as EventFindUniqueReturn;
}

/** Mock return for `prisma.rawEvent.create()` in race-window tests — the
 *  caller only reads `id` from the resolved row (see merge.ts:`rawEvent.id`
 *  usage). Same shape rationale as `rawEventWinner`. */
function rawEventCreated(id: string): RawEventCreateReturn {
  return { id } as unknown as RawEventCreateReturn;
}

/** The `$queryRaw` call that looks up which sources' RawEvents carried which URL (#3486). */
const isSourceUrlLookup = (strings: TemplateStringsArray) => strings.join("?").includes(`"rawData"->>'sourceUrl'`);

/** Answer the #3486 URL-ownership lookup with these (sourceId, url) rows; every other `$queryRaw` gets []. */
function mockRawEventSourceUrls(rows: { sourceId: string; url: string }[]): void {
  vi.mocked(prisma.$queryRaw).mockImplementation(((strings: TemplateStringsArray) =>
    Promise.resolve(isSourceUrlLookup(strings) ? rows : [])) as never);
}

/** The bound values of each URL-ownership lookup made so far. */
function sourceUrlLookups(): unknown[][] {
  return vi.mocked(prisma.$queryRaw).mock.calls
    .filter(([strings]) => isSourceUrlLookup(strings as TemplateStringsArray))
    .map(([, ...values]) => values);
}

beforeEach(() => {
  vi.clearAllMocks();
  // Drop leftover `$queryRaw` Once values and per-test implementations.
  vi.mocked(prisma.$queryRaw).mockReset();
  vi.mocked(prisma.$queryRaw).mockResolvedValue([] as never);
  // `vi.clearAllMocks()` clears call history but does NOT drain `mockResolvedValueOnce`
  // queues. Drain `prisma.rawEvent.findMany` explicitly because the dedup-prefetch
  // path (Sentry JAVASCRIPT-NEXTJS-3 fix) added a new findMany call inside
  // `processRawEvents` that would consume any leftover Once entry from a
  // preceding test, scrambling the ordering for tests that seed multiple Onces.
  vi.mocked(prisma.rawEvent.findMany).mockReset();
  // Same Once-queue hygiene for `event.findMany` — `ensureKennelEventCache`
  // (issue #1287) added a per-kennel prefetch that runs before the
  // disambiguation lookup, so any leftover `mockResolvedValueOnce` from a
  // preceding test would now be consumed by the prefetch instead of the
  // intended caller.
  vi.mocked(prisma.event.findMany).mockReset();
  // Fingerprint mock impl can leak across tests because `vi.clearAllMocks()`
  // clears call history but does NOT restore the factory's default. A test
  // that swaps in a per-event `mockImplementation` (e.g. unique fingerprints
  // for batch-size assertions) would otherwise poison every subsequent test
  // that relies on the "fp_abc123" default.
  mockFingerprint.mockReset();
  mockFingerprint.mockReturnValue(DEFAULT_MOCK_FINGERPRINT);
  mockSourceFind.mockResolvedValue({
    trustLevel: 5,
    type: "HTML_SCRAPER",
    kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
  } as never);
  mockRawEventCreate.mockResolvedValue({ id: "raw_1" } as never);
  mockRawEventUpdate.mockResolvedValue({} as never);
  // Default fuzzy probe's same-source RawEvent lookup to empty so existing
  // tests are unaffected; per-test overrides exercise the same-source guard.
  vi.mocked(prisma.rawEvent.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.eventLink.upsert).mockResolvedValue({} as never);
  vi.mocked(prisma.eventLink.createMany).mockResolvedValue({ count: 0 });
  mockResolve.mockResolvedValue({ kennelId: "kennel_1", matched: true });
  // recomputeCanonical calls findMany once per successful upsert AFTER the
  // existing disambiguation findMany. Tests queue responses for the first
  // call via mockResolvedValueOnce; default fallthrough returns [] so
  // recomputeCanonical early-exits on length 0 and doesn't consume the
  // next test's queued response.
  mockEventFindMany.mockResolvedValue([] as never);
  // Same-sourceUrl date-correction probe (#1613 / #1648) defaults to "no match"
  // so existing tests are unaffected; per-test overrides exercise the
  // correction path itself.
  vi.mocked(prisma.event.findFirst).mockResolvedValue(null);
  vi.mocked(prisma.eventKennel.create).mockResolvedValue({} as never);
  // $transaction supports two call shapes: array of ops (returns Promise.all)
  // and callback (invoked with the tx client). The dual-write helper added
  // in #1023 step 2 uses the callback form, so we route through to the
  // top-level prisma mock for tests that assert on prisma.event.create etc.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  vi.mocked(prisma.$transaction).mockImplementation((input: any) => {
    if (typeof input === "function") return input(prisma);
    return Promise.all(input);
  });
});

describe("processRawEvents", () => {
  it("dedup prefetch issues exactly one rawEvent.findMany for the whole batch (Sentry JAVASCRIPT-NEXTJS-3)", async () => {
    // Regression test: the merge loop previously called `prisma.rawEvent.findFirst`
    // once per incoming event (Sentry flagged this as N+1). The fix collapses the
    // dedup into a single `rawEvent.findMany({ fingerprint: { in: [...] } })`
    // before the loop. Lock that in so no future change reintroduces the N+1.
    const findManyMock = vi.mocked(prisma.rawEvent.findMany);
    findManyMock.mockReset();
    // Default empty return covers the prefetch and any in-loop fuzzy probes.
    findManyMock.mockResolvedValue([] as never);
    mockEventFindMany.mockResolvedValue([] as never);
    mockEventCreate.mockResolvedValue({ id: "evt" } as never);
    // Queue exactly N=3 one-shot returns so no leftover Once entries can bleed
    // into the next test — `vi.clearAllMocks()` does not drain queues.
    mockFingerprint
      .mockReturnValueOnce("fp_a")
      .mockReturnValueOnce("fp_b")
      .mockReturnValueOnce("fp_c");

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01" }),
      buildRawEvent({ date: "2026-04-02" }),
      buildRawEvent({ date: "2026-04-03" }),
    ]);

    // Find the prefetch call — it's the one keyed by `fingerprint: { in: [...] }`.
    const dedupCalls = findManyMock.mock.calls.filter(
      ([args]) => (args as { where?: { fingerprint?: { in?: unknown } } })?.where?.fingerprint?.in !== undefined,
    );
    expect(dedupCalls).toHaveLength(1);
    expect(dedupCalls[0][0]).toMatchObject({
      where: { sourceId: "src_1", fingerprint: { in: ["fp_a", "fp_b", "fp_c"] } },
    });
  });

  it("isolates fingerprint-precompute errors per event (one bad event does not abort the batch)", async () => {
    // Regression for the Codex P1 in PR #1280: precomputing fingerprints
    // outside the per-event try/catch must not abort the whole batch when
    // one event throws. The bad event records a merge error; the good one
    // proceeds.
    mockRawEventFind.mockResolvedValue(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_good"));
    mockRawEventCreate.mockResolvedValueOnce({ id: "raw_good" } as never);
    // First event: fingerprint throws. Second event: fingerprint succeeds.
    mockFingerprint
      .mockImplementationOnce(() => { throw new Error("malformed event"); })
      .mockReturnValueOnce("fp_good");

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01" }),
      buildRawEvent({ date: "2026-04-02" }),
    ]);

    expect(result.created).toBe(1);
    expect(result.eventErrors).toBe(1);
    expect(result.mergeErrorDetails).toEqual([
      { fingerprint: "<fingerprint-error>", reason: "malformed event" },
    ]);
  });

  it("treats a duplicate fingerprint within the same batch as a dedup hit (in-memory write-back)", async () => {
    // Two events fingerprint to the same value. The first creates a new RawEvent;
    // the second iteration must see the just-created row via the in-memory map
    // and treat it as a duplicate — no second canonical Event is created.
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_first"));
    // mockReturnValueOnce (not mockReturnValue) so the implementation override
    // doesn't persist into the next test's default fingerprint.
    mockFingerprint.mockReturnValueOnce("fp_dup").mockReturnValueOnce("fp_dup");
    mockRawEventCreate.mockResolvedValueOnce({ id: "raw_first" } as never);
    // refreshExistingEvent on the dup-iter path reads the canonical event;
    // returning null short-circuits the refresh so the test focuses on dedup.
    vi.mocked(prisma.event.findUnique).mockResolvedValue(null as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01" }),
      buildRawEvent({ date: "2026-04-01" }),
    ]);
    expect(result.created).toBe(1);
    expect(result.skipped).toBe(1);
    expect(mockRawEventCreate).toHaveBeenCalledTimes(1);
  });

  it("skips event when fingerprint already exists (processed)", async () => {
    mockRawEventFind.mockResolvedValueOnce({ id: "existing", processed: true, eventId: "evt_1" } as never);
    const result = await processRawEvents("src_1", [buildRawEvent()]);
    expect(result.skipped).toBe(1);
    expect(result.created).toBe(0);
  });

  it("re-processes orphaned RawEvent (processed=false, eventId=null) after admin delete", async () => {
    mockRawEventFind.mockResolvedValueOnce({ id: "existing", processed: false, eventId: null } as never);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_new"));
    const result = await processRawEvents("src_1", [buildRawEvent()]);
    expect(result.created).toBe(1);
    expect(result.skipped).toBe(0);
  });

  it("creates new canonical event", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_1"));

    const result = await processRawEvents("src_1", [buildRawEvent()]);
    expect(result.created).toBe(1);
    expect(mockEventCreate).toHaveBeenCalledTimes(1);
    // The mark-processed write is now batched into one raw SQL after the
    // loop (see the "batches the mark-processed flush" describe block at
    // the bottom of this file).
  });

  it("dual-writes primary EventKennel alongside the new Event (#1023 step 2)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce({ id: "evt_dw", kennelId: "kennel_1" } as never);

    await processRawEvents("src_1", [buildRawEvent()]);

    // Nested write: event.create receives an `eventKennels: { create: ... }`
    // payload so Prisma writes both rows in one round-trip.
    expect(mockEventCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        kennelId: "kennel_1",
        eventKennels: { create: { kennelId: "kennel_1", isPrimary: true } },
      }),
    });
  });

  describe("secondary co-host EventKennel writes (#1023 step 3)", () => {
    // The current adapter codemod emits `kennelTags: [singleTag]` everywhere
    // — multi-tag emission is gated to step 4's `matchConfigPatterns`
    // arrayification. These tests synthesize multi-tag input directly via
    // buildRawEvent to lock in the secondary-write behavior NOW so step 4
    // doesn't have to be the first real exercise of the path.
    beforeEach(() => {
      vi.mocked(prisma.eventKennel.upsert).mockResolvedValue({} as never);
    });

    it("writes secondary EventKennel rows for each additional resolved tag", async () => {
      mockRawEventFind.mockResolvedValueOnce(null);
      mockEventFindMany.mockResolvedValueOnce([] as never);
      mockEventCreate.mockResolvedValueOnce({ id: "evt_co", kennelId: "kennel_1" } as never);
      // Primary "primary" → kennel_1; secondary "co-host" → kennel_2
      mockResolve.mockReset();
      mockResolve.mockImplementation(async (tag: string) => {
        if (tag === "co-host") return { kennelId: "kennel_2", matched: true };
        return { kennelId: "kennel_1", matched: true };
      });

      await processRawEvents("src_1", [buildRawEvent({ kennelTags: ["primary", "co-host"] })]);

      expect(vi.mocked(prisma.eventKennel.upsert)).toHaveBeenCalledWith({
        where: { eventId_kennelId: { eventId: "evt_co", kennelId: "kennel_2" } },
        create: { eventId: "evt_co", kennelId: "kennel_2", isPrimary: false },
        update: {},
      });
    });

    it("skips a secondary tag that resolves to the primary kennel (no duplicate)", async () => {
      mockRawEventFind.mockResolvedValueOnce(null);
      mockEventFindMany.mockResolvedValueOnce([] as never);
      mockEventCreate.mockResolvedValueOnce({ id: "evt_dup", kennelId: "kennel_1" } as never);
      // Both tags resolve to the same kennel_1 — secondary upsert must NOT fire.
      mockResolve.mockResolvedValue({ kennelId: "kennel_1", matched: true });

      await processRawEvents("src_1", [buildRawEvent({ kennelTags: ["alias-a", "alias-b"] })]);

      expect(vi.mocked(prisma.eventKennel.upsert)).not.toHaveBeenCalled();
    });

    it("skips an unresolved secondary tag without failing the event", async () => {
      mockRawEventFind.mockResolvedValueOnce(null);
      mockEventFindMany.mockResolvedValueOnce([] as never);
      mockEventCreate.mockResolvedValueOnce({ id: "evt_unmatched", kennelId: "kennel_1" } as never);
      mockResolve.mockReset();
      mockResolve.mockImplementation(async (tag: string) => {
        if (tag === "unknown") return { kennelId: null, matched: false };
        return { kennelId: "kennel_1", matched: true };
      });

      const result = await processRawEvents("src_1", [
        buildRawEvent({ kennelTags: ["primary", "unknown"] }),
      ]);

      expect(result.created).toBe(1);
      expect(vi.mocked(prisma.eventKennel.upsert)).not.toHaveBeenCalled();
    });
  });

  it("updates existing event when trust level is >=", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([{ id: "evt_1", trustLevel: 5 }] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    const result = await processRawEvents("src_1", [buildRawEvent()]);
    expect(result.updated).toBe(1);
    expect(mockEventUpdate).toHaveBeenCalled();
  });

  describe("a repeating calendar entry over a run another source posted (#3782)", () => {
    const posted = {
      id: "evt_posted", trustLevel: 5, status: "CONFIRMED", isCanonical: true, adminCancelledAt: null, date: new Date("2026-05-23T12:00:00Z"),
      title: "Trail #2579", description: "Bring a vessel", startTime: "10:00", endTime: "13:00", haresText: null, cost: null,
    };
    const scheduleRow = (overrides?: Partial<RawEventData>) => buildRawEvent({
      date: "2026-05-23", title: "FEH3 Trail", description: "Usual schedule", startTime: "15:00", endTime: "18:00", cost: "$5",
      runNumber: undefined, hares: undefined, location: undefined, sourceUrl: undefined, recurringSeriesId: "series_1", ...overrides,
    });
    /** Merge `event` over `posted`; `others` are the other sources' posted-run rows the lookup finds. */
    async function mergeOver(event: RawEventData, others: { id: string }[], row: Record<string, unknown> = posted) {
      mockEventFindMany.mockResolvedValue([row] as never);
      mockEventUpdate.mockResolvedValue({ ...row } as never);
      vi.mocked(prisma.$queryRaw).mockResolvedValue(others as never);
      await processRawEvents("src_1", [event]);
      return mockEventUpdate.mock.calls.map(([args]) => args.data as Record<string, unknown>)
        .filter((data) => !("isCanonical" in data));
    }

    it("only fills what is empty", async () => {
      expect(await mergeOver(scheduleRow(), [{ id: "raw_meetup" }])).toEqual([{ cost: "$5" }]);
    });

    it("treats placeholder hares as none", async () => {
      expect(await mergeOver(scheduleRow({ hares: "TBD" }), [{ id: "raw_meetup" }])).toEqual([{ cost: "$5" }]);
    });

    it("turns a cancelled run back on", async () => {
      const updates = await mergeOver(scheduleRow(), [{ id: "raw_meetup" }], { ...posted, status: "CANCELLED", cost: "$5" });
      expect(updates).toEqual([{ status: "CONFIRMED" }]);
    });

    it("still updates a run no other source has posted", async () => {
      const [update] = await mergeOver(scheduleRow(), []);
      expect(update).toMatchObject({ description: "Usual schedule", startTime: "15:00", endTime: "18:00" });
    });

    it.each([
      ["names hares", { hares: "Cow Poke" }],
      ["has a run number", { runNumber: 2579 }],
      ["is not part of a series", { recurringSeriesId: undefined }],
      ["is an override of a one-off entry", { recurringSeriesId: "" }],
    ])("still updates, without a lookup, when the entry %s", async (_label, overrides) => {
      const [update] = await mergeOver(scheduleRow(overrides), [{ id: "raw_meetup" }]);
      expect(update).toMatchObject({ startTime: "15:00" });
      const sql = vi.mocked(prisma.$queryRaw).mock.calls.map(([strings]) => (strings as TemplateStringsArray).join(""));
      expect(sql.filter((q) => q.includes('r."sourceId" <>'))).toEqual([]);
    });

    it("still updates when its source has the higher trust", async () => {
      const [update] = await mergeOver(scheduleRow(), [{ id: "raw_meetup" }], { ...posted, trustLevel: 4 });
      expect(update).toMatchObject({ startTime: "15:00" });
    });
  });

  it("persists locationStreet on its own when adapter emits address-only (#1579 OKissMe)", async () => {
    // OKissMe H3 has rows where `Location` (col D) is blank but `Address`
    // (col E) is populated — and vice versa. The merge UPDATE path must
    // accept `locationStreet` independently of `location`. Pre-fix the
    // locationStreet write was nested inside the `event.location !== undefined`
    // branch, so address-only updates silently dropped the street.
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([{
      id: "evt_addr_only",
      trustLevel: 5,
      locationName: "Orlando",
      locationStreet: null,
    }] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    // Address-only update: `location` undefined (preserve existing
    // locationName), but `locationStreet` defined.
    await processRawEvents("src_1", [buildRawEvent({
      location: undefined,
      locationStreet: "215 Chapin St, Ann Arbor, MI, 48103",
    })]);

    const update = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_addr_only",
    );
    expect(update).toBeDefined();
    const data = (update![0] as { data: Record<string, unknown> }).data;
    expect(data).toHaveProperty(
      "locationStreet",
      "215 Chapin St, Ann Arbor, MI, 48103",
    );
    // locationName must NOT have been touched — `location: undefined` means
    // preserve.
    expect(data.locationName).toBeUndefined();
  });

  it("explicit-clears stale locationName / haresText / coords / city when adapter emits null (#1516/#1521 WS6)", async () => {
    // Pre-WS6, an adapter passing `location: undefined` made the merge UPDATE
    // skip the field — so a previously stored "Monday night - 4pm" (Auckland
    // Hussies #1516) or "Hare required!" (Capital H3 #1521) survived
    // indefinitely. WS6 lets adapters emit `null` to force a clear. The clear
    // must also propagate to lat/lng + locationCity so a row that lost its
    // venue doesn't keep a stale pin pointing at the old address (Codex
    // round-2 finding).
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([{
      id: "evt_clear",
      trustLevel: 5,
      locationName: "stale annotation",
      locationStreet: "6 Stale Street",
      locationAddress: "https://maps.example.com/stale",
      haresText: "Hare required!",
      latitude: -36.85,
      longitude: 174.77,
      locationCity: "Auckland",
    }] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [buildRawEvent({ location: null, hares: null })]);

    expect(mockEventUpdate).toHaveBeenCalled();
    const update = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_clear",
    );
    expect(update).toBeDefined();
    const data = (update![0] as { data: Record<string, unknown> }).data;
    // Text fields cleared (the original Codex round-1 finding).
    expect(data).toHaveProperty("locationName", null);
    expect(data).toHaveProperty("locationStreet", null);
    expect(data).toHaveProperty("haresText", null);
    // Coords + city must also clear (Codex round-2 finding) so the event
    // doesn't render a stale pin against the deleted address.
    expect(data).toHaveProperty("latitude", null);
    expect(data).toHaveProperty("longitude", null);
    expect(data).toHaveProperty("locationCity", null);
    // Map URL must also clear (Codex round-3 finding) so the UI can't link to
    // the stale pin via `locationAddress`.
    expect(data).toHaveProperty("locationAddress", null);
  });

  it("does not full-update when trust level is lower, but enriches NULL fields", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    // Existing event has trust 8; source trust is 5. All user-facing fields
    // are null/undefined so the lower-trust enrichment path fills them.
    mockEventFindMany.mockResolvedValueOnce([{ id: "evt_1", trustLevel: 8 }] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_1"));

    const result = await processRawEvents("src_1", [buildRawEvent()]);
    // updated is 1 (the matched-event counter at line 850). The enrichment
    // path fires an update call but doesn't double-count.
    expect(result.updated).toBe(1);
    // The enrichment update fills NULL canonical fields: description/hares/
    // location/startTime, and — since #2130 — title + runNumber when the
    // canonical lacks them (the existing event here has null title/runNumber).
    // It must still NOT do a full-update write like `trustLevel`.
    const enrichCall = mockEventUpdate.mock.calls.find(
      (call: unknown[]) => (call[0] as { data?: { description?: string } })?.data?.description,
    );
    expect(enrichCall).toBeDefined();
    const enrichData = (enrichCall![0] as { data: Record<string, unknown> }).data;
    expect(enrichData).toHaveProperty("description");
    // #2130 — title + runNumber backfill when the canonical's are null.
    expect(enrichData).toHaveProperty("title", "Valentine's Day Trail");
    expect(enrichData).toHaveProperty("runNumber", 2100);
    expect(enrichData).not.toHaveProperty("trustLevel");
  });

  it("higher-trust enrichment source writes coords onto a no-coords canonical event (NSWHHH dual-source)", async () => {
    // NSWHHH ships two sources: the hareline sheet (trust 7, no venue/coords)
    // and the website (trust 8, venue + map coords). When the higher-trust
    // website merges, it takes the full-update path and writes lat/lng. (As of
    // the enrichment-coords fix the lower-trust path also backfills coords — see
    // the "lower-trust enrichment backfills coords" test below — but the
    // higher-trust write is still exercised here.)
    mockSourceFind.mockResolvedValueOnce(sourceRow({
      trustLevel: 8,
      type: "HTML_SCRAPER",
      kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
    }));
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([{
      id: "evt_nsw",
      trustLevel: 7,
      locationName: null,
      locationAddress: null,
      latitude: null,
      longitude: null,
    }] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_nsw"));

    await processRawEvents("src_web", [buildRawEvent({
      location: "Bay Road Reserve, Bay Rd, Waverton",
      locationUrl: "https://maps.app.goo.gl/iiY2q5avvkBvBchS6",
      latitude: -33.837524,
      longitude: 151.196929,
    })]);

    const update = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_nsw",
    );
    expect(update).toBeDefined();
    const data = (update![0] as { data: Record<string, unknown> }).data;
    // Coords + map URL land (the whole point of the website source).
    expect(data).toHaveProperty("latitude", -33.837524);
    expect(data).toHaveProperty("longitude", 151.196929);
    expect(data.locationAddress).toContain("maps.app.goo.gl");
    // locationName lands too (sanitizeLocation may trim street fragments).
    expect(data.locationName).toContain("Bay Road Reserve");
  });

  it("lower-trust enrichment backfills coords/map URL onto a coordless canonical event", async () => {
    // The enrichment branch fills NULL canonical fields from a lower-trust source.
    // Coords + map URL must enrich like locationName: a coord-bearing secondary
    // (trust 5) should fill lat/lng/locationAddress when the higher-trust primary
    // (trust 8) created the event without them — so dual-source kennels no longer
    // have to make the coord source out-trust the other (the #1917 workaround).
    mockSourceFind.mockResolvedValueOnce(sourceRow({
      trustLevel: 5,
      type: "HTML_SCRAPER",
      kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
    }));
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([{
      id: "evt_coordless",
      trustLevel: 8,
      locationName: null,
      locationAddress: null,
      locationCity: null,
      latitude: null,
      longitude: null,
    }] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_coordless"));

    await processRawEvents("src_low", [buildRawEvent({
      location: "Bay Road Reserve, Waverton",
      locationUrl: "https://maps.app.goo.gl/iiY2q5avvkBvBchS6",
      latitude: -33.837524,
      longitude: 151.196929,
    })]);

    const update = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_coordless",
    );
    expect(update).toBeDefined();
    const data = (update![0] as { data: Record<string, unknown> }).data;
    expect(data).toHaveProperty("latitude", -33.837524);
    expect(data).toHaveProperty("longitude", 151.196929);
    expect(data.locationAddress).toContain("maps.app.goo.gl");
    // reverseGeocode is mocked to null in this file → locationCity not asserted.
  });

  it("lower-trust enrichment does NOT overwrite existing coords / map URL", async () => {
    // Fill-only: when the canonical Event already has coords (from a higher-trust
    // source), a lower-trust source with *different* coords must not clobber them
    // — but it may still fill a genuinely-null field (here, description).
    mockSourceFind.mockResolvedValueOnce(sourceRow({
      trustLevel: 5,
      type: "HTML_SCRAPER",
      kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
    }));
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([{
      id: "evt_hascoords",
      trustLevel: 8,
      locationName: "Existing Venue",
      locationAddress: "https://maps.example.com/existing",
      locationCity: "Sydney",
      latitude: -10,
      longitude: 20,
      description: null,
    }] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_hascoords"));

    await processRawEvents("src_low", [buildRawEvent({
      description: "A fresh write-up",
      location: "Different Place",
      locationUrl: "https://maps.app.goo.gl/different",
      latitude: 51.5,
      longitude: -0.12,
    })]);

    const update = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_hascoords",
    );
    expect(update).toBeDefined();
    const data = (update![0] as { data: Record<string, unknown> }).data;
    // The fillable null field is enriched...
    expect(data).toHaveProperty("description", "A fresh write-up");
    // ...but the existing higher-trust coords / map URL are NOT touched.
    expect(data).not.toHaveProperty("latitude");
    expect(data).not.toHaveProperty("longitude");
    expect(data).not.toHaveProperty("locationAddress");
  });

  // #1950 — endTime + cost were the last two enrichable fields the lower-trust
  // enrich branch omitted (the higher-trust full-update branch always wrote
  // them). A lower-trust co-covering source must fill them when the higher-trust
  // owner left them NULL — EWH3 #1521: Hash Rego (trust 8) carried cost "$10"
  // but the trust-9 WordPress source owned the canonical with cost=null, so the
  // $10 never surfaced. Fill-only: a non-NULL canonical value is never clobbered.
  it.each([
    ["cost", { cost: "$10" } as const, "$10"],
    ["endTime", { endTime: "21:30" } as const, "21:30"],
  ])("lower-trust enrichment fills a NULL canonical %s (#1950)", async (field, override, expected) => {
    mockSourceFind.mockResolvedValueOnce(sourceRow({
      trustLevel: 5,
      type: "HTML_SCRAPER",
      kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
    }));
    mockRawEventFind.mockResolvedValueOnce(null);
    // Higher-trust owner (trust 8) left cost + endTime NULL; source is trust 5.
    mockEventFindMany.mockResolvedValueOnce([{
      id: "evt_fill",
      trustLevel: 8,
      cost: null,
      endTime: null,
    }] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_fill"));

    await processRawEvents("src_low", [buildRawEvent(override)]);

    const update = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_fill",
    );
    expect(update).toBeDefined();
    const data = (update![0] as { data: Record<string, unknown> }).data;
    expect(data).toHaveProperty(field, expected);
  });

  it.each([
    ["cost", { cost: "$10" } as const],
    ["endTime", { endTime: "21:30" } as const],
  ])("lower-trust enrichment does NOT override a non-NULL canonical %s (#1950)", async (field, override) => {
    mockSourceFind.mockResolvedValueOnce(sourceRow({
      trustLevel: 5,
      type: "HTML_SCRAPER",
      kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
    }));
    mockRawEventFind.mockResolvedValueOnce(null);
    // Higher-trust owner (trust 8) already set cost + endTime; a NULL description
    // guarantees the enrich update still fires so we can inspect its payload.
    mockEventFindMany.mockResolvedValueOnce([{
      id: "evt_keep",
      trustLevel: 8,
      cost: "$5",
      endTime: "20:00",
      description: null,
    }] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_keep"));

    await processRawEvents("src_low", [buildRawEvent(override)]);

    const update = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_keep",
    );
    expect(update).toBeDefined();
    const data = (update![0] as { data: Record<string, unknown> }).data;
    // The fillable NULL field (description) enriches, proving the update fired...
    expect(data).toHaveProperty("description");
    // ...but the non-NULL higher-trust value is left untouched.
    expect(data).not.toHaveProperty(field);
  });

  // #2395 / Codex review — when a lower-trust source backfills BOTH a missing
  // startTime and an endTime in one pass, the endTime guard must screen against
  // the just-enriched start (13:30), not the still-null existing start. An
  // inverted 13:30 → 09:00 pair must be rejected for endTime while startTime fills.
  it("rejects an enriched endTime that inverts the same-pass enriched startTime (#2395)", async () => {
    mockSourceFind.mockResolvedValueOnce(sourceRow({
      trustLevel: 5,
      type: "HTML_SCRAPER",
      kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
    }));
    mockRawEventFind.mockResolvedValueOnce(null);
    // Higher-trust owner left BOTH startTime and endTime NULL.
    mockEventFindMany.mockResolvedValueOnce([{
      id: "evt_inv",
      trustLevel: 8,
      startTime: null,
      endTime: null,
    }] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_inv"));

    await processRawEvents("src_low", [buildRawEvent({ startTime: "13:30", endTime: "09:00" })]);

    const update = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_inv",
    );
    expect(update).toBeDefined();
    const data = (update![0] as { data: Record<string, unknown> }).data;
    // startTime backfills, but the inverted endTime is rejected.
    expect(data).toHaveProperty("startTime", "13:30");
    expect(data).not.toHaveProperty("endTime");
  });

  it("enriches the endTime of a row that ends on a later day (#2438)", async () => {
    mockSourceFind.mockResolvedValueOnce(sourceRow({
      trustLevel: 5,
      type: "HTML_SCRAPER",
      kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
    }));
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_camp", trustLevel: 8, startTime: "14:00", endTime: null },
    ] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_camp"));

    await processRawEvents("src_low", [
      buildRawEvent({ date: "2026-08-14", endDate: "2026-08-16", startTime: "14:00", endTime: "11:00" }),
    ]);

    const update = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_camp",
    );
    expect((update![0] as { data: Record<string, unknown> }).data).toHaveProperty("endTime", "11:00");
  });

  it("lower-trust enrichment does NOT clobber an earlier same-batch fill (#1950 shared-cache patch)", async () => {
    // Two lower-trust raws in ONE batch both match the same canonical (shared
    // runNumber + startTime → the matcher re-matches the second onto the first).
    // The first fills cost+endTime onto the NULL canonical; the second carries
    // DIFFERENT values. Without patching the shared per-batch cache after the
    // enrich UPDATE, the second raw reads the stale pre-fill row and clobbers
    // the value — patchSharedEventCaches keeps the fill-only invariant honest.
    mockSourceFind.mockResolvedValue(sourceRow({
      trustLevel: 5,
      type: "HTML_SCRAPER",
      kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
    }));
    mockFingerprint.mockReturnValueOnce("fp_a").mockReturnValueOnce("fp_b");
    mockRawEventFind.mockResolvedValue(null);
    // Higher-trust owner (trust 8) left cost + endTime NULL.
    mockEventFindMany.mockResolvedValueOnce([{
      id: "evt_batch",
      trustLevel: 8,
      cost: null,
      endTime: null,
      startTime: "14:00",
      runNumber: 2100,
      sourceUrl: "https://example.com/#past",
      title: "Trail",
      description: null,
      parentEventId: null,
      isSeriesParent: false,
    }] as never);
    // Echo each enrich UPDATE back as the merged row so the shared-cache patch
    // carries the filled value into the second raw's match.
    mockEventUpdate.mockImplementation(((args: unknown) => {
      const { where, data } = args as { where: { id: string }; data: Record<string, unknown> };
      return eventRow(where.id, {
        trustLevel: 8,
        startTime: "14:00",
        runNumber: 2100,
        sourceUrl: "https://example.com/#past",
        title: "Trail",
        parentEventId: null,
        isSeriesParent: false,
        cost: null,
        endTime: null,
        description: null,
        ...data,
      });
    }) as never);

    await processRawEvents("src_low", [
      buildRawEvent({ date: "2026-03-08", runNumber: 2100, startTime: "14:00", cost: "$10", endTime: "21:30", sourceUrl: "https://example.com/#past" }),
      buildRawEvent({ date: "2026-03-08", runNumber: 2100, startTime: "14:00", cost: "$20", endTime: "22:30", sourceUrl: "https://example.com/#future" }),
    ]);

    const costWrites = mockEventUpdate.mock.calls.map(
      (c: unknown[]) => (c[0] as { data: { cost?: unknown } }).data.cost,
    );
    // The first raw fills $10; the second's $20 must never reach the DB.
    expect(costWrites).toContain("$10");
    expect(costWrites).not.toContain("$20");
  });

  it("does NOT backfill coords/map URL when the lower-trust venue differs from the existing name (#1919)", async () => {
    // Venue-compatibility gate: a fuzzy/stale lower-trust match carrying a
    // DIFFERENT venue must not pin its coords under the higher-trust venue name
    // (silent map/name mismatch — Codex adversarial review). Coords are null
    // here, so ONLY the venue gate can block the backfill.
    mockSourceFind.mockResolvedValueOnce(sourceRow({
      trustLevel: 5,
      type: "HTML_SCRAPER",
      kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
    }));
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([{
      id: "evt_named",
      trustLevel: 8,
      locationName: "Higher-Trust Venue",
      locationAddress: null,
      locationCity: null,
      latitude: null,
      longitude: null,
      description: null,
    }] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_named"));

    await processRawEvents("src_low", [buildRawEvent({
      description: "fresh writeup",
      location: "A Totally Different Place",
      locationUrl: "https://maps.app.goo.gl/different",
      latitude: 51.5,
      longitude: -0.12,
    })]);

    const update = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_named",
    );
    expect(update).toBeDefined();
    const data = (update![0] as { data: Record<string, unknown> }).data;
    // Other null fields still enrich...
    expect(data).toHaveProperty("description", "fresh writeup");
    // ...but the mismatched venue's coords / map URL are NOT attached, and the
    // higher-trust venue name is left untouched.
    expect(data).not.toHaveProperty("latitude");
    expect(data).not.toHaveProperty("longitude");
    expect(data).not.toHaveProperty("locationAddress");
    expect(data).not.toHaveProperty("locationName");
  });

  it("resolves coords by geocoding the venue (not direct lat/lng) + fills map URL & locationCity", async () => {
    // Exercises the resolveCoords path that derives coords from the venue string
    // via geocodeVenue (not raw lat/lng), the map-URL backfill, and the
    // reverse-geocode locationCity fill (CodeRabbit nitpick). Venue is null on
    // the canonical → venue-compatible, so name + pin fill from this source.
    // (extractCoordsFromMapsUrl is stubbed to null in this file, so the goo.gl
    // URL yields no coords — coords must come from geocodeVenue.)
    const { geocodeVenue, reverseGeocode } = await import("@/lib/geo");
    vi.mocked(geocodeVenue).mockResolvedValueOnce({ lat: 51.5, lng: -0.12, formattedAddress: "London, UK" } as never);
    vi.mocked(reverseGeocode).mockResolvedValueOnce("London");
    mockSourceFind.mockResolvedValueOnce(sourceRow({
      trustLevel: 5,
      type: "HTML_SCRAPER",
      kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
    }));
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([{
      id: "evt_urlcoords",
      trustLevel: 8,
      locationName: null,
      locationAddress: null,
      locationCity: null,
      latitude: null,
      longitude: null,
    }] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_urlcoords"));

    await processRawEvents("src_low", [buildRawEvent({
      location: "Some Venue",
      locationUrl: "https://maps.app.goo.gl/somewhere",
    })]);

    const update = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_urlcoords",
    );
    expect(update).toBeDefined();
    const data = (update![0] as { data: Record<string, unknown> }).data;
    expect(data).toHaveProperty("latitude", 51.5);
    expect(data).toHaveProperty("longitude", -0.12);
    expect(data.locationAddress).toContain("goo.gl");
    expect(data).toHaveProperty("locationCity", "London");
  });

  it("lower-trust enrichment recomposes dateUtc when backfilling startTime (#1654)", async () => {
    // SeaMon Trail #556 shape: higher-trust GSheets created the row without a
    // startTime (so dateUtc = eventDate = UTC noon). Lower-trust GCal later
    // enriches startTime="17:30" — pre-fix the enrichData included only
    // startTime, leaving dateUtc stale at noon-UTC and producing the
    // card/detail mismatch in the renderer. The fix recomposes dateUtc here.
    mockRawEventFind.mockResolvedValueOnce(null);
    // Existing event: trust 8, no startTime, no timezone yet (timezone is set
    // alongside dateUtc on the recompose so we exercise the timezone-write).
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_seamon", trustLevel: 8, startTime: null, timezone: null },
    ] as never);
    mockEventUpdate.mockResolvedValue({ id: "evt_seamon" } as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({
        date: "2026-05-25",
        startTime: "17:30",
        // The test's source mock has trustLevel: 5, lower than the existing 8,
        // forcing the enrichment branch.
      }),
    ]);
    expect(result.updated).toBe(1);

    const enrichCall = mockEventUpdate.mock.calls.find(
      (call: unknown[]) => (call[0] as { data?: { startTime?: string } })?.data?.startTime === "17:30",
    );
    expect(enrichCall).toBeDefined();
    const enrichData = (enrichCall![0] as { data: Record<string, unknown> }).data;
    expect(enrichData.startTime).toBe("17:30");
    expect(enrichData.dateUtc).toBeInstanceOf(Date);
    // Composed UTC should NOT equal noon-UTC of the event date (the stale
    // fallback). The exact value depends on the kennel's timezone; the
    // critical assertion is "not equal to noon-UTC of the date".
    const noonUtc = new Date("2026-05-25T12:00:00.000Z").getTime();
    expect((enrichData.dateUtc as Date).getTime()).not.toBe(noonUtc);
    // Timezone is written alongside dateUtc when existingEvent.timezone was null.
    expect(enrichData).toHaveProperty("timezone");
  });

  it("lower-trust enrichment leaves dateUtc untouched when the existing row already has a startTime (#1654)", async () => {
    // Don't trample a previously-correct dateUtc: when the canonical row
    // already carries a startTime, enrichment must NOT backfill startTime
    // (the `!existingEvent.startTime` guard) and therefore must NOT touch
    // dateUtc either.
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_existing", trustLevel: 8, startTime: "17:30", timezone: "America/Los_Angeles" },
    ] as never);
    mockEventUpdate.mockResolvedValue({ id: "evt_existing" } as never);

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-05-25", startTime: "10:00" }),
    ]);

    // The startTime enrichment path should NOT fire (existing.startTime is
    // already set), and consequently no dateUtc rewrite should be queued.
    const dateUtcCall = mockEventUpdate.mock.calls.find(
      (call: unknown[]) => "dateUtc" in ((call[0] as { data?: Record<string, unknown> })?.data ?? {}),
    );
    expect(dateUtcCall).toBeUndefined();
  });

  it("tracks unmatched kennel tags", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockResolve.mockResolvedValueOnce({ kennelId: null, matched: false });

    const result = await processRawEvents("src_1", [buildRawEvent({ kennelTags: ["UNKNOWN" ]})]);
    expect(result.unmatched).toEqual(["UNKNOWN"]);
  });

  it("deduplicates unmatched tags", async () => {
    mockRawEventFind.mockResolvedValue(null);
    mockResolve.mockResolvedValue({ kennelId: null, matched: false });

    const result = await processRawEvents("src_1", [
      buildRawEvent({ kennelTags: ["UNKNOWN" ]}),
      buildRawEvent({ kennelTags: ["UNKNOWN" ]}),
    ]);
    expect(result.unmatched).toEqual(["UNKNOWN"]);
  });

  it("continues processing after individual event error", async () => {
    // Dedup prefetch returns no matches for either fingerprint — both events
    // are new and pass into `processNewRawEvent`. The first iteration's
    // RawEvent insert throws; the per-event try/catch in `processRawEvents`
    // must swallow it and let the second iteration proceed. (The pre-N+1-fix
    // version of this test threw from `findFirst` per iteration; that path no
    // longer exists — dedup is now a single batch prefetch outside the loop.)
    mockRawEventFind.mockResolvedValue(null);
    mockRawEventCreate.mockRejectedValueOnce(new Error("DB error"));
    mockRawEventCreate.mockResolvedValueOnce({ id: "raw_2" } as never);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_1"));
    mockFingerprint.mockReturnValueOnce("fp_1").mockReturnValueOnce("fp_2");

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-02-14" }),
      buildRawEvent({ date: "2026-02-15" }),
    ]);
    expect(result.created).toBe(1);
  });

  it("handles empty events array", async () => {
    const result = await processRawEvents("src_1", []);
    expect(result).toEqual({
      created: 0, createdEventIds: [], updated: 0, skipped: 0, blocked: 0, restored: 0,
      unmatched: [], blockedTags: [], eventErrors: 0, eventErrorMessages: [],
      mergeErrorDetails: [], sampleBlocked: [], sampleSkipped: [],
      archiveCutoffDropped: 0, archiveCorrectionSkipped: 0,
    });
  });

  it("parses date correctly as UTC noon", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_1"));

    await processRawEvents("src_1", [buildRawEvent({ date: "2026-02-14" })]);

    const createCall = mockEventCreate.mock.calls[0][0] as { data: { date: Date } };
    const date = createCall.data.date;
    expect(date.getUTCHours()).toBe(12);
    expect(date.getUTCMinutes()).toBe(0);
    expect(date.getUTCDate()).toBe(14);
  });

  it("links RawEvent to existing Event after update", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([{ id: "evt_existing", trustLevel: 3 }] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    const result = await processRawEvents("src_1", [buildRawEvent()]);
    expect(result.updated).toBe(1);
    // The mark-processed write is now batched (see the dedicated test below).
  });

  it("never writes locationCity for HARRIER_CENTRAL sources on create (#471)", async () => {
    mockSourceFind.mockResolvedValue({
      trustLevel: 5,
      type: "HARRIER_CENTRAL",
      kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
    } as never);
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_new"));

    await processRawEvents("src_1", [
      buildRawEvent({ location: "Sobu line, West exit", kennelTags: ["tokyo-h3" ]}),
    ]);

    expect(mockEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ locationCity: null }),
      }),
    );
  });

  it("clears existing runNumber when adapter emits null (HC social re-scrape #892)", async () => {
    // Existing canonical event was previously stored with runNumber=2100 (a
    // social that wrongly inherited a numbered-run value before #892). HC
    // adapter now emits runNumber=null for eventNumber<=0; merge UPDATE must
    // overwrite, not preserve, so the user-visible "#0/#2100" regression goes
    // away on next scrape — not just for newly-created events.
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_social", trustLevel: 5, runNumber: 2100 },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [buildRawEvent({ runNumber: null })]);

    const updateCall = mockEventUpdate.mock.calls[0]?.[0] as { data: Record<string, unknown> };
    expect(updateCall.data.runNumber).toBeNull();
  });

  it("preserves existing runNumber when adapter omits the field (undefined)", async () => {
    // Symmetric guard: many adapters never emit runNumber. They must not
    // accidentally clear an existing value.
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_existing", trustLevel: 5, runNumber: 1234 },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [buildRawEvent({ runNumber: undefined })]);

    const updateCall = mockEventUpdate.mock.calls[0]?.[0] as { data: Record<string, unknown> };
    expect(updateCall.data).not.toHaveProperty("runNumber");
  });

  it("preserves existing locationCity for HARRIER_CENTRAL sources on update (#471)", async () => {
    // On UPDATE we never touch locationCity for canonical-location sources. If a non-HC
    // source previously populated city for this canonical event (cross-source merge),
    // an HC scrape must not wipe it.
    mockSourceFind.mockResolvedValue({
      trustLevel: 5,
      type: "HARRIER_CENTRAL",
      kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
    } as never);
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_existing", trustLevel: 5, locationCity: "Tokyo" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ location: "Sobu line, West exit", kennelTags: ["tokyo-h3" ]}),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0]?.[0] as { data: Record<string, unknown> };
    expect(updateCall).toBeDefined();
    expect(updateCall.data).not.toHaveProperty("locationCity");
  });
});

describe("source-kennel guard", () => {
  it("blocks event when resolved kennel is not linked to source", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockResolve.mockResolvedValueOnce({ kennelId: "kennel_other", matched: true });
    // Source is only linked to kennel_1 (default mock)

    const result = await processRawEvents("src_1", [buildRawEvent({ kennelTags: ["OtherH3" ]})]);
    expect(result.blocked).toBe(1);
    expect(result.blockedTags).toEqual(["OtherH3"]);
    expect(result.created).toBe(0);
    expect(mockEventCreate).not.toHaveBeenCalled();
  });

  it("allows event when resolved kennel IS linked to source", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_1"));
    // kennel_1 is in the linked set (default mock)

    const result = await processRawEvents("src_1", [buildRawEvent()]);
    expect(result.blocked).toBe(0);
    expect(result.created).toBe(1);
  });

  it("deduplicates blocked tags", async () => {
    mockRawEventFind.mockResolvedValue(null);
    mockResolve.mockResolvedValue({ kennelId: "kennel_other", matched: true });
    mockFingerprint.mockReturnValueOnce("fp_1").mockReturnValueOnce("fp_2");

    const result = await processRawEvents("src_1", [
      buildRawEvent({ kennelTags: ["OtherH3" ]}),
      buildRawEvent({ kennelTags: ["OtherH3" ]}),
    ]);
    expect(result.blocked).toBe(2);
    expect(result.blockedTags).toEqual(["OtherH3"]);
  });

  it("fetches source metadata + linked kennels in a single query per batch", async () => {
    // Issue #1288: source + sourceKennel reads were collapsed via Prisma
    // `include`. The merge pipeline must hit the database once for source
    // metadata regardless of batch size, and the request must pull the
    // linked `kennels` relation in the same round-trip.
    mockRawEventFind.mockResolvedValue(null);
    mockEventFindMany.mockResolvedValue([] as never);
    mockEventCreate.mockResolvedValue(eventRow("evt_1"));
    mockFingerprint.mockReturnValueOnce("fp_1").mockReturnValueOnce("fp_2");

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-02-14" }),
      buildRawEvent({ date: "2026-02-15" }),
    ]);
    expect(mockSourceFind).toHaveBeenCalledTimes(1);
    expect(mockSourceFind).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "src_1" },
        select: expect.objectContaining({
          kennels: { select: { kennelId: true, kennel: expect.objectContaining({ select: expect.objectContaining({ kennelCode: true, region: true }) }) } },
        }),
      }),
    );
  });
});

describe("linked kennel data (Sentry JAVASCRIPT-NEXTJS-3)", () => {
  it("reads linked kennels' data with the source instead of once per kennel", async () => {
    const kennel = (id: string, shortName: string) => ({
      kennelCode: id, shortName, fullName: null, region: "Chicago, IL",
      latitude: null, longitude: null, country: "US", regionRef: null, aliases: [],
    });
    mockSourceFind.mockResolvedValue(sourceRow({
      trustLevel: 5,
      type: "HTML_SCRAPER",
      kennels: [
        { kennelId: "kennel_1", kennel: kennel("kennel_1", "K1") },
        { kennelId: "kennel_2", kennel: kennel("kennel_2", "K2") },
      ],
    }));
    mockResolve.mockImplementation(async (tag: string) =>
      ({ kennelId: tag === "K2" ? "kennel_2" : "kennel_1", matched: true }));
    mockRawEventFind.mockResolvedValue(null);
    mockEventFindMany.mockResolvedValue([] as never);
    mockEventCreate.mockResolvedValue(eventRow("evt_1"));
    mockFingerprint.mockReturnValueOnce("fp_1").mockReturnValueOnce("fp_2");

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-02-14", kennelTags: ["K1"], title: undefined }),
      buildRawEvent({ date: "2026-02-15", kennelTags: ["K2"], title: undefined }),
    ]);

    expect(prisma.kennel.findUnique).not.toHaveBeenCalled();
    // The synthesized title came from the source's kennel row, not a lookup.
    expect((mockEventCreate.mock.calls[0][0] as { data: { title?: string } }).data.title).toMatch(/^K1 /);
  });
});

describe("mergeErrorDetails", () => {
  it("populates mergeErrorDetails with fingerprint and reason on error", async () => {
    // Dedup prefetch returns empty (event is new), then `rawEvent.create` inside
    // `processNewRawEvent` throws — exercises the per-event try/catch in
    // `processRawEvents` that records mergeErrorDetails. (Pre-N+1-fix this test
    // simulated a per-event `findFirst` rejection; that query path is gone now.)
    mockRawEventFind.mockResolvedValue(null);
    mockRawEventCreate.mockRejectedValueOnce(new Error("DB connection lost"));
    // generateFingerprint is called twice: once during prefetch, once in the loop
    mockFingerprint.mockReturnValueOnce("fp_error_event").mockReturnValueOnce("fp_error_event");

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-03-01", kennelTags: ["TestH3" ]}),
    ]);

    expect(result.eventErrors).toBe(1);
    expect(result.mergeErrorDetails).toEqual([
      { fingerprint: "fp_error_event", reason: "DB connection lost" },
    ]);
  });

  it("caps mergeErrorDetails at 50 entries", async () => {
    // Create 55 events that all fail. With the dedup prefetch outside the loop,
    // we simulate per-iteration failure by rejecting `rawEvent.create` instead
    // of the (now batched) dedup query.
    const events = Array.from({ length: 55 }, (_, i) =>
      buildRawEvent({ date: `2026-03-${String(i + 1).padStart(2, "0")}` }),
    );
    mockRawEventFind.mockResolvedValue(null);
    mockRawEventCreate.mockRejectedValue(new Error("Repeated failure"));

    const result = await processRawEvents("src_1", events);
    expect(result.mergeErrorDetails!.length).toBe(50);
    expect(result.eventErrors).toBe(55);
  });

  it("captures sample skipped events for unmatched tags", async () => {
    mockRawEventFind.mockResolvedValue(null);
    mockResolve.mockResolvedValue({ kennelId: null, matched: false });
    mockFingerprint.mockReturnValueOnce("fp_1").mockReturnValueOnce("fp_2");

    const result = await processRawEvents("src_1", [
      buildRawEvent({ kennelTags: ["UnknownH3"], date: "2026-03-01" }),
      buildRawEvent({ kennelTags: ["UnknownH3"], date: "2026-03-02" }),
    ]);

    expect(result.sampleSkipped!.length).toBe(2);
    expect(result.sampleSkipped![0].reason).toBe("UNMATCHED_TAG");
    expect(result.sampleSkipped![0].kennelTag).toBe("UnknownH3");
    expect(result.sampleSkipped![0].suggestedAction).toContain("UnknownH3");
  });

  it("captures sample blocked events for source-kennel mismatch", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockResolve.mockResolvedValueOnce({ kennelId: "kennel_other", matched: true });
    vi.mocked(prisma.kennel.findUnique).mockResolvedValueOnce({ shortName: "OtherH3" } as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ kennelTags: ["OtherH3" ]}),
    ]);

    expect(result.sampleBlocked!.length).toBe(1);
    expect(result.sampleBlocked![0].reason).toBe("SOURCE_KENNEL_MISMATCH");
  });

  it("re-processes unprocessed unmatched RawEvents (blocked at kennel level)", async () => {
    // Existing unprocessed RawEvent with no eventId — gets re-processed but blocked
    // by kennel resolution (unmatched tag). This is correct: the re-process attempt
    // lets the pipeline apply its own guards rather than permanently skipping.
    mockRawEventFind.mockResolvedValueOnce({ id: "raw_existing", processed: false, eventId: null } as never);
    mockResolve.mockResolvedValueOnce({ kennelId: null, matched: false });

    const result = await processRawEvents("src_1", [
      buildRawEvent({ kennelTags: ["UnknownH3"], date: "2026-03-01" }),
    ]);

    // Event is re-processed but fails kennel resolution
    expect(result.created).toBe(0);
  });

  it("re-processes unprocessed blocked RawEvents (blocked at source-kennel guard)", async () => {
    // Existing unprocessed RawEvent — gets re-processed but blocked by source-kennel guard
    mockRawEventFind.mockResolvedValueOnce({ id: "raw_existing", processed: false, eventId: null } as never);
    mockResolve.mockResolvedValueOnce({ kennelId: "kennel_other", matched: true });
    vi.mocked(prisma.kennel.findUnique).mockResolvedValueOnce({ shortName: "OtherH3" } as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ kennelTags: ["OtherH3"], date: "2026-03-01" }),
    ]);

    // Event is re-processed but blocked by source-kennel guard — counts as blocked
    expect(result.blocked).toBe(1);
  });

  it("does not capture samples from fingerprint-deduped processed RawEvents", async () => {
    // Existing processed RawEvent (already linked to a canonical Event)
    mockRawEventFind.mockResolvedValueOnce({ id: "raw_existing", processed: true } as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ kennelTags: ["NYCH3"], date: "2026-03-01" }),
    ]);

    expect(result.skipped).toBe(1);
    expect(result.sampleSkipped!.length).toBe(0);
    expect(result.sampleBlocked!.length).toBe(0);
    // resolveKennelTag should NOT be called for processed deduped events
    expect(mockResolve).not.toHaveBeenCalled();
  });
});

describe("double-header support", () => {
  it("creates second event when same kennel+date but different sourceUrl", async () => {
    mockFingerprint.mockReturnValueOnce("fp_1").mockReturnValueOnce("fp_2");
    // First event: no fingerprint match, no existing events → create
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_1"));
    // Second event: no fingerprint match, one existing with different sourceUrl → create new (double-header)
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, sourceUrl: "https://example.com/trail-a", startTime: "10:30", title: "Trail A" },
    ] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_2"));

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-03-08", sourceUrl: "https://example.com/trail-a", startTime: "10:30", title: "Trail A" }),
      buildRawEvent({ date: "2026-03-08", sourceUrl: "https://example.com/trail-b", startTime: "14:30", title: "Trail B" }),
    ]);

    // Both events created — different sourceUrls trigger double-header detection
    expect(result.created).toBe(2);
    expect(result.updated).toBe(0);
  });

  it("creates new event when multiple exist and no disambiguation match", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    // Two existing events, none matching the new event's sourceUrl/startTime/title
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, sourceUrl: "https://example.com/trail-a", startTime: "10:30", title: "Trail A" },
      { id: "evt_2", trustLevel: 5, sourceUrl: "https://example.com/trail-b", startTime: "14:30", title: "Trail B" },
    ] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_3"));

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-03-08", sourceUrl: "https://example.com/trail-c", startTime: "18:00", title: "Trail C" }),
    ]);

    expect(result.created).toBe(1);
    expect(mockEventCreate).toHaveBeenCalledTimes(1);
  });

  it("matches by sourceUrl when multiple same-day events exist", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, sourceUrl: "https://example.com/trail-a", startTime: "10:30", title: "Trail A" },
      { id: "evt_2", trustLevel: 5, sourceUrl: "https://example.com/trail-b", startTime: "14:30", title: "Trail B" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-03-08", sourceUrl: "https://example.com/trail-b", startTime: "14:30", title: "Trail B Updated" }),
    ]);

    expect(result.updated).toBe(1);
    expect(mockEventUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "evt_2" } }),
    );
  });

  it("matches single existing event when incoming has no sourceUrl", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, sourceUrl: "https://example.com/old-url", startTime: "10:00", title: "Old Title" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-03-08", sourceUrl: undefined, startTime: "11:00", title: "New Title" }),
    ]);

    // Single existing event matches when incoming lacks sourceUrl (backward-compatible)
    expect(result.updated).toBe(1);
    expect(result.created).toBe(0);
  });

  it("treats same-batch duplicate with matching runNumber as update, not double-header", async () => {
    mockFingerprint.mockReturnValueOnce("fp_1").mockReturnValueOnce("fp_2");
    // First event: no fingerprint match, no existing events → create
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce({ id: "evt_1", runNumber: 2100, startTime: "14:00" } as never);
    // Second event: no fingerprint match, one existing (the one we just created) with same runNumber
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, sourceUrl: "https://hashnyc.com/#past", startTime: "14:00", runNumber: 2100, title: "Trail" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-03-08", runNumber: 2100, startTime: "14:00", sourceUrl: "https://hashnyc.com/#past" }),
      buildRawEvent({ date: "2026-03-08", runNumber: 2100, startTime: "14:00", sourceUrl: "https://hashnyc.com/#future" }),
    ]);

    // Second event should update the first, not create a duplicate
    expect(result.created).toBe(1);
    expect(result.updated).toBe(1);
  });

  it("treats same-batch duplicate with matching startTime as update, not double-header", async () => {
    mockFingerprint.mockReturnValueOnce("fp_1").mockReturnValueOnce("fp_2");
    // First event: create
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce({ id: "evt_1", startTime: "19:30" } as never);
    // Second event: same day, same startTime, already matched in batch
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, sourceUrl: "https://example.com/a", startTime: "19:30", title: "Trail" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-03-08", startTime: "19:30", sourceUrl: "https://example.com/a" }),
      buildRawEvent({ date: "2026-03-08", startTime: "19:30", sourceUrl: "https://example.com/b" }),
    ]);

    expect(result.created).toBe(1);
    expect(result.updated).toBe(1);
  });

  it("still creates double-header when same-batch events have different startTime and runNumber", async () => {
    mockFingerprint.mockReturnValueOnce("fp_1").mockReturnValueOnce("fp_2");
    // First event: create
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce({ id: "evt_1", startTime: "10:30", runNumber: 100 } as never);
    // Second event: different startTime and runNumber → genuine double-header
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, sourceUrl: "https://example.com/a", startTime: "10:30", runNumber: 100, title: "Morning Trail" },
    ] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_2"));

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-03-08", startTime: "10:30", runNumber: 100, sourceUrl: "https://example.com/a", title: "Morning Trail" }),
      buildRawEvent({ date: "2026-03-08", startTime: "19:00", runNumber: 200, sourceUrl: "https://example.com/b", title: "Evening Trail" }),
    ]);

    expect(result.created).toBe(2);
    expect(result.updated).toBe(0);
  });

  it("#2656: same-batch Walkers/Runners split with distinct runNumbers at the SAME startTime stays two canonicals", async () => {
    mockFingerprint.mockReturnValueOnce("fp_1").mockReturnValueOnce("fp_2");
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce({ id: "evt_39", startTime: "09:30", runNumber: 39 } as never);
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_39", trustLevel: 5, sourceUrl: "https://hc.example/39", startTime: "09:30", runNumber: 39, title: "Divahhh #39 - Walkers" },
    ] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_40"));

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-18", startTime: "09:30", runNumber: 39, sourceUrl: "https://hc.example/39", title: "Divahhh #39 - Walkers" }),
      buildRawEvent({ date: "2026-04-18", startTime: "09:30", runNumber: 40, sourceUrl: "https://hc.example/40", title: "Divahhh #40 - Runners" }),
    ]);

    expect(result.created).toBe(2);
    expect(result.updated).toBe(0);
  });

  it("#2656: multi-row startTime fallback never lands on a sibling with a conflicting runNumber", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_39", trustLevel: 5, sourceUrl: "https://hc.example/39", startTime: "09:30", runNumber: 39, title: "Walkers" },
      { id: "evt_x", trustLevel: 5, sourceUrl: "https://hc.example/x", startTime: "14:00", runNumber: null, title: "Afternoon" },
    ] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_40"));

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-18", startTime: "09:30", runNumber: 40, sourceUrl: "https://hc.example/40", title: "Runners" }),
    ]);

    expect(result.created).toBe(1);
    expect(mockEventUpdate).not.toHaveBeenCalledWith(expect.objectContaining({ where: { id: "evt_39" } }));
  });

  it("#2656: multi-row startTime fallback still matches a sibling with NO runNumber", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_a", trustLevel: 5, sourceUrl: "https://a.example/1", startTime: "09:30", runNumber: null, title: "Morning" },
      { id: "evt_b", trustLevel: 5, sourceUrl: "https://a.example/2", startTime: "14:00", runNumber: null, title: "Afternoon" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-18", startTime: "09:30", runNumber: 40, sourceUrl: "https://b.example/40", title: "Morning run" }),
    ]);

    expect(result.updated).toBe(1);
    expect(mockEventUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "evt_a" } }));
  });

  // h5-gb history backfill: 16 dates hold two runs with one base number (1533A/1533B).
  // The collapse case records a known matcher limit (eventLabel is ignored here), not a wanted behaviour.
  it.each([
    { label: "an equal runNumber collapses the pair", second: { runNumber: 1533 }, created: 1, updated: 1 },
    { label: "omitting runNumber on the second row keeps both", second: {}, created: 2, updated: 0 },
  ])("same-day A/B sub-runs on one sourceUrl: $label", async ({ second, created, updated }) => {
    const first = { id: "evt_a", trustLevel: 5, sourceUrl: "https://h5.example/runs", startTime: null, runNumber: 1533, title: "A" };
    mockFingerprint.mockReturnValueOnce("fp_a").mockReturnValueOnce("fp_b");
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(first as never);
    // Queue only what is consumed: leftover "once" values leak into later tests.
    if (created === 2) mockEventCreate.mockResolvedValueOnce(eventRow("evt_b"));
    else mockEventUpdate.mockResolvedValueOnce({} as never);

    const base = { date: "2020-07-20", startTime: undefined, title: undefined, sourceUrl: first.sourceUrl };
    const result = await processRawEvents("src_1", [
      buildRawEvent({ ...base, runNumber: 1533, eventLabel: "A" }),
      buildRawEvent({ ...base, runNumber: undefined, eventLabel: "B", ...second }),
    ]);

    expect(result.created).toBe(created);
    expect(result.updated).toBe(updated);
  });

  it("cross-source: matches single existing event with different sourceUrl and creates EventLink", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, sourceUrl: "https://source-a.com/event", startTime: "10:00", title: "Trail" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);
    // The stored URL came from another source (src_a); src_1 never fed this event.
    mockRawEventSourceUrls([{ sourceId: "src_a", url: "https://source-a.com/event" }]);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-03-08", sourceUrl: "https://source-b.com/event", startTime: "10:00", title: "Trail" }),
    ]);

    // Cross-source: first time seeing this kennel+date in batch → match existing + create EventLink
    expect(result.updated).toBe(1);
    expect(result.created).toBe(0);
    // The first source's URL stays the event's main link.
    expect(mockEventUpdate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ sourceUrl: "https://source-a.com/event" }),
    }));
    // The decision went through the URL-ownership lookup for this event.
    expect(sourceUrlLookups()).toEqual([["evt_1"]]);
    // Batched via end-of-loop createMany (Sentry JAVASCRIPT-NEXTJS-3 follow-up):
    // exactly one flush call carrying the alternate-source EventLink.
    expect(vi.mocked(prisma.eventLink.upsert)).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.eventLink.createMany)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(prisma.eventLink.createMany)).toHaveBeenCalledWith(
      expect.objectContaining({
        skipDuplicates: true,
        data: expect.arrayContaining([
          expect.objectContaining({ eventId: "evt_1", url: "https://source-b.com/event" }),
        ]),
      }),
    );
  });

  describe("a post republished at a new URL (#3486)", () => {
    const OLD = "https://ofh3.example/2026/03/run-404.html";
    const NEW = "https://ofh3.example/2026/03/run-404-moved.html";

    /** evt_1 on 2026-03-08 with `existing` fields, and the RawEvent URLs the ownership lookup returns. */
    function seed(existing: Record<string, unknown>, priorRaws: { sourceId: string; url: string }[]): void {
      mockRawEventFind.mockResolvedValueOnce(null);
      mockEventFindMany.mockResolvedValueOnce([
        { id: "evt_1", trustLevel: 5, sourceUrl: OLD, startTime: "10:00", title: "Trail", ...existing },
      ] as never);
      mockEventUpdate.mockResolvedValueOnce({} as never);
      mockRawEventSourceUrls(priorRaws);
    }

    const post = (overrides: Partial<RawEventData> = {}) =>
      buildRawEvent({ date: "2026-03-08", startTime: "10:00", title: "Trail", sourceUrl: NEW, ...overrides });

    /**
     * Make the "OTHER" tag unresolvable and fingerprints per tag, then return an
     * "OTHER" row: counted in the batch's URLs, merged nowhere.
     */
    function mockUnmatchedRow(sourceUrl: string): RawEventData {
      mockResolve.mockImplementation(async (tag: string) =>
        tag === "OTHER" ? { kennelId: null, matched: false } : { kennelId: "kennel_1", matched: true });
      mockFingerprint.mockImplementation((e) => `fp_${e.kennelTags[0]}`);
      return buildRawEvent({ date: "2026-03-15", kennelTags: ["OTHER"], sourceUrl });
    }

    const storedUrl = () => (mockEventUpdate.mock.calls[0][0].data as { sourceUrl?: string }).sourceUrl;
    const queuedLinkUrls = () =>
      vi.mocked(prisma.eventLink.createMany).mock.calls.flatMap(([arg]) => (arg?.data as { url: string }[]).map((l) => l.url));

    it("replaces this source's dead sourceUrl and creates no EventLink", async () => {
      seed({}, [{ sourceId: "src_1", url: OLD }]);

      const result = await processRawEvents("src_1", [post()]);

      expect(result.updated).toBe(1);
      expect(storedUrl()).toBe(NEW);
      expect(prisma.eventLink.createMany).not.toHaveBeenCalled();
      // The lookup is scoped to the matched event.
      expect(sourceUrlLookups()).toEqual([["evt_1"]]);
    });

    it("replaces it from the enrich branch when the source is out-trusted", async () => {
      seed({ trustLevel: 8 }, [{ sourceId: "src_1", url: OLD }]);

      await processRawEvents("src_1", [post()]);

      expect(mockEventUpdate).toHaveBeenCalledWith(expect.objectContaining({
        where: { id: "evt_1" },
        data: expect.objectContaining({ sourceUrl: NEW }),
      }));
      expect(prisma.eventLink.createMany).not.toHaveBeenCalled();
    });

    it.each([
      { label: "this source never fed the event", priorRaws: [] },
      { label: "this source already emitted the new URL", priorRaws: [{ sourceId: "src_1", url: OLD }, { sourceId: "src_1", url: NEW }] },
      { label: "another source also carries the old URL", priorRaws: [{ sourceId: "src_1", url: OLD }, { sourceId: "src_b", url: OLD }] },
    ])("keeps the stored URL and links the new one when $label", async ({ priorRaws }) => {
      seed({}, priorRaws);

      await processRawEvents("src_1", [post()]);

      expect(storedUrl()).toBe(OLD);
      expect(queuedLinkUrls()).toEqual([NEW]);
      expect(prisma.eventLink.updateMany).not.toHaveBeenCalled();
    });

    it("keeps the stored URL while another row of the batch still carries it", async () => {
      seed({}, [{ sourceId: "src_1", url: OLD }]);

      await processRawEvents("src_1", [post(), mockUnmatchedRow(OLD)]);

      expect(storedUrl()).toBe(OLD);
      expect(queuedLinkUrls()).toEqual([NEW]);
    });

    it("never moves to a URL several rows share (a fixed base or list URL)", async () => {
      seed({}, [{ sourceId: "src_1", url: OLD }]);

      await processRawEvents("src_1", [post(), mockUnmatchedRow(NEW)]);

      expect(storedUrl()).toBe(OLD);
      expect(queuedLinkUrls()).toEqual([NEW]);
      expect(sourceUrlLookups()).toEqual([]);
    });

    describe("when another source owns the main link", () => {
      const CAL = "https://calendar.example/event/42";

      beforeEach(() => {
        seed({ sourceUrl: CAL }, [{ sourceId: "src_cal", url: CAL }, { sourceId: "src_1", url: OLD }]);
        vi.mocked(prisma.eventLink.findFirst).mockResolvedValueOnce({ url: OLD } as never);
      });

      const linkWhere = { eventId: "evt_1", sourceId: "src_1", url: OLD };

      it("repoints this source's EventLink instead of adding a second one", async () => {
        vi.mocked(prisma.eventLink.updateMany).mockResolvedValueOnce({ count: 1 });

        await processRawEvents("src_1", [post()]);

        expect(storedUrl()).toBe(CAL);
        expect(prisma.eventLink.findFirst).toHaveBeenCalledWith(expect.objectContaining({
          where: { eventId: "evt_1", sourceId: "src_1", url: { in: [OLD] } },
        }));
        expect(prisma.eventLink.updateMany).toHaveBeenCalledWith({
          where: linkWhere,
          data: expect.objectContaining({ url: NEW }),
        });
        expect(prisma.eventLink.createMany).not.toHaveBeenCalled();
      });

      it("drops the old link when the event already links the new URL", async () => {
        vi.mocked(prisma.eventLink.updateMany).mockRejectedValueOnce(buildPrismaUniqueViolation(["eventId", "url"]));
        vi.mocked(prisma.eventLink.deleteMany).mockResolvedValueOnce({ count: 1 });

        const result = await processRawEvents("src_1", [post()]);

        expect(result.eventErrors).toBe(0);
        expect(prisma.eventLink.deleteMany).toHaveBeenCalledWith({ where: linkWhere });
        expect(prisma.eventLink.createMany).not.toHaveBeenCalled();
      });
    });
  });

  it("batches EventLink inserts across the batch into a single createMany call (Sentry JAVASCRIPT-NEXTJS-3)", async () => {
    // 10 fresh events, each carrying 2 unique externalLinks. The pre-fix
    // path issued one `eventLink.upsert` per link per event (20 round-trips).
    // The post-fix path queues them all and flushes a single
    // `eventLink.createMany({ skipDuplicates: true })` after the loop.
    const N = 10;
    // Each event gets its own fingerprint so they're all "new" (not dedup
    // hits), exercising the create-path queueEventLinks call site at
    // upsertCanonicalEvent. The dedup prefetch (mocked findMany) returns
    // [] so none of them collide with existing RawEvents.
    mockFingerprint.mockImplementation((e) => `fp_${e.title ?? "blank"}`);
    vi.mocked(prisma.rawEvent.findMany).mockResolvedValue([] as never);
    // `ensureKennelEventCache` returns no existing events on this kennel +
    // dates so each event takes the create path in `upsertCanonicalEvent`.
    mockEventFindMany.mockResolvedValue([] as never);
    const events = Array.from({ length: N }, (_, i) =>
      buildRawEvent({
        date: `2026-04-${String(i + 1).padStart(2, "0")}`,
        title: `Trail ${i}`,
        sourceUrl: `https://source-a.com/event-${i}`,
        externalLinks: [
          { url: `https://meetup.com/event-${i}`, label: "Meetup" },
          { url: `https://hashrego.com/event-${i}`, label: "Hash Rego" },
        ],
      }),
    );
    const expectedLinkCount = events.flatMap((e) => e.externalLinks ?? []).length;
    // Each `event.create` returns a unique id AND its own date so subsequent
    // events in the batch see a populated cache but `getSameDayEvents`
    // filters them out by strict Date equality. Omitting the date triggers
    // the loose-mode filter (test-mock compat) and would silently route 9
    // of 10 through the update path instead of create.
    for (let i = 0; i < N; i++) {
      const eventDate = new Date(`${events[i].date}T12:00:00.000Z`);
      mockEventCreate.mockResolvedValueOnce({ id: `evt_${i + 1}`, date: eventDate } as never); // NOSONAR S4325
      mockRawEventCreate.mockResolvedValueOnce({ id: `raw_${i + 1}` } as never); // NOSONAR S4325
    }

    const result = await processRawEvents("src_1", events);

    expect(result.created).toBe(N);
    expect(vi.mocked(prisma.eventLink.upsert)).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.eventLink.createMany)).toHaveBeenCalledTimes(1);
    const call = vi.mocked(prisma.eventLink.createMany).mock.calls[0][0] as {
      data: { eventId: string; url: string; label: string; sourceId: string }[];
      skipDuplicates: boolean;
    };
    expect(call.skipDuplicates).toBe(true);
    expect(call.data).toHaveLength(expectedLinkCount);
    // Spot-check one entry to confirm shape.
    expect(call.data).toContainEqual(
      expect.objectContaining({
        eventId: "evt_1",
        url: "https://meetup.com/event-0",
        label: "Meetup",
        sourceId: "src_1",
      }),
    );
  });

  it("multi-event fallback: matches by startTime when sourceUrl doesn't match", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, sourceUrl: "https://source-a.com/trail-a", startTime: "10:30", title: "Trail A" },
      { id: "evt_2", trustLevel: 5, sourceUrl: "https://source-a.com/trail-b", startTime: "14:30", title: "Trail B" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-03-08", sourceUrl: "https://source-b.com/event", startTime: "14:30", title: "Different Title" }),
    ]);

    // sourceUrl didn't match, but startTime fallback found evt_2
    expect(result.updated).toBe(1);
    expect(mockEventUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "evt_2" } }),
    );
  });

  it("multi-event fallback: URL-less incoming with unique runNumber matches that row", async () => {
    // iCal feeds often have no URL. With two existing rows, runNumber
    // disambiguates before startTime (which differs across source timezones).
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, sourceUrl: "https://source-a.com/a", startTime: "10:30", runNumber: 100, title: "Trail A" },
      { id: "evt_2", trustLevel: 5, sourceUrl: "https://source-a.com/b", startTime: "14:30", runNumber: 200, title: "Trail B" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-03-08", sourceUrl: undefined, startTime: "15:00", runNumber: 200 }),
    ]);

    expect(result.updated).toBe(1);
    expect(mockEventUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "evt_2" } }),
    );
  });

  it("multi-event fallback: ambiguous runNumber (two rows share it) skips the runNumber step", async () => {
    // Multi-part event: two rows with same runNumber at distinct URLs
    // (e.g. AVLH3 #786 Part B + Part C on different Meetup pages). A
    // URL-less incoming with that runNumber must NOT silently merge into
    // the first match — the selector keeps them split, so the matcher
    // falls through to startTime/title for disambiguation.
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "part_b", trustLevel: 5, sourceUrl: "https://meetup.com/a", startTime: "10:00", runNumber: 786, title: "AVLH3 #786 Part B" },
      { id: "part_c", trustLevel: 5, sourceUrl: "https://meetup.com/b", startTime: "18:00", runNumber: 786, title: "AVLH3 #786 Part C" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    const result = await processRawEvents("src_1", [
      // Incoming matches Part C by startTime, not by ambiguous runNumber.
      buildRawEvent({ date: "2026-03-08", sourceUrl: undefined, startTime: "18:00", runNumber: 786 }),
    ]);

    expect(result.updated).toBe(1);
    expect(mockEventUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "part_c" } }),
    );
  });

  it("multi-event fallback: ambiguous runNumber with no secondary discriminator creates a new row", async () => {
    // Worst-case ambiguous path: runNumber matches >1 row, incoming has no
    // URL, no startTime, no title. Matcher must NOT silently merge into
    // whichever sibling is first — create a new row so the slot stays
    // inspectable (dedup cleanup or operator review can sort it out).
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "part_b", trustLevel: 5, sourceUrl: "https://meetup.com/a", startTime: "10:00", runNumber: 786, title: "AVLH3 #786 Part B" },
      { id: "part_c", trustLevel: 5, sourceUrl: "https://meetup.com/b", startTime: "18:00", runNumber: 786, title: "AVLH3 #786 Part C" },
    ] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_new"));

    const result = await processRawEvents("src_1", [
      buildRawEvent({
        date: "2026-03-08",
        sourceUrl: undefined,
        startTime: undefined,
        title: undefined,
        runNumber: 786,
      }),
    ]);

    expect(result.created).toBe(1);
    expect(result.updated).toBe(0);
  });

  it("lower-trust source restores a CANCELLED row and mirrors status in-memory", async () => {
    // Regression guard for round-2 stale-after-restore: the lower-trust
    // restore path at upsertCanonicalEvent updates DB status but must also
    // mutate the in-memory `existingEvent.status` so recomputeCanonical's
    // status-aware pool sees the row as live, not CANCELLED.
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      {
        id: "evt_restored",
        trustLevel: 9, // higher than ctx.trustLevel=5 → takes restore path only
        status: "CANCELLED",
        adminCancelledAt: null, // not admin-locked; auto-restore path applies
        sourceUrl: "https://source-a.com/event",
        startTime: "19:00",
        title: "Trail",
        runNumber: 42,
      },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-03-08", sourceUrl: "https://source-a.com/event", startTime: "19:00", runNumber: 42 }),
    ]);

    expect(result.restored).toBe(1);
    expect(mockEventUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "evt_restored" },
        data: { status: "CONFIRMED" },
      }),
    );
  });

  it("does NOT restore an admin-locked CANCELLED row via upsertCanonicalEvent (admin override)", async () => {
    // Site-2 admin-lock guard: a same-date Event matched via the sameDayEvents
    // path stays CANCELLED on source re-emission when adminCancelledAt is set.
    // Complements the site-1 (refreshExistingEvent) guard tested above.
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      {
        id: "evt_admin_locked",
        trustLevel: 9, // higher than ctx.trustLevel=5 → would take restore path
        status: "CANCELLED",
        adminCancelledAt: new Date("2026-05-01T10:00:00Z"),
        adminCancelledBy: "user_admin",
        adminCancellationReason: "City bridge run",
        sourceUrl: "https://source-a.com/event",
        startTime: "19:00",
        title: "Trail",
        runNumber: 42,
      },
    ] as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-03-08", sourceUrl: "https://source-a.com/event", startTime: "19:00", runNumber: 42 }),
    ]);

    expect(result.restored).toBe(0);
    // The lower-trust restore branch must not write status: CONFIRMED.
    expect(mockEventUpdate).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "evt_admin_locked" },
        data: expect.objectContaining({ status: "CONFIRMED" }),
      }),
    );
  });

  const cancelledEvent = {
    id: "evt_off", trustLevel: 5, status: "CANCELLED", adminCancelledAt: null, date: new Date("2026-03-08T12:00:00Z"),
    sourceUrl: "https://source-a.com/event", startTime: "19:00", title: "Trail", runNumber: 42, dateUtc: null, timezone: null,
  };
  const calledOffRow = () => buildRawEvent({
    date: "2026-03-08", sourceUrl: "https://source-a.com/event", startTime: "19:00", runNumber: 42,
    title: "Trail (CANCELLED)", calledOff: true,
  });

  it.each([
    ["a new row", null, 5],
    ["a new row from a lower-trust source", null, 9],
    ["a row it already stored", { id: "raw_existing", processed: true, eventId: "evt_off" }, 5],
  ])("doesn't restore a CANCELLED event for %s that calls the run off", async (_, stored, trustLevel) => {
    mockRawEventFind.mockResolvedValueOnce(stored as never);
    if (stored) vi.mocked(prisma.event.findUnique).mockResolvedValueOnce({ ...cancelledEvent, trustLevel } as never);
    else mockEventFindMany.mockResolvedValueOnce([{ ...cancelledEvent, trustLevel }] as never);

    const result = await processRawEvents("src_1", [calledOffRow()]);

    expect(result.eventErrors).toBe(0);
    expect(result.restored).toBe(0);
    for (const [args] of mockEventUpdate.mock.calls) expect(args.data).not.toHaveProperty("status");
    expect(result.calledOffRuns).toEqual(new Map([["evt_off", "2026-03-08"]]));
  });

  it("doesn't report a run as called off when another row has it on", async () => {
    const on = buildRawEvent({
      date: "2026-03-08", sourceUrl: "https://source-a.com/event", startTime: "19:00", runNumber: 42, title: "Trail",
    });
    mockEventFindMany.mockResolvedValueOnce([{ ...cancelledEvent, status: "CONFIRMED" }] as never);
    mockFingerprint.mockReturnValueOnce("fp_off").mockReturnValueOnce("fp_on");

    const result = await processRawEvents("src_1", [calledOffRow(), on]);

    expect(result.eventErrors).toBe(0);
    expect(result.calledOffRuns).toBeUndefined();
    expect(result.listedRuns).toEqual(new Map([["evt_off", ["2026-03-08"]]]));
  });

  // The day's only event is run 77; the source calls off run 42.
  const run77 = { ...cancelledEvent, id: "evt_77", status: "CONFIRMED", runNumber: 77, startTime: "14:00" };

  it("gives a called-off row its own event when the batch lists the day's other run too", async () => {
    mockEventFindMany.mockResolvedValueOnce([run77] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_42", { ...cancelledEvent, id: "evt_42", status: "CONFIRMED" }));
    mockFingerprint.mockReturnValueOnce("fp_off").mockReturnValueOnce("fp_on");

    const result = await processRawEvents("src_1", [calledOffRow(), buildRawEvent({
      date: "2026-03-08", sourceUrl: "https://source-a.com/event", startTime: "14:00", runNumber: 77, title: "Other",
    })]);

    expect(result.eventErrors).toBe(0);
    expect(result.createdEventIds).toEqual(["evt_42"]);
    expect(result.calledOffRuns).toEqual(new Map([["evt_42", "2026-03-08"]]));
  });

  it("reports every event a row that is on landed on, with the row's date", async () => {
    // Source B lists run 42 as on; the day also has run 77. Reconcile can't tell which the row is for.
    mockEventFindMany.mockResolvedValueOnce([{ ...cancelledEvent, status: "CONFIRMED" }, run77] as never);

    const result = await processRawEvents("src_1", [buildRawEvent({
      date: "2026-03-08", sourceUrl: "https://source-a.com/event", startTime: "19:00", runNumber: 42, title: "Trail",
    })]);

    expect(result.eventErrors).toBe(0);
    expect(result.listedRuns).toEqual(new Map([["evt_off", ["2026-03-08"]]]));
    expect(result.calledOffRuns).toBeUndefined();
  });

  it("puts a called-off row on the day's only event when just the numbers differ", async () => {
    mockEventFindMany.mockResolvedValueOnce([run77] as never);

    const result = await processRawEvents("src_1", [calledOffRow()]);

    expect(result.created).toBe(0);
    expect(result.calledOffRuns).toEqual(new Map([["evt_77", "2026-03-08"]]));
  });

  it("restores a CANCELLED row via refreshExistingEvent even when scraped row has no startTime (#874)", async () => {
    // Dublin Nash Hash regression: the hareline row "3–5 July 2026" has no
    // time, so composeUtcStart returns null. Without this fix, the early
    // return in refreshExistingEvent bypassed the CANCELLED→CONFIRMED restore
    // for processed=true fingerprint matches, leaving the event cancelled
    // indefinitely once it had been cancelled by a prior reconcile cycle.
    mockRawEventFind.mockResolvedValueOnce({
      id: "raw_existing",
      processed: true,
      eventId: "evt_cancelled",
    } as never);
    vi.mocked(prisma.event.findUnique).mockResolvedValueOnce({
      trustLevel: 5,
      dateUtc: null,
      timezone: "Europe/Dublin",
      status: "CANCELLED",
      adminCancelledAt: null,
    } as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-07-03", startTime: undefined }),
    ]);

    expect(result.restored).toBe(1);
    expect(mockEventUpdate).toHaveBeenCalledWith({
      where: { id: "evt_cancelled", adminCancelledAt: null },
      data: { status: "CONFIRMED" },
    });
  });

  it("does NOT restore an admin-locked CANCELLED row via refreshExistingEvent (admin override)", async () => {
    // Admin lock: an event with non-null adminCancelledAt is exempt from
    // auto-restore even when the source re-emits the same fingerprint.
    // This is the duplicate-fingerprint path that fires on every weekly
    // STATIC_SCHEDULE re-scrape — without this guard, the override would
    // be silently undone on the next scrape.
    mockRawEventFind.mockResolvedValueOnce({
      id: "raw_existing",
      processed: true,
      eventId: "evt_admin_cancelled",
    } as never);
    vi.mocked(prisma.event.findUnique).mockResolvedValueOnce({
      trustLevel: 5,
      dateUtc: null,
      timezone: "America/New_York",
      status: "CANCELLED",
      adminCancelledAt: new Date("2026-05-01T10:00:00Z"),
    } as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-06-06", startTime: undefined }),
    ]);

    expect(result.restored).toBe(0);
    // event.update is only called for refresh actions; with no shouldRestore
    // and no shouldRefreshDateUtc (composedUtc is null, see #874), it must
    // not be called at all.
    expect(mockEventUpdate).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "evt_admin_cancelled" },
        data: expect.objectContaining({ status: "CONFIRMED" }),
      }),
    );
  });
});

describe("empty event guard", () => {
  it("skips events with no display data and no kennelTag", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);

    const result = await processRawEvents("src_1", [
      buildRawEvent({
        kennelTags: [""],
        title: undefined,
        location: undefined,
        hares: undefined,
        runNumber: undefined,
      }),
    ]);

    expect(result.created).toBe(0);
    expect(result.eventErrors).toBe(1);
    expect(result.eventErrorMessages[0]).toContain("Skipping empty event");
    expect(mockRawEventCreate).not.toHaveBeenCalled();
  });

  it("generates default title using kennel display name (not raw tag)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_1"));
    linkKennel1({
      shortName: "DUHHH", fullName: "DUHHH", region: "Dallas-Fort Worth, TX",
      latitude: null, longitude: null, country: "US", regionRef: null,
    } as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({
        kennelTags: ["duhhh"],
        title: undefined,
        location: undefined,
        hares: undefined,
        runNumber: undefined,
      }),
    ]);

    expect(result.created).toBe(1);
    expect(mockEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ title: "DUHHH Trail" }),
      }),
    );
  });

  it("uses friendlyKennelName for short kennel codes in default title", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_1"));
    linkKennel1({
      shortName: "H5", fullName: "Harrisburg-Hershey Hash House Harriers", region: "Harrisburg, PA",
      latitude: null, longitude: null, country: "US", regionRef: null,
    } as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({
        kennelTags: ["h5-hash"],
        title: undefined,
        location: undefined,
        hares: undefined,
        runNumber: 314,
      }),
    ]);

    expect(result.created).toBe(1);
    expect(mockEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ title: "Harrisburg-Hershey H3 Trail #314" }),
      }),
    );
  });

  it("synthesizes 'Bristol Greyhound H3 Trail' for empty-title GREY events", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_grey_1"));
    linkKennel1({
      shortName: "GREY", fullName: "Bristol Greyhound Hash House Harriers", region: "Bristol",
      latitude: null, longitude: null, country: "UK", regionRef: null,
    } as never);

    const result = await processRawEvents("src_grey", [
      buildRawEvent({
        kennelTags: ["bristol-grey"],
        title: undefined,
        location: undefined,
        hares: undefined,
        runNumber: undefined,
      }),
    ]);

    expect(result.created).toBe(1);
    expect(mockEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ title: "Bristol Greyhound H3 Trail" }),
      }),
    );
  });

  it("includes run number in default title when available", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_1"));
    linkKennel1({
      shortName: "Houston H3", fullName: "Houston Hash House Harriers", region: "Houston, TX",
      latitude: null, longitude: null, country: "US", regionRef: null,
    } as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({
        kennelTags: ["h4-tx"],
        title: undefined,
        location: undefined,
        hares: undefined,
        runNumber: 42,
      }),
    ]);

    expect(result.created).toBe(1);
    expect(mockEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ title: "Houston H3 Trail #42" }),
      }),
    );
  });

  it("preserves adapter-provided title over default", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_1"));

    const result = await processRawEvents("src_1", [
      buildRawEvent({
        kennelTags: ["NYCH3"],
        title: "Valentine's Day Trail",
        location: undefined,
        hares: undefined,
        runNumber: undefined,
      }),
    ]);

    expect(result.created).toBe(1);
    expect(mockEventCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ title: "Valentine's Day Trail" }),
      }),
    );
  });

  it("processes events that have at least a runNumber", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_1"));

    const result = await processRawEvents("src_1", [
      buildRawEvent({
        title: undefined,
        location: undefined,
        hares: undefined,
        runNumber: 42,
      }),
    ]);

    expect(result.created).toBe(1);
  });
});

describe("location preservation on update", () => {
  it("preserves existing locationName when new source has undefined location", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, locationName: "The Pub", locationAddress: "https://maps.google.com/pub" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ location: undefined, locationUrl: undefined }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data).not.toHaveProperty("locationName");
    expect(updateCall.data).not.toHaveProperty("locationAddress");
  });

  it("preserves existing haresText when new source has undefined hares", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, haresText: "Mudflap" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ hares: undefined }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data).not.toHaveProperty("haresText");
  });

  it("preserves existing haresText when a LOWER-trust source emits null hares (trust-gated clear, #2032)", async () => {
    // The shared hare extractor now emits `null` (explicit clear) when a hare
    // line is a recognized non-hare (bare kennel code, placeholder). The clear
    // must be trust-gated: a lower-trust source's null must NOT wipe a hare set
    // by a higher-trust source. Existing event trust 8; incoming source default
    // trust 5 → enrich branch, which only fills NULL fields and can never clear.
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 8, haresText: "Mudflap" },
    ] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_1"));

    await processRawEvents("src_1", [
      // description present so the enrich path fires an update call we can
      // inspect; hares: null must be ignored (not cleared) on this path.
      buildRawEvent({ hares: null }),
    ]);

    // The enrich path ran (it backfills the NULL description)...
    const enrichCall = mockEventUpdate.mock.calls.find(
      (call: unknown[]) => (call[0] as { data?: { description?: string } })?.data?.description,
    );
    expect(enrichCall).toBeDefined();
    // ...but no update call may touch haresText — the higher-trust hare survives.
    for (const call of mockEventUpdate.mock.calls) {
      const data = (call[0] as { data: Record<string, unknown> }).data;
      expect(data).not.toHaveProperty("haresText");
    }
  });

  it("explicit null hares survives the 'Hared by X' title fallback and clears stale haresText (#2032)", async () => {
    // sanitizeRawFields runs BEFORE the merge update and lifts "Hared by X" out
    // of the title into event.hares. It must NOT do that when the adapter sent
    // an explicit `hares: null` (a recognized non-hare clear) — otherwise the
    // generic title fallback resurrects a hare and reintroduces the exact stale
    // value the clear is meant to scrub. Trust-winning source (equal trust 5).
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, haresText: "Stale Kennel Code" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ hares: null, title: "NYCH3 Trail Hared by Ghost Rider" }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    // The clear survives: haresText is set to null, NOT "Ghost Rider".
    expect(updateCall.data).toHaveProperty("haresText", null);
  });

  it("preserves existing description when new source has undefined description", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, description: "A lovely trail" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ description: undefined }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data).not.toHaveProperty("description");
  });

  // #1624 — eventLabel propagation. Tri-state contract mirrors `description`:
  // undefined = preserve existing, string = overwrite, null = explicit clear.
  it("writes eventLabel on the UPDATE when adapter emits a value (#1624)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, eventLabel: null },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ eventLabel: "Bayern Nash Hash" }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data).toHaveProperty("eventLabel", "Bayern Nash Hash");
  });

  it("preserves existing eventLabel when adapter emits undefined (#1624)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, eventLabel: "Birthday" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ eventLabel: undefined }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data).not.toHaveProperty("eventLabel");
  });

  it("clears eventLabel when adapter emits explicit null (#1624)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, eventLabel: "Birthday" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ eventLabel: null }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data).toHaveProperty("eventLabel");
    expect(updateCall.data.eventLabel).toBeNull();
  });

  it("#1624 lower-trust source backfills eventLabel when canonical row has none (Codex review hardening)", async () => {
    // Concrete scenario: a Google Calendar source (trust 8) creates the
    // canonical event without eventLabel; a Google Sheets source (trust 5,
    // the default mock) later supplies the shared-sheet badge ("Bayern Nash
    // Hash"). Without the enrichment branch the badge would never render
    // even though the signal exists on a secondary source.
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 8, eventLabel: null },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ eventLabel: "Bayern Nash Hash" }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data).toHaveProperty("eventLabel", "Bayern Nash Hash");
  });

  it("#1624 lower-trust source does NOT overwrite an existing eventLabel (Codex review hardening)", async () => {
    // The enrichment must be strictly fill-when-null. A secondary source
    // that says "Pink Moon" cannot displace the primary's "Bayern Nash Hash".
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 8, eventLabel: "Bayern Nash Hash" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ eventLabel: "Pink Moon" }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data).not.toHaveProperty("eventLabel");
  });

  it("clears locationName when source explicitly provides empty location", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, locationName: "The Pub" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ location: "TBD" }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data).toHaveProperty("locationName");
    expect(updateCall.data.locationName).toBeNull();
  });
});

describe("coordinates a source sends that are no real point", () => {
  const mergeWith = async (raw: Partial<RawEventData>) => {
    const { geocodeVenue } = await import("@/lib/geo");
    vi.mocked(geocodeVenue).mockResolvedValue({ lat: 47.3769, lng: 8.5417 } as never);
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, latitude: null, longitude: null, locationAddress: null },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);
    await processRawEvents("src_1", [buildRawEvent({ location: "Zürich HB", ...raw })]);
    vi.mocked(geocodeVenue).mockResolvedValue(null as never);
    return (mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
  };

  // Meetup sends 0,0 for a venue it has no point for (35 Zurich and Winterthur runs).
  it("geocodes the venue instead of pinning 0,0", async () => {
    expect(await mergeWith({ latitude: 0, longitude: 0 })).toMatchObject({ latitude: 47.3769, longitude: 8.5417 });
  });

  it("keeps a point on the prime meridian", async () => {
    expect(await mergeWith({ latitude: 51.48, longitude: 0 })).toMatchObject({ latitude: 51.48, longitude: 0 });
  });
});

describe("short map link that opens a place by name only", () => {
  const SHORT = "https://maps.app.goo.gl/abc123";
  const FULL = "https://maps.google.com/?q=The+Owl+Farm&ftid=0x89c25afc508334d1:0xa01c03e267553bcf";

  async function mergeOne(fields: Partial<RawEventData>) {
    const geo = await import("@/lib/geo");
    vi.mocked(geo.geocodeVenue).mockClear();
    vi.mocked(geo.lookupMapsPlace).mockClear();
    vi.mocked(geo.resolveShortMapsUrl).mockResolvedValueOnce(FULL);
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    await processRawEvents("src_1", [buildRawEvent({ location: "The Owl Farm", locationUrl: SHORT, ...fields })]);
    const { data } = mockEventCreate.mock.calls.at(-1)![0] as { data: Record<string, unknown> };
    return { geo, data };
  }
  afterEach(async () => {
    const geo = await import("@/lib/geo");
    vi.mocked(geo.resolveShortMapsUrl).mockReset().mockResolvedValue(null);
    vi.mocked(geo.lookupMapsPlace).mockReset().mockResolvedValue(null);
    vi.mocked(geo.geocodeVenue).mockReset().mockResolvedValue(null);
  });

  it("pins the place the link opens instead of guessing from the venue text", async () => {
    const { lookupMapsPlace } = await import("@/lib/geo");
    vi.mocked(lookupMapsPlace).mockResolvedValueOnce({ lat: 40.6695, lng: -73.9863 });
    const { geo, data } = await mergeOne({});
    expect(data).toMatchObject({ latitude: 40.6695, longitude: -73.9863 });
    expect(geo.lookupMapsPlace).toHaveBeenCalledWith(FULL, expect.anything());
    expect(geo.geocodeVenue).not.toHaveBeenCalled();
  });

  it("shares one cache across the scrape, so a repeated link is looked up once", async () => {
    const geo = await import("@/lib/geo");
    vi.mocked(geo.lookupMapsPlace).mockClear();
    vi.mocked(geo.resolveShortMapsUrl).mockResolvedValue(FULL);
    vi.mocked(generateFingerprint).mockReturnValueOnce("fp_first").mockReturnValueOnce("fp_second");
    mockEventFindMany.mockResolvedValueOnce([] as never);
    await processRawEvents("src_1", ["2026-03-01", "2026-03-08"].map((date) => buildRawEvent({ date, location: "The Owl Farm", locationUrl: SHORT })));
    const caches = vi.mocked(geo.lookupMapsPlace).mock.calls.map((call) => call[1]);
    expect(caches).toHaveLength(2);
    expect(caches[0]).toBeDefined();
    expect(caches[0]).toBe(caches[1]);
  });

  it("pins the venue text alone when the street and link are the pick-up's", async () => {
    const { geocodeVenue, lookupMapsPlace } = await import("@/lib/geo");
    vi.mocked(geocodeVenue).mockResolvedValueOnce({ lat: 21.004, lng: 105.512 });
    vi.mocked(lookupMapsPlace).mockResolvedValue({ lat: 21.02, lng: 105.85 });
    const { data } = await mergeOne({ locationStreet: "8 Pick-up Street", pickupIsNotVenue: true });
    // Passing the street would pin the pick-up: Google matches the street, not the village.
    expect(vi.mocked(geocodeVenue).mock.calls.at(-1)![0]).toMatchObject({ location: "The Owl Farm", street: undefined });
    expect(data).toMatchObject({ latitude: 21.004, longitude: 105.512, locationStreet: "8 Pick-up Street", locationAddress: SHORT });
  });

  it("still geocodes with the street when it is the venue's own", async () => {
    const { geocodeVenue } = await import("@/lib/geo");
    await mergeOne({ locationStreet: "12 Farm Road" });
    expect(vi.mocked(geocodeVenue).mock.calls.at(-1)![0]).toMatchObject({ location: "The Owl Farm", street: "12 Farm Road" });
  });

  it("geocodes the venue text when Google doesn't know the place", async () => {
    const { geocodeVenue } = await import("@/lib/geo");
    vi.mocked(geocodeVenue).mockResolvedValueOnce({ lat: 1, lng: 2 });
    const { data } = await mergeOne({});
    expect(data).toMatchObject({ latitude: 1, longitude: 2 });
  });

  it("keeps the source's own coordinates and the link's own point, with no lookup", async () => {
    const own = await mergeOne({ latitude: 40.5, longitude: -73.5 });
    expect(own.data).toMatchObject({ latitude: 40.5, longitude: -73.5 });
    expect(own.geo.lookupMapsPlace).not.toHaveBeenCalled();

    vi.mocked(own.geo.resolveShortMapsUrl).mockReset();
    vi.mocked(own.geo.extractCoordsFromMapsUrl).mockImplementation((url) => (url === FULL ? { lat: 3, lng: 4 } : null));
    const linked = await mergeOne({});
    vi.mocked(own.geo.extractCoordsFromMapsUrl).mockReset().mockReturnValue(null);
    expect(linked.data).toMatchObject({ latitude: 3, longitude: 4 });
    expect(linked.geo.lookupMapsPlace).not.toHaveBeenCalled();
  });
});

describe("dropCachedCoords signal (#957)", () => {
  it("re-geocodes and overwrites stale coords when adapter signals dropCachedCoords", async () => {
    // Canonical event currently stores HC's bad fallback pin (Imperial Palace).
    // Adapter emits no coords, no locationUrl, but signals the cache is stale.
    // Without dropCachedCoords, resolveCoords' existingCoords short-circuit
    // would return the stored bad pin and the geocode would never run.
    const { geocodeVenue } = await import("@/lib/geo");
    vi.mocked(geocodeVenue).mockResolvedValueOnce({
      lat: 35.7295, lng: 139.7109, formattedAddress: "Ikebukuro, Toshima, Tokyo, Japan",
    } as never);

    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      {
        id: "evt_1",
        trustLevel: 5,
        latitude: 35.685,
        longitude: 139.751,
        locationAddress: null,
        locationCity: "Chiyoda",
      },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({
        location: "Ikebukuro (Yamanote) Metropolitan exit",
        latitude: undefined,
        longitude: undefined,
        dropCachedCoords: true,
      }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data.latitude).toBe(35.7295);
    expect(updateCall.data.longitude).toBe(139.7109);
  });

  it("geocodes the venue together with its street line (town + postcode)", async () => {
    // A bare pub name matches a same-named pub elsewhere (H5 "The Pheasant" →
    // Great Chishill, 35 km from Bedford); the street line disambiguates it.
    const { geocodeVenue } = await import("@/lib/geo");
    const geoSpy = vi.mocked(geocodeVenue);
    geoSpy.mockClear();
    geoSpy.mockResolvedValueOnce({ lat: 52.155, lng: -0.448 } as never);

    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, latitude: 52.03, longitude: 0.07, locationAddress: null },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({
        location: "The Pheasant",
        locationStreet: "Bedford, MK41 8YR",
        latitude: undefined,
        longitude: undefined,
        dropCachedCoords: true,
      }),
    ]);

    expect(geoSpy).toHaveBeenCalledWith(
      expect.objectContaining({ location: "The Pheasant", street: "Bedford, MK41 8YR" }),
      expect.anything(),
    );
    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data.latitude).toBe(52.155);
  });

  it("clears stored coords + city when dropCachedCoords is set and re-geocode returns null", async () => {
    const { geocodeVenue } = await import("@/lib/geo");
    vi.mocked(geocodeVenue).mockResolvedValueOnce(null as never);

    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      {
        id: "evt_1",
        trustLevel: 5,
        latitude: 35.685,
        longitude: 139.751,
        locationAddress: null,
        locationCity: "Chiyoda",
      },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({
        location: "Some unresolvable place",
        latitude: undefined,
        longitude: undefined,
        dropCachedCoords: true,
      }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data.latitude).toBeNull();
    expect(updateCall.data.longitude).toBeNull();
    expect(updateCall.data.locationCity).toBeNull();
  });

  it("preserves stored coords when dropCachedCoords is unset (cache short-circuit still wins)", async () => {
    // Sanity check: without the signal, the existingCoords cache must continue
    // to short-circuit so we don't burn a Google Geocoding API call on every
    // scrape of an unchanged event.
    const { geocodeVenue } = await import("@/lib/geo");
    const geoSpy = vi.mocked(geocodeVenue);
    geoSpy.mockClear();

    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      {
        id: "evt_1",
        trustLevel: 5,
        latitude: 40.7,
        longitude: -74.0,
        locationAddress: null,
        locationName: "central  park",
        locationStreet: null,
      },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({
        location: "Central Park",
        latitude: undefined,
        longitude: undefined,
      }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    // Cache short-circuit returns existing coords, which get rewritten — but
    // crucially the geocoder was never invoked (no Google API call burned).
    expect(updateCall.data.latitude).toBe(40.7);
    expect(updateCall.data.longitude).toBe(-74.0);
    expect(geoSpy).not.toHaveBeenCalled();
  });
});

describe("venue change drops the cached pin (Herts #2244)", () => {
  const storedPlough = {
    id: "evt_1",
    trustLevel: 5,
    latitude: 51.8495,
    longitude: -0.1616,
    locationAddress: null,
    locationName: "The Plough",
    locationStreet: "5 Datchworth Green, Dathworth",
    locationCity: "Datchworth, England",
  };

  it("re-geocodes when the venue text changes", async () => {
    const { geocodeVenue, reverseGeocode } = await import("@/lib/geo");
    const geoSpy = vi.mocked(geocodeVenue);
    geoSpy.mockClear();
    geoSpy.mockResolvedValueOnce({ lat: 51.979, lng: -0.229 } as never);
    vi.mocked(reverseGeocode).mockResolvedValueOnce("Letchworth Garden City, England");
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([storedPlough] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ location: "Chez No Eye Deer", locationStreet: "Aubreys, Letchworth Garden City, SG6 3TU" }),
    ]);

    expect(geoSpy).toHaveBeenCalledWith(
      expect.objectContaining({ location: "Chez No Eye Deer", street: "Aubreys, Letchworth Garden City, SG6 3TU" }),
      expect.anything(),
    );
    const data = (mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data).toMatchObject({ latitude: 51.979, longitude: -0.229, locationCity: "Letchworth Garden City, England" });
  });

  it("clears the old pin and city when the new venue doesn't geocode", async () => {
    const { geocodeVenue } = await import("@/lib/geo");
    vi.mocked(geocodeVenue).mockResolvedValueOnce(null as never);
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([storedPlough] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [buildRawEvent({ location: "Somewhere new" })]);

    const data = (mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data).toMatchObject({ latitude: null, longitude: null, locationCity: null });
  });
});

describe("street-only venues", () => {
  it("geocodes the street line when the row has no venue", async () => {
    const { geocodeVenue, reverseGeocode } = await import("@/lib/geo");
    const geoSpy = vi.mocked(geocodeVenue);
    geoSpy.mockClear();
    geoSpy.mockResolvedValueOnce({ lat: 42.28, lng: -83.74 } as never);
    vi.mocked(reverseGeocode).mockResolvedValueOnce("Ann Arbor, MI");
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_street"));

    await processRawEvents("src_1", [
      buildRawEvent({ location: undefined, locationStreet: "215 Chapin St, Ann Arbor, MI, 48103" }),
    ]);

    expect(geoSpy).toHaveBeenCalledWith(
      expect.objectContaining({ location: undefined, street: "215 Chapin St, Ann Arbor, MI, 48103" }),
      expect.anything(),
    );
    const data = (mockEventCreate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data).toMatchObject({ latitude: 42.28, longitude: -83.74, locationCity: "Ann Arbor, MI" });
  });

  it("doesn't pin a leftover street line when the venue is explicitly cleared (WS6 #1516)", async () => {
    const { geocodeVenue } = await import("@/lib/geo");
    const geoSpy = vi.mocked(geocodeVenue);
    geoSpy.mockClear();
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([{
      id: "evt_clear_street",
      trustLevel: 5,
      locationName: "The Plough",
      locationStreet: "5 Datchworth Green",
      locationAddress: null,
      latitude: 51.8495,
      longitude: -0.1616,
      locationCity: "Datchworth, England",
    }] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [buildRawEvent({ location: null, locationStreet: "5 Datchworth Green" })]);

    expect(geoSpy).not.toHaveBeenCalled();
    const data = (mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data).toMatchObject({ latitude: null, longitude: null, locationCity: null, locationName: null });
  });
});

describe("street-only enrichment from a lower-trust source", () => {
  const canonical = {
    id: "evt_street",
    trustLevel: 8,
    locationName: null,
    locationStreet: "5 Datchworth Green, Datchworth",
    locationAddress: null,
    locationCity: null,
    latitude: null,
    longitude: null,
  };

  it.each([
    { case: "a different street", street: "High St, Ashwell", geocodes: false },
    { case: "the stored street", street: "5 Datchworth green, Datchworth.", geocodes: true },
  ])("pins $case only when it matches the stored street", async ({ street, geocodes }) => {
    const { geocodeVenue } = await import("@/lib/geo");
    const geoSpy = vi.mocked(geocodeVenue);
    geoSpy.mockClear();
    if (geocodes) geoSpy.mockResolvedValueOnce({ lat: 51.85, lng: -0.16 } as never);
    mockSourceFind.mockResolvedValueOnce(sourceRow({ trustLevel: 5, type: "HTML_SCRAPER", kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }] }));
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([canonical] as never);
    mockEventUpdate.mockResolvedValueOnce(eventRow("evt_street"));

    await processRawEvents("src_low", [buildRawEvent({ location: undefined, locationStreet: street })]);

    expect(geoSpy).toHaveBeenCalledTimes(geocodes ? 1 : 0);
    const update = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_street",
    );
    const data = (update?.[0] as { data: Record<string, unknown> } | undefined)?.data ?? {};
    expect(data.latitude).toBe(geocodes ? 51.85 : undefined);
  });
});

describe("per-batch geocode cache", () => {
  it("hands one cache to every geocode and reverse-geocode in a batch", async () => {
    const { geocodeVenue, reverseGeocode } = await import("@/lib/geo");
    const geoSpy = vi.mocked(geocodeVenue);
    const revSpy = vi.mocked(reverseGeocode);
    geoSpy.mockClear();
    revSpy.mockClear();
    geoSpy.mockResolvedValueOnce({ lat: 40.78, lng: -73.97 } as never).mockResolvedValueOnce({ lat: 40.78, lng: -73.97 } as never);
    mockRawEventFind.mockResolvedValue(null);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_a")).mockResolvedValueOnce(eventRow("evt_b"));
    mockFingerprint.mockReturnValueOnce("fp_a").mockReturnValueOnce("fp_b");

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01" }),
      buildRawEvent({ date: "2026-04-08" }),
    ]);

    expect(geoSpy).toHaveBeenCalledTimes(2);
    expect(revSpy).toHaveBeenCalledTimes(2);
    const [[, firstCache], [, secondCache]] = geoSpy.mock.calls;
    expect(firstCache).toBeDefined();
    expect(secondCache).toBe(firstCache);
    expect(revSpy.mock.calls.map((c) => c[2])).toEqual([firstCache, firstCache]);
  });

  it("starts each batch with an empty cache", async () => {
    const { geocodeVenue } = await import("@/lib/geo");
    const geoSpy = vi.mocked(geocodeVenue);
    geoSpy.mockClear();
    mockRawEventFind.mockResolvedValue(null);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_x")).mockResolvedValueOnce(eventRow("evt_y"));

    await processRawEvents("src_1", [buildRawEvent({ date: "2026-04-01" })]);
    await processRawEvents("src_1", [buildRawEvent({ date: "2026-04-01" })]);

    const [[, firstCache], [, secondCache]] = geoSpy.mock.calls;
    expect(secondCache).not.toBe(firstCache);
  });
});

describe("venueTextChanged", () => {
  const stored = { locationName: "The Plough", locationStreet: "5 Datchworth Green, Dathworth" };

  it.each([
    { case: "same venue, other case and spacing", event: { location: "the  plough", locationStreet: "5 Datchworth Green,  Dathworth" }, expected: false },
    { case: "venue omitted", event: { location: undefined }, expected: false },
    { case: "street-only row, same street", event: { location: undefined, locationStreet: "5 Datchworth green, Dathworth." }, expected: false },
    { case: "street-only row, new street", event: { location: undefined, locationStreet: "High St, Ashwell" }, expected: true },
    { case: "street-only row, street cleared", event: { location: undefined, locationStreet: null }, expected: false },
    { case: "venue cleared, new street (explicit clear wins)", event: { location: null, locationStreet: "High St, Ashwell" }, expected: false },
    { case: "same venue, punctuation and abbreviations", event: { location: "The Plough.", locationStreet: "5 Datchworth Green Dathworth" }, expected: false },
    { case: "explicit clear (handled elsewhere)", event: { location: null }, expected: false },
    { case: "new venue", event: { location: "Chez No Eye Deer", locationStreet: "5 Datchworth Green, Dathworth" }, expected: true },
    { case: "same venue, new street", event: { location: "The Plough", locationStreet: "High St, Ashwell" }, expected: true },
    { case: "street omitted (no claim)", event: { location: "The Plough" }, expected: false },
    { case: "street explicitly cleared", event: { location: "The Plough", locationStreet: null }, expected: true },
    { case: "venue now a placeholder", event: { location: "TBD", locationStreet: "5 Datchworth Green, Dathworth" }, expected: true },
    { case: "non-English venue (stored as an English address)", event: { location: "Frankfurt, Bundesland Hessen" }, expected: false },
  ])("$case", ({ event, expected }) => {
    expect(venueTextChanged(event, stored)).toBe(expected);
  });
});

describe("dateUtc follows the start time the event keeps (noon-reset bug, 2026-11-20)", () => {
  // An update with no startTime keeps the stored time, so dateUtc must be
  // composed from that time, not reset to UTC noon (215 prod events showed
  // morning times for evening runs).
  const noon = (date: string) => new Date(`${date}T12:00:00Z`);

  it("keeps dateUtc on the stored time when the higher-trust update has no startTime", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, startTime: "18:45" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [buildRawEvent({ date: "2026-07-02", startTime: undefined })]);

    const data = (mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data).not.toHaveProperty("startTime");
    const expected = composeUtcStart(noon("2026-07-02"), "18:45", data.timezone as string);
    expect(expected).not.toBeNull();
    expect((data.dateUtc as Date).getTime()).toBe(expected!.getTime());
    expect((data.dateUtc as Date).getTime()).not.toBe(noon("2026-07-02").getTime());
  });

  it("composes dateUtc from the new startTime when the update provides one", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, startTime: "18:45" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [buildRawEvent({ date: "2026-07-02", startTime: "13:00" })]);

    const data = (mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    const expected = composeUtcStart(noon("2026-07-02"), "13:00", data.timezone as string);
    expect((data.dateUtc as Date).getTime()).toBe(expected!.getTime());
  });

  it("falls back to UTC noon when the update explicitly clears startTime", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, startTime: "18:45" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [buildRawEvent({ date: "2026-07-02", startTime: null })]);

    const data = (mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data.startTime).toBeNull();
    expect((data.dateUtc as Date).getTime()).toBe(noon("2026-07-02").getTime());
  });

  it("reads every duplicate's canonical Event in one event.findMany (Sentry JAVASCRIPT-NEXTJS-3)", async () => {
    // Regression: refreshExistingEvent used one event.findUnique per unchanged
    // event (~150 queries for a 127-event calendar).
    mockFingerprint
      .mockReturnValueOnce("fp_a")
      .mockReturnValueOnce("fp_b")
      .mockReturnValueOnce("fp_c");
    vi.mocked(prisma.rawEvent.findMany).mockResolvedValueOnce([
      { id: "raw_a", fingerprint: "fp_a", processed: true, eventId: "evt_a" },
      { id: "raw_b", fingerprint: "fp_b", processed: true, eventId: "evt_b" },
      { id: "raw_c", fingerprint: "fp_c", processed: true, eventId: "evt_c" },
    ] as never);
    const snapshot = (id: string, date: string) => ({
      id, trustLevel: 5, date: noon(date), dateUtc: null, timezone: null,
      startTime: null, status: "CONFIRMED", adminCancelledAt: null,
    });
    mockEventFindMany.mockImplementation((async (args: { where?: { id?: { in?: string[] } } }) =>
      args?.where?.id?.in
        ? [snapshot("evt_a", "2026-04-01"), snapshot("evt_b", "2026-04-02"), snapshot("evt_c", "2026-04-03")]
        : []) as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01" }),
      buildRawEvent({ date: "2026-04-02" }),
      buildRawEvent({ date: "2026-04-03" }),
    ]);

    expect(result.skipped).toBe(3);
    const idCalls = mockEventFindMany.mock.calls.filter(
      ([args]) => (args as { where?: { id?: { in?: unknown } } })?.where?.id?.in !== undefined,
    );
    expect(idCalls).toHaveLength(1);
    expect(idCalls[0][0]).toMatchObject({ where: { id: { in: ["evt_a", "evt_b", "evt_c"] } } });
    expect(prisma.event.findUnique).not.toHaveBeenCalled();
    expect(mockEventUpdate).not.toHaveBeenCalled();
  });

  it("re-reads a duplicate's Event once this batch has written it", async () => {
    // Two raws point at one CANCELLED event: the first restores it, so the
    // second must not act on the stale prefetched status.
    mockFingerprint.mockReturnValueOnce("fp_a").mockReturnValueOnce("fp_b");
    vi.mocked(prisma.rawEvent.findMany).mockResolvedValueOnce([
      { id: "raw_a", fingerprint: "fp_a", processed: true, eventId: "evt_1" },
      { id: "raw_b", fingerprint: "fp_b", processed: true, eventId: "evt_1" },
    ] as never);
    const row = {
      id: "evt_1", trustLevel: 5, date: noon("2026-04-01"), dateUtc: null, timezone: null,
      startTime: null, status: "CANCELLED", adminCancelledAt: null,
    };
    mockEventFindMany.mockImplementation((async (args: { where?: { id?: { in?: string[] } } }) =>
      args?.where?.id?.in ? [row] : []) as never);
    vi.mocked(prisma.event.findUnique).mockResolvedValueOnce({ ...row, status: "CONFIRMED" } as never);
    mockEventUpdate.mockResolvedValue({} as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01" }),
      buildRawEvent({ date: "2026-04-01", title: "variant" }),
    ]);

    expect(result.restored).toBe(1);
    expect(mockEventUpdate).toHaveBeenCalledTimes(1);
    expect(prisma.event.findUnique).toHaveBeenCalledTimes(1);
  });

  it("reads a duplicate's Event fresh when the batch snapshot has no row for it", async () => {
    mockFingerprint.mockReturnValueOnce("fp_a");
    vi.mocked(prisma.rawEvent.findMany).mockResolvedValueOnce([
      { id: "raw_a", fingerprint: "fp_a", processed: true, eventId: "evt_missing" },
    ] as never);
    mockEventFindMany.mockResolvedValue([] as never);
    vi.mocked(prisma.event.findUnique).mockResolvedValueOnce({
      id: "evt_missing", trustLevel: 5, date: noon("2026-04-01"), dateUtc: null, timezone: null,
      startTime: null, status: "CONFIRMED", adminCancelledAt: null,
    } as never);

    await processRawEvents("src_1", [buildRawEvent({ date: "2026-04-01" })]);

    expect(prisma.event.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "evt_missing" } }),
    );
  });

  it("skips the restore when an admin cancelled the event after the batch snapshot", async () => {
    // The snapshot says CANCELLED with no lock; by the time of the write an
    // admin has locked it, so the guarded update matches nothing (P2025).
    mockFingerprint.mockReturnValueOnce("fp_a");
    vi.mocked(prisma.rawEvent.findMany).mockResolvedValueOnce([
      { id: "raw_a", fingerprint: "fp_a", processed: true, eventId: "evt_1" },
    ] as never);
    mockEventFindMany.mockImplementation((async (args: { where?: { id?: { in?: string[] } } }) =>
      args?.where?.id?.in
        ? [{
            id: "evt_1", trustLevel: 5, date: noon("2026-04-01"), dateUtc: null, timezone: null,
            startTime: null, status: "CANCELLED", adminCancelledAt: null,
          }]
        : []) as never);
    mockEventUpdate.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("No record found", { code: "P2025", clientVersion: "test" }),
    );

    const result = await processRawEvents("src_1", [buildRawEvent({ date: "2026-04-01" })]);

    expect(mockEventUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "evt_1", adminCancelledAt: null } }),
    );
    expect(result.restored).toBe(0);
    expect(result.eventErrors).toBe(0);
  });

  it("refreshExistingEvent composes from the stored startTime, not the duplicate raw's", async () => {
    // h5-hi: the stored time came from another source, and a refresh from this
    // raw's own time made dateUtc disagree with the time the event shows.
    mockRawEventFind.mockResolvedValueOnce({ id: "raw_existing", processed: true, eventId: "evt_1" } as never);
    vi.mocked(prisma.event.findUnique).mockResolvedValueOnce({
      trustLevel: 5,
      dateUtc: noon("2026-07-02"),
      timezone: null,
      startTime: "17:30",
      status: "CONFIRMED",
      adminCancelledAt: null,
    } as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [buildRawEvent({ date: "2026-07-02", startTime: "17:15" })]);

    const data = (mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    const expected = composeUtcStart(noon("2026-07-02"), "17:30", data.timezone as string);
    expect((data.dateUtc as Date).getTime()).toBe(expected!.getTime());
  });

  it("refreshExistingEvent composes on the event's date when a cross-window match moved it", async () => {
    // The raw is dated 07-02, but another source moved the event to 07-03.
    mockRawEventFind.mockResolvedValueOnce({ id: "raw_existing", processed: true, eventId: "evt_1" } as never);
    vi.mocked(prisma.event.findUnique).mockResolvedValueOnce({
      trustLevel: 5,
      date: noon("2026-07-03"),
      dateUtc: noon("2026-07-03"),
      timezone: "America/New_York",
      startTime: "17:30",
      status: "CONFIRMED",
      adminCancelledAt: null,
    } as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [buildRawEvent({ date: "2026-07-02", startTime: "17:30" })]);

    const data = (mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    const expected = composeUtcStart(noon("2026-07-03"), "17:30", data.timezone as string);
    expect((data.dateUtc as Date).getTime()).toBe(expected!.getTime());
  });

  it("refreshExistingEvent does not touch dateUtc from a lower-trust duplicate", async () => {
    mockRawEventFind.mockResolvedValueOnce({ id: "raw_existing", processed: true, eventId: "evt_1" } as never);
    vi.mocked(prisma.event.findUnique).mockResolvedValueOnce({
      trustLevel: 10,
      date: noon("2026-07-02"),
      dateUtc: noon("2026-07-02"),
      timezone: "America/New_York",
      startTime: "17:30",
      status: "CONFIRMED",
      adminCancelledAt: null,
    } as never);

    await processRawEvents("src_1", [buildRawEvent({ date: "2026-07-02", startTime: "17:30" })]);

    expect(mockEventUpdate).not.toHaveBeenCalled();
  });

  it("refreshExistingEvent leaves dateUtc alone when the event stores no startTime", async () => {
    mockRawEventFind.mockResolvedValueOnce({ id: "raw_existing", processed: true, eventId: "evt_1" } as never);
    vi.mocked(prisma.event.findUnique).mockResolvedValueOnce({
      trustLevel: 5,
      dateUtc: noon("2026-07-02"),
      timezone: null,
      startTime: null,
      status: "CONFIRMED",
      adminCancelledAt: null,
    } as never);

    await processRawEvents("src_1", [buildRawEvent({ date: "2026-07-02", startTime: "17:15" })]);

    const dateUtcWrite = mockEventUpdate.mock.calls.find(
      (call: unknown[]) => "dateUtc" in ((call[0] as { data?: Record<string, unknown> })?.data ?? {}),
    );
    expect(dateUtcWrite).toBeUndefined();
  });
});

describe("time/cost field clearing on update (#530)", () => {
  // startTime
  it("preserves existing startTime when new source has undefined startTime", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, startTime: "18:00" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ startTime: undefined }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data).not.toHaveProperty("startTime");
  });

  it("overwrites existing startTime when new source provides a string startTime", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, startTime: "18:00" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ startTime: "19:30" }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data.startTime).toBe("19:30");
  });

  it("clears existing startTime when source explicitly provides null", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, startTime: "18:00" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ startTime: null }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data).toHaveProperty("startTime");
    expect(updateCall.data.startTime).toBeNull();
  });

  // endTime
  it("preserves existing endTime when new source has undefined endTime", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, endTime: "20:00" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ endTime: undefined }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data).not.toHaveProperty("endTime");
  });

  it("overwrites existing endTime when new source provides a string endTime", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, endTime: "20:00" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ endTime: "21:30" }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data.endTime).toBe("21:30");
  });

  it("clears existing endTime when source explicitly provides null", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, endTime: "20:00" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ endTime: null }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data).toHaveProperty("endTime");
    expect(updateCall.data.endTime).toBeNull();
  });

  // #2395 — an implausibly-inverted incoming endTime is bad source data: it must
  // be treated as no-signal (skip the write), NOT written as a bad range AND NOT
  // clearing an existing valid endTime (Codex adversarial review).
  it("preserves an existing valid endTime when the incoming endTime is implausibly inverted", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, startTime: "13:30", endTime: "16:00" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    // Incoming 13:30 → 09:00 is a >12h inverted span (SWH3 #1791 shape).
    await processRawEvents("src_1", [
      buildRawEvent({ startTime: "13:30", endTime: "09:00" }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    // The bad end is neither stored nor cleared — the field is left untouched so
    // the existing valid "16:00" survives.
    expect(updateCall.data).not.toHaveProperty("endTime");
  });

  // #4312 SWH3 #1826 — the calendar's 08:00–09:00, then the blog's 12:30 without an end.
  it.each([
    ["clears a stored end that the new start leaves behind", "09:00", null, {}, { endTime: null }],
    ["clears it when the row's own end is before its start too", "09:00", null, { endTime: "09:00" }, { endTime: null }],
    ["keeps a stored end after the new start", "16:00", null, {}, {}],
    ["keeps an end past midnight", "00:15", null, {}, {}],
    ["keeps the end of a run that ends on a later day", "09:00", new Date("2026-08-16T12:00:00Z"), {}, {}],
    ["keeps the stored end when the row names no start", "16:00", null, { startTime: undefined }, {}],
  ])("%s (#4312)", async (_name, endTime, endDate, row, expected) => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, startTime: "08:00", endTime, endDate },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [buildRawEvent({ startTime: "12:30", ...row })]);

    const { data } = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect("endTime" in data ? { endTime: data.endTime } : {}).toEqual(expected);
  });

  it("writes the earlier-on-the-clock endTime of a row that ends on a later day (#2438)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, startTime: "14:00", endTime: null },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-08-14", endDate: "2026-08-16", startTime: "14:00", endTime: "11:00" }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data.endTime).toBe("11:00");
  });

  it("creates an event with the endTime of a row that ends on a later day (#2438)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce({ id: "evt_camp", kennelId: "kennel_1" } as never);

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-08-14", endDate: "2026-08-16", startTime: "14:00", endTime: "11:00" }),
    ]);

    const createCall = mockEventCreate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(createCall.data.endTime).toBe("11:00");
  });

  // endDate guessed from the weekdays in the description (venue-weekend.ts)
  describe("endDate guess", () => {
    const CAMPOUT = {
      date: "2026-05-29", // a Friday
      title: "Token Run Campout",
      description: "Friday: set up your tent. Saturday: games. Sunday: pack up.",
    };
    /** What merge writes for one row, with `stored` already in the DB or nothing there. */
    async function mergeRow(row: Partial<RawEventData>, stored?: { trustLevel: number; description: string }) {
      mockRawEventFind.mockResolvedValueOnce(null);
      mockEventFindMany.mockResolvedValueOnce(
        (stored ? [{ id: "evt_1", endDate: null, ...stored }] : []) as never,
      );
      mockEventCreate.mockResolvedValue({ id: "evt_1", kennelId: "kennel_1" } as never);
      mockEventUpdate.mockResolvedValue({} as never);
      await processRawEvents("src_1", [buildRawEvent(row)]);
      const write = stored ? mockEventUpdate : mockEventCreate;
      return (write.mock.calls[0]?.[0] as { data: Record<string, unknown> } | undefined)?.data ?? {};
    }
    const SUNDAY = new Date("2026-05-31T12:00:00Z");

    it("fills a row that says nothing about its end", async () => {
      expect((await mergeRow(CAMPOUT)).endDate).toEqual(SUNDAY);
    });

    it('leaves a row alone that says it ends the same day (endDate: "")', async () => {
      expect((await mergeRow({ ...CAMPOUT, endDate: "" })).endDate).toBeNull();
      expect(mockRawEventCreate.mock.calls[0][0]).toMatchObject({ data: { rawData: { endDate: "" } } });
    });

    it.each([
      ["same-trust", 5],
      ["higher-trust", 9],
    ])("reads a %s event's stored description when the row has none", async (_label, trustLevel) => {
      const row = { date: CAMPOUT.date, title: CAMPOUT.title, description: undefined };
      const data = await mergeRow(row, { trustLevel, description: CAMPOUT.description });
      expect(data.endDate).toEqual(SUNDAY);
    });

    it.each([
      ["same-trust", 5],
      ["higher-trust", 9],
    ])('doesn\'t guess for a %s event when the row says endDate: ""', async (_label, trustLevel) => {
      const row = { date: CAMPOUT.date, title: CAMPOUT.title, description: undefined, endDate: "", cost: "$5" };
      const data = await mergeRow(row, { trustLevel, description: CAMPOUT.description });
      expect(data.endDate ?? null).toBeNull();
    });

    it("never puts back a cleared date that came from a rego deadline", async () => {
      const description = "Weekend regos close on Wednesday, 5/13/26. Saturday, May 16: pub crawl";
      const row = { date: "2026-05-16", title: "Pub Crawl", description };
      const data = await mergeRow(row, { trustLevel: 5, description });
      expect(data).toHaveProperty("description", description);
      expect(data).not.toHaveProperty("endDate");
    });
  });

  // cost
  it("preserves existing cost when new source has undefined cost", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, cost: "$5" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ cost: undefined }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data).not.toHaveProperty("cost");
  });

  it("overwrites existing cost when new source provides a string cost", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, cost: "$5" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ cost: "$10" }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data.cost).toBe("$10");
  });

  it("clears existing cost when source explicitly provides null", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, cost: "$5" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ cost: null }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data).toHaveProperty("cost");
    expect(updateCall.data.cost).toBeNull();
  });

  // #1316 — trailType / dogFriendly / prelube atomic-bundle semantics on UPDATE
  it.each([
    ["trailType", "A to A", "A to B"],
    ["dogFriendly", true, false],
    ["prelube", "Old Pub 5pm", "New Pub 6pm"],
    ["onAfter", "Old Bar 8pm", "New Bar 9pm"],
  ] as const)(
    "preserves existing %s when new source has undefined %s",
    async (field, existingValue, _newValue) => {
      mockRawEventFind.mockResolvedValueOnce(null);
      mockEventFindMany.mockResolvedValueOnce([
        { id: "evt_1", trustLevel: 5, [field]: existingValue },
      ] as never);
      mockEventUpdate.mockResolvedValueOnce({} as never);

      await processRawEvents("src_1", [buildRawEvent({ [field]: undefined })]);

      const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
      expect(updateCall.data).not.toHaveProperty(field);
    },
  );

  it.each([
    ["trailType", "A to A", "A to B"],
    ["dogFriendly", true, false],
    ["prelube", "Old Pub 5pm", "New Pub 6pm"],
    ["onAfter", "Old Bar 8pm", "New Bar 9pm"],
  ] as const)(
    "overwrites existing %s when new source provides a value",
    async (field, existingValue, newValue) => {
      mockRawEventFind.mockResolvedValueOnce(null);
      mockEventFindMany.mockResolvedValueOnce([
        { id: "evt_1", trustLevel: 5, [field]: existingValue },
      ] as never);
      // NOSONAR S4325 — vi.mocked typed mock requires Event; `{}` doesn't
      // type-check without the cast (Sonar's "receiver accepts original type"
      // claim is wrong here; matches the pre-existing pattern at line 1526).
      mockEventUpdate.mockResolvedValueOnce({} as never);

      await processRawEvents("src_1", [buildRawEvent({ [field]: newValue })]);

      const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
      expect(updateCall.data[field]).toBe(newValue);
    },
  );

  it.each([
    ["trailType", "A to A"],
    ["dogFriendly", true],
    ["prelube", "Old Pub 5pm"],
    ["onAfter", "Old Bar 8pm"],
  ] as const)(
    "clears existing %s when source explicitly provides null",
    async (field, existingValue) => {
      mockRawEventFind.mockResolvedValueOnce(null);
      mockEventFindMany.mockResolvedValueOnce([
        { id: "evt_1", trustLevel: 5, [field]: existingValue },
      ] as never);
      mockEventUpdate.mockResolvedValueOnce({} as never); // NOSONAR S4325

      await processRawEvents("src_1", [buildRawEvent({ [field]: null })]);

      const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
      expect(updateCall.data).toHaveProperty(field);
      expect(updateCall.data[field]).toBeNull();
    },
  );

  it.each([
    ["trailType", "A to A"],
    ["dogFriendly", true],
    ["prelube", "Old Pub 5pm"],
    ["onAfter", "Old Bar 8pm"],
  ] as const)(
    "lower-trust enrichment fills %s when canonical row has it null",
    async (field, newValue) => {
      mockRawEventFind.mockResolvedValueOnce(null);
      mockEventFindMany.mockResolvedValueOnce([
        // existing event has higher trust → lower-trust enrichment branch
        { id: "evt_1", trustLevel: 9, [field]: null },
      ] as never);
      mockEventUpdate.mockResolvedValueOnce({} as never); // NOSONAR S4325

      await processRawEvents("src_1", [buildRawEvent({ [field]: newValue })]);

      const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
      expect(updateCall.data[field]).toBe(newValue);
    },
  );

  it.each([
    ["trailType", "A to A"],
    ["dogFriendly", true],
    ["prelube", "Old Pub 5pm"],
    ["onAfter", "Old Bar 8pm"],
  ] as const)(
    "create path forwards %s when no existing event",
    async (field, newValue) => {
      mockRawEventFind.mockResolvedValueOnce(null);
      mockEventFindMany.mockResolvedValueOnce([] as never);
      mockEventCreate.mockResolvedValueOnce(eventRow("evt_new"));

      await processRawEvents("src_1", [buildRawEvent({ [field]: newValue })]);

      const createCall = mockEventCreate.mock.calls[0][0] as { data: Record<string, unknown> };
      expect(createCall.data[field]).toBe(newValue);
    },
  );
});

describe("literal <br> in text fields", () => {
  it("becomes a space in the title, a comma in hares and venue, and a line break in the description", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_br"));

    await processRawEvents("src_1", [
      buildRawEvent({
        title: "Hill Country H3<br>Trail 294",
        hares: "Tums &amp; Tater<br>Blackout<br>",
        location: "GROTESK Cafe<br />Teglholmsgade 36",
        description: "Hares out 11:15<br>Pack out 11:30&lt;br&gt;On-after TBD",
      }),
    ]);

    const data = (mockEventCreate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data.title).toBe("Hill Country H3 Trail 294");
    expect(data.haresText).toBe("Tums & Tater, Blackout");
    expect(data.locationName).toBe("GROTESK Cafe, Teglholmsgade 36");
    expect(data.description).toBe("Hares out 11:15\nPack out 11:30\nOn-after TBD");
  });
});

describe("sanitizeLocationUrl", () => {
  it("filters Google My Maps viewer URLs from locationAddress on create", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_1"));

    await processRawEvents("src_1", [
      buildRawEvent({ locationUrl: "https://www.google.com/maps/d/u/0/viewer?mid=abc123" }),
    ]);

    const createCall = mockEventCreate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(createCall.data.locationAddress).toBeNull();
  });

  it("filters Google My Maps viewer URLs from locationAddress on update", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5 },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ locationUrl: "https://www.google.com/maps/d/u/0/viewer?mid=abc123" }),
    ]);

    const updateCall = mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateCall.data.locationAddress).toBeNull();
  });

  it("filters Google My Maps URLs with multi-part TLDs (google.co.uk)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_1"));

    await processRawEvents("src_1", [
      buildRawEvent({ locationUrl: "https://www.google.co.uk/maps/d/viewer?mid=abc123" }),
    ]);

    const createCall = mockEventCreate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(createCall.data.locationAddress).toBeNull();
  });

  it("passes through valid Google Maps URLs", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_1"));

    const mapsUrl = "https://www.google.com/maps/search/?api=1&query=The+Pub";
    await processRawEvents("src_1", [
      buildRawEvent({ locationUrl: mapsUrl }),
    ]);

    const createCall = mockEventCreate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(createCall.data.locationAddress).toBe(mapsUrl);
  });
});

// ── sanitizeTitle + sanitizeHares ──

describe("sanitizeTitle", () => {
  it("passes through normal titles", () => {
    expect(sanitizeTitle("The Pre-Saint Patrick's Day Trail")).toBe("The Pre-Saint Patrick's Day Trail");
  });

  // #2393 Tacoma H3 — a "TH3 #653" whose run number was pulled out can leave a
  // dangling "TH3 #". Strip the orphan "#" but keep a real "#653".
  it("strips a trailing orphan '#' (#2393)", () => {
    expect(sanitizeTitle("TH3 #")).toBe("TH3");
    expect(sanitizeTitle("TH3 # ")).toBe("TH3");
    expect(sanitizeTitle("TH3 #653")).toBe("TH3 #653");
    expect(sanitizeTitle("C# Jam Session")).toBe("C# Jam Session");
  });

  it("returns null for 'hares needed' admin text", () => {
    expect(sanitizeTitle("Hares needed! Email the Hare Razor")).toBeNull();
  });

  it("returns null for 'Hare needed' singular", () => {
    expect(sanitizeTitle("Hare needed for this week")).toBeNull();
  });

  it("returns null for 'Need a hare'", () => {
    expect(sanitizeTitle("Need a hare")).toBeNull();
  });

  it("returns null for 'volunteer to hare'", () => {
    expect(sanitizeTitle("Volunteer to hare this trail!")).toBeNull();
  });

  it("strips embedded email addresses", () => {
    expect(sanitizeTitle("Trail Name <foo@bar.com> details")).toBe("Trail Name details");
  });

  // #1647 — SWH3 WordPress headings are "SWH3 #NNNN- Sunday, Month DD". The
  // trailing-day-of-week strip in sanitizeTitle removes the date portion but
  // previously left the connector dash orphaned. Followup strip sweeps it.
  it.each([
    ["SWH3 #1792- Sunday, May 24", "SWH3 #1792"],
    ["SWH3 #1782- Saturday, March 14", "SWH3 #1782"],
    ["SWH3 #1779, Sunday, Feb 22", "SWH3 #1779"],
    ["Trail Name - Sunday, May 24", "Trail Name"],
  ])("strips orphan connector punct after trailing date: %j → %j (#1647)", (input, expected) => {
    expect(sanitizeTitle(input)).toBe(expected);
  });

  it("returns null for undefined", () => {
    expect(sanitizeTitle(undefined)).toBeNull();
  });

  it("returns null for empty/whitespace", () => {
    expect(sanitizeTitle("  ")).toBeNull();
  });

  it("returns null for time-only title '12:30pm'", () => {
    expect(sanitizeTitle("12:30pm")).toBeNull();
  });

  it("returns null for time-only title '1:00 PM'", () => {
    expect(sanitizeTitle("1:00 PM")).toBeNull();
  });

  it("returns null for time-only title '11:00'", () => {
    expect(sanitizeTitle("11:00")).toBeNull();
  });

  it("returns null for bare hour with am/pm like '1pm'", () => {
    expect(sanitizeTitle("1pm")).toBeNull();
  });

  it("returns null for bare hour with am/pm like '12 AM'", () => {
    expect(sanitizeTitle("12 AM")).toBeNull();
  });

  it("passes through title that contains a time but is not time-only", () => {
    expect(sanitizeTitle("Meet at 12:30pm for the trail")).toBe("Meet at 12:30pm for the trail");
  });

  it("returns null for kennel-prefixed 'HARES NEEDED'", () => {
    expect(sanitizeTitle("BH3: HARES NEEDED!")).toBeNull();
  });

  it("returns null for kennel-prefixed 'Need a hare'", () => {
    expect(sanitizeTitle("NYCH3 - Need a hare")).toBeNull();
  });

  it("preserves valid title with kennel prefix", () => {
    expect(sanitizeTitle("BH3: The St Patrick's Trail")).toBe("BH3: The St Patrick's Trail");
  });

  it("strips embedded M/DD/YY date from title", () => {
    expect(sanitizeTitle("SOCO #13 3/20/26 Spring Equinox Hash")).toBe("SOCO #13 Spring Equinox Hash");
  });

  it("strips embedded MM/DD/YYYY date from title", () => {
    expect(sanitizeTitle("Trail Name 03/20/2026 Special Run")).toBe("Trail Name Special Run");
  });

  it("strips leading day-of-week + month + day prefix from title", () => {
    expect(sanitizeTitle("Saturday March 28th OH3 #1364 Granny Panties")).toBe("OH3 #1364 Granny Panties");
  });

  it("strips leading abbreviated day + month prefix from title", () => {
    expect(sanitizeTitle("Sat Mar 28 OH3 Trail")).toBe("OH3 Trail");
  });

  it("strips trailing day-of-week + month date", () => {
    expect(sanitizeTitle("SWH3 #1783, Saturday, March 21")).toBe("SWH3 #1783");
  });

  it("strips trailing abbreviated day + month date", () => {
    expect(sanitizeTitle("Run Name, Thu, Mar 19")).toBe("Run Name");
  });

  it("strips trailing day + month + year", () => {
    expect(sanitizeTitle("Event Name, Friday, April 4, 2026")).toBe("Event Name");
  });

  it("does not strip run numbers that look like dates", () => {
    expect(sanitizeTitle("NYCH3 #3/20 Anniversary")).toBe("NYCH3 #3/20 Anniversary");
  });

  it("does not strip full date after # prefix", () => {
    expect(sanitizeTitle("Trail #12/25/26")).toBe("Trail #12/25/26");
  });

  it("collapses extra whitespace after date removal", () => {
    expect(sanitizeTitle("SOCO #13  3/20/26  Spring Equinox")).toBe("SOCO #13 Spring Equinox");
  });

  it("strips parenthetical instruction text from title", () => {
    expect(sanitizeTitle("Philly Hash (See: hashphilly.com for details)")).toBe("Philly Hash");
  });

  it("strips 'Visit' instruction variant", () => {
    expect(sanitizeTitle("Weekly Run (Visit our website for info)")).toBe("Weekly Run");
  });

  it("strips trailing ' - Location TBD' from EWH3-style titles", () => {
    expect(sanitizeTitle("Havana Lewinsky & Just Tommy - Location TBD")).toBe(
      "Havana Lewinsky & Just Tommy",
    );
  });

  it("does not strip Location TBD when not a trailing suffix", () => {
    expect(sanitizeTitle("Location TBD - Meet at the Park")).toBe("Location TBD - Meet at the Park");
  });

  it("returns null for 'Wanna Hare?' CTA title", () => {
    expect(sanitizeTitle("Wanna Hare? Check out our upcoming available dates!")).toBeNull();
  });

  it("returns null for 'available dates' CTA title", () => {
    expect(sanitizeTitle("Check out our available dates for haring")).toBeNull();
  });

  it("returns null for schedule description used as title", () => {
    expect(sanitizeTitle("Mosquito H3 runs on the first and third Wednesdays of the month on the west side of Houston.")).toBeNull();
  });

  it("returns null for 'meets every' schedule description", () => {
    expect(sanitizeTitle("BH3 meets every Saturday at 2pm")).toBeNull();
  });

  it("returns null for 'hashes on the' schedule description", () => {
    expect(sanitizeTitle("Our kennel hashes on the second Sunday")).toBeNull();
  });

  it("passes through normal title containing 'run' (regression)", () => {
    expect(sanitizeTitle("Fun Run at the Park")).toBe("Fun Run at the Park");
  });

  it("passes through title with 'run on' not matching schedule pattern (regression)", () => {
    expect(sanitizeTitle("Trail Run on the Beach")).toBe("Trail Run on the Beach");
  });
});

// ── sanitizeHares ──

describe("sanitizeHares", () => {
  it("#3158: clears a pick-up hash, which has no set hare", () => {
    expect(sanitizeHares("Pick-Up Hash!")).toBeNull();
    expect(sanitizeHares("pickup hash")).toBeNull();
    expect(sanitizeHares("Pick Up Hash - it's you!")).toBeNull();
    expect(sanitizeHares("Pick-up Hash (unless someone volunteers before next Wednesday)")).toBeNull();
    expect(sanitizeHares("Pick-Up Hash Hounds")).toBe("Pick-Up Hash Hounds");
  });

  it("passes through normal hare names", () => {
    expect(sanitizeHares("Mudflap & Trail Blazer")).toBe("Mudflap & Trail Blazer");
  });

  it("returns null for undefined/null/empty", () => {
    expect(sanitizeHares(undefined)).toBeNull();
    expect(sanitizeHares(null)).toBeNull();
    expect(sanitizeHares("")).toBeNull();
    expect(sanitizeHares("  ")).toBeNull();
  });

  it("returns null for TBD/TBA placeholders", () => {
    expect(sanitizeHares("TBD")).toBeNull();
    expect(sanitizeHares("TBA")).toBeNull();
    expect(sanitizeHares("Needed")).toBeNull();
  });

  // #2392 Tacoma H3 — a bare 4-digit year ("1987") leaked from the
  // "TH3 Analversary (1987)" title parenthetical is never a hare.
  it("returns null for a bare 4-digit year (#2392)", () => {
    expect(sanitizeHares("1987")).toBeNull();
    expect(sanitizeHares("2011")).toBeNull();
    // A year embedded in a real name is preserved.
    expect(sanitizeHares("Class of 1987")).toBe("Class of 1987");
  });

  it("returns null for hare-needed phrasings ('Hare required!', 'Hares wanted') — WS6 #1521/#1523", () => {
    // Capital H3 emits "Hare required!" for unstaffed runs. Without WS6, this
    // text persisted in `haresText` because sanitizeHares didn't recognize it
    // as a placeholder. WS6 extended PLACEHOLDER_HARES_NEEDED_RE so the merge
    // pipeline clears these on the next scrape.
    expect(sanitizeHares("Hare required!")).toBeNull();
    expect(sanitizeHares("Hare required")).toBeNull();
    expect(sanitizeHares("Hares required")).toBeNull();
    expect(sanitizeHares("Hare wanted")).toBeNull();
    expect(sanitizeHares("Hares wanted!")).toBeNull();
  });

  it("returns null for sentence-shaped CTAs (#963)", () => {
    // Live City H3 #1920 case: the source description starts "Hare - We need
    // a Hare, Contact Full Load!" and the adapter passes the value through
    // verbatim. sanitizeHares must catch the embedded "need a Hare" phrase
    // (via CTA_EMBEDDED_PATTERNS) and return null so the merge UPDATE path
    // writes haresText: null and clears any stale "real" hare value (#949).
    expect(sanitizeHares("We need a Hare, Contact Full Load!")).toBeNull();
    expect(sanitizeHares("Need a hare for this trail")).toBeNull();
    expect(sanitizeHares("Hare needed — please volunteer")).toBeNull();
    expect(sanitizeHares("Looking for a hare")).toBeNull();
  });

  it("does NOT clear legitimate hare names that contain the word 'need' (no false positives)", () => {
    // Defensive: a hare name like "Need For Speed" or "Needled" should not
    // be misclassified as a CTA. CTA_EMBEDDED_PATTERNS requires "need" to
    // be followed by "(a) hare(s)", so these pass through.
    expect(sanitizeHares("Need For Speed")).toBe("Need For Speed");
    expect(sanitizeHares("Needled")).toBe("Needled");
  });

  it("truncates at boilerplate marker 'WHAT TIME'", () => {
    expect(sanitizeHares("Captain Hash WHAT TIME: 6:30 PM")).toBe("Captain Hash");
  });

  it("truncates at boilerplate marker 'WHERE:'", () => {
    expect(sanitizeHares("Captain Hash WHERE: The Pub")).toBe("Captain Hash");
  });

  it("truncates at boilerplate marker 'Location:'", () => {
    expect(sanitizeHares("Penis Colada Location: Probably Bolton")).toBe("Penis Colada");
  });

  it("truncates at 'Hash Cash' marker", () => {
    expect(sanitizeHares("Alice & Bob Hash Cash: $5")).toBe("Alice & Bob");
  });

  it("truncates at 'Registration' marker", () => {
    expect(sanitizeHares("Captain Hash Registration: http://example.com")).toBe("Captain Hash");
  });

  it("truncates at 'Directions:' marker", () => {
    expect(sanitizeHares("Trail Blazer Directions: Take I-95 North")).toBe("Trail Blazer");
  });

  it("truncates at 'Length:' marker", () => {
    expect(sanitizeHares("Mudflap Length: 3 miles")).toBe("Mudflap");
  });

  it("truncates at 'Distance:' marker", () => {
    expect(sanitizeHares("Captain Hash Distance: 5k")).toBe("Captain Hash");
  });

  it("truncates at 'Price:' marker", () => {
    expect(sanitizeHares("Alice Price: $10")).toBe("Alice");
  });

  it("caps at 200 chars with smart truncation", () => {
    const longHares = "A".repeat(100) + ", " + "B".repeat(100) + ", " + "C".repeat(50);
    const result = sanitizeHares(longHares);
    expect(result!.length).toBeLessThanOrEqual(200);
    // Should truncate at last comma
    expect(result).not.toContain("C");
  });

  // Fix 1: word boundary prevents false positive on "on on" substring
  it("does not truncate hare name containing 'on on' substring", () => {
    expect(sanitizeHares("Son on of a Peach")).toBe("Son on of a Peach");
  });

  it("does not truncate hare name containing 'Start' substring (Headstart)", () => {
    expect(sanitizeHares("Headstart")).toBe("Headstart");
  });

  it("still truncates at real On On boilerplate marker", () => {
    expect(sanitizeHares("Captain Hash On On: The Pub")).toBe("Captain Hash");
  });

  it("still truncates at real On-On boilerplate marker", () => {
    expect(sanitizeHares("Captain Hash On-On: The Pub")).toBe("Captain Hash");
  });

  it("returns null when the whole value is boilerplate (#819)", () => {
    // Stale "On On Q" canonical value was surviving because the old impl only
    // truncated when the marker was mid-string (idx > 0), leaving idx===0 as
    // a pass-through. See bangkokhash hare-boilerplate-leak audit.
    expect(sanitizeHares("On On Q")).toBeNull();
    expect(sanitizeHares("On-On The Pub")).toBeNull();
    expect(sanitizeHares("On On: 6:30 at The Pub")).toBeNull();
  });

  // Fix 2: URL rejection
  it("rejects bare URL as hare value", () => {
    expect(sanitizeHares("https://maps.app.goo.gl/cqc9yN889CTN23vLA")).toBeNull();
  });

  it("rejects http URL as hare value", () => {
    expect(sanitizeHares("http://example.com/hares")).toBeNull();
  });

  // Fix 3: single-character artifact rejection
  it("rejects single-character hare value as scraping artifact", () => {
    expect(sanitizeHares("S")).toBeNull();
    expect(sanitizeHares("A")).toBeNull();
  });

  it("passes through two-character hare name", () => {
    expect(sanitizeHares("Al")).toBe("Al");
  });

  it("returns null for 'Sign up!' CTA text", () => {
    expect(sanitizeHares("Sign up!")).toBeNull();
    expect(sanitizeHares("sign up")).toBeNull();
    expect(sanitizeHares("Sign Up")).toBeNull();
  });

  it("returns null for 'volunteer' CTA text", () => {
    expect(sanitizeHares("Volunteer")).toBeNull();
    expect(sanitizeHares("volunteer")).toBeNull();
  });

  it("does not filter names containing 'sign' as substring", () => {
    expect(sanitizeHares("Stop Sign Steve")).toBe("Stop Sign Steve");
  });

  // ── mid-string PII scrubbing (#2227, generalized to every adapter) ──

  it("strips a mid-string international phone, keeping co-hares", () => {
    expect(sanitizeHares("EM Blank Space +82 10-7152-6362, EM Seoul Ultraman")).toBe(
      "EM Blank Space, EM Seoul Ultraman",
    );
    expect(sanitizeHares("Slippery +44 7911 123456")).toBe("Slippery");
  });

  it("strips a Korean domestic mobile from the hare field", () => {
    expect(sanitizeHares("ASBO 010-2354-1741")).toBe("ASBO");
  });

  it("strips a North American phone (dashed and parenthesized)", () => {
    expect(sanitizeHares("Captain Hash 415-555-1212")).toBe("Captain Hash");
    // Co-hare after a mid-string phone is rescued — the boilerplate "(\\d{3})"
    // truncation would otherwise drop "Bob".
    expect(sanitizeHares("Alice (415) 555-1212 & Bob")).toBe("Alice & Bob");
    // No separator after the area-code paren — covered by PAREN_NA_PHONE_RE
    // (the audit's PHONE_NUMBER_RE misses it). Codex review on #2248.
    expect(sanitizeHares("Captain Hash (415)555-1212")).toBe("Captain Hash");
  });

  it("strips an email embedded in the hare field", () => {
    expect(sanitizeHares("Hymen hymen@example.com")).toBe("Hymen");
  });

  it("returns null when the hare field is only PII", () => {
    expect(sanitizeHares("+82 10-9397-6199")).toBeNull();
    expect(sanitizeHares("415-555-1212")).toBeNull();
  });

  it("leaves non-PII hares byte-identical — no separator normalization (gate)", () => {
    // The containsHarePii gate means a hare with no phone/email never hits the
    // scrub's tidy pass, so its separators (here a semicolon) survive unchanged.
    // This is what keeps the corpus from churning on every merge.
    expect(sanitizeHares("Just Tip; Slippery When Wet")).toBe("Just Tip; Slippery When Wet");
    expect(sanitizeHares("Mudflap & Trail Blazer")).toBe("Mudflap & Trail Blazer");
  });

  it("does not strip legit numerics that look phone-ish (no false positives)", () => {
    expect(sanitizeHares("GM Over There (1995-1996) Memorial Run")).toBe(
      "GM Over There (1995-1996) Memorial Run",
    );
    expect(sanitizeHares("3-5 milers welcome")).toBe("3-5 milers welcome");
  });
});

// ── isImplausibleEndTime (#2395) ──

describe("isImplausibleEndTime", () => {
  it("rejects an inverted afternoon→morning range (SWH3 #1791)", () => {
    expect(isImplausibleEndTime("13:30", "09:00")).toBe(true);
  });

  it("keeps a normal forward range", () => {
    expect(isImplausibleEndTime("13:30", "16:00")).toBe(false);
    expect(isImplausibleEndTime("18:30", "21:00")).toBe(false);
  });

  it("preserves a genuine short cross-midnight overnight trail", () => {
    expect(isImplausibleEndTime("22:00", "01:00")).toBe(false);
    expect(isImplausibleEndTime("23:30", "00:30")).toBe(false);
  });

  it("lets a row that ends on a later day end earlier on the clock (#2438)", () => {
    expect(isImplausibleEndTime("14:00", "11:00", { date: "2026-08-14", endDate: "2026-08-16" })).toBe(false);
  });

  it("still rejects the inverted range when the row ends the day it starts", () => {
    expect(isImplausibleEndTime("13:30", "09:00", { date: "2026-08-14", endDate: "2026-08-14" })).toBe(true);
    expect(isImplausibleEndTime("13:30", "09:00", { date: "2026-08-14" })).toBe(true);
  });

  it("returns false when either time is missing or unparseable", () => {
    expect(isImplausibleEndTime(undefined, "09:00")).toBe(false);
    expect(isImplausibleEndTime("13:30", null)).toBe(false);
    expect(isImplausibleEndTime("13:30", "garbage")).toBe(false);
  });
});

// ── friendlyKennelName ──

describe("friendlyKennelName", () => {
  it("returns shortName when longer than 4 chars", () => {
    expect(friendlyKennelName("Houston H3", "Houston Hash House Harriers")).toBe("Houston H3");
  });

  it("returns shortName when longer than 4 chars (SeaMon)", () => {
    expect(friendlyKennelName("SeaMon", "Seattle Monday Hash House Harriers")).toBe("SeaMon");
  });

  it("expands short code using fullName with HHH suffix", () => {
    expect(friendlyKennelName("H5", "Harrisburg-Hershey Hash House Harriers")).toBe("Harrisburg-Hershey H3");
  });

  it("expands short code (GAL)", () => {
    expect(friendlyKennelName("GAL", "Galveston Hash House Harriers")).toBe("Galveston H3");
  });

  it("expands short code (OCH3)", () => {
    expect(friendlyKennelName("OCH3", "Old Coulsdon Hash House Harriers")).toBe("Old Coulsdon H3");
  });

  it("returns fullName as-is when no HHH suffix", () => {
    expect(friendlyKennelName("SFM", "South Fulton Mob")).toBe("South Fulton Mob");
  });

  it("returns fullName as-is when no HHH suffix (LBH)", () => {
    expect(friendlyKennelName("LBH", "Love Bucket Hash")).toBe("Love Bucket Hash");
  });

  it("returns shortName when fullName equals shortName", () => {
    expect(friendlyKennelName("H6", "H6")).toBe("H6");
  });

  it("returns shortName when fullName is null", () => {
    expect(friendlyKennelName("H5", null)).toBe("H5");
  });

  it("returns shortName when stripping HHH leaves empty string", () => {
    expect(friendlyKennelName("HHH", "Hash House Harriers")).toBe("HHH");
  });

  // Mid-string "Hash House Harriers" (not just suffix) must still be stripped —
  // the old suffix-only regex left these fully verbose. (H7 follow-up)
  it.each([
    // shortName, fullName, expected
    ["RH3C", "Renegade Hash House Harriers Columbus", "Renegade Columbus H3"],
    ["HHHS", "Hash House Harriers Singapore", "Singapore H3"],
    ["SOH4", "Syracuse On-On-Dog-A Hash House Harriers & Harriettes", "Syracuse On-On-Dog-A H3"],
    ["SLH3", "SLASH (South London Hash House Harriers)", "SLASH H3"],
    // Single-t "Harriets" trailing co-name (Gemini review #1895).
    ["LH4", "Hong Kong Ladies Hash House Harriers & Harriets", "Hong Kong Ladies H3"],
  ])("strips mid-string HHH: %s", (short, full, expected) => {
    expect(friendlyKennelName(short, full as string)).toBe(expected);
  });

  it("returns the >4-char shortName verbatim for H7 (Hamburg H7), bypassing the verbose fullName", () => {
    expect(
      friendlyKennelName("Hamburg H7", "Hansestadt Hamburg Hash House Harriers Hummel Hummel"),
    ).toBe("Hamburg H7");
  });

  it("handles 'Hash House Harriers and Harriettes' suffix (DH4)", () => {
    expect(friendlyKennelName("DH4", "Dayton Hash House Harriers and Harriettes")).toBe("Dayton H3");
  });

  it("returns fullName when only 'Hash House Harriettes' (no Harriers)", () => {
    // "Hash House Harriettes" alone (without "Harriers") is not the standard HHH suffix
    expect(friendlyKennelName("XH3", "Example Hash House Harriettes")).toBe("Example Hash House Harriettes");
  });
});

// ── rewriteStaleDefaultTitle ──

describe("rewriteStaleDefaultTitle", () => {
  it("rewrites kennelCode-based title to display name (case-insensitive)", () => {
    expect(rewriteStaleDefaultTitle("KWH3 Trail", "kwh3", "Key West H3", "Key West Hash House Harriers"))
      .toBe("Key West H3 Trail");
  });

  it("rewrites kennelCode-based title with run number", () => {
    expect(rewriteStaleDefaultTitle("kwh3 Trail #42", "kwh3", "Key West H3", "Key West Hash House Harriers"))
      .toBe("Key West H3 Trail #42");
  });

  it("rewrites FEH3 to Fort Eustis H3", () => {
    expect(rewriteStaleDefaultTitle("FEH3 Trail", "feh3", "Fort Eustis H3", "Fort Eustis Hash House Harriers"))
      .toBe("Fort Eustis H3 Trail");
  });

  it("does not rewrite non-default titles", () => {
    expect(rewriteStaleDefaultTitle("Halloween Hash Bash", "kwh3", "Key West H3", "Key West Hash House Harriers"))
      .toBe("Halloween Hash Bash");
  });

  it("does not rewrite when display name matches kennelCode", () => {
    expect(rewriteStaleDefaultTitle("nych3 Trail", "nych3", "NYCH3", "New York City Hash House Harriers"))
      .toBe("nych3 Trail");
  });

  it("returns original title when no match", () => {
    expect(rewriteStaleDefaultTitle("Something Else", "kwh3", "Key West H3", null))
      .toBe("Something Else");
  });

  // ── alias rewriting (#884 Bristol H3 — "BRIS Trail" stale prefix) ──

  it("rewrites alias-prefixed stale titles to display name (#884)", () => {
    // Bristol H3's source page emits the kennel code "BRIS" in column 1.
    // Old DB rows landed with title "BRIS Trail" before the kennel was renamed
    // to shortName="Bristol H3". The kennelCode rewrite alone wouldn't match
    // because "bristolh3" isn't a prefix of "BRIS Trail" — but "BRIS" is in
    // the alias list, so the rewrite catches it.
    expect(
      rewriteStaleDefaultTitle("BRIS Trail", "bristolh3", "Bristol H3", "Bristol Hash House Harriers", ["Bristol Hash", "BH3", "Bristol HHH", "BRIS"]),
    ).toBe("Bristol H3 Trail");
  });

  it("rewrites alias-prefixed title with run number suffix", () => {
    expect(
      rewriteStaleDefaultTitle("BRIS Trail #1357", "bristolh3", "Bristol H3", "Bristol Hash House Harriers", ["BRIS"]),
    ).toBe("Bristol H3 Trail #1357");
  });

  it("prefers longer alias matches over shorter (no partial-prefix collision)", () => {
    // "Bristol HHH" (longer) and "Bristol" (hypothetical shorter) — must match
    // the longer one first so the suffix " HHH Trail" doesn't survive.
    expect(
      rewriteStaleDefaultTitle("Bristol HHH Trail", "bristolh3", "Bristol H3", "Bristol Hash House Harriers", ["Bristol", "Bristol HHH"]),
    ).toBe("Bristol H3 Trail");
  });

  it("skips aliases that equal the current display name (no-op rewrite)", () => {
    // "Bristol H3" alias would just rebuild the same string — should be filtered.
    expect(
      rewriteStaleDefaultTitle("Bristol H3 Trail", "bristolh3", "Bristol H3", "Bristol Hash House Harriers", ["Bristol H3", "BRIS"]),
    ).toBe("Bristol H3 Trail");
  });

  it("does not rewrite when no alias or kennelCode prefix matches", () => {
    expect(
      rewriteStaleDefaultTitle("The Posset Cup", "bristolh3", "Bristol H3", "Bristol Hash House Harriers", ["BRIS"]),
    ).toBe("The Posset Cup");
  });

  it("rewrites when only aliases are stale (kennelCode === displayName)", () => {
    // For kennels where kennelCode = displayName, the old behavior returned
    // immediately without rewriting any aliases. The fix lets aliases
    // continue to drive rewrites.
    expect(
      rewriteStaleDefaultTitle("OldName Trail", "currentname", "currentname", "Current Name H3", ["OldName"]),
    ).toBe("currentname Trail");
  });

  it("ignores empty/whitespace aliases", () => {
    expect(
      rewriteStaleDefaultTitle("BRIS Trail", "bristolh3", "Bristol H3", "Bristol Hash House Harriers", ["", "  ", "BRIS"]),
    ).toBe("Bristol H3 Trail");
  });

  it("aliases parameter is optional (back-compat with existing callers)", () => {
    // Existing call sites that don't pass aliases must keep working.
    expect(rewriteStaleDefaultTitle("kwh3 Trail #42", "kwh3", "Key West H3", "Key West Hash House Harriers"))
      .toBe("Key West H3 Trail #42");
  });

  it("sorts equal-length aliases deterministically (insertion order independent)", () => {
    // Two equal-length aliases ("AAA" and "BBB", both length 3). The internal
    // sort uses length desc then localeCompare, so the compiled regex (and
    // its cache key) must be identical regardless of which order callers
    // pass the aliases in. We assert stable rewrite behavior on both inputs
    // for both orderings — if the tiebreaker were missing, the Set's
    // insertion order would leak into the regex alternation order. While
    // the resulting regex is functionally equivalent under simple prefix
    // matching, the cache key would diverge and fragment the cache.
    const display = "Foo H3";
    const long = "Foo Hash House Harriers";
    const order1 = rewriteStaleDefaultTitle("AAA Trail #1", "fooh3", display, long, ["AAA", "BBB"]);
    const order2 = rewriteStaleDefaultTitle("AAA Trail #1", "fooh3", display, long, ["BBB", "AAA"]);
    expect(order1).toBe("Foo H3 Trail #1");
    expect(order2).toBe(order1);

    const order3 = rewriteStaleDefaultTitle("BBB Trail #2", "fooh3", display, long, ["AAA", "BBB"]);
    const order4 = rewriteStaleDefaultTitle("BBB Trail #2", "fooh3", display, long, ["BBB", "AAA"]);
    expect(order3).toBe("Foo H3 Trail #2");
    expect(order4).toBe(order3);
  });

  // ── Bristol GREY canonical-form regression ──
  //
  // Locks in the chosen canonical default-title format for short-coded
  // kennels: `<friendlyKennelName(shortName, fullName)> Trail [#N]`.
  // friendlyKennelName("GREY", "Bristol Greyhound Hash House Harriers")
  // returns "Bristol Greyhound H3", so both the legacy `"GREY Trail"` and
  // the kennelCode-prefixed `"bristol-grey Trail"` rewrite to the same form.
  describe("Bristol GREY canonical title", () => {
    const greyAliases = ["Bristol Greyhound Hash", "Greyhound Hash", "GREY"];
    const rewriteGrey = (title: string) =>
      rewriteStaleDefaultTitle(title, "bristol-grey", "GREY", "Bristol Greyhound Hash House Harriers", greyAliases);

    it("expands GREY/bristol-grey to 'Bristol Greyhound H3' via friendlyKennelName", () => {
      expect(friendlyKennelName("GREY", "Bristol Greyhound Hash House Harriers"))
        .toBe("Bristol Greyhound H3");
    });

    it.each([
      ["alias-prefixed default title", "GREY Trail", "Bristol Greyhound H3 Trail"],
      ["kennelCode-prefixed default title", "bristol-grey Trail", "Bristol Greyhound H3 Trail"],
      ["alias-prefixed default title with run number", "GREY Trail #42", "Bristol Greyhound H3 Trail #42"],
      ["non-default real title (left alone)", "Le Caniveau's Birthday Hash", "Le Caniveau's Birthday Hash"],
    ])("rewrites %s", (_label, input, expected) => {
      expect(rewriteGrey(input)).toBe(expected);
    });

    it("regression — kwh3 still rewrites correctly (no drift)", () => {
      expect(rewriteStaleDefaultTitle("KWH3 Trail", "kwh3", "Key West H3", "Key West Hash House Harriers"))
        .toBe("Key West H3 Trail");
    });
  });
});

// ── resolveUpdatedTitle (#2065 — heal stale placeholder titles on update) ──

describe("resolveUpdatedTitle", () => {
  const sh3 = { kennelCode: "sh3-wa", shortName: "SH3", fullName: "Seattle Hash House Harriers", aliases: [] };

  it("re-synthesizes the default when incoming is empty and existing is a stale placeholder", () => {
    // The #2065 adapter clears "SH3 #? (TBD)" to "". On update the old logic
    // preserved the stale placeholder via `?? existingEvent.title`; now it heals.
    expect(resolveUpdatedTitle("", "SH3 #? (TBD)", sh3, null, "sh3-wa")).toBe("Seattle H3 Trail");
    expect(resolveUpdatedTitle("", "SH3 #? (TBD)", sh3, 1011, "sh3-wa")).toBe("Seattle H3 Trail #1011");
  });

  it("rebuilds a synthesized default when the run number changed (#2811)", () => {
    expect(resolveUpdatedTitle("Seattle H3 Trail #2544", "Seattle H3 Trail #2543", sh3, 2544, "sh3-wa")).toBe("Seattle H3 Trail #2544");
  });

  it("keeps a synthesized default when the incoming row has no run number", () => {
    expect(resolveUpdatedTitle(undefined, "Seattle H3 Trail #2543", sh3, null, "sh3-wa")).toBe("Seattle H3 Trail #2543");
  });

  it("preserves a real existing title when incoming is empty", () => {
    expect(resolveUpdatedTitle("", "Catholic School Girl", sh3, 1011, "sh3-wa")).toBe("Catholic School Girl");
  });

  it("uses a real incoming title over the existing one", () => {
    expect(resolveUpdatedTitle("Operation Dickcheese", "SH3 #? (TBD)", sh3, null, "sh3-wa")).toBe("Operation Dickcheese");
  });

  it("rewrites a stale kennelCode prefix on the incoming title", () => {
    expect(resolveUpdatedTitle("sh3-wa Trail #5", null, sh3, 5, "sh3-wa")).toBe("Seattle H3 Trail #5");
  });

  it("synthesizes when both incoming and existing are absent", () => {
    expect(resolveUpdatedTitle(undefined, null, sh3, 7, "sh3-wa")).toBe("Seattle H3 Trail #7");
  });

  // #2233 — a higher-trust source's placeholder title must NOT clobber a real
  // theme already on the canonical. The WA Hash Google Calendar (trust 7) emits
  // "SH3 #?" / "Seattle H3 Trail" stubs on the same date as the sheet's themed
  // run; pre-fix the stub took the full-update branch and overwrote the theme.
  it("does not let a themeless placeholder incoming clobber a real existing title", () => {
    expect(resolveUpdatedTitle("SH3 #?", "Gender Blender", sh3, 1020, "sh3-wa")).toBe("Gender Blender");
    expect(resolveUpdatedTitle("SH3 #? (TBD)", "Hashmas", sh3, 1025, "sh3-wa")).toBe("Hashmas");
  });

  it("does not let a synthesized-default incoming clobber a real existing title", () => {
    expect(resolveUpdatedTitle("Seattle H3 Trail", "Gender Blender", sh3, 1020, "sh3-wa")).toBe("Gender Blender");
    expect(resolveUpdatedTitle("sh3-wa Trail #1020", "Gender Blender", sh3, 1020, "sh3-wa")).toBe("Gender Blender");
  });
});

// ── sanitizeLocation ──

describe("sanitizeLocation", () => {
  it.each([
    ["Memorial Park - Picnic Lane - https://maps.app.goo.gl/d73XCCKkK4H9KTuTA", "Memorial Park - Picnic Lane"], // #4100
    ["Laurelwood Park - ", "Laurelwood Park"], // #4111
    ["Back parking lot of cubberly community center : 37.416526, -122.108345", "Back parking lot of cubberly community center"], // #4112
    ["Inman Park, 299 Leupp Lane, Somerset, NJ 08873\nGPS: 40.5123, -74.5123", "Inman Park, 299 Leupp Lane, Somerset, NJ 08873"],
    ["Bahnhof Steinwenden GPS: 49.454321, 7.531234", "Bahnhof Steinwenden"],
    ["Parkplatz, Kaiserslautern Link : https://maps.app.goo.gl/x", "Parkplatz, Kaiserslautern"],
    ["Hamlin Park- East parking lot (google maps: https://maps.app.goo.gl/x", "Hamlin Park- East parking lot"],
    ["701 Laurel Street, Menlo Park, CA 94025, USA @", "701 Laurel Street, Menlo Park, CA 94025, USA"],
    ["Spotts Park;", "Spotts Park"],
    ["Pony Boy's Pool! 1329 S Rolling Rd, Catonsville, MD 21228|", "Pony Boy's Pool! 1329 S Rolling Rd, Catonsville, MD 21228"],
  ])("drops what is left dangling after a link or coordinates go: %s", (raw, clean) => {
    expect(sanitizeLocation(raw)).toBe(clean);
    expect(sanitizeLocation(clean)).toBe(clean);
  });

  it.each(["Location:", "Start location: https://maps.app.goo.gl/x", "W3W:", "GPS: 40.5123, -74.5123", "TBD -", "@", "TRAIL:"])(
    "stores no venue for a label with nothing after it: %s",
    (raw) => expect(sanitizeLocation(raw)).toBeNull(),
  );

  it.each(["The Link", "Treasure Map", "Trail Head Cafe", "Co-Op", "Location Cafe", "St. James's Gate (rear)", "Trail"])(
    "keeps a name that only looks like a label: %s",
    (name) => expect(sanitizeLocation(name)).toBe(name),
  );

  it("#4016: drops a repeated address part only where a word starts", () => {
    expect(sanitizeLocation("Bismarckplatz, Bismarckpl., 70197 Stuttgart, Germany")).toBe("Bismarckplatz, 70197 Stuttgart, Germany");
    expect(sanitizeLocation("Wisconsin Dells, WI, USA")).toBe("Wisconsin Dells, WI, USA");
    expect(sanitizeLocation("Here, There and Every Where, Hollywood, FL")).toBe("Here, There and Every Where, Hollywood, FL");
    expect(sanitizeLocation("North San Miguel Road & Barcelona Place, N San Miguel Rd & Barcelona Pl, Walnut, CA"))
      .toBe("North San Miguel Road & Barcelona Place, Walnut, CA");
  });

  it("#3124: drops a link in parentheses or markdown, keeping the place", () => {
    expect(sanitizeLocation("Montgomery Park (https://maps.app.goo.gl/KT3Ku8dFiBg54tuc8)")).toBe("Montgomery Park");
    expect(sanitizeLocation("Vessel NOLA, [3835 Iberville St New Orleans, LA](https://maps.google.com/x)"))
      .toBe("Vessel NOLA, 3835 Iberville St New Orleans, LA");
    // Rows stored before the fix still end in " (" or a half link.
    expect(sanitizeLocation("Montgomery Park (")).toBe("Montgomery Park");
    expect(sanitizeLocation("Annunciation Rec Center, [800 Race St, New Orleans, LA 70130]("))
      .toBe("Annunciation Rec Center, 800 Race St, New Orleans, LA 70130");
    expect(sanitizeLocation("Trailhead, Renton (47.541007, -122.096222 (")).toBe("Trailhead, Renton");
    expect(sanitizeLocation("Café (Bar) Mitte")).toBe("Café (Bar) Mitte");
  });

  it("drops 'Start Location TBA' / 'Location TBD' placeholders (plan 5.6, PR A)", () => {
    expect(sanitizeLocation("Start Location TBA")).toBeNull();
    expect(sanitizeLocation("Location TBD")).toBeNull();
    expect(sanitizeLocation("location tba.")).toBeNull();
    expect(sanitizeLocation("Maps, Location TBD")).toBeNull();
    expect(sanitizeLocation("Maps, The Pub")).toBe("The Pub");
    expect(sanitizeLocation("Location of start TBA")).toBe("Location of start TBA");
  });

  it("passes through normal locations", () => {
    expect(sanitizeLocation("The Pub")).toBe("The Pub");
  });

  it("returns null for TBA", () => {
    expect(sanitizeLocation("TBA")).toBeNull();
  });

  it("returns null for TBD", () => {
    expect(sanitizeLocation("TBD")).toBeNull();
  });

  it("returns null for TBC", () => {
    expect(sanitizeLocation("TBC")).toBeNull();
  });

  it("returns null for bare URLs", () => {
    expect(sanitizeLocation("https://maps.google.com/some-place")).toBeNull();
  });

  it("returns null for undefined", () => {
    expect(sanitizeLocation(undefined)).toBeNull();
  });

  it("returns null for null — explicit-clear signal from adapters (#1516)", () => {
    // Auckland Hussies #1516 classifier emits `location: null` for joint-run
    // annotation rows so the merge UPDATE path overwrites stale `locationName`
    // from previous scrapes (e.g. "With the men on a Monday night - 4pm").
    expect(sanitizeLocation(null)).toBeNull();
  });

  it("returns null for empty/whitespace", () => {
    expect(sanitizeLocation("  ")).toBeNull();
  });

  it("strips embedded URLs from location text", () => {
    expect(sanitizeLocation("The Pub https://example.com")).toBe("The Pub");
  });

  it("strips embedded URLs from location text (maps URL)", () => {
    expect(sanitizeLocation("Location https://maps.app.goo.gl/xyz Rest")).toBe("Location Rest");
  });

  it("collapses double commas", () => {
    expect(sanitizeLocation("Pub,, Boston, MA")).toBe("Pub, Boston, MA");
  });

  it("uppercases trailing 2-letter US state abbreviation", () => {
    expect(sanitizeLocation("65 Fairchild St, Charleston, sc")).toBe("65 Fairchild St, Charleston, SC");
  });

  it("removes exact duplicate segments", () => {
    expect(sanitizeLocation("Brooklyn, NY, Brooklyn, NY")).toBe("Brooklyn, NY");
  });

  it("deduplicates segments case-insensitively", () => {
    expect(sanitizeLocation("The Pub, the pub, Boston, MA")).toBe("The Pub, Boston, MA");
  });

  it("deduplicates full garbled Meetup venue string", () => {
    expect(sanitizeLocation("Miami Miami, FL, Miami Miami, FL, Florida, FL")).toBe("Miami Miami, FL, Florida");
  });

  it("preserves normal multi-segment locations", () => {
    expect(sanitizeLocation("Central Park Tavern, 100 W 67th St, New York, NY")).toBe("Central Park Tavern, 100 W 67th St, New York, NY");
  });

  it("preserves single-segment locations (no commas)", () => {
    expect(sanitizeLocation("The Pub")).toBe("The Pub");
  });

  it("returns null for Registration: URL values", () => {
    expect(sanitizeLocation("Registration: https://example.com/signup")).toBeNull();
  });

  it("returns null for bare 'Registration' placeholder", () => {
    expect(sanitizeLocation("Registration")).toBeNull();
  });

  it("returns null for placeholder revealed after URL stripping", () => {
    expect(sanitizeLocation("TBD https://example.com")).toBeNull();
  });

  it("uppercases state abbreviation without space after comma", () => {
    expect(sanitizeLocation("The Pub, Charleston,sc")).toBe("The Pub, Charleston, SC");
  });

  it("filters 'Online event' as invalid location", () => {
    expect(sanitizeLocation("Online event")).toBeNull();
    expect(sanitizeLocation("online")).toBeNull();
    expect(sanitizeLocation("Online Event")).toBeNull();
  });

  it("strips trailing decimal coordinate pair after period", () => {
    expect(sanitizeLocation("Park at 9801 Durant Rd, Raleigh. 35.898606316275696, -78.57963120196699"))
      .toBe("9801 Durant Rd, Raleigh");
  });

  it("strips trailing decimal coordinate pair after comma", () => {
    expect(sanitizeLocation("123 Main St, Springfield, 39.7817, -89.6501"))
      .toBe("123 Main St, Springfield");
  });

  it("strips leading decimal coordinate pair", () => {
    expect(sanitizeLocation("30.290552, -97.772365, the corner of Enfield and Exposition"))
      .toBe("the corner of Enfield and Exposition");
  });

  it("does not strip non-coordinate trailing numbers", () => {
    expect(sanitizeLocation("Suite 200, 123 Main St")).toBe("Suite 200, 123 Main St");
  });

  it("strips coordinate pair with negative lat", () => {
    expect(sanitizeLocation("Some Park, City. -33.8688, 151.2093"))
      .toBe("Some Park, City");
  });

  it("removes trailing period left after coordinate stripping", () => {
    expect(sanitizeLocation("Park at 9801 Durant Rd, Raleigh. 35.898606, -78.579631"))
      .toBe("9801 Durant Rd, Raleigh");
  });

  it("strips 3-decimal coordinate pairs (common Google Calendar export)", () => {
    expect(sanitizeLocation("Some Park, Raleigh. 35.898, -78.579")).toBe("Some Park, Raleigh");
  });

  it("strips bare coordinate pairs without separator prefix", () => {
    expect(sanitizeLocation("Some Park 35.898606, -78.579631")).toBe("Some Park");
  });

  it("does not strip coordinates with too few decimal places (avoids false positives)", () => {
    expect(sanitizeLocation("Place, City. 35.9, -78.6")).toBe("Place, City. 35.9, -78.6");
  });

  it("strips leading 'Maps,' prefix from Google Calendar location", () => {
    expect(sanitizeLocation("Maps, 64A Market St, Portland, ME 04101, USA"))
      .toBe("64A Market St, Portland, ME 04101, USA");
  });

  it("strips 'Meet at' instruction prefix from location", () => {
    expect(sanitizeLocation("Meet at Mikeys Late Night Slice 6562 Riverside Drive Dublin"))
      .toBe("Mikeys Late Night Slice 6562 Riverside Drive Dublin");
  });

  it("strips 'Park at' instruction prefix from location", () => {
    expect(sanitizeLocation("Park at 9801 Durant Rd, Raleigh"))
      .toBe("9801 Durant Rd, Raleigh");
  });

  it("strips 'Start at' instruction prefix from location", () => {
    expect(sanitizeLocation("Start at Central Park")).toBe("Central Park");
  });

  it("strips 'Head to' instruction prefix from location", () => {
    expect(sanitizeLocation("Head to The Pub, 123 Main St")).toBe("The Pub, 123 Main St");
  });

  it("strips 'Gather at' instruction prefix from location", () => {
    expect(sanitizeLocation("Gather at the pavilion")).toBe("the pavilion");
  });

  it("preserves location starting with 'Meeting' (not an instruction prefix)", () => {
    expect(sanitizeLocation("Meeting Room B, 123 Main St")).toBe("Meeting Room B, 123 Main St");
  });

  it("strips instruction prefix case-insensitively", () => {
    expect(sanitizeLocation("MEET AT The Bar")).toBe("The Bar");
  });

  it("strips 'Park at' + trailing GPS coordinates together", () => {
    expect(sanitizeLocation("Park at 9801 Durant Rd, Raleigh. 35.898606, -78.579631"))
      .toBe("9801 Durant Rd, Raleigh");
  });

  it("strips instruction text after em-dash", () => {
    expect(sanitizeLocation("Santa Cruz, CA — check Facebook for detrails")).toBe("Santa Cruz, CA");
  });

  it("strips instruction text after en-dash", () => {
    expect(sanitizeLocation("Downtown Park – see website for details")).toBe("Downtown Park");
  });

  it("strips instruction text after period", () => {
    expect(sanitizeLocation("Central Park. Check Facebook for updates")).toBe("Central Park");
  });

  it("preserves location with legitimate em-dash (venue name)", () => {
    expect(sanitizeLocation("The Pub — A Fine Establishment")).toBe("The Pub — A Fine Establishment");
  });

  it("deduplicates abbreviated intersection name (LBH3 pattern)", () => {
    expect(sanitizeLocation("North San Miguel Road & Barcelona Place, N San Miguel Rd & Barcelona Pl, Walnut, CA 91789, USA"))
      .toBe("North San Miguel Road & Barcelona Place, Walnut, CA 91789, USA");
  });

  it("does not deduplicate legitimately different address segments", () => {
    expect(sanitizeLocation("123 Main St, Suite 200, Springfield, IL"))
      .toBe("123 Main St, Suite 200, Springfield, IL");
  });

  it("deduplicates when abbreviated form is first", () => {
    expect(sanitizeLocation("N Main St, North Main Street, Springfield, IL"))
      .toBe("North Main Street, Springfield, IL");
  });

  // Contact-CTA stripping / nulling (#829 email, #831 phone).
  // LOCATION_EMAIL_CTA_RE is anchored on a leading contact verb, so multi-
  // segment addresses that merely mention an email aren't nulled. The paren-
  // strip requires a CTA verb at the start AND a contact-info signal inside
  // (digits/@/"for <noun>") so legitimate parens like "(Call Center entrance)"
  // or "The Pub (upstairs)" survive.
  it.each([
    // input → expected (null = should return null)
    ["Casa De Assover – Raleigh, NC (text Assover at 919-332-2615 for address)", "Casa De Assover – Raleigh, NC"], // #831
    ["The Usual Spot (call 555-1212 for directions)", "The Usual Spot"],
    ["Hideout Bar (message @hare for address)", "Hideout Bar"],
    ["The Pub (upstairs), Boston, MA", "The Pub (upstairs), Boston, MA"],
    ["The Conference Hall (Call Center entrance)", "The Conference Hall (Call Center entrance)"],
    ["The Pub, 123 Main St, Boston, MA — see hi@x.com", "The Pub, 123 Main St, Boston, MA"],
    ["Inquire for location: abqh3misman@gmail.com", null], // #829
    ["Email venue@example.com for address", null],
    ["Contact misman@example.org for address", null],
    ["Maps, Inquire for location: foo@example.com", null],
  ])("sanitizes contact-CTA locations: %s", (input, expected) => {
    expect(sanitizeLocation(input)).toBe(expected);
  });
});

// ── NON_ENGLISH_GEO_RE (French locale location normalization) ──

describe("NON_ENGLISH_GEO_RE", () => {
  it("matches German geographic terms", () => {
    expect(NON_ENGLISH_GEO_RE.test("Frankfurt, Bundesland Hessen")).toBe(true);
    expect(NON_ENGLISH_GEO_RE.test("Berliner Straße 42")).toBe(true);
    expect(NON_ENGLISH_GEO_RE.test("Vereinigte Staaten")).toBe(true);
  });

  it("matches Spanish geographic terms", () => {
    expect(NON_ENGLISH_GEO_RE.test("Madrid, Comunidad de Madrid")).toBe(true);
    expect(NON_ENGLISH_GEO_RE.test("Barcelona, Provincia de Barcelona")).toBe(true);
  });

  it("matches French Préfecture (ASCII-boundary compatible)", () => {
    expect(NON_ENGLISH_GEO_RE.test("Préfecture de Paris")).toBe(true);
  });

  it("does not match English geographic text", () => {
    expect(NON_ENGLISH_GEO_RE.test("Rochester, NY, USA")).toBe(false);
    expect(NON_ENGLISH_GEO_RE.test("123 Main St, Springfield, IL")).toBe(false);
  });

  it("matches French terms that start with É after a space or comma", () => {
    expect(NON_ENGLISH_GEO_RE.test("Rochester, État de New York")).toBe(true);
    expect(NON_ENGLISH_GEO_RE.test("New York, États-Unis")).toBe(true);
    expect(NON_ENGLISH_GEO_RE.test("Austin, Texas, État-Unis")).toBe(true);
    expect(NON_ENGLISH_GEO_RE.test("États Unis")).toBe(true);
  });

  it("does not match a term inside a longer word", () => {
    expect(NON_ENGLISH_GEO_RE.test("Hauptstraße 5")).toBe(false);
    expect(NON_ENGLISH_GEO_RE.test("Straßenfest")).toBe(false);
    expect(NON_ENGLISH_GEO_RE.test("Réétat de lieux")).toBe(false);
    expect(NON_ENGLISH_GEO_RE.test("Bundeslandkreis")).toBe(false);
  });
});

// ── suppressRedundantCity ──

describe("suppressRedundantCity", () => {
  it("returns city when locationName has no state code", () => {
    expect(suppressRedundantCity("The Pub", "Akron, OH")).toBe("Akron, OH");
  });

  it("returns city when city is already in locationName", () => {
    expect(suppressRedundantCity("123 Main St, Akron, OH", "Akron, OH")).toBe("Akron, OH");
  });

  it("suppresses city when locationName has state code and city differs", () => {
    expect(suppressRedundantCity("13480 Congress Lake Avenue, Hartville, OH", "Akron, OH")).toBeNull();
  });

  it("suppresses city when locationName has state + zip and city differs", () => {
    expect(suppressRedundantCity("1234 Main St, Palm Beach County, FL 33414", "Wellington, FL")).toBeNull();
  });

  it("preserves city when locationName has only street + state (no city segment)", () => {
    expect(suppressRedundantCity("123 Main St, OH", "Akron, OH")).toBe("Akron, OH");
  });

  it("preserves city when locationName is county + state (2 segments)", () => {
    expect(suppressRedundantCity("Palm Beach County, FL", "Wellington, FL")).toBe("Wellington, FL");
  });

  it("returns null when city is null", () => {
    expect(suppressRedundantCity("Some Location, NY", null)).toBeNull();
  });

  it("returns city when locationName is null", () => {
    expect(suppressRedundantCity(null, "Akron, OH")).toBe("Akron, OH");
  });

  it("suppresses neighborhood for full US address ending in country (#906)", () => {
    // N2H3 case: full address with zip + USA suffix shouldn't get a
    // reverse-geocoded neighborhood ("Marlene Village") appended.
    expect(
      suppressRedundantCity(
        "Greek Village, 301 NW Murray Blvd, Portland, OR 97229, USA",
        "Marlene Village, OR",
      ),
    ).toBeNull();
  });

  it("preserves city when full US address contains the city (#906)", () => {
    expect(
      suppressRedundantCity(
        "Greek Village, 301 NW Murray Blvd, Portland, OR 97229, USA",
        "Portland, OR",
      ),
    ).toBe("Portland, OR");
  });

  it("preserves city for international address with no zip (#906)", () => {
    expect(
      suppressRedundantCity(
        "Marina Green, San Francisco, California",
        "San Francisco, CA",
      ),
    ).toBe("San Francisco, CA");
  });

  it("suppresses neighborhood for Google-formatted US address with ZIP before state (#906)", () => {
    // Google Maps & Harrier Central both emit "...ZIP, ST, United States".
    // Note: HARRIER_CENTRAL itself is in shouldSkipReverseGeocode so this path
    // isn't reached for HC events today, but other sources emit the same shape.
    expect(
      suppressRedundantCity(
        "Apothecary Ale House, 227 Spruce Street, Morgantown, 26505-7511, WV, United States",
        "Marlene Village, WV",
      ),
    ).toBeNull();
  });

  it("preserves city when ZIP-before-state US address contains the city (#906)", () => {
    expect(
      suppressRedundantCity(
        "Apothecary Ale House, 227 Spruce Street, Morgantown, 26505-7511, WV, United States",
        "Morgantown, WV",
      ),
    ).toBe("Morgantown, WV");
  });

  it("preserves city for international address with 5-digit postal code (#906)", () => {
    // German 5-digit postal code shouldn't trigger US zip suppression.
    expect(
      suppressRedundantCity(
        "Hofbräuhaus, Platzl 9, 80331 München, Germany",
        "Munich",
      ),
    ).toBe("Munich");
    // French 5-digit postal code.
    expect(
      suppressRedundantCity(
        "Tour Eiffel, 5 Avenue Anatole France, 75007 Paris, France",
        "Paris",
      ),
    ).toBe("Paris");
  });
});

// ============================================================================
// canonical-row selection: when two sources produce rows for the same
// (kennelId, date) and the upsert disambiguation can't collapse them, pick
// exactly one row for display paths.
// ============================================================================

const EMPTY_DISPLAY_FIELDS = {
  title: null,
  haresText: null,
  locationName: null,
  locationStreet: null,
  locationCity: null,
  locationAddress: null,
  latitude: null,
  longitude: null,
  startTime: null,
  endTime: null,
  cost: null,
  sourceUrl: null,
  runNumber: null,
  description: null,
  eventLabel: null,
  trailType: null,
  dogFriendly: null,
  prelube: null,
  onAfter: null,
  endDate: null,
};

type Candidate = Parameters<typeof pickCanonicalEventId>[0][number];

function candidate(overrides: Partial<Candidate> & { id: string }): Candidate {
  return {
    trustLevel: 5,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    status: "CONFIRMED",
    ...EMPTY_DISPLAY_FIELDS,
    ...overrides,
  };
}

describe("completenessScore", () => {
  it("returns 0 for a row with no populated display fields", () => {
    expect(completenessScore(EMPTY_DISPLAY_FIELDS)).toBe(0);
  });

  it("counts each populated field exactly once", () => {
    expect(
      completenessScore({
        ...EMPTY_DISPLAY_FIELDS,
        title: "Run #42",
        startTime: "14:00",
        latitude: 33.75,
        longitude: -84.39,
      }),
    ).toBe(3);
  });

  it("treats empty strings as not-populated", () => {
    expect(
      completenessScore({
        ...EMPTY_DISPLAY_FIELDS,
        title: "",
        haresText: "",
        startTime: "",
      }),
    ).toBe(0);
  });

  it("counts lat+lng as a single unit (half a pair is useless)", () => {
    expect(
      completenessScore({ ...EMPTY_DISPLAY_FIELDS, latitude: 33.75, longitude: null }),
    ).toBe(0);
    expect(
      completenessScore({ ...EMPTY_DISPLAY_FIELDS, latitude: 33.75, longitude: -84.39 }),
    ).toBe(1);
  });

  // #1624 — eventLabel must count toward completeness so equal-trust
  // tiebreaks (recomputeCanonical / dedup-event-rows script) prefer the
  // row that carries the shared-sheet badge (Gemini + claude[bot] review
  // on PR #1721).
  it("counts eventLabel as populated (#1624)", () => {
    expect(
      completenessScore({ ...EMPTY_DISPLAY_FIELDS, eventLabel: "Bayern Nash Hash" }),
    ).toBe(1);
  });

  // #1316 — the new structured hareline fields must count toward
  // completeness so an equal-trust sibling that carries them wins the
  // canonical tiebreak (Codex review on PR #1366).
  it("counts trailType / dogFriendly / prelube as one each", () => {
    expect(
      completenessScore({
        ...EMPTY_DISPLAY_FIELDS,
        trailType: "A to A",
        dogFriendly: true,
        prelube: "SRO 5pm",
      }),
    ).toBe(3);
  });

  // #2711 — a row that knows the on-after venue carries more display value than
  // an equal-trust sibling that doesn't, so it wins the canonical tiebreak.
  it("counts onAfter as one when set, and nothing when null or empty", () => {
    expect(completenessScore({ ...EMPTY_DISPLAY_FIELDS, onAfter: "The Pub, 8pm" })).toBe(1);
    expect(completenessScore({ ...EMPTY_DISPLAY_FIELDS, onAfter: null })).toBe(0);
    expect(completenessScore({ ...EMPTY_DISPLAY_FIELDS, onAfter: "" })).toBe(0);
  });

  it("counts dogFriendly=false as populated (explicit No is useful display data)", () => {
    expect(
      completenessScore({ ...EMPTY_DISPLAY_FIELDS, dogFriendly: false }),
    ).toBe(1);
  });
});

describe("pickCanonicalEventId", () => {
  it("returns null for an empty input", () => {
    expect(pickCanonicalEventId([])).toBeNull();
  });

  it("returns the single id when there's no competition", () => {
    expect(pickCanonicalEventId([candidate({ id: "e1" })])).toBe("e1");
  });

  // Rows in a single signature group (dup-drift scenarios): share
  // startTime + sourceUrl + title so they collapse to one canonical.
  const DUP_SIG = {
    title: "Run #42",
    startTime: "14:00",
    sourceUrl: "https://example.com/42",
  } as const;

  it("picks the row with the higher trustLevel", () => {
    const winner = candidate({ id: "e1", ...DUP_SIG, trustLevel: 8 });
    const loser = candidate({
      id: "e2",
      ...DUP_SIG,
      trustLevel: 5,
      haresText: "Full field set",
      locationName: "Piedmont Park",
    });
    expect(pickCanonicalEventId([loser, winner])).toBe("e1");
  });

  it("picks the more-populated row when trustLevels tie", () => {
    const sparse = candidate({ id: "e1", ...DUP_SIG, trustLevel: 5 });
    const rich = candidate({
      id: "e2",
      ...DUP_SIG,
      trustLevel: 5,
      haresText: "hares",
      locationName: "park",
    });
    expect(pickCanonicalEventId([sparse, rich])).toBe("e2");
  });

  it("picks the older row when trust and completeness both tie", () => {
    const older = candidate({
      id: "e1",
      ...DUP_SIG,
      trustLevel: 5,
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });
    const newer = candidate({
      id: "e2",
      ...DUP_SIG,
      trustLevel: 5,
      createdAt: new Date("2026-03-01T00:00:00Z"),
    });
    expect(pickCanonicalEventId([newer, older])).toBe("e1");
  });

  it("trust wins over completeness", () => {
    // Prod audit case: a high-trust source with just title + startTime
    // must beat a low-trust source that guessed 10 fields.
    const highTrust = candidate({
      id: "e1",
      ...DUP_SIG,
      trustLevel: 9,
    });
    const lowTrust = candidate({
      id: "e2",
      ...DUP_SIG,
      trustLevel: 3,
      haresText: "Maybe?",
      locationName: "Some park",
      locationStreet: "123 Some St",
      locationCity: "Atlanta",
      latitude: 33.75,
      longitude: -84.39,
      description: "long description",
    });
    expect(pickCanonicalEventId([lowTrust, highTrust])).toBe("e1");
  });

  it("handles three-way dup-drift groups correctly", () => {
    const a = candidate({ id: "a", ...DUP_SIG, trustLevel: 5 });
    const b = candidate({
      id: "b",
      ...DUP_SIG,
      trustLevel: 7,
      haresText: "hares",
    });
    const c = candidate({ id: "c", ...DUP_SIG, trustLevel: 6 });
    expect(pickCanonicalEventId([a, b, c])).toBe("b");
  });

  it("preserves multiple canonicals for genuine double-headers (distinct startTime)", () => {
    // Regression: a single-winner selector would demote morning OR evening
    // trail, making one invisible in all display paths that filter on
    // isCanonical: true. Grouping by (startTime, sourceUrl, title)
    // signature keeps both — upsertCanonicalEvent intentionally creates
    // these two rows because batchMatchedEvents detected a same-day,
    // different-time entry.
    const morning = candidate({
      id: "morning",
      trustLevel: 5,
      title: "Morning Trail",
      startTime: "09:00",
      sourceUrl: "https://example.com/morning",
    });
    const evening = candidate({
      id: "evening",
      trustLevel: 5,
      title: "Evening Trail",
      startTime: "18:00",
      sourceUrl: "https://example.com/evening",
    });
    const canonicals = pickCanonicalEventIds([morning, evening]);
    expect(canonicals.has("morning")).toBe(true);
    expect(canonicals.has("evening")).toBe(true);
    expect(canonicals.size).toBe(2);
  });

  it("collapses cross-source dupes that share a signature", () => {
    // Same startTime + same title + same sourceUrl → one real run, two
    // database rows. Only one survives as canonical.
    const rowA = candidate({
      id: "a",
      trustLevel: 5,
      title: "Run #42",
      startTime: "14:00",
      sourceUrl: "https://example.com/42",
    });
    const rowB = candidate({
      id: "b",
      trustLevel: 7,
      title: "Run #42",
      startTime: "14:00",
      sourceUrl: "https://example.com/42",
    });
    const canonicals = pickCanonicalEventIds([rowA, rowB]);
    expect(canonicals.size).toBe(1);
    expect(canonicals.has("b")).toBe(true);
  });

  it("handles mixed double-header + dup-drift in one (kennelId, date) slot", () => {
    // Morning trail has two dup rows (same signature) + an evening trail
    // (different signature). Expect exactly 2 canonicals: one from the
    // morning group, the evening trail.
    const morningA = candidate({
      id: "morning-a", trustLevel: 5, title: "AM", startTime: "09:00",
    });
    const morningB = candidate({
      id: "morning-b", trustLevel: 8, title: "AM", startTime: "09:00",
    });
    const evening = candidate({
      id: "evening", trustLevel: 5, title: "PM", startTime: "18:00",
    });
    const canonicals = pickCanonicalEventIds([morningA, morningB, evening]);
    expect(canonicals.size).toBe(2);
    expect(canonicals.has("morning-b")).toBe(true); // higher trust wins within sig
    expect(canonicals.has("evening")).toBe(true);
  });

  // Canonical-selection matrix: signature grouping (runNumber × sourceUrl)
  // plus status-aware filtering. Prod cases referenced inline:
  //   #826 SFH3 GPH3 #1704 — ICAL "GPH3 Run #1704" vs HTML "Almost Old
  //     Enough to be a Museum Piece" at same sourceUrl (race dup → collapse)
  //   AVLH3 2024-03-31 #786 — Part B + Part C at distinct Meetup URLs
  //     (multi-part event → both canonical)
  // Status-aware: display paths filter `status != CANCELLED AND
  // isCanonical = true`, so a cancelled winner would hide the live sibling.
  it.each([
    {
      name: "#826 cross-source title drift at same URL collapses",
      rowA: { id: "a", trustLevel: 8, runNumber: 1704, title: "GPH3 Run #1704", sourceUrl: "https://www.sfh3.com/runs/6516" },
      rowB: { id: "b", trustLevel: 7, runNumber: 1704, title: "Almost Old Enough to be a Museum Piece", sourceUrl: "https://www.sfh3.com/runs/6516" },
      expectedCanonicals: ["a"],
    },
    {
      name: "distinct runNumbers on same date stay as two canonicals",
      rowA: { id: "a", runNumber: 500, title: "Charity Run", startTime: "09:00" },
      rowB: { id: "b", runNumber: 1704, title: "Weekly Trail", startTime: "18:00" },
      expectedCanonicals: ["a", "b"],
    },
    {
      name: "no-runNumber rows fall back to title+time+url signature",
      rowA: { id: "a", title: "AM Trail", startTime: "09:00" },
      rowB: { id: "b", title: "PM Trail", startTime: "18:00" },
      expectedCanonicals: ["a", "b"],
    },
    {
      name: "same runNumber + URL collapses even when one row has no title",
      rowA: { id: "a", trustLevel: 5, runNumber: 42, title: "Run #42", sourceUrl: "https://example.com/runs/42" },
      rowB: { id: "b", trustLevel: 8, runNumber: 42, title: null, sourceUrl: "https://example.com/runs/42", haresText: "Slalom", locationName: "Piedmont Park" },
      expectedCanonicals: ["b"],
    },
    {
      name: "same runNumber at distinct URLs is a multi-part event (two canonicals)",
      rowA: { id: "a", runNumber: 786, title: "AVLH3 #786 Part B", sourceUrl: "https://meetup.com/events/299709371/" },
      rowB: { id: "b", runNumber: 786, title: "AVLH3 #786 Part C", sourceUrl: "https://meetup.com/events/299709393/" },
      expectedCanonicals: ["a", "b"],
    },
    {
      name: "CANCELLED row is excluded when a live sibling exists (even at lower trust)",
      rowA: { id: "cancelled", ...DUP_SIG, trustLevel: 9, status: "CANCELLED" as const, haresText: "was-hares", locationName: "old venue" },
      rowB: { id: "live", ...DUP_SIG, trustLevel: 5, status: "CONFIRMED" as const },
      expectedCanonicals: ["live"],
    },
    {
      name: "whole-group-CANCELLED falls through to normal trust/completeness ordering",
      // Reconcile needs a stable canonical pointer to un-cancel later.
      rowA: { id: "older", ...DUP_SIG, trustLevel: 5, status: "CANCELLED" as const, createdAt: new Date("2026-01-01T00:00:00Z") },
      rowB: { id: "newer", ...DUP_SIG, trustLevel: 8, status: "CANCELLED" as const, createdAt: new Date("2026-03-01T00:00:00Z") },
      expectedCanonicals: ["newer"],
    },
    {
      // #866 cross-source race path: one source emits (runNumber, no URL),
      // another emits (runNumber, URL). Pre-fix their signatures differ
      // (`run#N::` vs `run#N::<url>`) and both survive as canonical.
      name: "#866 URL-less + URL-bearing at same runNumber + compatible startTime collapses",
      rowA: { id: "url-less", trustLevel: 5, runNumber: 1704, title: "Run #1704", startTime: "14:00", sourceUrl: null },
      rowB: { id: "url-bearing", trustLevel: 5, runNumber: 1704, title: "Run #1704", startTime: "14:00", sourceUrl: "https://example.com/1704", haresText: "hares", locationName: "park" },
      expectedCanonicals: ["url-bearing"],
    },
    {
      name: "#866 collapse works when both sides have null startTime",
      rowA: { id: "url-less", trustLevel: 5, runNumber: 42, title: "Run #42", sourceUrl: null },
      rowB: { id: "url-bearing", trustLevel: 7, runNumber: 42, title: "Run #42", sourceUrl: "https://example.com/42" },
      expectedCanonicals: ["url-bearing"],
    },
    {
      // Safety: if the URL-less row claims a different time than the
      // URL-bearing row, treat them as separate events (e.g. someone typo'd
      // the runNumber into a different trail).
      name: "#866 conflicting startTimes keep both canonicals",
      rowA: { id: "url-less", trustLevel: 5, runNumber: 1704, title: "Run #1704", startTime: "09:00", sourceUrl: null },
      rowB: { id: "url-bearing", trustLevel: 5, runNumber: 1704, title: "Run #1704", startTime: "18:00", sourceUrl: "https://example.com/1704" },
      expectedCanonicals: ["url-less", "url-bearing"],
    },
    {
      // AVLH3 multi-part preservation: two URL-bearing rows for the same
      // runNumber at distinct URLs must still produce two canonicals
      // because neither is URL-less (no race to collapse).
      name: "AVLH3 multi-part still splits when neither side is URL-less",
      rowA: { id: "a", runNumber: 786, title: "AVLH3 #786 Part B", sourceUrl: "https://meetup.com/events/299709371/" },
      rowB: { id: "b", runNumber: 786, title: "AVLH3 #786 Part C", sourceUrl: "https://meetup.com/events/299709393/" },
      expectedCanonicals: ["a", "b"],
    },
  ])("$name", ({ rowA, rowB, expectedCanonicals }) => {
    const canonicals = pickCanonicalEventIds([candidate(rowA), candidate(rowB)]);
    expect([...canonicals].sort((a, b) => a.localeCompare(b))).toEqual(
      [...expectedCanonicals].sort((a, b) => a.localeCompare(b)),
    );
  });

  it("#866 two URL-less rows + one URL-bearing row collapse into one canonical", () => {
    // The URL-less signature group buckets BOTH null-URL rows together
    // (signature ignores startTime when runNumber is set). The helper must
    // inspect every row's startTime, not just [0], or input order decides
    // whether collapse happens.
    const urlLessA = candidate({
      id: "url-less-a",
      runNumber: 1704,
      title: "Run #1704",
      startTime: null,
      sourceUrl: null,
    });
    const urlLessB = candidate({
      id: "url-less-b",
      runNumber: 1704,
      title: "Run #1704",
      startTime: "14:00",
      sourceUrl: null,
    });
    const urlBearing = candidate({
      id: "url-bearing",
      trustLevel: 8,
      runNumber: 1704,
      title: "Run #1704",
      startTime: "14:00",
      sourceUrl: "https://example.com/1704",
    });
    // Order should not matter: run both permutations.
    for (const rows of [
      [urlLessA, urlLessB, urlBearing],
      [urlLessB, urlLessA, urlBearing],
      [urlBearing, urlLessA, urlLessB],
    ]) {
      const canonicals = pickCanonicalEventIds(rows);
      expect(canonicals.size).toBe(1);
      expect(canonicals.has("url-bearing")).toBe(true);
    }
  });

  it("#866 URL-less group with conflicting internal time blocks collapse", () => {
    // If the URL-less group contains rows with two different concrete times,
    // it can't be the same event as a single-time URL-bearing peer. Safety:
    // keep both groups canonical rather than silently merging.
    const urlLessMorning = candidate({
      id: "url-less-morning",
      runNumber: 42,
      title: "Run #42",
      startTime: "09:00",
      sourceUrl: null,
    });
    const urlLessEvening = candidate({
      id: "url-less-evening",
      runNumber: 42,
      title: "Run #42",
      startTime: "18:00",
      sourceUrl: null,
    });
    const urlBearing = candidate({
      id: "url-bearing",
      runNumber: 42,
      title: "Run #42",
      startTime: "18:00",
      sourceUrl: "https://example.com/42",
    });
    const canonicals = pickCanonicalEventIds([
      urlLessMorning,
      urlLessEvening,
      urlBearing,
    ]);
    // URL-less group stays (it's one signature group, one canonical winner
    // by trust/completeness), URL-bearing stays — two canonicals total.
    expect(canonicals.size).toBe(2);
    expect(canonicals.has("url-bearing")).toBe(true);
  });

  it("#866 URL-less internally conflicted times + URL-bearing blank-time peer blocks collapse", () => {
    // Codex review regression: URL-less group has {09:00, 18:00}, URL-bearing
    // peer has null startTime. A blank peer cannot disambiguate which of the
    // two URL-less rows it matches, so collapse must be blocked.
    const urlLessMorning = candidate({
      id: "url-less-morning",
      runNumber: 99,
      title: "Run #99",
      startTime: "09:00",
      sourceUrl: null,
    });
    const urlLessEvening = candidate({
      id: "url-less-evening",
      runNumber: 99,
      title: "Run #99",
      startTime: "18:00",
      sourceUrl: null,
    });
    const urlBearingBlank = candidate({
      id: "url-bearing-blank",
      runNumber: 99,
      title: "Run #99",
      startTime: null,
      sourceUrl: "https://example.com/99",
    });
    const canonicals = pickCanonicalEventIds([
      urlLessMorning,
      urlLessEvening,
      urlBearingBlank,
    ]);
    expect(canonicals.size).toBe(2);
    expect(canonicals.has("url-bearing-blank")).toBe(true);
  });

  it("#866 ambiguous URL-less + two URL-bearing peers preserves all groups", () => {
    // Conservative fallback: if the URL-less row could belong to either of
    // two URL-bearing multi-part rows, don't guess — keep all three
    // canonicals. Reproducing #866 for this rare topology beats silently
    // collapsing a genuine multi-part event.
    const urlLess = candidate({
      id: "url-less",
      runNumber: 786,
      title: "AVLH3 #786",
      startTime: null,
      sourceUrl: null,
    });
    const partB = candidate({
      id: "part-b",
      runNumber: 786,
      title: "AVLH3 #786 Part B",
      startTime: null,
      sourceUrl: "https://meetup.com/events/299709371/",
    });
    const partC = candidate({
      id: "part-c",
      runNumber: 786,
      title: "AVLH3 #786 Part C",
      startTime: null,
      sourceUrl: "https://meetup.com/events/299709393/",
    });
    const canonicals = pickCanonicalEventIds([urlLess, partB, partC]);
    expect(canonicals.size).toBe(3);
    expect(canonicals.has("url-less")).toBe(true);
    expect(canonicals.has("part-b")).toBe(true);
    expect(canonicals.has("part-c")).toBe(true);
  });

  it("flips the winner when equal-trust completeness shifts after an update", () => {
    // Regression: the update path in upsertCanonicalEvent enriches fields
    // on the target row. If recomputeCanonical scores pre-update state, a
    // sibling with higher pre-update completeness wins even though the
    // updated row would beat it now. Splicing the fresh row into
    // sameDayEvents is what guarantees the selector sees the post-update
    // score.
    const preUpdate = candidate({
      id: "updating",
      ...DUP_SIG,
      trustLevel: 5,
      createdAt: new Date("2026-03-01T00:00:00Z"),
    });
    const sibling = candidate({
      id: "sibling",
      ...DUP_SIG,
      trustLevel: 5,
      haresText: "hares",
      locationName: "park",
      createdAt: new Date("2026-03-02T00:00:00Z"),
    });
    expect(pickCanonicalEventId([preUpdate, sibling])).toBe("sibling");

    const postUpdate = {
      ...preUpdate,
      haresText: "hares",
      locationName: "park",
      locationStreet: "123 Piedmont Ave",
      latitude: 33.75,
      longitude: -84.39,
    };
    // Completeness now beats the sibling (4 vs 2).
    expect(pickCanonicalEventId([postUpdate, sibling])).toBe("updating");
  });
});

// ── Fuzzy ±48h cross-source dedup (#990) ──

describe("fuzzy ±48h cross-source dedup (#990)", () => {
  const FUZZY_FLAG = "MERGE_FUZZY_DEDUP";
  let prevFlag: string | undefined;

  beforeEach(() => {
    prevFlag = process.env[FUZZY_FLAG];
    process.env[FUZZY_FLAG] = "true";
  });

  afterEach(() => {
    if (prevFlag === undefined) delete process.env[FUZZY_FLAG];
    else process.env[FUZZY_FLAG] = prevFlag;
  });

  function existingFuzzyRow(overrides?: Record<string, unknown>) {
    return {
      id: "evt_existing",
      trustLevel: 5,
      sourceUrl: "https://kennel-site.com/event",
      title: "Invihash 2026: The Drunk Ages",
      runNumber: null,
      startTime: "14:00",
      locationName: "Richmond, VT",
      date: new Date("2026-08-13T12:00:00Z"),
      ...overrides,
    };
  }

  it("creates new row when feature flag is OFF (regression: existing behavior preserved)", async () => {
    process.env[FUZZY_FLAG] = "false";
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never); // same-day empty
    // No second findMany — fuzzy probe MUST NOT run.
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_new"));

    const result = await processRawEvents("src_b", [
      buildRawEvent({
        date: "2026-08-14",
        title: "Invihash 2026: The Drunk Ages",
        sourceUrl: "https://hashrego.com/event/123",
        startTime: "15:00",
      }),
    ]);

    expect(result.created).toBe(1);
    expect(result.updated).toBe(0);
    // 1 same-day cache prefetch + 1 same-title-cluster linker scan (PR I).
    expect(mockEventFindMany).toHaveBeenCalledTimes(2);
  });

  it("merges into ±24h row with fuzzy-matching title (the BurlyH3 Invihash case from #886)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    // After #1287, the per-kennel ensureKennelEventCache fetches one batch
    // covering ±48h around the union of batchDates and serves both same-day
    // and fuzzy lookups in memory. Old-bucket recanonicalize still issues
    // its own findMany after the cross-window date update + cache invalidate.
    mockEventFindMany.mockResolvedValueOnce([existingFuzzyRow()] as never); // cache prefetch
    mockEventFindMany.mockResolvedValueOnce([] as never); // old-bucket recanonicalize refetch
    mockEventUpdate.mockResolvedValueOnce(eventRow("evt_existing"));

    const result = await processRawEvents("src_hashrego", [
      buildRawEvent({
        date: "2026-08-14", // 1 day off from existing's 2026-08-13
        title: "Invihash 2026: The Drunk Ages",
        sourceUrl: "https://hashrego.com/event/123",
        startTime: "15:00", // within 120 min of existing 14:00
        location: "Richmond, VT",
      }),
    ]);

    expect(result.updated).toBe(1);
    expect(result.created).toBe(0);
    // EventLink for the cross-source URL — batched via createMany (Sentry
    // JAVASCRIPT-NEXTJS-3 follow-up).
    expect(vi.mocked(prisma.eventLink.upsert)).not.toHaveBeenCalled();
    expect(vi.mocked(prisma.eventLink.createMany)).toHaveBeenCalledWith(
      expect.objectContaining({
        skipDuplicates: true,
        data: expect.arrayContaining([
          expect.objectContaining({ eventId: "evt_existing", url: "https://hashrego.com/event/123" }),
        ]),
      }),
    );

    // Verify the cache prefetch used a ±48h date-range predicate (not just
    // kennelId) — this is what makes the fuzzy candidate visible in memory.
    const cacheCall = mockEventFindMany.mock.calls[0];
    const cacheWhere = (cacheCall[0] as { where: { date: { gte?: Date; lte?: Date } } }).where;
    expect(cacheWhere.date.gte).toBeInstanceOf(Date);
    expect(cacheWhere.date.lte).toBeInstanceOf(Date);

    // Cross-window match physically MOVES the row to the incoming source's
    // date so display paths render the correct day. Old bucket gets
    // recanonicalized via the second findMany above (after the cache is
    // invalidated by the cross-window update).
    const updateCall = mockEventUpdate.mock.calls.find(c => (c[0] as { where: { id: string } }).where.id === "evt_existing");
    expect(updateCall).toBeDefined();
    const updateData = (updateCall![0] as { data: Record<string, unknown> }).data;
    expect(updateData.date).toEqual(new Date("2026-08-14T12:00:00.000Z"));
    expect(updateData).toHaveProperty("dateUtc");
    expect(updateData).toHaveProperty("timezone");
  });

  it("promotes a single non-canonical row to canonical after move (#1040 review)", async () => {
    // If the moved row was non-canonical in its old bucket (e.g. a sibling
    // had higher trust), it lands alone in the new bucket and would stay
    // invisible without a length-1 promotion path in recomputeCanonical.
    mockRawEventFind.mockResolvedValueOnce(null);
    // Cache prefetch returns the fuzzy candidate; getSameDayEvents filters
    // it out of the incoming bucket (different date) and the fuzzy probe
    // picks it up from the in-memory pool (#1287).
    mockEventFindMany.mockResolvedValueOnce([
      existingFuzzyRow({ id: "evt_was_noncanonical", isCanonical: false }),
    ] as never);
    mockEventFindMany.mockResolvedValueOnce([] as never); // old-bucket refetch

    mockEventUpdate.mockResolvedValue(eventRow("evt_was_noncanonical"));

    const result = await processRawEvents("src_b", [
      buildRawEvent({
        date: "2026-08-14",
        title: "Invihash 2026: The Drunk Ages",
        startTime: "15:00",
        location: "Richmond, VT",
      }),
    ]);

    expect(result.updated).toBe(1);
    // Look for the dedicated isCanonical-promotion update from
    // recomputeCanonical's length-1 branch.
    const canonicalPromotion = mockEventUpdate.mock.calls.find(
      c => (c[0] as { data: Record<string, unknown> }).data.isCanonical === true,
    );
    expect(canonicalPromotion).toBeDefined();
  });

  it("lower-trust enrichment composes dateUtc on the matched event's own date (#3084)", async () => {
    // A lower-trust raw one day off fuzzy-matches a trust-8 event with no
    // start time. Enrichment fills startTime but never moves the date, so
    // dateUtc must land on the event's date (08-13), not the raw's (08-14).
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([existingFuzzyRow({ trustLevel: 8, startTime: null })] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_existing"));

    await processRawEvents("src_hashrego", [
      buildRawEvent({
        date: "2026-08-14",
        title: "Invihash 2026: The Drunk Ages",
        sourceUrl: "https://hashrego.com/event/123",
        startTime: "15:00",
        location: "Richmond, VT",
      }),
    ]);

    const enrichCall = mockEventUpdate.mock.calls.find(
      (call: unknown[]) => (call[0] as { data?: { startTime?: string } }).data?.startTime === "15:00",
    );
    expect(enrichCall).toBeDefined();
    const data = (enrichCall![0] as { data: Record<string, unknown> }).data;
    expect(data).not.toHaveProperty("date");
    const expected = composeUtcStart(new Date("2026-08-13T12:00:00Z"), "15:00", data.timezone as string);
    expect((data.dateUtc as Date).toISOString()).toBe(expected!.toISOString());
  });

  it("does NOT merge when candidate already has a RawEvent from the same source (#1040 review)", async () => {
    // Single source emitting back-to-back trails on adjacent days (e.g.
    // generic-titled weekend bash with no run numbers) must not collapse —
    // fuzzy dedup is only for cross-source dedup. The same-source guard
    // catches this via a RawEvent join even when title/time/location all
    // pass.
    mockRawEventFind.mockResolvedValueOnce(null);
    // Cache prefetch returns the candidate; getSameDayEvents filters it
    // out of the incoming bucket (different date) and the fuzzy probe
    // picks it up from the in-memory pool (#1287). The wide ±48h prefetch
    // window (MERGE_FUZZY_DEDUP=true in beforeEach) keeps it visible.
    mockEventFindMany.mockResolvedValueOnce([
      existingFuzzyRow({ id: "evt_same_source_yesterday" }),
    ] as never);
    // Candidate already has a RawEvent from the incoming source — same-
    // source guard should reject the match.
    vi.mocked(prisma.rawEvent.findMany).mockResolvedValueOnce([
      { eventId: "evt_same_source_yesterday" },
    ] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_new"));

    const result = await processRawEvents("src_b", [
      buildRawEvent({
        date: "2026-08-14",
        title: "Invihash 2026: The Drunk Ages",
        sourceUrl: "https://kennel-site.com/different-event",
        startTime: "14:00",
        location: "Richmond, VT",
      }),
    ]);

    expect(result.created).toBe(1);
    expect(result.updated).toBe(0);
  });

  it("does NOT merge when runNumber differs (double-header on consecutive days)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    // Cache prefetch returns the candidate; getSameDayEvents filters it
    // out of the incoming bucket (different date) and the fuzzy probe
    // picks it up from the in-memory pool (#1287). The wide ±48h prefetch
    // window (MERGE_FUZZY_DEDUP=true in beforeEach) keeps it visible.
    mockEventFindMany.mockResolvedValueOnce([
      existingFuzzyRow({ runNumber: 786, title: "Annual Bash Trail" }),
    ] as never); // fuzzy probe candidate, but runNumber will conflict
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_new"));

    const result = await processRawEvents("src_b", [
      buildRawEvent({
        date: "2026-08-14",
        title: "Annual Bash Trail",
        runNumber: 787, // different from existing 786 → reject
        startTime: "14:00",
      }),
    ]);

    expect(result.created).toBe(1);
    expect(result.updated).toBe(0);
  });

  it("does NOT run fuzzy probe when incoming event has seriesId (multi-day series)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never); // same-day empty
    // No second findMany — fuzzy probe MUST NOT run for series events.
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_new"));

    const result = await processRawEvents("src_b", [
      buildRawEvent({
        date: "2026-08-14",
        title: "Invihash 2026: The Drunk Ages",
        seriesId: "invihash-2026", // adapter signaled this is part of a series
      }),
    ]);

    expect(result.created).toBe(1);
    // 1 same-day cache prefetch + 1 same-title-cluster linker scan (PR I).
    expect(mockEventFindMany).toHaveBeenCalledTimes(2);
  });

  it("does NOT merge when locationName diverges sharply (different venues)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    // Cache prefetch returns the candidate; getSameDayEvents filters it
    // out of the incoming bucket (different date) and the fuzzy probe
    // picks it up from the in-memory pool (#1287). The wide ±48h prefetch
    // window (MERGE_FUZZY_DEDUP=true in beforeEach) keeps it visible.
    mockEventFindMany.mockResolvedValueOnce([
      existingFuzzyRow({ locationName: "Central Park" }),
    ] as never); // fuzzy probe candidate, location will conflict
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_new"));

    const result = await processRawEvents("src_b", [
      buildRawEvent({
        date: "2026-08-14",
        title: "Invihash 2026: The Drunk Ages",
        location: "Prospect Park Brooklyn", // Levenshtein > 8 vs "Central Park"
      }),
    ]);

    expect(result.created).toBe(1);
    expect(result.updated).toBe(0);
  });

  it("does NOT merge when startTime daypart conflicts (morning vs evening)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    // Cache prefetch returns the candidate; getSameDayEvents filters it
    // out of the incoming bucket (different date) and the fuzzy probe
    // picks it up from the in-memory pool (#1287). The wide ±48h prefetch
    // window (MERGE_FUZZY_DEDUP=true in beforeEach) keeps it visible.
    mockEventFindMany.mockResolvedValueOnce([
      existingFuzzyRow({ startTime: "10:00" }),
    ] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_new"));

    const result = await processRawEvents("src_b", [
      buildRawEvent({
        date: "2026-08-14",
        title: "Invihash 2026: The Drunk Ages",
        startTime: "18:00", // 8h later → reject (>120 min threshold)
      }),
    ]);

    expect(result.created).toBe(1);
    expect(result.updated).toBe(0);
  });
});

// Issue #1287: three previously per-new-event Prisma queries (sameDayEvents,
// fuzzy ±48h, lastEventDate UPDATE) collapsed into per-kennel/per-batch
// patterns. The `event.findMany` from `ensureKennelEventCache` runs at most
// once per kennel touched in a batch (regardless of how many events that
// kennel sees), and `kennel.updateMany` runs at most once per kennel after
// the loop (regardless of new-event count).
describe("processRawEvents — per-kennel read batching (#1287)", () => {
  it("issues at most one event.findMany per distinct kennel across a multi-event batch (fuzzy off)", async () => {
    mockRawEventFind.mockResolvedValue(null); // every event is new
    mockEventCreate.mockResolvedValue(eventRow("evt_new"));
    mockFingerprint
      .mockReturnValueOnce("fp_a").mockReturnValueOnce("fp_b").mockReturnValueOnce("fp_c");

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
      buildRawEvent({ date: "2026-04-08", kennelTags: ["TestH3"] }),
      buildRawEvent({ date: "2026-04-15", kennelTags: ["TestH3"] }),
    ]);

    // Pre-#1287: 3 same-day findMany calls (one per new event).
    // Post-#1287 (fuzzy off): 1 cache prefetch with `date IN [batchDates]`
    // — narrow query, never pulls non-batch events for the kennel (avoids
    // the SDH3-backfill pathology where one scrape would otherwise load 7K+
    // historical rows because batchDates spans a year).
    // PR I: +1 same-title-cluster linker scan at end of processRawEvents.
    expect(mockEventFindMany).toHaveBeenCalledTimes(2);
    const cacheCall = mockEventFindMany.mock.calls[0];
    const cacheWhere = (cacheCall[0] as { where: { kennelId: string; date: { in: Date[] } } }).where;
    expect(cacheWhere.kennelId).toBe("kennel_1");
    expect(cacheWhere.date.in).toEqual([
      new Date("2026-04-01T12:00:00.000Z"),
      new Date("2026-04-08T12:00:00.000Z"),
      new Date("2026-04-15T12:00:00.000Z"),
    ]);
  });

  it("widens the cache prefetch to ±48h around batch dates when MERGE_FUZZY_DEDUP is on", async () => {
    const prevFlag = process.env.MERGE_FUZZY_DEDUP;
    process.env.MERGE_FUZZY_DEDUP = "true";
    try {
      mockRawEventFind.mockResolvedValue(null);
      mockEventCreate.mockResolvedValue(eventRow("evt_new"));
      mockFingerprint.mockReturnValueOnce("fp_a").mockReturnValueOnce("fp_b");

      await processRawEvents("src_1", [
        buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
        buildRawEvent({ date: "2026-04-08", kennelTags: ["TestH3"] }),
      ]);

      // 1 cache prefetch + 1 same-title-cluster linker scan (PR I).
      expect(mockEventFindMany).toHaveBeenCalledTimes(2);
      const cacheCall = mockEventFindMany.mock.calls[0];
      const cacheWhere = (cacheCall[0] as { where: { date: { gte: Date; lte: Date } } }).where;
      // ±48h around 2026-04-01 (min) and 2026-04-08 (max)
      expect(cacheWhere.date.gte).toEqual(new Date("2026-03-30T12:00:00.000Z"));
      expect(cacheWhere.date.lte).toEqual(new Date("2026-04-10T12:00:00.000Z"));
    } finally {
      if (prevFlag === undefined) delete process.env.MERGE_FUZZY_DEDUP;
      else process.env.MERGE_FUZZY_DEDUP = prevFlag;
    }
  });

  it("issues at most one kennel.updateMany per distinct kennel across a multi-event batch", async () => {
    const mockKennelUpdateMany = vi.mocked(prisma.kennel.updateMany);
    mockKennelUpdateMany.mockResolvedValue({ count: 1 } as never);
    mockRawEventFind.mockResolvedValue(null);
    mockEventCreate.mockResolvedValue(eventRow("evt_new"));
    mockFingerprint
      .mockReturnValueOnce("fp_a").mockReturnValueOnce("fp_b").mockReturnValueOnce("fp_c");

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
      buildRawEvent({ date: "2026-04-08", kennelTags: ["TestH3"] }),
      buildRawEvent({ date: "2026-04-15", kennelTags: ["TestH3"] }),
    ]);

    // Pre-#1287: 3 per-event `$executeRaw UPDATE "Kennel"` (one per new event).
    // Post-#1287: 1 batched `kennel.updateMany` for kennel_1.
    expect(mockKennelUpdateMany).toHaveBeenCalledTimes(1);
    const updateCall = mockKennelUpdateMany.mock.calls[0];
    const updateData = (updateCall[0] as {
      where: { id: string; OR: Array<{ lastEventDate: null | { lt: Date } }> };
      data: { lastEventDate: Date };
    });
    expect(updateData.where.id).toBe("kennel_1");
    // Max event date in the batch is 2026-04-15.
    expect(updateData.data.lastEventDate.toISOString()).toBe("2026-04-15T12:00:00.000Z");
    // Guard preserves "only update if newer" semantic.
    expect(updateData.where.OR).toEqual([
      { lastEventDate: null },
      { lastEventDate: { lt: updateData.data.lastEventDate } },
    ]);
  });

  it("does not reject the whole batch when one kennel.updateMany flush fails", async () => {
    // Pre-#1287 the equivalent `$executeRaw UPDATE "Kennel"` fired inside
    // the per-event try/catch — a single failure was recorded as
    // `eventErrors` while the batch still completed. The batched flush
    // moves these writes outside the try/catch boundary, so we use
    // `Promise.allSettled` (not `Promise.all`) to keep the same semantics:
    // a `lastEventDate` cache-write rejection logs but does not throw.
    const mockKennelUpdateMany = vi.mocked(prisma.kennel.updateMany);
    mockKennelUpdateMany.mockRejectedValueOnce(new Error("transient DB error"));
    mockRawEventFind.mockResolvedValue(null);
    mockEventCreate.mockResolvedValue(eventRow("evt_new"));
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      processRawEvents("src_1", [
        buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
      ]),
    ).resolves.toBeDefined();

    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining("[merge] lastEventDate flush failed for kennel kennel_1"),
      expect.any(Error),
    );
    consoleSpy.mockRestore();
  });

  it("writes a high-trust UPDATE back into the per-batch cache so later events see post-update state", async () => {
    // Cross-source same-day match: source A updates the canonical row in
    // the high-trust branch, source B (later in the batch, different
    // sourceUrl) must see the post-update row when it consults the cache.
    // Pre-fix: getSameDayEvents returned a freshly-filtered array, so
    // sameDayEvents[idx] = updated only patched the local slice; the
    // shared cache still held the pre-update reference, leaving source
    // B's lookup looking at stale (pre-update) startTime/runNumber/etc.
    // and falling through to a spurious CREATE.
    mockRawEventFind.mockResolvedValue(null);
    // Cache prefetch returns one existing canonical row with empty fields
    // so the high-trust UPDATE has something to fill.
    mockEventFindMany.mockResolvedValueOnce([
      {
        id: "evt_canonical",
        kennelId: "kennel_1",
        date: new Date("2026-04-01T12:00:00.000Z"),
        trustLevel: 5,
        sourceUrl: "https://source-a.example/event/1",
        startTime: null,
        runNumber: null,
        title: null,
        locationName: null,
        parentEventId: null,
        isSeriesParent: false,
        isCanonical: true,
        status: "CONFIRMED",
      },
    ] as never);
    // The UPDATE returns the post-update row (startTime now set).
    mockEventUpdate.mockResolvedValue({
      id: "evt_canonical",
      kennelId: "kennel_1",
      date: new Date("2026-04-01T12:00:00.000Z"),
      trustLevel: 5,
      sourceUrl: "https://source-a.example/event/1",
      startTime: "18:00",
      runNumber: 42,
      title: "Trail #42",
      locationName: null,
      parentEventId: null,
      isSeriesParent: false,
      isCanonical: true,
      status: "CONFIRMED",
    } as never);
    mockFingerprint.mockReturnValueOnce("fp_a").mockReturnValueOnce("fp_b");

    await processRawEvents("src_1", [
      buildRawEvent({
        date: "2026-04-01",
        kennelTags: ["TestH3"],
        sourceUrl: "https://source-a.example/event/1",
        startTime: "18:00",
        runNumber: 42,
      }),
      // Source B emits a different sourceUrl but the same logical event
      // (same kennel + date + startTime + runNumber). It should match the
      // canonical row via the post-A-update cache, NOT create a new row.
      buildRawEvent({
        date: "2026-04-01",
        kennelTags: ["TestH3"],
        sourceUrl: "https://source-b.example/event/2",
        startTime: "18:00",
        runNumber: 42,
      }),
    ]);

    // No second canonical row was created — both events resolve to evt_canonical.
    expect(mockEventCreate).not.toHaveBeenCalled();
  });

  it("does not call kennel.updateMany when no new events are processed (all duplicates)", async () => {
    const mockKennelUpdateMany = vi.mocked(prisma.kennel.updateMany);
    // Pre-seed dedup map so the event takes the duplicate-fingerprint path.
    // The seedDedup shim keys the prefetch result by the default fingerprint
    // ("fp_abc123" — matches the default `mockFingerprint` return), so the
    // event's fingerprint must NOT be overridden here.
    mockRawEventFind.mockResolvedValue({ id: "raw_seen", processed: true, eventId: "evt_seen" });

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
    ]);

    expect(mockKennelUpdateMany).not.toHaveBeenCalled();
  });

  it("batches every per-event RawEvent.update into one raw SQL after the loop", async () => {
    // Sentry JAVASCRIPT-NEXTJS-3 regressed after #1287 because the
    // `prisma.rawEvent.update({ where: { id }, data: { processed: true,
    // eventId } })` write was still firing per new event. Now collapsed
    // into one `$executeRaw` with a `FROM (VALUES …)` correlated update
    // — N events → 1 query, regardless of new vs. updated split.
    const mockExecuteRaw = vi.mocked(prisma.$executeRaw);
    mockRawEventFind.mockResolvedValue(null); // every event is new
    mockEventCreate.mockResolvedValue(eventRow("evt_new"));
    mockFingerprint
      .mockReturnValueOnce("fp_a").mockReturnValueOnce("fp_b").mockReturnValueOnce("fp_c");
    mockRawEventCreate
      .mockResolvedValueOnce({ id: "raw_a" } as never)
      .mockResolvedValueOnce({ id: "raw_b" } as never)
      .mockResolvedValueOnce({ id: "raw_c" } as never);

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
      buildRawEvent({ date: "2026-04-08", kennelTags: ["TestH3"] }),
      buildRawEvent({ date: "2026-04-15", kennelTags: ["TestH3"] }),
    ]);

    // Exactly one $executeRaw call for the mark-processed flush.
    // (No other $executeRaw call sites remain in merge.ts after #1287.)
    expect(mockExecuteRaw).toHaveBeenCalledTimes(1);
    const execCall = mockExecuteRaw.mock.calls[0];
    // Stringify-search across the full call args avoids coupling to
    // `Prisma.sql`'s internal `{ strings, values }` shape, which isn't a
    // public API. Every (rawEventId, eventId) value must appear somewhere
    // in the SQL fragment Prisma builds.
    const serialized = JSON.stringify(execCall);
    expect(serialized).toContain("raw_a");
    expect(serialized).toContain("raw_b");
    expect(serialized).toContain("raw_c");
    expect(serialized).toContain("evt_new");
  });

  it("rethrows when the mark-processed flush fails so QStash retries on schedule", async () => {
    // Pre-#1287 a per-event `rawEvent.update` failure landed as
    // `eventErrors` inside the per-event try/catch while the batch
    // continued. The batched flush moved outside that boundary —
    // swallowing the error here would leave the affected RawEvents
    // unprocessed until the next scheduled scrape (hours away).
    // Letting it throw surfaces the failure to Sentry and hands recovery
    // to QStash's auto-retry within minutes. Canonical Events already
    // committed; the retry sees them via dedup and only repairs the
    // unprocessed-RawEvent state via the #1286 adopt-orphan path.
    const mockExecuteRaw = vi.mocked(prisma.$executeRaw);
    mockExecuteRaw.mockRejectedValueOnce(new Error("transient DB error"));
    mockRawEventFind.mockResolvedValue(null);
    mockEventCreate.mockResolvedValue(eventRow("evt_new"));

    await expect(
      processRawEvents("src_1", [
        buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
      ]),
    ).rejects.toThrow("transient DB error");
  });

  it("does not call $executeRaw when no new events are processed", async () => {
    const mockExecuteRaw = vi.mocked(prisma.$executeRaw);
    mockRawEventFind.mockResolvedValue({ id: "raw_seen", processed: true, eventId: "evt_seen" });

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
    ]);

    expect(mockExecuteRaw).not.toHaveBeenCalled();
  });
});

describe("isAdminLocked", () => {
  it("returns false for an event with adminCancelledAt = null", () => {
    expect(isAdminLocked({ adminCancelledAt: null })).toBe(false);
  });

  it("returns true for an event with a non-null adminCancelledAt", () => {
    expect(isAdminLocked({ adminCancelledAt: new Date("2026-05-01T10:00:00Z") })).toBe(true);
  });
});

// Issue #1286: cross-worker race window. The dedup prefetch (PR #1280) is
// per-batch and not transactional with the create, so two concurrent QStash
// workers can both miss the prefetch and both reach `prisma.rawEvent.create`.
// The new `@@unique([sourceId, fingerprint])` constraint makes the loser
// raise P2002; `processNewRawEvent` catches it, re-fetches the winning row,
// and routes the event through the duplicate-fingerprint path so it's
// counted as `skipped` instead of bubbling as `eventErrors`.
describe("processNewRawEvent — P2002 race-window fall-through (#1286)", () => {
  it("routes through the duplicate path when the racing winner is processed + linked", async () => {
    mockRawEventCreate.mockRejectedValueOnce(buildPrismaUniqueViolation(["sourceId", "fingerprint"]));
    vi.mocked(prisma.rawEvent.findUnique).mockResolvedValueOnce({
      id: "raw_winner",
      fingerprint: "fp_abc123",
      processed: true,
      eventId: "evt_winner",
    } as never);
    vi.mocked(prisma.event.findUnique).mockResolvedValueOnce({
      id: "evt_winner",
      kennelId: "kennel_1",
      trustLevel: 5,
    } as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
    ]);

    expect(result.created).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.eventErrors).toBe(0);
    expect(result.mergeErrorDetails).toEqual([]);
    expect(vi.mocked(prisma.rawEvent.findUnique)).toHaveBeenCalledWith({
      where: { sourceId_fingerprint: { sourceId: "src_1", fingerprint: "fp_abc123" } },
      select: expect.any(Object),
    });
  });

  it("adopts the orphan and processes it when the racing winner is unprocessed + unlinked", async () => {
    // The winner row exists but the racing worker hasn't linked it to a
    // canonical Event yet. Pre-#1286 the caller would have created its
    // own RawEvent and a fresh canonical Event (leaving the orphan as a
    // tombstone); the unique constraint blocks that. We adopt the
    // orphan and run the rest of `processNewRawEvent` against winner.id,
    // so a crashed-mid-processing worker doesn't permanently drop the
    // event.
    mockRawEventCreate.mockRejectedValueOnce(buildPrismaUniqueViolation(["sourceId", "fingerprint"]));
    vi.mocked(prisma.rawEvent.findUnique).mockResolvedValueOnce({
      id: "raw_orphan",
      fingerprint: "fp_abc123",
      processed: false,
      eventId: null,
    } as never);
    mockEventFindMany.mockResolvedValue([] as never);
    mockEventCreate.mockResolvedValue(eventRow("evt_adopted"));

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
    ]);

    expect(result.created).toBe(1);
    expect(result.skipped).toBe(0);
    expect(result.eventErrors).toBe(0);
    // The orphan's id (not a freshly-created RawEvent id) flowed into the
    // batched mark-processed flush. Stringify-search avoids coupling to
    // `Prisma.sql`'s internal `{ strings, values }` shape, which isn't a
    // public API.
    const execCall = vi.mocked(prisma.$executeRaw).mock.calls.at(-1);
    expect(JSON.stringify(execCall)).toContain("raw_orphan");
  });

  it("re-throws if the winner row vanishes between P2002 and the re-fetch", async () => {
    // Microsecond-window TOCTOU: the racing worker's row gets deleted
    // (e.g. concurrent admin cleanup) between the P2002 and our findUnique.
    // Should surface, not silently drop the event.
    mockRawEventCreate.mockRejectedValueOnce(buildPrismaUniqueViolation(["sourceId", "fingerprint"]));
    vi.mocked(prisma.rawEvent.findUnique).mockResolvedValueOnce(null);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
    ]);

    expect(result.eventErrors).toBe(1);
    expect(result.created).toBe(0);
    expect(result.skipped).toBe(0);
  });

  it("re-throws P2002 errors targeting different columns when no row exists for our fingerprint (defensive)", async () => {
    // Future schema changes could add other unique constraints on RawEvent.
    // Under the target-shape-agnostic catch (#1699), we always look up the
    // row by (sourceId, fingerprint) — if absent, the P2002 fired on a
    // different constraint and must surface so it's not silently masked.
    mockRawEventCreate.mockRejectedValueOnce(buildPrismaUniqueViolation(["someOtherColumn"]));
    vi.mocked(prisma.rawEvent.findUnique).mockResolvedValueOnce(null);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
    ]);

    // The per-event try/catch in `processRawEvents` records this as an
    // `eventErrors` entry rather than letting it crash the batch.
    expect(result.eventErrors).toBe(1);
    expect(result.created).toBe(0);
    expect(result.skipped).toBe(0);
    expect(vi.mocked(prisma.rawEvent.findUnique)).toHaveBeenCalledTimes(1);
  });

  it("re-throws non-P2002 PrismaClientKnownRequestError without consulting findUnique (e.g. P2003 FK violation)", async () => {
    // The P2002 gate (#1699 — tightened after the original shape-agnostic
    // catch was found to mask write-path outages) means non-unique-violation
    // Prisma errors short-circuit before the row lookup. Even if a stale row
    // existed for our fingerprint, an FK violation must surface.
    mockRawEventCreate.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("FK violation", {
        code: "P2003",
        clientVersion: "0.0.0",
      }),
    );

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
    ]);

    expect(result.eventErrors).toBe(1);
    expect(vi.mocked(prisma.rawEvent.findUnique)).not.toHaveBeenCalled();
  });

  it("routes string-shaped meta.target through the duplicate path + emits branch-trace log (#1464)", async () => {
    // Issue #1464: HashNYC was leaking 9 eventErrors per scrape because
    // the production Postgres driver emits `meta.target` as the constraint
    // NAME string ("RawEvent_sourceId_fingerprint_key"), not the column
    // tuple. Pre-fix `isUniqueConstraintViolation` array-only check
    // returned false and the race-window catch re-threw. Lock the
    // string-shape path so a future helper regression surfaces here.
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    mockRawEventCreate.mockRejectedValueOnce(
      buildPrismaUniqueViolation("RawEvent_sourceId_fingerprint_key"),
    );
    vi.mocked(prisma.rawEvent.findUnique).mockResolvedValueOnce({
      id: "raw_winner",
      fingerprint: "fp_abc123",
      processed: true,
      eventId: "evt_winner",
    } as never);
    vi.mocked(prisma.event.findUnique).mockResolvedValueOnce({
      id: "evt_winner",
      kennelId: "kennel_1",
      trustLevel: 5,
    } as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
    ]);

    expect(result.created).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.eventErrors).toBe(0);
    expect(result.mergeErrorDetails).toEqual([]);
    // Operator-facing trace: one log per handled race with the branch label.
    // Post-#1699: the log line uses "race-window resolved" and includes the
    // meta.target so future engine shape drift is observable in Vercel logs.
    const raceLog = logSpy.mock.calls
      .map((call) => String(call[0]))
      .find((s) => s.includes("[merge] race-window resolved"));
    expect(raceLog).toBeDefined();
    expect(raceLog).toContain("branch=use-existing-event");
    expect(raceLog).toContain("RawEvent_sourceId_fingerprint_key");
    logSpy.mockRestore();
  });

  it("does not double-count: a successful create after a P2002 in the same batch counts as 1 created + 1 skipped", async () => {
    // Two events. First hits P2002, falls through to duplicate path. Second
    // creates normally. Verifies the per-event try/catch boundary doesn't
    // leak state between iterations.
    mockFingerprint.mockReturnValueOnce("fp_p2002").mockReturnValueOnce("fp_normal");
    mockRawEventCreate
      .mockRejectedValueOnce(buildPrismaUniqueViolation(["sourceId", "fingerprint"]))
      .mockResolvedValueOnce({ id: "raw_normal" } as never);
    vi.mocked(prisma.rawEvent.findUnique).mockResolvedValueOnce({
      id: "raw_winner",
      fingerprint: "fp_p2002",
      processed: true,
      eventId: "evt_winner",
    } as never);
    vi.mocked(prisma.event.findUnique).mockResolvedValueOnce({
      id: "evt_winner",
      kennelId: "kennel_1",
      trustLevel: 5,
    } as never);
    mockEventFindMany.mockResolvedValue([] as never);
    mockEventCreate.mockResolvedValue(eventRow("evt_normal"));

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
      buildRawEvent({ date: "2026-04-02", kennelTags: ["TestH3"] }),
    ]);

    expect(result.created).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.eventErrors).toBe(0);
  });

  // #1699 — production P2002 leaks persisted despite the #1286 + #1464 guards.
  // The old gate parsed `meta.target` to decide whether to take the duplicate
  // path; any shape the parser didn't recognize silently re-threw. The new
  // catch is shape-agnostic — it looks the row up first and uses the DB state
  // as the source of truth. These tests lock that contract in.
  it("#1699 routes via duplicate path for any P2002 shape when the winner row exists", async () => {
    // Simulate a future Prisma engine variant where meta.target is an unknown
    // shape (e.g. an opaque object). Pre-#1699 isUniqueConstraintViolation
    // would have returned false for this shape and the error would have
    // surfaced as an eventError. Post-#1699 the catch consults the DB.
    const opaqueErr = new Prisma.PrismaClientKnownRequestError("Unique violation", {
      code: "P2002",
      clientVersion: "0.0.0",
      meta: { target: { someFutureShape: true } as unknown as string },
    });
    mockRawEventCreate.mockRejectedValueOnce(opaqueErr);
    vi.mocked(prisma.rawEvent.findUnique).mockResolvedValueOnce(
      rawEventWinner({
        id: "raw_winner",
        fingerprint: "fp_abc123",
        processed: true,
        eventId: "evt_winner",
      }),
    );
    vi.mocked(prisma.event.findUnique).mockResolvedValueOnce(
      eventWinner({ id: "evt_winner", kennelId: "kennel_1", trustLevel: 5 }),
    );

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
    ]);

    expect(result.created).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.eventErrors).toBe(0);
    expect(result.mergeErrorDetails).toEqual([]);
  });

  it("#1699 re-throws non-Prisma errors WITHOUT masking them as a race-resolution (Codex review hardening)", async () => {
    // The original PR widened the catch to "any error" + DB lookup; Codex's
    // adversarial review caught that a connection reset / timeout could find
    // a stale row from an earlier successful insert and be reported as a
    // clean duplicate skip, hiding the real write-path outage. The fix is to
    // gate on Prisma P2002 only — non-Prisma errors must rethrow regardless
    // of whether a stale row happens to exist for our fingerprint.
    mockRawEventCreate.mockRejectedValueOnce(new Error("connection reset by peer"));

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] }),
    ]);

    expect(result.eventErrors).toBe(1);
    expect(result.created).toBe(0);
    expect(result.skipped).toBe(0);
    expect(vi.mocked(prisma.rawEvent.findUnique)).not.toHaveBeenCalled();
  });

  it("#1699 concurrent processRawEvents call for the same fingerprint resolves to 1 created + 1 skipped", async () => {
    // Two parallel batches racing on the same fingerprint. The first reaches
    // `create()` and succeeds; the second's `create()` rejects with P2002 and
    // the shape-agnostic catch resolves it via the duplicate path. Combined
    // result should be exactly one created event and zero leaked errors.
    mockEventFindMany.mockResolvedValue([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_winner"));

    // Worker A wins the race: create() resolves to the winning row.
    mockRawEventCreate
      .mockResolvedValueOnce(rawEventCreated("raw_winner"))
      .mockRejectedValueOnce(buildPrismaUniqueViolation(["sourceId", "fingerprint"]));

    // Worker B's catch path: the winner row is now visible.
    vi.mocked(prisma.rawEvent.findUnique).mockResolvedValueOnce(
      rawEventWinner({
        id: "raw_winner",
        fingerprint: "fp_abc123",
        processed: true,
        eventId: "evt_winner",
      }),
    );
    vi.mocked(prisma.event.findUnique).mockResolvedValueOnce(
      eventWinner({ id: "evt_winner", kennelId: "kennel_1", trustLevel: 5 }),
    );

    const sameEvent = buildRawEvent({ date: "2026-04-01", kennelTags: ["TestH3"] });
    const [resultA, resultB] = await Promise.all([
      processRawEvents("src_1", [sameEvent]),
      processRawEvents("src_1", [sameEvent]),
    ]);
    const combined = {
      created: resultA.created + resultB.created,
      skipped: resultA.skipped + resultB.skipped,
      eventErrors: resultA.eventErrors + resultB.eventErrors,
    };

    expect(combined.created).toBe(1);
    expect(combined.skipped).toBe(1);
    expect(combined.eventErrors).toBe(0);
  });
});

/**
 * Shape the EVENT_CACHE_SELECT contract expects post-create: every column
 * recomputeCanonical / rememberCreatedEvent reads must be present, or the
 * second event's ensureKennelEventCache hit on the in-memory pool crashes.
 * Lifted to module scope (Sonar S7721) so it's not re-allocated per describe
 * invocation; tests pull it via `primeFreshCreate`.
 */
function buildCanonicalEventRow(id: string): Record<string, unknown> {
  return {
    id,
    kennelId: "kennel_1",
    date: new Date("2026-01-16T12:00:00Z"),
    dateUtc: new Date("2026-01-16T12:00:00Z"),
    timezone: "America/New_York",
    runNumber: null,
    title: "Stub Trail",
    description: null,
    haresText: null,
    locationName: null,
    locationStreet: null,
    locationCity: null,
    locationAddress: null,
    latitude: null,
    longitude: null,
    startTime: null,
    endTime: null,
    cost: null,
    trailLengthText: null,
    trailLengthMinMiles: null,
    trailLengthMaxMiles: null,
    difficulty: null,
    trailType: null,
    dogFriendly: null,
    prelube: null,
    onAfter: null,
    sourceUrl: null,
    trustLevel: 5,
    isSeriesParent: false,
    parentEventId: null,
    endDate: null,
    status: "CONFIRMED",
    adminCancelledAt: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    isCanonical: true,
  };
}

/**
 * Prime `processRawEvents` to land each incoming raw as a fresh canonical
 * Event. The merge loop reads via `prisma.event.findMany` through TWO
 * distinct query shapes — `ensureKennelEventCache` uses `where.kennelId/date`,
 * and `linkMultiDaySeries` uses `where.id.in`. We route by inspecting the
 * where clause so post-link `Once` seeds aren't eaten by the per-event
 * ensureKennelEventCache call.
 *
 * Lifted to module scope (Sonar S7721) so the closure isn't re-allocated
 * per `describe` invocation; reads from the module-level mock handles.
 */
function primeFreshCreate(eventIds: string[], postLinkStatuses?: Array<{ id: string; status: string }>) {
  mockEventFindMany.mockReset();
  // Loose typing on the impl — Prisma's generated client types are too
  // strict for a router-style mock; the actual call shapes we route on
  // are stable enough (the merge pipeline drives them).
  (mockEventFindMany.mockImplementation as unknown as (fn: (args?: unknown) => Promise<unknown>) => unknown)(
    async (args?: unknown) => {
      const w = (args as { where?: { id?: { in?: string[] } } } | undefined)?.where;
      if (w?.id && typeof w.id === "object" && Array.isArray(w.id.in) && postLinkStatuses) {
        return postLinkStatuses;
      }
      return [];
    },
  );
  for (const id of eventIds) {
    // The `as never` casts are required: Prisma's generated mock types
    // demand the FULL row shape (37+ fields including JsonValue rawData),
    // but our stubs only carry the EVENT_CACHE_SELECT-shaped subset and
    // a synthetic raw-id. Sonar's S4325 misfires here because it doesn't
    // see Prisma's generated overload set.
    mockEventCreate.mockResolvedValueOnce(buildCanonicalEventRow(id) as never); // NOSONAR S4325
    mockRawEventCreate.mockResolvedValueOnce({ id: `raw_${id}` } as never); // NOSONAR S4325
  }
  // Stub event.update to echo the row back so post-update cache patching
  // doesn't lose the EVENT_CACHE_SELECT-shaped fields recomputeCanonical needs.
  (mockEventUpdate.mockImplementation as unknown as (fn: (args?: unknown) => Promise<unknown>) => unknown)(
    async (args?: unknown) => {
      const a = args as { where?: { id?: string }; data?: Record<string, unknown> } | undefined;
      const row = buildCanonicalEventRow(a?.where?.id ?? "evt_unknown");
      return { ...row, ...a?.data };
    },
  );
  // Fingerprints distinct so dedup never short-circuits.
  mockFingerprint.mockReset();
  eventIds.forEach((id, i) => mockFingerprint.mockReturnValueOnce(`fp_${id}_${i}`));
}

describe("linkMultiDaySeries (#1560)", () => {

  it("picks earliest event as parent when no raw is marked seriesParent", async () => {
    primeFreshCreate(["evt_fri", "evt_sat", "evt_sun"], [
      { id: "evt_fri", status: "CONFIRMED" },
      { id: "evt_sat", status: "CONFIRMED" },
      { id: "evt_sun", status: "CONFIRMED" },
    ]);

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-01-16", seriesId: "5boro-2026", title: "Day 1" }),
      buildRawEvent({ date: "2026-01-17", seriesId: "5boro-2026", title: "Day 2" }),
      buildRawEvent({ date: "2026-01-18", seriesId: "5boro-2026", title: "Day 3" }),
    ]);

    // Parent is the first (earliest) event; it gets isSeriesParent set.
    const parentUpdate = mockEventUpdate.mock.calls.find(
      ([args]) => (args as { where?: { id?: string } }).where?.id === "evt_fri"
        && (args as { data?: { isSeriesParent?: boolean } }).data?.isSeriesParent === true,
    );
    expect(parentUpdate).toBeDefined();
    // Children get parentEventId via the batched updateMany.
    const childUpdateMany = vi.mocked(prisma.event.updateMany).mock.calls.find(
      ([args]) => (args as { data?: { parentEventId?: string } }).data?.parentEventId === "evt_fri",
    );
    expect(childUpdateMany).toBeDefined();
    expect((childUpdateMany![0] as { where: { id: { in: string[] } } }).where.id.in).toEqual(
      expect.arrayContaining(["evt_sat", "evt_sun"]),
    );
    // Gemini review #2 regression guard — child updateMany must clear
    // `isSeriesParent` so events demoted from parent in a prior scrape lose
    // the UI's tent-glyph + "+ N trails" badge treatment.
    expect((childUpdateMany![0] as { data: { isSeriesParent?: boolean } }).data.isSeriesParent).toBe(false);
  });

  it("honors explicit seriesParent:true even when it's not the earliest by date", async () => {
    // SFH3 umbrella case: umbrella DTSTART is May 14 (earliest), and that IS
    // also the explicit parent. But if a series ever emitted the umbrella
    // mid-window (defensive), the explicit flag must still win.
    primeFreshCreate(["evt_child", "evt_umbrella", "evt_child2"], [
      // post-link findMany returns rows sorted by date asc; evt_child (5/14)
      // is earliest, but the seriesParent flag must override that pick.
      { id: "evt_child", status: "CONFIRMED" },
      { id: "evt_umbrella", status: "CONFIRMED" },
      { id: "evt_child2", status: "CONFIRMED" },
    ]);

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-05-14", seriesId: "sfh3-event-99", title: "Friday trail" }),
      buildRawEvent({
        date: "2026-05-15",
        seriesId: "sfh3-event-99",
        seriesParent: true,
        endDate: "2026-05-17",
        title: "Bay 2 Blackout 2026",
        startTime: undefined,
      }),
      buildRawEvent({ date: "2026-05-16", seriesId: "sfh3-event-99", title: "Saturday trail" }),
    ]);

    // Parent should be the explicit one (evt_umbrella), NOT evt_child (earliest).
    const parentUpdate = mockEventUpdate.mock.calls.find(
      ([args]) => (args as { where?: { id?: string } }).where?.id === "evt_umbrella"
        && (args as { data?: { isSeriesParent?: boolean } }).data?.isSeriesParent === true,
    );
    expect(parentUpdate).toBeDefined();
    const childUpdateMany = vi.mocked(prisma.event.updateMany).mock.calls.find(
      ([args]) => (args as { data?: { parentEventId?: string } }).data?.parentEventId === "evt_umbrella",
    );
    expect(childUpdateMany).toBeDefined();
    expect((childUpdateMany![0] as { where: { id: { in: string[] } } }).where.id.in).toEqual(
      expect.arrayContaining(["evt_child", "evt_child2"]),
    );
  });

  it("cascades CANCELLED to parent when every child is cancelled", async () => {
    primeFreshCreate(["evt_p", "evt_c1", "evt_c2"], [
      { id: "evt_p", status: "CONFIRMED" },
      { id: "evt_c1", status: "CANCELLED" },
      { id: "evt_c2", status: "CANCELLED" },
    ]);

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-06-01", seriesId: "campout-x" }),
      buildRawEvent({ date: "2026-06-02", seriesId: "campout-x" }),
      buildRawEvent({ date: "2026-06-03", seriesId: "campout-x" }),
    ]);

    const cancelUpdate = mockEventUpdate.mock.calls.find(
      ([args]) => (args as { where?: { id?: string } }).where?.id === "evt_p"
        && (args as { data?: { status?: string } }).data?.status === "CANCELLED",
    );
    expect(cancelUpdate).toBeDefined();
  });

  it("does NOT cascade-cancel an admin-locked parent (Codex P0 review)", async () => {
    // Admin used the UI to cancel the parent (adminCancelledAt set). Next
    // scrape comes back with all children CONFIRMED — pre-Codex-fix the
    // linker would clobber the admin lock back to CONFIRMED.
    primeFreshCreate(["evt_p", "evt_c1", "evt_c2"], [
      { id: "evt_p", status: "CANCELLED", adminCancelledAt: new Date("2026-06-01") } as never,
      { id: "evt_c1", status: "CONFIRMED" },
      { id: "evt_c2", status: "CONFIRMED" },
    ]);

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-06-01", seriesId: "campout-locked" }),
      buildRawEvent({ date: "2026-06-02", seriesId: "campout-locked" }),
      buildRawEvent({ date: "2026-06-03", seriesId: "campout-locked" }),
    ]);

    const restoreUpdate = mockEventUpdate.mock.calls.find(
      ([args]) => (args as { where?: { id?: string } }).where?.id === "evt_p"
        && (args as { data?: { status?: string } }).data?.status === "CONFIRMED",
    );
    expect(restoreUpdate).toBeUndefined();
  });

  it("does not attach days to a parent an admin cancelled", async () => {
    // The days are still on, and a day shows only through its parent's card.
    primeFreshCreate(["evt_p", "evt_c1", "evt_c2"], [
      { id: "evt_p", status: "CANCELLED", adminCancelledAt: new Date("2026-06-01") } as never,
      { id: "evt_c1", status: "CONFIRMED" },
      { id: "evt_c2", status: "CONFIRMED" },
    ]);

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-06-01", seriesId: "campout-off", seriesParent: true }),
      buildRawEvent({ date: "2026-06-02", seriesId: "campout-off" }),
      buildRawEvent({ date: "2026-06-03", seriesId: "campout-off" }),
    ]);

    const linkWrites = [...mockEventUpdate.mock.calls, ...vi.mocked(prisma.event.updateMany).mock.calls]
      .map(([args]) => (args as { data: Record<string, unknown> }).data)
      .filter((data) => "parentEventId" in data || "isSeriesParent" in data);
    expect(linkWrites).toEqual([]);
  });

  it("does not cancel a live day because an admin cancelled the other one", async () => {
    primeFreshCreate(["evt_sat", "evt_sun"], [
      { id: "evt_sat", status: "CONFIRMED" },
      { id: "evt_sun", status: "CANCELLED", adminCancelledAt: new Date("2026-06-01") } as never,
    ]);

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-06-06", seriesId: "two-day-ride" }),
      buildRawEvent({ date: "2026-06-07", seriesId: "two-day-ride" }),
    ]);

    const cancelled = mockEventUpdate.mock.calls.filter(
      ([args]) => (args as { data?: { status?: string } }).data?.status === "CANCELLED",
    );
    expect(cancelled).toEqual([]);
  });

  it("keeps the remaining days together when an admin cancels the first day", async () => {
    primeFreshCreate(["evt_1", "evt_2", "evt_3"], [
      { id: "evt_1", status: "CANCELLED", adminCancelledAt: new Date("2026-06-01") } as never,
      { id: "evt_2", status: "CONFIRMED" },
      { id: "evt_3", status: "CONFIRMED" },
    ]);

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-06-05", seriesId: "three-days" }),
      buildRawEvent({ date: "2026-06-06", seriesId: "three-days" }),
      buildRawEvent({ date: "2026-06-07", seriesId: "three-days" }),
    ]);

    const link = vi.mocked(prisma.event.updateMany).mock.calls
      .map(([args]) => args as { where: unknown; data: { parentEventId?: string } })
      .find(({ data }) => data.parentEventId !== undefined);
    expect(link).toMatchObject({ where: { id: { in: ["evt_3"] } }, data: { parentEventId: "evt_2" } });
  });

  it("does NOT cascade-cancel an admin-locked CONFIRMED parent (mirror case)", async () => {
    // Admin un-cancelled but the lock stays set (lock survives uncancel by
    // design). All children cancelled — without the admin-lock guard the
    // linker would still flip to CANCELLED here.
    primeFreshCreate(["evt_p", "evt_c1", "evt_c2"], [
      { id: "evt_p", status: "CONFIRMED", adminCancelledAt: new Date("2026-06-01") } as never,
      { id: "evt_c1", status: "CANCELLED" },
      { id: "evt_c2", status: "CANCELLED" },
    ]);

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-06-01", seriesId: "campout-locked-2" }),
      buildRawEvent({ date: "2026-06-02", seriesId: "campout-locked-2" }),
      buildRawEvent({ date: "2026-06-03", seriesId: "campout-locked-2" }),
    ]);

    const cancelUpdate = mockEventUpdate.mock.calls.find(
      ([args]) => (args as { where?: { id?: string } }).where?.id === "evt_p"
        && (args as { data?: { status?: string } }).data?.status === "CANCELLED",
    );
    expect(cancelUpdate).toBeUndefined();
  });

  it("does NOT cascade-cancel parent when at least one child is live", async () => {
    primeFreshCreate(["evt_p", "evt_c1", "evt_c2"], [
      { id: "evt_p", status: "CONFIRMED" },
      { id: "evt_c1", status: "CANCELLED" },
      { id: "evt_c2", status: "CONFIRMED" }, // one survivor → series stays alive
    ]);

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-06-01", seriesId: "campout-y" }),
      buildRawEvent({ date: "2026-06-02", seriesId: "campout-y" }),
      buildRawEvent({ date: "2026-06-03", seriesId: "campout-y" }),
    ]);

    const cancelUpdate = mockEventUpdate.mock.calls.find(
      ([args]) => (args as { where?: { id?: string } }).where?.id === "evt_p"
        && (args as { data?: { status?: string } }).data?.status === "CANCELLED",
    );
    expect(cancelUpdate).toBeUndefined();
  });

  it("restores parent from CANCELLED → CONFIRMED when a child comes back alive", async () => {
    // Mirrors auto-restore semantic in upsertCanonicalEvent: if any child is
    // live, the parent shouldn't be stuck CANCELLED from a previous cascade.
    primeFreshCreate(["evt_p", "evt_c1", "evt_c2"], [
      { id: "evt_p", status: "CANCELLED" }, // previously cascaded
      { id: "evt_c1", status: "CONFIRMED" }, // back from the dead
      { id: "evt_c2", status: "CANCELLED" },
    ]);

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-06-01", seriesId: "campout-z" }),
      buildRawEvent({ date: "2026-06-02", seriesId: "campout-z" }),
      buildRawEvent({ date: "2026-06-03", seriesId: "campout-z" }),
    ]);

    const restoreUpdate = mockEventUpdate.mock.calls.find(
      ([args]) => (args as { where?: { id?: string } }).where?.id === "evt_p"
        && (args as { data?: { status?: string } }).data?.status === "CONFIRMED",
    );
    expect(restoreUpdate).toBeDefined();
  });

  it("standalone umbrella with explicit seriesParent: true gets isSeriesParent: true (PR D follow-up)", async () => {
    // PR D validation finding: prod showed 5 events with `endDate` set but
    // 0 series parents. Root cause was `linkOneSeries` early-returning on
    // size-1 groups, dropping the `seriesParent: true` flag on the floor.
    // MadisonH3-style standalone weekend campouts + SFH3 umbrellas with no
    // in-window sibling trails both need this promotion path.
    primeFreshCreate(["evt_alone"]);
    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-07-04", seriesId: "lonely-umbrella", seriesParent: true }),
    ]);

    // No child linking — there are no children.
    const childLinking = vi.mocked(prisma.event.updateMany).mock.calls.find(
      ([args]) => (args as { data?: { parentEventId?: unknown } }).data?.parentEventId !== undefined,
    );
    expect(childLinking).toBeUndefined();

    // BUT the umbrella itself gets `isSeriesParent: true` so the UI renders
    // the parent-card treatment (tent glyph + date-range marquee).
    const parentFlip = mockEventUpdate.mock.calls.find(
      ([args]) => (args as { where?: { id?: string } }).where?.id === "evt_alone"
        && (args as { data?: { isSeriesParent?: boolean } }).data?.isSeriesParent === true,
    );
    expect(parentFlip).toBeDefined();
  });

  it("single-child group WITHOUT an explicit parent stays unlinked (no spurious promotion)", async () => {
    // Hash Rego-style fallback: per-day rows from a single registration
    // with seriesId but no `seriesParent` flag. If only one such raw lands
    // (a one-day "weekend" — adapter bug or first-day-of-multiday race),
    // we must NOT promote it. Earliest-by-date promotion requires ≥2.
    primeFreshCreate(["evt_orphan"]);
    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-07-04", seriesId: "lonely-no-flag" }),
    ]);

    const parentFlip = mockEventUpdate.mock.calls.find(
      ([args]) => (args as { data?: { isSeriesParent?: boolean } }).data?.isSeriesParent === true,
    );
    expect(parentFlip).toBeUndefined();
  });

  it("deduplicates members that resolved to the same canonical event (cross-source absorption)", async () => {
    // Scenario: hashrego Friday raw lands first → creates evt_fri.
    // hashrego Saturday raw lands → creates evt_sat.
    // Hypothetical re-emission of Friday raw lands on the SAME canonical event
    // (dedup via fingerprint OR cross-source same-day match). seriesGroups
    // captures both entries pointing to evt_fri; linker should dedup before
    // picking parent so the eventCount-2 guard still fires correctly.
    primeFreshCreate(["evt_fri", "evt_sat"], [
      { id: "evt_fri", status: "CONFIRMED" },
      { id: "evt_sat", status: "CONFIRMED" },
    ]);

    await processRawEvents("src_1", [
      buildRawEvent({ date: "2026-01-16", seriesId: "5boro-dup" }),
      buildRawEvent({ date: "2026-01-17", seriesId: "5boro-dup" }),
    ]);

    // Parent = earliest (evt_fri); child (evt_sat) gets parentEventId.
    const parentUpdate = mockEventUpdate.mock.calls.find(
      ([args]) => (args as { where?: { id?: string } }).where?.id === "evt_fri"
        && (args as { data?: { isSeriesParent?: boolean } }).data?.isSeriesParent === true,
    );
    expect(parentUpdate).toBeDefined();
  });
});

// Every day of a Hash Rego weekend carries the whole weekend's text, so the
// venue-weekend guess fired on each later day too: Party Gras 2027 ran 19-21 Feb,
// but its Day 2 (Sat) and Day 3 (Sun) were stored as ending on Tuesday the 23rd.
describe("end dates on the days of a series", () => {
  const WEEKEND_TEXT = "Campout weekend! Friday prelube, Saturday trail, Sunday hangover trail.";

  /** Saturday, Day 2 of a weekend, already stored with the weekend's text. */
  const storedDay2 = (overrides: Record<string, unknown> = {}) => ({
    ...buildCanonicalEventRow("evt_sat"),
    date: new Date("2027-02-20T12:00:00Z"),
    title: "Party Gras! 2027 (Day 2)",
    description: WEEKEND_TEXT,
    parentEventId: "evt_fri",
    ...overrides,
  });
  const day2Raw = (overrides: Partial<RawEventData> = {}) =>
    buildRawEvent({ date: "2027-02-20", title: "Party Gras! 2027 (Day 2)", description: WEEKEND_TEXT, runNumber: undefined, ...overrides });

  /** Merge one raw onto `stored` and return the `data` of the update that wrote it. */
  async function mergeOnto(stored: Record<string, unknown>, raw: RawEventData): Promise<Record<string, unknown>> {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([stored] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_sat"));
    await processRawEvents("src_1", [raw]);
    expect(mockEventCreate).not.toHaveBeenCalled();
    return Object.assign({}, ...mockEventUpdate.mock.calls.map(([args]) => args.data));
  }

  it("doesn't guess an end for a later day when its series updates it", async () => {
    const data = await mergeOnto(storedDay2(), day2Raw({ seriesId: "party-gras-2027" }));
    expect(data.endDate ?? null).toBeNull();
  });

  it("doesn't guess one when another source, which knows no series, updates it", async () => {
    const data = await mergeOnto(storedDay2(), day2Raw({ description: undefined }));
    expect(data.endDate ?? null).toBeNull();
  });

  it("doesn't guess one from a lower-trust source", async () => {
    const data = await mergeOnto(storedDay2({ trustLevel: 8 }), day2Raw({ description: undefined, cost: "$5" }));
    expect(data).toHaveProperty("cost", "$5");
    expect(data.endDate ?? null).toBeNull();
  });

  it("drops the guess a per-day post brings with it, and clears one already stored (NashHash26)", async () => {
    // No seriesId: the same-title linker made this row a child, so sanitizeRawFields
    // still turns the post's text into an end date.
    const data = await mergeOnto(storedDay2({ endDate: new Date("2027-02-23T12:00:00Z") }), day2Raw());
    expect(data).toHaveProperty("endDate", null);
  });

  it("doesn't take an end date from a lower-trust per-day post either", async () => {
    const data = await mergeOnto(storedDay2({ trustLevel: 8 }), day2Raw({ cost: "$5" }));
    expect(data).toHaveProperty("cost", "$5");
    expect(data).not.toHaveProperty("endDate");
  });

  it("keeps the end date of a child row that is now its series' first day", async () => {
    const data = await mergeOnto(storedDay2(), day2Raw({ seriesId: "party-gras-2027", seriesParent: true, endDate: "2027-02-22" }));
    expect(data.endDate).toEqual(new Date("2027-02-22T12:00:00Z"));
  });

  it("still guesses the end for a first day whose source names no parent (Bangkok Bikers)", async () => {
    const data = await mergeOnto(storedDay2({ parentEventId: null, isSeriesParent: true }), day2Raw({ seriesId: "bhhb-weekend-1" }));
    expect(data.endDate).toEqual(new Date("2027-02-21T12:00:00Z"));
  });

  it("still guesses the end of a one-row weekend", async () => {
    const data = await mergeOnto(storedDay2({ parentEventId: null }), day2Raw({ description: undefined }));
    expect(data.endDate).toEqual(new Date("2027-02-21T12:00:00Z"));
  });

  it("clears an end date when linking a row to its series parent", async () => {
    primeFreshCreate(["evt_fri", "evt_sat"], [
      { id: "evt_fri", status: "CONFIRMED" },
      { id: "evt_sat", status: "CONFIRMED" },
    ]);
    await processRawEvents("src_1", [
      buildRawEvent({ date: "2027-02-19", seriesId: "party-gras-2027", seriesParent: true, endDate: "2027-02-21" }),
      buildRawEvent({ date: "2027-02-20", seriesId: "party-gras-2027" }),
    ]);
    expect(prisma.event.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["evt_sat"] } },
      data: { parentEventId: "evt_fri", isSeriesParent: false, endDate: null },
    });
  });

  it("gives the range back to a first day that was a child for a while", async () => {
    // A Thursday was added and then removed, so Friday went parent, child, parent.
    // Both raws are unchanged from the first scrape: only the linker writes here.
    mockFingerprint.mockReturnValueOnce("fp_fri").mockReturnValueOnce("fp_sat");
    vi.mocked(prisma.rawEvent.findMany).mockResolvedValueOnce([
      { id: "raw_fri", fingerprint: "fp_fri", processed: true, eventId: "evt_fri" },
      { id: "raw_sat", fingerprint: "fp_sat", processed: true, eventId: "evt_sat" },
    ] as never);
    const rows = [
      { ...buildCanonicalEventRow("evt_fri"), date: new Date("2027-02-19T12:00:00Z") },
      { ...buildCanonicalEventRow("evt_sat"), date: new Date("2027-02-20T12:00:00Z") },
    ];
    mockEventFindMany.mockImplementation((async (args: { where?: { id?: { in?: string[] } } }) =>
      args?.where?.id?.in ? rows : []) as never);

    const result = await processRawEvents("src_1", [
      buildRawEvent({ date: "2027-02-19", seriesId: "party-gras-2027", seriesParent: true, endDate: "2027-02-21" }),
      buildRawEvent({ date: "2027-02-20", seriesId: "party-gras-2027" }),
    ]);

    expect(result.skipped).toBe(2);
    // Only an empty range is filled: a stored one may come from a higher-trust source.
    expect(prisma.event.updateMany).toHaveBeenCalledWith({
      where: { id: "evt_fri", endDate: null },
      data: { endDate: new Date("2027-02-21T12:00:00Z") },
    });
  });
});

// Builds the EventRow shape EVENT_CACHE_SELECT returns from the same-sourceUrl
// correction probe (#1613 / #1648). Date defaults to MarinH3's pre-correction
// date so the +14d shape is the natural call site. Hoisted to module scope
// per Sonar S7721; returns the typed findFirst result so call sites can drop
// their own `as never` (Sonar S4325).
type EventFindFirstReturn = Awaited<ReturnType<typeof prisma.event.findFirst>>;
function buildCorrectionCandidate(overrides?: Record<string, unknown>): EventFindFirstReturn {
  return {
    id: "evt_phantom",
    kennelId: "kennel_1",
    date: new Date("2026-05-23T12:00:00.000Z"),
    trustLevel: 5,
    sourceUrl: "https://www.sfh3.com/runs/6443",
    title: "Marin H3 Run #291",
    runNumber: 291,
    startTime: "13:00",
    locationName: null,
    parentEventId: null,
    isSeriesParent: false,
    isCanonical: true,
    status: "CONFIRMED",
    adminCancelledAt: null,
    ...overrides,
  } as unknown as EventFindFirstReturn;
}

describe("same-sourceUrl date-correction dedup (#1613 / #1648)", () => {
  it("MarinH3-shape: +14d sourceUrl match moves canonical, does not create phantom (#1613)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    // Cache prefetch: empty same-day pool for the corrected date.
    mockEventFindMany.mockResolvedValueOnce([]);
    // Old-bucket recanonicalize refetch.
    mockEventFindMany.mockResolvedValueOnce([]);
    // Same-sourceUrl correction probe returns the phantom from May 23.
    vi.mocked(prisma.event.findFirst).mockResolvedValueOnce(buildCorrectionCandidate());
    mockEventUpdate.mockResolvedValueOnce(eventRow("evt_phantom"));

    const result = await processRawEvents("src_sfh3_html", [
      buildRawEvent({
        date: "2026-05-09", // 14 days earlier than existing 2026-05-23
        kennelTags: ["marinh3"],
        sourceUrl: "https://www.sfh3.com/runs/6443",
        runNumber: 291,
        title: "Marin H3 Run #291",
      }),
    ]);

    expect(result.updated).toBe(1);
    expect(result.created).toBe(0);
    expect(mockEventCreate).not.toHaveBeenCalled();

    // The update writes the corrected date back to the existing canonical
    // (crossWindowMatch plumbing reused — #990).
    const updateCall = mockEventUpdate.mock.calls.find(
      c => (c[0] as { where: { id: string } }).where.id === "evt_phantom",
    );
    expect(updateCall).toBeDefined();
    const updateData = (updateCall![0] as { data: Record<string, unknown> }).data;
    expect(updateData.date).toEqual(new Date("2026-05-09T12:00:00.000Z"));

    // The probe was actually issued with the expected window + filters.
    const probeCall = vi.mocked(prisma.event.findFirst).mock.calls[0];
    const probeWhere = (probeCall[0] as {
      where: {
        sourceUrl: string;
        runNumber: number;
        date: { gte: Date; lte: Date; not: Date };
        eventKennels: { some: { kennelId: string } };
        parentEventId: null;
        isSeriesParent: false;
        status: { not: string };
      };
    }).where;
    expect(probeWhere.sourceUrl).toBe("https://www.sfh3.com/runs/6443");
    expect(probeWhere.runNumber).toBe(291); // required second signal — protects shared-URL adapters
    expect(probeWhere.eventKennels.some.kennelId).toBe("kennel_1");
    expect(probeWhere.date.not).toEqual(new Date("2026-05-09T12:00:00.000Z"));
    // ±30d window
    const expectedLo = new Date("2026-05-09T12:00:00.000Z").getTime() - 30 * 86_400_000;
    const expectedHi = new Date("2026-05-09T12:00:00.000Z").getTime() + 30 * 86_400_000;
    expect(probeWhere.date.gte.getTime()).toBe(expectedLo);
    expect(probeWhere.date.lte.getTime()).toBe(expectedHi);
  });

  describe("for a row that calls its run off", () => {
    const marin = { kennelTags: ["marinh3"], sourceUrl: "https://www.sfh3.com/runs/6443", runNumber: 291 };
    const calledOff = (date: string) => buildRawEvent({ ...marin, date, title: "Marin H3 Run #291 - CANCELLED", calledOff: true });

    it("leaves the run where it moved to when the old entry stays up", async () => {
      const moved = { ...buildCorrectionCandidate(), date: new Date("2026-05-09T12:00:00Z") };
      mockEventFindMany.mockResolvedValueOnce([moved] as never);
      mockEventCreate.mockResolvedValueOnce(eventRow("evt_old_date"));
      mockFingerprint.mockReturnValueOnce("fp_on").mockReturnValueOnce("fp_off");

      const result = await processRawEvents("src_sfh3_html", [
        buildRawEvent({ ...marin, date: "2026-05-09", title: "Marin H3 Run #291" }), calledOff("2026-05-23"),
      ]);

      expect(result.eventErrors).toBe(0);
      expect(vi.mocked(prisma.event.findFirst)).not.toHaveBeenCalled();
      expect(result.createdEventIds).toEqual(["evt_old_date"]);
      expect(result.calledOffRuns).toEqual(new Map([["evt_old_date", "2026-05-23"]]));
    });

    it("moves the run when it got the new date as it was called off", async () => {
      vi.mocked(prisma.event.findFirst).mockResolvedValueOnce(buildCorrectionCandidate());
      mockEventUpdate.mockResolvedValueOnce(eventRow("evt_phantom"));

      const result = await processRawEvents("src_sfh3_html", [calledOff("2026-05-09")]);

      expect(result.created).toBe(0);
      expect(result.calledOffRuns).toEqual(new Map([["evt_phantom", "2026-05-09"]]));
    });
  });

  it("does NOT run probe when incoming event has no runNumber (protects shared-URL adapters)", async () => {
    // Codex review on PR #1696: many adapters (BFM, OCH3, SHITH3, Bangkok,
    // STATIC_SCHEDULE, HashPhilly) emit a single baseUrl as sourceUrl for
    // every event. Probing by sourceUrl alone would falsely merge distinct
    // adjacent events for those adapters. runNumber acts as a required
    // second signal — when an event lacks it, the probe MUST be skipped.
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([]);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_no_runnumber"));

    const result = await processRawEvents("src_baseurl_adapter", [
      buildRawEvent({
        date: "2026-05-09",
        kennelTags: ["TestH3"],
        sourceUrl: "https://www.bfmh3.com/", // baseUrl reused across events
        runNumber: undefined,
      }),
    ]);

    expect(result.created).toBe(1);
    // The findFirst correction probe MUST NOT have been called.
    expect(vi.mocked(prisma.event.findFirst)).not.toHaveBeenCalled();
  });

  it("does NOT match when runNumber differs (SHITH3-style: distinct events share baseUrl)", async () => {
    // SHITH3 emits `${BASE_URL}/events.php` as sourceUrl for every event.
    // A new event with runNumber=43 must not match an existing canonical
    // with the same baseUrl but runNumber=42, even though everything else
    // (kennel, ±30d window) lines up. The DB-side runNumber filter
    // enforces this; we assert that filter is in the WHERE clause so it
    // can't regress to a sourceUrl-only probe.
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([]);
    // Mock returns null because the WHERE includes runNumber=43 and no
    // candidate matches — but the probe MUST have been issued with that
    // filter for the DB constraint to do its job.
    vi.mocked(prisma.event.findFirst).mockResolvedValueOnce(null);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_runnumber_distinct"));

    const result = await processRawEvents("src_shith3", [
      buildRawEvent({
        date: "2026-05-09",
        kennelTags: ["TestH3"],
        sourceUrl: "https://shith3.com/events.php", // shared across events
        runNumber: 43, // a different run from the canonical at /events.php
      }),
    ]);

    expect(result.created).toBe(1);
    expect(result.updated).toBe(0);
    const probeCall = vi.mocked(prisma.event.findFirst).mock.calls[0];
    const probeWhere = (probeCall[0] as { where: { runNumber: number } }).where;
    expect(probeWhere.runNumber).toBe(43);
  });

  it("Narwhal-shape: +4d sourceUrl match moves canonical, does not create phantom (#1648)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([]); // cache prefetch empty
    mockEventFindMany.mockResolvedValueOnce([]); // old-bucket refetch
    vi.mocked(prisma.event.findFirst).mockResolvedValueOnce(
      buildCorrectionCandidate({
        id: "evt_narwhal_phantom",
        date: new Date("2023-06-21T12:00:00.000Z"), // Wednesday phantom
        sourceUrl: "https://www.meetup.com/narwhal-h3/events/293000000",
        title: "Trail #53 - Spawning Narwhals",
        runNumber: 53,
      }),
    );
    mockEventUpdate.mockResolvedValueOnce(eventRow("evt_narwhal_phantom"));

    const result = await processRawEvents("src_meetup", [
      buildRawEvent({
        date: "2023-06-25", // 4 days later than phantom
        kennelTags: ["narwhal-h3"],
        sourceUrl: "https://www.meetup.com/narwhal-h3/events/293000000",
        runNumber: 53,
        title: "Trail #53 - Spawning Narwhals",
      }),
    ]);

    expect(result.updated).toBe(1);
    expect(result.created).toBe(0);
    expect(mockEventCreate).not.toHaveBeenCalled();
  });

  it("OFH3-shape: year-rollover gap (>30d) does NOT match — leaves the adapter fix to resolve (#1643)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([]);
    // Probe returns null because the gap (365d) exceeds the ±30d window
    // when applied as a DB-level date filter. We assert no correction
    // happens, even if the mock would otherwise allow it.
    vi.mocked(prisma.event.findFirst).mockResolvedValueOnce(null);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_new_2025"));

    const result = await processRawEvents("src_ofh3", [
      buildRawEvent({
        date: "2025-06-01", // correct year (after adapter fix lands)
        kennelTags: ["ofh3"],
        sourceUrl: "https://www.ofh3.com/2025/05/ofh3-trail-387-june-tour-duh-hash-trail.html",
        runNumber: 387,
      }),
    ]);

    expect(result.created).toBe(1);
    expect(result.updated).toBe(0);
    // The probe ran — but its result was null, so the regular CREATE path took over.
    expect(vi.mocked(prisma.event.findFirst)).toHaveBeenCalled();
  });

  it("does NOT dedup when sourceUrls differ — distinct events stay split", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([]);
    // Probe finds nothing because sourceUrl is unique per event.
    vi.mocked(prisma.event.findFirst).mockResolvedValueOnce(null);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_distinct"));

    const result = await processRawEvents("src_a", [
      buildRawEvent({
        date: "2026-05-09",
        kennelTags: ["TestH3"],
        sourceUrl: "https://example.com/runs/A",
      }),
    ]);

    expect(result.created).toBe(1);
    expect(result.updated).toBe(0);
  });

  it("does NOT run probe when incoming event has seriesId (multi-day series share parent URLs)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([]);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_series"));

    const result = await processRawEvents("src_a", [
      buildRawEvent({
        date: "2026-05-09",
        kennelTags: ["TestH3"],
        sourceUrl: "https://example.com/series/X",
        seriesId: "series-x",
      }),
    ]);

    expect(result.created).toBe(1);
    // The findFirst correction probe must NOT have been called — the
    // seriesId guard short-circuits before the DB query.
    expect(vi.mocked(prisma.event.findFirst)).not.toHaveBeenCalled();
  });

  it("does NOT dedup when ctx.trustLevel < correction.trustLevel — protects higher-trust canonical", async () => {
    // Source has trust 3 but the existing canonical was written by trust 9 —
    // a low-trust re-emission of the high-trust URL with a wrong date must
    // NOT shift the canonical date. Falls through to current behavior.
    mockSourceFind.mockResolvedValueOnce(sourceRow({
      trustLevel: 3,
      type: "HTML_SCRAPER",
      kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
    }));
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([]);
    mockEventFindMany.mockResolvedValueOnce([]);
    vi.mocked(prisma.event.findFirst).mockResolvedValueOnce(
      buildCorrectionCandidate({ trustLevel: 9 }),
    );
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_new_phantom"));

    const result = await processRawEvents("src_low_trust", [
      buildRawEvent({
        date: "2026-05-09",
        kennelTags: ["marinh3"],
        sourceUrl: "https://www.sfh3.com/runs/6443",
      }),
    ]);

    // Low-trust source falls through to the regular CREATE path.
    expect(result.created).toBe(1);
    expect(result.updated).toBe(0);
    // Verify no update against the higher-trust canonical's date.
    const phantomUpdate = mockEventUpdate.mock.calls.find(
      c => (c[0] as { where: { id: string } }).where.id === "evt_phantom",
    );
    expect(phantomUpdate).toBeUndefined();
  });

  describe("when the batch still lists the old date", () => {
    // RS2H3 2863: 1 January and 7 January under one number and one sheet URL.
    const URL = "https://example.com/hareline";
    const OLD = { date: "2027-01-01", kennelTags: ["TestH3"], runNumber: 2863, sourceUrl: URL, hares: "Hopeless" };
    const NEW = { ...OLD, date: "2027-01-07", hares: "BA" };

    /** Merge the new row beside `others`, with the old date's event in the database. Was it moved? */
    async function movesOldEvent(others: Partial<RawEventData>[], incoming: Partial<RawEventData> = NEW) {
      vi.mocked(prisma.event.findFirst).mockImplementation((async (args: {
        where: { date: { notIn?: Date[] } };
      }) => {
        const excluded = (args.where.date.notIn ?? []).map((d) => d.toISOString());
        const old = buildCorrectionCandidate({ id: "evt_old", date: new Date("2027-01-01T12:00:00.000Z"), runNumber: 2863, sourceUrl: URL });
        return excluded.includes("2027-01-01T12:00:00.000Z") ? null : old;
      }) as never);
      mockEventFindMany.mockResolvedValue([]);
      mockEventCreate.mockResolvedValue(eventRow("evt_new"));
      mockEventUpdate.mockResolvedValue(eventRow("evt_old"));
      // The new date comes first, so the move would happen before the old row is read.
      await processRawEvents("src_1", [buildRawEvent(incoming), ...others.map((o) => buildRawEvent(o))]);
      return mockEventUpdate.mock.calls.some(([arg]) => {
        const { where, data } = arg as { where: { id: string }; data: { date?: Date } };
        return where.id === "evt_old" && data.date?.toISOString() === "2027-01-07T12:00:00.000Z";
      });
    }

    it.each<[string, Partial<RawEventData>[]]>([
      ["another hare", [OLD]],
      ["no hare", [{ ...OLD, hares: undefined }]],
      ["another page, where the run went once it was over", [{ ...OLD, sourceUrl: "https://example.com/past" }]],
    ])("leaves the old event alone: listed with %s", async (_, others) => {
      expect(await movesOldEvent(others)).toBe(false);
    });

    it.each<[string, Partial<RawEventData>[]]>([
      ["isn't listed any more", []],
      ["has a different number", [{ ...OLD, runNumber: 2862 }]],
      ["belongs to another kennel", [{ ...OLD, kennelTags: ["OtherH3"] }]],
      ["has another sub-run label", [{ ...OLD, eventLabel: "b" }]],
      // Amsterdam 1486: "We Run Tomorrow" a day before the run, same hares.
      ["has the same hares, so it is one run listed twice", [{ ...OLD, hares: " ba " }]],
    ])("moves the old event when the old date %s", async (_, others) => {
      expect(await movesOldEvent(others)).toBe(true);
    });
  });

  it("Mijas-shape: distinct eventLabel prevents collapse of two same-run-number sub-runs (#1848)", async () => {
    // 1999a (label "a") and 1999b (label "b") share a fixed hareline sourceUrl
    // and base runNumber 1999 on dates 7d apart. The probe must filter on the
    // incoming label so 1999a never date-corrects (moves) a 1999b canonical.
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([]); // cache prefetch empty
    // Probe finds no candidate sharing label "a" (the only canonical is "b").
    vi.mocked(prisma.event.findFirst).mockResolvedValueOnce(null);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_1999a"));

    const result = await processRawEvents("src_mijas", [
      buildRawEvent({
        date: "2026-01-04",
        kennelTags: ["mijash3"],
        sourceUrl: "https://www.mijash3.com/hareline",
        runNumber: 1999,
        eventLabel: "a",
      }),
    ]);

    // No collapse — 1999a is created as its own event.
    expect(result.created).toBe(1);
    expect(result.updated).toBe(0);
    const probeWhere = (vi.mocked(prisma.event.findFirst).mock.calls[0][0] as {
      where: { eventLabel: string | null; runNumber: number };
    }).where;
    expect(probeWhere.runNumber).toBe(1999);
    expect(probeWhere.eventLabel).toBe("a"); // same-label only
  });

  it("non-regression: a label-less event probes eventLabel:null (matches existing canonicals)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([]);
    mockEventFindMany.mockResolvedValueOnce([]);
    vi.mocked(prisma.event.findFirst).mockResolvedValueOnce(buildCorrectionCandidate());
    mockEventUpdate.mockResolvedValueOnce(eventRow("evt_phantom"));

    await processRawEvents("src_sfh3_html", [
      buildRawEvent({
        date: "2026-05-09",
        kennelTags: ["marinh3"],
        sourceUrl: "https://www.sfh3.com/runs/6443",
        runNumber: 291,
        // no eventLabel
      }),
    ]);

    const probeWhere = (vi.mocked(prisma.event.findFirst).mock.calls[0][0] as {
      where: { eventLabel: string | null };
    }).where;
    expect(probeWhere.eventLabel).toBeNull(); // undefined → null preserves legacy match
  });
});

// ── #2130 / #2145 — lower-trust enrichment can replace a generic default/
// placeholder title and backfill a missing run number, so a hareline sheet's
// Theme/Headline + run # surface even when a higher-trust GCal owns the canonical.
describe("isReplaceableDefaultTitle (#2130 / #2145)", () => {
  const rcKennel = {
    kennelCode: "rch3-wa",
    shortName: "Rain City H3",
    fullName: "Rain City Hash House Harriers",
    aliases: ["RCH3"],
  };

  it("treats empty / placeholder / synthesized-default titles as replaceable", () => {
    expect(isReplaceableDefaultTitle(null, rcKennel)).toBe(true);
    expect(isReplaceableDefaultTitle("", rcKennel)).toBe(true);
    expect(isReplaceableDefaultTitle("   ", rcKennel)).toBe(true);
    // Themeless placeholder shell (kennel-independent).
    expect(isReplaceableDefaultTitle("PSH3 #? (TBD)", rcKennel)).toBe(true);
    // #4016: a sentence that ends in the run marker is a name.
    expect(isReplaceableDefaultTitle("Return To Gender might or might not hare H6#?", rcKennel)).toBe(false);
    // The words every kennel name has don't make it a sentence.
    expect(isReplaceableDefaultTitle("Colorado Springs Hash House Harriers Run #TBD", rcKennel)).toBe(true);
    // Synthesized "<Kennel> Trail [#N]" default.
    expect(isReplaceableDefaultTitle("Rain City H3 Trail", rcKennel)).toBe(true);
    expect(isReplaceableDefaultTitle("Rain City H3 Trail #371", rcKennel)).toBe(true);
    // Stale kennelCode/alias-prefixed default normalizes to the same default.
    expect(isReplaceableDefaultTitle("RCH3 Trail #371", rcKennel)).toBe(true);
  });

  it("treats real human-authored titles as NOT replaceable", () => {
    expect(isReplaceableDefaultTitle("Green Riverhash XIV", rcKennel)).toBe(false);
    expect(isReplaceableDefaultTitle("RCH3 #369 - Better than One", rcKennel)).toBe(false);
    // Not a "Trail"-suffixed default — a real venue/theme that merely contains the word.
    expect(isReplaceableDefaultTitle("The Posset Cup", rcKennel)).toBe(false);
  });
});

describe("lower-trust enrichment title/runNumber backfill (#2130 / #2145)", () => {
  beforeEach(() => {
    mockSourceFind.mockResolvedValue(sourceRow({
      trustLevel: 5,
      type: "GOOGLE_SHEETS",
      kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
    }));
  });

  it("backfills title + runNumber when the canonical holds only a placeholder", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_psh3", trustLevel: 7, title: "PSH3 #? (TBD)", runNumber: null, haresText: null, locationName: null },
    ] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_psh3"));

    await processRawEvents("src_sheet", [
      buildRawEvent({ title: "West Seattle", runNumber: 1228, hares: "Where's & Corn on the Cock" }),
    ]);

    const call = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_psh3",
    );
    expect(call).toBeDefined();
    const data = (call![0] as { data: Record<string, unknown> }).data;
    expect(data.title).toBe("West Seattle");
    expect(data.runNumber).toBe(1228);
  });

  it("does NOT overwrite a real canonical title during enrichment", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_real", trustLevel: 7, title: "RCH3 #369 - Better than One", runNumber: 369, haresText: null },
    ] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_real"));

    await processRawEvents("src_sheet", [
      buildRawEvent({ title: "Spam Theme", runNumber: 369, hares: "Cougar Rican" }),
    ]);

    const call = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_real",
    );
    // The enrich update still fires (haresText was null) but must not touch title.
    expect(call).toBeDefined();
    const data = (call![0] as { data: Record<string, unknown> }).data;
    expect(data).not.toHaveProperty("title");
    // runNumber already present on the canonical → not backfilled.
    expect(data).not.toHaveProperty("runNumber");
  });
});

// ── #3130 — sfh3.com gives every unnamed run the title "<Kennel> Run #N". The
// hareline (trust 9) owns the event; the name hares add after the run reaches
// HashTracks only through the lower-trust iCal feed's enrich branch.
describe("isRunMarkerOnlyTitle (#3130)", () => {
  const agnews = { kennelCode: "agnews", shortName: "Agnews", fullName: "Agnews State Hash House Harriers", aliases: [] };
  const sfh3 = { kennelCode: "sfh3", shortName: "SF H3", fullName: "San Francisco Hash House Harriers", aliases: ["SFH3"] };
  const marathon = { kennelCode: "262h3", shortName: "26.2H3", fullName: "26.2 Hash House Harriers", aliases: [] };

  it.each([
    ["Agnews Run #1528", agnews, true],
    ["Agnews #1528", agnews, true],
    ["Agnews Trail #1528", agnews, true],
    ["SFH3 Run #2325", sfh3, true],
    ["SF H3 #2325", sfh3, true],
    ["26.2H3 Run #7", marathon, true],
    ["🧪🌧️ HASH HYDROLOGY FIELD STUDY 🌧️🍺", agnews, false],
    ["Agnews Run #1530: Well, Its Beginning To Look A Lot Like FHAC-U", agnews, false],
    ["Agnews Christmas Run", agnews, false],
    ["Run #1528", agnews, false],
    ["Agnews", agnews, false],
    ["Agnews Run", agnews, false],
    ["", agnews, false],
  ] as const)("%j → %s", (title, kennel, expected) => {
    expect(isRunMarkerOnlyTitle(title, kennel)).toBe(expected);
  });
});

describe("lower-trust enrichment replaces a run-number-only title (#3130)", () => {
  beforeEach(() => {
    linkKennel1({
      kennelCode: "agnews", shortName: "Agnews", fullName: "Agnews State Hash House Harriers",
      region: "San Jose, CA", latitude: null, longitude: null, country: "US", regionRef: null,
    }, { trustLevel: 8, type: "ICAL_FEED" });
  });

  async function enrichTitle(incoming: string): Promise<Record<string, unknown> | undefined> {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1528", trustLevel: 9, title: "Agnews Run #1528", runNumber: 1528, haresText: null },
    ] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_1528"));
    await processRawEvents("src_ical", [
      buildRawEvent({ kennelTags: ["agnews"], title: incoming, runNumber: 1528, hares: "Today is Monday" }),
    ]);
    const call = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_1528",
    );
    return (call?.[0] as { data: Record<string, unknown> } | undefined)?.data;
  }

  it("takes the run's real name", async () => {
    const data = await enrichTitle("🧪🌧️ HASH HYDROLOGY FIELD STUDY 🌧️🍺");
    expect(data?.title).toBe("🧪🌧️ HASH HYDROLOGY FIELD STUDY 🌧️🍺");
  });

  it("still lets a run-number-only title replace a placeholder shell (#2130)", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_tbd", trustLevel: 9, title: "Agnews #? (TBD)", runNumber: null, haresText: null },
    ] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_tbd"));
    await processRawEvents("src_ical", [buildRawEvent({ kennelTags: ["agnews"], title: "Agnews #1529", runNumber: 1529 })]);
    const call = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_tbd",
    );
    expect((call?.[0] as { data: Record<string, unknown> }).data.title).toBe("Agnews #1529");
  });

  it("ignores another run-number-only title", async () => {
    const data = await enrichTitle("Agnews #1528");
    expect(data).toBeDefined();
    expect(data).not.toHaveProperty("title");
  });
});

// ── PR A (plan 5.6) — Hash Rego's "(Day N)" fallback title for later days of a
// multi-day event. It is the day's only name until a real one arrives: a new
// event keeps it, it never replaces a real title, and a real title replaces it.
describe("Hash Rego (Day N) fallback titles", () => {
  const wh4 = { kennelCode: "wh4", shortName: "WH4", fullName: "White House Hash House Harriers", aliases: [] };

  it("recognizes only the ' (Day N)' suffix", () => {
    expect(isDayNumberFallbackTitle("WH4 Campout (Day 2)")).toBe(true);
    expect(isDayNumberFallbackTitle("Party Gras! 2027 (Day 12)")).toBe(true);
    expect(isDayNumberFallbackTitle("(Day 2)")).toBe(false);
    expect(isDayNumberFallbackTitle("Campout (Day Two)")).toBe(false);
    expect(isDayNumberFallbackTitle("Campout (Day 2) Recap")).toBe(false);
    expect(isReplaceableDefaultTitle("WH4 Campout (Day 2)", wh4)).toBe(true);
  });

  it("a fallback never replaces a real stored title", () => {
    expect(resolveUpdatedTitle("WH4 Campout (Day 2)", "Saturday Shiggy Trail", wh4, null, "wh4"))
      .toBe("Saturday Shiggy Trail");
  });

  it("a newer fallback replaces an older one, and fills an empty or default title", () => {
    expect(resolveUpdatedTitle("WH4 Big Campout (Day 2)", "WH4 Campout (Day 2)", wh4, null, "wh4"))
      .toBe("WH4 Big Campout (Day 2)");
    expect(resolveUpdatedTitle("WH4 Campout (Day 2)", null, wh4, null, "wh4")).toBe("WH4 Campout (Day 2)");
    expect(resolveUpdatedTitle("WH4 Campout (Day 2)", "WH4 Trail", wh4, null, "wh4")).toBe("WH4 Campout (Day 2)");
  });

  it("a stored fallback with a run number is kept, not rebuilt as '<Kennel> Trail #N'", () => {
    expect(resolveUpdatedTitle("WH4 Campout (Day 2)", "WH4 Campout (Day 2)", wh4, 2101, "wh4"))
      .toBe("WH4 Campout (Day 2)");
  });

  it("a new event keeps the fallback as its title", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_new"));

    await processRawEvents("src_1", [buildRawEvent({ title: "WH4 Campout (Day 2)", hares: "Nail" })]);

    const data = (mockEventCreate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data.title).toBe("WH4 Campout (Day 2)");
  });

  it("a higher-trust fallback keeps the real title another source stored", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, title: "Saturday Shiggy Trail", hares: "Nail" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [buildRawEvent({ title: "WH4 Campout (Day 2)", hares: "Nail" })]);

    const data = (mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data.title).toBe("Saturday Shiggy Trail");
  });

  it("a lower-trust real title replaces a stored fallback during enrichment", async () => {
    mockSourceFind.mockResolvedValue(sourceRow({
      trustLevel: 5,
      type: "GOOGLE_CALENDAR",
      kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
    }));
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_day2", trustLevel: 8, title: "WH4 Campout (Day 2)", runNumber: null, haresText: "Nail", locationName: null },
    ] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_day2"));

    await processRawEvents("src_cal", [buildRawEvent({ title: "Saturday Shiggy Trail", hares: "Nail" })]);

    const call = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_day2",
    );
    expect(call).toBeDefined();
    expect((call![0] as { data: Record<string, unknown> }).data.title).toBe("Saturday Shiggy Trail");
  });

  it("a hare-less (Day N) row is not a content-free stub for Tier B matching", async () => {
    // Two unrelated same-day rows from another source, one numbered. Before the
    // review fix the incoming "(Day 2)" counted as a stub and was absorbed into
    // the numbered row; it must create its own event instead.
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_run", trustLevel: 5, title: "WH4 #2240: Shiggy Trail", runNumber: 2240, haresText: "Nail", sourceUrl: "https://example.com/a" },
      { id: "evt_other", trustLevel: 5, title: "Hash Happy Hour", runNumber: null, haresText: "Bolt", sourceUrl: "https://example.com/b" },
    ] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_new"));

    await processRawEvents("src_1", [
      buildRawEvent({ title: "WH4 Campout (Day 2)", hares: undefined, runNumber: undefined, sourceUrl: "https://hashrego.com/events/wh4-campout" }),
    ]);

    const updatedIds = mockEventUpdate.mock.calls.map((c: unknown[]) => (c[0] as { where: { id: string } }).where.id);
    expect(updatedIds).not.toContain("evt_run");
  });

  it("a higher-trust raw that omits hares, location and cost keeps the stored values", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_1", trustLevel: 5, title: "Pride Party", haresText: "Nail", locationName: "Stonewall Inn", cost: "$10" },
    ] as never);
    mockEventUpdate.mockResolvedValueOnce({} as never);

    await processRawEvents("src_1", [
      buildRawEvent({ title: "Pride Party", hares: undefined, location: undefined, cost: undefined }),
    ]);

    const data = (mockEventUpdate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data).not.toHaveProperty("haresText");
    expect(data).not.toHaveProperty("locationName");
    expect(data).not.toHaveProperty("cost");
  });
});

// ── #2233 — cross-source duplicate events. A kennel fed by BOTH a calendar and
// a hareline sheet got 2–3 cards per Saturday: the calendar's content-free stubs
// ("SH3 #?", "Seattle H3 Trail") and kennel-prefixed themed entries
// ("SH3/NBH3 Gender Blender") never merged with the sheet's numbered themed run.
describe("normalizeThemeTitle (#2233)", () => {
  const sh3 = { kennelCode: "sh3-wa", shortName: "SH3", fullName: "Seattle Hash House Harriers", aliases: [] };

  it("returns the bare lowercased theme for a plain title", () => {
    expect(normalizeThemeTitle("Gender Blender", sh3)).toBe("gender blender");
  });

  it("strips a leading kennel-code prefix", () => {
    expect(normalizeThemeTitle("SH3 Hashmas", sh3)).toBe("hashmas");
    expect(normalizeThemeTitle("SH3 Red Dress Run", sh3)).toBe("red dress run");
  });

  it("strips a leading co-host kennel-code run", () => {
    // "NBH3" is a different kennel (co-host); the digit-bearing code-token
    // heuristic strips it even though it isn't one of sh3-wa's identifiers.
    expect(normalizeThemeTitle("SH3/NBH3 Gender Blender", sh3)).toBe("gender blender");
  });

  it("returns '' for content-free stubs (placeholder tier owns them)", () => {
    expect(normalizeThemeTitle("SH3 #? (TBD)", sh3)).toBe("");
    expect(normalizeThemeTitle("SH3 #?", sh3)).toBe("");
    expect(normalizeThemeTitle("", sh3)).toBe("");
    expect(normalizeThemeTitle(null, sh3)).toBe("");
  });

  it("does NOT strip a plain leading theme word that merely looks capitalized", () => {
    // "Gender" has no digit and isn't a known identifier → never a kennel code.
    expect(normalizeThemeTitle("Gender Blender", sh3)).toBe("gender blender");
    // The synthesized default normalizes to itself (Tier B, not C, handles it).
    expect(normalizeThemeTitle("Seattle H3 Trail", sh3)).toBe("seattle h3 trail");
  });

  it("does NOT strip a leading ordinal token (starts with a digit, not a kennel code)", () => {
    // Kennel codes start with a letter; ordinals start with a digit. Stripping
    // "2nd"/"3rd" would let distinct "Nth Annual" events collapse (claude review).
    expect(normalizeThemeTitle("2nd Annual Red Dress Run", sh3)).toBe("2nd annual red dress run");
    expect(normalizeThemeTitle("3rd Annual Red Dress Run", sh3)).not.toBe(
      normalizeThemeTitle("2nd Annual Red Dress Run", sh3),
    );
  });
});

// The Seattle identity makes isReplaceableDefaultTitle recognize the
// synthesized "Seattle H3 Trail" default. Merge reads it with the source.
const SEATTLE_KENNEL = {
  kennelCode: "sh3-wa",
  shortName: "SH3",
  fullName: "Seattle Hash House Harriers",
  region: "Seattle, WA",
  latitude: null,
  longitude: null,
  country: "United States",
  regionRef: null,
  aliases: [],
};

describe("cross-source same-day merge (#2233)", () => {

  it("Tier B: absorbs a content-free calendar stub into the same-day numbered run", async () => {
    // Calendar (trust 7) publishes a generic "SH3 #? (TBD)" stub AND a themed
    // special; the sheet (trust 5) carries the real numbered run. The stub must
    // merge into the run, not survive as its own card — and must NOT clobber the
    // run's theme (Fix A).
    mockSourceFind.mockResolvedValue(sourceRow({
      trustLevel: 7, type: "GOOGLE_CALENDAR", kennels: [{ kennelId: "kennel_1", kennel: SEATTLE_KENNEL }],
    }));
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_run", trustLevel: 5, runNumber: 1020, title: "Gender Blender", haresText: "NB H3", sourceUrl: "https://sheet", status: "CONFIRMED", createdAt: new Date("2026-01-01") },
      { id: "evt_special", trustLevel: 7, runNumber: null, title: "SH3/NBH3 Gender Blender", haresText: null, sourceUrl: "https://cal/special", status: "CONFIRMED", createdAt: new Date("2026-01-02") },
    ] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_run"));

    const result = await processRawEvents("src_cal", [
      buildRawEvent({ kennelTags: ["sh3-wa"], runNumber: undefined, title: "SH3 #? (TBD)", hares: undefined, location: undefined, startTime: undefined, sourceUrl: "https://cal/stub" }),
    ]);

    expect(result.created).toBe(0);
    expect(mockEventCreate).not.toHaveBeenCalled();
    const call = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_run",
    );
    expect(call).toBeDefined();
    const data = (call![0] as { data: Record<string, unknown> }).data;
    expect(data.title).toBe("Gender Blender"); // stub did not clobber the theme
    // The stub's URL is recorded as an EventLink on the run.
    expect(vi.mocked(prisma.eventLink.createMany)).toHaveBeenCalled();
  });

  it("Tier B: works regardless of order — sheet run incoming absorbs an existing calendar stub", async () => {
    // Reverse order: the calendar stub canonical exists first; the sheet's
    // numbered themed run arrives and must absorb the stub rather than fork.
    mockSourceFind.mockResolvedValue(sourceRow({
      trustLevel: 5, type: "GOOGLE_SHEETS", kennels: [{ kennelId: "kennel_1", kennel: SEATTLE_KENNEL }],
    }));
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_stub", trustLevel: 7, runNumber: null, title: "Seattle H3 Trail", haresText: null, sourceUrl: "https://cal/stub", status: "CONFIRMED", createdAt: new Date("2026-01-01") },
      { id: "evt_special", trustLevel: 7, runNumber: null, title: "SH3 Red Dress Run", haresText: null, sourceUrl: "https://cal/special", status: "CONFIRMED", createdAt: new Date("2026-01-02") },
    ] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_stub"));

    const result = await processRawEvents("src_sheet", [
      buildRawEvent({ kennelTags: ["sh3-wa"], runNumber: 1028, title: "Erections", hares: "HFU", sourceUrl: "https://sheet", startTime: undefined }),
    ]);

    expect(result.created).toBe(0);
    expect(mockEventCreate).not.toHaveBeenCalled();
    // The real run merged into the stub canonical (evt_stub), backfilling title +
    // run number via the lower-trust enrich branch (#2130 / #2145).
    const call = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_stub",
    );
    expect(call).toBeDefined();
    const data = (call![0] as { data: Record<string, unknown> }).data;
    expect(data.title).toBe("Erections");
    expect(data.runNumber).toBe(1028);
  });

  it("Tier C: merges a kennel-prefixed themed calendar entry into the sheet run by normalized theme", async () => {
    // Calendar "SH3 Hashmas" ↔ sheet "Hashmas" #1025 are the same trail; they
    // collapse to one card once the kennel-code prefix is normalized away.
    mockSourceFind.mockResolvedValue(sourceRow({
      trustLevel: 7, type: "GOOGLE_CALENDAR", kennels: [{ kennelId: "kennel_1", kennel: SEATTLE_KENNEL }],
    }));
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_run", trustLevel: 5, runNumber: 1025, title: "Hashmas", haresText: null, sourceUrl: "https://sheet", status: "CONFIRMED", createdAt: new Date("2026-01-01") },
      { id: "evt_stub", trustLevel: 7, runNumber: null, title: "Seattle H3 Trail", haresText: null, sourceUrl: "https://cal/stub", status: "CONFIRMED", createdAt: new Date("2026-01-02") },
    ] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_run"));

    const result = await processRawEvents("src_cal", [
      buildRawEvent({ kennelTags: ["sh3-wa"], runNumber: undefined, title: "SH3 Hashmas", hares: undefined, location: undefined, startTime: undefined, sourceUrl: "https://cal/hashmas" }),
    ]);

    expect(result.created).toBe(0);
    expect(mockEventCreate).not.toHaveBeenCalled();
    expect(mockEventUpdate.mock.calls.some(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_run",
    )).toBe(true);
  });

  it("does NOT merge a genuine distinct same-day run (no placeholder, no theme match)", async () => {
    // Three real runs on one Saturday: the new #940 shares neither a theme nor a
    // run number with #938/#939, and none is a content-free placeholder — so it
    // must create its own canonical (Tier B/C must not weld real runs together).
    mockSourceFind.mockResolvedValue(sourceRow({
      trustLevel: 5, type: "GOOGLE_SHEETS", kennels: [{ kennelId: "kennel_1", kennel: SEATTLE_KENNEL }],
    }));
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_938", trustLevel: 5, runNumber: 938, title: "Trail A", haresText: "Y", sourceUrl: "https://sheet", status: "CONFIRMED", createdAt: new Date("2026-01-01") },
      { id: "evt_939", trustLevel: 5, runNumber: 939, title: "Trail B", haresText: "Z", sourceUrl: "https://sheet", status: "CONFIRMED", createdAt: new Date("2026-01-02") },
    ] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_940"));

    const result = await processRawEvents("src_sheet", [
      buildRawEvent({ kennelTags: ["sh3-wa"], runNumber: 940, title: "Third Trail", hares: "Q", location: undefined, startTime: undefined, sourceUrl: "https://sheet" }),
    ]);

    expect(result.created).toBe(1);
    expect(mockEventCreate).toHaveBeenCalledTimes(1);
  });

  it("Tier C does NOT merge a same-theme sibling that carries a conflicting run number", async () => {
    // Recurring "Red Dress Run": existing #939 vs incoming #940 share a normalized
    // theme but are distinct runs. The run-number conflict guard must keep them
    // split — without it, Tier C would weld #940 onto #939 and a higher/equal-trust
    // update could overwrite #939's run number (Codex review on #2233).
    mockSourceFind.mockResolvedValue(sourceRow({
      trustLevel: 5, type: "GOOGLE_SHEETS", kennels: [{ kennelId: "kennel_1", kennel: SEATTLE_KENNEL }],
    }));
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_939", trustLevel: 5, runNumber: 939, title: "SH3 Red Dress Run", haresText: null, sourceUrl: "https://cal", status: "CONFIRMED", createdAt: new Date("2026-01-01") },
      { id: "evt_other", trustLevel: 5, runNumber: 7, title: "Some Other Trail", haresText: "Q", sourceUrl: "https://cal2", status: "CONFIRMED", createdAt: new Date("2026-01-02") },
    ] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_940"));

    const result = await processRawEvents("src_sheet", [
      buildRawEvent({ kennelTags: ["sh3-wa"], runNumber: 940, title: "Red Dress Run", hares: undefined, location: undefined, startTime: undefined, sourceUrl: "https://sheet" }),
    ]);

    // #940 must create its own canonical, not merge onto #939.
    expect(result.created).toBe(1);
    expect(mockEventCreate).toHaveBeenCalledTimes(1);
  });
});

// ── #2157 — a hareline sheet emitting two runs on one date (Munich #938 + #939)
// makes every row share the source's URL. The matcher must co-match runNumber so
// one run's location can't bleed onto the other's canonical via the wrong match.
describe("same-date multi-run matcher (#2157)", () => {
  beforeEach(() => {
    mockSourceFind.mockResolvedValue(sourceRow({
      trustLevel: 7,
      type: "GOOGLE_SHEETS",
      kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
    }));
  });

  it("routes a same-date raw to its OWN run's canonical when several share the sourceUrl", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_938", trustLevel: 7, sourceUrl: "https://sheet/pub", runNumber: 938, locationName: null },
      { id: "evt_939", trustLevel: 7, sourceUrl: "https://sheet/pub", runNumber: 939, locationName: "Gerlaser Forsthaus, 95138 Bad Steben" },
    ] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_939"));

    await processRawEvents("src_sheet", [
      buildRawEvent({ date: "2026-06-20", runNumber: 939, location: "Gerlaser Forsthaus, 95138 Bad Steben", sourceUrl: "https://sheet/pub" }),
    ]);

    // Lands on evt_939 (runNumber co-match) — never evt_938.
    expect(mockEventUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "evt_939" } }),
    );
    expect(
      mockEventUpdate.mock.calls.every(
        (c: unknown[]) => (c[0] as { where: { id: string } }).where.id !== "evt_938",
      ),
    ).toBe(true);
  });

  it("a blank-location raw stays on its own run and never borrows the sibling's location", async () => {
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_938", trustLevel: 7, sourceUrl: "https://sheet/pub", runNumber: 938, locationName: null },
      { id: "evt_939", trustLevel: 7, sourceUrl: "https://sheet/pub", runNumber: 939, locationName: "Gerlaser Forsthaus, 95138 Bad Steben" },
    ] as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_938"));

    await processRawEvents("src_sheet", [
      // #938's Location cell is blank → location undefined.
      buildRawEvent({ date: "2026-06-20", runNumber: 938, location: undefined, sourceUrl: "https://sheet/pub" }),
    ]);

    const call = mockEventUpdate.mock.calls.find(
      (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === "evt_938",
    );
    expect(call).toBeDefined();
    // A blank incoming location must not write locationName at all (preserve null),
    // and the match must be evt_938, never evt_939.
    const data = (call![0] as { data: Record<string, unknown> }).data;
    expect(data).not.toHaveProperty("locationName");
    expect(
      mockEventUpdate.mock.calls.every(
        (c: unknown[]) => (c[0] as { where: { id: string } }).where.id !== "evt_939",
      ),
    ).toBe(true);
  });

  it("a NEW same-date run whose runNumber matches nothing creates its own canonical, not welded onto a sibling (#2157 Codex review)", async () => {
    // Two existing same-URL canonicals on the date; a third run (#940) arrives.
    // Its runNumber matches neither existing row — it must NOT fall back to
    // welding onto urlMatches[0] (which would re-open the cross-run bleed); it
    // creates its own canonical instead.
    mockRawEventFind.mockResolvedValueOnce(null);
    mockEventFindMany.mockResolvedValueOnce([
      { id: "evt_938", trustLevel: 7, sourceUrl: "https://sheet/pub", runNumber: 938, locationName: null },
      { id: "evt_939", trustLevel: 7, sourceUrl: "https://sheet/pub", runNumber: 939, locationName: "Gerlaser Forsthaus, 95138 Bad Steben" },
    ] as never);
    mockEventCreate.mockResolvedValueOnce(eventRow("evt_940"));

    const result = await processRawEvents("src_sheet", [
      // No startTime/title signal either → only runNumber 940 to go on.
      buildRawEvent({ date: "2026-06-20", runNumber: 940, startTime: undefined, title: undefined, location: "New Venue", sourceUrl: "https://sheet/pub" }),
    ]);

    expect(result.created).toBe(1);
    // Never welded onto an existing sibling.
    expect(
      mockEventUpdate.mock.calls.every(
        (c: unknown[]) => {
          const id = (c[0] as { where: { id: string } }).where.id;
          return id !== "evt_938" && id !== "evt_939";
        },
      ),
    ).toBe(true);
  });
});

// ── One source posts two entries for a kennel on one day, and they reach us on
// different days. The entry already stored is an unchanged row, which merge skips,
// so the new one used to take over its event (#3274, #3302, #3359, #3360).
describe("a second entry beside one the source still lists", () => {
  const DAY = "2026-09-26";
  const STORED = "https://calendar/stored";
  const ADDED = "https://calendar/added";

  type Entry = Partial<RawEventData>;

  const posted = (entry: Entry): RawEventData => ({ date: DAY, kennelTags: ["c2h3"], ...entry });

  const storedEvent = (id: string, row: RawEventData, sourceUrl = row.sourceUrl) => ({
    id, kennelId: "kennel_1", date: new Date(`${row.date}T12:00:00Z`), trustLevel: 7,
    title: row.title, startTime: row.startTime ?? null, runNumber: row.runNumber ?? null,
    haresText: row.hares ?? null, locationName: row.location ?? null, sourceUrl,
    status: "CONFIRMED", isCanonical: true, parentEventId: null, isSeriesParent: false, createdAt: new Date("2026-01-01"),
  });

  /** The event `stored` made, and how merge sees both rows: `unchanged` ones are already in the database. */
  function stage(stored: RawEventData, { unchanged = true, eventUrl = stored.sourceUrl } = {}) {
    linkKennel1({ shortName: "C2H3", fullName: "Corpus Christi Hash House Harriers" }, { trustLevel: 7, type: "GOOGLE_CALENDAR" });
    mockFingerprint.mockImplementation((e) => `fp_${e.sourceUrl}_${e.title}`);
    if (unchanged) {
      vi.mocked(prisma.rawEvent.findMany).mockResolvedValue([
        { id: "raw_stored", fingerprint: `fp_${stored.sourceUrl}_${stored.title}`, processed: true, eventId: "evt_stored", rawData: stored },
      ] as never);
    }
    mockEventFindMany.mockImplementation((async () => [storedEvent("evt_stored", stored, eventUrl)]) as never);
    mockEventCreate.mockImplementation((async (args: { data: object }) => eventRow("evt_new", args.data as never)) as never);
    mockEventUpdate.mockImplementation((async (args: { where: { id: string }; data: object }) => eventRow(args.where.id, args.data as never)) as never);
  }

  /** Rows already in the database, by the event each one is on. */
  const linkRows = (rows: Record<string, RawEventData[]>) =>
    vi.mocked(prisma.rawEvent.findMany).mockResolvedValue(Object.entries(rows).flatMap(([eventId, on]) =>
      on.map((row, i) => ({ id: `raw_${eventId}_${i}`, fingerprint: `fp_${row.sourceUrl}_${row.title}`, processed: true, eventId }))) as never);

  /** Updates that write a row's content, not the dateUtc refresh an unchanged row gets. */
  const updatesTo = (id: string) => mockEventUpdate.mock.calls
    .map(([args]) => args as unknown as { where: { id: string }; data: Record<string, unknown> })
    .filter((args) => args.where.id === id && "title" in args.data);

  const wedding = posted({ title: "Wedding dress trail", location: "Galveston, TX", sourceUrl: STORED });
  const fullMoon = posted({ title: "Full moon", hares: "Rotten Cherry", location: "Rossiter Street", startTime: "19:00", sourceUrl: ADDED });
  const bikini = posted({ title: "Bikini Trail", hares: "Bum Fluffer", location: "Doc's Seafood", startTime: "13:00", sourceUrl: STORED });
  const bare = posted({ title: "C2H3", startTime: "14:00", sourceUrl: ADDED });

  it.each<[string, Entry, Entry]>([
    ["a morning trail and an evening social (#3274)",
      { title: "Yellow Dress Invasion!", location: "McPherson Park", startTime: "11:00" },
      { title: "DJ Squeaky @ Digital Noir", location: "The Milestone", startTime: "21:00" }],
    ["the AGM party and that day's run (#3302)",
      { title: "CH3 AGM & Christmas Party", location: "Strandvænget 55", startTime: "18:30" },
      { title: "CH3 2762", runNumber: 2762, hares: "Old Bailey", location: "Svanemøllen St.", startTime: "13:00" }],
    ["two trails at different places, one with no time (#3359)", wedding, fullMoon],
    ["two run numbers at one start time (#2656)",
      { title: "Walkers", runNumber: 39, startTime: "09:30" },
      { title: "Runners", runNumber: 40, startTime: "09:30" }],
  ])("gives the new entry its own event: %s", async (_label, stored, added) => {
    const rows = [posted({ ...stored, sourceUrl: STORED }), posted({ ...added, sourceUrl: ADDED })];
    for (const batch of [rows, rows.toReversed()]) {
      vi.clearAllMocks();
      stage(rows[0]);
      const result = await processRawEvents("src_cal", structuredClone(batch));
      expect(result.created).toBe(1);
      expect(updatesTo("evt_stored")).toEqual([]);
    }
  });

  // One of the two has no number, hare or venue, so only its name and time tell it apart (#4095).
  const marathon = { title: "Houston Hash Marathon Mile 24!", startTime: "07:00" };
  const littleStick = { title: "H4 Run #25XX— Little Stick", startTime: "14:00", recurringSeriesId: "sunday" };
  const happyHour = { title: "Happy Hour / Drinking Practice", startTime: "19:00", recurringSeriesId: "friday" };
  it.each<[string, Entry, Entry]>([
    ["a morning race and the afternoon run", marathon, littleStick],
    ["a run with only a name and the weekly happy hour", { title: "H4 Run #25XX— PP", startTime: "14:00" }, happyHour],
    ["a numbered run and the weekly happy hour", { title: "C2H3 Trail #2540", runNumber: 2540, location: "Memorial Park", startTime: "14:00" }, happyHour],
  ])("gives a named entry without details its own event: %s", async (_label, one, two) => {
    for (const [stored, added] of [[one, two], [two, one]]) {
      const rows = [posted({ ...stored, sourceUrl: STORED }), posted({ ...added, sourceUrl: ADDED })];
      for (const batch of [rows, rows.toReversed()]) {
        vi.clearAllMocks();
        stage(rows[0]);
        const result = await processRawEvents("src_cal", structuredClone(batch));
        expect(result.created).toBe(1);
        expect(updatesTo("evt_stored")).toEqual([]);
      }
    }
  });

  it.each<[string, Entry, Entry]>([
    ["the usual run's entry, hours off (bh3)",
      { title: "Devils hole: C2H3 Third Saturday", hares: "Meat Rocket", location: "Devil's Hole State Park", startTime: "13:00" },
      { title: "Third Saturday Hash", startTime: "09:00" }],
    ["an entry with only the kennel's name (mh3-mn)",
      { title: "No Wimps Hangover Brunch", location: "Cuzzy's Brick House", startTime: "10:00" },
      { title: "Corpus Christi Hash House Harriers", startTime: "14:00" }],
    ["a note about the run (phh-hi)",
      { title: "C2H3 Games and Bangs", location: "Royal Kunia", startTime: "18:00" },
      { title: "Calendar item for C2H3 Games and Bangs", startTime: "09:30" }],
    ["two entries that share a word (jhav-h3)",
      { title: "Hold for splat", startTime: "20:00" },
      { title: "Hold for Splat. He’ll explain later", startTime: "15:00" }],
    ["two hours apart or less",
      { title: "PC", hares: "Saran Crap", location: "Wiess Park", startTime: "19:00" },
      { title: "Happy Hour", startTime: "17:00" }],
    ["no start time on one",
      { title: "Campout", startTime: "13:00" },
      { title: "GoldRush" }],
    ...["C2H3 Run TBD", "March Hash", "Sat. Hash", "Saturday's Trail", "Hash 7am", "C2H3 Run #25XX— NEED HARES", "New Event",
      "Dinner", "On-After at Murphy's", "Pre-Lube", "Rego closes", "Down Downs"].map((title): [string, Entry, Entry] => [
      `"${title}" names no run of its own`,
      { title: "Little Stick's Birthday", hares: "Noodle", location: "Memorial Park", startTime: "14:00" },
      { title, startTime: "07:00" }]),
  ])("keeps one event when an entry without details may be the same run: %s", async (_label, one, two) => {
    for (const [stored, added] of [[one, two], [two, one]]) {
      vi.clearAllMocks();
      const rows = [posted({ ...stored, sourceUrl: STORED }), posted({ ...added, sourceUrl: ADDED })];
      stage(rows[0]);
      const result = await processRawEvents("src_cal", structuredClone(rows));
      expect(result.created).toBe(0);
    }
  });

  it("updates the run in place when its entry is replaced while an entry without details is still on it", async () => {
    // Happy Hour was folded into the run before #4095, so its row points at the run's event.
    const run = posted({ title: "Spring Fling", location: "Memorial Park", startTime: "14:00", sourceUrl: STORED });
    const social = posted({ ...happyHour, sourceUrl: "https://calendar/social" });
    const replacement = posted({ title: "Birthday Trail", hares: "Noodle", location: "Cole Park", startTime: "13:00", sourceUrl: ADDED });
    stage(run);
    linkRows({ evt_stored: [social] });
    const result = await processRawEvents("src_cal", [social, replacement]);
    expect(result.created).toBe(0);
    expect(updatesTo("evt_stored").map((u) => u.data.title)).toEqual(["Birthday Trail"]);
  });

  // Another source's "Friday Drinks" may be the social, a third entry may be anything: an extra event loses nothing.
  it.each<[string, Entry]>([
    ["another source's version of the social", { title: "Friday Drinks", location: "Valhalla Pub", startTime: "18:30" }],
    ["another source's row without a start time", { title: "Happy Hour at Valhalla", location: "Valhalla Pub" }],
    ["another run", { title: "Red Dress Run", hares: "Granny", location: "New Bohemia", startTime: "15:30" }],
  ])("writes over neither event of a day that has a run and a social: %s", async (_label, added) => {
    const run = posted({ title: "Spring Fling", hares: "Noodle", location: "Memorial Park", startTime: "14:00", sourceUrl: STORED });
    const social = posted({ ...happyHour, sourceUrl: "https://calendar/social" });
    stage(run);
    mockEventFindMany.mockImplementation((async () => [storedEvent("evt_stored", run), storedEvent("evt_social", social)]) as never);
    const result = await processRawEvents("src_cal", [posted({ ...added, sourceUrl: ADDED })]);
    expect(result.created).toBe(1);
    expect([...updatesTo("evt_stored"), ...updatesTo("evt_social")]).toEqual([]);
  });

  it("still splits off a run from one that has a note without details beside it", async () => {
    // The note is on the stored event too. It isn't a run, so it doesn't count against the evening trail.
    const note = posted({ title: "Bring a towel", startTime: "19:00", sourceUrl: "https://calendar/note" });
    stage(bikini);
    linkRows({ evt_stored: [bikini, note] });
    const result = await processRawEvents("src_cal", [{ ...bikini }, note, { ...fullMoon }]);
    expect(result.created).toBe(1);
    expect(updatesTo("evt_stored")).toEqual([]);
  });

  it("keeps the stored event for its own entry when both rows changed", async () => {
    stage(wedding, { unchanged: false });
    const result = await processRawEvents("src_cal", [{ ...fullMoon }, { ...wedding, location: "Galveston Beach" }]);
    expect(result.created).toBe(1);
    expect(updatesTo("evt_stored")).toHaveLength(1);
    expect(updatesTo("evt_stored")[0].data.title).toBe("Wedding dress trail");
  });

  it("gives the new entry its own event when the stored event took its title from a placeholder", async () => {
    stage({ ...wedding, title: "C2H3 Trail" });
    const result = await processRawEvents("src_cal", [{ ...wedding, title: "C2H3 Trail" }, { ...fullMoon }]);
    expect(result.created).toBe(1);
    expect(updatesTo("evt_stored")).toEqual([]);
  });

  it("doesn't let a bare entry write over the run it sits beside (#3360)", async () => {
    stage(bikini);
    const result = await processRawEvents("src_cal", [{ ...bikini }, { ...bare }]);
    expect(result.created).toBe(0);
    expect(updatesTo("evt_stored")).toEqual([]);
    // The entry is still linked to the event.
    expect(vi.mocked(prisma.$executeRaw)).toHaveBeenCalled();
  });

  it("doesn't let a bare entry write over the run at the same start time", async () => {
    stage(bikini);
    const result = await processRawEvents("src_cal", [{ ...bikini }, { ...bare, startTime: "13:00" }]);
    expect(result.created).toBe(0);
    expect(updatesTo("evt_stored")).toEqual([]);
  });

  it("doesn't call off the run when only the bare entry beside it is called off", async () => {
    stage(bikini);
    const result = await processRawEvents("src_cal", [{ ...bikini }, { ...bare, title: "C2H3 - CANCELLED", calledOff: true }]);
    expect(updatesTo("evt_stored")).toEqual([]);
    expect(result.calledOffRuns).toBeUndefined();
  });

  it("splits off a second run that arrives with a bare entry", async () => {
    stage(bikini);
    const evening = posted({ title: "Pub crawl", location: "Executive Surf Club", startTime: "19:00", sourceUrl: "https://calendar/evening" });
    const result = await processRawEvents("src_cal", [{ ...bikini }, { ...bare }, evening]);
    expect(result.created).toBe(1);
    expect(updatesTo("evt_stored")).toEqual([]);
  });

  it("updates in place an entry the stored event already holds, when its time changes", async () => {
    stage(wedding);
    mockRawEventSourceUrls([{ sourceId: "src_cal", url: STORED }, { sourceId: "src_cal", url: ADDED }]);
    const result = await processRawEvents("src_cal", [{ ...wedding }, { ...fullMoon, startTime: "20:00" }]);
    expect(result.created).toBe(0);
    expect(updatesTo("evt_stored").map((u) => u.data.startTime)).toEqual(["20:00"]);
  });

  it("splits off an entry whose page only another source put on the stored event", async () => {
    stage(wedding);
    mockRawEventSourceUrls([{ sourceId: "src_cal", url: STORED }, { sourceId: "src_other", url: ADDED }]);
    const result = await processRawEvents("src_cal", [{ ...wedding }, { ...fullMoon }]);
    expect(result.created).toBe(1);
  });

  it("joins the stored event when another source already made it from this run", async () => {
    // The hareline's run #2590; the calendar's party was folded into it earlier.
    const party = posted({ title: "X-mas Party", location: "Gather Houston", startTime: "18:00", sourceUrl: ADDED });
    const run = posted({ title: "GREED - Cocktails!", runNumber: 2590, location: "Cherryhurst Park", startTime: "12:00", sourceUrl: STORED });
    stage(run, { unchanged: false, eventUrl: "https://hareline" });
    vi.mocked(prisma.rawEvent.findMany).mockResolvedValue([
      { id: "raw_party", fingerprint: `fp_${ADDED}_${party.title}`, processed: true, eventId: "evt_stored" },
    ] as never);
    const result = await processRawEvents("src_cal", [party, { ...run, location: "29.736049, -95.396896" }]);
    expect(result.created).toBe(0);
    expect(updatesTo("evt_stored")).toHaveLength(1);
  });

  it("ignores another kennel's entry at the stored event's page", async () => {
    stage(bikini, { unchanged: false, eventUrl: "https://calendar/brass-monkey" });
    const other = posted({ kennelTags: ["bmh3-tx"], title: "Brass Monkey #440", runNumber: 440, startTime: "16:00", sourceUrl: "https://calendar/brass-monkey" });
    mockResolve.mockImplementation((async (tag: string) => ({ kennelId: tag === "c2h3" ? "kennel_1" : "kennel_2", matched: true })) as never);
    await processRawEvents("src_cal", [{ ...bikini, hares: "Captain Stinky" }, other]);
    expect(updatesTo("evt_stored").map((u) => u.data.title)).toEqual(["Bikini Trail"]);
  });

  it("lets the run take over the event a bare entry made", async () => {
    stage({ ...bare, sourceUrl: STORED });
    const result = await processRawEvents("src_cal", [{ ...bare, sourceUrl: STORED }, { ...bikini, sourceUrl: ADDED }]);
    expect(result.created).toBe(0);
    expect(updatesTo("evt_stored").map((u) => u.data.title)).toEqual(["Bikini Trail"]);
  });

  it("keeps one event when a bare entry and the run both changed", async () => {
    stage(bikini, { unchanged: false });
    const result = await processRawEvents("src_cal", [{ ...bare }, { ...bikini, hares: "Captain Stinky" }]);
    expect(result.created).toBe(0);
    expect(updatesTo("evt_stored").map((u) => u.data.title)).toEqual(["Bikini Trail"]);
  });

  it.each<[string, Entry, Entry]>([
    ["the same run number at a corrected time",
      { title: "SLOSH #111", runNumber: 111, location: "Canyon Rim Park", startTime: "10:00" },
      { title: "SLOSH #111 - Sagittarius Trail", runNumber: 111, location: "Salt Lake City", startTime: "11:00" }],
    ["the same start time",
      { title: "Ghostbusters", hares: "Noodle", location: "Ziggy's Lounge", startTime: "19:00" },
      { title: "Ghostbusters Full Moon", location: "5528 N Springboro Pike", startTime: "19:00" }],
    ["the same name at a corrected time",
      { title: "C2H3 Pride Run", location: "Woodlawn Dr", startTime: "16:30" },
      { title: "Pride Run", location: "Woodlawn Park", startTime: "17:00" }],
    ["an untitled run re-posted at a corrected time",
      { title: "C2H3 Trail", location: "Cole Park", startTime: "14:00" },
      { title: "C2H3", location: "Cole Park Pier", hares: "Noodle", startTime: "15:00" }],
    ["the same venue at a corrected time, renamed",
      { title: "Birthday trail", location: "Doc's Seafood, 13309 S Padre Island Dr", startTime: "14:00" },
      { title: "Noodle turns 40", location: "Doc's Seafood", startTime: "15:00" }],
    ["the same hares at a corrected time, renamed",
      { title: "Birthday trail", hares: "Noodle", startTime: "14:00" },
      { title: "Noodle turns 40", hares: "Noodle", location: "Doc's Seafood", startTime: "15:00" }],
    ["an all-day note about the run",
      { title: "RDR Pub Crawl", runNumber: 1754, location: "New Bohemia", startTime: "19:00" },
      { title: "Red dress run", hares: "Granny" }],
    ["an all-day entry at the same venue",
      { title: "Pub crawl", location: "LynLake Brewery, 2934 Lyndale Ave", startTime: "19:00" },
      { title: "5th Anal Pink Dress Run", location: "LynLake Brewery" }],
  ])("keeps one event for the same run listed twice: %s", async (_label, stored, added) => {
    const rows = [posted({ ...stored, sourceUrl: STORED }), posted({ ...added, sourceUrl: ADDED })];
    stage(rows[0]);
    const result = await processRawEvents("src_cal", rows);
    expect(result.created).toBe(0);
    expect(updatesTo("evt_stored")).toHaveLength(1);
  });

  it.each<[string, RawEventData[]]>([
    ["the old entry is gone", [fullMoon]],
    ["the old entry moved to another day", [{ ...wedding, date: "2026-10-03" }, fullMoon]],
    ["both entries share one page", [wedding, { ...fullMoon, sourceUrl: STORED }]],
    ["the new entry's page lists other runs", [wedding, fullMoon, { ...fullMoon, date: "2026-10-10" }]],
  ])("updates the stored event in place when %s", async (_label, batch) => {
    stage(wedding);
    await processRawEvents("src_cal", structuredClone(batch));
    expect(updatesTo("evt_stored").map((u) => u.data.title)).toContain("Full moon");
  });
});

describe("hasConflictingRunNumber (#2656)", () => {
  it("conflicts only when both run numbers are present and differ", () => {
    expect(hasConflictingRunNumber({ runNumber: 39 }, { runNumber: 40 })).toBe(true);
    expect(hasConflictingRunNumber({ runNumber: 39 }, { runNumber: 39 })).toBe(false);
    expect(hasConflictingRunNumber({ runNumber: null }, { runNumber: 40 })).toBe(false);
    expect(hasConflictingRunNumber({ runNumber: 39 }, { runNumber: undefined })).toBe(false);
    expect(hasConflictingRunNumber({ runNumber: 39 }, {})).toBe(false);
  });
});


// ── Onboarding backfill: matcher paths in both modes, archive cutoff (design 6.5, 9.1) ──

const SAT = "2026-02-14";
const satNoon = new Date(Date.UTC(2026, 1, 14, 12));
const sunNoon = new Date(Date.UTC(2026, 1, 15, 12));
const archiveSource = { trustLevel: 5, type: "GOOGLE_SHEETS", archiveOnly: true, enabled: false, kennels: [{ kennelId: "kennel_1", kennel: SEATTLE_KENNEL }] };
const liveSource = { trustLevel: 5, type: "GOOGLE_SHEETS", archiveOnly: false, enabled: true, kennels: [{ kennelId: "kennel_1", kennel: SEATTLE_KENNEL }] };

type PoolRow = Record<string, unknown> & { id: string };
function poolRow(id: string, overrides: Record<string, unknown> = {}): PoolRow {
  return { id, kennelId: "kennel_1", trustLevel: 5, runNumber: null, title: null, haresText: null, startTime: null, sourceUrl: null, eventLabel: null, status: "CONFIRMED", isCanonical: true, parentEventId: null, isSeriesParent: false, adminCancelledAt: null, createdAt: new Date("2026-01-01"), ...overrides };
}

interface MatchScenario {
  path: MatchPath | "duplicate-fingerprint";
  /** The existing row the incoming row lands on in ordinary mode. */
  target: string;
  pool?: PoolRow[];
  rows: Array<Partial<import("@/adapters/types").RawEventData>>;
  setup?: () => void;
}

const MATCH_SCENARIOS: MatchScenario[] = [
  {
    path: "same-day",
    target: "evt_sole",
    pool: [poolRow("evt_sole", { runNumber: 41, sourceUrl: "https://other" })],
    rows: [{ runNumber: undefined, sourceUrl: "https://sheet" }],
  },
  {
    path: "same-day-url",
    target: "evt_url",
    pool: [poolRow("evt_url", { sourceUrl: "https://sheet/1" }), poolRow("evt_other", { sourceUrl: "https://sheet/2" })],
    rows: [{ sourceUrl: "https://sheet/1" }],
  },
  {
    path: "same-day-run",
    target: "evt_run",
    pool: [poolRow("evt_run", { runNumber: 2100, sourceUrl: "https://a" }), poolRow("evt_other", { runNumber: 2099, sourceUrl: "https://b" })],
    rows: [{ runNumber: 2100, sourceUrl: "https://c" }],
  },
  {
    path: "same-day-time",
    target: "evt_time",
    pool: [poolRow("evt_time", { startTime: "14:00", sourceUrl: "https://a" }), poolRow("evt_other", { startTime: "19:00", sourceUrl: "https://b" })],
    rows: [{ runNumber: undefined, startTime: "14:00", sourceUrl: "https://c" }],
  },
  {
    path: "same-day-title",
    target: "evt_title",
    pool: [poolRow("evt_title", { title: "Valentine's Day Trail", sourceUrl: "https://a" }), poolRow("evt_other", { title: "Other", sourceUrl: "https://b" })],
    rows: [{ runNumber: undefined, startTime: undefined, sourceUrl: "https://c" }],
  },
  {
    path: "theme",
    target: "evt_run",
    pool: [
      poolRow("evt_run", { runNumber: 1025, title: "Hashmas", sourceUrl: "https://sheet" }),
      poolRow("evt_stub", { title: "Seattle H3 Trail", sourceUrl: "https://cal/stub" }),
    ],
    rows: [{ kennelTags: ["sh3-wa"], runNumber: undefined, title: "SH3 Hashmas", hares: undefined, location: undefined, startTime: undefined, sourceUrl: "https://cal/hashmas" }],
  },
  {
    path: "placeholder",
    target: "evt_stub",
    pool: [
      poolRow("evt_stub", { title: "Seattle H3 Trail", sourceUrl: "https://cal/stub" }),
      poolRow("evt_special", { title: "SH3 Red Dress Run", sourceUrl: "https://cal/special" }),
    ],
    rows: [{ kennelTags: ["sh3-wa"], runNumber: 1028, title: "Erections", hares: "HFU", sourceUrl: "https://sheet", startTime: undefined }],
  },
  {
    path: "fuzzy-window",
    target: "evt_sun",
    pool: [poolRow("evt_sun", { date: sunNoon, title: "Valentine's Day Trail", runNumber: 2100, startTime: "14:00", sourceUrl: "https://other" })],
    rows: [{}],
    setup: () => vi.stubEnv("MERGE_FUZZY_DEDUP", "true"),
  },
  {
    path: "date-correction",
    target: "evt_moved",
    pool: [],
    rows: [{ runNumber: 2100, sourceUrl: "https://sheet/run-2100" }],
    setup: () => {
      vi.mocked(prisma.event.findFirst).mockResolvedValue(
        poolRow("evt_moved", { date: sunNoon, runNumber: 2100, sourceUrl: "https://sheet/run-2100" }) as never,
      );
    },
  },
  {
    // Two rows of one batch on one date with the same run number: the second
    // lands on the event the first just created.
    path: "same-day",
    target: "evt_new",
    pool: [],
    rows: [{ runNumber: 2100 }, { runNumber: 2100, sourceUrl: "https://hashnyc.com/2" }],
    setup: () => mockFingerprint.mockImplementation((e) => `fp_${e.sourceUrl}`),
  },
  {
    path: "duplicate-fingerprint",
    target: "evt_dup",
    pool: [],
    rows: [{}],
    setup: () => mockRawEventFind.mockResolvedValueOnce({ id: "raw_dup", processed: true, eventId: "evt_dup" }),
  },
];

function stageScenario(sc: MatchScenario, source: typeof archiveSource): void {
  mockSourceFind.mockResolvedValue(source as never);
  // A fresh copy per test: the merge patches its per-batch pool in place.
  if (sc.pool) mockEventFindMany.mockResolvedValueOnce(sc.pool.map((r) => ({ ...r })) as never);
  mockEventCreate.mockResolvedValue(eventRow("evt_new", { date: satNoon, runNumber: 2100, sourceUrl: "https://hashnyc.com", startTime: "14:00", trustLevel: 5, isCanonical: true }));
  mockEventUpdate.mockImplementation((async (args: { where: { id: string } }) => eventRow(args.where.id)) as never);
  sc.setup?.();
}

function scenarioRows(sc: MatchScenario) {
  return sc.rows.map((r) => buildRawEvent({ date: SAT, ...r }));
}

describe("onboarding backfill: every match path", () => {
  afterEach(() => vi.unstubAllEnvs());

  describe.each(MATCH_SCENARIOS.map((sc, i) => [`${sc.path} #${i}`, sc] as const))("%s", (_label, sc) => {
    it("ordinary mode lands the row on the existing event", async () => {
      stageScenario(sc, liveSource);
      const result = await processRawEvents("src_live", scenarioRows(sc));
      if (sc.path === "duplicate-fingerprint") {
        expect(result.skipped).toBe(1);
        expect(mockRawEventCreate).not.toHaveBeenCalled();
        return;
      }
      const lastRowCreates = sc.rows.length > 1 ? 1 : 0; // the batch-duplicate case creates its first row
      expect(mockEventCreate).toHaveBeenCalledTimes(lastRowCreates);
      expect(mockEventUpdate.mock.calls.some(
        (c: unknown[]) => (c[0] as { where: { id: string } }).where.id === sc.target,
      )).toBe(true);
    });

    it("backfill mode throws CreateOnlyViolation before writing that row", async () => {
      stageScenario(sc, archiveSource);
      const writesBefore = sc.rows.length - 1; // rows before the matching one are created
      const err = await processRawEvents("src_archive", scenarioRows(sc), { backfill: {} }).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(CreateOnlyViolation);
      expect((err as CreateOnlyViolation).path).toBe(sc.path);
      expect((err as CreateOnlyViolation).index).toBe(sc.rows.length - 1);
      expect(mockEventCreate).toHaveBeenCalledTimes(writesBefore);
      expect(mockEventUpdate).not.toHaveBeenCalled();
      expect(mockRawEventCreate).not.toHaveBeenCalled();
    });

    it("simulation reports the same path and writes nothing", async () => {
      stageScenario(sc, archiveSource);
      const sim = await simulateBackfillMerge("src_archive", scenarioRows(sc));
      expect(sim.rows.at(-1)).toMatchObject({ outcome: "MATCH", path: sc.path });
      expect(mockEventCreate).not.toHaveBeenCalled();
      expect(mockEventUpdate).not.toHaveBeenCalled();
      expect(mockRawEventCreate).not.toHaveBeenCalled();
    });
  });
});

describe("onboarding backfill mode: creates", () => {
  beforeEach(() => {
    mockSourceFind.mockResolvedValue(archiveSource as never);
    mockEventCreate.mockImplementation((async (args: { data: { runNumber?: number } }) =>
      eventRow(`evt_${args.data.runNumber}`, { date: satNoon, runNumber: args.data.runNumber, trustLevel: 5, isCanonical: true, createdAt: new Date() })) as never);
  });

  it("writes RawEvent, Event and primary kennel link in one nested create", async () => {
    const row = buildRawEvent({ date: SAT, runNumber: 7 });
    const result = await processRawEvents("src_archive", [row], { backfill: { scheduleOnly: new Map([[row, true]]) } });
    expect(result.created).toBe(1);
    expect(mockRawEventCreate).not.toHaveBeenCalled();
    const data = (mockEventCreate.mock.calls[0][0] as { data: Record<string, unknown> }).data;
    expect(data.isScheduleOnly).toBe(true);
    expect(data.eventKennels).toEqual({ create: { kennelId: "kennel_1", isPrimary: true } });
    expect(data.rawEvents).toMatchObject({
      create: { sourceId: "src_archive", fingerprint: DEFAULT_MOCK_FINGERPRINT, processed: true, rawData: expect.objectContaining({ runNumber: 7 }) },
    });
    // No post-loop flush is needed: the RawEvent is born processed and linked.
    expect(vi.mocked(prisma.$executeRaw)).not.toHaveBeenCalled();
  });

  it("stores the row as sanitized, before the kennel-title rewrite", async () => {
    const row = buildRawEvent({ date: SAT, title: undefined, hares: "A &amp; B", runNumber: 8 });
    await processRawEvents("src_archive", [row], { backfill: {} });
    const raw = (mockEventCreate.mock.calls[0][0] as { data: { rawEvents: { create: { rawData: Record<string, unknown> } } } }).data.rawEvents.create.rawData;
    expect(raw.hares).toBe("A & B");
    expect(raw.title).toBeUndefined();
  });

  it("creates same-date rows with different run numbers as separate events", async () => {
    mockFingerprint.mockImplementation((e) => `fp_${e.runNumber}`);
    const result = await processRawEvents("src_archive", [
      buildRawEvent({ date: SAT, runNumber: 2059 }),
      buildRawEvent({ date: SAT, runNumber: 2060 }),
    ], { backfill: {} });
    expect(result.created).toBe(2);
    expect(mockEventUpdate).not.toHaveBeenCalled();
  });

  it("refuses a source that isn't a disabled archive source", async () => {
    mockSourceFind.mockResolvedValue(liveSource as never);
    await expect(processRawEvents("src_live", [buildRawEvent()], { backfill: {} })).rejects.toThrow(/archive source/);
    mockSourceFind.mockResolvedValue({ ...archiveSource, enabled: true } as never);
    await expect(processRawEvents("src_x", [buildRawEvent()], { backfill: {} })).rejects.toThrow(/archive source/);
    expect(mockEventCreate).not.toHaveBeenCalled();
  });

  it.each([
    ["series", { seriesId: "s1" }],
    ["series", { seriesParent: true }],
    ["multi-kennel", { kennelTags: ["a", "b"] }],
    ["external-links", { externalLinks: [{ url: "https://x", label: "x" }] }],
  ] satisfies Array<[string, Partial<import("@/adapters/types").RawEventData>]>)("rejects a %s row before writing any row of the batch", async (reason, overrides) => {
    const err = await processRawEvents("src_archive", [
      buildRawEvent({ date: SAT, runNumber: 1 }),
      buildRawEvent({ date: SAT, runNumber: 2, ...overrides }),
    ], { backfill: {} }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BackfillRowRejected);
    expect(err).toMatchObject({ index: 1, reason });
    expect(mockEventCreate).not.toHaveBeenCalled();
  });

  it("rejects unresolved and unlinked kennels", async () => {
    mockResolve.mockResolvedValueOnce({ kennelId: null, matched: false } as never);
    await expect(processRawEvents("src_archive", [buildRawEvent()], { backfill: {} })).rejects.toMatchObject({ reason: "unresolved-kennel" });
    mockResolve.mockResolvedValueOnce({ kennelId: "kennel_2", matched: true });
    await expect(processRawEvents("src_archive", [buildRawEvent()], { backfill: {} })).rejects.toMatchObject({ reason: "unlinked-kennel" });
  });

  it("skips the same-title cluster linker", async () => {
    await processRawEvents("src_archive", [buildRawEvent({ date: SAT })], { backfill: {} });
    // The linker's first read is an event.findMany with a `date: { gte }` window
    // over the source's kennels; backfill mode never issues it.
    const linkerCalls = mockEventFindMany.mock.calls.filter(
      ([args]) => (args as { where?: { date?: { gte?: unknown } } })?.where?.date?.gte !== undefined,
    );
    expect(linkerCalls).toHaveLength(0);
  });

  it("simulation predicts CREATE for distinct runs and flags a canonical demotion", async () => {
    mockFingerprint.mockImplementation((e) => `fp_${e.runNumber}_${e.title}`);
    const ok = await simulateBackfillMerge("src_archive", [
      buildRawEvent({ date: SAT, runNumber: 1 }),
      buildRawEvent({ date: SAT, runNumber: 2 }),
    ]);
    expect(ok.rows.map((r) => r.outcome)).toEqual(["CREATE", "CREATE"]);
    expect(ok.canonicalChangeSlots).toEqual([]);
    expect(mockEventCreate).not.toHaveBeenCalled();
  });

  it("prepareRowForMerge normalises a copy the way the merge stores it", () => {
    const row = buildRawEvent({ title: "Run Hared by Alice", hares: undefined });
    const { event, fingerprint } = prepareRowForMerge(row);
    expect(event.hares).toBe("Alice");
    expect(event.title).toBe("Run");
    expect(row.title).toBe("Run Hared by Alice"); // the input is untouched
    expect(fingerprint).toBe(DEFAULT_MOCK_FINGERPRINT);
  });
});

describe("archive cutoff and correction skip (every source)", () => {
  const cutoff = new Date(Date.UTC(2026, 1, 10, 12)); // rows before 2026-02-10 are the archive's
  afterEach(() => vi.mocked(prisma.kennel.findMany).mockResolvedValue([] as never));

  beforeEach(() => {
    mockSourceFind.mockResolvedValue(liveSource as never);
    vi.mocked(prisma.kennel.findMany).mockResolvedValue([{ id: "kennel_1", archiveCutoffDate: cutoff }] as never);
    mockEventCreate.mockResolvedValue(eventRow("evt_new"));
  });

  it("drops a live row dated before the kennel's cutoff before storing anything", async () => {
    const result = await processRawEvents("src_live", [buildRawEvent({ date: "2026-02-01" })]);
    expect(result.archiveCutoffDropped).toBe(1);
    expect(result.archiveDropsByKennel).toEqual({ kennel_1: { cutoff: 1, correction: 0 } });
    expect(mockRawEventCreate).not.toHaveBeenCalled();
    expect(mockEventCreate).not.toHaveBeenCalled();
  });

  it("drops it even when its fingerprint already exists (no refresh of the old event)", async () => {
    mockRawEventFind.mockResolvedValueOnce({ id: "raw_old", processed: true, eventId: "evt_old" });
    const result = await processRawEvents("src_live", [buildRawEvent({ date: "2026-02-01" })]);
    expect(result.archiveCutoffDropped).toBe(1);
    expect(result.skipped).toBe(0);
    expect(vi.mocked(prisma.event.findUnique)).not.toHaveBeenCalled();
  });

  it("keeps rows on or after the cutoff", async () => {
    const result = await processRawEvents("src_live", [buildRawEvent({ date: "2026-02-10" })]);
    expect(result.archiveCutoffDropped).toBe(0);
    expect(result.created).toBe(1);
  });

  it("keeps the kennel's own archive source's rows (backfill mode)", async () => {
    mockSourceFind.mockResolvedValue(archiveSource as never);
    const result = await processRawEvents("src_archive", [buildRawEvent({ date: "2026-02-01" })], { backfill: {} });
    expect(result.created).toBe(1);
  });

  it("leaves kennels without a cutoff alone", async () => {
    vi.mocked(prisma.kennel.findMany).mockResolvedValue([{ id: "kennel_9", archiveCutoffDate: cutoff }] as never);
    const result = await processRawEvents("src_live", [buildRawEvent({ date: "2026-02-01" })]);
    expect(result.archiveCutoffDropped).toBe(0);
    expect(result.created).toBe(1);
  });

  it("doesn't add a kennel as a co-host on a date before its cutoff", async () => {
    vi.mocked(prisma.kennel.findMany).mockResolvedValue([{ id: "kennel_2", archiveCutoffDate: cutoff }] as never);
    mockResolve.mockImplementation((async (tag: string) =>
      tag === "COHOST" ? { kennelId: "kennel_2", matched: true } : { kennelId: "kennel_1", matched: true }) as never);
    await processRawEvents("src_live", [buildRawEvent({ date: "2026-02-01", kennelTags: ["NYCH3", "COHOST"] })]);
    expect(vi.mocked(prisma.eventKennel.upsert)).not.toHaveBeenCalled();
    await processRawEvents("src_live", [buildRawEvent({ date: "2026-02-12", kennelTags: ["NYCH3", "COHOST"] })]);
    expect(vi.mocked(prisma.eventKennel.upsert)).toHaveBeenCalledTimes(1);
  });

  it("skips a live row carrying an archive-only event's run number within 30 days", async () => {
    vi.mocked(prisma.kennel.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([{ kennelId: "kennel_1", date: satNoon, runNumber: 2100 }] as never);
    const result = await processRawEvents("src_live", [buildRawEvent({ date: "2026-03-01", runNumber: 2100 })]);
    expect(result.archiveCorrectionSkipped).toBe(1);
    expect(mockRawEventCreate).not.toHaveBeenCalled();
  });

  it("processes a live row whose run number matches an archive event more than 30 days away", async () => {
    vi.mocked(prisma.kennel.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([{ kennelId: "kennel_1", date: satNoon, runNumber: 2100 }] as never);
    const result = await processRawEvents("src_live", [buildRawEvent({ date: "2026-04-01", runNumber: 2100 })]);
    expect(result.archiveCorrectionSkipped).toBe(0);
    expect(result.created).toBe(1);
  });

  it("the date-correction query never moves an archive-only event", async () => {
    vi.mocked(prisma.kennel.findMany).mockResolvedValue([] as never);
    await processRawEvents("src_live", [buildRawEvent({ date: SAT, runNumber: 2100 })]);
    const where = (vi.mocked(prisma.event.findFirst).mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(where.NOT).toEqual({
      AND: [{ rawEvents: { some: {} } }, { rawEvents: { every: { source: { archiveOnly: true } } } }],
    });
  });
});

describe("onboarding backfill mode: review fixes", () => {
  beforeEach(() => {
    mockSourceFind.mockResolvedValue(archiveSource as never);
    vi.mocked(prisma.kennel.findMany).mockResolvedValue([] as never);
  });

  it("date correction matches in backfill mode even when the candidate out-trusts the archive", async () => {
    mockSourceFind.mockResolvedValue({ ...archiveSource, trustLevel: 3 } as never);
    vi.mocked(prisma.event.findFirst).mockResolvedValue(
      poolRow("evt_live", { date: sunNoon, runNumber: 2100, trustLevel: 8, sourceUrl: "https://sheet/x" }) as never,
    );
    const err = await processRawEvents("src_archive", [buildRawEvent({ date: SAT, runNumber: 2100, sourceUrl: "https://sheet/x" })], { backfill: {} }).catch((e: unknown) => e);
    expect(err).toMatchObject({ path: "date-correction" });
    // ...and the query looks at cancelled and archive-backed candidates too.
    const where = (vi.mocked(prisma.event.findFirst).mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(where).not.toHaveProperty("status");
    expect(where).not.toHaveProperty("NOT");
  });

  it("rejects a row dated on or after its kennel's archive cutoff", async () => {
    vi.mocked(prisma.kennel.findMany).mockResolvedValue([{ id: "kennel_1", archiveCutoffDate: satNoon }] as never);
    await expect(processRawEvents("src_archive", [buildRawEvent({ date: SAT })], { backfill: {} }))
      .rejects.toMatchObject({ reason: "after-cutoff" });
    expect(mockEventCreate).not.toHaveBeenCalled();
  });

  it("rejects an unparseable date before writing, and simulation reports it", async () => {
    await expect(processRawEvents("src_archive", [buildRawEvent({ date: "2014-13-45" })], { backfill: {} }))
      .rejects.toMatchObject({ reason: "bad-date" });
    const sim = await simulateBackfillMerge("src_archive", [buildRawEvent({ date: "not-a-date" })]);
    expect(sim.rows).toEqual([{ index: 0, outcome: "REJECTED", reason: "bad-date" }]);
  });

  it("simulation predicts a canonical change over the create's whole slot, existing rows included", async () => {
    // Two existing runs the incoming row matches on no tier; one of them is
    // (wrongly) non-canonical, so the apply's recompute over the slot would promote it.
    mockEventFindMany.mockResolvedValueOnce([
      poolRow("evt_9", { runNumber: 9, sourceUrl: "https://a" }),
      poolRow("evt_10", { runNumber: 10, sourceUrl: "https://b", isCanonical: false }),
    ] as never);
    const sim = await simulateBackfillMerge("src_archive", [buildRawEvent({ date: SAT, runNumber: 2100, sourceUrl: "https://mine" })]);
    expect(sim.rows[0]).toMatchObject({ outcome: "CREATE" });
    expect(sim.canonicalChangeSlots).toEqual([`kennel_1:${SAT}`]);
  });

  it("the correction skip keys on the sub-run label too (#1848)", async () => {
    mockSourceFind.mockResolvedValue(liveSource as never);
    vi.mocked(prisma.kennel.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.$queryRaw).mockResolvedValueOnce([{ kennelId: "kennel_1", date: satNoon, runNumber: 1999, eventLabel: "a" }] as never);
    mockEventCreate.mockResolvedValue(eventRow("evt_new"));
    const result = await processRawEvents("src_live", [buildRawEvent({ date: "2026-02-20", runNumber: 1999, eventLabel: "b" })]);
    expect(result.archiveCorrectionSkipped).toBe(0);
    expect(result.created).toBe(1);
  });
});

describe("simulation matches apply on the run's own earlier rows", () => {
  beforeEach(() => {
    mockSourceFind.mockResolvedValue(archiveSource as never);
    vi.mocked(prisma.kennel.findMany).mockResolvedValue([] as never);
  });

  it("predicts the date-correction match onto an earlier simulated row (Codex review on #3040)", async () => {
    mockFingerprint.mockImplementation((e) => `fp_${e.date}`);
    const sim = await simulateBackfillMerge("src_archive", [
      buildRawEvent({ date: "2026-02-07", runNumber: 2100, sourceUrl: "https://sheet/x" }),
      buildRawEvent({ date: SAT, runNumber: 2100, sourceUrl: "https://sheet/x" }),
    ]);
    expect(sim.rows.map((r) => r.outcome === "MATCH" ? r.path : r.outcome)).toEqual(["CREATE", "date-correction"]);
  });
});

describe("a source that goes back to an earlier version of a row", () => {
  // Fort Worth's 24 April entry: "Ft Worth Hash", then "… ZEROS event", then "Ft Worth Hash" again (#3797).
  const DAY = "2099-04-24";
  const a = buildRawEvent({ date: DAY, title: "Ft Worth Hash", runNumber: undefined, hares: undefined, sourceUrl: "https://dfw.example/1" });
  const b: RawEventData = { ...a, title: "ZEROS event" };
  const showsB = {
    id: "evt_1", kennelId: "kennel_1", date: new Date(`${DAY}T12:00:00Z`), trustLevel: 5, status: "CONFIRMED", isCanonical: true,
    title: "ZEROS event", description: a.description, locationName: a.location, startTime: a.startTime, sourceUrl: a.sourceUrl,
  };
  type StoredRow = { fingerprint: string; rawData: RawEventData };

  /** The batch lists `row` (stored as `fp_a`); the event has `rows` from this source and `others` from other ones. */
  function given(over: Record<string, unknown>, rows: StoredRow[], others: RawEventData[] = []) {
    const event = { ...showsB, ...over };
    mockFingerprint.mockImplementation((row) => rows.find((r) => r.rawData === row)?.fingerprint ?? "fp_a");
    vi.mocked(prisma.rawEvent.findMany).mockImplementation((({ where }: { where: { eventId?: string; fingerprint?: { in: string[] } } }) => Promise.resolve(
      where.eventId ? others.map((rawData) => ({ rawData })) : rows
        .filter(({ fingerprint }) => where.fingerprint?.in.includes(fingerprint))
        .map(({ fingerprint }) => ({ id: `raw_${fingerprint}`, fingerprint, processed: true, eventId: "evt_1" })),
    )) as never);
    mockEventFindMany.mockImplementation((({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve(where.rawEvents ? [{ ...event, rawEvents: rows }] : [event])) as never);
    vi.mocked(prisma.event.findUnique).mockResolvedValue(event as never);
    mockEventUpdate.mockResolvedValue(eventRow("evt_1"));
  }
  const versions = (rowA: RawEventData, rowB: RawEventData) => [{ fingerprint: "fp_a", rawData: rowA }, { fingerprint: "fp_b", rawData: rowB }];
  const titleWrites = () => mockEventUpdate.mock.calls.map(([call]) => (call.data as Record<string, unknown>).title).filter((t) => t !== undefined);

  it("shows the version the source lists again, without a second RawEvent", async () => {
    given({}, versions(a, b));
    const result = await processRawEvents("src_1", [a]);
    expect(result).toMatchObject({ updated: 1, created: 0, skipped: 0 });
    expect(titleWrites()).toEqual(["Ft Worth Hash"]);
    expect(mockRawEventCreate).not.toHaveBeenCalled();
  });

  it("writes nothing once the event shows it", async () => {
    given({ title: "Ft Worth Hash" }, versions(a, b));
    expect(await processRawEvents("src_1", [a])).toMatchObject({ updated: 0, skipped: 1 });
    expect(titleWrites()).toEqual([]);
  });

  it("clears a value the row now says is empty, but not one it leaves out", async () => {
    const cleared: RawEventData = { ...a, title: "ZEROS event", cost: null as never, onAfter: undefined };
    given({ cost: "$5", onAfter: "The pub" }, versions(cleared, { ...b, cost: "$5", onAfter: "The pub" }));
    await processRawEvents("src_1", [cleared]);
    expect(mockEventUpdate.mock.calls.some(([call]) => (call.data as Record<string, unknown>).cost === null)).toBe(true);

    const silent = { ...a, title: "ZEROS event" };
    given({ onAfter: "The pub" }, versions(silent, { ...b, onAfter: "The pub" }));
    expect(await processRawEvents("src_1", [silent])).toMatchObject({ updated: 0, skipped: 1 });
  });

  it.each<[string, () => void, RawEventData[]?]>([
    ["another source gives the value the event shows", () => given({}, versions(a, b), [{ ...b, sourceUrl: "https://other.example" }])],
    ["no version of the row gave it", () => given({ title: "Set by hand" }, versions(a, b))],
    ["the other version is another page's", () => given({}, versions(a, { ...b, sourceUrl: "https://dfw.example/2" }))],
    ["the source still lists both versions", () => given({}, versions(a, b)), [a, b]],
    ["the row's title is only a default one", () => given({}, versions({ ...a, title: undefined }, b)), [{ ...a, title: undefined }]],
    ["the row says the run is off", () => given({}, versions(a, b)), [{ ...a, calledOff: true }]],
  ])("leaves the event alone when %s", async (_, setUp, batch = [a]) => {
    setUp();
    await processRawEvents("src_1", batch);
    expect(titleWrites()).toEqual([]);
  });

  it("puts a run back on its upcoming date when its other date has passed", async () => {
    const lastWeek = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
    given({ date: new Date(`${lastWeek}T12:00:00Z`), title: a.title }, versions(a, { ...a, date: lastWeek }));
    mockEventCreate.mockResolvedValue(eventRow("evt_2", { kennelId: "kennel_1" }));
    const result = await processRawEvents("src_1", [a]);
    expect(result.skipped).toBe(0);
    expect(result.created + result.updated).toBe(1);
  });

  it("asks only for recent events this source may write to, and once per batch", async () => {
    given({}, versions(a, b));
    await processRawEvents("src_1", [a, buildRawEvent({ date: "2099-05-01" })]);
    const asked = mockEventFindMany.mock.calls.filter(([args]) => args?.where?.rawEvents);
    expect(asked).toHaveLength(1);
    expect(asked[0][0]?.where).toMatchObject({
      date: { gte: expect.any(Date) }, isManualEntry: false, adminCancelledAt: null, trustLevel: { lte: 5 },
    });
  });

  it("asks nothing for a past row", async () => {
    given({}, versions(a, b));
    await processRawEvents("src_1", [{ ...a, date: "2026-02-14" }]);
    expect(mockEventFindMany.mock.calls.some(([args]) => args?.where?.rawEvents)).toBe(false);
  });
});

describe("a title the source has moved to another run (#4227)", () => {
  const TITLE = "Family Run - Easter Mondy";
  const SHEET = "https://sheet.example/pub";
  const row = (runNumber: number | undefined, date: string, title?: string, over: Partial<RawEventData> = {}) =>
    buildRawEvent({ runNumber, date, title, sourceUrl: SHEET, ...over });
  const emptied = () => row(2957, "2099-03-15");
  const named = () => row(2959, "2099-03-29", TITLE);
  type Stored = { sourceId: string; rawData: RawEventData };
  const fromSheet: Stored = { sourceId: "src_sheet", rawData: row(2957, "2099-03-15", TITLE) };
  const fromCalendar: Stored = { ...fromSheet, sourceId: "src_gcal" };

  /**
   * Run 2957 is stored with the title, and `stored` are its RawEvents. With `unchanged`, the row
   * `listed` (its fingerprint, the emptied one by default) is stored too, so merge would skip it.
   */
  function given({ event = {}, stored = [fromSheet], unchanged = false, listed = "2099-03-15|" }: {
    event?: Record<string, unknown>; stored?: Stored[]; unchanged?: boolean; listed?: string;
  } = {}) {
    linkKennel1({ shortName: "Kowloon H3", fullName: "Kowloon Hash House Harriers" }, { type: "GOOGLE_SHEETS" });
    const shown = {
      id: "evt_2957", kennelId: "kennel_1", date: new Date("2099-03-15T12:00:00Z"), trustLevel: 5, status: "CONFIRMED",
      isCanonical: true, title: TITLE, runNumber: 2957, sourceUrl: SHEET, ...event,
    };
    mockFingerprint.mockImplementation((r) => `${r.date}|${r.title ?? ""}`);
    const listedRaw = { id: "raw_1", fingerprint: listed, processed: true, eventId: "evt_2957" };
    vi.mocked(prisma.rawEvent.findMany).mockImplementation((({ where }: { where: { eventId?: string } }) => {
      if (where.eventId) return Promise.resolve(where.eventId === "evt_2957" ? stored : []);
      return Promise.resolve(unchanged ? [listedRaw] : []);
    }) as never);
    const own = [...stored, { sourceId: "src_sheet", rawData: emptied() }]
      .map(({ rawData }) => ({ rawData, fingerprint: `${rawData.date}|${rawData.title ?? ""}` }));
    mockEventFindMany.mockImplementation((({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve(where.rawEvents ? [{ ...shown, rawEvents: own }] : [shown])) as never);
    vi.mocked(prisma.event.findUnique).mockResolvedValue(shown as never);
    mockRawEventCreate.mockResolvedValue({ id: "raw_new" } as RawEventCreateReturn);
    mockEventCreate.mockResolvedValue(eventRow("evt_new", { kennelId: "kennel_1" }));
    mockEventUpdate.mockResolvedValue(eventRow("evt_2957", shown));
    vi.mocked(prisma.event.updateMany).mockResolvedValue({ count: 1 });
  }
  const writesTo2957 = () => [...mockEventUpdate.mock.calls, ...vi.mocked(prisma.event.updateMany).mock.calls]
    .filter(([call]) => call.where?.id === "evt_2957")
    .map(([call]) => call.data as Record<string, unknown>);
  const titleOf2957 = () => writesTo2957()
    .map((data) => data.title)
    .filter((title) => title !== undefined);

  it.each([
    ["in the scrape that moves it", false, [emptied(), named()]],
    ["whatever the order of the rows", false, [named(), emptied()]],
    ["when the row was emptied in an earlier scrape", true, [emptied(), named()]],
  ])("goes back to the default %s", async (_, unchanged, batch) => {
    given({ unchanged });
    await processRawEvents("src_sheet", batch);
    expect(titleOf2957()).toEqual(["Kowloon H3 Trail #2957"]);
  });

  it("names the stored run number when the row leaves it out", async () => {
    given();
    await processRawEvents("src_sheet", [row(undefined, "2099-03-15"), named()]);
    expect(titleOf2957()).toEqual(["Kowloon H3 Trail #2957"]);
  });

  it("comes back when the source moves it back", async () => {
    given({ event: { title: "Kowloon H3 Trail #2957" }, unchanged: true, listed: `2099-03-15|${TITLE}` });
    const back = row(2957, "2099-03-15", TITLE);
    await processRawEvents("src_sheet", [back, named()]);
    expect(titleOf2957()).toEqual([TITLE]);

    // No other run has the title or had it: the default was put there on purpose.
    vi.clearAllMocks();
    given({ event: { title: "Kowloon H3 Trail #2957" }, unchanged: true, listed: `2099-03-15|${TITLE}` });
    await processRawEvents("src_sheet", [{ ...back }, row(2959, "2099-03-29")]);
    expect(titleOf2957()).toEqual([]);
  });

  it("comes back when the other run no longer has it", async () => {
    const event = { title: "Kowloon H3 Trail #2957" };
    given({ event, unchanged: true, listed: `2099-03-15|${TITLE}` });
    const run = (id: string, runNumber: number, date: string, listedTitle: string, oldTitle: string) => ({
      id, kennelId: "kennel_1", date: new Date(`${date}T12:00:00Z`), trustLevel: 5, title: `Kowloon H3 Trail #${runNumber}`, runNumber,
      rawEvents: [listedTitle, oldTitle].map((title) => ({ rawData: row(runNumber, date, title), fingerprint: `${date}|${title}` })),
    });
    mockEventFindMany.mockResolvedValue([run("evt_2957", 2957, "2099-03-15", TITLE, ""), run("evt_2959", 2959, "2099-03-29", "", TITLE)] as never);
    vi.mocked(prisma.rawEvent.findMany).mockResolvedValue([
      { id: "raw_1", fingerprint: `2099-03-15|${TITLE}`, processed: true, eventId: "evt_2957" },
      { id: "raw_2", fingerprint: "2099-03-29|", processed: true, eventId: "evt_2959" },
    ] as never);
    await processRawEvents("src_sheet", [row(2957, "2099-03-15", TITLE), row(2959, "2099-03-29")]);
    expect(titleOf2957()).toEqual([TITLE]);
  });

  it("writes only the title when the row itself is unchanged", async () => {
    given({ unchanged: true, event: { locationName: "Named by the calendar" } });
    await processRawEvents("src_sheet", [{ ...emptied(), location: null as never }, named()]);
    expect(writesTo2957()).toEqual([{ title: "Kowloon H3 Trail #2957" }]);
  });

  it("writes nothing more once the default is back", async () => {
    given({ unchanged: true, event: { title: "Kowloon H3 Trail #2957" } });
    await processRawEvents("src_sheet", [emptied(), named()]);
    expect(titleOf2957()).toEqual([]);
  });

  it.each<[string, Parameters<typeof given>[0], RawEventData[]]>([
    ["the title is on no other run", {}, [emptied(), row(2959, "2099-03-29")]],
    ["another source gave it too", { stored: [fromSheet, fromCalendar] }, [emptied(), named()]],
    ["only another source gave it", { stored: [fromCalendar] }, [emptied(), named()]],
    ["no source gave it", { stored: [] }, [emptied(), named()]],
    ["a second row of that day still gives it", {}, [emptied(), named(), row(undefined, "2099-03-15", TITLE)]],
    ["the other row is the same run on another date", {}, [emptied(), row(2957, "2099-03-29", TITLE)]],
    ["the other run is another kennel's", {}, [emptied(), row(2959, "2099-03-29", TITLE, { kennelTags: ["OTHER"] })]],
    ["the other run is over", {}, [emptied(), row(2900, "2020-03-29", TITLE)]],
  ])("stays when %s", async (_, setUp, batch) => {
    for (const unchanged of [false, true]) {
      vi.clearAllMocks();
      given({ ...setUp, unchanged });
      await processRawEvents("src_sheet", batch.map((r) => ({ ...r })));
      if (!unchanged) expect(titleOf2957()).toContain(TITLE);
      expect(titleOf2957().filter((title) => title !== TITLE)).toEqual([]);
    }
  });

  it("stays on a past run", async () => {
    given({ event: { date: new Date("2020-03-15T12:00:00Z") } });
    await processRawEvents("src_sheet", [row(2957, "2020-03-15"), named()]);
    expect(titleOf2957()).toEqual([TITLE]);
  });

  it("stays on an event a more trusted source holds", async () => {
    given({ event: { trustLevel: 8 } });
    await processRawEvents("src_sheet", [emptied(), named()]);
    expect(titleOf2957()).toEqual([]);
  });
});

describe("a venue that is still open", () => {
  const TBD = "Memphis, TN (TBD)";
  const NAMED = "Spoken For, 477 S Main St, Memphis, TN";
  const onEvent = (over: Record<string, unknown> = {}) => ({
    id: "evt_1", trustLevel: 8, status: "CONFIRMED", title: "Trail", sourceUrl: "https://hashnyc.com", runNumber: 2100, startTime: "14:00",
    locationName: TBD, locationCity: "Memphis, TN", latitude: 35.1, longitude: -90, ...over,
  });
  const venueWrite = () => mockEventUpdate.mock.calls.map(([call]) => call.data as Record<string, unknown>).find((d) => "locationName" in d);
  const source = (trustLevel: number, type = "GOOGLE_CALENDAR") => mockSourceFind.mockResolvedValue(sourceRow({
    trustLevel, type, kennels: [{ kennelId: "kennel_1", kennel: { kennelCode: "kennel_1" } }],
  }));

  it("gives way to one a less trusted source names, with the old pin and city (#4132)", async () => {
    source(7);
    mockEventFindMany.mockResolvedValue([onEvent()] as never);
    await processRawEvents("src_gcal", [buildRawEvent({ location: NAMED })]);
    expect(venueWrite()).toMatchObject({ locationName: NAMED, locationCity: null, latitude: null, longitude: null });
  });

  it.each<[string, Record<string, unknown>, string, string?]>([
    ["the stored venue is settled", { locationName: "The Green Room" }, NAMED],
    ["the other source is open too", {}, "TBA"],
    ["a word only contains the letters", { locationName: "TBDome Arena" }, NAMED],
    ["the venue is a fixed schedule's", {}, NAMED, "STATIC_SCHEDULE"],
  ])("keeps the stored venue when %s", async (_, over, location, type) => {
    source(7, type);
    mockEventFindMany.mockResolvedValue([onEvent(over)] as never);
    await processRawEvents("src_gcal", [buildRawEvent({ location })]);
    expect(venueWrite()).toBeUndefined();
  });

  it("doesn't count a fixed schedule's default place as naming the venue", async () => {
    source(8, "FACEBOOK_HOSTED_EVENTS");
    mockEventFindMany.mockResolvedValue([onEvent({ locationName: NAMED })] as never);
    await processRawEvents("src_fb", [buildRawEvent({ location: TBD, description: "Edited" })]);
    expect(vi.mocked(prisma.rawEvent.findMany).mock.calls.map(([args]) => args?.where).filter((where) => where?.eventId))
      .toEqual([expect.objectContaining({ source: { enabled: true, type: { not: "STATIC_SCHEDULE" } } })]);
  });

  it.each([
    ["keeps the venue the other source still names", [NAMED], undefined],
    ["reopens it when no source names it", [], TBD],
    ["reopens it once the other source has withdrawn it", [NAMED, "TBD"], TBD],
  ])("%s when the trusted page is edited and still says TBD", async (_, others, expected) => {
    source(8, "FACEBOOK_HOSTED_EVENTS");
    mockEventFindMany.mockResolvedValue([onEvent({ locationName: NAMED })] as never);
    vi.mocked(prisma.rawEvent.findMany).mockImplementation((({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve(where.eventId ? others.map((location) => ({ rawData: { location } })) : [])) as never);
    await processRawEvents("src_fb", [buildRawEvent({ location: TBD, description: "Edited" })]);
    expect(mockEventUpdate.mock.calls.some(([call]) => (call.data as Record<string, unknown>).description === "Edited")).toBe(true);
    expect(venueWrite()?.locationName).toBe(expected);
  });

  describe("a bare place name and its full address (#3804)", () => {
    const BARE = "crystal lake";
    const FULL = "Crystal Lake Camp Grounds, State Rte 39, Azusa, CA 91702";

    it("takes the address from a less trusted source and keeps the pin and city", async () => {
      source(7);
      mockEventFindMany.mockResolvedValue([onEvent({ locationName: BARE, locationCity: "Azusa, CA" })] as never);
      await processRawEvents("src_gcal", [buildRawEvent({ location: FULL })]);
      expect(venueWrite()).toMatchObject({ locationName: FULL });
      for (const kept of ["latitude", "longitude", "locationCity"]) expect(venueWrite()).not.toHaveProperty(kept);
    });

    it.each<[string, Record<string, unknown>, string, string?]>([
      ["the address is another place", {}, "Lake Perris, 17801 Lake Perris Dr, Perris, CA"],
      ["the event has a street already", { locationStreet: "9877 N Crystal Lake Rd" }, FULL],
      ["the address is in another city", { locationCity: "Memphis, TN" }, FULL],
      ["the address is a fixed schedule's", {}, FULL, "STATIC_SCHEDULE"],
    ])("keeps the stored venue when %s", async (_, over, location, type) => {
      source(7, type);
      mockEventFindMany.mockResolvedValue([onEvent({ locationName: BARE, locationCity: null, ...over })] as never);
      await processRawEvents("src_gcal", [buildRawEvent({ location })]);
      expect(venueWrite()).toBeUndefined();
    });

    it.each([
      ["keeps the address the other source still gives", [FULL], FULL],
      ["goes back to the bare name when no source gives the address", [], BARE],
    ])("%s when the trusted page is edited", async (_, others, expected) => {
      source(8, "HASHREGO");
      mockEventFindMany.mockResolvedValue([onEvent({ locationName: FULL })] as never);
      vi.mocked(prisma.rawEvent.findMany).mockImplementation((({ where }: { where: Record<string, unknown> }) =>
        Promise.resolve(where.eventId ? others.map((location) => ({ rawData: { location } })) : [])) as never);
      await processRawEvents("src_rego", [buildRawEvent({ location: BARE, latitude: 34.32, longitude: -117.84, description: "Edited" })]);
      // The trusted page's own pin lands either way.
      expect(venueWrite()).toMatchObject({ locationName: expected, latitude: 34.32, longitude: -117.84, description: "Edited" });
    });

    it.each([
      [FULL, BARE, true],
      ["Crossed Arrows Park, 6102 E Acoma Dr, Phoenix, AZ", "Crossed Arrows Park", true],
      ["Plough, 12 High St, Ware", "The Plough", false],
      ["Plough, 12 High St, Ware", "Plough", true],
      ["Plough and Harrow, 12 High St, Ware", "Plough", false],
      ["The Plough and Harrow, 12 High St, Ware", "The Plough", false],
      ["Memorial Park Golf Course, 1001 E Memorial Loop, Houston, TX", "Memorial Park", false],
      ["San Diego Zoo, 2920 Zoo Dr, San Diego, CA", "San Diego", false],
      ["Crystal Lakeside Inn, 5 Main St", BARE, false],
      ["The Green Room, 5 Main St, Memphis, TN", "Memphis", false],
      ["Crystal Lake Camp Grounds", BARE, false],
      ["Crystal Lake, 12 Shore Rd (TBD)", BARE, false],
      [FULL, "Crystal Lake, CA", false],
      [FULL, null, false],
    ])("isFullerAddress(%j, %j) is %s", (full, bare, expected) => {
      expect(isFullerAddress(full, bare)).toBe(expected);
    });
  });
});

describe("text that names no hare or venue", () => {
  it.each([
    "TBD - To volunteer, email the hare raiser",
    "TBD Volunteer to Hare",
    "Who knows? It could be you!",
    "Optional – anyone wants to set a run?",
    "Anyone wanna volunteer?",
    "Volunteers please",
  ])("%j is an open slot (#3920, #4040)", (hares) => {
    expect(sanitizeHares(hares)).toBeNull();
  });

  it.each(["TBD - SDH3 Mismanagement & other super hares", "Spermin Williams & anyone who wants to join", "Tbagger", "Who Knows Best"])("%j names a hare", (hares) => {
    expect(sanitizeHares(hares)).toBe(hares);
  });

  it("a state code alone is no venue (#4052)", () => {
    expect(sanitizeLocation("PA")).toBeNull();
    expect(sanitizeLocation("DB")).toBe("DB");
  });

  it("a title's 'Hared by' leaves the run number and comma behind (#4130)", () => {
    const row = prepareRowForMerge(buildRawEvent({ title: "GyNO Hash, Hared by Cl*terature & TLP (Trail 14)", hares: undefined }));
    expect(JSON.stringify(row)).toContain('"Cl*terature & TLP"');
    expect(JSON.stringify(row)).toContain('"GyNO Hash"');
  });
});
