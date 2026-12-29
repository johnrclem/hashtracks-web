import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, it, expect, vi } from "vitest";

const SCRIPT = path.resolve(__dirname, "safe-prisma.mjs");
const PROD_URL = "postgres://u:p@trolley.proxy.rlwy.net:18763/railway";
const LOCAL_URL = "postgres://u:p@localhost:5432/dev";
const DOCKER_URL = "postgres://u:p@host.docker.internal:5432/dev";
const COMPOSE_URL = "postgres://u:p@postgres:5432/dev";
const IPV6_URL = "postgres://u:p@[::1]:5432/dev";
const RANDOM_REMOTE_URL = "postgres://u:p@db.somewhere.example.com:5432/x";

// SAFE_PRISMA_SKIP_DOTENV=1 prevents the wrapper from loading .env / .env.local,
// so tests aren't sensitive to whatever DATABASE_URL the dev machine has set.
function run(args: string[], env: Record<string, string | undefined> = {}, cwd?: string) {
  // Pass `DATABASE_URL: undefined` to delete the key (so the child sees it
  // truly unset); spawnSync would otherwise serialize it as the string
  // "undefined".
  const merged: Record<string, string | undefined> = {
    ...process.env,
    SAFE_PRISMA_DRY_RUN: "1",
    SAFE_PRISMA_SKIP_DOTENV: "1",
  };
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete merged[k];
    else merged[k] = v;
  }
  return spawnSync("node", [SCRIPT, ...args], {
    cwd,
    encoding: "utf-8",
    env: merged as NodeJS.ProcessEnv,
  });
}

describe("safe-prisma wrapper", () => {
  describe("blocks destructive commands against non-local hosts", () => {
    it("blocks `migrate dev` against Railway prod host", () => {
      const r = run(["migrate", "dev", "--name", "foo"], {
        DATABASE_URL: PROD_URL,
      });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/Refusing/);
      expect(r.stderr).toMatch(/trolley\.proxy\.rlwy\.net/);
    });

    it("blocks `migrate reset` against prod host", () => {
      const r = run(["migrate", "reset"], { DATABASE_URL: PROD_URL });
      expect(r.status).toBe(1);
    });

    it("blocks `db push` against prod host", () => {
      const r = run(["db", "push"], { DATABASE_URL: PROD_URL });
      expect(r.status).toBe(1);
    });

    it("blocks `migrate dev` against an unknown remote host (fail-closed)", () => {
      const r = run(["migrate", "dev"], { DATABASE_URL: RANDOM_REMOTE_URL });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/not on the local-safe allowlist/);
    });

    it("blocks destructive commands when DATABASE_URL is unset", () => {
      const r = run(["migrate", "dev"], { DATABASE_URL: "" });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/not set/);
    });

    it("blocks destructive commands when DATABASE_URL is unparseable", () => {
      const r = run(["migrate", "dev"], { DATABASE_URL: "not-a-url" });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/not a parseable URL/);
    });

    it("blocks destructive commands when DATABASE_URL is fully unset (no key)", () => {
      const r = run(["migrate", "dev"], { DATABASE_URL: undefined });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/not set/);
    });

    it("blocks `migrate dev` when --schema flag precedes the subcommand", () => {
      const r = run(
        ["--schema=./prisma/schema.prisma", "migrate", "dev"],
        { DATABASE_URL: PROD_URL },
      );
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/Refusing/);
    });

    it("blocks `db execute` against prod host", () => {
      const r = run(["db", "execute", "--file", "./drop.sql"], {
        DATABASE_URL: PROD_URL,
      });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/Refusing/);
    });
  });

  describe("judges the database Prisma would really connect to", () => {
    // Prisma prints "localhost" for these and connects to the parameter's host.
    it("blocks `migrate reset` for a localhost URL with a host parameter", () => {
      const r = run(["migrate", "reset"], { DATABASE_URL: `${LOCAL_URL}?host=db.example.com` });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/host parameter/);
    });

    it("blocks `mcp`, whose tools run migrate dev and reset without the wrapper", () => {
      expect(run(["mcp"], { DATABASE_URL: PROD_URL }).status).toBe(1);
    });

    it.each([
      ["--url", PROD_URL],
      [`--url=${PROD_URL}`],
      ["--config", "other.config.ts"],
      ["--config=other.config.ts"],
    ])("blocks `db push` with a flag that can pick another database: %s", (...flag) => {
      const r = run(["db", "push", ...flag], { DATABASE_URL: LOCAL_URL });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/can point Prisma at another database/);
    });

    it("blocks a destructive command that follows a flag's value", () => {
      const r = run(["--config", "prisma.config.ts", "migrate", "reset"], { DATABASE_URL: PROD_URL });
      expect(r.status).toBe(1);
    });

    it("never prints the password", () => {
      const secret = "postgres://u:s3cret@db.example.com/x";
      const r = run(["db", "push", "--url", secret], { DATABASE_URL: secret });
      expect(r.status).toBe(1);
      expect(r.stderr).not.toContain("s3cret");
    });
  });

  describe("`migrate deploy`", () => {
    it("is blocked against prod, whatever VERCEL_ENV says", () => {
      // `vercel env pull` writes VERCEL_ENV=production into .env.local.
      const r = run(["migrate", "deploy"], { DATABASE_URL: PROD_URL, VERCEL_ENV: "production" });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/ALLOW_REMOTE_MIGRATE_DEPLOY=1/);
    });

    it("runs against prod with the override", () => {
      const r = run(["migrate", "deploy"], { DATABASE_URL: PROD_URL, ALLOW_REMOTE_MIGRATE_DEPLOY: "1" });
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/DRY RUN: npx prisma migrate deploy/);
    });

    it("runs against a local database", () => {
      expect(run(["migrate", "deploy"], { DATABASE_URL: LOCAL_URL }).status).toBe(0);
    });

    it("ignores an override that comes from a .env file", () => {
      const cwd = mkdtempSync(path.join(tmpdir(), "safe-prisma-"));
      try {
        writeFileSync(path.join(cwd, ".env"), `DATABASE_URL=${PROD_URL}\nALLOW_REMOTE_MIGRATE_DEPLOY=1\n`);
        const r = run(["migrate", "deploy"], { DATABASE_URL: undefined, SAFE_PRISMA_SKIP_DOTENV: undefined }, cwd);
        expect(r.status).toBe(1);
        expect(r.stderr).toMatch(/trolley\.proxy\.rlwy\.net/);
      } finally {
        rmSync(cwd, { recursive: true });
      }
    });

    it("doesn't extend the override to a destructive command or an unclear URL", () => {
      const env = { ALLOW_REMOTE_MIGRATE_DEPLOY: "1" };
      expect(run(["migrate", "reset"], { ...env, DATABASE_URL: PROD_URL }).status).toBe(1);
      expect(run(["migrate", "deploy", "reset"], { ...env, DATABASE_URL: PROD_URL }).status).toBe(1);
      expect(run(["migrate", "deploy"], { ...env, DATABASE_URL: "not-a-url" }).status).toBe(1);
      expect(run(["migrate", "deploy"], { ...env, DATABASE_URL: `${LOCAL_URL}?host=db.example.com` }).status).toBe(1);
    });
  });

  describe("allows other commands against any host", () => {
    it("allows `migrate status` against prod", () => {
      expect(run(["migrate", "status"], { DATABASE_URL: PROD_URL }).status).toBe(0);
    });

    it("allows `migrate resolve` against prod (rollback path)", () => {
      const r = run(["migrate", "resolve", "--rolled-back", "foo"], {
        DATABASE_URL: PROD_URL,
      });
      expect(r.status).toBe(0);
    });

    it("allows `db seed` against prod", () => {
      const r = run(["db", "seed"], { DATABASE_URL: PROD_URL });
      expect(r.status).toBe(0);
    });
  });

  describe("allows destructive commands against safe local hosts", () => {
    it("allows `migrate dev` against localhost", () => {
      const r = run(["migrate", "dev", "--name", "foo"], {
        DATABASE_URL: LOCAL_URL,
      });
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/DRY RUN/);
    });

    it("allows `migrate dev` against host.docker.internal", () => {
      const r = run(["migrate", "dev"], { DATABASE_URL: DOCKER_URL });
      expect(r.status).toBe(0);
    });

    it("allows `migrate dev` against docker-compose `postgres` service", () => {
      const r = run(["migrate", "dev"], { DATABASE_URL: COMPOSE_URL });
      expect(r.status).toBe(0);
    });

    it("allows `migrate dev` against IPv6 loopback", () => {
      const r = run(["migrate", "dev"], { DATABASE_URL: IPV6_URL });
      expect(r.status).toBe(0);
    });

    it("allows `db execute` against localhost", () => {
      const r = run(["db", "execute", "--file", "./seed.sql"], {
        DATABASE_URL: LOCAL_URL,
      });
      expect(r.status).toBe(0);
      expect(r.stdout).toMatch(/DRY RUN/);
    });
  });
});

// `npx prisma` skips the wrapper but not the config file. Each case loads it as Prisma would.
describe("prisma.config.ts", () => {
  const realArgv = process.argv;
  const dir = mkdtempSync(path.join(tmpdir(), "prisma-config-"));
  const envFile = path.join(dir, ".env");

  async function load(args: string[], env: Record<string, string | undefined>) {
    vi.resetModules();
    process.argv = ["node", "prisma", ...args];
    vi.stubEnv("ALLOW_REMOTE_MIGRATE_DEPLOY", undefined);
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    return (await import("../prisma.config")).default;
  }

  beforeEach(() => void vi.spyOn(process, "cwd").mockReturnValue(dir));
  afterEach(() => {
    process.argv = realArgv;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(envFile, { force: true });
  });
  afterAll(() => rmSync(dir, { recursive: true }));

  it.each([["migrate", "dev"], ["migrate", "reset", "--force"], ["db", "push"], ["migrate", "deploy"]])(
    "refuses `%s %s` against prod",
    async (...args) => {
      await expect(load(args, { DATABASE_URL: PROD_URL })).rejects.toThrow(/trolley\.proxy\.rlwy\.net/);
    },
  );

  it("allows `migrate deploy` against prod with the override, as the Vercel build sets it", async () => {
    const config = await load(["migrate", "deploy"], { DATABASE_URL: PROD_URL, ALLOW_REMOTE_MIGRATE_DEPLOY: "1" });
    expect(config.datasource?.url).toBe(PROD_URL);
  });

  it("refuses a prod URL that comes from .env, and an override that does", async () => {
    writeFileSync(envFile, `DATABASE_URL=${PROD_URL}\nALLOW_REMOTE_MIGRATE_DEPLOY=1\n`);
    await expect(load(["migrate", "deploy"], { DATABASE_URL: undefined })).rejects.toThrow(/trolley/);
  });

  it("allows a local database, and commands that change no schema", async () => {
    expect((await load(["migrate", "reset"], { DATABASE_URL: LOCAL_URL })).datasource?.url).toBe(LOCAL_URL);
    await load(["migrate", "status"], { DATABASE_URL: PROD_URL });
    await load(["generate"], { DATABASE_URL: undefined });
  });

  it("keeps the shell's DATABASE_URL, whatever DOTENV_CONFIG_* says", async () => {
    writeFileSync(envFile, `DATABASE_URL=${PROD_URL}\n`);
    const config = await load(["migrate", "reset"], {
      DATABASE_URL: LOCAL_URL,
      DOTENV_CONFIG_PATH: envFile,
      DOTENV_CONFIG_OVERRIDE: "true",
    });
    expect(config.datasource?.url).toBe(LOCAL_URL);
  });
});
