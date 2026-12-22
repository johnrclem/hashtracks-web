import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/db", () => ({
  prisma: {
    source: { findUnique: vi.fn(), update: vi.fn() },
    rawEvent: { deleteMany: vi.fn() },
    event: { findFirst: vi.fn() },
    scrapeLog: { create: vi.fn(), update: vi.fn() },
    sourceKennel: { findMany: vi.fn() },
    kennelDiscovery: { findMany: vi.fn() },
  },
}));

vi.mock("@/adapters/registry", () => ({
  getAdapter: vi.fn(),
}));

vi.mock("./merge", () => ({
  processRawEvents: vi.fn(),
}));

vi.mock("./departed-listings", () => ({
  rebuildDepartedListings: vi.fn(() => Promise.resolve(0)),
}));

vi.mock("./emptied-entries", () => ({
  settleEmptiedEntries: vi.fn(() => Promise.resolve({ cleared: 0, restored: 0 })),
}));

vi.mock("./reconcile", () => ({
  reconcileStaleEvents: vi.fn(() => Promise.resolve({
    cancelled: 0,
    cancelledEventIds: [],
    candidatesExamined: 0,
    multiSourcePreserved: 0,
    pastOutsideCoverage: 0,
    keptNoUpcomingRow: 0,
    kennelsInScope: 0,
    totalLinkedKennels: 0,
    kennelsSuppressedForBadDate: [],
    keptUpcomingKennels: [],
    upcomingListedKennels: [],
  })),
}));

vi.mock("./kennel-resolver", () => ({
  resolveKennelTags: vi.fn(async (tags: string[]) =>
    tags.map((tag) => {
      const kennelId = ({ moa2h3: "k_moa", "motown h3": "k_motown", ggfm: "k_ggfm" } as Record<string, string>)[tag.toLowerCase()];
      return kennelId ? { kennelId, matched: true } : { kennelId: null, matched: false };
    }),
  ),
}));

vi.mock("./series-release", () => ({
  releaseBrokenSeries: vi.fn(() => Promise.resolve(0)),
}));

vi.mock("./kennel-evidence", () => ({
  refreshScheduleOnlyFlags: vi.fn(() => Promise.resolve(0)),
  refreshKennelEvidence: vi.fn(() => Promise.resolve(0)),
}));

vi.mock("./fill-rates", () => ({
  computeFillRates: vi.fn(() => ({
    title: 100, location: 80, hares: 50, startTime: 90, runNumber: 70,
  })),
}));

vi.mock("./health", () => ({
  analyzeHealth: vi.fn(() => Promise.resolve({
    healthStatus: "HEALTHY",
    alerts: [],
  })),
  persistAlerts: vi.fn(() => Promise.resolve()),
  autoResolveCleared: vi.fn(() => Promise.resolve(0)),
}));

// Mock next/cache + next/server so the post-merge `revalidateTag(...)` and
// `after(...)` calls at the tail of the happy-path scrape don't throw
// outside a request context.
vi.mock("next/cache", () => ({
  revalidateTag: vi.fn(),
  unstable_cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));
vi.mock("next/server", () => ({
  after: vi.fn(() => {}),
}));

import { prisma } from "@/lib/db";
import { getAdapter } from "@/adapters/registry";
import { processRawEvents } from "./merge";
import { analyzeHealth } from "./health";
import { reconcileStaleEvents } from "./reconcile";
import { rebuildDepartedListings } from "./departed-listings";
import { settleEmptiedEntries } from "./emptied-entries";
import { releaseBrokenSeries } from "./series-release";
import { refreshScheduleOnlyFlags, refreshKennelEvidence } from "./kennel-evidence";
import { scrapeSource, buildKennelCodesBySlug } from "./scrape";
import { revalidateTag } from "next/cache";
import { after } from "next/server";
import type { PaginationOutcome } from "@/adapters/types";

const mockSourceFind = vi.mocked(prisma.source.findUnique);
const mockSourceUpdate = vi.mocked(prisma.source.update);
const mockRawEventDeleteMany = vi.mocked(prisma.rawEvent.deleteMany);
const mockLogCreate = vi.mocked(prisma.scrapeLog.create);
const mockLogUpdate = vi.mocked(prisma.scrapeLog.update);
const mockGetAdapter = vi.mocked(getAdapter);
const mockProcessRaw = vi.mocked(processRawEvents);
const mockAnalyzeHealth = vi.mocked(analyzeHealth);
const mockSourceKennelFind = vi.mocked(prisma.sourceKennel.findMany);
const mockReconcile = vi.mocked(reconcileStaleEvents);

const fakeSource = { id: "src_1", type: "HTML_SCRAPER", url: "https://test.com" };
const fakeMergeResult = {
  created: 3, createdEventIds: [], updated: 1, skipped: 2, blocked: 0, restored: 0,
  unmatched: [], blockedTags: [],
  eventErrors: 0, eventErrorMessages: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  mockSourceFind.mockResolvedValue(fakeSource as never);
  mockLogCreate.mockResolvedValue({ id: "log_1" } as never);
  mockLogUpdate.mockResolvedValue({} as never);
  mockSourceUpdate.mockResolvedValue({} as never);
  mockGetAdapter.mockReturnValue({
    type: "HTML_SCRAPER",
    fetch: vi.fn().mockResolvedValue({ events: [{ date: "2026-02-14", kennelTags: ["NYCH3"] }], errors: [] }),
  } as never);
  mockProcessRaw.mockResolvedValue(fakeMergeResult);
  mockRawEventDeleteMany.mockResolvedValue({} as never);
});

describe("scrapeSource: expectedZero", () => {
  const scrapeEmpty = async (type: string, upcoming: { id: string } | null) => {
    mockSourceFind.mockResolvedValue({ ...fakeSource, type } as never);
    mockGetAdapter.mockReturnValue({
      type,
      fetch: vi.fn().mockResolvedValue({ events: [], errors: [], diagnosticContext: { expectedZero: true } }),
    } as never);
    vi.mocked(prisma.event.findFirst).mockResolvedValue(upcoming as never);
    await scrapeSource("src_1");
    return mockAnalyzeHealth.mock.calls[0][2].expectedZero;
  };

  it("believes a quiet Facebook Page when we list no upcoming run from it", async () => {
    expect(await scrapeEmpty("FACEBOOK_HOSTED_EVENTS", null)).toBe(true);
  });

  it("keeps the zero-event alert when a run we still list is gone from the Page (#3960)", async () => {
    expect(await scrapeEmpty("FACEBOOK_HOSTED_EVENTS", { id: "evt_1" })).toBe(false);
    expect(vi.mocked(prisma.event.findFirst).mock.calls[0][0]?.where).toMatchObject({
      status: "CONFIRMED", rawEvents: { some: { sourceId: "src_1" } },
    });
  });

  it("takes other adapters at their word", async () => {
    expect(await scrapeEmpty("STATIC_SCHEDULE", { id: "evt_1" })).toBe(true);
    expect(prisma.event.findFirst).not.toHaveBeenCalled();
  });
});

describe("scrapeSource", () => {
  it("refreshes schedule-only flags for this source since the scrape started, then the source's kennels", async () => {
    mockSourceKennelFind.mockResolvedValue([{ kennelId: "k1" }, { kennelId: "k2" }, { kennelId: "k1" }] as never);
    const before = Date.now();
    await scrapeSource("src_1");
    const flagsMock = vi.mocked(refreshScheduleOnlyFlags);
    const evidenceMock = vi.mocked(refreshKennelEvidence);
    expect(flagsMock).toHaveBeenCalledTimes(1);
    const scope = flagsMock.mock.calls[0][0] as { sourceId: string; since: Date };
    expect(scope.sourceId).toBe("src_1");
    expect(scope.since.getTime()).toBeGreaterThanOrEqual(before);
    expect(evidenceMock).toHaveBeenCalledWith(["k1", "k2"]);
    expect(flagsMock.mock.invocationCallOrder[0]).toBeLessThan(evidenceMock.mock.invocationCallOrder[0]);
  });

  it("a forced scrape refreshes every event's flag, since it deleted RawEvents the since-scope can't see", async () => {
    mockSourceKennelFind.mockResolvedValue([{ kennelId: "k1" }] as never);
    await scrapeSource("src_1", { force: true });
    expect(vi.mocked(refreshScheduleOnlyFlags)).toHaveBeenCalledWith("all");
    expect(vi.mocked(refreshKennelEvidence)).toHaveBeenCalledWith(["k1"]);
  });

  it("a refresh failure is logged and doesn't fail the scrape", async () => {
    mockSourceKennelFind.mockResolvedValue([{ kennelId: "k1" }] as never);
    vi.mocked(refreshScheduleOnlyFlags).mockRejectedValueOnce(new Error("boom"));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await scrapeSource("src_1");
    expect(result.success).toBe(true);
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("kennel evidence refresh failed"), "boom");
    expect(vi.mocked(refreshKennelEvidence)).not.toHaveBeenCalled();
    errSpy.mockClear();
  });

  it("releases broken series in this source's kennels after reconcile has cancelled", async () => {
    await scrapeSource("src_1");
    const releaseMock = vi.mocked(releaseBrokenSeries);
    expect(releaseMock).toHaveBeenCalledWith(prisma, { kennel: { sources: { some: { sourceId: "src_1" } } } });
    expect(mockReconcile.mock.invocationCallOrder[0]).toBeLessThan(releaseMock.mock.invocationCallOrder[0]);
  });

  it("releases broken series when reconcile is skipped too, and refreshes the Hareline for them", async () => {
    mockGetAdapter.mockReturnValue({
      type: "HTML_SCRAPER",
      fetch: vi.fn().mockResolvedValue({ events: [], errors: ["page 2 timed out"] }),
    } as never);
    mockProcessRaw.mockResolvedValueOnce({ ...fakeMergeResult, created: 0, updated: 0 });
    vi.mocked(releaseBrokenSeries).mockResolvedValueOnce(3);

    await scrapeSource("src_1");

    expect(mockReconcile).not.toHaveBeenCalled();
    expect(vi.mocked(revalidateTag)).toHaveBeenCalledWith("hareline:events", { expire: 0 });
    const diagnostics = mockLogUpdate.mock.calls[0][0].data.diagnosticContext as Record<string, unknown>;
    expect(diagnostics.brokenSeriesReleased).toBe(3);
  });

  it("a failed series release is logged and doesn't fail the scrape", async () => {
    vi.mocked(releaseBrokenSeries).mockRejectedValueOnce(new Error("boom"));
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await scrapeSource("src_1");
    expect(result.success).toBe(true);
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining("series release failed"), "boom");
    errSpy.mockClear();
  });

  it("throws when source not found", async () => {
    mockSourceFind.mockResolvedValueOnce(null);
    await expect(scrapeSource("missing_id")).rejects.toThrow("Source not found");
  });

  it("refuses an archive source, forced or not, before logging or deleting anything", async () => {
    for (const force of [false, true]) {
      mockSourceFind.mockResolvedValueOnce({ ...fakeSource, archiveOnly: true, enabled: false } as never);
      await expect(scrapeSource("src_archive", { force })).rejects.toThrow("archive source");
    }
    expect(prisma.scrapeLog.create).not.toHaveBeenCalled();
    expect(prisma.rawEvent.deleteMany).not.toHaveBeenCalled();
  });

  it("creates ScrapeLog record", async () => {
    await scrapeSource("src_1");
    expect(mockLogCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ sourceId: "src_1" }),
      }),
    );
  });

  it("calls adapter.fetch with source and days", async () => {
    const mockFetch = vi.fn().mockResolvedValue({ events: [], errors: [] });
    mockGetAdapter.mockReturnValue({ type: "HTML_SCRAPER", fetch: mockFetch } as never);

    await scrapeSource("src_1", { days: 30 });
    expect(mockFetch).toHaveBeenCalledWith(fakeSource, { days: 30 });
  });

  it("passes allowMassCancel through to reconcile (defaults to false)", async () => {
    await scrapeSource("src_1");
    expect(mockReconcile.mock.calls[0][5]).toMatchObject({ allowMassCancel: false });

    mockReconcile.mockClear();
    await scrapeSource("src_1", { allowMassCancel: true });
    expect(mockReconcile.mock.calls[0][5]).toMatchObject({ allowMassCancel: true });
  });

  it("keeps past runs a source drops after they were held, except on a generated schedule", async () => {
    await scrapeSource("src_1");
    expect(mockReconcile.mock.calls[0][5]).toMatchObject({ keepPastListed: true });

    mockReconcile.mockClear();
    mockSourceFind.mockResolvedValueOnce({ ...fakeSource, type: "STATIC_SCHEDULE" } as never);
    await scrapeSource("src_1");
    expect(mockReconcile.mock.calls[0][5]).toMatchObject({ keepPastListed: false });
  });

  it("reconciles a zero-event scrape only when allowMassCancel is set", async () => {
    mockGetAdapter.mockReturnValue({
      type: "HTML_SCRAPER",
      fetch: vi.fn().mockResolvedValue({ events: [], errors: [] }),
    } as never);

    await scrapeSource("src_1");
    expect(mockReconcile).not.toHaveBeenCalled();

    await scrapeSource("src_1", { allowMassCancel: true });
    expect(mockReconcile).toHaveBeenCalledTimes(1);
    expect(mockReconcile.mock.calls[0][5]).toMatchObject({ allowMassCancel: true });
  });

  it("reconciles a zero-event scrape when the source marks a run cancelled", async () => {
    const cancelledRuns = [{ date: "2026-02-14", kennelTags: ["NYCH3"] }];
    mockGetAdapter.mockReturnValue({
      type: "MEETUP",
      fetch: vi.fn().mockResolvedValue({ events: [], errors: [], cancelledRuns }),
    } as never);

    await scrapeSource("src_1");

    expect(mockReconcile).toHaveBeenCalledTimes(1);
    expect(mockReconcile.mock.calls[0][1]).toEqual([]);
    expect(mockReconcile.mock.calls[0][5]).toMatchObject({ allowMassCancel: false, cancelledRuns });
    // That pass judged one run, so it must not clear the source's other alerts.
    expect(mockAnalyzeHealth.mock.calls[0][2]).toMatchObject({ reconcileEvaluated: false });
  });

  it("still raises the breaker's alert when every cancelled run is blocked", async () => {
    mockGetAdapter.mockReturnValue({
      type: "MEETUP",
      fetch: vi.fn().mockResolvedValue({
        events: [], errors: [], cancelledRuns: [{ date: "2026-02-14", kennelTags: ["NYCH3"] }],
      }),
    } as never);
    const massCancelBlocked = { wouldCancel: 12, candidatesExamined: 12 };
    mockReconcile.mockResolvedValueOnce({ cancelled: 0, cancelledEventIds: [], candidatesExamined: 12, kennelsSuppressedForBadDate: [], massCancelBlocked } as never);
    vi.spyOn(console, "warn").mockImplementation(() => {});

    await scrapeSource("src_1");

    expect(mockAnalyzeHealth.mock.calls[0][2]).toMatchObject({ reconcileEvaluated: false, massCancelBlocked });
    // A listing the breaker doesn't trust rebuilds nothing either.
    expect(rebuildDepartedListings).not.toHaveBeenCalled();
    expect(settleEmptiedEntries).not.toHaveBeenCalled();
  });

  it("settles emptied entries after a clean scrape only, and survives a failure there", async () => {
    const listing = { events: [{ date: "2026-02-14", kennelTags: ["NYCH3"] }], errors: [] as string[] };
    const fetch = vi.fn().mockResolvedValue(listing);
    mockGetAdapter.mockReturnValue({ type: "GOOGLE_CALENDAR", fetch } as never);
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(settleEmptiedEntries).mockRejectedValueOnce(new Error("db away"));

    expect((await scrapeSource("src_1")).success).toBe(true);
    expect(settleEmptiedEntries).toHaveBeenCalledTimes(1);

    fetch.mockResolvedValue({ ...listing, errors: ["page 2 failed"] });
    await scrapeSource("src_1");
    expect(settleEmptiedEntries).toHaveBeenCalledTimes(1);
  });

  it("tells reconcile which events the scrape's rows call off", async () => {
    const calledOffRuns = new Map([["evt_1", "2026-02-14"]]);
    const listedRuns = new Map([["evt_2", ["2026-02-21"]]]);
    mockProcessRaw.mockResolvedValueOnce({ ...fakeMergeResult, calledOffRuns, listedRuns });

    await scrapeSource("src_1");

    expect(mockReconcile.mock.calls[0][5]).toMatchObject({ calledOffRuns, listedRuns });
  });

  it("leaves a cancelled run alone when the scrape had errors", async () => {
    mockGetAdapter.mockReturnValue({
      type: "MEETUP",
      fetch: vi.fn().mockResolvedValue({
        events: [], errors: ["page 2 failed"], cancelledRuns: [{ date: "2026-02-14", kennelTags: ["NYCH3"] }],
      }),
    } as never);

    await scrapeSource("src_1");

    expect(mockReconcile).not.toHaveBeenCalled();
  });

  it("forwards a tripped mass-cancel breaker to health analysis", async () => {
    mockReconcile.mockResolvedValueOnce({
      cancelled: 0,
      cancelledEventIds: [],
      candidatesExamined: 120,
      multiSourcePreserved: 0,
      pastOutsideCoverage: 0,
      keptNoUpcomingRow: 0,
      kennelsInScope: 4,
      totalLinkedKennels: 4,
      kennelsSuppressedForBadDate: [],
      keptUpcomingKennels: [],
      upcomingListedKennels: [],
      massCancelBlocked: { wouldCancel: 89, candidatesExamined: 120 },
    });
    // Shared spy (a later describe installs one at collection time) — don't
    // mockRestore it here or that block loses its spy.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await scrapeSource("src_1");

    expect(mockAnalyzeHealth).toHaveBeenCalledWith(
      "src_1",
      "log_1",
      expect.objectContaining({
        cancelledCount: 0,
        massCancelBlocked: { wouldCancel: 89, candidatesExamined: 120 },
      }),
    );
    expect(warn.mock.calls.some((c) => String(c[0]).includes("circuit breaker tripped"))).toBe(true);
  });

  it("forwards runs kept without an upcoming row to health analysis and the scrape log", async () => {
    mockReconcile.mockResolvedValueOnce({
      cancelled: 0,
      cancelledEventIds: [],
      candidatesExamined: 8,
      multiSourcePreserved: 0,
      pastOutsideCoverage: 0,
      keptNoUpcomingRow: 5,
      kennelsInScope: 1,
      totalLinkedKennels: 1,
      kennelsSuppressedForBadDate: [],
      keptUpcomingKennels: ["k_ams"],
      upcomingListedKennels: ["k_sel"],
      markedCancelled: 1,
      markedCancelledEventIds: ["evt_cancelled"],
    });

    await scrapeSource("src_1");

    expect(mockAnalyzeHealth).toHaveBeenCalledWith(
      "src_1",
      "log_1",
      expect.objectContaining({
        reconcileEvaluated: true,
        keptUpcomingKennels: ["k_ams"],
        upcomingListedKennels: ["k_sel"],
      }),
    );
    // Later health checks read the first three back from this row, and other
    // sources' reconcile passes read the marked-cancelled IDs (markedCancelledIn).
    expect(mockLogUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          diagnosticContext: expect.objectContaining({
            reconciliation: expect.objectContaining({
              keptNoUpcomingRow: 5,
              keptUpcomingKennels: ["k_ams"],
              upcomingListedKennels: ["k_sel"],
              markedCancelledEventIds: ["evt_cancelled"],
            }),
          }),
        }),
      }),
    );
  });

  it("passes scrape results to processRawEvents", async () => {
    await scrapeSource("src_1");
    expect(mockProcessRaw).toHaveBeenCalledWith("src_1", expect.any(Array));
  });

  it("updates ScrapeLog on success", async () => {
    await scrapeSource("src_1");
    expect(mockLogUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "SUCCESS" }),
      }),
    );
  });

  it("updates ScrapeLog as FAILED when adapter errors exist", async () => {
    mockGetAdapter.mockReturnValue({
      type: "HTML_SCRAPER",
      fetch: vi.fn().mockResolvedValue({ events: [], errors: ["fetch error"] }),
    } as never);

    await scrapeSource("src_1");
    expect(mockLogUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "FAILED" }),
      }),
    );
  });

  it("deletes old RawEvents in force mode", async () => {
    await scrapeSource("src_1", { force: true });
    expect(mockRawEventDeleteMany).toHaveBeenCalledWith({
      where: { sourceId: "src_1" },
    });
  });

  it("does not delete RawEvents in normal mode", async () => {
    await scrapeSource("src_1");
    expect(mockRawEventDeleteMany).not.toHaveBeenCalled();
  });

  it("sets source to FAILING on thrown error", async () => {
    mockGetAdapter.mockReturnValue({
      type: "HTML_SCRAPER",
      fetch: vi.fn().mockRejectedValue(new Error("Network error")),
    } as never);
    mockAnalyzeHealth.mockResolvedValueOnce({
      healthStatus: "FAILING",
      alerts: [],
      checkedTypes: new Set(["SCRAPE_FAILURE", "CONSECUTIVE_FAILURES"]),
    });

    const result = await scrapeSource("src_1");
    expect(result.success).toBe(false);
    expect(mockSourceUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ healthStatus: "FAILING" }),
      }),
    );
  });

  it("returns structured ScrapeSourceResult", async () => {
    const result = await scrapeSource("src_1");
    expect(result).toMatchObject({
      success: true,
      scrapeLogId: "log_1",
      forced: false,
      eventsFound: 1,
      created: 3,
      updated: 1,
      skipped: 2,
      blocked: 0,
    });
  });

  it("does not store empty sample arrays in ScrapeLog", async () => {
    // Default fakeMergeResult has no sampleBlocked/sampleSkipped fields
    mockProcessRaw.mockResolvedValueOnce({
      ...fakeMergeResult,
      sampleBlocked: [],
      sampleSkipped: [],
    });

    await scrapeSource("src_1");
    const updateData = mockLogUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    // Empty arrays should be stored as undefined (which Prisma treats as "don't set")
    expect(updateData.data.sampleBlocked).toBeUndefined();
    expect(updateData.data.sampleSkipped).toBeUndefined();
  });

  it("does not reject GOOGLE_CALENDAR sources with calendar-ID URLs", async () => {
    const gcalSource = { id: "src_gcal", type: "GOOGLE_CALENDAR", url: "bostonhash@gmail.com" };
    mockSourceFind.mockResolvedValueOnce(gcalSource as never);
    mockGetAdapter.mockReturnValue({
      type: "GOOGLE_CALENDAR",
      fetch: vi.fn().mockResolvedValue({ events: [{ date: "2026-03-01", kennelTags: ["BH3"] }], errors: [] }),
    } as never);

    const result = await scrapeSource("src_gcal");
    expect(result.success).toBe(true);
  });

  it("uses source.scrapeDays when no explicit days option passed", async () => {
    const sourceWithScrapeDays = { ...fakeSource, scrapeDays: 180 };
    mockSourceFind.mockResolvedValueOnce(sourceWithScrapeDays as never);
    const mockFetch = vi.fn().mockResolvedValue({ events: [], errors: [] });
    mockGetAdapter.mockReturnValue({ type: "HTML_SCRAPER", fetch: mockFetch } as never);

    await scrapeSource("src_1");
    expect(mockFetch).toHaveBeenCalledWith(sourceWithScrapeDays, { days: 180 });
  });

  it("prefers explicit days option over source.scrapeDays", async () => {
    const sourceWithScrapeDays = { ...fakeSource, scrapeDays: 180 };
    mockSourceFind.mockResolvedValueOnce(sourceWithScrapeDays as never);
    const mockFetch = vi.fn().mockResolvedValue({ events: [], errors: [] });
    mockGetAdapter.mockReturnValue({ type: "HTML_SCRAPER", fetch: mockFetch } as never);

    await scrapeSource("src_1", { days: 30 });
    expect(mockFetch).toHaveBeenCalledWith(sourceWithScrapeDays, { days: 30 });
  });

  it("defaults to 90 days when neither option nor source.scrapeDays set", async () => {
    const mockFetch = vi.fn().mockResolvedValue({ events: [], errors: [] });
    mockGetAdapter.mockReturnValue({ type: "HTML_SCRAPER", fetch: mockFetch } as never);

    await scrapeSource("src_1");
    expect(mockFetch).toHaveBeenCalledWith(fakeSource, { days: 90 });
  });

  it("stores non-empty sample arrays in ScrapeLog", async () => {
    const sampleBlocked = [{ reason: "SOURCE_KENNEL_MISMATCH", kennelTag: "OtherH3", event: {}, suggestedAction: "Link" }];
    const sampleSkipped = [{ reason: "UNMATCHED_TAG", kennelTag: "UnknownH3", event: {}, suggestedAction: "Create" }];
    mockProcessRaw.mockResolvedValueOnce({
      ...fakeMergeResult,
      sampleBlocked,
      sampleSkipped,
    });

    await scrapeSource("src_1");
    const updateData = mockLogUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
    expect(updateData.data.sampleBlocked).toEqual(sampleBlocked);
    expect(updateData.data.sampleSkipped).toEqual(sampleSkipped);
  });

  // A run the adapter never read is not a run the source removed. Hash Rego's
  // budget_exhausted and the WordPress.com max-pages-hit stop leave errors[]
  // empty, so ScrapeResult.pagination is all that keeps reconcile off them.
  describe("reconcile gate on ScrapeResult.pagination", () => {
    function adapterReturningPagination(pagination?: PaginationOutcome) {
      mockGetAdapter.mockReturnValue({
        type: "HTML_SCRAPER",
        fetch: vi.fn().mockResolvedValue({
          events: [{ date: "2026-02-14", kennelTags: ["NYCH3"] }],
          errors: [],
          pagination,
        }),
      } as never);
    }

    it.each<[string, PaginationOutcome]>([
      ["pages failed to fetch", { kennelPageFetchErrors: 2, kennelPagesStopReason: null }],
      ["the walk stopped early with errors[] empty", { kennelPageFetchErrors: 0, kennelPagesStopReason: "max-pages-hit" }],
    ])("skips reconcile when %s", async (_case, pagination) => {
      adapterReturningPagination(pagination);

      const result = await scrapeSource("src_1");

      expect(result.success).toBe(true);
      expect(mockReconcile).not.toHaveBeenCalled();
    });

    it.each<[string, PaginationOutcome | undefined]>([
      ["the walk reached the end", { kennelPageFetchErrors: 0, kennelPagesStopReason: null }],
      ["the adapter doesn't paginate", undefined],
      ["the stop reason is empty", { kennelPageFetchErrors: 0, kennelPagesStopReason: "" }],
    ])("runs reconcile when %s", async (_case, pagination) => {
      adapterReturningPagination(pagination);

      await scrapeSource("src_1");

      expect(mockReconcile).toHaveBeenCalledTimes(1);
    });
  });

  // A failed Hash Rego kennel page says nothing about the other kennels, so it
  // narrows reconcile instead of skipping it. Anything that can't be pinned to
  // specific kennels still skips.
  describe("reconcile scope when named kennel pages fail", () => {
    const hashRegoSource = { id: "src_hr", type: "HASHREGO", url: "https://hashrego.com/events" };
    const linkedSlugs = [
      { externalSlug: "NYCH3", kennelId: "k_nyc", kennel: { kennelCode: "nych3" } },
      { externalSlug: "MoA2H3", kennelId: "k_moa", kennel: { kennelCode: "moa2h3" } },
      { externalSlug: null, kennelId: "k_unslugged", kennel: { kennelCode: "unslugged" } },
    ];

    function hashRegoReturning(pagination: PaginationOutcome) {
      mockSourceFind.mockResolvedValue(hashRegoSource as never);
      mockSourceKennelFind.mockResolvedValue(linkedSlugs as never);
      mockGetAdapter.mockReturnValue({
        type: "HASHREGO",
        fetch: vi.fn().mockResolvedValue({
          events: [{ date: "2026-02-14", kennelTags: ["NYCH3"] }],
          errors: [],
          pagination,
        }),
      } as never);
    }

    it("reconciles only the kennels whose pages were read, matching slugs case-insensitively", async () => {
      hashRegoReturning({ kennelPageFetchErrors: 1, kennelPagesStopReason: null, failedKennelSlugs: ["MOA2H3"] });

      await scrapeSource("src_hr");

      expect(mockReconcile).toHaveBeenCalledTimes(1);
      expect(mockReconcile.mock.calls[0][3]).toEqual(["k_nyc"]);
    });

    it("keeps every linked kennel in scope when no page failed", async () => {
      hashRegoReturning({ kennelPageFetchErrors: 0, kennelPagesStopReason: null, failedKennelSlugs: [] });

      await scrapeSource("src_hr");

      expect(mockReconcile.mock.calls[0][3]).toEqual(["k_nyc", "k_moa"]);
    });

    it("passes the account slug → kennelCode map so events route by account (R4)", async () => {
      hashRegoReturning({ kennelPageFetchErrors: 0, kennelPagesStopReason: null, failedKennelSlugs: [] });

      await scrapeSource("src_hr");

      const fetchMock = vi.mocked(mockGetAdapter.mock.results[0].value.fetch);
      expect(fetchMock.mock.calls[0][1]).toEqual(expect.objectContaining({
        kennelSlugs: ["NYCH3", "MoA2H3"],
        kennelCodesBySlug: { NYCH3: "nych3", MOA2H3: "moa2h3" },
      }));
    });

    it("keeps an account with a held event out of reconcile (R4)", async () => {
      mockSourceFind.mockResolvedValue(hashRegoSource as never);
      mockSourceKennelFind.mockResolvedValue(linkedSlugs as never);
      mockGetAdapter.mockReturnValue({
        type: "HASHREGO",
        fetch: vi.fn().mockResolvedValue({
          events: [{ date: "2026-02-14", kennelTags: ["nych3"] }],
          errors: [],
          pagination: { kennelPageFetchErrors: 0, kennelPagesStopReason: null, failedKennelSlugs: [] },
          heldEvents: [{ mappedKennelCode: "moa2h3", conflictingTag: "Motown H3", accountSlug: "MoA2H3", kennelTags: ["moa2h3", "Motown H3"] }],
        }),
      } as never);

      await scrapeSource("src_hr");

      expect(mockReconcile.mock.calls[0][3]).toEqual(["k_nyc"]);
    });

    it("also keeps out every kennel a held event could already be published under", async () => {
      // The held event may sit under the host-name kennel (legacy routing) or a
      // per-day sibling kennel; reconcile must not cancel those rows either.
      mockSourceFind.mockResolvedValue(hashRegoSource as never);
      mockSourceKennelFind.mockResolvedValue([
        ...linkedSlugs,
        { externalSlug: "MOTOWN", kennelId: "k_motown", kennel: { kennelCode: "motown" } },
        { externalSlug: "GGFMH3", kennelId: "k_ggfm", kennel: { kennelCode: "ggfm" } },
      ] as never);
      mockGetAdapter.mockReturnValue({
        type: "HASHREGO",
        fetch: vi.fn().mockResolvedValue({
          events: [{ date: "2026-02-14", kennelTags: ["nych3"] }],
          errors: [],
          pagination: { kennelPageFetchErrors: 0, kennelPagesStopReason: null, failedKennelSlugs: [] },
          heldEvents: [{
            mappedKennelCode: "moa2h3", conflictingTag: "Motown H3", accountSlug: "MoA2H3",
            kennelTags: ["moa2h3", "Motown H3", "ggfm", "Unknown Name"],
          }],
        }),
      } as never);

      await scrapeSource("src_hr");

      expect(mockReconcile.mock.calls[0][3]).toEqual(["k_nyc"]);
    });

    it("never falls back to KennelDiscovery slugs when no link has a slug", async () => {
      hashRegoReturning({ kennelPageFetchErrors: 0, kennelPagesStopReason: null, failedKennelSlugs: [] });
      mockSourceKennelFind.mockResolvedValue([
        { externalSlug: null, kennelId: "k_a", kennel: { kennelCode: "a" } },
      ] as never);

      await scrapeSource("src_hr");

      // Discovery rows record identity only; they never choose what is scraped.
      expect(prisma.kennelDiscovery.findMany).not.toHaveBeenCalled();
      const fetchMock = vi.mocked(mockGetAdapter.mock.results[0].value.fetch);
      expect(fetchMock.mock.calls[0][1]).toEqual(expect.objectContaining({ kennelSlugs: [] }));
    });

    it.each<[string, PaginationOutcome]>([
      ["every kennel's page failed", { kennelPageFetchErrors: 2, kennelPagesStopReason: null, failedKennelSlugs: ["NYCH3", "MOA2H3"] }],
      ["a failure names no kennel", { kennelPageFetchErrors: 2, kennelPagesStopReason: null, failedKennelSlugs: ["MOA2H3"] }],
      ["a failed slug isn't linked to a kennel", { kennelPageFetchErrors: 1, kennelPagesStopReason: null, failedKennelSlugs: ["UNKNOWN"] }],
      ["the walk stopped early", { kennelPageFetchErrors: 1, kennelPagesStopReason: "budget_exhausted", failedKennelSlugs: ["MOA2H3"] }],
    ])("skips reconcile when %s", async (_case, pagination) => {
      hashRegoReturning(pagination);

      const result = await scrapeSource("src_hr");

      expect(result.success).toBe(true);
      expect(mockReconcile).not.toHaveBeenCalled();
    });

    it("skips reconcile when a named failure also reached errors[]", async () => {
      hashRegoReturning({ kennelPageFetchErrors: 1, kennelPagesStopReason: null, failedKennelSlugs: ["MOA2H3"] });
      mockGetAdapter.mockReturnValue({
        type: "HASHREGO",
        fetch: vi.fn().mockResolvedValue({
          events: [{ date: "2026-02-14", kennelTags: ["NYCH3"] }],
          errors: ["Hash Rego API parse error for MOA2H3"],
          pagination: { kennelPageFetchErrors: 1, kennelPagesStopReason: null, failedKennelSlugs: ["MOA2H3"] },
        }),
      } as never);

      await scrapeSource("src_hr");

      expect(mockReconcile).not.toHaveBeenCalled();
    });

    it("skips reconcile for a source with no per-kennel scope, even if slugs are named", async () => {
      mockGetAdapter.mockReturnValue({
        type: "HTML_SCRAPER",
        fetch: vi.fn().mockResolvedValue({
          events: [{ date: "2026-02-14", kennelTags: ["NYCH3"] }],
          errors: [],
          pagination: { kennelPageFetchErrors: 1, kennelPagesStopReason: null, failedKennelSlugs: ["NYCH3"] },
        }),
      } as never);

      await scrapeSource("src_1");

      expect(mockReconcile).not.toHaveBeenCalled();
    });
  });

  // #1771 — config-driven slug-map sources (HashStats) must scope reconcile to
  // the kennels named in kennelSlugMap. Otherwise scrapedKennelIds stays
  // undefined and reconcile evaluates every linked kennel, false-cancelling the
  // sole-source events of a linked kennel the map omits.
  describe("kennelSlugMap reconcile scoping", () => {
    const consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    afterEach(() => consoleWarnSpy.mockClear());

    it("scopes reconcile to mapped kennels, excluding omitted linked kennels", async () => {
      const slugMapSource = {
        id: "src_hs", type: "HTML_SCRAPER", url: "https://hashingstats.com/SCH4",
        config: { kennelSlugMap: { sch4: "SCH4" } },
      };
      mockSourceFind.mockResolvedValue(slugMapSource as never);
      // The source is linked to TWO kennels but the map only covers sch4.
      mockSourceKennelFind.mockResolvedValue([
        { kennelId: "k_sch4", kennel: { kennelCode: "sch4" } },
        { kennelId: "k_qch4", kennel: { kennelCode: "qch4" } },
      ] as never);
      mockGetAdapter.mockReturnValue({
        type: "HTML_SCRAPER",
        fetch: vi.fn().mockResolvedValue({
          events: [{ date: "2026-02-14", kennelTags: ["sch4"] }],
          errors: [],
        }),
      });

      await scrapeSource("src_hs");

      expect(mockSourceKennelFind).toHaveBeenCalledWith(
        expect.objectContaining({ where: { sourceId: "src_hs" } }),
      );
      // reconcile scoped to ONLY the mapped kennel (k_sch4), never k_qch4.
      expect(mockReconcile).toHaveBeenCalledWith(
        "src_hs",
        expect.any(Array),
        expect.any(Number),
        ["k_sch4"],
        false,
        expect.objectContaining({ allowMassCancel: false }),
      );
    });

    it("fails closed (skips reconcile) when the map matches no linked SourceKennel", async () => {
      const slugMapSource = {
        id: "src_hs2", type: "HTML_SCRAPER", url: "https://hashingstats.com/SCH4",
        config: { kennelSlugMap: { sch4: "SCH4" } },
      };
      mockSourceFind.mockResolvedValue(slugMapSource as never);
      // Drift: the only linked kennel's code doesn't appear in the map.
      mockSourceKennelFind.mockResolvedValue([
        { kennelId: "k_other", kennel: { kennelCode: "qch4" } },
      ] as never);
      mockGetAdapter.mockReturnValue({
        type: "HTML_SCRAPER",
        fetch: vi.fn().mockResolvedValue({
          events: [{ date: "2026-02-14", kennelTags: ["sch4"] }],
          errors: [],
        }),
      });

      await scrapeSource("src_hs2");

      // An empty scope must NOT reconcile (that would fall back to all linked).
      expect(mockReconcile).not.toHaveBeenCalled();
    });
  });

  // #1739 — silentlySkipPatterns drops known source pollution at the ingest
  // boundary, before events become RawEvents and before the reconciler runs.
  describe("silentlySkipPatterns", () => {
    const consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    afterEach(() => consoleWarnSpy.mockClear());

    it("drops matched events before processRawEvents — no merge, no mismatch", async () => {
      const skipSource = {
        id: "src_skip", type: "GOOGLE_CALENDAR", url: "abqh3@group.calendar.google.com",
        config: { silentlySkipPatterns: [{ pattern: "^LYNNE OFF$", field: "title" }] },
      };
      mockSourceFind.mockResolvedValueOnce(skipSource as never);
      mockGetAdapter.mockReturnValueOnce({
        type: "GOOGLE_CALENDAR",
        fetch: vi.fn().mockResolvedValue({
          events: [
            { date: "2026-05-29", kennelTags: ["abqh3"], title: "LYNNE OFF" },
            { date: "2026-05-30", kennelTags: ["abqh3"], title: "Red Dress Run #42" },
          ],
          errors: [],
        }),
      } as never);

      await scrapeSource("src_skip");

      // The merge pipeline only ever sees the real event — the phantom never
      // becomes a RawEvent and so can never raise SOURCE_KENNEL_MISMATCH.
      expect(mockProcessRaw).toHaveBeenCalledWith("src_skip", [
        expect.objectContaining({ title: "Red Dress Run #42" }),
      ]);
      const merged = mockProcessRaw.mock.calls[0][1] as Array<{ title?: string }>;
      expect(merged.some((e) => e.title === "LYNNE OFF")).toBe(false);
      // Nor does reconcile: a dropped row must not pass for an upcoming run
      // the source listed (hasNoUpcomingCoverage).
      expect(mockReconcile.mock.calls[0][1]).toEqual([expect.objectContaining({ title: "Red Dress Run #42" })]);
    });

    it("records a PII-safe silentlySkipped diagnostic (no raw location value)", async () => {
      const skipSource = {
        id: "src_skip2", type: "GOOGLE_SHEETS", url: "https://docs.google.com/sheet",
        config: { silentlySkipPatterns: [{ pattern: String.raw`\bno\s+run\b`, field: "location" }] },
      };
      mockSourceFind.mockResolvedValueOnce(skipSource as never);
      mockGetAdapter.mockReturnValueOnce({
        type: "GOOGLE_SHEETS",
        fetch: vi.fn().mockResolvedValue({
          events: [{ date: "2026-06-01", kennelTags: ["hibiscus-h3"], location: "Kings B'day, no run , Yours" }],
          errors: [],
        }),
      } as never);

      await scrapeSource("src_skip2");

      expect(mockProcessRaw).toHaveBeenCalledWith("src_skip2", []);
      const updateData = mockLogUpdate.mock.calls[0][0] as { data: Record<string, unknown> };
      const diag = updateData.data.diagnosticContext as { silentlySkipped: { skipped: number; samples: unknown[] } };
      expect(diag.silentlySkipped.skipped).toBe(1);
      expect(diag.silentlySkipped.samples[0]).toMatchObject({ field: "location", date: "2026-06-01" });
      // PII hygiene: the raw location value is never serialized into diagnostics.
      expect(JSON.stringify(diag.silentlySkipped)).not.toContain("Kings B'day");
    });
  });

  // Regression for #1053-1056. Both `after()` and `revalidateTag()` need a
  // Next.js request scope. When something (Vercel cold-start race, library
  // wrapping a Promise chain, etc.) breaks AsyncLocalStorage tracking they
  // throw, and we used to bubble that into the outer catch and mark the
  // entire scrape FAILED — even though merge had already persisted the
  // events. Now they're best-effort.
  describe("post-merge housekeeping resilience", () => {
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    afterEach(() => {
      consoleErrorSpy.mockClear();
      consoleWarnSpy.mockClear();
    });

    it("does not mark scrape FAILED when revalidateTag throws", async () => {
      vi.mocked(revalidateTag).mockImplementationOnce(() => {
        throw new Error("Invariant: static generation store missing in revalidateTag hareline:events");
      });

      const result = await scrapeSource("src_1");
      expect(result.success).toBe(true);
      expect(consoleWarnSpy).toHaveBeenCalledWith(
        expect.stringContaining("revalidateTag(hareline:events) skipped"),
        expect.any(Error),
      );
    });

    it("does not mark scrape FAILED when after() throws", async () => {
      mockProcessRaw.mockResolvedValueOnce({
        ...fakeMergeResult,
        createdEventIds: ["evt_1"],
      });
      vi.mocked(after).mockImplementationOnce(() => {
        throw new Error("`after` was called outside a request scope");
      });

      const result = await scrapeSource("src_1");
      expect(result.success).toBe(true);
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        expect.stringContaining("post-merge IndexNow ping"),
        expect.any(Error),
      );
    });
  });
});

describe("buildKennelCodesBySlug", () => {
  it("upper-cases slugs and maps each to its kennelCode", () => {
    expect(buildKennelCodesBySlug([
      { slug: "ChiH3", kennelCode: "ch3" },
      { slug: "FCH3", kennelCode: "flour-city" },
    ])).toEqual({ CHIH3: "ch3", FCH3: "flour-city" });
  });

  it("leaves out a slug linked to two kennels instead of guessing", () => {
    expect(buildKennelCodesBySlug([
      { slug: "TH3", kennelCode: "th3" },
      { slug: "th3", kennelCode: "t3h3-va" },
      { slug: "EWH3", kennelCode: "ewh3" },
      { slug: "ewh3", kennelCode: "ewh3" },
    ])).toEqual({ EWH3: "ewh3" });
  });
});
