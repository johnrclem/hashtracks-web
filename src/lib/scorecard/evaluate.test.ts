import { describe, expect, it } from "vitest";

import { CHECKPOINTS, MEASURES, type Measure, type Target, type Values } from "./config";
import { checkpointFor, evaluate, misses, notJudged, renderMarkdown, renderText, scorecardTitle, type Scorecard } from "./evaluate";

const row = (rows: ReturnType<typeof evaluate>, id: string) => rows.find((r) => r.id === id);

describe("checkpointFor", () => {
  it("is the checkpoint itself on its Monday", () => {
    expect(checkpointFor(new Date("2027-01-11T08:30:00Z"))).toEqual({ checkpoint: { id: "CP5", date: "2027-01-11" }, preview: false });
  });

  it("previews the next checkpoint on any other day, and is null after the round", () => {
    expect(checkpointFor(new Date("2027-01-04T08:30:00Z"))).toMatchObject({ checkpoint: { id: "CP5" }, preview: true });
    expect(checkpointFor(new Date("2027-01-12T08:30:00Z"))).toMatchObject({ checkpoint: { id: "CP6" }, preview: true });
    expect(checkpointFor(new Date("2027-02-08T08:30:00Z"))).toEqual({ checkpoint: null, preview: false });
  });
});

describe("the January round's targets (owner, 27 and 28 Dec 2026)", () => {
  /** CP6 (18 Jan) and CP8 (1 Feb) are the plans' dated targets; CP5 holds the baseline and CP7 holds CP6's. */
  it.each([
    ["r1_upcoming_venue_filled", "≥44%", "≥45%", "≥45%", "≥55%"],
    ["r1_upcoming_hares_filled", "≥64%", "≥65%", "≥65%", "≥72%"],
    ["r1_upcoming_defects_oldest_d", "≤7 days", "≤7 days", "≤7 days", "≤7 days"],
    ["o3_defects_closed_week", "≥34", "≥120", "≥120", "≥120"],
    ["o3_defects_opened_week", "≤156", "≤100", "≤100", "≤100"],
    ["r1_upcoming_fault_fixed_median_h", "≤168 h", "≤168 h", "≤168 h", "≤168 h"],
    ["r1_details_left_in_text", "≤315", "≤250", "≤250", "≤60"],
    ["o11_autonomous_closes_week", "≥14", "≥20", "≥20", "≥30"],
    ["o6_failing_sources", "≤6", "≤6", "≤6", "≤6"],
    ["o11_break_cleared_open_median_h", "≤120 h", "≤120 h", "≤120 h", "≤72 h"],
    ["r3_failing_7d_no_issue", "≤0", "≤0", "≤0", "≤0"],
    ["o11_owner_relabels_week", "≤10", "≤4", "≤4", "≤2"],
    ["o11_owner_touches_avoidable", "≤5", "≤0", "≤0", "≤0"],
    ["o5_overdue_hours_week", "≤52 h", "≤24 h", "≤24 h", "≤24 h"],
    ["o11_owner_approvals_week", "≤26", "≤15", "≤15", "≤8"],
    ["o1_hubs_indexed", "≥1", "≥1", "≥1", "≥25"],
    ["o2_active_users_28d", "≥1", "≥1", "≥1", "≥3"],
    ["o9_coverage_additions_week", "≥3", "≥3", "≥3", "≥3"],
    ["o6_scrape_success_7d", "≥98.4%", "≥98.4%", "≥98.4%", "≥98.4%"],
    ["o8_finding_filed_median_min", "≤90 min", "≤90 min", "≤90 min", "≤90 min"],
    ["o3_reopened_share", "≤10%", "≤10%", "≤10%", "≤10%"],
    ["o10_scrape_db_queries_median", "≤30", "≤30", "≤30", "≤30"],
  ])("%s: %s, %s, %s, %s", (id, ...targets) => {
    expect(CHECKPOINTS.map((c) => row(evaluate({}, c.id, null), id)?.target)).toEqual(targets);
  });

  it("judges the same 22 measures at every checkpoint, and gives every measure its own id", () => {
    for (const cp of CHECKPOINTS) {
      expect(MEASURES.filter((m) => m.targets[cp.id].kind !== "tracked")).toHaveLength(22);
    }
    expect(new Set(MEASURES.map((m) => m.id)).size).toBe(MEASURES.length);
  });

  it("only tracks the open-defect count", () => {
    expect(row(evaluate({ o3_open_defects: { value: 500 } }, "CP8", null), "o3_open_defects")).toMatchObject({ status: "tracked" });
  });
});

describe("evaluate", () => {
  const values: Values = {
    o6_failing_sources: { value: 12 },
    o9_coverage_additions_week: { value: 5 },
    o6_scrape_success_7d: { value: 97.9 },
    o2_human_visitors_week: { value: null, note: "needs PostHog" },
    o7_kennels_real_run_60d: { value: 300 },
  };

  it("judges a value against each checkpoint's own target", () => {
    const venue: Values = { r1_upcoming_venue_filled: { value: 44 } };
    expect(row(evaluate(venue, "CP5", null), "r1_upcoming_venue_filled")).toMatchObject({ status: "met", target: "≥44%" });
    expect(row(evaluate(venue, "CP6", null), "r1_upcoming_venue_filled")).toMatchObject({ status: "missed", target: "≥45%" });
    expect(row(evaluate(values, "CP5", null), "o6_failing_sources")).toMatchObject({ status: "missed", target: "≤6" });
    expect(row(evaluate(values, "CP6", null), "o9_coverage_additions_week")).toMatchObject({ status: "met" });
  });

  it("misses a guard at every checkpoint", () => {
    for (const cp of ["CP5", "CP6", "CP7", "CP8"] as const) {
      expect(row(evaluate(values, cp, null), "o6_scrape_success_7d")).toMatchObject({ status: "missed", shown: "97.9%" });
    }
  });

  it("leaves a partial count below an 'at least' target unjudged, but lets it meet one", () => {
    const partial = (value: number): Values => ({ o1_hubs_indexed: { value, partial: true } });
    expect(row(evaluate(partial(10), "CP8", null), "o1_hubs_indexed")).toMatchObject({ status: "unjudged" });
    expect(row(evaluate(partial(26), "CP8", null), "o1_hubs_indexed")).toMatchObject({ status: "met" });
    expect(row(evaluate({ o1_hubs_indexed: { value: 10 } }, "CP8", null), "o1_hubs_indexed")).toMatchObject({ status: "missed" });
  });

  it("leaves a partial count within an 'at most' target unjudged, but lets it miss one", () => {
    const partial = (value: number): Values => ({ o11_owner_approvals_week: { value, partial: true } });
    expect(row(evaluate(partial(8), "CP8", null), "o11_owner_approvals_week")).toMatchObject({ status: "unjudged" });
    expect(row(evaluate(partial(9), "CP8", null), "o11_owner_approvals_week")).toMatchObject({ status: "missed" });
  });

  it("reports unavailable and tracked measures without judging them", () => {
    const rows = evaluate(values, "CP6", null);
    expect(row(rows, "o2_human_visitors_week")).toMatchObject({ status: "n/a", shown: "not available", note: "needs PostHog" });
    expect(row(rows, "o7_kennels_real_run_60d")).toMatchObject({ status: "tracked" });
    expect(row(rows, "o10_ruleset_on")).toMatchObject({ status: "n/a" });
  });

  it("judges relative targets against last week's value", () => {
    const target: Target = {
      kind: "relative", describe: "below last week", judge: (v, _values, prev) => (prev?.x?.value == null ? null : v < prev.x.value),
    };
    const falling: Measure = {
      id: "x", objective: "R1", label: "x", baseline: "—", targets: { CP5: target, CP6: target, CP7: target, CP8: target },
    };
    const judged = (previous: Values | null) => row(evaluate({ x: { value: 120 } }, "CP5", previous, [falling]), "x");
    expect(judged({ x: { value: 118 } })).toMatchObject({ status: "missed", target: "below last week" });
    expect(judged({ x: { value: 125 } })).toMatchObject({ status: "met" });
    expect(judged(null)).toMatchObject({ status: "unjudged" });
  });
});

describe("rendering", () => {
  const card: Scorecard = {
    generatedAt: "2027-01-11T08:30:12.000Z",
    checkpoint: "CP5",
    preview: false,
    rows: evaluate({ o6_scrape_success_7d: { value: 97 }, o6_failing_sources: { value: 3 } }, "CP5", null),
    datedChecks: [
      { id: "sitemap_read", title: "Google reads the sitemap", status: "failed", detail: "no: never read" },
      { id: "post_gate_cohorts", title: "Post-gate cohorts", status: "not enough data", detail: "HIGH 1/2, MEDIUM 2/3; 5 matured" },
      { id: "hub_indexing", title: "Hub pages", status: "manual", detail: "Manual: look at internal links" },
    ],
  };

  it("titles the issue by checkpoint and date", () => {
    expect(scorecardTitle(card)).toBe("Checkpoint CP5 — 2027-01-11");
    expect(scorecardTitle({ ...card, preview: true })).toBe("Checkpoint CP5 (preview) — 2027-01-11");
    expect(scorecardTitle({ ...card, checkpoint: null })).toBe("Weekly scorecard — 2027-01-11");
  });

  it("lists misses, the table, dated checks and unavailable measures", () => {
    expect(misses(card).map((r) => r.id)).toEqual(["o6_scrape_success_7d"]);
    const md = renderMarkdown(card);
    expect(md).toContain("## Misses (1)");
    // 22 judged rows, 2 with a value: the rest are named, so "no misses" can't pass for "all measured".
    expect(notJudged(card)).toHaveLength(20);
    expect(md).toContain("**Targets not judged (20):**");
    expect(renderText(card, null)).toContain("Targets not judged: 20.");
    expect(md).toContain("| R3 | Failing enabled sources | 16 at CP4; 4 on 27 Dec | **3** | ≤6 | ✅ met |");
    expect(md).toContain("❌ **Google reads the sitemap**: no: never read");
    // Too few rows is its own mark: neither a fail nor a manual check.
    expect(md).toContain("⏳ not enough data **Post-gate cohorts**: HIGH 1/2, MEDIUM 2/3; 5 matured");
    expect(md).toContain("📝 manual **Hub pages**");
    const text = renderText(card, null);
    expect(text).toContain("[not enough data] Post-gate cohorts:");
    expect(text).toContain("[FAIL] Google reads the sitemap:");
    expect(md).toContain("## Not available from the server");
    expect(md).toContain("docs/ops/checkpoint-review-prompt.md");
  });
});
