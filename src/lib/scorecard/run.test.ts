import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: { $queryRaw: vi.fn(), automationRun: { findFirst: vi.fn() } } }));

import { prisma } from "@/lib/db";
import type { GhIssue, OpsGithub } from "@/lib/ops-github";

import { runWeeklyScorecard, scorecardMarker } from "./run";

const NOW = new Date("2027-01-11T08:30:05Z");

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
  vi.mocked(prisma.automationRun.findFirst).mockImplementation((async (args: { where: { automation: unknown } }) =>
    JSON.stringify(args.where.automation).includes("cron:prediction-ledger") && at ? { startedAt: new Date(at) } : null) as never);
}

/** A run at `now` with the ledger last successful at `ledgerAt` (null: never) and {@link mockPredictionRows}. */
async function runWithLedger(now: string, ledgerAt: string | null) {
  mockPredictionRows();
  ledgerLastRan(ledgerAt);
  const { github, createIssue } = fakeGithub();
  const email = vi.fn(async (_msg: { text: string }) => ({ sent: true as const, id: "em" }));
  const { stored } = await runWeeklyScorecard(new Date(now), { github, gsc: { client: null }, fetchImpl: fetch404, email });
  return { stored, createIssue, email };
}

/** precisionByTier's query: the 180-day band with 21 matured rows, the 30-day band with 5. */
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
    expect(created.title).toBe("Checkpoint CP5 — 2027-01-11");
    expect(created.labels).toEqual(["lane:decision"]);
    expect(created.body.startsWith("<!-- scorecard:CP5:2027-01-11 -->")).toBe(true);

    expect(email).toHaveBeenCalledWith(
      expect.objectContaining({ subject: "Checkpoint CP5 — 2027-01-11", idempotencyKey: "weekly-scorecard/CP5/2027-01-11" }),
    );
    expect(stored).toMatchObject({ checkpoint: "CP5", preview: false, issueNumber: 3200, emailed: true });
    expect(stored.values.o1_soft404_families).toMatchObject({ v: 0 });
    // The week's defects feed two groups of measures from one read.
    const weekReads = vi.mocked(github.listIssues).mock.calls.filter(([q]) => q.labels === "lane:defect" && q.state === "all");
    expect(weekReads).toHaveLength(1);
    expect(stored.values.o1_sitemap_read).toMatchObject({ v: null, status: "n/a" });
    expect(stored.values.o10_ruleset_on).toMatchObject({ v: 0, shown: "off" });
    expect(stored.datedChecks[0]).toEqual({
      id: "sitemap_read", title: "Google reads the sitemap (GSC sitemap status)", status: "not available", detail: "no GSC_SERVICE_ACCOUNT_JSON (owner action A7)",
    });
  });

  it("CP6 with 5 matured post-gate rows: the cohort check says not enough data, and CP5's automated checks run again", async () => {
    const { stored, createIssue, email } = await runWithLedger("2027-01-18T08:30:04Z", "2027-01-18T08:00:31Z");

    expect(stored).toMatchObject({ checkpoint: "CP6", preview: false });
    expect(stored.datedChecks.map((c) => [c.id, c.status])).toEqual([
      ["sitemap_read", "not available"],
      ["horizon_180", "passed"],
      ["post_gate_cohorts", "not enough data"],
      ["deep_dive_cadence", "manual"],
      ["dark_kennel_recheck", "manual"],
      ["hub_indexing", "manual"],
    ]);
    expect(stored.datedChecks[1].title).toBe("180-day predictions: precision by confidence — CP5 check, run again");
    const body = (createIssue.mock.calls[0] as unknown as [{ body: string }])[0].body;
    expect(body).toContain("⏳ not enough data **30-day predictions since the gate");
    expect(body).not.toMatch(/^- ❌ /m); // no dated check reads as failed
    const text = (email.mock.calls[0] as unknown as [{ text: string }])[0].text;
    expect(text).toContain("[not enough data] 30-day predictions since the gate");
  });

  it("doesn't judge the prediction checks when this week's ledger run hasn't succeeded", async () => {
    // Last Monday's run is the newest success: today's failed.
    const { stored, createIssue } = await runWithLedger("2027-01-11T08:30:04Z", "2027-01-04T08:00:31Z");

    expect(stored.datedChecks.map((c) => [c.id, c.status])).toEqual([
      ["sitemap_read", "not available"],
      ["horizon_180", "not available"],
      ["post_gate_cohorts", "not available"],
    ]);
    expect(stored.datedChecks[2].detail).toBe(
      "the prediction ledger hasn't scored this week's snapshots (last successful run: 2027-01-04 08:00 UTC)",
    );
    const body = (createIssue.mock.calls[0] as unknown as [{ body: string }])[0].body;
    expect(body).toContain("— not available **30-day predictions since the gate");
  });

  it("says the ledger never ran when it has no successful run at all", async () => {
    const { stored } = await runWithLedger("2027-01-11T08:30:04Z", null);
    expect(stored.datedChecks.find((c) => c.id === "post_gate_cohorts")).toMatchObject({
      status: "not available",
      detail: "the prediction ledger hasn't scored this week's snapshots (last successful run: never)",
    });
  });

  it("judges the prediction checks on a later manual run in the same week", async () => {
    const { stored } = await runWithLedger("2027-01-13T12:00:00Z", "2027-01-11T08:00:31Z");

    expect(stored.datedChecks.find((c) => c.id === "horizon_180")?.status).toBe("passed");
  });

  it("never files twice: a retry finds its marker and reuses the issue", async () => {
    const marker = scorecardMarker({ checkpoint: "CP5", generatedAt: NOW.toISOString() });
    const prior: GhIssue = {
      number: 3199, title: "", body: `${marker}\n…`, labels: ["lane:decision"],
      createdAt: NOW, closedAt: null, stateReason: null, pull: null,
    };
    const { github, createIssue } = fakeGithub([prior]);
    const { issue } = await runWeeklyScorecard(new Date("2027-01-11T08:50:00Z"), {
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
