import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/db", () => ({
  prisma: {
    scrapeLog: { findMany: vi.fn(), findFirst: vi.fn(), count: vi.fn() },
    alert: { findMany: vi.fn(), update: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
    kennel: { findMany: vi.fn() },
  },
}));

import { prisma } from "@/lib/db";
import { MS_PER_DAY } from "@/adapters/utils";
import { analyzeHealth, autoResolveCleared, persistAlerts } from "./health";

const mockScrapeLogFind = vi.mocked(prisma.scrapeLog.findMany);
const mockScrapeLogFindFirst = vi.mocked(prisma.scrapeLog.findFirst);
const mockScrapeLogCount = vi.mocked(prisma.scrapeLog.count);
const mockKennelFindMany = vi.mocked(prisma.kennel.findMany);
const mockAlertFindFirst = vi.mocked(prisma.alert.findFirst);

const baseFillRates = { title: 100, location: 80, hares: 50, startTime: 90, runNumber: 70 };

function baseInput(overrides = {}) {
  return {
    eventsFound: 10,
    scrapeFailed: false,
    errors: [],
    unmatchedTags: [],
    fillRates: baseFillRates,
    ...overrides,
  };
}

// Baseline scrape log entries for rolling-window comparison
const baselineEntries = Array.from({ length: 3 }, () => ({
  eventsFound: 10,
  unmatchedTags: [],
  fillRateTitle: 100,
  fillRateLocation: 80,
  fillRateHares: 50,
  fillRateStartTime: 90,
  fillRateRunNumber: 70,
  structureHash: null,
}));

beforeEach(() => {
  vi.clearAllMocks();
  // Default: return 3 successful baseline scrapes + empty recent-all
  mockScrapeLogFind
    .mockResolvedValueOnce(baselineEntries as never)  // recentSuccessful
    .mockResolvedValueOnce([] as never);               // recentAll
  // Default: no kennel lookups needed; tests that exercise RECONCILE_SUPPRESSED
  // override this with their own mockResolvedValueOnce.
  mockKennelFindMany.mockResolvedValue([] as never);
  mockScrapeLogCount.mockResolvedValue(0 as never);
});

describe("analyzeHealth", () => {
  it("returns HEALTHY when no issues", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput());
    expect(result.healthStatus).toBe("HEALTHY");
    expect(result.alerts).toHaveLength(0);
  });

  it("returns FAILING on a first scrape failure but waits to alert", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      scrapeFailed: true,
      errors: ["Connection refused"],
    }));
    expect(result.healthStatus).toBe("FAILING");
    expect(result.alerts.some(a => a.type === "SCRAPE_FAILURE")).toBe(false);
    expect(result.checkedTypes).toContain("SCRAPE_FAILURE");
  });

  it("raises SCRAPE_FAILURE when the previous scrape also failed", async () => {
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce(baselineEntries as never)
      .mockResolvedValueOnce([{ status: "FAILED", startedAt: new Date() }, { status: "SUCCESS", startedAt: new Date() }] as never);
    mockScrapeLogCount.mockResolvedValue(1 as never);
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      scrapeFailed: true,
      errors: ["Connection refused"],
    }));
    const alert = result.alerts.find(a => a.type === "SCRAPE_FAILURE");
    expect(alert?.context).toMatchObject({ consecutiveCount: 2, failuresInWindow: 2 });
    expect(mockScrapeLogFind.mock.calls[1][0]?.where).toMatchObject({ status: { not: "RUNNING" } });
  });

  it("counts every leading failure in consecutiveCount", async () => {
    mockScrapeLogFind.mockReset();
    const failed = { status: "FAILED", startedAt: new Date() };
    mockScrapeLogFind
      .mockResolvedValueOnce(baselineEntries as never)
      .mockResolvedValueOnce([failed, failed, failed] as never);
    mockScrapeLogCount.mockResolvedValue(3 as never);
    const result = await analyzeHealth("src_1", "log_1", baseInput({ scrapeFailed: true, errors: ["x"] }));
    expect(result.alerts.find(a => a.type === "SCRAPE_FAILURE")?.context).toMatchObject({ consecutiveCount: 4 });
  });

  it("raises SCRAPE_FAILURE on the 3rd non-consecutive failure in 7 days", async () => {
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce(baselineEntries as never)
      .mockResolvedValueOnce([{ status: "SUCCESS", startedAt: new Date() }] as never);
    mockScrapeLogCount.mockResolvedValue(2 as never);
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      scrapeFailed: true,
      errors: ["Browser render failed"],
    }));
    expect(result.alerts.find(a => a.type === "SCRAPE_FAILURE")?.context)
      .toMatchObject({ consecutiveCount: 1, failuresInWindow: 3 });
    expect(mockScrapeLogCount).toHaveBeenCalledWith({
      where: expect.objectContaining({ sourceId: "src_1", id: { not: "log_1" }, status: "FAILED" }),
    });
  });

  it("raises SCRAPE_FAILURE on the first failure of a source scraped weekly", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      scrapeFailed: true, errors: ["HTTP 404"], scrapeIntervalMs: 7 * 86_400_000,
    }));
    expect(result.alerts.some(a => a.type === "SCRAPE_FAILURE")).toBe(true);
  });

  it("waits on the first failure of a source scraped daily", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      scrapeFailed: true, errors: ["fetch failed"], scrapeIntervalMs: 86_400_000,
    }));
    expect(result.alerts.some(a => a.type === "SCRAPE_FAILURE")).toBe(false);
  });

  it("does not count failures when the scrape succeeded", async () => {
    await analyzeHealth("src_1", "log_1", baseInput());
    expect(mockScrapeLogCount).not.toHaveBeenCalled();
  });

  it("raises one FIELD_FILL_DROP naming every dropped field, worst first", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      fillRates: { ...baseFillRates, title: 10, location: 30 },
    }));
    const fill = result.alerts.filter(a => a.type === "FIELD_FILL_DROP");
    expect(fill).toHaveLength(1);
    expect(fill[0].title).toBe("Fill rate dropped for 2 fields: title, location");
    expect(fill[0].context).toMatchObject({
      field: "title", currentRate: 10, baselineAvg: 100,
      fields: [
        { field: "title", currentRate: 10, baselineAvg: 100 },
        { field: "location", currentRate: 30, baselineAvg: 80 },
      ],
    });
  });

  it("skips FIELD_FILL_DROP on an unexpected 0-event scrape (EVENT_COUNT_ANOMALY covers it)", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      eventsFound: 0,
      fillRates: { title: 0, location: 0, hares: 0, startTime: 0, runNumber: 0 },
    }));
    expect(result.alerts.find(a => a.type === "EVENT_COUNT_ANOMALY")).toBeDefined();
    expect(result.alerts.find(a => a.type === "FIELD_FILL_DROP")).toBeUndefined();
    // Not checked either, so an open fill-drop alert stays open through the outage.
    expect(result.checkedTypes).not.toContain("FIELD_FILL_DROP");
  });

  it("needs two scrapes in a row for a FIELD_FILL_DROP under 5 events", async () => {
    const small = baseInput({ eventsFound: 2, fillRates: { ...baseFillRates, location: 0 } });
    const first = await analyzeHealth("src_1", "log_1", small);
    expect(first.alerts.find(a => a.type === "FIELD_FILL_DROP")).toBeUndefined();

    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce([
        { ...baselineEntries[0], eventsFound: 2, fillRateLocation: 0 },
        ...baselineEntries,
      ] as never)
      .mockResolvedValueOnce([] as never);
    const second = await analyzeHealth("src_1", "log_2", small);
    expect(second.alerts.find(a => a.type === "FIELD_FILL_DROP")?.context).toMatchObject({ field: "location" });
  });

  it("keeps an alternating small-sample drop (50%, 0%, 50%, 0%) raised at every scrape", async () => {
    const healthy = { ...baselineEntries[0], eventsFound: 2, fillRateLocation: 100 };
    const at = (rate: number) => ({ ...healthy, fillRateLocation: rate });
    // Newest first: history before the current 0% scrape is 50, 0, 50, then healthy.
    for (const [history, current] of [
      [[at(50)], 0],
      [[at(0), at(50)], 50],
      [[at(50), at(0), at(50)], 0],
    ] as const) {
      mockScrapeLogFind.mockReset();
      mockScrapeLogFind
        .mockResolvedValueOnce([...history, ...Array.from({ length: 7 }, () => healthy)] as never)
        .mockResolvedValueOnce([] as never);
      const result = await analyzeHealth("src_1", "log_n", baseInput({
        eventsFound: 2, fillRates: { ...baseFillRates, location: current },
      }));
      expect(result.alerts.find(a => a.type === "FIELD_FILL_DROP")?.context)
        .toMatchObject({ field: "location", baselineAvg: 100, currentRate: current });
    }
  });

  it("confirms a worsening small-sample drop (100% → 67% → 33%) on its second scrape", async () => {
    const healthy = { ...baselineEntries[0], eventsFound: 3, fillRateLocation: 100 };
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce([{ ...healthy, fillRateLocation: 67 }, ...Array.from({ length: 8 }, () => healthy)] as never)
      .mockResolvedValueOnce([] as never);
    const result = await analyzeHealth("src_1", "log_w", baseInput({
      eventsFound: 3, fillRates: { ...baseFillRates, location: 33 },
    }));
    expect(result.alerts.find(a => a.type === "FIELD_FILL_DROP")?.context)
      .toMatchObject({ field: "location", baselineAvg: 100, currentRate: 33 });
  });

  it("keeps a persistent small-sample drop alerting against the baseline from before it began", async () => {
    // Ten healthy 3-event scrapes at 100% location, then 67% three times running:
    // the earlier 67% scrapes must not dilute the baseline below the 30pp gate.
    const healthy = { ...baselineEntries[0], eventsFound: 3, fillRateLocation: 100 };
    const degraded = { ...healthy, fillRateLocation: 67 };
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce([degraded, degraded, ...Array.from({ length: 8 }, () => healthy)] as never)
      .mockResolvedValueOnce([] as never);
    const result = await analyzeHealth("src_1", "log_3", baseInput({
      eventsFound: 3, fillRates: { ...baseFillRates, location: 67 },
    }));
    expect(result.alerts.find(a => a.type === "FIELD_FILL_DROP")?.context)
      .toMatchObject({ field: "location", baselineAvg: 100, currentRate: 67 });
  });

  it("generates EVENT_COUNT_ANOMALY for zero events", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      eventsFound: 0,
    }));
    expect(result.alerts.some(a => a.type === "EVENT_COUNT_ANOMALY")).toBe(true);
  });

  it("suppresses zero-event anomaly when adapter declares expectedZero (#2557)", async () => {
    // Seasonal STATIC_SCHEDULE off-season window: 0 events is expected, not a break.
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      eventsFound: 0,
      expectedZero: true,
    }));
    expect(result.alerts.find(a => a.type === "EVENT_COUNT_ANOMALY")).toBeUndefined();
    // Still marked checked so any stale prior alert auto-resolves.
    expect(result.checkedTypes).toContain("EVENT_COUNT_ANOMALY");
  });

  it("also suppresses FIELD_FILL_DROP on a benign expected-empty scrape (#2557)", async () => {
    // Off-season scrape: 0 events → computeFillRates([]) is all-zero. That must
    // NOT fire FIELD_FILL_DROP against the in-season baseline (title 100% etc.) —
    // the whole benign-empty scrape is skipped, not just the count anomaly.
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      eventsFound: 0,
      expectedZero: true,
      fillRates: { title: 0, location: 0, hares: 0, startTime: 0, runNumber: 0 },
    }));
    expect(result.alerts.find(a => a.type === "EVENT_COUNT_ANOMALY")).toBeUndefined();
    expect(result.alerts.find(a => a.type === "FIELD_FILL_DROP")).toBeUndefined();
    // Still marked checked so any stale prior alert auto-resolves.
    expect(result.checkedTypes).toContain("FIELD_FILL_DROP");
  });

  it("suppresses zero-event anomaly for very-low-baseline sources (#2560/#2563)", async () => {
    // A future-only feed (e.g. Harrier Central) averaging ~1 event legitimately
    // has empty forward windows between runs — dormancy, not a scraper break.
    // Its all-zero fill rates must not fire FIELD_FILL_DROP either.
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce(
        baselineEntries.map(e => ({ ...e, eventsFound: 1 })) as never,
      )
      .mockResolvedValueOnce([] as never);
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      eventsFound: 0,
      fillRates: { title: 0, location: 0, hares: 0, startTime: 0, runNumber: 0 },
    }));
    expect(result.alerts.find(a => a.type === "EVENT_COUNT_ANOMALY")).toBeUndefined();
    expect(result.alerts.find(a => a.type === "FIELD_FILL_DROP")).toBeUndefined();
  });

  it("still fires zero-event anomaly for healthy-baseline sources", async () => {
    // Guard against over-suppression: an 8-event source dropping to 0 is a real break.
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce(
        baselineEntries.map(e => ({ ...e, eventsFound: 8 })) as never,
      )
      .mockResolvedValueOnce([] as never);
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      eventsFound: 0,
    }));
    expect(result.alerts.some(a => a.type === "EVENT_COUNT_ANOMALY")).toBe(true);
  });

  it("generates UNMATCHED_TAGS for novel tags", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      unmatchedTags: ["NewKennel"],
    }));
    const alert = result.alerts.find(a => a.type === "UNMATCHED_TAGS");
    expect(alert).toBeDefined();
    expect(alert!.severity).toBe("WARNING");
    expect(result.healthStatus).toBe("DEGRADED");
    expect((alert!.context!.tags as string[])).toContain("NewKennel");
  });

  it("includes all check types in checkedTypes when baseline exists", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput());
    expect(result.checkedTypes).toContain("SCRAPE_FAILURE");
    expect(result.checkedTypes).toContain("CONSECUTIVE_FAILURES");
    expect(result.checkedTypes).toContain("EVENT_COUNT_ANOMALY");
    expect(result.checkedTypes).toContain("FIELD_FILL_DROP");
    expect(result.checkedTypes).toContain("STRUCTURE_CHANGE");
    expect(result.checkedTypes).toContain("UNMATCHED_TAGS");
    expect(result.checkedTypes).toContain("SOURCE_KENNEL_MISMATCH");
    // RECONCILE_SUPPRESSED is only checked when reconcile actually ran —
    // see the dedicated describe block below for gated behavior.
    expect(result.checkedTypes).not.toContain("RECONCILE_SUPPRESSED");
  });

  it("registers trend types in checkedTypes even when baseline is empty (#1115)", async () => {
    // Trend types are registered as checked on any successful scrape so
    // that stale alerts auto-resolve when a regime reset wipes the
    // baseline. The actual checks short-circuit when there's no baseline.
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce([] as never)  // no baseline
      .mockResolvedValueOnce([] as never);

    const result = await analyzeHealth("src_1", "log_1", baseInput());
    expect(result.checkedTypes).toContain("SCRAPE_FAILURE");
    expect(result.checkedTypes).toContain("CONSECUTIVE_FAILURES");
    expect(result.checkedTypes).toContain("SOURCE_KENNEL_MISMATCH");
    expect(result.checkedTypes).toContain("EVENT_COUNT_ANOMALY");
    expect(result.checkedTypes).toContain("FIELD_FILL_DROP");
    expect(result.checkedTypes).toContain("STRUCTURE_CHANGE");
    expect(result.checkedTypes).toContain("UNMATCHED_TAGS");
    // Verify the actual check did NOT fire alerts (baseline-empty short-circuit)
    expect(result.alerts.find((a) => a.type === "EVENT_COUNT_ANOMALY")).toBeUndefined();
    expect(result.alerts.find((a) => a.type === "FIELD_FILL_DROP")).toBeUndefined();
  });

  it("omits trend types from checkedTypes when scrape fails", async () => {
    // On scrape failure, trend types must NOT be marked checked — auto-resolve
    // would otherwise wrongly clear stale CRITICAL alerts during an outage.
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      scrapeFailed: true,
      errors: ["timeout"],
    }));
    expect(result.checkedTypes).not.toContain("EVENT_COUNT_ANOMALY");
    expect(result.checkedTypes).not.toContain("FIELD_FILL_DROP");
    expect(result.checkedTypes).not.toContain("STRUCTURE_CHANGE");
    expect(result.checkedTypes).not.toContain("UNMATCHED_TAGS");
  });

  it("does not generate UNMATCHED_TAGS for previously seen tags", async () => {
    // Baseline already had this tag
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce(
        baselineEntries.map(e => ({ ...e, unmatchedTags: ["OldTag"] })) as never,
      )
      .mockResolvedValueOnce([] as never);

    const result = await analyzeHealth("src_1", "log_1", baseInput({
      unmatchedTags: ["OldTag"],
    }));
    expect(result.alerts.find(a => a.type === "UNMATCHED_TAGS")).toBeUndefined();
  });
});

describe("SOURCE_KENNEL_MISMATCH alerts", () => {
  it("generates alert when blockedTags is non-empty", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      blockedTags: ["BoH3", "SomeH3"],
    }));

    const alert = result.alerts.find(a => a.type === "SOURCE_KENNEL_MISMATCH");
    expect(alert).toBeDefined();
    expect(alert!.severity).toBe("WARNING");
    expect(alert!.title).toContain("2 kennel tags blocked");
    expect((alert!.context!.tags as string[])).toEqual(["BoH3", "SomeH3"]);
  });

  it("does not generate alert when blockedTags is empty", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      blockedTags: [],
    }));
    expect(result.alerts.find(a => a.type === "SOURCE_KENNEL_MISMATCH")).toBeUndefined();
  });

  it("does not generate alert when blockedTags is undefined", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput());
    expect(result.alerts.find(a => a.type === "SOURCE_KENNEL_MISMATCH")).toBeUndefined();
  });

  it("generates alert even without baseline data", async () => {
    // No prior scrapes
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce([] as never)  // no baseline
      .mockResolvedValueOnce([] as never);

    const result = await analyzeHealth("src_1", "log_1", baseInput({
      blockedTags: ["BoH3"],
    }));
    const alert = result.alerts.find(a => a.type === "SOURCE_KENNEL_MISMATCH");
    expect(alert).toBeDefined();
  });

  it("sets DEGRADED status when blocked tags cause WARNING", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      blockedTags: ["BoH3"],
    }));
    expect(result.healthStatus).toBe("DEGRADED");
  });

  it("uses singular grammar for one blocked tag", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      blockedTags: ["BoH3"],
    }));
    const alert = result.alerts.find(a => a.type === "SOURCE_KENNEL_MISMATCH");
    expect(alert!.title).toContain("1 kennel tag blocked");
    expect(alert!.title).not.toContain("tags");
  });
  it("raises the alert for events held because the host name disagrees with the account (R4)", async () => {
    const held = {
      mappedKennelCode: "ch3",
      conflictingTag: "Charlotte H3",
      accountSlug: "ChiH3",
      kennelTags: ["ch3", "Charlotte H3"],
      sourceUrl: "https://hashrego.com/events/chih3-trail",
      date: "2026-12-05",
    };
    const result = await analyzeHealth("src_1", "log_1", baseInput({ heldEvents: [held] }));

    const alert = result.alerts.find(a => a.type === "SOURCE_KENNEL_MISMATCH");
    expect(alert).toBeDefined();
    expect(alert!.title).toBe("1 event held: host kennel disagrees with account mapping");
    expect(alert!.details).toContain('ChiH3 → ch3, but host "Charlotte H3" resolves elsewhere (2026-12-05)');
    expect(alert!.context).toEqual({ tags: [], heldEvents: [held] });
  });

  it("combines blocked tags and held events into one alert", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      blockedTags: ["BoH3"],
      heldEvents: [{ mappedKennelCode: "ch3", conflictingTag: "Charlotte H3", accountSlug: "ChiH3", kennelTags: ["ch3", "Charlotte H3"] }],
    }));
    const alerts = result.alerts.filter(a => a.type === "SOURCE_KENNEL_MISMATCH");
    expect(alerts).toHaveLength(1);
    expect(alerts[0].title).toBe("1 kennel tag blocked: not linked to source; 1 event held: host kennel disagrees with account mapping");
  });
});

describe("regime-aware baseline (#1115)", () => {
  it("filters baseline by configHash equality (no OR-on-null) when currentConfigHash is provided", async () => {
    await analyzeHealth("src_1", "log_1", baseInput({ currentConfigHash: "abc123" }));

    const baselineWhere = mockScrapeLogFind.mock.calls[0][0]?.where;
    expect(baselineWhere).toMatchObject({
      sourceId: "src_1",
      status: "SUCCESS",
      configHash: "abc123",
    });
    expect(baselineWhere).not.toHaveProperty("OR");
  });

  it("falls back to NULL configHash only when source has no hashed history at all", async () => {
    // Primary empty + scrapeLog.findFirst probe finds no hashed row → fall back to NULL.
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce([] as never)  // primary (hashed): empty
      .mockResolvedValueOnce(baselineEntries as never)  // fallback (null): rows
      .mockResolvedValueOnce([] as never);  // recentAll
    mockScrapeLogFindFirst.mockResolvedValueOnce(null);  // no prior hashed row

    await analyzeHealth("src_1", "log_1", baseInput({ currentConfigHash: "new-config" }));

    expect(mockScrapeLogFind.mock.calls[0][0]?.where).toMatchObject({ configHash: "new-config" });
    // Probe must exclude the current scrape's row — see "first post-deploy scrape" test below
    expect(mockScrapeLogFindFirst).toHaveBeenCalledWith({
      where: { sourceId: "src_1", id: { not: "log_1" }, configHash: { not: null } },
      select: { id: true },
    });
    expect(mockScrapeLogFind.mock.calls[1][0]?.where).toMatchObject({ configHash: null });
  });

  it("does NOT fall back to NULL when source has hashed rows from a previous regime", async () => {
    // Critical regression case: post-#1115 source with rows for OLD config.
    // Config edits to NEW config. Primary (NEW) is empty. Fallback MUST NOT
    // pull legacy NULL rows in — that would mix regimes (Codex finding).
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce([] as never)  // primary (hashed: NEW): empty
      .mockResolvedValueOnce([] as never);  // recentAll
    mockScrapeLogFindFirst.mockResolvedValueOnce({ id: "log_old_regime" } as never);  // prior hashed row exists

    await analyzeHealth("src_1", "log_1", baseInput({ currentConfigHash: "new-config" }));

    // findFirst probe was called (current scrape excluded)
    expect(mockScrapeLogFindFirst).toHaveBeenCalledWith({
      where: { sourceId: "src_1", id: { not: "log_1" }, configHash: { not: null } },
      select: { id: true },
    });
    // Only 2 findMany calls: primary + recentAll. No NULL fallback.
    expect(mockScrapeLogFind).toHaveBeenCalledTimes(2);
    expect(mockScrapeLogFind.mock.calls[1][0]?.select).toEqual({ status: true });
  });

  it("first post-deploy scrape: NULL fallback fires even though current row already has configHash (Codex regression)", async () => {
    // The scrape orchestrator writes configHash on the current ScrapeLog
    // BEFORE analyzeHealth runs. The findFirst probe must exclude the
    // current row, otherwise it sees its own just-written hash and
    // wrongly concludes "hashed history exists" — defeating the legacy
    // NULL fallback for every source's first post-deploy scrape.
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce([] as never)  // primary (hashed: current): empty (no prior hashed)
      .mockResolvedValueOnce(baselineEntries as never)  // fallback (null): legacy rows
      .mockResolvedValueOnce([] as never);  // recentAll
    // Probe with id-exclusion finds no PRIOR hashed row (the current row is excluded)
    mockScrapeLogFindFirst.mockResolvedValueOnce(null);

    await analyzeHealth("src_1", "log_1", baseInput({ currentConfigHash: "first-hashed" }));

    // Probe excludes the current scrape's id
    expect(mockScrapeLogFindFirst).toHaveBeenCalledWith({
      where: { sourceId: "src_1", id: { not: "log_1" }, configHash: { not: null } },
      select: { id: true },
    });
    // Fallback fired with legacy NULL rows
    expect(mockScrapeLogFind.mock.calls[1][0]?.where).toMatchObject({ configHash: null });
  });

  it("does NOT issue the NULL fallback query once hashed rows exist", async () => {
    // Primary query returns rows → fallback must not run, no findFirst probe needed.
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce(baselineEntries as never)  // primary returns 3 rows
      .mockResolvedValueOnce([] as never);  // recentAll

    await analyzeHealth("src_1", "log_1", baseInput({ currentConfigHash: "current" }));

    expect(mockScrapeLogFind).toHaveBeenCalledTimes(2);
    expect(mockScrapeLogFind.mock.calls[1][0]?.select).toEqual({ status: true });
    expect(mockScrapeLogFindFirst).not.toHaveBeenCalled();
  });

  it("filters baseline by baselineResetAt when provided", async () => {
    const reset = new Date("2026-04-15T00:00:00Z");
    await analyzeHealth("src_1", "log_1", baseInput({ baselineResetAt: reset }));

    const baselineWhere = mockScrapeLogFind.mock.calls[0][0]?.where;
    expect(baselineWhere).toMatchObject({
      startedAt: { gte: reset },
    });
  });

  it("combines configHash equality and baselineResetAt filters", async () => {
    const reset = new Date("2026-04-15T00:00:00Z");
    await analyzeHealth("src_1", "log_1", baseInput({
      currentConfigHash: "xyz789",
      baselineResetAt: reset,
    }));

    const baselineWhere = mockScrapeLogFind.mock.calls[0][0]?.where;
    expect(baselineWhere).toMatchObject({
      configHash: "xyz789",
      startedAt: { gte: reset },
    });
  });

  it("omits regime filters when neither field is provided (back-compat)", async () => {
    await analyzeHealth("src_1", "log_1", baseInput());

    const baselineWhere = mockScrapeLogFind.mock.calls[0][0]?.where;
    expect(baselineWhere).not.toHaveProperty("configHash");
    expect(baselineWhere).not.toHaveProperty("startedAt");
  });

  it("suppresses FIELD_FILL_DROP after a regime change wipes the baseline", async () => {
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce([] as never)  // primary (hashed): no rows yet for new regime
      .mockResolvedValueOnce([] as never);  // recentAll
    // Source has hashed history from the OLD regime → fallback is gated off
    mockScrapeLogFindFirst.mockResolvedValueOnce({ id: "log_old" } as never);

    const result = await analyzeHealth("src_1", "log_1", baseInput({
      currentConfigHash: "new-config",
      // Drastically different fill rates that would have triggered alerts
      // against the original 100/80/50/90/70 baseline:
      fillRates: { title: 50, location: 20, hares: 10, startTime: 30, runNumber: 0 },
    }));

    expect(result.alerts.find((a) => a.type === "FIELD_FILL_DROP")).toBeUndefined();
    expect(result.alerts.find((a) => a.type === "EVENT_COUNT_ANOMALY")).toBeUndefined();
    // But trend types ARE marked checked so stale prior-regime alerts auto-resolve
    expect(result.checkedTypes).toContain("FIELD_FILL_DROP");
    expect(result.checkedTypes).toContain("EVENT_COUNT_ANOMALY");
  });

  it("suppresses EXCESSIVE_CANCELLATIONS warning when baseline is empty (post-regime-reset)", async () => {
    // Codex finding: a legitimate first-scrape catch-up cleanup wave after a
    // regime reset shouldn't fire EXCESSIVE_CANCELLATIONS just on the >10
    // absolute threshold. Without baseline, we can't tell benign cleanup
    // from a real regression — so suppress the alert entirely.
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce([] as never)  // primary: empty
      .mockResolvedValueOnce([] as never);  // recentAll
    mockScrapeLogFindFirst.mockResolvedValueOnce({ id: "log_old" } as never);  // gate fallback off

    const result = await analyzeHealth("src_1", "log_1", baseInput({
      currentConfigHash: "new-config",
      cancelledCount: 25,  // would normally fire WARNING (> 10 absolute threshold)
      reconcileEvaluated: true,
    }));

    expect(result.alerts.find((a) => a.type === "EXCESSIVE_CANCELLATIONS")).toBeUndefined();
    // Still registered as checked so any stale prior-regime alert auto-resolves
    expect(result.checkedTypes).toContain("EXCESSIVE_CANCELLATIONS");
  });
});

describe("EXCESSIVE_CANCELLATIONS thresholds", () => {
  const cancelAlert = (r: Awaited<ReturnType<typeof analyzeHealth>>) =>
    r.alerts.find((a) => a.type === "EXCESSIVE_CANCELLATIONS");
  function mockAvgEvents(eventsFound: number) {
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce(baselineEntries.map((e) => ({ ...e, eventsFound })) as never)
      .mockResolvedValueOnce([] as never);
  }

  it("does not go CRITICAL for 1-2 cancellations on a tiny source", async () => {
    mockAvgEvents(1);
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      eventsFound: 1, cancelledCount: 2, reconcileEvaluated: true, reconcileCandidatesExamined: 3,
    }));
    expect(cancelAlert(result)).toBeUndefined();
  });

  it("goes CRITICAL for 3+ cancellations above half the rolling average", async () => {
    mockAvgEvents(4);
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      eventsFound: 4, cancelledCount: 3, reconcileEvaluated: true, reconcileCandidatesExamined: 7,
    }));
    expect(cancelAlert(result)?.severity).toBe("CRITICAL");
  });

  it("skips the >10 WARNING when the cancellations are under 5% of the events examined", async () => {
    mockAvgEvents(570);
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      eventsFound: 571, cancelledCount: 11, reconcileEvaluated: true, reconcileCandidatesExamined: 573,
    }));
    expect(cancelAlert(result)).toBeUndefined();
  });

  it("keeps the >10 WARNING when the cancellations are over 5% of the events examined", async () => {
    mockAvgEvents(63);
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      eventsFound: 63, cancelledCount: 14, reconcileEvaluated: true, reconcileCandidatesExamined: 77,
    }));
    expect(cancelAlert(result)?.severity).toBe("WARNING");
  });
});

describe("EXCESSIVE_CANCELLATIONS — mass-cancel circuit breaker", () => {
  it("raises a CRITICAL blocked alert even without a baseline", async () => {
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce([] as never)
      .mockResolvedValueOnce([] as never);
    mockScrapeLogFindFirst.mockResolvedValueOnce({ id: "log_old" } as never);

    const result = await analyzeHealth("src_1", "log_1", baseInput({
      currentConfigHash: "new-config",
      cancelledCount: 0,
      massCancelBlocked: { wouldCancel: 89, candidatesExamined: 120 },
      reconcileEvaluated: true,
    }));

    const alert = result.alerts.find((a) => a.type === "EXCESSIVE_CANCELLATIONS");
    expect(alert?.severity).toBe("CRITICAL");
    expect(alert?.title).toContain("89 of 120");
    expect(alert?.context).toEqual({ blocked: true, wouldCancel: 89, candidatesExamined: 120 });
  });

  it("raises it for a pass that judged only marked-cancelled runs, without clearing other alerts", async () => {
    mockScrapeLogFindFirst.mockResolvedValueOnce({ id: "log_old" } as never);

    const result = await analyzeHealth("src_1", "log_1", baseInput({
      eventsFound: 0,
      massCancelBlocked: { wouldCancel: 12, candidatesExamined: 12 },
      reconcileEvaluated: false,
    }));

    expect(result.alerts.find((a) => a.type === "EXCESSIVE_CANCELLATIONS")?.severity).toBe("CRITICAL");
    expect(result.checkedTypes).not.toContain("RECONCILE_SUPPRESSED");
  });

  it("does not raise the blocked alert when the breaker did not trip", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({ cancelledCount: 0, reconcileEvaluated: true }));
    expect(result.alerts.find((a) => a.type === "EXCESSIVE_CANCELLATIONS")).toBeUndefined();
  });

  it("does not check (so cannot auto-resolve) EXCESSIVE_CANCELLATIONS when reconcile was skipped", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({ cancelledCount: 0 }));
    expect(result.checkedTypes).not.toContain("EXCESSIVE_CANCELLATIONS");
  });
});

describe("RECONCILE_SUPPRESSED alerts", () => {
  it("does not check or alert when reconcile did not run", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      reconcileSuppressedKennels: ["knl_1"],
      // reconcileEvaluated omitted — simulates scrape where reconcile was skipped
    }));
    expect(result.alerts.find((a) => a.type === "RECONCILE_SUPPRESSED")).toBeUndefined();
    expect(result.checkedTypes).not.toContain("RECONCILE_SUPPRESSED");
    expect(mockKennelFindMany).not.toHaveBeenCalled();
  });

  it("registers check but skips alert when reconcile ran with no suppression", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      reconcileEvaluated: true,
      reconcileSuppressedKennels: [],
    }));
    expect(result.alerts.find((a) => a.type === "RECONCILE_SUPPRESSED")).toBeUndefined();
    expect(result.checkedTypes).toContain("RECONCILE_SUPPRESSED");
    expect(mockKennelFindMany).not.toHaveBeenCalled();
  });

  it("registers check but skips alert when reconcile ran with undefined suppression", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      reconcileEvaluated: true,
    }));
    expect(result.alerts.find((a) => a.type === "RECONCILE_SUPPRESSED")).toBeUndefined();
    expect(result.checkedTypes).toContain("RECONCILE_SUPPRESSED");
    expect(mockKennelFindMany).not.toHaveBeenCalled();
  });

  it("generates one WARNING alert with resolved shortNames and kennelsSuppressed context", async () => {
    mockKennelFindMany.mockReset();
    mockKennelFindMany.mockResolvedValueOnce([
      { id: "knl_1", shortName: "NYCH3" },
      { id: "knl_2", shortName: "BFM" },
    ] as never);

    const result = await analyzeHealth("src_1", "log_1", baseInput({
      reconcileEvaluated: true,
      reconcileSuppressedKennels: ["knl_1", "knl_2"],
    }));

    const alert = result.alerts.find((a) => a.type === "RECONCILE_SUPPRESSED");
    expect(alert).toBeDefined();
    expect(alert!.severity).toBe("WARNING");
    expect(alert!.title).toContain("2 kennels");
    expect(alert!.details).toContain("NYCH3");
    expect(alert!.details).toContain("BFM");
    expect((alert!.context!.kennelsSuppressed as string[])).toEqual(["knl_1", "knl_2"]);
    expect(result.healthStatus).toBe("DEGRADED");
  });

  it("uses singular grammar for one suppressed kennel", async () => {
    mockKennelFindMany.mockReset();
    mockKennelFindMany.mockResolvedValueOnce([
      { id: "knl_1", shortName: "NYCH3" },
    ] as never);

    const result = await analyzeHealth("src_1", "log_1", baseInput({
      reconcileEvaluated: true,
      reconcileSuppressedKennels: ["knl_1"],
    }));

    const alert = result.alerts.find((a) => a.type === "RECONCILE_SUPPRESSED");
    expect(alert!.title).toContain("1 kennel");
    expect(alert!.title).not.toMatch(/\bkennels\b/);
  });

  it("falls back to raw kennel ID when shortName lookup misses", async () => {
    mockKennelFindMany.mockReset();
    mockKennelFindMany.mockResolvedValueOnce([] as never);

    const result = await analyzeHealth("src_1", "log_1", baseInput({
      reconcileEvaluated: true,
      reconcileSuppressedKennels: ["knl_orphan"],
    }));

    const alert = result.alerts.find((a) => a.type === "RECONCILE_SUPPRESSED");
    expect(alert).toBeDefined();
    expect(alert!.details).toContain("knl_orphan");
    expect((alert!.context!.kennelsSuppressed as string[])).toEqual(["knl_orphan"]);
  });

  it("falls back to raw IDs without rejecting when kennel lookup throws", async () => {
    mockKennelFindMany.mockReset();
    mockKennelFindMany.mockRejectedValueOnce(new Error("transient DB error") as never);

    const result = await analyzeHealth("src_1", "log_1", baseInput({
      reconcileEvaluated: true,
      reconcileSuppressedKennels: ["knl_1", "knl_2"],
    }));

    const alert = result.alerts.find((a) => a.type === "RECONCILE_SUPPRESSED");
    expect(alert).toBeDefined();
    expect(alert!.details).toContain("knl_1");
    expect(alert!.details).toContain("knl_2");
    expect((alert!.context!.kennelsSuppressed as string[])).toEqual(["knl_1", "knl_2"]);
  });
});

describe("UPCOMING_RUNS_UNLISTED alerts", () => {
  const unlisted = (r: Awaited<ReturnType<typeof analyzeHealth>>) =>
    r.alerts.find((a) => a.type === "UPCOMING_RUNS_UNLISTED");
  /** The last scrape that reconciled, as its ScrapeLog row stored it. */
  function mockPreviousReconcile(reconciliation: Record<string, unknown> | null) {
    mockScrapeLogFind.mockResolvedValueOnce(
      (reconciliation ? [{ diagnosticContext: { scrapeDays: 365, reconciliation } }] : []) as never,
    );
  }
  function mockOpenAlert(kennelIds: string[]) {
    mockAlertFindFirst.mockResolvedValueOnce({ context: { kennelIds, kennels: kennelIds } } as never);
  }
  const reconciled = (overrides = {}) => baseInput({
    reconcileEvaluated: true,
    scrapeIntervalMs: MS_PER_DAY,
    keptUpcomingKennels: [],
    upcomingListedKennels: [],
    ...overrides,
  });

  beforeEach(() => {
    mockAlertFindFirst.mockReset();
    mockAlertFindFirst.mockResolvedValue(null);
    mockKennelFindMany.mockReset();
    mockKennelFindMany.mockResolvedValue([
      { id: "k_ams", shortName: "Amsterdam H3" },
      { id: "k_sel", shortName: "Seoul H3" },
    ] as never);
  });

  it("waits for a second scrape before alerting", async () => {
    mockPreviousReconcile({ keptNoUpcomingRow: 0, keptUpcomingKennels: [] });

    const result = await analyzeHealth("src_1", "log_1", reconciled({ keptUpcomingKennels: ["k_ams"] }));

    expect(unlisted(result)).toBeUndefined();
    expect(result.healthStatus).toBe("HEALTHY");
  });

  it("alerts when the last reconcile kept runs for the same kennel", async () => {
    mockPreviousReconcile({ keptNoUpcomingRow: 5, keptUpcomingKennels: ["k_ams"] });

    const result = await analyzeHealth("src_1", "log_1", reconciled({ keptUpcomingKennels: ["k_ams"] }));

    const alert = unlisted(result);
    expect(alert?.severity).toBe("WARNING");
    expect(alert?.title).toBe("No upcoming runs listed for 1 kennel");
    // The kennel, and both explanations with what to do about each.
    expect(alert?.details).toContain("Amsterdam H3");
    expect(alert?.details).toMatch(/adapter has stopped reading/i);
    expect(alert?.details).toMatch(/called off/i);
    expect(alert?.details).toContain("/admin/events");
    expect(alert?.context).toEqual({ kennelIds: ["k_ams"], kennels: ["Amsterdam H3"] });
    expect(result.healthStatus).toBe("DEGRADED");
    // Skips scrapes that failed or were forced in between: they reconciled nothing.
    expect(mockScrapeLogFind).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        sourceId: "src_1",
        id: { not: "log_1" },
        diagnosticContext: { path: ["reconciliation", "keptNoUpcomingRow"], gte: 0 },
      },
      orderBy: { startedAt: "desc" },
    }));
  });

  it("names only the kennels held twice in a row on a multi-kennel source", async () => {
    mockPreviousReconcile({ keptNoUpcomingRow: 2, keptUpcomingKennels: ["k_sel"] });

    const result = await analyzeHealth("src_1", "log_1", reconciled({ keptUpcomingKennels: ["k_ams", "k_sel"] }));

    expect(unlisted(result)?.context).toEqual({ kennelIds: ["k_sel"], kennels: ["Seoul H3"] });
  });

  it("alerts at once on a source scraped less than daily", async () => {
    const result = await analyzeHealth("src_1", "log_1", reconciled({
      keptUpcomingKennels: ["k_ams"], scrapeIntervalMs: 7 * MS_PER_DAY,
    }));

    expect(unlisted(result)?.context).toMatchObject({ kennelIds: ["k_ams"] });
  });

  it.each([
    ["no earlier reconcile", null],
    ["a row from before the field existed", { keptNoUpcomingRow: 5 }],
  ])("waits when the history has %s", async (_label, previous) => {
    mockPreviousReconcile(previous);
    const result = await analyzeHealth("src_1", "log_1", reconciled({ keptUpcomingKennels: ["k_ams"] }));
    expect(unlisted(result)).toBeUndefined();
  });

  it("keeps an open alert up until the kennel lists an upcoming run again", async () => {
    // Nothing is held any more: the kept runs went by, or the kennel's page
    // failed and it sat this reconcile out. Neither shows the list works.
    mockOpenAlert(["k_ams"]);
    const still = await analyzeHealth("src_1", "log_1", reconciled({ upcomingListedKennels: ["k_sel"] }));
    expect(unlisted(still)?.context).toMatchObject({ kennelIds: ["k_ams"] });

    mockScrapeLogFind.mockResolvedValueOnce(baselineEntries as never).mockResolvedValueOnce([] as never);
    mockOpenAlert(["k_ams"]);
    const back = await analyzeHealth("src_1", "log_1", reconciled({ upcomingListedKennels: ["k_ams"] }));
    expect(unlisted(back)).toBeUndefined();
    expect(back.checkedTypes).toContain("UPCOMING_RUNS_UNLISTED");
  });

  it("drops a recovered kennel from an open alert, keeps the rest and adds new ones", async () => {
    mockOpenAlert(["k_back", "k_ams"]);
    mockPreviousReconcile({ keptNoUpcomingRow: 1, keptUpcomingKennels: ["k_sel"] });

    const result = await analyzeHealth("src_1", "log_1", reconciled({
      keptUpcomingKennels: ["k_sel"], upcomingListedKennels: ["k_back"],
    }));

    expect(unlisted(result)?.title).toBe("No upcoming runs listed for 2 kennels");
    expect(unlisted(result)?.context).toEqual({
      kennelIds: ["k_ams", "k_sel"], kennels: ["Amsterdam H3", "Seoul H3"],
    });
  });

  it("stays quiet once a person resolved the alert and nothing upcoming is held", async () => {
    const result = await analyzeHealth("src_1", "log_1", reconciled());

    expect(unlisted(result)).toBeUndefined();
  });

  it("leaves a tripped mass-cancel breaker to its own alert, and an open one untouched", async () => {
    const result = await analyzeHealth("src_1", "log_1", reconciled({
      keptUpcomingKennels: ["k_ams"],
      scrapeIntervalMs: 7 * MS_PER_DAY,
      massCancelBlocked: { wouldCancel: 12, candidatesExamined: 14 },
    }));

    expect(result.alerts.map((a) => a.type)).toEqual(["EXCESSIVE_CANCELLATIONS"]);
    expect(result.checkedTypes).not.toContain("UPCOMING_RUNS_UNLISTED");
  });

  it("does not check or alert when reconcile did not run", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      keptUpcomingKennels: ["k_ams"], scrapeIntervalMs: 7 * MS_PER_DAY,
    }));

    expect(unlisted(result)).toBeUndefined();
    expect(result.checkedTypes).not.toContain("UPCOMING_RUNS_UNLISTED");
  });
});

const mockAlertFindMany = vi.mocked(prisma.alert.findMany);
const mockAlertUpdate = vi.mocked(prisma.alert.update);

describe("UPCOMING_RUNS_UNLISTED from one scrape to the next", () => {
  type Row = { id: string; status: string; snoozedUntil: Date | null; context: { kennelIds: string[] } };
  type StatusFilter = string | { in?: string[]; not?: string };
  let alert: Row | null;
  let history: unknown[];

  const find = (status: StatusFilter) => {
    if (!alert) return null;
    const matches = typeof status === "string"
      ? alert.status === status
      : (status.in?.includes(alert.status) ?? alert.status !== status.not);
    return matches ? alert : null;
  };

  /** One reconciled scrape: health check, alert writes, then its ScrapeLog row. */
  async function scrape(held: string[], listed: string[] = []) {
    const { alerts, checkedTypes } = await analyzeHealth("src_1", "log_1", baseInput({
      reconcileEvaluated: true,
      scrapeIntervalMs: MS_PER_DAY,
      keptUpcomingKennels: held,
      upcomingListedKennels: listed,
    }));
    await persistAlerts("src_1", "log_1", alerts);
    await autoResolveCleared("src_1", new Set(alerts.map((a) => a.type)), false, checkedTypes);
    history.unshift({ diagnosticContext: { reconciliation: {
      keptNoUpcomingRow: held.length, keptUpcomingKennels: held, upcomingListedKennels: listed,
    } } });
  }
  const snoozeUntil = (ms: number) => Object.assign(alert!, { status: "SNOOZED", snoozedUntil: new Date(Date.now() + ms) });

  beforeEach(() => {
    alert = null;
    history = [];
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind.mockImplementation((({ where, take }: { where: object; take: number }) =>
      Promise.resolve("diagnosticContext" in where ? history.slice(0, take) : [])) as never);
    mockAlertFindFirst.mockReset();
    mockAlertFindFirst.mockImplementation((({ where }: { where: { status: StatusFilter } }) =>
      Promise.resolve(find(where.status))) as never);
    mockAlertFindMany.mockReset();
    mockAlertFindMany.mockImplementation((({ where }: { where: { status: StatusFilter } }) =>
      Promise.resolve([find(where.status)].filter(Boolean))) as never);
    mockAlertUpdate.mockReset();
    mockAlertUpdate.mockImplementation((({ data }: { data: object }) =>
      Promise.resolve(Object.assign(alert!, data))) as never);
    vi.mocked(prisma.alert.create).mockReset();
    vi.mocked(prisma.alert.create).mockImplementation((({ data }: { data: object }) => {
      alert = { id: "alert_1", status: "OPEN", snoozedUntil: null, ...data } as Row;
      return Promise.resolve(alert);
    }) as never);
  });
  afterEach(() => {
    for (const mock of [mockScrapeLogFind, mockAlertFindFirst, mockAlertFindMany, mockAlertUpdate]) mock.mockReset();
    vi.mocked(prisma.alert.create).mockReset();
  });

  it("opens on the second held scrape and resolves when the source lists a run", async () => {
    await scrape(["k_ams"]);
    expect(alert).toBeNull();
    await scrape(["k_ams"]);
    expect(alert).toMatchObject({ status: "OPEN", context: { kennelIds: ["k_ams"] } });
    await scrape([], ["k_ams"]);
    expect(alert).toMatchObject({ status: "RESOLVED" });
  });

  it("looks past a scrape that left the kennel out", async () => {
    // Its page failed or its dates didn't parse: neither held nor listed.
    await scrape(["k_ams"]);
    await scrape([], ["k_sel"]);
    await scrape(["k_ams"]);
    expect(alert).toMatchObject({ status: "OPEN", context: { kennelIds: ["k_ams"] } });
  });

  it("starts over when the source listed a run in between", async () => {
    await scrape(["k_ams"]);
    await scrape([], ["k_ams"]);
    await scrape(["k_ams"]);
    expect(alert).toBeNull();
  });

  it("reopens after a snooze if the page is still empty, even once the kept runs have gone by", async () => {
    await scrape(["k_ams"]);
    await scrape(["k_ams"]);
    snoozeUntil(MS_PER_DAY);
    await scrape([]);
    expect(alert).toMatchObject({ status: "SNOOZED" });
    snoozeUntil(-1000);
    await scrape([]);
    expect(alert).toMatchObject({ status: "OPEN", snoozedUntil: null, context: { kennelIds: ["k_ams"] } });
  });

  it("stays quiet after a snooze if the source listed a run during it", async () => {
    await scrape(["k_ams"]);
    await scrape(["k_ams"]);
    snoozeUntil(MS_PER_DAY);
    await scrape([], ["k_ams"]);
    snoozeUntil(-1000);
    await scrape([]);
    expect(alert).toMatchObject({ status: "SNOOZED", context: { kennelIds: [] } });
  });

  it("names a kennel that went missing during the snooze once it ends", async () => {
    await scrape(["k_ams"]);
    await scrape(["k_ams"]);
    snoozeUntil(MS_PER_DAY);
    await scrape(["k_ams", "k_sel"]);
    await scrape(["k_ams", "k_sel"]);
    expect(alert).toMatchObject({ status: "SNOOZED" });
    snoozeUntil(-1000);
    await scrape([]);
    expect(alert).toMatchObject({ status: "OPEN", context: { kennelIds: ["k_ams", "k_sel"] } });
  });
});

describe("autoResolveCleared", () => {
  beforeEach(() => {
    mockAlertFindMany.mockReset();
    mockAlertUpdate.mockReset();
  });

  it("resolves OPEN alerts whose type is not in candidate set", async () => {
    mockAlertFindMany.mockResolvedValueOnce([
      { id: "alert_1", type: "EVENT_COUNT_ANOMALY", details: "Old details" },
    ] as never);
    mockAlertUpdate.mockResolvedValue({} as never);

    const count = await autoResolveCleared("src_1", new Set(["SCRAPE_FAILURE"]), false);

    expect(count).toBe(1);
    expect(mockAlertUpdate).toHaveBeenCalledWith({
      where: { id: "alert_1" },
      data: expect.objectContaining({
        status: "RESOLVED",
        resolvedAt: expect.any(Date),
      }),
    });
  });

  it("does not resolve alerts whose type IS in candidate set", async () => {
    mockAlertFindMany.mockResolvedValueOnce([
      { id: "alert_1", type: "SCRAPE_FAILURE", details: "Still failing" },
    ] as never);

    const count = await autoResolveCleared("src_1", new Set(["SCRAPE_FAILURE"]), false);

    expect(count).toBe(0);
    expect(mockAlertUpdate).not.toHaveBeenCalled();
  });

  it("skips entirely when scrapeFailed is true", async () => {
    const count = await autoResolveCleared("src_1", new Set(), true);

    expect(count).toBe(0);
    expect(mockAlertFindMany).not.toHaveBeenCalled();
  });

  it("resolves multiple alerts of different types (partial)", async () => {
    mockAlertFindMany.mockResolvedValueOnce([
      { id: "alert_1", type: "EVENT_COUNT_ANOMALY", details: "Drop" },
      { id: "alert_2", type: "FIELD_FILL_DROP", details: "Fill drop" },
      { id: "alert_3", type: "UNMATCHED_TAGS", details: "Tags" },
    ] as never);
    mockAlertUpdate.mockResolvedValue({} as never);

    const count = await autoResolveCleared("src_1", new Set(["UNMATCHED_TAGS"]), false);

    expect(count).toBe(2);
    expect(mockAlertUpdate).toHaveBeenCalledTimes(2);
    const updatedIds = mockAlertUpdate.mock.calls.map(c => c[0].where.id);
    expect(updatedIds).toContain("alert_1");
    expect(updatedIds).toContain("alert_2");
    expect(updatedIds).not.toContain("alert_3");
  });

  it("handles null details gracefully", async () => {
    mockAlertFindMany.mockResolvedValueOnce([
      { id: "alert_1", type: "EVENT_COUNT_ANOMALY", details: null },
    ] as never);
    mockAlertUpdate.mockResolvedValue({} as never);

    const count = await autoResolveCleared("src_1", new Set(), false);

    expect(count).toBe(1);
    expect(mockAlertUpdate).toHaveBeenCalledWith({
      where: { id: "alert_1" },
      data: expect.objectContaining({
        details: expect.stringContaining("[Auto-resolved:"),
      }),
    });
  });

  it("does not resolve alerts whose type was not in checkedTypes", async () => {
    mockAlertFindMany.mockResolvedValueOnce([
      { id: "alert_1", type: "EVENT_COUNT_ANOMALY", details: "Drop" },
      { id: "alert_2", type: "SCRAPE_FAILURE", details: "Fail" },
    ] as never);
    mockAlertUpdate.mockResolvedValue({} as never);

    // Only SCRAPE_FAILURE was checked; EVENT_COUNT_ANOMALY was not evaluated
    const checkedTypes = new Set(["SCRAPE_FAILURE"]);
    const count = await autoResolveCleared("src_1", new Set(), false, checkedTypes);

    expect(count).toBe(1);
    expect(mockAlertUpdate).toHaveBeenCalledTimes(1);
    expect(mockAlertUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "alert_2" } }),
    );
  });

  it("resolves all cleared alerts when checkedTypes is omitted", async () => {
    mockAlertFindMany.mockResolvedValueOnce([
      { id: "alert_1", type: "EVENT_COUNT_ANOMALY", details: "Drop" },
      { id: "alert_2", type: "FIELD_FILL_DROP", details: "Fill" },
    ] as never);
    mockAlertUpdate.mockResolvedValue({} as never);

    // No checkedTypes passed — backward-compatible, resolves all non-candidate
    const count = await autoResolveCleared("src_1", new Set(), false);

    expect(count).toBe(2);
    expect(mockAlertUpdate).toHaveBeenCalledTimes(2);
  });
});

describe("analyzeHealth structure fingerprint baseline", () => {
  const V2_A = `v2:${"a".repeat(64)}`;
  const V2_B = `v2:${"b".repeat(64)}`;
  // Both values really exist in prod ScrapeLog rows from before the v2 algorithm.
  const LEGACY_SHARED_CONSTANT = `ee36fdcc51${"0".repeat(54)}`;
  const LEGACY_OTHER = `c187175750${"0".repeat(54)}`;

  function mockBaselineHash(structureHash: string | null) {
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce(baselineEntries.map((e) => ({ ...e, structureHash })) as never)
      .mockResolvedValueOnce([] as never);
    mockAlertFindMany.mockReset();
    mockAlertFindMany.mockResolvedValue([] as never);
  }

  const structureAlerts = (result: Awaited<ReturnType<typeof analyzeHealth>>) =>
    result.alerts.filter((a) => a.type === "STRUCTURE_CHANGE");

  it.each([
    ["the legacy shared constant", LEGACY_SHARED_CONSTANT],
    ["any other legacy hash", LEGACY_OTHER],
  ])("treats %s as no baseline on the first v2 scrape", async (_label, legacyHash) => {
    mockBaselineHash(legacyHash);

    const result = await analyzeHealth("src_1", "log_1", baseInput({ structureHash: V2_A }));

    expect(structureAlerts(result)).toHaveLength(0);
    expect(result.healthStatus).toBe("HEALTHY");
    expect(result.checkedTypes).toContain("STRUCTURE_CHANGE");
    // No baseline means no "structure stabilized" claim either.
    expect(mockAlertFindMany).not.toHaveBeenCalled();
  });

  function mockHashHistory(...hashes: (string | null)[]) {
    mockScrapeLogFind.mockReset();
    mockScrapeLogFind
      .mockResolvedValueOnce(
        hashes.map((structureHash, i) => ({ ...baselineEntries[i % baselineEntries.length], id: `log_h${i}`, structureHash })) as never,
      )
      .mockResolvedValueOnce([] as never);
  }
  const degraded = { eventsFound: 2, structureHash: V2_B };

  it("waits on the first scrape with a new hash, even when quality dropped", async () => {
    mockHashHistory(V2_A, V2_A, V2_A);
    const result = await analyzeHealth("src_1", "log_1", baseInput(degraded));
    expect(structureAlerts(result)).toHaveLength(0);
    expect(result.checkedTypes).toContain("STRUCTURE_CHANGE");
  });

  it("stays quiet when a held hash change left extraction unchanged (no INFO alerts)", async () => {
    mockHashHistory(V2_B, V2_A, V2_A);
    const result = await analyzeHealth("src_1", "log_1", baseInput({ structureHash: V2_B }));
    expect(structureAlerts(result)).toHaveLength(0);
  });

  it("raises a WARNING when the new hash held for two scrapes and quality dropped", async () => {
    mockHashHistory(V2_B, V2_A, V2_A);
    const [alert] = structureAlerts(await analyzeHealth("src_1", "log_1", baseInput(degraded)));
    expect(alert?.severity).toBe("WARNING");
    expect(alert?.context).toMatchObject({
      previousHash: V2_A, currentHash: V2_B, previousEventCount: 10, currentEventCount: 2,
    });
    // Linked to the scrape where the new hash first appeared.
    expect(alert?.scrapeLogId).toBe("log_h0");
  });

  it("stays quiet once the hash has been stable for longer, and resolves nothing itself", async () => {
    mockHashHistory(V2_B, V2_B, V2_A);
    const result = await analyzeHealth("src_1", "log_1", baseInput(degraded));
    expect(structureAlerts(result)).toHaveLength(0);
    // Open alerts clear through autoResolveCleared, not inside the check.
    expect(mockAlertFindMany).not.toHaveBeenCalled();
  });

  it("stays quiet for a fingerprint that flips back and forth", async () => {
    mockHashHistory(V2_A, V2_B, V2_A);
    const result = await analyzeHealth("src_1", "log_1", baseInput(degraded));
    expect(structureAlerts(result)).toHaveLength(0);
  });

  it("compares with hashes from the same algorithm, past any older ones", async () => {
    mockHashHistory(LEGACY_SHARED_CONSTANT, V2_B, V2_A);
    const [alert] = structureAlerts(await analyzeHealth("src_1", "log_1", baseInput(degraded)));
    expect(alert?.context).toMatchObject({ previousHash: V2_A, currentHash: V2_B });
  });

  it("stays quiet when the source reports no hash at all", async () => {
    mockBaselineHash(V2_A);

    const result = await analyzeHealth("src_1", "log_1", baseInput());

    expect(structureAlerts(result)).toHaveLength(0);
  });
});

describe("persistAlerts", () => {
  const candidate = {
    type: "FIELD_FILL_DROP" as const,
    severity: "WARNING" as const,
    title: "Fill rate dropped for 2 fields: title, location",
    details: "d",
    scrapeLogId: "log_first",
  };

  it("refreshes the title of an open alert and links the candidate's scrape log", async () => {
    vi.mocked(prisma.alert.findFirst).mockResolvedValueOnce({ id: "alert_1" } as never);
    vi.mocked(prisma.alert.update).mockResolvedValue({} as never);
    await persistAlerts("src_1", "log_now", [candidate]);
    expect(prisma.alert.update).toHaveBeenCalledWith({
      where: { id: "alert_1" },
      data: expect.objectContaining({ title: candidate.title, scrapeLogId: "log_first" }),
    });
  });

  it("creates a new alert linked to the current scrape when the candidate names none", async () => {
    vi.mocked(prisma.alert.findFirst).mockResolvedValue(null as never);
    vi.mocked(prisma.alert.create).mockResolvedValue({} as never);
    await persistAlerts("src_1", "log_now", [{ ...candidate, scrapeLogId: undefined }]);
    expect(prisma.alert.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ scrapeLogId: "log_now", title: candidate.title }),
    });
  });
});

describe("analyzeHealth — skipped all-day runs", () => {
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const run = (offset: number, runNumber: number) => ({
    date: day(offset), title: `Hash #${runNumber}`, runNumber, kennelTag: "pgh-h3",
  });

  it("warns about recent and upcoming runs, not old ones", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({
      skippedAllDayRuns: [run(20, 2271), run(-90, 2225), run(-3, 2269)],
    }));
    const alert = result.alerts.find((a) => a.type === "ALL_DAY_RUNS_SKIPPED");
    expect(result.healthStatus).toBe("DEGRADED");
    expect(alert?.title).toBe("2 numbered all-day runs skipped");
    expect(alert?.context).toMatchObject({ count: 2, runs: [{ runNumber: 2269 }, { runNumber: 2271 }] });
  });

  it("clears once the adapter reports none", async () => {
    const result = await analyzeHealth("src_1", "log_1", baseInput({ skippedAllDayRuns: [] }));
    expect(result.alerts).toHaveLength(0);
    expect(result.checkedTypes).toContain("ALL_DAY_RUNS_SKIPPED");
  });

  it.each([
    ["the scrape had errors", { scrapeFailed: true, errors: ["boom"], skippedAllDayRuns: [] }],
    ["the adapter doesn't report them", {}],
  ])("leaves an open alert alone when %s", async (_label, input) => {
    const result = await analyzeHealth("src_1", "log_1", baseInput(input));
    expect(result.checkedTypes).not.toContain("ALL_DAY_RUNS_SKIPPED");
  });
});
