import { databaseHost } from "../../src/lib/database-host.mjs";

/**
 * Which Prisma commands may run against which database. prisma.config.ts asks
 * on every Prisma command, `npx prisma` included; scripts/safe-prisma.mjs asks
 * first, about the .env.local URL that only it loads.
 */

const DESTRUCTIVE_COMMANDS = [
  ["migrate", "dev"],
  ["migrate", "reset"],
  ["db", "push"],
  // Runs arbitrary SQL via --file/--stdin against the datasource.
  ["db", "execute"],
  // Its tools run `migrate dev` and `migrate reset`.
  ["mcp"],
];
const DEPLOY = ["migrate", "deploy"];

// Hostnames that are unambiguously local/dev. Bare names like `postgres`/`db`
// are docker-compose service names — they only resolve inside a container
// network, so a remote host literally named `postgres` is not reachable from
// a normal dev shell. Anything not on this list is treated as potentially
// production and blocked (fail-closed).
const SAFE_LOCAL_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "::1",
  "0.0.0.0",
  "host.docker.internal",
  "postgres",
  "db",
]);

/**
 * Whether `migrate deploy` may reach a non-local database. Ask before loading
 * any .env file: only the shell may allow it, or a file would leave it on for
 * good. The Vercel build command sets it for its own deploy.
 */
export function isRemoteDeployAllowed() {
  return process.env.ALLOW_REMOTE_MIGRATE_DEPLOY === "1";
}

/**
 * Why Prisma must not run with these arguments, as text for the terminal, or
 * undefined when it may.
 *
 * @param {string[]} args
 * @param {{ url: string | undefined, remoteDeployAllowed: boolean }} target
 * @returns {string | undefined}
 */
export function prismaRefusal(args, { url, remoteDeployAllowed }) {
  // The words may stand anywhere: Prisma accepts flags before and between them,
  // and a flag's value ("--config x.ts migrate dev") looks like a command word.
  // A name that happens to match (`migrate resolve --applied dev`) is refused too.
  const inArgs = (/** @type {string[]} */ words) => words.every((word) => args.includes(word));
  const destructive = DESTRUCTIVE_COMMANDS.find(inArgs);
  const guarded = destructive ?? (inArgs(DEPLOY) ? DEPLOY : undefined);
  if (!guarded) return undefined;

  const refusal = (/** @type {string} */ reason, extra = "") =>
    "\x1b[31m❌ Refusing to run this Prisma command.\x1b[0m\n" +
    `   command: prisma ${guarded.join(" ")}\n` +
    `   reason:  ${reason}\n` +
    (extra ? `   ${extra}\n` : "") +
    "   Set DATABASE_URL to a known-local Postgres host before re-running.\n" +
    `   Allowed local hosts: ${[...SAFE_LOCAL_HOSTS].join(", ")}\n` +
    "   See .claude/rules/database.md.\n";

  if (!url) return refusal("DATABASE_URL is not set (cannot verify target is local)");
  if (args.some((arg) => /^--(url|config)(=|$)/.test(arg))) {
    return refusal(
      "--url and --config can point Prisma at another database than DATABASE_URL",
      "(leave the flag out)",
    );
  }

  const host = databaseHost(url);
  if (host === null) {
    return refusal(
      "DATABASE_URL is not a parseable URL, or a host parameter overrides its host (cannot verify target is local)",
    );
  }
  if (SAFE_LOCAL_HOSTS.has(host) || (!destructive && remoteDeployAllowed)) return undefined;
  return refusal(
    `DATABASE_URL host "${host}" is not on the local-safe allowlist`,
    destructive
      ? "(destructive Prisma commands are blocked unless host is local)"
      : "(Vercel's production build applies migrations; to do it by hand, set ALLOW_REMOTE_MIGRATE_DEPLOY=1 in the shell)",
  );
}
