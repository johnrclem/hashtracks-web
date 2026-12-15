/**
 * The write gate's decision (ops plan S4; docs/ops/system.md#write-gate). Pure: the workflow's
 * runner (`write-gate-run.ts`) reads the PR from GitHub and passes it in. Both live under
 * `scripts/ci/**`, which G15 protects, and `pull_request_target` always runs main's copy, so a PR
 * can't change what judges it.
 *
 * A PR passes in one of four ways:
 *   1. a valid owner approval (A2–A4, `src/lib/backfill/approval-stamp.ts`);
 *   2. owner-authored and low-risk: the owner opened it and pushed its head, from a branch outside
 *      the agent prefixes, with no migration change and no workflow change;
 *   3. bot-authored and data-only: every path in the onboarding data allow-list;
 *   4. a small adapter fix: the audit fixer's own PR that changes one website's adapter and that
 *      adapter's test, and nothing else (owner decision F1, 15 Dec 2026).
 * A workflow change passes only the first way.
 */
import { ADAPTER_FIX_LABEL, AUDIT_FIX_BRANCH_PREFIX, NEEDS_HUMAN_LABEL } from "@/lib/agent-pr-labels";
import { MIGRATION_DIR_PREFIX } from "@/lib/migration-sql/paths";

/** The commit status the gate sets on the PR head, and the ruleset requires. */
export const GATE_CONTEXT = "write-gate";
/**
 * Who moved the head: set by the workflow's `record-pusher` job on every opened, synchronize and
 * reopened event, as "<login> (<type>)". The agent App can't write statuses.
 */
export const PUSHER_CONTEXT = "write-gate/pusher";

/** Parses a pusher status description; null when it isn't one. */
export function parsePusher(description: string | null | undefined): { login: string; type: string } | null {
  const match = /^(\S+) \((\w+)\)$/.exec(description ?? "");
  return match ? { login: match[1], type: match[2] } : null;
}
/** The agent App's bot account (`<app slug>[bot]`). The workflow may override it (`AGENT_BOT_LOGIN`). */
export const DEFAULT_AGENT_BOT_LOGIN = "hashtracks-agent[bot]";

/**
 * Branch prefixes the scheduled tasks push under (docs/ops/system.md#branch-prefixes; a test
 * keeps them equal). A branch under one of these is an agent's, whoever pushed it.
 */
export const AGENT_BRANCH_PREFIXES = ["audit-fix/", "onboarding/", "onboard/", "deep-dive/", "hareline-audit/", "ops-digest/"] as const;

/** Files the onboarding research task may change without the owner (the bot's data-only path). */
const ONBOARDING_DATA_DIR = "docs/kennel-onboarding/";
const ONBOARDING_DATA_FILES = new Set(["run-log.md", "target-queue.md", "source-platform-notes.md"].map((f) => ONBOARDING_DATA_DIR + f));

export type WriteClass = "write:docs" | "write:code" | "write:migration" | "write:insert-auto" | typeof ADAPTER_FIX_LABEL;
export const WRITE_CLASSES: readonly WriteClass[] = ["write:docs", "write:code", "write:migration", "write:insert-auto", ADAPTER_FIX_LABEL];

export interface ChangedFile {
  filename: string;
  /** GitHub's file status: added, modified, removed, renamed, copied, changed, unchanged. */
  status: string;
  previous_filename?: string;
}

/** Every path a change touches: a rename touches its old path too. */
function paths(files: readonly ChangedFile[]): string[] {
  return files.flatMap((f) => (f.previous_filename ? [f.filename, f.previous_filename] : [f.filename]));
}

/** In the onboarding data allow-list. Never a manual (`*-prompt.md`), whatever folder it is in. */
export function isOnboardingData(path: string): boolean {
  if (path.endsWith("-prompt.md")) return false;
  return path.startsWith(`${ONBOARDING_DATA_DIR}handoffs/`) || ONBOARDING_DATA_FILES.has(path);
}

const SITE_ADAPTER_DIR = "src/adapters/html-scraper/";
const SITE_ADAPTER_RE = /^src\/adapters\/html-scraper\/([a-z0-9-]+)\.ts$/;

/**
 * Files in the site adapters' folder that more than one website depends on: imported by another
 * module, or routed sources on several hosts. A change to one can break kennels its PR never
 * mentions, so it needs the owner's label, like the platform adapters outside the folder (Google
 * Calendar, Sheets, iCal, …). write-gate.test.ts works the list out from the code and the seeded
 * sources, and fails when this one is out of date.
 */
export const SHARED_SITE_ADAPTERS: ReadonlySet<string> = new Set([
  "atlanta-hash-board",
  "berlin-h3-detail-enrichment",
  "bucharest-hash",
  "chicago-shared",
  "examples",
  "generic",
  "generic-types",
  "gohash",
  "hashnyc",
  "legacy-frontpage-utils",
  "sfh3-detail-enrichment",
  "sh3-pii",
  "sporty-co-nz",
  "squarespace-events",
  "tribe-events-adapter",
  "wix-table-master",
]);

/**
 * Exactly one existing site adapter and its own test: `x.ts` modified, `x.test.ts` modified or added.
 */
export function isOneSiteAdapterFix(files: readonly ChangedFile[]): boolean {
  if (files.length !== 2) return false;
  const name = files.map((f) => SITE_ADAPTER_RE.exec(f.filename)?.[1]).find((n) => n !== undefined);
  if (name === undefined || SHARED_SITE_ADAPTERS.has(name)) return false;
  const statusOf = (filename: string) => files.find((f) => f.filename === filename)?.status;
  const testStatus = statusOf(`${SITE_ADAPTER_DIR}${name}.test.ts`);
  return statusOf(`${SITE_ADAPTER_DIR}${name}.ts`) === "modified" && (testStatus === "modified" || testStatus === "added");
}

/** Workflow definitions, and the local actions they can run. */
function isWorkflowPath(path: string): boolean {
  return path.startsWith(".github/workflows/") || path.startsWith(".github/actions/");
}

function isAgentBranch(ref: string): boolean {
  return AGENT_BRANCH_PREFIXES.some((prefix) => ref.startsWith(prefix));
}

/**
 * The PR's write class. `write:insert-auto` (an onboarding migration that only inserts new rows)
 * needs the auto-tier checks of ops plan S5; until they exist every migration is `write:migration`.
 */
export function classify(files: readonly ChangedFile[]): WriteClass {
  const all = paths(files);
  if (all.some((p) => p.startsWith(MIGRATION_DIR_PREFIX))) return "write:migration";
  if (all.length > 0 && all.every((p) => p.endsWith(".md") && !isAgentInstruction(p))) return "write:docs";
  return "write:code";
}

/** Markdown that steers agents (their manuals, settings and rules) behaves like code, not docs. */
function isAgentInstruction(path: string): boolean {
  return path.endsWith("-prompt.md") || path === "CLAUDE.md" || path.endsWith("/CLAUDE.md") || path.startsWith(".claude/");
}

/** The A2–A4 result for the PR's current head. */
export type ApprovalResult =
  | { kind: "approved"; stampedSha: string }
  /** No label, no stamp yet, or GitHub couldn't be read: may pass later. */
  | { kind: "waiting"; reason: string }
  /** The approval can't pass for this head (a non-owner label, a push after the stamp). */
  | { kind: "refused"; reason: string };

/** Waits before each re-read when a run can't yet see the stamp it just wrote. */
export const OWN_STAMP_REREAD_DELAYS_MS: readonly number[] = [2_000, 4_000, 8_000];

/**
 * A3's two answers (`findStamp` in `approval-stamp.ts`) that only mean GitHub isn't showing the
 * newest stamp yet. write-gate.test.ts checks they still match that module's wording.
 */
export const STAMP_NOT_VISIBLE_PREFIXES = ["A3: no stamp yet", "A3: waiting"] as const;

export function isStampNotVisibleReason(reason: string): boolean {
  return STAMP_NOT_VISIBLE_PREFIXES.some((prefix) => reason.startsWith(prefix));
}

function stampNotVisibleYet(result: ApprovalResult): boolean {
  return result.kind === "waiting" && isStampNotVisibleReason(result.reason);
}

/**
 * GitHub's status list can lag a status written a moment earlier, so the run that stamps can read
 * "A3: no stamp yet" about its own stamp. No later event re-evaluates the PR, so it would stay
 * pending until the owner re-added the label (#3397, 9 Dec 2026). A run that stamped therefore
 * re-reads a few times before reporting. Each pass is a fresh A2–A4 read; the stamp is never assumed.
 */
export async function approvalAfterOwnStamp(
  read: () => Promise<ApprovalResult>,
  stamped: boolean,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  delays: readonly number[] = OWN_STAMP_REREAD_DELAYS_MS,
): Promise<ApprovalResult> {
  const result = await read();
  const [next, ...rest] = delays;
  if (!stamped || next === undefined || !stampNotVisibleYet(result)) return result;
  await wait(next);
  return approvalAfterOwnStamp(read, stamped, wait, rest);
}

export interface GateInput {
  author: { login: string; type: string };
  /** Who pushed the current head ({@link PUSHER_CONTEXT}), or null when it wasn't recorded. */
  headPusher: { login: string; type: string } | null;
  headRef: string;
  /** The PR's labels. `needs-human` sends a small adapter fix back to the owner. */
  labels: readonly string[];
  /** The head is in this repository, not a fork. */
  sameRepo: boolean;
  files: readonly ChangedFile[];
  approval: ApprovalResult;
  ownerLogin: string;
  agentBotLogin: string;
}

type GatePath = "approval" | "owner-authored" | "agent-data-only" | "adapter-fix" | null;

export interface GateVerdict {
  state: "success" | "pending" | "failure";
  /** At most 140 characters: GitHub's limit for a status description. */
  description: string;
  path: GatePath;
  writeClass: WriteClass;
}

const verdict = (state: GateVerdict["state"], description: string, path: GatePath, writeClass: WriteClass): GateVerdict => ({
  state,
  description: description.length > 140 ? `${description.slice(0, 139)}…` : description,
  path,
  writeClass,
});

export function evaluateGate(input: GateInput): GateVerdict {
  const { author, files, approval } = input;
  const all = paths(files);
  if (!input.sameRepo) return verdict("failure", "A pull request from a fork never passes the gate.", null, classify(files));

  const isOwner = (who: { login: string; type: string } | null) => who?.login === input.ownerLogin && who.type === "User";
  const isAgent = (who: { login: string; type: string } | null) => who?.login === input.agentBotLogin && who.type === "Bot";
  // The fixer opened it, and nobody but the fixer or the owner pushed its head.
  const adapterFix =
    isAgent(author) &&
    (isAgent(input.headPusher) || isOwner(input.headPusher)) &&
    input.headRef.startsWith(AUDIT_FIX_BRANCH_PREFIX) &&
    !input.labels.includes(NEEDS_HUMAN_LABEL) &&
    isOneSiteAdapterFix(files);
  const writeClass = adapterFix ? ADAPTER_FIX_LABEL : classify(files);

  if (approval.kind === "approved") {
    return verdict("success", `Approved by the owner at ${approval.stampedSha.slice(0, 7)}.`, "approval", writeClass);
  }

  const touchesWorkflows = all.some(isWorkflowPath);
  // The owner opened it AND pushed its head: a bot push onto an owner's branch needs the label.
  const ownerAuthored = isOwner(author) && isOwner(input.headPusher);
  if (ownerAuthored && !touchesWorkflows && writeClass !== "write:migration" && !isAgentBranch(input.headRef)) {
    return verdict("success", "Owner-authored, no migration or workflow change.", "owner-authored", writeClass);
  }
  // Unlike the owner path, this one needs no branch or pusher check: nothing in the allow-list
  // runs, so the bot's authorship and the file list are enough.
  if (isAgent(author) && all.length > 0 && all.every(isOnboardingData)) {
    return verdict("success", "Agent data-only change (onboarding handoffs and logs).", "agent-data-only", writeClass);
  }
  if (adapterFix) return verdict("success", "Audit fixer's small fix: one site's adapter and its test.", "adapter-fix", writeClass);

  const why = approval.kind === "refused" ? `Approval refused: ${approval.reason}` : `Needs the owner's approval: ${approval.reason}`;
  // A workflow change without approval is refused outright, not left waiting.
  if (touchesWorkflows || approval.kind === "refused") return verdict("failure", touchesWorkflows ? `Changes .github workflows. ${why}` : why, null, writeClass);
  return verdict("pending", why, null, writeClass);
}
