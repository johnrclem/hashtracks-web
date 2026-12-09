/**
 * The weekly scorecard run (`/api/cron/weekly-scorecard`, Mondays 08:30 UTC, after the 08:00
 * prediction ledger scores the snapshots the dated checks read): compute every measure, judge it
 * against the round's targets, file one `lane:decision` checkpoint issue and email the owner the
 * same summary.
 *
 * Retry-safe: the issue is deduped by a body marker for the run's checkpoint and UTC date, and the
 * email by a Resend idempotency key built from the same marker.
 */
import { LANE_LABELS } from "@/lib/audit-labels";
import { prisma } from "@/lib/db";
import { getValidatedRepo, HASHTRACKS_REPO } from "@/lib/github-repo";
import { gscFromEnv } from "@/lib/gsc/client";
import { emailOwner, type NotifyResult } from "@/lib/notify";
import { opsGithubFromEnv, type OpsGithub } from "@/lib/ops-github";

import { CHECKPOINTS, DATED_CHECKS, type AutomatedCheckId, type CheckpointId, type Values } from "./config";
import { checkpointFor, evaluate, misses, renderMarkdown, renderText, scorecardTitle, type CheckOutcome, type DatedCheckResult, type Scorecard } from "./evaluate";
import {
  autonomyMeasures,
  coverageMeasures,
  darkKennelMeasures,
  errText,
  githubMeasures,
  gscMeasures,
  type GscSetup,
  horizon180Check,
  MANUAL_MEASURES,
  postGateCohortCheck,
  sentryMeasures,
  soft404Measure,
  sqlMeasures,
} from "./measures";

export const SCORECARD_AUTOMATION = "cron:weekly-scorecard";
const MARKER_PREFIX = "<!-- scorecard:";
/** A previous run counts as "last week" only if it ran at least this long ago (skips same-week previews). */
const PREVIOUS_MIN_AGE_MS = 5 * 86_400_000;

export function scorecardMarker(card: Pick<Scorecard, "checkpoint" | "generatedAt">): string {
  return `${MARKER_PREFIX}${card.checkpoint ?? "weekly"}:${card.generatedAt.slice(0, 10)} -->`;
}

/** What the run row stores in `AutomationRun.metrics`; the ops digest reads it back. */
export interface StoredScorecard {
  checkpoint: string | null;
  preview: boolean;
  generatedAt: string;
  issueNumber: number | null;
  emailed: boolean;
  missed: number;
  /** Per measure: value, what the table showed, and its status. */
  values: Record<string, { v: number | null; shown: string; status: string; target: string }>;
  datedChecks: DatedCheckResult[];
}

export function toStored(card: Scorecard, issueNumber: number | null, emailed: boolean): StoredScorecard {
  return {
    checkpoint: card.checkpoint,
    preview: card.preview,
    generatedAt: card.generatedAt,
    issueNumber,
    emailed,
    missed: misses(card).length,
    values: Object.fromEntries(
      card.rows.map((r) => [r.id, { v: r.value, shown: r.shown, status: r.status, target: r.target }]),
    ),
    datedChecks: card.datedChecks,
  };
}

/** The newest finished scorecard run, any status: a FAILED run (issue or email not delivered) still stored its table. */
export async function latestScorecardRun(): Promise<{
  ranAt: string;
  status: string;
  summary: string | null;
  scorecard: StoredScorecard | null;
} | null> {
  const run = await prisma.automationRun.findFirst({
    where: { automation: SCORECARD_AUTOMATION, status: { not: "RUNNING" } },
    orderBy: { startedAt: "desc" },
    select: { startedAt: true, status: true, summary: true, metrics: true },
  });
  if (!run) return null;
  return { ranAt: run.startedAt.toISOString(), status: run.status, summary: run.summary, scorecard: asStored(run.metrics) };
}

function asStored(metrics: unknown): StoredScorecard | null {
  return metrics && typeof metrics === "object" && "values" in metrics ? (metrics as StoredScorecard) : null;
}

/** Last week's values from the newest successful run at least five days old; null if none or unreadable. */
async function loadPrevious(now: Date): Promise<Values | null> {
  try {
    const row = await prisma.automationRun.findFirst({
      where: { automation: SCORECARD_AUTOMATION, status: "SUCCESS", startedAt: { lte: new Date(now.getTime() - PREVIOUS_MIN_AGE_MS) } },
      orderBy: { startedAt: "desc" },
      select: { metrics: true },
    });
    const stored = asStored(row?.metrics)?.values;
    return stored ? Object.fromEntries(Object.entries(stored).map(([id, s]) => [id, { value: s.v }])) : null;
  } catch (err) {
    // Last week's values only feed the relative targets; without them those show "unjudged".
    console.error("[weekly-scorecard] couldn't read last week's run:", err);
    return null;
  }
}

/** The cron that scores the prediction snapshots the prediction checks read (Mondays 08:00 UTC). */
const LEDGER_AUTOMATION = "cron:prediction-ledger";

/**
 * Null once the prediction ledger has a successful run this week (since Monday 00:00 UTC of `now`);
 * otherwise why the prediction checks can't be judged. Without it they would read last week's
 * scoring and pass or fail it with confidence.
 */
async function ledgerNotScored(now: Date): Promise<string | null> {
  const daysSinceMonday = (now.getUTCDay() + 6) % 7;
  const weekStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - daysSinceMonday));
  const last = await prisma.automationRun.findFirst({
    where: { automation: LEDGER_AUTOMATION, status: "SUCCESS" },
    orderBy: { startedAt: "desc" },
    select: { startedAt: true },
  });
  if (last && last.startedAt >= weekStart) return null;
  const when = last ? last.startedAt.toISOString().slice(0, 16).replace("T", " ") + " UTC" : "never";
  return `the prediction ledger hasn't scored this week's snapshots (last successful run: ${when})`;
}

interface CheckContext {
  values: Promise<Values>;
  /** {@link ledgerNotScored}, read once per run and only if a prediction check is due. */
  ledger: () => Promise<string | null>;
}

/** A prediction check that reports "not available" until this week's ledger run has scored. */
function afterLedgerScored(check: () => Promise<CheckOutcome>): (ctx: CheckContext) => Promise<CheckOutcome> {
  return async ({ ledger }) => {
    const missing = await ledger();
    return missing ? { status: "not available", detail: missing } : check();
  };
}

/** The automated dated checks; a `DATED_CHECKS` id without an entry here fails to compile. */
const DATED_CHECK_RUNNERS: Record<AutomatedCheckId, (ctx: CheckContext) => Promise<CheckOutcome>> = {
  cp1_sitemap_read: async ({ values }) => {
    const v = (await values).o1_sitemap_read;
    const detail = v?.display ?? v?.note ?? "not available";
    if (v?.value == null) return { status: "not available", detail };
    return { status: v.value === 1 ? "passed" : "failed", detail };
  },
  cp2_horizon_180: afterLedgerScored(horizon180Check),
  cp3_cohorts: afterLedgerScored(postGateCohortCheck),
};

/**
 * This checkpoint's dated checks, plus every earlier checkpoint's automated ones run again: a check
 * that had too little data on its own day (or failed) shows where it stands now.
 */
async function runDatedChecks(
  checkpoint: CheckpointId | null,
  values: Promise<Values>,
  now: Date,
): Promise<DatedCheckResult[]> {
  if (!checkpoint) return [];
  let ledgerRead: Promise<string | null> | undefined;
  const ledger = () => {
    if (!ledgerRead) ledgerRead = ledgerNotScored(now);
    return ledgerRead;
  };
  const ctx: CheckContext = { values, ledger };
  const at = CHECKPOINTS.findIndex((c) => c.id === checkpoint);
  const earlier = new Set<string>(CHECKPOINTS.slice(0, at).map((c) => c.id));
  const due = DATED_CHECKS.filter((c) => c.checkpoint === checkpoint || (earlier.has(c.checkpoint) && !("manual" in c)));
  return Promise.all(
    due.map(async (c): Promise<DatedCheckResult> => {
      const title = c.checkpoint === checkpoint ? c.title : `${c.title} — ${c.checkpoint} check, run again`;
      if ("manual" in c) return { id: c.id, title, status: "manual", detail: `Manual: ${c.manual}` };
      try {
        return { id: c.id, title, ...(await DATED_CHECK_RUNNERS[c.id](ctx)) };
      } catch (err) {
        return { id: c.id, title, status: "not available", detail: `check failed: ${errText(err)}` };
      }
    }),
  );
}

export async function buildScorecard(
  now: Date,
  deps: { github: OpsGithub | null; gsc: GscSetup; fetchImpl?: typeof fetch },
): Promise<Scorecard> {
  const { checkpoint, preview } = checkpointFor(now);
  const cp = checkpoint?.id ?? null;
  const github = deps.github && sharePullReads(deps.github);
  const values = Promise.all([
    sqlMeasures(process.env.OWNER_EMAIL),
    darkKennelMeasures(),
    githubMeasures(github, now),
    autonomyMeasures(github, now),
    coverageMeasures(github, now),
    soft404Measure(deps.fetchImpl),
    gscMeasures(deps.gsc, now, deps.fetchImpl),
    sentryMeasures(deps.fetchImpl),
  ]).then((parts): Values => Object.assign({}, MANUAL_MEASURES, ...parts));
  // Last week's values and the SQL-only dated checks don't wait for the (slow) measures.
  const [measured, previous, datedChecks] = await Promise.all([values, loadPrevious(now), runDatedChecks(cp, values, now)]);
  return { generatedAt: now.toISOString(), checkpoint: cp, preview, rows: evaluate(measured, cp, previous), datedChecks };
}

/** The client with `pullsUpdatedSince` read once per window: O9 and O11 read the same 7 days. */
function sharePullReads(github: OpsGithub): OpsGithub {
  const reads = new Map<number, ReturnType<OpsGithub["pullsUpdatedSince"]>>();
  return {
    ...github,
    pullsUpdatedSince: (since) => {
      let read = reads.get(since.getTime());
      if (!read) {
        read = github.pullsUpdatedSince(since);
        reads.set(since.getTime(), read);
      }
      return read;
    },
  };
}

/**
 * File the checkpoint issue unless this run's marker is already on one. Never throws: a GitHub
 * failure comes back as the reason, and the run still stores its scorecard and sends the email.
 */
export async function fileCheckpointIssue(
  github: OpsGithub | null,
  card: Scorecard,
): Promise<{ number: number | null; reason: string }> {
  if (!github) return { number: null, reason: "no GitHub credential" };
  try {
    const marker = scorecardMarker(card);
    // The marker is date-scoped, so only issues touched since that UTC day can carry it.
    const since = new Date(`${card.generatedAt.slice(0, 10)}T00:00:00Z`);
    const recent = await github.listIssues({ labels: LANE_LABELS.decision, state: "all", sort: "created", since, limit: 50 });
    const existing = recent.find((i) => !i.pull && i.body.includes(marker));
    if (existing) return { number: existing.number, reason: "already filed" };
    const number = await github.createIssue({
      title: scorecardTitle(card),
      body: `${marker}\n${renderMarkdown(card)}`,
      labels: [LANE_LABELS.decision],
    });
    return { number, reason: "filed" };
  } catch (err) {
    return { number: null, reason: `github: ${errText(err)}` };
  }
}

export interface ScorecardRunResult {
  card: Scorecard;
  issue: { number: number | null; reason: string };
  email: NotifyResult;
  stored: StoredScorecard;
}

export async function runWeeklyScorecard(
  now: Date = new Date(),
  deps: { github?: OpsGithub | null; gsc?: GscSetup; fetchImpl?: typeof fetch; email?: typeof emailOwner } = {},
): Promise<ScorecardRunResult> {
  const github = deps.github === undefined ? safe(opsGithubFromEnv).client : deps.github;
  const gsc = deps.gsc ?? safe(() => gscFromEnv(deps.fetchImpl));
  const card = await buildScorecard(now, { github, gsc, fetchImpl: deps.fetchImpl });
  const issue = await fileCheckpointIssue(github, card);
  const issueUrl = issue.number ? `https://github.com/${repoName()}/issues/${issue.number}` : null;
  const email = await (deps.email ?? emailOwner)({
    subject: scorecardTitle(card),
    text: renderText(card, issueUrl),
    idempotencyKey: `weekly-scorecard/${card.checkpoint ?? "weekly"}/${card.generatedAt.slice(0, 10)}`,
  });
  return { card, issue, email, stored: toStored(card, issue.number, email.sent) };
}

/** Build a client without letting a bad env (malformed key or repo) fail the run. */
function safe<T>(build: () => T | null): { client: T | null; error?: string } {
  try {
    return { client: build() };
  } catch (err) {
    console.error("[weekly-scorecard] client setup failed:", err);
    return { client: null, error: errText(err) };
  }
}

function repoName(): string {
  try {
    return getValidatedRepo();
  } catch {
    return HASHTRACKS_REPO;
  }
}
