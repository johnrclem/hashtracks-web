/**
 * Labels and the branch prefix the write gate (`scripts/ci/write-gate.ts`) and the app both read.
 * No imports here: the gate runs without a generated Prisma client, and a failed import in it would
 * block every pull request.
 */

/** The audit fixer's branch prefix. */
export const AUDIT_FIX_BRANCH_PREFIX = "audit-fix/";

/**
 * The gate's label on a fixer PR it passed without the owner: one website's adapter and its test.
 * The fixer merges it on a later run.
 */
export const ADAPTER_FIX_LABEL = "write:adapter-fix";

/** An agent may not finish this alone. On a fixer PR it turns off the gate's small-fix path. */
export const NEEDS_HUMAN_LABEL = "needs-human";
