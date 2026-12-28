/**
 * The January 2027 round's scorecard: objectives R1–R7 and the guards (G), their measures and the
 * target at each checkpoint. Source: the round's plan
 * (`~/.claude/plans/hashtracks-next-round-2026-11/round-plan-2027-01.md`), targets approved by
 * the owner on 27 Dec 2026, as amended on 28 Dec by `~/.claude/plans/swirling-forging-garden.md`
 * (upcoming runs come first). Checkpoints count on from the November–December round (CP1–CP4), so
 * "CP4" in a baseline is always 21 Dec 2026.
 *
 * The plans date most targets 18 Jan (CP6) and 1 Feb (CP8). The other checkpoints get a value too,
 * so a checkpoint never shows "0 misses" because its targets are dated later. Until its first dated
 * target a measure must be no worse than its baseline (at least 1 where the baseline is 0), and
 * between two dated targets the earlier one holds. A target with no usable baseline, or one already
 * met, is the same at every checkpoint.
 *
 * Change a target here, in a PR, and the next weekly run judges against it. A new round replaces
 * this file's CHECKPOINTS, MEASURES and DATED_CHECKS. Measure ids keep the prefix of the round that
 * added them (`o3_…`): last week's stored values and the ops digest are read by id.
 */

export type CheckpointId = "CP5" | "CP6" | "CP7" | "CP8";

export interface Checkpoint {
  id: CheckpointId;
  /** The Monday the weekly cron runs it, UTC date. */
  date: string;
}

export const CHECKPOINTS: readonly Checkpoint[] = [
  { id: "CP5", date: "2027-01-11" },
  { id: "CP6", date: "2027-01-18" },
  { id: "CP7", date: "2027-01-25" },
  { id: "CP8", date: "2027-02-01" },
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
   * lower bound: it can meet an "at least" target but never miss one, and miss an "at most"
   * target but never meet one.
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
  unit?: "%" | "h" | "min" | "days";
  /** A target for every checkpoint: judged at all four, or tracked at all four. */
  targets: Record<CheckpointId, Target>;
  /** A guardrail: a miss is a regression, not a shortfall. */
  guardrail?: boolean;
}

const tracked: Target = { kind: "tracked" };
const atLeast = (value: number): Target => ({ kind: "atLeast", value });
const atMost = (value: number): Target => ({ kind: "atMost", value });

/** The same target at every checkpoint. */
const always = (target: Target): Measure["targets"] => ({ CP5: target, CP6: target, CP7: target, CP8: target });
/** One value per checkpoint, CP5 to CP8. */
const steps = (target: (value: number) => Target, [a, b, c, d]: [number, number, number, number]): Measure["targets"] => ({
  CP5: target(a), CP6: target(b), CP7: target(c), CP8: target(d),
});
/** Shown every week, judged never. */
const TRACKED = always(tracked);

export const MEASURES: readonly Measure[] = [
  // R1 Upcoming runs are right. Fill rates are of posted runs dated today to 27 days out.
  { id: "r1_upcoming_venue_filled", objective: "R1", label: "Posted runs in the next 28 days with a venue", baseline: "44% on 28 Dec (42% without that day's runs)", unit: "%", targets: steps(atLeast, [44, 45, 45, 55]) },
  { id: "r1_upcoming_hares_filled", objective: "R1", label: "Posted runs in the next 28 days with hares", baseline: "64% on 28 Dec (62% without that day's runs)", unit: "%", targets: steps(atLeast, [64, 65, 65, 72]) },
  { id: "r1_upcoming_time_filled", objective: "R1", label: "Posted runs in the next 28 days with a start time", baseline: "90% on 28 Dec", unit: "%", targets: TRACKED },
  { id: "r1_upcoming_number_filled", objective: "R1", label: "Posted runs in the next 28 days with a run number", baseline: "81% on 28 Dec", unit: "%", targets: TRACKED },
  { id: "r1_upcoming_cost_filled", objective: "R1", label: "Posted runs in the next 28 days with a cost", baseline: "20% on 28 Dec", unit: "%", targets: TRACKED },
  { id: "r1_upcoming_posted_runs", objective: "R1", label: "Posted runs in the next 28 days", baseline: "771 on 28 Dec (730 without that day's runs)", targets: TRACKED },
  { id: "r1_upcoming_defects_oldest_d", objective: "R1", label: "Oldest open lane:defect labelled upcoming, days since filed", baseline: "not measured (label new on 28 Dec)", unit: "days", targets: always(atMost(7)) },
  { id: "r1_upcoming_defects_open", objective: "R1", label: "Open lane:defect labelled upcoming", baseline: "not measured (label new on 28 Dec)", targets: TRACKED },
  { id: "o3_open_defects", objective: "R1", label: "Open lane:defect", baseline: "134 at CP4; 265 on 27 Dec", targets: TRACKED },
  { id: "o3_defects_closed_week", objective: "R1", label: "lane:defect closed as completed, 7 days", baseline: "166 at CP4; 34 on 20–26 Dec", targets: steps(atLeast, [34, 120, 120, 120]) },
  { id: "o3_defects_opened_week", objective: "R1", label: "lane:defect opened, 7 days (inflow)", baseline: "142 at CP4; 156 on 20–26 Dec", targets: steps(atMost, [156, 100, 100, 100]) },
  { id: "r1_upcoming_fault_fixed_median_h", objective: "R1", label: "Wrong or missing upcoming run, filed → fixed: median hours, closed in 7 days", baseline: "not measured", unit: "h", targets: always(atMost(168)) },
  { id: "o11_defect_filed_to_fixed_median_h", objective: "R1", label: "Defect filed → fixed: median hours, lane:defect closed as completed in 7 days", baseline: "not recorded", unit: "h", targets: TRACKED },
  { id: "o3_not_planned_share", objective: "R1", label: "Not-planned share of lane:defect closes, 7 days", baseline: "≤20% last round", unit: "%", targets: TRACKED },
  // The two kinds the audits no longer file one kennel at a time (`repeat-findings.ts`).
  { id: "r1_details_left_in_text", objective: "R1", label: "Labelled details left in the description with the field empty, runs from the last 28 days on", baseline: "315 on 28 Dec", targets: steps(atMost, [315, 250, 250, 60]) },
  { id: "r1_profile_list_kennels", objective: "R1", label: "Kennels waiting on the open profile list", baseline: "0 (starts now)", targets: TRACKED },
  // Findings that share an issue, so the counts above don't show them (`audit-pattern-list.ts`).
  // No target until grouping is on and the open defects are re-sorted: that gives the baseline.
  { id: "r1_pattern_issues_open", objective: "R1", label: "Open pattern issues (one fault across kennels)", baseline: "0 (starts now)", targets: TRACKED },
  { id: "r1_pattern_kennels_week", objective: "R1", label: "Kennels with evidence added to a pattern issue, 7 days", baseline: "0 (starts now)", targets: TRACKED },
  // R2 The loop keeps up
  { id: "o11_autonomous_closes_week", objective: "R2", label: "lane:defect closed by the loop (agent bot, or a merged audit-fix/ PR), 7 days", baseline: "14 at CP4", targets: steps(atLeast, [14, 20, 20, 30]) },
  { id: "o11_autonomous_close_share", objective: "R2", label: "The loop's share of lane:defect closes, 7 days", baseline: "8% at CP4", unit: "%", targets: TRACKED },
  { id: "o5_agent_prs_merged_14d", objective: "R2", label: "Fixer + implementer PRs opened in the last 14 days and merged", baseline: "1 (#3115, at CP1)", targets: TRACKED },
  { id: "o11_productive_runs", objective: "R2", label: "Productive scheduled-task runs, 7 days (reached the work phase, or found nothing to do; a run held back by a cap or the owner is not productive)", baseline: "100% on 28 Dec, blocked runs counted", unit: "%", targets: TRACKED },
  { id: "o11_ops_alarms_week", objective: "R2", label: "lane:ops alarms the watchdog opened, 7 days", baseline: "9 in 13 days (Nov)", targets: TRACKED },
  // R3 Sources stay fixed. An out-of-season schedule isn't FAILING since #3962, so the count leaves those out.
  { id: "o6_failing_sources", objective: "R3", label: "Failing enabled sources", baseline: "16 at CP4; 4 on 27 Dec", targets: always(atMost(6)) },
  { id: "o11_break_cleared_open_median_h", objective: "R3", label: "Break → cleared: CONSECUTIVE_FAILURES alerts created in 28 days, median hours, open ones at their age", baseline: "120 h (n=21, 27 Dec)", unit: "h", targets: steps(atMost, [120, 120, 120, 72]) },
  { id: "r3_failing_7d_no_issue", objective: "R3", label: "Sources failing over 7 days with no issue", baseline: "not measured", targets: always(atMost(0)) },
  { id: "o11_break_cleared_median_h", objective: "R3", label: "Break → cleared: resolved alerts only, median hours", baseline: "48 h at CP4", unit: "h", targets: TRACKED },
  { id: "o11_break_cleared_p90_h", objective: "R3", label: "Break → cleared: resolved alerts only, p90 hours", baseline: "135 h at CP4", unit: "h", targets: TRACKED },
  { id: "o6_paused_sources", objective: "R3", label: "Paused sources (disabled with a reason, not replaced)", baseline: "7 (Nov)", targets: TRACKED },
  { id: "o6_alerts_week", objective: "R3", label: "Alerts created, 7 days", baseline: "66 (Nov)", targets: TRACKED },
  // R4 Your time
  { id: "o11_owner_relabels_week", objective: "R4", label: "Owner re-labels (a PR's second or later owner-approved), 7 days", baseline: "10 at CP4", targets: steps(atMost, [10, 4, 4, 2]) },
  { id: "o11_owner_touches_avoidable", objective: "R4", label: "Owner labels on PRs that need none, 7 days", baseline: "5 at CP4", targets: steps(atMost, [5, 0, 0, 0]) },
  // Hours overdue over the week, not a point-in-time read of the watchdog.
  { id: "o5_overdue_hours_week", objective: "R4", label: "Hours automations spent overdue, 7 days (watchdog alarms)", baseline: "52 h at CP4", unit: "h", targets: steps(atMost, [52, 24, 24, 24]) },
  { id: "o11_owner_approvals_week", objective: "R4", label: "owner-approved labels added by the owner, 7 days", baseline: "26 (Nov); 16 on 28 Dec", targets: steps(atMost, [26, 15, 15, 8]) },
  { id: "o11_agent_pr_latency_h", objective: "R4", label: "Agent-PR review latency: median, opened → first owner-approved (audit-fix/, onboard/, onboarding/), labelled in 7 days", baseline: "~150 h (Nov)", unit: "h", targets: TRACKED },
  { id: "o4_oldest_waiting_h", objective: "R4", label: "Oldest agent/workstream PR waiting on owner", baseline: "247 h (Nov)", unit: "h", targets: TRACKED },
  { id: "o4_waiting_prs", objective: "R4", label: "Agent/workstream PRs waiting on owner", baseline: "10 (Nov)", targets: TRACKED },
  { id: "o4_handoffs_self_merged", objective: "R4", label: "Research handoff PRs (opened 2–14 days ago) merged", baseline: "0 of 2 (Nov)", unit: "%", targets: TRACKED },
  // R5 Findable
  { id: "o1_hubs_indexed", objective: "R5", label: "Kennel + region sitemap URLs indexed (URL Inspection)", baseline: "0 of 193 inspected at CP4", targets: steps(atLeast, [1, 1, 1, 25]) },
  { id: "o1_impressions_28d", objective: "R5", label: "Search impressions, last 28 days", baseline: "27 at CP4", targets: TRACKED },
  { id: "o1_sitemap_read", objective: "R5", label: "Sitemap: GSC read within 7 days, 0 errors (1 = yes)", baseline: "Couldn't fetch (Nov)", targets: TRACKED },
  { id: "o1_soft404_families", objective: "R5", label: "Soft-404 route families (unknown id answers 200)", baseline: "3 (Nov)", targets: TRACKED },
  // R6 Used
  { id: "o2_active_users_28d", objective: "R6", label: "Active non-owner users, 28 days (check-ins)", baseline: "0 at CP4", targets: steps(atLeast, [1, 1, 1, 3]) },
  { id: "r6_outreach_visits_week", objective: "R6", label: "Human visits from outreach links, per week", baseline: "0 at CP4", targets: TRACKED },
  { id: "o2_human_visitors_week", objective: "R6", label: "Human visitors per week (bot-filtered)", baseline: "unknown", targets: TRACKED },
  // R7 Coverage: new kennels, sources first live for a kennel we had, and applied history backfills.
  { id: "o9_coverage_additions_week", objective: "R7", label: "Coverage additions live, 7 days (new visible kennels + non-schedule sources first live for existing kennels + backfill-applied PRs)", baseline: "14 at CP4", targets: always(atLeast(3)) },
  { id: "o9_new_kennels_week", objective: "R7", label: "New visible kennels created, 7 days", baseline: "0 (Nov)", targets: TRACKED },
  // Real runs fall in January, so this is shown without a target.
  { id: "o7_kennels_real_run_60d", objective: "R7", label: "Kennels with a real run in the next 60 days", baseline: "309 (Nov)", targets: TRACKED },
  { id: "o7_dark_to_live", objective: "R7", label: "Dark kennels moved to live", baseline: "0 (Nov)", targets: TRACKED },
  // Counts what the listings show, through WS11's display fragment; the rows stay stored for Travel.
  { id: "o7_projections_beyond_horizon", objective: "R7", label: "Unposted runs >90 days out shown on listings (schedule-only or no source data)", baseline: "2048 (Nov, before WS11)", targets: TRACKED },
  { id: "o7_far_future_rows", objective: "R7", label: "Far-future rows >365 days (bobbh3, pormeh3, bullmoon)", baseline: "351 (Nov)", targets: TRACKED },
  // G Guards: a miss is a regression
  { id: "o6_scrape_success_7d", objective: "G", label: "Scrape success, 7 days", baseline: "98.7% at CP4", unit: "%", targets: always(atLeast(98.4)), guardrail: true },
  { id: "o8_finding_filed_median_min", objective: "G", label: "Finding → filed median, 7 days", baseline: "46 min at CP4", unit: "min", targets: always(atMost(90)), guardrail: true },
  { id: "o3_reopened_share", objective: "G", label: "Defect closes reopened within 30 days", baseline: "1.8% at CP4", unit: "%", targets: always(atMost(10)), guardrail: true },
  // Judged by DB queries per scrape trace: Sentry's N+1 detector still fires on ~17% of fixed traces.
  { id: "o10_scrape_db_queries_median", objective: "G", label: "Scrape-route DB queries per trace, median, 7 days (Sentry span.op:db)", baseline: "30 at CP4", targets: always(atMost(30)), guardrail: true },
  { id: "o10_ruleset_on", objective: "G", label: "Active ruleset rules on main (>0 = on)", baseline: "off (Nov)", targets: TRACKED },
  { id: "o10_sentry_n1_week", objective: "G", label: "Sentry events, scrape-route N+1, 7 days", baseline: "~125 (Nov)", targets: TRACKED },
  { id: "o10_sentry_other_week", objective: "G", label: "Other Sentry error events, 7 days", baseline: "measured at CP1", targets: TRACKED },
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
 * One-off checks tied to a checkpoint. An automated check runs from `DATED_CHECK_RUNNERS` in
 * `run.ts`, keyed by its id, and runs again at every later checkpoint; a manual one is done by the
 * checkpoint review session. The three automated ones carry over from the last round.
 */
export type AutomatedCheckId = "sitemap_read" | "horizon_180" | "post_gate_cohorts";

export type DatedCheck =
  | { id: AutomatedCheckId; checkpoint: CheckpointId; title: string }
  | { id: string; checkpoint: CheckpointId; title: string; manual: string };

export const DATED_CHECKS: readonly DatedCheck[] = [
  { id: "sitemap_read", checkpoint: "CP5", title: "Google reads the sitemap (GSC sitemap status)" },
  { id: "horizon_180", checkpoint: "CP5", title: "180-day predictions: precision by confidence" },
  { id: "post_gate_cohorts", checkpoint: "CP5", title: "30-day predictions since the gate: HIGH precision should beat MEDIUM" },
  {
    id: "deep_dive_cadence",
    checkpoint: "CP6",
    title: "Deep-dive cadence (5 a day)",
    manual: "Are the upcoming-run rows improving, and are pattern issues closing faster than kennels are added to them? If not, put the cadence to the owner again. Don't raise a cap.",
  },
  {
    id: "dark_kennel_recheck",
    checkpoint: "CP6",
    title: "15 January recheck of the 29 no-action dark kennels",
    manual: "Was it done, and what did it change? See `docs/ops/dark-kennels-2026-11.md`.",
  },
  {
    id: "hub_indexing",
    checkpoint: "CP6",
    title: "Hub pages in Google",
    manual: "If fewer than 25 are indexed, look at internal links and thin pages. No new page types.",
  },
  {
    id: "round_close",
    checkpoint: "CP8",
    title: "Round close",
    manual: "Summarise the round against every objective and draft the next round's plan.",
  },
];
