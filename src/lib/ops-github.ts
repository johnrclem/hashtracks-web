/**
 * GitHub reads and writes for the ops watchdog and the ops digest.
 *
 * The watchdog reads pull requests, issues and comments to judge the desktop tasks by what they
 * left on GitHub, and files, comments on and closes its own `lane:ops` issues. The digest lists
 * the pull requests waiting on the owner and the merged history backfills still to apply.
 *
 * Auth is the server GitHub App (`src/lib/github-app.ts`), with a fresh installation token per call
 * from its cache. Every call fails loudly with
 * {@link GithubUnavailableError}: callers treat that as "couldn't check", never as "nothing there".
 * Every issue and comment it posts passes through `scrubSecrets` first: the repo is public.
 */
import { ADAPTER_FIX_LABEL, AUDIT_FIX_BRANCH_PREFIX } from "@/lib/agent-pr-labels";
import { scrubSecrets } from "@/lib/audit-redact";
import { hasServerGithubCredential, requireServerGithubToken } from "@/lib/github-app";
import { getValidatedRepo, GITHUB_API_ORIGIN, githubHeaders } from "@/lib/github-repo";

const TIMEOUT_MS = 15_000;
const PER_PAGE = 100;
/** Check-run conclusions that count as a failed check. */
const FAILED_CONCLUSIONS = new Set(["failure", "timed_out", "cancelled", "action_required", "startup_failure"]);

export class GithubUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GithubUnavailableError";
  }
}

export interface GhIssue {
  number: number;
  title: string;
  body: string;
  labels: string[];
  createdAt: Date;
  closedAt: Date | null;
  /** "completed", "not_planned", "reopened" or null (open, or closed before GitHub recorded reasons). */
  stateReason: string | null;
  /** Set for pull requests (the issues API lists both). */
  pull: { mergedAt: Date | null; draft: boolean } | null;
}

export interface GhPull {
  number: number;
  title: string;
  url: string;
  draft: boolean;
  labels: string[];
  createdAt: Date;
  headSha: string;
  headRef: string;
  author: string;
  /** Opened by a GitHub App or other bot account. */
  authorIsBot: boolean;
}

export interface GhComment {
  issueNumber: number;
  createdAt: Date;
  body: string;
  /** Posted by a GitHub App or other bot account. */
  byBot: boolean;
}

/** How an issue was last closed (scorecard O11). */
export interface GhCloser {
  number: number;
  /** Who closed it, REST-style (a bot ends in "[bot]"); null for a deleted account. */
  actor: string | null;
  /** The pull request whose merge closed it ("Closes #N"), if one did. */
  pull: { number: number; headRef: string; merged: boolean } | null;
}

/** A pull request with every time a label was added to it, oldest first (scorecard O11). */
export interface GhPullLabelHistory {
  number: number;
  headRef: string;
  createdAt: Date;
  labeled: Array<{ label: string; actor: string | null; createdAt: Date }>;
}

export interface IssueQuery {
  /** Comma-separated; GitHub ANDs them. */
  labels: string;
  state: "open" | "closed" | "all";
  sort?: "created" | "updated";
  /** Only issues updated at or after this time. */
  since?: Date;
  /** Results to read, newest first by `sort`; at most 100 per page. */
  limit?: number;
}

export interface OpsGithub {
  listIssues(query: IssueQuery): Promise<GhIssue[]>;
  /** One issue as it is now; a listing can lag behind a label or a new issue. */
  getIssue(issueNumber: number): Promise<GhIssue>;
  listOpenPulls(): Promise<GhPull[]>;
  /** Comments on issues and pull requests created or edited at or after `since`, newest first. */
  listIssueComments(since: Date): Promise<GhComment[]>;
  createIssue(input: { title: string; body: string; labels: string[] }): Promise<number>;
  comment(issueNumber: number, body: string): Promise<void>;
  /** Adds labels to an issue, keeping the ones it has. */
  addLabels(issueNumber: number, labels: string[]): Promise<void>;
  close(issueNumber: number): Promise<void>;
  /** The state of one commit-status context on `sha` ("success", "pending", …), or null if never set. */
  commitStatus(sha: string, context: string): Promise<string | null>;
  /**
   * The check runs and commit statuses on `sha` that failed or are still pending, by name. Needs the
   * App's Checks and Commit statuses read permissions; without them it throws.
   */
  headChecks(sha: string): Promise<{ failing: string[]; pending: string[] }>;
  /** Rules GitHub enforces on `branch` (rulesets in "active" mode; evaluate-mode rules are not listed). */
  branchRuleCount(branch: string): Promise<number>;
  /** Who closed each issue, and the PR whose merge closed it (GraphQL; issues only, not PRs). */
  issueClosers(numbers: number[]): Promise<GhCloser[]>;
  /** Pull requests updated at or after `since`, with their label history (at most {@link PULL_SEARCH_LIMIT}). */
  pullsUpdatedSince(since: Date): Promise<GhPullLabelHistory[]>;
}

/** The pull requests `pullsUpdatedSince` reads at most (GitHub search pages of 100). */
export const PULL_SEARCH_LIMIT = 300;
/** Issues per `issueClosers` GraphQL request. */
const CLOSERS_PER_QUERY = 50;

const date = (v: unknown): Date | null => (typeof v === "string" ? new Date(v) : null);
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const labelNames = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.map((l) => (typeof l === "string" ? l : str((l as { name?: unknown } | null)?.name))).filter(Boolean)
    : [];

type Json = Record<string, unknown>;

function parseIssue(raw: Json): GhIssue {
  const pr = raw.pull_request as Json | undefined;
  return {
    number: Number(raw.number),
    title: str(raw.title),
    body: str(raw.body),
    labels: labelNames(raw.labels),
    createdAt: date(raw.created_at) ?? new Date(0),
    closedAt: date(raw.closed_at),
    stateReason: typeof raw.state_reason === "string" ? raw.state_reason : null,
    pull: pr ? { mergedAt: date(pr.merged_at), draft: raw.draft === true } : null,
  };
}

function parsePull(raw: Json): GhPull {
  return {
    number: Number(raw.number),
    title: str(raw.title),
    url: str(raw.html_url),
    draft: raw.draft === true,
    labels: labelNames(raw.labels),
    createdAt: date(raw.created_at) ?? new Date(0),
    headSha: str((raw.head as Json | undefined)?.sha),
    headRef: str((raw.head as Json | undefined)?.ref),
    author: str((raw.user as Json | undefined)?.login),
    authorIsBot: (raw.user as Json | undefined)?.type === "Bot",
  };
}

function parseComment(raw: Json): GhComment | null {
  // issue_url ends in /issues/<n> for comments on issues and pull requests alike.
  const match = /\/issues\/(\d+)$/.exec(str(raw.issue_url));
  if (!match) return null;
  return {
    issueNumber: Number(match[1]),
    createdAt: date(raw.created_at) ?? new Date(0),
    body: str(raw.body),
    byBot: (raw.user as Json | undefined)?.type === "Bot",
  };
}

/** A GraphQL actor's login as REST spells it: GraphQL drops a bot's "[bot]" suffix. */
function restLogin(actor: unknown): string | null {
  const a = actor as Json | null | undefined;
  const login = str(a?.login);
  if (!login) return null;
  return a?.__typename === "Bot" && !login.endsWith("[bot]") ? `${login}[bot]` : login;
}

const nodes = (connection: unknown): Json[] => {
  const list = (connection as Json | null | undefined)?.nodes;
  return Array.isArray(list) ? (list as Json[]).filter((n) => n && typeof n === "object") : [];
};

function parseCloser(number: number, issue: unknown): GhCloser {
  const closed = nodes((issue as Json | null)?.timelineItems).at(-1);
  const closer = closed?.closer as Json | null | undefined;
  const pull =
    closer?.__typename === "PullRequest"
      ? { number: Number(closer.number), headRef: str(closer.headRefName), merged: closer.merged === true }
      : null;
  return { number, actor: closed ? restLogin(closed.actor) : null, pull };
}

function parseLabelHistory(raw: Json): GhPullLabelHistory {
  return {
    number: Number(raw.number),
    headRef: str(raw.headRefName),
    createdAt: date(raw.createdAt) ?? new Date(0),
    labeled: nodes(raw.timelineItems)
      .map((e) => ({ label: str((e.label as Json | undefined)?.name), actor: restLogin(e.actor), createdAt: date(e.createdAt) ?? new Date(0) }))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
  };
}

/** A NOT_FOUND on one aliased issue (transferred or deleted); never one on the repository itself. */
function isMissingAliasedIssue(error: Json): boolean {
  const path = Array.isArray(error.path) ? error.path : [];
  return error.type === "NOT_FOUND" && path.length === 2 && path[0] === "repository" && /^i\d+$/.test(str(path[1]));
}

const CLOSED_EVENT_FIELDS = `timelineItems(itemTypes: [CLOSED_EVENT], last: 1) {
  nodes { ... on ClosedEvent { actor { __typename login } closer { __typename ... on PullRequest { number headRefName merged } } } }
}`;

const PULL_LABELS_QUERY = `query($q: String!, $after: String) {
  search(query: $q, type: ISSUE, first: 100, after: $after) {
    pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest { number headRefName createdAt
      timelineItems(itemTypes: [LABELED_EVENT], first: 100) {
        nodes { ... on LabeledEvent { createdAt actor { __typename login } label { name } } }
      } } }
  }
}`;

/** A fixed token, or a function that returns a current one (installation tokens expire hourly). */
export type GithubTokenSource = string | (() => Promise<string>);

export function createOpsGithub(auth: GithubTokenSource, fetchImpl: typeof fetch = fetch): OpsGithub {
  const repo = getValidatedRepo();

  async function send(url: URL, what: string, init: RequestInit): Promise<unknown> {
    let res: Response;
    try {
      const headers = githubHeaders(typeof auth === "string" ? auth : await auth());
      res = await fetchImpl(url, { ...init, headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      throw new GithubUnavailableError(`GitHub ${what} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!res.ok) throw new GithubUnavailableError(`GitHub ${what}: HTTP ${res.status}`);
    if (res.status === 204) return null;
    try {
      return await res.json();
    } catch (err) {
      throw new GithubUnavailableError(`GitHub ${what}: unreadable body: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function call(path: string, init: RequestInit = {}): Promise<unknown> {
    // The URL constructor anchors every request to api.github.com.
    return send(new URL(`/repos/${repo}${path}`, GITHUB_API_ORIGIN), `${init.method ?? "GET"} ${path}`, init);
  }

  /** One GraphQL query; any error in the response fails the whole call unless `ignore` accepts it. */
  async function graphql(query: string, variables: Json, ignore: (error: Json) => boolean = () => false): Promise<Json> {
    const body = (await send(new URL("/graphql", GITHUB_API_ORIGIN), "GraphQL", {
      method: "POST",
      body: JSON.stringify({ query, variables }),
    })) as Json | null;
    const errors = (Array.isArray(body?.errors) ? (body.errors as Json[]) : []).filter((e) => !ignore(e));
    if (errors.length) throw new GithubUnavailableError(`GitHub GraphQL: ${str(errors[0]?.message) || "error"}`);
    if (!body?.data || typeof body.data !== "object") throw new GithubUnavailableError("GitHub GraphQL: no data");
    return body.data as Json;
  }

  async function list(path: string, params: URLSearchParams, limit: number): Promise<Json[]> {
    const out: Json[] = [];
    params.set("per_page", String(Math.min(limit, PER_PAGE)));
    let page = 1;
    let more = true;
    while (more && out.length < limit) {
      params.set("page", String(page++));
      const rows = await call(`${path}?${params}`);
      if (!Array.isArray(rows)) throw new GithubUnavailableError(`GitHub GET ${path}: not a list`);
      out.push(...(rows as Json[]));
      more = rows.length === PER_PAGE;
    }
    return out.slice(0, limit);
  }

  /** The latest status per context on `sha` (the combined status; first page: up to 100 contexts). */
  async function statuses(sha: string): Promise<Json[]> {
    const combined = (await call(`/commits/${encodeURIComponent(sha)}/status?per_page=100`)) as Json | null;
    return Array.isArray(combined?.statuses) ? (combined.statuses as Json[]) : [];
  }

  return {
    async listIssues({ labels, state, sort = "created", since, limit = PER_PAGE }) {
      const params = new URLSearchParams({ labels, state, sort, direction: "desc" });
      if (since) params.set("since", since.toISOString());
      return (await list("/issues", params, limit)).map(parseIssue);
    },
    async getIssue(issueNumber) {
      return parseIssue((await call(`/issues/${issueNumber}`)) as Json);
    },
    async listOpenPulls() {
      const params = new URLSearchParams({ state: "open", sort: "created", direction: "asc" });
      return (await list("/pulls", params, 300)).map(parsePull);
    },
    async listIssueComments(since) {
      const params = new URLSearchParams({ since: since.toISOString(), sort: "created", direction: "desc" });
      return (await list("/issues/comments", params, 300))
        .map(parseComment)
        .filter((c): c is GhComment => c !== null);
    },
    async createIssue({ title, body, labels }) {
      const created = (await call("/issues", {
        method: "POST",
        body: JSON.stringify({ title: scrubSecrets(title).text, body: scrubSecrets(body).text, labels }),
      })) as Json;
      const number = Number(created?.number);
      if (!Number.isInteger(number)) throw new GithubUnavailableError("GitHub created an issue without a number");
      return number;
    },
    async comment(issueNumber, body) {
      await call(`/issues/${issueNumber}/comments`, { method: "POST", body: JSON.stringify({ body: scrubSecrets(body).text }) });
    },
    async addLabels(issueNumber, labels) {
      await call(`/issues/${issueNumber}/labels`, { method: "POST", body: JSON.stringify({ labels }) });
    },
    async close(issueNumber) {
      await call(`/issues/${issueNumber}`, {
        method: "PATCH",
        body: JSON.stringify({ state: "closed", state_reason: "completed" }),
      });
    },
    async commitStatus(sha, context) {
      const hit = (await statuses(sha)).find((st) => st.context === context);
      return hit ? str(hit.state) || null : null;
    },
    async headChecks(sha) {
      const [runs, latestStatuses] = await Promise.all([
        call(`/commits/${encodeURIComponent(sha)}/check-runs?per_page=100`) as Promise<Json | null>,
        statuses(sha),
      ]);
      const failing = new Set<string>();
      const pending = new Set<string>();
      for (const run of Array.isArray(runs?.check_runs) ? (runs.check_runs as Json[]) : []) {
        if (run.status !== "completed") pending.add(str(run.name));
        else if (FAILED_CONCLUSIONS.has(str(run.conclusion))) failing.add(str(run.name));
      }
      for (const st of latestStatuses) {
        if (st.state === "pending") pending.add(str(st.context));
        else if (st.state === "failure" || st.state === "error") failing.add(str(st.context));
      }
      const sorted = (names: Set<string>) => [...names].sort((a, b) => a.localeCompare(b));
      return { failing: sorted(failing), pending: sorted(pending) };
    },
    async branchRuleCount(branch) {
      const rules = await call(`/rules/branches/${encodeURIComponent(branch)}`);
      if (!Array.isArray(rules)) throw new GithubUnavailableError(`GitHub GET /rules/branches/${branch}: not a list`);
      return rules.length;
    },
    async issueClosers(numbers) {
      const [owner, name] = repo.split("/");
      const valid = numbers.filter((n) => Number.isInteger(n) && n > 0);
      const chunks = Array.from({ length: Math.ceil(valid.length / CLOSERS_PER_QUERY) }, (_, i) =>
        valid.slice(i * CLOSERS_PER_QUERY, (i + 1) * CLOSERS_PER_QUERY),
      );
      const results = await Promise.all(
        chunks.map(async (chunk) => {
          // Integers only, so the aliases and numbers can't inject anything into the query text.
          const fields = chunk.map((n) => `i${n}: issue(number: ${n}) { ${CLOSED_EVENT_FIELDS} }`).join("\n");
          const data = await graphql(`query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields} } }`, { owner, name }, isMissingAliasedIssue);
          const repository = data.repository as Json | null;
          return chunk.map((n) => parseCloser(n, repository?.[`i${n}`]));
        }),
      );
      return results.flat();
    },
    async pullsUpdatedSince(since) {
      // Newest first, so a capped read drops the oldest updates, not an arbitrary set.
      const q = `repo:${repo} is:pr updated:>=${since.toISOString().slice(0, 19)}Z sort:updated-desc`;
      const out: GhPullLabelHistory[] = [];
      let after: string | null = null;
      do {
        // Sequential by design: each page needs the previous page's cursor.
        const search = (await graphql(PULL_LABELS_QUERY, { q, after })).search as Json | null;
        out.push(...nodes(search).filter((n) => n.number != null).map(parseLabelHistory));
        const page = search?.pageInfo as Json | undefined;
        after = page?.hasNextPage === true ? str(page.endCursor) || null : null;
      } while (after && out.length < PULL_SEARCH_LIMIT);
      return out.slice(0, PULL_SEARCH_LIMIT);
    },
  };
}

/** The ops GitHub client, or null when the server has no GitHub credential configured. */
export function opsGithubFromEnv(): OpsGithub | null {
  return hasServerGithubCredential() ? createOpsGithub(requireServerGithubToken) : null;
}

/** The agent App's bot account as REST spells it; the write gate's default and env override. */
export function agentBotLogin(): string {
  return process.env.AGENT_BOT_LOGIN?.trim() || "hashtracks-agent[bot]";
}

/** Agent branches whose PRs carry the owner's `owner-approved` label (scorecard O11 latency). */
export const OWNER_LABELLED_BRANCH_PREFIXES = [AUDIT_FIX_BRANCH_PREFIX, "onboarding/", "onboard/"];
/** Branches the agents and interactive workstream sessions push from (write-gate's list plus `claude/`). */
const AGENT_BRANCH_PREFIXES = ["claude/", ...OWNER_LABELLED_BRANCH_PREFIXES, "deep-dive/", "hareline-audit/", "ops-digest/"];
const AGENT_LABELS = new Set(["audit-fix", "onboarding-impl"]);

/** An agent's or workstream session's PR, as opposed to one the owner wrote by hand (scorecard O4). */
export function isAgentOrWorkstreamPr(pr: GhPull): boolean {
  return (
    pr.authorIsBot ||
    AGENT_BRANCH_PREFIXES.some((p) => pr.headRef.startsWith(p)) ||
    pr.labels.some((l) => AGENT_LABELS.has(l))
  );
}

/** Pull requests among `rows` merged at or after `since`. */
export function mergedSince(rows: GhIssue[], since: Date): GhIssue[] {
  return rows.filter((i) => i.pull?.mergedAt && i.pull.mergedAt >= since);
}

/** "N (#a, #b)" for a list of issues or pull requests, "0" when empty. */
export function numberList(rows: Array<{ number: number }>): string {
  if (rows.length === 0) return "0";
  const numbers = rows.map((r) => "#" + r.number).join(", ");
  return `${rows.length} (${numbers})`;
}

/** The owner's approval on an agent PR (`audit-fix`, `onboarding-impl`); the agent then merges it. */
const OWNER_APPROVED_LABEL = "owner-approved";
/** Docs-only handoff PRs the research task merges itself. */
const SELF_MERGED_LABEL = "onboarding-handoff";
/** PRs an agent merges without the owner. */
const AGENT_MERGED_LABELS: readonly string[] = [SELF_MERGED_LABEL, ADAPTER_FIX_LABEL];

/**
 * An open pull request only the owner can move: not a draft, not yet approved, and not one an
 * agent merges itself. In this repo that covers agent PRs and every PR with a migration.
 */
export function isWaitingOnOwner(pr: GhPull): boolean {
  return !pr.draft && !pr.labels.includes(OWNER_APPROVED_LABEL) && !AGENT_MERGED_LABELS.some((label) => pr.labels.includes(label));
}

/** A PR whose history backfill the owner applies by hand after it merges (docs/ops/system.md). */
export const BACKFILL_PENDING_LABEL = "backfill-pending";
/** What the approval sitting swaps {@link BACKFILL_PENDING_LABEL} for once the backfill is applied in prod. */
export const BACKFILL_APPLIED_LABEL = "backfill-applied";
/** A merged {@link BACKFILL_PENDING_LABEL} PR still unapplied this long after its merge is late. */
export const BACKFILL_APPLY_MAX_HOURS = 7 * 24;

export interface MergedPull {
  number: number;
  title: string;
  mergedAt: Date;
}

const PENDING_BACKFILL_READ_LIMIT = 300;

/**
 * Merged pull requests still labelled {@link BACKFILL_PENDING_LABEL}, oldest merge first. Throws on
 * a full read: the newest come first, so the cut would drop the longest-waiting ones unseen.
 */
export async function mergedPendingBackfills(github: OpsGithub): Promise<MergedPull[]> {
  const limit = PENDING_BACKFILL_READ_LIMIT;
  const closed = await github.listIssues({ labels: BACKFILL_PENDING_LABEL, state: "closed", limit });
  if (closed.length >= limit) {
    throw new Error(`${limit}+ closed PRs carry ${BACKFILL_PENDING_LABEL}; the oldest may be cut off`);
  }
  return closed
    .flatMap((i) => (i.pull?.mergedAt ? [{ number: i.number, title: i.title, mergedAt: i.pull.mergedAt }] : []))
    .sort((a, b) => a.mergedAt.getTime() - b.mergedAt.getTime());
}

/** Whether `pr`'s backfill has waited longer than {@link BACKFILL_APPLY_MAX_HOURS} since its merge. */
export function isLateBackfill(pr: MergedPull, now: Date): boolean {
  return now.getTime() - pr.mergedAt.getTime() > BACKFILL_APPLY_MAX_HOURS * 3_600_000;
}
