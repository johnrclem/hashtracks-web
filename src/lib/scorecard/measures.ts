/**
 * Computes this week's value for every scorecard measure (`config.ts`) that has a server source:
 * production SQL (read-only SELECTs), GitHub through the server App, Google Search Console and
 * Sentry. A source that is missing its credential or fails reports its measures as "not available"
 * with the reason, and never fails the run.
 */
import { prisma } from "@/lib/db";
import { inspectHubCoverage, type HubCoverage } from "@/lib/gsc/coverage";
import { GSC_KEY_ENV, type Gsc, type SitemapStatus } from "@/lib/gsc/client";
import { SITEMAP_SECTIONS, sitemapSectionPath } from "@/lib/sitemap";
import { NO_GITHUB_CREDENTIAL } from "@/lib/github-app";
import { LANE_LABELS, UPCOMING_LABEL } from "@/lib/audit-labels";
import {
  agentBotLogin,
  BACKFILL_APPLIED_LABEL,
  isAgentOrWorkstreamPr,
  isWaitingOnOwner,
  mergedSince,
  numberList,
  OWNER_LABELLED_BRANCH_PREFIXES,
  PULL_SEARCH_LIMIT,
  type GhIssue,
  type GhPull,
  type OpsGithub,
} from "@/lib/ops-github";
import { OPS_MARKER_PREFIX } from "@/lib/automation-registry";
import { AUDIT_FIX_BRANCH_PREFIX } from "@/lib/agent-pr-labels";
import { APPROVAL_LABEL, ownerGithubLogin } from "@/lib/backfill/approval-stamp";
import { isoDay, median as medianOf } from "@/lib/backfill/canonical";
import { DEFAULT_SITE_URL } from "@/lib/site-url";
import type { Prisma } from "@/generated/prisma/client";
import { getTodayUtcNoon } from "@/lib/date";
import {
  DISPLAY_EVENT_WHERE,
  SCHEDULE_ONLY_DISPLAY_HORIZON_DAYS,
  withinScheduleOnlyDisplayHorizon,
} from "@/lib/event-filters";

import { MIN_MATURED_PER_BAND, PREDICTION_GATE_MERGED_AT, SENTRY_N1_ISSUE, type MeasureValue, type Values } from "./config";
import type { CheckOutcome } from "./evaluate";
import { DARK_KENNELS_2026_11, DISPOSITION_LABELS, type DarkDisposition, type DarkKennel } from "./dark-kennels-2026-11";

const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;
const GOOGLEBOT_UA = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

const num = (v: unknown): number => (v == null ? 0 : Number(v));
const na = (note: string): MeasureValue => ({ value: null, note });
const errText = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 160);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** The median of `xs`, or null when empty. */
export const median = (xs: number[]): number | null => (xs.length ? medianOf(xs) : null);

/** Fill `ids` with "not available" and the reason. */
export function unavailable(ids: string[], note: string): Values {
  return Object.fromEntries(ids.map((id) => [id, na(note)]));
}

/** Run one source's measures; on failure each of `ids` becomes "not available" with the error. */
export async function guarded(ids: string[], compute: () => Promise<Values>): Promise<Values> {
  try {
    return await compute();
  } catch (err) {
    console.error(`[weekly-scorecard] ${ids.join(", ")} failed:`, err);
    return unavailable(ids, `failed: ${errText(err)}`);
  }
}

// ── Prod SQL ────────────────────────────────────────────────────────────────

const SQL_IDS = [
  "o2_active_users_28d",
  "o6_failing_sources",
  "o6_paused_sources",
  "o6_alerts_week",
  "o6_scrape_success_7d",
  "o7_projections_beyond_horizon",
  "o7_far_future_rows",
  "o7_kennels_real_run_60d",
  "o8_finding_filed_median_min",
  "o11_break_cleared_median_h",
  "o11_break_cleared_p90_h",
  "o11_break_cleared_open_median_h",
];

/**
 * O7: runs nobody posted (schedule-only, or no RawEvent at all) that the hareline
 * and home listings would show more than the display horizon (D5) ahead. Counts
 * through the same fragments the listings use, so it measures what is shown,
 * not what is stored for Travel.
 */
export function unpostedShownBeyondHorizonWhere(today: Date): Prisma.EventWhereInput {
  return {
    ...DISPLAY_EVENT_WHERE,
    date: { gt: new Date(today.getTime() + SCHEDULE_ONLY_DISPLAY_HORIZON_DAYS * DAY_MS) },
    AND: [withinScheduleOnlyDisplayHorizon(today), { OR: [{ isScheduleOnly: true }, { rawEvents: { none: {} } }] }],
  };
}

/** Kennels whose far-future rows WS11 removes (plan section 1). */
const FAR_FUTURE_KENNELS = ["bobbh3", "pormeh3", "bullmoon"];

export async function sqlMeasures(ownerEmail: string | undefined): Promise<Values> {
  return guarded(SQL_IDS, async () => {
    const owner = (ownerEmail ?? "").trim().toLowerCase();
    const [users, sources, alerts, scrapes, beyond, farFuture, live60, filed, cleared] = await Promise.all([
      prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT count(DISTINCT a."userId") AS n
        FROM "Attendance" a JOIN "User" u ON u.id = a."userId"
        WHERE a."createdAt" > now() - interval '28 days' AND a.status = 'CONFIRMED'
          AND lower(u.email) <> ${owner}`,
      // Paused (WS4, D2): disabled with `config.pausedReason` and not replaced by another source.
      prisma.$queryRaw<Array<{ failing: bigint; paused: bigint }>>`
        SELECT count(*) FILTER (WHERE enabled AND "healthStatus" = 'FAILING') AS failing,
               count(*) FILTER (WHERE NOT enabled AND "replacedById" IS NULL AND config->>'pausedReason' IS NOT NULL) AS paused
        FROM "Source"`,
      prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT count(*) AS n FROM "Alert" WHERE "createdAt" > now() - interval '7 days'`,
      prisma.$queryRaw<Array<{ ok: bigint; total: bigint }>>`
        SELECT count(*) FILTER (WHERE status = 'SUCCESS') AS ok, count(*) AS total
        FROM "ScrapeLog" WHERE "startedAt" > now() - interval '7 days' AND status IN ('SUCCESS', 'FAILED')`,
      prisma.event.count({ where: unpostedShownBeyondHorizonWhere(new Date(getTodayUtcNoon())) }),
      prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT count(*) AS n FROM "Event" e JOIN "Kennel" k ON k.id = e."kennelId"
        WHERE e."isCanonical" AND e.status = 'CONFIRMED' AND e.date > now() + interval '365 days'
          AND k."kennelCode" = ANY(${FAR_FUTURE_KENNELS})`,
      prisma.$queryRaw<Array<{ n: bigint }>>`
        SELECT count(DISTINCT ek."kennelId") AS n
        FROM "Event" e
        JOIN "EventKennel" ek ON ek."eventId" = e.id
        JOIN "Kennel" k ON k.id = ek."kennelId"
        WHERE e."isCanonical" AND e.status = 'CONFIRMED' AND NOT e."isScheduleOnly" AND NOT e."isManualEntry"
          AND NOT k."isHidden" AND e.date >= date_trunc('day', now()) AND e.date < now() + interval '60 days'`,
      prisma.$queryRaw<Array<{ median: number | null; n: bigint }>>`
        SELECT percentile_cont(0.5) WITHIN GROUP (
                 ORDER BY extract(epoch FROM ("promotedAt" - "submittedAt")) / 60) AS median,
               count(*) AS n
        FROM "AuditFindingDraft"
        WHERE "issueNumber" IS NOT NULL AND "promotedAt" > now() - interval '7 days'`,
      // Break → cleared for alerts created in 28 days: the resolved ones, and all of them with an
      // open one counted at its age (so a source nobody repairs can't drop out of the median).
      prisma.$queryRaw<BreakToClearedRow[]>`
        SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM ("resolvedAt" - "createdAt")) / 3600)
                 FILTER (WHERE "resolvedAt" IS NOT NULL) AS median,
               percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM ("resolvedAt" - "createdAt")) / 3600)
                 FILTER (WHERE "resolvedAt" IS NOT NULL) AS p90,
               percentile_cont(0.5) WITHIN GROUP (
                 ORDER BY extract(epoch FROM (coalesce("resolvedAt", now()) - "createdAt")) / 3600) AS "openMedian",
               count(*) FILTER (WHERE "resolvedAt" IS NOT NULL) AS resolved,
               count(*) FILTER (WHERE "resolvedAt" IS NULL) AS open
        FROM "Alert"
        WHERE type = 'CONSECUTIVE_FAILURES' AND "createdAt" > now() - interval '28 days'`,
    ]);

    const s = scrapes[0];
    const scrapeTotal = num(s?.total);
    const f = filed[0];
    return {
      o2_active_users_28d: {
        value: num(users[0]?.n),
        note: owner ? "users with a check-in, OWNER_EMAIL's account excluded" : "OWNER_EMAIL unset: owner not excluded",
      },
      o6_failing_sources: { value: num(sources[0]?.failing), note: "enabled sources with healthStatus FAILING" },
      o6_paused_sources: { value: num(sources[0]?.paused), note: "disabled with config.pausedReason, not replaced" },
      o6_alerts_week: { value: num(alerts[0]?.n) },
      o6_scrape_success_7d: scrapeTotal
        ? { value: Math.round((num(s?.ok) / scrapeTotal) * 1000) / 10 }
        : na("no finished scrapes in 7 days"),
      o7_projections_beyond_horizon: { value: beyond },
      o7_far_future_rows: { value: num(farFuture[0]?.n) },
      o7_kennels_real_run_60d: { value: num(live60[0]?.n) },
      o8_finding_filed_median_min:
        f?.median == null ? na("no findings filed in 7 days") : { value: Math.round(Number(f.median)), note: `${num(f.n)} filed` },
      ...breakToCleared(cleared[0]),
    };
  });
}

// ── R1 posted runs in the next 28 days ──────────────────────────────────────

const UPCOMING_RUN_IDS = [
  "r1_upcoming_posted_runs",
  "r1_upcoming_hares_filled",
  "r1_upcoming_venue_filled",
  "r1_upcoming_time_filled",
  "r1_upcoming_cost_filled",
  "r1_upcoming_number_filled",
];

/**
 * How many runs a source posted for the next 28 days, and the share with each detail filled. Counts
 * whole UTC days from today on, so the hour of the run doesn't decide whether today's runs count.
 * Unlike the "real run" rows (O7) it keeps hidden kennels' runs and the days of a series: 11 of 771
 * runs on 28 Dec, and the plan's targets were set this way. A venue still open ("TBD") counts as filled.
 */
export async function upcomingRunMeasures(): Promise<Values> {
  return guarded(UPCOMING_RUN_IDS, async () => {
    const [row] = await prisma.$queryRaw<
      Array<{ runs: bigint; hares: bigint; venue: bigint; time: bigint; cost: bigint; number: bigint }>
    >`
      SELECT count(*) AS runs, count("haresText") AS hares, count("locationName") AS venue,
             count("startTime") AS time, count(cost) AS cost, count("runNumber") AS number
      FROM "Event"
      WHERE status = 'CONFIRMED' AND NOT "isScheduleOnly"
        AND date >= date_trunc('day', now()) AND date < date_trunc('day', now()) + interval '28 days'`;
    const runs = num(row?.runs);
    const filled = (n: unknown) => share(num(n), runs, "no posted run in the next 28 days");
    return {
      r1_upcoming_posted_runs: { value: runs },
      r1_upcoming_hares_filled: filled(row?.hares),
      r1_upcoming_venue_filled: filled(row?.venue),
      r1_upcoming_time_filled: filled(row?.time),
      r1_upcoming_cost_filled: filled(row?.cost),
      r1_upcoming_number_filled: filled(row?.number),
    };
  });
}

// ── O9 coverage additions (v3.4) ────────────────────────────────────────────

const COVERAGE_IDS = ["o9_new_kennels_week", "o9_coverage_additions_week"];

/**
 * Prod's additions in the last 7 days: visible, non-listing-only kennels created, and sources first
 * live for a kennel that already existed. A source counts when it is enabled, not an archive and not
 * a STATIC_SCHEDULE (a schedule shows no posted run), and replaces no other source (a type change
 * isn't new coverage); it feeds a visible kennel created before the window (a new kennel's own
 * source is counted with the kennel); and it went live in the window. There's no enabledAt column,
 * so "went live" takes two signs, each covering the other's gap: its oldest RawEvent is from the
 * window (a forced re-scrape deletes and recreates them all, so alone that would count an old
 * source again), and it has no ScrapeLog from before the window (GC keeps a source's newest 30, so
 * alone a burst of manual scrapes could hide an old one).
 */
async function liveAdditions(): Promise<{ kennels: string[]; sources: string[] }> {
  const [kennels, sources] = await Promise.all([
    prisma.$queryRaw<Array<{ code: string }>>`
      SELECT "kennelCode" AS code FROM "Kennel"
      WHERE "createdAt" > now() - interval '7 days' AND NOT "isHidden" AND NOT "listingOnly"
      ORDER BY "kennelCode"`,
    prisma.$queryRaw<Array<{ name: string }>>`
      SELECT s.name FROM "Source" s
      WHERE s.enabled AND NOT s."archiveOnly" AND s.type <> 'STATIC_SCHEDULE'
        AND NOT EXISTS (SELECT 1 FROM "Source" o WHERE o."replacedById" = s.id)
        AND (SELECT min(r."scrapedAt") FROM "RawEvent" r WHERE r."sourceId" = s.id) > now() - interval '7 days'
        AND NOT EXISTS (
          SELECT 1 FROM "ScrapeLog" l WHERE l."sourceId" = s.id AND l."startedAt" <= now() - interval '7 days')
        AND EXISTS (
          SELECT 1 FROM "SourceKennel" sk JOIN "Kennel" k ON k.id = sk."kennelId"
          WHERE sk."sourceId" = s.id AND NOT k."isHidden" AND k."createdAt" <= now() - interval '7 days')
      ORDER BY s.name`,
  ]);
  return { kennels: kennels.map((k) => k.code), sources: sources.map((s) => s.name) };
}

/** How many issues `appliedBackfills` reads; at this many the read may be cut short. */
const APPLIED_READ_LIMIT = 100;

/**
 * Merged PRs whose {@link BACKFILL_APPLIED_LABEL} was added in the window: the history went live
 * then, which can be days after the merge. `complete` is false when either read hit its cap.
 */
async function appliedBackfills(github: OpsGithub, since: Date): Promise<{ numbers: number[]; complete: boolean }> {
  const [labelled, pulls] = await Promise.all([
    github.listIssues({ labels: BACKFILL_APPLIED_LABEL, state: "closed", sort: "updated", since, limit: APPLIED_READ_LIMIT }),
    github.pullsUpdatedSince(since),
  ]);
  const appliedAt = new Map(
    pulls.map((pr) => [pr.number, pr.labeled.findLast((e) => e.label === BACKFILL_APPLIED_LABEL)?.createdAt]),
  );
  const numbers = labelled
    .filter((i) => i.pull?.mergedAt && (appliedAt.get(i.number) ?? new Date(0)) >= since)
    .map((i) => i.number)
    .sort((a, b) => a - b);
  return { numbers, complete: labelled.length < APPLIED_READ_LIMIT && pulls.length < PULL_SEARCH_LIMIT };
}

/** "backfill-applied: #a, #b", or "none", flagged when the read hit its cap. */
function appliedNote(read: { numbers: number[]; complete: boolean }): string {
  const list = read.numbers.map((n) => "#" + n).join(", ") || "none";
  const capped = read.complete ? "" : " (read capped)";
  return `${BACKFILL_APPLIED_LABEL}: ${list}${capped}`;
}

/**
 * O9 (v3.4): coverage additions live in 7 days = new visible kennels + sources first live for
 * existing kennels + merged PRs whose history backfill was applied. Without GitHub the sum leaves
 * out the backfills and is a lower bound (`partial`).
 */
export async function coverageMeasures(github: OpsGithub | null, now: Date): Promise<Values> {
  return guarded(COVERAGE_IDS, async () => {
    const since = new Date(now.getTime() - 7 * DAY_MS);
    const [live, applied] = await Promise.all([
      liveAdditions(),
      github ? appliedBackfills(github, since).catch((err: unknown) => ({ error: errText(err) })) : { error: NO_GITHUB_CREDENTIAL },
    ]);
    const read = "error" in applied ? null : applied;
    const total = live.kennels.length + live.sources.length + (read ? read.numbers.length : 0);
    const parts = [
      `kennels: ${live.kennels.join(", ") || "none"}`,
      `sources: ${live.sources.join(", ") || "none"}`,
      "error" in applied ? `${BACKFILL_APPLIED_LABEL} PRs not read (${applied.error}): a lower bound` : appliedNote(applied),
    ];
    return {
      o9_new_kennels_week: { value: live.kennels.length, note: "visible, not listing-only, created in 7 days" },
      o9_coverage_additions_week: {
        value: total,
        display: `${total} (kennels ${live.kennels.length}, sources ${live.sources.length}, backfills ${read ? read.numbers.length : "?"})`,
        note: parts.join("; "),
        ...(read?.complete ? {} : { partial: true }),
      },
    };
  });
}

// ── O7 dark kennels (WS5) ───────────────────────────────────────────────────

const DARK_IDS = ["o7_dark_dispositions", "o7_dark_to_live"];

/** A cohort kennel's prod state this week. */
export interface DarkKennelState {
  code: string;
  listingOnly: boolean;
  /** Has an un-reverted STOPPED confirmation. */
  stopped: boolean;
  /** Has a real CONFIRMED run in the next 60 days (o7_kennels_real_run_60d's test). */
  live: boolean;
}

/** Whether a STOPPED or LISTING_ONLY disposition has reached prod. */
function applied(k: DarkKennel, s: DarkKennelState | undefined): boolean {
  return k.disposition === "STOPPED" ? !!s?.stopped : !!s?.listingOnly;
}

/** O7's two WS5 measures: dispositions recorded (with how many prod writes landed) and cohort kennels now live. */
export function darkKennelValues(cohort: readonly DarkKennel[], states: readonly DarkKennelState[]): Values {
  const byCode = new Map(states.map((s) => [s.code, s]));
  const parts = (Object.keys(DISPOSITION_LABELS) as DarkDisposition[]).flatMap((d) => {
    const rows = cohort.filter((k) => k.disposition === d);
    if (!rows.length) return [];
    const label = `${DISPOSITION_LABELS[d].toLowerCase()} ${rows.length}`;
    if (d !== "STOPPED" && d !== "LISTING_ONLY") return [label];
    const done = rows.filter((k) => applied(k, byCode.get(k.code))).length;
    return [`${label} (${done} applied)`];
  });
  const live = cohort.filter((k) => byCode.get(k.code)?.live).map((k) => k.code);
  return {
    o7_dark_dispositions: { value: cohort.length, note: parts.join(", ") },
    o7_dark_to_live: { value: live.length, note: live.length ? live.join(", ") : "none yet" },
  };
}

export async function darkKennelMeasures(): Promise<Values> {
  return guarded(DARK_IDS, async () => {
    const codes = DARK_KENNELS_2026_11.map((k) => k.code);
    const states = await prisma.$queryRaw<DarkKennelState[]>`
      SELECT k."kennelCode" AS code, k."listingOnly" AS "listingOnly",
             EXISTS (SELECT 1 FROM "KennelConfirmation" c
                     WHERE c."kennelId" = k.id AND c.kind = 'STOPPED' AND c."revertedAt" IS NULL) AS stopped,
             NOT k."isHidden" AND EXISTS (
               SELECT 1 FROM "Event" e JOIN "EventKennel" ek ON ek."eventId" = e.id
               WHERE ek."kennelId" = k.id AND e."isCanonical" AND e.status = 'CONFIRMED'
                 AND NOT e."isScheduleOnly" AND NOT e."isManualEntry"
                 AND e.date >= date_trunc('day', now()) AND e.date < now() + interval '60 days') AS live
      FROM "Kennel" k
      WHERE k."kennelCode" = ANY(${codes})`;
    return darkKennelValues(DARK_KENNELS_2026_11, states);
  });
}

interface BreakToClearedRow {
  median: number | null;
  p90: number | null;
  /** Over every alert in the window, an open one at its age now. */
  openMedian: number | null;
  resolved: bigint;
  open: bigint;
}

/** Break → cleared: resolved alerts' median and p90, and the median with open alerts at their age. */
export function breakToCleared(row: BreakToClearedRow | undefined): Values {
  const resolved = num(row?.resolved);
  const open = num(row?.open);
  const withOpen =
    row?.openMedian == null
      ? na("no CONSECUTIVE_FAILURES alert created in 28 days")
      : { value: round1(Number(row.openMedian)), note: `n=${resolved + open}, ${open} still open` };
  if (row?.median == null || row.p90 == null) {
    const none = na("no CONSECUTIVE_FAILURES alert created in 28 days has resolved");
    return { o11_break_cleared_median_h: none, o11_break_cleared_p90_h: none, o11_break_cleared_open_median_h: withOpen };
  }
  const note = `n=${resolved} resolved` + (open ? `; ${open} still open, not counted` : "");
  return {
    o11_break_cleared_median_h: { value: round1(Number(row.median)), note },
    o11_break_cleared_p90_h: { value: round1(Number(row.p90)), note },
    o11_break_cleared_open_median_h: withOpen,
  };
}

// ── GitHub ──────────────────────────────────────────────────────────────────

const GITHUB_IDS = [
  "o3_defects_closed_week",
  "o3_defects_opened_week",
  "o3_open_defects",
  "o3_not_planned_share",
  "o4_oldest_waiting_h",
  "o4_waiting_prs",
  "o4_handoffs_self_merged",
  "o5_agent_prs_merged_14d",
  "o10_ruleset_on",
  "o11_defect_filed_to_fixed_median_h",
  "r1_upcoming_defects_open",
  "r1_upcoming_defects_oldest_d",
];

export const issuesOnly = (rows: GhIssue[]) => rows.filter((i) => !i.pull);

/** Defects read for a week's counts: room for a bundle week, when sessions label and comment on hundreds. */
export const DEFECT_READ_LIMIT = 1000;

/** `v` as a lower bound when `read` hit the limit: `since` goes by last update, so older closes can crowd out this week's. */
export function lowerBoundIfCut(read: GhIssue[], v: MeasureValue): MeasureValue {
  return read.length < DEFECT_READ_LIMIT ? v : asLowerBound(v, `only the last ${DEFECT_READ_LIMIT} updated defects read`);
}

/** `v` marked as a lower bound, with `cut` (what was left out) in its note. */
function asLowerBound(v: MeasureValue, cut: string): MeasureValue {
  return { ...v, note: v.note ? `${v.note}; ${cut}` : cut, partial: true };
}

/** A percentage measure shown with its fraction, or "not available" with `empty` when there's no denominator. */
function share(n: number, of: number, empty: string): MeasureValue {
  if (!of) return na(empty);
  const pct = round1((n / of) * 100);
  return { value: pct, display: `${pct}% (${n}/${of})` };
}

/**
 * R1: open defects labelled `upcoming`, and the age of the oldest since it was filed. An older issue
 * gets the label when its fault is found again on a run still to come, so it can be old at once. Until some defect has carried the label the age is "not available": 0 would
 * meet its target before anything was measured.
 */
async function upcomingDefects(github: OpsGithub, open: GhIssue[], now: Date): Promise<Values> {
  const upcoming = open.filter((i) => i.labels.includes(UPCOMING_LABEL)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  return {
    r1_upcoming_defects_open: { value: upcoming.length, display: numberList(upcoming) },
    r1_upcoming_defects_oldest_d: await ageOfOldest(github, upcoming.at(0), now),
  };
}

async function ageOfOldest(github: OpsGithub, oldest: GhIssue | undefined, now: Date): Promise<MeasureValue> {
  if (oldest) {
    const days = round1((now.getTime() - oldest.createdAt.getTime()) / DAY_MS);
    return { value: days, display: `${days} days (#${oldest.number})` };
  }
  const ever = await github.listIssues({ labels: `${LANE_LABELS.defect},${UPCOMING_LABEL}`, state: "all", limit: 1 });
  if (ever.length) return { value: 0, display: "none open" };
  return na(`no defect has carried the ${UPCOMING_LABEL} label yet (it is set on findings promoted since 28 Dec)`);
}

export async function githubMeasures(github: OpsGithub | null, now: Date): Promise<Values> {
  if (!github) return unavailable(GITHUB_IDS, NO_GITHUB_CREDENTIAL);
  return guarded(GITHUB_IDS, async () => {
    const since = new Date(now.getTime() - 7 * DAY_MS);
    const since14 = new Date(now.getTime() - 14 * DAY_MS);
    const [defectsTouched, open, pulls, handoffs, fixerClosed, implClosed, rules] = await Promise.all([
      // Every lane:defect issue updated this week: it holds both this week's opens and its closes.
      github.listIssues({ labels: LANE_LABELS.defect, state: "all", sort: "updated", since, limit: DEFECT_READ_LIMIT }),
      github.listIssues({ labels: LANE_LABELS.defect, state: "open", limit: 1000 }),
      github.listOpenPulls(),
      github.listIssues({ labels: "onboarding-handoff", state: "all", sort: "created", limit: 50 }),
      github.listIssues({ labels: "audit-fix", state: "closed", sort: "updated", since: since14, limit: 100 }),
      github.listIssues({ labels: "onboarding-impl", state: "closed", sort: "updated", since: since14, limit: 100 }),
      github.branchRuleCount("main").catch(() => null),
    ]);

    const openDefects = issuesOnly(open);
    const defects = issuesOnly(defectsTouched);
    const closedThisWeek = defects.filter((i) => i.closedAt && i.closedAt >= since);
    const completed = closedThisWeek.filter((i) => i.stateReason === "completed");
    const notPlanned = closedThisWeek.filter((i) => i.stateReason === "not_planned").length;

    const waiting = pulls.filter((pr) => isWaitingOnOwner(pr) && isAgentOrWorkstreamPr(pr));
    const oldest = waiting.reduce<GhPull | null>((o, pr) => (!o || pr.createdAt < o.createdAt ? pr : o), null);
    const oldestHours = oldest ? Math.floor((now.getTime() - oldest.createdAt.getTime()) / HOUR_MS) : 0;

    // Handoffs old enough that the research task should have merged them (2–14 days).
    const window = handoffs.filter((i) => {
      const age = now.getTime() - i.createdAt.getTime();
      return i.pull && age >= 2 * DAY_MS && age <= 14 * DAY_MS;
    });

    // Opened in the window and merged: a backlog cleared in one sitting doesn't count as flow.
    const agentMerged = [...mergedSince(fixerClosed, since14), ...mergedSince(implClosed, since14)].filter(
      (i) => i.createdAt >= since14,
    );
    const fixHours = median(completed.map((i) => ((i.closedAt as Date).getTime() - i.createdAt.getTime()) / HOUR_MS));

    return {
      o3_defects_closed_week: lowerBoundIfCut(defectsTouched, { value: completed.length, note: `${closedThisWeek.length} closed in all` }),
      o3_defects_opened_week: lowerBoundIfCut(defectsTouched, { value: defects.filter((i) => i.createdAt >= since).length }),
      o3_open_defects: { value: openDefects.length },
      ...(await upcomingDefects(github, openDefects, now)),
      o3_not_planned_share: share(notPlanned, closedThisWeek.length, "no lane:defect closes in 7 days"),
      o4_oldest_waiting_h: { value: oldestHours, display: oldest ? `${oldestHours} h (#${oldest.number})` : "none waiting" },
      o4_waiting_prs: { value: waiting.length, display: numberList(waiting) },
      o4_handoffs_self_merged: share(window.filter((i) => i.pull?.mergedAt).length, window.length, "no handoff PRs opened 2–14 days ago"),
      o5_agent_prs_merged_14d: { value: agentMerged.length, display: numberList(agentMerged) },
      o10_ruleset_on: rules === null ? na("couldn't read main's rules") : { value: rules, display: rules > 0 ? `on (${rules} rules)` : "off" },
      o11_defect_filed_to_fixed_median_h:
        fixHours === null
          ? na("no lane:defect closed as completed in 7 days")
          : { value: Math.round(fixHours), display: `${Math.round(fixHours)} h (${round1(fixHours / 24)} d, n=${completed.length})` },
    };
  });
}

// ── GitHub: O11 autonomy ────────────────────────────────────────────────────
// Each group is guarded on its own: one failed read blanks only its own rows, never O3/O4's.

/** lane:defect issues closed as completed in 7 days by the agent bot or by a merged `audit-fix/` PR: count and share. */
async function autonomousCloses(github: OpsGithub, since: Date): Promise<Values> {
  const read = await github.listIssues({ labels: LANE_LABELS.defect, state: "closed", sort: "updated", since, limit: DEFECT_READ_LIMIT });
  const closed = issuesOnly(read).filter((i) => i.closedAt && i.closedAt >= since && i.stateReason === "completed");
  const none = "no lane:defect closed as completed in 7 days";
  if (closed.length === 0) {
    return { o11_autonomous_closes_week: lowerBoundIfCut(read, { value: 0, note: none }), o11_autonomous_close_share: na(none) };
  }
  const closers = await github.issueClosers(closed.map((i) => i.number));
  const bot = agentBotLogin();
  const autonomous = closers.filter(
    (c) => c.actor === bot || (c.pull?.merged === true && c.pull.headRef.startsWith(AUDIT_FIX_BRANCH_PREFIX)),
  );
  return {
    o11_autonomous_closes_week: lowerBoundIfCut(read, { value: autonomous.length, display: numberList(autonomous) }),
    o11_autonomous_close_share: share(autonomous.length, closed.length, none),
  };
}

/**
 * O11 owner touches and agent-PR latency, from every `owner-approved` label the owner added in 7
 * days. A label after an earlier one on the same PR (any week) is a re-label: the PR moved after
 * the owner had approved it.
 */
async function ownerApprovals(github: OpsGithub, since: Date): Promise<Values> {
  const owner = ownerGithubLogin();
  const pulls = await github.pullsUpdatedSince(since);
  const week = pulls
    .flatMap((pr) =>
      pr.labeled
        .filter((e) => e.label === APPROVAL_LABEL && e.actor === owner)
        .map((e, i) => ({ pr, at: e.createdAt, first: i === 0, hours: (e.createdAt.getTime() - pr.createdAt.getTime()) / HOUR_MS })),
    )
    .filter((l) => l.at >= since);
  const capped = pulls.length >= PULL_SEARCH_LIMIT ? `only the first ${PULL_SEARCH_LIMIT} updated PRs read` : undefined;
  const bound = (v: MeasureValue) => (capped ? asLowerBound(v, capped) : v);
  const prList = (rows: typeof week) => uniqueByNumber(rows.map((l) => l.pr)).map((pr) => `#${pr.number}`).join(", ");

  const relabels = week.filter((l) => !l.first);
  const agentFirsts = week.filter((l) => l.first && OWNER_LABELLED_BRANCH_PREFIXES.some((p) => l.pr.headRef.startsWith(p)));
  const latency = median(agentFirsts.map((l) => l.hours));
  const relabelDisplay = relabels.length ? `${relabels.length} (${prList(relabels)})` : "0";
  const noLabel = (what: string) => na(capped ? `${what}; ${capped}` : what);
  return {
    o11_owner_approvals_week: bound({ value: week.length, ...(week.length ? { note: `on ${prList(week)}` } : {}) }),
    o11_owner_relabels_week: week.length
      ? bound({ value: relabels.length, display: relabelDisplay })
      : noLabel(`the owner added no ${APPROVAL_LABEL} label in 7 days`),
    o11_agent_pr_latency_h:
      latency === null
        ? noLabel(`no ${OWNER_LABELLED_BRANCH_PREFIXES.join(", ")} PR got its first ${APPROVAL_LABEL} in 7 days`)
        : {
            value: Math.round(latency),
            display: `${Math.round(latency)} h (n=${agentFirsts.length})`,
            note: agentFirsts.map((l) => `#${l.pr.number} ${Math.round(l.hours)} h`).join(", "),
          },
  };
}

function uniqueByNumber<T extends { number: number }>(rows: T[]): T[] {
  return [...new Map(rows.map((r) => [r.number, r])).values()];
}

/**
 * The watchdog's `lane:ops` alarms (issues carrying its `<!-- ops:` marker): how many opened in 7
 * days (O11), and how many hours they were open inside the window (O5's guardrail). An alarm is
 * open from the issue's creation to its close, so the hours run from filing, at most an hour after
 * the automation went overdue.
 */
async function watchdogAlarms(github: OpsGithub, now: Date, since: Date): Promise<Values> {
  const [open, closed] = await Promise.all([
    github.listIssues({ labels: LANE_LABELS.ops, state: "open", limit: 100 }),
    github.listIssues({ labels: LANE_LABELS.ops, state: "closed", sort: "updated", since, limit: 100 }),
  ]);
  const alarms = uniqueByNumber(issuesOnly([...open, ...closed]).filter((i) => i.body.includes(OPS_MARKER_PREFIX)));
  const spans = alarms
    .map((i) => {
      const from = Math.max(i.createdAt.getTime(), since.getTime());
      const to = Math.min(i.closedAt?.getTime() ?? now.getTime(), now.getTime());
      return { number: i.number, hours: Math.max(0, to - from) / HOUR_MS };
    })
    .filter((s) => s.hours > 0)
    .sort((a, b) => b.hours - a.hours);
  const hours = Math.round(spans.reduce((sum, s) => sum + s.hours, 0));
  const spanList = spans.map((s) => `#${s.number} ${Math.round(s.hours)} h`).join(", ");
  const opened = alarms.filter((i) => i.createdAt >= since).sort((a, b) => a.number - b.number);
  return {
    o5_overdue_hours_week: {
      value: hours,
      note: spans.length ? `${spanList} (from each alarm's filing, up to an hour after it went overdue)` : "no watchdog alarm open in 7 days",
    },
    o11_ops_alarms_week: { value: opened.length, display: numberList(opened) },
  };
}

const AUTONOMY_IDS = {
  closes: ["o11_autonomous_closes_week", "o11_autonomous_close_share"],
  approvals: ["o11_owner_approvals_week", "o11_owner_relabels_week", "o11_agent_pr_latency_h"],
  alarms: ["o5_overdue_hours_week", "o11_ops_alarms_week"],
};

export async function autonomyMeasures(github: OpsGithub | null, now: Date): Promise<Values> {
  const ids = Object.values(AUTONOMY_IDS).flat();
  if (!github) return unavailable(ids, NO_GITHUB_CREDENTIAL);
  const since = new Date(now.getTime() - 7 * DAY_MS);
  const parts = await Promise.all([
    guarded(AUTONOMY_IDS.closes, () => autonomousCloses(github, since)),
    guarded(AUTONOMY_IDS.approvals, () => ownerApprovals(github, since)),
    guarded(AUTONOMY_IDS.alarms, () => watchdogAlarms(github, now, since)),
  ]);
  return Object.assign({}, ...parts);
}

// ── Public site (soft 404s) ─────────────────────────────────────────────────

/** One unknown id per route family; each should answer 404 to Googlebot, not 200 + noindex. */
export const SOFT_404_PROBES = [
  "/kennels/zz-scorecard-no-such-kennel",
  "/kennels/region/zz-scorecard-no-such-region",
  "/hareline/zz-scorecard-no-such-event",
];

export async function soft404Measure(fetchImpl: typeof fetch = fetch): Promise<Values> {
  return guarded(["o1_soft404_families"], async () => {
    const statuses = await Promise.all(
      SOFT_404_PROBES.map(async (path) => {
        const res = await fetchImpl(`${DEFAULT_SITE_URL}${path}`, {
          headers: { "User-Agent": GOOGLEBOT_UA },
          redirect: "manual",
          signal: AbortSignal.timeout(20_000),
        });
        await res.body?.cancel();
        return { path, status: res.status };
      }),
    );
    const soft = statuses.filter((s) => s.status === 200);
    return {
      o1_soft404_families: {
        value: soft.length,
        note: statuses.map((s) => `${s.path.split("/zz-")[0] || "/"} ${s.status}`).join(", "),
      },
    };
  });
}

// ── Google Search Console ───────────────────────────────────────────────────

const GSC_IDS = ["o1_sitemap_read", "o1_hubs_indexed", "o1_impressions_28d"];
const SITEMAP_FRESH_DAYS = 7;

/** Submitted and read by Google within {@link SITEMAP_FRESH_DAYS}, with no errors. */
function readCleanly(s: SitemapStatus | undefined, now: Date): s is SitemapStatus & { lastDownloaded: Date } {
  return !!s?.lastDownloaded && now.getTime() - s.lastDownloaded.getTime() <= SITEMAP_FRESH_DAYS * DAY_MS && s.errors === 0;
}

function sitemapState(s: SitemapStatus): string {
  const read = s.lastDownloaded ? `read ${isoDay(s.lastDownloaded)}` : "never read";
  return `${read}, ${s.errors} errors, ${s.warnings} warnings${s.isPending ? ", pending" : ""}`;
}

/**
 * O1 "Google reads the sitemap": the `/sitemap.xml` index read cleanly within 7 days, or else every
 * section sitemap it lists, submitted as its own entry, read cleanly. Search Console can leave the
 * index entry at "Couldn't fetch" for weeks while it reads the same files submitted one by one
 * (Dec 2026: the index stuck since 27 Nov; the four sections read within seconds of being submitted).
 */
export function sitemapReadValue(sitemaps: SitemapStatus[], now: Date): MeasureValue {
  const find = (path: string) => sitemaps.find((s) => s.path.endsWith(path));
  const index = find("/sitemap.xml");
  const sections = SITEMAP_SECTIONS.map((section) => ({ section, status: find(sitemapSectionPath(section)) }));
  if (!index && sections.every((s) => !s.status)) return { value: 0, display: "no sitemap submitted" };

  if (readCleanly(index, now)) {
    return { value: 1, display: `yes: ${sitemapState(index)}`, note: `${index.path}; ${index.submitted} URLs submitted` };
  }
  const indexState = index ? `index ${sitemapState(index)}` : "index not submitted";
  const unread = sections.filter((s) => !readCleanly(s.status, now)).map((s) => s.section);
  if (unread.length > 0) {
    return { value: 0, display: `no: ${indexState}; sections not read cleanly: ${unread.join(", ")}` };
  }
  const read = sections.map((s) => s.status).filter((s) => readCleanly(s, now));
  const oldest = new Date(Math.min(...read.map((s) => s.lastDownloaded.getTime())));
  const warnings = read.reduce((n, s) => n + s.warnings, 0);
  return {
    value: 1,
    display: `yes: all ${read.length} section sitemaps read since ${isoDay(oldest)}, 0 errors, ${warnings} warnings; ${indexState}`,
    note: `${read.reduce((n, s) => n + s.submitted, 0)} URLs submitted`,
  };
}

/** The GSC client, or why there is none (no key yet, or a key that can't be used). */
export interface GscSetup {
  client: Gsc | null;
  error?: string;
}

export async function gscMeasures({ client: gsc, error }: GscSetup, now: Date, fetchImpl?: typeof fetch): Promise<Values> {
  if (!gsc) return unavailable(GSC_IDS, error ? `GSC key unusable: ${error}` : `no ${GSC_KEY_ENV} (owner action A7)`);
  const [sitemap, impressions, coverage] = await Promise.all([
    guarded(["o1_sitemap_read"], async () => ({ o1_sitemap_read: sitemapReadValue(await gsc.listSitemaps(), now) })),
    guarded(["o1_impressions_28d"], async () => {
      const t = await gsc.searchTotals(isoDay(new Date(now.getTime() - 28 * DAY_MS)), isoDay(new Date(now.getTime() - DAY_MS)));
      return { o1_impressions_28d: { value: t.impressions, note: `${t.clicks} clicks` } };
    }),
    guarded(["o1_hubs_indexed"], async () => {
      const c = await inspectHubCoverage(gsc, now, { fetchImpl });
      const states = Object.entries(c.byState)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([state, n]) => `${state} ${n}`)
        .join("; ");
      return {
        o1_hubs_indexed: {
          value: c.indexed,
          display: `${c.indexed} of ${c.hubUrls}`,
          note: coverageNote(c, states),
          ...(c.inspected < c.hubUrls ? { partial: true } : {}),
        },
      };
    }),
  ]);
  return { ...sitemap, ...impressions, ...coverage };
}

// ── Sentry ──────────────────────────────────────────────────────────────────

function coverageNote(c: HubCoverage, states: string): string {
  const parts = [`${c.inspected} inspected`];
  if (c.slice) parts.push(`slice ${c.slice.start}–${c.slice.end}`);
  if (c.failed) parts.push(`${c.failed} failed`);
  if (c.skipped) parts.push(`${c.skipped} not reached (time budget)`);
  return `${parts.join(", ")}; ${states}`;
}

export const SENTRY_TOKEN_ENV = "SENTRY_READ_TOKEN";
const SENTRY_IDS = ["o10_sentry_n1_week", "o10_sentry_other_week"];

/** Event counts over 7 days from Sentry's Discover API. Needs a token with `event:read`. */
export async function sentryMeasures(fetchImpl: typeof fetch = fetch): Promise<Values> {
  const token = process.env[SENTRY_TOKEN_ENV]?.trim();
  const org = process.env.SENTRY_ORG?.trim();
  if (!token || !org) return unavailable(SENTRY_IDS, `no ${SENTRY_TOKEN_ENV} or SENTRY_ORG (owner action A8)`);
  const base = (process.env.SENTRY_API_URL?.trim() || "https://sentry.io").replace(/\/$/, "");
  const count = async (dataset: string, query: string): Promise<number> => {
    const params = new URLSearchParams({ field: "count()", query, statsPeriod: "7d", dataset });
    const res = await fetchImpl(`${base}/api/0/organizations/${encodeURIComponent(org)}/events/?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Sentry ${dataset}: HTTP ${res.status}`);
    const body = (await res.json()) as { data?: Array<Record<string, unknown>> };
    return num(body.data?.[0]?.["count()"]);
  };
  const [n1, other] = await Promise.all([
    guarded(["o10_sentry_n1_week"], async () => ({
      o10_sentry_n1_week: { value: await count("issuePlatform", `issue:${SENTRY_N1_ISSUE}`) },
    })),
    guarded(["o10_sentry_other_week"], async () => ({
      o10_sentry_other_week: { value: await count("errors", "event.type:error") },
    })),
  ]);
  return { ...n1, ...other };
}

// ── Not yet measurable on the server ────────────────────────────────────────

export { errText };

/** A measure the server has no source for: the digest or the checkpoint review fills it in, never a stand-in. */
const byReview = (how: string): MeasureValue => na(`filled in by the digest or checkpoint review: ${how}`);

export const MANUAL_MEASURES: Values = {
  o11_productive_runs: byReview(
    "the digest's productive-runs line (a stalled run leaves no server trace; scheduled-task run history on the Mac)",
  ),
  o11_owner_touches_avoidable: byReview("sort the week's owner-approved labels (the approvals row) into keep and avoidable"),
  r1_upcoming_fault_fixed_median_h: byReview(
    "of the week's defects closed as completed, those about a wrong date, time or place on an upcoming run, or a missing one: median hours from filed to closed",
  ),
  r3_failing_7d_no_issue: byReview("enabled FAILING sources whose last success is over 7 days old and that no open issue names"),
  r6_outreach_visits_week: byReview("PostHog visits with the outreach kit's UTM tags (docs/growth/outreach-kit.md), internal traffic left out"),
  o2_human_visitors_week: na("needs WS8's bot filter, the internal_user filter and a PostHog personal API key (A8)"),
  o3_reopened_share: na("needs per-issue timeline reads; the review counts reopened closes"),
  // A per-trace span count, which the server's Discover reads don't give.
  o10_scrape_db_queries_median: byReview(
    "Sentry span.op:db spans per /api/cron/scrape/[sourceId] transaction over 7 days, median, corrected for the 10% trace sampling (whole traces are sampled, so the per-trace median stands as read; only totals scale ×10)",
  ),
};

// ── Dated checks ────────────────────────────────────────────────────────────

/** Precision (HIT / (HIT + MISS)) of matured snapshots, by confidence tier. */
async function precisionByTier(where: { horizonBucket: number; snapshotAfter?: Date }) {
  const rows = await prisma.$queryRaw<Array<{ confidence: string; hit: bigint; miss: bigint }>>`
    SELECT confidence::text AS confidence,
           count(*) FILTER (WHERE outcome = 'HIT') AS hit,
           count(*) FILTER (WHERE outcome = 'MISS') AS miss
    FROM "PredictionSnapshot"
    WHERE "horizonBucket" = ${where.horizonBucket}
      AND "snapshotAt" >= ${where.snapshotAfter ?? new Date(0)}
      AND outcome IN ('HIT', 'MISS')
    GROUP BY confidence`;
  return Object.fromEntries(
    rows.map((r) => {
      const n = num(r.hit) + num(r.miss);
      return [r.confidence, { n, precision: n ? num(r.hit) / n : null }];
    }),
  ) as Record<string, { n: number; precision: number | null }>;
}

const pct = (p: number | null) => (p === null ? "—" : `${(p * 100).toFixed(1)}%`);

/** "not enough data" while a band has fewer than {@link MIN_MATURED_PER_BAND} HIT + MISS rows. */
function tooFew(n: number, detail: string): CheckOutcome | null {
  return n < MIN_MATURED_PER_BAND
    ? { status: "not enough data", detail: `${detail}; ${n} matured HIT + MISS, ${MIN_MATURED_PER_BAND} needed to judge` }
    : null;
}

const bandTotal = (tiers: Record<string, { n: number }>) => Object.values(tiers).reduce((s, t) => s + t.n, 0);

export async function horizon180Check(): Promise<CheckOutcome> {
  const tiers = await precisionByTier({ horizonBucket: 180 });
  const n = bandTotal(tiers);
  const parts = Object.entries(tiers).map(([tier, t]) => `${tier} ${pct(t.precision)} (n=${t.n})`);
  const detail = `matured 180-day snapshots: ${parts.join(", ") || "none yet"}`;
  return tooFew(n, detail) ?? { status: "passed", detail: `${n} ${detail}` };
}

export async function postGateCohortCheck(): Promise<CheckOutcome> {
  const tiers = await precisionByTier({ horizonBucket: 30, snapshotAfter: new Date(PREDICTION_GATE_MERGED_AT) });
  const high = tiers.HIGH;
  const medium = tiers.MEDIUM;
  const detail = `30-day snapshots since the gate (${PREDICTION_GATE_MERGED_AT.slice(0, 10)}): HIGH ${pct(high?.precision ?? null)} (n=${high?.n ?? 0}), MEDIUM ${pct(medium?.precision ?? null)} (n=${medium?.n ?? 0})`;
  const short = tooFew(bandTotal(tiers), detail);
  if (short) return short;
  if (high?.precision == null || medium?.precision == null) {
    return { status: "not enough data", detail: `${detail}; one tier has no matured rows to compare` };
  }
  return { status: high.precision > medium.precision ? "passed" : "failed", detail };
}
