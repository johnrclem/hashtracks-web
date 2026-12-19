/**
 * Sync GitHub issues labelled `audit` or any `lane:*` into the AuditIssue mirror +
 * AuditIssueEvent log.
 *
 * Strategy: full-pull every run (not incremental). GitHub's `labels` filter is an
 * AND, so the corpus is one listing per label (`audit` and each lane), merged by
 * issue number. That's about ten pages at ~1000 audit issues, and lets every sync
 * re-evaluate stream, kennel and lane labels from current state. Avoids the `since=`
 * trap where a manual relabel never gets observed because the issue's `updated_at`
 * didn't change.
 *
 * An issue with a lane label but no `audit` (an incident from the Alerts page, a
 * watchdog `lane:ops` issue, rule drift) mirrors as stream UNKNOWN with
 * `hasAuditLabel: false`, so the per-stream audit stats can leave it out.
 *
 * On every issue we diff the freshly-resolved values against the prior snapshot
 * row (looked up by githubNumber) and emit AuditIssueEvent rows for each
 * transition: OPENED, CLOSED, REOPENED, RELABELED. The append-only log is the
 * source of truth for trend math; the snapshot row only answers "what's open
 * right now" for stat cards.
 *
 * Limitations:
 *   - REOPENED events use `now()` as occurredAt because the basic Issues API
 *     does not expose a reopen timestamp. The Issues Timeline API would, but
 *     it doubles request count for marginal benefit. Daily-resolution trends
 *     are fine.
 *   - When the sync first observes an issue that was opened-then-closed
 *     entirely between syncs, both events are emitted (OPENED dated to
 *     github.created_at, CLOSED dated to github.closed_at). Trend rollups
 *     count both correctly.
 */

import { prisma } from "@/lib/db";
import { AuditStream, AuditIssueEventType } from "@/generated/prisma/client";
import {
  AUDIT_LABEL,
  LANE_LABELS,
  type Lane,
  parseLaneLabel,
  parseStreamLabel,
  parseKennelLabel,
} from "@/lib/audit-labels";
import { NO_GITHUB_CREDENTIAL, serverGithubToken } from "@/lib/github-app";
import { getValidatedRepo } from "@/lib/github-repo";
import { buildCanonicalBlock } from "@/lib/audit-canonical";

const FETCH_TIMEOUT_MS = 15_000;
const PAGE_SIZE = 100;
// Safety cap: 6000 issues. The audit listing passed 2000 on 2026-12-17 (about 18 new a day) and
// every sync failed until this was raised from 20 (#3819). A full sync of ~2000 took ~30 s.
const MAX_PAGES = 60;

// The sync upserts the *entire* audit corpus in one advisory-locked
// transaction (the lock is xact-scoped, so the work can't be split). At
// ~950+ issues that's well past Prisma's 5 s interactive-transaction
// default — and a catch-up run after an outage (e.g. a rotated
// GITHUB_TOKEN draining a multi-hundred-issue backlog) is heavier still.
// Without generous headroom the *first* sync after any gap times out with
// P2028 and the mirror stays frozen (#1958). Bounded by MAX_PAGES*PAGE_SIZE
// (6000 issues) and well under Vercel's 300 s function limit.
const SYNC_TX_TIMEOUT_MS = 120_000;
const SYNC_TX_MAX_WAIT_MS = 15_000;

/** Shape of a GitHub issue from the REST API (only the fields we use). */
export interface GitHubIssue {
  number: number;
  title: string;
  /** Issue body — markdown. Parsed for the `<!-- audit-canonical: {...} -->`
   *  block (see `src/lib/audit-canonical.ts`) so the sync can
   *  populate `AuditIssue.fingerprint` without re-deriving the hash. */
  body: string | null;
  html_url: string;
  state: "open" | "closed";
  // GitHub's `state_reason` field — `"completed"` when an issue is
  // closed normally, `"not_planned"` when the operator picked the
  // "Close as not planned" option, `"reopened"` after a reopen,
  // `null` for issues that have never been closed. Populated since
  // 2022; null on legacy mirror rows until the next sync re-upserts
  // them via the `state=all` query.
  state_reason: "completed" | "not_planned" | "reopened" | null;
  created_at: string;
  closed_at: string | null;
  labels: Array<{ name: string } | string>;
  pull_request?: unknown;
}

export interface SyncResult {
  scanned: number;
  opened: number;
  closed: number;
  reopened: number;
  relabeled: number;
  delisted: number;
  errors: string[];
}

/** Normalize the labels array — GH returns either strings or `{name}` objects. */
export function extractLabelNames(labels: GitHubIssue["labels"]): string[] {
  return labels.map((l) => (typeof l === "string" ? l : l.name));
}

export interface StreamResolution {
  stream: AuditStream;
  /** True when the label set carried more than one stream sub-label. */
  conflict: boolean;
}

/**
 * Resolve an issue's stream from its label set. Exactly one stream sub-label
 * → that stream. Zero sub-labels → UNKNOWN. **More than one** sub-label →
 * UNKNOWN + `conflict: true` so the caller can surface the misconfiguration
 * in sync logs instead of silently bucketing the issue based on GitHub's
 * (undefined) label order.
 */
export function resolveStream(labelNames: readonly string[]): StreamResolution {
  const matches: AuditStream[] = [];
  for (const name of labelNames) {
    const key = parseStreamLabel(name);
    if (key) matches.push(AuditStream[key]);
  }
  if (matches.length === 0) return { stream: AuditStream.UNKNOWN, conflict: false };
  if (matches.length === 1) return { stream: matches[0], conflict: false };
  return { stream: AuditStream.UNKNOWN, conflict: true };
}

export interface LaneResolution {
  lane: Lane | null;
  /** True when the label set carried more than one lane label. */
  conflict: boolean;
}

/**
 * Resolve an issue's lane from its `lane:*` labels, the way `resolveStream` does
 * streams: one lane label → that lane, none → null, more than one → null with
 * `conflict: true` so the caller keeps the prior lane and reports it.
 */
export function resolveLane(labelNames: readonly string[]): LaneResolution {
  const lanes = new Set<Lane>();
  for (const name of labelNames) {
    const lane = parseLaneLabel(name);
    if (lane) lanes.add(lane);
  }
  if (lanes.size > 1) return { lane: null, conflict: true };
  const [lane = null] = lanes;
  return { lane, conflict: false };
}

/**
 * Resolve an issue's kennelCode from its `kennel:<code>` label. Returns null
 * when no label is present OR when the label's code does not correspond to a
 * real kennel. The caller passes in a set of known codes from a single
 * Kennel.findMany() round trip; unknown codes return null rather than being
 * blindly written to `AuditIssue.kennelCode` (which is a FK — blind writes
 * fail with a constraint violation and drop the issue from the mirror).
 */
/**
 * Extract the rule slug from a cron-filed audit issue title.
 *
 * Cron titles follow the format produced by `formatGroupIssueTitle`:
 *   `[Audit] {kennelShortName} — {categoryLabel} [{ruleSlug}] (N events) — yyyy-mm-dd`
 *
 * The regex anchors to the `(N events)` suffix that immediately
 * follows the slug bracket — operators editing the title for triage
 * (e.g. prepending `[triage]` or `[REVIEWED]`) can't fool the match
 * because their tags don't sit before an event-count parenthetical
 * (Gemini + Qodo PR #1172 review feedback). Non-stateful regex —
 * no shared `lastIndex` state to reset.
 *
 * Returns null when no slug-shaped bracket immediately precedes the
 * `(N events)` marker — chrome-filed titles are free-form prose and
 * won't match.
 */
const RULE_SLUG_IN_TITLE_RE = /\[([a-z][a-z0-9-]*)\]\s*\(\d+\s+events?\)/;
export function extractRuleSlugFromAutomatedTitle(title: string): string | null {
  return title.match(RULE_SLUG_IN_TITLE_RE)?.[1] ?? null;
}

/**
 * Extract the rule slug from a chrome-stream filed audit issue title.
 *
 * Chrome filings produced by `/api/audit/file-finding` (and the
 * deep-dive / hareline prompts that ship in 5c-C) follow the format
 * `Finding: <KENNEL_SHORTNAME> <rule-slug>` — the slug is a stable
 * `[a-z][a-z0-9-]*` token immediately following the kennel name.
 * We use a permissive scan that tolerates extra prose between
 * "Finding:" and the slug, but anchors on the recognizable
 * slug-shape token so noisy operator-edited titles can still match.
 *
 * Returns null when no slug-shaped token follows the `Finding:`
 * marker. Used by the bridging tier alongside
 * `extractRuleSlugFromAutomatedTitle` so legacy chrome rows can be
 * bridged into the new fingerprint-based dedup just like cron rows.
 */
const RULE_SLUG_IN_CHROME_TITLE_RE = /^Finding:\s+\S.*?\s([a-z][a-z0-9-]*)$/;
export function extractRuleSlugFromChromeTitle(title: string): string | null {
  return title.match(RULE_SLUG_IN_CHROME_TITLE_RE)?.[1] ?? null;
}

/**
 * Re-derive `AuditIssue.fingerprint` from labels + title — the only
 * inputs the sync can trust. Codex review on PR #1171b flagged that
 * reading the operator-editable body block as authoritative was a
 * dedup-poisoning vector: a forged block could inject an arbitrary
 * fingerprint and absorb future findings under the wrong row.
 *
 * Authoritative path is currently AUTOMATED-stream only — those titles
 * carry a structured rule slug. Chrome-stream issues won't ship with a
 * sync-derivable identity until bundle 5b's file-finding endpoint
 * lands; until then the sync leaves their fingerprint untouched and
 * lets the endpoint write directly at filing time.
 *
 * The canonical block in the body is still emitted by the cron path
 * (and will be by 5b's endpoint) for human / debugger inspection, but
 * the sync deliberately ignores it here.
 */
export function computeFingerprintFromIdentity(
  stream: AuditStream,
  kennelCode: string | null,
  title: string,
): string | null {
  if (stream !== AuditStream.AUTOMATED) return null;
  if (!kennelCode) return null;
  const ruleSlug = extractRuleSlugFromAutomatedTitle(title);
  if (!ruleSlug) return null;
  const block = buildCanonicalBlock({ stream, kennelCode, ruleSlug });
  return block?.fingerprint ?? null;
}

export function resolveKennel(
  labelNames: readonly string[],
  knownKennelCodes: ReadonlySet<string>,
): string | null {
  for (const name of labelNames) {
    const code = parseKennelLabel(name);
    if (code && knownKennelCodes.has(code)) return code;
  }
  return null;
}

/** The labels whose issues the mirror holds: `audit` and every lane. */
const MIRRORED_LABELS: readonly string[] = [AUDIT_LABEL, ...Object.values(LANE_LABELS)];

/**
 * Paginate the GitHub Issues API for issues with `label`, in any state.
 * Filters out pull requests (the issues endpoint returns both).
 */
async function fetchIssuesWithLabel(token: string, label: string): Promise<GitHubIssue[]> {
  const repo = getValidatedRepo();
  const issues: GitHubIssue[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `https://api.github.com/repos/${repo}/issues?labels=${encodeURIComponent(label)}&state=all&per_page=${PAGE_SIZE}&page=${page}`;
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`GitHub API ${res.status} on page ${page}: ${await res.text()}`);
    }
    const batch = (await res.json()) as GitHubIssue[];
    // Skip pull requests — the /issues endpoint returns both.
    issues.push(...batch.filter((i) => !i.pull_request));
    if (batch.length < PAGE_SIZE) return issues;
  }
  // A truncated listing would delist every row past the cap, so fail the sync instead.
  throw new Error(`More than ${MAX_PAGES * PAGE_SIZE} issues labelled ${label}; raise MAX_PAGES`);
}

/** Every `audit`-labelled issue in any state. */
export function fetchAllAuditIssues(token: string): Promise<GitHubIssue[]> {
  return fetchIssuesWithLabel(token, AUDIT_LABEL);
}

/**
 * Every issue labelled `audit` or any lane, in any state, each once. A failed
 * listing throws, so the sync never delists rows it simply failed to read.
 */
export async function fetchMirroredIssues(token: string): Promise<GitHubIssue[]> {
  const listings = await Promise.all(MIRRORED_LABELS.map((label) => fetchIssuesWithLabel(token, label)));
  return [...new Map(listings.flat().map((issue) => [issue.number, issue])).values()];
}

/**
 * Diff a freshly-fetched GitHub issue against its prior snapshot row and
 * return the events that should be appended. Pure function — no DB I/O.
 *
 * @param prior - the prior AuditIssue snapshot (or null for new issues)
 * @param current - resolved current state (stream, state, closedAt)
 * @param now - reference clock for REOPENED/RELABELED events. Defaults to now.
 */
/**
 * Build the optional escalation-reset patch when an issue transitions
 * closed → open. The recurrence streak the meta-issue tracked is over;
 * a fresh streak should accumulate independently. Sync-side rather than
 * filer-side because the open→closed→open transition isn't visible to
 * the filer (which only sees current open rows).
 *
 * Also resets `recurrenceCount` to 0: the counter is a "since-current-
 * open" streak, not a lifetime total. Without this, a base that hit
 * 8+ recurrences before close would re-escalate on its very first
 * new recurrence post-reopen (count would jump to 9, > threshold)
 * instead of accumulating a fresh streak of 5 (Codex 5c-B pass-1
 * medium finding).
 *
 * Pure function — extracted from the upsert-data builder so it's
 * directly testable without standing up the full sync transaction.
 */
export function escalationResetForEvents(
  newEvents: readonly { type: AuditIssueEventType }[],
):
  | { escalatedAt: null; escalatedToIssueNumber: null; recurrenceCount: 0 }
  | Record<string, never> {
  const reopened = newEvents.some(
    (e) => e.type === AuditIssueEventType.REOPENED,
  );
  return reopened
    ? { escalatedAt: null, escalatedToIssueNumber: null, recurrenceCount: 0 }
    : {};
}

export function diffIssue(
  prior: { stream: AuditStream; state: string; githubClosedAt: Date | null } | null,
  current: {
    stream: AuditStream;
    state: "open" | "closed";
    githubCreatedAt: Date;
    githubClosedAt: Date | null;
  },
  now: Date = new Date(),
): Array<Omit<EventToAppend, "issueId">> {
  const events: Array<Omit<EventToAppend, "issueId">> = [];

  // First time we've seen this issue: emit OPENED at github.created_at.
  // If it's also already closed, emit CLOSED at github.closed_at.
  if (!prior) {
    events.push({
      type: AuditIssueEventType.OPENED,
      stream: current.stream,
      occurredAt: current.githubCreatedAt,
      fromStream: null,
    });
    if (current.state === "closed" && current.githubClosedAt) {
      events.push({
        type: AuditIssueEventType.CLOSED,
        stream: current.stream,
        occurredAt: current.githubClosedAt,
        fromStream: null,
      });
    }
    return events;
  }

  // State transitions
  if (prior.state === "open" && current.state === "closed") {
    events.push({
      type: AuditIssueEventType.CLOSED,
      stream: current.stream,
      // Trust github.closed_at when present; fallback to now.
      occurredAt: current.githubClosedAt ?? now,
      fromStream: null,
    });
  } else if (prior.state === "closed" && current.state === "open") {
    events.push({
      type: AuditIssueEventType.REOPENED,
      stream: current.stream,
      // GitHub Issues API doesn't expose a reopen timestamp without the
      // Timeline API. `now()` is a coarse approximation; daily-resolution
      // trends are unaffected.
      occurredAt: now,
      fromStream: null,
    });
  }

  // Stream transition (manual relabel by an operator). Emit even if state
  // also changed — the dashboard wants both signals.
  if (prior.stream !== current.stream) {
    events.push({
      type: AuditIssueEventType.RELABELED,
      stream: current.stream,
      occurredAt: now,
      fromStream: prior.stream,
    });
  }

  return events;
}

interface EventToAppend {
  issueId: string;
  type: AuditIssueEventType;
  stream: AuditStream;
  occurredAt: Date;
  fromStream: AuditStream | null;
}

/**
 * Postgres advisory lock key for the audit sync. Two concurrent syncs would
 * race the read-diff-write cycle and double-count events. The lock is held
 * for the duration of the transaction; pg_try_advisory_xact_lock returns
 * immediately if held, so a retry/cron-overlap exits cleanly instead of
 * waiting (and thus hitting the function timeout).
 */
const SYNC_LOCK_KEY = 0x4155_4954; // "AUIT" — arbitrary 32-bit constant

/**
 * Run a full sync against the mirrored corpus (`audit` and `lane:*`). Updates the
 * AuditIssue snapshot table and appends AuditIssueEvent rows for every
 * transition observed since the previous sync. Wrapped in a transaction
 * with a Postgres advisory lock so concurrent runs are serialized — two
 * overlapping invocations cannot both observe the same pre-transition
 * state and double-emit lifecycle events.
 *
 * Stale-row reconciliation: any AuditIssue row whose githubNumber is NOT
 * in the freshly-fetched corpus (e.g. an operator removed the `audit`
 * and lane labels, or the issue was deleted) is dropped from the snapshot
 * so the dashboard stops counting it. The event log keeps its prior
 * OPENED/CLOSED history — only the current-state mirror is removed.
 */
export async function syncAuditIssues(): Promise<SyncResult> {
  const token = await serverGithubToken();
  if (!token) {
    throw new Error(NO_GITHUB_CREDENTIAL);
  }

  // Fetch outside the transaction — network I/O shouldn't hold a DB lock.
  const issues = await fetchMirroredIssues(token);
  const result: SyncResult = {
    scanned: issues.length,
    opened: 0,
    closed: 0,
    reopened: 0,
    relabeled: 0,
    delisted: 0,
    errors: [],
  };

  await prisma.$transaction(async (tx) => {
    // Try to acquire the advisory lock; bail if another sync is in flight.
    const lockRows = await tx.$queryRaw<Array<{ pg_try_advisory_xact_lock: boolean }>>`
      SELECT pg_try_advisory_xact_lock(${SYNC_LOCK_KEY}) AS pg_try_advisory_xact_lock
    `;
    if (!lockRows[0]?.pg_try_advisory_xact_lock) {
      throw new Error("Another audit-issue sync is already in progress");
    }

    // Look up every prior snapshot for the issue numbers in the current fetch
    // AND every existing snapshot row, so we can reconcile rows that fell out
    // of the audit corpus. One round trip per side keeps the per-row diff
    // hot-loop allocation-free.
    const githubNumbers = issues.map((i) => i.number);
    const priors = await tx.auditIssue.findMany({
      where: { githubNumber: { in: githubNumbers } },
    });
    const priorByNumber = new Map(priors.map((p) => [p.githubNumber, p]));

    // Known-kennel set for the kennel-label resolver. Loaded once so the
    // per-issue loop can reject unknown codes in O(1) and never write a
    // broken FK into AuditIssue.kennelCode. See codex review on the label-
    // sync plan for the underlying failure mode.
    const kennelRows = await tx.kennel.findMany({ select: { kennelCode: true } });
    const knownKennelCodes = new Set(kennelRows.map((k) => k.kennelCode));

    const allMirrored = await tx.auditIssue.findMany({
      select: { id: true, githubNumber: true, delistedAt: true },
    });
    const fetchedNumbers = new Set(githubNumbers);
    const staleIds = allMirrored
      .filter((m) => !fetchedNumbers.has(m.githubNumber) && m.delistedAt === null)
      .map((m) => m.id);

    const now = new Date();
    const eventsToAppend: EventToAppend[] = [];

    for (const issue of issues) {
      try {
        const labelNames = extractLabelNames(issue.labels);
        const hasAuditLabel = labelNames.includes(AUDIT_LABEL);
        // A stream label left on an issue that lost `audit` doesn't make it an audit issue.
        const streamResolution = hasAuditLabel
          ? resolveStream(labelNames)
          : { stream: AuditStream.UNKNOWN, conflict: false };
        const laneResolution = resolveLane(labelNames);
        const kennelCode = resolveKennel(labelNames, knownKennelCodes);
        const githubCreatedAt = new Date(issue.created_at);
        const githubClosedAt = issue.closed_at ? new Date(issue.closed_at) : null;

        const prior = priorByNumber.get(issue.number) ?? null;

        // Multi-stream conflict: preserve the prior stream in the snapshot
        // (never overwrite known-good attribution with UNKNOWN) and skip
        // RELABELED emission so the event log isn't polluted with synthetic
        // transitions. The issue still surfaces as an error in the cron
        // summary so operators know manual repair is needed.
        let stream: AuditStream;
        if (streamResolution.conflict) {
          stream = prior?.stream ?? AuditStream.UNKNOWN;
          result.errors.push(
            `#${issue.number}: multi-stream label conflict — preserving prior stream=${stream}`,
          );
        } else {
          stream = streamResolution.stream;
        }

        // Same rule for two lane labels: keep the prior lane and report it.
        const lane = laneResolution.conflict ? (prior?.lane ?? null) : laneResolution.lane;
        if (laneResolution.conflict) {
          result.errors.push(`#${issue.number}: more than one lane label — preserving prior lane=${lane ?? "none"}`);
        }

        const newEvents = diffIssue(
          prior
            ? {
                stream: prior.stream,
                state: prior.state,
                githubClosedAt: prior.githubClosedAt,
              }
            : null,
          { stream, state: issue.state, githubCreatedAt, githubClosedAt },
          now,
        );

        // Upsert the snapshot. We need the row id to attach events; doing the
        // upsert first lets us batch the events afterwards. `delistedAt` is
        // cleared on every update so a re-listed issue (operator re-added
        // the `audit` label) automatically comes back into the dashboard.
        // Compute the fingerprint from labels + title — used only on
        // insert. Codex pass-2 review on PR #1172 flagged that
        // re-deriving on every sync would let a registry version/
        // semanticHash roll retroactively rewrite every historical
        // AUTOMATED issue's fingerprint, collapsing the version
        // boundary the registry was supposed to enforce.
        //
        // Insert-only write: once a row's fingerprint is set, we never
        // overwrite it. Registry rolls produce new fingerprints for
        // future findings only. Identity drift (operator edits a
        // kennel label or rule-slug bracket on an existing row)
        // doesn't propagate either — admin can clear the column
        // manually if a misclassification needs to be re-derived.
        const insertFingerprint = computeFingerprintFromIdentity(
          stream,
          kennelCode,
          issue.title,
        );

        const escalationReset = escalationResetForEvents(newEvents);

        const upserted = await tx.auditIssue.upsert({
          where: { githubNumber: issue.number },
          create: {
            githubNumber: issue.number,
            stream,
            state: issue.state,
            title: issue.title,
            htmlUrl: issue.html_url,
            kennelCode: kennelCode ?? undefined,
            githubCreatedAt,
            githubClosedAt: githubClosedAt ?? undefined,
            closeReason: issue.state_reason ?? undefined,
            fingerprint: insertFingerprint ?? undefined,
            lane,
            hasAuditLabel,
          },
          update: {
            stream,
            state: issue.state,
            title: issue.title,
            htmlUrl: issue.html_url,
            kennelCode: kennelCode ?? null,
            githubClosedAt: githubClosedAt ?? null,
            closeReason: issue.state_reason ?? null,
            // Intentionally NOT updating `fingerprint` here. See
            // comment above on insert-only semantics.
            lane,
            hasAuditLabel,
            delistedAt: null,
            ...escalationReset,
          },
        });

        for (const ev of newEvents) {
          eventsToAppend.push({ ...ev, issueId: upserted.id });
          if (ev.type === AuditIssueEventType.OPENED) result.opened++;
          if (ev.type === AuditIssueEventType.CLOSED) result.closed++;
          if (ev.type === AuditIssueEventType.REOPENED) result.reopened++;
          if (ev.type === AuditIssueEventType.RELABELED) result.relabeled++;
        }
      } catch (err) {
        result.errors.push(`#${issue.number}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (eventsToAppend.length > 0) {
      await tx.auditIssueEvent.createMany({
        data: eventsToAppend.map((e) => ({
          issueId: e.issueId,
          type: e.type,
          stream: e.stream,
          occurredAt: e.occurredAt,
          fromStream: e.fromStream ?? null,
        })),
      });
    }

    // Soft-delete reconciliation. Rows that fell out of the audit corpus
    // get `delistedAt` set but the snapshot + AuditIssueEvent history are
    // preserved. The prior code hard-deleted the snapshot, which cascaded
    // through the FK and permanently wiped historical trend data every
    // time an operator temporarily relabeled an issue. Dashboard queries
    // filter on `delistedAt IS NULL` for current-state counts but the
    // event log stays untouched for trend math.
    if (staleIds.length > 0) {
      await tx.auditIssue.updateMany({
        where: { id: { in: staleIds } },
        data: { delistedAt: now },
      });
      result.delisted = staleIds.length;
    }
  }, { maxWait: SYNC_TX_MAX_WAIT_MS, timeout: SYNC_TX_TIMEOUT_MS });

  console.log(
    `[audit-sync] scanned=${result.scanned} opened=${result.opened} closed=${result.closed} reopened=${result.reopened} relabeled=${result.relabeled} delisted=${result.delisted} errors=${result.errors.length}`,
  );
  return result;
}
