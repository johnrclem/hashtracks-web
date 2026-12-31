import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { buildRawEvent } from "@/test/factories";
import { toIsoDateString } from "@/lib/date";
import type { RawEventData } from "@/adapters/types";

vi.mock("@/lib/db", () => ({
  prisma: {
    sourceKennel: { findMany: vi.fn() },
    event: { findMany: vi.fn(), updateMany: vi.fn() },
    rawEvent: { groupBy: vi.fn(), findMany: vi.fn() },
    scrapeLog: { findFirst: vi.fn(), findMany: vi.fn() },
    $executeRaw: vi.fn(),
  },
}));

vi.mock("./kennel-resolver", () => ({
  resolveKennelTag: vi.fn(),
}));

import { prisma } from "@/lib/db";
import { resolveKennelTag } from "./kennel-resolver";
import {
  reconcileStaleEvents,
  shouldBlockMassCancel,
  isPastOutsideCoverage,
  hasNoUpcomingCoverage,
  wasListedAfterItsDay,
  protectedByOtherSources,
  findMovedRuns,
  sourcesThatFollowedMove,
  markedCancelledIn,
  MASS_CANCEL_MIN,
  type RunIdentity,
} from "./reconcile";

const mockSourceKennelFind = vi.mocked(prisma.sourceKennel.findMany);
const mockEventFindMany = vi.mocked(prisma.event.findMany);
const mockEventUpdateMany = vi.mocked(prisma.event.updateMany);
const mockRawEventGroupBy = vi.mocked(prisma.rawEvent.groupBy);
const mockRawEventFindMany = vi.mocked(prisma.rawEvent.findMany);
const mockScrapeLogFindFirst = vi.mocked(prisma.scrapeLog.findFirst);

/** Backing rows: each event also has a RawEvent from another, enabled source. */
function otherSource(...eventIds: string[]) {
  return eventIds.map((eventId) => ({
    eventId, sourceId: "src_other", source: { enabled: true, replacedById: null },
  })) as never;
}
const mockResolve = vi.mocked(resolveKennelTag);

/**
 * Build a minimal canonical Event shape for Prisma `findMany` mocks.
 * Default `sourceUrl` matches the most common scraped URL in these tests;
 * pass overrides to distinguish double-header slots or null-out fields.
 */
function mockEvent(
  id: string,
  kennelId: string,
  dateStr: string,
  overrides: {
    sourceUrl?: string | null;
    startTime?: string | null;
    title?: string | null;
    runNumber?: number | null;
    parentEventId?: string | null;
  } = {},
) {
  return {
    id,
    kennelId,
    date: new Date(`${dateStr}T12:00:00Z`),
    sourceUrl: "https://hashnyc.com",
    ...overrides,
  };
}

/** `n` weekly candidates for kennel_1, `stepDays` apart from `start` (UTC noon). */
function weeklyCandidates(n: number, start: string, stepDays = 7, idPrefix = "evt_") {
  const startMs = new Date(`${start}T12:00:00Z`).getTime();
  return Array.from({ length: n }, (_, i) =>
    mockEvent(
      `${idPrefix}${i}`,
      "kennel_1",
      toIsoDateString(new Date(startMs + i * stepDays * 86_400_000)),
    ),
  );
}

/**
 * Pin "now" before every fixture date (all 2026) so the suite keeps testing
 * slot matching rather than the past-side coverage guard, whatever the wall
 * clock says. The guard has its own describe block with its own clock.
 */
const SUITE_NOW = new Date("2025-12-01T00:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(SUITE_NOW);
  vi.clearAllMocks();
  mockSourceKennelFind.mockResolvedValue([{ kennelId: "kennel_1" }] as never);
  mockResolve.mockResolvedValue({ kennelId: "kennel_1", matched: true });
  mockEventUpdateMany.mockResolvedValue({ count: 0 } as never);
  mockRawEventFindMany.mockResolvedValue([] as never);
  mockScrapeLogFindFirst.mockResolvedValue(null);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("reconcileStaleEvents", () => {
  it("cancels sole-source events not in current scrape", async () => {
    const scrapedEvents = [
      buildRawEvent({ date: "2026-02-14", kennelTags: ["BoBBH3" ]}),
    ];

    // DB has two events for kennel_1, but scrape only returned one date
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-02-14"),
      mockEvent("evt_2", "kennel_1", "2026-02-21"),
    ] as never);

    // No orphaned events have RawEvents from other sources

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    expect(result.cancelled).toBe(1);
    expect(result.cancelledEventIds).toEqual(["evt_2"]);
    expect(mockEventUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["evt_2"] } },
      data: { status: "CANCELLED" },
    });
  });

  it("preserves multi-source events when one source removes them", async () => {
    const scrapedEvents = [
      buildRawEvent({ date: "2026-02-14", kennelTags: ["BoBBH3" ]}),
    ];

    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-02-14"),
      mockEvent("evt_2", "kennel_1", "2026-02-21"),
    ] as never);

    // evt_2 has RawEvents from another source
    mockRawEventFindMany.mockResolvedValueOnce(otherSource("evt_2"));

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    expect(result.cancelled).toBe(0);
    expect(result.cancelledEventIds).toEqual([]);
    expect(mockEventUpdateMany).not.toHaveBeenCalled();
  });

  it("#2233 — a merged calendar+sheet canonical survives when one source stops emitting it", async () => {
    // After the cross-source merge fix, a calendar stub and a sheet run collapse
    // onto ONE canonical carrying RawEvents from BOTH sources. When the CALENDAR
    // source's scrape no longer lists that date, reconcile sees the canonical as
    // orphaned for the calendar — but the sheet RawEvent keeps it alive. (Without
    // the multi-source guard a dedup change could false-cancel the shared event.)
    const calendarScrape = [
      buildRawEvent({ date: "2026-02-14", kennelTags: ["BoBBH3"] }),
    ];

    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_present", "kennel_1", "2026-02-14"),
      mockEvent("evt_merged", "kennel_1", "2026-02-21"), // calendar dropped this date
    ] as never);

    // evt_merged still has a RawEvent from the hareline sheet source.
    mockRawEventFindMany.mockResolvedValueOnce(otherSource("evt_merged"));

    const result = await reconcileStaleEvents("src_calendar", calendarScrape, 90);

    expect(result.cancelled).toBe(0);
    expect(result.multiSourcePreserved).toBe(1);
    expect(mockEventUpdateMany).not.toHaveBeenCalled();
  });

  it("does not cancel events that match scraped dates", async () => {
    const scrapedEvents = [
      buildRawEvent({ date: "2026-02-14", kennelTags: ["BoBBH3" ]}),
      buildRawEvent({ date: "2026-02-21", kennelTags: ["BoBBH3" ]}),
    ];

    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-02-14"),
      mockEvent("evt_2", "kennel_1", "2026-02-21"),
    ] as never);

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    expect(result.cancelled).toBe(0);
    expect(mockRawEventFindMany).not.toHaveBeenCalled();
  });

  it("returns zero when no kennels are linked to the source", async () => {
    mockSourceKennelFind.mockResolvedValueOnce([] as never);

    const result = await reconcileStaleEvents("src_1", [buildRawEvent()], 90);

    expect(result.cancelled).toBe(0);
    expect(mockEventFindMany).not.toHaveBeenCalled();
  });

  it("returns zero when no orphaned events exist", async () => {
    mockEventFindMany.mockResolvedValueOnce([] as never);

    const result = await reconcileStaleEvents("src_1", [buildRawEvent()], 90);

    expect(result.cancelled).toBe(0);
    expect(mockRawEventFindMany).not.toHaveBeenCalled();
  });

  it("skips events with unresolved kennel tags in scrape results", async () => {
    // First call: unresolved tag, second call: resolved
    mockResolve
      .mockResolvedValueOnce({ kennelId: null, matched: false })
      .mockResolvedValueOnce({ kennelId: "kennel_1", matched: true });

    const scrapedEvents = [
      buildRawEvent({ date: "2026-02-14", kennelTags: ["Unknown" ]}),
      buildRawEvent({ date: "2026-02-21", kennelTags: ["BoBBH3" ]}),
    ];

    // DB has both dates
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-02-14"),
      mockEvent("evt_2", "kennel_1", "2026-02-21"),
    ] as never);

    // evt_1 is orphaned because the unresolved tag didn't add "kennel_1:2026-02-14" to the set

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    // evt_1 is orphaned (kennel_1:2026-02-14 not in scraped set due to unresolved tag)
    expect(result.cancelled).toBe(1);
    expect(result.cancelledEventIds).toEqual(["evt_1"]);
  });

  it("handles multiple kennels linked to one source", async () => {
    mockSourceKennelFind.mockResolvedValueOnce([
      { kennelId: "kennel_1" },
      { kennelId: "kennel_2" },
    ] as never);

    mockResolve
      .mockResolvedValueOnce({ kennelId: "kennel_1", matched: true })
      .mockResolvedValueOnce({ kennelId: "kennel_2", matched: true });

    const scrapedEvents = [
      buildRawEvent({ date: "2026-02-14", kennelTags: ["BoBBH3" ]}),
      buildRawEvent({ date: "2026-02-14", kennelTags: ["BoH3" ]}),
    ];

    // DB has events for both kennels, plus an extra for kennel_2
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-02-14"),
      mockEvent("evt_2", "kennel_2", "2026-02-14"),
      mockEvent("evt_3", "kennel_2", "2026-02-21"),
    ] as never);

    // evt_3 has no other sources

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    expect(result.cancelled).toBe(1);
    expect(result.cancelledEventIds).toEqual(["evt_3"]);
  });

  it("preserves events when scrape re-emits same (kennel,date) with different sourceUrl", async () => {
    // Regression: some adapters emit upcoming rows under one URL and past rows
    // under another (per-event detail pages, year archives, separate upcoming
    // vs. past sections). When the canonical Event was created with the upcoming
    // URL but the next scrape finds the same run under a different URL, the
    // match key must still collapse on (kennelId, date) — merge pipeline
    // identity — so the event is NOT orphaned.
    const scrapedEvents = [
      buildRawEvent({
        date: "2026-02-14",
        kennelTags: ["BoBBH3"],
        sourceUrl: "https://example.com/past/detail?id=123",
      }),
    ];

    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-02-14", {
        sourceUrl: "https://example.com/upcoming",
      }),
    ] as never);

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    expect(result.cancelled).toBe(0);
    expect(result.cancelledEventIds).toEqual([]);
    expect(mockEventUpdateMany).not.toHaveBeenCalled();
    expect(mockRawEventFindMany).not.toHaveBeenCalled();
  });

  it("cancels one half of a double-header when only the other is returned", async () => {
    // Regression complement to the single-slot URL-drift fix: when a slot has
    // TWO canonical Events (genuine double-header, distinguished by sourceUrl
    // in the merge pipeline) and the scrape returns only one of them, the
    // missing member must still be cancelled. Collapsing the reconcile key to
    // (kennelId, date) alone would treat both as present because one URL hit
    // the slot — disambiguation by sourceUrl is required when N>1.
    mockResolve
      .mockResolvedValueOnce({ kennelId: "kennel_1", matched: true });

    const scrapedEvents = [
      buildRawEvent({
        date: "2026-03-08",
        kennelTags: ["BoH3"],
        sourceUrl: "https://example.com/trail-a",
      }),
    ];

    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-03-08", { sourceUrl: "https://example.com/trail-a" }),
      mockEvent("evt_2", "kennel_1", "2026-03-08", { sourceUrl: "https://example.com/trail-b" }),
    ] as never);

    // evt_2 has no RawEvents from other sources

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    expect(result.cancelled).toBe(1);
    expect(result.cancelledEventIds).toEqual(["evt_2"]);
    expect(mockEventUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["evt_2"] } },
      data: { status: "CANCELLED" },
    });
  });

  it("preserves all canonicals in a double-header slot when a scraped row has no distinguishing fields", async () => {
    // Regression: if an adapter emits a bare (kennel, date) row with no
    // sourceUrl/startTime/title into a double-header slot, the merge cascade
    // has nothing to bind on. Rather than orphan both canonicals (which would
    // cascade to a false double-cancellation), reconcile preserves the whole
    // slot — the scrape proves *some* run happened that day, even if we can't
    // tell which. Mirrors the "favor preservation on ambiguous matches" design.
    mockResolve.mockResolvedValueOnce({ kennelId: "kennel_1", matched: true });

    const scrapedEvents = [
      buildRawEvent({
        date: "2026-03-08",
        kennelTags: ["BoH3"],
        sourceUrl: undefined,
        startTime: undefined,
        title: undefined,
      }),
    ];

    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-03-08", { sourceUrl: "https://example.com/trail-a", startTime: "10:30", title: "Morning Trail" }),
      mockEvent("evt_2", "kennel_1", "2026-03-08", { sourceUrl: "https://example.com/trail-b", startTime: "14:30", title: "Afternoon Trail" }),
    ] as never);

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    expect(result.cancelled).toBe(0);
    expect(result.cancelledEventIds).toEqual([]);
    expect(mockEventUpdateMany).not.toHaveBeenCalled();
    expect(mockRawEventFindMany).not.toHaveBeenCalled();
  });

  it("matches when adapter emits ISO timestamp instead of YYYY-MM-DD (slot-key normalization)", async () => {
    // Regression for GH #864. RawEventData.date is documented as "YYYY-MM-DD"
    // but nothing enforced it at the reconcile key-build site. If an adapter
    // (e.g. one layering over the WordPress REST API) leaked an ISO timestamp
    // like "2026-02-14T15:00:00" here, the scraped-side key would no longer
    // match the DB-side key (built from Event.date.toISOString().split("T")[0]),
    // and the canonical would look orphaned and get cancelled.
    const scrapedEvents = [
      buildRawEvent({
        // Cast through unknown because the type says YYYY-MM-DD — this is the
        // adapter-bug scenario we're protecting against.
        date: "2026-02-14T15:00:00Z" as unknown as string,
        kennelTags: ["BoBBH3"],
      }),
    ];

    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-02-14"),
    ] as never);

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    expect(result.cancelled).toBe(0);
    expect(mockEventUpdateMany).not.toHaveBeenCalled();
  });

  it("accepts merge-compatible loose date forms without suppressing the kennel", async () => {
    // Codex adversarial-review catch: an earlier cut of toIsoDateString rejected
    // "2026-2-14" and "2026-02-14 15:00:00" via a strict regex gate. Merge
    // (parseUtcNoonDate) still accepts those forms, so a strict reconcile would
    // suppress the kennel and silently disable stale-event cleanup — strictly
    // worse than the GH #864 mismatch this hardening was supposed to fix.
    const scrapedEvents = [
      buildRawEvent({
        date: "2026-2-14 15:00:00" as unknown as string,
        kennelTags: ["BoBBH3"],
      }),
    ];

    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-02-14"),
    ] as never);

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    expect(result.cancelled).toBe(0);
    expect(result.kennelsSuppressedForBadDate).toEqual([]);
    expect(mockEventUpdateMany).not.toHaveBeenCalled();
  });

  it("uses literal-date semantics on offset timestamps (matches merge's parseUtcNoonDate)", async () => {
    // Regression for GH #864. Merge's parseUtcNoonDate splits on "-" and
    // parseInts the components, so "2026-02-14T23:30:00-05:00" binds the
    // canonical to Feb 14 (not Feb 15, even though the offset rolls it into
    // Feb 15 UTC). Reconcile must key the same way, or it would orphan the
    // row merge just wrote — the exact bug this hardening prevents.
    const scrapedEvents = [
      buildRawEvent({
        date: "2026-02-14T23:30:00-05:00" as unknown as string,
        kennelTags: ["BoBBH3"],
      }),
    ];

    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-02-14"),
    ] as never);

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    expect(result.cancelled).toBe(0);
    expect(mockEventUpdateMany).not.toHaveBeenCalled();
  });

  it("suppresses cancellations for a kennel when any scraped row has an unparseable date", async () => {
    // Reconcile runs AFTER merge has written canonicals. Naively skipping a
    // malformed row from scrapedBySlot would leave its canonical orphaned and
    // flip it to CANCELLED — strictly worse than the original mismatch bug.
    // Fail-safe shape: if ANY scraped row for kennel K has a bad date, suppress
    // cancellations for every canonical of K this run. Other kennels reconcile
    // normally.
    mockResolve.mockResolvedValueOnce({ kennelId: "kennel_1", matched: true });

    const scrapedEvents = [
      buildRawEvent({
        // Sole scraped row for kennel_1; date is garbage. Without the safeguard,
        // any canonical of kennel_1 would look orphaned and get cancelled.
        date: "not-a-date" as unknown as string,
        kennelTags: ["BoBBH3"],
      }),
    ];

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    expect(result.cancelled).toBe(0);
    expect(mockEventUpdateMany).not.toHaveBeenCalled();
    // kennel_1 was excluded from scope, so no candidates query was issued.
    expect(mockEventFindMany).not.toHaveBeenCalled();
    expect(result.candidatesExamined).toBe(0);
    expect(result.totalLinkedKennels).toBe(1);
    // The degraded state is surfaced in the return shape, not just console.
    expect(result.kennelsSuppressedForBadDate).toEqual(["kennel_1"]);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("unparseable date"),
    );
    warnSpy.mockRestore();
  });

  it("still cancels stale events for unaffected kennels when a different kennel has an unparseable date", async () => {
    // Blast-radius check: one kennel's parse failure must not suppress
    // reconciliation for another kennel in the same scrape.
    mockSourceKennelFind.mockResolvedValueOnce([
      { kennelId: "kennel_1" },
      { kennelId: "kennel_2" },
    ] as never);
    mockResolve
      .mockResolvedValueOnce({ kennelId: "kennel_1", matched: true })  // bad date
      .mockResolvedValueOnce({ kennelId: "kennel_2", matched: true }); // valid

    const scrapedEvents = [
      buildRawEvent({
        date: "not-a-date" as unknown as string,
        kennelTags: ["BoBBH3"],
      }),
      buildRawEvent({
        date: "2026-02-14",
        kennelTags: ["Kennel2"],
      }),
    ];

    // Candidates query is scoped to unaffected kennels only (kennel_2).
    // kennel_2's Feb 21 canonical has no scrape hit → should cancel.
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_stale", "kennel_2", "2026-02-21"),
    ] as never);


    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    // The candidates query should have excluded kennel_1 (the tainted one).
    expect(mockEventFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          kennelId: { in: ["kennel_2"] },
        }),
      }),
    );
    expect(result.cancelled).toBe(1);
    expect(result.cancelledEventIds).toEqual(["evt_stale"]);
    // kennel_1 appears in the suppression list but kennel_2 still reconciled.
    expect(result.kennelsSuppressedForBadDate).toEqual(["kennel_1"]);
    warnSpy.mockRestore();
  });

  it("preserves double-header member when URL drifts but startTime still matches", async () => {
    // Regression: merge's same-day cascade is URL → startTime → title. When an
    // adapter re-emits an afternoon double-header member under a new URL but
    // with the same startTime, merge updates the existing canonical. Reconcile
    // must mirror that cascade so it doesn't orphan the row merge would touch.
    mockResolve
      .mockResolvedValueOnce({ kennelId: "kennel_1", matched: true })
      .mockResolvedValueOnce({ kennelId: "kennel_1", matched: true });

    const scrapedEvents = [
      buildRawEvent({
        date: "2026-03-08",
        kennelTags: ["BoH3"],
        sourceUrl: "https://example.com/trail-a",
        startTime: "10:30",
      }),
      buildRawEvent({
        date: "2026-03-08",
        kennelTags: ["BoH3"],
        // URL drifted from trail-b to a per-event detail page
        sourceUrl: "https://example.com/detail?id=999",
        startTime: "14:30",
      }),
    ];

    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-03-08", { sourceUrl: "https://example.com/trail-a", startTime: "10:30", title: null }),
      mockEvent("evt_2", "kennel_1", "2026-03-08", { sourceUrl: "https://example.com/trail-b", startTime: "14:30", title: null }),
    ] as never);

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    expect(result.cancelled).toBe(0);
    expect(mockEventUpdateMany).not.toHaveBeenCalled();
    expect(mockRawEventFindMany).not.toHaveBeenCalled();
  });

  it("restricts candidates to canonical rows only", async () => {
    // Regression: non-canonical audit rows (merge-conflict shadows) must not
    // be treated as double-header peers of the canonical row. Here the test
    // just verifies the Prisma query includes `isCanonical: true`.
    mockEventFindMany.mockResolvedValueOnce([] as never);

    await reconcileStaleEvents("src_1", [buildRawEvent()], 90);

    expect(mockEventFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isCanonical: true }),
      }),
    );
  });

  it("does not cancel same-day events when both present in scrape", async () => {
    const scrapedEvents = [
      buildRawEvent({ date: "2026-03-08", kennelTags: ["BoH3"], sourceUrl: "https://example.com/trail-a" }),
      buildRawEvent({ date: "2026-03-08", kennelTags: ["BoH3"], sourceUrl: "https://example.com/trail-b" }),
    ];

    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-03-08", { sourceUrl: "https://example.com/trail-a" }),
      mockEvent("evt_2", "kennel_1", "2026-03-08", { sourceUrl: "https://example.com/trail-b" }),
    ] as never);

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    expect(result.cancelled).toBe(0);
    expect(mockRawEventFindMany).not.toHaveBeenCalled();
  });

  it("scopes reconciliation to scrapedKennelIds subset when provided", async () => {
    // Source has two linked kennels, but only kennel_1 was scraped
    mockSourceKennelFind.mockResolvedValueOnce([
      { kennelId: "kennel_1" },
      { kennelId: "kennel_2" },
    ] as never);

    mockResolve.mockResolvedValueOnce({ kennelId: "kennel_1", matched: true });

    const scrapedEvents = [
      buildRawEvent({ date: "2026-02-14", kennelTags: ["BoBBH3" ]}),
    ];

    // DB returns events for both kennels in the window (scoped to kennel_1 only)
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-02-14"),
      mockEvent("evt_2", "kennel_1", "2026-02-21"),
    ] as never);

    // evt_2 is orphaned and sole-source

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90, ["kennel_1"]);

    // Only kennel_1 events are in scope; evt_2 is cancelled
    expect(result.cancelled).toBe(1);
    expect(result.cancelledEventIds).toEqual(["evt_2"]);
    // kennelsInScope reflects the subset; totalLinkedKennels reflects the full set
    expect(result.kennelsInScope).toBe(1);
    expect(result.totalLinkedKennels).toBe(2);

    // Verify the DB query was scoped to kennel_1 only (not kennel_2)
    expect(mockEventFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          kennelId: { in: ["kennel_1"] },
        }),
      }),
    );
  });

  it("cancels multiple orphaned events in one batch", async () => {
    const scrapedEvents = [
      buildRawEvent({ date: "2026-02-14", kennelTags: ["BoBBH3" ]}),
    ];

    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-02-14"),
      mockEvent("evt_2", "kennel_1", "2026-02-21"),
      mockEvent("evt_3", "kennel_1", "2026-02-28"),
    ] as never);

    // Both orphaned events are sole-source (no other sources)

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    expect(result.cancelled).toBe(2);
    expect(result.cancelledEventIds).toEqual(["evt_2", "evt_3"]);
    expect(mockEventUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["evt_2", "evt_3"] } },
      data: { status: "CANCELLED" },
    });
  });

  it("scopes to scrapedKennelIds when provided — unscraped kennels untouched", async () => {
    // Two kennels linked to the source
    mockSourceKennelFind.mockResolvedValueOnce([
      { kennelId: "kennel_1" },
      { kennelId: "kennel_2" },
    ] as never);

    mockResolve.mockResolvedValue({ kennelId: "kennel_1", matched: true });

    const scrapedEvents = [
      buildRawEvent({ date: "2026-02-14", kennelTags: ["BoBBH3" ]}),
    ];

    // DB has events for both kennels — kennel_2's event would be orphaned
    // if we reconciled all linked kennels, but we only scraped kennel_1
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-02-14"),
    ] as never);

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90, ["kennel_1"]);

    // Only kennel_1 was in scope, so the query should use { in: ["kennel_1"] }
    expect(mockEventFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          kennelId: { in: ["kennel_1"] },
        }),
      }),
    );
    expect(result.cancelled).toBe(0);
    expect(result.kennelsInScope).toBe(1);
    expect(result.totalLinkedKennels).toBe(2);
  });

  it("falls back to all linked kennels when scrapedKennelIds is undefined", async () => {
    mockSourceKennelFind.mockResolvedValueOnce([
      { kennelId: "kennel_1" },
      { kennelId: "kennel_2" },
    ] as never);

    mockResolve.mockResolvedValue({ kennelId: "kennel_1", matched: true });

    const scrapedEvents = [
      buildRawEvent({ date: "2026-02-14", kennelTags: ["BoBBH3" ]}),
    ];

    mockEventFindMany.mockResolvedValueOnce([] as never);

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    expect(mockEventFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          kennelId: { in: ["kennel_1", "kennel_2"] },
        }),
      }),
    );
    expect(result.kennelsInScope).toBe(2);
    expect(result.totalLinkedKennels).toBe(2);
  });

  it("ignores scrapedKennelIds not linked to source (intersection)", async () => {
    mockSourceKennelFind.mockResolvedValueOnce([
      { kennelId: "kennel_1" },
    ] as never);

    mockResolve.mockResolvedValue({ kennelId: "kennel_1", matched: true });

    const scrapedEvents = [
      buildRawEvent({ date: "2026-02-14", kennelTags: ["BoBBH3" ]}),
    ];

    mockEventFindMany.mockResolvedValueOnce([] as never);

    // Pass kennel_99 which is NOT linked — should be filtered out
    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90, ["kennel_1", "kennel_99"]);

    expect(mockEventFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          kennelId: { in: ["kennel_1"] },
        }),
      }),
    );
    expect(result.kennelsInScope).toBe(1);
  });

  it("returns diagnostic fields in result", async () => {
    mockSourceKennelFind.mockResolvedValueOnce([
      { kennelId: "kennel_1" },
      { kennelId: "kennel_2" },
    ] as never);

    mockResolve.mockResolvedValue({ kennelId: "kennel_1", matched: true });

    const scrapedEvents = [
      buildRawEvent({ date: "2026-02-14", kennelTags: ["BoBBH3" ]}),
    ];

    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("evt_1", "kennel_1", "2026-02-14"),
      mockEvent("evt_2", "kennel_1", "2026-02-21"),
      mockEvent("evt_3", "kennel_2", "2026-02-21"),
    ] as never);

    // evt_3 has another source
    mockRawEventFindMany.mockResolvedValueOnce(otherSource("evt_3"));

    const result = await reconcileStaleEvents("src_1", scrapedEvents, 90);

    expect(result.candidatesExamined).toBe(3);
    expect(result.multiSourcePreserved).toBe(1);
    expect(result.cancelled).toBe(1); // evt_2 only
    expect(result.kennelsInScope).toBe(2);
    expect(result.totalLinkedKennels).toBe(2);
  });

  it("preserves the days-wide past window by default", async () => {
    const now = new Date("2026-04-21T12:00:00Z");
    vi.setSystemTime(now);
    mockEventFindMany.mockResolvedValueOnce([] as never);

    await reconcileStaleEvents("src_1", [buildRawEvent()], 90);

    const call = mockEventFindMany.mock.calls[0][0] as {
      where: { date: { gte: Date; lte: Date } };
    };
    expect(call.where.date.gte).toEqual(new Date(now.getTime() - 90 * 86_400_000));
    expect(call.where.date.lte).toEqual(new Date(now.getTime() + 90 * 86_400_000));
  });

  it("restricts the past side to now when upcomingOnly is true", async () => {
    const now = new Date("2026-04-21T12:00:00Z");
    vi.setSystemTime(now);
    mockEventFindMany.mockResolvedValueOnce([] as never);

    await reconcileStaleEvents("src_1", [buildRawEvent()], 90, undefined, true);

    const call = mockEventFindMany.mock.calls[0][0] as {
      where: { date: { gte: Date; lte: Date } };
    };
    expect(call.where.date.gte).toEqual(now);
    expect(call.where.date.lte).toEqual(new Date(now.getTime() + 90 * 86_400_000));
  });

  it("returns empty result when scrapedKennelIds has no overlap with linked kennels", async () => {
    mockSourceKennelFind.mockResolvedValueOnce([
      { kennelId: "kennel_1" },
    ] as never);

    const result = await reconcileStaleEvents("src_1", [buildRawEvent()], 90, ["kennel_99"]);

    expect(result.cancelled).toBe(0);
    expect(result.kennelsInScope).toBe(0);
    expect(result.totalLinkedKennels).toBe(1);
    expect(mockEventFindMany).not.toHaveBeenCalled();
  });

  it("treats an empty scrapedKennelIds as no kennels, not every linked kennel", async () => {
    mockSourceKennelFind.mockResolvedValueOnce([
      { kennelId: "kennel_1" },
    ] as never);

    const result = await reconcileStaleEvents("src_1", [buildRawEvent()], 90, []);

    expect(result.cancelled).toBe(0);
    expect(result.kennelsInScope).toBe(0);
    expect(mockEventFindMany).not.toHaveBeenCalled();
  });

  describe("mass-cancel circuit breaker", () => {
    /** N weekly CONFIRMED candidates for kennel_1 starting 2026-01-03. */
    function candidates(n: number) {
      return weeklyCandidates(n, "2026-01-03");
    }
    /** Scrape returning only the first `kept` candidate dates. */
    function scrapeFirst(kept: number) {
      return candidates(kept).map((c) =>
        buildRawEvent({ date: toIsoDateString(c.date), kennelTags: ["BoBBH3"] }),
      );
    }
    /** groupBy result: this source backs the first `n` candidates. */
    function ownBacked(n: number) {
      return Array.from({ length: n }, (_, i) => ({ eventId: `evt_${i}` }));
    }

    it("blocks a pass that would cancel >10 events and >30% of this source's candidates", async () => {
      mockEventFindMany.mockResolvedValueOnce(candidates(20) as never);
      mockRawEventGroupBy.mockResolvedValueOnce(ownBacked(20) as never); // denominator: all 20 are ours

      // Scrape still returns 5 of 20 → 15 sole-source orphans (75%).
      const result = await reconcileStaleEvents("src_1", scrapeFirst(5), 90);

      expect(result.cancelled).toBe(0);
      expect(result.cancelledEventIds).toEqual([]);
      expect(result.massCancelBlocked).toEqual({ wouldCancel: 15, candidatesExamined: 20 });
      expect(mockEventUpdateMany).not.toHaveBeenCalled();
      // Denominator query is scoped to this source.
      expect(mockRawEventGroupBy.mock.calls[0][0]).toMatchObject({ where: { sourceId: "src_1" } });
    });

    it("is not diluted by candidates only other sources supply", async () => {
      // 100 CONFIRMED events in the kennel, but this source only backs 20 of
      // them. Losing 15 of its own 20 is 75% — block — even though it is only
      // 15% of everything in the kennel.
      mockEventFindMany.mockResolvedValueOnce(candidates(100) as never);
      // evt_15..evt_99 are backed by other sources → not sole-source orphans.
      mockRawEventFindMany.mockResolvedValueOnce(
        otherSource(...Array.from({ length: 85 }, (_, i) => `evt_${15 + i}`)),
      );
      mockRawEventGroupBy.mockResolvedValueOnce(ownBacked(20) as never);

      const result = await reconcileStaleEvents("src_1", [], 90);

      expect(result.massCancelBlocked).toEqual({ wouldCancel: 15, candidatesExamined: 20 });
      expect(result.cancelled).toBe(0);
    });

    it("applies the same pass when allowMassCancel is set", async () => {
      mockEventFindMany.mockResolvedValueOnce(candidates(20) as never);

      const result = await reconcileStaleEvents(
        "src_1", scrapeFirst(5), 90, undefined, false, { allowMassCancel: true },
      );

      expect(result.cancelled).toBe(15);
      expect(result.massCancelBlocked).toBeUndefined();
      expect(mockEventUpdateMany).toHaveBeenCalledTimes(1);
      // No denominator query when the operator overrode the breaker.
      expect(mockRawEventGroupBy).not.toHaveBeenCalled();
    });

    it("lets small passes through without the extra query", async () => {
      mockEventFindMany.mockResolvedValueOnce(candidates(12) as never);

      // 10 of 12 orphaned (83%) but at the absolute floor → not blocked.
      const result = await reconcileStaleEvents("src_1", scrapeFirst(2), 90);

      expect(result.cancelled).toBe(MASS_CANCEL_MIN);
      expect(result.massCancelBlocked).toBeUndefined();
      expect(mockRawEventGroupBy).not.toHaveBeenCalled();
    });

    it("lets large passes through when they are a small share of the source", async () => {
      mockEventFindMany.mockResolvedValueOnce(candidates(100) as never);
      mockRawEventGroupBy.mockResolvedValueOnce(ownBacked(100) as never);

      // 20 of 100 orphaned (20%) → under the fraction → applied.
      const result = await reconcileStaleEvents("src_1", scrapeFirst(80), 90);

      expect(result.cancelled).toBe(20);
      expect(result.massCancelBlocked).toBeUndefined();
    });

    it("counts only sole-source orphans toward the breaker", async () => {
      mockEventFindMany.mockResolvedValueOnce(candidates(20) as never);
      // 15 orphans, but 10 have another source → only 5 would be cancelled.
      mockRawEventFindMany.mockResolvedValueOnce(
        otherSource(...Array.from({ length: 10 }, (_, i) => `evt_${5 + i}`)),
      );

      const result = await reconcileStaleEvents("src_1", scrapeFirst(5), 90);

      expect(result.cancelled).toBe(5);
      expect(result.multiSourcePreserved).toBe(10);
      expect(result.massCancelBlocked).toBeUndefined();
    });
  });

  describe("shouldBlockMassCancel", () => {
    it.each([
      [10, 10, false], // at the floor
      [11, 20, true], // 55%
      [11, 40, false], // 27.5%
      [31, 100, true], // 31%
      [30, 100, false], // exactly 30% is allowed
      [0, 0, false],
    ])("wouldCancel=%i of %i → %s", (wouldCancel, candidates, expected) => {
      expect(shouldBlockMassCancel(wouldCancel, candidates)).toBe(expected);
    });
  });
});

describe("past-side coverage guard", () => {
  // A Saturday; fixtures below are weekly Saturdays around it.
  const NOW = new Date("2026-11-07T18:00:00Z");

  beforeEach(() => {
    vi.setSystemTime(NOW);
    mockRawEventFindMany.mockResolvedValue([] as never);
  });

  it("preserves past runs a forward-only fetch dropped, and still cancels a removed future run", async () => {
    // The page lists only upcoming runs. 10-31 and today's run (11-07, noon
    // UTC, already past at 18:00) fell off after they happened; 11-28 was
    // genuinely removed.
    const scraped = [
      buildRawEvent({ date: "2026-11-14", kennelTags: ["BoBBH3"] }),
      buildRawEvent({ date: "2026-11-21", kennelTags: ["BoBBH3"] }),
    ];
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("past_1", "kennel_1", "2026-10-31"),
      mockEvent("today", "kennel_1", "2026-11-07"),
      mockEvent("up_1", "kennel_1", "2026-11-14"),
      mockEvent("up_2", "kennel_1", "2026-11-21"),
      mockEvent("removed", "kennel_1", "2026-11-28"),
    ] as never);

    const result = await reconcileStaleEvents("src_1", scraped, 90);

    expect(result.cancelledEventIds).toEqual(["removed"]);
    expect(result.pastOutsideCoverage).toBe(2);
    // Only the in-coverage orphan reaches the other-source lookup.
    expect(mockRawEventFindMany.mock.calls[0][0]).toMatchObject({
      where: { eventId: { in: ["removed"] } },
    });
  });

  it("still cancels a past run inside the scrape's coverage (full-history feed)", async () => {
    const scraped = [
      buildRawEvent({ date: "2026-10-17", kennelTags: ["BoBBH3"] }),
      buildRawEvent({ date: "2026-11-14", kennelTags: ["BoBBH3"] }),
    ];
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("kept_past", "kennel_1", "2026-10-17"),
      mockEvent("removed_past", "kennel_1", "2026-10-24"),
      mockEvent("kept_up", "kennel_1", "2026-11-14"),
    ] as never);

    const result = await reconcileStaleEvents("src_1", scraped, 90);

    expect(result.cancelledEventIds).toEqual(["removed_past"]);
    expect(result.pastOutsideCoverage).toBe(0);
  });

  it("judges coverage per kennel on a multi-kennel source", async () => {
    mockSourceKennelFind.mockResolvedValueOnce([
      { kennelId: "kennel_1" },
      { kennelId: "kennel_2" },
    ] as never);
    mockResolve.mockImplementation(async (tag: string) => ({
      kennelId: tag === "K2" ? "kennel_2" : "kennel_1",
      matched: true,
    }));
    // kennel_1's rows reach back to 10-03; kennel_2 only shows upcoming runs.
    const scraped = [
      buildRawEvent({ date: "2026-10-03", kennelTags: ["K1"] }),
      buildRawEvent({ date: "2026-11-14", kennelTags: ["K1"] }),
      buildRawEvent({ date: "2026-11-14", kennelTags: ["K2"] }),
    ];
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("k1_kept", "kennel_1", "2026-10-03"),
      mockEvent("k1_removed", "kennel_1", "2026-10-24"),
      mockEvent("k1_up", "kennel_1", "2026-11-14"),
      mockEvent("k2_dropped", "kennel_2", "2026-10-24"),
      mockEvent("k2_up", "kennel_2", "2026-11-14"),
    ] as never);

    const result = await reconcileStaleEvents("src_1", scraped, 90);

    expect(result.cancelledEventIds).toEqual(["k1_removed"]);
    expect(result.pastOutsideCoverage).toBe(1);
  });

  it("does not let protected past runs trip the mass-cancel breaker", async () => {
    // 20 past weekly runs dropped by a forward-only page: previously a 20/22
    // mass-cancel (blocked, alert filed); now nothing to cancel at all.
    const past = weeklyCandidates(20, "2026-10-31", -7, "past_");
    mockEventFindMany.mockResolvedValueOnce([
      ...past,
      mockEvent("up_1", "kennel_1", "2026-11-14"),
      mockEvent("up_2", "kennel_1", "2026-11-21"),
    ] as never);
    const scraped = [
      buildRawEvent({ date: "2026-11-14", kennelTags: ["BoBBH3"] }),
      buildRawEvent({ date: "2026-11-21", kennelTags: ["BoBBH3"] }),
    ];

    const result = await reconcileStaleEvents("src_1", scraped, 180);

    expect(result.cancelled).toBe(0);
    expect(result.massCancelBlocked).toBeUndefined();
    expect(result.pastOutsideCoverage).toBe(20);
    expect(mockRawEventFindMany).not.toHaveBeenCalled();
    expect(mockEventUpdateMany).not.toHaveBeenCalled();
  });
});

describe("past-side coverage guard: breaker denominator", () => {
  it("leaves protected past runs out of the breaker's denominator", async () => {
    vi.setSystemTime(new Date("2026-11-07T18:00:00Z"));
    // 100 protected past runs + 20 future runs, of which the scrape drops 15.
    const past = weeklyCandidates(100, "2026-10-31", -1, "past_");
    const future = weeklyCandidates(20, "2026-11-14", 7, "up_");
    mockEventFindMany.mockResolvedValueOnce([...past, ...future] as never);
    mockRawEventGroupBy.mockResolvedValueOnce(future.map((c) => ({ eventId: c.id })) as never);
    const scraped = future.slice(0, 5).map((c) =>
      buildRawEvent({ date: toIsoDateString(c.date), kennelTags: ["BoBBH3"] }),
    );

    const result = await reconcileStaleEvents("src_1", scraped, 180);

    expect(result.massCancelBlocked).toEqual({ wouldCancel: 15, candidatesExamined: 20 });
    expect(mockRawEventGroupBy.mock.calls[0][0]).toMatchObject({
      where: { eventId: { in: future.map((c) => c.id) } },
    });
    expect(mockEventUpdateMany).not.toHaveBeenCalled();
  });
});

describe("isPastOutsideCoverage", () => {
  const now = new Date("2026-11-07T18:00:00Z");
  const earliest = new Map([["k1", "2026-10-17"]]);
  const check = (kennelId: string, date: string) =>
    isPastOutsideCoverage(mockEvent("e", kennelId, date), earliest, now);

  it("never protects future events", () => {
    expect(check("k9", "2026-11-14")).toBe(false);
  });

  it("protects past events for a kennel the scrape returned no rows for", () => {
    expect(check("k9", "2026-10-24")).toBe(true);
  });

  it("protects past events older than the kennel's earliest scraped row", () => {
    expect(check("k1", "2026-10-10")).toBe(true);
  });

  it("treats the earliest scraped date itself as covered", () => {
    expect(check("k1", "2026-10-17")).toBe(false);
    expect(check("k1", "2026-10-24")).toBe(false);
  });
});

describe("upcoming-side coverage guard", () => {
  // A Saturday. The #3134 shape: the upcoming page parsed to nothing, the
  // history page still listed past runs, so the scrape looked healthy.
  const NOW = new Date("2026-11-07T04:00:00Z");
  const history = [
    buildRawEvent({ date: "2026-10-24", kennelTags: ["BoBBH3"] }),
    buildRawEvent({ date: "2026-10-31", kennelTags: ["BoBBH3"] }),
  ];
  const historyEvents = [
    mockEvent("past_1", "kennel_1", "2026-10-24"),
    mockEvent("past_2", "kennel_1", "2026-10-31"),
  ];

  beforeEach(() => {
    vi.setSystemTime(NOW);
  });

  it("keeps upcoming runs when the scrape listed only past ones", async () => {
    mockEventFindMany.mockResolvedValueOnce([
      ...historyEvents,
      mockEvent("up_1", "kennel_1", "2026-11-14"),
      mockEvent("up_2", "kennel_1", "2026-11-21"),
    ] as never);

    const result = await reconcileStaleEvents("src_1", history, 90);

    expect(result.cancelled).toBe(0);
    expect(result.keptNoUpcomingRow).toBe(2);
    expect(result.keptUpcomingKennels).toEqual(["kennel_1"]);
    expect(result.upcomingListedKennels).toEqual([]);
    expect(mockEventUpdateMany).not.toHaveBeenCalled();
  });

  it("cancels a removed upcoming run once the kennel lists any upcoming run", async () => {
    mockEventFindMany.mockResolvedValueOnce([
      ...historyEvents,
      mockEvent("today", "kennel_1", "2026-11-07"),
      mockEvent("removed", "kennel_1", "2026-11-14"),
    ] as never);
    const scraped = [...history, buildRawEvent({ date: "2026-11-07", kennelTags: ["BoBBH3"] })];

    const result = await reconcileStaleEvents("src_1", scraped, 90);

    expect(result.cancelledEventIds).toEqual(["removed"]);
    expect(result.keptNoUpcomingRow).toBe(0);
    expect(result.keptUpcomingKennels).toEqual([]);
    expect(result.upcomingListedKennels).toEqual(["kennel_1"]);
  });

  it("does not count a run held earlier today as an upcoming row", async () => {
    // Seoul, 2026-12-12 16:03 UTC, already the 13th there: the page still
    // featured the day's run and had dropped its whole upcoming list.
    vi.setSystemTime(new Date("2026-12-12T16:03:00Z"));
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("featured", "kennel_1", "2026-12-12"),
      mockEvent("up_1", "kennel_1", "2026-12-19"),
      mockEvent("up_2", "kennel_1", "2026-12-26"),
    ] as never);
    const scraped = [buildRawEvent({ date: "2026-12-12", kennelTags: ["BoBBH3"] })];

    const result = await reconcileStaleEvents("src_1", scraped, 90);

    expect(result.cancelled).toBe(0);
    expect(result.keptNoUpcomingRow).toBe(2);
    expect(result.upcomingListedKennels).toEqual([]);
  });

  it("keeps a run that has just gone by until a row dated after it appears", async () => {
    // The upcoming page has been empty for a week: 11-07 was protected while
    // it was upcoming, and the history page stops at 10-31.
    vi.setSystemTime(new Date("2026-11-09T04:00:00Z"));
    const events = [
      ...historyEvents,
      mockEvent("just_ran", "kennel_1", "2026-11-07"),
    ];
    mockEventFindMany.mockResolvedValueOnce(events as never);

    const gap = await reconcileStaleEvents("src_1", history, 90);

    expect(gap.cancelled).toBe(0);
    expect(gap.keptNoUpcomingRow).toBe(1);
    // Held, but nothing anyone should cancel: the run was probably held.
    expect(gap.keptUpcomingKennels).toEqual([]);

    // The history page moves on to 11-08 without it: a real removal.
    mockEventFindMany.mockResolvedValueOnce(events as never);
    const later = [...history, buildRawEvent({ date: "2026-11-08", kennelTags: ["BoBBH3"] })];

    const closed = await reconcileStaleEvents("src_1", later, 90);

    expect(closed.cancelledEventIds).toEqual(["just_ran"]);
    expect(closed.keptNoUpcomingRow).toBe(0);
  });

  it("still cancels a past run missing from the middle of the history page", async () => {
    mockEventFindMany.mockResolvedValueOnce([
      ...historyEvents,
      mockEvent("removed_past", "kennel_1", "2026-10-28"),
    ] as never);

    const result = await reconcileStaleEvents("src_1", history, 90);

    expect(result.cancelledEventIds).toEqual(["removed_past"]);
    expect(result.keptNoUpcomingRow).toBe(0);
  });

  it("judges coverage per kennel on a multi-kennel source", async () => {
    mockSourceKennelFind.mockResolvedValueOnce([
      { kennelId: "kennel_1" },
      { kennelId: "kennel_2" },
      { kennelId: "kennel_3" },
    ] as never);
    mockResolve.mockImplementation(async (tag: string) => ({
      kennelId: tag === "K2" ? "kennel_2" : "kennel_1",
      matched: true,
    }));
    // kennel_1 lists an upcoming run, kennel_2 only a past one, kennel_3 nothing.
    const scraped = [
      buildRawEvent({ date: "2026-11-14", kennelTags: ["K1"] }),
      buildRawEvent({ date: "2026-10-31", kennelTags: ["K2"] }),
    ];
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("k1_up", "kennel_1", "2026-11-14"),
      mockEvent("k1_removed", "kennel_1", "2026-11-21"),
      mockEvent("k2_up", "kennel_2", "2026-11-14"),
      mockEvent("k3_up", "kennel_3", "2026-11-14"),
    ] as never);

    const result = await reconcileStaleEvents("src_1", scraped, 90);

    expect(result.cancelledEventIds).toEqual(["k1_removed"]);
    expect(result.keptNoUpcomingRow).toBe(2);
    expect(result.keptUpcomingKennels).toEqual(["kennel_2", "kennel_3"]);
    expect(result.upcomingListedKennels).toEqual(["kennel_1"]);
  });

  it("reports the kennels with an upcoming row even when nothing went missing", async () => {
    mockEventFindMany.mockResolvedValueOnce([mockEvent("up_1", "kennel_1", "2026-11-14")] as never);
    const scraped = [buildRawEvent({ date: "2026-11-14", kennelTags: ["BoBBH3"] })];

    const result = await reconcileStaleEvents("src_1", scraped, 90);

    expect(result.upcomingListedKennels).toEqual(["kennel_1"]);
  });

  it("names each kennel once, in a stable order", async () => {
    mockSourceKennelFind.mockResolvedValueOnce([
      { kennelId: "kennel_2" },
      { kennelId: "kennel_1" },
    ] as never);
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("k2_a", "kennel_2", "2026-11-14"),
      mockEvent("k1_a", "kennel_1", "2026-11-14"),
      mockEvent("k2_b", "kennel_2", "2026-11-21"),
    ] as never);

    const result = await reconcileStaleEvents("src_1", history, 90);

    expect(result.keptNoUpcomingRow).toBe(3);
    expect(result.keptUpcomingKennels).toEqual(["kennel_1", "kennel_2"]);
  });

  it("counts only runs it would otherwise have cancelled", async () => {
    // A history-only source beside a primary that lists the upcoming runs:
    // the primary already protects them, so the guard did nothing here.
    mockEventFindMany.mockResolvedValueOnce([
      ...historyEvents,
      mockEvent("up_primary", "kennel_1", "2026-11-14"),
    ] as never);
    mockRawEventFindMany.mockResolvedValueOnce(otherSource("up_primary"));

    const result = await reconcileStaleEvents("src_1", history, 90);

    expect(result.cancelled).toBe(0);
    expect(result.multiSourcePreserved).toBe(1);
    expect(result.keptNoUpcomingRow).toBe(0);
    expect(result.keptUpcomingKennels).toEqual([]);
  });

  it("lets allowMassCancel apply a removal the operator confirmed", async () => {
    mockEventFindMany.mockResolvedValueOnce([
      ...historyEvents,
      mockEvent("up_1", "kennel_1", "2026-11-14"),
    ] as never);

    const result = await reconcileStaleEvents(
      "src_1", history, 90, undefined, undefined, { allowMassCancel: true },
    );

    expect(result.cancelledEventIds).toEqual(["up_1"]);
    expect(result.keptNoUpcomingRow).toBe(0);
    expect(result.keptUpcomingKennels).toEqual([]);
  });

  it("still cancels a run the scrape lists on an earlier date", async () => {
    // #1505 moved from 11-14 up to 11-05 and has been run: the history row
    // for its own page says where it went, so nothing is in doubt.
    const url = "https://example.com/runs/1505";
    const run = { sourceUrl: url, runNumber: 1505 };
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("new_date", "kennel_1", "2026-11-05", run),
      mockEvent("old_date", "kennel_1", "2026-11-14", run),
    ] as never);
    mockRawEventGroupBy.mockResolvedValueOnce([] as never);
    const scraped = [
      ...history,
      buildRawEvent({ date: "2026-11-05", kennelTags: ["BoBBH3"], sourceUrl: url, runNumber: 1505 }),
    ];

    const result = await reconcileStaleEvents("src_1", scraped, 90);

    expect(result.cancelledEventIds).toEqual(["old_date"]);
    expect(result.keptNoUpcomingRow).toBe(0);
  });

  it("leaves a wipe-out above the breaker's threshold to the breaker, which raises the alert", async () => {
    const future = weeklyCandidates(12, "2026-11-14", 7, "up_");
    mockEventFindMany.mockResolvedValueOnce([...historyEvents, ...future] as never);
    mockRawEventGroupBy.mockResolvedValueOnce(
      [...historyEvents, ...future].map((c) => ({ eventId: c.id })) as never,
    );

    const result = await reconcileStaleEvents("src_1", history, 180);

    expect(result.massCancelBlocked).toEqual({ wouldCancel: 12, candidatesExamined: 14 });
    expect(result.keptNoUpcomingRow).toBe(12);
    expect(result.keptUpcomingKennels).toEqual(["kennel_1"]);
    expect(mockEventUpdateMany).not.toHaveBeenCalled();
  });
});

describe("hasNoUpcomingCoverage", () => {
  const latest = new Map([["k_past", "2026-10-31"], ["k_today", "2026-11-07"]]);
  const check = (kennelId: string, date: string, now = "2026-11-07T04:00:00Z") =>
    hasNoUpcomingCoverage(mockEvent("e", kennelId, date), latest, new Date(now));

  it("is true for any run of a kennel the scrape returned no rows for", () => {
    expect(check("k_none", "2026-11-14")).toBe(true);
  });

  it("is true only after the latest row when that row is past", () => {
    expect(check("k_past", "2026-11-14")).toBe(true);
    expect(check("k_past", "2026-11-01")).toBe(true);
    expect(check("k_past", "2026-10-31")).toBe(false);
    expect(check("k_past", "2026-10-24")).toBe(false);
  });

  it("counts a row dated today until noon UTC, like the rest of reconcile", () => {
    expect(check("k_today", "2026-12-26", "2026-11-07T11:59:00Z")).toBe(false);
    expect(check("k_today", "2026-12-26", "2026-11-07T12:01:00Z")).toBe(true);
    expect(check("k_today", "2026-11-07", "2026-11-07T12:01:00Z")).toBe(false);
  });
});

describe("past runs dropped after they were held", () => {
  // jHavelina, Dec 2026: deleting the repeating entry on 12-21 took the runs already held with it.
  const NOW = new Date("2026-12-21T21:00:00Z");
  const STAMP = new Date("2026-12-21T15:00:00Z");
  const POSTED_EARLY = new Date("2026-10-01T00:00:00Z");
  const ev = (id: string, date: string, o: Record<string, unknown> = {}) =>
    ({ ...mockEvent(id, "kennel_1", date), title: null, createdAt: POSTED_EARLY, listedAfterDayAt: null, ...o });
  const season = [
    ev("listed_early", "2026-11-14", { listedAfterDayAt: STAMP }),
    ev("held", "2026-12-12", { runNumber: 2114, listedAfterDayAt: STAMP }),
    ev("held_saturday", "2026-12-19", { runNumber: 2115, listedAfterDayAt: STAMP }),
    ev("boxing_day", "2026-12-26"),
    ev("upcoming_hold", "2027-01-02"),
  ];
  const row = (date: string, o: Partial<RawEventData> = {}) => buildRawEvent({ date, kennelTags: ["K"], ...o });
  const listed = [row("2026-11-14"), row("2026-12-26")];
  const run = (rows = listed, options: object = { keepPastListed: true }) =>
    reconcileStaleEvents("src_1", rows, 90, undefined, false, options);
  const withEvents = (...events: object[]) => mockEventFindMany.mockResolvedValue(events as never);
  const stampedIds = () => vi.mocked(prisma.$executeRaw).mock.calls.map((call) => call[2]);

  beforeEach(() => {
    vi.setSystemTime(NOW);
    vi.mocked(prisma.$executeRaw).mockClear();
    vi.mocked(prisma.scrapeLog.findMany).mockResolvedValue([] as never);
    withEvents(...season);
  });

  it("keeps them, and still cancels a dropped upcoming run", async () => {
    const result = await run();
    expect(result.cancelledEventIds).toEqual(["upcoming_hold"]);
    expect(result.keptPastListed).toBe(2);
  });

  it("cancels a past run no scrape listed after its day", async () => {
    // Deleted on the 17th, and kept on by hasNoUpcomingCoverage until the 21st.
    withEvents(...season, ev("called_off", "2026-12-18"));
    expect((await run()).cancelledEventIds).toEqual(["upcoming_hold", "called_off"]);
  });

  it("stamps each listed run once, after its day, and only for sources people post to", async () => {
    const rows = [row("2026-11-14"), row("2026-12-19"), row("2026-12-20"), row("2026-12-26")];
    withEvents(
      ev("already", "2026-11-14", { listedAfterDayAt: STAMP }),
      ev("fresh", "2026-12-19"),
      ev("day_over", "2026-12-20"),
      ev("upcoming", "2026-12-26"),
    );
    await run(rows);
    expect(stampedIds()).toEqual([["fresh", "day_over"]]);

    vi.mocked(prisma.$executeRaw).mockClear();
    await run(rows, {});
    expect(stampedIds()).toEqual([]);
  });

  it("cancels a held run the scrape lists under the same number on another date", async () => {
    // A re-created calendar entry has its own URL, so findMovedRuns can't pair the two.
    withEvents(...season, ev("moved_to", "2026-12-13", { runNumber: 2114, sourceUrl: "https://cal/new" }));
    const result = await run([...listed, row("2026-12-13", { runNumber: 2114 })]);
    expect(result.cancelledEventIds).toEqual(["held", "upcoming_hold"]);
  });

  it("cancels an unnumbered run whose date was corrected afterwards, not last week's run of that title", async () => {
    const title = "Trail";
    withEvents(
      ev("last_week", "2026-12-05", { title, listedAfterDayAt: STAMP }),
      ev("wrong_date", "2026-12-12", { title, listedAfterDayAt: STAMP }),
      ev("corrected", "2026-12-13", { title, createdAt: new Date("2026-12-15T00:00:00Z") }),
      ev("early", "2026-11-14"),
      ev("boxing_day", "2026-12-26"),
    );
    const result = await run([...listed, row("2026-12-13")]);
    expect(result.cancelledEventIds).toEqual(["wrong_date"]);
    expect(result.keptPastListed).toBe(1);
  });

  it("keeps Dayton's #1653 and cancels its copies on later dates", async () => {
    const run1653 = { runNumber: 1653, title: "Wearing of the Green", listedAfterDayAt: STAMP };
    withEvents(
      ev("first", "2026-03-07"),
      ev("real_1653", "2026-03-14", run1653),
      ev("real_1654", "2026-03-28", { ...run1653, runNumber: 1654, title: "Elite Eight" }),
      ...["2026-04-11", "2026-07-04", "2026-07-18", "2026-08-29"].map((d) => ev(`copy_${d}`, d, run1653)),
      ev("boxing_day", "2026-12-26"),
    );
    const result = await run([row("2026-03-07"), row("2026-12-26")]);
    expect(result.cancelledEventIds).toEqual(
      ["copy_2026-04-11", "copy_2026-07-04", "copy_2026-07-18", "copy_2026-08-29"],
    );
    expect(result.keptPastListed).toBe(2);
  });

  it("cancels a held run the source calls off, or posts again that day", async () => {
    const off = await run([...listed, row("2026-12-12", { calledOff: true })], {
      keepPastListed: true, calledOffRuns: new Map([["held", "2026-12-12"]]),
    });
    expect(off.cancelledEventIds).toContain("held");

    withEvents(...season, ev("reposted", "2026-12-12", { startTime: "09:00" }));
    const reposted = await run([...listed, row("2026-12-12", { startTime: "09:00", sourceUrl: undefined })]);
    expect(reposted.cancelledEventIds).toContain("held");
  });

  it("is off for a generated schedule, and lifted by allowMassCancel", async () => {
    const all = ["held", "held_saturday", "upcoming_hold"];
    expect((await run(listed, {})).cancelledEventIds).toEqual(all);
    expect((await run(listed, { keepPastListed: true, allowMassCancel: true })).cancelledEventIds).toEqual(all);
  });

  it("counts newly dropped held runs toward the breaker, and long-missing ones not", async () => {
    const old = weeklyCandidates(12, "2026-12-01", 1, "old_")
      .map((e) => ({ ...e, title: null, createdAt: POSTED_EARLY, listedAfterDayAt: STAMP }));
    withEvents(ev("oldest", "2026-08-01"), ...season, ...old);
    mockRawEventGroupBy.mockResolvedValue(
      ["oldest", ...season.map((e) => e.id), ...old.map((e) => e.id)].map((eventId) => ({ eventId })) as never,
    );
    const rows = [row("2026-08-01"), ...listed];
    const first = await run(rows);
    expect(first.massCancelBlocked).toBeDefined();
    expect(first.cancelledEventIds).toEqual([]);

    vi.mocked(prisma.scrapeLog.findMany).mockResolvedValue([
      { diagnosticContext: { reconciliation: { massCancelBlocked: { wouldCancel: 15 } } } },
      { diagnosticContext: null },
      { diagnosticContext: { reconciliation: { cancelled: 0, keptPastListed: 14 } } },
    ] as never);
    const later = await run(rows);
    expect(later.massCancelBlocked).toBeUndefined();
    expect(later.cancelledEventIds).toEqual(["upcoming_hold"]);
  });

  it("ignores a stamp older than the date merge moved the run to", () => {
    const listedAfterDayAt = new Date("2026-12-14T00:00:00Z");
    expect(wasListedAfterItsDay({ date: new Date("2026-12-12T12:00:00Z"), listedAfterDayAt })).toBe(true);
    expect(wasListedAfterItsDay({ date: new Date("2026-12-19T12:00:00Z"), listedAfterDayAt })).toBe(false);
  });
});

describe("disabled-source protection", () => {
  /** One RawEvent row: which event, which source, and whether that source is enabled. */
  type Row = { eventId: string; sourceId: string; enabled: boolean; replacedBy?: string };

  function fakeRawEvents(rows: Row[]) {
    mockRawEventFindMany.mockResolvedValueOnce(
      rows.map(({ eventId, sourceId, enabled, replacedBy }) => ({
        eventId, sourceId, source: { enabled, replacedById: replacedBy ?? null },
      })) as never,
    );
  }

  beforeEach(() => {
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("kept", "kennel_1", "2026-02-14"),
      mockEvent("dropped", "kennel_1", "2026-02-21"),
    ] as never);
  });

  const scraped = [buildRawEvent({ date: "2026-02-14", kennelTags: ["BoBBH3"] })];

  it("cancels a run this source reported and dropped, even though a disabled source also has it", async () => {
    // Retired iCal feed or static schedule (disabled) and its replacement both
    // ingested the run; the replacement no longer returns it.
    fakeRawEvents([
      { eventId: "dropped", sourceId: "src_1", enabled: true },
      { eventId: "dropped", sourceId: "src_disabled", enabled: false },
    ]);

    const result = await reconcileStaleEvents("src_1", scraped, 90);

    expect(result.cancelledEventIds).toEqual(["dropped"]);
    expect(result.multiSourcePreserved).toBe(0);
  });

  it("keeps a run only a disabled source ever reported (paused primary)", async () => {
    // Primary paused during an outage; a partial secondary never listed this run.
    fakeRawEvents([{ eventId: "dropped", sourceId: "src_paused", enabled: false }]);

    const result = await reconcileStaleEvents("src_1", scraped, 90);

    expect(result.cancelledEventIds).toEqual([]);
    expect(result.multiSourcePreserved).toBe(1);
  });

  it.each([
    // [rows as (sourceId, enabled, replacedById), upcoming run inside coverage?, shielded?]
    [[["src_other", true, null]], true, true],
    [[["src_1", true, null], ["src_other", true, null]], true, true],
    [[["src_off", false, null]], true, true],
    [[["src_1", true, null], ["src_off", false, null]], true, false],
    [[["src_1", true, null]], true, false],
    // Replaced by src_1: shields nothing for an upcoming run inside coverage…
    [[["src_gone", false, "src_1"]], true, false],
    [[["src_gone", false, "src_1"], ["src_off", false, null]], true, true],
    // …and counts as disabled anywhere else,
    [[["src_gone", false, "src_1"]], false, true],
    [[["src_1", true, null], ["src_gone", false, "src_1"]], false, false],
    // including when another source replaced it (src_1 is a partial feed),
    [[["src_gone", false, "src_new"]], true, true],
    // and protects like any live source once it is re-enabled.
    [[["src_1", true, null], ["src_gone", true, "src_1"]], true, true],
  ] as const)("protectedByOtherSources(%j, upcomingInCoverage=%s) → %s", (rows, inCoverage, shielded) => {
    const backing = rows.map(([sourceId, enabled, replacedById]) => ({
      eventId: "e", sourceId, source: { enabled, replacedById },
    }));
    const cannotShield = new Set(inCoverage ? ["e"] : []);
    expect(protectedByOtherSources("src_1", backing, cannotShield).has("e")).toBe(shielded);
  });

  it("ignores RawEvents not yet linked to an event", () => {
    expect(
      protectedByOtherSources("src_1", [
        { eventId: null, sourceId: "src_other", source: { enabled: true, replacedById: null } },
      ]).size,
    ).toBe(0);
  });

  describe("sources this one replaced", () => {
    const retiredOnly = [{ eventId: "dropped", sourceId: "src_retired", enabled: false, replacedBy: "src_1" }];

    it("no longer shield an upcoming run inside the replacement's coverage", async () => {
      // The site removed the 02-21 run before the replacement's first scrape;
      // the replacement lists runs on both sides of it.
      fakeRawEvents(retiredOnly);
      const covering = [...scraped, buildRawEvent({ date: "2026-02-28", kennelTags: ["BoBBH3"] })];

      const result = await reconcileStaleEvents("src_1", covering, 90);

      expect(result.cancelledEventIds).toEqual(["dropped"]);
      expect(result.multiSourcePreserved).toBe(0);
    });

    it("still shield it from a partial feed that is not the replacement", async () => {
      // e.g. Hash Rego reconciling nych3 after HashNYC HTML → iCal: Hash Rego's
      // coverage says nothing about runs only the old HTML scraper listed.
      fakeRawEvents([{ ...retiredOnly[0], replacedBy: "src_ical" }]);
      const covering = [...scraped, buildRawEvent({ date: "2026-02-28", kennelTags: ["BoBBH3"] })];

      const result = await reconcileStaleEvents("src_1", covering, 90);

      expect(result.cancelledEventIds).toEqual([]);
      expect(result.multiSourcePreserved).toBe(1);
    });

    it("still shield a run past the replacement's furthest row (not posted there yet)", async () => {
      fakeRawEvents(retiredOnly);

      const result = await reconcileStaleEvents("src_1", scraped, 90);

      expect(result.cancelledEventIds).toEqual([]);
      expect(result.multiSourcePreserved).toBe(1);
    });

    it("still shield a past run the replacement never listed (history)", async () => {
      vi.setSystemTime(new Date("2026-03-15T00:00:00Z"));
      fakeRawEvents(retiredOnly);
      const covering = [...scraped, buildRawEvent({ date: "2026-02-28", kennelTags: ["BoBBH3"] })];

      const result = await reconcileStaleEvents("src_1", covering, 90);

      expect(result.cancelledEventIds).toEqual([]);
      expect(result.multiSourcePreserved).toBe(1);
    });
  });

  it("keeps a run another enabled source still backs", async () => {
    fakeRawEvents([
      { eventId: "dropped", sourceId: "src_1", enabled: true },
      { eventId: "dropped", sourceId: "src_other", enabled: true },
      { eventId: "dropped", sourceId: "src_retired", enabled: false },
    ]);

    const result = await reconcileStaleEvents("src_1", scraped, 90);

    expect(result.cancelledEventIds).toEqual([]);
    expect(result.multiSourcePreserved).toBe(1);
  });

});

describe("moved runs", () => {
  // sfh3.com moved 26.2H3 Run #7 from Aug 15 to Sep 12 (#3119). The iCal feed
  // (trust 8) saw it first and couldn't move the trust-9 event, so Sep 12 got
  // its own event; the old one was a day of a series, which merge never moves.
  const PAGE = "https://www.sfh3.com/runs/6478";
  const before = new Date("2026-01-20T16:00:00Z");
  const after = new Date("2026-01-21T16:00:00Z");

  function span(eventId: string, sourceId: string, first: Date, last: Date = first) {
    return { eventId, sourceId, _min: { scrapedAt: first }, _max: { scrapedAt: last } };
  }

  beforeEach(() => {
    // Earlier blocks leave unconsumed once-values queued on these mocks.
    for (const mock of [mockEventFindMany, mockRawEventFindMany, mockRawEventGroupBy]) mock.mockReset();
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("old", "kennel_1", "2026-02-14", { sourceUrl: PAGE, runNumber: 7, parentEventId: "umbrella" }),
      mockEvent("new", "kennel_1", "2026-03-07", { sourceUrl: PAGE, runNumber: 7 }),
    ] as never);
    mockRawEventFindMany.mockResolvedValueOnce([
      { eventId: "old", sourceId: "src_1", source: { enabled: true, replacedById: null } },
      { eventId: "old", sourceId: "src_other", source: { enabled: true, replacedById: null } },
    ] as never);
  });

  const scraped = [buildRawEvent({ date: "2026-03-07", kennelTags: ["26.2H3"], sourceUrl: PAGE, runNumber: 7 })];

  it("cancels the old event once every source that reported it lists the new date", async () => {
    mockRawEventGroupBy.mockResolvedValueOnce([
      span("old", "src_1", before), span("old", "src_other", before),
      span("new", "src_1", after), span("new", "src_other", after),
    ] as never);

    const result = await reconcileStaleEvents("src_1", scraped, 90);

    expect(result.cancelledEventIds).toEqual(["old"]);
    expect(result.movedRuns).toBe(1);
    expect(result.multiSourcePreserved).toBe(0);
  });

  it("keeps it while another source has not reported the new date", async () => {
    mockRawEventGroupBy.mockResolvedValueOnce([
      span("old", "src_1", before), span("old", "src_other", before), span("new", "src_1", after),
    ] as never);

    const result = await reconcileStaleEvents("src_1", scraped, 90);

    expect(result.cancelledEventIds).toEqual([]);
    expect(result.movedRuns).toBe(1);
    expect(result.multiSourcePreserved).toBe(1);
  });

  it("keeps it when another source updated the old date after listing the new one", async () => {
    const later = new Date("2026-01-22T16:00:00Z");
    mockRawEventGroupBy.mockResolvedValueOnce([
      span("old", "src_1", before), span("old", "src_other", before, later),
      span("new", "src_1", after), span("new", "src_other", after),
    ] as never);

    const result = await reconcileStaleEvents("src_1", scraped, 90);

    expect(result.cancelledEventIds).toEqual([]);
    expect(result.multiSourcePreserved).toBe(1);
  });

  it("reports nothing and skips the query when no orphan moved", async () => {
    const other = [buildRawEvent({ date: "2026-03-07", kennelTags: ["26.2H3"] })];
    mockRawEventFindMany.mockReset();
    mockRawEventFindMany.mockResolvedValue([
      { eventId: "old", sourceId: "src_other", source: { enabled: true, replacedById: null } },
    ] as never);
    mockEventFindMany.mockReset();
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("old", "kennel_1", "2026-02-14", { sourceUrl: PAGE, runNumber: 7 }),
      mockEvent("new", "kennel_1", "2026-03-07", { sourceUrl: PAGE, runNumber: 8 }),
    ] as never);

    const result = await reconcileStaleEvents("src_1", other, 90);

    expect(result.cancelledEventIds).toEqual([]);
    expect(result.movedRuns).toBeUndefined();
    expect(mockRawEventGroupBy).not.toHaveBeenCalled();
  });

  describe("findMovedRuns", () => {
    const old: RunIdentity = {
      id: "old", kennelId: "k", date: new Date("2026-02-14T12:00:00Z"),
      sourceUrl: PAGE, runNumber: 7, eventLabel: null, parentEventId: null,
    };
    const next: RunIdentity = { ...old, id: "new", date: new Date("2026-03-07T12:00:00Z") };
    const moves = (o: RunIdentity, n: RunIdentity, others: RunIdentity[] = []) =>
      findMovedRuns([o], [o, n, ...others], new Set([n.id]));

    it.each([
      ["same page and run on another date", {}, true],
      ["another kennel", { kennelId: "k2" }, false],
      ["another page", { sourceUrl: "https://www.sfh3.com/runs/6479" }, false],
      ["another run number", { runNumber: 8 }, false],
      ["another sub-run label", { eventLabel: "b" }, false],
      ["the same date (a double-header)", { date: old.date }, false],
      ["more than 30 days away", { date: new Date("2026-03-17T12:00:00Z") }, false],
    ] as const)("%s → moved: %s", (_name, change, isMove) => {
      expect(moves(old, { ...next, ...change }).has("old")).toBe(isMove);
    });

    it("needs a page and a run number", () => {
      expect(moves({ ...old, runNumber: null }, { ...next, runNumber: null }).size).toBe(0);
      expect(moves({ ...old, sourceUrl: null }, { ...next, sourceUrl: null }).size).toBe(0);
    });

    it("ignores a page other runs use too (a fixed hareline or sheet URL)", () => {
      // North Shore Wanderers: every run's sourceUrl is the sheet's CSV export,
      // and renumbering left two weekly runs on #1073.
      const otherRun = { ...old, id: "other", date: new Date("2026-02-21T12:00:00Z"), runNumber: 6 };
      expect(moves(old, next, [otherRun]).size).toBe(0);
    });

    it("cancels every older copy of a run that moved twice", () => {
      const first = { ...old, id: "first", date: new Date("2026-02-07T12:00:00Z") };
      expect([...findMovedRuns([first, old], [first, old, next], new Set(["new"])).keys()]).toEqual(["first", "old"]);
    });

    it("treats two days of one series as distinct runs", () => {
      expect(moves({ ...old, parentEventId: "p" }, { ...next, parentEventId: "p" }).size).toBe(0);
      expect(moves({ ...old, parentEventId: "p" }, next).get("old")).toEqual(["new"]);
    });
  });

  describe("sourcesThatFollowedMove", () => {
    const moved = new Map([["old", ["new"]]]);

    it("lists a source only when a later scrape put the run on its new date", () => {
      const sameScrape = new Date(before.getTime() + 60_000);
      const followed = sourcesThatFollowedMove(moved, [
        span("old", "a", before), span("new", "a", after),
        // updated the old date after reporting the new one
        span("old", "b", before, after), span("new", "b", before),
        // never reported the new date
        span("old", "c", before),
        // listed both dates in one scrape
        span("old", "d", before), span("new", "d", sameScrape),
      ]);
      expect([...(followed.get("old") ?? [])]).toEqual(["a"]);
    });

    it("lets a source that followed the move stop protecting the old event", () => {
      const rows = [{ eventId: "old", sourceId: "src_other", source: { enabled: true, replacedById: null } }];
      expect(protectedByOtherSources("src_1", rows).has("old")).toBe(true);
      expect(protectedByOtherSources("src_1", rows, new Set(), new Map([["old", new Set(["src_other"])]])).has("old")).toBe(false);
    });
  });
});

describe("runs the source marks cancelled", () => {
  // A Saturday. Three runs to come, each with its own page.
  const NOW = new Date("2026-11-07T04:00:00Z");
  const page = (run: number) => `https://example.org/runs/${run}`;
  const history = [buildRawEvent({ date: "2026-10-31", kennelTags: ["BoBBH3"], sourceUrl: page(9) })];
  const past = mockEvent("past", "kennel_1", "2026-10-31", { sourceUrl: page(9), runNumber: 9 });
  const run10 = mockEvent("run_10", "kennel_1", "2026-11-14", { sourceUrl: page(10), startTime: "14:00", runNumber: 10 });
  const run11 = mockEvent("run_11", "kennel_1", "2026-11-21", { sourceUrl: page(11), startTime: "14:00", runNumber: 11 });
  const cancelled10 = {
    date: "2026-11-14", kennelTags: ["BoBBH3"], sourceUrl: page(10), startTime: "14:00", runNumber: 10,
  };

  beforeEach(() => {
    for (const mock of [mockEventFindMany, mockRawEventFindMany, mockRawEventGroupBy]) mock.mockReset();
    mockRawEventFindMany.mockResolvedValue([] as never);
    vi.setSystemTime(NOW);
  });

  it("cancels that run though the scrape lists no upcoming one, and keeps the rest", async () => {
    mockEventFindMany.mockResolvedValueOnce([past, run10, run11] as never);

    const result = await reconcileStaleEvents("src_1", history, 90, undefined, true, {
      cancelledRuns: [cancelled10],
    });

    expect(result.cancelledEventIds).toEqual(["run_10"]);
    expect(result.keptNoUpcomingRow).toBe(1);
    expect(result.markedCancelled).toBe(1);
  });

  it.each([
    ["run number", { runNumber: 10 }],
    ["start time", { startTime: "10:00" }],
  ])("cancels the right one of two runs that share a page, by %s", async (_, live) => {
    const shared = "https://example.org/hareline";
    const morning = mockEvent("morning", "kennel_1", "2026-11-14", { sourceUrl: shared, startTime: "10:00", runNumber: 10 });
    const evening = mockEvent("evening", "kennel_1", "2026-11-14", { sourceUrl: shared, startTime: "18:00", runNumber: 11 });
    mockEventFindMany.mockResolvedValueOnce([evening, morning] as never);

    const result = await reconcileStaleEvents(
      "src_1", [buildRawEvent({ date: "2026-11-14", kennelTags: ["BoBBH3"], sourceUrl: shared, startTime: undefined, title: undefined, runNumber: undefined, ...live })], 90, undefined, true,
      { cancelledRuns: [{ date: "2026-11-14", kennelTags: ["BoBBH3"], startTime: "18:00", runNumber: 11 }] },
    );

    expect(result.cancelledEventIds).toEqual(["evening"]);
  });

  it("goes by the date for a one-run-a-day source, unless the kennel has another run that day", async () => {
    const cancelledRuns = [{ date: "2026-11-14", kennelTags: ["BoBBH3"], onlyRunThatDay: true as const }];
    const reconcile = () => reconcileStaleEvents("src_1", history, 90, undefined, true, { cancelledRuns });

    mockEventFindMany.mockResolvedValueOnce([past, run10, run11] as never);
    expect((await reconcile()).cancelledEventIds).toEqual(["run_10"]);

    const second = mockEvent("second", "kennel_1", "2026-11-14", { startTime: "18:00" });
    mockEventFindMany.mockResolvedValueOnce([past, run10, second] as never);
    expect((await reconcile()).cancelledEventIds).toEqual([]);
  });

  it("counts a run the scrape still lists as another run that day", async () => {
    const second = mockEvent("second", "kennel_1", "2026-11-14", { sourceUrl: page(12), startTime: "18:00", runNumber: 12 });
    mockEventFindMany.mockResolvedValueOnce([run10, second] as never);
    const live = buildRawEvent({
      date: "2026-11-14", kennelTags: ["BoBBH3"], sourceUrl: page(12), startTime: "18:00", runNumber: 12,
    });

    const result = await reconcileStaleEvents("src_1", [live], 90, undefined, true, {
      cancelledRuns: [{ date: "2026-11-14", kennelTags: ["BoBBH3"], onlyRunThatDay: true }],
    });

    expect(result.markedCancelled).toBeUndefined();
  });

  it("keeps a run the source cancelled and posted again", async () => {
    // Merge filed the new posting under the same event, so its page changed.
    mockEventFindMany.mockResolvedValueOnce([{ ...run10, sourceUrl: page(13) }] as never);
    const reposted = buildRawEvent({
      date: "2026-11-14", kennelTags: ["BoBBH3"], sourceUrl: page(13), startTime: "14:00", runNumber: 10,
    });

    const result = await reconcileStaleEvents("src_1", [reposted], 90, undefined, true, {
      cancelledRuns: [cancelled10],
    });

    expect(result.cancelledEventIds).toEqual([]);
    expect(result.markedCancelled).toBeUndefined();
  });

  it("keeps a run another enabled source still lists", async () => {
    mockEventFindMany.mockResolvedValueOnce([run10] as never);
    mockRawEventFindMany.mockReset();
    mockRawEventFindMany.mockResolvedValueOnce(otherSource("run_10"));

    const result = await reconcileStaleEvents("src_1", [], 90, undefined, true, {
      cancelledRuns: [cancelled10],
    });

    expect(result.cancelledEventIds).toEqual([]);
    expect(result.multiSourcePreserved).toBe(1);
  });

  it("does not take the cancelled entry as an upcoming row", async () => {
    // Run 9 was held a week ago; run 11 is missing. Counting the cancelled run
    // as listed would put run 11's kennel back in coverage and cancel it.
    mockEventFindMany.mockResolvedValueOnce([past, run11] as never);

    const result = await reconcileStaleEvents("src_1", history, 90, undefined, true, {
      cancelledRuns: [{ ...cancelled10, date: "2026-11-28" }],
    });

    expect(result.cancelledEventIds).toEqual([]);
    expect(result.keptNoUpcomingRow).toBe(1);
  });

  it("finds a run by its page when the retitled entry names no kennel", async () => {
    mockEventFindMany.mockResolvedValueOnce([run10, run11] as never);

    const result = await reconcileStaleEvents("src_1", [], 90, undefined, true, {
      cancelledRuns: [{ date: "2026-11-14", kennelTags: [], sourceUrl: page(10) }],
    });

    expect(result.cancelledEventIds).toEqual(["run_10"]);
  });

  it("leaves past runs to the coverage guard", async () => {
    mockEventFindMany.mockResolvedValueOnce([past] as never);

    const result = await reconcileStaleEvents("src_1", [], 90, undefined, false, {
      cancelledRuns: [{ ...cancelled10, date: "2026-10-31", sourceUrl: page(9), runNumber: 9 }],
    });

    expect(result.cancelledEventIds).toEqual([]);
    expect(result.pastOutsideCoverage).toBe(1);
  });

  it("looks at nothing else on an empty scrape, not even to trip the breaker", async () => {
    mockEventFindMany.mockResolvedValueOnce([run10, ...weeklyCandidates(12, "2026-11-21")] as never);

    const result = await reconcileStaleEvents("src_1", [], 90, undefined, true, {
      cancelledRuns: [cancelled10],
    });

    expect(result.cancelledEventIds).toEqual(["run_10"]);
    expect(result.massCancelBlocked).toBeUndefined();
    expect(mockEventUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ["run_10"] } },
      data: { status: "CANCELLED" },
    });
  });

  it("still blocks a whole season marked cancelled at once, and allowMassCancel applies it", async () => {
    const season = weeklyCandidates(12, "2026-11-14").map((e, i) => ({ ...e, sourceUrl: page(i) }));
    const cancelledRuns = season.map((e) => ({
      date: toIsoDateString(e.date), kennelTags: ["BoBBH3"], sourceUrl: e.sourceUrl,
    }));
    mockEventFindMany.mockResolvedValue(season as never);
    mockRawEventGroupBy.mockResolvedValueOnce(season.map((e) => ({ eventId: e.id })) as never);

    const blocked = await reconcileStaleEvents("src_1", [], 90, undefined, true, { cancelledRuns });
    expect(blocked.cancelled).toBe(0);
    expect(blocked.massCancelBlocked).toEqual({ wouldCancel: 12, candidatesExamined: 12 });

    const applied = await reconcileStaleEvents("src_1", [], 90, undefined, true, {
      cancelledRuns, allowMassCancel: true,
    });
    expect(applied.cancelled).toBe(12);
  });
});

describe("a listed row that calls its run off", () => {
  // Saturday 7 November 2026. The rows stay in the scrape, flagged.
  const PAGE = "https://example.org/hareline";
  const stored = (id: string, date: string, startTime: string, runNumber: number) =>
    mockEvent(id, "kennel_1", date, { sourceUrl: PAGE, startTime, runNumber });
  const row = (date: string, fields: Partial<RawEventData> = {}) => buildRawEvent({
    date, kennelTags: ["BoBBH3"], sourceUrl: PAGE, startTime: undefined, title: "Trail", runNumber: undefined, ...fields,
  });
  const off = (date: string) => row(date, { title: "Trail (CANCELLED)", calledOff: true });
  const pass = (
    candidates: ReturnType<typeof mockEvent>[], rows: RawEventData[], calledOffId: string,
  ) => {
    vi.setSystemTime(new Date("2026-11-07T04:00:00Z"));
    mockEventFindMany.mockResolvedValueOnce(candidates as never);
    return reconcileStaleEvents("src_1", rows, 90, undefined, true, { calledOffRuns: new Map([[calledOffId, "2026-11-14"]]) });
  };

  beforeEach(() => {
    for (const mock of [mockEventFindMany, mockRawEventFindMany, mockRawEventGroupBy]) mock.mockReset();
    mockRawEventFindMany.mockResolvedValue([] as never);
  });

  it("cancels the run, and counts as coverage for the ones the source dropped, as any listed row does", async () => {
    const result = await pass(
      [stored("dropped", "2026-11-10", "14:00", 9), stored("off", "2026-11-14", "14:00", 10), stored("later", "2026-11-21", "14:00", 11)],
      [off("2026-11-14")], "off",
    );
    expect(result.cancelledEventIds).toEqual(["dropped", "off", "later"]);
    expect(result.markedCancelledEventIds).toEqual(["off"]);
  });

  it("keeps the other run of the day, whichever of the two its row resembles", async () => {
    const result = await pass(
      [stored("off", "2026-11-14", "10:00", 10), stored("on", "2026-11-14", "18:00", 11)],
      [off("2026-11-14"), row("2026-11-14")], "off",
    );
    expect(result.cancelledEventIds).toEqual(["off"]);
  });

  it.each([
    ["keeps", "2026-11-14", []],
    ["still drops, when the new post is for another day,", "2026-11-15", ["run"]],
  ])("%s a run posted again beside its cancelled entry", async (_label, relistedOn, cancelled) => {
    // The event shows the cancelled entry's page and time, and the kennel has a party that day.
    const day = "2026-11-14";
    const old = { sourceUrl: "https://example.org/old", startTime: "14:30", title: "Trail (CANCELLED)" };
    const party = { sourceUrl: "https://example.org/party", startTime: "21:00", title: "Pub crawl" };
    vi.setSystemTime(new Date("2026-11-07T04:00:00Z"));
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("run", "kennel_1", day, old), mockEvent("party", "kennel_1", day, party),
    ] as never);

    const result = await reconcileStaleEvents("src_1", [
      row(day, { sourceUrl: "https://example.org/new", startTime: "12:00", title: "Harvest trail" }),
      row(day, { ...old, calledOff: true }), row(day, party),
    ], 90, undefined, true, { listedRuns: new Map([["run", [relistedOn]]]) });
    expect(result.cancelledEventIds).toEqual(cancelled);
  });

  it("keeps the run merge stored a row on, when that row looks like the day's other run", async () => {
    // Source B still lists the 10:00 run as on. Its row has the 18:00 run's page and time,
    // so the cascade pairs it with the 18:00 run; merge filed it on the 10:00 one.
    const day = "2026-11-14";
    const morning = { sourceUrl: "https://example.org/morning", startTime: "10:00", title: "Morning trail" };
    const evening = { sourceUrl: "https://example.org/evening", startTime: "18:00", title: "Evening trail" };
    vi.setSystemTime(new Date("2026-11-07T04:00:00Z"));
    const events = () => [mockEvent("morning", "kennel_1", day, morning), mockEvent("evening", "kennel_1", day, evening)];
    const rows = [row(day, evening)];

    mockEventFindMany.mockResolvedValueOnce(events() as never);
    const guessed = await reconcileStaleEvents("src_1", rows, 90, undefined, true);
    expect(guessed.cancelledEventIds).toEqual(["morning"]);

    mockEventFindMany.mockResolvedValueOnce(events() as never);
    const bound = await reconcileStaleEvents("src_1", rows, 90, undefined, true, {
      listedRuns: new Map([["morning", [day]]]),
    });
    expect(bound.cancelledEventIds).toEqual([]);
  });

  it("doesn't count listed rows that are all for other dates than the event's", async () => {
    const day = "2026-11-14";
    vi.setSystemTime(new Date("2026-11-07T04:00:00Z"));
    mockEventFindMany.mockResolvedValueOnce([
      mockEvent("a", "kennel_1", day, { startTime: "10:00" }), mockEvent("b", "kennel_1", day, { startTime: "18:00" }),
    ] as never);
    const result = await reconcileStaleEvents("src_1", [row(day, { startTime: "18:00" })], 90, undefined, true, {
      listedRuns: new Map([["a", ["2026-11-21", "2026-11-28"]]]),
    });
    expect(result.cancelledEventIds).toEqual(["a"]);
  });

  it("leaves a run that has moved off the row's date alone", async () => {
    const result = await pass(
      [stored("moved", "2026-11-21", "14:00", 10)],
      [off("2026-11-14"), row("2026-11-21", { runNumber: 10 })], "moved",
    );
    expect(result.cancelledEventIds).toEqual([]);
    expect(result.markedCancelled).toBeUndefined();
  });

  it("keeps a run another source lists, and marks it so that source can release it", async () => {
    mockRawEventFindMany.mockResolvedValueOnce(otherSource("off"));
    const result = await pass(
      [stored("off", "2026-11-14", "14:00", 10)], [off("2026-11-14")], "off",
    );
    expect(result.cancelledEventIds).toEqual([]);
    expect(result.markedCancelledEventIds).toEqual(["off"]);
  });
});

describe("a run two sources list, and both mark cancelled", () => {
  // Bangkok Full Moon: two sites list most runs, and each scrape's RawEvent
  // used to keep the run on for the other even after both cancelled it.
  const NOW = new Date("2026-11-07T04:00:00Z");
  const page = (run: number) => `https://example.org/runs/${run}`;
  const run10 = mockEvent("run_10", "kennel_1", "2026-11-14", { sourceUrl: page(10), startTime: "14:00", runNumber: 10 });
  const run11 = mockEvent("run_11", "kennel_1", "2026-11-21", { sourceUrl: page(11), startTime: "14:00", runNumber: 11 });
  const cancelled10 = {
    date: "2026-11-14", kennelTags: ["BoBBH3"], sourceUrl: page(10), startTime: "14:00", runNumber: 10,
  };
  const listed11 = buildRawEvent({
    date: "2026-11-21", kennelTags: ["BoBBH3"], sourceUrl: page(11), startTime: "14:00", runNumber: 11,
  });

  /** Each source's ScrapeLogs, newest first. */
  let logs: Record<string, { status: string; diagnosticContext: unknown }[]>;
  const log = (diagnosticContext: unknown, status = "SUCCESS") => ({ status, diagnosticContext });
  const markedLog = (...ids: string[]) => log({ reconciliation: { markedCancelledEventIds: ids } });
  /** Backing rows from `sources` for run_10. */
  const backedBy = (...sources: string[]) => sources.map((sourceId) => ({
    eventId: "run_10", sourceId, source: { enabled: true, replacedById: null },
  })) as never;

  /** One reconcile pass by `sourceId` over a scrape that lists run 11, with run 10 backed by `backers`. */
  function pass(sourceId: string, backers: string[], cancelledRuns?: (typeof cancelled10)[]) {
    mockEventFindMany.mockResolvedValueOnce([run10, run11] as never);
    mockRawEventFindMany.mockResolvedValueOnce(backedBy(...backers));
    return reconcileStaleEvents(sourceId, [listed11], 90, undefined, true,
      cancelledRuns ? { cancelledRuns } : undefined);
  }

  beforeEach(() => {
    for (const mock of [mockEventFindMany, mockRawEventFindMany, mockRawEventGroupBy]) mock.mockReset();
    mockRawEventFindMany.mockResolvedValue([] as never);
    vi.setSystemTime(NOW);
    logs = {};
    mockScrapeLogFindFirst.mockImplementation((async (
      { where }: { where: { sourceId: string; status: { not: string } } },
    ) => logs[where.sourceId]?.find((l) => l.status !== where.status.not) ?? null) as never);
  });

  it("cancels it once the other source's latest scrape marked it cancelled too", async () => {
    logs.src_other = [markedLog("run_10")];

    const result = await pass("src_1", ["src_1", "src_other"], [cancelled10]);

    expect(result.cancelledEventIds).toEqual(["run_10"]);
    expect(result.cancelledElsewhere).toBe(1);
    expect(result.multiSourcePreserved).toBe(0);
    expect(mockScrapeLogFindFirst).toHaveBeenCalledWith({
      where: { sourceId: "src_other", status: { not: "RUNNING" } },
      orderBy: { startedAt: "desc" },
      select: { diagnosticContext: true },
    });
  });

  it.each([
    ["the second source to scrape cancels it", false],
    ["both scrape at once: kept, then cancelled on the next pass", true],
  ])("%s, in either order", async (_, atOnce) => {
    for (const [first, second] of [["src_1", "src_other"], ["src_other", "src_1"]]) {
      logs = {};
      const firstPass = await pass(first, [first, second], [cancelled10]);
      expect(firstPass.cancelledEventIds).toEqual([]);
      expect(firstPass.multiSourcePreserved).toBe(1);
      expect(firstPass.markedCancelledEventIds).toEqual(["run_10"]);

      // Scraping at once, the other's log from this scrape is still RUNNING.
      if (atOnce) {
        logs[first] = [log({ reconciliation: firstPass }, "RUNNING")];
        expect((await pass(second, [first, second], [cancelled10])).cancelledEventIds).toEqual([]);
      }
      logs[first] = [log({ reconciliation: firstPass })];

      expect((await pass(second, [first, second], [cancelled10])).cancelledEventIds).toEqual(["run_10"]);
    }
  });

  // #4364: SFH3 deleted a run from its page and its calendar.
  it("cancels a run both sources stopped listing, on the second pass", async () => {
    // Run 11 is the last row, so run 10 is inside both scrapes' coverage.
    const first = await pass("src_1", ["src_1", "src_other"]);
    expect(first.cancelledEventIds).toEqual([]);
    expect(first.droppedEventIds).toEqual(["run_10"]);

    logs.src_1 = [log({ reconciliation: first })];
    expect((await pass("src_other", ["src_1", "src_other"])).cancelledEventIds).toEqual(["run_10"]);
  });

  it("doesn't count a run missing on its own day as dropped", async () => {
    vi.setSystemTime(new Date("2026-11-14T04:00:00Z"));
    logs.src_other = [log({ reconciliation: { droppedEventIds: ["run_10"] } })];
    const result = await pass("src_1", ["src_1", "src_other"]);
    expect(result.cancelledEventIds).toEqual([]);
    expect(result.droppedEventIds).toBeUndefined();
  });

  it.each([
    ["all shared", () => ["src_1", "src_other"], 11],
    ["one shared", (i: number) => (i === 0 ? ["src_1", "src_other"] : ["src_1"]), 1],
  ])("doesn't count more than ten missing runs as dropped (%s)", async (_name, backers, preserved) => {
    const runs = Array.from({ length: 11 }, (_, i) =>
      mockEvent(`gone_${i}`, "kennel_1", `2026-11-${10 + i}`, { sourceUrl: page(100 + i), runNumber: 100 + i }));
    mockEventFindMany.mockResolvedValueOnce([...runs, run11] as never);
    mockRawEventFindMany.mockResolvedValueOnce(runs.flatMap((run, i) => backers(i).map((sourceId) => ({
      eventId: run.id, sourceId, source: { enabled: true, replacedById: null },
    }))) as never);
    const result = await reconcileStaleEvents("src_1", [listed11], 90, undefined, true);
    expect(result.multiSourcePreserved).toBe(preserved);
    expect(result.droppedEventIds).toBeUndefined();
  });

  it("keeps a dropped run while a third source backs it", async () => {
    logs.src_other = [log({ reconciliation: { droppedEventIds: ["run_10"] } })];
    const result = await pass("src_1", ["src_1", "src_other", "src_third"]);
    expect(result.cancelledEventIds).toEqual([]);
  });

  it("keeps it while the other source's latest scrape lists it as on", async () => {
    logs.src_other = [markedLog()];

    const result = await pass("src_1", ["src_1", "src_other"], [cancelled10]);

    expect(result.cancelledEventIds).toEqual([]);
    expect(result.multiSourcePreserved).toBe(1);
    expect(result.cancelledElsewhere).toBeUndefined();
  });

  it("keeps it when the other source's latest scrape didn't reconcile", async () => {
    logs.src_other = [log({ scrapeDays: 90 }, "FAILED"), markedLog("run_10")];

    expect((await pass("src_1", ["src_1", "src_other"], [cancelled10])).cancelledEventIds).toEqual([]);
  });

  it("keeps it when the other source's marks came from a scrape the breaker blocked", async () => {
    logs.src_other = [log({
      reconciliation: {
        markedCancelledEventIds: ["run_10"], massCancelBlocked: { wouldCancel: 12, candidatesExamined: 12 },
      },
    })];

    expect((await pass("src_1", ["src_1", "src_other"])).cancelledEventIds).toEqual([]);
  });

  it("keeps a run this source never listed, whoever else marks it cancelled", async () => {
    logs.src_other = [markedLog("run_10")];

    const result = await pass("src_1", ["src_other"]);

    expect(result.cancelledEventIds).toEqual([]);
    expect(mockScrapeLogFindFirst).not.toHaveBeenCalled();
  });

  it("keeps it while a third source still lists it", async () => {
    logs.src_other = [markedLog("run_10")];
    logs.src_third = [markedLog()];

    const result = await pass("src_1", ["src_1", "src_other", "src_third"], [cancelled10]);

    expect(result.cancelledEventIds).toEqual([]);
    expect(result.multiSourcePreserved).toBe(1);
  });

  it("cancels it when this source dropped the row and the other marks it cancelled", async () => {
    logs.src_other = [markedLog("run_10")];

    const result = await pass("src_1", ["src_1", "src_other"]);

    expect(result.cancelledEventIds).toEqual(["run_10"]);
    expect(result.markedCancelled).toBeUndefined();
  });

  it("keeps it when one source marks it cancelled and the other just dropped it, on the marker's pass", async () => {
    // The dropper's own pass cancels it (above); the marker can't tell a drop from a listing.
    const result = await pass("src_1", ["src_1", "src_other"], [cancelled10]);

    expect(result.cancelledEventIds).toEqual([]);
  });

  it("does not read other sources' logs when nothing is shielded", async () => {
    mockEventFindMany.mockResolvedValueOnce([run10, run11] as never);

    await reconcileStaleEvents("src_1", [listed11], 90, undefined, true, { cancelledRuns: [cancelled10] });

    expect(mockScrapeLogFindFirst).not.toHaveBeenCalled();
  });

  describe("markedCancelledIn", () => {
    it.each([
      [null, []],
      [{}, []],
      [{ reconciliation: {} }, []],
      [{ reconciliation: { markedCancelledEventIds: "run_10" } }, []],
      [{ reconciliation: { markedCancelledEventIds: ["run_10", 7] } }, ["run_10"]],
      [{ reconciliation: { markedCancelledEventIds: ["run_10"], massCancelBlocked: { wouldCancel: 12 } } }, []],
    ])("reads %j as %j", (context, ids) => {
      expect(markedCancelledIn(context)).toEqual(ids);
    });
  });
});
