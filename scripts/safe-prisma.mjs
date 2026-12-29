#!/usr/bin/env node
import dotenv from "dotenv";
import { spawnSync } from "node:child_process";
import { prismaRefusal } from "./lib/prisma-guard.mjs";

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

const refusal = prismaRefusal(args, process.env.DATABASE_URL);
if (refusal) {
  process.stderr.write(refusal);
  process.exit(1);
}

if (process.env.SAFE_PRISMA_DRY_RUN === "1") {
  process.stdout.write(`DRY RUN: npx prisma ${args.join(" ")}\n`);
  process.exit(0);
}

const result = spawnSync("npx", ["prisma", ...args], { stdio: "inherit" });
process.exit(result.status ?? 1);
