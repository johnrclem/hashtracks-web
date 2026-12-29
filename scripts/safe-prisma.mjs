#!/usr/bin/env node
import dotenv from "dotenv";
import { spawnSync } from "node:child_process";
import { databaseHost } from "../src/lib/database-host.mjs";

// Applies pending migrations to a non-local database by hand. Read before the
// .env files load, so only the shell can set it: a file would leave it on for
// good. VERCEL_ENV=production is no exemption either, because `vercel env pull`
// writes it to .env.local, and Vercel's build runs `prisma` without this wrapper.
const remoteDeployAllowed = process.env.ALLOW_REMOTE_MIGRATE_DEPLOY === "1";

// Skip env-file loading when running under tests so they're deterministic on
// dev machines that already have a populated `.env.local`.
if (process.env.SAFE_PRISMA_SKIP_DOTENV !== "1") {
  // No `override:` — both calls leave already-set vars (incl. shell env) alone.
  // `.env.local` is loaded first so it wins over `.env` when both define a key.
  // Matches Next.js semantics: shell > .env.local > .env.
  dotenv.config({ path: ".env.local" });
  dotenv.config();
}

const args = process.argv.slice(2);

const DESTRUCTIVE_COMMANDS = [
  ["migrate", "dev"],
  ["migrate", "reset"],
  ["db", "push"],
  // Runs arbitrary SQL via --file/--stdin against the datasource.
  ["db", "execute"],
  // Its tools run `migrate dev` and `migrate reset` without this wrapper.
  ["mcp"],
];
const DEPLOY = ["migrate", "deploy"];

// The words may stand anywhere: Prisma accepts flags before and between them,
// and a flag's value ("--config x.ts migrate dev") looks like a command word.
// A name that happens to match (`migrate resolve --applied dev`) is refused too.
const inArgs = (words) => words.every((word) => args.includes(word));
const destructive = DESTRUCTIVE_COMMANDS.find(inArgs);
const guarded = destructive ?? (inArgs(DEPLOY) ? DEPLOY : undefined);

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

function refuse(reason, extra = "") {
  const RED = "\x1b[31m";
  const RESET = "\x1b[0m";
  process.stderr.write(
    `${RED}❌ Refusing to run this Prisma command.${RESET}\n` +
      `   command: prisma ${guarded.join(" ")}\n` +
      `   reason:  ${reason}\n` +
      (extra ? `   ${extra}\n` : "") +
      `   Set DATABASE_URL to a known-local Postgres host before re-running.\n` +
      `   Allowed local hosts: ${[...SAFE_LOCAL_HOSTS].join(", ")}\n` +
      `   See .claude/rules/database.md.\n`,
  );
  process.exit(1);
}

if (guarded) {
  const url = process.env.DATABASE_URL ?? "";
  if (!url) {
    refuse("DATABASE_URL is not set (cannot verify target is local)");
  }

  if (args.some((arg) => /^--(url|config)(=|$)/.test(arg))) {
    refuse(
      "--url and --config can point Prisma at another database than DATABASE_URL",
      "(leave the flag out)",
    );
  }

  const host = databaseHost(url);
  if (host === null) {
    refuse(
      "DATABASE_URL is not a parseable URL, or a host parameter overrides its host (cannot verify target is local)",
    );
  }

  if (!SAFE_LOCAL_HOSTS.has(host) && (destructive || !remoteDeployAllowed)) {
    refuse(
      `DATABASE_URL host "${host}" is not on the local-safe allowlist`,
      destructive
        ? "(destructive Prisma commands are blocked unless host is local)"
        : "(Vercel's production build applies migrations; to do it by hand, set ALLOW_REMOTE_MIGRATE_DEPLOY=1 in the shell)",
    );
  }
}

if (process.env.SAFE_PRISMA_DRY_RUN === "1") {
  process.stdout.write(`DRY RUN: npx prisma ${args.join(" ")}\n`);
  process.exit(0);
}

const result = spawnSync("npx", ["prisma", ...args], { stdio: "inherit" });
process.exit(result.status ?? 1);
