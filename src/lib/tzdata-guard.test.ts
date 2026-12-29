import { afterEach, describe, expect, it, vi } from "vitest";
import { PrismaPg } from "@prisma/adapter-pg";
import { Client, Pool } from "pg";
import { PrismaClient } from "@/generated/prisma/client";
import {
  MIN_TZDATA,
  guardScriptWrites,
  isLocalDatabaseUrl,
  isTzdataCurrent,
  staleTzdataReason,
} from "./tzdata-guard";
import { stubRuntimeTzdata } from "@/test/stale-tzdata";

const PROD_URL = "postgresql://user@db.example.com:5432/hashtracks";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("isTzdataCurrent", () => {
  it.each([
    ["2026c", true],
    ["2026e", true],
    ["2027a", true],
    ["2026b", false],
    ["2026a", false],
    ["2025b", false],
    ["", false],
    ["unknown", false],
  ])("%s → %s", (tz, expected) => {
    expect(isTzdataCurrent(tz)).toBe(expected);
  });

  // Prod (Vercel, Node 24.x) has 2026c or newer; CI pins the same major so
  // the tests run on the zone rules prod writes with.
  it("defaults to the runtime's tzdata, and a runtime without one is not current", () => {
    stubRuntimeTzdata("2026e");
    expect(isTzdataCurrent()).toBe(true);
    stubRuntimeTzdata(undefined);
    expect(isTzdataCurrent()).toBe(false);
  });

  it.runIf(process.env.CI)(`CI's runtime has tzdata ${MIN_TZDATA} or newer, like prod`, () => {
    expect(isTzdataCurrent()).toBe(true);
  });
});

describe("isLocalDatabaseUrl", () => {
  it.each([
    ["postgresql://me@localhost:5432/hashtracks_dev", true],
    ["postgresql://me@127.0.0.1/x", true],
    ["postgresql://me@[::1]:5432/x", true],
    ["postgresql://me@LOCALHOST/x", true],
    [PROD_URL, false],
    ["host=localhost dbname=x", false],
    // pg and Prisma connect to the `host` parameter, not to the URL's own host.
    ["postgresql://me@localhost/x?host=db.example.com", false],
    ["postgresql://me@localhost/x?sslmode=require&%68ost=db.example.com", false],
    ["postgresql://me@localhost/x?host=localhost&host=db.example.com", false],
    ["postgresql://me@localhost/x?host=localhost,db.example.com", false],
    // Only libpq (psql, pg_dump) reads hostaddr. Refused all the same.
    ["postgresql://me@localhost/x?hostaddr=192.0.2.1", false],
    ["postgresql://me@localhost/x?host=/cloudsql/project:region:prod", false],
    ["postgresql://me@localhost,db.example.com/x", false],
    ["postgresql://me@localhost:5432,db.example.com:5432/x", false],
    // pg reads this one's host as "base".
    [" postgresql://me@localhost/x", false],
    // Prisma's proxy URL: the database is inside the API key.
    ["prisma+postgres://localhost:51213/?api_key=abc", false],
    ["postgresql://me@localhost/x?sslmode=disable&application_name=host", true],
  ])("%s → %s", (url, expected) => {
    expect(isLocalDatabaseUrl(url)).toBe(expected);
  });

  it("covers what pg does with a host parameter", () => {
    const client = new Client("postgresql://me@localhost/x?host=db.example.com");
    expect(client.host).toBe("db.example.com");
  });
});

describe("staleTzdataReason", () => {
  it("objects to a non-local database from a stale runtime", () => {
    expect(staleTzdataReason(PROD_URL, "2026a")).toMatch(/tzdata 2026a, older than prod's 2026c/);
  });

  it("allows a current runtime, a local database or no database", () => {
    expect(staleTzdataReason(PROD_URL, "2026e")).toBeNull();
    expect(staleTzdataReason("postgresql://me@localhost:5432/hashtracks_dev", "2026a")).toBeNull();
    expect(staleTzdataReason(undefined, "2026a")).toBeNull();
  });
});

describe("guardScriptWrites", () => {
  // Points nowhere: a query that isn't refused fails to connect instead.
  const client = () =>
    new PrismaClient({
      adapter: new PrismaPg(new Pool({ connectionString: "postgresql://x@127.0.0.1:1/none", connectionTimeoutMillis: 500 })),
    });
  const asScript = () => {
    vi.stubEnv("VITEST", "");
    vi.stubEnv("NEXT_RUNTIME", "");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("DATABASE_URL", PROD_URL);
  };

  it("refuses writes and lets reads through with one warning, from a stale script runtime", async () => {
    asScript();
    stubRuntimeTzdata("2026a");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const guarded = guardScriptWrites(client());

    await expect(guarded.kennel.create({ data: {} as never })).rejects.toThrow(/Refusing create\. .*tzdata 2026a/);
    await expect(guarded.event.updateMany({ where: { id: "x" }, data: { title: "y" } })).rejects.toThrow(/Refusing updateMany/);
    await expect(guarded.$executeRaw`DELETE FROM "Event" WHERE false`).rejects.toThrow(/Refusing \$executeRaw/);
    await expect(guarded.$transaction([guarded.event.deleteMany({ where: { id: "x" } })])).rejects.toThrow(/Refusing deleteMany/);
    await expect(guarded.kennel.upsert({ where: { id: "x" }, create: {} as never, update: {} })).rejects.toThrow(/Refusing upsert/);
    expect(warn).not.toHaveBeenCalled();

    // A read goes to the database (and fails here only to connect).
    for (const read of [
      () => guarded.kennel.findFirst(),
      () => guarded.kennel.findUniqueOrThrow({ where: { id: "x" } }),
      () => guarded.kennel.findMany(),
      () => guarded.kennel.count(),
      () => guarded.event.aggregate({ _count: true }),
      () => guarded.event.groupBy({ by: ["kennelId"] }),
      () => guarded.$queryRaw`SELECT 1`,
    ]) {
      const error: Error = await read().then(() => new Error("connected"), (e: Error) => e);
      expect(error.message).toMatch(/Can't reach database server/);
    }
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a current runtime", () => stubRuntimeTzdata("2026e")],
    ["a local database", () => vi.stubEnv("DATABASE_URL", "postgresql://me@localhost:5432/hashtracks_dev")],
    ["the Next.js server", () => vi.stubEnv("NEXT_RUNTIME", "nodejs")],
    ["Vercel", () => vi.stubEnv("VERCEL", "1")],
  ])("leaves the client alone on %s", (_, arrange) => {
    asScript();
    stubRuntimeTzdata("2026a");
    arrange();
    const base = client();
    expect(guardScriptWrites(base)).toBe(base);
  });
});
