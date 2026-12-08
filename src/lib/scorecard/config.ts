/**
 * The November–December 2026 round's scorecard: objectives O1–O11, their measures and the target
 * at each checkpoint. Source: plan v3.3 section 2
 * (`~/.claude/plans/hashtracks-next-round-2026-11/next-round-plan.md`), approved 25 Nov 2026;
 * v3.3 (O11 and amendment 8's target fixes) accepted 1 Dec 2026; v3.4 (CP2 review change 4: O9
 * counts coverage additions, O10 judges the N+1 by queries per scrape) accepted 8 Dec 2026.
 *
 * Change a target here, in a PR, and the next weekly run judges against it. A new round replaces
 * this file's CHECKPOINTS and MEASURES.
 */

export type CheckpointId = "CP1" | "CP2" | "CP3" | "CP4";

export interface Checkpoint {
  id: CheckpointId;
  /** The Monday the weekly cron runs it, UTC date. */
  date: string;
}

export const CHECKPOINTS: readonly Checkpoint[] = [
  { id: "CP1", date: "2026-11-30" },
  { id: "CP2", date: "2026-12-07" },
  { id: "CP3", date: "2026-12-14" },
  { id: "CP4", date: "2026-12-21" },
];

/** A measure's value this week; null when the server has no source for it yet. */
export interface MeasureValue {
  value: number | null;
  /** What the table shows instead of the bare number, e.g. "21/22 OK", "12 of 829". */
  display?: string;
  /** Why it's not available, or a caveat on how it was read. */
  note?: string;
  /**
   * Only part of the population was read (a weekly slice, a sweep cut short), so the value is a
   * lower bound: it can meet an "at least" target but never miss one.
   */
  partial?: boolean;
}

export type Values = Record<string, MeasureValue>;

export type Target =
  | { kind: "atLeast"; value: number }
  | { kind: "atMost"; value: number }
  | { kind: "tracked" }
  /** Judged against other measures or last week's value (e.g. "falling week over week"). */
  | { kind: "relative"; describe: string; judge(value: number, values: Values, previous: Values | null): boolean | null };

export interface Measure {
  id: string;
  objective: string;
  label: string;
  baseline: string;
  unit?: "%" | "h" | "min";
  /** Targets by checkpoint. A checkpoint without its own target is judged against the next one's, as "not yet". */
  targets: Partial<Record<CheckpointId, Target>>;
  /** A guardrail: a miss is a regression, not a shortfall. */
  guardrail?: boolean;
}

const tracked: Target = { kind: "tracked" };
const atLeast = (value: number): Target => ({ kind: "atLeast", value });
const atMost = (value: number): Target => ({ kind: "atMost", value });

export const MEASURES: readonly Measure[] = [
  // O1 Findable on search
  { id: "o1_sitemap_read", objective: "O1", label: "Sitemap: GSC read within 7 days, 0 errors (1 = yes)", baseline: "Couldn't fetch", targets: { CP2: atLeast(1), CP4: atLeast(1) } },
  { id: "o1_hubs_indexed", objective: "O1", label: "Kennel + region sitemap URLs indexed (URL Inspection)", baseline: "~3", targets: { CP2: atLeast(25), CP4: atLeast(150) } },
  { id: "o1_impressions_28d", objective: "O1", label: "Search impressions, last 28 days", baseline: "~10", targets: { CP2: tracked, CP4: atLeast(300) } },
  { id: "o1_soft404_families", objective: "O1", label: "Soft-404 route families (unknown id answers 200)", baseline: "3", targets: { CP2: atMost(3), CP4: atMost(0) } },
  // O2 Real people use it
  { id: "o2_active_users_28d", objective: "O2", label: "Active non-owner users, 28 days (check-ins)", baseline: "0", targets: { CP2: tracked, CP4: atLeast(3) } },
  { id: "o2_human_visitors_week", objective: "O2", label: "Human visitors per week (bot-filtered)", baseline: "unknown", targets: { CP2: tracked, CP4: tracked } },
  // O3 Repair catches up
  { id: "o3_defects_closed_week", objective: "O3", label: "lane:defect closed as completed, 7 days", baseline: "5", targets: {
    CP2: atLeast(15),
    // Tracked, not "≥ this week's inflow" (owner, 1 Dec 2026): WS-DS repairs shared-cause clusters only, so
    // closes can't match inflow by design. O3 at CP4 is judged by o3_open_defects falling and O11's autonomous share.
    CP4: tracked,
  } },
  { id: "o3_defects_opened_week", objective: "O3", label: "lane:defect opened, 7 days (inflow)", baseline: "~33", targets: { CP2: tracked, CP4: tracked } },
  { id: "o3_open_defects", objective: "O3", label: "Open lane:defect", baseline: "115", targets: {
    CP2: atMost(160),
    CP4: { kind: "relative", describe: "below last week", judge: (v, _values, prev) => (prev?.o3_open_defects?.value == null ? null : v < prev.o3_open_defects.value) },
  } },
  { id: "o3_not_planned_share", objective: "O3", label: "Guard: not-planned share of lane:defect closes, 7 days", baseline: "—", unit: "%", targets: { CP2: atMost(20), CP4: atMost(20) }, guardrail: true },
  { id: "o3_reopened_share", objective: "O3", label: "Guard: closes reopened within 30 days", baseline: "—", unit: "%", targets: { CP2: atMost(10), CP4: atMost(10) }, guardrail: true },
  // O4 Owner isn't the bottleneck
  { id: "o4_oldest_waiting_h", objective: "O4", label: "Oldest agent/workstream PR waiting on owner", baseline: "247 h", unit: "h", targets: { CP2: atMost(72), CP4: atMost(36) } },
  { id: "o4_waiting_prs", objective: "O4", label: "Agent/workstream PRs waiting on owner", baseline: "10", targets: { CP2: atMost(7), CP4: atMost(6) } },
  { id: "o4_handoffs_self_merged", objective: "O4", label: "Research handoff PRs (opened 2–14 days ago) merged", baseline: "0 of 2", unit: "%", targets: { CP2: atLeast(100), CP4: atLeast(100) } },
  // O5 Automations produce
  // v3.3: hours overdue over the week, not a point-in-time read of the watchdog (amendment 8).
  { id: "o5_overdue_hours_week", objective: "O5", label: "Hours automations spent overdue, 7 days (watchdog alarms)", baseline: "176 h (23–29 Nov)", unit: "h", targets: { CP2: atMost(24), CP3: atMost(24), CP4: atMost(24) }, guardrail: true },
  // v3.3: PRs opened in the window, so a backlog cleared in one sitting doesn't read as flow.
  { id: "o5_agent_prs_merged_14d", objective: "O5", label: "Fixer + implementer PRs opened in the last 14 days and merged", baseline: "1 (#3115, at CP1)", targets: { CP2: atLeast(3), CP4: atLeast(5) } },
  // O6 Sources healthy
  { id: "o6_failing_sources", objective: "O6", label: "Failing enabled sources", baseline: "17", targets: { CP2: atMost(10), CP4: atMost(5) } },
  { id: "o6_paused_sources", objective: "O6", label: "Paused sources (disabled with a reason, not replaced)", baseline: "0 (7 from 25 Nov)", targets: { CP2: tracked, CP4: tracked } },
  { id: "o6_alerts_week", objective: "O6", label: "Alerts created, 7 days", baseline: "66", targets: { CP2: atMost(55), CP4: atMost(40) } },
  { id: "o6_scrape_success_7d", objective: "O6", label: "Scrape success, 7 days", baseline: "98.4%", unit: "%", targets: { CP1: atLeast(98.4), CP2: atLeast(98.4), CP3: atLeast(98.4), CP4: atLeast(98.4) }, guardrail: true },
  // O7 Listings alive and honest
  // v3.3: WS5 runs in weeks 3–4, so the first targets are at CP3, not CP2.
  // WS5: the live list on 2 Dec 2026 had 98, not the plan's 95 (`dark-kennels-2026-11.ts`).
  { id: "o7_dark_dispositions", objective: "O7", label: "Dark kennels (98) with a recorded disposition", baseline: "0", targets: { CP3: atLeast(30), CP4: atLeast(98) } },
  { id: "o7_dark_to_live", objective: "O7", label: "Dark kennels moved to live", baseline: "0", targets: { CP3: atLeast(3), CP4: atLeast(10) } },
  // Counts what the listings show, through WS11's display fragment; the rows stay stored for Travel.
  { id: "o7_projections_beyond_horizon", objective: "O7", label: "Unposted runs >90 days out shown on listings (schedule-only or no source data)", baseline: "2048 (before WS11)", targets: { CP2: atMost(0), CP4: atMost(0) } },
  { id: "o7_far_future_rows", objective: "O7", label: "Far-future rows >365 days (bobbh3, pormeh3, bullmoon)", baseline: "351", targets: { CP2: atMost(0), CP4: atMost(0) } },
  { id: "o7_kennels_real_run_60d", objective: "O7", label: "Kennels with a real run in the next 60 days", baseline: "309", targets: { CP2: tracked, CP4: tracked } },
  // O8 Audit pipeline fast
  { id: "o8_finding_filed_median_min", objective: "O8", label: "Finding → filed median, 7 days", baseline: "50 min", unit: "min", targets: { CP1: atMost(90), CP2: atMost(90), CP3: atMost(90), CP4: atMost(90) }, guardrail: true },
  // O9 Coverage grows
  // v3.4: the onboarding queue now sends history backfills and source-adds (14 days to CP2: 7 history,
  // 2 source-adds, 0 new kennels), so O9 counts all three; new kennels alone is tracked.
  { id: "o9_coverage_additions_week", objective: "O9", label: "Coverage additions live, 7 days (new visible kennels + non-schedule sources first live for existing kennels + backfill-applied PRs)", baseline: "—", targets: { CP3: atLeast(2), CP4: atLeast(3) } },
  { id: "o9_new_kennels_week", objective: "O9", label: "New visible kennels created, 7 days", baseline: "0", targets: { CP2: atLeast(2), CP3: tracked, CP4: tracked } },
  { id: "o9_handoff_to_live_median", objective: "O9", label: "Handoff → live median", baseline: "unknown", targets: { CP2: tracked, CP4: tracked } },
  // O10 Safe and stable
  { id: "o10_ruleset_on", objective: "O10", label: "Active ruleset rules on main (>0 = on)", baseline: "off", targets: { CP2: atLeast(1), CP4: atLeast(1) } },
  // v3.4: the N+1 is judged by DB queries per scrape trace. The Sentry event count can't show the fix:
  // the N+1 detector still fires on ~17% of scrape traces after it (CP2 review).
  { id: "o10_scrape_db_queries_median", objective: "O10", label: "Scrape-route DB queries per trace, median, 7 days (Sentry span.op:db)", baseline: "72 (Chicagoland, before #3217); 25 at CP2", targets: { CP3: atMost(30), CP4: atMost(30) } },
  { id: "o10_sentry_n1_week", objective: "O10", label: "Sentry events, scrape-route N+1, 7 days", baseline: "~125", targets: { CP2: atMost(25), CP3: tracked, CP4: tracked } },
  { id: "o10_sentry_other_week", objective: "O10", label: "Other Sentry error events, 7 days", baseline: "measured at CP1", targets: { CP2: tracked, CP4: tracked } },
  // O11 Runs without you (v3.3). Rows with only a CP4 target say `CP2: tracked`, so CP2 doesn't
  // show them as "not yet". Productive runs, the keep/avoidable split, alarm causes, real alerts
  // and prod commands have no server source: the digest or the checkpoint review fills them in.
  { id: "o11_autonomous_close_share", objective: "O11", label: "Autonomous share of lane:defect closes (agent bot, or a merged audit-fix/ PR), 7 days", baseline: "7% (2 of 29)", unit: "%", targets: { CP2: tracked, CP4: atLeast(25) } },
  { id: "o11_agent_pr_latency_h", objective: "O11", label: "Agent-PR review latency: median, opened → first owner-approved (audit-fix/, onboard/, onboarding/), labelled in 7 days", baseline: "~150 h (n=6)", unit: "h", targets: { CP2: atMost(48), CP4: atMost(24) } },
  { id: "o11_productive_runs", objective: "O11", label: "Productive scheduled-task runs, 7 days (reached the work phase, or stopped for a reason the manual names)", baseline: "fixer 36% (5 of 14, since 17 Nov)", unit: "%", targets: { CP2: atLeast(90), CP4: atLeast(95) } },
  { id: "o11_owner_approvals_week", objective: "O11", label: "Owner touches: owner-approved labels added by the owner, 7 days", baseline: "26 (21 + 5 re-labels)", targets: { CP2: tracked, CP4: tracked } },
  { id: "o11_owner_relabels_week", objective: "O11", label: "Owner touches: re-labels (a PR's second or later owner-approved), 7 days", baseline: "5", targets: { CP2: atMost(0), CP4: atMost(0) } },
  { id: "o11_owner_touches_avoidable", objective: "O11", label: "Owner touches: avoidable (insert-only migration, docs, one-adapter code), 7 days", baseline: "not split", targets: { CP2: tracked, CP4: atMost(3) } },
  { id: "o11_ops_alarms_week", objective: "O11", label: "lane:ops alarms the watchdog opened, 7 days", baseline: "9 in 13 days", targets: { CP2: tracked, CP4: atMost(1) } },
  { id: "o11_owner_latency_alarms_week", objective: "O11", label: "lane:ops alarms caused by owner latency, 7 days", baseline: "3 in 13 days", targets: { CP2: atMost(0), CP4: atMost(0) } },
  { id: "o11_real_alerts_no_session", objective: "O11", label: "Real alerts fixed with no session (agent PR), share", baseline: "0 of 76 (28 days)", unit: "%", targets: { CP2: tracked, CP4: tracked } },
  { id: "o11_break_cleared_median_h", objective: "O11", label: "Break → cleared: CONSECUTIVE_FAILURES alerts created in 28 days, median hours to resolved", baseline: "48 h (n=24)", unit: "h", targets: { CP2: tracked, CP4: atMost(48) } },
  { id: "o11_break_cleared_p90_h", objective: "O11", label: "Break → cleared: same alerts, p90 hours to resolved", baseline: "248 h (n=24)", unit: "h", targets: { CP2: tracked, CP4: atMost(120) } },
  { id: "o11_defect_filed_to_fixed_median_h", objective: "O11", label: "Defect filed → fixed: median hours, lane:defect closed as completed in 7 days", baseline: "not measured", unit: "h", targets: { CP2: tracked, CP4: tracked } },
  { id: "o11_owner_prod_commands_week", objective: "O11", label: "Owner prod commands, 7 days", baseline: "not measured", targets: { CP2: tracked, CP4: tracked } },
];

/** The Sentry issue for the scrape-route N+1 (O10). */
export const SENTRY_N1_ISSUE = "JAVASCRIPT-NEXTJS-3";

/** WS3's evidence gate merged here (PR #2779); later 30-day snapshots are its first cohorts. */
export const PREDICTION_GATE_MERGED_AT = "2026-11-07T14:20:10Z";

/**
 * The prediction checks judge a horizon band (180/90/30 days) only once this many of its snapshots
 * have matured to HIT or MISS; below it they report "not enough data", not a fail.
 */
export const MIN_MATURED_PER_BAND = 20;

/**
 * One-off checks tied to a checkpoint (plan section 9). An automated check runs from
 * `DATED_CHECK_RUNNERS` in `run.ts`, keyed by its id; a manual one is done by the checkpoint
 * review session.
 */
export type AutomatedCheckId = "cp1_sitemap_read" | "cp2_horizon_180" | "cp3_cohorts";

export type DatedCheck =
  | { id: AutomatedCheckId; checkpoint: CheckpointId; title: string }
  | { id: string; checkpoint: CheckpointId; title: string; manual: string };

export const DATED_CHECKS: readonly DatedCheck[] = [
  { id: "cp1_sitemap_read", checkpoint: "CP1", title: "Google reads the sitemap (GSC sitemap status)" },
  { id: "cp2_horizon_180", checkpoint: "CP2", title: "180-day prediction horizon: first matured 180-day snapshots" },
  {
    id: "cp2_usage",
    checkpoint: "CP2",
    title: "Vercel and Railway usage",
    manual: "Read this month's usage in the Vercel and Railway dashboards (`vercel` CLI, Railway MCP) and note anything above plan.",
  },
  { id: "cp3_cohorts", checkpoint: "CP3", title: "First post-gate 30-day cohorts: HIGH precision should beat MEDIUM" },
  {
    id: "cp4_round_close",
    checkpoint: "CP4",
    title: "Round close",
    manual: "Summarise the round against every objective and draft the next round's plan.",
  },
];
