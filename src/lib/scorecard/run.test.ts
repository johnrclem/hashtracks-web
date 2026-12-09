import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: { $queryRaw: vi.fn(), automationRun: { findFirst: vi.fn() } } }));

import { prisma } from "@/lib/db";
import type { GhIssue, OpsGithub } from "@/lib/ops-github";

import { runWeeklyScorecard, scorecardMarker } from "./run";

const NOW = new Date("2026-11-30T06:00:05Z");

function fakeGithub(existing: GhIssue[] = []) {
  const createIssue = vi.fn(async () => 3200);
  const github = {
    listIssues: vi.fn(async (q: { labels: string }) => (q.labels === "lane:decision" ? existing : [])),
    listOpenPulls: vi.fn(async () => []),
    branchRuleCount: vi.fn(async () => 0),
    createIssue,
  } as unknown as OpsGithub;
  return { github, createIssue };
}

/** Every unknown-id probe answers 404, as it should once WS1's PR 2 ships. */
const fetch404 = vi.fn(async () => new Response("not found", { status: 404 })) as unknown as typeof fetch;

/** The prediction ledger's last successful run started at `at`; every other automation has none. */
function ledgerLastRan(at: string | null) {
  vi.mocked(prisma.automationRun.findFirst).mockImplementation((async (args: { where: { automation: string } }) =>
    args.where.automation === "cron:prediction-ledger" && at ? { startedAt: new Date(at) } : null) as never);
}

/** precisionByTier's query: the 180-day band as CP2's review read it (n=21), the 30-day band as at 14 Dec 06:00 (n=5). */
function mockPredictionRows() {
  vi.mocked(prisma.$queryRaw).mockImplementation((async (strings: TemplateStringsArray, bucket: unknown) => {
    if (!strings.join("").includes("PredictionSnapshot")) return [];
    return bucket === 180
      ? [{ confidence: "HIGH", hit: BigInt(7), miss: BigInt(1) }, { confidence: "MEDIUM", hit: BigInt(10), miss: BigInt(3) }]
      : [{ confidence: "HIGH", hit: BigInt(1), miss: BigInt(1) }, { confidence: "MEDIUM", hit: BigInt(2), miss: BigInt(1) }];
  }) as never);
}

describe("runWeeklyScorecard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.$queryRaw).mockResolvedValue([] as never);
    vi.mocked(prisma.automationRun.findFirst).mockResolvedValue(null as never);
  });

  it("files a marked lane:decision issue, emails the owner and returns the table to store", async () => {
    const { github, createIssue } = fakeGithub();
    const email = vi.fn(async () => ({ sent: true as const, id: "em_1" }));

    const { issue, stored } = await runWeeklyScorecard(NOW, { github, gsc: { client: null }, fetchImpl: fetch404, email });

    expect(issue).toEqual({ number: 3200, reason: "filed" });
    const created = (createIssue.mock.calls[0] as unknown as [{ title: string; body: string; labels: string[] }])[0];
    expect(created.title).toBe("Checkpoint CP1 — 2026-11-30");
    expect(created.labels).toEqual(["lane:decision"]);
    expect(created.body.startsWith("<!-- scorecard:CP1:2026-11-30 -->")).toBe(true);

    expect(email).toHaveBeenCalledWith(
      expect.objectContaining({ subject: "Checkpoint CP1 — 2026-11-30", idempotencyKey: "weekly-scorecard/CP1/2026-11-30" }),
    );
    expect(stored).toMatchObject({ checkpoint: "CP1", preview: false, issueNumber: 3200, emailed: true });
    expect(stored.values.o1_soft404_families).toMatchObject({ v: 0 });
    expect(stored.values.o1_sitemap_read).toMatchObject({ v: null, status: "n/a" });
    expect(stored.values.o10_ruleset_on).toMatchObject({ v: 0, shown: "off" });
    expect(stored.datedChecks).toEqual([
      { id: "cp1_sitemap_read", title: "Google reads the sitemap (GSC sitemap status)", status: "not available", detail: "no GSC_SERVICE_ACCOUNT_JSON (owner action A7)" },
    ]);
  });

  it("CP3 with 5 matured post-gate rows: the cohort check says not enough data, and CP2's checks run again", async () => {
    mockPredictionRows();
    ledgerLastRan("2026-12-14T08:00:31Z");
    const { github, createIssue } = fakeGithub();
    const email = vi.fn(async () => ({ sent: true as const, id: "em_3" }));

    const { stored } = await runWeeklyScorecard(new Date("2026-12-14T08:30:04Z"), { github, gsc: { client: null }, fetchImpl: fetch404, email });

    expect(stored).toMatchObject({ checkpoint: "CP3", preview: false });
    expect(stored.datedChecks.map((c) => [c.id, c.status])).toEqual([
      ["cp1_sitemap_read", "not available"],
      ["cp2_horizon_180", "passed"],
      ["cp3_cohorts", "not enough data"],
    ]);
    expect(stored.datedChecks[1].title).toBe("180-day prediction horizon: first matured 180-day snapshots — CP2 check, run again");
    const body = (createIssue.mock.calls[0] as unknown as [{ body: string }])[0].body;
    expect(body).toContain("⏳ not enough data **First post-gate 30-day cohorts");
    expect(body).not.toMatch(/^- ❌ /m); // no dated check reads as failed
    const text = (email.mock.calls[0] as unknown as [{ text: string }])[0].text;
    expect(text).toContain("[not enough data] First post-gate 30-day cohorts");
  });

  it("doesn't judge the prediction checks when this week's ledger run hasn't succeeded", async () => {
    mockPredictionRows();
    ledgerLastRan("2026-12-07T08:00:31Z"); // last Monday's run; today's failed
    const { github, createIssue } = fakeGithub();
    const email = vi.fn(async () => ({ sent: true as const, id: "em_4" }));

    const { stored } = await runWeeklyScorecard(new Date("2026-12-14T08:30:04Z"), { github, gsc: { client: null }, fetchImpl: fetch404, email });

    expect(stored.datedChecks.map((c) => [c.id, c.status])).toEqual([
      ["cp1_sitemap_read", "not available"],
      ["cp2_horizon_180", "not available"],
      ["cp3_cohorts", "not available"],
    ]);
    expect(stored.datedChecks[2].detail).toBe(
      "the prediction ledger hasn't scored this week's snapshots (last successful run: 2026-12-07 08:00 UTC)",
    );
    // One ledger read serves both checks.
    const ledgerReads = vi.mocked(prisma.automationRun.findFirst).mock.calls.filter(
      ([args]) => (args as { where: { automation: string } }).where.automation === "cron:prediction-ledger",
    );
    expect(ledgerReads).toHaveLength(1);
    const body = (createIssue.mock.calls[0] as unknown as [{ body: string }])[0].body;
    expect(body).toContain("— not available **First post-gate 30-day cohorts");
  });

  it("judges the prediction checks on a later manual run in the same week", async () => {
    mockPredictionRows();
    ledgerLastRan("2026-12-14T08:00:31Z");
    const { github } = fakeGithub();
    const email = vi.fn(async () => ({ sent: true as const, id: "em_5" }));

    const { stored } = await runWeeklyScorecard(new Date("2026-12-16T12:00:00Z"), { github, gsc: { client: null }, fetchImpl: fetch404, email });

    expect(stored.datedChecks.find((c) => c.id === "cp2_horizon_180")?.status).toBe("passed");
  });

  it("never files twice: a retry finds its marker and reuses the issue", async () => {
    const marker = scorecardMarker({ checkpoint: "CP1", generatedAt: NOW.toISOString() });
    const prior: GhIssue = {
      number: 3199, title: "", body: `${marker}\n…`, labels: ["lane:decision"],
      createdAt: NOW, closedAt: null, stateReason: null, pull: null,
    };
    const { github, createIssue } = fakeGithub([prior]);
    const { issue } = await runWeeklyScorecard(new Date("2026-11-30T06:20:00Z"), {
      github, gsc: { client: null }, fetchImpl: fetch404, email: vi.fn(async () => ({ sent: true as const, id: "x" })),
    });
    expect(issue).toEqual({ number: 3199, reason: "already filed" });
    expect(createIssue).not.toHaveBeenCalled();
  });

  it("reports measures as not available, not a failed run, when sources are missing or down", async () => {
    vi.mocked(prisma.$queryRaw).mockRejectedValue(new Error("connection terminated"));
    vi.mocked(prisma.automationRun.findFirst).mockRejectedValue(new Error("connection terminated"));
    const email = vi.fn(async () => ({ sent: false as const, reason: "email not configured" }));
    const { issue, stored } = await runWeeklyScorecard(NOW, { github: null, gsc: { client: null }, fetchImpl: fetch404, email });
    expect(issue).toEqual({ number: null, reason: "no GitHub credential" });
    expect(stored.values.o6_failing_sources).toMatchObject({ v: null, status: "n/a" });
    expect(stored.values.o3_open_defects).toMatchObject({ v: null, status: "n/a" });
    expect(stored.emailed).toBe(false);
  });
});
