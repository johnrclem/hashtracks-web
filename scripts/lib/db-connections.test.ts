import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every database connection a script or the seed opens must go through the
 * stale-tzdata guard (#3084, src/lib/tzdata-guard.ts): a pool from
 * createScriptPool(), or a Prisma client wrapped in guardScriptWrites().
 * Scripts that import `prisma` from src/lib/db.ts are already guarded.
 */

const ROOT = path.resolve(__dirname, "../..");

/** Files allowed to open a pg pool or client of their own, and why. */
const OWN_PG_CONNECTION_ALLOWED: Record<string, string> = {
  "scripts/lib/db-pool.ts": "createScriptPool itself",
  "scripts/migration-dry-run.ts": "always rolls back; refuses a migration whose effect escapes a rollback",
};

function sourceFiles(dir: string): string[] {
  return readdirSync(path.join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.(ts|mts|js|mjs)$/.test(f) && !/\.test\.ts$/.test(f) && !f.includes("node_modules"))
    .map((f) => `${dir}/${f}`);
}

const FILES = [...sourceFiles("scripts"), ...sourceFiles("prisma")].map((file) => ({
  file,
  text: readFileSync(path.join(ROOT, file), "utf8"),
}));

describe("script database connections", () => {
  it("finds the scripts to check", () => {
    expect(FILES.map((f) => f.file)).toEqual(expect.arrayContaining(["scripts/lib/db-pool.ts", "prisma/seed.ts"]));
  });

  it("builds every Prisma client on a guarded pool or wraps it in guardScriptWrites", () => {
    const unguarded = FILES.filter(
      ({ text }) => text.includes("new PrismaClient(") && !/\b(createScriptPool|guardScriptWrites)\(/.test(text),
    ).map((f) => f.file);
    expect(unguarded).toEqual([]);
  });

  it("wraps a client whose PrismaPg opens its own pool in guardScriptWrites", () => {
    // `new PrismaPg({ connectionString })` skips createScriptPool's check.
    const unguarded = FILES.filter(
      ({ text }) => /new PrismaPg\(\s*\{/.test(text) && !text.includes("guardScriptWrites("),
    ).map((f) => f.file);
    expect(unguarded).toEqual([]);
  });

  it("opens pg pools and clients only through createScriptPool", () => {
    const own = FILES.filter(
      ({ file, text }) =>
        !(file in OWN_PG_CONNECTION_ALLOWED) &&
        /from ["']pg["']/.test(text) &&
        /new (pg\.)?(Pool|Client)\(/.test(text),
    ).map((f) => f.file);
    expect(own).toEqual([]);
  });
});
