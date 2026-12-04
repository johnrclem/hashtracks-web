import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: {} }));

import { prisma } from "@/lib/db";
import type { GhIssue, GhPull, OpsGithub } from "@/lib/ops-github";

import { isAgentOrWorkstreamPr } from "@/lib/ops-github";

import { DISPLAY_EVENT_WHERE, withinScheduleOnlyDisplayHorizon } from "@/lib/event-filters";

import { DARK_KENNELS_2026_11, type DarkKennel } from "./dark-kennels-2026-11";

import {
  autonomyMeasures,
  breakToCleared,
  darkKennelMeasures,
  darkKennelValues,
  githubMeasures,
  MANUAL_MEASURES,
  sqlMeasures,
  median,
  soft404Measure,
  unpostedShownBeyondHorizonWhere,
} from "./measures";

const NOW = new Date("2026-11-30T06:00:00Z");
const ago = (h: number) => new Date(NOW.getTime() - h * 3_600_000);
const issue = (n: number, o: Partial<GhIssue> = {}): GhIssue => ({
  number: n, title: "", body: "", labels: [], createdAt: ago(500), closedAt: null, stateReason: null, pull: null, ...o,
});
const pull = (n: number, o: Partial<GhPull> = {}): GhPull => ({
  number: n, title: "", url: "", draft: false, labels: [], createdAt: ago(10), headSha: "s",
  headRef: "main-fix", author: "johnrclem", authorIsBot: false, ...o,
});

describe("isAgentOrWorkstreamPr", () => {
  it("counts bot authors, agent and session branches and agent labels; not the owner's own PRs", () => {
    expect(isAgentOrWorkstreamPr(pull(1, { authorIsBot: true }))).toBe(true);
    expect(isAgentOrWorkstreamPr(pull(2, { headRef: "claude/ws10-weekly-scorecard" }))).toBe(true);
    expect(isAgentOrWorkstreamPr(pull(3, { headRef: "audit-fix/hc-cluster" }))).toBe(true);
    expect(isAgentOrWorkstreamPr(pull(4, { labels: ["onboarding-impl"] }))).toBe(true);
    expect(isAgentOrWorkstreamPr(pull(5, { headRef: "fix-typo" }))).toBe(false);
  });
});

describe("githubMeasures", () => {
  it("computes defect flow, the owner queue, handoff merging and agent merges", async () => {
    const github = {
      listIssues: vi.fn(async (q: { labels: string; state: string }) => {
        // One read of every defect updated this week: this week's closes and opens, plus older ones.
        if (q.labels === "lane:defect" && q.state === "all")
          return [
            issue(1, { closedAt: ago(10), stateReason: "completed" }),
            issue(2, { closedAt: ago(20), stateReason: "completed" }),
            issue(3, { closedAt: ago(30), stateReason: "not_planned" }),
            issue(4, { closedAt: ago(300), stateReason: "completed" }),
            issue(5, { createdAt: ago(5) }),
            issue(6, { createdAt: ago(400) }),
          ];
        if (q.labels === "lane:defect") return [issue(7), issue(8), issue(9, { pull: { mergedAt: null, draft: false } })];
        if (q.labels === "onboarding-handoff")
          return [
            issue(3067, { createdAt: ago(260), pull: { mergedAt: null, draft: false } }),
            issue(3030, { createdAt: ago(200), pull: { mergedAt: ago(199), draft: false } }),
            issue(3110, { createdAt: ago(5), pull: { mergedAt: null, draft: false } }),
          ];
        if (q.labels === "audit-fix")
          return [
            // Opened 10 days ago, merged this week: counts.
            issue(2974, { createdAt: ago(240), pull: { mergedAt: ago(30), draft: false } }),
            // Merged this week but opened 17 days ago: a cleared backlog, not flow.
            issue(2900, { createdAt: ago(17 * 24), pull: { mergedAt: ago(20), draft: false } }),
          ];
        return [];
      }),
      listOpenPulls: vi.fn(async () => [
        pull(2974, { labels: ["audit-fix"], createdAt: ago(300) }),
        pull(3150, { headRef: "claude/ws1", createdAt: ago(20) }),
        pull(1026, { createdAt: ago(5000) }),
        pull(3151, { headRef: "claude/x", labels: ["owner-approved"] }),
      ]),
      branchRuleCount: vi.fn(async () => 3),
    } as unknown as OpsGithub;

    const v = await githubMeasures(github, NOW);
    expect(v.o3_defects_closed_week).toMatchObject({ value: 2, note: "3 closed in all" });
    expect(v.o3_not_planned_share).toMatchObject({ value: 33, display: "33% (1/3)" });
    expect(v.o3_defects_opened_week.value).toBe(1);
    expect(v.o3_open_defects.value).toBe(2);
    expect(v.o4_waiting_prs).toEqual({ value: 2, display: "2 (#2974, #3150)" });
    expect(v.o4_oldest_waiting_h).toEqual({ value: 300, display: "300 h (#2974)" });
    expect(v.o4_handoffs_self_merged).toEqual({ value: 50, display: "50% (1/2)" });
    expect(v.o5_agent_prs_merged_14d).toEqual({ value: 1, display: "1 (#2974)" });
    // Completed closes this week: #1 open 490 h, #2 open 480 h → median 485 h.
    expect(v.o11_defect_filed_to_fixed_median_h).toEqual({ value: 485, display: "485 h (20.2 d, n=2)" });
    expect(v.o10_ruleset_on).toEqual({ value: 3, display: "on (3 rules)" });
  });

  it("reports every GitHub measure as not available without a credential", async () => {
    const v = await githubMeasures(null, NOW);
    expect(v.o4_waiting_prs).toMatchObject({ value: null });
  });
});

describe("soft404Measure", () => {
  it("counts route families that answer an unknown id with 200", async () => {
    const fetchImpl = vi.fn(async (url: string) =>
      new Response("", { status: url.includes("/hareline/") ? 404 : 200 }),
    ) as unknown as typeof fetch;
    const v = await soft404Measure(fetchImpl);
    expect(v.o1_soft404_families).toEqual({ value: 2, note: "/kennels 200, /kennels/region 200, /hareline 404" });
  });
});

describe("unpostedShownBeyondHorizonWhere (O7)", () => {
  it("counts unposted runs past the 90-day horizon through the listings' own filters", () => {
    const today = new Date("2026-11-27T12:00:00Z");
    const where = unpostedShownBeyondHorizonWhere(today);
    expect(where).toMatchObject(DISPLAY_EVENT_WHERE);
    expect(where.date).toEqual({ gt: new Date("2027-02-25T12:00:00Z") });
    expect(where.AND).toEqual([
      withinScheduleOnlyDisplayHorizon(today),
      { OR: [{ isScheduleOnly: true }, { rawEvents: { none: {} } }] },
    ]);
  });
});

describe("median", () => {
  it("handles odd, even and empty lists", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe("breakToCleared (O11)", () => {
  it("rounds median and p90 and notes alerts still open", () => {
    expect(breakToCleared({ median: 48.163, p90: 248.24, resolved: BigInt(24), open: BigInt(2) })).toEqual({
      o11_break_cleared_median_h: { value: 48.2, note: "n=24 resolved; 2 still open, not counted" },
      o11_break_cleared_p90_h: { value: 248.2, note: "n=24 resolved; 2 still open, not counted" },
    });
  });

  it("is not available, never 0, when nothing resolved", () => {
    const v = breakToCleared({ median: null, p90: null, resolved: BigInt(0), open: BigInt(3) });
    expect(v.o11_break_cleared_median_h.value).toBeNull();
    expect(v.o11_break_cleared_p90_h.value).toBeNull();
  });
});

describe("autonomyMeasures (O11, O5 guardrail)", () => {
  const OWNER = "johnrclem";
  const labeled = (h: number, actor = OWNER, label = "owner-approved") => ({ label, actor, createdAt: ago(h) });

  function fakeGithub(over: Partial<OpsGithub> = {}): OpsGithub {
    return {
      listIssues: vi.fn(async (q: { labels: string; state: string }) => {
        if (q.labels === "lane:defect")
          return [
            issue(10, { closedAt: ago(5), stateReason: "completed" }),
            issue(11, { closedAt: ago(6), stateReason: "completed" }),
            issue(12, { closedAt: ago(7), stateReason: "completed" }),
            issue(13, { closedAt: ago(8), stateReason: "completed" }),
            issue(14, { closedAt: ago(9), stateReason: "not_planned" }),
            issue(15, { closedAt: ago(400), stateReason: "completed" }),
          ];
        if (q.labels === "lane:ops" && q.state === "open")
          // Open since 10 days ago: only the last 168 h count.
          return [issue(3188, { body: "<!-- ops:kennel-research -->\nx", createdAt: ago(240) })];
        if (q.labels === "lane:ops")
          return [
            issue(3203, { body: "<!-- ops:kennel-implementer -->", createdAt: ago(20), closedAt: ago(16) }),
            // Filed by hand, no watchdog marker: not an alarm.
            issue(3190, { body: "manual ops note", createdAt: ago(5), closedAt: ago(1) }),
          ];
        return [];
      }),
      issueClosers: vi.fn(async (ns: number[]) =>
        ns.map((n) => {
          if (n === 10) return { number: n, actor: "hashtracks-agent[bot]", pull: null };
          if (n === 11) return { number: n, actor: "johnrclem", pull: { number: 3300, headRef: "audit-fix/hc", merged: true } };
          if (n === 12) return { number: n, actor: "johnrclem", pull: { number: 3301, headRef: "claude/ws-ds", merged: true } };
          return { number: n, actor: "johnrclem", pull: null };
        }),
      ),
      pullsUpdatedSince: vi.fn(async () => [
        // Agent PR labelled once this week, 100 h after it opened.
        { number: 2974, headRef: "audit-fix/2909", createdAt: ago(110), labeled: [labeled(50, "johnrclem", "audit-fix"), labeled(10)] },
        // Agent PR first labelled last week, re-labelled this week after a push.
        { number: 3151, headRef: "audit-fix/crh3", createdAt: ago(400), labeled: [labeled(200), labeled(20)] },
        // Interactive PR: an approval, but not in the latency median.
        { number: 3200, headRef: "claude/x", createdAt: ago(30), labeled: [labeled(29)] },
        // The agent bot adding the label isn't the owner's approval.
        { number: 3205, headRef: "onboard/x", createdAt: ago(40), labeled: [labeled(30, "hashtracks-agent[bot]")] },
      ]),
      ...over,
    } as unknown as OpsGithub;
  }

  it("computes autonomous closes, owner approvals, re-labels, latency and watchdog alarm hours", async () => {
    vi.stubEnv("OWNER_GITHUB_LOGIN", OWNER);
    const v = await autonomyMeasures(fakeGithub(), NOW);
    vi.unstubAllEnvs();

    // 4 completed closes this week; the bot's (#10) and a merged audit-fix/ PR's (#11) count.
    expect(v.o11_autonomous_close_share).toEqual({ value: 50, display: "50% (2/4)", note: "autonomous: 2 (#10, #11)" });
    expect(v.o11_owner_approvals_week.value).toBe(3);
    expect(v.o11_owner_relabels_week).toEqual({ value: 1, display: "1 (#3151)" });
    expect(v.o11_agent_pr_latency_h).toMatchObject({ value: 100, display: "100 h (n=1)", note: "#2974 100 h" });
    // #3188: 168 h inside the window (still open); #3203: 4 h. The unmarked #3190 is ignored.
    expect(v.o5_overdue_hours_week).toEqual({ value: 172, note: "#3188 168 h, #3203 4 h (from each alarm's filing, up to an hour after it went overdue)" });
    expect(v.o11_ops_alarms_week).toEqual({ value: 1, display: "1 (#3203)" });
  });

  it("reports empty weeks as not available, not 0, for rows with at-most targets", async () => {
    const github = fakeGithub({
      listIssues: vi.fn(async () => []),
      pullsUpdatedSince: vi.fn(async () => []),
    } as Partial<OpsGithub>);
    const v = await autonomyMeasures(github, NOW);
    expect(v.o11_autonomous_close_share.value).toBeNull();
    expect(v.o11_owner_relabels_week.value).toBeNull();
    expect(v.o11_agent_pr_latency_h.value).toBeNull();
    expect(v.o11_owner_approvals_week.value).toBe(0);
    expect(v.o5_overdue_hours_week.value).toBe(0);
  });

  it("isolates a failed read to its own rows", async () => {
    const github = fakeGithub({ issueClosers: vi.fn(async () => Promise.reject(new Error("GraphQL down"))) } as Partial<OpsGithub>);
    const v = await autonomyMeasures(github, NOW);
    expect(v.o11_autonomous_close_share).toMatchObject({ value: null, note: "failed: GraphQL down" });
    expect(v.o11_ops_alarms_week.value).toBe(1);
    expect(v.o11_owner_approvals_week.value).toBe(3);
  });

  it("reports every row as not available without a credential", async () => {
    const v = await autonomyMeasures(null, NOW);
    expect(Object.values(v).every((m) => m.value === null)).toBe(true);
    expect(Object.keys(v)).toHaveLength(6);
  });
});

describe("MANUAL_MEASURES", () => {
  it("leaves the rows the server can't see empty and says who fills them in", () => {
    for (const id of ["o11_productive_runs", "o11_owner_touches_avoidable", "o11_owner_latency_alarms_week", "o11_real_alerts_no_session", "o11_owner_prod_commands_week"]) {
      expect(MANUAL_MEASURES[id]).toMatchObject({ value: null });
      expect(MANUAL_MEASURES[id].note).toMatch(/^filled in by the digest or checkpoint review: /);
    }
  });
});

describe("sqlMeasures (O6 paused, O11 break → cleared)", () => {
  it("reports paused sources beside failing ones, and break → cleared from the alert query", async () => {
    const db = prisma as unknown as { $queryRaw: ReturnType<typeof vi.fn>; event: { count: ReturnType<typeof vi.fn> } };
    // $queryRaw results in the order sqlMeasures issues them (Event count is a separate call).
    db.$queryRaw = vi
      .fn()
      .mockResolvedValueOnce([{ n: BigInt(0) }]) // active users
      .mockResolvedValueOnce([{ failing: BigInt(6), paused: BigInt(7) }]) // sources
      .mockResolvedValueOnce([{ n: BigInt(49) }]) // alerts
      .mockResolvedValueOnce([{ ok: BigInt(990), total: BigInt(1000) }]) // scrapes
      .mockResolvedValueOnce([{ n: BigInt(0) }]) // far-future rows
      .mockResolvedValueOnce([{ n: BigInt(313) }]) // kennels with a real run
      .mockResolvedValueOnce([{ median: 50, n: BigInt(12) }]) // finding → filed
      .mockResolvedValueOnce([{ n: BigInt(2) }]) // new kennels
      .mockResolvedValueOnce([{ median: 48.163, p90: 248.24, resolved: BigInt(24), open: BigInt(0) }]); // break → cleared
    db.event = { count: vi.fn(async () => 0) };

    const v = await sqlMeasures("owner@example.com");
    expect(v.o6_failing_sources.value).toBe(6);
    expect(v.o6_paused_sources).toEqual({ value: 7, note: "disabled with config.pausedReason, not replaced" });
    expect(v.o11_break_cleared_median_h).toEqual({ value: 48.2, note: "n=24 resolved" });
    expect(v.o11_break_cleared_p90_h.value).toBe(248.2);
    expect(v).not.toHaveProperty("o5_watchdog_not_ok");
  });
});

describe("darkKennelValues (O7, WS5)", () => {
  const k = (code: string, disposition: DarkKennel["disposition"]): DarkKennel => ({
    code, shortName: code, bucket: "stale_source", region: "x", lastRealRun: null, disposition, note: "n",
  });
  const cohort = [k("a", "STOPPED"), k("b", "STOPPED"), k("c", "LISTING_ONLY"), k("d", "FIX_SOURCE"), k("e", "NO_ACTION")];

  it("counts every recorded disposition and how many prod writes have landed", () => {
    const v = darkKennelValues(cohort, [
      { code: "a", listingOnly: false, stopped: true, live: false },
      { code: "c", listingOnly: false, stopped: false, live: false },
    ]);
    expect(v.o7_dark_dispositions).toEqual({
      value: 5,
      note: "stopped 2 (1 applied), listing-only 1 (0 applied), fix source 1, no action 1",
    });
  });

  it("counts cohort kennels with a real run in the next 60 days as moved to live", () => {
    const v = darkKennelValues(cohort, [
      { code: "d", listingOnly: false, stopped: false, live: true },
      { code: "zz", listingOnly: false, stopped: false, live: true },
    ]);
    expect(v.o7_dark_to_live).toEqual({ value: 1, note: "d" });
    expect(darkKennelValues(cohort, []).o7_dark_to_live).toEqual({ value: 0, note: "none yet" });
  });

  it("reads the frozen cohort from prod and reports both measures as not available on failure", async () => {
    const db = prisma as unknown as { $queryRaw: ReturnType<typeof vi.fn> };
    db.$queryRaw = vi.fn().mockResolvedValueOnce([{ code: "lh4-hk", listingOnly: false, stopped: false, live: true }]);
    const v = await darkKennelMeasures();
    expect(v.o7_dark_dispositions.value).toBe(DARK_KENNELS_2026_11.length);
    expect(v.o7_dark_to_live).toEqual({ value: 1, note: "lh4-hk" });

    db.$queryRaw = vi.fn().mockRejectedValueOnce(new Error("down"));
    const failed = await darkKennelMeasures();
    expect(failed.o7_dark_to_live).toMatchObject({ value: null });
    expect(failed.o7_dark_dispositions.note).toMatch(/^failed: down/);
  });
});

