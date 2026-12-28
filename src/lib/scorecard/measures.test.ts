import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ prisma: {} }));

import { prisma } from "@/lib/db";
import type { GhIssue, GhPull, OpsGithub } from "@/lib/ops-github";
import type { Gsc, SitemapStatus } from "@/lib/gsc/client";

import { isAgentOrWorkstreamPr } from "@/lib/ops-github";

import { DISPLAY_EVENT_WHERE, withinScheduleOnlyDisplayHorizon } from "@/lib/event-filters";

import { MEASURES } from "./config";
import { DARK_KENNELS_2026_11, type DarkKennel } from "./dark-kennels-2026-11";

import {
  autonomyMeasures,
  breakToCleared,
  coverageMeasures,
  darkKennelMeasures,
  darkKennelValues,
  githubMeasures,
  gscMeasures,
  horizon180Check,
  MANUAL_MEASURES,
  postGateCohortCheck,
  sentryMeasures,
  sqlMeasures,
  median,
  sitemapReadValue,
  soft404Measure,
  unpostedShownBeyondHorizonWhere,
  upcomingRunMeasures,
} from "./measures";
import { repeatFindingMeasures } from "./repeat-findings";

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
    expect(v.o3_not_planned_share).toMatchObject({ value: 33.3, display: "33.3% (1/3)" });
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

  it("marks a week's defect counts as lower bounds when the read was cut off", async () => {
    // Older closes commented on this week fill the read, so some of this week's may be missing.
    const read = [issue(1, { closedAt: ago(10), stateReason: "completed" }), ...Array.from({ length: 999 }, (_, i) => issue(i + 2, { closedAt: ago(300), stateReason: "completed" }))];
    const github = {
      listIssues: vi.fn(async (q: { labels: string; state: string }) => (q.labels === "lane:defect" && q.state !== "open" ? read : [])),
      listOpenPulls: vi.fn(async () => []),
      branchRuleCount: vi.fn(async () => 1),
      issueClosers: vi.fn(async () => [{ number: 1, actor: "hashtracks-agent[bot]", pull: null }]),
      pullsUpdatedSince: vi.fn(async () => []),
    } as unknown as OpsGithub;
    const cut = "only the last 1000 updated defects read";
    const flow = await githubMeasures(github, NOW);
    expect(flow.o3_defects_closed_week).toEqual({ value: 1, note: `1 closed in all; ${cut}`, partial: true });
    expect(flow.o3_defects_opened_week).toEqual({ value: 0, note: cut, partial: true });
    expect((await autonomyMeasures(github, NOW)).o11_autonomous_closes_week).toMatchObject({ value: 1, note: cut, partial: true });

    // None of this week's closes in the read: 0 is a lower bound too.
    read[0] = issue(1, { closedAt: ago(300), stateReason: "completed" });
    expect((await autonomyMeasures(github, NOW)).o11_autonomous_closes_week).toMatchObject({ value: 0, partial: true });
  });

  /** githubMeasures with these open defects; `ever` is what a search for any defect labelled upcoming finds. */
  const withOpenDefects = (open: GhIssue[], ever: GhIssue[] = []) =>
    githubMeasures(
      {
        listIssues: vi.fn(async (q: { labels: string; state: string }) => {
          if (q.labels === "lane:defect,upcoming") return ever;
          return q.labels === "lane:defect" && q.state === "open" ? open : [];
        }),
        listOpenPulls: vi.fn(async () => []),
        branchRuleCount: vi.fn(async () => 1),
      } as unknown as OpsGithub,
      NOW,
    );
  const upcoming = (n: number, h: number) => issue(n, { labels: ["lane:defect", "upcoming"], createdAt: ago(h) });

  it("counts open defects on upcoming runs and ages the oldest", async () => {
    const v = await withOpenDefects([upcoming(21, 30), upcoming(20, 204), issue(5, { labels: ["lane:defect"] })]);
    expect(v.o3_open_defects.value).toBe(3);
    expect(v.r1_upcoming_defects_open).toEqual({ value: 2, display: "2 (#20, #21)" });
    expect(v.r1_upcoming_defects_oldest_d).toEqual({ value: 8.5, display: "8.5 days (#20)" });
  });

  it("gives no age until a defect has carried the upcoming label, then 0 when none is open", async () => {
    const never = await withOpenDefects([issue(5)]);
    expect(never.r1_upcoming_defects_open.value).toBe(0);
    expect(never.r1_upcoming_defects_oldest_d.value).toBeNull();
    const cleared = await withOpenDefects([issue(5)], [upcoming(20, 204)]);
    expect(cleared.r1_upcoming_defects_oldest_d).toEqual({ value: 0, display: "none open" });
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

describe("sitemapReadValue (O1)", () => {
  const BASE = "https://www.hashtracks.xyz";
  const sm = (path: string, o: Partial<SitemapStatus> = {}): SitemapStatus => ({
    path: `${BASE}${path}`, lastSubmitted: ago(48), lastDownloaded: ago(48), isPending: false,
    isSitemapsIndex: false, errors: 0, warnings: 0, submitted: 100, ...o,
  });
  const stuckIndex = sm("/sitemap.xml", { lastDownloaded: null, isPending: true, isSitemapsIndex: true, submitted: 0 });
  const sections = (o: Record<string, Partial<SitemapStatus>> = {}) =>
    ["static", "kennels", "regions", "events"].map((s) => sm(`/sitemap-${s}.xml`, o[s]));

  it("passes on the index alone when Google read it cleanly this week", () => {
    expect(sitemapReadValue([sm("/sitemap.xml", { isSitemapsIndex: true, submitted: 2291 })], NOW)).toEqual({
      value: 1, display: "yes: read 2026-11-28, 0 errors, 0 warnings", note: `${BASE}/sitemap.xml; 2291 URLs submitted`,
    });
  });

  it("passes when the index is stuck at \"Couldn't fetch\" but every section sitemap was read", () => {
    expect(sitemapReadValue([stuckIndex, ...sections({ kennels: { lastDownloaded: ago(100) } })], NOW)).toEqual({
      value: 1,
      display: "yes: all 4 section sitemaps read since 2026-11-26, 0 errors, 0 warnings; index never read, 0 errors, 0 warnings, pending",
      note: "400 URLs submitted",
    });
  });

  it("passes on the sections when the index was never submitted", () => {
    expect(sitemapReadValue(sections(), NOW)).toMatchObject({ value: 1, display: expect.stringMatching(/; index not submitted$/) });
  });

  it("fails while any section is missing, stale or has errors, naming them", () => {
    const v = sitemapReadValue(
      [stuckIndex, ...sections({ regions: { errors: 2 }, events: { lastDownloaded: ago(24 * 8) } }).filter((s) => !s.path.endsWith("-static.xml"))],
      NOW,
    );
    expect(v).toEqual({
      value: 0,
      display: "no: index never read, 0 errors, 0 warnings, pending; sections not read cleanly: static, regions, events",
    });
  });

  it("fails on an index read over 7 days ago with no sections submitted", () => {
    expect(sitemapReadValue([sm("/sitemap.xml", { lastDownloaded: ago(24 * 8) })], NOW)).toMatchObject({
      value: 0,
      display: "no: index read 2026-11-22, 0 errors, 0 warnings; sections not read cleanly: static, kennels, regions, events",
    });
  });

  it("says so when nothing is submitted", () => {
    expect(sitemapReadValue([], NOW)).toEqual({ value: 0, display: "no sitemap submitted" });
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

describe("breakToCleared", () => {
  it("rounds each median and p90, and counts open alerts only in the row that includes them", () => {
    expect(breakToCleared({ median: 48.163, p90: 248.24, openMedian: 119.96, resolved: BigInt(24), open: BigInt(2) })).toEqual({
      o11_break_cleared_median_h: { value: 48.2, note: "n=24 resolved; 2 still open, not counted" },
      o11_break_cleared_p90_h: { value: 248.2, note: "n=24 resolved; 2 still open, not counted" },
      o11_break_cleared_open_median_h: { value: 120, note: "n=26, 2 still open" },
    });
  });

  it("is not available, never 0, when nothing resolved, while open alerts still count at their age", () => {
    const v = breakToCleared({ median: null, p90: null, openMedian: 90, resolved: BigInt(0), open: BigInt(3) });
    expect(v.o11_break_cleared_median_h.value).toBeNull();
    expect(v.o11_break_cleared_p90_h.value).toBeNull();
    expect(v.o11_break_cleared_open_median_h).toEqual({ value: 90, note: "n=3, 3 still open" });
  });

  it("is not available when no alert was created in the window", () => {
    const none = breakToCleared({ median: null, p90: null, openMedian: null, resolved: BigInt(0), open: BigInt(0) });
    expect(Object.values(none).map((m) => m.value)).toEqual([null, null, null]);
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
    expect(v.o11_autonomous_closes_week).toEqual({ value: 2, display: "2 (#10, #11)" });
    expect(v.o11_autonomous_close_share).toEqual({ value: 50, display: "50% (2/4)" });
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
    // No closes at all is 0 for the "at least" row, but gives the share no denominator.
    expect(v.o11_autonomous_closes_week.value).toBe(0);
    expect(v.o11_autonomous_close_share.value).toBeNull();
    expect(v.o11_owner_relabels_week.value).toBeNull();
    expect(v.o11_agent_pr_latency_h.value).toBeNull();
    expect(v.o11_owner_approvals_week.value).toBe(0);
    expect(v.o5_overdue_hours_week.value).toBe(0);
  });

  it("marks the owner's labels as lower bounds when the PR read was cut off", async () => {
    vi.stubEnv("OWNER_GITHUB_LOGIN", OWNER);
    const pulls = Array.from({ length: 300 }, (_, i) => ({
      number: i + 1, headRef: "claude/x", createdAt: ago(30), labeled: i === 0 ? [labeled(20)] : [],
    }));
    const v = await autonomyMeasures(fakeGithub({ pullsUpdatedSince: vi.fn(async () => pulls) } as Partial<OpsGithub>), NOW);
    vi.unstubAllEnvs();
    expect(v.o11_owner_approvals_week).toMatchObject({ value: 1, partial: true });
    expect(v.o11_owner_relabels_week).toMatchObject({ value: 0, partial: true });
  });

  it("isolates a failed read to its own rows", async () => {
    const github = fakeGithub({ issueClosers: vi.fn(async () => Promise.reject(new Error("GraphQL down"))) } as Partial<OpsGithub>);
    const v = await autonomyMeasures(github, NOW);
    expect(v.o11_autonomous_closes_week).toMatchObject({ value: null, note: "failed: GraphQL down" });
    expect(v.o11_autonomous_close_share).toMatchObject({ value: null, note: "failed: GraphQL down" });
    expect(v.o11_ops_alarms_week.value).toBe(1);
    expect(v.o11_owner_approvals_week.value).toBe(3);
  });

  it("reports every row as not available without a credential", async () => {
    const v = await autonomyMeasures(null, NOW);
    expect(Object.values(v).every((m) => m.value === null)).toBe(true);
    expect(Object.keys(v)).toHaveLength(7);
  });
});

describe("gscMeasures", () => {
  it("fills every Search Console row", async () => {
    const client = {
      listSitemaps: vi.fn(async () => []),
      searchTotals: vi.fn(async () => ({ impressions: 1200, clicks: 34 })),
      inspect: vi.fn(async (url: string) => ({ url, verdict: "PASS", coverageState: "Submitted and indexed" })),
    } as unknown as Gsc;
    const hubs = vi.fn(async () => new Response("<urlset><url><loc>https://www.hashtracks.xyz/kennels/region/boston-ma</loc></url></urlset>"));
    const v = await gscMeasures({ client }, NOW, hubs as unknown as typeof fetch);
    expect(v).toMatchObject({
      o1_sitemap_read: { value: 0, display: "no sitemap submitted" },
      o1_impressions_28d: { value: 1200, note: "34 clicks" },
      o1_hubs_indexed: { value: 1, display: "1 of 1" },
    });
  });
});

describe("sentryMeasures", () => {
  it("fills both Sentry rows from the event counts", async () => {
    vi.stubEnv("SENTRY_READ_TOKEN", "t");
    vi.stubEnv("SENTRY_ORG", "org");
    const counts = vi.fn(async (url: string) =>
      new Response(JSON.stringify({ data: [{ "count()": new URL(url).searchParams.get("dataset") === "errors" ? 7 : 3 }] })),
    );
    const v = await sentryMeasures(counts as unknown as typeof fetch);
    vi.unstubAllEnvs();
    expect(v).toEqual({ o10_sentry_n1_week: { value: 3 }, o10_sentry_other_week: { value: 7 } });
  });
});

describe("MANUAL_MEASURES", () => {
  it("leaves the rows the server can't see empty and says who fills them in", () => {
    for (const id of ["o11_productive_runs", "o11_owner_touches_avoidable", "r1_upcoming_fault_fixed_median_h", "r3_failing_7d_no_issue", "r6_outreach_visits_week", "o10_scrape_db_queries_median"]) {
      expect(MANUAL_MEASURES[id]).toMatchObject({ value: null });
      expect(MANUAL_MEASURES[id].note).toMatch(/^filled in by the digest or checkpoint review: /);
    }
  });

  it("every row in the round is filled by one source: the server's or the review", async () => {
    vi.stubEnv("SENTRY_READ_TOKEN", "");
    const answer404 = vi.fn(async () => new Response("", { status: 404 })) as unknown as typeof fetch;
    const parts = await Promise.all([
      sqlMeasures(undefined), darkKennelMeasures(), githubMeasures(null, NOW), autonomyMeasures(null, NOW),
      coverageMeasures(null, NOW), soft404Measure(answer404), gscMeasures({ client: null }, NOW), sentryMeasures(answer404),
      repeatFindingMeasures(null, NOW), upcomingRunMeasures(),
    ]);
    vi.unstubAllEnvs();
    const filled = new Set([MANUAL_MEASURES, ...parts].flatMap((p) => Object.keys(p)));
    expect(MEASURES.map((m) => m.id).filter((id) => !filled.has(id))).toEqual([]);
  });
});

describe("upcomingRunMeasures (R1)", () => {
  const answer = (row: Record<string, number>) => {
    const counts = Object.fromEntries(Object.entries(row).map(([k, n]) => [k, BigInt(n)]));
    (prisma as unknown as { $queryRaw: unknown }).$queryRaw = vi.fn(async () => [counts]);
  };

  it("shows each detail's share of the posted runs", async () => {
    answer({ runs: 730, hares: 453, venue: 307, time: 657, cost: 146, number: 591 });
    expect(await upcomingRunMeasures()).toEqual({
      r1_upcoming_posted_runs: { value: 730 },
      r1_upcoming_hares_filled: { value: 62.1, display: "62.1% (453/730)" },
      r1_upcoming_venue_filled: { value: 42.1, display: "42.1% (307/730)" },
      r1_upcoming_time_filled: { value: 90, display: "90% (657/730)" },
      r1_upcoming_cost_filled: { value: 20, display: "20% (146/730)" },
      r1_upcoming_number_filled: { value: 81, display: "81% (591/730)" },
    });
  });

  it("gives no share, rather than 0%, when no run is posted", async () => {
    answer({ runs: 0, hares: 0, venue: 0, time: 0, cost: 0, number: 0 });
    const v = await upcomingRunMeasures();
    expect(v.r1_upcoming_posted_runs.value).toBe(0);
    expect(v.r1_upcoming_venue_filled.value).toBeNull();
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
      .mockResolvedValueOnce([{ median: 48.163, p90: 248.24, openMedian: 48.163, resolved: BigInt(24), open: BigInt(0) }]); // break → cleared
    db.event = { count: vi.fn(async () => 0) };

    const v = await sqlMeasures("owner@example.com");
    expect(v.o6_failing_sources.value).toBe(6);
    expect(v.o6_paused_sources).toEqual({ value: 7, note: "disabled with config.pausedReason, not replaced" });
    expect(v.o11_break_cleared_median_h).toEqual({ value: 48.2, note: "n=24 resolved" });
    expect(v.o11_break_cleared_p90_h.value).toBe(248.2);
    expect(v.o11_break_cleared_open_median_h).toEqual({ value: 48.2, note: "n=24, 0 still open" });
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


describe("prediction dated checks (minimum sample per band)", () => {
  /** PredictionSnapshot HIT/MISS counts by tier, as precisionByTier's query returns them. */
  const tiers = (high: [number, number], medium: [number, number]) => [
    { confidence: "HIGH", hit: BigInt(high[0]), miss: BigInt(high[1] - high[0]) },
    { confidence: "MEDIUM", hit: BigInt(medium[0]), miss: BigInt(medium[1] - medium[0]) },
  ];
  const mockRows = (rows: unknown[]) => {
    (prisma as unknown as { $queryRaw: unknown }).$queryRaw = vi.fn(async () => rows);
  };

  it("CP3's 14 Dec 06:00 read (5 post-gate 30-day rows) is not enough data, not a fail", async () => {
    mockRows(tiers([1, 2], [2, 3]));
    const r = await postGateCohortCheck();
    expect(r.status).toBe("not enough data");
    expect(r.detail).toContain("HIGH 50.0% (n=2), MEDIUM 66.7% (n=3)");
    expect(r.detail).toContain("5 matured HIT + MISS, 20 needed to judge");
  });

  it("judges the post-gate cohort once the band has 20 matured rows", async () => {
    mockRows(tiers([9, 10], [7, 10]));
    expect((await postGateCohortCheck()).status).toBe("passed");
    mockRows(tiers([6, 10], [7, 10]));
    expect((await postGateCohortCheck()).status).toBe("failed");
    // Enough rows in the band, but nothing in one tier to compare against.
    mockRows([{ confidence: "MEDIUM", hit: BigInt(15), miss: BigInt(5) }]);
    expect((await postGateCohortCheck()).status).toBe("not enough data");
  });

  it("passes CP2's 180-day read (n=21: HIGH 7/8, MEDIUM 10/13) and holds off below 20", async () => {
    mockRows(tiers([7, 8], [10, 13]));
    expect(await horizon180Check()).toEqual({
      status: "passed",
      detail: "21 matured 180-day snapshots: HIGH 87.5% (n=8), MEDIUM 76.9% (n=13)",
    });
    mockRows(tiers([1, 2], [2, 3]));
    expect((await horizon180Check()).status).toBe("not enough data");
    mockRows([]);
    expect(await horizon180Check()).toMatchObject({ status: "not enough data", detail: expect.stringContaining("snapshots: none yet; 0 matured HIT + MISS") });
  });
});

describe("coverageMeasures (O9, v3.4)", () => {
  const applied = (h: number) => ({ label: "backfill-applied", actor: "johnrclem", createdAt: ago(h) });
  const merged = (n: number) => issue(n, { labels: ["backfill-applied"], pull: { mergedAt: ago(300), draft: false } });

  function mockLive(kennels: string[], sources: string[]) {
    // liveAdditions issues the kennels query, then the sources query.
    (prisma as unknown as { $queryRaw: unknown }).$queryRaw = vi
      .fn()
      .mockResolvedValueOnce(kennels.map((code) => ({ code })))
      .mockResolvedValueOnce(sources.map((name) => ({ name })));
  }

  function fakeGithub(over: Partial<OpsGithub> = {}): OpsGithub {
    return {
      listIssues: vi.fn(async (q: { labels: string }) =>
        q.labels === "backfill-applied"
          ? [
              merged(3216),
              merged(3305),
              merged(3100), // applied last month, only updated (a comment) this week
              issue(3390, { labels: ["backfill-applied"], pull: { mergedAt: null, draft: false } }), // closed unmerged
            ]
          : [],
      ),
      pullsUpdatedSince: vi.fn(async () => [
        { number: 3216, headRef: "onboard/da2b", createdAt: ago(400), labeled: [applied(40)] },
        { number: 3305, headRef: "onboard/coeh3", createdAt: ago(300), labeled: [applied(39)] },
        { number: 3100, headRef: "onboard/x", createdAt: ago(900), labeled: [applied(600)] },
        { number: 3390, headRef: "onboard/y", createdAt: ago(100), labeled: [applied(30)] },
      ]),
      ...over,
    } as unknown as OpsGithub;
  }

  it("adds new kennels, sources first live for existing kennels and backfills applied in the window", async () => {
    mockLive(["lagos-h3"], ["Barbados Bike H3 Hareline"]);
    const v = await coverageMeasures(fakeGithub(), NOW);
    expect(v.o9_new_kennels_week).toEqual({ value: 1, note: "visible, not listing-only, created in 7 days" });
    expect(v.o9_coverage_additions_week).toEqual({
      value: 4,
      display: "4 (kennels 1, sources 1, backfills 2)",
      note: "kennels: lagos-h3; sources: Barbados Bike H3 Hareline; backfill-applied: #3216, #3305",
    });
  });

  it("is a lower bound, never a miss, when the backfill labels can't be read", async () => {
    mockLive([], ["Basel-Stadt H3 Hareline"]);
    const offline = await coverageMeasures(null, NOW);
    expect(offline.o9_coverage_additions_week).toMatchObject({ value: 1, partial: true, display: "1 (kennels 0, sources 1, backfills ?)" });
    expect(offline.o9_coverage_additions_week.note).toContain("backfill-applied PRs not read");

    mockLive([], []);
    const down = await coverageMeasures(fakeGithub({ pullsUpdatedSince: vi.fn(async () => Promise.reject(new Error("GraphQL down"))) }), NOW);
    expect(down.o9_coverage_additions_week).toMatchObject({ value: 0, partial: true });
    expect(down.o9_coverage_additions_week.note).toContain("GraphQL down");
    expect(down.o9_new_kennels_week.value).toBe(0);
  });

  it("reports both rows as not available when the prod read fails", async () => {
    (prisma as unknown as { $queryRaw: unknown }).$queryRaw = vi.fn(async () => Promise.reject(new Error("down")));
    const v = await coverageMeasures(fakeGithub(), NOW);
    expect(v.o9_new_kennels_week).toMatchObject({ value: null, note: "failed: down" });
    expect(v.o9_coverage_additions_week.value).toBeNull();
  });
});
